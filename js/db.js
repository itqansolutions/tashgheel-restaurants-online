/**
 * Car Service Center - Data Access Layer
 * Wraps EnhancedSecurity to provide structured access to entities.
 */

window.DB = window.DB || {
    // 🔐 Helper: Get Tenant-scoped prefix for localStorage keys
    _getTenantPrefix: function () {
        // tenantId is stored at login by auth.js line ~999
        const tenantId = localStorage.getItem('tenant_id') ||
            window.DataCache?.session?.tenantId || 'default';
        return `tenant_${tenantId}_`;
    },

    // ☁️ Helper: Sync to Cloud (Desktop Mode Only)
    _syncToCloud: async function (key, data) {
        // Only run if we are in Desktop Mode (electronAPI exists but NOT the Web Adapter)
        if (window.electronAPI && !window.electronAPI.isWebAdapter) {
            console.log(`☁️ Syncing ${key} to Cloud...`);
            if (window.apiFetch) {
                try {
                    await window.apiFetch('/data/save', {
                        method: 'POST',
                        body: JSON.stringify({ key, value: data })
                    });
                    console.log(`✅ Cloud sync success for ${key}`);
                } catch (e) {
                    console.warn(`⚠️ Cloud sync failed for ${key}`, e);
                }
            } else {
                // Fallback if apiFetch not available (Try standard fetch with credentials)
                try {
                    const API_BASE = window.location.origin + '/api'; // Assuming same origin or proxy
                    await fetch(API_BASE + '/data/save', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        credentials: 'include', // Important for auth cookies
                        body: JSON.stringify({ key, value: data })
                    });
                } catch (e2) { console.warn('Cloud sync fallback failed', e2); }
            }
        }
    },

    // === USERS (Auth) ===
    getUsers: function () {
        // 1. Try Global Cache (Auth.js)
        if (window.DataCache && window.DataCache.users && window.DataCache.users.length > 0) {
            return window.DataCache.users;
        }
        // 2. Try Secure Data
        const secure = window.EnhancedSecurity.getSecureData('users');
        if (secure && secure.length > 0) return secure;

        // 3. Try LocalStorage Fallback
        try {
            const local = JSON.parse(localStorage.getItem('users') || '[]');
            if (local.length > 0) return local;
        } catch (e) { }

        return [];
    },

    // === CUSTOMERS ===
    getCustomers: function () {
        return window.EnhancedSecurity.getSecureData('customers') || [];
    },

    saveCustomer: function (customer) {
        const customers = this.getCustomers();
        const index = customers.findIndex(c => c.id == customer.id);

        if (index >= 0) {
            customers[index] = { ...customers[index], ...customer, updatedAt: new Date().toISOString() };
        } else {
            // New customer
            customer.id = customer.id || Date.now();
            customer.createdAt = new Date().toISOString();
            customers.push(customer);
        }

        return window.EnhancedSecurity.storeSecureData('customers', customers);
    },

    deleteCustomer: function (id) {
        const customers = this.getCustomers();
        const filtered = customers.filter(c => c.id !== id);
        return window.EnhancedSecurity.storeSecureData('customers', filtered);
    },

    // === EMPLOYEES ===
    getEmployees: function () {
        return window.EnhancedSecurity.getSecureData('employees') || [];
    },

    saveEmployee: function (employee) {
        const employees = this.getEmployees();
        const index = employees.findIndex(e => e.id == employee.id);

        if (index >= 0) {
            employees[index] = { ...employees[index], ...employee, updatedAt: new Date().toISOString() };
        } else {
            employee.id = employee.id || Date.now();
            employee.createdAt = new Date().toISOString();
            employees.push(employee);
        }

        return window.EnhancedSecurity.storeSecureData('employees', employees);
    },

    deleteEmployee: function (id) {
        const employees = this.getEmployees();
        const filtered = employees.filter(e => e.id !== id);
        return window.EnhancedSecurity.storeSecureData('employees', filtered);
    },

    // === VEHICLES ===
    getVehicles: function (customerId = null) {
        const vehicles = window.EnhancedSecurity.getSecureData('vehicles') || [];
        if (customerId) {
            return vehicles.filter(v => v.customerId === customerId);
        }
        return vehicles;
    },

    saveVehicle: function (vehicle) {
        const vehicles = this.getVehicles();
        const index = vehicles.findIndex(v => v.id == vehicle.id);

        if (index >= 0) {
            vehicles[index] = { ...vehicles[index], ...vehicle, updatedAt: new Date().toISOString() };
        } else {
            vehicle.id = vehicle.id || Date.now(); // Using timestamp as ID for simplicity
            vehicle.createdAt = new Date().toISOString();
            vehicles.push(vehicle);
        }

        return window.EnhancedSecurity.storeSecureData('vehicles', vehicles);
    },

    deleteVehicle: function (id) {
        const vehicles = this.getVehicles();
        const filtered = vehicles.filter(v => v.id !== id);
        return window.EnhancedSecurity.storeSecureData('vehicles', filtered);
    },

    // === INGREDIENTS (Raw Materials) ===
    getIngredients: function () {
        return window.EnhancedSecurity.getSecureData('ingredients') || [];
    },

    saveIngredient: function (ingredient) {
        const ingredients = this.getIngredients().slice();
        const index = ingredients.findIndex(i => i.id == ingredient.id);

        if (index >= 0) {
            ingredients[index] = { ...ingredients[index], ...ingredient };
        } else {
            ingredient.id = ingredient.id || Date.now();
            ingredient.createdAt = new Date().toISOString();
            ingredients.push(ingredient);
        }

        const success = window.EnhancedSecurity.storeSecureData('ingredients', ingredients);
        return success;
    },

    deleteIngredient: async function (id) {
        const current = this.getIngredients();
        if (window.electronAPI?.isWebAdapter) {
            const item=current.find(i=>String(i.id)===String(id));
            const result=await window.apiFetch('/data/remove-item',{method:'POST',body:JSON.stringify({key:'ingredients',id,revision:item?.stockRevision || item?.updatedAt || null})});
            if (!result?.success) throw new Error(result?.error || 'Removal failed');
            window.DataCache['ingredients']=result.value;
            return true;
        }
        return window.EnhancedSecurity.storeSecureData('ingredients',current.filter(i=>String(i.id)!==String(id)));
    },

    getIngredient: function (id) {
        const ingredients = this.getIngredients();
        return ingredients.find(i => i.id == id);
    },

    // === SPARE PARTS (Legacy / Inventory) ===
    getParts: function () {
        // Reuse existing 'products' key if preferred, or use new 'spare_parts'
        // Plan said 'spare_parts', but let's migrate default products to it if empty?
        const sp = window.EnhancedSecurity.getSecureData('spare_parts');
        if (sp && sp.length > 0) return sp;

        return window.EnhancedSecurity.getSecureData('products') || [];
    },

    getPart: function (id) {
        const parts = this.getParts();
        return parts.find(p => p.id == id);
    },

    savePart: function (part) {
        const parts = this.getParts().slice();
        const index = parts.findIndex(p => p.id == part.id);

        if (index >= 0) {
            parts[index] = { ...parts[index], ...part, updatedAt: new Date().toISOString() };
        } else {
            // Generate simple ID if not present
            part.id = part.id || (parts.length > 0 ? Math.max(...parts.map(p => p.id)) + 1 : 1);
            part.createdAt = new Date().toISOString();
            parts.push(part);
        }

        const success = window.EnhancedSecurity.storeSecureData('spare_parts', parts);
        return success;
    },

    deletePart: async function (id) {
        const current = this.getParts();
        if (window.electronAPI?.isWebAdapter) {
            const item=current.find(i=>String(i.id)===String(id));
            const result=await window.apiFetch('/data/remove-item',{method:'POST',body:JSON.stringify({key:'spare_parts',id,revision:item?.stockRevision || item?.updatedAt || null})});
            if (!result?.success) throw new Error(result?.error || 'Removal failed');
            window.DataCache['spare_parts']=result.value;
            return true;
        }
        return window.EnhancedSecurity.storeSecureData('spare_parts',current.filter(i=>String(i.id)!==String(id)));
    },

    updateStock: function (partId, qtyChange) {
        const parts = this.getParts();
        const index = parts.findIndex(p => p.id == partId);
        if (index >= 0) {
            parts[index].stock = (parseInt(parts[index].stock) || 0) + parseInt(qtyChange);
            const success = window.EnhancedSecurity.storeSecureData('spare_parts', parts);
            // 🚀 SYNC TO SERVER
            if (window.electronAPI && window.electronAPI.saveData) {
                window.electronAPI.saveData('spare_parts', parts);
            }
            this._syncToCloud('spare_parts', parts);
            return success;
        }
        return false;
    },

    // === CATEGORIES ===
    getCategories: function () {
        try {
            // 🔐 Use tenant-scoped key to prevent cross-tenant data leaks
            const key = this._getTenantPrefix() + 'categories';
            const data = localStorage.getItem(key);
            if (data) return JSON.parse(data);
            // The list may only exist on the server: a till that never created a
            // category itself keeps the server copy in DataCache and in the login
            // backup, never in the tenant key. Read those before giving up.
            const cached = (window.DataCache && window.DataCache['categories'])
                || (window.EnhancedSecurity && window.EnhancedSecurity.getSecureData
                    ? window.EnhancedSecurity.getSecureData('categories') : null);
            if (Array.isArray(cached) && cached.length) {
                localStorage.setItem(key, JSON.stringify(cached));
                return cached.slice();
            }
            // Migrate legacy unscoped key if it exists (one-time migration)
            const legacy = localStorage.getItem('categories');
            if (legacy) {
                const parsed = JSON.parse(legacy);
                localStorage.setItem(key, legacy); // migrate
                // Don't remove legacy yet to avoid breaking other tenants using it
                return parsed;
            }
            return [];
        } catch (e) { return []; }
    },

    saveCategories: function (categories) {
        // 🔐 Use tenant-scoped key
        const key = this._getTenantPrefix() + 'categories';
        localStorage.setItem(key, JSON.stringify(categories));
        // 🚀 SYNC TO SERVER
        if (window.electronAPI && window.electronAPI.saveData) {
            window.electronAPI.saveData('categories', categories);
        }
        this._syncToCloud('categories', categories);
        return true;
    },

    // === VISITS (Service Jobs) ===
    getVisits: function () {
        return window.EnhancedSecurity.getSecureData('visits') || [];
    },

    saveVisit: function (visit) {
        const visits = this.getVisits();
        const index = visits.findIndex(v => v.id == visit.id);

        if (index >= 0) {
            visits[index] = { ...visits[index], ...visit, updatedAt: new Date().toISOString() };
        } else {
            // Generate Invoice ID Format: 00001
            if (!visit.id) {
                const maxId = visits.reduce((max, v) => {
                    const num = parseInt(v.id) || 0;
                    return num > max ? num : max;
                }, 0);
                visit.id = String(maxId + 1).padStart(5, '0');
            }
            visit.createdAt = new Date().toISOString();
            visits.push(visit);
        }

        return window.EnhancedSecurity.storeSecureData('visits', visits);
    },

    getVisit: function (id) {
        const visits = this.getVisits();
        return visits.find(v => v.id === id);
    },

    // === VENDORS ===
    getVendors: function () {
        return window.EnhancedSecurity.getSecureData('vendors') || [];
    },

    saveVendor: function (vendor) {
        const vendors = this.getVendors();
        const index = vendors.findIndex(v => v.id == vendor.id);

        if (index >= 0) {
            vendors[index] = { ...vendors[index], ...vendor, updatedAt: new Date().toISOString() };
        } else {
            vendor.id = vendor.id || Date.now();
            vendor.credit = vendor.credit || 0; // Outstanding balance
            vendor.createdAt = new Date().toISOString();
            vendors.push(vendor);
        }

        return window.EnhancedSecurity.storeSecureData('vendors', vendors);
    },

    deleteVendor: function (id) {
        const vendors = this.getVendors();
        const filtered = vendors.filter(v => v.id !== id);
        return window.EnhancedSecurity.storeSecureData('vendors', filtered);
    },

    // Update vendor credit (add to debt when purchasing parts or ingredients)
    updateVendorCredit: function (vendorId, amount) {
        const vendors = this.getVendors();
        const index = vendors.findIndex(v => (v.id || v._id) == vendorId || v.name == vendorId);
        if (index >= 0) {
            vendors[index].credit = (parseFloat(vendors[index].credit) || 0) + parseFloat(amount);
            vendors[index].updatedAt = new Date().toISOString();
            
            // Sync to global memory cache
            if (!window.DataCache) window.DataCache = {};
            window.DataCache['vendors'] = vendors;

            // Sync to backend if available
            if (window.electronAPI && window.electronAPI.saveVendor) {
                const vendorToSave = { ...vendors[index] };
                window.electronAPI.saveVendor(vendorToSave).catch(err => {
                    console.error('Failed to sync vendor credit to cloud:', err);
                });
            }

            return window.EnhancedSecurity.storeSecureData('vendors', vendors);
        }
        return false;
    },

    // === VENDOR TRANSACTIONS (Purchases & Payments) ===
    getVendorTransactions: function (vendorId) {
        const trans = window.EnhancedSecurity.getSecureData('vendor_transactions') || [];
        if (vendorId) {
            return trans.filter(t => t.vendorId == vendorId || (t.vendorId && String(t.vendorId).toLowerCase() === String(vendorId).toLowerCase()));
        }
        return trans;
    },

    addVendorTransaction: function (transaction) {
        // transaction: { vendorId, type: 'purchase'|'payment', amount, date, description, method: 'cash'|'credit' }
        const trans = this.getVendorTransactions();
        transaction.id = transaction.id || Date.now();
        transaction.createdAt = new Date().toISOString();
        trans.push(transaction);

        // Update vendor credit (running balance)
        if (transaction.type === 'purchase') {
            this.updateVendorCredit(transaction.vendorId, transaction.amount);
        } else if (transaction.type === 'payment') {
            this.updateVendorCredit(transaction.vendorId, -transaction.amount);
        }

        return window.EnhancedSecurity.storeSecureData('vendor_transactions', trans);
    },

    // Record vendor payment (Legacy Wrapper)
    recordVendorPayment: function (vendorId, amount, notes) {
        return this.addVendorTransaction({
            vendorId: vendorId,
            type: 'payment',
            amount: parseFloat(amount),
            description: notes || 'Manual Payment',
            date: new Date().toISOString().split('T')[0],
            method: 'cash'
        });
    },

    getVendorPayments: function (vendorId = null) {
        const payments = window.EnhancedSecurity.getSecureData('vendor_payments') || [];
        if (vendorId) {
            return payments.filter(p => p.vendorId == vendorId);
        }
        return payments;
    },

    // Get single vendor by ID
    getVendor: function (vendorId) {
        const vendors = this.getVendors();
        return vendors.find(v => v.id == vendorId);
    },

    // === SALESMEN ===
    getSalesmen: function () {
        return window.EnhancedSecurity.getSecureData('salesmen') || [];
    },

    saveSalesman: function (salesman) {
        const salesmen = this.getSalesmen();
        const index = salesmen.findIndex(s => s.id == salesman.id);
        if (index >= 0) {
            salesmen[index] = { ...salesmen[index], ...salesman, updatedAt: new Date().toISOString() };
        } else {
            salesman.id = salesman.id || Date.now();
            salesman.createdAt = new Date().toISOString();
            salesmen.push(salesman);
        }
        return window.EnhancedSecurity.storeSecureData('salesmen', salesmen);
    },

    deleteSalesman: function (id) {
        const salesmen = this.getSalesmen();
        const filtered = salesmen.filter(s => s.id !== id);
        return window.EnhancedSecurity.storeSecureData('salesmen', filtered);
    },

    // === SALES (Receipts) ===
    getSales: function () {
        return window.EnhancedSecurity.getSecureData('sales') || [];
    },

    saveSale: async function (sale) {
        if (!sale.id) sale.id = 'REC-' + Date.now();
        sale.createdAt = new Date().toISOString();
        if (window.electronAPI && window.electronAPI.saveSale) {
            const result = await window.electronAPI.saveSale(sale);
            if (!result?.success) throw new Error(result?.error?.message || result?.error || 'Sale save failed');
            return result;
        }
        const sales = this.getSales();
        sales.push(sale);
        const saved = await window.EnhancedSecurity.storeSecureData('sales', sales);
        if (!saved) throw new Error('Sale save failed');
        return { success: true, id: sale.id };
    },

    // === MAINTENANCE REMINDERS ===
    getMaintenanceReminders: function () {
        const visits = this.getVisits().filter(v => v.status === 'Completed');
        const vehicles = this.getVehicles();
        const customers = this.getCustomers();
        const reminders = [];

        // Group visits by vehicle
        const vehicleVisits = {};
        visits.forEach(v => {
            if (!vehicleVisits[v.vehicleId]) vehicleVisits[v.vehicleId] = [];
            vehicleVisits[v.vehicleId].push(v);
        });

        // Check each vehicle for upcoming maintenance
        vehicles.forEach(vehicle => {
            const vVisits = vehicleVisits[vehicle.id] || [];
            if (vVisits.length === 0) return;

            // Sort by date desc
            vVisits.sort((a, b) => new Date(b.completedAt || b.createdAt) - new Date(a.completedAt || a.createdAt));
            const lastVisit = vVisits[0];
            const lastDate = new Date(lastVisit.completedAt || lastVisit.createdAt);
            const daysSince = Math.floor((new Date() - lastDate) / (1000 * 60 * 60 * 24));

            // Simple rule: Remind if > 90 days since last service
            if (daysSince > 90) {
                const customer = customers.find(c => c.id === vehicle.customerId);
                reminders.push({
                    vehicleId: vehicle.id,
                    customerId: vehicle.customerId,
                    customerName: customer?.name || 'Unknown',
                    mobile: customer?.mobile || '',
                    vehicle: `${vehicle.brand} ${vehicle.model} (${vehicle.plateNumber})`,
                    lastServiceDate: lastDate.toISOString().split('T')[0],
                    daysSince: daysSince,
                    message: `${daysSince} days since last service`
                });
            }
        });

        return reminders;
    },

    // === TABLES (Dine In) ===
    getTables: function () {
        let tables = window.EnhancedSecurity.getSecureData('tables');
        if (!tables || tables.length === 0) {
            // Seed default tables
            // tables = [];
            // for (let i = 1; i <= 20; i++) {
            //     tables.push({ id: i, name: `Table ${i}` });
            // }
            // window.EnhancedSecurity.storeSecureData('tables', tables);
            return [];
        }
        return tables;
    },

    saveTable: function (table) {
        const tables = this.getTables();
        const index = tables.findIndex(t => t.id == table.id);
        if (index >= 0) {
            tables[index] = table;
        } else {
            table.id = table.id || Date.now();
            tables.push(table);
        }
        return window.EnhancedSecurity.storeSecureData('tables', tables);
    },

    deleteTable: function (id) {
        const tables = this.getTables();
        const filtered = tables.filter(t => t.id !== id);
        return window.EnhancedSecurity.storeSecureData('tables', filtered);
    },

    // === DELIVERY AREAS ===
    getDeliveryAreas: function () {
        return window.EnhancedSecurity.getSecureData('delivery_areas') || [];
    },

    saveDeliveryArea: function (area) {
        const areas = this.getDeliveryAreas();
        const index = areas.findIndex(a => a.id == area.id);

        if (index >= 0) {
            areas[index] = { ...areas[index], ...area, updatedAt: new Date().toISOString() };
        } else {
            area.id = area.id || Date.now();
            area.createdAt = new Date().toISOString();
            areas.push(area);
        }
        return window.EnhancedSecurity.storeSecureData('delivery_areas', areas);
    },

    deleteDeliveryArea: function (id) {
        const areas = this.getDeliveryAreas();
        const filtered = areas.filter(a => a.id !== id);
        return window.EnhancedSecurity.storeSecureData('delivery_areas', filtered);
    }
};

// Expose globally
window.DB = DB;
