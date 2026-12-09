/**
 * POS dialogs — the in-app replacement for the browser's native alert()/confirm().
 *
 * Why this exists: on a till PC the native popup shows the site address in its
 * title bar ("fb.itqansolutions.org says") and plain OK / Cancel buttons, which
 * reads like a browser or system warning rather than a POS message. This dialog
 * is styled like the rest of the POS, follows the UI language, and its buttons
 * say what they do.
 *
 *   posAlert('English text', 'النص العربي')            -> Promise (resolves when dismissed)
 *   posConfirm('English text', 'النص العربي', opts)     -> Promise<boolean>
 *
 * opts: { titleEn, titleAr, okEn, okAr, cancelEn, cancelAr, danger }
 */
(function () {
  if (window.posAlert && window.posConfirm) return;

  // Follow the language the cashier is actually looking at. The stored
  // preference is only a fallback: if the page was switched to Arabic, the
  // dialog must be Arabic even when that key is stale.
  const isArabic = () => {
    // Arabic wins whenever any source says Arabic. A till whose Windows is English
    // used to fall through to the stored preference and show English chrome
    // ("Notice" / "Got it") around an Arabic message, so every source is consulted:
    // the page attributes, the app's stored language, and the tenant setting the
    // language layer hydrates after login.
    const dir = (document.body && document.body.dir) || document.documentElement.dir;
    const lang = (document.documentElement.lang || '').toLowerCase();
    if (dir === 'rtl' || lang.indexOf('ar') === 0) return true;
    try {
      if (localStorage.getItem('pos_language') === 'ar') return true;
      if (localStorage.getItem('tenant_language') === 'ar') return true;
      if (document.body && document.body.classList && document.body.classList.contains('rtl')) return true;
      try { const shop = window.EnhancedSecurity && window.EnhancedSecurity.getSecureData && window.EnhancedSecurity.getSecureData('shop_settings'); if (shop && shop.language === 'ar') return true; } catch (e) {}
      if (window.DataCache && window.DataCache['shop_settings'] && window.DataCache['shop_settings'].language === 'ar') return true;
      if (window.currentLanguage === 'ar' || window.POS_LANG === 'ar') return true;
      if (window.DataCache && window.DataCache['pos_language'] === 'ar') return true;
      if (window.EnhancedSecurity && window.EnhancedSecurity.getSecureData && window.EnhancedSecurity.getSecureData('pos_language') === 'ar') return true;
      // A till with no stored language is an Arabic shop's till: Arabic is the safe
      // default, English chrome around an Arabic message is what confused a cashier.
      if (!localStorage.getItem('pos_language')) return true;
    } catch (e) {}
    return false;
  };
  const pick = (en, ar) => {
    const arabic = isArabic();
    if (arabic) return (ar === undefined || ar === null || ar === '') ? en : ar;
    return en;
  };

  // One dialog at a time: calls queue so a second message cannot land on top.
  let chain = Promise.resolve();

  function make(tag, css, text) {
    const node = document.createElement(tag);
    if (css) node.style.cssText = css;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }

  function show(opts, resolve) {
    const arabic = isArabic();
    const isConfirm = opts.mode === 'confirm';

    const overlay = make('div', 'position:fixed;inset:0;background:rgba(15,23,42,0.45);display:flex;align-items:center;justify-content:center;padding:16px;z-index:2147483000;direction:' + (arabic ? 'rtl' : 'ltr'));
    overlay.setAttribute('data-pos-dialog', opts.mode);

    const card = make('div', 'width:100%;max-width:420px;background:#fff;color:#0f172a;border-radius:16px;box-shadow:0 24px 60px rgba(15,23,42,0.28);padding:20px;font-family:inherit;font-size:15px;line-height:1.7');

    const title = pick(opts.titleEn || (isConfirm ? 'Confirm' : 'Notice'), opts.titleAr || (isConfirm ? 'تأكيد' : 'تنبيه'));
    const titleEl = make('div', 'font-weight:800;font-size:15px;margin-bottom:8px;color:#0f172a', title);

    const messageEl = make('div', 'white-space:pre-line;color:#334155;font-size:14.5px;line-height:1.8', pick(opts.messageEn, opts.messageAr));

    const row = make('div', 'display:flex;gap:8px;justify-content:flex-end;margin-top:18px;flex-wrap:wrap');

    const close = (value) => {
      document.removeEventListener('keydown', onKey, true);
      if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
      resolve(value);
    };

    const confirmBtn = make('button', 'border:0;cursor:pointer;border-radius:10px;padding:10px 18px;font-size:14px;font-weight:800;color:#fff;background:' + (opts.danger ? '#dc2626' : '#2563eb'));
    confirmBtn.type = 'button';
    confirmBtn.textContent = pick(opts.okEn || (isConfirm ? 'Continue' : 'Got it'), opts.okAr || (isConfirm ? 'متابعة' : 'تمام'));
    confirmBtn.onclick = () => close(isConfirm ? true : undefined);

    row.appendChild(confirmBtn);

    if (isConfirm) {
      const cancelBtn = make('button', 'border:1px solid #cbd5e1;background:#fff;color:#334155;cursor:pointer;border-radius:10px;padding:10px 18px;font-size:14px;font-weight:700');
      cancelBtn.type = 'button';
      // Never "Cancel" on a till: a cashier reads it as cancelling the sale.
      cancelBtn.textContent = pick(opts.cancelEn || 'Back', opts.cancelAr || 'رجوع');
      cancelBtn.onclick = () => close(false);
      row.appendChild(cancelBtn);
    }

    card.appendChild(titleEl);
    card.appendChild(messageEl);
    card.appendChild(row);
    overlay.appendChild(card);
    overlay.addEventListener('click', (event) => {
      if (event.target === overlay) close(isConfirm ? false : undefined);
    });

    function onKey(event) {
      if (event.key === 'Escape') {
        event.preventDefault();
        close(isConfirm ? false : undefined);
      } else if (event.key === 'Enter') {
        event.preventDefault();
        close(isConfirm ? true : undefined);
      }
    }
    document.addEventListener('keydown', onKey, true);

    document.body.appendChild(overlay);
    confirmBtn.focus();
  }

  function open(opts) {
    const run = () => new Promise((resolve) => show(opts, resolve));
    const next = chain.then(run, run);
    chain = next.catch(() => {});
    return next;
  }

  window.posAlert = function (en, ar, opts) {
    return open(Object.assign({ mode: 'alert', messageEn: en, messageAr: ar }, opts || {}));
  };

  window.posConfirm = function (en, ar, opts) {
    return open(Object.assign({ mode: 'confirm', messageEn: en, messageAr: ar }, opts || {}));
  };
})();
