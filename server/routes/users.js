const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const prisma = require('../prisma');
const auth = require('../middleware/auth'); // Ensure user is authenticated
/* The page list and the two save rules live in js/user-permissions.js, which the
 * Users screen loads as well: the sentence the admin reads before saving is the rule
 * this route enforces. The server still decides - the screen only describes it. */
const UserPermissions = require('../../js/user-permissions');

function accessRefusal(input) {
    const verdict = UserPermissions.validateSave(input);
    if (verdict.ok) return null;
    return verdict.errors[0];
}

// @route   GET /api/users
router.get('/', async (req, res) => {
    try {
        const users = await prisma.user.findMany({
            where: { tenantId: req.tenantId },
            include: {
                branches: { select: { id: true } }
            }
        });

        const safeUsers = users.map(u => ({
            id: u.id,
            username: u.username,
            fullName: u.fullName,
            role: u.role,
            active: u.active,
            lastLogin: u.lastLogin,
            branchIds: u.branches.map(b => b.id),
            defaultBranchId: u.defaultBranchId,
            allowedPages: u.allowedPages || []
        }));

        res.json(safeUsers);
    } catch (err) {
        console.error(err.message);
        res.status(500).json({ msg: 'Server Error' });
    }
});

// @route   POST /api/users
router.post('/', async (req, res) => {
    if (req.user.role !== 'admin' && req.user.role !== 'manager') {
        return res.status(403).json({ msg: 'Not authorized' });
    }

    const { username, password, fullName, branchIds, defaultBranchId, allowedPages } = req.body;
    const role = typeof req.body.role === 'string' ? req.body.role.trim() : req.body.role;

    if (!username || !password || !fullName || !role) {
        return res.status(400).json({ msg: 'Please enter all fields' });
    }

    /* The role box has an "Other..." free-text field, so a manager could type a role
     * that the permission check reads as admin and hand out full access. Only an admin
     * may create another admin. */
    if (/^(admin|owner)$/i.test(String(role)) && String(req.user.role).toLowerCase() !== 'admin') {
        return res.status(403).json({ msg: 'Only an admin can create an admin account' });
    }

    try {
        /* A staff account with no page to open, or an admin who demotes himself, is a
         * locked-out user. Refuse it with the reason instead of saving it quietly. */
        const refusal = accessRefusal({
            actorId: req.user.id,
            actorRole: req.user.role,
            targetId: null,
            role: role,
            pages: allowedPages
        });
        if (refusal) return res.status(400).json({ msg: refusal.ar, code: refusal.code, error: refusal.code });

        const existing = await prisma.user.findFirst({
            where: { tenantId: req.tenantId, username }
        });
        if (existing) {
            return res.status(400).json({ msg: 'Username already exists' });
        }

        const salt = await bcrypt.genSalt(10);
        const passwordHash = await bcrypt.hash(password, salt);

        // STRICTOR Isolation: Verify that ALL branchIds belong to this tenant
        if (branchIds && branchIds.length > 0) {
            const validBranches = await prisma.branch.findMany({
                where: { id: { in: branchIds }, tenantId: req.tenantId },
                select: { id: true }
            });
            if (validBranches.length !== branchIds.length) {
                return res.status(403).json({ msg: 'One or more invalid Branch IDs provided' });
            }
        }

        // A staff member with no branch could not open anything ("Access Denied to this Branch").
        // When the business has exactly one branch, give it to them automatically.
        let effBranchIds = branchIds || [];
        let effDefault = defaultBranchId || null;
        if (!effBranchIds.length && !effDefault) {
            const tenantBranches = await prisma.branch.findMany({ where: { tenantId: req.tenantId }, select: { id: true }, take: 2 });
            if (tenantBranches.length === 1) { effBranchIds = [tenantBranches[0].id]; effDefault = tenantBranches[0].id; }
        }

        const user = await prisma.user.create({
            data: {
                tenantId: req.tenantId,
                username,
                passwordHash,
                fullName,
                role,
                active: true,
                createdBy: req.user.id,
                defaultBranchId: effDefault,
                /* Every save from now on carries the marker, so a later save that
                 * leaves Tables unticked really takes it away. */
                allowedPages: allowedPages && allowedPages.length ? UserPermissions.storedPages(allowedPages) : (allowedPages || []),
                branches: effBranchIds.length ? {
                    connect: effBranchIds.map(id => ({ id }))
                } : undefined
            }
        });

        res.json({
            id: user.id,
            username: user.username,
            fullName: user.fullName,
            role: user.role,
            active: user.active
        });
    } catch (err) {
        console.error(err.message);
        res.status(500).json({ msg: 'Server Error' });
    }
});

