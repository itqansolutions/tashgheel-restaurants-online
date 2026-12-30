// Locale-independent add-on category detection (see js/addon-category.js).
// Reuse the shared matcher when loaded; never re-declare it (a same-named top-level
// function overwrites the global and then delegates to itself -> infinite recursion).
var isAddonCategory = window.isAddonCategory || function (name) {
    return /add-?ons?|extras?|اضافات|اضافه/i.test(String(name || ''));
};
// POS JS with salesman support and fixed receipt printing (final version)
// ===================== MOBILE UI LOGIC =====================
/* The phone sheet shows on narrow screens and on short landscape phones: the
 * same two cases the stylesheet uses. A desktop window matches neither. */
window.isPhoneCartViewport = function () {
  return window.matchMedia('(max-width: 767px), (max-width: 1024px) and (max-height: 500px)').matches;
};

window.toggleCart = function () {
  const cart = document.getElementById('cartSidebar');
  if (!cart) return;

  // The phone sheet is the only place the cart is toggled: on a desktop the
  // sidebar is always on screen and clicking the header icon must not hide it.
  if (!window.isPhoneCartViewport()) return;

  const backdrop = document.getElementById('cartOverlayBackdrop');
  const open = !cart.classList.contains('pos-cart-sheet');

  if (open) {
    cart.classList.remove('hidden');
    cart.classList.add('pos-cart-sheet');
    document.body.classList.add('pos-cart-open');
    if (backdrop) backdrop.classList.add('active');
    const body = cart.querySelector('div.flex-1');
    if (body) body.scrollTop = 0;
  } else {
    cart.classList.remove('pos-cart-sheet');
    cart.classList.add('hidden');
    cart.classList.remove('pos-cart-more');
    document.body.classList.remove('pos-cart-open');
    if (backdrop) backdrop.classList.remove('active');
    window.setCartMoreLabel(false);
  }
};

// المزيد: reveals the rest of the payment and order actions inside the phone sheet.
// Nothing is removed from the page - the same buttons are one tap away.
window.setCartMoreLabel = function (open) {
  const label = document.getElementById('cartMoreLabel');
  const btn = document.getElementById('cartMoreBtn');
  if (label) label.textContent = open ? 'أقل' : 'المزيد';
  if (btn) btn.setAttribute('aria-expanded', open ? 'true' : 'false');
};

window.toggleCartMore = function () {
  const cart = document.getElementById('cartSidebar');
  if (!cart) return;
  const open = cart.classList.toggle('pos-cart-more');
  window.setCartMoreLabel(open);
  const more = document.getElementById('cartMoreActions');
  if (open && more) more.scrollTop = 0;
};

// Backdrop: closes the phone sheet, and keeps the desktop floating cart working.
window.handleCartBackdrop = function () {
  if (window.isPhoneCartViewport()) { window.toggleCart(); return; }
  if (typeof window.toggleCartFloat === 'function') window.toggleCartFloat();
};

// Keep the sheet usable when the on-screen keyboard opens over a field.
document.addEventListener('focusin', function (e) {
  const cart = document.getElementById('cartSidebar');
  if (!cart || !cart.classList.contains('pos-cart-sheet')) return;
  if (!cart.contains(e.target)) return;
  setTimeout(function () {
    try { e.target.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (err) {}
  }, 250);
});
let allProducts = [];
let filteredProducts = [];
let cart = [];
let currentDiscountIndex = null;
let currentShift = null;
let currentOnlineOrderId = null;
let currentDineInOrder = null;
let currentGrandTotal = 0;

// ===================== ONLINE ORDERS AUDIO CHIME SYSTEM =====================
let _audioCtx = null;
let _chimeAudio = null;

// Create clean synthesized WAV chime Blob URL
function getChimeAudio() {
    if (_chimeAudio) return _chimeAudio;
    try {
        const sampleRate = 22050;
        const duration = 1.2;
        const numSamples = Math.floor(sampleRate * duration);
        const buffer = new ArrayBuffer(44 + numSamples * 2);
        const view = new DataView(buffer);

        function writeStr(offset, str) {
            for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
        }

        writeStr(0, 'RIFF');
        view.setUint32(4, 36 + numSamples * 2, true);
        writeStr(8, 'WAVE');
        writeStr(12, 'fmt ');
        view.setUint32(16, 16, true);
        view.setUint16(20, 1, true); // PCM
        view.setUint16(22, 1, true); // Mono
        view.setUint32(24, sampleRate, true);
        view.setUint32(28, sampleRate * 2, true);
        view.setUint16(32, 2, true);
        view.setUint16(34, 16, true);
        writeStr(36, 'data');
        view.setUint32(40, numSamples * 2, true);

        // Sequence of chime tones (Ding-Dong ... Ding-Dong: E5 -> A5 -> E5 -> C6)
        for (let i = 0; i < numSamples; i++) {
            const t = i / sampleRate;
            let sample = 0;
            if (t >= 0.0 && t < 0.3) {
                const dt = t;
                const env = Math.exp(-dt * 7);
                sample += Math.sin(2 * Math.PI * 659.25 * dt) * 0.6 * env;
                sample += Math.sin(2 * Math.PI * 1318.5 * dt) * 0.15 * env;
            }
            if (t >= 0.22 && t < 0.6) {
                const dt = t - 0.22;
                const env = Math.exp(-dt * 6);
                sample += Math.sin(2 * Math.PI * 880.0 * dt) * 0.7 * env;
                sample += Math.sin(2 * Math.PI * 1760.0 * dt) * 0.2 * env;
            }
            if (t >= 0.60 && t < 0.9) {
                const dt = t - 0.60;
                const env = Math.exp(-dt * 7);
                sample += Math.sin(2 * Math.PI * 659.25 * dt) * 0.6 * env;
                sample += Math.sin(2 * Math.PI * 1318.5 * dt) * 0.15 * env;
            }
            if (t >= 0.82 && t < 1.2) {
                const dt = t - 0.82;
                const env = Math.exp(-dt * 5);
                sample += Math.sin(2 * Math.PI * 1046.5 * dt) * 0.8 * env;
                sample += Math.sin(2 * Math.PI * 2093.0 * dt) * 0.25 * env;
            }

            const clamped = Math.max(-1, Math.min(1, sample));
            view.setInt16(44 + i * 2, clamped < 0 ? clamped * 0x8000 : clamped * 0x7FFF, true);
        }

        const blob = new Blob([buffer], { type: 'audio/wav' });
        const url = URL.createObjectURL(blob);
        _chimeAudio = new Audio(url);
        return _chimeAudio;
    } catch (e) {
        console.warn('WAV chime generation failed:', e);
        return null;
    }
}

// Unlock browser audio on any user interaction across the POS screen
function unlockBrowserAudio() {
    try {
        const AudioCtxClass = window.AudioContext || window.webkitAudioContext;
        if (AudioCtxClass) {
            if (!_audioCtx) _audioCtx = new AudioCtxClass();
            if (_audioCtx && _audioCtx.state === 'suspended') {
                _audioCtx.resume();
            }
        }
        const audio = getChimeAudio();
        if (audio && audio.paused && audio.currentTime === 0) {
            audio.volume = 0;
            const p = audio.play();
            if (p !== undefined) {
                p.then(() => {
                    audio.pause();
                    audio.currentTime = 0;
                    audio.volume = 1;
                }).catch(() => {});
            }
        }
    } catch (e) {}
}
['click', 'touchstart', 'keydown', 'mousedown'].forEach(evt => {
    document.addEventListener(evt, unlockBrowserAudio, { passive: true });
});

// Dual-channel chime playback: Web Audio API + HTML5 Audio fallback
async function playOnlineOrderSound() {
    unlockBrowserAudio();

    // 1. Try Web Audio API
    try {
        const AudioCtxClass = window.AudioContext || window.webkitAudioContext;
        if (AudioCtxClass) {
            if (!_audioCtx || _audioCtx.state === 'closed') {
                _audioCtx = new AudioCtxClass();
            }
            if (_audioCtx.state === 'suspended') {
                await _audioCtx.resume();
            }

            const now = _audioCtx.currentTime;
            function scheduleNote(freq, startTime, duration, vol) {
                const osc = _audioCtx.createOscillator();
                const gain = _audioCtx.createGain();
                osc.type = 'triangle';
                osc.frequency.setValueAtTime(freq, startTime);
                gain.gain.setValueAtTime(vol, startTime);
                gain.gain.exponentialRampToValueAtTime(0.001, startTime + duration);
                osc.connect(gain);
                gain.connect(_audioCtx.destination);
                osc.start(startTime);
                osc.stop(startTime + duration);
            }

            scheduleNote(659.25, now, 0.35, 0.5);
            scheduleNote(880.00, now + 0.22, 0.45, 0.6);
            scheduleNote(659.25, now + 0.60, 0.35, 0.5);
            scheduleNote(1046.50, now + 0.82, 0.55, 0.7);
        }
    } catch (e) {
        console.warn('Web Audio error:', e);
    }

    // 2. Play HTML5 Audio as companion / fallback
    try {
        const audio = getChimeAudio();
        if (audio) {
            audio.volume = 1;
            audio.currentTime = 0;
            const p = audio.play();
            if (p !== undefined) {
                p.catch(err => console.warn('HTML5 audio play blocked:', err));
            }
        }
    } catch (e) {
        console.warn('HTML5 Audio error:', e);
    }
}
window.playOnlineOrderSound = playOnlineOrderSound;

// Translation Helper using global translations
const t = (key) => {
  const lang = localStorage.getItem('pos_language') || 'en';
  if (window.translations && window.translations[key]) {
    return window.translations[key][lang];
  }
  return key; // Fallback to key if not found
};

// Shift times follow the UI language, like the other Arabic date renders.
// Server failures arrive as a body such as {"error":"No open shift found"} and used
// to be pasted straight into the dialog. This turns one into a plain sentence in
// both languages and names the ones the cashier can act on.
window.posErrorInfo = function (e) {
  const raw = (e && e.message) || String(e || '');
  let text = raw, code = '', pageKey = '';
  const json = raw.match(/\{[\s\S]*\}/);
  if (json) {
    try { const o = JSON.parse(json[0]); text = o.error || o.message || o.msg || ''; code = o.code || ''; pageKey = o.page || ''; }
    catch (_) { text = raw.replace(/^[^{]*\{/, '').replace(/\}.*$/, '').replace(/^"error"\s*:\s*/, '').replace(/^"|"$/g, ''); }
  }
  /* A page the account was not granted answers in one sentence, naming the screen,
   * the same one the screen itself says when it refuses to open. */
  if (code === 'FORBIDDEN_PAGE') {
    const info = window.pageRefusalInfo ? window.pageRefusalInfo(pageKey) : null;
    return {
      kind: 'forbidden_page',
      en: info ? info.en : 'This page is not on your account. Ask the manager if you need it.',
      ar: info ? info.ar : 'الصفحة دي مش متاحة لحسابك. كلّم المدير لو محتاجها.'
    };
  }
  if (/no open shift/i.test(text) || code === 'no_open_shift') {
    return { kind: 'no_shift', en: 'No shift is open on this till.', ar: 'مفيش وردية مفتوحة على الكاشير.' };
  }
  const stock = text.match(/insufficient stock(?: for| in this branch)?[:\s]*(.*)$/i);
  if (stock) {
    const what = (stock[1] || '').trim();
    return {
      kind: 'stock',
      en: what ? ('No stock left for "' + what + '".') : 'There is not enough stock to close this bill.',
      ar: what ? ('مفيش مخزون كفاية من "' + what + '".') : 'المخزون مش كفاية لإغلاق الفاتورة.'
    };
  }
  const plain = !!text && !/^[\[{]/.test(text) && !/"error"\s*:/.test(text);
  // A body with no readable message used to leave the cashier with a sentence that
  // said nothing about why. The status alone separates a refusal (403/404), a
  // rejected order (400/409) and a server fault (500), in both languages.
  const status = Number(e && e.status) || 0;
  const tag = status ? ' (' + status + ')' : '';
  return {
    kind: 'generic',
    en: plain ? text : ('The server did not confirm the request' + tag + '. Nothing was saved.'),
    ar: plain ? ('السيرفر ماردّش تأكيد: ' + text) : ('السيرفر ماردّش تأكيد على الطلب' + tag + '. مفيش أي حاجة اتحفظت.')
  };
};
const shiftTimeLocale = () => ((localStorage.getItem('pos_language') || 'en') === 'ar' ? 'ar-EG' : undefined);
const formatShiftTime = (value) => {
  const d = new Date(value);
  if (isNaN(d.getTime())) return '--:--';
  // 24-hour Latin digits, the same clock the receipts print, in both languages.
  return d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false });
};

// ===================== INIT =====================// pos-app.js
window.currentPage = 'pos';
document.addEventListener("DOMContentLoaded", async () => {
  // EnhancedSecurity.init() is now auto-handled by auth.js

  syncCartBadge();
  loadProducts();
  loadSalesmen();

  // Bind search once
  bindSearchOnce();
  ensureSearchClickable();

  window.addEventListener("pageshow", () => {
    bindSearchOnce();
    ensureSearchClickable();
    // Only reload products on pageshow if data is already ready
    if (window.SystemReady) loadProducts();
    const q = document.getElementById("productSearch")?.value?.trim();
    if (q) handleSearch();
  });

  document.getElementById("productSearch")?.addEventListener("input", handleSearch);
  // NOTE: Single input listener only - avoid duplicate on document-level

  document.getElementById("closeDayBtn")?.addEventListener("click", printDailySummary);

  // Listen for language change to update dynamic content
  window.addEventListener('languageChanged', () => {
    renderProducts();
    updateCartDisplay();
    loadSalesmen(); // In case we want to translate 'Select Salesman' default option
  });

  updateCartSummary();
  updatePendingCount(); // held orders survive a refresh, so the badge must start correct
  loadTables();
  // 🚀 Shift Check (Mandatory for SaaS)
  checkShift();

  // 👤 Update Username Display
  if (window.getCurrentUser) {
    const user = window.getCurrentUser();
    if (user && (user.fullName || user.username)) {
      const nameEl = document.getElementById('currentUserName');
      if (nameEl) nameEl.textContent = user.fullName || user.username;
    }
  }

  // ☁️ Online Orders Polling (Every 5s for instant notification)
  if (window._onlineOrdersPollTimer) clearInterval(window._onlineOrdersPollTimer);
  window._onlineOrdersPollTimer = setInterval(fetchOnlineOrders, 5000);
  fetchOnlineOrders();
});

function bindSearchOnce() {
  const el = document.getElementById("productSearch");
  if (el && !el.dataset.bound) {
    el.addEventListener("input", handleSearch);
    el.dataset.bound = "1";
  }
}

function ensureSearchClickable() {
  const el = document.getElementById("productSearch");
  if (el) {
    el.style.pointerEvents = "auto";
    el.style.position = "relative";
    el.style.zIndex = "1000";
    ["discountModal", "auditModal"].forEach(id => {
      const m = document.getElementById(id);
      if (m && getComputedStyle(m).display !== "none") {
        m.style.display = "none";
      }
    });
    el.addEventListener("mousedown", () => el.focus(), { once: true });
  }
}

// ===================== LOAD PRODUCTS =====================

// Exposed for HTML access
window.closeDay = function () {
  const modal = document.getElementById('closeDayModal');
  if (modal) modal.style.display = 'flex';
};

// ===================== SHIFT MANAGEMENT =====================

window.promptOpenShift = function() {
  document.getElementById('openShiftModal').style.display = 'flex';
};

// Is the till looking at an Arabic screen? Same evidence the dialogs use.
function posUiArabic() {
  try {
    const dir = (document.body && document.body.dir) || document.documentElement.dir;
    if (dir === 'rtl') return true;
    if ((document.documentElement.lang || '').toLowerCase().indexOf('ar') === 0) return true;
    if (localStorage.getItem('pos_language') === 'ar') return true;
    if (localStorage.getItem('tenant_language') === 'ar') return true;
    if (document.body && document.body.classList && document.body.classList.contains('rtl')) return true;
    try { const shop = window.EnhancedSecurity && window.EnhancedSecurity.getSecureData && window.EnhancedSecurity.getSecureData('shop_settings'); if (shop && shop.language === 'ar') return true; } catch (e) {}
    if (window.DataCache && window.DataCache['shop_settings'] && window.DataCache['shop_settings'].language === 'ar') return true;
    if (window.currentLanguage === 'ar' || window.POS_LANG === 'ar') return true;
    if (window.DataCache && window.DataCache['pos_language'] === 'ar') return true;
  } catch (e) {}
  return false;
}
window.posUiArabic = posUiArabic;

const hasOpenShift = () => !!(currentShift && (currentShift.id || currentShift._id));
window.hasOpenShift = hasOpenShift;

// The cashier can walk in and browse without a shift. Only the actions that need
// one are blocked (cart, hold, pay, close), and each of them says so with a button
// that opens the shift dialog. This strip keeps the state visible so the block is
// never a surprise, and it never covers the screen.
window.syncShiftLock = function () {
  const el = document.getElementById('noShiftBanner');
  if (!el) return;
  const open = hasOpenShift();
  el.style.display = open ? 'none' : 'flex';
  if (open) return;
  const ar = posUiArabic();
  el.setAttribute('dir', ar ? 'rtl' : 'ltr');
  const put = (sel, text) => { const n = el.querySelector(sel); if (n) n.textContent = text; };
  put('[data-noshift-title]', ar ? 'مفيش وردية مفتوحة' : 'No shift is open');
  put('[data-noshift-body]', ar
    ? 'تقدر تتصفح الأصناف، بس البيع والتعليق والدفع والإغلاق محتاجين وردية.'
    : 'You can browse the menu; selling, holding, paying and closing need a shift.');
  put('[data-noshift-action]', ar ? 'فتح وردية' : 'Open shift');
};

// One message for every blocked action, with the action that fixes it.
window.requireOpenShift = function () {
  window.syncShiftLock();
  return posAlert('No shift is open, so this cannot be done yet. Open a shift, then continue.\nYou can keep browsing the menu meanwhile.',
    'مفيش وردية مفتوحة، فالإجراء ده مش ممكن دلوقتي. افتح وردية وبعدها كمّل.\nتقدر تتصفح الأصناف في الوقت ده.',
    { titleAr: 'مفيش وردية مفتوحة', titleEn: 'No shift open', okAr: 'فتح وردية', okEn: 'Open shift' })
    .then(() => { if (window.promptOpenShift) window.promptOpenShift(); });
};

async function checkShift() {
  // 🔒 Kitchen Role Restriction
  const currentUser = getCurrentUser();
  const userRole = currentUser?.role || localStorage.getItem('role');
  if (userRole === 'kitchen') {
    window.location.href = 'kitchen.html';
    return;
  }

  const result = await window.electronAPI.getCurrentShift();

  if (result && result.error === 'BRANCH_REQUIRED') {
    console.warn('Branch selection missing. Redirecting...');
    localStorage.removeItem('activeBranchId'); // Clear any toxic string like "null"
    window.location.href = 'index.html';
    return;
  }

  if (result && result.shift) {
    currentShift = result.shift;
    updateShiftUI();
    window.syncShiftLock();
  } else {
    // If user is admin, allow bypass (do not show openShiftModal/joinShift prompting)
    if (userRole === 'admin') {
      console.log('👑 Admin detected: bypassing shift requirement (viewing mode)');
      
      const banner = document.getElementById('shiftBanner');
      if (banner) {
        if (!window.originalShiftBannerHTML) {
          window.originalShiftBannerHTML = banner.innerHTML;
        }
        banner.innerHTML = `
          <div class="flex items-center gap-2 text-yellow-600 dark:text-yellow-400 font-bold text-xs">
            <span class="material-symbols-outlined text-sm">visibility</span>
            <span>Viewing Mode</span>
            <button type="button" onclick="promptOpenShift()" class="px-2 py-0.5 bg-yellow-600 hover:bg-yellow-700 text-white rounded text-[10px] font-bold transition-colors ml-1">Open Shift</button>
          </div>
        `;
        banner.style.display = 'block';
      }
      window.syncShiftLock();
      return;
    }

    // Check for ANY active shifts in this branch (for Join functionality)
    if (window.electronAPI.getActiveBranchShifts) {
      const activeShifts = await window.electronAPI.getActiveBranchShifts();
      if (activeShifts && activeShifts.length > 0) {
        promptDiffShift(activeShifts);
      } else {
        document.getElementById('openShiftModal').style.display = 'flex';
      }
    } else {
      document.getElementById('openShiftModal').style.display = 'flex';
    }
  }
  window.syncShiftLock();
}

function promptDiffShift(activeShifts) {
  const modal = document.getElementById('openShiftModal');
  const content = modal.querySelector('.bg-white');

  if (!modal.dataset.original) modal.dataset.original = content.innerHTML;

  let html = `
    <div class="text-center">
        <div class="flex justify-center mb-4">
            <div class="p-3 bg-blue-100 dark:bg-blue-900/30 rounded-full">
                 <span class="material-symbols-outlined text-3xl text-blue-600 dark:text-blue-400">group_add</span>
            </div>
        </div>
        <h2 class="text-2xl font-bold mb-2 dark:text-white" data-i18n-key="active_shifts_found">Active Shifts Found</h2>
        <p class="text-slate-500 mb-6" data-i18n-key="join_shift_desc">There are active shifts in this branch. You can join one or start a new one.</p>
        <div class="space-y-3 mb-6 max-h-[200px] overflow-y-auto">
            ${activeShifts.map(s => `
                <button onclick="joinExistingShift('${s.id || s._id}')" 
                    class="w-full flex items-center justify-between p-3 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors">
                    <div class="flex items-center gap-3">
                        <div class="w-8 h-8 rounded-full bg-slate-200 dark:bg-slate-700 flex items-center justify-center">
                            <span class="material-symbols-outlined text-sm">person</span>
                        </div>
                        <div class="text-left">
                            <div class="font-bold text-sm dark:text-white">${s.cashierId?.fullName || 'Cashier'}</div>
                            <div class="text-[10px] text-slate-500">${t('shift_opened_at')} ${formatShiftTime(s.openedAt)}</div>
                        </div>
                    </div>
                    <span class="text-blue-600 font-bold text-sm" data-i18n-key="join">Join</span>
                </button>
            `).join('')}
        </div>

        <div class="flex flex-col gap-3">
             <button onclick="restoreOpenShiftModal()" class="w-full py-3 border border-slate-300 dark:border-slate-600 text-slate-600 dark:text-slate-300 font-bold rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800 transition-all">
                <span data-i18n-key="start_new_shift">Start New Shift Instead</span>
             </button>
        </div>
    </div>
    `;

  content.innerHTML = html;
  modal.style.display = 'flex';
}

window.restoreOpenShiftModal = function () {
  const modal = document.getElementById('openShiftModal');
  if (modal.dataset.original) {
    modal.querySelector('.bg-white').innerHTML = modal.dataset.original;
  }
}

window.joinExistingShift = async function (shiftId) {
  if (!(await posConfirm('Join this shift?', 'تنضم للوردية دي؟', { titleAr: 'الوردية', titleEn: 'Shift', okAr: 'انضمام', okEn: 'Join' }))) return;

  const result = await window.electronAPI.joinShift(shiftId);
  if (result && result.success) {
    currentShift = result.shift;
    document.getElementById('openShiftModal').style.display = 'none';
    updateShiftUI();
    window.syncShiftLock();
  } else {
    posAlert(result?.error || 'The shift could not be joined. Try again.', result?.error || 'مقدرناش ننضم للوردية. حاول تاني.')
      .then(() => window.syncShiftLock());
  }
}

function updateShiftUI() {
  if (!currentShift) return;

  const banner = document.getElementById('shiftBanner');
  if (banner && window.originalShiftBannerHTML) {
    banner.innerHTML = window.originalShiftBannerHTML;
  }

  const timeEl = document.getElementById('shiftOpenTime');
  const cashEl = document.getElementById('shiftCashDisplay');

  if (banner) banner.style.display = 'block';
  if (timeEl) {
    timeEl.textContent = `${t('shift_opened_at')} ${formatShiftTime(currentShift.openedAt)}`;
  }
  updateShiftCashDisplay();
}

// Keep the shift badge in the UI language when the user switches language.
window.addEventListener('languageChanged', () => {
  if (currentShift) updateShiftUI();
  if (window.syncShiftLock) window.syncShiftLock();
});
document.addEventListener('DOMContentLoaded', () => { if (window.syncShiftLock) window.syncShiftLock(); });
window.addEventListener('SystemDataReady', () => { if (window.syncShiftLock) window.syncShiftLock(); });

function updateShiftCashDisplay() {
  const cashEl = document.getElementById('shiftCashDisplay');
  if (cashEl && currentShift) {
    // Note: This is an estimated running total, backend is source of truth on close
    // We can fetch live stats if needed, but for now showing opening cash
    cashEl.textContent = `${currentShift.openingCash.toFixed(2)} ${t('currency') || 'EGP'} (${t('base_cash') || 'Base'})`;
  }
}

async function confirmOpenShift() {
  const openingCash = parseFloat(document.getElementById('openingCashInput').value || 0);
  const result = await window.electronAPI.openShift(openingCash);

  if (result && result.success) {
    currentShift = result.shift;
    document.getElementById('openShiftModal').style.display = 'none';
    updateShiftUI();
    window.syncShiftLock();
  } else {
    const info = window.posErrorInfo ? window.posErrorInfo(result) : { en: result?.error, ar: result?.error };
    posAlert('The shift was not opened: ' + info.en, 'الوردية ماتفتحتش: ' + info.ar,
      { titleAr: 'الوردية ماتفتحتش', titleEn: 'Shift not opened', okAr: 'رجوع', okEn: 'Back' })
      .then(() => window.syncShiftLock());
  }
}

async function closeShiftFlow() {
  if (!currentShift) return;

  // Fetch latest stats for this shift before showing modal
  // For simplicity, we can let the close API handle aggregation, 
  // but to show "Expected" in the UI, we need a quick fetch.
  const statsResult = await window.electronAPI.getCurrentShift(); // Refresh instance
  if (!statsResult?.shift) return;

  const s = statsResult.shift;
  document.getElementById('statOpeningCash').textContent = s.openingCash.toFixed(2);

  /* The shift belongs to no calendar day: it started when it was opened and it ends
   * when it is closed here. Showing the window stops a cashier closing after midnight
   * from believing the till cut the shift at 12. */
  const windowLine = document.getElementById('shiftWindowLine');
  if (windowLine) {
    const ar = (localStorage.getItem('pos_language') || 'en') === 'ar';
    const from = formatShiftTime(s.openedAt);
    const hours = Math.max(0, (Date.now() - new Date(s.openedAt).getTime()) / 3600000);
    windowLine.textContent = ar
      ? `الوردية من ${from} لحد دلوقتي (${hours.toFixed(1)} ساعة) — بتقفل بوقتها، مش بنص الليل.`
      : `Shift from ${from} until now (${hours.toFixed(1)} h) - it closes with its own end, not at midnight.`;
  }

  // We'll calculate Expected based on current session if available, 
  // or add a 'getShiftStats' endpoint. For now, we'll use a placeholder or zero.
  // IDEAL: Backend should provide 'currentTotals' in getCurrentShift()
  /* Cash sales are carried by the breakdown line above the boxes, so there is no second
   * line repeating them: one figure, one place to read it. */

  /* The block above the boxes has to explain the boxes: what the shift sold in total,
   * then what it took in each method, so a cashier can see where the three expected
   * figures come from without leaving the dialog. */
  const setText = (id, value) => { const el = document.getElementById(id); if (el) el.textContent = (Number(value) || 0).toFixed(2); };
  setText('statTotalSales', s.totals?.totalSales || 0);
  setText('statCashLine', s.totals?.cashTotal || 0);
  setText('statCardLine', s.totals?.cardTotal || 0);
  setText('statMobileLine', s.totals?.mobileTotal || 0);

  /* The number the cashier counts the drawer against has to be the number the close
   * will record. Cash expenses taken out of the drawer during the shift come off the
   * expected cash, exactly as the close computes it, so the preview cannot promise a
   * figure that the close then contradicts. */
  const cashExpenses = s.totals?.cashExpenses || 0;
  const expensesEl = document.getElementById('statCashExpenses');
  if (expensesEl) expensesEl.textContent = cashExpenses.toFixed(2);

  /* What each method should hold, shown beside its counted box. A method that took
   * nothing opens pre-filled 0.00 so the close is not blocked by a box nobody used;
   * one that took money opens empty, because it has to be counted, not assumed. */
  const cardExpected = Number(s.totals?.cardTotal) || 0;
  const mobileExpected = Number(s.totals?.mobileTotal) || 0;
  const expectedCash = (s.totals && typeof s.totals.expectedCash === 'number')
    ? s.totals.expectedCash
    : s.openingCash + cashSales - cashExpenses;
  const setLabel = (id, value) => { const el = document.getElementById(id); if (el) el.textContent = value.toFixed(2); };
  setLabel('expectedCashLabel', expectedCash);
  setLabel('expectedCardLabel', cardExpected);
  setLabel('expectedMobileLabel', mobileExpected);
  const cardInput = document.getElementById('closingCardInput');
  const mobileInput = document.getElementById('closingMobileInput');
  if (cardInput) cardInput.value = cardExpected === 0 ? '0.00' : '';
  if (mobileInput) mobileInput.value = mobileExpected === 0 ? '0.00' : '';
  const expected = (s.totals && typeof s.totals.expectedCash === 'number')
    ? s.totals.expectedCash
    : ((typeof s.expectedCash === 'number' && !s.totals) ? s.expectedCash : s.openingCash + cashSales - cashExpenses);
  // The three matching figures carry no unit, so they read as one set. The currency is
  // named once, on the page's own summary, not repeated on one line of three.
  document.getElementById('statExpectedCash').textContent = expected.toFixed(2);

  document.getElementById('closeShiftModal').style.display = 'flex';
  document.getElementById('closingCashInput').value = '';
  document.getElementById('diffHighlight').style.display = 'none';
}

function calculateShiftDiff() {
  const expectedText = document.getElementById('statExpectedCash').textContent;
  const expected = parseFloat(expectedText.replace(/[^0-9.]/g, ''));
  const actual = parseFloat(document.getElementById('closingCashInput').value || 0);

  // Each method against its own expected figure, so the cashier sees which box is short
  // before the close is sent.
  const perMethod = [
    ['cashDiffLine', actual, expected],
    ['cardDiffLine', parseFloat(document.getElementById('closingCardInput')?.value || ''), parseFloat(document.getElementById('expectedCardLabel')?.textContent || '0')],
    ['mobileDiffLine', parseFloat(document.getElementById('closingMobileInput')?.value || ''), parseFloat(document.getElementById('expectedMobileLabel')?.textContent || '0')]
  ];
  perMethod.forEach(([id, counted, exp]) => {
    const el = document.getElementById(id);
    if (!el) return;
    // The line is English inside an Arabic dialog: isolate it so the full stop stays on
    // the right of the sentence instead of jumping to the leading side.
    const ltr = (text) => '\u2066' + text + '\u2069';
    if (isNaN(counted)) { el.textContent = ltr('Enter the counted amount (0 if none).'); el.style.color = '#b45309'; return; }
    const d = Math.round((counted - (Number(exp) || 0)) * 100) / 100;
    el.textContent = d === 0 ? ltr('Matches the expected amount.') : ltr(d > 0 ? `Over by ${d.toFixed(2)}` : `Short by ${Math.abs(d).toFixed(2)}`);
    el.style.color = d === 0 ? '#15803d' : '#b91c1c';
  });

  const diff = actual - expected;
  const diffEl = document.getElementById('statDiff');
  const highlight = document.getElementById('diffHighlight');

  diffEl.textContent = `${diff.toFixed(2)} ${t('currency')}`;
  highlight.style.display = 'block';

  if (diff === 0) {
    highlight.style.background = '#e8f5e9';
    highlight.style.color = '#2e7d32';
  } else if (diff > 0) {
    highlight.style.background = '#e3f2fd';
    highlight.style.color = '#1565c0';
    diffEl.textContent = `+${diff.toFixed(2)} ${t('currency')} (${t('overage')})`;
  } else {
    highlight.style.background = '#ffebee';
    highlight.style.color = '#c62828';
    diffEl.textContent = `${diff.toFixed(2)} ${t('currency')} (${t('shortage')})`;
  }
}

async function confirmCloseShift() {
  if (!(await posConfirm(t('close_shift_confirm') || 'Close the shift now?', 'تقفل الوردية دلوقتي؟ المبيعات والدرج هيتقفلوا.', { titleAr: 'إغلاق الوردية', titleEn: 'Close shift', okAr: 'إغلاق', okEn: 'Close' }))) return;

  const closingCashInput = document.getElementById('closingCashInput');
  const closingNotesInput = document.getElementById('closingNotesInput');

  const closingCash = parseFloat(closingCashInput?.value || 0);
  const notes = closingNotesInput?.value || "";
  const closingCard = document.getElementById('closingCardInput')?.value;
  const closingMobile = document.getElementById('closingMobileInput')?.value;

  // A method that took money has to be counted. Zero has to be typed, never assumed.
  const blank = [];
  if (closingCard === undefined || String(closingCard).trim() === '') blank.push('card');
  if (closingMobile === undefined || String(closingMobile).trim() === '') blank.push('mobile');
  if (blank.length) {
    posAlert('Enter the counted amount for ' + blank.join(' and ') + ' (type 0 if there was none).',
      'اكتب المعدود للـ' + blank.map(b => b === 'card' ? 'كارت' : 'موبايل').join(' و') + ' (اكتب 0 لو مفيش).',
      { titleAr: 'المعدود ناقص', titleEn: 'Counted amount missing', okAr: 'تمام', okEn: 'OK' });
    return;
  }

  const result = await window.electronAPI.closeShift(currentShift.id || currentShift._id, closingCash, notes, closingCard, closingMobile);

  if (result && result.success) {
    /* The report prints as part of closing, on the invoice printer, before the screen
     * leaves the shift. A printer that is asleep must never keep a till open, so the
     * print is attempted and waited on briefly, and a failure only tells the cashier
     * where to reprint it from. */
    let printed = false;
    try {
      const html = window.renderShiftReportHtml && window.renderShiftReportHtml(result.summary || {});
      if (html && window.printHtml) {
        await Promise.race([
          Promise.resolve(window.printHtml(html, { kind: 'report', title: (localStorage.getItem('pos_language') === 'ar') ? 'تقرير إغلاق وردية' : 'Shift closing report' })),
          new Promise((_, reject) => setTimeout(() => reject(new Error('print timeout')), 8000))
        ]);
        printed = true;
      }
    } catch (e) {
      console.warn('[POS] shift report did not print', e);
    }
    if (printed) {
      posAlert(`${t('shift_closed_success')} ${result.shift.difference.toFixed(2)}`);
    } else {
      posAlert(
        (localStorage.getItem('pos_language') === 'en')
          ? 'The shift closed, but the report did not print. Reprint it from the admin screen, shift history.'
          : 'الوردية اتقفلت، بس تقرير الإغلاق ما طبعش. اطبعه من شاشة الإدارة، سجل الورديات.',
        { titleAr: 'التقرير ما طبعش', titleEn: 'Report not printed', okAr: 'تمام', okEn: 'OK' }
      );
    }
    // Logout or redirect to branch picker
    localStorage.removeItem('activeBranchId');
    window.location.href = 'index.html';
  } else {
    // A refused close that names the open delivery invoices is shown in the cashier's
    // language, one line per blocking order, instead of the raw server body.
    const refusal = result && result.code === 'SHIFT_HAS_OPEN_DELIVERY_INVOICES'
      ? ((localStorage.getItem('pos_language') === 'en') ? (result.errorEn || result.error) : (result.error || result.errorEn))
      : null;
    posAlert(refusal || result?.error || t('failed_close_shift'));
  }
}


let currentCategory = 'All';

function loadProducts() {
  const products = window.DB.getParts(); // Get Menu Items
  // Guard: Don't wipe the current grid if no products loaded yet (data may still be initializing)
  if (!products || products.length === 0) {
    // If we already have products displayed, keep them
    if (allProducts && allProducts.length > 0) {
      console.warn('[POS] loadProducts: DB returned empty — keeping current products in memory.');
      return;
    }
    // Nothing to show yet
    allProducts = [];
    filteredProducts = [];
    renderCategories();
    applyFilters();
    return;
  }
  allProducts = products;
  renderCategories();
  applyFilters();
}

function renderCategories() {
  const container = document.getElementById('categoryFilterContainer');
  if (!container) return;

  // The strip is the shop's category list unioned with the categories products
  // actually carry: a category the shop created but has not filled with items yet
  // must still be there, and an item whose category is not on the list must not
  // disappear.
  const storedCats = (window.DB && window.DB.getCategories ? window.DB.getCategories() : []) || [];
  const usedCats = allProducts.map(p => p.category).filter(Boolean);
  const categories = ['All', ...new Set([...storedCats, ...usedCats])];

  container.innerHTML = '';
  categories.forEach(cat => {
    const btn = document.createElement('button');
    const isActive = currentCategory === cat;
    btn.className = `px-5 py-2 text-xs font-bold rounded-full flex-shrink-0 transition-all border ${isActive
      ? 'bg-primary text-white shadow-lg border-primary'
      : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-700 hover:border-primary'
      }`;
    btn.textContent = cat === 'All' ? (t('all') || 'All') : cat;
    btn.onclick = () => {
      currentCategory = cat;
      renderCategories(); // Re-render to update active state
      applyFilters();
    };
    container.appendChild(btn);
  });
}

function applyFilters() {
  const q = document.getElementById("productSearch")?.value.toLowerCase().trim() || '';

  filteredProducts = allProducts.filter(p => {
    // 1. Category Filter
    if (currentCategory !== 'All' && p.category !== currentCategory) return false;

    // 2. Search Filter
    if (q) {
      return p.name.toLowerCase().includes(q) || (p.partNumber && p.partNumber.toLowerCase().includes(q));
    }

    return true;
  });

  renderProducts();
}

function renderProducts() {
  // Debug: log what called renderProducts so we can trace spurious re-renders
  if (window._posDebug) console.trace('[POS] renderProducts called, filteredProducts.length=', filteredProducts.length);
  const grid = document.getElementById("productGrid");
  if (!grid) return;

  if (filteredProducts.length === 0) {
    // 🛡️ GUARD: Don't wipe the grid if it already has product cards rendered
    // (prevents spurious re-renders with empty data from blanking the screen)
    const existingCards = grid.querySelectorAll('div.cursor-pointer');
    if (existingCards.length > 0) {
      console.warn('[POS] renderProducts: filteredProducts is empty but grid has cards — keeping display.');
      return;
    }
    grid.innerHTML = "";
    grid.innerHTML = `<p style="width:100%; text-align:center; color:#666;">${t('no_products_found')}</p>`;
    return;
  }

  grid.innerHTML = "";

  filteredProducts.forEach(product => {
    const card = document.createElement("div");
    card.className = "bg-white dark:bg-slate-800 p-3 rounded-2xl shadow-sm border border-slate-100 hover:border-primary hover:shadow-md transition-all group cursor-pointer h-full flex flex-col";

    // Determine Price Display
    let priceDisplay = product.price;
    if (product.hasSizes && product.sizes && product.sizes.length > 0) {
      const prices = product.sizes.map(s => s.price);
      const minPrice = Math.min(...prices);
      priceDisplay = `${minPrice}+`;
    }

    const imgHtml = product.image
      ? `<img src="${product.image}" alt="${product.name}" class="w-full h-full object-cover transition-transform group-hover:scale-105" onerror="this.parentElement.innerHTML='<span class=\\'material-symbols-outlined text-4xl text-slate-300\\'>restaurant</span>'">` 
      : `<span class="material-symbols-outlined text-4xl text-slate-300">restaurant</span>`;

    const unavailable=product.isActive===false || product.recipeAvailable===false;
    const isBundle=(product.itemType === 'bundle' || product.type === 'bundle');
    const trackedStock = product.stockTracked === true || product.trackStock === true;
    const lowStock = trackedStock && (Number(product.stock) || 0) <= 5 && !product.hasSizes && !isBundle;
    if(unavailable) {card.classList.add('opacity-60');card.setAttribute('aria-disabled','true');}
    const badge=(text,bg)=>`<span class="absolute top-2 start-2 text-white font-bold px-2 py-0.5 rounded-full" style="background:${bg};font-size:11px;line-height:1.4">${text}</span>`;
    card.innerHTML = `
      <div class="aspect-square bg-slate-100 dark:bg-slate-700 rounded-xl mb-3 overflow-hidden flex items-center justify-center relative">
        ${imgHtml}
        ${isBundle ? badge('عرض', '#4f46e5') : ''}
        ${lowStock ? badge((localStorage.getItem('pos_language') === 'ar' ? 'منخفض' : 'Low'), '#dc2626') : ''}
        ${unavailable ? `<span class="absolute bottom-2 start-2 bg-white/95 text-red-600 font-bold px-2 py-0.5 rounded-full shadow-sm" style="font-size:11px" title="غير متاح، راجع الريسبي">غير متاح</span>` : ''}
      </div>
      <div class="flex-1 flex flex-col">
        <h3 class="text-xs sm:text-sm font-semibold leading-snug text-slate-800 dark:text-slate-100 line-clamp-2" style="min-height:2.5em" title="${product.name}">${product.name}</h3>
        <div class="flex items-center justify-between mt-auto pt-2 gap-2">
          <span class="text-sm sm:text-base font-bold text-primary dark:text-slate-200">${product.hasSizes ? priceDisplay : parseFloat(priceDisplay || 0).toFixed(2)}</span>
          <button type="button" class="add-to-cart-btn shrink-0 w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-primary text-white flex items-center justify-center shadow-sm active:scale-95 transition-transform">
            <span class="material-symbols-outlined text-base font-bold">add</span>
          </button>
        </div>
      </div>
    `;

    // Use a single click listener on the card — handles both card and inner button clicks
    card.addEventListener('click', (e) => {
      e.stopPropagation();
      try {
        addToCart(product);
      } catch (err) {
        console.error('[POS] addToCart error:', err);
      }
    });

    // Prevent the inner button from bubbling independently (already handled above)
    const addBtn = card.querySelector('.add-to-cart-btn');
    if (addBtn) {
      addBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        try {
          addToCart(product);
        } catch (err) {
          console.error('[POS] addToCart error:', err);
        }
      });
    }

    grid.appendChild(card);
  });
}

