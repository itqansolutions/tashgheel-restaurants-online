const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const source = fs.readFileSync('js/pos-app.js', 'utf8');
const start = source.indexOf('async function daySummaryTimeZone()');
const end = source.indexOf('// ===================== SHIFT MANAGEMENT', start);
assert.ok(start >= 0 && end > start, 'day-summary functions must remain in the expected POS section');
const code = source.slice(start, end);

const values = {
  activeBranchId: 'cairo-branch',
  pos_language: 'en',
  receipt_after_midnight: JSON.stringify({
    status: 'finished', method: 'cash', total: 100,
    date: '2026-12-23T22:30:00.000Z', items: []
  }),
  receipt_split: JSON.stringify({
    status: 'finished', method: 'split', total: 120, splitCash: 40, splitCard: 80,
    date: '2026-12-23T23:00:00.000Z', items: []
  }),
  receipt_previous_day: JSON.stringify({
    status: 'finished', method: 'cash', total: 300,
    date: '2026-12-23T21:30:00.000Z', items: []
  })
};
const localStorage = {
  ...values,
  getItem(key) { return Object.prototype.hasOwnProperty.call(values, key) ? values[key] : null; }
};
let printed = '';
const RealDate = Date;
class FrozenDate extends RealDate {
  constructor(...args) { super(...(args.length ? args : ['2026-12-24T00:10:00.000Z'])); }
  static now() { return RealDate.parse('2026-12-24T00:10:00.000Z'); }
}
const context = {
  Date: FrozenDate,
  Intl,
  localStorage,
  t(key) {
    return ({ day_summary_title: 'Day Summary', date: 'Date', cash: 'Cash', card: 'Card', mobile: 'Mobile', total_discounts: 'Discounts', total_expenses: 'Expenses', net_before_expenses: 'Net before expenses', net_after_expenses: 'Net after expenses' })[key] || key;
  },
  window: {
    async apiFetch(path) {
      assert.equal(path, '/branches');
      return [{ id: 'cairo-branch', settings: { timezone: 'Africa/Cairo' } }];
    },
    printHtml(html) { printed = html; }
  }
};
vm.createContext(context);
vm.runInContext(code, context);

(async () => {
  await context.printDailySummary();
  assert.match(printed, /Date: 2026-12-24/);
  assert.match(printed, /Cash: 140\.00/);
  assert.match(printed, /Card: 80\.00/);
  assert.match(printed, /Mobile: 0\.00/);
  assert.match(printed, /Net before expenses: 220\.00/);
  assert.doesNotMatch(printed, /520\.00/);
  fs.writeFileSync('/tmp/day-summary-print-proof.html', printed.replace('<script>window.onload = () => window.print()</script>', ''));
  console.log('PASS: Cairo day summary includes 00:30 cash receipt and split cash/card portions, excludes prior local day.');
})().catch(error => { console.error(error); process.exitCode = 1; });
