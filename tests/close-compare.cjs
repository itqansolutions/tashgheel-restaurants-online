// Close gate: an unchanged order must close, a changed one must still be caught.
// The old check compared JSON strings (client intent vs the server's stored
// fingerprint) and a reload made them differ, so untouched orders could not close.
const fs = require('fs');
const vm = require('vm');
const path = require('path');

const src = fs.readFileSync(path.join(__dirname, '..', 'js', 'kitchen-drafts-pos.js'), 'utf8');
const start = src.indexOf('function normLine(');
const end = src.indexOf('function restoreDraft(');
if (start < 0 || end < 0) throw new Error('helper block not found');
const helpers = src.slice(start, end);

let failures = 0;
function check(name, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) failures++;
  console.log((ok ? 'PASS ' : 'FAIL ') + name + (ok ? '' : ' (got ' + got + ', want ' + want + ')'));
}

function ctx(cart, intent) {
  const sandbox = { cart: cart, currentDraftIntent: () => intent, console };
  vm.createContext(sandbox);
  vm.runInContext(helpers, sandbox);
  return sandbox;
}

// A cart line as the cashier's screen holds it.
const cartLine = {
  lineId: 'L1', product_id: 'p1', id: 'p1', name: 'شاورما', qty: 2, price: 65,
  sizeId: null, sizeName: '', addons: [{ id: 'a1', name: 'جبنة', price: 5 }],
  note: '', discount: { type: 'none', value: 0 },
};
// The same line as the server stores it after rebuilding from the catalog:
// extra fields, string numbers, addons in another key order.
const serverLine = {
  lineId: 'L1', id: 'p1', name: 'شاورما', qty: 2, price: '65', sizeId: '', sizeName: '',
  addons: [{ price: 5, name: 'جبنة', id: 'a1' }], note: '', discount: { value: 0, type: 'none' },
  kitchenStatus: 'pending', batchNo: 1, sentAt: '2026-12-09T21:00:00.000Z',
};

const baseIntent = () => ({ orderType: 'take_away', discount: 0, tax: 7.8, deliveryFee: 0, note: '', customer: null });

// 1. untouched order, reloaded: server-rebuilt lines must not look changed
{
  const s = ctx([JSON.parse(JSON.stringify(cartLine))], baseIntent());
  const draft = { items: [JSON.parse(JSON.stringify(serverLine))], discount: 0, tax: 7.8, deliveryFee: 0, orderType: 'take_away', note: '', customer: null };
  check('unchanged order after reload is not "changed"', s.orderChangedSinceSend(draft), false);
}

// 2. quantity edited on a line that was already sent
{
  const c = JSON.parse(JSON.stringify(cartLine)); c.qty = 3;
  const s = ctx([c], baseIntent());
  const draft = { items: [JSON.parse(JSON.stringify(serverLine))], discount: 0, tax: 7.8, deliveryFee: 0, orderType: 'take_away', note: '', customer: null };
  check('edited quantity is caught', s.orderChangedSinceSend(draft), true);
}

// 3. price edited on a sent line
{
  const c = JSON.parse(JSON.stringify(cartLine)); c.price = 60;
  const s = ctx([c], baseIntent());
  const draft = { items: [JSON.parse(JSON.stringify(serverLine))], discount: 0, tax: 7.8, deliveryFee: 0, orderType: 'take_away', note: '', customer: null };
  check('edited price is caught', s.orderChangedSinceSend(draft), true);
}

// 4. a brand new line in the cart
{
  const extra = JSON.parse(JSON.stringify(cartLine)); extra.lineId = 'L2';
  const s = ctx([JSON.parse(JSON.stringify(cartLine)), extra], baseIntent());
  const draft = { items: [JSON.parse(JSON.stringify(serverLine))], discount: 0, tax: 7.8, deliveryFee: 0, orderType: 'take_away', note: '', customer: null };
  check('new unsent line is caught', s.orderChangedSinceSend(draft), true);
}

// 5. discount changed after the send
{
  const s = ctx([JSON.parse(JSON.stringify(cartLine))], Object.assign(baseIntent(), { discount: 10 }));
  const draft = { items: [JSON.parse(JSON.stringify(serverLine))], discount: 0, tax: 7.8, deliveryFee: 0, orderType: 'take_away', note: '', customer: null };
  check('changed discount is caught', s.orderChangedSinceSend(draft), true);
}

// 6. order type switched to delivery after the send
{
  const s = ctx([JSON.parse(JSON.stringify(cartLine))], Object.assign(baseIntent(), { orderType: 'delivery', deliveryFee: 15 }));
  const draft = { items: [JSON.parse(JSON.stringify(serverLine))], discount: 0, tax: 7.8, deliveryFee: 0, orderType: 'take_away', note: '', customer: null };
  check('order type change is caught', s.orderChangedSinceSend(draft), true);
}

// 7. no draft at all
{
  const s = ctx([], baseIntent());
  check('missing draft counts as changed', s.orderChangedSinceSend(null), true);
}


// The revise path: what the cashier sees offered before the change goes back to the kitchen.
{
  const sandbox = { cart: [], currentDraftIntent: () => ({}), console };
  const src = fs.readFileSync(path.join(__dirname, '..', 'js', 'kitchen-drafts-pos.js'), 'utf8');
  const block = src.slice(src.indexOf('function draftLineDiff('), src.indexOf('function restoreDraft('));
  vm.createContext(sandbox);
  vm.runInContext(block, sandbox);
  const line = (lineId, qty) => ({ lineId: lineId, product_id: 'p1', id: 'p1', name: 'شاورما', qty: qty, price: 65, addons: [], note: '', discount: { type: 'none', value: 0 } });
  const draft = { items: [line('L1', 2), line('L2', 1)] };
  sandbox.cart = [line('L1', 2)];
  const d1 = sandbox.draftLineDiff(draft);
  check('a removed line is reported as removed', d1.removed.map(i => i.lineId), ['L2']);
  check('nothing else is reported', d1.changed.length + d1.added.length, 0);
  sandbox.cart = [line('L1', 3), line('L2', 1), line('L3', 1)];
  const d2 = sandbox.draftLineDiff(draft);
  check('a changed quantity is reported as changed', d2.changed.map(i => i.lineId), ['L1']);
  check('a new line is reported as added', d2.added.map(i => i.lineId), ['L3']);
  check('nothing is removed', d2.removed.length, 0);
}

console.log(failures ? failures + ' failure(s)' : 'all close-gate comparisons ok');
process.exit(failures ? 1 : 0);
