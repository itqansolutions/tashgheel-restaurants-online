/**
 * License Crypto Module (client)
 *
 * Minting and validating a license key needs the signing secret, and the secret
 * lives only on the server (LICENSE_SECRET). This file used to carry that secret,
 * which meant every visitor could mint keys with it. It no longer can: both calls
 * go to the server, which refuses without a configured secret.
 *
 *   generateKey  POST /api/super-admin/license/generate  (super admin session)
 *   validateKey  POST /api/license/verify                (signed-in user)
 */

const LicenseCrypto = {
    generateKey: async function (payload) {
        try {
            const secret = localStorage.getItem('superAdminSecret');
            if (!secret) return null;
            const res = await fetch('/api/super-admin/license/generate', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'x-super-admin-secret': secret },
                body: JSON.stringify(payload || {})
            });
            const data = await res.json().catch(function () { return {}; });
            if (!res.ok || !data.key) {
                console.error('Key Gen Failed:', data.msg || res.status);
                return null;
            }
            return data.key;
        } catch (e) {
            console.error('Key Gen Failed:', e);
            return null;
        }
    },

    validateKey: async function (keyString, currentMachineId) {
        try {
            if (!keyString) return { valid: false, error: 'Empty Key' };
            const res = await fetch('/api/license/verify', {
                method: 'POST',
                credentials: 'include',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ key: keyString, machineId: currentMachineId })
            });
            const data = await res.json().catch(function () { return {}; });
            if (!res.ok) return { valid: false, error: data.error || data.msg || 'License check failed' };
            return data;
        } catch (e) {
            console.error('Validation Error:', e);
            return { valid: false, error: 'System Error' };
        }
    }
};

// Export to window
window.LicenseCrypto = LicenseCrypto;
