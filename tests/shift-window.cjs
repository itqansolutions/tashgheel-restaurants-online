// A shift is its own accounting unit.
//
// The shift opens at 23:00 and closes after midnight; the receipts rung after
// midnight belong to it, and the close, the shift summary and the day rows all
// agree. Nothing at 00:00 may split the shift or push a receipt into another day
// or another shift.
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { PGlite } = require('@electric-sql/pglite');
const { PGLiteSocketServer } = require('@electric-sql/pglite-socket');
const express = require('express');

(async () => {
    const db = await PGlite.create();
    const sql = execFileSync('./node_modules/.bin/prisma', ['migrate', 'diff', '--from-empty', '--to-schema-datamodel', 'prisma/schema.prisma', '--script'], { encoding: 'utf8' });
    await db.exec(sql);
    const socket = new PGLiteSocketServer({ db, port: 55445, host: '127.0.0.1' });
    await socket.start();
    process.env.DATABASE_URL = 'postgresql://postgres:postgres@127.0.0.1:55445/postgres?connection_limit=1';
    process.env.JWT_SECRET = 'test-secret';
    const prisma = require('../server/prisma');
    let server;
    try {
        const tenant = await prisma.tenant.create({ data: { businessName: 'Night shift fixture', email: 'night@example.invalid', phone: '0', trialEndsAt: new Date('2030-01-01') } });
        const branch = await prisma.branch.create({ data: { tenantId: tenant.id, name: 'Night', code: 'NGT', settings: { timezone: 'Africa/Cairo' } } });
        const user = await prisma.user.create({ data: { tenantId: tenant.id, username: 'night', passwordHash: 'x', fullName: 'Night Cashier', role: 'admin' } });
        const otherUser = await prisma.user.create({ data: { tenantId: tenant.id, username: 'other', passwordHash: 'x', fullName: 'Other Cashier' } });

        const products = [{ id: 1, name: 'Meal', cost: 40, price: 120, itemType: 'simple', stock: 50 }];
        await prisma.data.create({ data: { tenantId: tenant.id, key: 'spare_parts', value: JSON.stringify(products) } });
        await prisma.data.create({ data: { tenantId: tenant.id, key: 'products', value: '[]' } });
        await prisma.productStock.create({ data: { tenantId: tenant.id, branchId: branch.id, productId: '1', qty: 50 } });

        // Opened 23:00 Cairo on 22 Dec, still open.
        const shift = await prisma.shift.create({
            data: { tenantId: tenant.id, branchId: branch.id, cashierId: user.id, cashiers: [user.id], openingCash: 100, openedAt: new Date('2026-12-22T21:00:00Z') }
        });

        let currentUserId = user.id;
        const app = express();
        app.use(express.json());
        app.use((req, res, next) => { req.tenantId = tenant.id; req.branchId = branch.id; req.userId = currentUserId; req.user = { role: 'admin' }; next(); });
        app.use('/api', require('../server/routes/api'));
        server = app.listen(0, '127.0.0.1');
        await new Promise(r => server.once('listening', r));
        const base = 'http://127.0.0.1:' + server.address().port;
        const call = async (path, body) => {
            const r = await fetch(base + '/api' + path, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
            return { status: r.status, data: await r.json() };
        };

        // A receipt rung before midnight and one rung at 00:30, both inside this shift.
        const before = { id: 'NGT-before', receiptNo: '0001', total: 120, subtotal: 120, method: 'cash', items: [{ id: 1, name: 'Meal', qty: 1, price: 120 }], date: '2026-12-22T21:40:00.000Z' };
        const after = { id: 'NGT-after', receiptNo: '0002', total: 80, subtotal: 80, method: 'cash', items: [{ id: 1, name: 'Meal', qty: 1, price: 80 }], date: '2026-12-22T22:30:00.000Z' };
        let r = await call('/sales', before);
        assert.equal(r.status, 200, JSON.stringify(r.data));
        r = await call('/sales', after);
        assert.equal(r.status, 200, JSON.stringify(r.data));

        const stored = await prisma.sale.findMany({ where: { tenantId: tenant.id }, orderBy: { receiptNo: 'asc' } });
        assert.equal(stored.length, 2);
        assert.ok(stored.every(s => s.shiftId === shift.id), 'both receipts belong to the shift that was open');
        // 00:30 Cairo is 22:30Z on the 22nd: the receipt keeps the moment it was rung.
        assert.equal(stored[1].date.toISOString(), '2026-12-22T22:30:00.000Z');

        // A second shift opened by another cashier after midnight must not claim them.
        const nightShift = await prisma.shift.create({
            data: { tenantId: tenant.id, branchId: branch.id, cashierId: otherUser.id, cashiers: [otherUser.id], openingCash: 0, openedAt: new Date('2026-12-22T23:05:00Z') }
        });

        // The shift's own report: two receipts, one window, no day cut.
        r = await call('/shifts/' + shift.id + '/summary');
        assert.equal(r.status, 200, JSON.stringify(r.data));
        assert.equal(r.data.totals.salesCount, 2, 'the summary counts both receipts');
        assert.equal(r.data.totals.totalSales, 200);
        assert.equal(r.data.totals.cashTotal, 200);
        assert.equal(r.data.totals.expectedCash, 300, 'opening cash plus the night cash');
        assert.equal(r.data.window.open, true);
        assert.equal(r.data.window.openedAt, '2026-12-22T21:00:00.000Z');
        assert.deepEqual(r.data.byDay.map(d => d.date), ['2026-12-22', '2026-12-23'], 'the window is read per day, not cut by one');
        assert.equal(r.data.byDay.reduce((s, d) => s + d.total, 0), 200, 'the day rows add up to the shift, nothing moves out');
        assert.equal(r.data.sales.length, 2);

        // Closing it keeps both receipts in the shift's figure.
        r = await call('/shifts/close', { shiftId: shift.id, closingCash: 300, notes: 'closed after midnight' });
        assert.equal(r.status, 200, JSON.stringify(r.data));
        assert.equal(r.data.shift.totals.totalSales, 200, 'the close keeps the receipt rung after midnight');
        assert.equal(r.data.shift.expectedCash, 300);
        assert.equal(r.data.summary.totals.salesCount, 2);
        assert.equal(r.data.summary.window.open, false);
        assert.ok(r.data.summary.window.closedAt, 'the window ends at the real close time');
        assert.equal(r.data.summary.byDay.reduce((s, d) => s + d.total, 0), 200);

        // The other shift stays empty: midnight did not move anything into it.
        r = await call('/shifts/' + nightShift.id + '/summary');
        assert.equal(r.data.totals.salesCount, 0);
        assert.equal(r.data.totals.totalSales, 0);

        // The day rows are a reading of the shift, and the day's own buckets are filled
        // on the very first receipt of the day (they used to be created empty).
        const days = await prisma.dailySummary.findMany({ where: { tenantId: tenant.id }, orderBy: { date: 'asc' } });
        assert.deepEqual(days.map(d => d.date), ['2026-12-22', '2026-12-23']);
        assert.equal(days[0].cashTotal, 120);
        assert.equal(days[1].cashTotal, 80, 'the first receipt of the day fills the cash bucket');
        assert.equal(days.reduce((s, d) => s + d.totalRevenue, 0), 200);

        console.log('PASS shift window: a receipt rung after midnight stays in the shift it was opened for, the close and the shift report carry both, the next shift stays empty, and the day rows add back up to the shift.');
    } finally {
        if (server) server.close();
        await socket.stop().catch(() => {});
        await prisma.$disconnect().catch(() => {});
    }
})().catch(e => { console.error(e); process.exitCode = 1; });
