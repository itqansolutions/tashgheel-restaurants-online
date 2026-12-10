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
  const store = new Map([['pos_language', 'en'], ...((opts && opts.store) || [])]);
  const sandbox = {
    console,
    localStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: (k) => store.delete(k)
    },
    document: {
      querySelectorAll: (sel) => (sel === 'a[href]' ? (opts && opts.links) || [] : []),
      querySelector: () => null, getElementById: () => null,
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
  /* An account saved before the Tables permission existed keeps the dine-in it has
   * today, so the set carries tables.html on top of the two granted pages. */
  check('the permission set is the two pages plus the tables fallback',
    allowed && allowed.size === 3 && allowed.has('pos.html') && allowed.has('customers.html') && allowed.has('tables.html'),
    allowed && [...allowed].join(','));
}

// ---------- an admin sees everything ----------
{
  const sandbox = loadNav({ role: 'admin', allowedPages: [] });
  const html = sandbox.renderNavigation('pos');
  check('an admin still sees the admin panel', /href="admin\.html"/.test(html));
  check('an admin still sees reports', /href="reports\.html"/.test(html));
  check('an admin is not filtered', sandbox.window.navAllowedPages() === null);
}

// ---------- nothing granted means the till and nothing else ----------
{
  const sandbox = loadNav({ role: 'cashier', allowedPages: [] });
  const set = sandbox.window.navAllowedPages();
  check('nothing granted still keeps the till', set && set.has('pos.html'), set && [...set].join(','));
  check('nothing granted hides the admin panel', set && !set.has('admin.html'));
  check('nothing granted hides reports', set && !set.has('reports.html'));
  check('nothing granted hides customers', set && !set.has('customers.html'), set && [...set].join(','));
}
{
  // A brand new account whose role usually means more must not be given more.
  const sandbox = loadNav({ role: 'manager', allowedPages: [] });
  const set = sandbox.window.navAllowedPages();
  check('a manager with nothing granted gets the till only',
    set && set.size === 2 && set.has('pos.html') && set.has('tables.html'), set && [...set].join(','));
  const html = sandbox.renderNavigation('pos');
  check('a manager with nothing granted sees no reports', !/href="reports\.html"/.test(html));
}

// ---------- the POS family rides on the POS permission ----------
{
  const sandbox = loadNav({ role: 'cashier', allowedPages: ['pos.html'] });
  const html = sandbox.renderNavigation('pos');
  check('the POS permission also shows the table screen', /href="dine-in\.html"/.test(html));
  check('and the delivery screen', /href="delivery\.html"/.test(html));
  check('but not the kitchen screen', !/href="kitchen\.html"/.test(html));
}

// ---------- once an account is saved, its list is the whole story ----------
{
  // Saved since the Tables permission shipped, with Tables left unticked: no tables
  // screen, no dine-in, and the till and delivery are untouched.
  const sandbox = loadNav({ role: 'cashier', allowedPages: ['pos.html', 'tables-v1'] });
  const set = sandbox.window.navAllowedPages();
  check('a saved list without tables drops the tables screen', set && !set.has('tables.html'), set && [...set].join(','));
  check('and drops dine-in with it', set && !set.has('dine-in.html'));
  const html = sandbox.renderNavigation('pos');
  check('the menu no longer offers dine-in', !/href="dine-in\.html"/.test(html));
  check('the menu still offers delivery', /href="delivery\.html"/.test(html));
}
{
  // The same list with Tables ticked keeps both.
  const sandbox = loadNav({ role: 'cashier', allowedPages: ['pos.html', 'tables.html', 'tables-v1'] });
  const set = sandbox.window.navAllowedPages();
  check('a saved list with tables keeps them', set && set.has('tables.html'));
  const html = sandbox.renderNavigation('pos');
  check('and keeps dine-in in the menu', /href="dine-in\.html"/.test(html));
}

