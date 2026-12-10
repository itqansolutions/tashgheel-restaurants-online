// Ali Karam POS System - Enhanced Authentication & Security
// Compatible with Windows 7+ browsers and works fully offline
// Includes one-time license activation system

// Ali Karam POS System - Enhanced Authentication & Security
// Compatible with Windows 7+ browsers and works fully offline
// Includes one-time license activation system

// Enhanced Security System
window.DataCache = window.DataCache || {};

// Migration & Initialization
/* In the browser the cached session was never checked against the server: whatever
 * role happened to sit in localStorage decided the menu, and it stayed there. A till
 * that had been signed in as the admin once kept showing the admin's menu to whoever
 * used it next. Ask the server who this cookie belongs to and write that answer back,
 * so the session on screen is always the session the server recognises. */
/* A refused screen used to open a browser alert in English, with the site address
 * printed above it, and then jump. The cashier now reads the sentence in the app's own
 * words, naming the screen and who can grant it, and the redirect follows on its own. */
function showPageRefusal(page, target) {
    const info = window.pageRefusalInfo ? window.pageRefusalInfo(page) : null;
    const ar = !!info && info.lang === 'ar';
    const text = info ? info.text : 'This page is not on your account. Ask the manager if you need it.';
    const go = function () { try { window.location.href = target; } catch (e) { } };
    try {
        const wrap = document.createElement('div');
        wrap.setAttribute('dir', ar ? 'rtl' : 'ltr');
        wrap.style.cssText = 'position:fixed;inset:0;z-index:2147483647;background:rgba(15,23,42,.55);display:flex;align-items:center;justify-content:center;padding:24px;';
        const card = document.createElement('div');
        card.style.cssText = 'background:#fff;border-radius:16px;max-width:460px;width:100%;padding:24px;box-shadow:0 20px 50px rgba(0,0,0,.3);font-family:Inter,system-ui,sans-serif;';
        const head = document.createElement('div');
        head.style.cssText = 'font-size:15px;font-weight:700;color:#0f172a;margin-bottom:8px;';
        head.textContent = info ? info.title : 'This page is not available';
        const body = document.createElement('p');
        body.style.cssText = 'font-size:14px;color:#475569;margin:0 0 18px;line-height:1.7;';
        body.textContent = text;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.textContent = ar ? 'رجوع' : 'Back';
        btn.style.cssText = 'padding:10px 18px;border:0;border-radius:9999px;background:#eff6ff;color:#1d4ed8;font-size:14px;font-weight:700;cursor:pointer;';
        btn.onclick = go;
        card.appendChild(head);
        card.appendChild(body);
        card.appendChild(btn);
        wrap.appendChild(card);
        (document.body || document.documentElement).appendChild(wrap);
        setTimeout(go, 6000);
    } catch (e) {
        go();
    }
}

async function askServerSession() {
    try {
        const ask = () => fetch('/api/auth/me', {
            credentials: 'include',
            headers: { 'Cache-Control': 'no-cache' }
        });
        let res = await ask();
        /* The access cookie is short-lived. A refused check means "expired" far more
         * often than "somebody else", so refresh once before believing it. */
        if (res.status === 401) {
            try {
                await fetch('/api/auth/refresh', { credentials: 'include' });
                res = await ask();
            } catch (e) {}
        }
        if (!res.ok) return null;
        const me = await res.json();
        if (!me || !me.username) return null;
        return me;
    } catch (e) {
        console.warn('Session check skipped:', e && e.message);
        return null;
    }
}

/* Same account, same role, same pages: no need to write the session again. A
 * cashier's save is refused, and a refusal in the console reads like a fault. */
function sessionMatches(a, b) {
    if (!a || !b) return false;
    if (String(a.username || '') !== String(b.username || '')) return false;
    if (String(a.role || '').toLowerCase() !== String(b.role || '').toLowerCase()) return false;
    return JSON.stringify(a.allowedPages || []) === JSON.stringify(b.allowedPages || []);
}

async function verifyWebSession() {
    const me = await askServerSession();
    if (!me) return null;
    if (!sessionMatches(EnhancedSecurity.getSecureData('session'), me)) {
        await EnhancedSecurity.storeSecureData('session', me);
    }
    try { window.dispatchEvent(new CustomEvent('instinct-session-ready', { detail: { user: me } })); } catch (e) {}
    return me;
}