function handleSearch() {
  applyFilters();
}

function searchProductByBarcode(barcode) {
  // 1. Check Main Products
  let product = allProducts.find(p => p.partNumber === barcode);
  if (product) {
    addToCart(product);
    return true;
  }

  // 2. Check Sizes
  // We need to find the product that HAS this size
  for (const p of allProducts) {
    if (p.hasSizes && p.sizes) {
      const size = p.sizes.find(s => s.code === barcode);
      if (size) {
        // Add specific size of this product
        addItemToCartFinal(p, [], size);
        return true;
      }
    }
  }

  return false;
}

// Global Barcode Scanner Event Listener
let barcodeBuffer = '';
let lastKeyTime = 0;

window.addEventListener('keydown', (e) => {
  if (!e || !e.key) return;
  const target = e.target;
  const isInput = target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.contentEditable === 'true';
  
  const currentTime = Date.now();
  const isFast = lastKeyTime && (currentTime - lastKeyTime < 40);
  lastKeyTime = currentTime;

  if (e.key === 'Enter') {
    if (barcodeBuffer.length >= 3) {
      const found = searchProductByBarcode(barcodeBuffer);
      if (found) {
        barcodeBuffer = '';
        e.preventDefault();
        e.stopPropagation();
        // Clear active search inputs if they were focused
        if (isInput && (target.id === 'productSearch' || target.id === 'productBarcodeSearch')) {
          target.value = '';
        }
        if (window.showToast) window.showToast('Product scanned successfully!', 'success');
        return;
      }
    }
    barcodeBuffer = '';
  } else if (e.key.length === 1) {
    if (!isInput || isFast) {
      if (isFast || barcodeBuffer === '') {
        barcodeBuffer += e.key;
      } else {
        barcodeBuffer = e.key;
      }
    } else {
      barcodeBuffer = '';
    }
  }
});

// ... (existing code)

// ===================== HELPERS =====================
function loadSalesmen(roleOrRoles) {
  const select = document.getElementById('salesmanSelect');
  if (!select) return;

  // Clear current options
  select.innerHTML = '';

  // Create 'None' or placeholder option
  const defaultOpt = document.createElement('option');
  defaultOpt.value = "";
  defaultOpt.textContent = "-- Select --";
  select.appendChild(defaultOpt);

  // Get Employees/Salesmen from DB
  let employees = [];
  if (window.DB) {
    const salesmen = typeof window.DB.getSalesmen === 'function' ? window.DB.getSalesmen() : [];
    const legacyEmployees = typeof window.DB.getEmployees === 'function' ? window.DB.getEmployees() : [];
    const seen = new Set();
    [...salesmen, ...legacyEmployees].forEach(e => {
      if (e && e.id && !seen.has(e.id)) {
        seen.add(e.id);
        employees.push(e);
      }
    });
  }

  // Filter based on roles
  let validRoles = [];
  if (Array.isArray(roleOrRoles)) {
    validRoles = roleOrRoles.map(r => r.toLowerCase());
  } else if (roleOrRoles) {
    validRoles = [roleOrRoles.toLowerCase()];
  } else {
    // If no roleOrRoles is provided, load all relevant roles
    validRoles = ['salesman', 'manager', 'waiter', 'delivery', 'kiosk', 'chef'];
  }

  const filtered = employees.filter(e => {
    const r = (e.role || '').toLowerCase();
    // Map systematic roles to actual string roles if needed
    if (validRoles.includes('delivery')) {
      if (r.includes('delivery') || r.includes('driver') || r.includes('طيار') || r.includes('توصيل') || r.includes('mo')) return true;
    }
    if (validRoles.includes('waiter')) {
      if (r.includes('waiter') || r.includes('serve') || r.includes('متر') || r.includes('ويتر') || r.includes('sala')) return true;
    }
    // If passing explicit role names
    return validRoles.includes(r);
  });

  filtered.forEach(u => {
    const opt = document.createElement('option');
    opt.value = u.name;
    opt.textContent = u.name;
    select.appendChild(opt);
  });
}

async function loadTables() {
  const select = document.getElementById("tableSelect");
  if (!select) return;
  select.innerHTML = `<option value="">-- ${t('select_table') || 'Select Table'} --</option>`;
  try {
    const tables = await window.apiFetch('/tables') || [];
    tables.forEach(table => {
      const opt = document.createElement("option");
      opt.value = table.id || table._id;
      opt.textContent = table.name;
      opt.dataset.activeOrderId = table.activeOrderId || '';
      select.appendChild(opt);
    });
  } catch (e) {
    console.error('Failed to load tables from API:', e);
  }
}

window.handleTableChange = async function() {
  // A kitchen order only blocks this while a kitchen screen exists to close it on.
  // With the display off the till never opens one, so it cannot wall off the table.
  if(currentKitchenDraft&&window.kitchenEnabled&&window.kitchenEnabled())return posAlert('Finish or close the kitchen order that is open before choosing a table.', 'اقفل طلب المطبخ المفتوح الأول قبل ما تختار طاولة.');
  const tableSelect = document.getElementById('tableSelect');
  const tableId = tableSelect?.value;
  
  if (!tableId) {
    currentDineInOrder = null;
    cart = [];
    updateCartDisplay();
    return;
  }

  const selectedOpt = tableSelect.options[tableSelect.selectedIndex];
  const activeOrderId = selectedOpt.dataset.activeOrderId;

  if (!activeOrderId) {
    currentDineInOrder = null;
    cart = [];
    updateCartDisplay();
    posAlert('This table has no open order yet. Open it from Dine-In Management and add items first.', 'الطاولة دي مفيش عليها طلب مفتوح. افتحها من إدارة الصالة وضيف أصناف الأول.');
    tableSelect.value = '';
    return;
  }

  try {
    const order = await window.apiFetch(`/orders/${activeOrderId}`);
    if (!order) {
      posAlert('That table order could not be found.', 'طلب الطاولة ده مش موجود.');
      return;
    }

    currentDineInOrder = order;

    cart = (order.items || []).filter(item => item.kitchenStatus !== 'cancelled').map(item => {
      const product = window.DB.getPart(item.productId);
      return {
        product_id: item.productId,
        code: item.productCode || (product ? product.partNumber : ''),
        name: item.name,
        qty: item.qty,
        price: item.price,
        basePrice: item.price,
        cost: item.cost,
        discount: { type: 'none', value: 0 },
        addons: [],
        addonSignature: '',
        sizeSignature: 'single',
        sizeId: null,
        note: item.note || '',
        lineId: item.lineId
      };
    });

    updateCartDisplay();
  } catch (e) {
    console.error('Failed to load table order:', e);
    posAlert('The table order could not be loaded: ' + (e.message || ''), 'مقدرناش نحمّل طلب الطاولة: ' + (e.message || ''));
  }
};

window.clearCart = async function() {
  /* A shop with no kitchen display has no kitchen state to keep: clearing the cart
   * ends the kitchen order too, so nothing is left "waiting in the kitchen". */
  if(currentKitchenDraft && window.kitchenEnabled && !window.kitchenEnabled()){
    const endIt = await posConfirm('Clear the cart and cancel the kitchen ticket that was printed for it?',
      'أمسح السلة وألغي تيكيت المطبخ اللي اطبع لها؟',
      { titleAr: 'مسح السلة', titleEn: 'Clear cart', okAr: 'مسح وإلغاء', okEn: 'Clear and cancel', cancelAr: 'رجوع', cancelEn: 'Back', danger: true });
    if (!endIt) return;
    /* The ticket was already printed for the kitchen, so cancelling it takes the manager. */
    const allowed = await window.askManagerPin('Authorize voiding an order sent to the kitchen', 'اعتماد إلغاء طلب اتبعت للمطبخ');
    if (!allowed) return;
    try { await window.apiFetch('/kitchen-drafts/' + currentKitchenDraft.id + '/void', { method: 'POST' }); } catch (e) { /* the cart clears regardless */ }
    try { if (window.clearDraftReference) window.clearDraftReference(currentKitchenDraft.id); } catch (e) {}
    try { if (window.dropHeldOrdersForDraft) window.dropHeldOrdersForDraft(currentKitchenDraft.id); } catch (e) {}
    currentKitchenDraft = null;
  } else if(currentKitchenDraft) return posAlert('An order that is open on the kitchen is not cleared from the cart. Leave it open and resume it later.', 'طلب المطبخ المفتوح مش بيتمسح من السلة. سيبه مفتوح وترجعه بعدين.');
  const clearConfirmed = await posConfirm(t('confirm_clear_cart') || 'Clear the whole cart?', 'تمسح السلة كلها؟', { titleAr: 'مسح السلة', titleEn: 'Clear cart', okAr: 'مسح', okEn: 'Clear', danger: true });
  if (clearConfirmed) {
    cart = [];
    currentDineInOrder = null;
    globalDiscountType = 'none';
    globalDiscountValue = 0;
    clearSelectedCustomer();
    const tableSelect = document.getElementById('tableSelect');
    if (tableSelect) tableSelect.value = '';
    updateCartDisplay();
  }
};

window.toggleOrderType = function () {
  const type = document.querySelector('input[name="orderType"]:checked')?.value;
  const tableDiv = document.getElementById('tableSelection');
  const salesmanLabel = document.getElementById('salesmanLabel');
  const salesmanDiv = document.getElementById('salesmanSection');

  if (type === 'dine_in') {
    tableDiv.style.display = 'block';
    if (salesmanDiv) salesmanDiv.style.display = 'block';
    if (salesmanLabel) salesmanLabel.textContent = t('waiter') || 'Waiter:';
    loadSalesmen('waiter');
    loadTables();
  } else {
    if (currentDineInOrder) {
      currentDineInOrder = null;
      cart = [];
      updateCartDisplay();
    }
    const tableSelect = document.getElementById('tableSelect');
    if (tableSelect) tableSelect.value = '';

    if (type === 'delivery') {
      tableDiv.style.display = 'none';
      if (salesmanDiv) salesmanDiv.style.display = 'block';
      if (salesmanLabel) salesmanLabel.textContent = t('delivery_man') || 'Delivery Man:';
      loadSalesmen('delivery');
    } else {
      // Take Away
      tableDiv.style.display = 'none';
      if (salesmanDiv) salesmanDiv.style.display = 'none';
      loadSalesmen([]);
    }
  }

  // Recalculate Prices in Cart
  if (cart.length > 0) {
    cart.forEach(item => {
      const product = window.DB.getPart(item.product_id);
      if (!product) return;

      let basePrice = 0;
      let sizeObj = null;
      if (item.sizeId) {
        sizeObj = product.sizes.find(s => s.id == item.sizeId);
      }

      // Determine Price
      if (sizeObj) {
        if (type === 'dine_in' && sizeObj.priceDineIn) basePrice = sizeObj.priceDineIn;
        else if (type === 'delivery' && sizeObj.priceDelivery) basePrice = sizeObj.priceDelivery;
        else basePrice = sizeObj.price;
      } else {
        if (type === 'dine_in' && product.priceDineIn) basePrice = product.priceDineIn;
        else if (type === 'delivery' && product.priceDelivery) basePrice = product.priceDelivery;
        else basePrice = product.price;
      }

      // Update item
      item.basePrice = basePrice;
      let unitPrice = basePrice;
      item.addons.forEach(a => unitPrice += a.price);
      // Chosen options keep their price delta when the order type re-prices the cart.
      unitPrice += optionsPrice(item.options);
      item.price = unitPrice;
    });
    updateCartDisplay();
  }

  // Delivery UI Toggle
  const deliverySection = document.getElementById('deliverySection');
  if (deliverySection) {
    deliverySection.style.display = (type === 'delivery') ? 'block' : 'none';
  }

  // The delivery fee follows the order type and the chosen address, whichever came first.
  if (type === 'delivery') {
    if (selectedAddress) setAddressAndFee(selectedAddress);
  } else {
    currentDeliveryFee = 0;
  }

  // Update Taxes based on new Order Type
  if (typeof applyTaxesForOrderType === 'function') {
    applyTaxesForOrderType();
    updateCartSummary();
  }
};
// ===================== DELIVERY CUSTOMER LOGIC =====================
let currentCustomer = null;
let selectedAddress = null;
let currentDeliveryFee = 0;
let currentDeliveryTicketId = null;

