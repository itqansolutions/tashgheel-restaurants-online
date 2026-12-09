const crypto=require('crypto');
const {readCatalog}=require('./catalog');
const {recipeLines}=require('./recipes');
async function deductIngredientsStock(tenantId,branchId,items,txClient,warnings) {
    const products=await readCatalog(txClient,tenantId);
    const doc=await txClient.data.findUnique({where:{key_tenantId:{key:'ingredients',tenantId}}});
    const ingredients=doc?(typeof doc.value==='string'?JSON.parse(doc.value):doc.value):[];
    if(!Array.isArray(ingredients))throw new Error('Invalid ingredients data');
    const required=new Map();
    for(const item of items) {
        const product=products.find(product=>String(product.id)===String(item.productId??item.id));
        if(!product)throw new Error('Product not found');
        for(const line of recipeLines(product,item,ingredients)) {
            const id=String(line.ingredient.id);const current=required.get(id)||{ingredient:line.ingredient,qty:0};current.qty+=line.qty;required.set(id,current);
        }
    }
    const movements=[];
    for(const {ingredient,qty} of required.values()) {
        const branchStock=ingredient.stockByBranch?.[branchId];
        if(branchStock===undefined||branchStock===null||!Number.isFinite(Number(branchStock))) {
            // The branch has no balance row for this ingredient. Close the sale, but tell the manager which
            // ingredients could not be deducted instead of refusing the whole invoice.
            if(Array.isArray(warnings))warnings.push({id:String(ingredient.id),name:ingredient.name,requiredQty:qty});
            continue;
        }
        const current=Number(branchStock);if(current+1e-9<qty){const error=new Error('Insufficient ingredient stock: '+ingredient.name);error.status=409;throw error;}
        ingredient.stockByBranch[branchId]=Math.max(0,current-qty);
        ingredient.stock=Object.values(ingredient.stockByBranch).reduce((sum,value)=>sum+Number(value||0),0);
        ingredient.lastUsedAt=new Date().toISOString();ingredient.updatedAt=new Date().toISOString();ingredient.stockRevision=crypto.randomUUID();
        movements.push({kind:'ingredient',id:String(ingredient.id),branchId,qty});
    }
    if(required.size)await txClient.data.update({where:{key_tenantId:{key:'ingredients',tenantId}},data:{value:JSON.stringify(ingredients),updatedAt:new Date()}});
    return movements;
}

/* Whether a sale line is counted at all.
 *
 * A product with no recipe is only stock-tracked if the shop actually counts it.
 * A balance of zero used to mean two different things - "counted, none left" and
 * "never counted" - so every uncounted item looked sold out and was refused. The
 * product carries the answer now: trackStock is set when a balance is entered, and
 * a balance above zero or a minimum above zero is proof of counting for the products
 * saved before the flag existed. No recipe and no balance is unlimited. */
function stockTracked(product, row) {
    if (!product) return false;
    if (product.trackStock === true) return true;
    if (product.trackStock === false) return false;
    if (!row) return false;
    if (Number(row.qty) > 0) return true;
    if (Number(row.minStock) > 0) return true;
    return false;
}

async function applyStock(tx,tenantId,branchId,items,warnings) {
            // Each component is deducted once, regardless of parent type.
            const catalog = await readCatalog(tx, tenantId);
            const movements = [];
            // A bundle is one sale line but many stock movements: expand it into its components.
            const components = items.flatMap(item => {
                const own = [item, ...(item.addons || []).map(addon => ({ id: addon.id, qty: item.qty * (addon.qty || 1) })), ...(item.options || []).map(option => ({ id: option.productId ?? option.id, qty: item.qty * (option.qty || 1) }))];
                return own.flatMap(entry => {
                    if (!Array.isArray(entry.bundleComponents) || !entry.bundleComponents.length) return [entry];
                    return entry.bundleComponents.map(component => ({ id: component.productId, productId: component.productId, qty: Number(entry.qty) * Number(component.qty), sizeId: component.sizeId, sizeName: component.sizeName }));
                });
            });
            for (const item of components) {
                const product = catalog.find(p => String(p.id) === String(item.id));
                const type = product.itemType || product.type || ((product.recipe || []).length ? 'recipe' : 'simple');
                if (type !== 'simple') continue;
                // Untracked items sell freely: no balance row, no deduction, no refusal.
                const balanceRow = await tx.productStock.findUnique({ where: { tenantId_branchId_productId: { tenantId, branchId, productId: String(item.id) } } });
                if (!stockTracked(product, balanceRow)) continue;
                const changed = await tx.productStock.updateMany({
                    where: { tenantId: tenantId, branchId: branchId, productId: String(item.id), qty: { gte: item.qty } },
                    data: { qty: { decrement: item.qty } }
                });
                if (changed.count !== 1) { const error = new Error('Insufficient stock for ' + product.name); error.status = 409; throw error; }
                const size = product.hasSizes ? (product.sizes || []).find(size => String(size.id) === String(item.sizeId) || (item.sizeName && size.name === item.sizeName)) : null;
                const unitCost = Number(size ? size.cost ?? 0 : product.cost ?? 0);
                if (!Number.isFinite(unitCost) || unitCost < 0) throw new Error('Invalid stock movement cost');
                movements.push({ kind: 'product', id: String(item.id), branchId: branchId, qty: item.qty, unitCost });
            }
            movements.push(...await deductIngredientsStock(tenantId, branchId, components, tx, warnings));

 return movements;
}
module.exports={applyStock,stockTracked};
