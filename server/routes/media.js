/**
 * Menu images: upload and serve.
 *
 * A menu item stores a plain image URL (`product.image`), and every screen
 * already renders that string: POS tiles, the menu page, the public store and
 * the aggregator feed. So an upload only has to produce a URL.
 *
 * The app has no object storage, and the Railway container disk is wiped on
 * every deploy, so the bytes live in Postgres in the existing Data table under
 * a private "media" namespace. That namespace is not a tenant: /data/list only
 * returns the caller's own tenant keys, so uploads never leak into the app's
 * data sync or the browser's local cache.
 */
const express = require('express');
const crypto = require('crypto');
const prisma = require('../prisma');

const MEDIA_NAMESPACE = 'media';
const KEY_PREFIX = 'media/';
const MAX_BYTES = 3 * 1024 * 1024;
const ID_PATTERN = /^[a-f0-9]{32}$/;

// Accept only raster formats a browser can decode safely. SVG is rejected on
// purpose: it can carry script and would be served from the app's own origin.
const SIGNATURES = [
    {
        mime: 'image/jpeg',
        matches: b => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff
    },
    {
        mime: 'image/png',
        matches: b => b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47
    },
    {
        mime: 'image/webp',
        matches: b => b.length > 12 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP'
    }
];

const DATA_URL = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/;

function sniffMime(buffer) {
    const hit = SIGNATURES.find(sig => sig.matches(buffer));
    return hit ? hit.mime : null;
}

function decodeDataUrl(dataUrl) {
    const match = DATA_URL.exec(String(dataUrl || '').trim());
    if (!match) {
        const error = new Error('UNSUPPORTED_IMAGE');
        error.status = 400;
        throw error;
    }
    const buffer = Buffer.from(match[2], 'base64');
    const mime = sniffMime(buffer);
    if (!mime) {
        const error = new Error('UNSUPPORTED_IMAGE');
        error.status = 400;
        throw error;
    }
    if (buffer.length > MAX_BYTES) {
        const error = new Error('IMAGE_TOO_LARGE');
        error.status = 413;
        throw error;
    }
    if (buffer.length === 0) {
        const error = new Error('EMPTY_IMAGE');
        error.status = 400;
        throw error;
    }
    return { buffer, mime };
}

function publicUrl(req, id) {
    return `${req.protocol}://${req.get('host')}/api/media/${id}`;
}

// --- Public read ----------------------------------------------------------
const serve = express.Router();

serve.get('/:id', async (req, res) => {
    const { id } = req.params;
    if (!ID_PATTERN.test(String(id))) return res.status(404).end();
    try {
        const doc = await prisma.data.findUnique({
            where: { key_tenantId: { key: KEY_PREFIX + id, tenantId: MEDIA_NAMESPACE } }
        });
        if (!doc || !doc.value) return res.status(404).end();
        const stored = typeof doc.value === 'string' ? JSON.parse(doc.value) : doc.value;
        if (!stored || !stored.data) return res.status(404).end();
        const buffer = Buffer.from(stored.data, 'base64');
        res.set({
            'Content-Type': stored.mime || 'application/octet-stream',
            'Content-Length': String(buffer.length),
            'Cache-Control': 'public, max-age=31536000, immutable',
            'X-Content-Type-Options': 'nosniff',
            'Content-Security-Policy': "default-src 'none'"
        });
        return res.send(buffer);
    } catch (err) {
        console.error('Media read error:', err.message);
        return res.status(500).end();
    }
});

// --- Upload (mounted behind auth + roleGuard) -----------------------------
const upload = express.Router();

upload.post('/product-image', async (req, res) => {
    try {
        const { buffer, mime } = decodeDataUrl(req.body && req.body.dataUrl);
        const id = crypto.randomBytes(16).toString('hex');
        const value = JSON.stringify({
            mime,
            size: buffer.length,
            data: buffer.toString('base64'),
            tenantId: req.tenantId || null,
            createdAt: new Date().toISOString()
        });
        await prisma.data.create({
            data: { key: KEY_PREFIX + id, tenantId: MEDIA_NAMESPACE, value }
        });
        return res.json({ success: true, url: publicUrl(req, id), size: buffer.length, mime });
    } catch (err) {
        const status = err.status || 500;
        if (status >= 500) console.error('Media upload error:', err.message);
        return res.status(status).json({ success: false, error: err.message });
    }
});

module.exports = { serve, upload, MAX_BYTES };