async function initializeDataSystem() {
    // 🟢 1️⃣ CRITICAL FIX: Prevent Overlay Creation on Login Page
    const isLoginPage = !!document.getElementById('loginForm');
    if (isLoginPage) {
        console.log('🔐 Login page Detected -> Skipping data system & overlay completely.');
        return;
    }

    // Inject or Repair Loading Toast (Non-intrusive)
    let overlay = document.getElementById('loadingOverlay');
    if (!overlay) {
        overlay = document.createElement('div');
        overlay.id = 'loadingOverlay';
        document.body.appendChild(overlay);

        // Inject Toast Styles
        const style = document.createElement('style');
        style.textContent = `
            #loadingOverlay {
                position: fixed;
                bottom: 24px;
                right: 24px;
                background: rgba(15, 23, 42, 0.9); /* Slate-900 */
                color: white;
                padding: 12px 20px;
                border-radius: 12px;
                display: flex;
                align-items: center;
                gap: 12px;
                box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.1), 0 2px 4px -1px rgba(0, 0, 0, 0.06);
                z-index: 9999;
                opacity: 0;
                transform: translateY(20px);
                transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1);
                pointer-events: none; /* Non-blocking */
                border: 1px solid rgba(255,255,255,0.1);
                backdrop-filter: blur(8px);
            }
            #loadingOverlay.active {
                opacity: 1;
                transform: translateY(0);
            }
            .loader-spinner {
                width: 18px;
                height: 18px;
                border: 2px solid rgba(255,255,255,0.3);
                border-radius: 50%;
                border-top-color: #fff;
                animation: spin 0.8s linear infinite;
            }
            .loader-text {
                font-family: 'Inter', sans-serif;
                font-size: 0.875rem;
                font-weight: 500;
            }
            @keyframes spin {
                to { transform: rotate(360deg); }
            }
        `;
        document.head.appendChild(style);
    }

    // FAILSAFE: Force remove overlay after 5 seconds no matter what
    setTimeout(() => {
        const overlay = document.getElementById('loadingOverlay');
        if (overlay && overlay.classList.contains('active')) {
            console.log('🛡️ Safety: Ensuring loading toast is hidden.');
            overlay.classList.remove('active');
        }
    }, 5000);

    // Ensure content exists
    if (!overlay.querySelector('.loader-text')) {
        overlay.innerHTML = `
            <div class="loader-spinner"></div>
            <div class="loader-text">Synchronizing...</div>
        `;
    }

    // Global Loader Controls
    window.showLoading = (msg = 'Loading...') => {
        const loader = document.getElementById('loadingOverlay');
        if (loader) {
            const textEl = loader.querySelector('.loader-text');
            if (textEl) textEl.textContent = msg;
            loader.classList.add('active');
        }
    };

    window.hideLoading = () => {
        const loader = document.getElementById('loadingOverlay');
        if (loader) loader.classList.remove('active');
    };

    if (!window.electronAPI) { await verifyWebSession(); return; } // Web mode

    // PERFORMANCE OPTIMIZATION: Skip heavy sync on Login Page
    // (Logic moved to top of function - Block removed)

    // Start Loading UI
    if (window.showLoading) window.showLoading('Synchronizing Data...');

    console.log('Initializing Data System...');

    // ROBUST ERROR HANDLING WRAPPER start
    try {
        // Ensure data directory exists (Skip on Cloud/Railway to reduce noise)
        const isCloud = window.location.hostname.includes('railway.app') || window.location.hostname.includes('vercel.app');
        if (!isCloud) {
            try {
                await window.electronAPI.ensureDataDir();
            } catch (e) {
                console.warn('⚠️ ensureDataDir failed, continuing...', e);
            }
        } // Else: Cloud mode assumes environment is ready

        // List of keys to load
        // List of known keys (fallback)
        // List of known keys (fallback)
        let keys = [
            'users', 'products', 'customers', 'vendors',
            'visits', 'sales', 'returns', 'expenses',
            'shop_settings', 'license', 'spare_parts', 'vehicles',
            'vendor_payments', 'employees', 'ingredients', 'vendor_transactions'
        ];

        // 🚀 TIMING FIX: Only list data files if we have a branch context or are post-login
        const currentPath = window.location.pathname;
        const branchId = localStorage.getItem('activeBranchId');
        const shouldFetchData = branchId && branchId !== 'bypass' && !currentPath.endsWith('index.html');

        if (shouldFetchData) {
            let loadedFiles = null;
            let retries = 3;

            while (retries > 0 && !loadedFiles) {
                try {
                    if (window.electronAPI.listDataFiles) {
                        loadedFiles = await window.electronAPI.listDataFiles(branchId);
                        if (loadedFiles && loadedFiles.length > 0) {
                            console.log('📂 Discovered data files:', loadedFiles);
                            const allKeys = [...new Set([...keys, ...loadedFiles])];
                            keys = allKeys.filter(k => k !== 'session');
                        }
                    } else {
                        break; // No API, stop retrying
                    }
                } catch (err) {
                    console.error(`Failed to list data files (Attempts left: ${retries - 1}):`, err);
                    retries--;
                    if (retries > 0) await new Promise(res => setTimeout(res, 1000)); // Wait 1s
                }
            }
        } else {
            console.log('⏳ Skipping Data List: Waiting for Branch Selection/Login');
        }

        let migrationNeeded = false;

        // 🚀 SaaS Hardening: Verify Session with Server via Cookies
        try {
            // Include credentials to send cookies, and no-cache to avoid stale responses
            const meRes = await fetch('/api/auth/me', {
                credentials: 'include',
                headers: { 'Cache-Control': 'no-cache' }
            });

            if (meRes.ok) {
                const meUser = await meRes.json();
                console.log('✅ Session Verified:', meUser.username);
                // Update local session cache
                await EnhancedSecurity.storeSecureData('session', meUser);
                try { window.dispatchEvent(new CustomEvent('instinct-session-ready', { detail: { user: meUser } })); } catch (e) {}

                // 🚀 If on index.html but already logged in, handle navigation
                if (window.location.pathname.endsWith('index.html') || window.location.pathname === '/') {
                    const activeBranch = localStorage.getItem('activeBranchId');
                    // If we have a branch, go to POS
                    if (activeBranch && activeBranch !== 'bypass' && activeBranch !== 'null') {
                        console.log('🔄 Already logged in with branch -> Redirecting to POS');
                        window.location.href = 'pos.html';
                    } else {
                        // Logged in but no branch? Show picker
                        console.log('⚠️ Logged in but no branch selected -> Showing Picker');
                        const branches = meUser.branches || [];
                        if (branches.length > 0) {
                            showBranchPicker(branches, meUser.defaultBranchId);
                        } else {
                            console.warn('User has no branches? Redirecting to POS (Legacy Mode).');
                            window.location.href = 'pos.html';
                        }
                    }
                }

            } else {
                if (meRes.status === 401 || meRes.status === 403) {
                    console.error(`⛔ Session Expired/Invalid [${meRes.status}] -> Redirecting to Login`);
                    await EnhancedSecurity.storeSecureData('session', null);
                    if (!window.location.pathname.includes('index.html')) {
                        console.log('Redirecting now...');
                        window.location.href = 'index.html';
                        return;
                    }
                }
            }
        } catch (err) {
            console.error('Session Check Failed (Offline?):', err);
            // If offline, trust local session for now (Optional: enforce online logic?)
        }

        // 🚀 TIMING OPTIMIZATION: Smart Tiered Loading
        const CRITICAL_KEYS = [
            'users', 'products', 'customers', 'shop_settings',
            'license', 'tables', 'delivery_areas', 'salesmen',
            'settings', 'ingredients', 'spare_parts', 'vehicles',
            'vendors' // Vendors needed for restocking in POS? Maybe. Safe to include.
        ];

        const BACKGROUND_KEYS = [
            'visits', 'sales', 'returns', 'expenses',
            'vendor_payments', 'vendor_transactions', 'employees'
        ];

        // Ensure keys are correctly categorized
        const allKeys = keys; // Keys from listDataFiles or default
        const criticalBatch = allKeys.filter(k => CRITICAL_KEYS.includes(k) || !BACKGROUND_KEYS.includes(k)); // Default to critical if unknown
        const backgroundBatch = allKeys.filter(k => BACKGROUND_KEYS.includes(k));

        const loadBatch = async (batchName, batchKeys) => {
            if (batchKeys.length === 0) return;
            // console.log(`⏳ Loading ${batchName} Batch (${batchKeys.length})...`);

            const promises = batchKeys.map(async (key) => {
                if (key === 'session') return;
                let fileData = null;

                // 1. Try Read File
                try {
                    const fileContent = await window.electronAPI.readData(key);
                    if (fileContent) {
                        try { fileData = typeof fileContent === 'string' ? JSON.parse(fileContent) : fileContent; }
                        catch (e) { fileData = fileContent; }
                    }
                } catch (err) { console.warn(`Failed to load ${key}`, err); }

                // 2. Fallback
                if (!fileData) {
                    const local = localStorage.getItem(EnhancedSecurity._getBackupKey(key));
                    if (local) { try { fileData = JSON.parse(local); } catch (e) { fileData = local; } }
                }

                if (fileData) {
                    window.DataCache[key] = fileData;
                    // 💾 Persist to localStorage immediately so offline mode can find it
                    try {
                        const backupKey = EnhancedSecurity._getBackupKey(key);
                        localStorage.setItem(backupKey, JSON.stringify(fileData));
                    } catch (storageErr) {
                        console.warn(`⚠️ Could not persist ${key} to localStorage:`, storageErr);
                    }
                } else {
                    window.DataCache[key] = [];
                }
            });

            await Promise.all(promises);
            // console.log(`✅ Loaded ${batchName} Batch.`);
        };

        const isPosPage = window.location.pathname.endsWith('pos.html') || window.location.pathname.endsWith('index.html') || window.location.pathname === '/';
        const isReportsPage = window.location.pathname.includes('reports') || window.location.pathname.includes('admin') || window.location.pathname.includes('history');

        // STRATEGY:
        // 1. POS: Load Critical -> Open UI -> Load Background
        if (isPosPage && !isReportsPage) {
            console.log('🚀 Smart Loading: Priority Optimization for POS');
            await loadBatch('Critical', criticalBatch);

            // Start Background Load (Fire & Forget)
            loadBatch('Background', backgroundBatch).then(() => {
                console.log('📦 Background Data Synced.');
                window.dispatchEvent(new Event('BackgroundDataReady'));
            });

            console.log(`✅ System critical data loaded. Background sync started.`);
        } else {
            // Standard Load (Wait for everything)
            console.log('🛡️ Standard Loading: Full Consistency Mode');
            await loadBatch('Critical', criticalBatch);
            await loadBatch('Background', backgroundBatch);
            console.log(`✅ System Data Fully Loaded: ${keys.length} entities.`);
        }

        // Unpack shop settings into separate localStorage keys for receipt rendering
        // The server's category list is the shared truth: write it into the tenant
        // key every till reads, so a category created on one machine shows on all of
        // them. If the server has none yet, keep what this till has.
        try {
            const serverCats = window.DataCache && window.DataCache['categories'];
            if (Array.isArray(serverCats) && serverCats.length && window.DB && window.DB.saveCategories) {
                const tenantKey = (window.DB._getTenantPrefix ? window.DB._getTenantPrefix() : '') + 'categories';
                const localCats = (function () { try { return JSON.parse(localStorage.getItem(tenantKey) || '[]'); } catch (e) { return []; } })();
                const same = Array.isArray(localCats) && localCats.length === serverCats.length
                    && serverCats.every(c => localCats.indexOf(c) !== -1);
                if (!same) localStorage.setItem(tenantKey, JSON.stringify(serverCats));
            }
        } catch (e) { console.warn('Category sync skipped', e); }

        const shopSettings = window.DataCache['shop_settings'] || EnhancedSecurity.getSecureData('shop_settings');
        if (shopSettings) {
            if (shopSettings.shopName) localStorage.setItem('shopName', shopSettings.shopName);
            if (shopSettings.shopAddress) localStorage.setItem('shopAddress', shopSettings.shopAddress);
            if (shopSettings.footerMessage) localStorage.setItem('footerMessage', shopSettings.footerMessage);
            // The tenant's own order-number label follows the account, not the browser.
            if (shopSettings.orderNumberLabel) localStorage.setItem('orderNumberLabel', shopSettings.orderNumberLabel);
            else localStorage.removeItem('orderNumberLabel');
            if (shopSettings.shopLogo) localStorage.setItem('shopLogo', shopSettings.shopLogo);
            // The shop's own language decides the UI, not the Windows or browser
            // language of whichever till happens to be open.
            const tenantLang = shopSettings.language
                || (window.DataCache && window.DataCache['pos_language'])
                || (window.EnhancedSecurity ? window.EnhancedSecurity.getSecureData('pos_language') : null);
            if (tenantLang && typeof window.applyTenantLanguage === 'function') {
                window.applyTenantLanguage(tenantLang);
            }
        }

        if (migrationNeeded) {
            console.log('Migration/Recovery completed successfully.');
        }

    } catch (criticalError) {
        console.error('❌ CRITICAL SYSTEM ERROR during initialization:', criticalError);
        // Optional: Alert the user, but don't block
        // alert('System Warning: Some data failed to load. Check console.');
    } finally {
        // ALWAYS Hide Loading Overlay - This fixes the freezing issue
        console.log('🔒 executing finally block - Unblocking UI');
        // Hide Loading Overlay (Class-based)
        if (window.hideLoading) window.hideLoading();

        // Signal that system is ready (even if partial failure, we proceed)
        window.SystemReady = true;
        window.dispatchEvent(new Event('SystemDataReady'));
        console.log('🚀 System Data Ready Event Dispatched');
    }
}

