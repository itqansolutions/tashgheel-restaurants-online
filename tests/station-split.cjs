'use strict';
/* Checks the station split the kitchen printer uses. Run: node test-station-split.js */
const fs = require('fs');
const src = fs.readFileSync(require('path').join(__dirname, '..', 'js', 'shared-nav.js'), 'utf8');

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
  console.log((ok ? '  ok   ' : '  FAIL ') + n + (extra ? '  [' + JSON.stringify(extra).slice(0, 200) + ']' : ''));
};

const settings = { printers: { Drinks: 'Bar', Grill: 'Grill', Shisha: 'Shisha' } };
const products = [
  { id: 1, name: 'Pepsi', category: 'Drinks' },
  { id: 2, name: 'Mixed Grill', category: 'Grill' },
  { id: 3, name: 'Shisha Apple', category: 'Shisha' },
  { id: 4, name: 'Bread', category: 'Bakery' },
];
const items = [
  { id: 1, name: 'Pepsi', qty: 2 },
  { id: 2, name: 'Mixed Grill', qty: 1 },
  { id: 3, name: 'Shisha Apple', qty: 1 },
  { id: 4, name: 'Bread', qty: 1 },
];

const groups = groupItemsByStation(items, products, settings);
check('one group per station plus the unmapped group', groups.length === 4, groups.map((g) => g.station || '(unmapped)'));

const bar = groups.find((g) => g.station === 'Bar');
const grill = groups.find((g) => g.station === 'Grill');
const shisha = groups.find((g) => g.station === 'Shisha');
const unmapped = groups.find((g) => !g.station);

check('bar ticket has only the drink', bar && bar.items.length === 1 && bar.items[0].name === 'Pepsi', bar && bar.items.map((i) => i.name));
check('grill ticket has only the grill item', grill && grill.items.length === 1 && grill.items[0].name === 'Mixed Grill', grill && grill.items.map((i) => i.name));
check('shisha ticket has only the shisha item', shisha && shisha.items.length === 1 && shisha.items[0].name === 'Shisha Apple', shisha && shisha.items.map((i) => i.name));
check('unmapped category is kept, not dropped', unmapped && unmapped.items.length === 1 && unmapped.categories[0] === 'Bakery', unmapped);
check('every item appears exactly once', groups.reduce((n, g) => n + g.items.length, 0) === items.length);

const moved = groupItemsByStation(items, products, { printers: { Drinks: 'Grill', Grill: 'Grill', Shisha: 'Shisha' } });
const merged = moved.find((g) => g.station === 'Grill');
check('moving a category to another station merges those tickets', merged && merged.items.length === 2, merged && merged.items.map((i) => i.name));

const single = groupItemsByStation([{ id: 1, name: 'Pepsi', qty: 1 }], products, settings);
check('single-station order makes one ticket', single.length === 1 && single[0].station === 'Bar');

const renamed = groupItemsByStation(items, products, { printers: { Drinks: 'Bar 2', Grill: 'Grill', Shisha: 'Shisha' } });
check('renaming a station keeps its items together', renamed.filter((g) => g.station === 'Bar 2').length === 1);

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
