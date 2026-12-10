/**
 * The server-side page guard, checked as a decision table.
 *
 * The guard is the only thing that stops a signed-in cashier from writing table
 * orders after the Tables permission is taken off them, and it is easy to get the
 * rollout wrong in either direction: too strict takes dine-in off every existing
 * cashier the day it ships, too loose refuses nothing. This runs the real middleware
 * with a stubbed user row and asserts both.
 */
const path = require('path');
const Module = require('module');

const repo = path.join(__dirname, '..');
const prismaPath = require.resolve(path.join(repo, 'server', 'prisma.js'));

let pass = 0, fail = 0;
function check(name, ok, detail) {
    if (ok) { pass++; console.log('PASS ' + name); }
    else { fail++; console.log('FAIL ' + name + (detail ? ' -> ' + detail : '')); }
}

/* The guard reads one user row. Point it at a fake table instead of a database. */
let userRow = null;
let readThrows = false;
const fakePrisma = {
    user: {
        findUnique: async () => {
            if (readThrows) throw new Error('db down');
            return userRow;
        }
    }
};
const origLoad = Module._load;
Module._load = function (request, parent, isMain) {
    const resolved = (() => { try { return Module._resolveFilename(request, parent, isMain); } catch (e) { return null; } })();
    if (resolved === prismaPath) return fakePrisma;
    return origLoad.apply(this, arguments);
};

const pagePermission = require(path.join(repo, 'server', 'middleware', 'pagePermission.js'));
Module._load = origLoad;

function run(mw, req) {
    return new Promise((resolve) => {
        const res = {
            statusCode: 200,
            body: null,
            status(code) { this.statusCode = code; return this; },
            json(body) { this.body = body; resolve({ status: this.statusCode, body }); }
        };
        mw(req, res, () => resolve({ status: 200, body: null, passed: true }));
    });
}

const tables = pagePermission('tables.html');
const tablesWrites = pagePermission('tables.html', { methods: ['POST', 'PUT', 'PATCH', 'DELETE'] });

const staff = (allowedPages, extra) => Object.assign({
    method: 'POST',
    userRole: 'staff',
    userId: 'u1',
    user: { id: 'u1', role: 'cashier' },
    tenantId: 't1'
}, extra || {}, { });

(async () => {
    // ---- an account never saved since the Tables permission shipped ----
    userRow = { allowedPages: ['pos.html', 'customers.html'] };
    check('an account saved before the permission keeps its dine-in',
        (await run(tables, staff(['pos.html', 'customers.html']))).passed === true);

    userRow = { allowedPages: null };
    check('an account with no list at all is not refused',
        (await run(tables, staff(null))).passed === true);

    // ---- an account saved since ----
    userRow = { allowedPages: ['pos.html', 'customers.html', 'tables-v1'] };
    check('a saved account without tables is refused the table order',
        (await run(tables, staff())).status === 403);
    const refusal = await run(tables, staff());
    check('the refusal names the page and the code',
        refusal.body && refusal.body.code === 'FORBIDDEN_PAGE' && refusal.body.page === 'tables.html',
        JSON.stringify(refusal.body));

    userRow = { allowedPages: ['pos.html', 'tables.html', 'tables-v1'] };
    check('a saved account with tables is let through',
        (await run(tables, staff())).passed === true);

    userRow = { allowedPages: ['pos.html', 'tables-v1'] };
    check('a saved account without tables keeps the till and delivery',
        (await run(pagePermission('pos.html'), staff())).passed === true);

    // ---- who the guard never touches ----
    userRow = { allowedPages: ['pos.html', 'tables-v1'] };
    check('an admin is never refused',
        (await run(tables, staff(null, { user: { id: 'u1', role: 'admin' } }))).passed === true);
    check('an owner is never refused',
        (await run(tables, staff(null, { user: { id: 'u1', role: 'owner' } }))).passed === true);
    check('the guest ordering from a table QR is never refused',
        (await run(tables, staff(null, { userRole: 'customer', user: undefined }))).passed === true);

    // ---- reads stay open where the guard is limited to writes ----
    userRow = { allowedPages: ['pos.html', 'tables-v1'] };
    check('reading the floor plan stays open',
        (await run(tablesWrites, staff(null, { method: 'GET' }))).passed === true);
    check('writing a table is refused',
        (await run(tablesWrites, staff(null, { method: 'POST' }))).status === 403);
    check('deleting a table is refused',
        (await run(tablesWrites, staff(null, { method: 'DELETE' }))).status === 403);

    // ---- settling an open order is not the guard's business ----
    const orders = require('fs').readFileSync(path.join(repo, 'server', 'routes', 'orders.js'), 'utf8');
    const closeLine = orders.split('\n').find(l => l.includes("router.post('/:id/close'"));
    const cancelLine = orders.split('\n').find(l => l.includes("router.post('/:id/cancel'"));
    check('close carries no page guard', closeLine && !closeLine.includes('requireTables'), closeLine);
    check('cancel carries no page guard', cancelLine && !cancelLine.includes('requireTables'), cancelLine);
    for (const line of ["router.post('/',requireTables", "router.patch('/:id/items',requireTables", "router.delete('/:id/items/:lineId',requireTables", "router.post('/:id/send',requireTables"]) {
        check('guarded: ' + line.split(',')[0], orders.includes(line));
    }

    // ---- the kitchen screen answers to its own permission ----
    const index = require('fs').readFileSync(path.join(repo, 'server', 'index.js'), 'utf8');
    const kitchenMount = index.split('\n').find(l => l.includes("'/api/dine-in/kitchen'"));
    check('the kitchen display is guarded', kitchenMount && kitchenMount.includes("pagePermission('kitchen.html')"), kitchenMount);
    const drafts = require('fs').readFileSync(path.join(repo, 'server', 'routes', 'kitchen-drafts.js'), 'utf8');
    check('moving a kitchen order to ready is guarded', /router\.post\('\/:id\/status',requireKitchen/.test(drafts));
    /* Void stays open: the till voids an open kitchen order from its held list, and a
     * cashier without the kitchen screen must still be able to clear it. */
    const voidLine = drafts.split('\n').find(l => l.includes("router.post('/:id/void'"));
    check('void stays open for the till', voidLine && !voidLine.includes('requireKitchen'), voidLine);
    const createLine = drafts.split('\n').find(l => l.includes("router.post('/',"));
    check('sending an order to the kitchen stays open', createLine && !createLine.includes('requireKitchen'), createLine);

    userRow = { allowedPages: ['pos.html', 'kitchen.html', 'tables-v1'] };
    check('a saved account with the kitchen screen is let through',
        (await run(pagePermission('kitchen.html'), staff())).passed === true);
    userRow = { allowedPages: ['pos.html', 'tables-v1'] };
    check('a saved account without it is refused',
        (await run(pagePermission('kitchen.html'), staff())).status === 403);

    // ---- a guard that cannot read must not stop a sale ----
    readThrows = true;
    const broken = await run(tables, staff());
    check('a database error lets the call through', broken.passed === true, JSON.stringify(broken));
    readThrows = false;

    userRow = null;
    check('an unknown user id lets the call through', (await run(tables, staff())).passed === true);

    console.log('\n' + pass + ' passed, ' + fail + ' failed');
    process.exit(fail ? 1 : 0);
})();