// ✅ Branch Bootstrapper
async function resolveBranchAndStart() {
    try {
        const user = await window.apiFetch("/auth/me", { method: "GET" });

        if (!user) {
            throw new Error("No user data");
        }

        const branches = user.branches || [];

        if (!branches.length) {
            // If offline simulator returned a cached user without branches, try from localStorage
            const cachedBranch = localStorage.getItem('activeBranchId');
            if (cachedBranch) {
                initializeDataSystem();
                return;
            }
            alert("No branches assigned to your account.");
            return;
        }

        if (branches.length === 1) {
            localStorage.setItem("activeBranchId", branches[0].id);
            initializeDataSystem();
            return;
        }

        const current = localStorage.getItem("activeBranchId");
        if (current && branches.find(b => b.id === current)) {
            initializeDataSystem();
            return;
        }

        showBranchSelector(branches);

    } catch (err) {
        // If we get a 401 (no token / auth denied), redirect to login
        // But only if we're not already on the login page
        const isLoginPage = window.location.pathname.endsWith('index.html') ||
            window.location.pathname === '/' ||
            window.location.pathname === '';

        const errMsg = err?.message || String(err);
        const isAuthError = errMsg.includes('token') || errMsg.includes('authorization') || errMsg.includes('401') || errMsg.includes('denied') || errMsg.includes('offline_no_session');

        // 🔌 OFFLINE MODE: If network failed but we have a cached branch + session, proceed
        const isOfflineError = errMsg.includes('offline') || errMsg.includes('fetch') ||
            errMsg.includes('Network') || errMsg.includes('Failed') ||
            err instanceof TypeError;
        const cachedBranch = localStorage.getItem('activeBranchId');
        const cachedSession = localStorage.getItem('pos_backup_session') || localStorage.getItem('currentUser');

        if (!isLoginPage && (isOfflineError || errMsg.includes('offline_no_session')) && cachedBranch && cachedSession) {
            console.warn('🔌 Offline detected in resolveBranchAndStart. Using cached session & branch:', cachedBranch);
            localStorage.setItem('pos_is_offline', 'true');
            initializeDataSystem();
            return;
        }

        if (!isLoginPage) {
            if (isAuthError) {
                console.log('🔒 Auth required, redirecting to login...');
                window.location.href = 'index.html';
                return;
            }
            console.error("❌ Branch resolution failed", err);
        } else {
            // On Login Page: Silence expected auth errors
            if (isAuthError) {
                console.log('ℹ️ User not logged in (Clean state)');
            } else {
                console.warn('⚠️ Branch resolution issue on login page:', err);
            }
        }
    }
}

function showBranchSelector(branches) {
    // Use existing overlay if possible, or create new simple one
    const overlay = document.createElement("div");
    overlay.style.cssText = `
        position:fixed;
        inset:0;
        background:rgba(0,0,0,0.9);
        display:flex;
        align-items:center;
        justify-content:center;
        z-index:9999;
    `;

    const box = document.createElement("div");
    box.style.cssText = `
        background:white;
        padding:25px;
        border-radius:10px;
        width:320px;
        text-align:center;
        box-shadow: 0 4px 15px rgba(0,0,0,0.3);
    `;

    box.innerHTML = `<h3 style="margin-top:0; color:#333;">Select Branch</h3><p style="color:#666; margin-bottom:15px;">Please choose a location to continue</p>`;

    branches.forEach(b => {
        const btn = document.createElement("button");
        btn.innerHTML = `<strong>${b.name}</strong><br><small>${b.code || ''}</small>`;
        btn.style.cssText = "display:block; width:100%; margin:8px 0; padding:12px; border:1px solid #ddd; border-radius:6px; background:#f5f5f5; color:#222; cursor:pointer; text-align:left;";
        btn.onmouseover = () => btn.style.background = '#e9e9e9';
        btn.onmouseout = () => btn.style.background = '#f5f5f5';

        btn.onclick = () => {
            localStorage.setItem("activeBranchId", b.id);
            document.body.removeChild(overlay);
            initializeDataSystem();
            // Redirect to POS if on login page
            if (window.location.pathname.endsWith('index.html') || window.location.pathname === '/') {
                window.location.href = 'pos.html';
            }
        };
        box.appendChild(btn);
    });

    overlay.appendChild(box);
    document.body.appendChild(overlay);
}

// Call init (RESOLVER)
if (document.addEventListener) {
    document.addEventListener('DOMContentLoaded', resolveBranchAndStart);
}

