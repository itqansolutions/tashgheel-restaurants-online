/* Probe 2: faithful 58mm layout, tight size sweep, camera-ish decode.
 *
 * Renders the real delivery receipt print HTML with the layout viewport set to
 * the paper width (what a 58mm thermal printer actually lays out into), swaps
 * the footer QR for each candidate size, screenshots the QR at 203 dpi (the
 * printer's real resolution), and leaves crops for the Python decoder.
 *
 * Run: node tests/qr-size-probe2.cjs
 */
const { chromium } = require('playwright-core');
const http = require('http');
const fs = require('fs');
const path = require('path');
const QR = require('qrcode');

const ROOT = process.cwd();
const OUT = '/tmp/qrprobe2';
const DPI = 203;
const DSF = DPI / 96;
const MM2PX = mm => mm / 25.4 * 96;

const SALE = {
    id: 'REC-QA-DELIVERY', receiptNo: '0012', orderType: 'delivery', method: 'cash',
    date: '2026-12-09T15:40:00.000Z', cashier: 'أحمد', salesman: 'محمود الطيار',
    customer: { name: 'سارة محمد', mobile: '01001234567', address: { area: 'المعادي', street: 'شارع ٩', building: '٥', floor: '٢', apt: '٣', extra: 'جنب صيدلية العزبي' } },
    items: [{ name: 'CHICKEN SHISH TAWOUK', qty: 2, price: 60 }],
    subtotal: 120, discount: 0, tax: 16.8, deliveryFee: 15, total: 151.8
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

async function qrDataUri(url, ecc, margin) {
    const q = QR.create(url, { errorCorrectionLevel: ecc });
    const svg = await QR.toString(url, { type: 'svg', errorCorrectionLevel: ecc, margin: margin, color: { dark: '#000000', light: '#ffffff' } });
    return { uri: 'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64'), version: q.version, modules: q.modules.size, total: q.modules.size + margin * 2 };
}

async function capturePrintHtml(browser, base, paper) {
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
    await page.addInitScript(s => { window.localStorage.setItem(s.id, JSON.stringify(s)); window.apiFetch = async () => ({ success: true }); }, SALE);
    await page.goto(base + '/pos.html', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(400);
    await page.evaluate(() => { window.__printed = null; window.printHtml = (html, opts) => { window.__printed = { html: String(html || ''), opts: opts || {} }; }; });
    await page.evaluate(id => window.printStoredReceipt(id), SALE.id);
    await page.waitForTimeout(250);
    const printed = await page.evaluate(() => window.__printed);
    await context.close();
    return printed && printed.html;
}

(async () => {
    fs.rmSync(OUT, { recursive: true, force: true });
    fs.mkdirSync(OUT, { recursive: true });
    const server = await serve();
    const base = 'http://127.0.0.1:' + server.address().port;
    const browser = await chromium.launch({ headless: true, executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });

    const html58 = await capturePrintHtml(browser, base, 58);
    fs.writeFileSync(path.join(OUT, 'sheet58.html'), html58 || '');
    if (!html58) { console.log('NO HTML CAPTURED'); process.exit(1); }

    const cands = [];
    for (const ecc of ['L', 'M']) cands.push({ ecc, margin: 2, ...(await qrDataUri('https://itqansolutions.org/fb', ecc, 2)) });
    fs.writeFileSync(path.join(OUT, 'candidates.json'), JSON.stringify(cands.map(c => ({ ecc: c.ecc, margin: c.margin, version: c.version, modules: c.modules, total: c.total })), null, 2));

    const sizes = [7, 7.5, 8, 8.5, 9, 9.5, 10, 11, 12, 15];
    const rows = [];
    for (const cand of cands) {
        for (const size of sizes) {
            const tag = `${cand.ecc}_m${cand.margin}_${String(size).replace('.', 'p')}mm`;
            const context = await browser.newContext({ viewport: { width: Math.round(MM2PX(58)), height: 1400 }, deviceScaleFactor: DSF });
            const page = await context.newPage();
            await page.setContent(html58, { waitUntil: 'load' });
            await page.emulateMedia({ media: 'print' });
            const metrics = await page.evaluate(({ uri, size }) => {
                const img = document.querySelector('img[src^="data:image/svg"]');
                img.setAttribute('src', uri);
                img.style.width = size + 'mm';
                img.style.height = size + 'mm';
                const sheet = document.querySelector('.receipt-sheet') || document.body;
                const footer = img.parentElement;
                const lines = [...footer.querySelectorAll('div')].filter(d => d.children.length === 0);
                const brand = lines.find(d => /Tashgheel/.test(d.textContent));
                const hint = lines.find(d => /امسح/.test(d.textContent));
                const px2mm = v => Math.round(v / 96 * 25.4 * 100) / 100;
                const bodyP = [...sheet.querySelectorAll('p')].find(p => p.getBoundingClientRect().height > 0);
                return {
                    sheetMm: px2mm(sheet.getBoundingClientRect().width),
                    sheetScroll: px2mm(sheet.scrollWidth),
                    qrMm: px2mm(img.getBoundingClientRect().width),
                    brandMm: brand ? px2mm(brand.getBoundingClientRect().height) : null,
                    hintMm: hint ? px2mm(hint.getBoundingClientRect().height) : null,
                    rowMm: px2mm(footer.getBoundingClientRect().height),
                    bodyFontMm: bodyP ? Math.round(parseFloat(getComputedStyle(bodyP).fontSize) / 96 * 25.4 * 100) / 100 : null,
                    bodyLineMm: bodyP ? px2mm(bodyP.getBoundingClientRect().height) : null
                };
            }, { uri: cand.uri, size });
            await page.waitForTimeout(100);
            const box = await page.evaluate(() => {
                const img = document.querySelector('img[src^="data:image/svg"]');
                const b = img.getBoundingClientRect();
                return { x: b.x, y: b.y, width: b.width, height: b.height };
            });
            const pad = 5;
            await page.screenshot({ path: path.join(OUT, `qr_${tag}.png`), clip: { x: Math.max(0, box.x - pad), y: Math.max(0, box.y - pad), width: box.width + pad * 2, height: box.height + pad * 2 } });
            if (cand.ecc === 'L' && size === 10) await page.screenshot({ path: path.join(OUT, 'sheet58_10mm.png'), fullPage: true });
            if (cand.ecc === 'L' && size === 15) await page.screenshot({ path: path.join(OUT, 'sheet58_15mm.png'), fullPage: true });
            rows.push({ tag, ecc: cand.ecc, size, ...metrics });
            await context.close();
        }
    }
    fs.writeFileSync(path.join(OUT, 'rows.json'), JSON.stringify(rows, null, 2));
    const m = rows[0];
    console.log('layout at 58mm:', JSON.stringify({ sheetMm: m.sheetMm, bodyFontMm: m.bodyFontMm, bodyLineMm: m.bodyLineMm, brandMm: m.brandMm, hintMm: m.hintMm }));
    for (const r of rows) console.log(r.tag.padEnd(14), 'qr', r.qrMm, 'row', r.rowMm, 'sheet', r.sheetMm, 'scroll', r.sheetScroll);
    await browser.close();
    server.close();
})().catch(e => { console.error(e); process.exit(1); });
