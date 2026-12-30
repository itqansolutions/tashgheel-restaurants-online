const express = require('express');
const router = express.Router();
const prisma = require('../prisma');

// GET /api/expenses
router.get('/', async (req, res) => {
    try {
        const { tenantId } = req;
        const { from, to, category, branchId: queryBranchId } = req.query;

        const filter = {
            tenantId,
            method: { not: 'credit' } // Unpaid credit purchases are vendor liabilities, not paid expenses
        };
        
        // Use queryBranchId if 'all' isn't requested, or fallback to session branchId
        if (queryBranchId && queryBranchId !== 'all') {
            filter.branchId = queryBranchId;
        } else if (req.branchId && req.branchId !== 'all' && queryBranchId !== 'all') {
            // Include session branch or default branch
            filter.OR = [
                { branchId: req.branchId },
                { branchId: 'default' }
            ];
        }

        if (from || to) {
            filter.date = {};
            if (from) filter.date.gte = String(from);
            if (to) filter.date.lte = String(to);
        }

        if (category) filter.category = category;

        const expenses = await prisma.expense.findMany({
            where: filter,
            orderBy: { date: 'desc' }
        });

        /* An expense is money that left a drawer, so the row has to say which shift's
         * drawer it left. Without it the day's list is read against whatever shift the
         * reader has in mind: an expense entered at 01:30 belongs to the shift that was
         * running then, not to the one that opens later the same morning. */
        const shiftIds = [...new Set(expenses.map(e => e.shiftId).filter(Boolean))];
        const shifts = shiftIds.length
            ? await prisma.shift.findMany({
                where: { tenantId, id: { in: shiftIds } },
                select: { id: true, openedAt: true, closedAt: true, cashier: { select: { username: true, fullName: true } } }
            })
            : [];
        const shiftById = Object.fromEntries(shifts.map(s => [s.id, s]));
        res.json(expenses.map(e => ({
            ...e,
            shift: e.shiftId && shiftById[e.shiftId] ? {
                id: e.shiftId,
                openedAt: shiftById[e.shiftId].openedAt,
                closedAt: shiftById[e.shiftId].closedAt,
                cashier: shiftById[e.shiftId].cashier
                    ? (shiftById[e.shiftId].cashier.fullName || shiftById[e.shiftId].cashier.username)
                    : null
            } : null
        })));
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// POST /api/expenses
router.post('/', async (req, res) => {
    try {
        const { description, amount, date, seller, method, notes, category, type } = req.body;
        const { branchId, tenantId, username } = req; // auth middleware sets req.username

        if (!description || !amount || !date) {
            return res.status(400).json({ error: 'Missing required fields' });
        }

        let targetBranchId = branchId;
        if (!targetBranchId || targetBranchId === 'default') {
            const fallbackBranch = await prisma.branch.findFirst({
                where: { tenantId },
                select: { id: true }
            });
            targetBranchId = fallbackBranch?.id || 'default';
        }

        // The expense left a drawer, so it belongs to the shift that drawer belongs to.
        // First the user's own open shift (or one they joined); failing that, the shift
        // that is open in this branch - the owner or a manager entering an expense from
        // the Expenses screen has no shift of their own, and before this the row was
        // saved with no shift and never reached the close.
        let activeShift = await prisma.shift.findFirst({
            where: {
                tenantId,
                branchId: targetBranchId,
                status: 'open',
                OR: [
                    { cashierId: req.userId },
                    { cashiers: { path: [], array_contains: req.userId } }
                ]
            },
            orderBy: { openedAt: 'desc' }
        });
        if (!activeShift) {
            activeShift = await prisma.shift.findFirst({
                where: { tenantId, branchId: targetBranchId, status: 'open' },
                orderBy: { openedAt: 'desc' }
            });
        }

        const expense = await prisma.expense.create({
            data: {
                description,
                amount: parseFloat(amount),
                date: String(date),
                seller: seller || null,
                method: method || 'cash',
                notes: notes || null,
                category: category || 'General',
                type: type || 'expense',
                tenantId,
                branchId: targetBranchId,
                shiftId: activeShift ? activeShift.id : null,
                createdBy: username || 'system'
            }
        });

        res.status(201).json(expense);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// DELETE /api/expenses/:id
router.delete('/:id', async (req, res) => {
    try {
        const { id } = req.params;
        const { branchId, tenantId } = req;

        const expense = await prisma.expense.findUnique({ where: { id } });
        if (!expense || expense.tenantId !== tenantId || expense.branchId !== branchId) {
            return res.status(404).json({ error: 'Expense not found' });
        }

        await prisma.expense.delete({ where: { id } });
        res.json({ success: true, id });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

module.exports = router;