// === LICENSE CRYPTO MODULE (server-side signing) ===
// Minting or validating a key needs the signing secret, and the secret lives only on
// the server (LICENSE_SECRET). Nothing in the browser can mint or verify a key now.
// Nothing gates on a license in this app, so a missing secret cannot lock anyone out.
window.LicenseCrypto = {
    generateKey: async function (payload) {
        try {
            var secret = localStorage.getItem('superAdminSecret');
            if (!secret) return null;
            var res = await fetch('/api/super-admin/license/generate', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'x-super-admin-secret': secret },
                body: JSON.stringify(payload || {})
            });
            var data = await res.json().catch(function () { return {}; });
            return res.ok ? (data.key || null) : null;
        } catch (e) {
            console.error('Key Gen Failed:', e);
            return null;
        }
    },

    validateKey: async function (licenseKey, machineId) {
        try {
            if (!licenseKey) return { valid: false, error: 'Empty Key' };
            var res = await fetch('/api/license/verify', {
                method: 'POST',
                credentials: 'include',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ key: licenseKey, machineId: machineId })
            });
            var data = await res.json().catch(function () { return {}; });
            if (!res.ok) return { valid: false, error: data.error || data.msg || 'License check failed' };
            return data;
        } catch (e) {
            console.error('Validation Error:', e);
            return { valid: false, error: 'System Error' };
        }
    }
};

var EnhancedSecurity = {
    // Encryption settings
    encryptionKey: 'AliKaram@2025!POS#Security$Enhanced&',

    // Simple encryption for demo (use stronger encryption in production)
    encrypt: function (text) {
        if (!text) return '';
        var result = '';
        for (var i = 0; i < text.length; i++) {
            result += String.fromCharCode(
                text.charCodeAt(i) ^ this.encryptionKey.charCodeAt(i % this.encryptionKey.length)
            );
        }
        return btoa(unescape(encodeURIComponent(result))); // ✅ Unicode-safe
    },

    decrypt: function (encryptedText) {
        if (!encryptedText) return '';
        try {
            var text = decodeURIComponent(escape(atob(encryptedText))); // ✅ Unicode-safe
            var result = '';
            for (var i = 0; i < text.length; i++) {
                result += String.fromCharCode(
                    text.charCodeAt(i) ^ this.encryptionKey.charCodeAt(i % this.encryptionKey.length)
                );
            }
            return result;
        } catch (e) {
            return '';
        }
    }
    ,

    // 🔐 Helper: Get the tenant-scoped localStorage backup key
    _getBackupKey: function (key) {
        // These keys are global (not tenant-specific)
        const GLOBAL_KEYS = ['session', 'license'];
        if (GLOBAL_KEYS.includes(key)) return 'pos_backup_' + key;
        const tenantId = localStorage.getItem('tenant_id') || 'default';
        return `pos_backup_${tenantId}_${key}`;
    },

    // Store encrypted data
    storeSecureData: async function (key, data) {
        const previous = window.DataCache?.[key];
        const previousBackup = localStorage.getItem(this._getBackupKey(key));
        /* Who is signed in is the server's answer - the login response or /auth/me -
         * not something the tenant's data store owns. A cashier is not allowed to
         * write tenant data, so saving his session is refused by the server; rolling
         * that refusal back handed the previous session, the admin's, back to the
         * till, which then read "Welcome Admin" and drew the whole menu for a cashier.
         * A refused session write keeps the session the server just gave us. */
        const rollback = () => {
            if (key === 'session') return;
            if (previous === undefined) delete window.DataCache[key]; else window.DataCache[key] = previous;
            if (previousBackup === null) localStorage.removeItem(this._getBackupKey(key)); else localStorage.setItem(this._getBackupKey(key), previousBackup);
        };
        // 1. Update Memory Cache immediately
        if (!window.DataCache) window.DataCache = {};
        window.DataCache[key] = data;

        // 2. Backup to LocalStorage — tenant-scoped to prevent cross-tenant data leaks
        try {
            const backupKey = this._getBackupKey(key);
            localStorage.setItem(backupKey, JSON.stringify(data));
        } catch (e) {
            console.warn('LocalStorage Quota Exceeded or Error:', e);
            /* A session that could not be written must not leave the previous one
             * behind: the next page load reads it back and the till opens as whoever
             * used the browser last. No session is safer than the wrong session. */
            if (key === 'session') { try { localStorage.removeItem(backupKey); } catch (e2) {} }
        }

        // 3. Async save to File (if available)
        if (window.electronAPI && window.electronAPI.saveData) {
            try {
                const res = await window.electronAPI.saveData(key, data);
                if (!res.success) {
                    console.error('Background Save Failed:', res.error);
                    rollback();
                    return false;
                }
                return true;
            } catch (err) {
                console.error('Electron Save Error:', err);
                rollback();
                return false;
            }
        } else {
            // 🚀 WEB MODE: Save to Server via API
            try {
                if (window.apiFetch) {
                    const result = await window.apiFetch('/data/save', {
                        method: 'POST',
                        body: JSON.stringify({ key, value: data })
                    });
                    if (!result?.success) throw new Error(result?.error || 'Save failed');
                    if (result.value !== undefined) { window.DataCache[key] = result.value; try { localStorage.setItem(this._getBackupKey(key), JSON.stringify(result.value)); } catch(e) {} }
                }
            } catch (e) {
                console.warn('Web Save Error (Offline?):', e);
                rollback();
                return false;
            }
        }

        return true;
    },

    // Get encrypted data
    getSecureData: function (key) {
        // 1. Always prefer in-memory DataCache (populated from server at boot)
        if (window.DataCache && window.DataCache[key] !== undefined) {
            return window.DataCache[key];
        }

        // 2. Try tenant-scoped localStorage backup
        const backupKey = this._getBackupKey(key);
        const tenantScoped = localStorage.getItem(backupKey);
        if (tenantScoped) {
            try { return JSON.parse(tenantScoped); } catch (e) { }
        }

        // 3. Legacy migration: check old unscoped key, migrate it, then remove it
        const legacyKey = 'pos_backup_' + key;
        if (backupKey !== legacyKey) {
            const legacy = localStorage.getItem(legacyKey);
            if (legacy) {
                try {
                    const parsed = JSON.parse(legacy);
                    // Only migrate if DataCache is empty (i.e. server hasn't loaded yet)
                    // Do NOT migrate products/spare_parts as they may be seeded defaults
                    const DONT_MIGRATE = ['spare_parts', 'products', 'ingredients', 'vendors', 'customers'];
                    if (!DONT_MIGRATE.includes(key)) {
                        localStorage.setItem(backupKey, legacy);
                    }
                    // Remove legacy key to prevent future cross-tenant leaks
                    localStorage.removeItem(legacyKey);
                    if (!DONT_MIGRATE.includes(key)) return parsed;
                } catch (e) { }
            }
        }

        return null;
    },

    // Generate unique system fingerprint
    generateSystemFingerprint: function () {
        var fingerprint = '';
        fingerprint += navigator.userAgent;
        fingerprint += navigator.language;
        fingerprint += screen.width + 'x' + screen.height;

        var hash = 0;
        for (var i = 0; i < fingerprint.length; i++) {
            var char = fingerprint.charCodeAt(i);
            hash = ((hash << 5) - hash) + char;
            hash = hash & hash;
        }

        return 'FP' + Math.abs(hash).toString(16).toUpperCase();
    },

    // Get detailed license status (the check runs on the server)
    checkLicenseStatus: async function () {
        const licenseData = this.getLicenseData();

        // 1. Basic Existence Check
        if (!licenseData || !licenseData.activated || !licenseData.licenseKey) {
            return { valid: false, error: "Not Activated" };
        }

        // 2. Verification (server-side, the secret never ships)
        if (window.LicenseCrypto) {
            return await window.LicenseCrypto.validateKey(licenseData.licenseKey, licenseData.systemFingerprint);
        }

        return { valid: true, warning: "Crypto Missing" };
    },

    // Check if system is activated (SaaS Mode: Always True)
    isSystemActivated: function () {
        return true;
    },

    // Activate license using the provided key and current machine fingerprint
    activateLicenseWithFingerprint: async function (licenseKey, fingerprint) {
        if (!window.LicenseCrypto) {
            return { success: false, error: "Security module missing (LicenseCrypto)." };
        }

        // 1. Validate the Key on the server
        const result = await window.LicenseCrypto.validateKey(licenseKey, fingerprint);

        if (!result.valid) {
            return { success: false, error: result.error || "Invalid License Key" };
        }

        // 2. Success! Extract Payload
        const payload = result.payload;
        const businessName = payload.biz; // From the key itself!

        const activationData = {
            licenseKey: licenseKey,
            businessName: businessName,
            activated: true,
            activatedDate: new Date().toISOString(),
            systemFingerprint: fingerprint,
            type: payload.type,
            expiryDate: result.daysLeft !== 9999 ? new Date(Date.now() + (payload.days * 24 * 60 * 60 * 1000)).toISOString() : null
        };

        // 3. Store Securely
        // Using await here to ensure file is written before we return success
        const stored = await this.storeSecureData('license', activationData);
        if (stored) {
            await initializeDefaultData(); // Ensure defaults are written
            return { success: true, data: activationData };
        } else {
            return { success: false, error: "Failed to save license data." };
        }
    },

    // Get license data
    getLicenseData: function () {
        return this.getSecureData('license');
    }
};

