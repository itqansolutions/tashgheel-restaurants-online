'use strict';
/* Option groups: a box that says "choose 4" must be priced, validated and
 * printed with the choices the cashier made.
 * Run: node tests/option-groups.cjs */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const REPO = path.join(__dirname, '..');
const { snapshotItems } = require(path.join(REPO, 'server', 'utils', 'catalog.js'));

let pass = 0;
let fail = 0;
function check(name, ok, extra) {
  if (ok) pass++; else fail++;
  console.log((ok ? '  ok   ' : '  FAIL ') + name + (ok || !extra ? '' : '  [' + JSON.stringify(extra).slice(0, 300) + ']'));
}
function throws(fn, needle) {
  try { fn(); return false; } catch (e) { return !needle || String(e.message).indexOf(needle) !== -1; }
}

// --- the client's menu, as the admin editor saves it -------------------------
const menu = [
  { id: 'box6', name: 'بوكس 6', price: 450, cost: 200, itemType: 'simple', category: 'بوكسات',
    optionGroups: [{ id: 'G1', name: 'اختار 4', min: 4, max: 4, required: true, choices: [
      { productId: 'zinger', priceDelta: 0 },
      { productId: 'crispy', priceDelta: 0 },
      { productId: 'grill', priceDelta: 0 },
      { productId: 'truffle', priceDelta: 20 },
      { productId: 'cheese', priceDelta: 10 }
    ] }] },
  { id: 'box4', name: 'بوكس 4', price: 300, cost: 120, itemType: 'simple', category: 'بوكسات',
    optionGroups: [{ id: 'G2', name: 'اختار 2', min: 2, max: 2, required: true, choices: [
      { productId: 'zinger', priceDelta: 0 },
      { productId: 'crispy', priceDelta: 0 }
    ] }] },
  { id: 'sauce', name: 'صوص', price: 10, cost: 2, itemType: 'simple', category: 'إضافات',
    optionGroups: [{ id: 'G3', name: 'صوص زيادة', min: 0, max: 2, required: false, choices: [
      { productId: 'garlic', priceDelta: 5 }
    ] }] },
  { id: 'zinger', name: 'زنجر', price: 60, cost: 20, itemType: 'simple' },
  { id: 'crispy', name: 'كريسبي', price: 60, cost: 20, itemType: 'simple' },
  { id: 'grill', name: 'جريل', price: 65, cost: 22, itemType: 'simple' },
  { id: 'truffle', name: 'ساندوتش تروفين', price: 20, cost: 8, itemType: 'simple' },
  { id: 'cheese', name: 'تشيز', price: 10, cost: 4, itemType: 'simple' },
  { id: 'garlic', name: 'صوص تومية', price: 5, cost: 1, itemType: 'simple' },
  { id: 'cola', name: 'كولا', price: 15, cost: 6, itemType: 'simple' }
];

const pick = (id, groupId) => ({ groupId: groupId, productId: id, name: id });

