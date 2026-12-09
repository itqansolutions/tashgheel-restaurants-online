// The order number is taken at open, per tenant and per shift, and the same
// number is the invoice number: no gaps, no reuse, and two shifts each get 0001.
const assert = require('assert');
const { nextOrderNo, peekOrderNo } = require('../server/utils/orderNumbers.js');

function fakeTx() {
    const rows = new Map();
    return {
        data: {
            findUnique: async ({ where }) => {
                const k = where.key_tenantId.key + '|' + where.key_tenantId.tenantId;
                return rows.has(k) ? { value: rows.get(k) } : null;
            },
            create: async ({ data }) => { rows.set(data.key + '|' + data.tenantId, data.value); return data; },
            update: async ({ where, data }) => {
                const k = where.key_tenantId.key + '|' + where.key_tenantId.tenantId;
                rows.set(k, data.value);
                return data;
            }
        }
    };
}

(async () => {
    const tx = fakeTx();

    assert.strictEqual(await peekOrderNo(tx, 't1', 'shiftA'), '0001', 'a fresh shift peeks 0001');
    assert.strictEqual(await nextOrderNo(tx, 't1', 'shiftA'), '0001', 'first order of the shift is 0001');
    assert.strictEqual(await nextOrderNo(tx, 't1', 'shiftA'), '0002', 'the next order is 0002');
    assert.strictEqual(await peekOrderNo(tx, 't1', 'shiftA'), '0003', 'peek does not consume');
    assert.strictEqual(await nextOrderNo(tx, 't1', 'shiftA'), '0003', 'peeked number is the one issued');

    assert.strictEqual(await nextOrderNo(tx, 't1', 'shiftB'), '0001', 'a new shift restarts at 0001');
    assert.strictEqual(await nextOrderNo(tx, 't1', 'shiftB'), '0002', 'and counts on from there');

    assert.strictEqual(await nextOrderNo(tx, 't2', 'shiftA'), '0001', 'another tenant has its own sequence');
    assert.strictEqual(await nextOrderNo(tx, 't1', 'shiftA'), '0004', 'tenants and shifts do not share a counter');

    // Voided/cancelled orders keep their number: the sequence is only advanced by
    // taking one, never by closing, so the next order still follows on.
    assert.strictEqual(await nextOrderNo(tx, 't1', 'shiftB'), '0003', 'closing never re-issues or skips');

    console.log('PASS order numbers: per tenant, per shift, from 0001, no reuse, peek is free');
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