// Default users with enhanced encryption
var defaultUsers = [
    {
        id: 1,
        username: 'admin',
        passwordHash: 'admin123hash', // Will be encrypted after activation
        role: 'admin',
        fullName: 'System Administrator',
        active: true,
        createdAt: new Date().toISOString()
    },
    {
        id: 2,
        username: 'manager',
        passwordHash: 'manager123hash',
        role: 'manager',
        fullName: 'Store Manager',
        active: true,
        createdAt: new Date().toISOString()
    },
    {
        id: 3,
        username: 'cashier',
        passwordHash: 'cashier123hash',
        role: 'cashier',
        fullName: 'Cashier User',
        active: true,
        createdAt: new Date().toISOString()
    }
];

// Enhanced password hashing
function hashPassword(password) {
    if (EnhancedSecurity.isSystemActivated()) {
        return EnhancedSecurity.encrypt(password);
    }
    return password + 'hash'; // Fallback for compatibility
}

// Enhanced password verification
function verifyPassword(password, hash) {
    if (EnhancedSecurity.isSystemActivated()) {
        var decrypted = EnhancedSecurity.decrypt(hash);
        return decrypted === password;
    }
    return hash === password + 'hash'; // Fallback
}

// Initialize users with enhanced security
function initializeUsers() {
    if (EnhancedSecurity.isSystemActivated()) {
        var existingUsers = EnhancedSecurity.getSecureData('users');
        if (!existingUsers || existingUsers.length === 0) {
            initializeDefaultData();
        }
    } else {
        // Fallback for non-activated check (should not happen in strict mode if activated)
        // Check memory cache anyway
        var existingUsers = EnhancedSecurity.getSecureData('users');
        if (!existingUsers || existingUsers.length === 0) {
            // In strict file mode, we might want default users if file is empty
            // But usually activation handles this.
        }
    }
}



// Initialize default data after activation
async function initializeDefaultData() {
    // Enhanced users with encrypted passwords
    var enhancedUsers = [
        {
            id: 1,
            username: 'admin',
            passwordHash: EnhancedSecurity.encrypt('admin123'),
            role: 'admin',
            fullName: 'System Administrator',
            active: true,
            createdAt: new Date().toISOString()
        },
        {
            id: 2,
            username: 'manager',
            passwordHash: EnhancedSecurity.encrypt('manager123'),
            role: 'manager',
            fullName: 'Store Manager',
            active: true,
            createdAt: new Date().toISOString()
        },
        {
            id: 3,
            username: 'cashier',
            passwordHash: EnhancedSecurity.encrypt('cashier123'),
            role: 'cashier',
            fullName: 'Cashier User',
            active: true,
            createdAt: new Date().toISOString()
        }
    ];

    await EnhancedSecurity.storeSecureData('users', enhancedUsers);

    // Default products
    var defaultProducts = [
        {
            id: 1,
            name: 'كوكا كولا 330مل',
            nameEn: 'Coca Cola 330ml',
            barcode: '1234567890123',
            price: 25.50,
            stock: 100,
            minStock: 10,
            category: 'مشروبات',
            categoryEn: 'Beverages'
        },
        {
            id: 2,
            name: 'تيشيرت أبيض مقاس وسط',
            nameEn: 'White T-Shirt Medium',
            barcode: '2345678901234',
            price: 299.99,
            stock: 25,
            minStock: 5,
            category: 'ملابس',
            categoryEn: 'Clothing'
        },
        {
            id: 3,
            name: 'كراسة A4',
            nameEn: 'Notebook A4',
            barcode: '3456789012345',
            price: 65.25,
            stock: 50,
            minStock: 10,
            category: 'مكتبية',
            categoryEn: 'Stationery'
        },
        {
            id: 4,
            name: 'كوب قهوة',
            nameEn: 'Coffee Mug',
            barcode: '4567890123456',
            price: 179.99,
            stock: 30,
            minStock: 5,
            category: 'منزلية',
            categoryEn: 'Home'
        },
        {
            id: 5,
            name: 'ماوس لاسلكي',
            nameEn: 'Wireless Mouse',
            barcode: '5678901234567',
            price: 510.50,
            stock: 15,
            minStock: 3,
            category: 'إلكترونيات',
            categoryEn: 'Electronics'
        }
    ];

    // DISABLED: Unwanted default data (2026-02-13)
    // await EnhancedSecurity.storeSecureData('spare_parts', defaultProducts);
    await EnhancedSecurity.storeSecureData('sales', []);
    await EnhancedSecurity.storeSecureData('returns', []);
}

// Get all users (enhanced version)
function getUsers() {
    return EnhancedSecurity.getSecureData('users') || [];
}

// Save users (enhanced version)
function saveUsers(users) {
    return EnhancedSecurity.storeSecureData('users', users);
}

// Get current logged in user
function getCurrentUser() {
    // Read from secure storage with fallback
    return EnhancedSecurity.getSecureData('session');
}

// Show/Hide Register Modal
window.showRegisterModal = function () {
    document.getElementById('registerModal').style.display = 'flex';
};

// Handle Registration Form Submit
document.addEventListener('DOMContentLoaded', () => {
    const regForm = document.getElementById('registerForm');
    if (regForm) {
        regForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            const businessName = document.getElementById('regBusinessName').value;
            const email = document.getElementById('regEmail').value;
            const phone = document.getElementById('regPhone').value;
            const username = document.getElementById('regUsername').value;
            const password = document.getElementById('regPassword').value;

            try {
                // Refactored to use apiFetch for consistency
                const data = await window.apiFetch('auth/register', {
                    method: 'POST',
                    body: JSON.stringify({ businessName, email, phone, username, password })
                });

                // apiFetch throws on error, so if we are here, it's successful.

                alert('Registration Successful! You can now log in.');
                document.getElementById('registerModal').style.display = 'none';

                // Auto-fill login
                document.getElementById('businessEmail').value = email;
                document.getElementById('username').value = username;
                document.getElementById('password').value = password;

            } catch (err) {
                alert('Error: ' + err.message);
            }
        });
    }
});

