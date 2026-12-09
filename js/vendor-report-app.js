/**
 * Vendor Report Logic
 */
window.currentPage = 'vendor-report';

function vrLang() { return localStorage.getItem('pos_language') === 'ar' ? 'ar' : 'en'; }

// The page labels are bilingual on purpose, so Arabic mode shows Arabic first.
const VR_T = {
    en: {
        colVendor: 'Vendor / المورد', colMobile: 'Mobile / الموبايل', colPurchases: 'Purchases / المشتريات',
        colPaid: 'Paid / المدفوع', colBalance: 'Balance / الرصيد', colStatus: 'Status / الحالة',
        colDate: 'Date / التاريخ', colAmount: 'Amount / المبلغ', colNotes: 'Notes / ملاحظات',
        due: 'Due', overpaid: 'Overpaid', settled: 'Settled',
        noVendors: 'No vendors found.', noPayments: 'No payments recorded.',
        loadError: 'Could not load vendors. Try again. / تعذر تحميل الموردين',
        filterShowing: 'Showing one vendor:', filterAll: 'Show all vendors', na: 'N/A',
        title: 'Vendor Financial Report', unknownVendor: 'Vendor not found'
    },
    ar: {
        colVendor: 'المورد / Vendor', colMobile: 'الموبايل / Mobile', colPurchases: 'المشتريات / Purchases',
        colPaid: 'المدفوع / Paid', colBalance: 'الرصيد / Balance', colStatus: 'الحالة / Status',
        colDate: 'التاريخ / Date', colAmount: 'المبلغ / Amount', colNotes: 'ملاحظات / Notes',
        due: 'مستحق', overpaid: 'مدفوع زيادة', settled: 'خالص',
        noVendors: 'لا يوجد موردين.', noPayments: 'لا يوجد مدفوعات مسجلة.',
        loadError: 'تعذر تحميل الموردين. حاول تاني.',
        filterShowing: 'عرض مورد واحد:', filterAll: 'عرض كل الموردين', na: 'غير مسجل',
        title: 'التقرير المالي للموردين', unknownVendor: 'المورد غير موجود'
    }
};

function vrEsc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

// Live data from the server: vendor balance is Vendor.credit, purchases and payments come from the ledger.
// A ?vendor=<id> in the address narrows the page to that one vendor (the Details link on the summary page).
async function renderVendorReport() {
    const T = VR_T[vrLang()];
    document.title = T.title;
    const detailsTable = document.getElementById('vendorDetailsTable');
    const historyTable = document.getElementById('paymentHistoryTable');
    const filterBar = document.getElementById('vendorFilterBar');
    const vendorId = new URLSearchParams(window.location.search).get('vendor');
    let vendors;
    try {
        vendors = await window.apiFetch('/parties/vendors');
        if (!Array.isArray(vendors)) throw new Error('bad response');
    } catch (e) {
        if (detailsTable) detailsTable.innerHTML = '<tr><td colspan="6" style="text-align:center;color:#b91c1c;">' + vrEsc(T.loadError) + '</td></tr>';
        return;
    }
    const allVendors = vendors;
    if (vendorId) vendors = vendors.filter(v => String(v.id) === String(vendorId));
    const ledgers = await Promise.all(vendors.map(async v => {
        try { const tx = await window.apiFetch('/parties/vendors/' + v.id + '/transactions'); return Array.isArray(tx) ? tx : []; }
        catch (e) { return []; }
    }));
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
        return { vendor, totalPurchases, paid, balance, status: balance > 0 ? T.due : balance < 0 ? T.overpaid : T.settled };
    });
    document.getElementById('totalDebt').textContent = totalDebt.toFixed(2);
    document.getElementById('totalPaid').textContent = totalPaid.toFixed(2);
    document.getElementById('vendorCount').textContent = activeVendors;

    if (filterBar) {
        if (vendorId) {
            const name = vendors.length ? vendors[0].name : T.unknownVendor;
            filterBar.innerHTML = '<div class="card" style="margin-bottom:15px;"><div class="card-body" style="display:flex;gap:12px;align-items:center;flex-wrap:wrap;">' +
                '<strong>' + vrEsc(T.filterShowing) + ' ' + vrEsc(name) + '</strong>' +
                '<a class="btn btn-sm" href="vendor-report.html">' + vrEsc(T.filterAll) + '</a></div></div>';
            filterBar.style.display = '';
        } else {
            filterBar.innerHTML = '';
            filterBar.style.display = 'none';
        }
    }

    detailsTable.innerHTML = stats.length ? stats.map(stat => {
        const c = stat.balance > 0 ? '#e74c3c' : stat.balance < 0 ? '#f39c12' : '#27ae60';
        return '<tr><td data-label="' + vrEsc(T.colVendor) + '"><strong>' + vrEsc(stat.vendor.name) + '</strong></td>' +
            '<td data-label="' + vrEsc(T.colMobile) + '">' + vrEsc(stat.vendor.mobile || T.na) + '</td>' +
            '<td data-label="' + vrEsc(T.colPurchases) + '">' + stat.totalPurchases.toFixed(2) + '</td>' +
            '<td data-label="' + vrEsc(T.colPaid) + '" style="color:#27ae60;">' + stat.paid.toFixed(2) + '</td>' +
            '<td data-label="' + vrEsc(T.colBalance) + '" style="color:' + c + '; font-weight:bold;">' + Math.abs(stat.balance).toFixed(2) + '</td>' +
            '<td data-label="' + vrEsc(T.colStatus) + '"><span style="background:' + c + ';color:white;padding:3px 8px;border-radius:4px;font-size:0.85em;">' + stat.status + '</span></td></tr>';
    }).join('') : '<tr><td colspan="6" style="text-align:center;">' + vrEsc(T.noVendors) + '</td></tr>';

    allPayments.sort((a, b) => new Date(b.date) - new Date(a.date));
    historyTable.innerHTML = allPayments.length ? allPayments.map(p =>
        '<tr><td data-label="' + vrEsc(T.colDate) + '">' + vrEsc(String(p.date || '').slice(0, 10)) + '</td>' +
        '<td data-label="' + vrEsc(T.colVendor) + '">' + vrEsc(p.vendorName) + '</td>' +
        '<td data-label="' + vrEsc(T.colAmount) + '" style="color:#27ae60;font-weight:bold;">' + (Number(p.amount) || 0).toFixed(2) + '</td>' +
        '<td data-label="' + vrEsc(T.colNotes) + '">' + vrEsc(p.notes || '-') + '</td></tr>'
    ).join('') : '<tr><td colspan="4" style="text-align:center;">' + vrEsc(T.noPayments) + '</td></tr>';
}

document.addEventListener('DOMContentLoaded', renderVendorReport);
window.addEventListener('languageChanged', renderVendorReport);

// setLanguage comes from translations.js. A local copy that reloads the page made this page reload forever.
