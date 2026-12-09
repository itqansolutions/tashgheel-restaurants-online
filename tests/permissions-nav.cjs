/* The menu offers only what the page will let the user open, and every page a
 * permission covers is gated on the page itself - a typed URL bounces like a click. */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

let pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('PASS ' + name); }
  else { fail++; console.log('FAIL ' + name + (detail ? ' -> ' + detail : '')); }
}
const read = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');

function loadNav(user, opts) {
  const store = new Map([['pos_language', 'en']]);
  const sandbox = {
    console,
    localStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: (k) => store.delete(k)
    },
    document: {
      querySelectorAll: () => [], querySelector: () => null, getElementById: () => null,
      addEventListener() {}, readyState: 'complete',
      documentElement: { dir: 'ltr', lang: 'en' }, body: { dir: 'ltr', classList: { contains: () => false } }
    },
    location: { pathname: '/pos.html', href: '' },
    setTimeout, clearTimeout,
    fetch: async () => ({ ok: false, json: async () => null }),
    navigator: { language: 'en-US' },
    getCurrentUser: () => user,
    EnhancedSecurity: { getSecureData: () => (opts && opts.shop) || null }
  };
  sandbox.window = sandbox;
  sandbox.window.addEventListener = () => {};
  sandbox.window.dispatchEvent = () => {};
  sandbox.CustomEvent = class { constructor() {} };
  vm.createContext(sandbox);
  vm.runInContext(read('js/shared-nav.js'), sandbox, { filename: 'shared-nav.js' });
  return sandbox;
}

// ---------- a cashier with two permissions ----------
{
  const sandbox = loadNav({ role: 'cashier', allowedPages: ['pos.html', 'customers.html'] });
  const html = sandbox.window.renderNavigation ? sandbox.window.renderNavigation('pos') : sandbox.renderNavigation('pos');
  check('the menu renders', typeof html === 'string' && html.length > 0);
  check('it shows the till', /href="pos\.html"/.test(html));
  check('it shows customers', /href="customers\.html"/.test(html));
  check('it hides products', !/href="products\.html"/.test(html));
  check('it hides inventory', !/href="inventory\.html"/.test(html));
  check('it hides reports', !/href="reports\.html"/.test(html));
  check('it hides the admin panel', !/href="admin\.html"/.test(html));
  check('it hides receipts', !/href="receipts\.html"/.test(html));
  const allowed = sandbox.window.navAllowedPages();
  check('the permission set is the two pages', allowed && allowed.size === 2, allowed && [...allowed].join(','));
}

// ---------- an admin sees everything ----------
{
  const sandbox = loadNav({ role: 'admin', allowedPages: [] });
  const html = sandbox.renderNavigation('pos');
  check('an admin still sees the admin panel', /href="admin\.html"/.test(html));
  check('an admin still sees reports', /href="reports\.html"/.test(html));
  check('an admin is not filtered', sandbox.window.navAllowedPages() === null);
}

// ---------- a user with no stored pages falls back to the role defaults ----------
{
  const sandbox = loadNav({ role: 'cashier', allowedPages: [] });
  const set = sandbox.window.navAllowedPages();
  check('a cashier default keeps the till', set && set.has('pos.html'), set && [...set].join(','));
  check('a cashier default has no admin panel', set && !set.has('admin.html'));
}

// ---------- the POS family rides on the POS permission ----------
{
  const sandbox = loadNav({ role: 'cashier', allowedPages: ['pos.html'] });
  const html = sandbox.renderNavigation('pos');
  check('the POS permission also shows the table screen', /href="dine-in\.html"/.test(html));
  check('and the delivery screen', /href="delivery\.html"/.test(html));
  check('but not the kitchen screen', !/href="kitchen\.html"/.test(html));
}

// ---------- every gated page is gated on the page itself ----------
{
  const auth = read('js/auth.js');
  for (const page of ['pos.html', 'kitchen.html', 'inventory.html', 'dine-in.html', 'delivery.html', 'tables.html', 'products.html', 'customers.html', 'receipts.html', 'reports.html', 'admin.html', 'expenses.html', 'salesmen.html', 'backup.html', 'vendors.html']) {
    const inList = new RegExp("'" + page.replace('.', '\\.') + "'").test(auth.split('const securedPages')[1].split('];')[0]);
    check('auth gates ' + page, inList);
  }
  check('the POS screens map to the POS permission',
    /else if \(\['dine-in\.html', 'delivery\.html', 'tables\.html'\]\.includes\(path\)\) permPath = 'pos\.html';/.test(auth));
  check('the admin bypass is still there', /Bypassing Enforcement/.test(auth));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