// Enhanced login function calling Backend API
async function login(username, password) {
    const businessEmail = document.getElementById('businessEmail').value;
    if (!businessEmail) {
        alert('Please enter Business Email');
        return false;
    }

    try {
        // Refactored to use apiFetch - includes credentials automatically
        const data = await window.apiFetch('auth/login', {
            method: 'POST',
            body: JSON.stringify({ username, password, businessEmail })
        });

        // If we reach here, login is successful (apiFetch throws on non-200)


        const user = data.user;
        // const token = data.token; // REMOVED: Token is now in HTTP-Only Cookie

        // Create Session Object
        var sessionUser = {
            id: user.id || 'api_user',
            tenantId: user.tenantId, // Store Tenant ID
            username: user.username,
            role: user.role,
            fullName: user.fullName,
            allowedPages: [],
            loginTime: new Date().toISOString()
            // token: token // No longer stored
        };

        if (user.tenantId) localStorage.setItem('tenant_id', user.tenantId);
        if (user.role) localStorage.setItem('role', user.role);

        // Persist session to file/storage
        await EnhancedSecurity.storeSecureData('session', sessionUser);

        /* The write above can fail without saying so - a full localStorage keeps the
         * previous session in place, and the page that follows reads whatever is
         * stored there. So ask the server which account this login actually is before
         * leaving the login page. If it does not match, the till stays on the login
         * page instead of opening as somebody else. */
        const verified = await verifyWebSession();
        if (!verified || String(verified.username) !== String(sessionUser.username)) {
            const msg = 'تم تسجيل الدخول لكن التل لم يستطع تأكيد الجلسة. أعد تحميل الصفحة وحاول مرة أخرى. / Signed in, but the till could not confirm the session. Reload and try again.';
            const errorDiv = document.getElementById('loginError');
            if (errorDiv) errorDiv.textContent = msg;
            await EnhancedSecurity.storeSecureData('session', null);
            throw new Error(msg);
        }
        sessionUser = Object.assign({}, sessionUser, verified, {
            allowedPages: Array.isArray(verified.allowedPages) ? verified.allowedPages : []
        });
        try { window.dispatchEvent(new CustomEvent('instinct-session-ready', { detail: { user: sessionUser } })); } catch (e) {}

        // 🚀 Multi-Branch Logic
        const branches = verified.branches || user.branches || [];

        // Scenario A: Legacy / No Branches
        if (branches.length === 0) {
            console.warn('User has no branches linked. Defaulting to legacy mode.');
            sessionStorage.setItem('showOrderModePicker', 'true');
            window.location.href = 'pos.html';
            return true;
        }

        // Scenario B: Single Branch -> Auto Select
        else if (branches.length === 1) {
            localStorage.setItem('activeBranchId', branches[0].id);
            sessionStorage.setItem('showOrderModePicker', 'true');
            window.location.href = 'pos.html';
            return true;
        }

        // Scenario C: Multiple Branches -> Show Picker
        else {
            showBranchPicker(branches, user.defaultBranchId);
            return true;
        }

        return true;

    } catch (err) {
        console.error('Login system error:', err);
        // Parse the real server error message instead of showing a generic popup
        let errMsg = 'Login failed. Please check your credentials.';
        try {
            const parsed = JSON.parse(err.message);
            errMsg = parsed.msg || parsed.error || err.message;
        } catch (e) {
            errMsg = err.message || errMsg;
        }
        const errorDiv = document.getElementById('loginError');
        if (errorDiv) errorDiv.textContent = errMsg;
        return false;
    }
}

// 🏢 Branch Picker UI Logic
function showBranchPicker(branches, defaultBranchId) {
    const modal = document.getElementById('branchModal');
    const list = document.getElementById('branchList');
    if (!modal || !list) return;

    list.innerHTML = ''; // Clear

    branches.forEach(branch => {
        const btn = document.createElement('button');
        btn.className = 'btn';
        // Style simply matches existing buttons
        btn.style.cssText = `
            padding: 12px; border: 1px solid #ddd; background: #f9f9f9; 
            border-radius: 6px; cursor: pointer; font-weight: bold;
            display: flex; justify-content: space-between; align-items: center;
        `;

        // Display Name + Code
        btn.innerHTML = `<span>${branch.name}</span> <span style="color:#666; font-size:0.8em">${branch.code}</span>`;

        btn.onclick = () => selectBranch(branch.id);
        list.appendChild(btn);
    });

    modal.style.display = 'flex';
}

function selectBranch(branchId) {
    if (!branchId) return console.error('Branch ID is required.');

    // Save branch ID
    localStorage.setItem('activeBranchId', branchId);
    console.log('✅ Branch selected:', branchId);

    // Fire event to notify system
    window.dispatchEvent(new Event('branchSelected'));

    // Initialize data immediately after selection (if logical)
    // Or just redirect to POS which triggers init
    sessionStorage.setItem('showOrderModePicker', 'true');
    window.location.href = 'pos.html';
}

// Logout function
async function logout(force = false) {
    if (force || await confirm('Are you sure you want to logout?')) {
        try {
            await fetch('/api/auth/logout', { method: 'POST' }); // Clear Cookies
        } catch (e) { console.error('Logout API failed', e); }

        await EnhancedSecurity.storeSecureData('session', null);
        localStorage.removeItem('role');
        window.location.href = 'index.html';
    }
}

// Check if user has permission based on role hierarchy
function hasPermission(requiredRole) {
    var currentUser = getCurrentUser();
    if (!currentUser) return false;

    const roles = getSystemRoles();

    // Convert current user role to level
    const userRoleObj = roles.find(r => r.name === currentUser.role);
    const userLevel = userRoleObj ? userRoleObj.level : 0;

    // Convert required role to level
    const requiredRoleObj = roles.find(r => r.name === requiredRole);
    // If required role doesn't exist (e.g. hardcoded check), mapping might fail.
    // Fallback: check legacy hardcodes if dynamic lookup fails
    let requiredLevel = requiredRoleObj ? requiredRoleObj.level : 0;

    // Legacy fallback map
    if (requiredLevel === 0) {
        const legacyMap = { 'admin': 10, 'manager': 5, 'inventory_manager': 4, 'technician': 3, 'cashier': 1 };
        requiredLevel = legacyMap[requiredRole] || 0;
    }

    return userLevel >= requiredLevel;
}

// Specific permission checks
function canEditProducts() {
    return hasPermission('inventory_manager'); // Manager + Admin can too
}

function canManageUsers() {
    return hasPermission('admin');
}

function canProcessReturns() {
    return hasPermission('manager');
}

function canViewReports() {
    return hasPermission('manager'); // Stricter than before
}

function canDeleteSales() {
    return hasPermission('admin');
}

function canManageVisits() {
    var r = getCurrentUser()?.role;
    return r === 'admin' || r === 'manager' || r === 'technician';
}

// Enhanced add user function (Async)
window.apiFetchUsers = async function () {
    if (window.apiFetch) {
        try {
            const users = await window.apiFetch('/users');
            window.DataCache = window.DataCache || {};
            window.DataCache.users = users;
            // Update secure storage if possible for offline fallback
            if (window.EnhancedSecurity && window.EnhancedSecurity.storeSecureData) {
                window.EnhancedSecurity.storeSecureData('users', users);
            } else {
                localStorage.setItem('users', JSON.stringify(users));
            }
            return users;
        } catch (e) {
            console.error('Failed to fetch users', e);
            return [];
        }
    }
    return getUsers();
};

async function addUser(userData) {
    if (window.apiFetch) {
        // API Mode
        try {
            const res = await window.apiFetch('/users', {
                method: 'POST',
                body: JSON.stringify(userData)
            });
            await window.apiFetchUsers(); // Sync
            return res;
        } catch (e) { throw e; }
    } else {
        return _localAddUser(userData);
    }
}

function _localAddUser(userData) {
    if (!canManageUsers()) {
        throw new Error('Permission denied - Admin access required');
    }

    var users = getUsers();

    // Check local duplicate only if local
    for (var i = 0; i < users.length; i++) {
        if (users[i].username === userData.username && users[i].active) {
            throw new Error('Username already exists');
        }
    }

    if (!userData.username || !userData.password || !userData.role || !userData.fullName) {
        throw new Error('All fields are required');
    }

    var newUser = {
        id: Date.now(),
        username: userData.username,
        passwordHash: hashPassword(userData.password),
        role: userData.role,
        fullName: userData.fullName,
        allowedPages: userData.allowedPages || [],
        active: true,
        createdAt: new Date().toISOString(),
        createdBy: getCurrentUser().username
    };

    users.push(newUser);
    saveUsers(users);

    return newUser;
}

