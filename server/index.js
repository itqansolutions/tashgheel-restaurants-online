require('dotenv').config();
const express = require('express');
const cors = require('cors');
const path = require('path');
const cookieParser = require('cookie-parser');
const apiRoutes = require('./routes/api');

const app = express();
app.set('trust proxy', 1);
const PORT = process.env.PORT || 8080;

// Middleware
app.use(cors({
    origin: true, // Allow all origins for now (or specific if needed)
    credentials: true, // Important for Cookies!
    allowedHeaders: ['Content-Type', 'Authorization', 'x-branch-id']
}));
// 🚀 Explicitly handle OPTIONS for all routes (Preflight Safeguard)
app.options('*', cors({
    origin: true,
    credentials: true,
    allowedHeaders: ['Content-Type', 'Authorization', 'x-branch-id']
}));

// 🔐 Aggregator Webhook: Raw body for HMAC signature verification (MUST be before JSON parser)
app.use('/api/aggregator/:provider/webhook', express.raw({ type: 'application/json' }));

app.use(express.json({ limit: '50mb' }));
// API answers must never be reused by a browser or proxy: lists have to show a just-saved record.
app.set('etag', false);
app.use('/api', (req, res, next) => { res.set('Cache-Control', 'no-store, max-age=0'); res.set('Pragma', 'no-cache'); next(); });
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());

// 🛡️ Extra Safety: Explicitly Allow Headers (Fixes Proxy/Preflight strippings)
app.use((req, res, next) => {
    res.header("Access-Control-Allow-Headers", "Content-Type, Authorization, x-branch-id");
    res.header("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");
    next();
});

// Connect to PostgreSQL (Prisma)
const prisma = require('./prisma');

console.log('🔍 Environment Check:');
console.log('- Active Railway Environment:', process.env.RAILWAY_ENVIRONMENT_NAME || 'Unknown');
console.log('- Keys present:', Object.keys(process.env).filter(k => !k.startsWith('npm_')).join(', '));
console.log('- DATABASE_URL present:', !!process.env.DATABASE_URL);

/* The close records what was counted per payment method, not only cash. Two nullable
 * columns carry that, and they are added here, once, before anything serves traffic.
 * Additive and idempotent: no default, no backfill, no existing row touched, and an
 * old shift keeps NULL, which reads as "not counted at this close". A failure is
 * logged and the app still starts - a schema step must never keep the tills down. */
async function ensureShiftCountedColumns() {
    try {
        await prisma.$executeRawUnsafe('ALTER TABLE "Shift" ADD COLUMN IF NOT EXISTS "closingCard" DOUBLE PRECISION');
        await prisma.$executeRawUnsafe('ALTER TABLE "Shift" ADD COLUMN IF NOT EXISTS "closingMobile" DOUBLE PRECISION');
        const rows = await prisma.$queryRawUnsafe(
            `SELECT column_name FROM information_schema.columns WHERE table_name = 'Shift' AND column_name IN ('closingCard','closingMobile') ORDER BY column_name`
        );
        const found = rows.map(r => r.column_name);
        if (found.length === 2) console.log('✅ Shift counted columns present:', found.join(', '));
        else console.error('⚠️ Shift counted columns missing after the schema step:', found.join(', ') || 'none');
    } catch (err) {
        console.error('⚠️ Shift counted columns step failed (app keeps running):', err.message);
    }
}

async function startServer() {
    try {
        await prisma.$connect();
        console.log('✅ PostgreSQL (Prisma) Connected');
        await ensureShiftCountedColumns();

        // Start background jobs
        if (process.env.ENABLE_ORDER_CLEANUP === 'true') require('./jobs/orderCleanup');

        // Auto-import customer backup for target tenant if pending
        if (process.env.ENABLE_DEMO_AUTO_IMPORT === 'true') require('./utils/tenantDataImporter').autoImportCustomerData().catch(e => console.warn('[AutoImport]', e.message));
    } catch (err) {
        console.error('❌ Database Connection Error:', err.message);
        // In production, you might want to retry or exit
    }
}

startServer();

const auth = require('./middleware/auth');
const branchScope = require('./middleware/branchScope');
const roleGuard = require('./middleware/roleGuard');

// API Routes
app.use('/api/auth', require('./routes/auth'));
app.use('/api/super-admin', require('./routes/super-admin'));
app.use('/api/taxes', auth, roleGuard, require('./routes/taxes')); // 🆕 Tax Management
app.use('/api/expenses', auth, roleGuard, branchScope, require('./routes/expenses')); // 🆕 Expenses Management
app.use('/api/parties', auth, roleGuard, branchScope, require('./routes/parties')); // 🆕 Vendors & Customers
app.use('/api/branches', auth, roleGuard, require('./routes/branches')); // 🆕 Branch Management
app.use('/api/delivery-zones', auth, roleGuard, require('./routes/delivery-zones')); // 🆕 Delivery Zones Management
app.use('/api/users', auth, roleGuard, require('./routes/users')); // 🆕 User Management

// 🌍 Public Store API (Rate Limited, No Auth Required for Read)
app.use('/api/public', require('./routes/public-api'));

// Aggregator Hub — webhook uses raw body for HMAC, other routes use auth+branchScope inside router
app.use('/api/aggregator', require('./aggregators/aggregatorRouter'));

// 🪑 Dine-In System
const qrAuth = require('./middleware/qrAuth');
// Note: qrAuth already validates the JWT (staff or customer QR) and sets req.tenantId + req.branchId
// directly from the token payload — branchScope is NOT used here because:
//   1. Customer QR tokens don't send x-branch-id header
//   2. req.user is undefined for customer tokens, which crashes branchScope
app.use('/api/tables/by-code', require('./routes/qr-public'));                    // Public QR session (rate limited, no staff login)
// Table management is a back-office job: it answers to the Tables permission on
// writes, while reading the floor plan stays open for any signed-in screen.
const pagePermission = require('./middleware/pagePermission');
app.use('/api/tables', auth, branchScope, pagePermission('tables.html', { methods: ['POST', 'PUT', 'PATCH', 'DELETE'] }), require('./routes/tables')); // Table management (staff only)
app.use('/api/orders', qrAuth, require('./routes/orders'));                        // Orders (staff + customer QR) — auth handled by qrAuth
// The kitchen display answers to the Kitchen permission: the screen and the status it
// sets are the kitchen's own, and nothing on the till calls either route.
app.use('/api/dine-in/kitchen', auth, branchScope, pagePermission('kitchen.html'), require('./routes/kitchen-orders')); // Kitchen display (staff only)

app.use('/api/kitchen-drafts', auth, branchScope, require('./routes/kitchen-drafts'));
app.use('/api/delivery', auth, roleGuard, branchScope, require('./routes/delivery-tickets')); // Delivery board (pre-bill to invoice close)
// 🖼️ Menu images: anyone signed in can view, back-office roles only can upload.
const media = require('./routes/media');
app.use('/api/media', media.serve);
app.use('/api/media', auth, roleGuard, media.upload);

app.use('/api', auth, roleGuard, branchScope, apiRoutes);

// Serve Static Files (Frontend)
// Serve from the parent directory (project root)
app.use(express.static(path.join(__dirname, '../')));

// Serve index.html for root explicitly
app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, '../index.html'));
});

// Fallback to index.html for SPA routing

app.get('*', (req, res, next) => {
    if (req.url.startsWith('/api')) return next();
    res.sendFile(path.join(__dirname, '../index.html'));
});

app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server started on port ${PORT} [v2]`);
});

module.exports = app;
