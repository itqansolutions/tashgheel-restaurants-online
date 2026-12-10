const fbText=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

window.currentPage = 'orders';
document.addEventListener('DOMContentLoaded', () => {
    loadKitchenOrders();
    // Auto-refresh every 10 seconds (User requested fast updates)
    setInterval(loadKitchenOrders, 10000);
});

async function loadKitchenOrders() {
    const grid = document.getElementById('kitchen-grid');
    if (!grid) return;

    try {
        // 1. Fetch Sales from Server (Real-time)
        const kitchenOrders = await fetchKitchenDisplayOrders();

        if (!kitchenOrders || !Array.isArray(kitchenOrders)) {
            console.error("Failed to load kitchen orders");
            return;
        }

        grid.innerHTML = '';

        if (kitchenOrders.length === 0) {
            grid.innerHTML = `
            <div class="col-span-full flex flex-col items-center justify-center p-20 text-slate-600 opacity-50">
                <span class="material-symbols-outlined text-6xl mb-4">check_circle</span>
                <p class="text-xl font-medium">All orders completed!</p>
                <p class="text-sm">Waiting for new orders...</p>
            </div>`;
            return;
        }

        kitchenOrders.forEach(sale => {
            const date = new Date(sale.date);
            const time = window.formatClockTime(date);

            // Calculate Elapsed Time
            const minutesAgo = Math.max(0, Math.floor((new Date() - date) / 60000));
            let timeColor = 'text-slate-400';
            if (minutesAgo > 15) timeColor = 'text-red-400';
            else if (minutesAgo > 5) timeColor = 'text-amber-400';

            // Order Type Badge
            let typeBadge = '';
            if (sale.orderType === 'dine_in') typeBadge = `<span class="bg-blue-900/50 text-blue-300 px-2 py-0.5 rounded text-xs border border-blue-800">Dine In</span>`;
            if (sale.orderType === 'delivery') typeBadge = `<span class="bg-purple-900/50 text-purple-300 px-2 py-0.5 rounded text-xs border border-purple-800">Delivery</span>`;
            if (sale.orderType === 'take_away') typeBadge = `<span class="bg-orange-900/50 text-orange-300 px-2 py-0.5 rounded text-xs border border-orange-800">Take Away</span>`;

            // Table Info
            let tableInfo = '';
            if (sale.tableId) tableInfo = `<div class="text-xs text-slate-400 mt-1">Table: <span class="text-white font-bold">${fbText(sale.tableName)}</span></div>`;

            const card = document.createElement('div');
            card.className = 'bg-slate-800 border border-slate-700 rounded-xl overflow-hidden shadow-lg flex flex-col animate-fade-in relative';
            card.id = `card-${sale._id || sale.id}`; // Use server _id if available

            // Timer Badge
            const timerHtml = `<div class="text-xs font-mono font-bold ${timeColor} bg-slate-900/80 px-2 py-1 rounded backdrop-blur-sm border border-slate-700 whitespace-nowrap">${humanAge(minutesAgo)}</div>`;

            // Preparing Status Badge
            const isPreparing = sale.kitchenStatus === 'preparing';
            const statusBadge = isPreparing ? `<div class="text-[10px] font-bold bg-blue-500 text-white px-2 py-0.5 rounded shadow-sm animate-pulse whitespace-nowrap">PREPARING</div>` : '';

            card.innerHTML = `
            <div class="bg-slate-750 px-4 py-3 border-b border-slate-700">
                <!-- The number and the age badge used to be pinned to the same corner and
                     covered each other. They share the line now: the number and its type
                     take the start side, the age and the status take the end side. -->
                <div class="flex items-start justify-between gap-2">
                    <div class="min-w-0 flex flex-col">
                        <div class="flex items-center gap-2 mb-1 flex-wrap">
                            <span class="font-bold text-amber-500 text-lg whitespace-nowrap">${window.formatOrderNo(sale.receiptNo) || '—'}</span>
                            ${typeBadge}
                        </div>
                        ${sale.isKitchenDraft ? `<strong style="display:block;color:#fbbf24">${sale.status === 'closed' ? 'مدفوع • لسه في المطبخ' : 'طلب غير مغلق • لا يحجز المخزون'}</strong>` : ''}
                        ${tableInfo}
                    </div>
                    <div class="shrink-0 flex flex-col items-end gap-1">
                        ${timerHtml}
                        ${statusBadge}
                    </div>
                </div>
                ${sale.note ? `<div class="mt-2 p-2 bg-red-900/30 border border-red-800 rounded text-xs text-red-200 font-bold italic">Note: ${fbText(sale.note)}</div>` : ''}
                <div class="text-[10px] text-slate-500 mt-1">${time}</div>
            </div>
            
            <ul class="p-4 space-y-3 flex-1 overflow-y-auto min-h-[150px]">
                ${sale.items.map(item => `
                    <li class="flex flex-col border-b border-slate-700/50 pb-2 last:border-0 last:pb-0">
                        <div class="flex justify-between items-start">
                             <span class="text-slate-200 font-medium text-sm leading-tight">${fbText(item.name)}</span>
                             <span class="font-bold text-slate-900 bg-amber-500 px-2 py-0.5 rounded text-sm shrink-0 ml-2">${item.qty}</span>
                        </div>
                        ${item.note ? `<span class="text-[11px] text-red-300 italic mt-0.5 ml-2">◦ ${fbText(item.note)}</span>` : ''}
                    </li>
                `).join('')}
            </ul>

            <div class="p-3 bg-slate-750 border-t border-slate-700 flex gap-2">
                 <button onclick="printKitchenTicket('${sale._id || sale.id}')" 
                    class="flex-1 py-3 bg-slate-600 hover:bg-slate-500 text-white font-bold rounded-lg transition-all flex items-center justify-center gap-2 border border-slate-500 hover:border-slate-400">
                    <span class="material-symbols-outlined">print</span>
                    <span>Print</span>
                 </button>
                 <button onclick="completeOrder('${sale._id || sale.id}')" 
                    class="flex-1 py-3 bg-green-600 hover:bg-green-500 text-white font-bold rounded-lg transition-all flex items-center justify-center gap-2 shadow-lg hover:shadow-green-500/20 active:scale-95">
                    <span class="material-symbols-outlined">check</span>
                    <span>Complete</span>
                 </button>
            </div>
        `;
            grid.appendChild(card);
        });

    } catch (err) {
        console.error("Error loading kitchen orders:", err);
    }
}

