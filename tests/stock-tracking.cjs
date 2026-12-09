/* An item with no recipe that the shop never counted is unlimited: it must sell with
 * no stock check, no warning and no prompt, at add, at send, and at close. Only a
 * tracked item - a counted product, or a recipe that consumes counted ingredients -
 * can be short. */
const fs = require('fs');
const path = require('path');
const { stockTracked, applyStock } = require(path.join(__dirname, '..', 'server', 'utils', 'stock.js'));

let pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('PASS ' + name); }
  else { fail++; console.log('FAIL ' + name + (detail ? ' -> ' + detail : '')); }
}

// ---------- the rule itself ----------
check('no balance row at all is untracked', stockTracked({ id: 'p1' }, null) === false);
check('a zero balance nobody counted is untracked', stockTracked({ id: 'p1' }, { qty: 0, minStock: 0 }) === false);
check('a counted balance is tracked', stockTracked({ id: 'p1' }, { qty: 5, minStock: 0 }) === true);
check('a minimum above zero is tracked even at zero', stockTracked({ id: 'p1' }, { qty: 0, minStock: 3 }) === true);
check('the product flag wins when set', stockTracked({ id: 'p1', trackStock: true }, { qty: 0 }) === true);
check('an explicitly untracked product stays untracked', stockTracked({ id: 'p1', trackStock: false }, { qty: 9 }) === false);

// ---------- applyStock on a fake transaction ----------
function makeTx(catalog, rows) {
  const stock = new Map(Object.entries(rows || {}));
  const movements = [];
  return {
    tx: {
      data: {
        findUnique: async ({ where }) => {
          const k = where.key_tenantId.key;
          if (k === 'spare_parts') return { value: JSON.stringify(catalog) };
          if (k === 'ingredients') return { value: '[]' };
          return null;
        },
        update: async () => ({})
      },
      productStock: {
        findUnique: async ({ where }) => {
          const id = where.tenantId_branchId_productId.productId;
          return stock.has(id) ? { id: 'row-' + id, productId: id, ...stock.get(id) } : null;
        },
        updateMany: async ({ where, data }) => {
          const id = where.productId;
          const row = stock.get(id);
          if (!row || row.qty < where.qty.gte) return { count: 0 };
          row.qty = row.qty - data.qty.decrement;
          movements.push({ id, qty: data.qty.decrement });
          return { count: 1 };
        },
        create: async () => ({})
      },
      auditLog: { create: async () => ({}) }
    },
    movements
  };
}

(async () => {
  // an uncounted, no-recipe item sells with no balance row at all
  {
    const catalog = [{ id: 'tea', name: 'Tea', itemType: 'simple' }];
    const { tx, movements } = makeTx(catalog, {});
    const warnings = [];
    let error = null;
    try { await applyStock(tx, 't1', 'b1', [{ id: 'tea', qty: 3 }], warnings); } catch (e) { error = e; }
    check('an uncounted item closes with no stock error', error === null, error && error.message);
    check('and nothing is deducted for it', movements.length === 0);
  }

  // a counted item with a zero balance is still refused: that zero means sold out
  {
    const catalog = [{ id: 'cola', name: 'Cola', itemType: 'simple', trackStock: true }];
    const { tx } = makeTx(catalog, { cola: { qty: 0, minStock: 0 } });
    let error = null;
    try { await applyStock(tx, 't1', 'b1', [{ id: 'cola', qty: 1 }], []); } catch (e) { error = e; }
    check('a tracked item with nothing left is refused', !!error && error.status === 409, error && error.message);
  }

  // a counted item with stock is deducted
  {
    const catalog = [{ id: 'cola', name: 'Cola', itemType: 'simple', trackStock: true }];
    const { tx, movements } = makeTx(catalog, { cola: { qty: 5, minStock: 0 } });
    await applyStock(tx, 't1', 'b1', [{ id: 'cola', qty: 2 }], []);
    check('a tracked item is deducted', movements.length === 1 && movements[0].qty === 2, JSON.stringify(movements));
  }

  // legacy row with a positive balance counts as tracked even without the flag
  {
    const catalog = [{ id: 'water', name: 'Water', itemType: 'simple' }];
    const { tx, movements } = makeTx(catalog, { water: { qty: 4, minStock: 0 } });
    await applyStock(tx, 't1', 'b1', [{ id: 'water', qty: 1 }], []);
    check('a positive balance is proof of counting', movements.length === 1, JSON.stringify(movements));
  }

  // ---------- the till asks the same question ----------
  {
    const pos = fs.readFileSync(path.join(__dirname, '..', 'js', 'pos-app.js'), 'utf8');
    check('the add-to-cart prompt needs a tracked item',
      /const trackedStock = product\.stockTracked === true \|\| product\.trackStock === true;[\s\S]{0,200}if \(trackedStock && Number\(product\.stock\) <= 0/.test(pos));
    check('the low-stock badge needs a tracked item', /const lowStock = trackedStock &&/.test(pos));
    check('the close-time ingredient check skips a balance this branch never counted',
      /const knownHere = branchBalances/.test(pos) && /if \(!knownHere\) continue;/.test(pos));
    const api = fs.readFileSync(path.join(__dirname, '..', 'server', 'routes', 'api.js'), 'utf8');
    check('saving an item records whether it is counted', /next\.trackStock = counted;/.test(api));
    check('the catalog the till reads carries the flag', /p\.stockTracked = require\('\.\.\/utils\/stock'\)\.stockTracked/.test(api));
    check('saving an uncounted item creates no balance row', /else if \(counted\) await tx\.productStock\.create/.test(api));
  }

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
