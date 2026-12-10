/* Two rules this covers:
 * 1. A tenant that prints kitchen tickets but never opens the kitchen display must
 *    be able to sell and close all night: the display is never a gate on the sale.
 * 2. The void action always works, whatever state the order is in.
 * Loads js/kitchen-drafts-pos.js into a stub page and checks the real functions. */
const fs = require('fs');
const vm = require('vm');
const path = require('path');

const file = path.join(__dirname, '..', 'js', 'kitchen-drafts-pos.js');
const source = fs.readFileSync(file, 'utf8');

let pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('PASS ' + name); }
  else { fail++; console.log('FAIL ' + name + (detail ? ' -> ' + detail : '')); }
}

function makePage({ display, draft, tableOrder, ticketId }) {
  const alerts = [];
  const store = new Map([['tenant_id', 't1'], ['activeBranchId', 'b1']]);
  const calls = [];
  const elements = new Map();
  const el = (id) => {
    if (!elements.has(id)) {
      elements.set(id, {
        id, style: {}, placeholder: '', value: '', attributes: {},
        getAttribute(k) { return this.attributes[k] || null; },
        setAttribute(k, v) { this.attributes[k] = v; },
        remove() { elements.delete(id); },
        parentElement: { style: {}, after() {} }
      });
    }
    return elements.get(id);
  };
  const note = el('orderNoteInput');
  note.attributes['data-placeholder-kitchen'] = 'Order Note (Kitchen)...';
  note.attributes['data-placeholder-plain'] = 'Order Note...';
  note.placeholder = 'Order Note (Kitchen)...';
  const btn = el('sendKitchenBtn');

  const sandbox = {
    console,
    posAlert: (en, ar) => { alerts.push({ en, ar }); },
    posConfirm: async () => true,
    apiFetch: async (url, opts) => { calls.push({ url, method: (opts && opts.method) || 'GET' }); return { success: true, draft: draft }; },
    setTimeout, clearTimeout,
    localStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: (k) => store.delete(k)
    },
    document: {
      getElementById: (id) => (['sendKitchenBtn', 'orderNoteInput', 'tableSelect'].includes(id) ? el(id) : null),
      querySelector: () => null,
      querySelectorAll: () => [],
      createElement: () => ({ style: {}, append() {}, remove() {} }),
      body: { append() {} },
      head: { append() {} },
      addEventListener() {}
    },
    cart: [{ id: 'p1', qty: 1, price: 10 }],
    currentOrderTaxes: [],
    globalDiscountType: 'none',
    globalDiscountValue: 0,
    currentDeliveryFee: 0,
    currentCustomer: null,
    selectedAddress: null,
    currentKitchenDraft: draft || null,
    currentDineInOrder: tableOrder || null,
    currentDeliveryTicketId: ticketId || null,
    currentHeldOrderNo: '0012',
    updateCartDisplay: () => {},
    loadTables: () => {},
    showToast: (msg) => { alerts.push({ toast: msg }); },
    listeners: {}
  };
  sandbox.window = sandbox;
  sandbox.window.addEventListener = (evt, fn) => { (sandbox.listeners[evt] = sandbox.listeners[evt] || []).push(fn); };
  sandbox.window.electronAPI = { isWebAdapter: true };
  sandbox.updateCartDisplay = () => {};
  sandbox.printDraftTicket = async () => {};
  sandbox.window.EnhancedSecurity = { getSecureData: (k) => (k === 'shop_settings' ? { enableKitchen: display } : null) };
  sandbox.window.DataCache = {};
  sandbox.window.posErrorInfo = (e) => ({ en: String(e && e.message || e), ar: String(e && e.message || e) });
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox, { filename: 'kitchen-drafts-pos.js' });
  // currentKitchenDraft is a top-level binding inside the script, so the page state
  // is set from inside the same context.
  if (draft) vm.runInContext('currentKitchenDraft = ' + JSON.stringify(draft) + ';', sandbox);
  return { sandbox, alerts, calls, el, btn, note, store };
}

const openDraft = { id: 'd1', branchId: 'b1', status: 'open', orderNo: '0011', total: 40, items: [{ lineId: 'L1', id: 'p1', qty: 1, price: 10 }] };

