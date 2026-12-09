/* Prints the three order types and checks what each sheet carries.
 *
 * Renders the real pages (pos.html and receipts.html), captures the exact HTML
 * the print helper would send to the printer, then lays that HTML out at 58mm
 * and 80mm in print media and screenshots it. Screenshots land in
 * /downloads/fb-receipts/.
 *
 * Run: node tests/receipt-order-types.cjs
 */
const { chromium } = require('playwright-core');
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = process.cwd();
const OUT = '/downloads/fb-receipts';
const TYPES = {
    delivery: {
        id: 'REC-QA-DELIVERY', receiptNo: '0012', orderType: 'delivery', method: 'cash',
        date: '2026-12-09T15:40:00.000Z', cashier: 'أحمد', salesman: 'محمود الطيار',
        customer: { name: 'سارة محمد', mobile: '01001234567', address: { area: 'المعادي', street: 'شارع ٩', building: '٥', floor: '٢', apt: '٣', extra: 'جنب صيدلية العزبي' } },
        items: [{ name: 'CHICKEN SHISH TAWOUK', qty: 2, price: 60 }],
        subtotal: 120, discount: 0, tax: 16.8, deliveryFee: 15, total: 151.8
    },
    dine_in: {
        id: 'REC-QA-DINEIN', receiptNo: '0013', orderType: 'dine_in', method: 'cash',
        date: '2026-12-09T15:45:00.000Z', cashier: 'أحمد', salesman: '', tableId: 'tbl-4', tableName: 'طاولة ٤',
        items: [{ name: 'مشوي مشكل', qty: 1, price: 210, discount: { type: 'value', value: 10 } }],
        subtotal: 210, discount: 10, tax: 28, deliveryFee: 0, total: 228
    },
    take_away: {
        id: 'REC-QA-TAKEAWAY', receiptNo: '0014', orderType: 'take_away', method: 'cash',
        date: '2026-12-09T15:50:00.000Z', cashier: 'أحمد', salesman: '',
        items: [{ name: 'برجر لحم', qty: 1, price: 95 }],
        subtotal: 95, discount: 0, tax: 13.3, deliveryFee: 0, total: 108.3
    }
};

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json' };

function serve() {
    const server = http.createServer((req, res) => {
        const url = decodeURIComponent(req.url.split('?')[0]);
        if (url.startsWith('/api/')) { res.writeHead(404, { 'Content-Type': 'application/json' }); return res.end('{}'); }
        const file = path.join(ROOT, url === '/' ? '/index.html' : url);
        if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end('not found'); }
        res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
        fs.createReadStream(file).pipe(res);
    });
    return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(server)));
}

const results = [];
function check(name, cond, extra) {
    results.push({ name, ok: !!cond, extra: cond ? '' : String(extra || '').slice(0, 1200) });
}

async function newPage(browser, base, paperWidth) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, timezoneId: 'Africa/Cairo', deviceScaleFactor: 4 });
    await context.addInitScript(({ paperWidth }) => {
        localStorage.setItem('pos_language', 'ar');
        localStorage.setItem('paperWidth', String(paperWidth));
        localStorage.setItem('shopName', 'مطعم التجربة');
        localStorage.setItem('shopAddress', '١٢ شارع الجيش - القاهرة');
        localStorage.setItem('footerMessage', 'شكراً لزيارتكم');
        window.__printed = null;
    }, { paperWidth });
    const page = await context.newPage();
    page.on('pageerror', () => {});
    return { context, page };
}