console.log('server pricing and validation');
const four = snapshotItems([{ id: 'box6', qty: 1, price: 1, options: [pick('zinger', 'G1'), pick('crispy', 'G1'), pick('grill', 'G1'), pick('truffle', 'G1')] }], menu)[0];
check('four choices are kept on the line', four.options.length === 4, four.options);
check('a +20 choice raises the box price from the catalog', four.price === 470, four.price);
check('the client cannot set its own price', four.price !== 1);
check('the option cost is added to the line cost', four.cost === 200 + 20 + 20 + 22 + 8, four.cost);
check('names are snapshotted from the catalog', four.options[3].name === 'ساندوتش تروفين', four.options[3]);
check('an included choice costs nothing extra', snapshotItems([{ id: 'box6', qty: 1, price: 450, options: [pick('zinger','G1'), pick('crispy','G1'), pick('grill','G1'), pick('cheese','G1')] }], menu)[0].price === 460);
check('too few choices are refused', throws(() => snapshotItems([{ id: 'box6', qty: 1, price: 450, options: [pick('zinger','G1')] }], menu), 'Choose exactly 4'));
check('too many choices are refused', throws(() => snapshotItems([{ id: 'box6', qty: 1, price: 450, options: [pick('zinger','G1'), pick('crispy','G1'), pick('grill','G1'), pick('truffle','G1'), pick('cheese','G1')] }], menu), 'at most 4'));
check('a choice that is not offered is refused', throws(() => snapshotItems([{ id: 'box4', qty: 1, price: 300, options: [pick('zinger','G2'), pick('cola','G2')] }], menu), 'not offered'));
/* Ali, 3:47pm 10 Dec: a box can hold the same sandwich twice - "لا الساندوتش ممكن يتكرر
 * عادي". Each instance pays its own addition, and the group maximum is the only limit. */
{
  const twice = snapshotItems([{ id: 'box6', qty: 1, price: 450, options: [pick('zinger','G1'), pick('zinger','G1'), pick('truffle','G1'), pick('truffle','G1')] }], menu)[0];
  check('the same choice twice is kept on the line', twice.options.length === 4 && twice.options.filter(o => o.productId === 'zinger').length === 2, twice.options);
  check('a repeated +20 choice is charged per instance', twice.price === 490, twice.price);
  const included = snapshotItems([{ id: 'box6', qty: 1, price: 450, options: [pick('zinger','G1'), pick('zinger','G1'), pick('crispy','G1'), pick('grill','G1')] }], menu)[0];
  check('a repeated included choice adds nothing', included.price === 450, included.price);
  check('four different choices still price as before', snapshotItems([{ id: 'box6', qty: 1, price: 450, options: [pick('zinger','G1'), pick('crispy','G1'), pick('grill','G1'), pick('cheese','G1')] }], menu)[0].price === 460);
}
check('a repeat cannot push the group over its maximum',
  throws(() => snapshotItems([{ id: 'box6', qty: 1, price: 450, options: [pick('zinger','G1'), pick('zinger','G1'), pick('zinger','G1'), pick('zinger','G1'), pick('zinger','G1')] }], menu), 'at most 4'));
check('a missing required group is refused', throws(() => snapshotItems([{ id: 'box6', qty: 1, price: 450 }], menu), 'Choose 4'));
check('an optional group may be left empty', snapshotItems([{ id: 'sauce', qty: 1, price: 10, options: [] }], menu)[0].price === 10);
check('an optional group prices its choices', snapshotItems([{ id: 'sauce', qty: 1, price: 10, options: [pick('garlic','G3')] }], menu)[0].price === 15);
check('a plain item keeps the price the till sent', snapshotItems([{ id: 'cola', qty: 2, price: 15 }], menu)[0].price === 15);
check('an unknown group is refused', throws(() => snapshotItems([{ id: 'box4', qty: 1, price: 300, options: [{ groupId: 'nope', productId: 'zinger' }] }], menu), 'not on this item'));
check('add-ons and choices both price in', snapshotItems([{ id: 'box4', qty: 1, price: 1, addons: [{ id: 'garlic', qty: 1 }], options: [pick('zinger','G2'), pick('crispy','G2')] }], menu)[0].price === 305);

