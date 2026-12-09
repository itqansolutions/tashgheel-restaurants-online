const finite = (value, label) => {
    const n = Number(value);
    if (!Number.isFinite(n) || n < 0) throw new Error(`Invalid ${label}`);
    return n;
};
function parseArray(value) {
    if (value == null || value === '') return [];
    const parsed = typeof value === 'string' ? JSON.parse(value) : value;
    if (!Array.isArray(parsed)) throw new Error('Catalog data must be an array');
    return parsed;
}
const isBundle = product => !!product && (product.itemType === 'bundle' || product.type === 'bundle');
// A bundle is sold as one line at its own price; its components are what actually leave the kitchen and the stock.
function bundleLines(product, item, products) {
    const lines = Array.isArray(product.bundleItems) ? product.bundleItems : [];
    if (lines.length < 2) { const error = new Error('A bundle needs at least two items'); error.status = 409; throw error; }
    return lines.map(line => {
        const component = products.find(p => String(p.id) === String(line.productId));
        if (!component) { const error = new Error('Bundle item is not in the current catalog'); error.status = 409; throw error; }
        if (component.isActive === false) { const error = new Error('Bundle item is inactive: ' + component.name); error.status = 409; throw error; }
        if (isBundle(component)) { const error = new Error('A bundle cannot contain another bundle'); error.status = 409; throw error; }
        const qty = finite(line.qty ?? 1, 'bundle item quantity');
        if (qty <= 0) { const error = new Error('Bundle item quantity must be positive'); error.status = 409; throw error; }
        const size = component.hasSizes ? (component.sizes || []).find(s => String(s.id) === String(line.sizeId) || (line.sizeName && s.name === line.sizeName)) : null;
        if (component.hasSizes && !size) { const error = new Error('Choose a size for bundle item: ' + component.name); error.status = 409; throw error; }
        return { productId: String(component.id), name: component.name, qty, sizeId: size ? String(size.id) : null, sizeName: size ? size.name : '', unitCost: finite(size ? size.cost ?? 0 : component.cost ?? 0, 'product cost') };
    });
}
async function readCatalog(client, tenantId) {
    const primary = await client.data.findUnique({ where: { key_tenantId: { key: 'spare_parts', tenantId } } });
    let products = parseArray(primary?.value);
    if (!products.length) {
        const legacy = await client.data.findUnique({ where: { key_tenantId: { key: 'products', tenantId } } });
        products = parseArray(legacy?.value);
    }
    return products;
}
function snapshotItems(items, products) {
    if (!Array.isArray(items) || !items.length) throw new Error('Items are required');
    return items.map(item => {
        const productId = String(item.productId ?? item.id ?? '');
        const product = products.find(p => String(p.id) === productId);
        if (!product) throw new Error('Product not found in current catalog');
        if(product.isActive===false) {const error=new Error('Product is inactive');error.status=409;throw error;}
        if (isBundle(product)) {
            const lines = bundleLines(product, item, products);
            const unitCost = lines.reduce((sum, line) => sum + line.unitCost * line.qty, 0);
            return { ...item, id: productId, cost: unitCost, bundleComponents: lines.map(line => ({ productId: line.productId, name: line.name, qty: line.qty, sizeId: line.sizeId, sizeName: line.sizeName })) };
        }
        const size = product.hasSizes ? (product.sizes || []).find(s => String(s.id) === String(item.sizeId) || (item.sizeName && s.name === item.sizeName)) : null;
        if (product.hasSizes && !size) throw new Error('Product size is required');
        if(size?.isActive===false) {const error=new Error('Product size is inactive');error.status=409;throw error;}
        let cost = finite(size ? size.cost ?? 0 : product.cost ?? 0, 'product cost');
        for (const addon of item.addons || []) {
            const master = products.find(p => String(p.id) === String(addon.id));
            if (!master) throw new Error('Add-on not found in current catalog');
            if(master.isActive===false) {const error=new Error('Add-on is inactive');error.status=409;throw error;}
            const quantity = finite(addon.qty ?? 1, 'add-on quantity');
            if (quantity <= 0) throw new Error('Add-on quantity must be positive');
            cost += finite(master.cost ?? 0, 'add-on cost') * quantity;
        }
        if (finite(item.qty, 'quantity') <= 0) throw new Error('Quantity must be positive');
        return { ...item, id: productId, cost };
    });
}
module.exports = { parseArray, readCatalog, snapshotItems, finite, isBundle, bundleLines };
