/* ─── Local print agent client ─────────────────────────────────────────────
 * Talks to the Tashgheel print agent running on this Windows till PC at
 * http://127.0.0.1:17777. The agent lists the printers attached to this
 * machine and prints silently to the one that is mapped here.
 *
 * Nothing here is required for the app to work: if the agent is not installed,
 * not running, or not paired, every print falls back to the normal browser
 * dialog and the operator sees a red banner saying why.
 * ────────────────────────────────────────────────────────────────────────*/
(function () {
    'use strict';

    var BASE = 'http://127.0.0.1:17777';
    var TOKEN_KEY = 'tashgheel_print_agent_token';
    var MAP_KEY = 'tashgheel_printer_map'; // { receipt: 'name', stations: { 'Hot Kitchen': 'name' }, drawerOnPrint: true }

    function getToken() { try { return localStorage.getItem(TOKEN_KEY) || ''; } catch (e) { return ''; } }
    function setToken(t) { try { localStorage.setItem(TOKEN_KEY, t); } catch (e) {} }
    function clearToken() { try { localStorage.removeItem(TOKEN_KEY); } catch (e) {} }

    function getMap() {
        try {
            var m = JSON.parse(localStorage.getItem(MAP_KEY) || '{}');
            if (!m || typeof m !== 'object') m = {};
            if (!m.stations || typeof m.stations !== 'object') m.stations = {};
            if (typeof m.drawerOnPrint !== 'boolean') m.drawerOnPrint = true;
            return m;
        } catch (e) { return { stations: {} }; }
    }
    function setMap(m) { try { localStorage.setItem(MAP_KEY, JSON.stringify(m || { stations: {} })); } catch (e) {} }

    function request(path, opts) {
        opts = opts || {};
        var ctrl = new AbortController();
        var timer = setTimeout(function () { ctrl.abort(); }, opts.timeout || 2000);
        var headers = { 'Content-Type': 'application/json' };
        var token = getToken();
        if (opts.auth !== false && token) headers['Authorization'] = 'Bearer ' + token;
        return fetch(BASE + path, {
            method: opts.method || 'GET',
            headers: headers,
            body: opts.body ? JSON.stringify(opts.body) : undefined,
            signal: ctrl.signal,
            mode: 'cors',
            credentials: 'omit',
            cache: 'no-store'
        }).then(function (res) {
            clearTimeout(timer);
            return res.json().catch(function () { return {}; }).then(function (data) {
                if (!res.ok) {
                    var err = new Error((data && data.error) || ('print agent returned ' + res.status));
                    err.status = res.status;
                    err.data = data;
                    throw err;
                }
                return data;
            });
        }, function (e) {
            clearTimeout(timer);
            var err = new Error('print agent not reachable');
            err.offline = true;
            throw err;
        });
    }

    /* ─── banner ─────────────────────────────────────────────────────── */
    function bannerEl() {
        var el = document.getElementById('printAgentBanner');
        if (el) return el;
        el = document.createElement('div');
        el.id = 'printAgentBanner';
        el.style.cssText = 'position:fixed;left:0;right:0;bottom:0;z-index:99999;background:#b91c1c;color:#fff;' +
            'font:13px/1.45 system-ui,-apple-system,Segoe UI,sans-serif;padding:10px 14px;display:none;' +
            'align-items:center;gap:12px;box-shadow:0 -2px 10px rgba(0,0,0,.25)';
        el.innerHTML = '<span style="flex:1" id="printAgentBannerText"></span>' +
            '<button type="button" id="printAgentBannerClose" style="background:#fff;color:#b91c1c;border:0;' +
            'border-radius:4px;padding:5px 12px;font-weight:700;cursor:pointer">Dismiss</button>';
        document.body.appendChild(el);
        el.querySelector('#printAgentBannerClose').addEventListener('click', function () { el.style.display = 'none'; });
        return el;
    }
    function showBanner(msg) {
        var el = bannerEl();
        el.querySelector('#printAgentBannerText').textContent = msg;
        el.style.display = 'flex';
    }
    function hideBanner() {
        var el = document.getElementById('printAgentBanner');
        if (el) el.style.display = 'none';
    }

    /* ─── printer choice ─────────────────────────────────────────────── */
    function printerFor(kind, station) {
        var map = getMap();
        /* Cashier printer: receipt, pre-bill and the normal invoice all go there. */
        if (kind === 'invoice') return map.receipt || '';
        /* Reports: their own printer, or a PDF saved on this PC instead. */
        if (kind === 'report') return map.reportPrinter || '';
        if (kind === 'kitchen') {
            var s = String(station || '').trim();
            return (s && map.stations && map.stations[s]) ? map.stations[s] : '';
        }
        return map.receipt || '';
    }

    /* ─── public API ─────────────────────────────────────────────────── */
    var PrintAgent = {
        BASE: BASE,
        getToken: getToken,
        setToken: setToken,
        clearToken: clearToken,
        getMap: getMap,
        setMap: setMap,
        printerFor: printerFor,
        showBanner: showBanner,
        hideBanner: hideBanner,

        isPaired: function () { return !!getToken(); },

        /* Cash drawer: the receipt printer kicks it after a receipt print. */
        drawerOnPrint: function () { return getMap().drawerOnPrint !== false; },
        setDrawerOnPrint: function (on) {
            var m = getMap();
            m.drawerOnPrint = !!on;
            setMap(m);
        },

        health: function () {
            return request('/health', { auth: false, timeout: 1200 });
        },

        pair: function (code, label) {
            return request('/pair', { method: 'POST', auth: false, body: { code: String(code || '').trim(), label: label || '' } })
                .then(function (data) {
                    if (!data || !data.token) throw new Error('print agent did not return a token');
                    setToken(data.token);
                    return data;
                });
        },

        /* Ask the running agent for the code it is expecting right now. */
        pairCode: function () {
            return request('/pair-code', { auth: false, timeout: 4000 });
        },

        printers: function () {
            return request('/printers', { timeout: 8000 }).then(function (data) {
                return (data && data.printers) || [];
            });
        },

        testPrint: function (printer) {
            return request('/test-print', { method: 'POST', body: { printer: printer }, timeout: 30000 });
        },

        /* Save one document as a PDF on this PC instead of printing it.
           Needs a helper that serves /save-pdf; until then the app explains
           that and prints through the dialog. Never throws. */
        savePdf: function (html, opts) {
            opts = opts || {};
            if (!getToken()) return Promise.resolve({ saved: false, reason: 'not-paired' });
            return request('/save-pdf', {
                method: 'POST',
                body: { html: String(html || ''), title: opts.title || '' },
                timeout: 30000
            }).then(function (res) {
                var path = (res && (res.path || res.file)) || '';
                return { saved: !!(res && (res.saved || path)), path: path, result: res };
            }, function (err) {
                return { saved: false, reason: err && err.offline ? 'offline' : 'error', error: err && err.message };
            });
        },

        /* Print one document to one printer. Never throws. */
        printDocument: function (html, opts) {
            opts = opts || {};
            var kind = opts.kind || 'receipt';
            var printer = opts.printer || printerFor(kind, opts.station);
            if (!getToken()) return Promise.resolve({ printed: false, reason: 'not-paired' });
            if (!printer) return Promise.resolve({ printed: false, reason: 'no-printer', kind: kind });
            return PrintAgent.health().then(function (h) {
                if (!h || h.status !== 'ok') return { printed: false, reason: 'offline' };
                if (!h.paired) { clearToken(); return { printed: false, reason: 'not-paired' }; }
                return request('/print', {
                    method: 'POST',
                    body: {
                        printer: printer,
                        html: String(html || ''),
                        title: opts.title || '',
                        // only a receipt kicks the drawer, never a kitchen ticket
                        drawer: opts.drawer === false ? false : (kind === 'receipt' && PrintAgent.drawerOnPrint())
                    },
                    timeout: 30000
                }).then(function (res) {
                    hideBanner();
                    return { printed: true, printer: printer, result: res };
                }, function (err) {
                    if (err.offline) return { printed: false, reason: 'offline' };
                    var code = (err.data && err.data.code) || (err.status === 401 ? 'not-paired' : '');
                    return { printed: false, reason: 'error', code: code, status: err.status || 0, error: err.message, printer: printer };
                });
            }, function () {
                return { printed: false, reason: 'offline' };
            });
        },

        /* Human-readable reason for the banner: one plain sentence, in the
         * operator's language, that says what went wrong and what to do. */
        explain: function (res) {
            if (!res) return '';
            var ar = false;
            try { ar = (localStorage.getItem('pos_language') || 'en') === 'ar'; } catch (e) {}
            var printer = res.printer || '';
            var what = res.kind === 'kitchen' ? (ar ? 'تيكيت المطبخ' : 'kitchen tickets') : (ar ? 'الإيصالات' : 'receipts');

            if (res.reason === 'offline') {
                return ar
                    ? 'برنامج الطباعة مش شغال على الكمبيوتر ده. شغّله وسيبه مفتوح، وبعدين جرّب الطباعة تاني.'
                    : 'The print agent is not running on this computer, so the print dialog is being used instead.';
            }
            if (res.reason === 'not-paired' || res.code === 'not-paired') {
                return ar
                    ? 'الكمبيوتر ده مش مربوط ببرنامج الطباعة. روح Admin > Printing واضغط "اربط هذا الكمبيوتر".'
                    : 'This computer is not paired with the print agent. Pair it in Admin > Printing.';
            }
            if (res.reason === 'no-printer') {
                return ar
                    ? 'مفيش طابعة مختارة لـ' + what + ' على الكمبيوتر ده. اختارها من Admin > Printing بعد ما تدوس "اكتشف الطابعات".'
                    : 'No printer is chosen for ' + what + ' on this computer. Choose one in Admin > Printing.';
            }
            if (res.reason === 'error') {
                if (res.code === 'printer-not-found') {
                    return ar
                        ? 'الطابعة "' + printer + '" مش موجودة على الكمبيوتر ده دلوقتي (ممكن تكون اتشالت أو اتغير اسمها). افتح Admin > Printing واضغط "اكتشف الطابعات" واختار الطابعة الصح.'
                        : 'The printer "' + printer + '" is not on this computer now. Detect printers in Admin > Printing and choose it again.';
                }
                if (res.code === 'render-failed') {
                    return ar
                        ? 'الكمبيوتر معرفش يجهّز صورة الإيصال (مشكلة في المتصفح اللي بيطبع). اقفل الصفحة وافتحها تاني، ولو تكرر شوف التفاصيل في ملف اللوج.'
                        : 'The receipt could not be prepared for printing (browser render failed). Reload the page and check the agent log.';
                }
                if (res.code === 'print-failed') {
                    return ar
                        ? 'الطابعة "' + printer + '" استلمت الإيصال بس رفضت تطبعه. اتأكد إنها متوصلة ومفتوحة وفيها ورق، وإنها مش واقفة في طابور الطباعة.'
                        : 'The printer "' + printer + '" refused the job. Check that it is connected, on, loaded, and not paused.';
                }
                if (res.code === 'busy') {
                    return ar ? 'في طباعة كتير ورا بعضها. استنى ثانية وجرّب تاني.' : 'Too many prints at once. Wait a moment and retry.';
                }
                return ar
                    ? 'الطباعة فشلت: ' + (res.error || 'سبب غير معروف') + '. التفاصيل في ملف اللوج على الكمبيوتر.'
                    : 'The print agent could not print to "' + (printer || 'the chosen printer') + '": ' + (res.error || 'unknown error') + '.';
            }
            return '';
        }
    };

    window.PrintAgent = PrintAgent;
})();
