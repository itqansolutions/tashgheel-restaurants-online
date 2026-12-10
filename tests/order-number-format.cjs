// One number, one format, everywhere it is shown.
//
// The server issues four digits (orderNumbers.js). The screens had drifted into
// #1, #011, #0006 and even a slice of a uuid (#73332), which reads like a real
// number and is not one. Every surface now goes through window.formatOrderNo,
// and every clock time through window.formatClockTime (24-hour, Latin digits, in
// both languages, so an Arabic board does not print "06:40 PM").
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

// The two helpers exactly as they ship inside shared-nav.js, evaluated in a
// bare context so the test reads the real source and not a copy of it.
function loadHelpers() {
    const src = read('js/shared-nav.js');
    const start = src.indexOf('window.formatOrderNo = function');
    const clockStart = src.indexOf('window.formatClockTime = function');
    assert.ok(start > 0, 'shared-nav.js defines window.formatOrderNo');
    assert.ok(clockStart > start, 'shared-nav.js defines window.formatClockTime');
    const clockEnd = src.indexOf('\n};', clockStart);
    assert.ok(clockEnd > clockStart, 'formatClockTime is a closed function');
    const code = src.slice(start, clockEnd + 3);
    const sandbox = { window: {}, Date, Intl };
    vm.createContext(sandbox);
    vm.runInContext(code, sandbox);
    return sandbox.window;
}

const w = loadHelpers();
const fmt = w.formatOrderNo;
const clock = w.formatClockTime;

// --- the number -----------------------------------------------------------
assert.strictEqual(fmt('0001'), '#0001', 'a server number prints as it is');
assert.strictEqual(fmt('1'), '#0001', 'a short number pads to four');
assert.strictEqual(fmt('0011'), '#0011', 'three digits pad to four');
assert.strictEqual(fmt('12'), '#0012', 'two digits pad to four');
assert.strictEqual(fmt(12), '#0012', 'a numeric value pads too');
assert.strictEqual(fmt('#7'), '#0007', 'a stored # prefix is not doubled');
assert.strictEqual(fmt('  #0042  '), '#0042', 'stray whitespace is dropped');
assert.strictEqual(fmt('73332'), '#73332', 'a five-digit number is not truncated');
assert.strictEqual(fmt('KOT-afbcb523'), '#KOT-afbcb523', 'a kitchen ticket keeps its own prefix');
assert.strictEqual(fmt('3f2a9c1e-8f4b-4a2d-9c1e-8f4b4a2d9c1e'), '', 'an internal id is never shown as a number');
assert.strictEqual(fmt('abc123'), '', 'a non-number is never shown as a number');
assert.strictEqual(fmt(''), '', 'empty stays empty for the caller to place a dash');
assert.strictEqual(fmt(null), '', 'null stays empty');
assert.strictEqual(fmt(undefined), '', 'undefined stays empty');

// --- the clock ------------------------------------------------------------
const at = (h, m) => new Date(2026, 11, 9, h, m, 0); // local time, tz-safe
assert.strictEqual(clock(at(17, 10)), '17:10', 'afternoon prints 24-hour, never 05:10 PM');
assert.strictEqual(clock(at(6, 51)), '06:51', 'morning keeps its leading zero');
assert.strictEqual(clock(at(0, 5)), '00:05', 'midnight is 00:05, not 12:05 AM');
assert.strictEqual(clock(at(23, 59)), '23:59', 'the last minute of the day');
assert.strictEqual(clock(at(9, 0)), '09:00', 'on the hour keeps two digits');
assert.strictEqual(clock('not a date'), '', 'an unparseable value prints nothing');

// --- the surfaces that must use them -------------------------------------
const receipts = read('js/receipts-app.js');
assert.ok(/window\.formatOrderNo\(sale\.receiptNo \|\| sale\.invoiceNumber\) \|\| '\u2014'/.test(receipts),
    'the receipts list formats the number and shows a dash when there is none');
assert.ok(!/slice\(-6\)\.toUpperCase\(\)/.test(receipts),
    'the receipts list no longer turns an id into a number');
assert.ok(/window\.formatOrderNo\(receipt\.receiptNo \|\| receipt\.invoiceNumber\)/.test(receipts),
    'the printed receipt formats the number');

const kitchen = read('js/kitchen-app.js');
assert.ok(/window\.formatOrderNo\(sale\.receiptNo\)/.test(kitchen), 'the kitchen board formats the number');
assert.ok(!/slice\(-4\)/.test(kitchen), 'the kitchen board no longer turns an id into a number');
assert.ok(/window\.formatClockTime\(date\)/.test(kitchen), 'the kitchen board prints 24-hour times');
assert.ok(!/toLocaleTimeString\(\[\]/.test(kitchen), 'no browser-locale 12-hour time is left on the board');

const reports = read('js/reports-app.js');
assert.ok(/window\.formatOrderNo\(r\.receiptNo/.test(reports), 'reports format the number');
assert.ok(/window\.formatClockTime\(r\.date/.test(reports), 'reports print 24-hour times');
assert.ok(!/slice\(-6\)/.test(reports), 'reports no longer turn an id into a number');

const pos = read('js/pos-app.js');
assert.ok(/window\.formatOrderNo\(receipt\.receiptNo\)/.test(pos), 'the POS receipt formats the number');
assert.ok(/window\.formatOrderNo\(order\.orderNo \|\| order\.holdNo/.test(pos), 'the held list formats the number');
assert.ok(/window\.formatOrderNo\(currentKitchenDraft\.orderNo\)/.test(pos), 'the kitchen-draft confirm dialog formats the number');
assert.ok(!/orderNo \? \(' No\. '/.test(pos), 'no dialog concatenates a raw order number');
assert.ok(/hour12: false/.test(pos), 'POS clock times are 24-hour');
assert.ok(!/toLocaleTimeString\(shiftTimeLocale\(\)/.test(pos), 'no POS clock still follows the browser locale');

const drafts = read('js/kitchen-drafts-pos.js');
assert.ok(/window\.formatOrderNo\(d\.orderNo/.test(drafts), 'the kitchen-draft close dialog formats the number');

console.log('PASS order numbers print one way (#0001, never an id) and clocks print 24-hour on every surface');
