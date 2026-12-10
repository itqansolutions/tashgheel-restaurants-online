/* The pages a staff account can be granted, the one line that says what that account
 * will see when it signs in, and the two rules that stop a save from locking anyone
 * out. The Users screen reads this file for its checkboxes and its sentence; the
 * server reads the same file before it writes, so what the admin reads on screen is
 * the rule that actually runs. The server stays the source of truth: nothing here
 * invents a permission, it only describes the list the server already stores. */
(function (root, factory) {
  const api = factory();
  if (root) root.UserPermissions = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : null, function () {
  'use strict';

  /* Same keys the sidebar reads (js/shared-nav.js). A page that is not in this list
   * cannot be granted from the screen, and an unknown key in the database is ignored
   * rather than shown as a checkbox nobody can explain. */
  const PAGES = [
    { key: 'pos.html', ar: 'نقطة البيع', note: 'الكاشير والطلبات، ومعاها التوصيل' },
    { key: 'tables.html', ar: 'الترابيزات', note: 'الطلبات على الطاولة، ومن غيرها مفيش صالة خالص' },
    { key: 'products.html', ar: 'قائمة الطعام', note: '' },
    { key: 'inventory.html', ar: 'المخزون', note: '' },
    { key: 'kitchen.html', ar: 'المطبخ', note: '' },
    { key: 'customers.html', ar: 'العملاء', note: '' },
    { key: 'receipts.html', ar: 'الفواتير', note: '' },
    { key: 'reports.html', ar: 'التقارير', note: '' },
    { key: 'vendors.html', ar: 'الموردين', note: '' },
    { key: 'expenses.html', ar: 'المصاريف', note: '' },
    { key: 'salesmen.html', ar: 'الموظفين', note: '' },
    { key: 'backup.html', ar: 'النسخ الاحتياطي', note: '' },
    { key: 'admin.html', ar: 'لوحة التحكم', note: 'الإعدادات والمستخدمين والفروع' }
  ];

  const ROLE_LABELS = {
    admin: 'أدمن',
    owner: 'المالك',
    manager: 'مدير',
    cashier: 'كاشير',
    inventory_manager: 'مسؤول مخزون',
    technician: 'فني',
    waiter: 'وايتر',
    salesman: 'مندوب',
    chef: 'شيف',
    kitchen: 'مطبخ'
  };

  /* The roles the till treats as full access. Keep this identical to the bypass in
   * js/shared-nav.js and js/auth.js: for these the page list is not consulted. */
  const FULL_ACCESS_ROLES = ['admin', 'owner', 'super_admin'];

  function roleKey(role) {
    return String(role == null ? '' : role).trim().toLowerCase();
  }

  function hasFullAccess(role) {
    return FULL_ACCESS_ROLES.indexOf(roleKey(role)) !== -1;
  }

  function roleLabel(role) {
    const key = roleKey(role);
    if (ROLE_LABELS[key]) return ROLE_LABELS[key];
    const raw = String(role == null ? '' : role).trim();
    return raw || 'بدون دور';
  }

  /* The Tables permission is new. An account that has never been saved since this
   * key existed has no tables.html in its list, and reading that as "no dine-in"
   * would take the tables screen and the dine-in order type away from every cashier
   * the moment this ships. So: pos.html with no tables.html entry and no marker
   * below means "not decided yet" and keeps the dine-in it has today. Every save
   * from now on writes the marker into the list, and from then on a missing
   * tables.html is a real refusal with no fallback. The same rule lives in
   * js/shared-nav.js for the menu and in the server guard; keep the three equal. */
  const PAGES_MARKER = 'tables-v1';
  const TABLES_PAGE = 'tables.html';

  function rawKeys(pages) {
    return (Array.isArray(pages) ? pages : []).map(function (p) {
      return String(p == null ? '' : p).trim().toLowerCase();
    }).filter(Boolean);
  }

  /* What this account may actually open. */
  function effectivePages(pages) {
    const list = normalize(pages);
    const raw = rawKeys(pages);
    if (raw.indexOf(PAGES_MARKER) !== -1) return list;
    if (list.indexOf(TABLES_PAGE) === -1 && list.indexOf('pos.html') !== -1) list.push(TABLES_PAGE);
    return list;
  }

  /* Has this account been saved since the Tables permission shipped? Until it has,
   * nothing on the server refuses it a page: it keeps exactly the access it has today. */
  function isDecided(pages) {
    return rawKeys(pages).indexOf(PAGES_MARKER) !== -1;
  }

  /* What gets written back to the database for this account. */
  function storedPages(pages) {
    const list = normalize(pages);
    if (list.length) list.push(PAGES_MARKER);
    return list;
  }

  /* Keep only pages that exist, in the screen's order, each once. */
  function normalize(pages) {
    const wanted = new Set((Array.isArray(pages) ? pages : []).map(function (p) {
      return String(p == null ? '' : p).trim().toLowerCase();
    }).filter(Boolean));
    return PAGES.map(function (p) { return p.key; }).filter(function (key) { return wanted.has(key); });
  }

  function pageLabel(key) {
    const found = PAGES.find(function (p) { return p.key === key; });
    return found ? found.ar : key;
  }

  /* The sentence the admin reads before saving, and the one the row shows after the
   * save came back from the server. */
  function describeAccess(role, pages) {
    if (hasFullAccess(role)) {
      return {
        full: true,
        blocked: false,
        headline: 'هيشوف كل الشاشات',
        detail: 'دور ' + roleLabel(role) + ' بيفتح كل الشاشات، ومربعات الصفحات مش بتحدد له حاجة.',
        pages: []
      };
    }
    const list = normalize(pages);
    if (!list.length) {
      return {
        full: false,
        blocked: true,
        headline: 'مش هيعرف يدخل أي شاشة',
        detail: 'من غير ولا صفحة مختارة المستخدم مالوش شاشة يدخلها، فمش هينفع نحفظه كده.',
        pages: []
      };
    }
    const labels = list.map(pageLabel);
    /* The till comes with delivery, and no longer with the tables: dine-in has its own
     * box now, so the preview must not promise it. */
    const posNote = list.indexOf('pos.html') !== -1 ? ' نقطة البيع معاها التوصيل والدليفري.' : '';
    return {
      full: false,
      blocked: false,
      headline: 'هيشوف عند الدخول: ' + labels.join('، '),
      detail: (list.length === 1 ? 'شاشة واحدة بس.' : list.length + ' شاشات، ومش هيشوف غيرهم.') + posNote,
      pages: list
    };
  }

  /* The two saves that would leave someone with nothing to open. Runs on the screen
   * before the request and again on the server before the write. */
  function validateSave(input) {
    const opts = input || {};
    const role = opts.role;
    const errors = [];
    const sameAccount = opts.actorId != null && opts.targetId != null &&
      String(opts.actorId) === String(opts.targetId);

    if (sameAccount && hasFullAccess(opts.actorRole) && !hasFullAccess(role)) {
      errors.push({
        code: 'SELF_LOCKOUT',
        ar: 'مش هينفع تحوّل حسابك لدور ' + roleLabel(role) + ' — كده تقفل نفسك برّه لوحة التحكم. سيب حسابك أدمن، وغيّر دور حساب تاني بدلها.'
      });
    }

    if (!hasFullAccess(role) && normalize(opts.pages).length === 0) {
      errors.push({
        code: 'NO_PAGES',
        ar: 'اختر صفحة واحدة على الأقل — من غير صفحات المستخدم مش هيعرف يدخل أي شاشة.'
      });
    }

    return { ok: errors.length === 0, errors: errors };
  }

  return {
    PAGES: PAGES,
    ROLE_LABELS: ROLE_LABELS,
    FULL_ACCESS_ROLES: FULL_ACCESS_ROLES,
    roleKey: roleKey,
    roleLabel: roleLabel,
    hasFullAccess: hasFullAccess,
    normalize: normalize,
    effectivePages: effectivePages,
    isDecided: isDecided,
    storedPages: storedPages,
    PAGES_MARKER: PAGES_MARKER,
    TABLES_PAGE: TABLES_PAGE,
    pageLabel: pageLabel,
    describeAccess: describeAccess,
    validateSave: validateSave
  };
});
