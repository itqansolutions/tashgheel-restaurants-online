// Reproduction: an expense made during a shift must reach that shift's close.
//
// Three ways an expense can be entered while a shift is running:
//   1. by the cashier on the till, signed in as the shift's own cashier
//   2. by the owner/manager (a second login) from the Expenses screen
//   3. on a till that lost its connection, replayed later
// and the shift's close has to see all three in its expected drawer.
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { PGlite } = require('@electric-sql/pglite');
const { PGLiteSocketServer } = require('@electric-sql/pglite-socket');
const express = require('express');

(async () => {
    const db = await PGlite.create();
    const sql = execFileSync('./node_modules/.bin/prisma', ['migrate', 'diff', '--from-empty', '--to-schema-datamodel', 'prisma/schema.prisma', '--script'], { encoding: 'utf8' });
    await db.exec(sql);
    const socket = new PGLiteSocketServer({ db, port: 55446, host: '127.0.0.1' });
    await socket.start();
    process.env.DATABASE_URL = 'postgresql://postgres:postgres@127.0.0.1:55446/postgres?connection_limit=1';
    process.env.JWT_SECRET = 'test-secret';
    const prisma = require('../server/prisma');
    let server;
    try {
        const tenant = await prisma.tenant.create({ data: { businessName: 'Expense fixture', email: 'exp@example.invalid', phone: '0', trialEndsAt: new Date('2030-01-01') } });
        const branch = await prisma.branch.create({ data: { tenantId: tenant.id, name: 'Branch', code: 'BR', settings: { timezone: 'Africa/Cairo' } } });
        const cashier = await prisma.user.create({ data: { tenantId: tenant.id, username: 'cashier', passwordHash: 'x', fullName: 'Cashier', role: 'cashier' } });
        const owner = await prisma.user.create({ data: { tenantId: tenant.id, username: 'owner', passwordHash: 'x', fullName: 'Owner', role: 'admin' } });

        const products = [{ id: 1, name: 'Meal', cost: 40, price: 100, itemType: 'simple', stock: 50 }];
        await prisma.data.create({ data: { tenantId: tenant.id, key: 'spare_parts', value: JSON.stringify(products) } });
        await prisma.data.create({ data: { tenantId: tenant.id, key: 'products', value: '[]' } });
        await prisma.productStock.create({ data: { tenantId: tenant.id, branchId: branch.id, productId: '1', qty: 50 } });

        let currentUserId = cashier.id;
        let currentRole = 'cashier';
        const app = express();
        app.use(express.json());
        app.use((req, res, next) => { req.tenantId = tenant.id; req.branchId = branch.id; req.userId = currentUserId; req.user = { role: currentRole }; req.username = currentUserId; next(); });
        app.use('/api/expenses', require('../server/routes/expenses'));
        app.use('/api', require('../server/routes/api'));
        server = app.listen(0, '127.0.0.1');
        await new Promise(r => server.once('listening', r));
        const base = 'http://127.0.0.1:' + server.address().port;
        const call = async (path, body) => {
            const r = await fetch(base + '/api' + path, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
            return { status: r.status, data: await r.json() };
        };

        // 1. The cashier opens a shift with 500 in the drawer and rings a 100 cash sale.
        let r = await call('/shifts/open', { openingCash: 500 });
        assert.equal(r.status, 200, JSON.stringify(r.data));
        const shiftId = r.data.shift.id;
        r = await call('/sales', { id: 'EXP-sale-1', receiptNo: '0001', total: 100, subtotal: 100, method: 'cash', items: [{ id: 1, name: 'Meal', qty: 1, price: 100 }], date: new Date().toISOString() });
        assert.equal(r.status, 200, JSON.stringify(r.data));

        // 2. A 30 cash expense, entered by the cashier on the till.
        r = await call('/expenses', { description: 'gas', amount: 30, date: new Date().toISOString().slice(0, 10), method: 'cash' });
        assert.equal(r.status, 201, JSON.stringify(r.data));
        const cashierExpense = r.data;
        console.log('cashier expense shiftId:', cashierExpense.shiftId);

        // 3. A 20 cash expense, entered by the owner from the Expenses screen while the
        //    cashier's shift is the only open shift in the branch.
        currentUserId = owner.id; currentRole = 'admin';
        r = await call('/expenses', { description: 'cleaning', amount: 20, date: new Date().toISOString().slice(0, 10), method: 'cash' });
        assert.equal(r.status, 201, JSON.stringify(r.data));
        const ownerExpense = r.data;
        console.log('owner expense shiftId:', ownerExpense.shiftId);
        currentUserId = cashier.id; currentRole = 'cashier';

        // What the till shows before the cashier counts, and what the close records.
        r = await call('/shifts/current');
        console.log('current shift totals:', JSON.stringify(r.data.shift.totals));
        r = await call('/shifts/' + shiftId + '/summary');
        console.log('summary totals:', JSON.stringify(r.data.totals));
        console.log('summary expenses:', JSON.stringify(r.data.expenses));

        r = await call('/shifts/close', { shiftId, closingCash: 550, notes: 'close' });
        assert.equal(r.status, 200, JSON.stringify(r.data));
        console.log('closed shift expectedCash:', r.data.shift.expectedCash, 'difference:', r.data.shift.difference);
        console.log('closed totals:', JSON.stringify(r.data.shift.totals));

        const all = await prisma.expense.findMany({ where: { tenantId: tenant.id }, orderBy: { createdAt: 'asc' } });
        console.log('stored expenses:', JSON.stringify(all.map(e => ({ description: e.description, amount: e.amount, shiftId: e.shiftId, date: e.date }))));

        // Both expenses left the drawer, so both must come off the expected cash.
        assert.equal(ownerExpense.shiftId, shiftId, 'an expense entered from the owner login joins the open shift');
        assert.equal(r.data.shift.expectedCash, 550, 'opening 500 + cash sales 100 - expenses 30 - 20');
        assert.equal(r.data.shift.totals.cashExpenses, 50);
        assert.equal(r.data.shift.difference, 0, 'the counted drawer matches once both expenses are counted');

        // A second shift, to prove the untagged rows an older build already stored are
        // still picked up: one entered inside the window, one from before it opened.
        r = await call('/shifts/open', { openingCash: 0 });
        assert.equal(r.status, 200, JSON.stringify(r.data));
        const secondShift = r.data.shift.id;
        const orphan = await prisma.expense.create({ data: { tenantId: tenant.id, branchId: branch.id, description: 'ice', amount: 5, date: new Date().toISOString().slice(0, 10), method: 'cash', createdAt: new Date() } });
        const before = await prisma.expense.create({ data: { tenantId: tenant.id, branchId: branch.id, description: 'yesterday', amount: 7, date: new Date().toISOString().slice(0, 10), method: 'cash', createdAt: new Date(Date.now() - 24 * 3600 * 1000) } });
        r = await call('/shifts/' + secondShift + '/summary');
        assert.equal(r.data.totals.cashExpenses, 5, 'an untagged expense inside the window is counted, one from before the opening is not');
        assert.ok(r.data.expenses.some(e => e.id === orphan.id));
        assert.ok(!r.data.expenses.some(e => e.id === before.id));
        // A closed shift's figures are what was signed off: an untagged row that turns up
        // afterwards must not rewrite them.
        r = await call('/shifts/close', { shiftId: secondShift, closingCash: 0, notes: 'x' });
        assert.equal(r.status, 200, JSON.stringify(r.data));
        await prisma.expense.create({ data: { tenantId: tenant.id, branchId: branch.id, description: 'late', amount: 11, date: new Date().toISOString().slice(0, 10), method: 'cash', createdAt: new Date(Date.now() - 60 * 1000) } });
        r = await call('/shifts/' + secondShift + '/summary');
        assert.equal(r.data.totals.cashExpenses, 5, 'a closed shift keeps the figures it closed with');
        console.log('PASS shift expenses: an expense entered from any login, and an untagged one inside the window, both reach the shift close; one from before the opening does not.');
    } finally {
        if (server) server.close();
        await socket.stop().catch(() => {});
        await prisma.$disconnect().catch(() => {});
    }
})().catch(e => { console.error(e); process.exitCode = 1; });
