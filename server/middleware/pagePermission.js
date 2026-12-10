/**
 * Server-side page permission guard. Runs after auth.
 *
 * The menu already hid pages a user was not given, but the API answered every call
 * from any signed-in user: a cashier with no Tables permission could still open a
 * table and take a dine-in order. This refuses the writes that belong to a page the
 * account was not granted.
 *
 * Rolling it out without taking anything away:
 *  - Admin and owner keep everything, as the menu does.
 *  - A guest ordering from a table QR is not staff and is not affected.
 *  - An account that has never been saved since the Tables permission shipped keeps
 *    exactly the access it has today. Every save now writes a marker into
 *    allowedPages; only after that marker exists is the list enforced for that
 *    account. So this can ship in one release and no cashier loses dine-in.
 *  - If the list cannot be read the call is allowed through: a guard must never be
 *    the reason a shop cannot sell.
 *
 * The same rule lives in js/user-permissions.js (effectivePages / isDecided) and in
 * js/shared-nav.js for the menu; keep the three equal.
 */
const prisma = require('../prisma');
const UserPermissions = require('../../js/user-permissions');

const OPEN_ROLES = new Set(['admin', 'owner', 'super_admin']);

/**
 * @param {string} key          page key, e.g. 'tables.html'
 * @param {object} [opts]
 * @param {string[]} [opts.methods] limit to these methods; omit for every method
 */
module.exports = function pagePermission(key, opts) {
    const methods = (opts && opts.methods) ? opts.methods.map(m => String(m).toUpperCase()) : null;

    return async function (req, res, next) {
        try {
            if (methods && !methods.includes(String(req.method || 'GET').toUpperCase())) return next();
            if (req.userRole === 'customer') return next(); // the guest at the table, not staff
            const role = String((req.user && req.user.role) || '').toLowerCase();
            if (OPEN_ROLES.has(role)) return next();
            const userId = req.userId || (req.user && req.user.id);
            if (!userId) return next();

            const user = await prisma.user.findUnique({
                where: { id: userId },
                select: { allowedPages: true }
            });
            if (!user) return next();
            if (!UserPermissions.isDecided(user.allowedPages)) return next();

            const pages = UserPermissions.effectivePages(user.allowedPages);
            if (!pages.length || pages.includes(key)) return next();

            return res.status(403).json({
                error: 'Not authorized for this page',
                code: 'FORBIDDEN_PAGE',
                page: key
            });
        } catch (err) {
            console.error('[pagePermission] ' + key + ': ' + err.message);
            return next();
        }
    };
};
