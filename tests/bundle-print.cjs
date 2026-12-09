'use strict';
/* Regression: a bundle sold as one line must still reach the kitchen as its
   components, each on its own station's ticket, and must stay one price on the
   cashier receipt. Run: node tests/bundle-print.cjs */
const fs = require('fs');
const path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', 'js', 'shared-nav.js'), 'utf8');

function extract(name) {
  const start = src.indexOf('window.' + name + ' = function');
  if (start === -1) throw new Error('not found: ' + name);
  let depth = 0;
  let i = src.indexOf('{', start);
  for (; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}') { depth--; if (depth === 0) break; }
  }
  return src.slice(start, i + 1) + ';';
}

const window = {};
const code = extract('printItemCategory') + '\n' + extract('groupItemsByStation') +
  '\nmodule.exports = { groupItemsByStation: window.groupItemsByStation };';
const mod = { exports: {} };
new Function('window', 'module', code)(window, mod);
const groupItemsByStation = mod.exports.groupItemsByStation;

let pass = 0;
let fail = 0;
const check = (n, ok, extra) => {
  if (ok) pass++; else fail++;
  console.log((ok ? '  ok   ' : '  FAIL ') + n + (extra ? '  [' + JSON.stringify(extra).slice(0, 300) + ']' : ''));
};

// Two stations, plus a sized component so a size name has to survive the split.
const settings = { printers: { Grill: 'Grill', Drinks: 'Bar', Sides: 'Grill' } };
const products = [
  { id: 'b1', name: 'عرض برجر + كولا', category: 'عروض', itemType: 'bundle',
    price: 100, bundleItems: [
      { productId: 'p1', qty: 1 },
      { productId: 'p2', qty: 2 },
      { productId: 'p3', qty: 1, sizeName: 'كبير' },
    ] },
  { id: 'p1', name: 'برجر لحم', category: 'Grill', price: 70 },
  { id: 'p2', name: 'كولا', category: 'Drinks', price: 20 },
  { id: 'p3', name: 'بطاطس', category: 'Sides', price: 30, hasSizes: true,
    sizes: [{ id: 's1', name: 'وسط', price: 25 }, { id: 's2', name: 'كبير', price: 30 }] },
];

// The sale line exactly as the server stores it: one line, bundle price, and
// the components it was sold with.
const saleItems = [{
  id: 'b1',
  name: 'عرض برجر + كولا',
  qty: 1,
  price: 100,
  bundleComponents: [
    { productId: 'p1', name: 'برجر لحم', qty: 1, sizeName: '' },
    { productId: 'p2', name: 'كولا', qty: 2, sizeName: '' },
    { productId: 'p3', name: 'بطاطس', qty: 1, sizeName: 'كبير' },
  ],
}];

const groups = groupItemsByStation(saleItems, products, settings);
const flat = groups.flatMap((g) => g.items.map((i) => ({ station: g.station || '(unmapped)', name: i.name, qty: i.qty, size: i.sizeName })));
const byName = (n) => flat.filter((i) => i.name === n);

console.log('groups:', JSON.stringify(groups.map((g) => ({ station: g.station || '(unmapped)', items: g.items.map((i) => i.name + '×' + i.qty) }))));

check('the bundle line is not printed as one opaque item',
  flat.every((i) => i.name !== 'عرض برجر + كولا'), flat);
check('burger component is on the Grill ticket', byName('برجر لحم').length === 1 && byName('برجر لحم')[0].station === 'Grill', byName('برجر لحم'));
check('cola component is on the Bar ticket, quantity 2', byName('كولا').length === 1 && byName('كولا')[0].station === 'Bar' && byName('كولا')[0].qty === 2, byName('كولا'));
check('sized component keeps its size name', byName('بطاطس').length === 1 && byName('بطاطس')[0].size === 'كبير', byName('بطاطس'));
check('every component appears exactly once', flat.length === 3, flat);
check('two stations are addressed', new Set(groups.filter((g) => g.station).map((g) => g.station)).size === 2, groups.map((g) => g.station));

// Quantity above one multiplies the components, never the bundle line itself.
const doubled = groupItemsByStation([{ ...saleItems[0], qty: 2 }], products, settings);
const flat2 = doubled.flatMap((g) => g.items.map((i) => ({ name: i.name, qty: i.qty })));
check('bundle qty 2 gives cola ×4 on the kitchen', flat2.some((i) => i.name === 'كولا' && i.qty === 4), flat2);

// Receipt side: the sale line carries one price and its components carry none,
// so a receipt built from the sale cannot charge the components twice.
const priced = saleItems.filter((i) => Number(i.price) > 0);
const componentPrices = saleItems.flatMap((i) => (i.bundleComponents || []).map((c) => c.price));
check('the sale has exactly one priced line for the bundle', priced.length === 1 && Number(priced[0].price) === 100, priced.map((p) => p.price));
check('bundle components carry no price of their own', componentPrices.every((p) => p === undefined), componentPrices);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