(async () => {
  // ---- tenant that prints tickets but runs no kitchen display ----
  {
    const { sandbox, btn, calls, alerts } = makePage({ display: false, draft: openDraft });
    sandbox.localStorage.setItem(sandbox.activeDraftKey(), 'd1');
    check('display off is read from the shop settings', sandbox.window.kitchenEnabled() === false);
    const gate = await sandbox.draftPaymentGate();
    check('an open kitchen order does not gate the close', gate === false);
    sandbox.window.applyKitchenAvailability();
    check('the Kitchen button is still there (sending and printing stay)', !btn.style.display, JSON.stringify(btn.style));
    /* Display off: no kitchen order is created at all, because nothing on this shop
     * could ever close one. An order that was already sent printed its ticket when it
     * was sent, so it prints nothing new and parks as a local held order; a cart that
     * was never sent prints its ticket from the cart and parks the same way. */
    let printed = 0, parked = [];
    sandbox.printCartTicketNoDisplay = async () => { printed++; };
    sandbox.window.parkOrderAfterSend = (d) => parked.push(d);
    const before = calls.length;
    const ok = await sandbox.sendOrdinaryKitchenDraft().catch(() => false);
    check('with no display no kitchen order is created', calls.length === before, JSON.stringify(calls));
    check('an already-sent order does not print a second ticket', printed === 0, 'printed:' + printed + ' alerts:' + JSON.stringify(alerts));
    check('and it parks as a local held order', ok === true && parked.length === 1 && parked[0].localOnly === true, JSON.stringify(parked) + ' ret:' + ok);
  }
  {
    const { sandbox, calls, alerts } = makePage({ display: false, draft: null });
    let printed = 0, parked = [];
    sandbox.printCartTicketNoDisplay = async () => { printed++; };
    sandbox.window.parkOrderAfterSend = (d) => parked.push(d);
    const before = calls.length;
    const ok = await sandbox.sendOrdinaryKitchenDraft().catch(() => false);
    check('a cart never sent prints its ticket from the cart', printed === 1, 'printed:' + printed + ' alerts:' + JSON.stringify(alerts));
    check('and still parks locally without a kitchen order', ok === true && parked.length === 1 && parked[0].localOnly === true && calls.length === before, JSON.stringify(parked) + ' calls:' + JSON.stringify(calls));
  }

  // ---- tenant running the display: a changed cart still never dead-ends ----
  {
    const { sandbox } = makePage({ display: true, draft: openDraft });
    sandbox.localStorage.setItem(sandbox.activeDraftKey(), 'd1');
    check('display on reads as enabled', sandbox.window.kitchenEnabled() === true);
    // the cart no longer matches the draft
    sandbox.cart.push({ id: 'p2', qty: 2, price: 5 });
    const gate = await sandbox.draftPaymentGate();
    check('a changed cart is not a block: the close path takes over', gate === false);
  }

  // ---- the void action ----
  {
    const { sandbox, calls, alerts } = makePage({ display: true, draft: openDraft, tableOrder: { id: 'ord-9' }, ticketId: 'tkt-7' });
    sandbox.localStorage.setItem(sandbox.activeDraftKey(), 'd1');
    sandbox.localStorage.setItem(sandbox.draftIntentKey(), 'intent');
    await sandbox.window.voidOrder();
    const urls = calls.map(c => c.method + ' ' + c.url);
    check('the kitchen order is voided', urls.some(u => u === 'POST /kitchen-drafts/d1/void'), urls.join(', '));
    check('the table order is cancelled', urls.some(u => u === 'POST /orders/ord-9/cancel'), urls.join(', '));
    check('the delivery ticket is cancelled', urls.some(u => u === 'POST /delivery/tkt-7/cancel'), urls.join(', '));
    check('the cart is cleared', sandbox.cart.length === 0);
    check('the draft reference is gone', sandbox.localStorage.getItem(sandbox.activeDraftKey()) === null && sandbox.localStorage.getItem(sandbox.draftIntentKey()) === null);
    check('the table order is released locally', sandbox.currentDineInOrder === null);
    check('the held number is dropped', sandbox.currentHeldOrderNo === '');
    check('the cashier is told the till is ready', alerts.some(a => /voided/i.test(a.toast || '')), JSON.stringify(alerts));
  }

  // ---- a server that refuses still frees the till ----
  {
    const { sandbox, alerts } = makePage({ display: true, draft: openDraft });
    sandbox.localStorage.setItem(sandbox.activeDraftKey(), 'd1');
    sandbox.apiFetch = async () => { throw new Error('network down'); };
    await sandbox.window.voidOrder();
    check('the till clears even when the server call fails', sandbox.cart.length === 0 && sandbox.localStorage.getItem(sandbox.activeDraftKey()) === null);
    check('and the cashier hears what was not confirmed', alerts.some(a => /did not confirm/i.test(a.en || '')), JSON.stringify(alerts));
  }

  // ---- sending parks the order; the close path keeps the cart ----
  {
    const { sandbox, calls, alerts } = makePage({ display: true, draft: null });
    const parked = [];
    sandbox.window.parkOrderAfterSend = (d) => parked.push(d && d.id);
    sandbox.apiFetch = async (url, opts) => { calls.push({ url, method: (opts && opts.method) || 'GET' }); return { success: true, draft: { id: 'd9', status: 'open', orderNo: '0014', items: [] } }; };
    const ok = await sandbox.sendOrdinaryKitchenDraft();
    check('a send prints and parks the order', ok === true && parked.length === 1, 'ret:' + ok + ' parked:' + JSON.stringify(parked) + ' alerts:' + JSON.stringify(alerts) + ' calls:' + JSON.stringify(calls));
    check('and it went to the kitchen first', calls.some(c => c.url === '/kitchen-drafts'));
    parked.length = 0;
    await sandbox.sendOrdinaryKitchenDraft({ keepCart: true });
    check('the close path sends without parking', parked.length === 0, JSON.stringify(parked));
  }

  // ---- the POS wires the flow ----
  {
    const pos = fs.readFileSync(path.join(__dirname, '..', 'js', 'pos-app.js'), 'utf8');
    check('parking writes a held order that carries the kitchen draft',
      /kitchenDraftId: draft\.localOnly \? '' : draft\.id/.test(pos));
    check('a local-only held order carries no kitchen draft id',
      !/kitchenDraftId: draft\.id,/.test(pos));
    check('parking clears the cart', /parkOrderAfterSend[\s\S]{0,2600}resetCartAfterHold\(\)/.test(pos));
    // currentKitchenDraft is a let binding in kitchen-drafts-pos.js: clearing it through
    // window left the real one set and locked every held order until a reload.
    check('parking clears the kitchen order itself, not a window property',
      !/window\.currentKitchenDraft\s*=/.test(pos) && /parkOrderAfterSend[\s\S]{0,2600}[^.]currentKitchenDraft = null;/.test(pos));
    check('an open kitchen order row can be voided from the held list',
      /kitchen-drafts\/' \+ draft\.id \+ '\/void/.test(pos));
    check('closing an unsent bill sends it first',
      /sendUnsentBeforeClose/.test(pos) && /if \(cart\.length && typeof window\.sendUnsentBeforeClose/.test(pos));
    check('a failed send asks before closing, it does not lock the till',
      /The kitchen did not confirm this order, so no kitchen ticket was printed/.test(pos));
    check('resuming a parked order re-attaches its kitchen order',
      /attachKitchenDraft\(order\.kitchenDraftId\)/.test(pos));
  }

  // ---- display off: nothing anywhere says "waiting in the kitchen" ----
  {
    const { sandbox } = makePage({ display: false, draft: openDraft });
    sandbox.localStorage.setItem(sandbox.activeDraftKey(), 'd1');
    sandbox.window.draftStatusPanel();
    check('no kitchen strip is drawn', sandbox.document.getElementById('kitchenDraftStatus') === null);
    const pos = fs.readFileSync(path.join(__dirname, '..', 'js', 'pos-app.js'), 'utf8');
    check('clearing the cart ends the kitchen order instead of refusing',
      /Clear the cart and cancel the kitchen ticket that was printed for it/.test(pos));
    check('the kitchen order is voided when the cart is cleared', /\/kitchen-drafts\/' \+ currentKitchenDraft\.id \+ '\/void'/.test(pos));
  }

  // ---- the button is in the page and never disabled ----
  {
    const html = fs.readFileSync(path.join(__dirname, '..', 'pos.html'), 'utf8');
    check('the void button is on the POS', /id="voidOrderBtn"[^>]*onclick="voidOrder\(\)"/.test(html));
    check('the void button carries no disabled attribute', !/id="voidOrderBtn"[^>]*disabled/.test(html));
  }

  // ---- server routes ----
  {
    const drafts = fs.readFileSync(path.join(__dirname, '..', 'server', 'routes', 'kitchen-drafts.js'), 'utf8');
    check('the server can void a kitchen order', /router\.post\('\/:id\/void'/.test(drafts));
    check('the server never refuses a draft because the display is off',
      !/enableKitchen===false\)fail/.test(drafts) && !/kitchen is switched off for this tenant/.test(drafts));
    check('voiding writes an audit entry', /KITCHEN_DRAFT_VOID/.test(drafts));
    check('voiding never creates a sale', !/\/:id\/void'[\s\S]{0,1200}sale\.create/.test(drafts));
    const orders = fs.readFileSync(path.join(__dirname, '..', 'server', 'routes', 'orders.js'), 'utf8');
    check('a cancelled table order frees its table', /status:'cancelled'[\s\S]{0,200}status:'available'/.test(orders));
  }

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