async function searchCustomerPos() {
  openCustomerPicker();
}

// ===================== CUSTOMER PICKER (every order type) =====================
let customerSearchTimer = null;
let customerSearchSeq = 0;

function posEscapeHtml(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function customerPickerHint(text) {
  return '<p style="margin:0;padding:14px;text-align:center;font-size:12px;color:#64748b;">' + posEscapeHtml(text) + '</p>';
}

function openCustomerPicker() {
  const modal = document.getElementById('customerPickerModal');
  if (!modal) return;
  const input = document.getElementById('customerPickerSearch');
  if (input) input.value = '';
  const addBtn = document.getElementById('customerPickerAddNew');
  if (addBtn) addBtn.style.display = 'none';
  const box = document.getElementById('customerPickerResults');
  if (box) box.innerHTML = customerPickerHint(t('customer_search_hint'));
  modal.style.display = 'flex';
  setTimeout(() => { if (input) input.focus(); }, 60);
}

function closeCustomerPicker() {
  const modal = document.getElementById('customerPickerModal');
  if (modal) modal.style.display = 'none';
}

function onCustomerSearchInput() {
  clearTimeout(customerSearchTimer);
  customerSearchTimer = setTimeout(runCustomerSearch, 250);
}

async function runCustomerSearch() {
  const input = document.getElementById('customerPickerSearch');
  const box = document.getElementById('customerPickerResults');
  const addBtn = document.getElementById('customerPickerAddNew');
  if (!box) return;

  const q = (input?.value || '').trim();
  if (!q) {
    box.innerHTML = customerPickerHint(t('customer_search_hint'));
    if (addBtn) addBtn.style.display = 'none';
    return;
  }

  const seq = ++customerSearchSeq;
  box.innerHTML = customerPickerHint(t('loading') || '...');

  let list = [];
  try {
    if (window.apiFetch) {
      list = await window.apiFetch('/parties/customers?q=' + encodeURIComponent(q));
    } else if (window.electronAPI && window.electronAPI.getCustomers) {
      list = await window.electronAPI.getCustomers();
    } else {
      list = window.DB.getCustomers();
    }
  } catch (e) {
    console.error('Customer search failed:', e);
    list = [];
  }
  if (seq !== customerSearchSeq) return; // a newer search replaced this one
  if (!Array.isArray(list)) list = [];

  const needle = q.toLowerCase();
  const matches = list.filter(c => {
    const name = String(c.name || '').toLowerCase();
    const mobile = String(c.mobile || '');
    return name.indexOf(needle) !== -1 || mobile.indexOf(needle) !== -1;
  }).slice(0, 30);

  window._posCustomerResults = matches;

  if (!matches.length) {
    box.innerHTML = customerPickerHint(t('customer_search_none'));
    if (addBtn) addBtn.style.display = 'block';
    return;
  }

  box.innerHTML = matches.map((c, i) => {
    const area = (Array.isArray(c.addresses) && c.addresses[0] && c.addresses[0].area) ? c.addresses[0].area : '';
    const meta = [c.mobile || '', area].filter(Boolean).join(' \u2022 ');
    return '<button type="button" onclick="pickPosCustomer(' + i + ')" style="display:flex;width:100%;align-items:center;justify-content:space-between;gap:10px;padding:10px 12px;border:0;border-bottom:1px solid #f1f5f9;background:#fff;cursor:pointer;text-align:start;">'
      + '<span style="font-weight:700;font-size:14px;color:#0f172a;">' + posEscapeHtml(c.name || '') + '</span>'
      + '<span style="font-size:12px;color:#64748b;white-space:nowrap;">' + posEscapeHtml(meta) + '</span>'
      + '</button>';
  }).join('');
  if (addBtn) addBtn.style.display = 'block';
}

function pickPosCustomer(index) {
  const customer = (window._posCustomerResults || [])[index];
  if (!customer) return;
  selectCustomer(customer);
  closeCustomerPicker();
}

function selectCustomer(customer) {
  currentCustomer = customer;
  document.getElementById('selectedCustomerDisplay').style.display = 'block';
  document.getElementById('selCustName').textContent = customer.name || '';
  document.getElementById('selCustMobile').textContent = customer.mobile || '';
  document.getElementById('newCustomerBtnArea').style.display = 'none';
  const posCustomerLabel = document.getElementById('posCustomerLabel');
  if (posCustomerLabel) posCustomerLabel.textContent = [customer.name, customer.mobile].filter(Boolean).join(' \u2022 ') || '\u2014';

  // Load Addresses
  const addrSelect = document.getElementById('custAddressSelect');
  addrSelect.innerHTML = '';

  if (customer.addresses && customer.addresses.length > 0) {
    customer.addresses.forEach((addr, idx) => {
      const opt = document.createElement('option');
      opt.value = idx;
      opt.textContent = formatAddress(addr);
      addrSelect.appendChild(opt);
    });
    document.getElementById('addressSection').style.display = 'block';

    // Select first by default
    setAddressAndFee(customer.addresses[0]);

    addrSelect.onchange = () => {
      setAddressAndFee(customer.addresses[addrSelect.value]);
    };
  } else {
    document.getElementById('addressSection').style.display = 'block';
    const opt = document.createElement('option');
    opt.textContent = "-- No Addresses --";
    addrSelect.appendChild(opt);
    currentDeliveryFee = 0;
    updateCartDisplay();
  }
}

async function setAddressAndFee(addr) {
  selectedAddress = addr;

  // Try local DB first, then fall back to backend API
  // (In the web context, delivery zones are not preloaded into local storage)
  let areas = (window.DB.getDeliveryAreas && window.DB.getDeliveryAreas()) || [];
  if (!areas || areas.length === 0) {
    try {
      areas = await window.apiFetch('/delivery-zones') || [];
    } catch (e) {
      console.warn('Could not fetch delivery zones from API:', e);
      areas = [];
    }
  }

  const isDeliveryOrder = (document.querySelector('input[name="orderType"]:checked')?.value === 'delivery');
  const area = isDeliveryOrder ? areas.find(a => a.name === addr.area) : null;
  currentDeliveryFee = area ? (parseFloat(area.fee) || 0) : 0;
  updateCartDisplay();
}

function clearSelectedCustomer() {
  currentCustomer = null;
  selectedAddress = null;
  currentDeliveryFee = 0;
  document.getElementById('selectedCustomerDisplay').style.display = 'none';
  document.getElementById('addressSection').style.display = 'none';
  document.getElementById('newCustomerBtnArea').style.display = 'none';
  document.getElementById('custAddressSelect').innerHTML = '';
  const posCustomerLabel = document.getElementById('posCustomerLabel');
  if (posCustomerLabel) posCustomerLabel.textContent = '\u2014';
  updateCartDisplay();
}

function formatAddress(addr) {
  return `${addr.area} - ${addr.street || ''} ${addr.building ? 'B:' + addr.building : ''}`;
}

async function openQuickAddCustomer() {
  const term = (document.getElementById('customerPickerSearch')?.value || '').trim();
  const looksLikePhone = /^[0-9+\s-]+$/.test(term) && term.length > 0;
  document.getElementById('quickCustName').value = (term && !looksLikePhone) ? term : '';
  document.getElementById('quickCustMobile').value = looksLikePhone ? term : '';

  // Populate Areas (web POS keeps zones on the server, not in the local DB)
  const areaSelect = document.getElementById('quickCustArea');
  if (areaSelect) {
    let areas = (window.DB && window.DB.getDeliveryAreas && window.DB.getDeliveryAreas()) || [];
    if ((!areas || !areas.length) && window.apiFetch) {
      try { areas = (await window.apiFetch('/delivery-zones')) || []; } catch (e) { areas = []; }
    }
    areaSelect.innerHTML = '<option value="">-- Select Area --</option>';
    (areas || []).forEach(a => {
      const opt = document.createElement('option');
      opt.value = a.name;
      opt.textContent = `${a.name} (${a.fee})`;
      areaSelect.appendChild(opt);
    });
  }

  // Reset other fields
  ['quickCustStreet', 'quickCustBuilding', 'quickCustFloor', 'quickCustApt', 'quickCustExtra'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.value = '';
  });

  document.getElementById('quickCustomerModal').style.display = 'flex';
}

async function saveQuickCustomer() {
  const name = document.getElementById('quickCustName').value.trim();
  const mobile = document.getElementById('quickCustMobile').value.trim();
  if (!name || !mobile) { posAlert('Enter a name and a mobile number.', 'اكتب الاسم ورقم الموبايل.'); return; }

  const area = document.getElementById('quickCustArea').value;
  const street = document.getElementById('quickCustStreet').value.trim();
  const building = document.getElementById('quickCustBuilding').value.trim();
  const floor = document.getElementById('quickCustFloor').value.trim();
  const apt = document.getElementById('quickCustApt').value.trim();
  const extra = document.getElementById('quickCustExtra').value.trim();

  const newCust = {
    name,
    mobile,
    createdAt: new Date().toISOString(),
    addresses: []
  };

  if (area || street) {
    newCust.addresses.push({
      id: Date.now(),
      area: area || 'General',
      street: street,
      building: building,
      floor: floor,
      apt: apt,
      extra: extra
    });
  }

  let savedCustomer = null;

  // ✅ Always try the backend first (web context)
  if (window.apiFetch) {
    try {
      savedCustomer = await window.apiFetch('/parties/customers', {
        method: 'POST',
        body: JSON.stringify(newCust)
      });
    } catch (e) {
      const errMsg = (e && e.message) || String(e);

      // ✅ Handle duplicate mobile: fetch the existing customer and select them
      if (errMsg.toLowerCase().includes('unique') || errMsg.toLowerCase().includes('mobile')) {
        try {
          const allCustomers = await window.apiFetch('/parties/customers');
          const existing = allCustomers.find(c => c.mobile === mobile);
          if (existing) {
            document.getElementById('quickCustomerModal').style.display = 'none';
            selectCustomer(existing);
            window.showToast && window.showToast('Customer already exists — selected automatically.', 'info');
            return;
          }
        } catch (fetchErr) {
          console.error('Could not fetch existing customers:', fetchErr);
        }
        posAlert(`A customer with the mobile ${mobile} already exists.`, `في عميل مسجل بنفس الموبايل ${mobile} بالفعل.`);
        return;
      }

      // Other API error — save locally as fallback
      console.error('API save failed, saving locally:', e);
      newCust.id = Date.now();
      window.DB.saveCustomer(newCust);
      savedCustomer = newCust;
    }
  } else if (window.electronAPI && window.electronAPI.saveCustomer) {
    try {
      savedCustomer = await window.electronAPI.saveCustomer(newCust);
    } catch (e) {
      console.error('Failed to save customer via electronAPI:', e);
      newCust.id = Date.now();
      window.DB.saveCustomer(newCust);
      savedCustomer = newCust;
    }
  } else {
    // Pure local fallback
    newCust.id = Date.now();
    window.DB.saveCustomer(newCust);
    savedCustomer = newCust;
  }

  // ✅ After successful save, also update local DB cache so the customer is found in local searches
  if (savedCustomer && savedCustomer.id) {
    window.DB.saveCustomer(savedCustomer);
  }

  document.getElementById('quickCustomerModal').style.display = 'none';
  if (savedCustomer) {
    selectCustomer(savedCustomer);
    closeCustomerPicker();
    window.showToast && window.showToast('Customer added!', 'success');
  }
}

// ===================== HOLD / DRAFT LOGIC =====================
// POS dialogs go through posAlert/posConfirm (js/pos-dialog.js): the browser's
// native popup shows the site address and OK/Cancel, which reads like a system
// warning on a till PC. posText picks the UI language for short inline labels.
/* The page language as the till actually shows it. Reading only pos_language made
 * Arabic tills print English chrome whenever the language came from anywhere else
 * (the page attributes, the tenant setting hydrated after login). */
function posIsArabic() {
  try {
    const dir = (document.body && document.body.dir) || document.documentElement.dir;
    const lang = (document.documentElement.lang || '').toLowerCase();
    if (dir === 'rtl' || lang.indexOf('ar') === 0) return true;
    if (localStorage.getItem('pos_language') === 'ar') return true;
    if (localStorage.getItem('tenant_language') === 'ar') return true;
    if (document.body && document.body.classList && document.body.classList.contains('rtl')) return true;
    try { const shop = window.EnhancedSecurity && window.EnhancedSecurity.getSecureData && window.EnhancedSecurity.getSecureData('shop_settings'); if (shop && shop.language === 'ar') return true; } catch (e) {}
    if (window.DataCache && window.DataCache['shop_settings'] && window.DataCache['shop_settings'].language === 'ar') return true;
    if (window.currentLanguage === 'ar' || window.POS_LANG === 'ar') return true;
    if (window.DataCache && window.DataCache['pos_language'] === 'ar') return true;
    if (window.EnhancedSecurity && window.EnhancedSecurity.getSecureData && window.EnhancedSecurity.getSecureData('pos_language') === 'ar') return true;
  } catch (e) {}
  return false;
}
const posText = (en, ar) => (posIsArabic() ? (ar === undefined || ar === null || ar === '' ? en : ar) : en);

function posBranchId() {
  return localStorage.getItem('activeBranchId') || null;
}

function readHeldOrders() {
  try {
    const all = JSON.parse(localStorage.getItem('pendingOrders') || '[]');
    return Array.isArray(all) ? all : [];
  } catch (e) {
    console.warn('Held orders could not be read:', e);
    return [];
  }
}

// A held order belongs to the branch that parked it: its items come from that
// branch's menu and its stock. Rows written before branch tagging stay visible.
function heldOrderMatchesBranch(order) {
  const branchId = posBranchId();
  if (!order || !order.branchId || !branchId) return true;
  return String(order.branchId) === String(branchId);
}

/* A parked cart is only work in progress while the kitchen order behind it is still
 * open. Once that order is voided the cart has to leave every list, or the cashier is
 * shown an order that no longer exists and can try to pay for it. Only the local row
 * goes: the kitchen record keeps its void, its timestamp and its audit. */
window.dropHeldOrdersForDraft = function (draftId) {
  if (!draftId) return 0;
  const pending = readHeldOrders();
  const kept = pending.filter(order => String(order.kitchenDraftId || '') !== String(draftId));
  if (kept.length === pending.length) return 0;
  try { localStorage.setItem('pendingOrders', JSON.stringify(kept)); } catch (e) { return 0; }
  try { updatePendingCount(); } catch (e) {}
  return pending.length - kept.length;
};

// Delivery orders belong on the Delivery screen. The hold badge is only for
// carts a cashier parked on purpose, so delivery rows never show there.
function heldOrderIsVisible(order) {
  if (!order || order.orderType === 'delivery') return false;
  return heldOrderMatchesBranch(order);
}

function heldOrderLabel(type) {
  if (type === 'dine_in') return posText('Dine-In', 'صالة');
  if (type === 'delivery') return posText('Delivery', 'توصيل');
  return posText('Takeaway', 'تيك أواي');
}

function resetCartAfterHold() {
  cart = [];
  currentDineInOrder = null;
  globalDiscountType = 'none';
  globalDiscountValue = 0;
  const note = document.getElementById('orderNoteInput');
  if (note) note.value = '';
  const tableSelect = document.getElementById('tableSelect');
  if (tableSelect) tableSelect.value = '';
  clearSelectedCustomer(); // also redraws the cart
}

// A held order has no invoice number yet: the receipt number is only assigned
// when the bill is closed. Give every parked order its own hold number so the
// cashier can call it out, and never touch the receipt counter here.
function nextHeldOrderNo() {
  const today = new Date().toISOString().slice(0, 10);
  let state = { date: today, n: 0 };
  try {
    const saved = JSON.parse(localStorage.getItem('heldOrderCounter') || 'null');
    if (saved && saved.date === today && Number.isFinite(Number(saved.n))) state = { date: today, n: Number(saved.n) };
  } catch (e) { /* fall back to a fresh counter */ }
  state.n += 1;
  localStorage.setItem('heldOrderCounter', JSON.stringify(state));
  return String(state.n).padStart(3, '0');
}

function holdTransaction() {
  if (!hasOpenShift()) { window.requireOpenShift(); return; }
  if (currentKitchenDraft && window.kitchenEnabled && window.kitchenEnabled()) {
    return posAlert(
      'This order is already open on the kitchen screen, so it cannot be held again. Close its invoice from "View open orders", or keep working on it here.',
      'الطلب ده مفتوح على المطبخ بالفعل، فمش ينفع يتعلّق تاني. اقفله من زر "عرض الطلبات المفتوحة" اللي فوق، أو كمّل عليه هنا.',
      { titleAr: 'الطلب مفتوح على المطبخ', titleEn: 'Order is open on the kitchen' }
    );
  }

  if (cart.length === 0) {
    return posAlert(
      'The cart is empty. Add items first, then press Hold.',
      'السلة فاضية. ضيف أصناف الأول وبعدين اضغط "تعليق".',
      { titleAr: 'السلة فاضية', titleEn: 'Cart is empty' }
    );
  }

  const noteEl = document.getElementById('orderNoteInput');
  const orderTypeNow = document.querySelector('input[name="orderType"]:checked')?.value || 'take_away';
  if (orderTypeNow === 'delivery') {
    return posAlert(
      'Delivery orders are followed on the Delivery screen, not held here. Print the pre-bill to send it there, or switch the order type.',
      'طلبات التوصيل بتتابع من شاشة التوصيل، مش بتتعلق هنا. اطبع الفاتورة المبدئية عشان تروح هناك، أو غيّر نوع الطلب.',
      { titleAr: 'طلب توصيل', titleEn: 'Delivery order' }
    );
  }

  const pendingOrder = {
    id: Date.now(),
    holdNo: nextHeldOrderNo(),
    date: new Date().toISOString(),
    branchId: posBranchId(),
    cart: [...cart],
    customer: currentCustomer,
    orderType: document.querySelector('input[name="orderType"]:checked')?.value || 'take_away',
    salesman: document.getElementById('salesmanSelect')?.value || '',
    tableId: document.getElementById('tableSelect')?.value || '',
    address: selectedAddress,
    deliveryFee: currentDeliveryFee,
    note: noteEl ? noteEl.value.trim() : '',
    discountType: globalDiscountType,
    discountValue: globalDiscountValue,
    // What the cashier will actually charge: the line total less the discount plus
    // tax and delivery. window.currentGrandTotal was not always up to date when a
    // hold was taken, so the card showed the pre-discount amount.
    ...(function () {
      const intent = currentDraftIntent();
      const subtotal = (intent.items || []).reduce((s, i) => s + Number(i.qty || 0) * Number(i.price || 0), 0);
      const total = subtotal - Number(intent.discount || 0) + Number(intent.tax || 0) + Number(intent.deliveryFee || 0);
      return { subtotal: Math.round(subtotal * 100) / 100, total: Math.round(total * 100) / 100 };
    })()
  };

  const pending = readHeldOrders();
  pending.push(pendingOrder);
  localStorage.setItem('pendingOrders', JSON.stringify(pending));

  /* A held order is an open order, so it takes its number now from the tenant
     sequence for this shift and keeps it when it is finally closed. */
  (async () => {
    try {
      if (typeof apiFetch !== 'function') return;
      const r = await apiFetch('/kitchen-drafts/order-number', { method: 'POST' });
      if (!r || !r.success || !r.orderNo) return;
      const list = readHeldOrders();
      const rec = list.find(o => String(o.id) === String(pendingOrder.id));
      if (!rec) return;
      rec.orderNo = r.orderNo;
      rec.orderShiftId = r.shiftId || '';
      rec.orderDate = r.date || '';
      localStorage.setItem('pendingOrders', JSON.stringify(list));
      if (typeof updatePendingCount === 'function') updatePendingCount();
    } catch (e) { /* a hold with no number still closes on its own */ }
  })();

  resetCartAfterHold();
  updatePendingCount();
  posAlert(
    'Order held. Open it again from the ⏳ button at the top of the cart.',
    'تم تعليق الطلب. ترجعه من زر ⏳ اللي فوق في السلة.',
    { titleAr: 'تم التعليق', titleEn: 'Order held', okAr: 'تمام', okEn: 'OK' }
  );
}

/* The badge counts everything the held panel lists: the carts parked on this till
 * plus the kitchen orders still open on the server. Counting only the local carts
 * showed 0 on a till where seven kitchen orders were waiting, which reads as
 * "nothing to do". */
let openKitchenDraftIds = [];
let openDraftCountRequest = null;
let openDraftRetryTimer = null;

function paintPendingCount() {
  /* A cart parked after it went to the kitchen carries that kitchen order's id, and
   * the kitchen order is still open, so it is the same order twice. Count the open
   * kitchen orders once each and only the parked carts that are not one of them. */
  const openIds = new Set(openKitchenDraftIds);
  const parked = readHeldOrders().filter(heldOrderIsVisible)
    .filter(order => !order.kitchenDraftId || !openIds.has(String(order.kitchenDraftId)));
  const count = parked.length + openKitchenDraftIds.length;
  const btn = document.getElementById('pendingOrdersBtn');
  if (btn) btn.textContent = count;
  const headerBadge = document.getElementById('heldOrdersBadge');
  if (headerBadge) headerBadge.textContent = count;
}

function refreshOpenDraftCount(attempt) {
  if (openDraftCountRequest) return openDraftCountRequest;
  const tries = Number(attempt) || 0;
  openDraftCountRequest = (async () => {
    try {
      if (typeof apiFetch !== 'function') throw new Error('api not ready');
      let drafts = null;
      try {
        drafts = await apiFetch('/kitchen-drafts');
      } catch (e) {
        /* apiFetch carries the branch this till last chose. When that branch is not
         * one the signed-in account may open (a till that switched branch, or another
         * person's account signed in on the same device), the read is refused with
         * BRANCH_NOT_FOUND and the badge quietly loses the kitchen orders the panel
         * still lists. Ask once without the branch and let the server use the
         * account's own branch, which is the same list the panel shows. */
        drafts = await fetch('/api/kitchen-drafts', { credentials: 'include', cache: 'no-store' })
          .then(r => (r.ok ? r.json() : null));
        if (!Array.isArray(drafts)) throw e;
      }
      if (!Array.isArray(drafts)) throw new Error('unexpected kitchen draft list');
      openKitchenDraftIds = drafts.map(d => String(d.id));
      paintPendingCount();
    } catch (e) {
      /* The parked carts are already counted, so a failed kitchen read leaves the
       * badge short by exactly the orders the panel lists under مفتوحة على المطبخ:
       * seven parked carts and one open kitchen order read as seven. Say nothing,
       * keep the last known kitchen half, and read it again in a moment. */
      if (tries < 3 && !openDraftRetryTimer) {
        openDraftRetryTimer = setTimeout(function () {
          openDraftRetryTimer = null;
          refreshOpenDraftCount(tries + 1);
        }, 2000);
      }
    } finally {
      openDraftCountRequest = null;
    }
  })();
  return openDraftCountRequest;
}

function updatePendingCount() {
  paintPendingCount();
  refreshOpenDraftCount();
}

