const express = require('express');
const router = express.Router();
const prisma = require('../prisma');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');

// Super Admin credentials and the console session secret come from the environment only.
// This repository is public, so nothing here may hold them and nothing may fall back to a default.
// If they are not set, the console refuses to serve instead of quietly opening a known login.
const SUPER_ADMIN_USER = process.env.SUPER_ADMIN_USER || '';
const SUPER_ADMIN_PASSWORD = process.env.SUPER_ADMIN_PASSWORD || '';
const SUPER_ADMIN_SECRET = process.env.SUPER_ADMIN_SECRET || '';

const LOGIN_CONFIGURED = Boolean(SUPER_ADMIN_USER && SUPER_ADMIN_PASSWORD);
const SECRET_CONFIGURED = Boolean(SUPER_ADMIN_SECRET);

if (!LOGIN_CONFIGURED || !SECRET_CONFIGURED) {
    console.warn('[super-admin] SUPER_ADMIN_USER / SUPER_ADMIN_PASSWORD / SUPER_ADMIN_SECRET is not fully set - the super admin console is disabled.');
}

// Compare without leaking how much of a guess was right.
const safeEqual = (given, expected) => {
    const a = Buffer.from(String(given), 'utf8');
    const b = Buffer.from(String(expected), 'utf8');
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
};

// Middleware to check super admin session
const checkSuperAdmin = (req, res, next) => {
    if (!SECRET_CONFIGURED) {
        return res.status(503).json({ msg: 'Super admin console is not configured' });
    }
    const secret = req.header('x-super-admin-secret');
    if (secret && safeEqual(secret, SUPER_ADMIN_SECRET)) {
        next();
    } else {
        res.status(401).json({ msg: 'Unauthorized' });
    }
};

// @route   POST /api/super-admin/login
router.post('/login', (req, res) => {
    if (!LOGIN_CONFIGURED || !SECRET_CONFIGURED) {
        return res.status(503).json({ msg: 'Super admin console is not configured' });
    }
    const { username, password } = req.body || {};
    if (typeof username === 'string' && typeof password === 'string'
        && safeEqual(username, SUPER_ADMIN_USER)
        && safeEqual(password, SUPER_ADMIN_PASSWORD)) {
        return res.json({ secret: SUPER_ADMIN_SECRET });
    }
    res.status(400).json({ msg: 'Invalid Credentials' });
});

// @route   POST /api/super-admin/tenants
router.post('/tenants', checkSuperAdmin, async (req, res) => {
    try {
        const { businessName, email, phone, plan, username, password } = req.body;

        const existingTenant = await prisma.tenant.findUnique({ where: { email } });
        if (existingTenant) {
            return res.status(400).json({ msg: 'Business email already exists' });
        }

        const trialDays = plan === 'monthly' ? 30 : (plan === 'yearly' ? 365 : 14);
        const trialEndsAt = new Date();
        trialEndsAt.setDate(trialEndsAt.getDate() + trialDays);

        const salt = await bcrypt.genSalt(10);
        const passwordHash = await bcrypt.hash(password, salt);

        const result = await prisma.$transaction(async (tx) => {
            const tenant = await tx.tenant.create({
                data: {
                    businessName,
                    email,
                    phone,
                    trialEndsAt,
                    status: 'active',
                    subscriptionPlan: plan || 'free_trial',
                    isSubscribed: plan !== 'free_trial',
                    subscriptionStartedAt: plan !== 'free_trial' ? new Date() : null,
                    settings: { taxRate: 15, taxName: 'VAT' }
                }
            });

            await tx.user.create({
                data: {
                    tenantId: tenant.id,
                    username,
                    passwordHash,
                    role: 'admin',
                    fullName: 'Admin',
                    active: true
                }
            });

            return tenant;
        });

        res.json(result);
    } catch (err) {
        res.status(500).json({ msg: 'Server Error: ' + err.message });
    }
});