// Enhanced edit user function
async function editUser(userId, userData) {
    if (window.apiFetch) {
        try {
            await window.apiFetch(`/users/${userId}`, {
                method: 'PUT',
                body: JSON.stringify(userData)
            });
            await window.apiFetchUsers();
            return;
        } catch (e) { throw e; }
    }
    return _localEditUser(userId, userData);
}

function _localEditUser(userId, userData) {
    if (!canManageUsers()) {
        throw new Error('Permission denied - Admin access required');
    }

    var users = getUsers();
    var userIndex = -1;

    for (var i = 0; i < users.length; i++) {
        if (users[i].id === userId) {
            userIndex = i;
            break;
        }
    }

    if (userIndex === -1) {
        throw new Error('User not found');
    }

    for (var j = 0; j < users.length; j++) {
        if (users[j].username === userData.username &&
            users[j].id !== userId &&
            users[j].active) {
            throw new Error('Username already exists');
        }
    }

    users[userIndex].username = userData.username;
    users[userIndex].fullName = userData.fullName;
    users[userIndex].role = userData.role;
    if (userData.allowedPages) {
        users[userIndex].allowedPages = userData.allowedPages;
    }

    if (userData.password && userData.password.trim() !== '') {
        users[userIndex].passwordHash = hashPassword(userData.password);
    }

    users[userIndex].updatedAt = new Date().toISOString();
    users[userIndex].updatedBy = getCurrentUser().username;

    saveUsers(users);
    return users[userIndex];
}

// Enhanced delete user function
async function deleteUser(userId) {
    if (window.apiFetch) {
        try {
            await window.apiFetch(`/users/${userId}`, { method: 'DELETE' });
            await window.apiFetchUsers();
            return;
        } catch (e) { throw e; }
    }
    return _localDeleteUser(userId);
}

function _localDeleteUser(userId) {
    if (!canManageUsers()) {
        throw new Error('Permission denied - Admin access required');
    }

    var currentUser = getCurrentUser();
    if (currentUser && currentUser.id === userId) {
        throw new Error('Cannot delete your own account');
    }

    var users = getUsers();
    var userIndex = -1;

    for (var i = 0; i < users.length; i++) {
        if (users[i].id === userId) {
            userIndex = i;
            break;
        }
    }

    if (userIndex === -1) {
        throw new Error('User not found');
    }

    var adminCount = 0;
    for (var k = 0; k < users.length; k++) {
        if (users[k].role === 'admin' && users[k].active) {
            adminCount++;
        }
    }

    if (users[userIndex].role === 'admin' && adminCount <= 1) {
        throw new Error('Cannot delete the last admin user');
    }

    users[userIndex].active = false;
    users[userIndex].deletedAt = new Date().toISOString();
    users[userIndex].deletedBy = currentUser.username;

    saveUsers(users);
    return true;
}

// Get active users only
function getActiveUsers() {
    var users = getUsers();
    var activeUsers = [];

    for (var i = 0; i < users.length; i++) {
        if (users[i].active === true) {
            var safeUser = {
                id: users[i].id,
                username: users[i].username,
                role: users[i].role,
                fullName: users[i].fullName,
                allowedPages: users[i].allowedPages || [],
                branchIds: users[i].branchIds || [],
                defaultBranchId: users[i].defaultBranchId || null,
                createdAt: users[i].createdAt,
                updatedAt: users[i].updatedAt
            };
            activeUsers.push(safeUser);
        }
    }

    return activeUsers;
}

// Change password function
function changePassword(currentPassword, newPassword, confirmPassword) {
    var currentUser = getCurrentUser();
    if (!currentUser) {
        throw new Error('Not logged in');
    }

    if (newPassword !== confirmPassword) {
        throw new Error('New passwords do not match');
    }

    if (newPassword.length < 6) {
        throw new Error('Password must be at least 6 characters long');
    }

    var users = getUsers();
    var user = null;

    for (var i = 0; i < users.length; i++) {
        if (users[i].id === currentUser.id) {
            user = users[i];
            break;
        }
    }

    if (!user || !verifyPassword(currentPassword, user.passwordHash)) {
        throw new Error('Current password is incorrect');
    }

    user.passwordHash = hashPassword(newPassword);
    user.updatedAt = new Date().toISOString();

    saveUsers(users);
    return true;
}

// Check if user session is valid
function isSessionValid() {
    var currentUser = getCurrentUser();
    if (!currentUser) {
        // 🚀 WEB/SaaS MODE FALLBACK: 
        // In web mode, HTTP-Only cookies manage the actual session on the server.
        // The client doesn't have direct access to the token.
        // If we have an activeBranchId, it means the user COMPLETED a login flow.
        const activeBranch = localStorage.getItem('activeBranchId');
        if (activeBranch && activeBranch !== 'null' && activeBranch !== 'bypass') {
            console.log('ℹ️ isSessionValid: No local session object, but activeBranchId found. Trusting cookie auth.');
            return true; // Trust that a valid cookie session exists
        }
        return false;
    }

    // 🚀 SaaS/API Mode: If we have an API token, the session is managed by the server
    if (currentUser.token) return true;

    // Legacy File Mode: Cross-reference with local users.json
    var users = getUsers();
    for (var i = 0; i < users.length; i++) {
        if (users[i].id === currentUser.id && users[i].active === true) {
            return true;
        }
    }

    // Default: Invalid session
    return false;
}

// Get user activity log
function getUserActivity() {
    var currentUser = getCurrentUser();
    return {
        username: currentUser ? currentUser.username : 'Guest',
        role: currentUser ? currentUser.role : 'None',
        loginTime: currentUser ? currentUser.loginTime : null,
        sessionDuration: currentUser ?
            Math.floor((new Date() - new Date(currentUser.loginTime)) / 1000 / 60) + ' minutes' :
            'Not logged in'
    };
}

// Initialize on page load - compatible with older browsers
if (document.addEventListener) {
    document.addEventListener('DOMContentLoaded', function () {
        initializeUsers();
    });
} else if (document.attachEvent) {
    document.attachEvent('onreadystatechange', function () {
        if (document.readyState === 'complete') {
            initializeUsers();
        }
    });
}

// Ensure default admin user exists after activation
function ensureDefaultAdmin() {
    if (!EnhancedSecurity.isSystemActivated()) return;

    const users = getUsers();
    const hasAdmin = users.some(u => u.username === 'admin' && u.active);
    if (!hasAdmin) {
        users.push({
            id: Date.now(),
            username: 'admin',
            passwordHash: EnhancedSecurity.encrypt('admin123'),
            role: 'admin',
            fullName: 'System Administrator',
            active: true,
            createdAt: new Date().toISOString()
        });
        saveUsers(users);
    }
}
ensureDefaultAdmin();

