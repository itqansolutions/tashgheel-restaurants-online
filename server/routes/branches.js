const express = require('express');
const router = express.Router();
const prisma = require('../prisma');
const auth = require('../middleware/auth');

// Apply Auth Middleware to ALL routes in this file
router.use(auth);

// Never send stored delivery-app keys to the browser.
function publicBranch(b) {
    if (!b || !b.settings || !b.settings.aggregators) return b;
    const aggregators = {};
    for (const [k, v] of Object.entries(b.settings.aggregators)) {
        const { encryptedCredentials, ...rest } = v || {};
        aggregators[k] = { ...rest, hasCredentials: !!encryptedCredentials };
    }
    return { ...b, settings: { ...b.settings, aggregators } };
}

// @route   GET /api/branches
router.get('/', async (req, res) => {
    try {
        // Pickers get active branches only. Branch management asks for includeInactive so history stays reachable.
        const includeInactive = req.query.includeInactive === '1' || req.query.includeInactive === 'true';
        const branches = await prisma.branch.findMany({
            where: { tenantId: req.tenantId, ...(includeInactive ? {} : { isActive: true }) },
            orderBy: { createdAt: 'desc' }
        });
        res.json(branches.map(publicBranch));
    } catch (err) {
        console.error(err.message);
        res.status(500).json({ msg: 'Server Error' });
    }
});

// @route   POST /api/branches
router.post('/', async (req, res) => {
    try {
        const { name, code, phone, address, settings } = req.body;

        const existingBranch = await prisma.branch.findFirst({
            where: { tenantId: req.tenantId, code }
        });
        if (existingBranch) {
            return res.status(400).json({ msg: 'Branch code already exists' });
        }

        const branch = await prisma.branch.create({
            data: {
                tenantId: req.tenantId,
                name,
                code,
                phone,
                address,
                settings: settings || {}
            }
        });

        // A new branch must be sellable on day one: copy every ingredient balance from the main branch.
        let seededIngredients = 0;
        try {
            const source = await prisma.branch.findFirst({
                where: { tenantId: req.tenantId, id: { not: branch.id } },
                orderBy: [{ code: 'asc' }, { createdAt: 'asc' }]
            });
            const mainBranch = await prisma.branch.findFirst({ where: { tenantId: req.tenantId, code: 'MAIN', id: { not: branch.id } } })
                || source;
            if (mainBranch) {
                const doc = await prisma.data.findUnique({ where: { key_tenantId: { key: 'ingredients', tenantId: req.tenantId } } });
                if (doc && doc.value) {
                    const ingredients = typeof doc.value === 'string' ? JSON.parse(doc.value) : doc.value;
                    if (Array.isArray(ingredients)) {
                        for (const ingredient of ingredients) {
                            const sourceQty = ingredient?.stockByBranch?.[mainBranch.id];
                            if (sourceQty === undefined || sourceQty === null || !Number.isFinite(Number(sourceQty))) continue;
                            ingredient.stockByBranch = ingredient.stockByBranch || {};
                            ingredient.stockByBranch[branch.id] = Number(sourceQty);
                            seededIngredients++;
                        }
                        if (seededIngredients) {
                            await prisma.data.update({
                                where: { key_tenantId: { key: 'ingredients', tenantId: req.tenantId } },
                                data: { value: JSON.stringify(ingredients), updatedAt: new Date() }
                            });
                        }
                    }
                }
            }
        } catch (e) {
            console.error('Ingredient seeding for new branch failed:', e.message);
        }

        res.json({ ...publicBranch(branch), seededIngredients });
    } catch (err) {
        console.error(err.message);
        res.status(500).json({ msg: 'Server Error' });
    }
});

// @route   PATCH /api/branches/:id
// Rename a branch. Name only: the rest of the branch (settings, codes) is edited
// elsewhere, and the staff UI has no rename screen yet - this is the API path.
router.patch('/:id', async (req, res) => {
    try {
        const name = typeof req.body.name === 'string' ? req.body.name.trim() : '';
        if (!name) return res.status(400).json({ msg: 'Branch name is required' });
        if (name.length > 80) return res.status(400).json({ msg: 'Branch name is too long' });

        const branch = await prisma.branch.findUnique({ where: { id: req.params.id } });
        if (!branch || branch.tenantId !== req.tenantId) return res.status(404).json({ msg: 'Branch not found' });

        const updated = await prisma.branch.update({ where: { id: branch.id }, data: { name } });
        res.json(publicBranch(updated));
    } catch (err) {
        console.error(err.message);
        res.status(500).json({ msg: 'Server Error' });
    }
});

// @route   DELETE /api/branches/:id
// A branch that has ever recorded a sale is financial history: deactivate it, never delete it.
router.delete('/:id', async (req, res) => {
    try {
        const branch = await prisma.branch.findUnique({
            where: { id: req.params.id }
        });

        if (!branch || branch.tenantId !== req.tenantId) {
            return res.status(404).json({ msg: 'Branch not found' });
        }

        if (branch.isActive === false) {
            return res.json({ msg: 'Branch is already inactive', deactivated: true, branch: publicBranch(branch) });
        }

        const activeBranches = await prisma.branch.count({
            where: { tenantId: req.tenantId, isActive: true }
        });
        if (activeBranches <= 1) {
            return res.status(409).json({
                msg: 'At least one active branch is required. Create another branch before deactivating this one.'
            });
        }

        const updated = await prisma.branch.update({
            where: { id: branch.id },
            data: { isActive: false }
        });

        res.json({ msg: 'Branch deactivated. Its sales and history are kept.', deactivated: true, branch: publicBranch(updated) });
    } catch (err) {
        console.error(err.message);
        res.status(500).json({ msg: 'Server Error' });
    }
});

module.exports = router;