// @route   GET /api/super-admin/tenants
router.get('/tenants', checkSuperAdmin, async (req, res) => {
    try {
        const tenants = await prisma.tenant.findMany({
            orderBy: { createdAt: 'desc' }
        });

        const enhancedTenants = await Promise.all(tenants.map(async (tenant) => {
            const stats = {
                usersCount: await prisma.user.count({ where: { tenantId: tenant.id } }),
                employeesCount: await prisma.user.count({
                    where: {
                        tenantId: tenant.id,
                        role: { in: ['cashier', 'manager', 'salesman', 'chef'] }
                    }
                })
            };

            const lastActiveUser = await prisma.user.findFirst({
                where: { tenantId: tenant.id },
                orderBy: { lastLogin: 'desc' },
                select: { lastLogin: true }
            });

            // Fetch the admin username for this tenant
            const adminUser = await prisma.user.findFirst({
                where: { tenantId: tenant.id, role: 'admin' },
                select: { username: true }
            });

            // Average Daily Sales Calculation
            // groupBy DateTime is not reliable in Postgres (each ms is unique), so use aggregate
            const salesAggregate = await prisma.sale.aggregate({
                where: { tenantId: tenant.id, status: 'finished' },
                _sum: { total: true },
                _count: { id: true }
            });
            const totalSalesRevenue = salesAggregate._sum.total || 0;
            const totalSalesDays = await prisma.sale.findMany({
                where: { tenantId: tenant.id, status: 'finished' },
                select: { date: true },
                distinct: ['date']
            }).then(rows => {
                // Count distinct calendar days
                const days = new Set(rows.map(r => new Date(r.date).toISOString().slice(0, 10)));
                return days.size || 1;
            });
            const avgDailySales = totalSalesRevenue / totalSalesDays;

            return {
                ...tenant,
                adminUsername: adminUser ? adminUser.username : 'N/A',
                lastActive: lastActiveUser ? lastActiveUser.lastLogin : null,
                usersCount: stats.usersCount,
                employeesCount: stats.employeesCount,
                avgDailySales
            };
        }));

        res.json(enhancedTenants);
    } catch (err) {
        res.status(500).json({ msg: 'Server Error: ' + err.message });
    }
});

// @route   PUT /api/super-admin/tenants/:id
router.put('/tenants/:id', checkSuperAdmin, async (req, res) => {
    try {
        const { businessName, email, phone, plan } = req.body;

        const tenant = await prisma.tenant.update({
            where: { id: req.params.id },
            data: {
                businessName,
                email,
                phone,
                subscriptionPlan: plan,
                isSubscribed: plan ? plan !== 'free_trial' : undefined
            }
        });

        res.json(tenant);
    } catch (err) {
        res.status(500).json({ msg: 'Server Error' });
    }
});

// @route   PUT /api/super-admin/tenants/:id/status
router.put('/tenants/:id/status', checkSuperAdmin, async (req, res) => {
    try {
        const { status } = req.body;
        const tenant = await prisma.tenant.update({
            where: { id: req.params.id },
            data: { status }
        });
        res.json(tenant);
    } catch (err) {
        res.status(500).json({ msg: 'Server Error' });
    }
});

// @route   PUT /api/super-admin/tenants/:id/subscription
router.put('/tenants/:id/subscription', checkSuperAdmin, async (req, res) => {
    try {
        const { months } = req.body;
        const tenant = await prisma.tenant.findUnique({ where: { id: req.params.id } });

        if (!tenant) return res.status(404).json({ msg: 'Tenant not found' });

        let currentEnd = tenant.subscriptionEndsAt ? new Date(tenant.subscriptionEndsAt) : new Date();
        const now = new Date();
        if (currentEnd < now) currentEnd = now;

        const newEnd = new Date(currentEnd);
        newEnd.setDate(newEnd.getDate() + (parseInt(months) * 30));

        const updated = await prisma.tenant.update({
            where: { id: req.params.id },
            data: {
                subscriptionEndsAt: newEnd,
                isSubscribed: true,
                status: 'active',
                subscriptionStartedAt: (!tenant.subscriptionStartedAt || tenant.subscriptionEndsAt < now) ? now : undefined
            }
        });

        res.json(updated);
    } catch (err) {
        res.status(500).json({ msg: 'Server Error' });
    }
});

