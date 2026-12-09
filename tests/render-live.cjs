/* Render a captured print HTML at a true paper width and 203 dpi. */
const { chromium } = require('playwright-core');
const fs = require('fs');
const path = require('path');

const file = process.argv[2];
const paper = Number(process.argv[3] || 58);
const out = process.argv[4];
const MM2PX = mm => mm / 25.4 * 96;

(async () => {
    const html = fs.readFileSync(file, 'utf8');
    const browser = await chromium.launch({ headless: true, executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
    const context = await browser.newContext({ viewport: { width: Math.round(MM2PX(paper)), height: 1600 }, deviceScaleFactor: 203 / 96 });
    const page = await context.newPage();
    await page.setContent(html, { waitUntil: 'load' });
    await page.emulateMedia({ media: 'print' });
    await page.waitForTimeout(300);
    const info = await page.evaluate(() => {
        const root = document.querySelector('.receipt-container') || document.body;
        const px2mm = v => Math.round(v / 96 * 25.4 * 100) / 100;
        return { widthMm: px2mm(root.getBoundingClientRect().width), scrollW: root.scrollWidth, clientW: root.clientWidth, text: document.body.innerText };
    });
    await page.screenshot({ path: out, fullPage: true });
    console.log(JSON.stringify({ widthMm: info.widthMm, overflow: info.scrollW - info.clientW, out }, null, 0));
    fs.writeFileSync(out.replace(/\.png$/, '.txt'), info.text);
    await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
