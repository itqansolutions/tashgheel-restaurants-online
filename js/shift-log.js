/* The shift log.
 *
 * This list used to sit inside the settings screen, which is not where a manager looks
 * for it. It lives with the reports now: one list, one place, so there is no second copy
 * to drift. Each row carries the shift's number, which is what someone comparing two
 * shifts looks for first, and opens the same report the admin screen prints.
 */
(function () {
  const isAr = () => (localStorage.getItem('pos_language') || 'en') === 'ar';
  const T = (en, ar) => (isAr() ? ar : en);
  const money = (v) => (Number(v) || 0).toFixed(2);
  const when = (iso) => (iso ? new Date(iso).toLocaleString(isAr() ? 'ar-EG' : undefined) : '—');

  window.loadShiftLog = async function () {
    const body = document.getElementById('shift-log-table-body');
    if (!body) return;
    const cols = 10;
    body.innerHTML = `<tr><td colspan="${cols}" class="px-4 py-8 text-center text-slate-400">${T('Loading shifts...', 'بيتحمّل سجل الورديات...')}</td></tr>`;
    try {
      const shifts = await window.apiFetch('/shifts/history');
      if (!Array.isArray(shifts) || shifts.length === 0) {
        body.innerHTML = `<tr><td colspan="${cols}" class="px-4 py-8 text-center text-slate-400">${T('No shifts yet.', 'مفيش ورديات لسه.')}</td></tr>`;
        return;
      }
      body.innerHTML = '';
      shifts.forEach((shift) => {
        const number = shift.shiftNumber ? `#${shift.shiftNumber}` : '—';
        const cashier = (shift.cashier && (shift.cashier.fullName || shift.cashier.username)) || '—';
        const closed = shift.closedAt
          ? when(shift.closedAt)
          : `<span class="px-2 py-0.5 rounded-full bg-green-100 text-green-700 text-[10px] font-bold">${T('open', 'مفتوحة')}</span>`;
        let diff = '—';
        if (shift.closedAt) {
          const d = Number(shift.difference) || 0;
          const colour = Math.abs(d) < 0.005 ? 'text-green-600' : 'text-red-600';
          diff = `<span class="${colour} font-semibold">${d.toFixed(2)}</span>`;
        }
        const row = document.createElement('tr');
        row.className = 'hover:bg-slate-50 transition-colors';
        row.innerHTML = `
          <td class="px-4 py-3 font-mono font-semibold text-slate-800">${number}</td>
          <td class="px-4 py-3 font-semibold text-slate-800">${cashier}</td>
          <td class="px-4 py-3 whitespace-nowrap">${when(shift.openedAt)}</td>
          <td class="px-4 py-3 whitespace-nowrap">${closed}</td>
          <td class="px-4 py-3 text-right font-mono">${money(shift.openingCash)}</td>
          <td class="px-4 py-3 text-right font-mono">${money(shift.expectedCash)}</td>
          <td class="px-4 py-3 text-right font-mono">${shift.closedAt ? money(shift.closingCash) : '—'}</td>
          <td class="px-4 py-3 text-right font-mono">${diff}</td>
          <td class="px-4 py-3 max-w-[200px] truncate" title="${shift.notes || ''}">${shift.notes || ''}</td>
          <td class="px-4 py-3 text-center">
            <button type="button" onclick="openShiftLogReport('${shift.id}')"
              class="text-[11px] font-bold px-2.5 py-1 rounded-lg bg-blue-50 text-blue-700 hover:bg-blue-100 whitespace-nowrap">${T('Report', 'تقرير')}</button>
          </td>`;
        body.appendChild(row);
      });
    } catch (e) {
      console.error('Failed to load the shift log:', e);
      body.innerHTML = `<tr><td colspan="${cols}" class="px-4 py-8 text-center text-rose-500 font-semibold">${T('Failed to load shifts', 'سجل الورديات ما اتحمّلش')}: ${e.message}</td></tr>`;
    }
  };

  /* The report for one shift, printed from the same renderer the till uses when it closes.
   * The log lives on the reports page, which does not carry the admin screen's modal, so
   * this fetches the shift's own summary and hands it straight to the printer. */
  window.openShiftLogReport = async function (shiftId) {
    try {
      const summary = await window.apiFetch('/shifts/' + shiftId + '/summary');
      if (!summary || !summary.totals) throw new Error('no summary');
      const html = window.renderShiftReportHtml(summary);
      if (!html) throw new Error('nothing to print');
      if (window.printHtml) window.printHtml(html, { kind: 'report', title: T('Shift closing report', 'تقرير إغلاق وردية') });
    } catch (e) {
      console.error('Could not open the shift report:', e);
      alert(T('Could not open that shift report.', 'تقرير الوردية ده ما اتفتحش.'));
    }
  };
})();