// @route   DELETE /api/super-admin/tenants/:id
router.delete('/tenants/:id', checkSuperAdmin, async (req, res) => {
    try {
        const tenantId = req.params.id;

        // Atomic cascade deletion (using Prisma relations if defined with onDelete: Cascade, 
        // but here we do it manually to be safe or because some aren't cascaded)
        await prisma.$transaction([
            prisma.user.deleteMany({ where: { tenantId } }),
            prisma.table.deleteMany({ where: { tenantId } }),
            prisma.order.deleteMany({ where: { tenantId } }),
            prisma.sale.deleteMany({ where: { tenantId } }),
            prisma.productStock.deleteMany({ where: { tenantId } }),
            prisma.inventoryAdjustment.deleteMany({ where: { tenantId } }),
            prisma.expense.deleteMany({ where: { tenantId } }),
            prisma.dailySummary.deleteMany({ where: { tenantId } }),
            prisma.deliveryZone.deleteMany({ where: { tenantId } }),
            prisma.aggregatorOrder.deleteMany({ where: { tenantId } }),
            prisma.tenant.delete({ where: { id: tenantId } })
        ]);

        res.json({ msg: 'Tenant terminated successfully' });
    } catch (err) {
        res.status(500).json({ msg: 'Server Error: ' + err.message });
    }
});

// @route   PUT /api/super-admin/tenants/:id/password
router.put('/tenants/:id/password', checkSuperAdmin, async (req, res) => {
    try {
        const { newPassword } = req.body;
        if (!newPassword || newPassword.length < 6) {
            return res.status(400).json({ msg: 'Password must be at least 6 characters' });
        }

        const admin = await prisma.user.findFirst({
            where: { tenantId: req.params.id, role: 'admin' }
        });

        if (!admin) return res.status(404).json({ msg: 'Admin user not found for this tenant' });

        const salt = await bcrypt.genSalt(10);
        const passwordHash = await bcrypt.hash(newPassword, salt);

        await prisma.user.update({
            where: { id: admin.id },
            data: { passwordHash }
        });

        res.json({ msg: 'Password reset successfully' });
    } catch (err) {
        res.status(500).json({ msg: 'Server Error' });
    }
});

// @route   POST /api/super-admin/import-itqan-demo
router.post('/import-itqan-demo', checkSuperAdmin, async (req, res) => {
    try {
        const { importCustomerData, TARGET_TENANT_ID } = require('../utils/tenantDataImporter');
        const force = req.body?.force === true;
        const tenantId = req.body?.tenantId || TARGET_TENANT_ID;
        const result = await importCustomerData(tenantId, req.body?.data || null, force);
        res.json(result);
    } catch (err) {
        console.error('Import error:', err);
        res.status(500).json({ success: false, error: err.message });
    }
});

// @route   POST /api/super-admin/license/generate
// @desc    Mint a license key. The signing secret is server-side only.
router.post('/license/generate', checkSuperAdmin, async (req, res) => {
    try {
        const license = require('../utils/license');
        if (!license.isConfigured()) {
            return res.status(503).json({ msg: 'License signing is not configured (LICENSE_SECRET is not set)' });
        }
        const { mid, biz, type, days } = req.body || {};
        if (!mid || !biz) return res.status(400).json({ msg: 'mid and biz are required' });
        const licenseType = ['TRIAL', 'FULL_TIME', 'LIFETIME'].includes(type) ? type : 'LIFETIME';
        const key = license.generateKey({
            mid: String(mid).trim(),
            biz: String(biz).trim(),
            type: licenseType,
            days: Number(days) || 0
        });
        res.json({ key, type: licenseType });
    } catch (err) {
        res.status(500).json({ msg: err.message });
    }
});


/* Shift numbering, run deliberately and once, never at boot.
 *
 * One nullable integer per shift, unique inside its branch. The column is added here and
 * not in the start path, because a schema change at boot once took a product down for six
 * minutes. The backfill numbers a branch's shifts in the order they were opened, oldest
 * first, and writes nothing but the number itself. Running it twice is harmless: it only
 * touches rows where the number is still null, and it refuses to run at all once a branch
 * already carries numbers, so it cannot renumber a live till roll.
 */
