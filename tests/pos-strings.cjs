/* The POS never shows a cashier English chrome around an Arabic message, and never
 * shows a message that describes a flow the app no longer has. */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

let pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('PASS ' + name); }
  else { fail++; console.log('FAIL ' + name + (detail ? ' -> ' + detail : '')); }
}
const read = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');

// ---------- tax names ----------
{
  const store = new Map();
  const sandbox = {
    console,
    localStorage: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) },
    document: { querySelectorAll: () => [], querySelector: () => null, addEventListener() {}, readyState: 'complete', documentElement: {}, body: {} },
    location: { pathname: '/pos.html' },
    setTimeout, clearTimeout, fetch: async () => ({})
  };
  sandbox.window = sandbox;
  try { vm.createContext(sandbox); vm.runInContext(read('js/shared-nav.js'), sandbox, { filename: 'shared-nav.js' }); } catch (e) { /* the nav needs a page; the helper still defines */ }
  const name = sandbox.window.taxDisplayName;
  check('the tax helper exists', typeof name === 'function');
  if (typeof name === 'function') {
    check('a known service tax reads Arabic on an Arabic till', name('dine in service', 'ar') === 'خدمة الصالة', name('dine in service', 'ar'));
    check('VAT reads Arabic on an Arabic till', name('VAT', 'ar') === 'ضريبة القيمة المضافة', name('VAT', 'ar'));
    check('an English till keeps the shop wording', name('dine in service', 'en') === 'dine in service');
    check("a tax the shop named itself is left alone", name('ضريبة البلدية', 'ar') === 'ضريبة البلدية');
  }
  const pos = read('js/pos-app.js');
  check('the cart tax row uses the helper', /taxDisplayName\(tax\.name, posIsArabic\(\)/.test(pos));
  check('the receipt tax line uses the helper', /taxDisplayName\(tax\.name, lang\)/.test(pos));
  const dineIn = read('js/dine-in-app.js');
  check('the dine-in cart uses the helper', /taxDisplayName\(t\.name/.test(dineIn));
}

// ---------- dialog chrome ----------
{
  const dialog = read('js/pos-dialog.js');
  check('a till with no stored language gets Arabic chrome', /if \(!localStorage\.getItem\('pos_language'\)\) return true;/.test(dialog));
}

// ---------- stale wording ----------
{
  const kd = read('js/kitchen-drafts-pos.js');
  check('the send failure no longer sends the cashier to the kitchen list',
    !/open the kitchen list and recover the order/.test(kd));
  check('it names the two buttons that exist',
    /Press "Kitchen" to send it again, or "Void order" to start over/.test(kd));
  const singleArabic = (kd.match(/posAlert\('[\u0600-\u06FF][^']*'\)/g) || []);
  check('no kitchen message is Arabic-only', singleArabic.length === 0, singleArabic.join(' | '));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
