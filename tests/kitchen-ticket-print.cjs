'use strict';
/* Checks what the POS does when it prints a kitchen ticket: one ticket per
 * station, each to that station's own printer, additions only when it is an
 * additions ticket, and a plain complaint when a station has no printer.
 * Run: node tests/kitchen-ticket-print.cjs */
const fs = require('fs');
const path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', 'js', 'shared-nav.js'), 'utf8');

function extract(name) {
  const start = src.indexOf('window.' + name + ' = function');
  if (start === -1) throw new Error('not found: window.' + name);
  let depth = 0;
  let i = src.indexOf('{', start);
  for (; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}') { depth--; if (depth === 0) break; }
  }
  return src.slice(start, i + 1) + ';';
}

let pass = 0;
let fail = 0;
const check = (n, ok, extra) => {
  if (ok) pass++; else fail++;
  console.log((ok ? '  ok   ' : '  FAIL ') + n + (extra ? '  [' + JSON.stringify(extra).slice(0, 300) + ']' : ''));
};

function makeWorld(opts) {
  const o = opts || {};
  const printed = [];
  const banners = [];
  const dialogs = [];
  const win = {};
  win.localStorage = { getItem: (k) => (k === 'pos_language' ? (o.lang || 'ar') : null) };
  win.getPrintSettings = () => ({
    paperWidth: 80, contentWidthMm: 72, station: '',
    printers: o.printers || { Food: 'Kitchen', Drinks: 'Bar' }
  });
  win.printMenuForKitchen = () => [
    { id: 'p1', name: 'Burger', category: 'Food' },
    { id: 'p2', name: 'Cola', category: 'Drinks' }
  ];
  win.printViaFrame = (html) => dialogs.push(html);
  win.PrintAgent = {
    isPaired: () => o.paired !== false,
    getMap: () => ({ stations: o.stationPrinters === undefined ? { Kitchen: 'Kitchen', Bar: 'Bar' } : o.stationPrinters }),
    printerFor: (kind, station) => {
      const m = o.stationPrinters === undefined ? { Kitchen: 'Kitchen', Bar: 'Bar' } : o.stationPrinters;
      return (station && m[station]) || '';
    },
    printDocument: (html, opts2) => {
      printed.push({ html, opts: opts2 });
      return Promise.resolve({ printed: true, printer: opts2.station });
    },
    explain: (res) => {
      if (res && res.reason === 'no-printer') return 'no printer for station ' + (res.station || '');
      if (res && res.reason === 'offline') return 'print program not running';
      return '';
    },
    showBanner: (m) => banners.push(m)
  };
  const code = extract('printItemCategory') + '\n' + extract('groupItemsByStation') + '\n' +
    extract('buildKitchenTicketHtml') + '\n' + extract('printKitchenTickets') + '\n' +
    extract('kitchenPrintMessage') + '\n' + extract('printPendingKitchenTickets') + '\n';
  new Function('window', 'localStorage', 'console', code)(win, win.localStorage, console);
  return { win, printed, banners, dialogs };
}

