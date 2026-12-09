// One number per order, issued when the order is opened.
//
// The sequence restarts with every shift, so the number alone is not unique:
// every record carries the shift it belongs to and the business date, and a
// number is only ever looked up together with one of them. The number is the
// invoice number too: taken at open, kept on the order, used unchanged at close,
// so an order never carries two numbers and a voided order keeps the one it was
// given (no gaps, no reuse inside a shift).
const PREFIX = 'order_counter_v1:';

function keyFor(shiftId) { return PREFIX + (shiftId || 'no-shift'); }

async function readSeq(tx, tenantId, shiftId) {
    const cur = await tx.data.findUnique({ where: { key_tenantId: { key: keyFor(shiftId), tenantId } } });
    if (!cur) return 0;
    try { return Number((typeof cur.value === 'string' ? JSON.parse(cur.value) : cur.value).seq) || 0; } catch { return 0; }
}

// Takes the next number for this shift. Call inside the transaction that holds
// the tenant lock, so two tills can never take the same number.
async function nextOrderNo(tx, tenantId, shiftId) {
    const where = { key_tenantId: { key: keyFor(shiftId), tenantId } };
    const seq = (await readSeq(tx, tenantId, shiftId)) + 1;
    const value = JSON.stringify({ seq, shiftId: shiftId || null });
    const cur = await tx.data.findUnique({ where });
    if (cur) await tx.data.update({ where, data: { value } });
    else await tx.data.create({ data: { key: keyFor(shiftId), tenantId, value } });
    return String(seq).padStart(4, '0');
}

// The number this shift's next order will get, without taking it.
async function peekOrderNo(tx, tenantId, shiftId) {
    return String((await readSeq(tx, tenantId, shiftId)) + 1).padStart(4, '0');
}

module.exports = { nextOrderNo, peekOrderNo, ORDER_SEQ_PREFIX: PREFIX };
