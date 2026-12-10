#!/usr/bin/env node
/* The kitchen diff has to answer one question honestly: what changed since the order
 * went to the kitchen? A line that came back from the server rebuilt is not a new
 * line, and a line that was taken off the order is a removal, never an addition.
 * This runs the real functions out of js/kitchen-drafts-pos.js against the case the
 * acceptance sweep found: a resumed draft whose only line was deleted at the till. */
const fs = require('fs');
const path = require('path');

const src = fs.readFileSync(path.join(__dirname, '..', 'js', 'kitchen-drafts-pos.js'), 'utf8');

function extract(name) {
  const start = src.indexOf('function ' + name + '(');
  if (start < 0) throw new Error('function not found: ' + name);
  let i = src.indexOf('{', start), depth = 0;
  for (; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}') { depth--; if (depth === 0) return src.slice(start, i + 1); }
  }
  throw new Error('unbalanced: ' + name);
}

const code = [extract('kitchenLineKey'), extract('kitchenQtyMap'), extract('draftLineDiff')].join('\n');
const cart = [];
const run = new Function('cart', code + '\nreturn {kitchenLineKey, kitchenQtyMap, draftLineDiff};');
const api = run(cart);

let failures = 0;
function check(name, ok, detail) {
  if (!ok) { failures++; console.log('FAIL ' + name + (detail ? ' -> ' + JSON.stringify(detail) : '')); }
  else console.log('ok   ' + name);
}

// The draft as the server keeps it, and the same line as the till restores it.
const draft = {
  items: [
    { id: 'prod-soup', lineId: 'L1', name: 'CHICKEN SOUP', qty: 1, price: 60, sizeId: null, addons: [], options: [], note: '' },
  ],
};
const restoredLine = () => ({
  lineId: 'L1', product_id: 'prod-soup', name: 'CHICKEN SOUP', qty: 1, price: 60, sizeId: null, addons: [], options: [], note: '',
  discount: { type: 'none', value: 0 },
});

// 1. Untouched resumed order: nothing changed.
cart.length = 0; cart.push(restoredLine());
let d = api.draftLineDiff(draft);
check('untouched order reports no change', !d.removed.length && !d.changed.length && !d.added.length, d);

// 2. The same line rebuilt by the server: new line id, other field order, same food.
cart.length = 0; cart.push({ ...restoredLine(), lineId: 'L9', note: '' });
d = api.draftLineDiff(draft);
check('a rebuilt line is not a new line', !d.removed.length && !d.changed.length && !d.added.length, d);

// 3. The acceptance sweep case: the only line is deleted at the till.
cart.length = 0;
d = api.draftLineDiff(draft);
check('deleting the only line is a removal, not an addition', d.removed.length === 1 && d.added.length === 0 && d.changed.length === 0, d);
check('the removal names the dish', d.removed[0] && d.removed[0].name === 'CHICKEN SOUP', d.removed[0]);

// 4. One of two lines deleted: one removal, the other still matches.
const twoLine = { items: draft.items.concat([{ id: 'prod-tea', lineId: 'L2', name: 'TEA', qty: 2, price: 10, sizeId: null, addons: [], options: [], note: '' }]) };
cart.length = 0; cart.push(restoredLine(), { lineId: 'L2', product_id: 'prod-tea', name: 'TEA', qty: 2, price: 10, sizeId: null, addons: [], options: [], note: '' });
d = api.draftLineDiff(twoLine);
check('nothing changed with two matching lines', !d.removed.length && !d.added.length && !d.changed.length, d);
cart.pop();
d = api.draftLineDiff(twoLine);
check('removing one of two lines is one removal', d.removed.length === 1 && d.removed[0].name === 'TEA' && d.added.length === 0, d);

// 5. Adding a line after the send is still an addition.
cart.push({ lineId: 'L3', product_id: 'prod-new', name: 'NEW DISH', qty: 1, price: 25, sizeId: null, addons: [], options: [], note: '' });
d = api.draftLineDiff(draft);
check('an added line is still an addition', d.added.length === 1 && d.added[0].name === 'NEW DISH' && d.removed.length === 0, d);

// 6. More of the same line after the send is an addition of the difference only.
cart.length = 0; cart.push({ ...restoredLine(), qty: 3 });
d = api.draftLineDiff(draft);
check('extra quantity is an addition of the delta', d.added.length === 1 && d.added[0].qty === 2 && d.removed.length === 0, d);

// 7. Fewer of the same line is a removal of the difference only.
cart.length = 0; cart.push({ ...restoredLine(), qty: 0 });
d = api.draftLineDiff(draft);
check('a zeroed line is a removal of its quantity', d.removed.length === 1 && d.removed[0].qty === 1 && d.added.length === 0, d);

console.log(failures ? '\nFAIL ' + failures + ' case(s)' : '\nPASS the kitchen diff names removals as removals and never invents additions');
process.exit(failures ? 1 : 0);