// ---------- every gated page is gated on the page itself ----------
{
  const auth = read('js/auth.js');
  for (const page of ['pos.html', 'kitchen.html', 'inventory.html', 'dine-in.html', 'delivery.html', 'tables.html', 'products.html', 'customers.html', 'receipts.html', 'reports.html', 'admin.html', 'expenses.html', 'salesmen.html', 'backup.html', 'vendors.html']) {
    const inList = new RegExp("'" + page.replace('.', '\\.') + "'").test(auth.split('const securedPages')[1].split('];')[0]);
    check('auth gates ' + page, inList);
  }
  check('dine-in and the tables screens map to the Tables permission',
    /else if \(\['dine-in\.html', 'tables\.html'\]\.includes\(path\)\) permPath = 'tables\.html';/.test(auth));
  check('delivery still maps to the POS permission',
    /else if \(path === 'delivery\.html'\) permPath = 'pos\.html';/.test(auth));
  check('the admin bypass is still there', /Bypassing Enforcement/.test(auth));
  check('a refused session save does not restore the previous session',
    /const rollback = \(\) => \{\s*if \(key === 'session'\) return;/.test(auth));
  check('the gate asks the server who is signed in', /async function askServerSession\(\)/.test(auth));
  check('the admin bypass takes its role from the server answer',
    /const verifiedSession = await askServerSession\(\);/.test(auth) && /if \(verifiedSession\) \{/.test(auth));
  check('the gate compares the cached session with the server answer',
    /sessionMatches\(EnhancedSecurity.getSecureData\('session'\), verifiedSession\)/.test(auth));
}

// ---------- a hardcoded sidebar on a page the shared nav does not own ----------
{
  const made = (href) => {
    const node = { href, removed: false, getAttribute: () => href, remove() { this.removed = true; } };
    return node;
  };
  const links = [made('pos.html'), made('reports.html'), made('admin.html'), made('receipts.html'),
                 made('customers.html'), made('products.html'), made('index.html')];
  const sandbox = loadNav({ role: 'cashier', allowedPages: ['pos.html', 'customers.html'] }, { links });
  const removed = sandbox.window.enforceNavPermissions();
  const state = Object.fromEntries(links.map((l) => [l.href, l.removed]));
  check('the sweep runs and reports what it removed', removed === 4, JSON.stringify(state));
  check('the till link survives', state['pos.html'] === false);
  check('the customers link survives', state['customers.html'] === false);
  check('the reports link is gone', state['reports.html'] === true);
  check('the admin link is gone', state['admin.html'] === true);
  check('the receipts link is gone', state['receipts.html'] === true);
  check('the products link is gone', state['products.html'] === true);
  check('a page no permission covers is left alone', state['index.html'] === false);
}
{
  const links = [{ href: 'admin.html', removed: false, getAttribute: () => 'admin.html', remove() { this.removed = true; } }];
  const sandbox = loadNav({ role: 'admin', allowedPages: [] }, { links });
  const removed = sandbox.window.enforceNavPermissions();
  check('an admin loses nothing', removed === 0 && links[0].removed === false);
}
{
  // receipts.html and admin.html never set window.currentPage, so the shared sidebar
  // was never rendered there and their own hardcoded markup stayed.
  const nav = fs.readFileSync(path.join(__dirname, '..', 'js', 'shared-nav.js'), 'utf8');
  check('the sidebar renders without window.currentPage', /function activePageKey\(\)/.test(nav));
  check('the sweep runs on load', /window\.enforceNavPermissions\(\);\n\n    \/\/ Inject Custom Scrollbar/.test(nav));
  check('the sweep runs on every re-render', /window\.enforceNavPermissions\(\);\n    return window\.applyNavFeatureFlags\(\);/.test(nav));
}

{
  // The till had been signed in as an admin earlier. The next person signs in and the
  // menu is drawn before the session is verified: it must not borrow the old role.
  const sandbox = loadNav({ role: 'cashier', allowedPages: ['pos.html', 'customers.html'] }, { store: [['role', 'admin']] });
  const allowed = sandbox.window.navAllowedPages();
  check('a stored admin role does not leak to the next user',
    allowed !== null && allowed.size === 3 && !allowed.has('admin.html') && !allowed.has('reports.html'),
    allowed && [...allowed].join(','));
  const html = sandbox.renderNavigation('pos');
  check('the next user does not see reports', !/href="reports\.html"/.test(html));
  check('the next user does not see the admin panel', !/href="admin\.html"/.test(html));
}
{
  // No session at all yet: offer nothing rather than everything.
  const sandbox = loadNav(null, { store: [['role', 'admin']] });
  const allowed = sandbox.window.navAllowedPages();
  check('no session means no pages, not all of them', !!allowed && typeof allowed.has === 'function' && allowed.size === 0);
  const html = sandbox.renderNavigation('pos');
  check('no session renders no admin links', !/href="admin\.html"/.test(html) && !/href="reports\.html"/.test(html));
}
{
  // The header says Admin before anyone has told it otherwise, and the menu is drawn
  // before the session lands - both are repainted when the session arrives.
  const nav = read('js/shared-nav.js');
  const auth = read('js/auth.js');
  const pos = read('pos.html');
  check('the header has no hardcoded Admin', !/<span id="currentUserName">Admin<\/span>/.test(pos));
  check('the session announces itself after /auth/me', /instinct-session-ready[\s\S]{0,200}meUser/.test(auth));
  check('the session announces itself after login', /instinct-session-ready[\s\S]{0,200}sessionUser/.test(auth));
  check('the menu and name repaint on the session', /instinct-session-ready/.test(nav) && /currentUserName/.test(nav));
}

{
  // The granted list has to survive a reload, and the browser has to ask the server
  // who it is instead of trusting whatever role is cached.
  const me = read('server/routes/auth.js');
  const auth = read('js/auth.js');
  check('/auth/me returns the granted pages', /allowedPages: Array\.isArray\(user\.allowedPages\)/.test(me));
  check('login returns the granted pages', (me.match(/allowedPages: Array\.isArray\(user\.allowedPages\)/g) || []).length === 2);
  check('the browser verifies its session in web mode', /if \(!window\.electronAPI\) \{ await verifyWebSession\(\); return; \}/.test(auth));
  check('an empty list is not filled from the role', !/ROLE_DEFAULTS\[roleKey\]/.test(auth));
  const users = read('server/routes/users.js');
  check('only an admin can create an admin', /Only an admin can create an admin account/.test(users));
}

{
  // The role admin is never narrowed by the list: the bypass is checked before the
  // list is even looked at, and an admin with an empty list still gets everything.
  const auth = read('js/auth.js');
  const bypass = auth.indexOf("if (confirmedRole === 'admin' || confirmedRole === 'owner')");
  const listRule = auth.indexOf("sessionUser.allowedPages = ['pos.html']");
  check('the admin bypass comes before the list rule', bypass > 0 && listRule > 0 && bypass < listRule);
  const admin = loadNav({ role: 'admin', allowedPages: [] });
  check('an admin with an empty list is not narrowed', admin.window.navAllowedPages() === null);
  const owner = loadNav({ role: 'owner', allowedPages: [] });
  check('an owner with an empty list is not narrowed', owner.window.navAllowedPages() === null);
  const nameless = loadNav({ username: 'x', allowedPages: [] });
  const set = nameless.window.navAllowedPages();
  check('a session with no role can still open the till', set && set.has('pos.html') && !set.has('admin.html'));
}

{
  // Signing in has to end with the account the server says, not with whatever was
  // left in storage; and a stale session must never survive a failed write.
  const auth = read('js/auth.js');
  check('login confirms the account with the server', /const verified = await verifyWebSession\(\)/.test(auth));
  check('login refuses a session it could not confirm', /could not confirm the session/.test(auth));
  check('login takes its branch list from the confirmed session', /const branches = verified\.branches \|\| user\.branches/.test(auth));
  check('a session that cannot be written does not leave the old one', /if \(key === 'session'\) \{ try \{ localStorage\.removeItem\(backupKey\); \} catch \(e2\) \{\} \}/.test(auth));
  check('an expired check is refreshed before it is believed', /auth\/refresh/.test(auth.slice(auth.indexOf('async function askServerSession'), auth.indexOf('async function initializeDataSystem'))));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
