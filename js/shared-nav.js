/**
 * Shared Navigation and Footer Component
 * Include this in all pages for consistent UI
 */

const navigationTranslations = {
    en: {
        pos: 'Point of Sale',
        menu_items: 'Menu Items',
        inventory: 'Inventory',
        kitchen: 'Kitchen',
        dine_in: 'Dine-In Tables',
        delivery: 'Delivery',
        tables_mgmt: 'Tables Setup',
        online_ordering: 'Online Ordering',
        service_visits: 'Service Visits',
        vendors: 'Vendors',
        vendor_summary: 'Vendor Summary',
        vendor_report: 'Vendor Financial Report',
        customers: 'Customers',
        spare_parts: 'Spare Parts',
        receipts: 'Receipts',
        reports: 'Reports',
        employees: 'Employees',
        expenses: 'Expenses',
        admin_panel: 'Admin Panel',
        backup: 'Backup',
        logout: 'Logout'
    },
    ar: {
        pos: 'نقطة البيع',
        menu_items: 'قائمة الطعام',
        inventory: 'المخزون',
        kitchen: 'المطبخ',
        dine_in: 'طلبات الطاولات',
        delivery: 'التوصيل',
        tables_mgmt: 'إعدادات الطاولات',
        online_ordering: 'الطلبات الأونلاين',
        service_visits: 'زيارات الصيانة',
        vendors: 'الموردين',
        vendor_summary: 'ملخص الموردين',
        vendor_report: 'التقرير المالي للموردين',
        customers: 'العملاء',
        spare_parts: 'قطع الغيار',
        receipts: 'الفواتير',
        reports: 'التقارير',
        employees: 'الموظفين',
        expenses: 'المصاريف',
        admin_panel: 'لوحة التحكم',
        backup: 'النسخ الاحتياطي',
        logout: 'تسجيل الخروج'
    }
};

/* Which pages this user may open, from the same eight permissions the user form saves.
 * Returns null when the user may see everything (an admin), otherwise a Set of the
 * page files. Pages that belong to the POS family ride on the POS permission, so a
 * cashier with two permissions gets two entries and nothing else. */
const NAV_PERMISSION_OF = {
    'pos.html': 'pos.html',
    /* Dine-in and the tables screens answer to the Tables permission, not to the
     * till's: taking dine-in from someone must not mean taking the till too. */
    'dine-in.html': 'tables.html',
    'delivery.html': 'pos.html',
    'tables.html': 'tables.html',
    'products.html': 'products.html',
    'inventory.html': 'inventory.html',
    'kitchen.html': 'kitchen.html',
    'customers.html': 'customers.html',
    'receipts.html': 'receipts.html',
    'reports.html': 'reports.html',
    'admin.html': 'admin.html',
    'vendors.html': 'vendors.html',
    'vendor-summary-report.html': 'vendors.html',
    'vendor-report.html': 'vendors.html',
    'expenses.html': 'expenses.html',
    'salesmen.html': 'salesmen.html',
    'visits.html': 'visits.html',
    'upcoming-visits.html': 'visits.html',
    'backup.html': 'backup.html',
    'test-settings.html': 'admin.html'
};
const NAV_ROLE_DEFAULTS = {
    manager: ['pos.html', 'products.html', 'inventory.html', 'vendors.html', 'reports.html', 'expenses.html', 'customers.html', 'salesmen.html', 'backup.html'],
    inventory_manager: ['products.html', 'inventory.html', 'vendors.html', 'expenses.html'],
    cashier: ['pos.html', 'customers.html'],
    technician: ['customers.html'],
    salesman: ['pos.html', 'customers.html']
};
window.navAllowedPages = function () {
    let user = null;
    try {
        if (typeof window.getCurrentUser === 'function') user = window.getCurrentUser();
        if (!user) user = JSON.parse(localStorage.getItem('currentUser') || localStorage.getItem('session_user') || 'null');
    } catch (e) { user = null; }
    /* No session yet: show nothing. The menu is drawn again the moment the session
     * arrives, so this is a blank moment, not a lockout. Reading a role out of
     * localStorage instead meant a till that had been an admin once kept offering the
     * whole menu to whoever signed in next. A session that somehow carries no role
     * still gets the till: a till that cannot open the till is a shop that cannot sell. */
    if (!user) return new Set();
    if (!user.role) return new Set(['pos.html']);
    const role = String(user.role).toLowerCase();
    if (role === 'admin' || role === 'owner') return null;
    /* Only the granted list counts. Nothing granted shows the till and nothing else;
     * a role never invents permissions, because a new account with no boxes ticked
     * then looked like a manager. */
    let pages = Array.isArray(user && user.allowedPages) ? user.allowedPages.map(p => String(p).toLowerCase()) : [];
    if (!pages.length) pages = ['pos.html'];
    /* Same rule as UserPermissions.effectivePages on the server: an account saved
     * before the Tables permission existed keeps the dine-in it has today, and the
     * marker written by every save since ends that fallback for that account. */
    if (pages.indexOf('tables-v1') === -1 && pages.indexOf('tables.html') === -1 && pages.indexOf('pos.html') !== -1) {
        pages.push('tables.html');
    }
    return new Set(pages);
};

function navMayOpen(item, allowed) {
    if (allowed === null) return true;
    const perm = NAV_PERMISSION_OF[String(item.href || '').toLowerCase()];
    if (!perm) return true; // a page no permission covers stays as it is
    return allowed.has(perm);
}

/* Every page a staff user can reach must be a page they were given. The shared
 * sidebar was filtered, but four pages (receipts, admin, kitchen, customers) carry
 * their own hardcoded sidebar markup, so a cashier saw the whole menu there. This
 * removes any link to a gated page the user may not open, wherever it sits, and it
 * runs again after every re-render. */
