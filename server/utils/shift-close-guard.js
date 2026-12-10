// A delivery invoice is open from the moment its pre-bill ticket is printed until the
// invoice is closed in the POS or the ticket is cancelled (server/routes/delivery-tickets.js).
// Closing a shift while one of them is still open moves that invoice's money into the next
// shift, so the close is refused and the cashier is told which orders are holding it.
const DELIVERY_TICKET_PREFIX = 'delivery_ticket_v1:';

function parseTicketRow(row) {
    if (!row) return null;
    if (row.value && typeof row.value === 'object') return row.value;
    try { return JSON.parse(row.value); } catch (e) { return null; }
}

function ticketRef(ticket) {
    const id = String(ticket.id || '').replace(/-/g, '');
    return id.slice(0, 8) || '—';
}

// Open delivery invoices for one branch, oldest first. `rows` are prisma `data` rows.
function openDeliveryInvoices(rows, branchId) {
    const open = [];
    for (const row of Array.isArray(rows) ? rows : []) {
        if (row && typeof row.key === 'string' && !row.key.startsWith(DELIVERY_TICKET_PREFIX)) continue;
        const ticket = parseTicketRow(row);
        if (!ticket || ticket.status !== 'open') continue;
        if (branchId && ticket.branchId !== branchId) continue;
        open.push({
            id: ticket.id,
            ref: ticketRef(ticket),
            driver: String(ticket.driverName || '').trim(),
            customer: String((ticket.customer && ticket.customer.name) || '').trim(),
            total: Number(ticket.total) || 0,
            since: ticket.preBillAt || ticket.createdAt || null,
        });
    }
    open.sort((a, b) => String(a.since).localeCompare(String(b.since)));
    return open;
}

function money(v) {
    return (Number(v) || 0).toFixed(2);
}

function clockTime(iso, timeZone) {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    try {
        return d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: timeZone || 'Africa/Cairo' });
    } catch (e) {
        return d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
    }
}

// The refusal text: the Arabic message the cashier sees, plus an English twin for
// English-mode screens, and the list of blocking orders for the client.
function shiftCloseRefusal(invoices, timeZone) {
    const list = Array.isArray(invoices) ? invoices : [];
    const n = list.length;
    const ar = list.map((t, i) =>
        `${i + 1}) تذكرة ${t.ref} — الطيار: ${t.driver || 'غير معيّن'} — العميل: ${t.customer || 'بدون اسم'} — ${money(t.total)} ج.م — من ${clockTime(t.since, timeZone)}`
    );
    const en = list.map((t, i) =>
        `${i + 1}) ticket ${t.ref} — driver: ${t.driver || 'unassigned'} — customer: ${t.customer || 'no name'} — ${money(t.total)} EGP — since ${clockTime(t.since, timeZone)}`
    );
    const headAr = n === 1
        ? 'لا يمكن إقفال الشفت: لسه فيه فاتورة توصيل واحدة مفتوحة على طيار.'
        : `لا يمكن إقفال الشفت: لسه فيه ${n} فواتير توصيل مفتوحة على المناديب.`;
    const headEn = n === 1
        ? 'Cannot close the shift: 1 delivery invoice is still open on a driver.'
        : `Cannot close the shift: ${n} delivery invoices are still open on drivers.`;
    const footAr = 'اقفل الفواتير دي من شاشة الكاشير، أو الغِ التذاكر من شاشة التوصيل، وبعدها اقفل الشفت.';
    const footEn = 'Close these invoices in the POS, or cancel the tickets from the delivery screen, then close the shift.';
    return {
        error: [headAr, ...ar, footAr].join('\n'),
        errorEn: [headEn, ...en, footEn].join('\n'),
        blockingCount: n,
    };
}

/* The delivery board shows the current window only. A pre-bill older than that window
 * is still open, and the shift close counts every open ticket - so one old ticket was
 * invisible on the board and still blocked the close: a dead end the cashier could
 * neither see nor cancel. Aged tickets are returned separately so the board can list
 * them with the same cancel action. Nothing here changes what blocks a close. */
function splitByAge(tickets, windowHours, nowMs) {
    const since = (Number(nowMs) || Date.now()) - (Number(windowHours) || 0) * 3600 * 1000;
    const active = [];
    const aged = [];
    for (const t of Array.isArray(tickets) ? tickets : []) {
        if (!t) continue;
        const opened = Date.parse(t.preBillAt || t.createdAt || '');
        if (!Number.isFinite(opened) || opened >= since) active.push(t); else aged.push(t);
    }
    return { active, aged };
}

module.exports = { DELIVERY_TICKET_PREFIX, openDeliveryInvoices, shiftCloseRefusal, parseTicketRow, splitByAge };
