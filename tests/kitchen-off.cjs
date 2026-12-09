/* A tenant with the kitchen switched off must be able to sell and close with
 * nothing about the kitchen appearing, and no kitchen order may gate the sale.
 * Loads js/kitchen-drafts-pos.js into a stub page and checks every guard. */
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

function makePage({ kitchen, settingsSource }) {
  const alerts = [];
  const store = new Map([['tenant_id', 't1'], ['activeBranchId', 'b1']]);
  const elements = new Map();
  const el = (id) => {
    if (!elements.has(id)) {
      elements.set(id, {
        id, style: {}, placeholder: '', attributes: {},
        getAttribute(k) { return this.attributes[k] || null; },
        setAttribute(k, v) { this.attributes[k] = v; },
        remove() { elements.delete(id); },
        parentElement: { style: {} }
      });
    }
    return elements.get(id);
  };
  const note = el('orderNoteInput');
  note.attributes['data-placeholder-kitchen'] = 'Order Note (Kitchen)...';
  note.attributes['data-placeholder-plain'] = 'Order Note...';
  note.placeholder = 'Order Note (Kitchen)...';
  const btn = el('sendKitchenBtn');
  btn.style.display = '';

  const shopSettings = kitchen === null ? null : { enableKitchen: kitchen };
  const sandbox = {
    console,
    posAlert: (en, ar) => { alerts.push({ en, ar }); },
    apiFetch: async () => { sandbox.apiCalls++; throw new Error('no network in this test'); },
    setTimeout, clearTimeout,
    localStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: (k) => store.delete(k)
    },
    document: {
      getElementById: (id) => (id === 'sendKitchenBtn' || id === 'orderNoteInput' ? el(id) : null),
      querySelector: () => null,
      querySelectorAll: () => [],
      createElement: () => ({ style: {}, append() {}, remove() {} }),
      body: { append() {} },
      head: { append() {} },
      addEventListener() {}
    },
    cart: [],
    currentOrderTaxes: [],
    globalDiscountType: 'none',
    globalDiscountValue: 0,
    currentDeliveryFee: 0,
    currentCustomer: null,
    selectedAddress: null,
    listeners: {},
    apiCalls: 0
  };
  sandbox.window = sandbox;
  sandbox.window.addEventListener = (evt, fn) => { (sandbox.listeners[evt] = sandbox.listeners[evt] || []).push(fn); };
  sandbox.window.EnhancedSecurity = { getSecureData: (k) => (k === 'shop_settings' ? shopSettings : null) };
  sandbox.window.DataCache = {};
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox, { filename: 'kitchen-drafts-pos.js' });
  return { sandbox, alerts, el, note, btn, store };
}

(async () => {
  // ---- kitchen switched off ----
  {
    const { sandbox, alerts, btn, note } = makePage({ kitchen: false });
    check('kitchen off is read from the shop settings', sandbox.window.kitchenEnabled() === false);
    sandbox.window.applyKitchenAvailability();
    check('the Kitchen button is hidden', btn.style.display === 'none', JSON.stringify(btn.style));
    check('the note stops calling itself a kitchen note', note.placeholder === 'Order Note...', note.placeholder);

    const gate = await sandbox.draftPaymentGate();
    check('the close gate lets the sale through', gate === false);

    // A till that still holds a draft reference from before the switch must not be
    // sent to recover it, and must still close.
    sandbox.localStorage.setItem(sandbox.activeDraftKey(), 'draft-1');
    sandbox.localStorage.setItem(sandbox.draftIntentKey(), 'intent-1');
    const gate2 = await sandbox.draftPaymentGate();
    check('a leftover draft reference does not block the close', gate2 === false);

    const before = sandbox.apiCalls;
    await sandbox.recoverLastKitchenDraft();
    check('no draft recovery is attempted', sandbox.apiCalls === before, 'api calls: ' + (sandbox.apiCalls - before));

    alerts.length = 0;
    await sandbox.sendOrdinaryKitchenDraft();
    check('a send is refused with a plain sentence', alerts.length === 1 && /switched off/.test(alerts[0].en) && /متوقف/.test(alerts[0].ar));
    check('nothing was posted to the kitchen', sandbox.apiCalls === before);
  }

  // ---- kitchen switched on: unchanged behaviour ----
  {
    const { sandbox, btn, note } = makePage({ kitchen: true });
    check('kitchen on reads as enabled', sandbox.window.kitchenEnabled() === true);
    sandbox.window.applyKitchenAvailability();
    check('the Kitchen button stays', btn.style.display === '', JSON.stringify(btn.style));
    check('the note is a kitchen note again', note.placeholder === 'Order Note (Kitchen)...', note.placeholder);
  }

  // ---- settings not loaded yet: the app default is on, as everywhere else ----
  {
    const { sandbox } = makePage({ kitchen: null });
    check('unknown settings keep the kitchen on', sandbox.window.kitchenEnabled() === true);
  }

  // ---- server refuses to create a draft for a kitchen-off tenant ----
  {
    const server = fs.readFileSync(path.join(__dirname, '..', 'server', 'routes', 'kitchen-drafts.js'), 'utf8');
    check('the server checks the switch before creating a draft',
      /if\(shopSettings\.enableKitchen===false\)fail\('The kitchen is switched off/.test(server));
    const orders = fs.readFileSync(path.join(__dirname, '..', 'server', 'routes', 'orders.js'), 'utf8');
    check('the dine-in close gate still honours the switch',
      /settings\.enableKitchen!==false && !req\.body\.closeOverride/.test(orders));
  }

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