window.enforceNavPermissions = function () {
    const allowed = window.navAllowedPages();
    if (allowed === null) return 0; // an admin keeps the whole menu
    let removed = 0;
    const pageOf = function (value) {
        const file = String(value || '').split(/[?#]/)[0].split('/').pop().toLowerCase();
        return /\.html$/.test(file) ? file : '';
    };
    document.querySelectorAll('a[href]').forEach(function (a) {
        const file = pageOf(a.getAttribute('href'));
        if (!file) return;
        const perm = NAV_PERMISSION_OF[file];
        if (!perm || allowed.has(perm) || allowed.has(file)) return;
        a.remove();
        removed++;
    });
    document.querySelectorAll('[onclick]').forEach(function (el) {
        const match = String(el.getAttribute('onclick') || '').match(/['"]([a-z0-9_-]+\.html)['"]/i);
        if (!match) return;
        const perm = NAV_PERMISSION_OF[match[1].toLowerCase()];
        if (!perm || allowed.has(perm) || allowed.has(match[1].toLowerCase())) return;
        el.remove();
        removed++;
    });
    return removed;
};

/* The page key for the sidebar: the app sets window.currentPage on most pages, but
 * receipts and admin never did, so their own hardcoded sidebar stayed as it was. */
function activePageKey() {
    if (typeof window.currentPage !== 'undefined') return window.currentPage;
    return String((window.location.pathname || '').split('/').pop() || '').replace(/\.html$/, '');
}

function renderNavigation(activePage) {
    const lang = localStorage.getItem('pos_language') || 'en';
    const t = navigationTranslations[lang];

    const navItems = [
        { page: 'pos', label: t.pos, icon: 'point_of_sale', href: 'pos.html', key: 'nav_pos' },
        { page: 'menu', label: t.menu_items, icon: 'menu_book', href: 'products.html', key: 'nav_products' },
        { page: 'inventory', label: t.inventory, icon: 'inventory_2', href: 'inventory.html', key: 'nav_inventory' },
        { page: 'customers', label: t.customers, icon: 'group', href: 'customers.html', key: 'nav_customers' },
        { page: 'kitchen', label: t.kitchen, icon: 'countertops', href: 'kitchen.html', key: 'nav_kitchen' },
        { page: 'dinein', label: t.dine_in, icon: 'table_restaurant', href: 'dine-in.html', key: 'nav_dinein' },
        { page: 'delivery', label: t.delivery, icon: 'local_shipping', href: 'delivery.html', key: 'nav_delivery' },
        { page: 'tables', label: t.tables_mgmt, icon: 'chair', href: 'tables.html', key: 'nav_tables' },
        { page: 'receipts', label: t.receipts, icon: 'receipt_long', href: 'receipts.html', key: 'nav_receipts' },
        { page: 'reports', label: t.reports, icon: 'assessment', href: 'reports.html', key: 'nav_reports' },
        { page: 'vendors', label: t.vendors, icon: 'store', href: 'vendors.html', key: 'nav_vendors' },
        { page: 'vendor-summary', label: t.vendor_summary, icon: 'summarize', href: 'vendor-summary-report.html', key: 'nav_vendor_summary', sub: true, roles: ['admin', 'manager'] },
        { page: 'vendor-report', label: t.vendor_report, icon: 'account_balance', href: 'vendor-report.html', key: 'nav_vendor_report', sub: true, roles: ['admin', 'manager'] },
        { page: 'expenses', label: t.expenses, icon: 'payments', href: 'expenses.html', key: 'nav_expenses' },
        { page: 'salesmen', label: t.employees, icon: 'badge', href: 'salesmen.html', key: 'nav_employees' },
        { page: 'backup', label: t.backup, icon: 'backup', href: 'backup.html', key: 'nav_backup', roles: ['admin', 'manager'] },
        { page: 'admin', label: t.admin_panel, icon: 'settings', href: 'admin.html', key: 'nav_admin' }
    ];

    let navRole = '';
    try { navRole = String(((typeof window.getCurrentUser === 'function' && window.getCurrentUser()) || {}).role || localStorage.getItem('role') || '').toLowerCase(); } catch (e) { /* ignore */ }
    const allowedPages = window.navAllowedPages();

    // Check feature flags from shop settings
    let kitchenEnabled = true;
    let dineInEnabled = true;
    try {
        const shopSettings = window.EnhancedSecurity?.getSecureData('shop_settings');
        if (shopSettings) {
            if (shopSettings.enableKitchen === false) kitchenEnabled = false;
            if (shopSettings.enableDineIn === false) dineInEnabled = false;
        }
    } catch (e) { /* keep defaults */ }

    let navHTML = '';
    navItems.forEach(item => {
        // Respect feature flags
        if (item.roles && !item.roles.includes(navRole)) return;
        // The menu must not offer what the page will refuse.
        if (!navMayOpen(item, allowedPages)) return;
        if (item.page === 'kitchen' && !kitchenEnabled) return;
        if ((item.page === 'dinein' || item.page === 'tables') && !dineInEnabled) return;

        const isActive = activePage === item.page;
        const activeClass = isActive
            ? 'bg-slate-800 border-l-4 border-blue-500 text-white'
            : 'text-slate-400 hover:text-white hover:bg-slate-800 transition-colors';

        navHTML += `
        <a class="flex items-center gap-3 ${item.sub ? 'py-2' : 'px-6 py-3'} ${activeClass}" ${item.sub ? 'style="padding-inline-start:3rem;padding-inline-end:1.5rem"' : ''} href="${item.href}">
            <span class="material-symbols-outlined ${item.sub ? 'text-lg' : 'text-xl'}">${item.icon}</span>
            <span class="${item.sub ? 'text-xs' : 'text-sm'} font-medium" data-i18n-key="${item.key}">${item.label}</span>
        </a>
        `;
    });

    // Logout Button (Standard)
    navHTML += `
    <button onclick="confirmLogout()" class="w-full flex items-center gap-3 px-6 py-3 text-red-400 hover:text-red-300 hover:bg-slate-800 transition-colors text-left">
        <span class="material-symbols-outlined text-xl">logout</span>
        <span class="text-sm font-medium" data-i18n-key="logout">${t.logout}</span>
    </button>
    `;

    return navHTML;
}



// Native file inputs show browser-language text ("Choose File" / "No file chosen") that cannot be localized.
// Hide the native control and show a styled, translated button + file name instead.
function localizeFileInputs() {
    const lang = localStorage.getItem('pos_language') || 'en';
    const T = lang === 'ar'
        ? { choose: 'اختيار ملف', none: 'لم يتم اختيار ملف' }
        : { choose: 'Choose File', none: 'No file chosen' };
    document.querySelectorAll('input[type="file"]').forEach(input => {
        if (input.dataset.fileLocalized) return;
        input.dataset.fileLocalized = '1';
        input.style.display = 'none';
        const wrap = document.createElement('div');
        wrap.className = 'file-input-ui';
        wrap.style.cssText = 'display:flex;align-items:center;gap:12px;flex-wrap:wrap;';
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.textContent = T.choose;
        btn.style.cssText = 'padding:8px 16px;border:0;border-radius:9999px;background:#eff6ff;color:#1d4ed8;font-size:14px;font-weight:700;cursor:pointer;';
        btn.onmouseenter = () => { btn.style.background = '#dbeafe'; };
        btn.onmouseleave = () => { btn.style.background = '#eff6ff'; };
        const name = document.createElement('span');
        name.textContent = T.none;
        name.style.cssText = 'font-size:14px;color:#64748b;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:100%;';
        btn.addEventListener('click', () => input.click());
        input.addEventListener('change', () => {
            name.textContent = input.files && input.files[0] ? input.files[0].name : T.none;
        });
        wrap.appendChild(btn);
        wrap.appendChild(name);
        input.insertAdjacentElement('afterend', wrap);
    });
}
window.localizeFileInputs = localizeFileInputs;

window.confirmLogout = async function () {
    const lang = localStorage.getItem('pos_language') || 'en';
    const doLogout = () => {
        if (window.logout) window.logout();
        else window.location.href = 'index.html';
    };
    // The browser's own confirm shows the site address above the question, which reads
    // like a warning; the till's dialog is the same question without that.
    if (typeof window.posConfirm === 'function') {
        const go = await window.posConfirm(
            'Log out of this till?',
            'تسجيل الخروج من الكاشير؟',
            { titleAr: 'تسجيل الخروج', titleEn: 'Log out', okAr: 'خروج', okEn: 'Log out', cancelAr: 'رجوع', cancelEn: 'Back', danger: true });
        if (go) doLogout();
        return;
    }
    if (confirm(lang === 'ar' ? 'هل أنت متأكد من تسجيل الخروج؟' : 'Are you sure you want to logout?')) doLogout();
};

// Auto-apply navigation and footer on page load
document.addEventListener('DOMContentLoaded', () => {
    // Apply navigation if sidebar nav exists
    // Apply navigation
    // Priority: .sidebar nav (if specific structure), else aside nav, else aside .nav-container
    const navContainer = document.querySelector('.sidebar nav') || document.querySelector('aside nav') || document.querySelector('#dynamic-nav');

    if (navContainer) {
        navContainer.innerHTML = renderNavigation(activePageKey());
    }
    window.enforceNavPermissions();

    // Inject Custom Scrollbar Styles Globally
    if (!document.getElementById('scrollbar-styles')) {
        const style = document.createElement('style');
        style.id = 'scrollbar-styles';
        style.textContent = `
            ::-webkit-scrollbar { width: 6px; height: 6px; }
            ::-webkit-scrollbar-track { background: transparent; }
            ::-webkit-scrollbar-thumb { background: #cbd5e1; border-radius: 3px; }
            ::-webkit-scrollbar-thumb:hover { background: #94a3b8; }
        `;
        document.head.appendChild(style);
    }

    setupMobileNav();
    localizeFileInputs();

    // 🛡️ Bulletproof Global Autofill Neutralizer:
    // Prevent Chromium/Edge/Safari/password managers from filling search inputs with saved login credentials (e.g. 'admin')
    try {
        if (!document.getElementById('prevent-autofill-decoy')) {
            const decoy = document.createElement('div');
            decoy.id = 'prevent-autofill-decoy';
            decoy.style.cssText = 'position: absolute; top: -9999px; left: -9999px; width: 0; height: 0; overflow: hidden; opacity: 0; pointer-events: none;';
            decoy.setAttribute('aria-hidden', 'true');
            decoy.innerHTML = `
                <input type="text" name="fake_username_autofill" tabindex="-1" autocomplete="username">
                <input type="password" name="fake_password_autofill" tabindex="-1" autocomplete="current-password">
            `;
            document.body.prepend(decoy);
        }

        const searchSelector = '#searchBox, #productSearch, #custSearchPos, #receiptSearch, #item-search, [type="search"], input[placeholder*="Search" i], input[placeholder*="search" i], input[placeholder*="بحث" i]';
        
        function sanitizeSearchInputs() {
            const inputs = document.querySelectorAll(searchSelector);
            inputs.forEach(input => {
                input.setAttribute('autocomplete', 'chrome-off');
                input.setAttribute('autocorrect', 'off');
                input.setAttribute('spellcheck', 'false');

                // Apply readonly guard to block browser credential autofill
                if (!input._autofillGuarded) {
                    input._autofillGuarded = true;
                    input._userInteracted = false;

                    // If input isn't actively focused, make it readonly
                    if (document.activeElement !== input) {
                        input.setAttribute('readonly', 'readonly');
                    }

                    const unlock = () => {
                        input.removeAttribute('readonly');
                        input._userInteracted = true;
                    };

                    input.addEventListener('focus', unlock);
                    input.addEventListener('pointerdown', unlock);
                    input.addEventListener('mousedown', unlock);
                    input.addEventListener('touchstart', unlock);
                    input.addEventListener('keydown', () => { input._userInteracted = true; });

                    input.addEventListener('blur', () => {
                        if (!input.value) {
                            input.setAttribute('readonly', 'readonly');
                            input._userInteracted = false;
                        }
                    });
                }

                // If input got populated by browser autofill before any user interaction, clear it
                if (!input._userInteracted && input.value && document.activeElement !== input) {
                    input.value = '';
                    input.dispatchEvent(new Event('input', { bubbles: true }));
                }
            });
        }

        sanitizeSearchInputs();
        setTimeout(sanitizeSearchInputs, 50);
        setTimeout(sanitizeSearchInputs, 150);
        setTimeout(sanitizeSearchInputs, 350);
        setTimeout(sanitizeSearchInputs, 700);
        setTimeout(sanitizeSearchInputs, 1500);
        setTimeout(sanitizeSearchInputs, 3000);
    } catch (e) {
        console.warn('Autofill neutralizer error:', e);
    }
});

// Feature toggles from the admin panel (Kitchen screen, Hall tables) have to be
// applied to the menu on every page. Most pages carry a static sidebar with the
// links written into the HTML, so the toggle never removed them there: the admin
// switch looked dead even though it saved. This hides or shows those links from
// the saved setting, on whatever markup the page shipped with.
function readShopSettings() {
    try {
        const cached = window.EnhancedSecurity?.getSecureData('shop_settings');
        if (cached && Object.keys(cached).length) return cached;
    } catch (e) { /* fall through to the local backup */ }
    // The server copy lands a moment after first paint; the data layer keeps a
    // tenant-scoped backup in localStorage that is there immediately.
    try {
        const session = JSON.parse(localStorage.getItem('pos_backup_session') || localStorage.getItem('currentUser') || 'null');
        const tenantId = session?.tenantId || session?.tenant_id || session?.user?.tenantId || session?.user?.tenant_id;
        const raw = tenantId ? localStorage.getItem(`pos_backup_${tenantId}_shop_settings`) : null;
        if (raw) return JSON.parse(raw) || {};
    } catch (e) { /* no backup yet */ }
    return null;
}

/* A tax row's name is tenant data and shops type it in English ("dine in service"),
 * so an Arabic till showed English in the middle of the cart. The well-known service
 * taxes get their Arabic name here; anything the shop named itself stays as typed. */
window.taxDisplayName = function (name, lang) {
    var raw = String(name == null ? '' : name).trim();
    if ((lang || 'en') !== 'ar') return raw;
    var key = raw.toLowerCase().replace(/\s+/g, ' ');
    var known = {
        'dine in service': 'خدمة الصالة',
        'dine-in service': 'خدمة الصالة',
        'service': 'خدمة',
        'service charge': 'خدمة',
        'vat': 'ضريبة القيمة المضافة',
        'tax': 'ضريبة',
        'sales tax': 'ضريبة المبيعات',
        'delivery': 'توصيل',
        'delivery fee': 'رسوم توصيل',
        'takeaway': 'تيك أواي',
        'take away': 'تيك أواي'
    };
    return known[key] || raw;
};

window.applyNavFeatureFlags = function () {
    const settings = readShopSettings();
    if (!settings) return false; // nothing known yet, leave the menu alone
    const kitchenOn = settings.enableKitchen !== false;
    const dineInOn = settings.enableDineIn !== false;
    document.querySelectorAll('a[href]').forEach(function (a) {
        const href = (a.getAttribute('href') || '').split('?')[0].split('/').pop().toLowerCase();
        if (href === 'kitchen.html') {
            a.style.display = kitchenOn ? '' : 'none';
        } else if (href === 'dine-in.html' || href === 'dinein.html' || href === 'tables.html') {
            a.style.display = dineInOn ? '' : 'none';
        }
    });
    return true;
};

// The POS header offers Tables only when the tenant sells dine-in. Same rule as the
// menu, applied to the chip that sits in the sale screen.
window.applyPosHeaderFeatureFlags = function () {
    const settings = readShopSettings();
    if (!settings) return false; // nothing known yet, leave the header alone
    /* Dine-in needs the shop to sell it and this account to be allowed the Tables
     * page. A session that has not arrived yet is not a refusal: the chip stays as
     * it is and the next pass decides. */
    const allowed = window.navAllowedPages();
    const tablesAllowed = allowed === null || allowed.size === 0 || allowed.has('tables.html');
    const dineInOn = settings.enableDineIn !== false && tablesAllowed;
    const btn = document.getElementById('posTablesBtn');
    if (btn) btn.style.display = dineInOn ? '' : 'none';
    /* The same flag decides whether dine-in is an order type at all. */
    if (typeof window.applyDineInOrderTypeAvailability === 'function') {
        window.applyDineInOrderTypeAvailability(dineInOn);
    }
    return true;
};

if (typeof document !== 'undefined') {
    // The chip is in the page markup, so the flag lands as soon as the settings do.
    // They can arrive a moment after first paint, so retry briefly and stop.
    const applyHeaderFlags = function () { try { window.applyPosHeaderFeatureFlags(); } catch (e) { } };
    document.addEventListener('DOMContentLoaded', function () {
        applyHeaderFlags();
        let tries = 0;
        const timer = setInterval(function () {
            tries += 1;
            let done = false;
            try { done = window.applyPosHeaderFeatureFlags(); } catch (e) { }
            if (done || tries >= 10) clearInterval(timer);
        }, 400);
    });
    window.addEventListener('load', applyHeaderFlags);
}

// Repaint the generated navigation too, then re-apply the flags.
window.refreshNavigation = function () {
    const containers = [document.querySelector('.sidebar nav'), document.querySelector('aside nav'), document.querySelector('#dynamic-nav')].filter(Boolean);
    if (containers.length) {
        const html = renderNavigation(activePageKey());
        containers.forEach(function (c) { c.innerHTML = html; });
    }
    window.enforceNavPermissions();
    return window.applyNavFeatureFlags();
};
window.addEventListener('SystemDataReady', () => { window.refreshNavigation(); });
/* The session is verified after the page has already painted, so the menu and the
 * name in the header are drawn once more when it lands. Without this the till showed
 * whatever the markup started with - a full menu and the word Admin. */
window.addEventListener('instinct-session-ready', function (event) {
    try { window.refreshNavigation(); } catch (e) {}
    try {
        const user = (event && event.detail && event.detail.user) || (window.getCurrentUser ? window.getCurrentUser() : null);
        const nameEl = document.getElementById('currentUserName');
        if (nameEl && user && (user.fullName || user.username)) nameEl.textContent = user.fullName || user.username;
    } catch (e) {}
});
[600, 1800, 4000].forEach(function (ms) {
    setTimeout(function () { try { window.refreshNavigation(); } catch (e) {} }, ms);
});

// Listen for Language Changes to re-render sidebar
window.addEventListener('languageChanged', (e) => {
    // Re-render navigation
    const navContainer = document.querySelector('.sidebar nav') || document.querySelector('aside nav') || document.querySelector('#dynamic-nav');
    if (navContainer) {
        navContainer.innerHTML = renderNavigation(activePageKey());
    }
    window.enforceNavPermissions();
    // Re-render footer if exists (not implemented yet but good practice)
});

function setupMobileNav() {
    // 1. Check if sidebar exists
    const sidebar = document.querySelector('aside');
    if (!sidebar) return;

    // 2. Ensure Sidebar has ID
    if (!sidebar.id) sidebar.id = 'sidebar';

    // 3. Inject Mobile Overlay if missing
    if (!document.getElementById('mobile-overlay')) {
        const overlay = document.createElement('div');
        overlay.id = 'mobile-overlay';
        overlay.className = 'fixed inset-0 bg-black/50 z-30 hidden lg:hidden glass transition-opacity';
        overlay.onclick = toggleSidebar;
        document.body.appendChild(overlay);
    }

    // 4. Create Toggle Function globally
    // 4. Create Toggle Function globally
    window.toggleSidebar = function () {
        const s = document.getElementById('sidebar');
        const o = document.getElementById('mobile-overlay');
        if (!s || !o) return; // Safeguard

        const isClosed = s.classList.contains('-translate-x-full');

        if (isClosed) {
            s.classList.remove('-translate-x-full');
            o.classList.remove('hidden');
        } else {
            s.classList.add('-translate-x-full');
            o.classList.add('hidden');
        }
    }
}
// Ensure it's available even if setupMobileNav hasn't run yet (failsafe)
window.toggleSidebar = window.toggleSidebar || function () { console.warn('Sidebar not ready'); };

// ===================== GLOBAL MANAGER PIN OVERRIDE SYSTEM =====================
let _pinCallback = null;
let _pinCancelCallback = null;

function _buildPinNumpad() {
    const numpad = document.getElementById('pin-numpad');
    if (!numpad || numpad.children.length > 0) return;
    const keys = [1, 2, 3, 4, 5, 6, 7, 8, 9, '', 0, '⌫'];
    keys.forEach(k => {
        const btn = document.createElement('button');
        btn.textContent = k;
        btn.style.cssText = `padding:13px 0; background:#0f172a; border:1.5px solid #334155; border-radius:10px; color:${k === '' ? 'transparent' : '#f1f5f9'}; font-size:18px; font-weight:700; cursor:${k === '' ? 'default' : 'pointer'};`;
        if (k !== '') {
            btn.onmousedown = () => btn.style.background = '#1e3a5f';
            btn.onmouseup = () => btn.style.background = '#0f172a';
            if (k === '⌫') {
                btn.onclick = () => { const inp = document.getElementById('pin-entry-input'); inp.value = inp.value.slice(0, -1); };
            } else {
                btn.onclick = () => { const inp = document.getElementById('pin-entry-input'); if (inp.value.length < 8) inp.value += k; };
            }
        }
        numpad.appendChild(btn);
    });
}

function injectManagerPinModal() {
    if (document.getElementById('managerPinModal')) return;

    const modal = document.createElement('div');
    modal.id = 'managerPinModal';
    modal.style.cssText = 'display:none; position:fixed; inset:0; z-index:2147483001; background:rgba(0,0,0,0.65); align-items:center; justify-content:center;';
    modal.innerHTML = `
    <div style="background:#1e293b; border:1px solid #334155; border-radius:20px; padding:28px; width:300px; max-width:92vw; text-align:center; box-shadow:0 25px 60px rgba(0,0,0,0.5); font-family: sans-serif;">
      <div style="font-size:32px; margin-bottom:6px;">🔒</div>
      <h3 style="color:#f1f5f9; font-weight:700; font-size:16px; margin-bottom:4px;">Manager Authorization</h3>
      <p id="pin-action-label" style="color:#94a3b8; font-size:12px; margin-bottom:18px;">Enter manager PIN to continue</p>
      <input id="pin-entry-input" type="password" maxlength="8" autocomplete="off"
        style="width:100%; box-sizing:border-box; background:#0f172a; border:2px solid #334155; border-radius:12px; padding:12px 16px; color:#f1f5f9; font-size:24px; letter-spacing:10px; text-align:center; outline:none; margin-bottom:16px;"
        onkeydown="if(event.key==='Enter') confirmManagerPin()">
      <div style="display:grid; grid-template-columns:repeat(3,1fr); gap:8px; margin-bottom:14px;" id="pin-numpad"></div>
      <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px;">
        <button onclick="confirmManagerPin()"
          style="padding:12px; background:#d97706; border:none; border-radius:12px; color:#fff; font-weight:700; cursor:pointer;">
          ✓ Confirm
        </button>
        <button onclick="cancelManagerPin()"
          style="padding:12px; background:#334155; border:none; border-radius:12px; color:#94a3b8; font-weight:700; cursor:pointer;">
          Cancel
        </button>
      </div>
      <p id="pin-error-msg" style="color:#ef4444; font-size:12px; margin-top:10px; min-height:16px;"></p>
    </div>
    `;
    document.body.appendChild(modal);
}

window.requireManagerPin = function(actionLabel, onSuccess, onCancel) {
    const settings = window.EnhancedSecurity?.getSecureData('shop_settings') || {};
    if (!settings.managerPin) {
        onSuccess();
        return;
    }
    injectManagerPinModal();
    _pinCallback = onSuccess;
    _pinCancelCallback = onCancel || null;
    const modal = document.getElementById('managerPinModal');
    const label = document.getElementById('pin-action-label');
    const input = document.getElementById('pin-entry-input');
    const errEl = document.getElementById('pin-error-msg');
    if (label) label.textContent = actionLabel || 'Enter manager PIN to continue';
    if (input) input.value = '';
    if (errEl) errEl.textContent = '';
    _buildPinNumpad();
    if (modal) modal.style.display = 'flex';
    setTimeout(() => input?.focus(), 100);
};

/* The promise form of the manager PIN, for flows that run as steps inside an async
 * function: resolves true when the PIN is accepted, or at once when the shop has set
 * none, and false when the manager backs out. The void paths use it the way the
 * discount and the cart removal already use requireManagerPin. */
window.askManagerPin = function (actionEn, actionAr) {
    return new Promise(function (resolve) {
        if (typeof window.requireManagerPin !== 'function') { resolve(true); return; }
        const label = actionAr ? (actionEn + ' / ' + actionAr) : actionEn;
        window.requireManagerPin(label, function () { resolve(true); }, function () { resolve(false); });
    });
};

window.confirmManagerPin = function () {
    const settings = window.EnhancedSecurity?.getSecureData('shop_settings') || {};
    const entered = document.getElementById('pin-entry-input')?.value || '';
    const errEl = document.getElementById('pin-error-msg');
    if (entered === settings.managerPin) {
        document.getElementById('managerPinModal').style.display = 'none';
        if (_pinCallback) { _pinCallback(); _pinCallback = null; }
    } else {
        if (errEl) errEl.textContent = '❌ Incorrect PIN. Try again.';
        const input = document.getElementById('pin-entry-input');
        if (input) input.value = '';
    }
};

window.cancelManagerPin = function () {
    document.getElementById('managerPinModal').style.display = 'none';
    const input = document.getElementById('pin-entry-input');
    if (input) input.value = '';
    if (_pinCancelCallback) { _pinCancelCallback(); _pinCancelCallback = null; }
    _pinCallback = null;
};

// Ensure modal injected on load
document.addEventListener('DOMContentLoaded', () => {
    injectManagerPinModal();
});



// ─── Free-trial banner (shows days left; hidden once the business is subscribed) ───
(function () {
    if (location.pathname.endsWith('index.html') || location.pathname === '/' || location.pathname.endsWith('register.html') || location.pathname.endsWith('super-admin.html')) return;
    fetch('/api/auth/subscription', { credentials: 'include' }).then(r => r.ok ? r.json() : null).then(d => {
        if (!d || d.plan !== 'free_trial' || d.daysLeft == null) return;
        const ar = localStorage.getItem('pos_language') === 'ar';
        const n = d.daysLeft;
        const arDays = n === 0 ? 'تنتهي اليوم' : n === 1 ? 'يوم واحد' : n === 2 ? 'يومان' : n <= 10 ? n + ' أيام' : n + ' يوم';
        const text = ar ? 'تجربة مجانية: متبقي ' + arDays : 'Free trial: ' + (n === 0 ? 'ends today' : n + (n === 1 ? ' day' : ' days') + ' left');
        const el = document.createElement('div');
        el.id = 'trial-banner';
        el.textContent = text;
        el.title = d.endsAt ? new Date(d.endsAt).toLocaleString() : '';
        el.style.cssText = 'position:fixed;top:6px;left:50%;transform:translateX(-50%);z-index:9999;background:' + (n <= 1 ? '#dc2626' : '#f59e0b') + ';color:#fff;font:600 12px sans-serif;padding:4px 14px;border-radius:999px;box-shadow:0 2px 6px rgba(0,0,0,.25);pointer-events:none';
        document.body.appendChild(el);
    }).catch(() => {});
})();


// ─── Print helper: prints HTML in a hidden iframe (no popup window, so the page never freezes) ───
window.printHtml = function (html, opts) {
    var o = opts || {};
    var kind = o.kind || 'receipt';
    var settings = (window.getPrintSettings ? window.getPrintSettings() : {});
    var agentPrinter = o.printer || (window.PrintAgent ? window.PrintAgent.printerFor(kind, settings.station) : '');

    var ar = (localStorage.getItem('pos_language') === 'ar');

    /* Reports can be saved as a PDF on this PC instead of printed. */
    if (kind === 'report' && settings && settings.reportMode === 'pdf' && window.PrintAgent && window.PrintAgent.isPaired() && window.PrintAgent.savePdf) {
        window.PrintAgent.savePdf(html, { title: o.title || 'Report' }).then(function (res) {
            if (res && res.saved) {
                window.PrintAgent.showBanner(ar
                    ? 'اتحفظ التقرير: ' + (res.path || res.file || '')
                    : 'Report saved: ' + (res.path || res.file || ''));
                return;
            }
            window.PrintAgent.showBanner(ar
                ? 'التقارير كـPDF محتاجة تحديث برنامج الطباعة. الطباعة هتطلع نافذة المتصفح لحد ما تحدّثه.'
                : 'Saving reports as PDF needs an updated print helper. Printing through the browser dialog for now.');
            window.printViaFrame(html);
        }, function () {
            window.PrintAgent.showBanner(ar
                ? 'مقدرتش أحفظ التقرير كـPDF. الطباعة هتطلع نافذة المتصفح.'
                : 'Could not save the report as PDF. Printing through the browser dialog.');
            window.printViaFrame(html);
        });
        return;
    }

    // Local print agent on this PC: print silently to the mapped printer.
    // Anything that goes wrong falls through to the browser dialog below.
    if (window.PrintAgent && window.PrintAgent.isPaired() && agentPrinter) {
        window.PrintAgent.printDocument(window.stripSelfPrint(html), { printer: agentPrinter, kind: kind, title: o.title || 'Receipt', drawer: o.drawer })
            .then(function (res) {
                if (res && res.printed) {
                    // The receipt is out; a drawer that did not open must still be said out loud.
                    if (res.drawer && res.drawer.ok === false) {
                        var whyDrawer = window.PrintAgent.explainDrawer ? window.PrintAgent.explainDrawer(res.drawer) : '';
                        if (whyDrawer) window.PrintAgent.showBanner(whyDrawer);
                    }
                    return;
                }
                var why = window.PrintAgent.explain(res);
                if (why) window.PrintAgent.showBanner(why);
                /* A closed bill with no receipt has to say so where the cashier is
                 * looking. Falling back to the dialog alone is what made this silent:
                 * by the time it fires there is no user gesture behind it and Chrome
                 * can refuse without a word. He gets one line naming the reason and
                 * the dialog if he wants it. */
                if (kind === 'receipt' && typeof window.posConfirm === 'function') {
                    var reason = why || ('reason: ' + ((res && (res.reason || res.code)) || 'unknown'));
                    window.posConfirm(
                        'The receipt did not print.\n' + reason + '\nThe bill is saved. Print it through the browser dialog instead?',
                        'الإيصال ما طبعش.\n' + reason + '\nالفاتورة محفوظة. تحب تطبعه من نافذة المتصفح؟',
                        { titleAr: 'الإيصال ما طبعش', titleEn: 'Receipt did not print', okAr: 'اطبع من المتصفح', okEn: 'Print via browser', cancelAr: 'بعدين', cancelEn: 'Later' }
                    ).then(function (go) { if (go) window.printViaFrame(html); });
                    return;
                }
                window.printViaFrame(html);
            });
        return;
    }

    // Paired but nothing chosen for this kind of document: say so once, then
    // still print through the dialog so no receipt is lost.
    if (window.PrintAgent && window.PrintAgent.isPaired() && !agentPrinter) {
        var whyNoPrinter = window.PrintAgent.explain({ reason: 'no-printer', kind: kind });
        if (whyNoPrinter) window.PrintAgent.showBanner(whyNoPrinter);
    }

    window.printViaFrame(html);
};

/* Print one element silently through the agent (or the dialog when the agent
 * is not there). opts: kind ('receipt' | 'invoice'), paper ('A4' | '80mm' | '58mm'), title. */
/* Popups: a page opened with window.open() hands its document here so the same
   agent-or-dialog decision applies. kind 'report' and 'invoice' both mean the
   A4 office printer; 'receipt' keeps the thermal printer. */
window.printPopup = function (docHtml, opts) {
    var o = opts || {};
    var paper = o.paper === '80mm' ? '72mm 297mm' : o.paper === '58mm' ? '48mm 297mm' : 'A4';
    var margin = paper === 'A4' ? '10mm' : '0';
    var css = '<style>@page { size: ' + paper + '; margin: ' + margin + '; }</style>';
    var html = String(docHtml || '');
    var withHead = html.replace(/<head[^>]*>/i, function (m) { return m + css; });
    if (withHead === html) withHead = css + html;
    window.printHtml(withHead, { kind: o.kind || 'report', title: o.title || 'Print', paper: paper });
};

window.printElement = function (el, opts) {
    var o = opts || {};
    if (!el) return;
    var clone = el.cloneNode(true);
    clone.querySelectorAll('button, .receipt-actions, script').forEach(function (n) { n.remove(); });
    var paper = o.paper === '80mm' ? '72mm 297mm' : o.paper === '58mm' ? '48mm 297mm' : 'A4';
    var margin = paper === 'A4' ? '10mm' : '0';
    var dir = (localStorage.getItem('pos_language') === 'ar') ? 'rtl' : 'ltr';
    var html = '<!doctype html><html dir="' + dir + '"><head><meta charset="utf-8">' +
        '<style>@page { size: ' + paper + '; margin: ' + margin + '; }' +
        'html,body{margin:0;padding:0;background:#fff;}' +
        'body{font-family:Arial,"Segoe UI",sans-serif;color:#000;}' +
        'table{width:100%;border-collapse:collapse;}' +
        'img{max-width:100%;}</style></head><body>' + clone.outerHTML + '</body></html>';
    window.printHtml(html, { kind: o.kind || 'receipt', title: o.title || 'Print', paper: paper });
};

/* A document that calls print() itself works in an iframe, but the print agent
 * renders the HTML in a headless browser to build the PDF, and a self-printing page
 * there renders nothing: the receipt reached the agent and produced no paper. Strip
 * it before the agent sees it, and keep the dialog path doing what it always did. */
window.stripSelfPrint = function (html) {
    return String(html || '').replace(/<script>[^<]*window\.print\(\)[^<]*<\/script>/g, '');
};

window.printViaFrame = function (html) {
    try {
        const old = document.getElementById('printFrame');
        if (old) old.remove();
        const iframe = document.createElement('iframe');
        iframe.id = 'printFrame';
        iframe.setAttribute('aria-hidden', 'true');
        iframe.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
        document.body.appendChild(iframe);
        const cleaned = window.stripSelfPrint(html);
        const doc = iframe.contentWindow.document;
        doc.open();
        doc.write(cleaned);
        doc.close();
        setTimeout(() => {
            try { iframe.contentWindow.focus(); iframe.contentWindow.print(); } catch (e) { console.error('Print failed:', e); }
            setTimeout(() => { try { iframe.remove(); } catch (e) {} }, 60000);
        }, 400);
    } catch (e) { console.error('Print failed:', e); }
};

// ─── Print settings: paper width, silent print, station routing ───
window.getPrintSettings = function () {
    var shop = {};
    try {
        shop = (window.EnhancedSecurity && window.EnhancedSecurity.getSecureData('shop_settings')) || {};
    } catch (e) { shop = {}; }
    // The printer choices and the drawer setting live in the account too, so a
    // till that never opened Admin > Printing still picks them up.
    if (window.PrintAgent && window.PrintAgent.seedFromSettings && shop.agentPrinters) {
        window.PrintAgent.seedFromSettings(shop.agentPrinters);
    }
    var raw = String(shop.paperWidth || localStorage.getItem('paperWidth') || '80');
    var paperWidth = raw === '58' ? 58 : 80;
    var small = paperWidth === 58;
    return {
        paperWidth: paperWidth,
        /* The page must be the head's printable width, not the roll's nominal
           width: a 58mm head prints 48mm (384 dots at 203dpi) and an 80mm head
           72mm (576 dots). Printing a 58mm page on a 48mm head makes the driver
           scale it down and throw away resolution before the 1-bit conversion. */
        pageWidthMm: small ? 48 : 72,
        contentWidthMm: small ? 46 : 70,
        baseFontPx: small ? 9.5 : 11.5,
        cellFontPx: small ? 8.5 : 11,
        headingFontPx: small ? 12 : 15,
        summaryFontPx: small ? 10 : 12,
        footerFontPx: small ? 9 : 10.5,
        // Kept for older callers; the receipt logo now fills the content column
        // (width: 100%) instead of being capped by height.
        logoMaxHeightPx: small ? 44 : 70,
        silent: shop.silentPrint === true || shop.silentPrint === 'yes' || localStorage.getItem('silentPrint') === '1',
        station: String(localStorage.getItem('printStation') || '').trim(),
        printers: shop.printers || {},
        stations: (function () {
            if (Array.isArray(shop.stationNames)) return shop.stationNames.slice();
            var seen = {}, out = [];
            Object.keys(shop.printers || {}).forEach(function (cat) {
                var st = String(shop.printers[cat] || '').trim();
                if (st && !seen[st]) { seen[st] = 1; out.push(st); }
            });
            return out;
        })(),
        stationPrinters: (window.PrintAgent ? (window.PrintAgent.getMap().stations || {}) : {})
    };
};

// Splits an order into one group per station. Items whose category has no
// station mapped come back as their own group (station: '') so they are never
// silently dropped. Order of groups follows the order items appear.
window.groupItemsByStation = function (items, products, settings) {
    var ps = settings || (window.getPrintSettings ? window.getPrintSettings() : {});
    var map = ps.printers || {};
    var groups = {}, order = [];

    function addLine(it) {
        var cat = (window.printItemCategory ? window.printItemCategory(it, products) : (it.category || '')) || '';
        var station = String(map[cat] || '').trim();
        var key = station || '__unmapped__';
        if (!groups[key]) {
            groups[key] = { station: station, items: [], categories: [] };
            order.push(key);
        }
        groups[key].items.push(it);
        if (!station) {
            var label = cat || '(no category)';
            if (groups[key].categories.indexOf(label) === -1) groups[key].categories.push(label);
        }
    }

    function findProduct(id) {
        var list = products || [];
        for (var i = 0; i < list.length; i++) {
            if (list[i] && String(list[i].id) === String(id)) return list[i];
        }
        return null;
    }

    (items || []).forEach(function (it) {
        // A bundle is one line at one price, but the kitchen still has to make
        // every component on its own station. Expand the line here, keeping its
        // quantity and note, so nothing is dropped and nothing is counted twice.
        var components = it && (it.bundleComponents || it.bundleItems);
        if (components && components.length) {
            var lineQty = Number(it.qty) || 1;
            components.forEach(function (c) {
                var component = findProduct(c.productId || c.id);
                addLine({
                    id: c.productId || c.id,
                    name: c.name || (component ? component.name : '') || '',
                    qty: lineQty * (Number(c.qty) || 1),
                    sizeId: c.sizeId || null,
                    sizeName: c.sizeName || '',
                    note: it.note || '',
                    fromBundle: it.name || ''
                });
            });
            return;
        }
        addLine(it);
    });

    return order.map(function (k) { return groups[k]; });
};

// ─── Kitchen tickets ─────────────────────────────────────────────────────
// One ticket per station, each to that station's own printer. The POS calls
// this when an order is sent to the kitchen and the kitchen screen calls it
// for its Print button, so both produce the same ticket.
window.printMenuForKitchen = function () {
    try { if (window.DB && typeof window.DB.getParts === 'function') return window.DB.getParts() || []; } catch (e) {}
    try { return JSON.parse(localStorage.getItem('spare_parts') || localStorage.getItem('products') || '[]'); } catch (e) { return []; }
};

// ─── Paper language ───────────────────────────────────────
// The kitchen ticket and the customer receipt follow the language chosen in
// the app (localStorage pos_language). Fixed wording is translated here;
// product names and comments always print exactly as the operator typed them.
window.printPaperLang = function () {
    try { return (localStorage.getItem('pos_language') || 'en') === 'ar' ? 'ar' : 'en'; } catch (e) { return 'en'; }
};

/* One sentence for "this screen is not on your account". A refused page, a refused
 * write and a refused kitchen board all say the same thing: which screen, and who can
 * give it. It names the screen because "this page is not available" leaves the cashier
 * guessing what he is missing, and it never shows the server's own English body. */
window.pageRefusalInfo = function (page) {
    const key = String(page || '').toLowerCase();
    const ar = window.printPaperLang() === 'ar';
    const names = {
        'tables.html': { ar: 'شاشة الترابيزات', en: 'The Tables screen' },
        'dine-in.html': { ar: 'شاشة الترابيزات', en: 'The Tables screen' },
        'kitchen.html': { ar: 'شاشة المطبخ', en: 'The Kitchen screen' },
        'pos.html': { ar: 'شاشة الكاشير', en: 'The till' },
        'delivery.html': { ar: 'شاشة التوصيل', en: 'The Delivery screen' },
        'products.html': { ar: 'قائمة الطعام', en: 'The menu' },
        'inventory.html': { ar: 'المخزون', en: 'Inventory' },
        'customers.html': { ar: 'العملاء', en: 'Customers' },
        'receipts.html': { ar: 'الفواتير', en: 'Receipts' },
        'reports.html': { ar: 'التقارير', en: 'Reports' },
        'expenses.html': { ar: 'المصروفات', en: 'Expenses' },
        'vendors.html': { ar: 'الموردين', en: 'Vendors' },
        'salesmen.html': { ar: 'المندوبين', en: 'Salesmen' },
        'backup.html': { ar: 'النسخ الاحتياطي', en: 'Backup' },
        'admin.html': { ar: 'لوحة التحكم', en: 'The admin panel' }
    };
    const name = names[key] || { ar: 'الصفحة دي', en: 'This page' };
    const arText = name.ar + ' مش متاحة لحسابك. كلّم المدير لو محتاجها.';
    const enText = name.en + ' is not on your account. Ask the manager if you need it.';
    return {
        lang: ar ? 'ar' : 'en',
        page: key,
        title: ar ? 'الصفحة دي مش متاحة' : 'This page is not available',
        ar: arText,
        en: enText,
        text: ar ? arText : enText
    };
};

/* The tenant's own label for the order number (Admin > Shop Settings), stored
 * per tenant in shop_settings. Empty means the app's default label in the
 * current language. */
window.orderNumberLabel = function (lang) {
    var L = lang || window.printPaperLang();
    var custom = '';
    try { custom = String(localStorage.getItem('orderNumberLabel') || '').trim(); } catch (e) { custom = ''; }
    if (custom) return custom;
    var entry = window.translations && window.translations.receipt_no;
    var def = entry && entry[L] ? String(entry[L]) : (L === 'ar' ? 'رقم الإيصال' : 'Receipt No');
    return def.replace(/[:\uFF1A]\s*$/, '').trim();
};

/* One order number, one format, everywhere it is shown.
 * The server issues four digits (0001). Older records and fallbacks drifted
 * into #1, #011 and even a slice of a uuid (#73332), which reads like a real
 * number and is not one. Every display site goes through here: digits are
 * padded to four, a KOT- kitchen ticket keeps its own prefix, and anything
 * else (an internal id) renders as the caller's placeholder instead of
 * pretending to be a number. */
window.formatOrderNo = function (value) {
    var raw = (value === null || value === undefined) ? '' : String(value).trim();
    if (!raw) return '';
    raw = raw.replace(/^#+/, '').trim();
    if (!raw) return '';
    if (/^\d+$/.test(raw)) return '#' + raw.padStart(4, '0');
    if (/^kot-/i.test(raw)) return '#' + raw;
    return '';
};

/* Clock times the way the receipts already print them: 24-hour, Latin digits,
 * in both languages, so an Arabic screen does not mix "9س 22د" with "06:40 PM". */
window.formatClockTime = function (value) {
    var d = (value instanceof Date) ? value : new Date(value);
    if (!d || isNaN(d.getTime())) return '';
    return d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false });
};

/* Arabic has to render on the paper of a PC that may have no Arabic font
 * installed, and the print program renders from a local file with headless
 * Chrome, so the font is embedded in the HTML itself (js/print-font-ar.js). */
window.printFontFaceCss = function () {
    var data = window.PRINT_AR_FONT;
    if (!data) return '';
    return "@font-face{font-family:'TashgheelArabic';src:url(" + data + ") format('woff2');font-weight:400 700;font-style:normal;font-display:block;}";
};
window.printArabicFontFamily = function () {
    return (window.PRINT_AR_FONT ? "'TashgheelArabic', " : '') + "'Segoe UI', Tahoma, Arial, sans-serif";
};

// A kitchen ticket carries what the line cook needs and nothing else: the order
// number, the station, the time, the items and their comments. No system
// wording, no server id, no batch chatter.
// A table name often already reads "Table 11" or "طاولة ١١". Prefixing it again
// printed "طاولة Table 11", so the word is only added when it is missing.
window.kitchenTableLine = function (name, ar) {
    var raw = String(name == null ? '' : name).trim();
    if (!raw) return '';
    if (/^(table|t\s*\d|طاولة|ترابيزة)/i.test(raw)) return raw;
    return (ar ? 'طاولة ' : 'Table ') + raw;
};
window.buildKitchenTicketHtml = function (sale, ps) {
    var pset = ps || (window.getPrintSettings ? window.getPrintSettings() : { paperWidth: 80, contentWidthMm: 72, station: '' });
    var paperWidth = pset.paperWidth || 80;
    var contentWidth = pset.contentWidthMm || (paperWidth === 58 ? 48 : 72);
    var small = paperWidth === 58;
    var lang = window.printPaperLang ? window.printPaperLang() : 'en';
    var ar = lang === 'ar';
    var L = ar
        ? { kitchen: 'مطبخ', additions: 'إضافات', table: 'طاولة', modify: 'تعديل' }
        : { kitchen: 'KITCHEN', additions: 'ADDITIONS', table: 'Table', modify: 'MODIFIED' };
    var esc = function (v) {
        return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
        });
    };
    // A note typed once, or the same quick tag tapped twice, prints once.
    var cleanNote = function (text) {
        var seen = {}, out = [];
        String(text == null ? '' : text).split(',').forEach(function (part) {
            var p = part.trim();
            if (!p) return;
            var key = p.toLowerCase();
            if (seen[key]) return;
            seen[key] = 1;
            out.push(p);
        });
        return out.join(', ');
    };
    var date = sale.date ? new Date(sale.date) : new Date();
    // 24-hour clock, Latin digits in both languages: the floor reads the time at
    // a glance and Arabic-Indic digits at 11px on thermal paper are harder to tell apart.
    var time = date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false });
    /* One number per order, taken at open on the server. A kitchen draft that
       somehow has no number yet shows its KOT id alone: a customer-facing
       label must never sit on top of an internal id. */
    var orderNo = String(sale.orderNo || '');
    var headline = orderNo || String(sale.kotId || '') || String(sale.receiptNo || sale.id || '');
    var kind = sale._modification === true ? L.modify : (sale._addition === true ? L.additions : L.kitchen);
    var orderNote = cleanNote(sale.note);
    var orderLabel = orderNo && window.orderNumberLabel ? window.orderNumberLabel(lang) : '';
    var fontFace = (ar && window.printFontFaceCss) ? window.printFontFaceCss() : '';
    var fontFamily = (ar && window.printArabicFontFamily) ? window.printArabicFontFamily() : "'Courier New', monospace";

    return `
    <html dir="${ar ? 'rtl' : 'ltr'}" lang="${lang}">
    <head>
        <title>${esc(headline)}</title>
        <style>
            ${fontFace}
            @page { size: ${pset.pageWidthMm || paperWidth}mm 297mm; margin: 0; }
            body { font-family: ${fontFamily}; padding: 4px; width: ${contentWidth}mm; box-sizing: border-box; margin: 0 auto; color: #000; font-size: ${small ? 11 : 14}px; text-align: ${ar ? 'right' : 'left'}; }
            .top { text-align: center; border-bottom: 2px dashed #000; padding-bottom: 6px; margin-bottom: 8px; }
            /* letter-spacing breaks the joins between Arabic letters, so it only applies in English */
            .kind { font-size: ${small ? 12 : 15}px; font-weight: bold; letter-spacing: ${ar ? '0' : '2px'}; }
            .olabel { font-size: ${small ? 10 : 12}px; font-weight: bold; margin-top: 3px; word-break: break-word; overflow-wrap: anywhere; }
            .order { font-size: ${small ? 22 : 28}px; font-weight: bold; direction: ltr; unicode-bidi: isolate; }
            .where { font-size: ${small ? 11 : 13}px; margin-top: 2px; }
            .item { display: flex; align-items: flex-start; margin-bottom: 8px; }
            .qty { font-size: ${small ? 16 : 20}px; font-weight: bold; width: ${small ? 30 : 40}px; flex: none; }
            .details { flex: 1; min-width: 0; word-break: break-word; overflow-wrap: anywhere; }
            .name { font-size: ${small ? 14 : 18}px; font-weight: bold; }
            .item-note { font-size: ${small ? 12 : 15}px; font-weight: bold; display: block; margin-top: 2px; }
            .addons { font-size: ${small ? 10 : 12}px; margin-top: 2px; }
            .removed .name, .removed .qty { text-decoration: line-through; }
            .removed .item-note { font-weight: bold; }
            .note { font-size: ${small ? 12 : 15}px; font-weight: bold; border: 2px solid #000; padding: 3px 5px; display: block; margin-bottom: 8px; }
            .end { border-top: 2px dashed #000; margin-top: 8px; }
        </style>
    </head>
    <body>
        <div class="top">
            <div class="kind">${kind}</div>
            ${orderLabel ? `<div class="olabel">${esc(orderLabel)}</div>` : ''}
            <div class="order">${esc(headline)}</div>
            ${pset.station ? `<div class="where">${esc(pset.station)}</div>` : ''}
            ${sale.tableName ? `<div class="where">${esc(window.kitchenTableLine ? window.kitchenTableLine(sale.tableName, ar) : sale.tableName)}</div>` : ''}
            <div class="where">${time}</div>
        </div>

        ${orderNote ? `<div class="note">${esc(orderNote)}</div>` : ''}

        <div class="items">
            ${(sale.items || []).map(function (item) {
                var itemNote = cleanNote(item.note);
                var cancelled = item._removed === true;
                return `
                <div class="item${cancelled ? ' removed' : ''}">
                    <div class="qty">${cancelled ? '-' : ''}${esc(item.qty)}</div>
                    <div class="details">
                        <div class="name">${esc(item.name)}</div>
                        ${item.sizeName ? `<div>(${esc(item.sizeName)})</div>` : ''}
                        ${itemNote ? `<span class="item-note">** ${esc(itemNote)} **</span>` : ''}
                        ${(function () {
                            /* A box can hold the same choice twice; the kitchen reads one
                             * line with a count instead of the same name twice. */
                            var seen = {};
                            var order = [];
                            (item.options || []).forEach(function (o) {
                                /* A choice may arrive without ids (an older ticket, a
                                 * rebuilt line): fall back to the name so two different
                                 * choices never collapse into one. */
                                var key = (o.groupId || o.groupName || '') + ':' + (o.productId || o.name || '');
                                if (!seen[key]) { seen[key] = { name: o.name, count: 0 }; order.push(key); }
                                seen[key].count += 1;
                            });
                            return order.map(function (key) {
                                var e = seen[key];
                                return `<div class="addons">• ${e.count > 1 ? e.count + 'x ' : ''}${esc(e.name)}</div>`;
                            }).join('');
                        })()}
                        ${cancelled ? `<span class="item-note">** ${esc(ar ? 'ملغي' : 'CANCELLED')} **</span>` : ''}
                        ${(item.addons || []).map(function (a) { return `<div class="addons">+ ${esc(a.name)}</div>`; }).join('')}
                    </div>
                </div>
            `;
            }).join('')}
        </div>

        <div class="end"></div>
    </body>
    </html>
    `;
};

