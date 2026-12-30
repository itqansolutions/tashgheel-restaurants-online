  /* One renderer for the shift report. The admin screen prints it and the till prints it
   * when a shift closes, so there is one page and no second copy to drift. */
  window.renderShiftReportHtml = function (summary, opts) {
    if (!summary || !summary.totals) return '';
    const t = summary.totals;
    const w = summary.window;
    const ar = (opts && typeof opts.ar === 'boolean') ? opts.ar : (localStorage.getItem('pos_language') || 'en') === 'ar';
    // The page formats its own dates and money so it reads the same whether the admin
    // screen or the till printed it: Arabic digits and a 12-hour clock on the Arabic page,
    // a 12-hour clock in English on the other. A dash is never printed for a time that is
    // there, and a missing time is the only thing that gets one.
    const shiftWhen = (iso) => {
      if (!iso) return '—';
      const d = new Date(iso);
      if (isNaN(d.getTime())) return '—';
      return d.toLocaleString(ar ? 'ar-EG' : 'en-GB', {
        day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true
      });
    };
    const shiftMoney = (v) => (Number(v) || 0).toFixed(2);
    const L = (en, arText) => (ar ? arText : en);
    const cashier = (summary.shift.cashier && (summary.shift.cashier.fullName || summary.shift.cashier.username)) || '—';
    const money = (v) => (v === null || v === undefined) ? L('—', '—') : shiftMoney(v);
    const cur = L('EGP', 'ج.م');
    const num = (v) => Number(v) || 0;
    const side = ar ? 'left' : 'right';

    // The shop and the branch are printed from what this screen already knows. If a name
    // was never set, its line does not print - the page never invents a header.
    const shopName = ((summary.business && summary.business.name) || localStorage.getItem('shopName') || '').trim();
    let branchName = '';
    try {
      // The branch on the page is the one the shift belongs to, not whichever branch the
      // screen happens to have selected when the report is printed.
      const branches = JSON.parse(localStorage.getItem('branches') || '[]');
      const shiftBranch = summary.shift.branchId;
      branchName = (summary.branch && summary.branch.name) || '';
      const found = !branchName && ((shiftBranch && branches.find(b => b.id === shiftBranch))
        || branches.find(b => b.id === localStorage.getItem('activeBranchId'))
        || branches.find(b => b.isActive));
      if (!branchName) branchName = (found && found.name) || '';
    } catch (e) { branchName = ''; }

    // His arithmetic, in his order: sales before tax, less discounts, less returns, plus tax.
    const salesBeforeTax = num(t.salesBeforeTax) || num(t.totalSales);
    const discounts = num(t.totalDiscount);
    const returns = num(t.refundsValue);
    const tax = num(t.taxTotal);
    const netSales = Math.round((salesBeforeTax - discounts - returns + tax) * 100) / 100;

    const drawerExpected = num(summary.shift.openingCash) + num(t.cashGross) - num(t.cashExpenses) - num(t.cashRefunds);
    const delivery = num(t.talabatCashTotal) + num(t.talabatVisaTotal);
    const dash = L('—', '—');
    const hasDash = [t.countedCash, t.countedCard, t.countedMobile, t.cashDifference, t.cardDifference, t.mobileDifference]
      .some(v => v === null || v === undefined);

    const row = (label, value, opts) => {
      const o = opts || {};
      const style = o.strong ? 'font-weight:bold;' : '';
      return `<tr style="${o.small ? 'color:#555;font-size:10px;' : ''}">` +
        `<td style="${style}">${label}</td>` +
        `<td style="text-align:${side};${style}${o.color ? 'color:' + o.color + ';' : ''}">${value}</td></tr>`;
    };
    // The counted figure for a method prints beside that method's own line, with its own
    // difference, so nothing the cashier counted is missing from the page.
    const countedLine = (label, countedValue, expectedValue, difference) => {
      if (countedValue === null || countedValue === undefined) return row(label, L('not counted at this close', 'مش متعدّد في الإغلاق ده'), { small: true });
      const colour = (Math.abs(num(difference)) < 0.005) ? '#15803d' : '#b91c1c';
      return row(label, `${money(countedValue)} · ${L('difference', 'الفرق')} ${money(difference)}`, { small: true, color: colour });
    };

    const html = `
      <div style="font-family:Arial,sans-serif;direction:${ar ? 'rtl' : 'ltr'}">
        ${shopName ? `<div style="text-align:center;font-size:14px;font-weight:bold">${shopName}</div>` : ''}
        ${branchName ? `<div style="text-align:center;font-size:11px;color:#555">${L('Branch', 'فرع')}: ${branchName}</div>` : ''}
        <div style="text-align:center;font-size:13px;font-weight:bold;margin:6px 0 2px">${L('Shift closing report', 'تقرير إغلاق وردية')}</div>
        <table style="width:100%;font-size:11px;color:#333;margin-bottom:8px">
          ${summary.shift.shiftNumber ? `<tr><td>${L('Shift number', 'رقم الوردية')}</td><td style="text-align:${side}">#${summary.shift.shiftNumber}</td></tr>` : ''}
          <tr><td>${L('Cashier', 'اسم الكاشير')}</td><td style="text-align:${side}"><bdi>${cashier}</bdi></td></tr>
          <tr><td>${L('Opened', 'وقت الفتح')}</td><td style="text-align:${side}"><bdi>${shiftWhen(w.openedAt)}</bdi></td></tr>
          <tr><td>${L('Closed', 'وقت الإغلاق')}</td><td style="text-align:${side}"><bdi>${w.open ? L('still open', 'لسه مفتوحة') : shiftWhen(w.closedAt)}</bdi></td></tr>
        </table>

        <div style="font-weight:bold;font-size:12px;border-top:1px solid #ccc;padding-top:4px;margin-bottom:2px">${L('Sales summary', 'ملخص المبيعات')}</div>
        <table style="width:100%;font-size:12px;margin-bottom:8px">
          ${row(L('Total sales (before tax)', 'إجمالي المبيعات (قبل الضريبة)'), `${shiftMoney(salesBeforeTax)} ${cur}`)}
          ${row(L('Total discounts', 'إجمالي الخصومات'), `${shiftMoney(discounts)} ${cur}`)}
          ${row(L('Total returns', 'إجمالي المرتجعات'), `${shiftMoney(returns)} ${cur}`)}
          ${row(L('Tax', 'ضريبة'), `${shiftMoney(tax)} ${cur}`)}
          ${row(L('Net sales', 'صافي المبيعات'), `${shiftMoney(netSales)} ${cur}`, { strong: true })}
        </table>

        <div style="font-weight:bold;font-size:12px;border-top:1px solid #ccc;padding-top:4px;margin-bottom:2px">${L('Payment methods', 'تفاصيل طرق الدفع')}</div>
        <table style="width:100%;font-size:12px;margin-bottom:8px">
          ${row(L('Cash sales', 'مبيعات نقدية (كاش)'), `${shiftMoney(t.cashTotal)} ${cur}`)}
          ${countedLine(L('Cash counted', 'المعدود نقدي'), t.countedCash, t.cashTotal, t.cashDifference)}
          ${row(L('Bank cards (Visa / Mastercard)', 'بطاقات بنكية (فيزا / ماستركارد)'), `${shiftMoney(t.cardTotal)} ${cur}`)}
          ${countedLine(L('Card counted', 'المعدود كارت'), t.countedCard, t.cardTotal, t.cardDifference)}
          ${row(L('Wallets / InstaPay', 'محافظ إلكترونية / إنستاباي'), `${shiftMoney(t.mobileTotal)} ${cur}`)}
          ${countedLine(L('Mobile counted', 'المعدود موبايل'), t.countedMobile, t.mobileTotal, t.mobileDifference)}
          ${delivery ? row(L('Delivery apps', 'تطبيقات التوصيل'), `${shiftMoney(delivery)} ${cur}`) : ''}
        </table>

        <div style="font-weight:bold;font-size:12px;border-top:1px solid #ccc;padding-top:4px;margin-bottom:2px">${L('Cash drawer', 'جرد الدرج النقدي')}</div>
        <table style="width:100%;font-size:12px;margin-bottom:8px">
          ${row(L('Opening float', 'رصيد بداية الوردية (العهدة)'), `${shiftMoney(summary.shift.openingCash)} ${cur}`)}
          ${row(L('(+) Cash received', '(+) المقبوضات النقدية'), `${shiftMoney(t.cashGross)} ${cur}`)}
          ${row(L('(-) Cash expenses', '(-) المصروفات النثرية من الدرج'), `${shiftMoney(t.cashExpenses)} ${cur}`)}
          ${row(L('(-) Cash returns', '(-) المرتجعات النقدية'), `${shiftMoney(t.cashRefunds)} ${cur}`)}
          ${row(L('Cash that should be there', 'النقدية المفترض وجودها'), `${shiftMoney(drawerExpected)} ${cur}`, { strong: true })}
          ${row(L('Cash actually in the drawer', 'النقدية الفعلية بالدرج'), `${money(t.countedCash)} ${cur}`, { strong: true })}
          ${row(L('Difference (short / over)', 'الفرق (عجز / زيادة)'),
            `${money(t.cashDifference)} ${cur}`,
            { strong: true, color: (t.cashDifference === null || Math.abs(num(t.cashDifference)) < 0.005) ? '' : '#b91c1c' })}
        </table>

        <div style="font-weight:bold;font-size:12px;border-top:1px solid #ccc;padding-top:4px;margin-bottom:2px">${L('Invoice statistics', 'إحصائيات الفواتير')}</div>
        <table style="width:100%;font-size:12px;margin-bottom:6px">
          ${row(L('Sales invoices', 'عدد فواتير البيع'), num(t.salesCount))}
          ${row(L('Return invoices', 'عدد فواتير المرتجع'), num(t.refundsCount))}
          ${row(L('Average invoice value', 'متوسط قيمة الفاتورة'), `${shiftMoney(t.averageTicket)} ${cur}`)}
        </table>

        ${hasDash ? `<div style="font-size:9px;color:#777">${L('A dash means this close did not count that method.', 'الشرطة معناها إن الإغلاق ده ما عدّش الطريقة دي.')}</div>` : ''}
      </div>`;
    return html;
  };
