const fs = require('fs');
const assert = require('node:assert/strict');
const { DELIVERY_TICKET_PREFIX, openDeliveryInvoices, shiftCloseRefusal, splitByAge } = require('../server/utils/shift-close-guard');

// Rows as prisma returns them: data.value is the JSON string written by routes/delivery-tickets.js.
const row = (ticket) => ({ key: DELIVERY_TICKET_PREFIX + ticket.id, value: JSON.stringify(ticket) });

const openDelivery = {
    id: '3f2b9c1e-1111-2222-3333-444455556666',
    branchId: 'B1',
    status: 'open',
    driverName: 'حمزه مسعد',
    customer: { name: 'محمد', mobile: '0123565657', address: 'المعادي' },
    total: 85,
    deliveryFee: 35,
    preBillAt: '2026-12-09T17:12:00.000Z',
};
const openUnassigned = {
    id: '8a1d40ff-aaaa-bbbb-cccc-ddddeeeeffff',
    branchId: 'B1',
    status: 'open',
    driverName: '',
    customer: { name: 'سارة' },
    total: 40,
    preBillAt: '2026-12-09T17:20:00.000Z',
};
const closedTicket = { ...openDelivery, id: 'c1c1c1c1-0000-0000-0000-000000000000', status: 'closed', closedAt: '2026-12-09T17:30:00.000Z', saleId: 'REC-1' };
const cancelledTicket = { ...openDelivery, id: 'd2d2d2d2-0000-0000-0000-000000000000', status: 'cancelled' };
const otherBranch = { ...openDelivery, id: 'e3e3e3e3-0000-0000-0000-000000000000', branchId: 'B2' };

// 1. Only open tickets of this branch count, oldest first, and the row may hold an object.
const invoices = openDeliveryInvoices([
    row(closedTicket),
    row(openUnassigned),
    row(otherBranch),
    row(cancelledTicket),
    { key: DELIVERY_TICKET_PREFIX + 'object-row', value: openDelivery },
    { key: 'unrelated', value: JSON.stringify(openDelivery) },
    { key: DELIVERY_TICKET_PREFIX + 'broken', value: '{not json' },
], 'B1');
assert.equal(invoices.length, 2);
assert.deepEqual(invoices.map(t => t.ref), ['3f2b9c1e', '8a1d40ff']);
assert.equal(invoices[0].driver, 'حمزه مسعد');
assert.equal(invoices[0].customer, 'محمد');
assert.equal(invoices[0].total, 85);
assert.equal(invoices[1].driver, '');

// 2. The Arabic refusal names every blocking order and says how to clear it.
const refusal = shiftCloseRefusal(invoices, 'Africa/Cairo');
assert.match(refusal.error, /لا يمكن إقفال الشفت: لسه فيه 2 فواتير توصيل مفتوحة على المناديب\./);
assert.match(refusal.error, /1\) تذكرة 3f2b9c1e — الطيار: حمزه مسعد — العميل: محمد — 85\.00 ج\.م — من 19:12/);
assert.match(refusal.error, /2\) تذكرة 8a1d40ff — الطيار: غير معيّن — العميل: سارة — 40\.00 ج\.م — من 19:20/);
assert.match(refusal.error, /الغِ التذاكر من شاشة التوصيل/);
assert.equal(refusal.blockingCount, 2);
assert.equal(refusal.error.split('\n').length, 4);

// 3. One invoice reads as one, and the English twin carries the same orders.
const single = shiftCloseRefusal([invoices[0]], 'Africa/Cairo');
assert.match(single.error, /لسه فيه فاتورة توصيل واحدة مفتوحة على طيار\./);
assert.match(single.errorEn, /1 delivery invoice is still open on a driver\./);
assert.match(single.errorEn, /ticket 3f2b9c1e — driver: حمزه مسعد/);
assert.equal(shiftCloseRefusal([], 'Africa/Cairo').blockingCount, 0);

// 4. The close route refuses before it writes the shift closed.
const api = fs.readFileSync('server/routes/api.js', 'utf8');
const start = api.indexOf('// 3. Close Shift');
const end = api.indexOf('function stableStringify');
assert.ok(start > 0 && end > start, 'close-shift route found');
const route = api.slice(start, end);
assert.match(route, /openDeliveryInvoices\(ticketRows, req\.branchId\)/);
assert.match(route, /SHIFT_HAS_OPEN_DELIVERY_INVOICES/);
assert.ok(route.indexOf('openDeliveryInvoices') < route.indexOf("status: 'closed'"), 'the check runs before the shift is written closed');

// 5. The POS shows the refusal in the cashier's language instead of a raw body.
const pos = fs.readFileSync('js/pos-app.js', 'utf8');
assert.match(pos, /SHIFT_HAS_OPEN_DELIVERY_INVOICES/);
const adapter = fs.readFileSync('js/web-adapter.js', 'utf8');
const adapterClose = adapter.slice(adapter.indexOf('closeShift: async'), adapter.indexOf('// Aliases'));
assert.match(adapterClose, /JSON\.parse\(err\.message\)/);

// 6. A pre-bill older than the board window used to be invisible on the board and still
//    blocked the close: a dead end. It is still counted (the guard is untouched) and it
//    now comes back on its own list, with the same cancel action.
{
    const nowMs = Date.parse('2026-12-10T02:00:00.000Z');
    const fresh = { ...openUnassigned, id: 'a1a1a1a1-0000-0000-0000-000000000001', preBillAt: '2026-12-10T01:00:00.000Z' };
    const old = { ...openUnassigned, id: 'b2b2b2b2-0000-0000-0000-000000000002', preBillAt: '2026-12-09T01:57:00.000Z' };
    const { active, aged } = splitByAge([fresh, old], 12, nowMs);
    assert.equal(active.length, 1, 'a ticket inside the window stays on the board');
    assert.equal(active[0].id, fresh.id);
    assert.equal(aged.length, 1, 'a ticket older than the window is listed as aged');
    assert.equal(aged[0].id, old.id);
    assert.equal(openDeliveryInvoices([row(fresh), row(old)], 'B1').length, 2, 'an aged ticket still blocks the close');
    const noDate = { ...openUnassigned, id: 'c3c3c3c3-0000-0000-0000-000000000003', preBillAt: null, createdAt: null };
    assert.equal(splitByAge([noDate], 12, nowMs).active.length, 1, 'a ticket with no date stays visible rather than vanishing');
}
{
    const route = fs.readFileSync('server/routes/delivery-tickets.js', 'utf8');
    assert.match(route, /splitByAge\(open, OPEN_WINDOW_HOURS\)/);
    assert.match(route, /aged: aged\.sort\(byAge\)/);
    const client = fs.readFileSync('js/delivery-app.js', 'utf8');
    assert.match(client, /state\.aged = Array\.isArray\(res && res\.aged\)/);
    assert.match(client, /getElementById\('delivery-aged'\)/);
    assert.match(client, /DeliveryBoard\.cancelTicket/);
    const html = fs.readFileSync('delivery.html', 'utf8');
    assert.match(html, /id="delivery-aged"/);
}

console.log('PASS shift close refuses while delivery invoices are open, names each ticket, driver and amount, and clears through the POS or the delivery screen');
console.log('PASS a pre-bill older than the board window is still counted at close and is now listed and cancellable on the delivery screen');