// Page Permissions Enforcement
async function enforcePagePermissions() {
    let sessionUser = getCurrentUser();
    if (!sessionUser) return; // Login page handles this

    // 1. Refresh permissions
    // 🚀 INTEGRITY CHECK: If session looks like a default dummy, try to reload it
    if (sessionUser && sessionUser.username === 'User') {
        const rawLocal = localStorage.getItem('pos_backup_session'); // ✅ Corrected Key
        if (rawLocal) {
            try {
                const refreshed = JSON.parse(rawLocal);
                if (refreshed && refreshed.username && refreshed.username !== 'User') {
                    console.warn('🔄 Self-Healing: Refreshed stale session found in LocalStorage (pos_backup_session)', refreshed.username);
                    sessionUser = refreshed;
                    // Restore to cache too
                    EnhancedSecurity.storeSecureData('session', refreshed);
                }
            } catch (e) { }
        }
    }

    // 🚀 SaaS/API Mode: Trust the bearer token session
    if (sessionUser && !sessionUser.token) {
        // If no token property, it means we are using Cookie Auth (New implementation)
        // We assume the check in initializeDataSystem validated the session.
        // So proceed.
    } else if (sessionUser.token) {
        // Legacy/Transition: Token exists
    } else {
        // Legacy File Mode: Find in local users.json
        try {
            const allUsers = getUsers();
            const freshUser = allUsers.find(u => u.id === sessionUser.id);
            if (freshUser) {
                sessionUser = { ...sessionUser, ...freshUser };
            } else {
                // Only logout if NO token AND not found locally
                logout(true);
                return;
            }
        } catch (e) {
            console.error('Error refreshing user permissions', e);
        }
    }



    /* The bypass below is the whole menu, so it may only be taken on the role the
     * server reports for this cookie - never on a copy sitting in this device's
     * storage. A till an admin signed into keeps an admin session cached, and
     * trusting that copy handed the full admin menu to whoever used the till next.
     * Offline the server cannot answer, and the session this device holds is used,
     * which is what keeps a shop selling without a network. */
    const verifiedSession = await askServerSession();
    if (verifiedSession) {
        sessionUser = verifiedSession;
        if (!sessionMatches(EnhancedSecurity.getSecureData('session'), verifiedSession)) {
            await EnhancedSecurity.storeSecureData('session', verifiedSession);
            try { window.dispatchEvent(new CustomEvent('instinct-session-ready', { detail: { user: verifiedSession } })); } catch (e) {}
        }
    }

    console.warn('🔒 Permission Check:', {
        username: sessionUser.username,
        role: sessionUser.role,
        source: verifiedSession ? 'server' : 'device cache (server unreachable)',
        isAdmin: String(sessionUser.role || '').toLowerCase() === 'admin'
    });

    // Check Case-Insensitive for robustness. Admin and owner are the tenant's own
    // accounts, and the role has to be the server's answer above.
    const confirmedRole = String(sessionUser.role || '').toLowerCase();
    if (confirmedRole === 'admin' || confirmedRole === 'owner') {
        console.warn('✅ User is Admin -> Bypassing Enforcement');
        return;
    }


    // 2. Check current page access
    const path = window.location.pathname.split('/').pop().toLowerCase(); // Normalize

    /* A page is granted by the permission list and by nothing else. An empty or
     * missing list means the till and no other screen - it used to mean "give them
     * whatever this role usually gets", which handed a freshly created account the
     * manager menu without anyone choosing it. */
    if (!Array.isArray(sessionUser.allowedPages) || sessionUser.allowedPages.length === 0) {
        sessionUser.allowedPages = ['pos.html'];
    }

    // Default to empty array if undefined
    const allowed = (sessionUser.allowedPages || []).map(p => p.toLowerCase());

    /* The Tables permission is new. An account saved before it existed has dine-in
     * without a tables.html entry, and reading that as "no dine-in" would shut every
     * cashier out of the tables screen the day this ships. So: no marker yet means the
     * account keeps the dine-in it has today, and the marker every save now writes
     * ends that for that account. Same rule as js/user-permissions.js and the server
     * guard; keep the three equal. */
    if (allowed.indexOf('tables-v1') === -1 && allowed.indexOf('tables.html') === -1 && allowed.indexOf('pos.html') !== -1) {
        allowed.push('tables.html');
    }

    console.log(`🔒 Enforcement: User=${sessionUser.username}, Path=${path}, Allowed=${JSON.stringify(allowed)}`);

    // Secured Pages List
    const securedPages = [
        // POS family: one permission covers the till and the screens it opens.
        'pos.html',
        'dine-in.html',
        'delivery.html',
        'tables.html',
        'kitchen.html',
        'inventory.html',
        'visits.html',
        'vendors.html',
        'vendor-report.html',
        'vendor-summary-report.html',
        'customers.html',
        'products.html',
        'receipts.html',
        'reports.html',
        'salesmen.html',
        'expenses.html',
        'admin.html',
        'backup.html',
        'upcoming-visits.html',
        'test-settings.html'
    ];

    // If current page is secured, STRICTLY check if it's in the allowed list
    // The two vendor report pages follow the access of the vendors page.
    let permPath = path;
    if (path === 'vendor-report.html' || path === 'vendor-summary-report.html') permPath = 'vendors.html';
    // The delivery screen rides on the POS permission. Dine-in and the tables screens
    // answer to the Tables permission instead, so taking dine-in away from someone
    // does not take the till with it.
    else if (['dine-in.html', 'tables.html'].includes(path)) permPath = 'tables.html';
    else if (path === 'delivery.html') permPath = 'pos.html';
    else if (path === 'test-settings.html') permPath = 'admin.html';
    if (securedPages.includes(path)) {
        // A page listed by its own name counts too, so a permission list written before
        // the POS family shared one permission keeps working.
        if (!allowed.includes(permPath) && !allowed.includes(path)) {
            console.warn('Access Denied');
            // Redirect logic: Find first allowed secured page, or go to index/pos
            const firstAllowed = (sessionUser.allowedPages || []).filter(p => String(p).toLowerCase().endsWith('.html'))[0] || 'index.html';

            showPageRefusal(permPath, firstAllowed);
            return;
        }
    }

    // 3. Hide Navigation Links (UI Polish)
    const navLinks = document.querySelectorAll('.nav-item');
    navLinks.forEach(link => {
        const href = link.getAttribute('href');
        if (href) {
            const linkPath = href.split('/').pop().toLowerCase();
            if (securedPages.includes(linkPath)) {
                if (!allowed.includes(linkPath)) {
                    link.style.display = 'none';
                }
            }
        }
    });
}


// === Dynamic Roles Management ===
const defaultRoles = [
    { name: 'admin', level: 10, label: 'Admin' }
];

function getSystemRoles() {
    if (EnhancedSecurity.isSystemActivated()) {
        const stored = EnhancedSecurity.getSecureData('shop_roles');
        return (stored && stored.length > 0) ? stored : defaultRoles;
    }
    const local = localStorage.getItem('pos_roles');
    return local ? JSON.parse(local) : defaultRoles;
}

function saveSystemRoles(roles) {
    if (EnhancedSecurity.isSystemActivated()) {
        return EnhancedSecurity.storeSecureData('shop_roles', roles);
    }
    localStorage.setItem('pos_roles', JSON.stringify(roles));
    return true;
}

// Initial Load with Race Condition Protection
if (document.addEventListener) {
    document.addEventListener('DOMContentLoaded', () => {
        // Wait for system data to be ready before enforcing
        if (window.SystemReady) {
            enforcePagePermissions();
        } else {
            // Failsafe: If event already fired or we missed it, 
            // the event listener might hang. But usually SystemReady flag handles that.
            window.addEventListener('SystemDataReady', enforcePagePermissions);
        }
    });
}

// Export functions for global use
window.EnhancedSecurity = EnhancedSecurity;
window.login = login;
window.logout = logout;
window.getCurrentUser = getCurrentUser;
window.hasPermission = hasPermission;
window.canEditProducts = canEditProducts;
window.canManageUsers = canManageUsers;
window.canProcessReturns = canProcessReturns;
window.canViewReports = canViewReports;
window.canDeleteSales = canDeleteSales;
window.canManageVisits = canManageVisits;
window.getActiveUsers = getActiveUsers;
window.addUser = addUser;
window.editUser = editUser;
window.deleteUser = deleteUser;
window.changePassword = changePassword;
window.isSessionValid = isSessionValid;
window.getUserActivity = getUserActivity;
window.getSystemRoles = getSystemRoles;
window.saveSystemRoles = saveSystemRoles;
