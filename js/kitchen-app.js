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
            const time = date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

            // Calculate Elapsed Time
            const minutesAgo = Math.floor((new Date() - date) / 60000);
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
            const timerHtml = `<div class="absolute top-2 right-2 text-xs font-mono font-bold ${timeColor} bg-slate-900/80 px-2 py-1 rounded backdrop-blur-sm border border-slate-700">${minutesAgo}m</div>`;

            // Preparing Status Badge
            const isPreparing = sale.kitchenStatus === 'preparing';
            const statusBadge = isPreparing ? `<div class="absolute top-10 right-2 text-[10px] font-bold bg-blue-500 text-white px-2 py-0.5 rounded shadow-sm animate-pulse">PREPARING</div>` : '';

            card.innerHTML = `
            <div class="bg-slate-750 px-4 py-3 border-b border-slate-700">
                <div class="flex items-center gap-2 mb-1">
                    <span class="font-bold text-amber-500 text-lg">#${sale.receiptNo || (sale._id || sale.id).slice(-4)}</span>
                    ${typeBadge}
                ${sale.isKitchenDraft ? `<strong style="display:block;color:#fbbf24">${sale.status === 'closed' ? 'مدفوع • لسه في المطبخ' : 'طلب غير مغلق • لا يحجز المخزون'}</strong>` : ''}
                </div>
                ${tableInfo}
                ${sale.note ? `<div class="mt-2 p-2 bg-red-900/30 border border-red-800 rounded text-xs text-red-200 font-bold italic">Note: ${fbText(sale.note)}</div>` : ''}
                ${timerHtml}
                ${statusBadge}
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
        // We need full order details. Depending on API, list might have it or we fetch single.
        // For now, let's assume we need to fetch or filter from current list.
        // Since list is local to loadKitchenOrders, we'll quickly re-fetch specific order or just use the list if we made it global.
        // Simplest: Fetch single order or reuse API. 
        // Strategy: We will fetch the specific order for printing to ensure fresh data.
        // Endpoint might not exist? We used /kitchen/orders (returns all).
        // Let's use /reports/receipt/:id if available or just find in DOM if we stored data.

        // BETTER: Let's fetch all active orders again and find it (since we don't have get-single yet and it's cheap)
        const kitchenOrders = await fetchKitchenDisplayOrders();
        const sale = kitchenOrders.find(s => (s._id || s.id) === saleId);

        if (!sale) {
            alert("Order not found or already completed.");
            return;
        }

        const ps = (window.getPrintSettings ? window.getPrintSettings() : { paperWidth: 80, station: '', printers: {} });

        // One ticket per station, each to that station's own printer. Nothing is
        // merged across stations, and an item whose category has no station is
        // kept rather than dropped.
        const products = JSON.parse(localStorage.getItem('products') || '[]');
        const groups = (window.groupItemsByStation
            ? window.groupItemsByStation(sale.items || [], products, ps)
            : [{ station: '', items: sale.items || [], categories: [] }]);

        // Unmapped items print where the operator is: they ride on this device's
        // station ticket when it has one, otherwise they get their own ticket.
        const unmappedGroups = groups.filter(g => !g.station);
        const jobs = groups.filter(g => g.station);
        if (unmappedGroups.length) {
            const host = ps.station ? jobs.find(j => j.station === ps.station) : null;
            if (host) {
                host.items = host.items.concat(unmappedGroups[0].items);
                host.categories = (host.categories || []).concat(unmappedGroups[0].categories);
            } else {
                jobs.push(unmappedGroups[0]);
            }
        }
        if (!jobs.length) {
            alert('This order has no items to print.');
            return;
        }

        const agentPaired = !!(window.PrintAgent && window.PrintAgent.isPaired());
        const printEverythingHere = !agentPaired && !ps.station;
        const notPrinted = [];
        let printedAny = false;

        for (const job of jobs) {
            const ticketSale = Object.assign({}, sale, {
                items: job.items,
                _unmappedNote: (job.categories || []).length ? job.categories.join(', ') : ''
            });
            const ticketPs = Object.assign({}, ps, { station: job.station });
            const html = generateKitchenTicketHtml(ticketSale, ticketPs);
            const printer = window.PrintAgent ? window.PrintAgent.printerFor('kitchen', job.station) : '';

            if (agentPaired && printer) {
                const res = await window.PrintAgent.printDocument(html, {
                    kind: 'kitchen', station: job.station, title: 'Kitchen ticket ' + (job.station || 'unmapped')
                });
                if (res && res.printed) { printedAny = true; continue; }
                notPrinted.push(job.station || 'items with no station');
                const why = window.PrintAgent.explain(res);
                if (why) window.PrintAgent.showBanner(why);
                continue;
            }

            const isThisDevice = printEverythingHere || (ps.station ? job.station === ps.station : !job.station);
            if (isThisDevice) {
                await printTicketViaDialog(html);
                printedAny = true;
            } else {
                notPrinted.push(job.station || 'items with no station');
            }
        }

        if (notPrinted.length) {
            alert('No printer on this computer for: ' + notPrinted.join(', ') +
                '.\nChoose a printer for each station in Admin > Printing, or set this device to print as one of those stations.');
        } else if (!printedAny) {
            alert('Nothing was printed.');
        }

    } catch (err) {
        console.error("Print Error:", err);
        alert("Failed to print ticket.");
    }
};

function generateKitchenTicketHtml(sale, ps) {
    const pset = ps || (window.getPrintSettings ? window.getPrintSettings() : { paperWidth: 80, contentWidthMm: 72, station: '' });
    const paperWidth = pset.paperWidth || 80;
    const contentWidth = pset.contentWidthMm || (paperWidth === 58 ? 48 : 72);
    const small = paperWidth === 58;
    const date = new Date(sale.date);
    const time = date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

    return `
    <html>
    <head>
        <title>Kitchen Ticket #${fbText(sale.receiptNo)}</title>
        <style>
            @page { size: ${paperWidth}mm 297mm; margin: 0; }
            body { font-family: 'Courier New', monospace; padding: 4px; width: ${contentWidth}mm; margin: 0 auto; color: #000; font-size: ${small ? 11 : 14}px; }
            .header { text-align: center; border-bottom: 2px dashed #000; padding-bottom: 10px; margin-bottom: 10px; }
            .title { font-size: 24px; font-weight: bold; display: block; }
            .meta { font-size: 14px; margin-top: 5px; }
            .item { display: flex; align-items: flex-start; margin-bottom: 10px; border-bottom: 1px solid #eee; padding-bottom: 5px; }
            .qty { font-size: 20px; font-weight: bold; width: 40px; }
            .details { flex: 1; }
            .name { font-size: 18px; font-weight: bold; }
            .note { font-size: 16px; font-weight: bold; background: #000; color: #fff; padding: 2px 4px; display: inline-block; margin-top: 2px; }
            .item-note { font-size: 14px; font-weight: bold; display: block; margin-top: 2px; text-decoration: underline;}
            .addons { font-size: 12px; margin-top: 2px; }
            .footer { border-top: 2px dashed #000; padding-top: 10px; margin-top: 10px; text-align: center; font-weight: bold; }
            .unmapped { font-size: ${small ? 9 : 11}px; margin-top: 4px; border: 1px dashed #000; display: inline-block; padding: 2px 4px; }
            .station { font-size: ${small ? 12 : 15}px; font-weight: bold; letter-spacing: 1px; margin-top: 4px; border: 2px solid #000; display: inline-block; padding: 2px 6px; }
            ${small ? `
            .title { font-size: 18px; }
            .meta { font-size: 11px; }
            .qty { font-size: 16px; width: 30px; }
            .name { font-size: 14px; }
            .note { font-size: 12px; }
            .item-note { font-size: 11px; }
            .addons { font-size: 10px; }` : ''}
        </style>
    </head>
    <body>
        <div class="header">
            <span class="title">KITCHEN TICKET</span>
            ${pset.station ? `<div class="station">STATION: ${fbText(pset.station)}</div>` : ''}
            ${sale._unmappedNote ? `<div class="unmapped">Includes categories with no station mapped: ${fbText(sale._unmappedNote)}</div>` : ''}
            ${sale.isKitchenDraft?(sale.status === 'closed' ? '<strong>PAID • KITCHEN COPY</strong>' : '<strong>UNPAID OPEN DRAFT • NOT A STOCK RESERVATION</strong>'):''}
            <div class="meta">
                #${fbText(sale.receiptNo)}<br>
                ${sale.tableName ? `Table: ${fbText(sale.tableName)}<br>` : ''}
                Server: ${fbText(sale.cashier || 'Staff')}<br>
                Time: ${time}
            </div>
            ${sale.note ? `<div class="note">NOTE: ${fbText(sale.note)}</div>` : ''}
        </div>

        <div class="items">
            ${sale.items.map(item => `
                <div class="item">
                    <div class="qty">${item.qty}</div>
                    <div class="details">
                        <div class="name">${fbText(item.name)}</div>
                        ${item.fromBundle ? `<div class="addons">من عرض: ${fbText(item.fromBundle)}</div>` : ''}
                        ${item.sizeName ? `<div>(${fbText(item.sizeName)})</div>` : ''}
                        ${item.note ? `<span class="item-note">** ${fbText(item.note)} **</span>` : ''}
                        ${item.addons && item.items ? '' : (item.addons || []).map(a => `<div class="addons">+ ${fbText(a.name)}</div>`).join('')}
                    </div>
                </div>
            `).join('')}
        </div>

        <div class="footer">
            END OF TICKET
        </div>
    </body>
    </html>
    `;
}

async function fetchKitchenDisplayOrders(){
 const [sales,drafts]=await Promise.all([window.apiFetch('/kitchen/orders?drafts=1'),window.apiFetch('/kitchen-drafts?kitchen=1')]);
 return [...sales,...drafts.filter(d=>d.kitchenStatus!=='ready').map(d=>({...d,id:'DRAFT:'+d.id,receiptNo:'KOT-'+d.id.slice(-8),date:d.sentAt,cashier:d.openedBy,isKitchenDraft:true}))];
}
