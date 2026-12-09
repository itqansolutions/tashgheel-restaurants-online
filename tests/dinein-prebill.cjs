/* The dine-in pre-bill (فاتورة مبدئية): order type, table, and the paper width
 * it is laid out for. Renders the real dine-in page with a stubbed order, calls
 * the pre-bill, then lays the produced document out in print media at 58mm and
 * 80mm and screenshots it into /downloads/fb-receipts/.
 *
 * Run: node tests/dinein-prebill.cjs
 */
const { chromium } = require('playwright-core');
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = process.cwd();
const OUT = '/downloads/fb-receipts';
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

const ORDER = {
    id: 'order-qa-1', tableId: 'table-qa-1', tableName: 'طاولة ٤', status: 'open', version: 1, isLocked: false,
    items: [
        { lineId: 'l1', name: 'مشوي مشكل', qty: 1, price: 210, kitchenStatus: 'pending', note: '' },
        { lineId: 'l2', name: 'سلطة فتوش', qty: 2, price: 45, kitchenStatus: 'pending', note: '' }
    ]
};

const results = [];
function check(name, cond, extra) { results.push({ name, ok: !!cond, extra: cond ? '' : String(extra || '').slice(0, 800) }); }

(async () => {
    fs.mkdirSync(OUT, { recursive: true });
    const server = await serve();
    const base = 'http://127.0.0.1:' + server.address().port;
    const browser = await chromium.launch({ headless: true, executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });

    for (const paper of [58, 80]) {
        const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, timezoneId: 'Africa/Cairo' });
        await context.addInitScript(({ paper, order }) => {
            localStorage.setItem('pos_language', 'ar');
            localStorage.setItem('paperWidth', String(paper));
            localStorage.setItem('shopName', 'مطعم التجربة');
            window.__popup = null;
            window.open = () => ({
                document: { write(html) { window.__popup = String(html || ''); }, close() {} },
                focus() {}, print() {}
            });
            window.apiFetch = async (url, opts) => {
                const u = String(url);
                if (u.includes('/taxes')) return [{ name: 'ضريبة القيمة المضافة', percentage: 14, enabled: true, orderTypes: ['dine_in'] }];
                if (u === '/tables' || u.endsWith('/tables')) return [{ id: 'table-qa-1', name: 'طاولة ٤', code: 'QA4', capacity: 4, status: 'occupied', activeOrderId: order.id }];
                if (u.includes('/orders/table/')) return order;
                if (u.includes('/lock')) return { success: true };
                if (u.match(/\/orders\/[^/]+$/)) return order;
                if (u.includes('/products')) return [];
                return { success: true };
            };
        }, { paper, order: ORDER });
        const page = await context.newPage();
        page.on('pageerror', e => console.log('pageerror:', e.message.slice(0, 200)));
        await page.route('**/js/auth.js', r => r.fulfill({ body: '' }));
        await page.route('**/js/web-adapter.js', r => r.fulfill({ body: '' }));
        await page.goto(base + '/dine-in.html', { waitUntil: 'domcontentloaded' });
        await page.waitForTimeout(500);
        await page.evaluate(() => window.DineIn.openTable('table-qa-1', 'طاولة ٤'));
        await page.waitForTimeout(400);
        await page.evaluate(() => window.DineIn.printReceiptPreview());
        await page.waitForTimeout(500);
        const doc = await page.evaluate(() => window.__popup);
        check(`pre-bill produced a document at ${paper}mm`, doc && doc.length > 200, doc);

        if (doc) {
            const renderContext = await browser.newContext({ viewport: { width: 420, height: 800 }, deviceScaleFactor: 4 });
            const renderPage = await renderContext.newPage();
            await renderPage.setContent(doc, { waitUntil: 'load' });
            await renderPage.emulateMedia({ media: 'print' });
            await renderPage.waitForTimeout(200);
            const info = await renderPage.evaluate(() => {
                const body = document.body;
                return { scrollWidth: body.scrollWidth, clientWidth: body.clientWidth, text: body.innerText, pageSize: getComputedStyle(document.body).getPropertyValue('--x') };
            });
            await renderPage.screenshot({ path: path.join(OUT, `dinein-prebill-${paper}mm.png`), fullPage: true });
            await renderContext.close();

            fs.writeFileSync(path.join(OUT, `dinein-prebill-${paper}mm.txt`), info.text);
            check(`pre-bill ${paper}mm shows the order type`, info.text.includes('صالة'), info.text);
            check(`pre-bill ${paper}mm shows the table`, info.text.includes('الطاولة') && info.text.includes('طاولة ٤'), info.text);
            check(`pre-bill ${paper}mm has no delivery data`, !info.text.includes('الطيار') && !info.text.includes('العنوان'), info.text);
            check(`pre-bill ${paper}mm fits the paper`, info.scrollWidth <= info.clientWidth + 2, JSON.stringify({ w: info.scrollWidth, c: info.clientWidth }));
            check(`pre-bill ${paper}mm asks for the ${paper}mm page size`, doc.includes(`size: ${paper}mm 297mm`) || doc.includes(`@page { size: ${paper}mm`), doc.slice(0, 400));
            check(`pre-bill ${paper}mm uses the shop name`, info.text.includes('مطعم التجربة'), info.text);
        }
        await context.close();
    }

    await browser.close();
    await new Promise(r => server.close(r));
    const bad = results.filter(r => !r.ok);
    results.forEach(r => console.log((r.ok ? 'PASS ' : 'FAIL ') + r.name));
    console.log('\n' + (results.length - bad.length) + '/' + results.length + ' checks passed');
    if (bad.length) { bad.forEach(b => console.log('--- ' + b.name + '\n' + b.extra)); process.exit(1); }
})().catch(e => { console.error(e); process.exit(1); });