/* Lay the captured print HTML out in print media and screenshot it. */
async function render(browser, html, label) {
    const context = await browser.newContext({ viewport: { width: 420, height: 800 }, deviceScaleFactor: 4 });
    const page = await context.newPage();
    await page.setContent(html, { waitUntil: 'load' });
    await page.emulateMedia({ media: 'print' });
    await page.waitForTimeout(150);
    const overflow = await page.evaluate(() => {
        const sheet = document.querySelector('.receipt-sheet') || document.body;
        const table = sheet.querySelector('table');
        const thEls = table ? [...table.querySelectorAll('thead th')] : [];
        const heads = thEls.map(th => th.innerText.trim());
        const headHeights = thEls.map(th => Math.round(th.getBoundingClientRect().height));
        const headsSingleLine = headHeights.length > 0 && headHeights.every(h => h === headHeights[0]);
        const numeric = table ? [...table.querySelectorAll('tbody tr')].map(tr => [...tr.querySelectorAll('td')].slice(1)) : [];
        const nowrap = numeric.every(cells => cells.every(td => getComputedStyle(td).whiteSpace === 'nowrap'));
        const cellTexts = numeric.map(cells => cells.map(td => td.innerText.trim()));
        const splitNumbers = cellTexts.some(cells => cells.some(t => /\n/.test(t)));
        const meas = (text, font) => { const c = document.createElement('canvas').getContext('2d'); c.font = font; return c.measureText(text).width; };
        const nameBreaks = table ? [...table.querySelectorAll('tbody td:first-child')].map(td => {
            const cs = getComputedStyle(td);
            const avail = td.getBoundingClientRect().width - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
            const widest = Math.max(...td.innerText.split(/\s+/).filter(Boolean).map(w => meas(w, `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`)));
            return widest > avail + 1 ? td.innerText.trim().split(/\s+/).sort((a, b) => b.length - a.length)[0] : '';
        }).filter(Boolean) : [];
        const qr = sheet.querySelector('img[src^="data:image/svg"]');
        const qrBox = qr ? qr.getBoundingClientRect() : null;
        const qrMm = qrBox ? Math.round((qrBox.width / 96 * 25.4) * 10) / 10 : 0;
        const qrLoaded = qr ? (qr.complete && qr.naturalWidth > 0) : false;
        return { scrollWidth: sheet.scrollWidth, clientWidth: sheet.clientWidth, heads, headHeights, headsSingleLine, nowrap, splitNumbers, nameBreaks, qrMm, qrLoaded, tableText: table ? table.innerText : '' };
    });
    const file = path.join(OUT, label + '.png');
    await page.screenshot({ path: file, fullPage: true });
    await context.close();
    return { file, overflow };
}

