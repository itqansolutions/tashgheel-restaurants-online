const express = require('express');
const router = express.Router();
const {readCatalog}=require('../utils/catalog');
const {customerOrderItems}=require('../utils/customer-order-items');
const prisma = require('../prisma');
const storage = require('../utils/storage');
const { resolveStoreTax, resolveStoreTaxForStore, normalizeOrderType } = require('../utils/store-tax');
const { isAddonCategory } = require('../utils/addon-category');
const { nextOrderNo } = require('../utils/orderNumbers');
const rateLimit = require('express-rate-limit');

// Rate Limiting
const publicLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 100,
    message: { error: 'Too many requests, please try again later.' }
});

router.use(publicLimiter);

// Resolve the store/tenant a public request belongs to.
// Accepts the x-tenant-id header, or the store link's own `oid` parameter
// (and `tenantId` as an alias), so a store link works even when a proxy,
// an in-app browser or a cached page drops the custom header.
function resolveTenant(req) {
    const raw = req.headers['x-tenant-id'] || req.query.tenantId || req.query.oid;
    const tenantId = typeof raw === 'string' ? raw.trim() : '';
    if (!tenantId || tenantId === 'null' || tenantId === 'undefined' || tenantId === 'global') return null;
    return tenantId;
}

// GET /api/public/branches
router.get('/branches', async (req, res) => {
    try {
        const tenantId = resolveTenant(req);
        if (!tenantId) return res.status(400).json({ error: 'Store ID (Tenant) is required' });

        const branches = await prisma.branch.findMany({
            where: { tenantId, isActive: true },
            select: {
                id: true,
                tenantId: true,
                name: true,
                code: true,
                phone: true,
                address: true,
                settings: true,
                isActive: true
            }
        });

        // Public endpoint: never expose delivery-app keys or settings stored on the branch.
        const taxes = await prisma.tax.findMany({ where: { tenantId, enabled: true } });
        res.json(branches.map(b => {
            const { aggregators, ...safe } = (b.settings || {});
            // The tax the store charges comes from the tenant's Taxes & VAT records
            // (the same ones the POS uses); the branch rate is only a fallback.
            return { ...b, settings: safe, tax: resolveStoreTaxForStore(taxes, b) };
        }));
    } catch (err) {
        res.status(500).json({ error: 'Failed to fetch branches' });
    }
});

// GET /api/public/delivery-zones
router.get('/delivery-zones', async (req, res) => {
    try {
        const tenantId = resolveTenant(req);
        if (!tenantId) return res.status(400).json({ error: 'Store ID (Tenant) is required' });

        const { branchId } = req.query;
        // Zones are always scoped to the store's tenant. A zone without a branch is a
        // store-wide area (that is what the staff Areas screen creates), so it applies
        // to every branch of this tenant and must not be filtered out.
        const filter = { tenantId, isActive: true };
        if (branchId) filter.OR = [{ branchId }, { branchId: null }];

        const zones = await prisma.deliveryZone.findMany({
            where: filter,
            select: { id: true, name: true, fee: true, branchId: true, coordinates: true }
        });
        res.json(zones);
    } catch (err) {
        res.status(500).json({ error: 'Failed to fetch delivery zones' });
    }
});

