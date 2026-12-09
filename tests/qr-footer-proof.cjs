/* Proof: the finished footer, printed on a real 58mm sheet at 203 dpi.
 *
 * Renders the real delivery receipt print HTML with the layout viewport at the
 * paper width, screenshots the whole sheet at the printer's own 203 dpi, and
 * crops the QR so the decoder can read it out of the printed pixels.
 *
 * Run: node tests/qr-footer-proof.cjs
 */
const { chromium } = require('playwright-core');
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = process.cwd();
const OUT = '/downloads/fb-receipts';
const DPI = 203;
const DSF = DPI / 96;
const MM2PX = mm => mm / 25.4 * 96;

const SALES = {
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

async function capturePrintHtml(browser, base, sale, paper) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, timezoneId: 'Africa/Cairo', deviceScaleFactor: 2 });
    await context.addInitScript(({ paper }) => {
        localStorage.setItem('pos_language', 'ar');
        localStorage.setItem('paperWidth', String(paper));
        localStorage.setItem('shopName', 'مطعم التجربة');
        localStorage.setItem('shopAddress', '١٢ شارع الجيش - القاهرة');
        localStorage.setItem('footerMessage', 'شكراً لزيارتكم');
        window.__printed = null;
    }, { paper });
    const page = await context.newPage();
    await page.route('**/js/auth.js', r => r.fulfill({ body: '' }));
    await page.route('**/js/web-adapter.js', r => r.fulfill({ body: '' }));
    await page.addInitScript(s => { window.localStorage.setItem(s.id, JSON.stringify(s)); window.apiFetch = async () => ({ success: true }); }, sale);
    await page.goto(base + '/pos.html', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(400);
    await page.evaluate(() => { window.__printed = null; window.printHtml = (html, opts) => { window.__printed = { html: String(html || ''), opts: opts || {} }; }; });
    await page.evaluate(id => window.printStoredReceipt(id), sale.id);
    await page.waitForTimeout(250);
    const printed = await page.evaluate(() => window.__printed);
    await context.close();
    return printed && printed.html;
}

(async () => {
    fs.mkdirSync(OUT, { recursive: true });
    const server = await serve();
    const base = 'http://127.0.0.1:' + server.address().port;
    const browser = await chromium.launch({ headless: true, executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
    const report = {};

    for (const paper of [58, 80]) {
        for (const [type, sale] of Object.entries(SALES)) {
            const html = await capturePrintHtml(browser, base, sale, paper);
            const context = await browser.newContext({ viewport: { width: Math.round(MM2PX(paper)), height: 1600 }, deviceScaleFactor: DSF });
            const page = await context.newPage();
            await page.setContent(html, { waitUntil: 'load' });
            await page.emulateMedia({ media: 'print' });
            await page.waitForTimeout(200);
            const metrics = await page.evaluate(() => {
                const img = document.querySelector('img[src^="data:image/svg"]');
                const sheet = document.querySelector('.receipt-sheet') || document.body;
                const footer = img.parentElement;
                const lines = [...footer.querySelectorAll('div')].filter(d => d.children.length === 0);
                const brand = lines.find(d => /Tashgheel/.test(d.textContent));
                const hint = lines.find(d => /امسح/.test(d.textContent));
                const px2mm = v => Math.round(v / 96 * 25.4 * 100) / 100;
                const b = img.getBoundingClientRect();
                return {
                    sheetMm: px2mm(sheet.getBoundingClientRect().width),
                    overflowPx: sheet.scrollWidth - sheet.clientWidth,
                    qrMm: px2mm(b.width),
                    qrBox: { x: b.x, y: b.y, width: b.width, height: b.height },
                    brandMm: brand ? px2mm(brand.getBoundingClientRect().height) : null,
                    hintMm: hint ? px2mm(hint.getBoundingClientRect().height) : null,
                    rowMm: px2mm(footer.getBoundingClientRect().height),
                    hintVisible: hint ? hint.getBoundingClientRect().height > 0 : false
                };
            });
            const tag = `footer-${type}-${paper}mm`;
            await page.screenshot({ path: path.join(OUT, `${tag}-sheet.png`), fullPage: true });
            const b = metrics.qrBox;
            const pad = 5;
            await page.screenshot({ path: path.join(OUT, `${tag}-qr.png`), clip: { x: Math.max(0, b.x - pad), y: Math.max(0, b.y - pad), width: b.width + pad * 2, height: b.height + pad * 2 } });
            report[tag] = metrics;
            await context.close();
        }
    }
    fs.writeFileSync(path.join(OUT, 'footer-metrics.json'), JSON.stringify(report, null, 2));
    for (const [k, v] of Object.entries(report)) console.log(k.padEnd(28), 'qr', v.qrMm, 'mm | row', v.rowMm, 'mm | brand', v.brandMm, '| hint', v.hintMm, '| sheet', v.sheetMm, '| overflow', v.overflowPx, 'px | hint shown', v.hintVisible);
    await browser.close();
    server.close();
})().catch(e => { console.error(e); process.exit(1); });