console.log('kitchen ticket shows the choices');
const navSrc = fs.readFileSync(path.join(REPO, 'js', 'shared-nav.js'), 'utf8');
function extract(name) {
  const start = navSrc.indexOf('window.' + name + ' = function');
  if (start === -1) throw new Error('not found: ' + name);
  let depth = 0;
  let i = navSrc.indexOf('{', start);
  for (; i < navSrc.length; i++) {
    if (navSrc[i] === '{') depth++;
    else if (navSrc[i] === '}') { depth--; if (depth === 0) break; }
  }
  return navSrc.slice(start, i + 1) + ';';
}
const win = { localStorage: { getItem: () => 'ar' } };
win.getPrintSettings = () => ({ paperWidth: 80, contentWidthMm: 72, station: '' });
new Function('window', 'localStorage', 'console', extract('buildKitchenTicketHtml'))(win, win.localStorage, console);
const ticket = win.buildKitchenTicketHtml({
  orderNo: '0012', kotId: 'KOT-1', date: new Date().toISOString(), cashier: 'Ali',
  items: [{ qty: 1, name: 'بوكس 6', sizeName: '', note: '', addons: [],
    options: [{ groupName: 'اختار 4', name: 'زنجر', priceDelta: 0 }, { groupName: 'اختار 4', name: 'ساندوتش تروفين', priceDelta: 20 }] }]
}, { paperWidth: 80, contentWidthMm: 72, station: '' });
check('the ticket names each chosen item', ticket.indexOf('زنجر') !== -1 && ticket.indexOf('ساندوتش تروفين') !== -1);

/* A box with two of the same sandwich: the kitchen reads one line with a count, and
 * two different choices that arrive without ids must not collapse into one line. */
const repeatTicket = win.buildKitchenTicketHtml({
  orderNo: '0013', kotId: 'KOT-2', date: new Date().toISOString(), cashier: 'Ali',
  items: [{ qty: 1, name: 'بوكس 6', sizeName: '', note: '', addons: [],
    options: [
      { groupId: 'G1', productId: 'z', name: 'زنجر', priceDelta: 0 },
      { groupId: 'G1', productId: 'z', name: 'زنجر', priceDelta: 0 },
      { groupId: 'G1', productId: 't', name: 'ساندوتش تروفين', priceDelta: 20 }
    ] }]
}, { paperWidth: 80, contentWidthMm: 72, station: '' });
check('the ticket prints a repeat once with a count', repeatTicket.indexOf('2x زنجر') !== -1, repeatTicket.replace(/\s+/g, ' ').slice(0, 400));
check('and does not print the same choice twice', (repeatTicket.match(/زنجر/g) || []).length === 1);
check('the other choice still prints on its own line', repeatTicket.indexOf('ساندوتش تروفين') !== -1);
const noIds = win.buildKitchenTicketHtml({
  orderNo: '0014', kotId: 'KOT-3', date: new Date().toISOString(), cashier: 'Ali',
  items: [{ qty: 1, name: 'بوكس 6', options: [{ groupName: 'g', name: 'زنجر', priceDelta: 0 }, { groupName: 'g', name: 'تشيز', priceDelta: 10 }] }]
}, { paperWidth: 80, contentWidthMm: 72, station: '' });
check('choices without ids do not collapse into one line', noIds.indexOf('زنجر') !== -1 && noIds.indexOf('تشيز') !== -1);

console.log('the reprint of a saved sale groups repeats too');
{
  const rec = fs.readFileSync(path.join(REPO, 'js', 'receipts-app.js'), 'utf8');
  check('the reprint counts a repeated choice', /g\.count > 1 \? g\.count \+ 'x ' : ''/.test(rec));
  check('the reprint sums the addition per instance', /g\.priceDelta \* g\.count/.test(rec));
}

console.log('receipt shows the choices');
const otSrc = fs.readFileSync(path.join(REPO, 'js', 'order-type-details.js'), 'utf8');
const sandbox = { window: {}, localStorage: { getItem: () => 'ar' }, console };
sandbox.window.localStorage = sandbox.localStorage;
vm.createContext(sandbox);
vm.runInContext(otSrc, sandbox);
const table = sandbox.window.ReceiptItemsTable([
  { name: 'بوكس 6', options: 'زنجر • ساندوتش تروفين (+20.00)', addons: '', qty: 1, price: '470.00', total: '470.00', discount: '-' }
], { narrow: false });
check('the receipt prints the choices under the item', table.indexOf('زنجر') !== -1 && table.indexOf('(+20.00)') !== -1);

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
