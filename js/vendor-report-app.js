/**
 * Vendor Report Logic
 */
window.currentPage = 'vendor-report';

document.addEventListener('DOMContentLoaded', () => {
    // REMOVED: Legacy session check - auth.js handles this via cookies
    // if (!window.isSessionValid()) {
    //     window.location.href = 'index.html';
    //     return;
    // }

    renderVendorReport();
});

function vrEsc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

// Live data from the server: vendor balance is Vendor.credit, purchases and payments come from the ledger.
async function renderVendorReport() {
    const detailsTable = document.getElementById('vendorDetailsTable');
    const historyTable = document.getElementById('paymentHistoryTable');
    let vendors;
    try {
        vendors = await window.apiFetch('/parties/vendors');
        if (!Array.isArray(vendors)) throw new Error('bad response');
    } catch (e) {
        detailsTable.innerHTML = '<tr><td colspan="6" style="text-align:center;color:#b91c1c;">Could not load vendors. Try again. / تعذر تحميل الموردين</td></tr>';
        return;
    }
    const ledgers = await Promise.all(vendors.map(async v => {
        try { const tx = await window.apiFetch('/parties/vendors/' + v.id + '/transactions'); return Array.isArray(tx) ? tx : []; }
        catch (e) { return []; }
    }));
    const ar = localStorage.getItem('pos_language') === 'ar';
    let totalDebt = 0, totalPaid = 0, activeVendors = 0;
    const allPayments = [];
    const stats = vendors.map((vendor, idx) => {
        const tx = ledgers[idx];
        const sum = type => tx.filter(t => t.type === type).reduce((a, t) => a + (parseFloat(t.amount) || 0), 0);
        const totalPurchases = sum('purchase'), paid = sum('payment');
        const balance = parseFloat(vendor.credit) || 0;
        if (balance > 0) { totalDebt += balance; activeVendors++; }
        totalPaid += paid;
        tx.filter(t => t.type === 'payment').forEach(t => allPayments.push({ ...t, vendorName: vendor.name }));
        return { vendor, totalPurchases, paid, balance, status: balance > 0 ? (ar ? 'مستحق' : 'Due') : balance < 0 ? (ar ? 'مدفوع زيادة' : 'Overpaid') : (ar ? 'خالص' : 'Settled') };
    });
    document.getElementById('totalDebt').textContent = totalDebt.toFixed(2);
    document.getElementById('totalPaid').textContent = totalPaid.toFixed(2);
    document.getElementById('vendorCount').textContent = activeVendors;

    detailsTable.innerHTML = stats.length ? stats.map(stat => {
        const c = stat.balance > 0 ? '#e74c3c' : stat.balance < 0 ? '#f39c12' : '#27ae60';
        return '<tr><td data-label="Vendor / المورد"><strong>' + vrEsc(stat.vendor.name) + '</strong></td><td data-label="Mobile / الموبايل">' + vrEsc(stat.vendor.mobile || 'N/A') + '</td>' +
            '<td data-label="Purchases / المشتريات">' + stat.totalPurchases.toFixed(2) + '</td><td style="color:#27ae60;">' + stat.paid.toFixed(2) + '</td>' +
            '<td data-label="Balance / الرصيد" style="color:' + c + '; font-weight:bold;">' + Math.abs(stat.balance).toFixed(2) + '</td>' +
            '<td data-label="Status / الحالة"><span style="background:' + c + ';color:white;padding:3px 8px;border-radius:4px;font-size:0.85em;">' + stat.status + '</span></td></tr>';
    }).join('') : '<tr><td colspan="6" style="text-align:center;">No vendors found.</td></tr>';

    allPayments.sort((a, b) => new Date(b.date) - new Date(a.date));
    historyTable.innerHTML = allPayments.length ? allPayments.map(p =>
        '<tr><td data-label="Date / التاريخ">' + vrEsc(String(p.date || '').slice(0, 10)) + '</td><td data-label="Vendor / المورد">' + vrEsc(p.vendorName) + '</td>' +
        '<td data-label="Amount / المبلغ" style="color:#27ae60;font-weight:bold;">' + (Number(p.amount) || 0).toFixed(2) + '</td><td data-label="Notes / ملاحظات">' + vrEsc(p.notes || '-') + '</td></tr>'
    ).join('') : '<tr><td colspan="4" style="text-align:center;">No payments recorded.</td></tr>';
}

// setLanguage comes from translations.js. A local copy that reloads the page made this page reload forever.