(async () => {
    /* A sale that does not reconcile would print a sheet that does not reconcile:
       subtotal - discount + tax + fee must equal the stored total. */
    for (const [type, sale] of Object.entries(TYPES)) {
        const sum = Math.round((sale.subtotal - sale.discount + sale.tax + (sale.deliveryFee || 0)) * 100) / 100;
        check(`fixture ${type} reconciles (${sale.subtotal} - ${sale.discount} + ${sale.tax} + ${sale.deliveryFee || 0} = ${sum})`, Math.abs(sum - sale.total) < 0.01, `total is ${sale.total}`);
    }
    fs.mkdirSync(OUT, { recursive: true });
    const server = await serve();
    const base = 'http://127.0.0.1:' + server.address().port;
    const browser = await chromium.launch({ headless: true, executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });

    for (const paper of [58, 80]) {
        for (const [type, sale] of Object.entries(TYPES)) {
            /* ── POS page: the receipt printed when the sale is closed ── */
            {
                const { context, page } = await newPage(browser, base, paper);
                await page.route('**/js/auth.js', r => r.fulfill({ body: '' }));
                await page.route('**/js/web-adapter.js', r => r.fulfill({ body: '' }));
                await page.addInitScript(s => { window.localStorage.setItem(s.id, JSON.stringify(s)); window.apiFetch = async () => ({ success: true }); }, sale);
                await page.goto(base + '/pos.html', { waitUntil: 'domcontentloaded' });
                await page.waitForTimeout(400);
                await page.evaluate(() => { window.__printed = null; window.printHtml = (html, opts) => { window.__printed = { html: String(html || ''), opts: opts || {} }; }; });
                const ok = await page.evaluate(id => typeof window.printStoredReceipt === 'function' && (window.printStoredReceipt(id), true), sale.id);
                await page.waitForTimeout(200);
                const printed = await page.evaluate(() => window.__printed);
                check(`pos.html builds a sheet for ${type} at ${paper}mm`, ok && printed && printed.html, printed ? printed.html.slice(0, 300) : 'no html captured');
                if (printed && printed.html) {
                    const { file, overflow } = await render(browser, printed.html, `pos-${type}-${paper}mm`);
                    check(`pos ${type} ${paper}mm fits the paper width`, overflow.scrollWidth <= overflow.clientWidth + 2, JSON.stringify(overflow));
                    check(`pos ${type} ${paper}mm table has ${paper === 58 ? 4 : 5} columns`, overflow.heads.length === (paper === 58 ? 4 : 5), JSON.stringify(overflow.heads));
                    check(`pos ${type} ${paper}mm numbers never wrap`, overflow.nowrap && !overflow.splitNumbers, JSON.stringify({ nowrap: overflow.nowrap, split: overflow.splitNumbers }));
                    check(`pos ${type} ${paper}mm headers never break mid-word`, overflow.headsSingleLine, JSON.stringify(overflow.headHeights));
                    check(`pos ${type} ${paper}mm item names keep whole words`, overflow.nameBreaks.length === 0, JSON.stringify(overflow.nameBreaks));
                    check(`pos ${type} ${paper}mm QR renders at ${paper === 58 ? 10 : 12}mm`, overflow.qrLoaded && Math.abs(overflow.qrMm - (paper === 58 ? 10 : 12)) <= 0.6, JSON.stringify({ mm: overflow.qrMm, loaded: overflow.qrLoaded }));
                    const qrSvg = (() => { const m = printed.html.match(/data:image\/svg\+xml;base64,([A-Za-z0-9+\/=]+)/); return m ? Buffer.from(m[1], 'base64').toString('utf8') : ''; })();
                    check(`pos ${type} ${paper}mm QR is the 29-module short-link code`, /viewBox="0 0 29 29"/.test(qrSvg), qrSvg.slice(0, 160));
                    if (type === 'dine_in') {
                        check(`pos dine_in ${paper}mm keeps the line discount`, paper === 58 ? overflow.tableText.includes('الخصم: 10.00') : overflow.tableText.includes('10.00'), overflow.tableText);
                    }
                    const text = await (async () => {
                        const c = await browser.newContext();
                        const p = await c.newPage();
                        await p.setContent(printed.html);
                        const t = await p.evaluate(() => document.body.innerText);
                        await c.close();
                        return t;
                    })();
                    const expect = {
                        delivery: ['توصيل', 'سارة محمد', '01001234567', 'المعادي - شارع ٩', 'عمارة ٥', 'دور ٢', 'شقة ٣', 'جنب صيدلية العزبي', 'الطيار', 'محمود الطيار'],
                        dine_in: ['صالة', 'طاولة ٤'],
                        take_away: ['تيك أواي']
                    }[type];
                    expect.forEach(word => check(`pos ${type} ${paper}mm prints "${word}"`, text.includes(word), text));
                    const forbidden = {
                        delivery: ['الطاولة', 'الويتر'],
                        dine_in: ['الطيار', 'الموبايل', 'العنوان'],
                        take_away: ['الطاولة', 'الطيار', 'الويتر', 'الموبايل', 'العنوان']
                    }[type];
                    forbidden.forEach(word => check(`pos ${type} ${paper}mm does not print "${word}"`, !text.includes(word), text));
                    check(`pos ${type} ${paper}mm tax label carries no false rate`, !/[٠0]٪|\(0%\)/.test(text), text);
                    check(`pos ${type} ${paper}mm prints the receipt number with the hash first`, printed.html.includes('dir="ltr">#' + sale.receiptNo), printed.html.slice(0, 400));
                    check(`pos ${type} ${paper}mm footer follows the sheet language`, text.includes('شكراً لزيارتكم'), text);
                    check(`pos ${type} ${paper}mm footer carries the brand and the QR`, text.includes('Tashgheel F&B') && printed.html.includes('data:image/svg+xml;base64'), text);
                    if (type === 'dine_in') {
                        check(`pos dine_in ${paper}mm prints the discounted total`, text.includes('228.00') && !text.includes('239.40'), text);
                        check(`pos dine_in ${paper}mm subtotal minus discount plus tax equals the total`, /210\.00/.test(text) && /-10\.00/.test(text) && /28\.00/.test(text) && /228\.00/.test(text), text);
                    }
                    fs.writeFileSync(path.join(OUT, `pos-${type}-${paper}mm.txt`), text);
                    results.push({ name: `screenshot ${file}`, ok: true });
                }
                await context.close();
            }

            /* ── Receipts page: reprinting a saved receipt ── */
            {
                const { context, page } = await newPage(browser, base, paper);
                await page.route('**/js/auth.js', r => r.fulfill({ body: '' }));
                await page.route('**/js/web-adapter.js', r => r.fulfill({ body: '' }));
                await page.addInitScript(s => {
                    window.apiFetch = async url => (String(url).includes('/sales/') ? s : { sales: [s] });
                }, sale);
                await page.goto(base + '/receipts.html', { waitUntil: 'domcontentloaded' });
                await page.waitForTimeout(400);
                await page.evaluate(() => { window.__printed = null; window.printHtml = (html, opts) => { window.__printed = { html: String(html || ''), opts: opts || {} }; }; });
                await page.evaluate(id => window.printStoredReceipt(id), sale.id);
                await page.waitForSelector('#receiptPrintModal .receipt-sheet', { timeout: 5000 });
                await page.click('#receiptPrintModal .do-print');
                await page.waitForTimeout(200);
                const printed = await page.evaluate(() => window.__printed);
                check(`receipts.html builds a sheet for ${type} at ${paper}mm`, printed && printed.html, printed ? printed.html.slice(0, 300) : 'no html captured');
                if (printed && printed.html) {
                    const { file, overflow } = await render(browser, printed.html, `receipts-${type}-${paper}mm`);
                    check(`receipts ${type} ${paper}mm fits the paper width`, overflow.scrollWidth <= overflow.clientWidth + 2, JSON.stringify(overflow));
                    check(`receipts ${type} ${paper}mm table has ${paper === 58 ? 4 : 5} columns`, overflow.heads.length === (paper === 58 ? 4 : 5), JSON.stringify(overflow.heads));
                    check(`receipts ${type} ${paper}mm numbers never wrap`, overflow.nowrap && !overflow.splitNumbers, JSON.stringify({ nowrap: overflow.nowrap, split: overflow.splitNumbers }));
                    check(`receipts ${type} ${paper}mm headers never break mid-word`, overflow.headsSingleLine, JSON.stringify(overflow.headHeights));
                    check(`receipts ${type} ${paper}mm item names keep whole words`, overflow.nameBreaks.length === 0, JSON.stringify(overflow.nameBreaks));
                    const c = await browser.newContext();
                    const p = await c.newPage();
                    await p.setContent(printed.html);
                    const text = await p.evaluate(() => document.body.innerText);
                    await c.close();
                    fs.writeFileSync(path.join(OUT, `receipts-${type}-${paper}mm.txt`), text);
                    const expect = {
                        delivery: ['توصيل', 'سارة محمد', '01001234567', 'المعادي - شارع ٩', 'الطيار', 'محمود الطيار'],
                        dine_in: ['صالة', 'طاولة ٤'],
                        take_away: ['تيك أواي']
                    }[type];
                    expect.forEach(word => check(`receipts ${type} ${paper}mm prints "${word}"`, text.includes(word), text));
                    const forbidden = {
                        delivery: ['الطاولة'],
                        dine_in: ['الطيار', 'العنوان'],
                        take_away: ['الطاولة', 'الطيار', 'الموبايل', 'العنوان']
                    }[type];
                    forbidden.forEach(word => check(`receipts ${type} ${paper}mm does not print "${word}"`, !text.includes(word), text));
                    results.push({ name: `screenshot ${file}`, ok: true });
                }
                await context.close();
            }
        }
    }

    /* ── Tax label: print the rate only when the sale carries one ── */
    for (const [label, appliedTaxes, mustHave] of [
        ['rate14', [{ id: 't1', name: 'ضريبة القيمة المضافة', percentage: 14, amount: 16.8 }], '(١٤٪)'],
        ['rate0', [{ id: 't1', name: 'ضريبة القيمة المضافة', percentage: 0, amount: 16.8 }], 'ضريبة القيمة المضافة:']
    ]) {
        const sale = Object.assign({}, TYPES.delivery, { id: 'REC-QA-TAX-' + label, appliedTaxes });
        const { context, page } = await newPage(browser, base, 58);
        await page.route('**/js/auth.js', r => r.fulfill({ body: '' }));
        await page.route('**/js/web-adapter.js', r => r.fulfill({ body: '' }));
        await page.addInitScript(s => { window.localStorage.setItem(s.id, JSON.stringify(s)); window.apiFetch = async () => ({ success: true }); }, sale);
        await page.goto(base + '/pos.html', { waitUntil: 'domcontentloaded' });
        await page.waitForTimeout(400);
        await page.evaluate(() => { window.__printed = null; window.printHtml = (html) => { window.__printed = { html: String(html || '') }; }; });
        await page.evaluate(id => window.printStoredReceipt(id), sale.id);
        await page.waitForTimeout(200);
        const printed = await page.evaluate(() => window.__printed);
        const c = await browser.newContext();
        const pp = await c.newPage();
        await pp.setContent(printed ? printed.html : '');
        const text = await pp.evaluate(() => document.body.innerText);
        await c.close();
        await context.close();
        check(`tax ${label}: prints "${mustHave}"`, text.includes(mustHave), text);
        check(`tax ${label}: prints the amount`, text.includes('16.80'), text);
        check(`tax ${label}: no false zero rate`, !/[(]\s*0\s*%\s*[)]|[(]\s*٠\s*٪\s*[)]/.test(text), text);
        if (label === 'rate14') {
            const { file } = await render(browser, printed.html, 'pos-tax-' + label + '-58mm');
            results.push({ name: `screenshot ${file}`, ok: true });
        }
    }

    /* ── Footer: a built-in default follows the sheet language, custom text does not ── */
    for (const [label, footer, mustHave, mustNot] of [
        ['default-en', 'THANK YOU FOR YOUR VISIT', 'شكراً لزيارتكم', 'THANK YOU FOR YOUR VISIT'],
        ['custom-en', 'Follow us on Instagram', 'Follow us on Instagram', '']
    ]) {
        const { context, page } = await newPage(browser, base, 58);
        await page.route('**/js/auth.js', r => r.fulfill({ body: '' }));
        await page.route('**/js/web-adapter.js', r => r.fulfill({ body: '' }));
        await page.addInitScript(({ sale, footer }) => {
            window.localStorage.setItem(sale.id, JSON.stringify(sale));
            window.localStorage.setItem('footerMessage', footer);
            window.apiFetch = async () => ({ success: true });
        }, { sale: TYPES.take_away, footer });
        await page.goto(base + '/pos.html', { waitUntil: 'domcontentloaded' });
        await page.waitForTimeout(400);
        await page.evaluate(() => { window.__printed = null; window.printHtml = (html) => { window.__printed = { html: String(html || '') }; }; });
        await page.evaluate(id => window.printStoredReceipt(id), TYPES.take_away.id);
        await page.waitForTimeout(200);
        const printed = await page.evaluate(() => window.__printed);
        const c = await browser.newContext();
        const pp = await c.newPage();
        await pp.setContent(printed ? printed.html : '');
        const text = await pp.evaluate(() => document.body.innerText);
        await c.close();
        await context.close();
        check(`footer ${label}: prints "${mustHave}"`, text.includes(mustHave), text);
        if (mustNot) check(`footer ${label}: does not print "${mustNot}"`, !text.includes(mustNot), text);
    }

    await browser.close();
    await new Promise(r => server.close(r));

    const bad = results.filter(r => !r.ok);
    results.forEach(r => console.log((r.ok ? 'PASS ' : 'FAIL ') + r.name));
    console.log('\n' + (results.length - bad.length) + '/' + results.length + ' checks passed');
    if (bad.length) { console.log('\nFAILED:'); bad.forEach(b => console.log('--- ' + b.name + '\n' + b.extra)); process.exit(1); }
})().catch(e => { console.error(e); process.exit(1); });
