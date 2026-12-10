/* The words a refused account reads.
 *
 * A cashier refused a screen used to get a browser alert in English ("Access Denied:
 * You do not have permission for this page. Contact Admin.") and a refused write pasted
 * the server's own body into the dialog ("السيرفر ماردّش تأكيد: Not authorized for this
 * page"). The kitchen board said nothing at all: it just stayed empty, which a cook
 * reads as the system being down.
 *
 * This pins the wording: the screen is named, the sentence is one in each language, no
 * JSON and no English sentence inside Arabic chrome reaches anyone, and the board says
 * it instead of failing silently. */
const fs = require('fs');
const vm = require('vm');
const path = require('path');

const read = (rel) => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');

let pass = 0, fail = 0;
function check(name, ok, detail) {
  if (ok) { pass++; console.log('PASS ' + name); }
  else { fail++; console.log('FAIL ' + name + (detail ? ' -> ' + detail : '')); }
}

function loadNav(lang) {
  const store = new Map([['pos_language', lang]]);
  const sandbox = {
    console,
    localStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: (k) => store.delete(k)
    },
    document: {
      addEventListener() {}, querySelector() { return null; }, querySelectorAll() { return []; },
      getElementById() { return null; }, createElement() { return { style: {}, setAttribute() {}, appendChild() {}, remove() {} }; },
      readyState: 'complete', documentElement: { dir: 'ltr', lang: 'en' }, body: { dir: 'ltr', classList: { contains: () => false }, appendChild() {} }, head: { appendChild() {} }
    },
    navigator: { language: 'en-US' },
    location: { pathname: '/pos.html', href: 'https://fb.itqansolutions.org/pos.html', search: '' },
    fetch: () => Promise.resolve({ ok: false, json: () => Promise.resolve(null) }),
    setTimeout, clearTimeout, setInterval, clearInterval
  };
  sandbox.window = sandbox;
  sandbox.window.addEventListener = () => {};
  vm.createContext(sandbox);
  vm.runInContext(read('js/shared-nav.js'), sandbox, { filename: 'shared-nav.js' });
  return sandbox;
}

// ---------- the sentence itself ----------
{
  const ar = loadNav('ar');
  const tables = ar.window.pageRefusalInfo('tables.html');
  check('Arabic names the tables screen', tables.text.indexOf('شاشة الترابيزات') === 0, tables.text);
  check('Arabic says whose account and who to ask',
    /مش متاحة لحسابك/.test(tables.text) && /كلّم المدير/.test(tables.text), tables.text);
  check('Arabic is the language the reader gets', tables.lang === 'ar');

  const kitchen = ar.window.pageRefusalInfo('kitchen.html');
  check('Arabic names the kitchen screen', kitchen.text.indexOf('شاشة المطبخ') === 0, kitchen.text);

  const dineIn = ar.window.pageRefusalInfo('dine-in.html');
  check('the dine-in screen is called the tables screen too', dineIn.text.indexOf('شاشة الترابيزات') === 0, dineIn.text);

  const unknown = ar.window.pageRefusalInfo('something-else.html');
  check('an unnamed page still gets a sentence', /مش متاحة لحسابك/.test(unknown.text), unknown.text);

  const en = loadNav('en');
  const enTables = en.window.pageRefusalInfo('tables.html');
  check('English names the tables screen', /^The Tables screen is not on your account\./.test(enTables.text), enTables.text);
  check('English says who to ask', /Ask the manager if you need it\.$/.test(enTables.text), enTables.text);
  check('English is the language the reader gets', enTables.lang === 'en');

  for (const lang of ['ar', 'en']) {
    const info = loadNav(lang).window.pageRefusalInfo('tables.html');
    check('no server sentence in the wording (' + lang + ')',
      !/not authorized|Access Denied|FORBIDDEN|Contact Admin/i.test(info.text), info.text);
    check('no JSON in the wording (' + lang + ')', !/[{}"]/.test(info.text), info.text);
    check('both languages are carried for the dialogs (' + lang + ')',
      typeof info.ar === 'string' && typeof info.en === 'string' && info.ar && info.en);
  }
}

// ---------- a refused page ----------
{
  const auth = read('js/auth.js');
  check('the English-only alert is gone', !/alert\('Access Denied/.test(auth));
  check('the refusal names the screen it refused',
    /showPageRefusal\(permPath, firstAllowed\)/.test(auth));
  check('the refusal is drawn in the page, not in a browser alert',
    /function showPageRefusal\(page, target\)/.test(auth) && /position:fixed/.test(auth));
  check('it still redirects to a page the account has', /window\.location\.href = target/.test(auth));
}

// ---------- a refused write on the till ----------
{
  const pos = read('js/pos-app.js');
  check('a refused page answers with the same sentence, not the server body',
    /code === 'FORBIDDEN_PAGE'/.test(pos) && /window\.pageRefusalInfo\(pageKey\)/.test(pos));
  check('the refusal carries both languages',
    /kind: 'forbidden_page'[\s\S]{0,260}ar: info \? info\.ar/.test(pos));
}

// ---------- a refused kitchen board ----------
{
  const kitchen = read('kitchen.html');
  check('the board says it instead of staying empty', /function showDineInKitchenRefusal/.test(kitchen));
  check('it says it in the board it refused',
    /dinein-grid[\s\S]{0,400}pageRefusalInfo\('kitchen\.html'\)/.test(kitchen));
  check('a refused board stops asking every three seconds',
    /e\.status === 403[\s\S]{0,160}clearInterval\(dineInPollTimer\)/.test(kitchen));
  check('a refused ready press does not print the server body',
    /e\.status === 403[\s\S]{0,240}pageRefusalInfo\('kitchen\.html'\)/.test(kitchen));
  const app = read('js/kitchen-app.js');
  check('completing an order when refused says the sentence, not the JSON',
    /err\.status === 403[\s\S]{0,240}pageRefusalInfo\('kitchen\.html'\)/.test(app));
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