async function openPendingOrders() {
  /* One read of the open kitchen orders, used twice: to drop parked carts whose
   * kitchen order is gone (voided here or on another till), and to list the ones still
   * live. A failed read keeps every row - a network fault must not erase held work. */
  let openDrafts = null;
  try { openDrafts = await window.apiFetch('/kitchen-drafts'); } catch (e) { openDrafts = null; }
  if (Array.isArray(openDrafts)) {
    const openIds = new Set(openDrafts.map(d => String(d.id)));
    const all = readHeldOrders();
    const kept = all.filter(order => !order.kitchenDraftId || openIds.has(String(order.kitchenDraftId)));
    if (kept.length !== all.length) {
      try { localStorage.setItem('pendingOrders', JSON.stringify(kept)); } catch (e) {}
      try { updatePendingCount(); } catch (e) {}
    }
  }
  const pending = readHeldOrders();
  /* One order, one row. A cart parked after it went to the kitchen carries that kitchen
   * order's id, and the open kitchen row already is that order: listing both made the
   * list disagree with the badge, which has always counted it once. The kitchen row is
   * the one to resume, because resuming it restores the same cart. A failed kitchen read
   * lists every held row instead of hiding work. */
  const liveIds = new Set((Array.isArray(openDrafts) ? openDrafts : []).map(d => String(d.id)));
  let visible = pending
    .map((order, index) => ({ order, index }))
    .filter(entry => heldOrderIsVisible(entry.order))
    .filter(entry => !entry.order.kitchenDraftId || !liveIds.has(String(entry.order.kitchenDraftId)));

  // Held orders parked before hold numbers existed get one on first sight.
  if (visible.some(entry => !entry.order.holdNo)) {
    visible.forEach(entry => { if (!entry.order.holdNo) entry.order.holdNo = nextHeldOrderNo(); });
    localStorage.setItem('pendingOrders', JSON.stringify(pending));
  }

  if (visible.length === 0) {
    // Open kitchen orders used to be unreachable here: the empty message returned
    // before the drafts were appended, so an order nobody closed was invisible on the
    // till as well as on a kitchen screen that may not exist. Show the list whenever
    // there is anything at all to show.
    if (Array.isArray(openDrafts) && !openDrafts.length) {
      return posAlert(
        'No held orders. Press Hold to park an order and come back to it later.',
        'مفيش طلبات معلقة. اضغط "تعليق" عشان تحفظ طلب وترجعله بعدين.',
        { titleAr: 'الطلبات المعلقة', titleEn: 'Held orders' }
      );
    }
  }

  const title = document.getElementById('pendingOrdersTitle');
  if (title) {
    title.textContent = posText('Held Orders', 'الطلبات المعلقة');
    title.title = posText('The number on each row is the hold number. The bill number is issued when the order is closed.', 'الرقم اللي جنب كل طلب هو رقم التعليق. رقم الفاتورة بيتصدر لما تقفل الطلب.');
  }

  const closeBtn = document.getElementById('pendingOrdersCloseBtn');
  if (closeBtn) {
    closeBtn.textContent = posText('Close', 'إغلاق');
    closeBtn.title = posText('Close', 'إغلاق');
  }

  const list = document.getElementById('pendingOrdersList');
  list.innerHTML = '';

  /* Clearing a long list one row at a time is not a thing a cashier should do at a
   * handover. This deletes every held order on this till and cancels every kitchen
   * order still open on it, after one confirmation. Closed bills are not in either
   * set, so no sale is ever touched. */
  const clearAll = document.createElement('button');
  clearAll.className = 'btn btn-sm btn-secondary';
  clearAll.style.cssText = 'margin:0 0 10px;width:100%';
  clearAll.textContent = posText('Delete all held orders', 'حذف كل الطلبات المعلقة');
  clearAll.onclick = () => clearAllHeldOrders();
  list.appendChild(clearAll);

  visible.forEach(({ order, index }) => {
    const div = document.createElement('div');
    div.style.borderBottom = '1px solid #eee';
    div.style.padding = '10px';
    div.style.display = 'flex';
    div.style.justifyContent = 'space-between';
    div.style.alignItems = 'center';
    div.style.gap = '8px';

    const lineTotal = (order.cart || []).reduce((sum, i) => sum + (Number(i.price) || 0) * (Number(i.qty) || 1), 0);
    // A hold taken before the total was stored has no number: rebuild it from its own
    // discount and delivery so the card never shows the pre-discount amount.
    const legacyDiscount = String(order.discountType || 'none') === 'percent'
      ? lineTotal * Number(order.discountValue || 0) / 100
      : String(order.discountType || 'none') === 'value' ? Number(order.discountValue || 0) : 0;
    const rebuilt = lineTotal - legacyDiscount + Number(order.deliveryFee || 0);
    const orderTotal = Number.isFinite(Number(order.total)) && Number(order.total) > 0
      ? Number(order.total)
      : Math.round(rebuilt * 100) / 100;
    // The order number is assigned when the order is opened. Orders parked
    // before that existed only have the old hold number, so fall back to it
    // rather than print "undefined" or a bare "#".
    const rowNo = window.formatOrderNo(order.orderNo || order.holdNo || '');
    let info = `${rowNo ? rowNo + ' • ' : ''}${formatShiftTime(order.date)} • ${heldOrderLabel(order.orderType)} • ${(order.cart || []).length} ${posText('items', 'صنف')} • ${orderTotal.toFixed(2)} ${posText('EGP', 'ج.م')}`;
    if (order.customer && order.customer.name) info += ` • ${order.customer.name}`;
    if (order.note) info += ` • ${order.note}`;

    const infoEl = document.createElement('div');
    infoEl.textContent = info;

    const actions = document.createElement('div');
    actions.style.display = 'flex';
    actions.style.gap = '6px';
    actions.style.flexShrink = '0';

    const resumeBtn = document.createElement('button');
    resumeBtn.className = 'btn btn-sm btn-primary';
    resumeBtn.textContent = posText('Resume', 'استكمال');
    resumeBtn.onclick = () => restorePendingOrder(index);

    const deleteBtn = document.createElement('button');
    deleteBtn.className = 'btn btn-sm btn-secondary';
    deleteBtn.textContent = posText('Delete', 'حذف');
    deleteBtn.title = posText('Delete this held order', 'حذف الطلب المعلق ده');
    deleteBtn.onclick = () => deletePendingOrder(index);

    actions.appendChild(resumeBtn);
    actions.appendChild(deleteBtn);
    div.appendChild(infoEl);
    div.appendChild(actions);
    list.appendChild(div);
  });

  document.getElementById('pendingOrdersModal').style.display = 'flex';
  appendKitchenDraftsToHeldList(list, openDrafts);
}

// Open kitchen orders (sent, not closed) live in the same list so the Held
// button stays the one place a cashier looks for work in progress.
async function appendKitchenDraftsToHeldList(list, knownDrafts) {
  let drafts = [];
  if (Array.isArray(knownDrafts)) drafts = knownDrafts;
  else { try { drafts = await apiFetch('/kitchen-drafts') || []; } catch (e) { return; } }
  openKitchenDraftIds = Array.isArray(drafts) ? drafts.map(d => String(d.id)) : [];
  paintPendingCount();
  if (!drafts.length || !list) return;

  const head = document.createElement('div');
  head.style.cssText = 'margin:14px 0 4px;font-weight:800;font-size:13px;color:#78350f';
  head.textContent = posText('Open on the kitchen (not closed yet)', 'مفتوحة على المطبخ (لسه متقفلتش)');
  list.appendChild(head);

  drafts.forEach(draft => {
    const row = document.createElement('div');
    row.style.cssText = 'border-bottom:1px solid #eee;padding:10px;display:flex;justify-content:space-between;align-items:center;gap:8px';

    const when = draft.sentAt ? formatShiftTime(draft.sentAt) : '';
    let text = `${when} • ${heldOrderLabel(draft.orderType)} • ${(draft.items || []).length} ${posText('items', 'صنف')} • ${Number(draft.total || 0).toFixed(2)} ${posText('EGP', 'ج.م')}`;
    if (draft.customer && draft.customer.name) text += ` • ${draft.customer.name}`;

    const info = document.createElement('div');
    info.textContent = text;

    const btn = document.createElement('button');
    btn.className = 'btn btn-sm btn-primary';
    btn.textContent = posText('Resume', 'استكمال');
    btn.onclick = async () => {
      if (typeof window.resumeKitchenDraftById !== 'function') return;
      const ok = await posConfirm(
        'Resume this kitchen order? The current cart will be replaced.',
        'ترجع طلب المطبخ ده؟ السلة الحالية هتتستبدل.',
        { titleAr: 'استرجاع طلب مطبخ', titleEn: 'Resume kitchen order', okAr: 'استرجاع', okEn: 'Resume' }
      );
      if (!ok) return;
      document.getElementById('pendingOrdersModal').style.display = 'none';
      await window.resumeKitchenDraftById(draft.id);
    };

    /* The row could only be resumed, so a leftover from a failed send had no way to
     * be cleared from this panel. Void cancels it on the server and drops the row. */
    const voidBtn = document.createElement('button');
    voidBtn.className = 'btn btn-sm btn-secondary';
    voidBtn.textContent = posText('Void', 'إلغاء');
    voidBtn.title = posText('Void this kitchen order', 'إلغاء طلب المطبخ ده');
    voidBtn.onclick = async () => {
      const ok = await posConfirm(
        'Void this kitchen order? It stops being open, leaves this list, and nothing is charged.',
        'تلغي طلب المطبخ ده؟ هيقف عن إنه مفتوح، ويختفي من القائمة، ومفيش أي حساب.',
        { titleAr: 'إلغاء طلب المطبخ', titleEn: 'Void kitchen order', okAr: 'الغِ', okEn: 'Void', cancelAr: 'رجوع', cancelEn: 'Back', danger: true });
      if (!ok) return;
      /* An order on the kitchen is the manager's to cancel. */
      const allowed = await window.askManagerPin('Authorize voiding an order sent to the kitchen', 'اعتماد إلغاء طلب اتبعت للمطبخ');
      if (!allowed) return;
      try {
        await apiFetch('/kitchen-drafts/' + draft.id + '/void', { method: 'POST' });
      } catch (e) {
        const info = window.posErrorInfo ? window.posErrorInfo(e) : { en: e.message, ar: e.message };
        return posAlert('The kitchen order was not voided: ' + info.en, 'طلب المطبخ ما اتلغاش: ' + info.ar, { titleAr: 'ما اتلغاش', titleEn: 'Not voided' });
      }
      try { if (window.clearDraftReference) window.clearDraftReference(draft.id); } catch (e) {}
      try { if (window.dropHeldOrdersForDraft) window.dropHeldOrdersForDraft(draft.id); } catch (e) {}
      if (currentKitchenDraft && currentKitchenDraft.id === draft.id) {
        currentKitchenDraft = null;
        try { draftStatusPanel(); } catch (e) {}
      }
      openPendingOrders();
    };

    const rowActions = document.createElement('div');
    rowActions.style.cssText = 'display:flex;gap:6px;flex-shrink:0';
    rowActions.appendChild(btn);
    rowActions.appendChild(voidBtn);
    row.appendChild(info);
    row.appendChild(rowActions);
    list.appendChild(row);
  });
}

/* Deletes every held order on this till and cancels every kitchen order still open on
 * it. Only parked drafts and open kitchen orders: a closed or paid bill lives in the
 * sales record and is never in either list. */
async function clearAllHeldOrders() {
  const pending = readHeldOrders();
  const mine = pending.filter(order => heldOrderMatchesBranch(order));
  let drafts = [];
  try { drafts = (await apiFetch('/kitchen-drafts')) || []; } catch (e) { drafts = []; }
  const total = mine.length + drafts.length;
  if (!total) return posAlert('There is nothing held to delete.', 'مفيش طلبات معلقة تتحذف.');
  const ok = await posConfirm(
    'Delete ' + total + ' held and open kitchen orders on this till?\nHeld orders are cleared and open kitchen orders are cancelled. No closed bill is touched and nothing is charged.',
    'تحذف ' + total + ' طلب معلق ومفتوح على الكاشير؟\nالمعلقة هتتمسح وطلبات المطبخ المفتوحة هتتلغي. مفيش فاتورة مقفولة هتتلمس ومفيش أي حساب.',
    { titleAr: 'حذف كل المعلقة', titleEn: 'Delete all held', okAr: 'احذف الكل', okEn: 'Delete all', cancelAr: 'رجوع', cancelEn: 'Back', danger: true }
  );
  if (!ok) return;
  /* Cancelling the kitchen orders is the manager's call; the held orders that never
   * reached the kitchen go with them, so one PIN covers the whole clear. */
  if (drafts.length) {
    const allowed = await window.askManagerPin('Authorize cancelling the open kitchen orders', 'اعتماد إلغاء طلبات المطبخ المفتوحة');
    if (!allowed) return;
  }
  const failed = [];
  for (const draft of drafts) {
    try {
      await apiFetch('/kitchen-drafts/' + draft.id + '/void', { method: 'POST' });
      try { if (window.clearDraftReference) window.clearDraftReference(draft.id); } catch (e) {}
      try { if (window.dropHeldOrdersForDraft) window.dropHeldOrdersForDraft(draft.id); } catch (e) {}
    } catch (e) {
      const info = window.posErrorInfo ? window.posErrorInfo(e) : { en: e.message, ar: e.message };
      failed.push((window.formatOrderNo(draft.orderNo) || draft.id) + ': ' + info.en);
    }
  }
  localStorage.setItem('pendingOrders', JSON.stringify(pending.filter(order => !heldOrderMatchesBranch(order))));
  if (currentKitchenDraft && drafts.some(draft => draft.id === currentKitchenDraft.id)) {
    currentKitchenDraft = null;
    try { draftStatusPanel(); } catch (e) {}
  }
  updatePendingCount();
  if (failed.length) {
    posAlert('These kitchen orders could not be cancelled: ' + failed.join(' | '), 'طلبات المطبخ دي ما اتلغتش: ' + failed.join(' | '), { titleAr: 'ما اتلغتش', titleEn: 'Not cancelled' });
  } else if (window.showToast) {
    window.showToast(posText('All held orders are deleted.', 'كل الطلبات المعلقة اتحذفت.'), 'success');
  }
  openPendingOrders();
}

async function restorePendingOrder(index) {
  /* An open kitchen order used to be a dead end: the cashier was told to close it
   * first, and a shop that prints tickets without the kitchen display has nothing on
   * screen to close it with. It is offered as a choice instead - the cashier decides,
   * and the till is never left with no way forward. */
  /* Resuming the very order that is open is not a conflict: it is the same order. */
  let sameOpenOrder = false;
  if (currentKitchenDraft) {
    try {
      const held = readHeldOrders()[index];
      sameOpenOrder = !!(held && held.kitchenDraftId && held.kitchenDraftId === currentKitchenDraft.id);
    } catch (e) {}
  }
  if (currentKitchenDraft && !sameOpenOrder) {
    const no = currentKitchenDraft.orderNo ? (' ' + window.formatOrderNo(currentKitchenDraft.orderNo)) : '';
    const drop = await posConfirm(
      'A kitchen order is still open on this till' + no + '.\nCancel it and open the held order instead? The cart on screen belongs to it and will be cleared.',
      'في طلب مطبخ لسه مفتوح على الكاشير' + no + '.\nألغيه وأفتح الطلب المعلق بدله؟ السلة اللي على الشاشة بتاعته وهتتفضى.',
      { titleAr: 'طلب المطبخ مفتوح', titleEn: 'Kitchen order is open', okAr: 'إلغاء وفتح المعلق', okEn: 'Cancel and open', cancelAr: 'رجوع', cancelEn: 'Back', danger: true }
    );
    if (!drop) return;
    /* Cancelling the open kitchen order takes the manager, as everywhere else. */
    const allowed = await window.askManagerPin('Authorize voiding an order sent to the kitchen', 'اعتماد إلغاء طلب اتبعت للمطبخ');
    if (!allowed) return;
    try { await window.apiFetch('/kitchen-drafts/' + currentKitchenDraft.id + '/void', { method: 'POST' }); } catch (e) { /* the till moves on regardless */ }
    try { if (window.clearDraftReference) window.clearDraftReference(currentKitchenDraft.id); } catch (e) {}
    try { if (window.dropHeldOrdersForDraft) window.dropHeldOrdersForDraft(currentKitchenDraft.id); } catch (e) {}
    try { localStorage.removeItem(window.draftIntentKey ? window.draftIntentKey() : ''); } catch (e) {}
    currentKitchenDraft = null;
    cart = [];
    try { updateCartDisplay(); } catch (e) {}
    try { draftStatusPanel(); } catch (e) {}
  }

  const pending = readHeldOrders();
  const order = pending[index];
  if (!order) {
    updatePendingCount();
    document.getElementById('pendingOrdersModal').style.display = 'none';
    return posAlert(
      'That held order is gone. Open the list again.',
      'الطلب المعلق ده مش موجود خلاص. افتح القائمة تاني.',
      { titleAr: 'الطلب مش موجود', titleEn: 'Order not found' }
    );
  }

  if (cart.length > 0) {
    const proceed = await posConfirm(
      'The current cart will be cleared and replaced with the held order. Continue?',
      'السلة الحالية هتتمسح ويتحط مكانها الطلب المعلق. تحب نكمل؟',
      { titleAr: 'استرجاع الطلب المعلق', titleEn: 'Resume held order', okAr: 'استرجاع', okEn: 'Resume' }
    );
    if (!proceed) return;
  }

  cart = Array.isArray(order.cart) ? order.cart : [];
  if (order.customer) selectCustomer(order.customer);
  else clearSelectedCustomer();

  if (order.address) await setAddressAndFee(order.address);
  else currentDeliveryFee = 0;

  const radio = document.querySelector(`input[name="orderType"][value="${order.orderType}"]`);
  if (radio) { radio.checked = true; toggleOrderType(); }

  if (order.orderType === 'dine_in') {
    try { await loadTables(); } catch (e) { console.warn('Tables could not be reloaded', e); }
  }

  if (order.salesman) {
    const salesmanSelect = document.getElementById('salesmanSelect');
    if (salesmanSelect) salesmanSelect.value = order.salesman;
  }

  let tableMissing = false;
  if (order.tableId) {
    const tableSelect = document.getElementById('tableSelect');
    if (tableSelect) {
      tableSelect.value = order.tableId;
      tableMissing = tableSelect.value !== order.tableId;
    }
  }

  const noteEl = document.getElementById('orderNoteInput');
  if (noteEl) noteEl.value = order.note || '';
  globalDiscountType = order.discountType || 'none';
  globalDiscountValue = Number(order.discountValue) || 0;

  updateCartDisplay();

  // The resumed order keeps the number it was given when it was held, so closing
  // it never takes a second one.
  window.currentHeldOrderNo = order.orderNo || '';
  pending.splice(index, 1);
  localStorage.setItem('pendingOrders', JSON.stringify(pending));
  updatePendingCount();
  document.getElementById('pendingOrdersModal').style.display = 'none';

  /* The order went to the kitchen before it was parked: resuming it has to close
   * that same kitchen order, not send a second one. */
  if (order.kitchenDraftId && typeof window.attachKitchenDraft === 'function') {
    await window.attachKitchenDraft(order.kitchenDraftId);
  }

  if (tableMissing) {
    posAlert(
      'That table is no longer on the list, so the order came back without a table. Pick a table before you close it.',
      'الطاولة دي مش في القائمة، فالطلب رجع من غير طاولة. اختار طاولة قبل ما تقفل الفاتورة.',
      { titleAr: 'الطاولة غير موجودة', titleEn: 'Table not found' }
    );
  }
}

/* Ali's flow: sending to the kitchen prints the ticket and parks the order in the
 * same press. The cart is emptied and the order waits in the held list, ready to
 * resume for payment, so there is never a half-sent order sitting in the cart. */
window.parkOrderAfterSend = function (draft) {
  if (!draft || !draft.id) return;
  const noteEl = document.getElementById('orderNoteInput');
  const orderTypeNow = document.querySelector('input[name="orderType"]:checked')?.value || 'take_away';
  const pendingOrder = {
    id: Date.now(),
    holdNo: nextHeldOrderNo(),
    date: new Date().toISOString(),
    branchId: posBranchId(),
    cart: [...cart],
    customer: currentCustomer,
    orderType: orderTypeNow,
    salesman: document.getElementById('salesmanSelect')?.value || '',
    tableId: document.getElementById('tableSelect')?.value || '',
    address: selectedAddress,
    deliveryFee: currentDeliveryFee,
    note: noteEl ? noteEl.value.trim() : '',
    discountType: globalDiscountType,
    discountValue: globalDiscountValue,
    // The number the order took when it went to the kitchen, and the draft itself,
    // so resuming it closes the same kitchen order instead of sending a second one.
    orderNo: draft.orderNo || '',
    kitchenDraftId: draft.localOnly ? '' : draft.id,
    ...(function () {
      const intent = currentDraftIntent();
      const subtotal = (intent.items || []).reduce((s, i) => s + Number(i.qty || 0) * Number(i.price || 0), 0);
      const total = subtotal - Number(intent.discount || 0) + Number(intent.tax || 0) + Number(intent.deliveryFee || 0);
      return { subtotal: Math.round(subtotal * 100) / 100, total: Math.round(total * 100) / 100 };
    })()
  };
  const pending = readHeldOrders();
  pending.push(pendingOrder);
  localStorage.setItem('pendingOrders', JSON.stringify(pending));
  updatePendingCount();
  // The order is parked, not open on this till: clear the cart and the active draft.
  try { if (window.clearDraftReference) window.clearDraftReference(draft.id); } catch (e) {}
  try { localStorage.removeItem(window.draftIntentKey ? window.draftIntentKey() : ''); } catch (e) {}
  /* currentKitchenDraft is declared with let in kitchen-drafts-pos.js, so it is a
   * script binding, not a property of window. Writing window.currentKitchenDraft left
   * the real one set, and every held order was refused afterwards with "a kitchen
   * order is open" until the page was reloaded. */
  currentKitchenDraft = null;
  resetCartAfterHold();
  if (window.showToast) {
    window.showToast(posText(
      'Sent to the kitchen and parked as ' + pendingOrder.holdNo + '. Resume it from the held list to take payment.',
      'اتبعت للمطبخ واتعلق رقم ' + pendingOrder.holdNo + '. استرجعه من قائمة المعلقة عشان تحصّل.'), 'success');
  }
};

async function deletePendingOrder(index) {
  const sure = await posConfirm(
    'Delete this held order?',
    'تحذف الطلب المعلق ده؟',
    { titleAr: 'حذف طلب معلق', titleEn: 'Delete held order', okAr: 'حذف', okEn: 'Delete', danger: true }
  );
  if (!sure) return;

  const pending = readHeldOrders();
  if (!pending[index]) {
    updatePendingCount();
    document.getElementById('pendingOrdersModal').style.display = 'none';
    return;
  }

  pending.splice(index, 1);
  localStorage.setItem('pendingOrders', JSON.stringify(pending));
  updatePendingCount();
  document.getElementById('pendingOrdersModal').style.display = 'none';
  if (pending.some(heldOrderIsVisible)) openPendingOrders();
}

function openAddAddressModal() {
  if (!currentCustomer) { posAlert('Select a customer first.', 'اختار عميل الأول.'); return; }
  document.getElementById('addressModal').style.display = 'flex';
  // reset fields
  ['addrArea', 'addrStreet', 'addrBuilding', 'addrFloor', 'addrApt', 'addrExtra'].forEach(id => document.getElementById(id).value = '');
}

async function saveCheckCustomerAddress() {
  const addr = {
    area: document.getElementById('addrArea').value.trim(),
    street: document.getElementById('addrStreet').value.trim(),
    building: document.getElementById('addrBuilding').value.trim(),
    floor: document.getElementById('addrFloor').value.trim(),
    apt: document.getElementById('addrApt').value.trim(),
    extra: document.getElementById('addrExtra').value.trim(),
    id: Date.now()
  };

  if (!addr.street && !addr.area) { posAlert('Enter an area or a street.', 'اكتب المنطقة أو الشارع.'); return; }

  if (!currentCustomer.addresses) currentCustomer.addresses = [];
  currentCustomer.addresses.push(addr);

  try {
    if (window.electronAPI && window.electronAPI.saveCustomer) {
      const result = await window.electronAPI.saveCustomer(currentCustomer);
      if (result) {
        currentCustomer = result;
      }
    } else {
      window.DB.saveCustomer(currentCustomer);
    }
  } catch (e) {
    console.error('Failed to sync customer address, saving locally', e);
    window.DB.saveCustomer(currentCustomer);
  }

  // Refresh list
  selectCustomer(currentCustomer);

  // Select the new one
  const select = document.getElementById('custAddressSelect');
  select.value = currentCustomer.addresses.length - 1;
  selectedAddress = addr;

  document.getElementById('addressModal').style.display = 'none';
}

// ===================== MANAGER PIN SYSTEM =====================
// Uses global requireManagerPin, confirmManagerPin, cancelManagerPin from js/shared-nav.js

// ===================== SPLIT PAYMENT SYSTEM =====================
window.openSplitPaymentModal = function() {
  if (cart.length === 0) return;
  const total = Math.round((currentGrandTotal || 0) * 100) / 100;
  const totalLabel = document.getElementById('splitTotalLabel');
  if (totalLabel) totalLabel.textContent = `${total.toFixed(2)} ${t('currency') || 'EGP'}`;

  const cashInput = document.getElementById('splitCashInput');
  const cardInput = document.getElementById('splitCardInput');
  if (cashInput) {
    cashInput.value = total.toFixed(2);
    cashInput.max = total.toFixed(2);
    cashInput.min = '0';
  }
  if (cardInput) {
    cardInput.value = '0.00';
    cardInput.max = total.toFixed(2);
    cardInput.min = '0';
  }

  document.getElementById('splitPaymentModal').style.display = 'flex';
  calculateSplitDifference();
};

window.closeSplitPaymentModal = function() {
  document.getElementById('splitPaymentModal').style.display = 'none';
};

window.onSplitCashInput = function() {
  const total = Math.round((currentGrandTotal || 0) * 100) / 100;
  const cashEl = document.getElementById('splitCashInput');
  const cardEl = document.getElementById('splitCardInput');
  if (!cashEl || !cardEl) return;

  const rawVal = cashEl.value.trim();
  if (rawVal === '') {
    cardEl.value = total.toFixed(2);
    calculateSplitDifference();
    return;
  }

  let cash = parseFloat(rawVal);
  if (isNaN(cash) || cash < 0) {
    cash = 0;
  }
  if (cash > total) {
    cash = total;
    cashEl.value = total.toFixed(2);
  }

  const card = Math.max(0, Math.round((total - cash) * 100) / 100);
  cardEl.value = card.toFixed(2);
  calculateSplitDifference();
};

window.onSplitCardInput = function() {
  const total = Math.round((currentGrandTotal || 0) * 100) / 100;
  const cashEl = document.getElementById('splitCashInput');
  const cardEl = document.getElementById('splitCardInput');
  if (!cashEl || !cardEl) return;

  const rawVal = cardEl.value.trim();
  if (rawVal === '') {
    cashEl.value = total.toFixed(2);
    calculateSplitDifference();
    return;
  }

  let card = parseFloat(rawVal);
  if (isNaN(card) || card < 0) {
    card = 0;
  }
  if (card > total) {
    card = total;
    cardEl.value = total.toFixed(2);
  }

  const cash = Math.max(0, Math.round((total - card) * 100) / 100);
  cashEl.value = cash.toFixed(2);
  calculateSplitDifference();
};

window.onSplitCashBlur = function() {
  const cashEl = document.getElementById('splitCashInput');
  if (!cashEl) return;
  if (cashEl.value.trim() === '' || isNaN(parseFloat(cashEl.value))) {
    cashEl.value = '0.00';
  } else {
    cashEl.value = parseFloat(cashEl.value).toFixed(2);
  }
  window.onSplitCashInput();
};

window.onSplitCardBlur = function() {
  const cardEl = document.getElementById('splitCardInput');
  if (!cardEl) return;
  if (cardEl.value.trim() === '' || isNaN(parseFloat(cardEl.value))) {
    cardEl.value = '0.00';
  } else {
    cardEl.value = parseFloat(cardEl.value).toFixed(2);
  }
  window.onSplitCardInput();
};

window.calculateSplitDifference = function() {
  const total = Math.round((currentGrandTotal || 0) * 100) / 100;
  const cash = parseFloat(document.getElementById('splitCashInput')?.value || 0) || 0;
  const card = parseFloat(document.getElementById('splitCardInput')?.value || 0) || 0;
  const sum = Math.round((cash + card) * 100) / 100;
  const diff = Math.round((total - sum) * 100) / 100;

  const label = document.getElementById('splitDiffLabel');
  const banner = document.getElementById('splitDiffBanner');
  const confirmBtn = document.getElementById('splitConfirmBtn');

  if (Math.abs(diff) < 0.01) {
    if (banner) {
      banner.style.background = '#e8f5e9';
      banner.style.color = '#2e7d32';
    }
    if (label) label.textContent = `✓ ${t('amount_matches_total') || 'Amount matches Grand Total'}`;
    if (confirmBtn) {
      confirmBtn.disabled = false;
      confirmBtn.style.opacity = '1';
      confirmBtn.style.cursor = 'pointer';
    }
  } else {
    if (banner) {
      banner.style.background = '#ffebee';
      banner.style.color = '#c62828';
    }
    if (label) {
      if (diff > 0) {
        label.textContent = `${t('remaining') || 'Remaining'}: ${diff.toFixed(2)} ${t('currency') || 'EGP'}`;
      } else {
        label.textContent = `${t('overage') || 'Overage'}: ${Math.abs(diff).toFixed(2)} ${t('currency') || 'EGP'}`;
      }
    }
    if (confirmBtn) {
      confirmBtn.disabled = true;
      confirmBtn.style.opacity = '0.5';
      confirmBtn.style.cursor = 'not-allowed';
    }
  }
};