// GET /api/public/menu/:branchId
router.get('/menu/:branchId', async (req, res) => {
    try {
        const { branchId } = req.params;

        const branch = await prisma.branch.findFirst({ 
            where: { id: branchId, isActive: true } 
        });
        if (!branch) return res.status(404).json({ error: 'Branch not found or inactive' });

        const tenantId = branch.tenantId;

        // Fetch Categories
        let categoriesRaw = await storage.readData('categories', tenantId);
        let categories = [];
        try { categories = JSON.parse(categoriesRaw || '[]'); } catch (e) { }
        categories = categories.filter(c => c && c.isActive !== false).sort((a, b) => (a.order || 0) - (b.order || 0)).map(c => typeof c==='string' ? {name:c} : {id:c.id,name:c.name,order:c.order,isActive:c.isActive});

        // Fetch Products
        let productsRaw = await storage.readData('spare_parts', tenantId);
        if (!productsRaw || productsRaw === '[]') {
            productsRaw = await storage.readData('products', tenantId);
        }
        let products = [];
        try { products = JSON.parse(productsRaw || '[]'); } catch (e) { }

        const ingredientsRaw=await storage.readData('ingredients',tenantId);
        const ingredients=typeof ingredientsRaw==='string'?JSON.parse(ingredientsRaw||'[]'):(ingredientsRaw||[]);
        products=require('../utils/recipe-availability').withRecipeAvailability(products,Array.isArray(ingredients)?ingredients:[]);

        // Build a map of all products so we can resolve add-on details
        const productMap = new Map(products.map(p => [String(p.id), p]));
        // Items a "allow all add-ons" product may be combined with. Detection is
        // locale-independent, so an Arabic add-ons category works too.
        const addonPool = products.filter(p => p && p.isActive !== false && p.recipeAvailable !== false && isAddonCategory(p.category));

        products = products.filter(p => p.isActive !== false && p.recipeAvailable!==false)
            .map(p => ({
                id: p.id,
                name: p.name,
                nameAr: p.nameAr,
                description: p.description,
                price: p.price,
                category: p.category,
                image: p.image,
                taxRate: p.taxRate,
                hasSizes: !!p.hasSizes,
                sizes: Array.isArray(p.sizes) ? p.sizes.filter(size=>size.isActive!==false && !(p.recipeUnavailableSizes||[]).includes(String(size.id))).map(size=>({id:size.id,name:size.name,price:size.price,isActive:size.isActive})) : [],
                isService: !!p.isService,
                allowAllAddons: !!p.allowAllAddons,
                allowedAddons: p.allowAllAddons
                    ? addonPool.filter(addon => String(addon.id) !== String(p.id)).map(addon => ({ id: String(addon.id), name: addon.name, price: addon.price || 0 }))
                    : (Array.isArray(p.allowedAddons)
                        ? p.allowedAddons.map(addonId => {
                            const addon = productMap.get(String(addonId));
                            return addon && addon.isActive!==false && addon.recipeAvailable!==false ? { id: String(addonId), name: addon.name, price: addon.price || 0 } : null;
                        }).filter(Boolean)
                        : [])
            }));

        // The store lists the categories its products actually carry. The staff app
        // seeds English defaults (Meals, Drinks, Desserts...) into the tenant's
        // category list, and those unused names used to show up as extra chips next
        // to the tenant's own (often Arabic) categories. Stored order is kept for
        // the names that are in use; unused names are dropped.
        const storedOrder = new Map(categories.map((c, i) => [c.name, i]));
        const usedCategoryNames = [];
        products.forEach(p => {
            const name = (p.category || '').toString().trim();
            if (name && !usedCategoryNames.includes(name)) usedCategoryNames.push(name);
        });
        let storeCategories = usedCategoryNames
            .map((name, index) => ({ name, index, rank: storedOrder.has(name) ? storedOrder.get(name) : Number.MAX_SAFE_INTEGER }))
            .sort((a, b) => (a.rank - b.rank) || (a.index - b.index))
            .map(({ name }) => {
                const stored = categories.find(c => c.name === name) || {};
                return { id: stored.id || name, name, order: stored.order };
            });
        if (storeCategories.length === 0) storeCategories = categories.map(c => ({ id: c.id || c.name, name: c.name, order: c.order }));

        res.json({ categories: storeCategories, products });
    } catch (err) {
        res.status(500).json({ error: 'Failed to fetch menu' });
    }
});

