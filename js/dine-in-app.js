const fbText=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
/**
 * Dine-In App — Waiter Interface & Table Workstation
 * Manages table grid, order workstation modal, cart item operations,
 * Dine-In taxes calculation, send-to-kitchen, pre-bill preview, and payment close.
 */

(function () {
    'use strict';

    const label=(en,ar)=>localStorage.getItem('pos_language')==='ar'?ar:en;

    // ─── State ───
    let tables = [];           // All tables for this branch
    let products = [];         // Menu items (loaded once)
    let dineInTaxes = [];      // Taxes applicable to dine_in
    let activeOrderId = null;  // Currently open order in workstation modal
    let activeTableId = null;
    let activeOrder = null;
    let pollTimer = null;
    let selectedCategory = 'All'; // Current category filter
    let searchQuery = '';         // Current search query
    let kitchenEnabled = true;    // Controlled by admin shop_settings.enableKitchen
    let selectedPaymentMethod = 'cash'; // Default payment method for closing bill

    // ─── Status chip config ───
    const STATUS = {
        pending: { label: 'Pending', color: 'bg-slate-700 text-slate-200', icon: 'schedule' },
        sent: { label: 'Sent', color: 'bg-blue-600 text-white', icon: 'send' },
        preparing: { label: 'Preparing', color: 'bg-orange-500 text-white', icon: 'outdoor_grill' },
        ready: { label: 'Ready', color: 'bg-emerald-600 text-white', icon: 'check_circle' },
        cancelled: { label: 'Cancelled', color: 'bg-rose-500/20 text-rose-400 line-through', icon: 'cancel' }
    };

    // ─── Init ───
    async function init() {
        // Read kitchen feature flag from shop settings
        try {
            const s = window.EnhancedSecurity?.getSecureData('shop_settings');
            if (s && s.enableKitchen === false) kitchenEnabled = false;
        } catch (e) { /* default true */ }

        await loadProducts();
        await loadDineInTaxes();
        await loadTables();
        // Auto-refresh table grid every 4s
        setInterval(loadTables, 4000);
    }

    // ═════════════════════════════════════════════
    // TAXES
    // ═════════════════════════════════════════════

    async function loadDineInTaxes() {
        try {
            const taxes = await apiFetch('/taxes?enabled=true');
            if (Array.isArray(taxes)) {
                dineInTaxes = taxes.filter(t => {
                    if (t.enabled === false) return false;
                    let types = [];
                    if (Array.isArray(t.orderTypes)) types = t.orderTypes;
                    else if (typeof t.orderTypes === 'string') {
                        try { types = JSON.parse(t.orderTypes); } catch (e) { types = []; }
                    }
                    return Array.isArray(types) && types.includes('dine_in');
                });
            }
        } catch (e) {
            console.warn('Failed to load dine-in taxes:', e);
        }
    }

    // ═════════════════════════════════════════════
    // TABLE GRID
    // ═════════════════════════════════════════════

    async function loadTables() {
        try {
            const data = await apiFetch('/tables');
            if (!data) return;
            tables = data;
            renderTableGrid(tables);
            updateStats(tables);
        } catch (e) {
            console.error('loadTables error:', e);
        }
    }

    function renderTableGrid(tables) {
        const grid = document.getElementById('tables-grid');
        if (!grid) return;

        if (!tables || tables.length === 0) {
            grid.innerHTML = `
                <div class="col-span-full flex flex-col items-center justify-center p-20 text-slate-600">
                    <span class="material-symbols-outlined text-5xl mb-3">table_restaurant</span>
                    <p class="text-lg">${label('No tables yet.','لا توجد طاولات بعد.')}</p>
                    <p class="text-sm mt-1">${label('Use Tables Setup to add your first table.','استخدم إعداد الطاولات لإضافة أول طاولة.')}</p>
                </div>`;
            return;
        }

        grid.innerHTML = tables.map(table => {
            const isOccupied = table.status === 'occupied';
            const isLocked = table.orderSummary?.isLocked;
            const hasBillRequest = table.orderSummary?.requestedBillAt;
            const allReady = table.orderSummary && table.orderSummary.sentCount === 0 && table.orderSummary.pendingCount === 0 && isOccupied;

            let borderColor = 'border-slate-700/80';
            let bgColor = 'bg-slate-800/90 hover:bg-slate-750 hover:border-slate-600';
            let statusDot = '<span class="w-2.5 h-2.5 bg-emerald-500 rounded-full shadow-sm shadow-emerald-500/50"></span>';
            let statusText = label('Available','متاحة');
            let extraClass = '';

            if (isOccupied) {
                if (isLocked) {
                    borderColor = 'border-amber-500/80';
                    bgColor = 'bg-amber-950/20 hover:bg-amber-950/30';
                    statusDot = '<span class="w-2.5 h-2.5 bg-amber-400 rounded-full animate-pulse"></span>';
                    statusText = label('Billing Requested','مطلوب الحساب');
                } else {
                    borderColor = 'border-rose-500/70';
                    bgColor = 'bg-rose-950/20 hover:bg-rose-950/30';
                    statusDot = '<span class="w-2.5 h-2.5 bg-rose-500 rounded-full"></span>';
                    statusText = label('Occupied','مشغولة');
                    if (allReady) extraClass = 'all-ready-pulse border-emerald-500/80';
                }
            }

            const badge = table.orderSummary
                ? `<div class="mt-2 flex flex-wrap justify-center gap-1">
                    ${table.orderSummary.guestRequestCount > 0 ? `<span class="text-[10px] px-2 py-0.5 bg-amber-500/20 border border-amber-500/40 text-amber-300 rounded-full font-bold animate-pulse">🔔 Guest order (${table.orderSummary.guestRequestCount})</span>` : ''}
                    ${table.orderSummary.pendingCount > 0 ? `<span class="text-[10px] px-2 py-0.5 bg-slate-700 text-slate-200 rounded-full font-medium">${table.orderSummary.pendingCount} pending</span>` : ''}
                    ${table.orderSummary.sentCount > 0 ? `<span class="text-[10px] px-2 py-0.5 bg-blue-600/30 border border-blue-500/40 text-blue-300 rounded-full font-medium">${table.orderSummary.sentCount} sent</span>` : ''}
                    ${hasBillRequest ? `<span class="text-[10px] px-2 py-0.5 bg-amber-500/20 border border-amber-500/40 text-amber-300 rounded-full font-bold animate-pulse">🔔 Bill</span>` : ''}
                   </div>`
                : '';

            const orderDetails = isOccupied && table.orderSummary ? `
                <div class="mt-2.5 w-full pt-2 border-t border-slate-700/60 flex flex-col items-center">
                    <div class="flex items-center justify-between w-full text-xs font-bold mb-1.5 px-1">
                        <span class="text-slate-400 font-normal text-[11px]">${table.orderSummary.itemCount || 0} items</span>
                        <span class="text-amber-400 font-black">${formatCurrency(table.orderSummary.total)} EGP</span>
                    </div>
                    ${table.orderSummary.itemsPreview && table.orderSummary.itemsPreview.length > 0 ? `
                        <div class="w-full bg-slate-900/80 rounded-lg p-2 text-left border border-slate-700/50 space-y-1">
                            ${table.orderSummary.itemsPreview.map(p => `
                                <div class="text-slate-300 text-[11px] truncate flex items-center gap-1.5">
                                    <span class="w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0"></span>
                                    <span class="truncate font-medium">${p}</span>
                                </div>
                            `).join('')}
                            ${table.orderSummary.moreCount > 0 ? `
                                <div class="text-[10px] text-amber-400/90 font-semibold pl-3">+${table.orderSummary.moreCount} more</div>
                            ` : ''}
                        </div>
                    ` : ''}
                </div>
            ` : `
                <div class="mt-3 text-[11px] text-slate-500 group-hover:text-slate-400 flex items-center gap-1">
                    <span class="material-symbols-outlined text-xs">touch_app</span>
                    <span>${label('Tap to start order','اضغط لبدء الطلب')}</span>
                </div>
            `;

            return `
                <button onclick="DineIn.openTable('${table.id || table._id}', '${table.name}')"
                    class="group relative flex flex-col items-center justify-start p-4 rounded-2xl border-2 ${borderColor} ${bgColor} ${extraClass} transition-all duration-200 cursor-pointer text-center min-h-[160px] shadow-lg hover:shadow-xl hover:scale-[1.01]">
                    <span class="absolute top-2.5 right-2.5 text-[10px] font-semibold text-slate-400 bg-slate-800/80 border border-slate-700 px-1.5 py-0.5 rounded-md">${table.capacity || 4}p</span>
                    <span class="material-symbols-outlined text-3xl mb-1 ${isOccupied ? 'text-rose-400' : 'text-emerald-400'}">${isOccupied ? 'chair' : 'table_restaurant'}</span>
                    <p class="font-bold text-base text-white tracking-wide">${table.name}</p>
                    <div class="flex items-center gap-1.5 mt-0.5">
                        ${statusDot}
                        <span class="text-xs font-semibold ${isOccupied ? 'text-rose-300' : 'text-emerald-300'}">${statusText}</span>
                    </div>
                    ${badge}
                    ${orderDetails}
                </button>`;
        }).join('');
    }

    function updateStats(tables) {
        const occupied = tables.filter(t => t.status === 'occupied').length;
        const available = tables.filter(t => t.status === 'available').length;
        const statOcc = document.getElementById('stat-occupied');
        const statAvail = document.getElementById('stat-available');
        if (statOcc) statOcc.textContent = occupied;
        if (statAvail) statAvail.textContent = available;
    }

    // ═════════════════════════════════════════════
    // ORDER PANEL
    // ═════════════════════════════════════════════

    async function openTable(tableId, tableName) {
        activeTableId = tableId;
        document.getElementById('panel-title').textContent = tableName;
        document.getElementById('panel-subtitle').textContent = 'Loading...';

        showPanel();
        // Reset menu browser state
        selectedCategory = 'All';
        searchQuery = '';
        const searchInput = document.getElementById('item-search');
        if (searchInput) searchInput.value = '';
        renderMenuBrowser();

        // Load or create order
        try {
            let order = await apiFetch(`/orders/table/${tableId}`);
            if (!order) {
                // Create a new open order for this table
                const result = await apiFetch('/orders', {
                    method: 'POST',
                    body: JSON.stringify({ tableId })
                });
                order = result?.order;
            }
            activeOrderId = order?.id || order?._id;
            activeOrder = order;
            renderOrderPanel(order);
            startPolling();
        } catch (e) {
            showToast('Could not load order: ' + e.message, 'error');
        }
    }

    function showPanel() {
        const panel = document.getElementById('order-panel');
        const backdrop = document.getElementById('panel-backdrop');
        panel.classList.remove('hidden-panel', 'pointer-events-none');
        backdrop.classList.remove('opacity-0', 'pointer-events-none');
    }

    function closePanel() {
        const panel = document.getElementById('order-panel');
        const backdrop = document.getElementById('panel-backdrop');
        panel.classList.add('hidden-panel', 'pointer-events-none');
        backdrop.classList.add('opacity-0', 'pointer-events-none');
        stopPolling();
        activeOrderId = null;
        activeTableId = null;
        activeOrder = null;
        document.getElementById('product-results')?.classList.add('hidden');
        document.getElementById('item-search').value = '';
    }

    function startPolling() {
        stopPolling();
        pollTimer = setInterval(async () => {
            if (!activeOrderId) return;
            try {
                const order = await apiFetch(`/orders/${activeOrderId}`);
                if (order) {
                    activeOrder = order;
                    renderOrderPanel(order);
                }
            } catch (e) { /* silent poll failure */ }
        }, 4000);
    }

    function stopPolling() {
        if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
    }

    function renderOrderPanel(order) {
        if (!order) return;

        const isLocked = order.isLocked;
        const validItems = (order.items || []).filter(i => i.kitchenStatus !== 'cancelled');
        const totalItemQty = validItems.reduce((sum, i) => sum + (i.qty || 1), 0);

        document.getElementById('panel-subtitle').textContent =
            isLocked ? '🔒 Bill requested — order locked' : `Order open · ${totalItemQty} items`;

        const pendingCount = validItems.filter(i => i.kitchenStatus === 'pending').length;
        const btnSend = document.getElementById('btn-send-kitchen');
        const btnBill = document.getElementById('btn-request-bill');
        const btnPay = document.getElementById('btn-pay-close');

        if (btnSend) {
            // A shop without the kitchen display still sends and still prints: the
            // screen is what is gone, not the ticket. Hiding this button left the
            // floor with no way to get a ticket to the kitchen at all.
            btnSend.style.display = '';
            btnSend.disabled = pendingCount === 0 || isLocked;
        }
        if (btnBill) btnBill.disabled = isLocked;
        if (btnPay) btnPay.disabled = validItems.length === 0;

        // Render Cart Items
        const container = document.getElementById('order-items');
        if (container) {
            if (validItems.length === 0) {
                container.innerHTML = `
                    <div class="flex flex-col items-center justify-center py-16 text-slate-500">
                        <span class="material-symbols-outlined text-4xl mb-2 text-slate-600">restaurant</span>
                        <p class="text-sm font-medium">${label('No items yet in this order.','لا توجد أصناف في الطلب بعد.')}</p>
                        <p class="text-xs text-slate-600 mt-1">${(localStorage.getItem('pos_language')||'en')==='ar'?'اختار أصناف من القائمة على اليمين عشان تضيفها.':'Select products from the right menu to add.'}</p>
                    </div>`;
            } else {
                // Group by batch
                const batches = {};
                validItems.forEach(item => {
                    const bn = item.batchNo || 0;
                    if (!batches[bn]) batches[bn] = [];
                    batches[bn].push(item);
                });

                container.innerHTML = Object.entries(batches).map(([batchNo, batchItems]) => {
                    const label = parseInt(batchNo) === 0 ? '📝 Current Draft (Not Sent)' : `Batch ${batchNo}`;
                    return `
                        <div class="mb-3">
                            <p class="text-[11px] font-bold text-slate-500 mb-1.5 uppercase tracking-wider px-1">${label}</p>
                            <div class="space-y-2">
                                ${batchItems.map(item => renderItemRow(item, isLocked)).join('')}
                            </div>
                        </div>`;
                }).join('');
                container.querySelectorAll('[data-change-line]').forEach(button=>button.onclick=()=>changeQty(button.dataset.changeLine,Number(button.dataset.delta)));
                container.querySelectorAll('[data-cancel-line]').forEach(button=>button.onclick=()=>cancelItem(button.dataset.cancelLine));
            }
        }

        // Subtotal & Taxes Calculation
        const subtotal = validItems.reduce((sum, i) => sum + (parseFloat(i.price || 0) * (i.qty || 1)), 0);
        let taxTotal = 0;
        let taxNames = [];
        dineInTaxes.forEach(t => {
            const amt = subtotal * (parseFloat(t.percentage || 0) / 100);
            taxTotal += amt;
            const shownName = window.taxDisplayName ? window.taxDisplayName(t.name, localStorage.getItem('pos_language') === 'ar' ? 'ar' : 'en') : t.name;
            taxNames.push(`${shownName} (${t.percentage}%)`);
        });
        const grandTotal = subtotal + taxTotal;

        // Update DOM Cart Summary
        const cartItemCount = document.getElementById('cart-item-count');
        if (cartItemCount) {
            cartItemCount.textContent = `${totalItemQty} item${totalItemQty === 1 ? '' : 's'}`;
        }

        const subtotalEl = document.getElementById('cart-subtotal');
        if (subtotalEl) subtotalEl.textContent = `${formatCurrency(subtotal)} EGP`;

        const taxRowEl = document.getElementById('cart-taxes-row');
        const taxLabelEl = document.getElementById('cart-taxes-label');
        const taxAmtEl = document.getElementById('cart-taxes-amount');
        if (taxRowEl) {
            if (taxTotal > 0) {
                taxRowEl.classList.remove('hidden');
                if (taxLabelEl) taxLabelEl.textContent = `Taxes (${taxNames.join(', ')})`;
                if (taxAmtEl) taxAmtEl.textContent = `${formatCurrency(taxTotal)} EGP`;
            } else {
                taxRowEl.classList.add('hidden');
            }
        }

        const totalEl = document.getElementById('cart-total');
        if (totalEl) totalEl.textContent = `${formatCurrency(grandTotal)} EGP`;
    }

    function renderItemRow(item, isLocked) {
        const s = STATUS[item.kitchenStatus] || STATUS.pending;
        const canEdit = !isLocked && (item.kitchenStatus === 'pending' || !kitchenEnabled);
        const canCancel = !isLocked && (item.kitchenStatus === 'pending' || item.kitchenStatus === 'sent' || !kitchenEnabled);
        const itemLineTotal = (item.qty || 1) * parseFloat(item.price || 0);

        return `
            <div class="item-row flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-800/80 border border-slate-700/60 hover:border-slate-600 transition-colors">
                <div class="flex-1 min-w-0">
                    <div class="flex items-center gap-2">
                        <p class="text-sm font-bold text-white truncate">${fbText(item.name)}</p>
                        <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${s.color} shrink-0">
                            <span class="material-symbols-outlined text-[11px]">${s.icon}</span>${s.label}
                        </span>
                    </div>
                    ${((item.modifiers && item.modifiers.stockSelection && item.modifiers.stockSelection.options) || []).length
                        ? `<p class="text-[11px] text-emerald-400 font-bold truncate mt-0.5">• ${(item.modifiers.stockSelection.options).map(o => fbText(o.name) + (Number(o.priceDelta) > 0 ? ' (+' + Number(o.priceDelta).toFixed(2) + ')' : '')).join(' • ')}</p>`
                        : ''}
                    ${item.note ? `<p class="text-xs text-amber-400/80 truncate mt-0.5">📝 ${fbText(item.note)}</p>` : ''}
                    <p class="text-xs text-slate-400 mt-1">
                        ${item.qty} × ${formatCurrency(item.price)} = <span class="font-bold text-amber-400 font-mono">${formatCurrency(itemLineTotal)} EGP</span>
                    </p>
                </div>
                <div class="flex items-center gap-2 shrink-0">
                    ${canEdit ? `
                    <div class="flex items-center gap-1 bg-slate-900 p-1 rounded-lg border border-slate-700">
                        <button data-change-line="${fbText(item.lineId)}" data-delta="-1"
                            class="w-7 h-7 flex items-center justify-center bg-slate-800 hover:bg-slate-700 text-white rounded font-bold text-sm transition-colors">−</button>
                        <span class="text-sm font-bold text-white w-6 text-center">${item.qty}</span>
                        <button data-change-line="${fbText(item.lineId)}" data-delta="1"
                            class="w-7 h-7 flex items-center justify-center bg-slate-800 hover:bg-slate-700 text-white rounded font-bold text-sm transition-colors">+</button>
                    </div>` : `
                    <span class="text-sm font-bold text-slate-300 px-2 py-1 bg-slate-900 rounded-lg">x${item.qty}</span>
                    `}
                    ${canCancel ? `
                    <button data-cancel-line="${fbText(item.lineId)}" title="Remove item"
                        class="w-8 h-8 flex items-center justify-center text-rose-400 hover:text-white hover:bg-rose-500/20 rounded-lg transition-colors">
                        <span class="material-symbols-outlined text-lg">delete</span>
                    </button>` : ''}
                </div>
            </div>`;
    }

    // ═════════════════════════════════════════════
    // ITEM OPERATIONS
    // ═════════════════════════════════════════════

    async function loadProducts() {
        try {
            products = window.DB.getParts() || [];
            console.log(`[DineIn] Loaded ${products.length} products from local DB sync`);
        } catch (e) {
            console.error('[DineIn] Failed to load products from DB:', e.message);
            products = [];
        }
    }

    // ─── Category Browse Menu ───

    function renderMenuBrowser() {
        renderCategoryChips();
        renderItemGrid();
    }

    function renderCategoryChips() {
        const container = document.getElementById('category-chips');
        if (!container) return;
        const categories = ['All', ...new Set(products.map(p => p.category).filter(Boolean))].sort((a, b) => {
            if (a === 'All') return -1;
            if (b === 'All') return 1;
            return a.localeCompare(b);
        });
        container.innerHTML = categories.map(cat => `
            <button class="cat-chip ${selectedCategory === cat ? 'active' : ''}"
                onclick="DineIn.selectCategory('${cat.replace(/'/g, "\\'")}')">
                ${cat==='All'?label('All','الكل'):cat}
            </button>`).join('');
    }

    function renderItemGrid() {
        const grid = document.getElementById('menu-item-grid');
        if (!grid) return;

        let filtered = products.filter(p => {
            const matchesCat = selectedCategory === 'All' || (p.category || 'Uncategorized') === selectedCategory;
            const matchesSearch = !searchQuery || (p.name || '').toLowerCase().includes(searchQuery.toLowerCase());
            return matchesCat && matchesSearch;
        });

        if (filtered.length === 0) {
            grid.innerHTML = `<div class="col-span-2 text-center py-8 text-slate-600">
                <span class="material-symbols-outlined text-3xl mb-1">search_off</span>
                <p class="text-sm">${label('No items found','لا توجد أصناف مطابقة')}</p>
            </div>`;
            return;
        }

        grid.innerHTML = filtered.map(p => `
            <button class="menu-item-card" onclick="DineIn.addItem('${p.id}')">
                <span class="text-sm font-semibold text-white leading-tight line-clamp-2">${fbText(p.name)}</span>
                ${p.category ? `<span class="text-[10px] text-slate-500">${p.category}</span>` : ''}
                <span class="text-sm font-bold text-amber-400 mt-auto">${formatCurrency(p.price || 0)}</span>
            </button>`).join('');
    }

    function selectCategory(cat) {
        selectedCategory = cat;
        renderCategoryChips();
        renderItemGrid();
    }

    function filterItems(query) {
        searchQuery = query;
        renderItemGrid();
    }

    // Legacy alias kept for safety
    function searchProducts(query) { filterItems(query); }

    async function addItem(productId) {
        if (!activeOrderId) return;
        const p = products.find(prod => String(prod.id) === String(productId));
        if (!p) return;
        // A box that asks the waiter to pick ("choose 4") opens the chooser first.
        if (dineInOptionGroups(p).length) return openOptionChooser(p);
        return submitLine(p, []);
    }

    // ---- choices inside an item (option groups), same rules as the POS --------
    function dineInOptionGroups(product) {
        const groups = product && Array.isArray(product.optionGroups) ? product.optionGroups : [];
        return groups.filter(g => g && String(g.name || '').trim() && Array.isArray(g.choices) && g.choices.length);
    }
    function dineInGroupLimits(group) {
        const max = Number(group.max);
        const min = Number(group.min);
        const required = group.required !== false;
        const limit = Number.isFinite(max) && max > 0 ? Math.floor(max) : ((group.choices || []).length);
        const low = Number.isFinite(min) && min > 0 ? Math.floor(min) : 0;
        return { min: required ? Math.max(1, low) : low, max: limit, required: required };
    }
    function dineInOptionChoices(group) {
        return (group.choices || []).map(choice => {
            const id = String(choice && (choice.productId ?? choice.id));
            const part = products.find(x => String(x.id) === id);
            if (!part || part.isActive === false) return null;
            return { productId: id, name: part.name, priceDelta: Number(choice && choice.priceDelta) || 0 };
        }).filter(Boolean);
    }
    function openOptionChooser(product) {
        const groups = dineInOptionGroups(product);
        const chosen = [];
        const old = document.getElementById('dineOptionChooser');
        if (old) old.remove();
        const dlg = document.createElement('dialog');
        dlg.id = 'dineOptionChooser';
        dlg.setAttribute('dir', localStorage.getItem('pos_language') === 'ar' ? 'rtl' : 'ltr');
        dlg.style.cssText = 'margin:auto;padding:0;border:0;border-radius:16px;width:460px;max-width:94vw;max-height:88vh;overflow:hidden;background:#0f172a;color:#e2e8f0;box-shadow:0 24px 60px rgba(0,0,0,.45)';
        const head = document.createElement('div');
        head.style.cssText = 'padding:14px 18px;border-bottom:1px solid #1e293b;font-weight:800;font-size:15px;display:flex;justify-content:space-between;gap:10px;align-items:center';
        head.innerHTML = '<span>' + fbText(product.name) + '</span><span id="dineOptionPrice" style="color:#fbbf24;font-size:14px"></span>';
        const body = document.createElement('div');
        body.style.cssText = 'padding:12px 18px;max-height:58vh;overflow:auto';
        const foot = document.createElement('div');
        foot.style.cssText = 'padding:12px 18px;border-top:1px solid #1e293b;display:flex;gap:10px';
        const confirmBtn = document.createElement('button');
        confirmBtn.type = 'button';
        confirmBtn.textContent = label('Add to order', 'إضافة للطلب');
        confirmBtn.style.cssText = 'flex:1;padding:11px;border:0;border-radius:10px;background:#f59e0b;color:#0f172a;font-weight:800;cursor:pointer';
        const cancelBtn = document.createElement('button');
        cancelBtn.type = 'button';
        cancelBtn.textContent = label('Cancel', 'إلغاء');
        cancelBtn.style.cssText = 'flex:1;padding:11px;border:1px solid #334155;border-radius:10px;background:transparent;color:#cbd5e1;font-weight:700;cursor:pointer';
        cancelBtn.onclick = () => dlg.close();
        foot.append(confirmBtn, cancelBtn);

        const priceOf = () => (Number(product.price) || 0) + chosen.reduce((sum, o) => sum + o.priceDelta, 0);
        const paint = () => {
            const el = document.getElementById('dineOptionPrice');
            if (el) el.textContent = formatCurrency(priceOf());
        };

        groups.forEach(group => {
            const limits = dineInGroupLimits(group);
            const groupId = String(group.id ?? group.name);
            const box = document.createElement('div');
            box.style.cssText = 'border:1px solid #1e293b;border-radius:12px;padding:10px 12px;margin-bottom:10px;background:#111c30';
            const title = document.createElement('div');
            title.style.cssText = 'font-weight:800;font-size:13px;margin-bottom:6px;display:flex;justify-content:space-between;gap:8px';
            const need = limits.min === limits.max ? String(limits.max) : (limits.min + '-' + limits.max);
            title.innerHTML = '<span>' + fbText(group.name) + '</span><span style="color:#fbbf24;font-size:12px">'
                + label('choose ', 'اختار ') + need + '</span>';
            box.appendChild(title);
            const choices = dineInOptionChoices(group);
            if (!choices.length) {
                const empty = document.createElement('div');
                empty.style.cssText = 'font-size:12px;color:#f87171';
                empty.textContent = label('No available items in this group.', 'مفيش أصناف متاحة في المجموعة دي.');
                box.appendChild(empty);
            }
            choices.forEach(choice => {
                const row = document.createElement('label');
                row.style.cssText = 'display:flex;justify-content:space-between;gap:10px;padding:6px 2px;cursor:pointer;font-size:13px';
                const left = document.createElement('span');
                const cb = document.createElement('input');
                cb.type = 'checkbox';
                cb.value = choice.productId;
                cb.onchange = () => {
                    if (cb.checked) {
                        const already = chosen.filter(o => o.groupId === groupId).length;
                        if (limits.max && already >= limits.max) {
                            cb.checked = false;
                            showToast(label('You can choose up to ' + limits.max + ' from this group.', 'تقدر تختار ' + limits.max + ' بس من المجموعة دي.'), 'error');
                            return;
                        }
                        chosen.push({ groupId: groupId, groupName: String(group.name), productId: choice.productId, name: choice.name, priceDelta: choice.priceDelta });
                    } else {
                        const at = chosen.findIndex(o => o.groupId === groupId && o.productId === choice.productId);
                        if (at >= 0) chosen.splice(at, 1);
                    }
                    paint();
                };
                left.appendChild(cb);
                left.appendChild(document.createTextNode(' ' + choice.name));
                const right = document.createElement('span');
                right.style.cssText = 'font-weight:700;color:' + (choice.priceDelta > 0 ? '#fbbf24' : '#64748b');
                right.textContent = choice.priceDelta > 0 ? '+' + choice.priceDelta.toFixed(2) : label('included', 'داخل السعر');
                row.append(left, right);
                box.appendChild(row);
            });
            body.appendChild(box);
        });

        confirmBtn.onclick = () => {
            for (const group of groups) {
                const limits = dineInGroupLimits(group);
                const groupId = String(group.id ?? group.name);
                const count = chosen.filter(o => o.groupId === groupId).length;
                if (!limits.required && count === 0) continue;
                if (count < limits.min) {
                    showToast((limits.min === limits.max ? label('Choose exactly ', 'اختار بالظبط ') + limits.min : label('Choose at least ', 'اختار ' + limits.min + ' على الأقل من '))
                        + ' — ' + group.name, 'error');
                    return;
                }
                if (count > limits.max) {
                    showToast(label('Choose at most ' + limits.max + ' from ', 'اختار ' + limits.max + ' كتير من ') + group.name, 'error');
                    return;
                }
            }
            dlg.close();
            submitLine(product, chosen.slice());
        };

        dlg.append(head, body, foot);
        document.body.append(dlg);
        paint();
        dlg.showModal();
    }

    async function submitLine(p, options) {
        // Check if already in pending items — increase qty instead (match by productId)
        const wanted = (options || []).map(o => o.groupId + ':' + o.productId).sort().join(',');
        const existing = activeOrder?.items?.find(i => {
            if (!((i.productId === String(p.id) || i.id === String(p.id)) && i.kitchenStatus === 'pending')) return false;
            const have = ((i.modifiers && i.modifiers.stockSelection && i.modifiers.stockSelection.options) || [])
                .map(o => o.groupId + ':' + o.productId).sort().join(',');
            return have === wanted;
        });

        let updatedItems;
        if (existing) {
            // Send only the fields the server needs to update existing item
            updatedItems = [{ lineId: existing.lineId, qty: existing.qty + 1, price: existing.price, note: existing.note }];
        } else {
            updatedItems = [{
                lineId: crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2),
                id: String(p.id),         // Client uses 'id' for new items
                productId: String(p.id),  // Also include productId for normalization
                code: p.code || '',
                name: p.name,
                qty: 1,
                price: p.price || 0,
                cost: p.cost || 0,
                note: '',
                options: options || [],
                addedBy: 'waiter'
            }];
        }

        try {
            const res = await apiFetch(`/orders/${activeOrderId}/items`, {
                method: 'PATCH',
                body: JSON.stringify({ version: activeOrder?.version, items: updatedItems })
            });
            if (res?.order) { activeOrder = res.order; renderOrderPanel(activeOrder); }
            await loadTables();
        } catch (e) {
            if (e.message.includes('409') || e.message.includes('updated by someone')) {
                showToast('Order was updated by someone else — refreshing...', 'warning');
                const order = await apiFetch(`/orders/${activeOrderId}`);
                if (order) { activeOrder = order; renderOrderPanel(order); }
            } else {
                showToast('Could not add item: ' + e.message, 'error');
            }
        }
    }

    async function changeQty(lineId, delta) {
        if (!activeOrder) return;
        const item = activeOrder.items.find(i => i.lineId === lineId);
        if (!item) return;

        const currentQty = item.qty || 1;
        if (currentQty === 1 && delta === -1) {
            return cancelItem(lineId);
        }

        const newQty = Math.max(1, currentQty + delta);
        if (newQty === currentQty) return;

        try {
            const res = await apiFetch(`/orders/${activeOrderId}/items`, {
                method: 'PATCH',
                body: JSON.stringify({ version: activeOrder.version, items: [{ lineId: item.lineId, qty: newQty, price: item.price, note: item.note }] })
            });
            if (res?.order) { activeOrder = res.order; renderOrderPanel(activeOrder); }
            await loadTables();
        } catch (e) {
            showToast(e.message, 'error');
        }
    }

    async function cancelItem(lineId) {
        if (!activeOrderId) return;
        const confirmed = await (window.showConfirm ? window.showConfirm('Remove this item from the order?') : Promise.resolve(confirm('Remove this item from the order?')));
        if (!confirmed) return;

        try {
            await apiFetch(`/orders/${activeOrderId}/items/${lineId}`, { method: 'DELETE' });
            const order = await apiFetch(`/orders/${activeOrderId}`);
            if (order) { activeOrder = order; renderOrderPanel(order); }
            await loadTables();
        } catch (e) {
            showToast(e.message, 'error');
        }
    }

    // ═════════════════════════════════════════════
    // KITCHEN / BILL ACTIONS
    // ═════════════════════════════════════════════

    async function sendToKitchen() {
        if (!activeOrderId) return;
        try {
            const res = await apiFetch(`/orders/${activeOrderId}/send`, { method: 'POST' });
            if (res?.nothingToSend) {
                showToast(label('Nothing new to send — every item is already in the kitchen.','مفيش أصناف جديدة — كل الأصناف اتبعتت للمطبخ خلاص.'), 'info');
            } else if (res?.success) {
                showToast(`✅ Batch ${res.batchNo} sent — ${res.sentCount} item(s) to kitchen`, 'success');
                const order = await apiFetch(`/orders/${activeOrderId}`);
                if (order) { activeOrder = order; renderOrderPanel(order); }
                await loadTables();
                // Only the lines in this batch go on the ticket: the first send
                // prints the whole order, later ones print just the additions.
                try {
                    const batchItems = ((order && order.items) || [])
                        .filter(i => i.kitchenStatus !== 'cancelled' && Number(i.batchNo) === Number(res.batchNo))
                        .map(i => ({
                            id: i.productId,
                            name: i.name,
                            qty: i.qty,
                            price: i.price,
                            sizeName: (i.modifiers && i.modifiers.stockSelection && i.modifiers.stockSelection.sizeName) || '',
                            addons: (i.modifiers && i.modifiers.stockSelection && i.modifiers.stockSelection.addons) || [],
                            options: (i.modifiers && i.modifiers.stockSelection && i.modifiers.stockSelection.options) || [],
                            note: i.note || ''
                        }));
                    if (batchItems.length && window.printKitchenTickets) {
                        await window.printKitchenTickets({
                            // The number the order took when it opened. Without it the
                            // ticket fell back to the internal KOT id, which the floor
                            // cannot match to anything.
                            orderNo: (order && order.orderNo) || '',
                            receiptNo: 'KOT-' + String(activeOrderId).slice(-4),
                            date: new Date().toISOString(),
                            tableName: (order && order.tableName) || '',
                            cashier: (typeof getCurrentUser === 'function' && (getCurrentUser()?.fullName || getCurrentUser()?.username)) || '',
                            items: batchItems
                        }, { addition: Number(res.batchNo) > 1, batchNo: res.batchNo });
                    }
                } catch (e) { console.error('Kitchen ticket print failed', e); }
            }
        } catch (e) {
            showToast(e.message, 'error');
        }
    }

    async function requestBill() {
        if (!activeOrderId) return;
        const confirmed = await (window.showConfirm ? window.showConfirm('Request the bill for this table? This will lock the order.') : Promise.resolve(confirm('Request the bill for this table? This will lock the order.')));
        if (!confirmed) return;

        try {
            await apiFetch(`/orders/${activeOrderId}/lock`, { method: 'POST' });
            showToast('🔔 Bill requested. Cashier will process the payment.', 'success');
            const order = await apiFetch(`/orders/${activeOrderId}`);
            if (order) { activeOrder = order; renderOrderPanel(order); }
            await loadTables();
        } catch (e) {
            showToast(e.message, 'error');
        }
    }

    // ─── Pre-Bill Thermal Print Preview ───
    async function printReceiptPreview() {
        if (!activeOrderId || !activeOrder) return;
        try {
            await apiFetch(`/orders/${activeOrderId}/lock`, { method: 'POST' });
        } catch (e) { /* ignore if already locked */ }

        const validItems = (activeOrder.items || []).filter(i => i.kitchenStatus !== 'cancelled');
        const subtotal = validItems.reduce((sum, i) => sum + (parseFloat(i.price || 0) * (i.qty || 1)), 0);
        let taxTotal = 0;
        const prebillTaxRate = dineInTaxes.reduce((sum, t) => sum + (parseFloat(t.percentage || 0) || 0), 0);
        dineInTaxes.forEach(t => {
            taxTotal += subtotal * (parseFloat(t.percentage || 0) / 100);
        });
        const grandTotal = subtotal + taxTotal;

        const ps = (window.getPrintSettings ? window.getPrintSettings() : { paperWidth: 80, contentWidthMm: 72 });
        const ar = (localStorage.getItem('pos_language') || 'en') === 'ar';
        const L = ar
            ? { shop: 'فاتورة مبدئية - صالة', date: 'التاريخ', subtotal: 'المجموع', taxes: 'الضرائب', total: 'الإجمالي', draft: '*** فاتورة مبدئية غير مدفوعة ***', settle: 'يرجى التوجه للكاشير للسداد.' }
            : { shop: 'DINE-IN PRE-BILL', date: 'Date', subtotal: 'Subtotal', taxes: 'Taxes', total: 'TOTAL', draft: '*** Pre-Bill / Unpaid Draft ***', settle: 'Please proceed to cashier to settle.' };
        const shopName = localStorage.getItem('shopName') || 'TASHGHEEL F&B';
        /* Order type + table, from the same helper the receipts use. */
        const details = window.OrderDetailsBlock
            ? window.OrderDetailsBlock({ orderType: 'dine_in', tableName: activeOrder.tableName }, { lang: ar ? 'ar' : 'en' })
            : '';
        const paper = ps.paperWidth === 58 ? '58mm' : '80mm';
        const printWin = window.open('', '_blank', 'width=360,height=600');
        if (printWin) {
            printWin.document.write(`
                <!DOCTYPE html>
                <html>
                <head>
                    <meta charset="utf-8">
                    <title>Pre-Bill - ${activeOrder.tableName || 'Table'}</title>
                    <style>
                        @page { size: ${ps.pageWidthMm || ps.paperWidth}mm 297mm; margin: 0; }
                        body { font-family: Arial, "Segoe UI", sans-serif; padding: 6px; width: ${ps.contentWidthMm}mm; box-sizing: border-box; margin: 0 auto; font-size: ${ps.paperWidth === 58 ? 10 : 13}px; color: #000; }
                        .center { text-align: center; }
                        .right { text-align: right; }
                        .divider { border-top: 1px dashed #000; margin: 8px 0; }
                        .row { display: flex; justify-content: space-between; margin: 4px 0; }
                        .bold { font-weight: bold; }
                        .order-details p { margin: 3px 0; word-break: break-word; overflow-wrap: anywhere; }
                    </style>
                </head>
                <body dir="${ar ? 'rtl' : 'ltr'}">
                    <div class="center bold" style="font-size: 16px;">${shopName}</div>
                    <div class="center">${L.shop}</div>
                    <div class="divider"></div>
                    ${details}
                    <div class="row"><span>${L.date}:</span><span>${new Date().toLocaleString(ar ? 'ar-EG' : 'en-US')}</span></div>
                    <div class="divider"></div>
                    ${validItems.map(i => `
                        <div class="row">
                            <span style="flex:1;">${i.qty}x ${fbText(i.name)}</span>
                            <span class="right font-mono">${formatCurrency(i.price * i.qty)}</span>
                        </div>
                    `).join('')}
                    <div class="divider"></div>
                    <div class="row"><span>${L.subtotal}:</span><span>${formatCurrency(subtotal)} EGP</span></div>
                    ${taxTotal > 0 ? `<div class="row"><span>${L.taxes}${window.ReceiptRate ? window.ReceiptRate(prebillTaxRate, ar ? 'ar' : 'en') : ''}:</span><span>${formatCurrency(taxTotal)} EGP</span></div>` : ''}
                    <div class="divider"></div>
                    <div class="row bold" style="font-size: 15px;"><span>${L.total}:</span><span>${formatCurrency(grandTotal)} EGP</span></div>
                    <div class="divider"></div>
                    <div class="center" style="margin-top: 15px; font-size: 11px;">${L.draft}<br>${L.settle}</div>
                    <script>window.onload = function() { var w = window.opener || window.parent; if (w && w.printPopup) { w.printPopup(document.documentElement.outerHTML, { kind: 'receipt', paper: '${paper}', title: 'Pre-Bill' }); } else { window.print(); } };</script>
                </body>
                </html>
            `);
            printWin.document.close();
        }

        showToast('Pre-bill printed & table locked', 'info');
        const order = await apiFetch(`/orders/${activeOrderId}`);
        if (order) { activeOrder = order; renderOrderPanel(order); }
        await loadTables();
    }

    // ─── Payment & Close Modal ───
    function openPayModal() {
        if (!activeOrderId || !activeOrder) return;
        const modal = document.getElementById('dinein-pay-modal');
        if (!modal) return;

        const validItems = (activeOrder.items || []).filter(i => i.kitchenStatus !== 'cancelled');
        if (validItems.length === 0) {
            showToast('Cannot pay an empty order. Please add items first.', 'warning');
            return;
        }

        const subtotal = validItems.reduce((sum, i) => sum + (parseFloat(i.price || 0) * (i.qty || 1)), 0);
        let taxTotal = 0;
        dineInTaxes.forEach(t => {
            taxTotal += subtotal * (parseFloat(t.percentage || 0) / 100);
        });
        const grandTotal = subtotal + taxTotal;

        const payTotalEl = document.getElementById('pay-modal-total');
        if (payTotalEl) payTotalEl.textContent = `${formatCurrency(grandTotal)} EGP`;

        const paySubEl = document.getElementById('pay-modal-subtitle');
        if (paySubEl) paySubEl.textContent = `${activeOrder.tableName || 'Table'} · ${validItems.length} item line(s)`;

        setPaymentMethod('cash');
        modal.classList.remove('hidden');
    }

    function closePayModal() {
        const modal = document.getElementById('dinein-pay-modal');
        if (modal) modal.classList.add('hidden');
    }

    function setPaymentMethod(method) {
        selectedPaymentMethod = method;
        ['cash', 'card', 'mobile'].forEach(m => {
            const btn = document.getElementById(`pay-btn-${m}`);
            if (!btn) return;
            if (m === method) {
                btn.className = 'py-3 rounded-xl border-2 font-bold text-sm flex flex-col items-center gap-1 border-emerald-500 bg-emerald-500/20 text-emerald-300 shadow-sm';
            } else {
                btn.className = 'py-3 rounded-xl border-2 font-bold text-sm flex flex-col items-center gap-1 border-slate-700 bg-slate-800 text-slate-300';
            }
        });
    }

    async function confirmPayAndClose() {
        if (!activeOrderId || !activeOrder) return;

        const validItems = (activeOrder.items || []).filter(i => i.kitchenStatus !== 'cancelled');
        const subtotal = validItems.reduce((sum, i) => sum + (parseFloat(i.price || 0) * (i.qty || 1)), 0);
        let taxTotal = 0;
        dineInTaxes.forEach(t => {
            taxTotal += subtotal * (parseFloat(t.percentage || 0) / 100);
        });

        try {
            const res = await apiFetch(`/orders/${activeOrderId}/close`, {
                method: 'POST',
                body: JSON.stringify({
                    method: selectedPaymentMethod,
                    closeOverride: true,
                    tax: taxTotal
                })
            });

            if (res?.success) {
                showToast(`✅ Payment completed! Receipt #${res.receiptNo || ''} generated.`, 'success');
                closePayModal();
                closePanel();
                await loadTables();
            }
        } catch (e) {
            showToast('Payment failed: ' + e.message, 'error');
        }
    }

    // ═════════════════════════════════════════════
    // TABLE MANAGER
    // ═════════════════════════════════════════════

    async function openTableManager() {
        document.getElementById('table-manager-modal').classList.remove('hidden');
        renderTableManagerList();
    }

    function renderTableManagerList() {
        const list = document.getElementById('table-manager-list');
        if (!tables || tables.length === 0) {
            list.innerHTML = `<p class="text-slate-500 text-sm text-center py-4">${label('No tables yet.','لا توجد طاولات بعد.')}</p>`;
            return;
        }
        list.innerHTML = tables.map(t => `
            <div class="flex items-center justify-between p-3 bg-slate-800 rounded-lg">
                <div>
                    <p class="font-semibold text-white text-sm">${t.name}</p>
                    <p class="text-xs text-slate-500">Code: ${t.code} · ${t.capacity} seats</p>
                </div>
                <div class="flex items-center gap-2">
                    <span class="text-xs px-2 py-0.5 rounded-full ${t.status === 'occupied' ? 'bg-red-500/20 text-red-400' : 'bg-green-500/20 text-green-400'}">${t.status}</span>
                    <button onclick="DineIn.deleteTable('${t.id || t._id}', '${t.name}')"
                        class="p-1.5 text-red-400 hover:bg-red-500/20 rounded-lg transition-colors ${t.status === 'occupied' ? 'opacity-40 cursor-not-allowed' : ''}"
                        ${t.status === 'occupied' ? 'disabled' : ''}>
                        <span class="material-symbols-outlined text-sm">delete</span>
                    </button>
                </div>
            </div>`).join('');
    }

    async function addTable() {
        const name = document.getElementById('new-table-name').value.trim();
        const code = document.getElementById('new-table-code').value.trim().toUpperCase();
        if (!name || !code) { showToast('Name and code are required', 'error'); return; }

        try {
            await apiFetch('/tables', { method: 'POST', body: JSON.stringify({ name, code, capacity: 4 }) });
            document.getElementById('new-table-name').value = '';
            document.getElementById('new-table-code').value = '';
            showToast(`✅ "${name}" added`, 'success');
            await loadTables();
            renderTableManagerList();
        } catch (e) {
            showToast(e.message, 'error');
        }
    }

    async function deleteTable(id, name) {
        const confirmed = await window.showConfirm(`Delete "${name}"? This cannot be undone.`);
        if (!confirmed) return;
        try {
            await apiFetch(`/tables/${id}`, { method: 'DELETE' });
            showToast(`Deleted "${name}"`, 'success');
            await loadTables();
            renderTableManagerList();
        } catch (e) {
            showToast(e.message, 'error');
        }
    }

    // ═════════════════════════════════════════════
    // UTILITIES
    // ═════════════════════════════════════════════

    function formatCurrency(val) {
        return parseFloat(val || 0).toFixed(2);
    }

    let toastTimer;
    function showToast(msg, type = 'info') {
        const toast = document.getElementById('toast');
        const inner = document.getElementById('toast-inner');
        const colors = { success: 'bg-green-600', error: 'bg-red-600', warning: 'bg-amber-600', info: 'bg-slate-700' };
        inner.className = `px-5 py-3 rounded-xl text-white text-sm font-semibold shadow-2xl flex items-center gap-2 ${colors[type] || colors.info}`;
        inner.textContent = msg;
        toast.classList.remove('hidden');
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => toast.classList.add('hidden'), 3500);
    }

    // ─── Public API ───
    window.DineIn = {
        loadTables, openTable, closePanel,
        searchProducts, filterItems, selectCategory, renderMenuBrowser,
        addItem, changeQty, cancelItem, sendToKitchen, requestBill,
        openPayModal, closePayModal, setPaymentMethod, confirmPayAndClose, printReceiptPreview,
        openTableManager, addTable, deleteTable
    };

    window.addEventListener('SystemDataReady', () => {
        try {
            const s = window.EnhancedSecurity?.getSecureData('shop_settings');
            if (s && s.enableKitchen === false) kitchenEnabled = false;
        } catch (e) { }
        loadProducts();
        loadDineInTaxes();
        loadTables();
    });

    // ─── Boot ───
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }

})();