window.confirmSplitPayment = function() {
  const total = Math.round((currentGrandTotal || 0) * 100) / 100;
  const cash = parseFloat(document.getElementById('splitCashInput')?.value || 0) || 0;
  const card = parseFloat(document.getElementById('splitCardInput')?.value || 0) || 0;
  const sum = Math.round((cash + card) * 100) / 100;

  if (Math.abs(sum - total) > 0.01) {
    posAlert(`Total paid (${sum.toFixed(2)}) must equal the receipt total (${total.toFixed(2)}) exactly.`, `المبلغ المدفوع (${sum.toFixed(2)}) لازم يساوي إجمالي الفاتورة (${total.toFixed(2)}) بالظبط.`);
    return;
  }

  document.getElementById('splitPaymentModal').style.display = 'none';
  processSale('split');
};

// ===================== GLOBAL DISCOUNT SYSTEM =====================
let globalDiscountType = 'none';
let globalDiscountValue = 0;

window.openGlobalDiscountModal = function() {
  requireManagerPin('Authorize global discount', () => {
    document.getElementById('globalDiscountType').value = globalDiscountType;
    document.getElementById('globalDiscountVal').value = globalDiscountValue;
    document.getElementById('globalDiscountModal').style.display = 'flex';
  });
};

window.closeGlobalDiscountModal = function() {
  document.getElementById('globalDiscountModal').style.display = 'none';
};

window.saveGlobalDiscount = function() {
  globalDiscountType = document.getElementById('globalDiscountType').value;
  globalDiscountValue = parseFloat(document.getElementById('globalDiscountVal').value || 0);
  updateCartSummary();
  closeGlobalDiscountModal();
};

// ===================== DISCOUNT MODAL =====================
function openDiscountModal(index) {
  requireManagerPin('Authorize discount on item', () => {
    currentDiscountIndex = index;
    const item = cart[index];
    document.getElementById('discountType').value = item.discount?.type || 'none';
    document.getElementById('discountValue').value = item.discount?.value || 0;
    document.getElementById('discountModal').style.display = 'flex';
  });
}

function closeDiscountModal() {
  currentDiscountIndex = null;
  document.getElementById('discountModal').style.display = 'none';
}

function saveDiscount() {
  const type = document.getElementById('discountType').value;
  const value = parseFloat(document.getElementById('discountValue').value);
  if (!cart[currentDiscountIndex]) return;
  cart[currentDiscountIndex].discount = { type, value: isNaN(value) ? 0 : value };
  updateCartDisplay();
  closeDiscountModal();
}

// Remove from cart with manager PIN gate
window.removeFromCart = function (index) {
  requireManagerPin('Authorize item removal from cart', () => {
    cart.splice(index, 1);
    updateCartDisplay();
  });
};


// ===================== CART =====================
let pendingProduct = null;
let selectedAddons = [];
let selectedSize = null; // {id, name, price}
let selectedOptions = []; // [{groupId, groupName, productId, name, priceDelta}]

// Option groups: "choose 2 from these", "choose 4 from those". A group carries a
// minimum, a maximum and its own list of choices, each with a price delta that
// may be zero (the choice is already inside the box price).
function optionGroupsOf(product) {
  const groups = product && Array.isArray(product.optionGroups) ? product.optionGroups : [];
  return groups.filter(g => g && String(g.name || '').trim() && Array.isArray(g.choices) && g.choices.length);
}
/* The same choice can be picked more than once (Ali, 10 Dec: a box can hold two of
 * the same sandwich), so the cart, the receipt and the ticket print "2x شيش وقطن"
 * with the addition counted per instance, not the same name twice. */
function groupedOptions(options) {
  const map = new Map();
  (options || []).forEach(function (o) {
    /* Choices normally carry ids; a rebuilt line may not, so fall back to the name
     * rather than letting two different choices share one bucket. */
    const key = String(o.groupId || o.groupName || '') + ':' + String(o.productId || o.name || '');
    const cur = map.get(key) || { name: o.name, priceDelta: Number(o.priceDelta) || 0, count: 0 };
    cur.count += 1;
    map.set(key, cur);
  });
  return Array.from(map.values()).map(function (entry) {
    const total = Math.round((entry.priceDelta * entry.count) * 100) / 100;
    return {
      name: entry.name,
      count: entry.count,
      priceDelta: entry.priceDelta,
      total: total,
      label: (entry.count > 1 ? entry.count + 'x ' : '') + entry.name,
      priceText: total > 0 ? ' (+' + total.toFixed(2) + ')' : ''
    };
  });
}

function optionGroupLimits(group) {
  const max = Number(group.max);
  const min = Number(group.min);
  const required = group.required !== false;
  const limit = Number.isFinite(max) && max > 0 ? Math.floor(max) : ((group.choices || []).length);
  const low = Number.isFinite(min) && min > 0 ? Math.floor(min) : 0;
  return { min: required ? Math.max(1, low) : low, max: limit, required: required };
}
function optionGroupChoices(group) {
  const parts = window.DB.getParts();
  return (group.choices || []).map(function (choice) {
    const id = String(choice && (choice.productId ?? choice.id));
    const part = parts.find(function (p) { return String(p.id) === id; });
    if (!part || part.isActive === false) return null;
    return { productId: id, name: part.name, priceDelta: Number(choice && choice.priceDelta) || 0 };
  }).filter(Boolean);
}
function optionsSignature(options) {
  return (options || []).map(function (o) { return String(o.groupId) + ':' + String(o.productId); }).sort().join(',');
}
function optionsPrice(options) {
  return (options || []).reduce(function (sum, o) { return sum + (Number(o.priceDelta) || 0); }, 0);
}

async function addToCart(product) {
  if (!hasOpenShift()) { window.requireOpenShift(); return; }
  const isBundleProduct = product.itemType === 'bundle' || product.type === 'bundle';
  if (isBundleProduct) {
    if (product.isActive === false) { posAlert('This offer is stopped, so it cannot be sold.', 'العرض موقوف، فمش ينفع يتباع.'); return; }
    if (product.recipeAvailable === false) { posAlert('This offer is not available: ' + (product.recipeUnavailableReason || 'check the offer items'), 'العرض غير متاح: ' + (product.recipeUnavailableReason || 'راجع أصناف العرض')); return; }
    if (optionGroupsOf(product).length) { prodWithAddons(product); return; }
    addItemToCartFinal(product, [], null);
    return;
  }
  if(product.isActive===false || product.recipeAvailable===false) {posAlert('This item is not available: its recipe is missing or invalid. Check the item setup.', 'الصنف غير متاح: الريسبي ناقصة أو غير صالحة، راجع إعدادات الصنف.');return;}
  // Only a stock-tracked item can be short. An item with no recipe that the shop
  // never counted is unlimited: it sells with no check and no prompt. The server
  // marks which is which (stockTracked) because a 0 used to mean both.
  const trackedStock = product.stockTracked === true || product.trackStock === true;
  if (trackedStock && Number(product.stock) <= 0
      && product.itemType !== 'bundle' && product.itemType !== 'service') {
    const goOn = await posConfirm('"' + product.name + '" has no stock left. Add it anyway?',
      '"' + product.name + '" مخزونه صفر. تحبه في الطلب برضه؟',
      { titleAr: 'المخزون صفر', titleEn: 'No stock', okAr: 'ضيفه', okEn: 'Add it', cancelAr: 'رجوع', cancelEn: 'Back' });
    if (!goOn) return;
  }
  // Logic: 
  // 1. If hasSizes -> Open Modal (Force size selection).
  // 2. If allowAllAddons or specific addons -> Open Modal.
  // 3. Else -> Add directly (Single, No Addons).

  const hasSpecificAddons = product.allowedAddons && product.allowedAddons.length > 0;
  const allowsAll = !!product.allowAllAddons;
  const hasSizes = !!product.hasSizes;
  const hasOptions = optionGroupsOf(product).length > 0;

  if (hasSizes || hasSpecificAddons || allowsAll || hasOptions) {
    prodWithAddons(product);
  } else {
    addItemToCartFinal(product, [], null);
  }
}

function prodWithAddons(product) {
  pendingProduct = product;
  selectedAddons = [];
  selectedSize = null;
  selectedOptions = [];

  const modal = document.getElementById('addonsModal');
  document.getElementById('addonsProductTitle').textContent = product.name;

  document.getElementById('addonModalNote').value = ''; // Reset note

  // Setup Sizes
  const sizeArea = document.getElementById('size-selection-area');
  const sizeList = document.getElementById('sizes-list');

  if (product.hasSizes && product.sizes && product.sizes.length > 0) {
    sizeArea.style.display = 'block';
    sizeList.innerHTML = '';

    // Auto-select first? Or require click? 
    // Let's require click visually, but maybe default to first?
    // Better to require click.

    product.sizes.filter(size=>size.isActive!==false && !(product.recipeUnavailableSizes||[]).includes(String(size.id))).forEach(size => {
      const btn = document.createElement('button');
      btn.className = 'btn btn-outline-primary size-btn'; // need css for active
      btn.textContent = `${size.name} (${size.price})`;
      btn.style.border = '1px solid #ccc';
      btn.style.padding = '5px 10px';
      btn.style.cursor = 'pointer';

      btn.onclick = (e) => {
        // Highlight logic
        document.querySelectorAll('.size-btn').forEach(b => b.style.background = 'white');
        e.target.style.background = '#d0eaff';
        selectedSize = size;
      };
      sizeList.appendChild(btn);
    });
  } else {
    sizeArea.style.display = 'none';
    selectedSize = null; // Single product
  }

  renderOptionGroups(product);

  // Setup Addons
  const list = document.getElementById('addonsList');
  list.innerHTML = '<p>Loading...</p>';
  modal.style.display = 'flex';

  let allowedItems = [];
  const allParts = window.DB.getParts().filter(item=>item.isActive!==false && item.recipeAvailable!==false);

  if (product.allowAllAddons) {
    // Case-insensitive category matching (consistent with products-app.js)
    allowedItems = allParts.filter(p => isAddonCategory(p.category));
  } else {
    // Use loose equality (==) to handle int/string ID mismatches
    const allowedAddons = product.allowedAddons || [];
    allowedItems = allParts.filter(p => allowedAddons.some(aid => aid == p.id));
  }

  list.innerHTML = '';
  if (allowedItems.length === 0) {
    list.innerHTML = '<p>No add-ons available.</p>';
  } else {
    allowedItems.forEach(addon => {
      const div = document.createElement('div');
      div.style.padding = '5px';
      div.style.borderBottom = '1px solid #eee';
      div.innerHTML = `
        <label style="cursor:pointer; display:flex; justify-content:space-between;">
           <span>
             <input type="checkbox" value="${addon.id}" data-price="${addon.price}" data-name="${addon.name}" onchange="toggleAddonSelection(this)">
             ${addon.name}
           </span>
           <span>+${addon.price}</span>
        </label>
      `;
      list.appendChild(div);
    });
  }
}

function renderOptionGroups(product) {
  const area = document.getElementById('option-groups-area');
  if (!area) return;
  const groups = optionGroupsOf(product);
  area.innerHTML = '';
  if (!groups.length) { area.style.display = 'none'; return; }
  const ar = (localStorage.getItem('pos_language') || 'en') === 'ar';
  area.style.display = 'block';
  groups.forEach(function (group) {
    const limits = optionGroupLimits(group);
    const box = document.createElement('div');
    box.style.cssText = 'border:1px solid #cbd5e1;border-radius:8px;padding:8px 10px;margin-bottom:8px;background:#f8fafc;';
    const head = document.createElement('div');
    head.style.cssText = 'font-weight:800;font-size:13px;margin-bottom:6px;display:flex;justify-content:space-between;gap:8px;';
    const title = document.createElement('span');
    title.textContent = group.name;
    const gid = String(group.id ?? group.name);
    const picked = selectedOptions.filter(function (o) { return String(o.groupId) === gid; });
    const pickedTotal = Math.round(picked.reduce(function (sum, o) { return sum + (Number(o.priceDelta) || 0); }, 0) * 100) / 100;
    const hint = document.createElement('span');
    const need = limits.min === limits.max ? String(limits.max) : (limits.min + '-' + limits.max);
    /* The running count is what stops a cashier overshooting, and the running total
     * shows the +40 before the box goes into the cart. */
    hint.textContent = (ar ? 'اختار ' : 'choose ') + need + ' · ' + picked.length + (ar ? ' من ' : ' of ') + limits.max
      + (pickedTotal > 0 ? ' · +' + pickedTotal.toFixed(2) : '');
    hint.style.cssText = 'color:' + (picked.length >= limits.max ? '#15803d' : '#b45309') + ';font-weight:700;font-size:12px;';
    head.appendChild(title); head.appendChild(hint);
    box.appendChild(head);
    const choices = optionGroupChoices(group);
    if (!choices.length) {
      const empty = document.createElement('div');
      empty.style.cssText = 'font-size:12px;color:#b91c1c;';
      empty.textContent = ar ? 'مفيش أصناف متاحة في المجموعة دي.' : 'No available items in this group.';
      box.appendChild(empty);
    }
    choices.forEach(function (choice) {
      const pid = String(choice.productId);
      const count = selectedOptions.filter(function (o) {
        return String(o.groupId) === gid && String(o.productId) === pid;
      }).length;
      const row = document.createElement('div');
      row.style.cssText = 'display:flex;justify-content:space-between;align-items:center;gap:8px;padding:5px 2px;font-size:13px;';
      const left = document.createElement('span');
      left.textContent = choice.name + (count > 1 ? '  x' + count : '');
      const right = document.createElement('span');
      right.style.cssText = 'display:flex;align-items:center;gap:8px;';
      const price = document.createElement('span');
      price.style.cssText = 'color:' + (choice.priceDelta > 0 ? '#b45309' : '#64748b') + ';font-weight:700;';
      price.textContent = choice.priceDelta > 0 ? '+' + choice.priceDelta.toFixed(2) : (ar ? 'داخل السعر' : 'included');
      /* One pattern for every box: minus, the count, plus. No second mode to explain. */
      const minus = document.createElement('button');
      minus.type = 'button';
      minus.textContent = '−';
      minus.disabled = count === 0;
      minus.style.cssText = 'width:26px;height:26px;border-radius:9999px;border:1px solid #cbd5e1;background:#fff;font-weight:900;font-size:15px;line-height:1;cursor:pointer;color:#334155;' + (count === 0 ? 'opacity:.4;cursor:default;' : '');
      minus.onclick = function () { setOptionCount(gid, group, choice, count - 1); };
      const num = document.createElement('span');
      num.textContent = String(count);
      num.style.cssText = 'min-width:16px;text-align:center;font-weight:900;color:#0f172a;';
      const plus = document.createElement('button');
      plus.type = 'button';
      plus.textContent = '+';
      plus.disabled = picked.length >= limits.max;
      plus.style.cssText = 'width:26px;height:26px;border-radius:9999px;border:1px solid #cbd5e1;background:#fff;font-weight:900;font-size:15px;line-height:1;cursor:pointer;color:#334155;' + (picked.length >= limits.max ? 'opacity:.4;cursor:default;' : '');
      plus.onclick = function () { setOptionCount(gid, group, choice, count + 1); };
      right.appendChild(price); right.appendChild(minus); right.appendChild(num); right.appendChild(plus);
      row.appendChild(left); row.appendChild(right);
      box.appendChild(row);
    });
    area.appendChild(box);
  });
}

/* One more or one fewer of the same choice. The group maximum is the only limit, and
 * each instance keeps its own addition. */
function setOptionCount(groupId, group, choice, next) {
  const limits = optionGroupLimits(group || {});
  const pid = String(choice.productId);
  const mine = selectedOptions.filter(function (o) { return String(o.groupId) === groupId; }).length;
  const have = selectedOptions.filter(function (o) {
    return String(o.groupId) === groupId && String(o.productId) === pid;
  }).length;
  const ar = (localStorage.getItem('pos_language') || 'en') === 'ar';
  let want = Math.max(0, next);
  if (want > have && limits.max && mine >= limits.max) {
    posAlert('You can choose up to ' + limits.max + ' from "' + (group ? group.name : '') + '".', 'تقدر تختار ' + limits.max + ' بس من "' + (group ? group.name : '') + '".');
    want = have;
  }
  if (want > have) {
    for (let i = have; i < want; i++) {
      selectedOptions.push({
        groupId: groupId,
        groupName: String(choice.groupName || (group && group.name) || ''),
        productId: pid,
        name: choice.name,
        priceDelta: Number(choice.priceDelta) || 0
      });
    }
  } else if (want < have) {
    let toDrop = have - want;
    selectedOptions = selectedOptions.filter(function (o) {
      if (toDrop > 0 && String(o.groupId) === groupId && String(o.productId) === pid) { toDrop -= 1; return false; }
      return true;
    });
  }
  if (pendingProduct) renderOptionGroups(pendingProduct);
}

function toggleOptionSelection(cb) {
  const groupId = String(cb.dataset.groupId);
  const groups = optionGroupsOf(pendingProduct);
  const group = groups.find(function (g) { return String(g.id ?? g.name) === groupId; });
  const limits = optionGroupLimits(group || {});
  const ar = (localStorage.getItem('pos_language') || 'en') === 'ar';
  if (cb.checked) {
    const already = selectedOptions.filter(function (o) { return String(o.groupId) === groupId; }).length;
    if (limits.max && already >= limits.max) {
      cb.checked = false;
      posAlert('You can choose up to ' + limits.max + ' from "' + (group ? group.name : '') + '".', 'تقدر تختار ' + limits.max + ' بس من "' + (group ? group.name : '') + '".');
      return;
    }
    selectedOptions.push({
      groupId: groupId,
      groupName: cb.dataset.groupName,
      productId: String(cb.value),
      name: cb.dataset.name,
      priceDelta: parseFloat(cb.dataset.price) || 0
    });
  } else {
    selectedOptions = selectedOptions.filter(function (o) {
      return !(String(o.groupId) === groupId && String(o.productId) === String(cb.value));
    });
  }
}

function toggleAddonSelection(cb) {
  // Keep original ID type — may be string (MongoDB) or int (localStorage)
  const rawId = cb.value;
  const id = isNaN(rawId) ? rawId : parseInt(rawId);
  const price = parseFloat(cb.dataset.price);
  const name = cb.dataset.name;

  if (cb.checked) {
    selectedAddons.push({ id, name, price, qty: 1 });
  } else {
    selectedAddons = selectedAddons.filter(a => a.id != id);
  }
}

function confirmAddons() {
  if (pendingProduct) {
    // Validation: If has sizes, must select size
    if (pendingProduct.hasSizes && !selectedSize) {
      posAlert('Choose a size first.', 'اختار الحجم الأول.');
      return;
    }

    // Every option group must be satisfied before the line can go into the cart.
    const groups = optionGroupsOf(pendingProduct);
    for (let i = 0; i < groups.length; i++) {
      const group = groups[i];
      const limits = optionGroupLimits(group);
      const groupId = String(group.id ?? group.name);
      const count = selectedOptions.filter(function (o) { return String(o.groupId) === groupId; }).length;
      if (!limits.required && count === 0) continue;
      if (count < limits.min) {
        posAlert(
          (limits.min === limits.max ? 'Choose exactly ' + limits.min : 'Choose at least ' + limits.min) + ' from "' + group.name + '".',
          (limits.min === limits.max ? 'اختار ' + limits.min : 'اختار ' + limits.min + ' على الأقل') + ' من "' + group.name + '".'
        );
        return;
      }
      if (count > limits.max) {
        posAlert('Choose at most ' + limits.max + ' from "' + group.name + '".', 'اختار ' + limits.max + ' كتير من "' + group.name + '".');
        return;
      }
    }

    const note = document.getElementById('addonModalNote').value.trim();
    addItemToCartFinal(pendingProduct, selectedAddons, selectedSize, note, selectedOptions);
    closeAddonsModal();
  }
}

function closeAddonsModal() {
  document.getElementById('addonsModal').style.display = 'none';
  pendingProduct = null;
  selectedAddons = [];
  selectedSize = null;
  selectedOptions = [];
  const area = document.getElementById('option-groups-area');
  if (area) { area.innerHTML = ''; area.style.display = 'none'; }
}

window.confirmAddons = confirmAddons;
window.closeAddonsModal = closeAddonsModal;
window.toggleAddonSelection = toggleAddonSelection;

