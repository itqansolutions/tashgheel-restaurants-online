// Vendor Summary Report Logic
window.currentPage = 'vendor-summary';

function vsLang() { return localStorage.getItem('pos_language') === 'ar' ? 'ar' : 'en'; }

const VS_T = {
    en: {
        loading: 'Loading...', loadError: 'Could not load vendors. Try again.', noVendors: 'No vendors found',
        colVendor: 'Vendor', colPurchases: 'Purchases', colPayments: 'Payments', colBalance: 'Balance', colActions: 'Actions',
        details: 'Details', mismatch: 'Balance differs from purchases minus payments in the ledger (older entries).',
        title: 'Vendor Summary Report'
    },
    ar: {
        loading: 'جارٍ التحميل...', loadError: 'تعذر تحميل الموردين. حاول تاني.', noVendors: 'لا يوجد موردين',
        colVendor: 'المورد', colPurchases: 'المشتريات', colPayments: 'المدفوعات', colBalance: 'الرصيد', colActions: 'إجراءات',
        details: 'التفاصيل', mismatch: 'الرصيد مختلف عن المشتريات ناقص المدفوعات في السجل (قيود قديمة).',
        title: 'ملخص الموردين'
    }
};

function vsEsc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

// Reads the live vendor list and each vendor's ledger from the server (the old version read a stale
// browser cache, so it showed vendors that no longer exist and zero purchases).
async function loadVendorSummary() {
    const T = VS_T[vsLang()];
    document.title = T.title;
    const tbody = document.getElementById('vendorSummaryBody');
    tbody.innerHTML = '<tr><td colspan="5" style="text-align:center;">' + vsEsc(T.loading) + '</td></tr>';
    let vendors;
    try {
        vendors = await window.apiFetch('/parties/vendors');
        if (!Array.isArray(vendors)) throw new Error('bad response');
    } catch (e) {
        tbody.innerHTML = '<tr><td colspan="5" style="text-align:center;color:#b91c1c;">' + vsEsc(T.loadError) + '</td></tr>';
        return;
    }
    const ledgers = await Promise.all(vendors.map(async v => {
        try { const tx = await window.apiFetch('/parties/vendors/' + v.id + '/transactions'); return Array.isArray(tx) ? tx : null; }
        catch (e) { return null; }
    }));
    let totalPurchases = 0, totalPayments = 0, totalBalance = 0;
    const rows = vendors.map((vendor, idx) => {
        const tx = ledgers[idx];
        const sum = type => (tx || []).filter(t => t.type === type).reduce((a, t) => a + (Number(t.amount) || 0), 0);
        const purchases = sum('purchase'), payments = sum('payment');
        const balance = Number(vendor.credit) || 0;
        totalPurchases += purchases; totalPayments += payments; totalBalance += balance;
        const mismatch = tx && Math.abs((purchases - payments) - balance) > 0.005;
        return { vendor, purchases, payments, balance, failed: !tx, mismatch };
    });
    document.getElementById('totalPurchases').textContent = totalPurchases.toFixed(2);
    document.getElementById('totalPayments').textContent = totalPayments.toFixed(2);
    document.getElementById('currentBalance').textContent = totalBalance.toFixed(2);
    if (!rows.length) {
        tbody.innerHTML = '<tr><td colspan="5" style="text-align:center;">' + vsEsc(T.noVendors) + '</td></tr>';
        return;
    }
    tbody.innerHTML = rows.map(r => '<tr>' +
        '<td data-label="' + vsEsc(T.colVendor) + '"><strong>' + vsEsc(r.vendor.name) + '</strong></td>' +
        '<td class="purchase" data-label="' + vsEsc(T.colPurchases) + '"><span dir="ltr">' + (r.failed ? '?' : '+' + r.purchases.toFixed(2)) + '</span></td>' +
        '<td class="payment" data-label="' + vsEsc(T.colPayments) + '"><span dir="ltr">' + (r.failed ? '?' : '-' + r.payments.toFixed(2)) + '</span></td>' +
        '<td data-label="' + vsEsc(T.colBalance) + '"><strong dir="ltr">' + r.balance.toFixed(2) + '</strong>' +
        (r.mismatch ? ' <span title="' + vsEsc(T.mismatch) + '">⚠</span>' : '') + '</td>' +
        '<td data-label="' + vsEsc(T.colActions) + '"><a class="btn btn-sm btn-info" href="vendor-report.html?vendor=' + encodeURIComponent(r.vendor.id) + '">📄 ' + vsEsc(T.details) + '</a></td>' +
        '</tr>').join('');
}

document.addEventListener('DOMContentLoaded', loadVendorSummary);
window.addEventListener('languageChanged', loadVendorSummary);

function handleLogout() {
    const ar = vsLang() === 'ar';
    if (confirm(ar ? 'متأكد إنك عايز تسجل خروج؟' : 'Are you sure you want to logout?')) {
        if (typeof logout === 'function') {
            logout();
        } else {
            localStorage.removeItem('currentUser');
            window.location.href = 'index.html';
        }
    }
}