window.completeOrder = async function (saleId) {
    if (!confirm('Mark this order as complete?')) return;

    try {
        // Use API to complete order
        const result = saleId.startsWith('DRAFT:') ? await window.apiFetch('/kitchen-drafts/'+saleId.slice(6)+'/status', {method:'POST',body:JSON.stringify({status:'ready'})}) : await window.apiFetch(`/kitchen/complete/${saleId}`, {method:'POST'});

        if (result && result.success) {
            // Remove card from UI immediately for responsiveness
            const card = document.getElementById(`card-${saleId}`);
            if (card) {
                card.style.opacity = '0';
                setTimeout(() => card.remove(), 300);
            }

            // Refresh full list shortly after
            setTimeout(loadKitchenOrders, 500);

            // Toast
            const isDelivery = result.status === 'out_for_delivery';
            const toast = document.createElement('div');
            toast.className = 'fixed bottom-5 right-5 bg-green-600 text-white px-4 py-2 rounded-lg shadow-lg z-50 font-bold flex items-center gap-2';
            toast.innerHTML = isDelivery 
                ? '<span class="material-symbols-outlined">local_shipping</span> Order Out for Delivery'
                : '<span class="material-symbols-outlined">check_circle</span> Order Ready';
            document.body.appendChild(toast);
            setTimeout(() => toast.remove(), 2000);
        } else {
            alert('Failed to complete order. Server error.');
        }
    } catch (err) {
        console.error("Error completing order:", err);
        if (err && err.status === 403) {
            const info = window.pageRefusalInfo ? window.pageRefusalInfo('kitchen.html') : null;
            alert(info ? info.text : 'The Kitchen screen is not on your account. Ask the manager if you need it.');
            return;
        }
        alert('Error completing order: ' + err.message);
    }
};

// ===================== KITCHEN PRINTING =====================

// Fallback used when the print agent is not available on this PC: the old
// browser-dialog path, wrapped so several station tickets can be sent in turn.
function printTicketViaDialog(html) {
    return new Promise((resolve) => {
        const w = window.open('', '_blank', 'width=400,height=600');
        if (!w) { resolve(); return; }
        w.document.write(html);
        w.document.close();
        w.focus();
        setTimeout(() => {
            try { w.print(); w.close(); } catch (e) { console.error('Print failed:', e); }
            resolve();
        }, 500);
    });
}

window.printKitchenTicket = async function (saleId) {
    try {
        // The card list is the freshest source; re-read it so the ticket shows
        // what the kitchen has now rather than what it had when the page loaded.
        const kitchenOrders = await fetchKitchenDisplayOrders();
        const sale = kitchenOrders.find(s => (s._id || s.id) === saleId);
        if (!sale) {
            alert("Order not found or already completed.");
            return;
        }
        if (!(sale.items || []).length) {
            alert('This order has no items to print.');
            return;
        }
        // The same ticket the POS prints when an order is sent: one per station,
        // each on that station's own printer.
        const summary = await window.printKitchenTickets(sale, {});
        const why = window.kitchenPrintMessage ? window.kitchenPrintMessage(summary) : '';
        if (why) alert(why);
    } catch (err) {
        console.error("Print Error:", err);
        alert("Failed to print ticket.");
    }
};

function generateKitchenTicketHtml(sale, ps) {
    return window.buildKitchenTicketHtml(sale, ps);
}

// An age a cook can read: 4m, 2h 05m, 1d 3h, and never a six-digit minute count.
function humanAge(minutes){
  const m = Math.max(0, Math.floor(Number(minutes) || 0));
  const ar = (function(){ try { return (localStorage.getItem('pos_language')||'en')==='ar'; } catch(e){ return false; } })();
  const day = ar ? 'ي' : 'd', hour = ar ? 'س' : 'h', min = ar ? 'د' : 'm';
  if (m < 60) return m + min;
  if (m < 24 * 60) { const h = Math.floor(m / 60), mm = m % 60; return h + hour + (mm ? ' ' + String(mm).padStart(2, '0') + min : ''); }
  const d = Math.floor(m / (24 * 60)), h = Math.floor((m % (24 * 60)) / 60);
  if (d > 3) return ar ? 'أكتر من 3 أيام' : 'over 3 days';
  return d + day + (h ? ' ' + h + hour : '');
}

async function fetchKitchenDisplayOrders(){
 const [sales,drafts]=await Promise.all([window.apiFetch('/kitchen/orders?drafts=1&hours=12'),window.apiFetch('/kitchen-drafts?kitchen=1&hours=12')]);
 return [...sales,...drafts.filter(d=>d.kitchenStatus!=='ready').map(d=>({...d,id:'DRAFT:'+d.id,receiptNo:d.orderNo||('KOT-'+d.id.slice(-8)),date:d.sentAt,cashier:d.openedBy,isKitchenDraft:true}))];
}