(async () => {
  // 1. A full ticket splits by station, one job per station, on its own printer.
  {
    const w = makeWorld({});
    const summary = await w.win.printKitchenTickets({
      receiptNo: 'KOT-0001', date: new Date().toISOString(), cashier: 'Ali',
      items: [
        { id: 'p1', name: 'Burger', qty: 2, price: 100 },
        { id: 'p2', name: 'Cola', qty: 1, price: 20 }
      ]
    }, {});
    check('two stations make two tickets', w.printed.length === 2, w.printed.map(p => p.opts.station));
    const kitchen = w.printed.find(p => p.opts.station === 'Kitchen');
    const bar = w.printed.find(p => p.opts.station === 'Bar');
    check('the food ticket goes to the Kitchen printer', !!kitchen && kitchen.opts.station === 'Kitchen');
    check('the drinks ticket goes to the Bar printer', !!bar && bar.opts.station === 'Bar');
    check('the food ticket lists only food', !!kitchen && /Burger/.test(kitchen.html) && !/Cola/.test(kitchen.html));
    check('the drinks ticket lists only drinks', !!bar && /Cola/.test(bar.html) && !/Burger/.test(bar.html));
    check('a full ticket is headed KITCHEN, not additions', !!kitchen && /KITCHEN/.test(kitchen.html) && !/ADDITIONS/.test(kitchen.html));
    check('no system wording on the ticket', !!kitchen && !/OPEN DRAFT|NOT A STOCK RESERVATION|UNPAID|DO NOT REMAKE|Server:|PAID/.test(kitchen.html), kitchen && kitchen.html.match(/OPEN DRAFT|Server:/g));
    check('both count as printed', summary.printed === true && summary.notPrinted.length === 0, summary);
  }

  // 2. An additions ticket carries only the new line and says so.
  {
    const w = makeWorld({});
    const summary = await w.win.printKitchenTickets({
      receiptNo: 'KOT-0002', date: new Date().toISOString(),
      items: [{ id: 'p1', name: 'Burger', qty: 1, price: 100 }]
    }, { addition: true, batchNo: 2 });
    check('one added line makes one ticket', w.printed.length === 1);
    check('the additions ticket is headed ADDITIONS', /ADDITIONS/.test(w.printed[0].html));
    check('the batch chatter is gone', !/SEND #2|DO NOT REMAKE|NEW ITEMS ONLY/.test(w.printed[0].html));
    check('only the new line is on it', /Burger/.test(w.printed[0].html));
    check('no server id on the ticket', !/Server:/.test(w.printed[0].html));
    check('additions printed cleanly', summary.printed === true && summary.notPrinted.length === 0);
  }

  // 3. A station with no printer on this PC is named, not silently dropped.
  {
    const w = makeWorld({ stationPrinters: { Kitchen: 'Kitchen' } });
    const summary = await w.win.printKitchenTickets({
      receiptNo: 'KOT-0003', items: [
        { id: 'p1', name: 'Burger', qty: 1, price: 100 },
        { id: 'p2', name: 'Cola', qty: 1, price: 20 }
      ]
    }, {});
    check('the mapped station still prints', w.printed.length === 1 && w.printed[0].opts.station === 'Kitchen');
    check('the unmapped station is reported', summary.notPrinted.length === 1 && summary.notPrinted[0] === 'Bar', summary.notPrinted);
    check('the operator is told plainly', w.banners.some(b => /no printer for station Bar/.test(b)), w.banners);
    const msg = w.win.kitchenPrintMessage(summary);
    check('and gets an Arabic sentence naming the station', /Bar/.test(msg) && /طابعة/.test(msg), msg);
  }

  // 4. A shop with one station printer sends lines with no station there too.
  {
    const w = makeWorld({ printers: {}, stationPrinters: { Kitchen: 'Kitchen' } });
    const summary = await w.win.printKitchenTickets({
      receiptNo: 'KOT-0004', items: [{ id: 'p9', name: 'Unmapped dish', qty: 1, price: 50 }]
    }, {});
    check('an unmapped line uses the only printer there is', w.printed.length === 1 && w.printed[0].opts.station === '', w.printed.map(p => p.opts.station));
    check('and the ticket stays free of system wording', !/no station mapped|Includes categories/.test(w.printed[0].html));
    check('nothing reported as unprinted', summary.notPrinted.length === 0);
  }

  // 5. No print program on this PC: the sale must never block on a browser dialog.
  // The ticket is kept and printed only if the cashier asks for it.
  {
    const w = makeWorld({ paired: false });
    const summary = await w.win.printKitchenTickets({
      receiptNo: 'KOT-0005', items: [{ id: 'p1', name: 'Burger', qty: 1, price: 100 }]
    }, {});
    check('no browser dialog opens by itself', w.dialogs.length === 0);
    check('the ticket is kept', (w.win._pendingKitchenPrints || []).length === 1);
    check('the summary says it did not print', summary.printed === false && summary.offline === true);
    check('and the operator is told the program is not running', w.banners.some(b => /not running/.test(b)), w.banners);
    w.win.printPendingKitchenTickets();
    await new Promise(r => setTimeout(r, 60));
    check('printing on demand opens exactly one dialog', w.dialogs.length === 1);
    check('and the kept list is emptied', (w.win._pendingKitchenPrints || []).length === 0);
  }

  // 5b. A repeated note segment prints once, and the header stays minimal.
  {
    const w = makeWorld({});
    await w.win.printKitchenTickets({
      receiptNo: 'KOT-671074f9', date: new Date('2026-12-09T21:05:00'),
      items: [{ id: 'p1', name: 'Burger', qty: 2, price: 100, note: 'No Onion, Well Done, No Onion, Well Done' }]
    }, { addition: true, batchNo: 2 });
    const html = w.printed[0].html;
    const notes = (html.match(/No Onion/g) || []).length;
    const well = (html.match(/Well Done/g) || []).length;
    check('a repeated note prints once', notes === 1 && well === 1, { notes, well });
    check('the order number is the headline', /KOT-671074f9/.test(html) && /class="order"/.test(html));
    check('the station is named once', (html.match(/Kitchen/g) || []).length === 1);
    check('the time is kept', /09:05|21:05/.test(html), html.match(/class="where">[^<]+/g));
  }

  // 6. An empty ticket prints nothing at all.
  {
    const w = makeWorld({});
    const summary = await w.win.printKitchenTickets({ receiptNo: 'KOT-0006', items: [] }, {});
    check('an empty order prints nothing', w.printed.length === 0 && summary.reason === 'no-items');
  }

  console.log((fail ? 'FAILED ' + fail : 'ALL KITCHEN TICKET PRINT CHECKS PASSED') + ' (' + pass + ' passed)');
  if (fail) process.exit(1);
})().catch((e) => { console.error(e); process.exit(1); });
