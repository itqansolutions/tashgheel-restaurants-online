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

    function pageOrigin() {
        try { return (window.location && window.location.origin) || ''; } catch (e) { return ''; }
    }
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
            if (m.drawerPin !== 5) m.drawerPin = 2;
            if (typeof m.drawerHost !== 'string') m.drawerHost = '';
            if (!m.drawerPort) m.drawerPort = 9100;
            return m;
        } catch (e) { return { stations: {}, drawerOnPrint: true, drawerPin: 2, drawerHost: '', drawerPort: 9100 }; }
    }
    function setMap(m) { try { localStorage.setItem(MAP_KEY, JSON.stringify(m || { stations: {} })); } catch (e) {} }

    /* The account keeps a copy of the printer choices (shop_settings.agentPrinters)
     * so a till that never opened the admin page still knows the cashier printer
     * and the drawer setting. Seed the local map only when this browser has no
     * choice of its own, so a local pick is never overwritten. */
    function seedFromSettings(saved) {
        if (!saved || typeof saved !== 'object') return null;
        var map = getMap();
        var hasChoice = !!(map.receipt || map.reportPrinter || Object.keys(map.stations || {}).length);
        if (hasChoice) return map;
        if (!saved.receipt && !saved.reportPrinter && !Object.keys(saved.stations || {}).length) return map;
        var next = {};
        for (var k in map) next[k] = map[k];
        if (saved.receipt) next.receipt = saved.receipt;
        if (saved.reportPrinter) next.reportPrinter = saved.reportPrinter;
        if (saved.reportMode) next.reportMode = saved.reportMode;
        if (typeof saved.drawerOnPrint === 'boolean') next.drawerOnPrint = saved.drawerOnPrint;
        if (saved.drawerPin === 5 || saved.drawerPin === 2) next.drawerPin = saved.drawerPin;
        if (typeof saved.drawerHost === 'string') next.drawerHost = saved.drawerHost;
        next.stations = {};
        var st = saved.stations && typeof saved.stations === 'object' ? saved.stations : {};
        for (var s in st) next.stations[s] = st[s];
        setMap(next);
        return next;
    }

    /* The agent repairs a lost pairing by itself when the page comes from one of
     * our own hosts: it answers POST /auto-pair with a fresh token, but only if it
     * was already paired once. A machine that has never been paired still needs
     * the six-digit code. No token, no prompt, nothing for the operator to do. */
    function autoPair() {
        return fetch(BASE + '/auto-pair', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: '{}',
            mode: 'cors',
            credentials: 'omit',
            cache: 'no-store',
            targetAddressSpace: 'loopback'
        }).then(function (res) {
            if (!res.ok) return false;
            return res.json().then(function (data) {
                if (data && data.token) { setToken(data.token); return true; }
                return false;
            });
        }).catch(function () { return false; });
    }

    /* Anything that needs the token: pair again silently first if this browser has
     * none, so a cleared site or a second address never shows a pairing screen. */
    function ensureToken() {
        if (getToken()) return Promise.resolve(true);
        return autoPair();
    }

    function request(path, opts, retried) {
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
            cache: 'no-store',
            /* An https page calling http://127.0.0.1 is only exempt from the mixed
             * content check when the request says it is aiming at loopback, and
             * Chrome reads this before it resolves anything. Browsers that do not
             * know the option ignore it. */
            targetAddressSpace: 'loopback'
        }).then(function (res) {
            clearTimeout(timer);
            return res.json().catch(function () { return {}; }).then(function (data) {
                if (!res.ok) {
                    /* A 401 means the token this browser holds is not the one the
                     * agent has. Drop it, ask the agent to pair us again silently,
                     * and repeat the call once. */
                    if (res.status === 401 && opts.auth !== false) {
                        clearToken();
                        if (!retried) {
                            return autoPair().then(function (ok) {
                                if (ok) return request(path, opts, true);
                                var e = new Error((data && data.error) || ('print agent returned ' + res.status));
                                e.status = res.status;
                                e.data = data;
                                throw e;
                            });
                        }
                    }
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
        var ar = false;
        try { ar = (localStorage.getItem('pos_language') || 'en') === 'ar'; } catch (e) {}
        el.innerHTML = '<span style="flex:1" id="printAgentBannerText"></span>' +
            '<button type="button" id="printAgentBannerPrint" style="display:none;background:#fff;color:#b91c1c;border:0;' +
            'border-radius:4px;padding:5px 12px;font-weight:700;cursor:pointer">' + (ar ? 'طباعة من المتصفح' : 'Print in browser') + '</button>' +
            '<button type="button" id="printAgentBannerClose" style="background:#fff;color:#b91c1c;border:0;' +
            'border-radius:4px;padding:5px 12px;font-weight:700;cursor:pointer">' + (ar ? 'إخفاء' : 'Dismiss') + '</button>';
        document.body.appendChild(el);
        el.querySelector('#printAgentBannerClose').addEventListener('click', function () { el.style.display = 'none'; });
        el.querySelector('#printAgentBannerPrint').addEventListener('click', function () {
            if (window.printPendingKitchenTickets && window.printPendingKitchenTickets()) el.style.display = 'none';
        });
        return el;
    }
    function showBanner(msg) {
        var el = bannerEl();
        el.querySelector('#printAgentBannerText').textContent = msg;
        var btn = el.querySelector('#printAgentBannerPrint');
        if (btn) btn.style.display = (window._pendingKitchenPrints && window._pendingKitchenPrints.length) ? '' : 'none';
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
        seedFromSettings: seedFromSettings,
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

        /* Open the drawer once, without printing anything, so the setup can be
         * proved in a shop instead of guessed at. Never throws. */
        testDrawer: function (opts) {
            opts = opts || {};
            var m = getMap();
            var printer = opts.printer || m.receipt || '';
            if (!printer && !m.drawerHost) {
                return Promise.resolve({ ok: false, reason: 'no-printer' });
            }
            if (!getToken()) {
                return autoPair().then(function (ok) {
                    if (!ok) return { ok: false, reason: 'not-paired' };
                    return PrintAgent.testDrawer(opts);
                });
            }
            return request('/drawer', {
                method: 'POST',
                body: {
                    printer: printer,
                    host: opts.host != null ? opts.host : (m.drawerHost || ''),
                    port: m.drawerPort || 9100,
                    pin: m.drawerPin === 5 ? 5 : 2
                },
                timeout: 25000
            }).then(function (res) {
                return { ok: !!(res && res.ok !== false), transport: res && res.transport, bytes: res && res.bytes, host: res && res.host, printer: printer, result: res };
            }, function (err) {
                if (err && err.offline) return { ok: false, reason: 'offline' };
                return { ok: false, reason: 'error', error: err && err.message, printer: printer };
            });
        },

        /* What went wrong with the drawer pulse, in one sentence the operator can act on. */
        explainDrawer: function (d) {
            var ar = false;
            try { ar = (localStorage.getItem('pos_language') || 'en') === 'ar'; } catch (e) {}
            if (!d) return '';
            if (d.reason === 'offline') {
                return ar ? 'برنامج الطباعة مش شغال، فالدرج مش هيفتح.' : 'The print program is not running, so the drawer cannot open.';
            }
            if (d.reason === 'not-paired') {
                return ar ? 'الكمبيوتر مش مربوط ببرنامج الطباعة، فالدرج مش هيفتح.' : 'This computer is not paired with the print program, so the drawer cannot open.';
            }
            if (d.reason === 'no-printer') {
                return ar ? 'مفيش طابعة كاشير مختارة، فالدرج مش هيفتح.' : 'No cashier printer is chosen, so the drawer cannot open.';
            }
            if (d.reason === 'agent-too-old') {
                return ar
                    ? 'الإيصال طبع، بس برنامج الطباعة على الكمبيوتر ده قديم ومابيعرفش يفتح الدرج. نزّل أحدث نسخة من Admin > Printing وثبّتها.'
                    : 'The receipt printed, but the print program on this computer is too old to open the drawer. Download the latest version from Admin > Printing.';
            }
            return ar
                ? 'الإيصال طبع، بس أمر فتح الدرج مابقاش يوصل للطابعة: ' + (d.error || 'سبب غير معروف') + '. اتأكد إن كابل الدرج في بورت DK في ضهر الطابعة، وإن IP الطابعة صح في Admin > Printing.'
                : 'The receipt printed, but the drawer pulse did not reach the printer: ' + (d.error || 'unknown reason') + '. Check the drawer cable in the printer DK port and the printer IP in Admin > Printing.';
        },

        /* Health never rejects: it answers what happened, so the screens can say
         * the true thing. "offline" means nothing answered on the port. "refused"
         * means the agent answered and turned this page's address down, which is a
         * different fix: the address, or the browser's local network permission,
         * never a reinstall. */
        health: function () {
            return request('/health', { auth: false, timeout: 1200 }).then(function (h) {
                return h;
            }, function (err) {
                if (err && err.status === 403 && err.data && err.data.error === 'origin not allowed') {
                    return { status: 'refused', origin: pageOrigin(), error: 'origin not allowed' };
                }
                return { status: 'offline', error: (err && err.message) || 'no answer' };
            });
        },

        pair: function (code, label) {
            return request('/pair', { method: 'POST', auth: false, body: { code: String(code || '').trim(), label: label || '' } })
                .then(function (data) {
                    if (!data || !data.token) throw new Error('print agent did not return a token');
                    setToken(data.token);
                    return data;
                });
        },

        /* Ask the running agent for the code it is expecting right now.
         * The agent answers {paired:true} when it already holds a token, but that
         * token can belong to a different browser or a different site address,
         * and this browser then gets 401 on every call. In that case there is no
         * code to hand back, so throw: the caller falls through to asking the
         * user for the six digits shown in the agent window and pairs again. */
        pairCode: function () {
            return request('/pair-code', { auth: false, timeout: 4000 }).then(function (data) {
                if (data && data.paired && !getToken()) {
                    var err = new Error('the agent is paired with another browser');
                    err.pairedElsewhere = true;
                    throw err;
                }
                return data;
            });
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
            if (!getToken()) {
                return autoPair().then(function (ok) {
                    if (!ok) return { saved: false, reason: 'not-paired' };
                    return PrintAgent.savePdf(html, opts);
                });
            }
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
            var map = getMap();
            var printer = opts.printer || printerFor(kind, opts.station);
            // only a receipt kicks the drawer, never a kitchen ticket or a pre-bill
            var wantsDrawer = opts.drawer === false ? false : (kind === 'receipt' && map.drawerOnPrint !== false);
            if (!getToken()) {
                return autoPair().then(function (ok) {
                    if (!ok) return { printed: false, reason: 'not-paired' };
                    return PrintAgent.print(html, opts);
                });
            }
            if (!printer) return Promise.resolve({ printed: false, reason: 'no-printer', kind: kind, station: opts.station || '' });
            /* The print is the health check. A separate /health probe with a 1.2s budget
             * came back empty on a till that was busy closing a bill, and the close path
             * then said "the print agent is not running" while the same agent was printing
             * for another page a second later. Sending the job answers the same question,
             * and when it cannot reach the agent the failure is a real one. */
            return Promise.resolve().then(function () {
                return request('/print', {
                    method: 'POST',
                    body: {
                        printer: printer,
                        html: String(html || ''),
                        title: opts.title || '',
                        drawer: wantsDrawer,
                        drawerPin: map.drawerPin === 5 ? 5 : 2,
                        drawerHost: map.drawerHost || '',
                        drawerPort: map.drawerPort || 9100
                    },
                    /* A cold headless render plus Sumatra can outlast 30s; a client that
                     * gives up early reports a failure for a ticket that is still coming. */
                    timeout: 90000
                }).then(function (res) {
                    hideBanner();
                    var out = { printed: true, printer: printer, result: res };
                    if (wantsDrawer) {
                        var d = res && res.drawer;
                        // No drawer field at all means the helper on this PC predates
                        // the drawer, which is not the same fault as a pulse that failed.
                        if (!d) out.drawer = { ok: false, reason: 'agent-too-old' };
                        else if (d.ok === false || d.error) out.drawer = { ok: false, reason: 'error', error: d.error || 'the pulse was not sent' };
                        else out.drawer = { ok: true, transport: d.transport, bytes: d.bytes, host: d.host };
                    }
                    return out;
                }, function (err) {
                    if (err.offline) return { printed: false, reason: 'offline' };
                    if (err.status === 403 && err.data && err.data.error === 'origin not allowed') {
                        return { printed: false, reason: 'refused', origin: pageOrigin(), printer: printer, kind: kind, station: opts.station || '' };
                    }
                    var code = (err.data && err.data.code) || (err.status === 401 ? 'not-paired' : '');
                    return { printed: false, reason: 'error', code: code, status: err.status || 0, error: err.message, printer: printer, kind: kind, station: opts.station || '' };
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
            if (res.reason === 'refused') {
                return ar
                    ? 'برنامج الطباعة شغال على الكمبيوتر ده، بس مش قابِل عنوان الصفحة دي (' + (res.origin || '') + '). افتح البرنامج من عنوانه المعتاد، أو اسمح للموقع بالوصول للشبكة المحلية، وبعدين أعد تحميل الصفحة.'
                    : 'The print agent is running on this computer, but it does not accept this page address (' + (res.origin || '') + '). Open the app from its usual address, or allow local network access for this site, then reload the page.';
            }
            if (res.reason === 'not-paired' || res.code === 'not-paired') {
                return ar
                    ? 'الكمبيوتر ده مش مربوط ببرنامج الطباعة. روح Admin > Printing واضغط "اربط هذا الكمبيوتر".'
                    : 'This computer is not paired with the print agent. Pair it in Admin > Printing.';
            }
            if (res.reason === 'no-printer') {
                var station = String(res.station || '').trim();
                if (res.kind === 'kitchen' && station) {
                    return ar
                        ? 'مفيش طابعة مختارة لمحطة "' + station + '" على الكمبيوتر ده. افتح Admin > Printing، اختار طابعة للمحطة دي، واضغط "حفظ الربط".'
                        : 'No printer is chosen for the "' + station + '" station on this computer. Open Admin > Printing, pick a printer for that station and save it.';
                }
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