/* Print the kitchen ticket(s) for one sale. Returns
 * { printed, tickets: [{station, printer, ok}], notPrinted: [station labels] }.
 * Nothing is ever dropped silently: a station with no printer on this PC, or a
 * printer name the machine does not have, is reported to the operator.
 * opts: { addition: true, batchNo: 2 } for an additions ticket. */
window.printKitchenTickets = function (sale, opts) {
    var o = opts || {};
    var ps = window.getPrintSettings ? window.getPrintSettings() : { paperWidth: 80, contentWidthMm: 72, station: '' };
    var items = ((sale && sale.items) || []).filter(function (i) { return i && Number(i.qty) > 0; });
    var summary = { printed: false, tickets: [], notPrinted: [] };
    if (!items.length) { summary.reason = 'no-items'; return Promise.resolve(summary); }

    var products = window.printMenuForKitchen();
    var groups = window.groupItemsByStation
        ? window.groupItemsByStation(items, products, ps)
        : [{ station: '', items: items, categories: [] }];

    // Lines whose category has no station ride on this device's station ticket
    // when it has one, otherwise they get their own ticket.
    var unmapped = groups.filter(function (g) { return !g.station; });
    var jobs = groups.filter(function (g) { return !!g.station; });
    if (unmapped.length) {
        var host = ps.station ? jobs.filter(function (j) { return j.station === ps.station; })[0] : null;
        if (host) {
            host.items = host.items.concat(unmapped[0].items);
            host.categories = (host.categories || []).concat(unmapped[0].categories);
        } else {
            jobs.push(unmapped[0]);
        }
    }

    var agent = window.PrintAgent;
    var paired = !!(agent && agent.isPaired());
    var stationPrinters = {};
    try { stationPrinters = (agent && agent.getMap().stations) || {}; } catch (e) { stationPrinters = {}; }
    var printerNames = Object.keys(stationPrinters).filter(function (k) { return !!stationPrinters[k]; });
    // A shop with one station printer has nothing to route: lines with no
    // station go there instead of being refused.
    var onlyPrinter = printerNames.length === 1 ? stationPrinters[printerNames[0]] : '';

    if (!paired) {
        var offline = agent ? agent.explain({ reason: 'offline', kind: 'kitchen' }) : '';
        if (offline) agent.showBanner(offline);
    }

    var chain = Promise.resolve();
    jobs.forEach(function (job) {
        chain = chain.then(function () {
            var printer = agent ? agent.printerFor('kitchen', job.station) : '';
            if (!printer && !job.station && onlyPrinter) printer = onlyPrinter;
            var ticket = Object.assign({}, sale, {
                items: job.items,
                _addition: !!o.addition,
                _modification: !!o.modification,
                _batchNo: o.batchNo || null,
                _unmappedNote: (job.categories || []).length ? job.categories.join(', ') : ''
            });
            var html = window.buildKitchenTicketHtml(ticket, Object.assign({}, ps, { station: job.station }));

            if (paired && printer) {
                return agent.printDocument(html, { kind: 'kitchen', station: job.station, title: 'Kitchen ticket ' + (job.station || 'unmapped') })
                    .then(function (res) {
                        if (res && res.printed) {
                            summary.printed = true;
                            summary.tickets.push({ station: job.station, printer: printer, ok: true });
                            return;
                        }
                        summary.tickets.push({ station: job.station, printer: printer, ok: false, reason: res && res.reason, code: res && res.code });
                        var why = agent.explain(res);
                        if (why) agent.showBanner(why);
                        summary.notPrinted.push(job.station || 'items with no station');
                    });
            }
            if (paired) {
                // Paired, but nothing is chosen for this station on this PC.
                var whyNo = agent.explain({ reason: 'no-printer', kind: 'kitchen', station: job.station });
                if (whyNo) agent.showBanner(whyNo);
                summary.notPrinted.push(job.station || 'items with no station');
                return;
            }
            // No print program on this PC. This used to call the browser print
            // dialog straight from the sale, and that call blocks the page until the
            // dialog is answered: on a machine with no print agent the till froze
            // mid-sale. The ticket is kept instead and printed only if the cashier
            // asks for it from the banner, so a missing agent can never block a sale.
            summary.browserPending = (summary.browserPending || []).concat(html);
            summary.notPrinted.push(job.station || 'items with no station');
            summary.offline = true;
            window._pendingKitchenPrints = summary.browserPending.slice();
        });
    });
    return chain.then(function () { return summary; });
};

