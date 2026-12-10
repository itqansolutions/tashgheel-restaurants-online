const express = require('express');
const crypto = require('crypto');
const prisma = require('../prisma');
const { splitByAge } = require('../utils/shift-close-guard');

const router = express.Router();
const PREFIX = 'delivery_ticket_v1:';
/* An open ticket is a delivery that has been pre-billed and not yet invoiced. One
 * that is still open a day later is an abandoned pre-bill, not a delivery in flight:
 * it used to sit on the board as an active order with nothing to dispatch, aged
 * 24h and flagged متأخر. The board only shows the current window. */
const OPEN_WINDOW_HOURS = 12;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function fail(message, status = 400) { throw Object.assign(new Error(message), { status }); }
function parse(doc) { return doc ? JSON.parse(doc.value) : null; }
function key(id) { if (!uuid.test(id || '')) fail('Valid ticket id required', 400); return PREFIX + id; }
function money(v, label) {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) fail('Invalid ' + label, 400);
  return Math.round((v + Number.EPSILON) * 100) / 100;
}
function text(v, max) { return String(v == null ? '' : v).trim().slice(0, max); }

router.use((req, res, next) => {
  if (req.userRole === 'customer' || req.user?.role === 'customer') return res.status(403).json({ error: 'Staff only' });
  next();
});

async function load(req, id) {
  const doc = await prisma.data.findUnique({ where: { key_tenantId: { key: key(id), tenantId: req.tenantId } } });
  const ticket = parse(doc);
  if (!ticket || ticket.branchId !== req.branchId) fail('Ticket not found', 404);
  return ticket;
}

async function save(req, ticket) {
  await prisma.data.upsert({
    where: { key_tenantId: { key: key(ticket.id), tenantId: req.tenantId } },
    create: { key: key(ticket.id), tenantId: req.tenantId, value: JSON.stringify(ticket) },
    update: { value: JSON.stringify(ticket) },
  });
  return ticket;
}

router.get('/', async (req, res) => {
  try {
    const docs = await prisma.data.findMany({ where: { tenantId: req.tenantId, key: { startsWith: PREFIX } } });
    const open = docs.map(parse).filter(t => t && t.branchId === req.branchId && t.status === 'open');
    /* One old ticket used to be invisible here and still block the shift close, so the
     * cashier had nothing to cancel. Aged tickets come back as their own list. */
    const { active, aged } = splitByAge(open, OPEN_WINDOW_HOURS);
    const byAge = (a, b) => String(a.preBillAt || a.createdAt).localeCompare(String(b.preBillAt || b.createdAt));
    res.json({ success: true, tickets: active.sort(byAge), aged: aged.sort(byAge), serverTime: new Date().toISOString(), windowHours: OPEN_WINDOW_HOURS });
  } catch (e) { res.status(e.status || 500).json({ error: e.message }); }
});

router.post('/', async (req, res) => {
  try {
    const body = req.body || {};
    const items = (Array.isArray(body.items) ? body.items : []).slice(0, 200).map(i => ({
      name: text(i.name, 200),
      qty: Number(i.qty) > 0 ? Number(i.qty) : 1,
      price: money(Number(i.price) || 0, 'price'),
      addons: Array.isArray(i.addons) ? i.addons.map(a => ({ name: text(a.name, 120), qty: Number(a.qty) > 0 ? Number(a.qty) : 1 })) : [],
      note: text(i.note, 200),
    }));
    if (!items.length) fail('Ticket needs at least one item');

    const id = body.id && uuid.test(String(body.id)) ? String(body.id) : crypto.randomUUID();
    const existing = parse(await prisma.data.findUnique({ where: { key_tenantId: { key: key(id), tenantId: req.tenantId } } }));
    if (existing && existing.branchId !== req.branchId) fail('Ticket belongs to another branch', 403);
    if (existing && existing.status !== 'open') fail('Ticket is already closed', 409);

    const now = new Date().toISOString();
    const ticket = {
      id,
      branchId: req.branchId,
      status: 'open',
      driverName: text(body.driverName, 120),
      driverId: body.driverId ? text(body.driverId, 64) : null,
      customer: {
        name: text(body.customer && body.customer.name, 160),
        mobile: text(body.customer && body.customer.mobile, 60),
        address: text(body.customer && body.customer.address, 400),
      },
      items,
      total: money(Number(body.total) || 0, 'total'),
      deliveryFee: money(Number(body.deliveryFee) || 0, 'delivery fee'),
      note: text(body.note, 300),
      preBillAt: (existing && existing.preBillAt) || now,
      createdAt: (existing && existing.createdAt) || now,
      updatedAt: now,
      closedAt: null,
      saleId: null,
      createdBy: (existing && existing.createdBy) || text(req.user && req.user.username, 120) || 'staff',
      preBillCount: ((existing && existing.preBillCount) || 0) + 1,
    };
    await save(req, ticket);
    res.json({ success: true, ticket });
  } catch (e) { res.status(e.status || 500).json({ error: e.message }); }
});

router.get('/:id', async (req, res) => {
  try { res.json({ success: true, ticket: await load(req, req.params.id) }); }
  catch (e) { res.status(e.status || 500).json({ error: e.message }); }
});

router.post('/:id/assign', async (req, res) => {
  try {
    const ticket = await load(req, req.params.id);
    if (ticket.status !== 'open') fail('Ticket is already closed', 409);
    ticket.driverName = text(req.body && req.body.driverName, 120);
    ticket.driverId = req.body && req.body.driverId ? text(req.body.driverId, 64) : null;
    ticket.updatedAt = new Date().toISOString();
    res.json({ success: true, ticket: await save(req, ticket) });
  } catch (e) { res.status(e.status || 500).json({ error: e.message }); }
});

router.post('/:id/close', async (req, res) => {
  try {
    const ticket = await load(req, req.params.id);
    if (ticket.status === 'closed') return res.json({ success: true, ticket, alreadyClosed: true });
    if (ticket.status !== 'open') fail('Ticket is not open', 409);
    ticket.status = 'closed';
    ticket.closedAt = new Date().toISOString();
    ticket.saleId = req.body && req.body.saleId ? text(req.body.saleId, 80) : null;
    ticket.updatedAt = ticket.closedAt;
    res.json({ success: true, ticket: await save(req, ticket) });
  } catch (e) { res.status(e.status || 500).json({ error: e.message }); }
});

router.post('/:id/cancel', async (req, res) => {
  try {
    const ticket = await load(req, req.params.id);
    if (ticket.status !== 'open') fail('Ticket is not open', 409);
    ticket.status = 'cancelled';
    ticket.closedAt = new Date().toISOString();
    ticket.cancelReason = text(req.body && req.body.reason, 200);
    ticket.updatedAt = ticket.closedAt;
    res.json({ success: true, ticket: await save(req, ticket) });
  } catch (e) { res.status(e.status || 500).json({ error: e.message }); }
});

module.exports = router;