router.post('/maintenance/shift-numbers', checkSuperAdmin, async (req, res) => {
    if (!req.body || req.body.confirm !== 'shift-numbers') {
        return res.status(400).json({ error: 'Send {"confirm":"shift-numbers"} to run this.' });
    }
    try {
        const before = await prisma.$queryRaw`SELECT COUNT(*)::int AS total, COUNT("shiftNumber")::int AS numbered FROM "Shift"`.catch(() => [{ total: -1, numbered: -1 }]);
        const alreadyNumbered = Number((before[0] || {}).numbered || 0);

        await prisma.$executeRawUnsafe('ALTER TABLE "Shift" ADD COLUMN IF NOT EXISTS "shiftNumber" INTEGER');
        await prisma.$executeRawUnsafe('CREATE UNIQUE INDEX IF NOT EXISTS "Shift_branchId_shiftNumber_key" ON "Shift"("branchId","shiftNumber")');

        if (alreadyNumbered > 0) {
            const rows = await prisma.$queryRawUnsafe(`SELECT "branchId", COUNT(*)::int AS total, COUNT("shiftNumber")::int AS numbered, MAX("shiftNumber")::int AS maxnum FROM "Shift" GROUP BY "branchId" ORDER BY "branchId"`);
            return res.json({ ran: false, reason: 'This database already carries shift numbers. Nothing was renumbered.', branches: rows });
        }

        const written = await prisma.$executeRawUnsafe(`
            WITH ordered AS (
                SELECT id, ROW_NUMBER() OVER (PARTITION BY "branchId" ORDER BY "openedAt" ASC, "createdAt" ASC, id ASC) AS rn
                FROM "Shift"
                WHERE "shiftNumber" IS NULL
            )
            UPDATE "Shift" s SET "shiftNumber" = o.rn FROM ordered o WHERE s.id = o.id
        `);
        const rows = await prisma.$queryRawUnsafe(`SELECT "branchId", COUNT(*)::int AS total, COUNT("shiftNumber")::int AS numbered, MAX("shiftNumber")::int AS maxnum FROM "Shift" GROUP BY "branchId" ORDER BY "branchId"`);
        res.json({ ran: true, rowsWritten: written, branches: rows });
    } catch (err) {
        console.error('[shift-numbers]', err);
        res.status(500).json({ error: err.message });
    }
});

router.get('/maintenance/shift-numbers', checkSuperAdmin, async (req, res) => {
    try {
        const rows = await prisma.$queryRawUnsafe(`
            SELECT s."branchId", b."name" AS branch_name, t."businessName" AS business_name,
                   COUNT(*)::int AS total,
                   COUNT(s."shiftNumber")::int AS numbered,
                   MAX(s."shiftNumber")::int AS maxnum,
                   (COUNT(*) - COUNT(DISTINCT s."shiftNumber"))::int AS duplicate_slots
            FROM "Shift" s
            LEFT JOIN "Branch" b ON b.id = s."branchId"
            LEFT JOIN "Tenant" t ON t.id = s."tenantId"
            GROUP BY s."branchId", b."name", t."businessName" ORDER BY t."businessName", b."name"`);
        res.json({ branches: rows });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

/* What the running server was actually generated from.
 *
 * The deployed Prisma client has silently lagged the schema twice: the shift number was
 * missing from the shift report, then from the shift log, and both were patched with raw
 * SQL. This answers the direct question about the code that is running - not the database:
 * does the generated client know this column exists, and when was it last built? */
router.get('/maintenance/client-schema', checkSuperAdmin, async (req, res) => {
    try {
        const fs = require('fs');
        const path = require('path');
        const { Prisma } = require('@prisma/client');
        const models = (Prisma.dmmf && Prisma.dmmf.datamodel && Prisma.dmmf.datamodel.models) || [];
        const shift = models.find(model => model.name === 'Shift');
        const fields = shift ? shift.fields.map(field => field.name) : [];
        const watched = ['shiftNumber', 'openedAt', 'closedAt', 'cashierId', 'status'];
        let clientBuiltAt = null;
        try {
            clientBuiltAt = fs.statSync(path.join(process.cwd(), 'node_modules', '.prisma', 'client', 'index.js')).mtime.toISOString();
        } catch (error) { clientBuiltAt = null; }
        res.json({
            models: models.length,
            shiftFieldCount: fields.length,
            watched: Object.fromEntries(watched.map(name => [name, fields.includes(name)])),
            clientBuiltAt,
            startedAt: new Date(Date.now() - process.uptime() * 1000).toISOString()
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

module.exports = router;

