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
const round2 = value => Math.round((Number(value) + Number.EPSILON) * 100) / 100;
const optionError = message => { const error = new Error(message); error.status = 409; return error; };

// Option groups: a product can ask the cashier to pick a set number of items
// from a list ("choose 2", "choose 4"), each choice optionally carrying its own
// price delta. The group lives in the product JSON, so no migration is needed.
function optionGroupsOf(product) {
    const groups = product && Array.isArray(product.optionGroups) ? product.optionGroups : [];
    return groups.filter(group => group && String(group.name || '').trim() && Array.isArray(group.choices));
}

function groupLimits(group) {
    const max = Number(group.max);
    const min = Number(group.min);
    const required = group.required !== false;
    const limit = Number.isFinite(max) && max > 0 ? Math.floor(max) : (Array.isArray(group.choices) ? group.choices.length : 0);
    const low = Number.isFinite(min) && min > 0 ? Math.floor(min) : 0;
    const effectiveMin = required ? Math.max(1, low) : low;
    return { min: effectiveMin, max: limit, required };
}

// One chosen option, checked against the group's own list and priced from the
// catalog, never from what the client sent.
function chosenOption(group, choice, products) {
    const productId = String((choice && (choice.productId ?? choice.id)) ?? '');
    const allowed = (group.choices || []).find(entry => String(entry && (entry.productId ?? entry.id)) === productId);
    if (!allowed) throw optionError('Option is not offered for ' + group.name + ': ' + (choice && choice.name ? choice.name : productId));
    const master = products.find(product => String(product.id) === productId);
    if (!master) throw optionError('Option item is not in the current catalog: ' + productId);
    if (master.isActive === false) throw optionError('Option item is inactive: ' + master.name);
    const delta = Number(allowed.priceDelta ?? 0);
    if (!Number.isFinite(delta) || delta < 0) throw optionError('Invalid option price for ' + master.name);
    return { groupId: String(group.id ?? group.name), groupName: String(group.name), productId, name: master.name, priceDelta: round2(delta) };
}

// Validates the selection for every group and returns the canonical choices and
// their total delta. Throws when a required group is short, or a group is over
// its maximum.
function applyOptionGroups(product, item, products) {
    const groups = optionGroupsOf(product);
    if (!groups.length) return null;
    const selected = item.options;
    if (!Array.isArray(selected)) {
        const missing = groups.find(group => groupLimits(group).required);
        if (missing) throw optionError('Choose ' + groupLimits(missing).min + ' from "' + missing.name + '" for ' + product.name);
        return { options: [], delta: 0 };
    }
    if (selected.length > 100) throw optionError('Too many chosen options');
    const byGroup = new Map();
    for (const choice of selected) {
        const key = String((choice && (choice.groupId ?? choice.groupName)) ?? '');
        const group = groups.find(entry => String(entry.id ?? entry.name) === key || String(entry.name) === key);
        if (!group) throw optionError('Option group is not on this item: ' + key);
        /* The same choice may be picked more than once: a box that holds four pieces
         * can hold two of the same sandwich, and each instance pays its own addition.
         * The group maximum is the only limit, and it is counted below. */
        const option = chosenOption(group, choice, products);
        const list = byGroup.get(option.groupId) || [];
        list.push(option);
        byGroup.set(option.groupId, list);
    }
    for (const group of groups) {
        const limits = groupLimits(group);
        const count = (byGroup.get(String(group.id ?? group.name)) || []).length;
        if (!limits.required && count === 0) continue;
        if (count < limits.min) {
            throw optionError(limits.min === limits.max
                ? 'Choose exactly ' + limits.min + ' from "' + group.name + '" for ' + product.name
                : 'Choose at least ' + limits.min + ' from "' + group.name + '" for ' + product.name);
        }
        if (count > limits.max) throw optionError('Choose at most ' + limits.max + ' from "' + group.name + '" for ' + product.name);
    }
    const options = [].concat(...groups.map(group => byGroup.get(String(group.id ?? group.name)) || []));
    const delta = options.reduce((sum, option) => sum + option.priceDelta, 0);
    return { options, delta: round2(delta) };
}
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
        /* Name the line: the cashier cannot send or close a bill that holds it, and
         * "product not found" alone leaves him guessing which of twenty items it is. */
        if (!product) {
            const label = item.name ? (item.name + ' (' + productId + ')') : productId;
            const error = new Error('Product not found in current catalog: ' + label);
            error.status = 409;
            throw error;
        }
        if(product.isActive===false) {const error=new Error('Product is inactive');error.status=409;throw error;}
        const picked = applyOptionGroups(product, item, products);
        if (isBundle(product)) {
            const lines = bundleLines(product, item, products);
            const unitCost = lines.reduce((sum, line) => sum + line.unitCost * line.qty, 0);
            const next = { ...item, id: productId, cost: unitCost, bundleComponents: lines.map(line => ({ productId: line.productId, name: line.name, qty: line.qty, sizeId: line.sizeId, sizeName: line.sizeName })) };
            if (picked) {
                next.options = picked.options;
                next.price = round2(finite(item.price ?? product.price ?? 0, 'price') + picked.delta);
            }
            return next;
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
        const snapshot = { ...item, id: productId, cost };
        if (picked) {
            // The chosen options are stored with the sale and priced from the
            // catalog, so a tampered client cannot set its own price.
            let optionCost = 0;
            for (const option of picked.options) {
                const master = products.find(p => String(p.id) === option.productId);
                optionCost += finite(master ? master.cost ?? 0 : 0, 'option cost');
            }
            const basePrice = finite(size ? size.price ?? 0 : product.price ?? 0, 'catalog price');
            let addonPrice = 0;
            for (const addon of item.addons || []) {
                const master = products.find(p => String(p.id) === String(addon.id));
                addonPrice += finite(master ? master.price ?? 0 : 0, 'add-on price') * finite(addon.qty ?? 1, 'add-on quantity');
            }
            snapshot.options = picked.options;
            snapshot.basePrice = basePrice;
            snapshot.price = round2(basePrice + picked.delta + addonPrice);
            snapshot.cost = round2(cost + optionCost);
        }
        return snapshot;
    });
}
module.exports = { parseArray, readCatalog, snapshotItems, finite, isBundle, bundleLines, optionGroupsOf, applyOptionGroups };
