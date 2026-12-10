/* Delivery board: one card per driver, orders counted from the pre-bill print
   until the invoice closes in the POS. Polls the server, never writes silently. */
(function () {
  const POLL_MS = 15000;
  const STUCK_MINUTES = 45;
  const state = { tickets: [], aged: [], windowHours: 12, timer: null, pollTimer: null, serverOffsetMs: 0, lastFetch: null };

  const lang = () => (localStorage.getItem('pos_language') || 'en');
  const L = (en, ar) => (lang() === 'ar' ? ar : en);
  const UNASSIGNED = () => L('Unassigned', 'غير معيّن');
  const CUR = () => L('EGP', 'ج.م');

  const now = () => Date.now() + state.serverOffsetMs;

  function elapsedMs(ticket) {
    const start = Date.parse(ticket.preBillAt);
    if (!Number.isFinite(start)) return 0;
    return Math.max(0, now() - start);
  }

  function fmtElapsed(ms) {
    const totalMinutes = Math.floor(ms / 60000);
    if (totalMinutes < 60) return L(`${totalMinutes}m`, `${totalMinutes} د`);
    const hours = Math.floor(totalMinutes / 60);
    const minutes = totalMinutes % 60;
    return L(`${hours}h ${String(minutes).padStart(2, '0')}m`, `${hours} س ${String(minutes).padStart(2, '0')} د`);
  }

  function money(v) {
    const n = Number(v) || 0;
    return n.toLocaleString(lang() === 'ar' ? 'ar-EG' : 'en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function escapeHtml(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function groupByDriver(tickets) {
    const groups = new Map();
    for (const t of tickets) {
      const key = (t.driverName || '').trim() || '__unassigned__';
      if (!groups.has(key)) groups.set(key, { driver: (t.driverName || '').trim() || UNASSIGNED(), unassigned: !(t.driverName || '').trim(), tickets: [] });
      groups.get(key).tickets.push(t);
    }
    return [...groups.values()].sort((a, b) => {
      if (a.unassigned !== b.unassigned) return a.unassigned ? 1 : -1;
      return a.driver.localeCompare(b.driver);
    });
  }

  function statusChip(ticket) {
    const ms = elapsedMs(ticket);
    const stuck = ms >= STUCK_MINUTES * 60000;
    const label = stuck ? L('Stuck', 'متأخر') : L('Active', 'جارٍ');
    const cls = stuck
      ? 'bg-rose-500/15 text-rose-300 border-rose-500/40'
      : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40';
    return `<span class="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${cls}">${label}</span>`;
  }

  /* A pre-bill older than the board window is still open and still blocks closing the
   * shift, so it is listed here with the same cancel action instead of being invisible. */
  function renderAged() {
    const root = document.getElementById('delivery-aged');
    if (!root) return;
    const list = state.aged || [];
    if (!list.length) { root.innerHTML = ''; root.classList.add('hidden'); return; }
    root.classList.remove('hidden');
    const hours = state.windowHours || 12;
    root.innerHTML = `
      <div class="rounded-2xl border border-amber-500/40 bg-amber-500/5 p-4">
        <div class="flex items-center gap-2">
          <span class="material-symbols-outlined text-amber-400">history</span>
          <h3 class="text-sm font-bold text-amber-200">${L(
            `Abandoned pre-bills, older than ${hours}h — they block closing the shift`,
            `تذاكر مبدئية قديمة، أقدم من ${hours} ساعة — بتمنع إقفال الشفت`
          )}</h3>
        </div>
        <p class="mt-1 text-xs text-slate-400">${L(
          'Cancel the one you do not need, then close the shift.',
          'الغِ اللي مش محتاجه، وبعدها اقفل الشفت.'
        )}</p>
        <ul class="mt-3 divide-y divide-slate-700/50">
          ${list.map(t => `
            <li class="flex items-center justify-between gap-3 py-2">
              <div class="min-w-0">
                <p class="truncate text-sm font-semibold text-slate-100">${escapeHtml((t.customer && t.customer.name) || L('No name', 'بدون اسم'))}</p>
                <p class="truncate text-xs text-slate-400">${escapeHtml((t.driverName || '').trim() || UNASSIGNED())} · ${money(t.total)} ${CUR()} · ${escapeHtml(fmtElapsed(elapsedMs(t)))}</p>
              </div>
              <button onclick="DeliveryBoard.cancelTicket('${t.id}')"
                class="shrink-0 rounded-lg border border-rose-500/40 px-2.5 py-1 text-[11px] font-semibold text-rose-300 hover:bg-rose-500/10">
                ${L('Cancel', 'إلغاء')}
              </button>
            </li>`).join('')}
        </ul>
      </div>`;
  }

  function render() {
    const root = document.getElementById('delivery-groups');
    if (!root) return;
    renderAged();
    const groups = groupByDriver(state.tickets);
    const emptyEl = document.getElementById('delivery-empty');
    const summaryEl = document.getElementById('delivery-summary');
    if (summaryEl) {
      const totalValue = state.tickets.reduce((s, t) => s + (Number(t.total) || 0), 0);
      summaryEl.textContent = L(
        `${state.tickets.length} active order(s) · ${money(totalValue)} ${CUR()}`,
        `${state.tickets.length} طلب نشط · ${money(totalValue)} ج.م`
      );
    }
    if (!groups.length) {
      root.innerHTML = '';
      if (emptyEl) emptyEl.classList.toggle('hidden', (state.aged || []).length > 0);
      return;
    }
    if (emptyEl) emptyEl.classList.add('hidden');

    root.innerHTML = groups.map((g, gi) => {
      const total = g.tickets.reduce((s, t) => s + (Number(t.total) || 0), 0);
      const worst = Math.max(...g.tickets.map(elapsedMs));
      const stuck = worst >= STUCK_MINUTES * 60000;
      return `
      <div class="rounded-2xl border ${stuck ? 'border-rose-500/50' : 'border-slate-700/70'} bg-slate-800/60 shadow-lg overflow-hidden">
        <div class="flex items-start justify-between gap-3 p-4 border-b border-slate-700/60">
          <div class="min-w-0">
            <div class="flex items-center gap-2">
              <span class="material-symbols-outlined text-amber-400">local_shipping</span>
              <h3 class="truncate text-base font-bold text-white">${escapeHtml(g.driver)}</h3>
            </div>
            <p class="mt-1 text-xs text-slate-400">
              ${L(`${g.tickets.length} order(s)`, `${g.tickets.length} طلب`)} · ${money(total)} ${CUR()}
            </p>
          </div>
          <button onclick="DeliveryBoard.openDriver(${gi})"
            class="shrink-0 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-1.5 text-xs font-semibold text-amber-300 hover:bg-amber-500/20">
            ${L('View', 'عرض')}
          </button>
        </div>
        <ul class="divide-y divide-slate-700/50">
          ${g.tickets.map(t => {
            const ms = elapsedMs(t);
            const isStuck = ms >= STUCK_MINUTES * 60000;
            return `
            <li class="p-3">
              <div class="flex items-center justify-between gap-2">
                <div class="min-w-0">
                  <p class="truncate text-sm font-semibold text-slate-100">${escapeHtml(t.customer && t.customer.name || L('Walk-in', 'عميل'))}</p>
                  <p class="truncate text-xs text-slate-400">${escapeHtml(t.customer && t.customer.address || L('No address', 'لا يوجد عنوان'))}</p>
                </div>
                <div class="shrink-0 text-right">
                  <div class="font-mono text-sm ${isStuck ? 'text-rose-400 font-bold animate-pulse' : 'text-emerald-300'}" data-ticket-elapsed="${t.id}">${fmtElapsed(ms)}</div>
                  <div class="mt-1">${statusChip(t)}</div>
                </div>
              </div>
              <div class="mt-2 flex items-center justify-between gap-2">
                <span class="text-xs text-slate-400">${money(t.total)} ${CUR()}</span>
                <div class="flex gap-2">
                  <a href="pos.html?ticket=${encodeURIComponent(t.id)}"
                     class="rounded-lg border border-slate-600 px-2.5 py-1 text-[11px] font-semibold text-slate-200 hover:bg-slate-700">
                    ${L('Open in POS', 'فتح في الكاشير')}
                  </a>
                  <button onclick="DeliveryBoard.cancelTicket('${t.id}')"
                     class="rounded-lg border border-rose-500/40 px-2.5 py-1 text-[11px] font-semibold text-rose-300 hover:bg-rose-500/10">
                    ${L('Cancel', 'إلغاء')}
                  </button>
                </div>
              </div>
            </li>`;
          }).join('')}
        </ul>
      </div>`;
    }).join('');
  }

  function tick() {
    for (const el of document.querySelectorAll('[data-ticket-elapsed]')) {
      const t = state.tickets.find(x => x.id === el.getAttribute('data-ticket-elapsed'));
      if (!t) continue;
      const ms = elapsedMs(t);
      el.textContent = fmtElapsed(ms);
      const stuck = ms >= STUCK_MINUTES * 60000;
      el.classList.toggle('text-rose-400', stuck);
      el.classList.toggle('font-bold', stuck);
      el.classList.toggle('animate-pulse', stuck);
      el.classList.toggle('text-emerald-300', !stuck);
    }
  }

  async function load() {
    syncLabels();
    try {
      const res = await window.apiFetch('/delivery');
      state.tickets = Array.isArray(res && res.tickets) ? res.tickets : [];
      state.aged = Array.isArray(res && res.aged) ? res.aged : [];
      if (res && res.windowHours) state.windowHours = res.windowHours;
      if (res && res.serverTime) state.serverOffsetMs = Date.parse(res.serverTime) - Date.now();
      state.lastFetch = new Date();
      const stamp = document.getElementById('delivery-updated');
      if (stamp) stamp.textContent = state.lastFetch.toLocaleTimeString(lang() === 'ar' ? 'ar-EG' : 'en-US');
      render();
    } catch (e) {
      const stamp = document.getElementById('delivery-updated');
      if (stamp) stamp.textContent = L('offline', 'غير متصل');
      console.error('delivery load failed', e);
    }
  }

  function openDriver(groupIndex) {
    const groups = groupByDriver(state.tickets);
    const g = groups[groupIndex];
    if (!g) return;
    const modal = document.getElementById('delivery-modal');
    const title = document.getElementById('delivery-modal-title');
    const body = document.getElementById('delivery-modal-body');
    if (!modal || !body) return;
    if (title) title.textContent = g.driver;
    body.innerHTML = g.tickets.map(t => {
      const ms = elapsedMs(t);
      const stuck = ms >= STUCK_MINUTES * 60000;
      const items = (t.items || []).map(i => `
        <li class="flex justify-between gap-3 border-b border-slate-700/40 py-1">
          <span class="text-slate-200">${i.qty}× ${escapeHtml(i.name)}${i.addons && i.addons.length ? `<span class="text-slate-400"> + ${i.addons.map(a => escapeHtml(a.name)).join(', ')}</span>` : ''}</span>
          <span class="shrink-0 font-mono text-slate-300">${money((Number(i.price) || 0) * (Number(i.qty) || 1))}</span>
        </li>`).join('');
      return `
      <div class="mb-4 rounded-xl border border-slate-700 bg-slate-800/60 p-4">
        <div class="flex items-start justify-between gap-3">
          <div>
            <p class="text-sm font-bold text-white">${escapeHtml(t.customer && t.customer.name || L('Walk-in', 'عميل'))}</p>
            <p class="text-xs text-slate-400">${escapeHtml(t.customer && t.customer.mobile || L('No phone', 'لا يوجد هاتف'))}</p>
            <p class="mt-1 text-xs text-slate-300">${escapeHtml(t.customer && t.customer.address || L('No address', 'لا يوجد عنوان'))}</p>
          </div>
          <div class="text-right">
            <div class="font-mono text-sm ${stuck ? 'font-bold text-rose-400' : 'text-emerald-300'}">${fmtElapsed(ms)}</div>
            <div class="mt-1">${statusChip(t)}</div>
          </div>
        </div>
        <ul class="mt-3 text-xs">${items}</ul>
        <div class="mt-2 flex items-center justify-between text-sm">
          <span class="text-slate-400">${L('Total', 'الإجمالي')}</span>
          <span class="font-bold text-white">${money(t.total)} ${CUR()}</span>
        </div>
        ${t.note ? `<p class="mt-2 rounded bg-slate-900/60 p-2 text-xs text-slate-300">${escapeHtml(t.note)}</p>` : ''}
        <p class="mt-2 text-[11px] text-slate-500">${L('Pre-bill printed', 'طُبعت الفاتورة المبدئية')} ${new Date(t.preBillAt).toLocaleString(lang() === 'ar' ? 'ar-EG' : 'en-US')}</p>
      </div>`;
    }).join('');
    modal.classList.remove('hidden');
    modal.classList.add('flex');
  }

  function closeModal() {
    const modal = document.getElementById('delivery-modal');
    if (!modal) return;
    modal.classList.add('hidden');
    modal.classList.remove('flex');
  }

  async function cancelTicket(id) {
    const ok = window.showConfirm
      ? await window.showConfirm(L('Cancel this delivery ticket? It leaves the board.', 'إلغاء تذكرة التوصيل؟ ستختفي من الشاشة.'))
      : confirm(L('Cancel this delivery ticket? It leaves the board.', 'إلغاء تذكرة التوصيل؟ ستختفي من الشاشة.'));
    if (!ok) return;
    try {
      await window.apiFetch(`/delivery/${id}/cancel`, { method: 'POST', body: JSON.stringify({}) });
      await load();
    } catch (e) {
      alert(e.message || 'Cancel failed');
    }
  }

  function syncLabels() {
    const set = (id, en, ar) => { const el = document.getElementById(id); if (el) el.textContent = L(en, ar); };
    set('hdr-title', 'Delivery', 'التوصيل');
    set('hdr-title-sm', 'Delivery', 'التوصيل');
    set('hdr-refresh', 'Refresh', 'تحديث');
    set('delivery-title', 'Delivery', 'التوصيل');
    set('delivery-updated-label', 'Updated', 'آخر تحديث');
    set('delivery-refresh-label', 'Refresh', 'تحديث');
    set('delivery-empty-text', 'No active delivery orders', 'لا توجد طلبات توصيل نشطة');
  }

  function start() {
    syncLabels();
    load();
    state.timer = setInterval(tick, 1000);
    state.pollTimer = setInterval(load, POLL_MS);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) load(); });
  }

  window.DeliveryBoard = { openDriver, closeModal, cancelTicket, refresh: load };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
