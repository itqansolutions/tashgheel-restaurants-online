// Proves a second press of "send to kitchen" cannot send the same items twice,
// on every path that reaches the kitchen: dine-in/QR order lines, guest QR
// requests, and the ordinary POS kitchen draft. Also proves the kitchen board
// never shows one order as two tickets when its invoice is closed.
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { PGlite } = require('@electric-sql/pglite');
const { PGLiteSocketServer } = require('@electric-sql/pglite-socket');
const express = require('express');

(async () => {
    const db = await PGlite.create();
    const schema = execFileSync('./node_modules/.bin/prisma', ['migrate', 'diff', '--from-empty', '--to-schema-datamodel', 'prisma/schema.prisma', '--script'], { encoding: 'utf8' });
    await db.exec(schema);
    const socket = new PGLiteSocketServer({ db, port: 55461, host: '127.0.0.1' });
    await socket.start();
    process.env.DATABASE_URL = 'postgresql://postgres:postgres@127.0.0.1:55461/postgres?connection_limit=1';
    process.env.JWT_SECRET = 'local-fixture-only';
    const prisma = require('../server/prisma');
    let server;
    try {
        const tenant = await prisma.tenant.create({ data: { businessName: 'Send fixture', email: 'send@example.invalid', phone: '0', trialEndsAt: new Date('2030-01-01') } });
        const branch = await prisma.branch.create({ data: { tenantId: tenant.id, name: 'QA', code: 'qa' } });
        const user = await prisma.user.create({ data: { tenantId: tenant.id, username: 'qa', passwordHash: 'not-a-login', fullName: 'QA' } });
        const table = await prisma.table.create({ data: { tenantId: tenant.id, branchId: branch.id, name: 'T1', code: 'T1' } });
        const catalog = [{ id: 'meal', name: 'Meal', price: 100, cost: 10 }, { id: 'drink', name: 'Drink', price: 20, cost: 2 }, { id: 'dessert', name: 'Dessert', price: 30, cost: 3 }];
        await prisma.data.create({ data: { tenantId: tenant.id, key: 'spare_parts', value: JSON.stringify(catalog) } });
        for (const id of ['meal', 'drink', 'dessert']) await prisma.productStock.create({ data: { tenantId: tenant.id, branchId: branch.id, productId: id, qty: 100 } });
        const shift = await prisma.shift.create({ data: { tenantId: tenant.id, branchId: branch.id, cashierId: user.id, openingCash: 0 } });

        let role = 'staff';
        let customerTableId = null;
        const app = express();
        app.use(express.json());
        app.use((req, res, next) => { req.tenantId = tenant.id; req.branchId = branch.id; req.userId = user.id; req.user = { id: user.id, role: 'admin', username: 'QA' }; req.userRole = role; if (role === 'customer') req.tableId = customerTableId || (req.body && req.body.tableId) || table.id; next(); });
        app.use('/api/orders', require('../server/routes/orders'));
        app.use('/api/dine-in/kitchen', require('../server/routes/kitchen-orders'));
        app.use('/api/kitchen-drafts', require('../server/routes/kitchen-drafts'));
        app.use('/api', require('../server/routes/api'));
        server = app.listen(0, '127.0.0.1');
        await new Promise(r => server.once('listening', r));
        const root = 'http://127.0.0.1:' + server.address().port + '/api';
        const call = async (path, body, method = 'POST') => { const r = await fetch(root + path, { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) }); return { status: r.status, data: await r.json() }; };

        const lines = async orderId => (await prisma.orderItem.findMany({ where: { orderId }, orderBy: { id: 'asc' } }));
        const orderRow = async orderId => prisma.order.findUnique({ where: { id: orderId } });

        // ── 1. Dine-in order: two items, press send twice ───────────────
        let r = await call('/orders', { tableId: table.id, items: [{ id: 'meal', name: 'Meal', code: 'M1', qty: 2, price: 100 }, { id: 'drink', name: 'Drink', code: 'D1', qty: 1, price: 20 }] });
        assert.equal(r.status, 201, JSON.stringify(r));
        const orderId = r.data.order.id;
        assert.deepEqual((await lines(orderId)).map(i => i.kitchenStatus), ['pending', 'pending']);

        r = await call('/orders/' + orderId + '/send', {});
        assert.equal(r.status, 200, JSON.stringify(r));
        assert.equal(r.data.sentCount, 2);
        assert.equal(r.data.batchNo, 1);
        const afterFirst = await lines(orderId);
        assert.deepEqual(afterFirst.map(i => i.kitchenStatus), ['sent', 'sent']);
        assert.deepEqual(afterFirst.map(i => i.batchNo), [1, 1]);
        const orderAfterFirst = await orderRow(orderId);
        assert.equal(orderAfterFirst.currentBatch, 1);
        const counts = async () => ({ items: await prisma.orderItem.count({ where: { orderId } }), sales: await prisma.sale.count({ where: { tenantId: tenant.id } }), drafts: await prisma.data.count({ where: { tenantId: tenant.id, key: { startsWith: 'kitchen_draft_v1:' } } }) });
        const snapshot = await counts();
        console.log('PASS first press sends both items once (sentCount 2, batch 1, currentBatch 1).');

        r = await call('/orders/' + orderId + '/send', {});
        assert.equal(r.status, 200, JSON.stringify(r));
        assert.equal(r.data.nothingToSend, true);
        assert.equal(r.data.sentCount, 0);
        assert.equal(r.data.batchNo, 1);
        const afterSecond = await lines(orderId);
        assert.deepEqual(afterSecond.map(i => [i.kitchenStatus, i.batchNo, i.sentAt && i.sentAt.toISOString()]), afterFirst.map(i => [i.kitchenStatus, i.batchNo, i.sentAt && i.sentAt.toISOString()]));
        const orderAfterSecond = await orderRow(orderId);
        assert.equal(orderAfterSecond.currentBatch, 1);
        assert.equal(orderAfterSecond.version, orderAfterFirst.version);
        assert.deepEqual(await counts(), snapshot);
        console.log('PASS second press answers "nothing to send": no line re-sent, no new batch, no new rows, order version untouched.');

        let kitchen = await call('/dine-in/kitchen', undefined, 'GET');
        const shown = kitchen.data.find(o => o.orderId === orderId);
        assert.equal(shown.batches.length, 1);
        assert.equal(shown.batches[0].items.length, 2);
        console.log('PASS kitchen display shows 2 lines in 1 batch after both presses.');

        // ── 2. Two presses at the same instant (double click) ───────────
        const table3 = await prisma.table.create({ data: { tenantId: tenant.id, branchId: branch.id, name: 'T3', code: 'T3' } });
        r = await call('/orders', { tableId: table3.id, items: [{ id: 'meal', name: 'Meal', code: 'M1', qty: 1, price: 100 }, { id: 'drink', name: 'Drink', code: 'D1', qty: 1, price: 20 }] });
        const raceId = r.data.order.id;
        const both = await Promise.all([call('/orders/' + raceId + '/send', {}), call('/orders/' + raceId + '/send', {})]);
        const sent = both.filter(x => x.data && x.data.sentCount > 0);
        assert.equal(sent.length, 1, JSON.stringify(both));
        assert.equal(sent[0].data.sentCount, 2);
        const raced = await lines(raceId);
        assert.deepEqual(raced.map(i => [i.kitchenStatus, i.batchNo]), [['sent', 1], ['sent', 1]]);
        assert.equal((await orderRow(raceId)).currentBatch, 1);
        console.log('PASS two simultaneous presses: one batch, the other answers nothing to send, no duplicate lines.');

        // ── 3. A later item sends alone, as batch 2 ────────────────────
        r = await call('/orders/' + orderId + '/items', { version: (await orderRow(orderId)).version, items: [{ lineId: 'new-line-1', productId: 'dessert', name: 'Dessert', code: 'DS1', qty: 1, price: 30 }] }, 'PATCH');
        assert.equal(r.status, 200, JSON.stringify(r));
        r = await call('/orders/' + orderId + '/send', {});
        assert.equal(r.data.batchNo, 2);
        assert.equal(r.data.sentCount, 1);
        const mixed = await lines(orderId);
        assert.deepEqual(mixed.map(i => [i.productId, i.batchNo]).sort(), [['dessert', 2], ['drink', 1], ['meal', 1]]);
        r = await call('/orders/' + orderId + '/send', {});
        assert.equal(r.data.nothingToSend, true);
        console.log('PASS only the new line goes out on the next press (batch 2, sentCount 1); pressing again sends nothing.');

        // ── 4. Guest QR order: pressing twice only asks staff again ────
        const table2 = await prisma.table.create({ data: { tenantId: tenant.id, branchId: branch.id, name: 'T2', code: 'T2' } });
        role = 'customer';
        customerTableId = table2.id;
        const guestCounts = await counts();
        r = await call('/orders', { tableId: table2.id, items: [{ id: 'meal', name: 'Meal', code: 'M1', qty: 1, price: 100 }] });
        assert.equal(r.status, 201, JSON.stringify(r));
        const guestId = r.data.order.id;
        r = await call('/orders/' + guestId + '/send', {});
        assert.equal(r.status, 200);
        assert.equal(r.data.awaitingStaff, true);
        assert.equal(r.data.alreadyRequested, false);
        const guestVersion = (await orderRow(guestId)).version;
        r = await call('/orders/' + guestId + '/send', {});
        assert.equal(r.status, 200);
        assert.equal(r.data.awaitingStaff, true);
        assert.equal(r.data.alreadyRequested, true);
        assert.equal((await orderRow(guestId)).version, guestVersion);
        const guestLines = await lines(guestId);
        assert.deepEqual(guestLines.map(i => i.kitchenStatus), ['pending']);
        assert.equal(guestLines[0].modifiers.guestRequested, true);
        assert.deepEqual(await counts(), guestCounts);
        role = 'staff';
        console.log('PASS guest presses twice: nothing is sent, the line stays pending, the second press changes nothing.');

        // ── 5. Ordinary POS kitchen draft: same payload twice ─────────
        const draftPayload = { id: require('crypto').randomUUID(), orderType: 'take_away', items: [{ id: 'meal', name: 'Meal', qty: 2, price: 100 }], tax: 0, discount: 0 };
        const draftCounts = await counts();
        r = await call('/kitchen-drafts', draftPayload);
        assert.equal(r.status, 200, JSON.stringify(r));
        const firstDraft = r.data.draft;
        r = await call('/kitchen-drafts', draftPayload);
        assert.equal(r.status, 200, JSON.stringify(r));
        assert.equal(r.data.draft.id, firstDraft.id);
        assert.equal(r.data.draft.version, firstDraft.version);
        assert.deepEqual(await counts(), { ...draftCounts, drafts: draftCounts.drafts + 1 });
        console.log('PASS the same POS kitchen draft twice: one stored draft, unchanged, no extra rows.');

        // ── 6. The kitchen board keeps ONE ticket when the invoice closes ──
        const board = async () => {
            const sales = (await call('/kitchen/orders?drafts=1', undefined, 'GET')).data;
            const legacySales = (await call('/kitchen/orders', undefined, 'GET')).data;
            const openDrafts = (await call('/kitchen-drafts', undefined, 'GET')).data;
            const kitchenDrafts = (await call('/kitchen-drafts?kitchen=1', undefined, 'GET')).data;
            return {
                sales: sales.map(s => s.id),
                legacySales: legacySales.map(s => s.id),
                posDraftsDialog: openDrafts.map(d => d.id),
                board: [...sales.map(s => s.id), ...kitchenDrafts.filter(d => d.kitchenStatus !== 'ready').map(d => 'KOT-' + d.id)]
            };
        };
        let b = await board();
        assert.deepEqual(b.board, ['KOT-' + firstDraft.id]);
        assert.deepEqual(b.posDraftsDialog, [firstDraft.id]);

        r = await call('/kitchen-drafts/' + firstDraft.id + '/close', { method: 'cash', shiftId: shift.id });
        assert.equal(r.status, 200, JSON.stringify(r));
        const saleId = r.data.sale.id;
        assert.ok(saleId.startsWith('REC-KOT-'));
        b = await board();
        assert.deepEqual(b.sales, [], 'the closed draft sale must not re-enter the kitchen sale queue');
        assert.deepEqual(b.legacySales, [saleId], 'a caller that does not ask for the draft view keeps the older list');
        assert.deepEqual(b.board, ['KOT-' + firstDraft.id], 'the kitchen board must still show exactly one ticket');
        assert.deepEqual(b.posDraftsDialog, [], 'the POS open-drafts list must not offer a paid draft');
        console.log('PASS closing the invoice keeps exactly one kitchen ticket (no second card for the same order).');

        r = await call('/kitchen-drafts/' + firstDraft.id + '/status', { status: 'ready' });
        assert.equal(r.status, 200, JSON.stringify(r));
        b = await board();
        assert.deepEqual(b.board, []);
        console.log('PASS the kitchen can finish a paid draft, and the ticket then leaves the board.');

        // ── 7. Online order sale: preparing twice stays preparing ─────
        const sale = await prisma.sale.create({ data: { id: 'ONLINE-TEST-1', receiptNo: '9001', tenantId: tenant.id, branchId: branch.id, cashier: 'qa', shiftId: shift.id, total: 100, subtotal: 100, status: 'pending', source: 'online_store', kitchenStatus: 'pending', date: new Date(), items: { create: [{ productId: 'meal', name: 'Meal', qty: 1, price: 100, cost: 10 }] } } });
        r = await call('/kitchen/preparing/' + sale.id, {});
        assert.equal(r.status, 200, JSON.stringify(r));
        r = await call('/kitchen/preparing/' + sale.id, {});
        assert.equal(r.status, 200, JSON.stringify(r));
        assert.equal((await prisma.sale.findUnique({ where: { id: sale.id } })).kitchenStatus, 'preparing');
        assert.deepEqual((await board()).sales, [sale.id]);
        console.log('PASS online order preparing twice: one sale, still preparing, one card on the board.');
        console.log('ALL KITCHEN SEND CHECKS PASSED');
    } finally {
        if (server) await new Promise(r => server.close(r));
        await prisma.$disconnect();
        await socket.stop();
        await db.close();
    }
})().catch(e => { console.error('FAIL', e); process.exit(1); });