// POST /api/public/order
router.post('/order', async (req, res) => {
    try {
        const { cart, customer, orderType, branchId, deliveryZoneId } = req.body;

        if (!cart || !Array.isArray(cart) || cart.length === 0) return res.status(400).json({ error: 'Cart is empty' });
        if (!customer || !customer.name || !customer.mobile) return res.status(400).json({ error: 'Customer details required' });
        if (!branchId) return res.status(400).json({ error: 'Branch is required' });

        const branch = await prisma.branch.findUnique({ where: { id: branchId } });
        if (!branch) return res.status(404).json({ error: 'Branch not found' });

        const tenantId = branch.tenantId;

        const products=await readCatalog(prisma,tenantId);
        let selected;
        try {selected=await customerOrderItems(prisma,tenantId,cart,products);} catch(error) {
            return res.status(error.status===409?409:400).json({error:error.message});
        }
        let subtotal=0;
        const validItems=selected.map(item=>{
            const product=products.find(p=>String(p.id)===String(item.id));
            const size=product.hasSizes?(product.sizes||[]).find(s=>String(s.id)===String(item.sizeId)||(item.sizeName&&s.name===item.sizeName)):null;
            let price=Number(size?.price ?? product.price ?? 0);
            for(const addon of item.addons||[]) {const p=products.find(p=>String(p.id)===String(addon.id));price+=Number(p.price||0)*Number(addon.qty??1);}
            if(!Number.isFinite(price)||price<0) throw new Error('Invalid catalog price');
            subtotal+=price*Number(item.qty);
            return {id:require('crypto').randomUUID(),productId:String(product.id),productCode:product.partNumber||product.code,name:product.name,qty:Number(item.qty),price,cost:item.cost,note:item.note||''};
        });
        // Same resolver the store page shows in the cart and at checkout, so the
        // total the customer saw is the total that is charged.
        const taxes = await prisma.tax.findMany({ where: { tenantId, enabled: true } });
        const storeOrderType = normalizeOrderType(orderType);
        const tax = resolveStoreTax(taxes, branch, storeOrderType);
        const taxAmount = Math.round(subtotal * (tax.rate / 100) * 100) / 100;

        let deliveryFee = 0;
        if (orderType === 'delivery') {
            // A zone either belongs to this branch or is store-wide (branchId null).
            const zoneScope = { tenantId, OR: [{ branchId }, { branchId: null }] };
            if (deliveryZoneId) {
                const zone = await prisma.deliveryZone.findFirst({ where: { id: deliveryZoneId, ...zoneScope } });
                if (zone) deliveryFee = zone.fee;
            } else if (customer.address && customer.address.area) {
                const zone = await prisma.deliveryZone.findFirst({
                    where: { name: customer.address.area, ...zoneScope }
                });
                if (zone) deliveryFee = zone.fee;
            }
        }

        const finalTotal = subtotal + taxAmount + deliveryFee;
        const orderId = `ORD-${Date.now()}-${Math.floor(Math.random() * 1000)}`;

        /* The invoice number comes from the same per-shift sequence an in-store sale
         * takes its number from. It used to be the last six characters of the order id,
         * which is not a number, belongs to no shift and cannot be found in a shift's
         * list. A store order can arrive while no shift is open, so it falls back to the
         * no-shift counter: the number is still issued by the sequence, never invented. */
        const sale = await prisma.$transaction(async (tx) => {
            await tx.$queryRaw`SELECT id FROM "Tenant" WHERE id = ${tenantId} FOR UPDATE`;
            const openShift = await tx.shift.findFirst({ where: { tenantId, branchId, status: 'open' } });
            const receiptNo = await nextOrderNo(tx, tenantId, openShift ? openShift.id : null);
            return tx.sale.create({
            data: {
                id: orderId,
                receiptNo,
                tenantId: tenantId,
                branchId: branchId,
                subtotal: subtotal,
                tax: taxAmount,
                deliveryFee: deliveryFee,
                total: finalTotal,
                // POS order types use take_away; the store link sends "takeaway".
                orderType: storeOrderType,
                source: 'online_store',
                // A store order rung while a shift is open belongs to that shift, so it is
                // part of the shift's report and not a receipt that belongs to no one.
                shiftId: openShift ? openShift.id : null,
                status: 'pending',
                kitchenStatus: 'pending',
                method: 'cash',
                date: new Date(),
                customer: {
                    name: customer.name,
                    mobile: customer.mobile,
                    _stockSelections: selected.map((i,index)=>({saleItemId:validItems[index].id,productId:String(i.id),sizeId:i.sizeId,sizeName:i.sizeName,addons:(i.addons||[]).map(a=>({id:String(a.id),qty:Number(a.qty??1)}))})),
                    address: customer.address ? `${customer.address.area || ''} ${customer.address.street || ''} ${customer.address.building || ''}` : ''
                },
                items: {
                    create: validItems
                }
            }
            });
        });

        res.json({
            success: true,
            orderId: sale.id,
            subtotal: subtotal,
            tax: taxAmount,
            taxRate: tax.rate,
            taxName: tax.name,
            deliveryFee: deliveryFee,
            total: finalTotal,
            message: 'Order placed successfully'
        });

    } catch (err) {
        res.status(err.status===409?409:500).json({ error: 'Failed to place order: ' + err.message });
    }
});

// GET /api/public/orders
router.get('/orders', async (req, res) => {
    try {
        const { mobile, tenantId } = req.query;
        if (!mobile || !tenantId) return res.status(400).json({ error: 'Mobile and Tenant ID required' });

        const orders = await prisma.sale.findMany({
            where: {
                tenantId: tenantId,
                customer: {
                    path: ['mobile'],
                    equals: mobile
                }
            },
            include: { items: true },
            orderBy: { date: 'desc' },
            take: 20
        });

        res.json(orders);
    } catch (err) {
        res.status(500).json({ error: 'Failed to fetch orders' });
    }
});

module.exports = router;

module.exports = router;
