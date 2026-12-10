// License key signing and validation, server-side only.
//
// The signing secret never leaves the server. It comes from LICENSE_SECRET with no
// fallback, because this repository is public and a shipped secret signs nothing.
// If the variable is missing the callers refuse (503) instead of signing with a
// known key. Nothing in the app gates on a license today, so an absent secret
// cannot lock anyone out of the till.
//
// The key format is unchanged from the old browser module:
//   base64( signature + "." + encryptedPayload )
//   signature = djb2 hex of (encryptedPayload + secret)
//   encryptedPayload = XOR of the UTF-8 payload bytes with the secret, base64

const SECRET = (process.env.LICENSE_SECRET || '').trim();

function isConfigured() {
    return Boolean(SECRET);
}

function hashString(str) {
    let hash = 5381;
    for (let i = 0; i < str.length; i++) {
        hash = ((hash << 5) + hash) + str.charCodeAt(i);
    }
    return (hash >>> 0).toString(16);
}

function encryptString(text, key) {
    const bytes = Buffer.from(text, 'utf8');
    const out = Buffer.alloc(bytes.length);
    for (let i = 0; i < bytes.length; i++) {
        out[i] = bytes[i] ^ key.charCodeAt(i % key.length);
    }
    return out.toString('base64');
}

function decryptString(encoded, key) {
    try {
        const bytes = Buffer.from(encoded, 'base64');
        const out = Buffer.alloc(bytes.length);
        for (let i = 0; i < bytes.length; i++) {
            out[i] = bytes[i] ^ key.charCodeAt(i % key.length);
        }
        return out.toString('utf8');
    } catch (e) {
        return null;
    }
}

function generateKey(payload) {
    if (!isConfigured()) throw new Error('LICENSE_SECRET is not set');
    const enriched = Object.assign({}, payload, {
        _salt: require('crypto').randomBytes(6).toString('hex'),
        _gen: Date.now()
    });
    const encrypted = encryptString(JSON.stringify(enriched), SECRET);
    const signature = hashString(encrypted + SECRET);
    return Buffer.from(signature + '.' + encrypted, 'utf8').toString('base64');
}

function validateKey(keyString, currentMachineId) {
    if (!isConfigured()) return { valid: false, error: 'License signing is not configured' };
    try {
        if (!keyString) return { valid: false, error: 'Empty Key' };

        const cleaned = String(keyString).replace(/\s/g, '');
        const decoded = Buffer.from(cleaned, 'base64').toString('utf8');
        const parts = decoded.split('.');
        if (parts.length !== 2) return { valid: false, error: 'Invalid Key Structure' };

        const signature = parts[0];
        const encrypted = parts[1];

        if (hashString(encrypted + SECRET) !== signature) {
            return { valid: false, error: 'Invalid Signature (Tampered)' };
        }

        const jsonStr = decryptString(encrypted, SECRET);
        if (!jsonStr) return { valid: false, error: 'Decryption Failed' };

        let payload;
        try {
            payload = JSON.parse(jsonStr);
        } catch (e) {
            return { valid: false, error: 'Corrupt License Data' };
        }

        if (currentMachineId && String(payload.mid || '').trim() !== String(currentMachineId).trim()) {
            return { valid: false, error: 'Machine ID Mismatch', payload };
        }

        const now = Date.now();
        let daysLeft = 9999; // lifetime
        if (payload.type === 'TRIAL' || payload.type === 'FULL_TIME') {
            const expiry = Number(payload._gen || 0) + Number(payload.days || 0) * 24 * 60 * 60 * 1000;
            daysLeft = Math.ceil((expiry - now) / (1000 * 60 * 60 * 24));
            if (now > expiry) return { valid: false, error: 'License Expired', payload, daysLeft };
        }

        return { valid: true, payload, daysLeft };
    } catch (e) {
        return { valid: false, error: 'Validation Error' };
    }
}

module.exports = { isConfigured, generateKey, validateKey };