function addItemToCartFinal(product, addons = [], sizeObj = null, note = '', options = []) {
  addons.sort((a, b) => a.id - b.id);
  const addonSignature = addons.map(a => a.id).join(',');
  const sizeSignature = sizeObj ? sizeObj.id : 'single';
  const optionSignature = optionsSignature(options);

  // Snapshot Cost
  const baseCost = sizeObj ? (sizeObj.cost || 0) : (product.cost || 0);

  // Re-fetch add-on costs from DB to be safe
  const addonCosts = addons.reduce((sum, a) => {
    const part = window.DB.getPart(a.id);
    return sum + (part ? (part.cost || 0) : 0);
  }, 0);
  // A chosen option that is a stocked item leaves stock with the box, so its
  // cost belongs to the line too.
  const optionCosts = (options || []).reduce((sum, o) => {
    const part = window.DB.getPart(o.productId);
    return sum + (part ? (part.cost || 0) : 0);
  }, 0);

  const totalCost = baseCost + addonCosts + optionCosts;

  // Unique signature covers Size + Addons + chosen options
  const existingItem = cart.find(i =>
    i.product_id === product.id &&
    i.addonSignature === addonSignature &&
    i.sizeSignature === sizeSignature &&
    (i.optionSignature || '') === optionSignature
  );

  // If Size selected, use Size Price. Else Product Price.
  const basePrice = sizeObj ? sizeObj.price : product.price;
  const bundleIsProduct = product.itemType === 'bundle' || product.type === 'bundle';

  if (existingItem) {
    existingItem.qty++;
  } else {
    let unitPrice = basePrice;
    addons.forEach(a => unitPrice += a.price);
    unitPrice += optionsPrice(options);

    cart.push({
      lineId: (function () { try { return crypto.randomUUID(); } catch (e) { return 'L-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8); } })(),
      product_id: product.id,
      code: product.partNumber,
      name: product.name,
      sizeName: sizeObj ? sizeObj.name : '',
      price: unitPrice,
      basePrice: basePrice,
      cost: totalCost, // Snapshot Cost Here
      qty: 1,
      discount: { type: 'none', value: 0 },
      addons: addons,
      addonSignature: addonSignature,
      sizeSignature: sizeSignature,
      sizeId: sizeObj ? sizeObj.id : null,
      options: (options || []).map(function (o) {
        return { groupId: o.groupId, groupName: o.groupName, productId: String(o.productId), name: o.name, priceDelta: Number(o.priceDelta) || 0, qty: 1 };
      }),
      optionSignature: optionSignature,
      bundleItems: bundleIsProduct ? (product.bundleItems || []).map(line => {
        const component = window.DB.getPart(line.productId);
        return { productId: String(line.productId), name: component ? component.name : '', qty: Number(line.qty) || 1, sizeName: line.sizeName || '' };
      }) : null,
      note: note
    });
  }

  updateCartDisplay();
}

window.incrementQty = function(index) {
  if (cart[index]) {
    cart[index].qty++;
    updateCartDisplay();
  }
};

window.decrementQty = function(index) {
  if (cart[index]) {
    cart[index].qty--;
    if (cart[index].qty <= 0) {
      cart.splice(index, 1);
    }
    updateCartDisplay();
  }
};

let currentNoteItemIndex = null;

window.editItemNote = function(index) {
  const item = cart[index];
  if (!item) return;
  currentNoteItemIndex = index;
  document.getElementById('itemNoteTitle').textContent = item.name;
  document.getElementById('itemNoteTextarea').value = item.note || '';
  document.getElementById('itemNoteModal').style.display = 'flex';
  document.getElementById('itemNoteTextarea').focus();
};

window.appendQuickTag = function(tag) {
  const txt = document.getElementById('itemNoteTextarea');
  const current = txt.value.trim();
  // Tapping the same tag twice used to print it twice on the kitchen ticket.
  const already = current.split(',').map(part => part.trim().toLowerCase()).filter(Boolean);
  if (already.includes(String(tag).trim().toLowerCase())) { txt.focus(); return; }
  txt.value = current ? `${current}, ${tag}` : tag;
  txt.focus();
};

window.closeItemNoteModal = function() {
  document.getElementById('itemNoteModal').style.display = 'none';
  currentNoteItemIndex = null;
};

window.saveItemNote = function() {
  if (currentNoteItemIndex !== null && cart[currentNoteItemIndex]) {
    cart[currentNoteItemIndex].note = document.getElementById('itemNoteTextarea').value.trim();
    updateCartDisplay();
  }
  closeItemNoteModal();
};

let currentSizeItemIndex = null;

window.openCartSizeModal = function(index) {
  const item = cart[index];
  if (!item) return;
  const product = window.DB.getPart(item.product_id);
  if (!product || !product.hasSizes || !product.sizes) return;

  currentSizeItemIndex = index;
  document.getElementById('cartSizeProductTitle').textContent = product.name;
  
  const container = document.getElementById('cartSizeOptions');
  container.innerHTML = product.sizes.map(size => {
    const isCurrent = item.sizeId == size.id;
    return `
      <button onclick="selectCartSize(${size.id})" 
        class="w-full flex items-center justify-between p-3 border ${isCurrent ? 'border-amber-500 bg-amber-500/10' : 'border-slate-700 bg-slate-800'} rounded-lg hover:border-amber-500 transition-colors text-left text-white font-bold">
        <span>${size.name}</span>
        <span class="text-amber-500">${parseFloat(size.price).toFixed(2)} EGP</span>
      </button>
    `;
  }).join('');

  document.getElementById('cartSizeModal').style.display = 'flex';
};

window.closeCartSizeModal = function() {
  document.getElementById('cartSizeModal').style.display = 'none';
  currentSizeItemIndex = null;
};

window.selectCartSize = function(sizeId) {
  if (currentSizeItemIndex !== null && cart[currentSizeItemIndex]) {
    const item = cart[currentSizeItemIndex];
    const product = window.DB.getPart(item.product_id);
    const sizeObj = product.sizes.find(s => s.id == sizeId);
    if (sizeObj) {
      item.sizeId = sizeObj.id;
      item.sizeName = sizeObj.name;
      item.sizeSignature = String(sizeObj.id);
      
      const basePrice = sizeObj.price;
      let unitPrice = basePrice;
      if (item.addons) {
        item.addons.forEach(a => unitPrice += a.price);
      }
      unitPrice += optionsPrice(item.options);
      item.price = unitPrice;
      item.basePrice = basePrice;

      const baseCost = sizeObj.cost || 0;
      const addonCosts = (item.addons || []).reduce((sum, a) => {
        const part = window.DB.getPart(a.id);
        return sum + (part ? (part.cost || 0) : 0);
      }, 0);
      const optionCosts = (item.options || []).reduce((sum, o) => {
        const part = window.DB.getPart(o.productId);
        return sum + (part ? (part.cost || 0) : 0);
      }, 0);
      item.cost = baseCost + addonCosts + optionCosts;

      updateCartDisplay();
    }
  }
  closeCartSizeModal();
};

// The count on the cart icon must always match the cart. It used to be written
// at the end of updateCartDisplay only, so the empty-cart branch returned early
// and left the last number on screen after a hold, a sale or a clear.
function syncCartBadge() {
  const count = Array.isArray(cart) ? cart.length : 0;
  const mbBadge = document.getElementById("mobileCartBadge");
  if (mbBadge) {
    mbBadge.textContent = count;
    mbBadge.style.display = count > 0 ? "block" : "none";
  }
  const fabCount = document.getElementById("mobileCartFabCount");
  if (fabCount) fabCount.textContent = count;
  const hiddenCounter = document.getElementById("cartCounter");
  if (hiddenCounter) hiddenCounter.textContent = count;
}
window.syncCartBadge = syncCartBadge;

function updateCartDisplay() {
  syncCartBadge();
  const container = document.getElementById("cartItems");
  container.innerHTML = "";
  if (cart.length === 0) {
    container.innerHTML = `<p style="text-align:center; color:#666;">${t('cart_empty')}</p>`;
    toggleCartButtons(false);
    updateCartSummary();
    return;
  }

  cart.forEach((item, index) => {
    let discountText = "";
    let finalPrice = parseFloat(item.price || 0);

    if (item.discount?.type === "percent") {
      finalPrice *= (1 - item.discount.value / 100);
      discountText = ` (-${item.discount.value}%)`;
    } else if (item.discount?.type === "value") {
      finalPrice -= item.discount.value;
      discountText = ` (-${item.discount.value})`; // Currency handled in summary
    }

    const product = window.DB.getPart(item.product_id);
    const imgUrl = product ? product.image : null;
    const imgHtml = imgUrl
      ? `<img src="${imgUrl}" class="w-full h-full object-cover" onerror="this.style.display='none'">`
      : `<span class="material-symbols-outlined text-slate-400">restaurant</span>`;

    const div = document.createElement("div");
    // Tailwind cart row
    div.className = "flex items-center gap-3 bg-slate-50 dark:bg-slate-800/50 p-2 rounded-xl border border-slate-100 dark:border-slate-800 animate-fade-in";

    let addonsHtml = '';
    if (item.addons && item.addons.length > 0) {
      addonsHtml = `<div class="text-[9px] text-slate-400 mt-0.5 ml-1">` +
        item.addons.map(a => `+ ${a.name}`).join(', ') +
        `</div>`;
    }
    if (item.options && item.options.length > 0) {
      addonsHtml += `<div class="text-[9px] text-emerald-600 font-bold mt-0.5 ml-1">` +
        groupedOptions(item.options).map(g => `• ${g.label}${g.priceText}`).join(', ') +
        `</div>`;
    }

    // Display Size if exists
    const displayName = item.sizeName ? `${item.name} (${item.sizeName})` : item.name;

    const hasSizes = product && product.hasSizes && product.sizes && product.sizes.length > 0;

    div.innerHTML = `
      <div class="w-12 h-12 rounded-lg overflow-hidden shrink-0 bg-white flex items-center justify-center border border-slate-100 dark:border-slate-700">
        ${imgHtml}
      </div>
      <div class="flex-1 min-w-0">
        <p class="text-xs font-bold truncate text-slate-800 dark:text-slate-200" title="${displayName}">${displayName}</p>
        ${item.bundleItems && item.bundleItems.length ? `<div class="text-[9px] text-indigo-500 font-bold mt-0.5 leading-tight">عرض: ${item.bundleItems.map(b => b.name + (b.sizeName ? ' (' + b.sizeName + ')' : '') + ' ×' + b.qty).join(' + ')}</div>` : ''}
        <div class="flex items-center gap-1.5 mt-0.5">
          <button onclick="decrementQty(${index})" class="w-4 h-4 flex items-center justify-center bg-slate-200 dark:bg-slate-700 rounded-full font-black text-[10px] hover:bg-slate-300 dark:hover:bg-slate-600 text-slate-800 dark:text-slate-200 transition-colors">-</button>
          <span class="text-[10px] text-slate-500 font-bold min-w-[12px] text-center">${item.qty}</span>
          <button onclick="incrementQty(${index})" class="w-4 h-4 flex items-center justify-center bg-slate-200 dark:bg-slate-700 rounded-full font-black text-[10px] hover:bg-slate-300 dark:hover:bg-slate-600 text-slate-800 dark:text-slate-200 transition-colors">+</button>
          <span class="text-[10px] text-slate-400 font-medium ml-1">x ${parseFloat(item.price || 0).toFixed(2)}${discountText}</span>
        </div>
        ${addonsHtml}
        ${item.note ? `<p class="text-[10px] text-amber-600 font-bold italic mt-0.5">${posText('Note', 'ملاحظة')}: ${item.note}</p>` : ''}
      </div>
      <div class="flex flex-col items-end gap-1">
        <p class="text-xs font-black text-slate-800 dark:text-slate-100">${(finalPrice * item.qty).toFixed(2)}</p>
        <div class="flex items-center gap-1">
           <button onclick="editItemNote(${index})" class="w-6 h-6 flex items-center justify-center bg-white dark:bg-slate-700 rounded border border-slate-200 dark:border-slate-600 hover:text-amber-500 hover:border-amber-300 transition-colors" title="Add Note">
             <span class="material-symbols-outlined text-[14px]">edit_note</span>
           </button>
           ${hasSizes ? `
           <button onclick="openCartSizeModal(${index})" class="w-6 h-6 flex items-center justify-center bg-white dark:bg-slate-700 rounded border border-slate-200 dark:border-slate-600 hover:text-green-500 hover:border-green-300 transition-colors" title="Change Size">
             <span class="material-symbols-outlined text-[14px]">aspect_ratio</span>
           </button>
           ` : ''}
           <button onclick="openDiscountModal(${index})" class="w-6 h-6 flex items-center justify-center bg-white dark:bg-slate-700 rounded border border-slate-200 dark:border-slate-600 hover:text-blue-500 hover:border-blue-300 transition-colors" title="${t('discount')}">
             <span class="material-symbols-outlined text-[14px]">percent</span>
           </button>
           <button onclick="removeFromCart(${index})" class="w-6 h-6 flex items-center justify-center bg-white dark:bg-slate-700 rounded border border-slate-200 dark:border-slate-600 hover:text-red-500 hover:border-red-300 transition-colors" title="${t('delete')}">
             <span class="material-symbols-outlined text-[14px]">delete</span>
           </button>
        </div>
      </div>
    `;
    container.appendChild(div);
  });

  toggleCartButtons(true);
  updateCartSummary();
}

function toggleCartButtons(enabled) {
  const btns = ['cashBtn', 'cardBtn', 'mobileBtn', 'splitBtn', 'talabatCashBtn', 'talabatVisaBtn', 'holdBtn', 'clearCartBtn'];
  btns.forEach(id => {
    const btn = document.getElementById(id);
    if (btn) btn.disabled = !enabled;
  });
}

// ===================== TAX LOGIC =====================
let activeTaxes = [];
let currentOrderTaxes = []; // Subset of activeTaxes applied to current order

async function loadTaxes() {
  try {
    if (window.apiFetch) {
      const taxes = await window.apiFetch('/taxes?enabled=true');
      activeTaxes = taxes || [];
      applyTaxesForOrderType();
      updateCartSummary();
    }
  } catch (e) {
    console.warn('Failed to load taxes', e);
  }
}

function applyTaxesForOrderType() {
  if(currentKitchenDraft)return;
  const orderType = document.querySelector('input[name="orderType"]:checked')?.value || 'take_away';
  // Filter active taxes that match this order type
  currentOrderTaxes = activeTaxes.filter(t => {
    if (t.enabled === false) return false;
    let types = [];
    if (Array.isArray(t.orderTypes)) types = t.orderTypes;
    else if (typeof t.orderTypes === 'string') {
      try { types = JSON.parse(t.orderTypes); } catch(e) { types = []; }
    }
    // Strict match: must explicitly specify this order type
    if (!types || types.length === 0) return false;
    return types.includes(orderType);
  });
}

// Update this function to be called on init
const originalLoadProducts = loadProducts;
loadProducts = function () {
  originalLoadProducts();
  loadTaxes();
};

function openTaxModal() {
  const list = document.getElementById('taxToggleList');
  list.innerHTML = '';

  if (activeTaxes.length === 0) {
    list.innerHTML = '<p class="text-sm text-slate-500">No taxes configured.</p>';
  }

  activeTaxes.forEach(tax => {
    const taxId = tax.id || tax._id;
    const isApplied = currentOrderTaxes.some(t => (t.id || t._id) === taxId);
    const div = document.createElement('div');
    div.className = "flex items-center justify-between p-2 bg-slate-50 rounded border border-slate-200";
    div.innerHTML = `
       <label class="flex items-center gap-2 cursor-pointer select-none">
          <input type="checkbox" class="w-4 h-4 text-blue-600 rounded" 
             onchange="toggleTax('${taxId}', this.checked)" ${isApplied ? 'checked' : ''}>
          <span class="text-sm font-bold text-slate-700">${window.taxDisplayName ? window.taxDisplayName(tax.name, posIsArabic() ? 'ar' : 'en') : tax.name} (${tax.percentage}%)</span>
       </label>
    `;
    list.appendChild(div);
  });

  document.getElementById('taxesModal').style.display = 'flex';
}

window.toggleTax = function (taxId, checked) {
  if (checked) {
    const tax = activeTaxes.find(t => (t.id || t._id) === taxId);
    if (tax && !currentOrderTaxes.some(t => (t.id || t._id) === taxId)) {
      currentOrderTaxes.push(tax);
    }
  } else {
    currentOrderTaxes = currentOrderTaxes.filter(t => (t.id || t._id) !== taxId);
  }
  updateCartSummary();
};

window.openTaxModal = openTaxModal;

// ===================== CART SUMMARY UPDATE =====================

function updateCartSummary() {
  let subtotal = 0;
  let discountTotal = 0;

  cart.forEach((item, idx) => {
    const rawPrice = item.price;
    const qty = item.qty;
    const itemTotal = qty * parseFloat(rawPrice);

    let discount = 0;

    if (item.discount) {
      if (item.discount.type === "percent") {
        discount = itemTotal * (parseFloat(item.discount.value) / 100);
      } else if (item.discount.type === "value") {
        discount = parseFloat(item.discount.value);
      }
    }

    subtotal += itemTotal;
    discountTotal += discount;
  });

  // Calculate Global Invoice Discount
  let globalDiscountAmt = 0;
  const currentSubTotalAfterItemDiscounts = subtotal - discountTotal;
  if (globalDiscountType === "percent") {
    globalDiscountAmt = currentSubTotalAfterItemDiscounts * (globalDiscountValue / 100);
  } else if (globalDiscountType === "value") {
    globalDiscountAmt = globalDiscountValue;
  }
  discountTotal += globalDiscountAmt;

  const totalAfterDiscount = subtotal - discountTotal;

  // Calculate Taxes
  let taxTotal = 0;
  const taxListEl = document.getElementById("taxList");
  if (taxListEl) taxListEl.innerHTML = '';

  const appliedTaxesList = [];

  currentOrderTaxes.forEach(tax => {
    const amount = totalAfterDiscount * (tax.percentage / 100);
    taxTotal += amount;
    appliedTaxesList.push({ ...tax, amount });

    if (taxListEl) {
      const row = document.createElement('div');
      row.className = "flex justify-between text-[11px] font-medium text-slate-500";
      row.innerHTML = `<span>${window.taxDisplayName ? window.taxDisplayName(tax.name, posIsArabic() ? 'ar' : 'en') : tax.name} (${tax.percentage}%)</span><span>${amount.toFixed(2)}</span>`;
      taxListEl.appendChild(row);
    }
  });

  // A customer can now be attached on any order type; the delivery fee only applies to delivery orders.
  const feeOrderType = document.querySelector('input[name="orderType"]:checked')?.value;
  const fee = (feeOrderType === 'delivery' && typeof currentDeliveryFee !== 'undefined') ? (parseFloat(currentDeliveryFee) || 0) : 0;
  const grandTotal = totalAfterDiscount + taxTotal + fee;
  currentGrandTotal = grandTotal;

  // Render
  document.getElementById("cartSubtotal").textContent = subtotal.toFixed(2);
  document.getElementById("cartDiscount").textContent = `- ${discountTotal.toFixed(2)}`;

  // Update Tax Label to show total tax amount if needed, or just keep individual rows
  // document.getElementById("cartTax").textContent = taxTotal.toFixed(2); // Removed static id use

  const delRow = document.getElementById("deliveryFeeRow");
  if (delRow) {
    if (fee > 0) {
      delRow.style.display = 'flex';
      document.getElementById("cartDeliveryFee").textContent = fee.toFixed(2);
    } else {
      delRow.style.display = 'none';
    }
  }

  document.getElementById("cartTotal").textContent = `${t('total') || 'Total'}: ${grandTotal.toFixed(2)}`;
  syncCartBadge();
}

// ===================== SALE =====================
function getProductCost(code) {
  const product = allProducts.find(p => p.code === code);
  return product?.cost || 0;
}

function validateIngredientStock() {
  const shortages = [];
  const requiredIngredients = {}; // Map: ingredientId -> requiredQty

  for (const item of cart) {
    const product = window.DB.getPart(item.product_id);
    if (!product) continue;

    // Skip validation for service and simple items (only validate recipe items)
    const itemType = product.itemType || product.type;
    if (itemType === 'service' || itemType === 'simple') {
      continue;
    }

    // Determine if it has a recipe
    let recipeToUse = [];
    if (item.sizeId && product.hasSizes) {
      const size = product.sizes.find(s => s.id == item.sizeId);
      recipeToUse = size ? (size.recipe || []) : [];
    } else {
      recipeToUse = product.recipe || [];
    }

    if (recipeToUse && recipeToUse.length > 0) {
      // Recipe item: aggregate ingredient requirements
      for (const ingItem of recipeToUse) {
        const factor = ingItem.conversionFactor || 1;
        let consumeQty = 0;

        if (ingItem.wasteType === 'fixed') {
          consumeQty = (parseFloat(ingItem.qty) + parseFloat(ingItem.wasteValue || 0)) * item.qty * factor;
        } else {
          const w = parseFloat(ingItem.wasteValue) || parseFloat(ingItem.wastePercent) || 0;
          if (w < 100) {
            const yieldPct = (100 - w) / 100;
            const grossUsageQty = parseFloat(ingItem.qty) / yieldPct;
            consumeQty = grossUsageQty * item.qty * factor;
          } else {
            consumeQty = parseFloat(ingItem.qty) * item.qty * factor;
          }
        }

        const ingId = ingItem.ingredientId;
        if (!requiredIngredients[ingId]) {
          requiredIngredients[ingId] = 0;
        }
        requiredIngredients[ingId] += consumeQty;
      }
    }
  }

  // Check ingredient stock. Only a balance this branch actually counts can be short:
  // an ingredient with no balance here is not tracked, and the server treats it the
  // same way (it closes the sale and reports it instead of refusing it).
  const checkBranch = posBranchId();
  for (const ingId in requiredIngredients) {
    const ingredient = window.DB.getIngredient(parseInt(ingId));
    const required = requiredIngredients[ingId];
    const branchBalances = ingredient && ingredient.stockByBranch;
    const knownHere = branchBalances
      ? (branchBalances[checkBranch] !== undefined && branchBalances[checkBranch] !== null && branchBalances[checkBranch] !== '')
      : !!(ingredient && ingredient.stock !== undefined && ingredient.stock !== null && ingredient.stock !== '');
    if (!knownHere) continue;
    const available = branchBalances ? (parseFloat(branchBalances[checkBranch]) || 0) : (parseFloat(ingredient.stock) || 0);
    if (available < required) {
      const name = ingredient ? ingredient.name : `Ingredient #${ingId}`;
      const unit = ingredient ? (ingredient.unit || '') : '';
      shortages.push(`${name}: Required ${required.toFixed(3)}${unit}, Available ${available.toFixed(3)}${unit} (Shortage: ${(required - available).toFixed(3)}${unit})`);
    }
  }

  return shortages;
}

async function processSale(method) {
  if (!hasOpenShift()) { window.requireOpenShift(); return; }
  if (window.saleInProgress) return;
  window.saleInProgress = true;
  try {
    if(await draftPaymentGate())return;
    if (currentKitchenDraft) return await closeOrdinaryKitchenDraft(method);
    return await completeSale(method);
  }
  finally { window.saleInProgress = false; }
}
async function completeSale(method) {
  if(currentKitchenDraft)return await closeOrdinaryKitchenDraft(method);
  if(await draftPaymentGate())return;
  if (cart.length === 0) return;

  if (!hasOpenShift()) { window.requireOpenShift(); return; }

  /* A tracked product with less stock than the bill asks for stops here, before the
   * kitchen gets a ticket for food that cannot be paid for. The held-list close runs
   * the same check, so the same sale cannot be refused on one button and completed on
   * the other. An untracked item is unlimited by the shop's own rule and passes. */
  if (typeof window.trackedStockShortages === 'function') {
    const short = window.trackedStockShortages(cart.map(i => ({ id: i.product_id, name: i.name, qty: i.qty })));
    if (short.length) { await window.posStockShortageAlert(short); return; }
  }

  /* Every path that saves a sale passes here, so this is where an unsent bill goes to
   * the kitchen first. The old check sat in processSale behind an "is the app online"
   * flag, and a till whose flag was stale closed the bill without sending anything. */
  if (cart.length && typeof window.sendUnsentBeforeClose === 'function') {
    const sent = await window.sendUnsentBeforeClose();
    if (sent && currentKitchenDraft) return await closeOrdinaryKitchenDraft(method);
    if (!sent) {
      const anyway = await posConfirm(
        'The kitchen did not confirm this order, so no kitchen ticket was printed.\nClose the bill anyway?',
        'المطبخ ما أكدش الطلب ده، فمفيش تيكيت مطبخ اتعمل.\nأقفل الفاتورة برضه؟',
        { titleAr: 'المطبخ ما أكدش', titleEn: 'Kitchen did not confirm', okAr: 'اقفل', okEn: 'Close', cancelAr: 'رجوع', cancelEn: 'Back' });
      if (!anyway) return;
    }
  }

  // Validate Stock before proceeding
  const stockShortages = validateIngredientStock();
  if (stockShortages.length > 0) {
    posAlert(`Not enough stock:\n\n${stockShortages.join('\n')}`, `المخزون مش كفاية:\n\n${stockShortages.join('\n')}`, { titleAr: 'المخزون', titleEn: 'Stock' });
    return;
  }

  const orderType = document.querySelector('input[name="orderType"]:checked')?.value || 'take_away';
  const salesmanSelect = document.getElementById('salesmanSelect');
  const salesman = salesmanSelect?.value || '';
  const tableSelect = document.getElementById('tableSelect');
  const tableId = tableSelect?.value || null;
  const tableName = tableId ? tableSelect.options[tableSelect.selectedIndex].text : null;

  // Resolve Cashier Name
  const currentUser = getCurrentUser();
  let cashierName = currentUser.fullName || currentUser.username || "Unknown";
  if (window.DB.getEmployees) {
    const employees = window.DB.getEmployees();
    const linkedEmp = employees.find(e => e.linkedUser === currentUser.username);
    if (linkedEmp) cashierName = linkedEmp.name;
  }

  // Validation
  if (orderType === 'dine_in') {
    if (!tableId) {
      posAlert(t('alert_select_table') || 'Select a table for this Dine-In order.', 'اختار طاولة لطلب الصالة.');
      return;
    }
    if (!salesman) {
      posAlert(t('alert_select_waiter') || 'Select a waiter for this Dine-In order.', 'اختار ويتر لطلب الصالة.');
      return;
    }
  } else if (orderType === 'delivery') {
    if (!salesman) {
      posAlert(t('alert_select_delivery_man') || 'Select a delivery man.', 'اختار طيار للطلب.');
      return;
    }
    if (!currentCustomer) {
      posAlert('Select a customer for this delivery order.', 'اختار عميل لطلب التوصيل.');
      return;
    }
    if (!selectedAddress) {
      posAlert('Select a delivery address.', 'اختار عنوان التوصيل.');
      return;
    }
  }

  const isSplit = method === 'split';
  const splitCash = isSplit ? parseFloat(document.getElementById('splitCashInput').value || 0) : 0;
  const splitCard = isSplit ? parseFloat(document.getElementById('splitCardInput').value || 0) : 0;

  // Recalculate totals
  let subtotal = 0;
  let discountTotal = 0;
  cart.forEach(item => {
    let itemTotal = item.qty * item.price;
    let disc = 0;
    if (item.discount?.type === "percent") disc = itemTotal * (item.discount.value / 100);
    else if (item.discount?.type === "value") disc = currentKitchenDraft ? Number(item.discount.value) : item.discount.value;
    subtotal += itemTotal;
    discountTotal += disc;
  });

  // Calculate Global Invoice Discount
  let globalDiscountAmt = 0;
  const currentSubTotalAfterItemDiscounts = subtotal - discountTotal;
  if (globalDiscountType === "percent") {
    globalDiscountAmt = currentSubTotalAfterItemDiscounts * (globalDiscountValue / 100);
  } else if (globalDiscountType === "value") {
    globalDiscountAmt = globalDiscountValue;
  }
  discountTotal += globalDiscountAmt;

  const totalAfterDiscount = subtotal - discountTotal;

  // Capture Applied Taxes
  const appliedTaxes = currentOrderTaxes.map(tax => ({
    id: tax._id,
    name: tax.name,
    percentage: tax.percentage,
    amount: totalAfterDiscount * (tax.percentage / 100)
  }));
  const taxTotal = appliedTaxes.reduce((sum, t) => sum + t.amount, 0);

  const fee = (orderType === 'delivery' && typeof currentDeliveryFee !== 'undefined') ? currentDeliveryFee : 0;
  const grandTotal = totalAfterDiscount + taxTotal + fee;

  if (isSplit) {
    const totalSplit = Math.round((splitCash + splitCard) * 100) / 100;
    const roundedGrandTotal = Math.round(grandTotal * 100) / 100;
    if (Math.abs(totalSplit - roundedGrandTotal) > 0.01) {
      posAlert(`Split payment total (${totalSplit.toFixed(2)}) must match the grand total (${roundedGrandTotal.toFixed(2)}).`, `إجمالي الدفع المقسّم (${totalSplit.toFixed(2)}) لازم يساوي إجمالي الفاتورة (${roundedGrandTotal.toFixed(2)}).`);
      return;
    }
  }

  // A held order already has its number: closing it must not take a second one.
  // The browser counter that minted numbers here is gone: the server issues the
  // number inside the close transaction, and a local counter could only drift from
  // it (it reset with every shift and every cleared cache).
  const heldNo = window.currentHeldOrderNo || '';
  const receiptNo = heldNo;

  const sale = {
    id: "REC-" + Date.now(),
    receiptNo: receiptNo || String(Date.now()).slice(-4),
    shiftId: currentShift ? (currentShift.id || currentShift._id) : null, // 🟢 Fix: Link Sale to Shift
    date: new Date().toISOString(),
    method: method,
    splitCash: splitCash,
    splitCard: splitCard,
    orderType: orderType,
    tableId: tableId,
    tableName: tableName,
    cashier: cashierName,
    salesman: salesman,
    status: "finished",
    note: document.getElementById('orderNoteInput')?.value.trim() || '',
    kitchenStatus: 'pending',
    total: parseFloat(grandTotal) || 0,
    subtotal: parseFloat(subtotal) || 0,
    discount: parseFloat(discountTotal) || 0,
    tax: parseFloat(taxTotal) || 0,
    appliedTaxes: appliedTaxes,
    deliveryFee: parseFloat(fee) || 0,
    customer: currentCustomer ? {
      id: currentCustomer.id,
      name: currentCustomer.name,
      mobile: currentCustomer.mobile,
      address: orderType === 'delivery' ? selectedAddress : null
    } : null,
    items: cart.map(item => ({
      id: item.product_id, // Ensure consistent ID naming
      code: item.code,
      name: item.name, // Will include size in name if added by logic
      sizeName: item.sizeName,
      qty: item.qty,
      price: item.price,
      basePrice: item.basePrice,
      cost: item.cost,
      sizeId: item.sizeId,
      options: item.options || [],
      discount: item.discount,
      note: [item.note || '', item.bundleItems && item.bundleItems.length ? 'عرض يشمل: ' + item.bundleItems.map(b => b.name + (b.sizeName ? ' (' + b.sizeName + ')' : '') + ' ×' + b.qty).join(' + ') : ''].filter(Boolean).join(' | '),
      addons: item.addons || []
    }))
  };

  if (window.electronAPI?.isWebAdapter && !currentDineInOrder && !currentOnlineOrderId) {
    const { id, date, receiptNo, ...intent } = sale;
    const fingerprint = JSON.stringify(intent);
    if (window.pendingSale?.fingerprint === fingerprint) { sale.id = window.pendingSale.id; sale.receiptNo = window.pendingSale.receiptNo; }
    else window.pendingSale = { fingerprint, id: sale.id, receiptNo: sale.receiptNo };
  }

  // Web stock is changed only by the server transaction after successful payment.
  if (!window.electronAPI?.isWebAdapter) {
    cart.forEach(item => {
      processStockDeduction(item.product_id, item.qty, item.sizeId);
      (item.addons || []).forEach(addon => processStockDeduction(addon.id, item.qty * (addon.qty || 1), null));
    });
  }

  // Save Sale
  if (currentDineInOrder) {
    try {
      const res = await window.apiFetch(`/orders/${currentDineInOrder.id || currentDineInOrder._id}/close`, {
        method: 'POST',
        body: JSON.stringify({
          method: method,
          discount: parseFloat(discountTotal) || 0,
          discountType: 'value',
          shiftId: currentShift ? (currentShift.id || currentShift._id) : null,
          tax: parseFloat(taxTotal) || 0,
          splitCash: splitCash,
          splitCard: splitCard,
          closeOverride: true
        })
      });
      if (res && res.success) {
        if (!res.sale?.id || !res.sale?.receiptNo) throw new Error('Saved bill receipt was not returned. Reload the bill before printing.');
        Object.assign(sale, res.sale);
        currentDineInOrder = null;
        const tableSelect = document.getElementById('tableSelect');
        if (tableSelect) tableSelect.value = '';
        loadTables();
      } else {
        posAlert('The table order was not closed and nothing was saved.', 'طلب الطاولة متقفلش ومفيش حاجة اتسجلت.');
        return;
      }
    } catch (e) {
      console.error('Failed to close dine-in order:', e);
      posAlert('The table order was not closed: ' + (e.message || ''), 'طلب الطاولة متقفلش: ' + (e.message || ''));
      return;
    }
  } else if (currentOnlineOrderId) {
    // ☁️ Update Existing Online Order
    try {
      const res = await window.apiFetch(`/sales/${currentOnlineOrderId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          status: 'finished',
          kitchenStatus: 'completed',
          method: method,
          splitCash: splitCash,
          splitCard: splitCard,
          shiftId: currentShift ? (currentShift.id || currentShift._id) : null,
          cashier: cashierName,
          salesman: salesman,
          tax: parseFloat(taxTotal) || 0,
          date: new Date().toISOString()
        })
      });
      if (res && res.success) {
        if (!res.sale?.id) throw new Error('Saved order receipt was not returned. Reload the order before printing.');
        Object.assign(sale, res.sale);
        currentOnlineOrderId = null;
        if (typeof fetchOnlineOrders === 'function') fetchOnlineOrders();
      } else throw new Error(res?.error || 'Order finalization was not confirmed');
    } catch (e) {
      console.error('Failed to update online order:', e);
      posAlert('The order was not finalized. Your cart is unchanged, so you can try again.', 'الطلب متسجلش. السلة زي ما هي، تقدر تحاول تاني.');
      return;
    }
  } else {
    try {
      const saved = await window.DB.saveSale(sale);
      if (!saved || saved.success === false) throw new Error(saved?.error?.message || saved?.error || 'Sale was not saved');
      if (Array.isArray(saved.stockWarnings) && saved.stockWarnings.length) {
        sale.stockWarnings = saved.stockWarnings;
      }
    } catch (err) {
      posAlert('The sale was not saved. Your cart is unchanged: ' + (err.message || ''), 'البيع متسجلش. السلة زي ما هي: ' + (err.message || ''));
      return;
    }
  }

  window.pendingSale = null;
  await closeDeliveryTicket(sale.id);
  if (window.electronAPI?.isWebAdapter) {
    try {
      const fresh = await window.electronAPI.readData('spare_parts');
      window.DataCache.spare_parts = typeof fresh === 'string' ? JSON.parse(fresh) : fresh;
    } catch (e) { console.warn('Stock refresh failed', e); }
  }
  // Cache receipt for printing
  try {
    localStorage.setItem(sale.id, JSON.stringify(sale));
  } catch (e) {
    console.warn('Could not cache receipt to localStorage:', e);
  }

  // Safely attempt receipt print
  try {
    printReceipt(sale);
  } catch (err) {
    console.error('Print receipt error:', err);
  }

  // Reset cart & inputs
  cart = [];
  globalDiscountType = 'none';
  globalDiscountValue = 0;
  const noteInput = document.getElementById('orderNoteInput');
  if (noteInput) noteInput.value = '';
  
  if (typeof clearSelectedCustomer === 'function') {
    clearSelectedCustomer();
  }

  updateCartDisplay();

  // Stock accuracy stays visible: name the ingredients this branch could not deduct.
  if (Array.isArray(sale.stockWarnings) && sale.stockWarnings.length) {
    const names = sale.stockWarnings.map(w => w.name + ' (' + (Number(w.requiredQty) || 0) + ')').join('، ');
    posAlert('The invoice was closed, but the stock of these raw materials is unknown in this branch so it was not deducted: ' + names + '.\nCheck the branch stock balances.', 'الفاتورة اتقفلت، بس مخزون الخامات دي غير معروف في الفرع ده فمش اتخصم: ' + names + '.\nراجع أرصدة المخزون للفرع.');
  }

  // Feedback
  if (window.showToast) {
    window.showToast(t('sale_completed') || 'Sale Completed!', 'success');
  } else {
    console.log('Sale Completed');
  }

  // Optimize: Delay heavy refresh
  setTimeout(() => {
    if (typeof loadProducts === 'function') loadProducts();
  }, 100);
}

// Helper: Simple Toast (if not exists globally)
window.showToast = window.showToast || function (msg, type = 'info') {
  const toast = document.createElement('div');
  toast.className = `fixed top-24 right-5 px-6 py-4 rounded-xl shadow-2xl text-white font-bold transform transition-all duration-300 translate-y-10 z-[100000] flex items-center gap-3`;
  toast.style.background = type === 'success' ? '#10B981' : '#3B82F6';
  toast.innerHTML = `<span class="material-symbols-outlined text-2xl">check_circle</span> <span>${msg}</span>`;

  document.body.appendChild(toast);

  // Animate In
  requestAnimationFrame(() => toast.style.transform = 'translateY(0)');

  // Remove
  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transform = 'translateY(-20px)';
    setTimeout(() => toast.remove(), 300);
  }, 2000);
};

function processStockDeduction(productId, qtyToDeduct, sizeId) {
  const product = window.DB.getPart(productId);
  if (!product) return;

  let recipeToUse = [];
  if (sizeId && product.hasSizes) {
    const size = product.sizes.find(s => s.id == sizeId);
    recipeToUse = size ? (size.recipe || []) : [];
  } else {
    recipeToUse = product.recipe || [];
  }

  if (recipeToUse && recipeToUse.length > 0) {
    // Deduction from Ingredients
    recipeToUse.forEach(ingItem => {
      const ingredient = window.DB.getIngredient(ingItem.ingredientId);
      if (ingredient) {
        const factor = ingItem.conversionFactor || 1;
        let consumeQty = 0;

        if (ingItem.wasteType === 'fixed') {
          // Fixed Waste is usually in the Usage Unit. e.g. 5g waste on 100g usage.
          // So Gross Usage = (100 + 5) * factor = 105g * 0.001 = 0.105kg.
          consumeQty = (parseFloat(ingItem.qty) + parseFloat(ingItem.wasteValue || 0)) * qtyToDeduct * factor;
        } else {
          // Percent Waste
          const w = parseFloat(ingItem.wasteValue) || parseFloat(ingItem.wastePercent) || 0;
          if (w < 100) {
            const yieldPct = (100 - w) / 100;
            // Gross = Net / Yield. 
            // Qty is in Usage Unit.
            const grossUsageQty = parseFloat(ingItem.qty) / yieldPct;
            consumeQty = grossUsageQty * qtyToDeduct * factor;
          } else {
            // Safety
            consumeQty = parseFloat(ingItem.qty) * qtyToDeduct * factor;
          }
        }

        // Update Ingredient Stock
        const oldStock = parseFloat(ingredient.stock) || 0;
        ingredient.stock = oldStock - consumeQty;
        ingredient.lastUsedAt = new Date().toISOString(); // Track Usage for Health
        window.DB.saveIngredient(ingredient);

        // Sync with Backend
        if (window.electronAPI.updateStock) {
          window.electronAPI.updateStock(ingredient.id, ingredient.stock);
        }
      }
    });
  } else if (product.stockTracked === true || product.trackStock === true) {
    // Direct Stock Deduction, only for a product the shop counts.
    const oldStock = parseFloat(product.stock) || 0;
    product.stock = oldStock - qtyToDeduct;
    window.DB.savePart(product);

    // Sync with Backend
    if (window.electronAPI.updateStock) {
      window.electronAPI.updateStock(product.id, product.stock);
    }
  }
}

function calculateTotal(items) {
  return items.reduce((sum, i) => {
    let finalPrice = i.price;
    if (i.discount?.type === "percent") finalPrice *= (1 - i.discount.value / 100);
    else if (i.discount?.type === "value") finalPrice -= i.discount.value;
    return sum + (finalPrice * i.qty);
  }, 0);
}

// ===================== PRINT RECEIPT =====================
function printReceipt(receipt) {
  if (typeof printStoredReceipt === 'function') {
    printStoredReceipt(receipt.id);
  } else {
    posAlert(t('print_function_not_available') || 'Printing is not available on this device.', 'الطباعة مش متاحة على الجهاز ده.');
  }
}



/* ─── Paper only where paper is possible ────────────────────────────────
 * A silent print needs the local print agent paired AND a cashier printer mapped
 * for it. Without both, the close path used to open the browser's print window,
 * which froze the till behind it until somebody dismissed it: on a machine with
 * no agent, every single sale did that. The sale itself is saved before any of
 * this runs, so nothing here decides whether the bill exists, only whether paper
 * comes out of it now or on the cashier's next click. */
const UNPRINTED_KEY = 'pos_unprinted_receipts';

function receiptPrinterReady() {
  try {
    if (!window.PrintAgent || !window.PrintAgent.isPaired()) return false;
    const settings = window.getPrintSettings ? window.getPrintSettings() : {};
    return !!window.PrintAgent.printerFor('receipt', settings.station);
  } catch (e) { return false; }
}

function readUnprintedReceipts() {
  try {
    const list = JSON.parse(localStorage.getItem(UNPRINTED_KEY) || '[]');
    return Array.isArray(list) ? list.filter(Boolean) : [];
  } catch (e) { return []; }
}

function writeUnprintedReceipts(list) {
  try { localStorage.setItem(UNPRINTED_KEY, JSON.stringify((list || []).filter(Boolean))); } catch (e) { /* storage full: the receipts screen still has the bill */ }
}

function queueUnprintedReceipt(receiptId) {
  if (!receiptId) return;
  const list = readUnprintedReceipts();
  if (list.indexOf(receiptId) === -1) list.push(receiptId);
  writeUnprintedReceipts(list);
}

/* The print agent's red banner sits along the bottom edge, so the button lifts
 * above it instead of hiding under it: a receipt waiting for paper is exactly the
 * situation in which that banner is showing. */
function positionReceiptPrintPill() {
  const pill = document.getElementById('receiptPrintPill');
  if (!pill) return;
  const banner = document.getElementById('printAgentBanner');
  let offset = 12;
  try {
    if (banner && window.getComputedStyle(banner).display !== 'none') offset = banner.offsetHeight + 12;
  } catch (e) { /* keep the plain corner offset */ }
  pill.style.bottom = offset + 'px';
}

/* The banner can appear after the button was drawn, so the position is kept right
 * while a receipt waits. The watcher is only alive while the button is. */
function watchPrintBanner() {
  if (window._receiptPillObserver || typeof MutationObserver === 'undefined' || !document.body) return;
  let queued = false;
  window._receiptPillObserver = new MutationObserver(function () {
    if (queued) return;
    queued = true;
    requestAnimationFrame(function () { queued = false; positionReceiptPrintPill(); });
  });
  window._receiptPillObserver.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['style'] });
}

function stopWatchingPrintBanner() {
  if (window._receiptPillObserver) {
    window._receiptPillObserver.disconnect();
    window._receiptPillObserver = null;
  }
}

/* One button, and only while a receipt is waiting for paper. It is fixed to the
 * corner so the till layout is exactly the same as it was before this existed. */
function paintReceiptPrintPill() {
  const waiting = readUnprintedReceipts();
  let pill = document.getElementById('receiptPrintPill');
  if (!waiting.length) {
    if (pill) pill.remove();
    stopWatchingPrintBanner();
    return;
  }
  if (!pill) {
    pill = document.createElement('button');
    pill.id = 'receiptPrintPill';
    pill.type = 'button';
    pill.style.cssText = 'position:fixed;left:12px;bottom:12px;z-index:99998;background:#0f766e;color:#fff;border:0;' +
      'border-radius:999px;padding:10px 18px;font:700 13px system-ui,-apple-system,Segoe UI,sans-serif;' +
      'box-shadow:0 2px 10px rgba(0,0,0,.25);cursor:pointer';
    document.body.appendChild(pill);
    pill.addEventListener('click', function () {
      const queue = readUnprintedReceipts();
      if (!queue.length) { paintReceiptPrintPill(); return; }
      const next = queue[0];
      writeUnprintedReceipts(queue.slice(1));
      paintReceiptPrintPill();
      /* A real click is behind this, so the browser's print window is allowed here. */
      if (typeof window.printStoredReceipt === 'function') {
        window.printStoredReceipt(next, { drawer: false, forceDialog: true });
      }
    });
  }
  const ar = (localStorage.getItem('pos_language') || 'en') === 'ar';
  pill.textContent = (ar ? 'طباعة الإيصال' : 'Print receipt') + (waiting.length > 1 ? ' (' + waiting.length + ')' : '');
  positionReceiptPrintPill();
  watchPrintBanner();
}

window.printStoredReceipt = function (receiptId, printOpts) {
  const opts = printOpts || {};
  /* No agent: open nothing, print nothing, and leave the receipt one click away. */
  if (!opts.forceDialog && !receiptPrinterReady()) {
    queueUnprintedReceipt(receiptId);
    paintReceiptPrintPill();
    return;
  }
  const R = window.ReceiptText || ((key, fallback) => (fallback && fallback.ar) || key);
  const raw = localStorage.getItem(receiptId);
  if (!raw) {
    posAlert(t('receipt_not_found') + ': ' + receiptId, 'الفاتورة مش موجودة: ' + receiptId);
    return;
  }
  const receipt = JSON.parse(raw);
  const products = JSON.parse(localStorage.getItem('products') || '[]');
  const shopName = localStorage.getItem('shopName') || 'My Shop';
  const shopAddress = localStorage.getItem('shopAddress') || '';
  const shopFooter = localStorage.getItem('shopFooter') || '';
  const shopLogo = localStorage.getItem('shopLogo') || '';
  const footerLang = localStorage.getItem('pos_language') || 'en';
  const receiptFooterMessage = window.ReceiptFooter
    ? window.ReceiptFooter(localStorage.getItem('footerMessage') || '', footerLang)
    : (localStorage.getItem('footerMessage') || '');

  const lang = localStorage.getItem('pos_language') || 'en';
  // const t = ... using global t
  // Arabic on the paper: the embedded font, and the tenant's own order-number label.
  const arFontCss = (lang === 'ar' && window.printFontFaceCss) ? window.printFontFaceCss() : '';
  const bodyFont = (lang === 'ar' && window.printArabicFontFamily) ? window.printArabicFontFamily() : 'Arial, sans-serif';
  const orderNoLabel = window.orderNumberLabel ? window.orderNumberLabel(lang) : (t('receipt_no') || 'Receipt No');

  const paymentMap = {
    cash: t('cash'),
    card: t('card'),
    mobile: t('mobile')
  };

  let totalDiscount = 0;
  let subtotal = 0;

  const receiptItemRows = [];
  const itemsHtml = receipt.items.map(item => {
    // Try to find product for name fallbacks, but prefer receipt data
    const product = products.find(p => p.code === item.code) || {};
    // Use saved values if available to ensure historical accuracy
    const price = parseFloat(item.price || 0);
    const qty = item.qty || 0;
    const originalTotal = price * qty;

    let discountStr = "-";
    let discountAmountPerUnit = 0;

    if (item.discount?.type === "percent") {
      discountAmountPerUnit = price * (item.discount.value / 100);
      discountStr = `${item.discount.value}%`;
    } else if (item.discount?.type === "value") {
      discountAmountPerUnit = receipt.isKitchenDraftReceipt ? item.discount.value / qty : item.discount.value;
      discountStr = `${discountAmountPerUnit.toFixed(2)}`;
    }

    const itemDiscountTotal = discountAmountPerUnit * qty;
    totalDiscount += itemDiscountTotal;
    subtotal += originalTotal;

    const itemName = item.sizeName ? `${item.name} (${item.sizeName})` : (item.name || product.name || '-');

    // Add-ons Text
    let addonsText = '';
    if (item.addons && item.addons.length > 0) {
      addonsText = `<div style="font-size:10px; color:#555;">+ ${item.addons.map(a => a.name).join(', ')}</div>`;
    }
    // The choices inside the box print under the item, priced when they carry a delta.
    const optionNames = groupedOptions(item.options).map(function (g) {
      return g.label + g.priceText;
    });
    if (optionNames.length) {
      addonsText += `<div style="font-size:10px; color:#555;">• ${optionNames.join(' • ')}</div>`;
    }

    receiptItemRows.push({
      name: itemName,
      addons: (item.addons && item.addons.length) ? item.addons.map(a => a.name).join(', ') : '',
      options: optionNames.join(' • '),
      qty: qty,
      price: price.toFixed(2),
      total: originalTotal.toFixed(2),
      discount: discountStr
    });

    return `
      <tr>
        <td style="text-align:left;">${itemName}${addonsText}</td>
        <td>${qty}</td>
        <td>${price.toFixed(2)}</td>
        <td>${originalTotal.toFixed(2)}</td>
        <td>${discountStr}</td>
      </tr>
    `;
  }).join('');

  // Tax Breakdown HTML
  let taxesHtml = '';
  if (receipt.appliedTaxes && receipt.appliedTaxes.length > 0) {
    taxesHtml = receipt.appliedTaxes.map(tax => {
      // Only print a rate the sale actually carries; a missing/zero rate must not read as "0%".
      const pct = Number(tax.percentage);
      const rate = window.ReceiptRate ? window.ReceiptRate(pct, lang) : (pct > 0 ? ` (${pct}%)` : '');
      const shown = window.taxDisplayName ? window.taxDisplayName(tax.name, lang) : tax.name;
      const label = (shown || R('tax_label', { ar: 'الضريبة', en: 'Tax' })) + rate;
      return `<p><span>${label}:</span> <span>${Number(tax.amount || 0).toFixed(2)}</span></p>`;
    }).join('');
  } else if (receipt.tax > 0) {
    // Fallback if appliedTaxes detail is missing but tax total exists
    taxesHtml = `<p><span>${R('tax_label', { ar: 'الضريبة', en: 'Tax' })}:</span> <span>${receipt.tax.toFixed(2)}</span></p>`;
  }

  // Delivery Fee HTML
  let deliveryHtml = '';
  const delFeeNum = parseFloat(receipt.deliveryFee || 0);
  if (delFeeNum > 0) {
    deliveryHtml = `<p style="display:flex; justify-content:space-between;"><span>${R('delivery_fee', { ar: 'التوصيل', en: 'Delivery' })}:</span> <span>${delFeeNum.toFixed(2)}</span></p>`;
  }

  /* Built by hand: the locale form put an Arabic comma between the date and the
     time, and bidi then shuffled the parts on the paper. dd/mm/yyyy hh:mm reads
     the same way in both languages. */
  const dateFormatted = (function () {
    const d = new Date(receipt.date);
    const p2 = (n) => String(n).padStart(2, '0');
    return p2(d.getDate()) + '/' + p2(d.getMonth() + 1) + '/' + d.getFullYear() +
      ' ' + p2(d.getHours()) + ':' + p2(d.getMinutes());
  })();

  const ps = (window.getPrintSettings ? window.getPrintSettings() : { paperWidth: 80, contentWidthMm: 72, baseFontPx: 11.5, cellFontPx: 11, headingFontPx: 15, summaryFontPx: 12, footerFontPx: 10.5, logoMaxHeightPx: 70 });
  /* The summary mirrors the stored sale, so a discount line can never print
     without the total having deducted it. Recomputed values are the fallback
     for records that carry no subtotal/discount field. */
  const brandFooter = window.ReceiptBrandFooter
    ? window.ReceiptBrandFooter({ narrow: ps.paperWidth === 58, lang: footerLang })
    : '';
  const shownSubtotal = Number(receipt.subtotal) > 0 ? Number(receipt.subtotal) : subtotal;
  const shownDiscount = (receipt.discount != null && Number(receipt.discount) >= 0)
    ? Number(receipt.discount)
    : (receipt.isKitchenDraftReceipt ? Number(receipt.discount || 0) : totalDiscount);

  const itemsTable = window.ReceiptItemsTable
    ? window.ReceiptItemsTable(receiptItemRows, { narrow: ps.paperWidth === 58 })
    : `<table><tbody>${itemsHtml}</tbody></table>`;

  const html = `
    <html>
<head>
  <title>${t('receipt') || 'Receipt'}</title>
<style>
  ${arFontCss}
  body {
    font-family: ${bodyFont};
    font-size: 11.5px;
    font-weight: bold;
    line-height: 1.5;
    direction: ${lang === 'ar' ? 'rtl' : 'ltr'};
    margin: 0;
    padding: 0;
  }

  .receipt-container {
    /* the paper's own content width: a fixed 72mm on 58mm paper pushed the
       start of every RTL line past the page edge and cut it off */
    width: ${ps.contentWidthMm}mm;
    max-width: 100%;
    overflow-wrap: anywhere;
    /* centred on the page: the content column is narrower than the head's printable
       width, so the badge keeps a hair of white on both sides instead of running
       into the paper edge */
    margin: 0 auto;
    padding: 5px 0;
    background: #fff;
    box-sizing: border-box;
  }

  .center {
    text-align: center;
  }

  img.logo {
    display: block;
    margin: 0 auto 5px;
    /* The badge fills the paper's content column, so its detail survives a 203dpi
       head. Width is the column (58mm or 80mm paper, whatever the tenant's logo
       is), height follows from the artwork, so the aspect ratio is kept and the
       image can never run past the paper edge. */
    width: 100%;
    height: auto;
    /* 58mm paper: exactly the column, as approved. 80mm paper: bounded at 58mm so
       the header does not grow to 72mm on a wider roll. */
    max-width: ${Number(ps.paperWidth) === 58 ? '100%' : '58mm'};
    max-height: none;
  }

  h2 {
    margin: 3px 0;
    font-size: 15px;
    font-weight: bold;
  }

  p {
    margin: 2px 8px;
    font-weight: bold;
    overflow-wrap: anywhere;
  }

  table {
    width: 98%;
    border-collapse: collapse;
    margin: 8px auto 4px;
    table-layout: fixed;
  }

  th, td {
    border: 1px dashed #444;
    padding: 4px 5px;
    text-align: center;
    font-size: 11px;
    white-space: normal;
    word-break: break-word;
    font-weight: bold;
  }

  th:nth-child(1), td:nth-child(1) { width: 35%; text-align:left; } /* Name */
  th:nth-child(2), td:nth-child(2) { width: 12%; } /* Qty */
  th:nth-child(3), td:nth-child(3) { width: 18%; } /* Price */
  th:nth-child(4), td:nth-child(4) { width: 18%; } /* Total */
  th:nth-child(5), td:nth-child(5) { width: 17%; } /* Discount */

  /* a long Arabic label wraps onto its own line rather than overflowing */
  .summary p, .summary div p { display: flex; flex-wrap: wrap; gap: 2px 6px; justify-content: space-between; align-items: baseline; }
  .summary p > span:first-child { min-width: 0; word-break: break-word; }
  .summary p > span:last-child { white-space: nowrap; }

  .summary {
    margin: 10px 8px 0;
    font-size: 12px;
    font-weight: bold;
    border-top: 1px solid #000;
    padding-top: 5px;
  }

  .pv { border: 1px solid #000; padding: 0 4px; font-size: 0.8em; font-weight: bold; white-space: nowrap; }

  .footer {
    text-align: center;
    margin: 12px 0 0;
    font-size: ${ps.footerFontPx}px;
    border-top: 1px dashed #ccc;
    padding-top: 6px;
    font-weight: bold;
  }

  /* Paper width (58mm / 80mm) — set in admin > Printing */
  @page { size: ${ps.pageWidthMm || ps.paperWidth}mm 297mm; margin: 0; }
  html, body { margin: 0; padding: 0; }
  body { font-size: ${ps.baseFontPx}px; }
  .receipt-container { width: ${ps.contentWidthMm}mm; }
  img.logo { width: 100%; height: auto; max-width: ${Number(ps.paperWidth) === 58 ? '100%' : '58mm'}; max-height: none; }
  h2 { font-size: ${ps.headingFontPx}px; }
  th, td { font-size: ${ps.cellFontPx}px; }
  .summary { font-size: ${ps.summaryFontPx}px; }
</style>
</head>
<body>
  <div class="receipt-container">
    ${shopLogo ? `<img src="${shopLogo}" class="logo">` : ''}
    <h2 class="center">${shopName}</h2>
    <p class="center">${shopAddress}</p>
    <hr/>
    <p><bdi>${orderNoLabel}:</bdi> <span dir="ltr">${window.formatOrderNo(receipt.receiptNo) || '—'}</span>${receipt.isPreview ? ` <span class="pv">${lang === 'ar' ? 'معاينة' : 'PREVIEW'}</span>` : ''}</p>
    ${receipt.cashier ? `<p><bdi>${t('cashier') || 'Cashier'}:</bdi> <bdi>${receipt.cashier}</bdi></p>` : ''}
    ${window.OrderDetailsBlock ? window.OrderDetailsBlock(receipt) : ''}
    
    <p><bdi>${t('date') || 'Date'}:</bdi> <bdi dir="ltr">${dateFormatted}</bdi></p>
    <p><bdi>${t('method') || 'Method'}:</bdi> ${receipt.method === 'split' ? `${t('split') || 'Split'} (${t('cash') || 'Cash'}: ${(parseFloat(receipt.splitCash) || 0).toFixed(2)}, ${t('card') || 'Card'}: ${(parseFloat(receipt.splitCard) || 0).toFixed(2)})` : (paymentMap[receipt.method] || receipt.method || '-')}</p>

    ${itemsTable}

    <div class="summary">
      <p style="display:flex; justify-content:space-between;"><span>${R('subtotal', { ar: 'المجموع', en: 'Subtotal' })}:</span> <span>${shownSubtotal.toFixed(2)}</span></p>
      ${shownDiscount > 0 ? `<p style="display:flex; justify-content:space-between;"><span>${R('total_discounts', { ar: 'إجمالي الخصومات', en: 'Total Discounts' })}:</span> <span>-${shownDiscount.toFixed(2)}</span></p>` : ''}
      
      <!-- Taxes -->
      ${taxesHtml ? `<div style="border-top:1px dashed #ccc; margin:5px 0; padding:2px 0;">${taxesHtml}</div>` : ''}
      
      <!-- Delivery Fee -->
      ${deliveryHtml ? `<div style="border-top:1px dashed #ccc; margin:5px 0; padding:2px 0;">${deliveryHtml}</div>` : ''}
      
      <p style="display:flex; justify-content:space-between; font-size:16px; margin-top:5px; border-top:2px solid #000; padding-top:2px;">
         <span>${R('total', { ar: 'الإجمالي', en: 'Total' })}:</span> 
         <span>${receipt.total.toFixed(2)}</span>
      </p>
    </div>
    
    <hr/>
    ${receiptFooterMessage ? `<p class="footer" style="font-size:13px; font-weight: bold;">${receiptFooterMessage}</p>` : ''}
    ${brandFooter}
  </div>
  <script>window.onload = () => window.print();</script>
</body>
    </html>
  `;

  window.printHtml(html, opts);
};

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', paintReceiptPrintPill);
} else {
  paintReceiptPrintPill();
}

/* A till left open on the desk catches up when the cashier comes back to it, so the
 * badge is not a number from this morning. */
document.addEventListener('visibilitychange', function () {
  if (!document.hidden && typeof updatePendingCount === 'function') updatePendingCount();
});

async function confirmLogout() {
  if (await posConfirm(t('logout_confirm') || 'Log out now?', 'تسجل خروج دلوقتي؟', { titleAr: 'تسجيل الخروج', titleEn: 'Log out', okAr: 'خروج', okEn: 'Log out' })) {
    localStorage.removeItem("pos_user");
    location.href = "index.html";
  }
}

async function daySummaryTimeZone() {
  const fallback = 'Africa/Cairo';
  const validTimeZone = value => {
    if (typeof value !== 'string' || !value.trim()) return '';
    try {
      new Intl.DateTimeFormat('en-US', { timeZone: value.trim() });
      return value.trim();
    } catch (_) { return ''; }
  };

  const branchId = localStorage.getItem('activeBranchId');
  let cachedTimeZone = '';
  try {
    const cachedBranch = JSON.parse(localStorage.getItem('currentBranch') || 'null');
    if (!branchId || String(cachedBranch?.id || cachedBranch?._id) === String(branchId)) {
      cachedTimeZone = validTimeZone(cachedBranch?.settings?.timezone);
    }
  } catch (_) { }

  // Read the selected branch's current setting, rather than assuming the cashier
  // device's timezone. The server uses the same Africa/Cairo default when unset.
  try {
    if (branchId && typeof window.apiFetch === 'function') {
      const branches = await window.apiFetch('/branches');
      const branch = Array.isArray(branches)
        ? branches.find(item => String(item.id || item._id) === String(branchId))
        : null;
      const configuredTimeZone = validTimeZone(branch?.settings?.timezone);
      if (configuredTimeZone) return configuredTimeZone;
    }
  } catch (_) { }

  return cachedTimeZone || fallback;
}

function daySummaryDateKey(value, timeZone) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  try {
    return date.toLocaleDateString('en-CA', { timeZone });
  } catch (_) {
    return date.toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });
  }
}

async function printDailySummary() {
  const timeZone = await daySummaryTimeZone();
  const receipts = Object.keys(localStorage)
    .filter(k => k.startsWith("receipt_"))
    .map(k => JSON.parse(localStorage.getItem(k)))
    .filter(r => r.status === "finished");

  const today = daySummaryDateKey(new Date(), timeZone);
  const todayReceipts = receipts.filter(r => daySummaryDateKey(r.date, timeZone) === today);

  let cash = 0, card = 0, mobile = 0, discount = 0, total = 0;

  todayReceipts.forEach(r => {
    const receiptTotal = Number(r.total) || 0;
    if (r.method === "cash") cash += receiptTotal;
    else if (r.method === "card") card += receiptTotal;
    else if (r.method === "mobile") mobile += receiptTotal;
    else if (r.method === "split") {
      cash += Number(r.splitCash) || 0;
      card += Number(r.splitCard) || 0;
    }
    r.items.forEach(i => {
      if (i.discount) {
        if (i.discount.type === "percent") discount += (i.qty * i.price) * (i.discount.value / 100);
        else if (i.discount.type === "value") discount += i.qty * i.discount.value;
      }
    });
    total += receiptTotal;
  });

  // 🔹 حساب المصاريف اليومية 🔹
  let expensesTotal = 0;
  for (let key in localStorage) {
    if (key.startsWith("expense_")) {
      try {
        const e = JSON.parse(localStorage.getItem(key));
        if (e.date === today) expensesTotal += parseFloat(e.amount) || 0;
      } catch { }
    }
  }

  const netAfterExpenses = total - expensesTotal;

  const lang = localStorage.getItem('pos_language') || 'en';
  // const t = ...

  const summary = `
    <html><head><title>${t('day_summary_title')}</title></head>
    <body style="font-family:monospace;font-size:14px;text-align:center;direction:${lang === 'ar' ? 'rtl' : 'ltr'}">
    <h2>${t('day_summary_title')}</h2>
    <p>${t('date')}: ${today}</p>
    <hr/>
    <p>💵 ${t('cash')}: ${cash.toFixed(2)}</p>
    <p>💳 ${t('card')}: ${card.toFixed(2)}</p>
    <p>📱 ${t('mobile')}: ${mobile.toFixed(2)}</p>
    <p>🔻 ${t('total_discounts')}: ${discount.toFixed(2)}</p>
    <p>🧾 ${t('total_expenses')}: ${expensesTotal.toFixed(2)}</p>
    <p><strong>${t('net_before_expenses') || 'Net before expenses'}: ${total.toFixed(2)}</strong></p>
    <p><strong style="color:green;">${t('net_after_expenses') || 'Net After Expenses'}: ${netAfterExpenses.toFixed(2)}</strong></p>
    <hr/>
    <script>window.onload = () => window.print()</script>
    </body></html>
  `;

  window.printHtml(summary);
}

// ===================== SHIFT MANAGEMENT =====================
/* The number the next sale will really get, without consuming it: the preview
 * receipt shows that number and marks the sheet as a preview instead. */
function peekNextReceiptNumber() {
  // The preview shows the number the server would issue next for this shift.
  return window.nextOrderNoPreview || '';
}

// Kept for callers that only need a label before the server issues the real number.
// It never invents one: the number belongs to the tenant's per-shift sequence.
function getNextReceiptNumber() {
  return '';
}

window.startNewShift = async function (silent = false) {
  if (!silent && !(await posConfirm(t('confirm_start_shift') || 'Start a new shift? The receipt counter resets to 001.', 'تبدأ وردية جديدة؟ عدّاد الفواتير هيرجع لـ 001.', { titleAr: 'وردية جديدة', titleEn: 'New shift', okAr: 'بدء', okEn: 'Start' }))) return;

  const shiftId = 'SHIFT-' + Date.now();
  localStorage.setItem('currentShiftId', shiftId);
  localStorage.setItem('dailyReceiptCounter', '0');

  if (!silent && window.showToast) {
    window.showToast(t('shift_started') || 'New Shift Started! Receipt # reset to 001.', 'success');
  }
};

// ===================== ONLINE ORDERS NOTIFICATION & PREVIEW =====================

let _titleBlinkTimer = null;
let _originalDocTitle = document.title || 'Tashgheel POS';

function startTitleBlink(count) {
    if (_titleBlinkTimer) clearInterval(_titleBlinkTimer);
    let state = false;
    _titleBlinkTimer = setInterval(() => {
        state = !state;
        const _arTitle = localStorage.getItem('pos_language') === 'ar';
        document.title = state ? (_arTitle ? `🔔 (${count}) طلب جديد! - Tashgheel POS` : `🔔 (${count}) NEW ORDER! - Tashgheel POS`) : _originalDocTitle;
    }, 1000);
}

function stopTitleBlink() {
    if (_titleBlinkTimer) {
        clearInterval(_titleBlinkTimer);
        _titleBlinkTimer = null;
    }
    document.title = _originalDocTitle;
}

async function fetchOnlineOrders() {
    try {
        const orders = await window.apiFetch('/kitchen/online-pending');
        const badge = document.getElementById('online-orders-badge');
        const orderList = Array.isArray(orders) ? orders : [];
        const orderCount = orderList.length;

        if (badge) {
            if (orderCount > 0) {
                badge.textContent = orderCount;
                badge.style.display = 'flex';
                badge.classList.remove('hidden');
            } else {
                badge.style.display = 'none';
                badge.classList.add('hidden');
                stopTitleBlink();
            }
        }

        // Check against acknowledged order IDs in localStorage
        let acknowledgedIds = [];
        try {
            acknowledgedIds = JSON.parse(localStorage.getItem('pos_acknowledged_online_orders') || '[]');
        } catch (e) {
            acknowledgedIds = [];
        }
        const ackSet = new Set(acknowledgedIds.map(String));

        // Find any order that has NOT been acknowledged yet
        const unacknowledged = orderList.filter(o => !ackSet.has(String(o.id || o._id)));

        if (unacknowledged.length > 0) {
            // 🔔 Chime and visual notifications!
            playOnlineOrderSound();
            if (window.showToast) {
                const latest = unacknowledged[0];
                const custName = latest.customer?.name ? ` from ${latest.customer.name}` : '';
                window.showToast(`🔔 New Online Order ${window.formatOrderNo(latest.receiptNo)}${custName} (${orderCount} pending)`, 'info');
            }
            startTitleBlink(orderCount);

            // Mark these as acknowledged in storage so we only chime once per new order
            const newAckList = [...acknowledgedIds, ...unacknowledged.map(o => String(o.id || o._id))];
            try {
                localStorage.setItem('pos_acknowledged_online_orders', JSON.stringify(newAckList.slice(-200)));
            } catch (e) {}
        }

        window.latestOnlineOrders = orderList;

        // If the modal is currently open or new unacknowledged orders arrived, update the modal list immediately!
        renderOnlineOrdersList();
    } catch (e) {
        console.warn('Failed to fetch online orders', e);
    }
}

function renderOnlineOrdersList() {
    const list = document.getElementById('onlineOrdersList');
    if (!list) return;

    if (!window.latestOnlineOrders || window.latestOnlineOrders.length === 0) {
        list.innerHTML = `<p class="text-slate-400 text-sm py-10 text-center">No pending online orders.</p>`;
        return;
    }

    list.innerHTML = window.latestOnlineOrders.map(order => `
        <div class="p-3 border border-slate-200 dark:border-slate-700 rounded-xl bg-slate-50 dark:bg-slate-800 flex justify-between items-center group">
            <div>
                <div class="font-bold text-sm">${window.formatOrderNo(order.receiptNo) || '—'} — ${order.customer?.name || 'Guest'}</div>
                <div class="text-[10px] text-slate-500">${order.orderType.toUpperCase()} | ${window.formatClockTime ? window.formatClockTime(order.date) : formatShiftTime(order.date)}</div>
                <div class="text-[11px] font-bold text-success mt-1">${parseFloat(order.total || 0).toFixed(2)} EGP</div>
            </div>
            <div class="flex items-center gap-2">
                <button onclick="resumeOnlineOrder('${order.id}')"
                    class="px-3 py-1.5 bg-blue-600 text-white text-xs font-bold rounded-lg">
                    Resume
                </button>
                <button onclick="rejectOnlineOrder('${order.id}')"
                    class="px-3 py-1.5 bg-white border border-red-200 text-red-600 text-xs font-bold rounded-lg hover:bg-red-50">
                    ${localStorage.getItem('pos_language') === 'ar' ? 'رفض' : 'Reject'}
                </button>
            </div>
        </div>
    `).join('');
}

// Reject a pending online order. It was never paid and never became an invoice,
// so it is marked rejected (and drops out of the pending list and the invoices).
async function rejectOnlineOrder(orderId) {
    const order = (window.latestOnlineOrders || []).find(o => String(o.id) === String(orderId));
    if (!order) return;
    const isArReject = localStorage.getItem('pos_language') === 'ar';
    if (!(await window.confirmAsync(isArReject
        ? `رفض طلب الأونلاين ${window.formatOrderNo(order.receiptNo)}؟ لن يتحول إلى فاتورة.`
        : `Reject online order ${window.formatOrderNo(order.receiptNo)}? It will not become an invoice.`))) return;
    try {
        const result = await window.apiFetch(`/kitchen/reject/${encodeURIComponent(orderId)}`, { method: 'POST' });
        if (result && result.success) {
            window.latestOnlineOrders = (window.latestOnlineOrders || []).filter(o => String(o.id) !== String(orderId));
            renderOnlineOrdersList();
            if (window.showToast) window.showToast(`تم رفض الطلب ${window.formatOrderNo(order.receiptNo)}`, 'success');
            fetchOnlineOrders();
        } else {
            posAlert('The order could not be rejected: ' + ((result && result.error) || 'unknown error'), 'تعذر رفض الطلب: ' + ((result && result.error) || 'خطأ غير معروف'));
        }
    } catch (err) {
        let message = err.message || String(err);
        try { const parsed = JSON.parse(message); if (parsed && parsed.error) message = parsed.error; } catch (e) { }
        posAlert('The order could not be rejected: ' + message, 'تعذر رفض الطلب: ' + message);
    }
}
window.rejectOnlineOrder = rejectOnlineOrder;


function openOnlineOrders() {
    stopTitleBlink();
    const modal = document.getElementById('onlineOrdersModal');
    if (modal) modal.style.display = 'flex';

    // Mark current orders as acknowledged
    if (window.latestOnlineOrders && window.latestOnlineOrders.length > 0) {
        try {
            const currentIds = window.latestOnlineOrders.map(o => String(o.id || o._id));
            let existing = JSON.parse(localStorage.getItem('pos_acknowledged_online_orders') || '[]');
            const combined = Array.from(new Set([...existing, ...currentIds]));
            localStorage.setItem('pos_acknowledged_online_orders', JSON.stringify(combined.slice(-200)));
        } catch (e) {}
    }

    renderOnlineOrdersList();
}

async function resumeOnlineOrder(orderId) {
    if(currentKitchenDraft&&window.kitchenEnabled&&window.kitchenEnabled())return posAlert('Finish or close the open kitchen order before resuming another order.', 'اقفل طلب المطبخ المفتوح الأول قبل ما ترجع طلب تاني.');
    const order = window.latestOnlineOrders.find(o => o.id === orderId);
    if (!order) return;

    if (cart.length > 0 && !(await posConfirm('Resume this online order? The current cart will be cleared.', 'ترجع الطلب الأونلاين ده؟ السلة الحالية هتتمسح.', { titleAr: 'استرجاع طلب أونلاين', titleEn: 'Resume online order', okAr: 'استرجاع', okEn: 'Resume' }))) return;

    cart = order.items.map(i => ({
        product_id: i.productId,
        code: i.productCode,
        name: i.name,
        sizeName: i.sizeName || '',
        price: i.price,
        qty: i.qty,
        cost: i.cost || 0,
        note: i.note || '',
        addons: i.addons || []
    }));

    currentOnlineOrderId = order.id;
    
    // Set Order Type
    const radios = document.querySelectorAll('input[name="orderType"]');
    radios.forEach(r => {
        if (r.value === order.orderType) r.checked = true;
    });
    if (typeof toggleOrderType === 'function') toggleOrderType();

    // Set Customer Info if Delivery
    if (order.orderType === 'delivery') {
        if (typeof order.deliveryFee !== 'undefined' && order.deliveryFee !== null) {
            currentDeliveryFee = parseFloat(order.deliveryFee) || 0;
        }
        if (order.customer) {
            currentCustomer = { 
                id: order.customer.id || order.customer.mobile, 
                name: order.customer.name, 
                mobile: order.customer.mobile 
            };
            selectedAddress = order.customer.address;
            const selDisp = document.getElementById('selectedCustomerDisplay');
            if (selDisp) {
                selDisp.style.display = 'block';
                document.getElementById('selCustName').textContent = currentCustomer.name;
                document.getElementById('selCustMobile').textContent = currentCustomer.mobile;
            }
            const posCustLabel = document.getElementById('posCustomerLabel');
            if (posCustLabel) posCustLabel.textContent = [currentCustomer.name, currentCustomer.mobile].filter(Boolean).join(' \u2022 ') || '\u2014';
        }
    }

    updateCartDisplay();
    document.getElementById('onlineOrdersModal').style.display = 'none';
}

async function printReceiptPreview() {
    if (cart.length === 0) return posAlert('The cart is empty.', 'السلة فاضية.');

    const orderType = document.querySelector('input[name="orderType"]:checked')?.value || 'take_away';
    const salesmanSelect = document.getElementById('salesmanSelect');
    const salesman = salesmanSelect?.value || '';
    const tableSelect = document.getElementById('tableSelect');
    const tableId = tableSelect?.value || null;
    const tableName = tableId ? (tableSelect.options[tableSelect.selectedIndex]?.text || '') : null;

    // Resolve Cashier Name
    const currentUser = (typeof getCurrentUser === 'function') ? getCurrentUser() : {};
    let cashierName = currentUser.fullName || currentUser.username || "Staff";
    if (window.DB && window.DB.getEmployees) {
      const employees = window.DB.getEmployees();
      const linkedEmp = employees.find(e => e.linkedUser === currentUser.username);
      if (linkedEmp) cashierName = linkedEmp.name;
    }

    // Recalculate totals matching updateCartSummary / processSale
    let subtotal = 0;
    let discountTotal = 0;
    cart.forEach(item => {
      let itemTotal = item.qty * item.price;
      let disc = 0;
      if (item.discount?.type === "percent") disc = itemTotal * (item.discount.value / 100);
      else if (item.discount?.type === "value") disc = currentKitchenDraft ? Number(item.discount.value) : item.discount.value;
      subtotal += itemTotal;
      discountTotal += disc;
    });

    let globalDiscountAmt = 0;
    const currentSubTotalAfterItemDiscounts = subtotal - discountTotal;
    if (globalDiscountType === "percent") {
      globalDiscountAmt = currentSubTotalAfterItemDiscounts * (globalDiscountValue / 100);
    } else if (globalDiscountType === "value") {
      globalDiscountAmt = globalDiscountValue;
    }
    discountTotal += globalDiscountAmt;

    const totalAfterDiscount = subtotal - discountTotal;

    const appliedTaxes = (currentOrderTaxes || []).map(tax => ({
      id: tax._id || tax.id,
      name: tax.name,
      percentage: tax.percentage,
      amount: totalAfterDiscount * (tax.percentage / 100)
    }));
    const taxTotal = appliedTaxes.reduce((sum, t) => sum + t.amount, 0);

    const fee = (orderType === 'delivery' && typeof currentDeliveryFee !== 'undefined') ? (parseFloat(currentDeliveryFee) || 0) : 0;
    const grandTotal = totalAfterDiscount + taxTotal + fee;

    // Full object for preview printing
    const previewSale = {
        id: 'preview_receipt',
        receiptNo: (typeof peekNextReceiptNumber === 'function' ? peekNextReceiptNumber() : ''),
        isPreview: true,
        date: new Date().toISOString(),
        items: cart,
        total: parseFloat(grandTotal.toFixed(2)),
        subtotal: parseFloat(subtotal.toFixed(2)),
        discount: parseFloat(discountTotal.toFixed(2)),
        tax: parseFloat(taxTotal.toFixed(2)),
        appliedTaxes: appliedTaxes,
        deliveryFee: parseFloat(fee.toFixed(2)),
        cashier: cashierName,
        salesman: salesman,
        orderType: orderType,
        tableId: tableId,
        tableName: tableName,
        method: 'cash',
        customer: (orderType === 'delivery' && currentCustomer) ? {
          id: currentCustomer.id,
          name: currentCustomer.name,
          mobile: currentCustomer.mobile,
          address: selectedAddress
        } : (currentCustomer ? {
          id: currentCustomer.id,
          name: currentCustomer.name,
          mobile: currentCustomer.mobile
        } : null)
    };

    // Delivery work belongs to the Delivery board, not the local hold list.
    if (orderType === 'delivery') {
        try {
            await ensureDeliveryTicket(previewSale);
        } catch (e) {
            posAlert('The delivery ticket was not saved: ' + (e.message || e), 'تذكرة التوصيل متحفظتش: ' + (e.message || e));
            return;
        }
    }

    // Use existing print stored receipt if possible
    const tempId = 'preview_receipt';
    localStorage.setItem(tempId, JSON.stringify(previewSale));
    
    if (typeof window.printStoredReceipt === 'function') {
        // A pre-bill is not a sale: it prints, but it must not open the cash drawer.
        // The cashier asked for it, so it goes straight to the print window even
        // when there is no agent, and it never joins the waiting-receipts button.
        window.printStoredReceipt(tempId, { drawer: false, forceDialog: true });
    } else {
        posAlert('The print engine is not loaded on this device.', 'برنامج الطباعة مش محمّل على الجهاز ده.');
    }
}

async function sendToKitchen() {
    if (cart.length === 0) return posAlert('The cart is empty.', 'السلة فاضية.');

    if (currentOnlineOrderId) {
        try {
            const res = await window.apiFetch(`/kitchen/preparing/${currentOnlineOrderId}`, {
                method: 'POST'
            });
            if (res.success) {
                window.showToast('Order sent to kitchen!', 'success');
            }
        } catch (e) {
            posAlert('The order was not sent to the kitchen: ' + (e.message || ''), 'الطلب ماتبعتش للمطبخ: ' + (e.message || ''));
        }
    } else {
        return await sendOrdinaryKitchenDraft();
    }
}

window.openOnlineOrders = openOnlineOrders;
window.resumeOnlineOrder = resumeOnlineOrder;
window.printReceiptPreview = printReceiptPreview;
window.sendToKitchen = sendToKitchen;
window.fetchOnlineOrders = fetchOnlineOrders;

window.addEventListener('SystemDataReady', () => {
  loadProducts();
  loadSalesmen();
  loadTables();
  checkShift();
  if (window.getCurrentUser) {
    const user = window.getCurrentUser();
    if (user && (user.fullName || user.username)) {
      const nameEl = document.getElementById('currentUserName');
      if (nameEl) nameEl.textContent = user.fullName || user.username;
    }
  }
  fetchOnlineOrders();
  if (!window._onlineOrdersPollTimer) {
    window._onlineOrdersPollTimer = setInterval(fetchOnlineOrders, 5000);
  }
});

// ⚡ Instant Cross-Tab Order Alerts (BroadcastChannel & localStorage StorageEvent)
try {
  if (typeof BroadcastChannel !== 'undefined') {
    const ordersChannel = new BroadcastChannel('tashgheel_orders_channel');
    ordersChannel.onmessage = (event) => {
      if (event && event.data && event.data.type === 'NEW_ONLINE_ORDER') {
        console.log('⚡ Instant online order received via BroadcastChannel');
        fetchOnlineOrders();
      }
    };
  }
} catch (e) {
  console.warn('BroadcastChannel setup error:', e);
}

window.addEventListener('storage', (e) => {
  if (e.key === 'pos_new_online_order_ping' && e.newValue) {
    console.log('⚡ Instant online order received via StorageEvent');
    fetchOnlineOrders();
  }
});

// ===================== DELIVERY TICKETS =====================
// A ticket is created the moment the pre-bill is printed and closed when the
// invoice is completed. The Delivery board reads these, so delivery work no
// longer waits in the local hold list.
async function ensureDeliveryTicket(sale) {
  const payload = {
    id: currentDeliveryTicketId || undefined,
    driverName: sale.salesman || '',
    customer: sale.customer ? {
      name: sale.customer.name || '',
      mobile: sale.customer.mobile || '',
      // The pre-bill can be printed before an address is picked on the map, so fall
      // back to the address saved on the customer: a card with no address is useless
      // to the driver.
      address: sale.customer.address
        || (currentCustomer && (currentCustomer.address
            || (Array.isArray(currentCustomer.addresses) && (currentCustomer.addresses[0] && (currentCustomer.addresses[0].address || currentCustomer.addresses[0].label)))))
        || ''
    } : {},
    items: (sale.items || []).map(i => ({
      name: i.name || '',
      qty: i.qty || 1,
      price: Number(i.price) || 0,
      addons: (i.addons || []).map(a => ({ name: a.name || '', qty: a.qty || 1 })),
      note: i.note || ''
    })),
    total: Number(sale.total) || 0,
    deliveryFee: Number(sale.deliveryFee) || 0,
    note: sale.note || ''
  };
  const res = await window.apiFetch('/delivery', { method: 'POST', body: JSON.stringify(payload) });
  if (!res || !res.ticket || !res.ticket.id) throw new Error((res && res.error) || 'No ticket returned');
  currentDeliveryTicketId = res.ticket.id;
  return res.ticket;
}

async function closeDeliveryTicket(saleId) {
  if (!currentDeliveryTicketId) return;
  const id = currentDeliveryTicketId;
  currentDeliveryTicketId = null;
  try {
    await window.apiFetch(`/delivery/${id}/close`, { method: 'POST', body: JSON.stringify({ saleId: saleId || null }) });
  } catch (e) {
    console.warn('Delivery ticket close failed', e);
  }
}

async function loadDeliveryTicket(id) {
  const res = await window.apiFetch(`/delivery/${id}`);
  const ticket = res && res.ticket;
  if (!ticket) throw new Error('Ticket not found');
  if (ticket.status !== 'open') throw new Error('This delivery ticket is already closed');
  cart = (ticket.items || []).map(i => ({
    product_id: i.id || i.name,
    code: '',
    name: i.name,
    qty: i.qty,
    price: i.price,
    basePrice: i.price,
    cost: 0,
    sizeId: null,
    sizeName: '',
    discount: { type: 'none', value: 0 },
    note: i.note || '',
    addons: i.addons || []
  }));
  currentDeliveryTicketId = ticket.id;
  if (ticket.customer && ticket.customer.name) selectCustomer({ id: null, name: ticket.customer.name, mobile: ticket.customer.mobile || '' });
  else clearSelectedCustomer();
  if (ticket.customer && ticket.customer.address) setAddressAndFee(ticket.customer.address);
  const radio = document.querySelector('input[name="orderType"][value="delivery"]');
  if (radio) { radio.checked = true; toggleOrderType(); }
  const sel = document.getElementById('salesmanSelect');
  if (sel && ticket.driverName) {
    const opt = [...sel.options].find(o => (o.text || '').trim() === ticket.driverName.trim());
    if (opt) sel.value = opt.value;
  }
  updateCartDisplay();
  window.showToast && window.showToast('Delivery order loaded', 'success');
}

window.addEventListener('load', async () => {
  const ticketParam = new URLSearchParams(location.search).get('ticket');
  if (!ticketParam) return;
  try { await loadDeliveryTicket(ticketParam); }
  catch (e) { posAlert('The delivery ticket could not be opened: ' + (e.message || e), 'تذكرة التوصيل مفتحتش: ' + (e.message || e)); }
});
