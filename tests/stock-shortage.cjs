#!/usr/bin/env node
/* The zero-stock case the sweep found: one sale, two buttons, two different outcomes.
 * The cash button and the held-list close now run the same check, and it has to answer
 * two things honestly: a tracked product with nothing left is a shortage that names
 * itself, and an item the shop never counted is not a shortage at all (the app's own
 * rule: no recipe and no counted balance means unlimited). This runs the real
 * functions out of js/kitchen-drafts-pos.js against both. */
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

const code = [
  extract('trackedLineProduct'),
  extract('trackedStockShortages'),
  extract('trackedStockInLines'),
  extract('stockShortageMessage'),
].join('\n');
const api = new Function('window', code + '\nreturn {trackedStockShortages, trackedStockInLines, stockShortageMessage};')({});

let failures = 0;
function check(name, ok, detail) {
  if (!ok) { failures++; console.log('FAIL ' + name + (detail ? ' -> ' + JSON.stringify(detail) : '')); }
  else console.log('ok   ' + name);
}

const tracked = { id: 'testitem', name: 'TESTITEM', itemType: 'simple', stock: 0, stockTracked: true };
const trackedLegacy = { id: 'legacy', name: 'LEGACY', itemType: 'simple', stock: 0, trackStock: true };
const untracked = { id: 'free', name: 'FREEBIE', itemType: 'simple', stock: 0 };
const recipe = { id: 'soup', name: 'CHICKEN SOUP', itemType: 'recipe', stock: 0 };
const bundle = { id: 'deal', name: 'DEAL', itemType: 'bundle', stock: 0, stockTracked: true };
const service = { id: 'delivery', name: 'DELIVERY', itemType: 'service', stock: 0, stockTracked: true };
const catalog = [tracked, trackedLegacy, untracked, recipe, bundle, service];

// 1. A tracked product at zero, one on the bill: a shortage that names the product.
let s = api.trackedStockShortages([{ id: 'testitem', name: 'TESTITEM', qty: 1 }], catalog);
check('a tracked zero-stock item is a shortage', s.length === 1 && s[0].name === 'TESTITEM' && s[0].available === 0, s);
check('the old trackStock flag counts as tracked too',
  api.trackedStockShortages([{ id: 'legacy', qty: 1 }], catalog).length === 1);

// 2. The wording says the stock is zero, and names nothing it was not given.
const en = api.stockShortageMessage(s, false);
const ar = api.stockShortageMessage(s, true);
check('the message names the product and says the stock is zero', en.includes('TESTITEM') && en.includes('stock is zero'), en);
check('the Arabic message names the product and says the stock is zero', ar.includes('TESTITEM') && ar.includes('المخزون صفر'), ar);
check('the message never claims stock was deducted', !/deduct/i.test(en), en);

// 3. Enough on the shelf is not a shortage.
check('enough stock is not a shortage',
  api.trackedStockShortages([{ id: 'testitem', qty: 1 }], [{ ...tracked, stock: 3 }]).length === 0);

// 4. An untracked item is unlimited by the shop's own rule: no shortage, nothing tracked.
check('an untracked item is never a shortage',
  api.trackedStockShortages([{ id: 'free', qty: 5 }], catalog).length === 0);
check('an untracked bill reports no tracked lines',
  api.trackedStockInLines([{ id: 'free', qty: 1 }], catalog) === false);

// 5. A zeroed line asks for nothing.
check('a line at quantity zero is not a shortage',
  api.trackedStockShortages([{ id: 'testitem', qty: 0 }], catalog).length === 0);

// 6. A recipe item is counted through its ingredients, not its own balance.
check('a recipe item is not judged on its own balance',
  api.trackedStockShortages([{ id: 'soup', qty: 1 }], catalog).length === 0);

// 7. Bundles and services have no balance of their own.
check('a bundle is not a shortage',
  api.trackedStockShortages([{ id: 'deal', qty: 1 }], catalog).length === 0);
check('a service is not a shortage',
  api.trackedStockShortages([{ id: 'delivery', qty: 1 }], catalog).length === 0);

// 8. A bill with any tracked line reports that stock will be deducted.
check('a tracked line reports a deduction', api.trackedStockInLines([{ id: 'testitem', qty: 1 }], catalog) === true);
check('a bill of untracked items only reports no deduction',
  api.trackedStockInLines([{ id: 'free', qty: 1 }, { id: 'soup', qty: 1 }], catalog) === false);

// 9. The draft's own item shape (product id under id) is read the same way.
check('draft items are read by their product id',
  api.trackedStockShortages([{ id: 'testitem', name: 'TESTITEM', qty: 2 }], catalog).length === 1);

console.log(failures ? '\nFAIL ' + failures + ' case(s)' : '\nPASS both buttons name a short tracked item and never invent a deduction for an untracked one');
process.exit(failures ? 1 : 0);