// The tickets kept because no print program was reachable. Printing is the
// cashier's choice, never something the sale path does on its own.
window.printPendingKitchenTickets = function () {
    var list = window._pendingKitchenPrints || [];
    if (!list.length) return false;
    window._pendingKitchenPrints = [];
    list.forEach(function (html, i) {
        setTimeout(function () { window.printViaFrame(html); }, i * 1200);
    });
    return true;
};

// One plain sentence for the operator when a kitchen ticket did not print.
window.kitchenPrintMessage = function (summary) {
    if (!summary) return '';
    var ar = false;
    try { ar = (localStorage.getItem('pos_language') || 'en') === 'ar'; } catch (e) {}
    if (summary.reason === 'no-items') return ar ? 'مفيش أصناف في التيكيت.' : 'This ticket has no items.';
    if (summary.offline && summary.notPrinted && summary.notPrinted.length) {
        return ar
            ? 'الطلب اتبعت للمطبخ، بس مفيش برنامج طباعة شغال على الجهاز فالتيكيت ما طبعش. البيع كمّل عادي. تقدر تطبعه من زر الطباعة في الشريط الأحمر.'
            : 'The order reached the kitchen, but no print program is running on this PC, so the ticket did not print. The sale went through. You can print it from the button on the red bar.';
    }
    if (summary.notPrinted && summary.notPrinted.length) {
        var list = summary.notPrinted.join('\u060C ');
        return ar
            ? 'التيكيت اتحفظ بس مطبعتش على محطة: ' + list + '. اختار طابعة لكل محطة من Admin > Printing.'
            : 'The ticket was saved but did not print for: ' + summary.notPrinted.join(', ') + '. Choose a printer for each station in Admin > Printing.';
    }
    return '';
};

// @page rule so the browser print dialog stops defaulting to A4 on a roll printer.
window.printPageCss = function (ps) {
    var p = ps || window.getPrintSettings();
    // "auto" is not a valid second length in @page size, so the rule was dropped by
    // every browser and the dialog fell back to A4. A roll is 297mm tall.
    return '@page { size: ' + (p.pageWidthMm || p.paperWidth) + 'mm 297mm; margin: 0; }';
};

// Category of an order line, looked up from the local product list.
window.printItemCategory = function (item, products) {
    var list = products || [];
    for (var i = 0; i < list.length; i++) {
        var pr = list[i];
        if (!pr) continue;
        if (pr.id && item.id && String(pr.id) === String(item.id)) return pr.category || '';
        if (pr.name && item.name && String(pr.name).trim() === String(item.name).trim()) return pr.category || '';
    }
    return item.category || '';
};


// ─── Arabic fallback translator (only active when UI language is Arabic) ───
if (localStorage.getItem('pos_language') === 'ar' && !window.__arFallbackLoaded) {
    window.__arFallbackLoaded = true;
    const s = document.createElement('script');
    s.src = 'js/ar-fallback.js?v=20261128a';
    document.head.appendChild(s);
}