// @route   PUT /api/users/:id
router.put('/:id', async (req, res) => {
    if (req.user.role !== 'admin' && req.user.role !== 'manager') {
        return res.status(403).json({ msg: 'Not authorized' });
    }

    const { username, password, fullName, branchIds, defaultBranchId, allowedPages } = req.body;
    const role = typeof req.body.role === 'string' ? req.body.role.trim() : req.body.role;

    if (role && /^(admin|owner)$/i.test(String(role)) && String(req.user.role).toLowerCase() !== 'admin') {
        return res.status(403).json({ msg: 'Only an admin can make an account an admin' });
    }

    try {
        const user = await prisma.user.findUnique({
            where: { id: req.params.id }
        });
        
        if (!user || user.tenantId !== req.tenantId) {
            return res.status(404).json({ msg: 'User not found' });
        }
        if (req.user.role !== 'admin' && String(user.role).toLowerCase() === 'admin') {
            return res.status(403).json({ msg: 'Only an admin can change an admin account' });
        }

        /* Checked against what the row will hold after this save, not only what the
         * request happened to send. */
        const refusal = accessRefusal({
            actorId: req.user.id,
            actorRole: req.user.role,
            targetId: req.params.id,
            role: role || user.role,
            pages: allowedPages !== undefined ? allowedPages : (user.allowedPages || [])
        });
        if (refusal) return res.status(400).json({ msg: refusal.ar, code: refusal.code, error: refusal.code });

        const updateData = {};
        if (username) updateData.username = username;
        if (fullName) updateData.fullName = fullName;
        if (role) updateData.role = role;
        if (defaultBranchId !== undefined) updateData.defaultBranchId = defaultBranchId;
        if (allowedPages) updateData.allowedPages = allowedPages.length ? UserPermissions.storedPages(allowedPages) : allowedPages;

        if (password) {
            const salt = await bcrypt.genSalt(10);
            updateData.passwordHash = await bcrypt.hash(password, salt);
        }

        if (branchIds) {
            // STRICTOR Isolation: Verify that ALL branchIds belong to this tenant
            const validBranches = await prisma.branch.findMany({
                where: { id: { in: branchIds }, tenantId: req.tenantId },
                select: { id: true }
            });
            if (validBranches.length !== branchIds.length) {
                return res.status(403).json({ msg: 'One or more invalid Branch IDs provided' });
            }

            updateData.branches = {
                set: branchIds.map(id => ({ id }))
            };
        }

        await prisma.user.update({
            where: { id: req.params.id },
            data: updateData
        });

        res.json({ msg: 'User updated successfully' });
    } catch (err) {
        console.error(err.message);
        res.status(500).json({ msg: 'Server Error' });
    }
});

// @route   DELETE /api/users/:id
router.delete('/:id', async (req, res) => {
    if (req.user.role !== 'admin') {
        return res.status(403).json({ msg: 'Not authorized' });
    }
    try {
        if (req.params.id === req.user.id) {
            return res.status(400).json({ msg: 'Cannot delete yourself' });
        }

        const user = await prisma.user.findUnique({
            where: { id: req.params.id }
        });
        
        if (!user || user.tenantId !== req.tenantId) {
            return res.status(404).json({ msg: 'User not found' });
        }

        await prisma.user.delete({
            where: { id: req.params.id }
        });
        
        res.json({ msg: 'User removed' });
    } catch (err) {
        console.error(err.message);
        res.status(500).json({ msg: 'Server Error' });
    }
});

module.exports = router;
