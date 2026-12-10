/* The receipt that goes to the print agent must not print itself: the agent renders
 * it in a headless browser, where a self-printing page produces no paper. And a
 * receipt that did not print has to say so on screen. */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

let pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('PASS ' + name); }
  else { fail++; console.log('FAIL ' + name + (detail ? ' -> ' + detail : '')); }
}
const sharedNav = fs.readFileSync(path.join(__dirname, '..', 'js', 'shared-nav.js'), 'utf8');
const posApp = fs.readFileSync(path.join(__dirname, '..', 'js', 'pos-app.js'), 'utf8');

// Load just the strip helper out of shared-nav.js so the regex itself is exercised.
const sandbox = { window: {}, console };
sandbox.window.window = sandbox.window;
vm.createContext(sandbox);
const helper = sharedNav.match(/window\.stripSelfPrint = function[\s\S]*?\n};/);
check('the strip helper exists', !!helper);
if (helper) vm.runInContext(helper[0], sandbox);

const strip = sandbox.window.stripSelfPrint;
const withScript = '<!doctype html><html><body><p>receipt</p><script>window.onload = () => window.print();</script></body></html>';
const withoutSemi = '<html><body>x<script>window.onload = () => window.print()</script></body></html>';
const plain = '<html><body><p>no script here</p></body></html>';

check('the receipt self-print script is removed', strip && !/window\.print\(\)/.test(strip(withScript)));
check('the no-semicolon variant is removed too', strip && !/window\.print\(\)/.test(strip(withoutSemi)));
check('a document without one is untouched', strip && strip(plain) === plain);
check('the rest of the document survives', strip && /<p>receipt<\/p>/.test(strip(withScript)));

check('the agent receives the cleaned document',
  /printDocument\(window\.stripSelfPrint\(html\)/.test(sharedNav));
check('the dialog path still strips before printing',
  /const cleaned = window\.stripSelfPrint\(html\);/.test(sharedNav));
check('a receipt that did not print says so on screen',
  /kind === 'receipt' && typeof window\.posConfirm === 'function'/.test(sharedNav)
  && /The receipt did not print/.test(sharedNav));
check('and the browser dialog is still offered from that message',
  /if \(go\) window\.printViaFrame\(html\);/.test(sharedNav));
check('the POS receipt document is the one that carries the script',
  /<script>window\.onload = \(\) => window\.print\(\);<\/script>/.test(posApp));

const agentClient = fs.readFileSync(path.join(__dirname, '..', 'js', 'print-agent.js'), 'utf8');
const printDoc = agentClient.split('printDocument: function')[1].split('explain: function')[0];
check('a print job is not gated on a separate health probe', !/PrintAgent\.health\(\)/.test(printDoc));
check('the job request carries a budget longer than a cold render', /timeout: 90000/.test(printDoc));
check('a real connection failure still reads as offline', /if \(err\.offline\) return \{ printed: false, reason: 'offline' \}/.test(printDoc));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
