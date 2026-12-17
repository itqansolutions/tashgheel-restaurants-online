'use strict';
/*
 * Tashgheel Print Agent
 *
 * Runs on a Windows till PC, in the tray. Listens on 127.0.0.1 only and prints
 * HTML documents to a named Windows printer without a dialog.
 *
 * Security model:
 *   - binds loopback only (127.0.0.1), never a LAN address
 *   - answers only the Tashgheel app origins (config allowlist, no wildcard)
 *   - every /printers, /print and /test-print call needs a paired bearer token
 *   - tokens are stored as a sha256 hash, compared in constant time
 *   - POST bodies must be application/json, so a plain cross-site form post
 *     cannot reach the print path
 *   - printer names are validated against the real printer list and passed to
 *     child processes as an argument array, never through a shell
 */

const http = require('http');
const os = require('os');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFile, spawn } = require('child_process');
const net = require('net');
const { pathToFileURL } = require('url');

const VERSION = '0.3.26';
const HOST = '127.0.0.1';
const PORT = Number(process.env.TASHGHEEL_PRINT_PORT || 17777);
const DRY_RUN = process.env.TASHGHEEL_PRINT_DRY_RUN === '1';
const HOME_DIR =
  process.env.TASHGHEEL_PRINT_HOME ||
  (process.platform === 'win32' && process.env.LOCALAPPDATA
    ? path.join(process.env.LOCALAPPDATA, 'TashgheelPrint')
    : path.join(os.homedir(), '.tashgheel-print'));
const CONFIG_FILE = path.join(HOME_DIR, 'config.json');
const CODE_FILE = path.join(HOME_DIR, 'pairing-code.txt');
const LOG_FILE = path.join(HOME_DIR, 'agent.log');
const OUT_DIR = path.join(HOME_DIR, 'out');
/* Saved reports are the user's own files, so they live in Documents where he
   can find them, and they are never swept by the cleanup that prunes out/. */
const REPORTS_DIR = path.join(os.homedir(), 'Documents', 'Tashgheel', 'Reports');
const MAX_BODY = 2 * 1024 * 1024;
const PAIR_CODE_TTL_MS = 60 * 60 * 1000;
const PRINT_RATE_PER_MIN = 120;

const DEFAULT_ORIGINS = [
  'https://fb.itqansolutions.org',
  'https://tashgheelrestaurants.itqansolutions.org',
];
const ALLOWED_ORIGINS = (process.env.TASHGHEEL_PRINT_ORIGINS || DEFAULT_ORIGINS.join(','))
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

const MOCK_PRINTERS = [
  { name: 'Mock Receipt Printer', driver: 'DryRun', port: 'USB001', status: 'Normal', default: true },
  { name: 'Mock Kitchen Printer', driver: 'DryRun', port: 'USB002', status: 'Normal', default: false },
];

/* ---------------------------------------------------------------- storage */

function ensureHome() {
  fs.mkdirSync(HOME_DIR, { recursive: true });
  fs.mkdirSync(OUT_DIR, { recursive: true });
}

function readConfig() {
  try {
    return JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
  } catch {
    return {};
  }
}

function writeConfig(cfg) {
  ensureHome();
  const tmp = CONFIG_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(cfg, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, CONFIG_FILE);
}

function log(msg) {
  const line = `${new Date().toISOString()} ${msg}`;
  try {
    ensureHome();
    try {
      const st = fs.statSync(LOG_FILE);
      if (st.size > 1024 * 1024) {
        try { fs.rmSync(LOG_FILE + '.1', { force: true }); } catch { /* keep going */ }
        fs.renameSync(LOG_FILE, LOG_FILE + '.1');
      }
    } catch { /* no log yet */ }
    fs.appendFileSync(LOG_FILE, line + '\n');
  } catch {
    /* logging must never break printing */
  }
  if (process.stdout.isTTY || DRY_RUN) process.stdout.write(line + '\n');
}

/* ---------------------------------------------------------------- helpers */

function sha256(s) {
  return crypto.createHash('sha256').update(s, 'utf8').digest('hex');
}

function safeEqual(a, b) {
  const ab = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  if (ab.length !== bb.length) return false;
  return crypto.timingSafeEqual(ab, bb);
}

function json(res, status, body, origin) {
  const payload = JSON.stringify(body);
  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  };
  if (origin) applyCors(headers, origin);
  res.writeHead(status, headers);
  res.end(payload);
}

function applyCors(headers, origin) {
  headers['Access-Control-Allow-Origin'] = origin;
  headers['Access-Control-Allow-Credentials'] = 'false';
  headers['Vary'] = 'Origin';
}

function originAllowed(origin) {
  return !!origin && ALLOWED_ORIGINS.includes(origin);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) {
        reject(Object.assign(new Error('body too large'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(Object.assign(new Error('invalid JSON'), { status: 400 }));
      }
    });
    req.on('error', reject);
  });
}

function execFileP(file, args, timeoutMs) {
  return new Promise((resolve, reject) => {
    execFile(file, args, { timeout: timeoutMs || 30000, windowsHide: true, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) {
        const e = new Error(`${path.basename(file)} failed: ${String(stderr || err.message).slice(0, 400)}`);
        e.code = err.code;
        return reject(e);
      }
      resolve(String(stdout || ''));
    });
  });
}

/* --------------------------------------------------------------- printers */

// Which Windows account is this agent, and is it running as administrator? A copy
// started with "Run as administrator" cannot be stopped by the logged-in user and
// its autostart registration lands in the wrong place, so the app says so out loud.
function isElevated() {
  if (process.platform !== 'win32') return false;
  try {
    fs.accessSync('C:\\Windows\\System32\\drivers\\etc\\hosts', fs.constants.W_OK);
    return true;
  } catch { return false; }
}

function runningAsUser() {
  try { return os.userInfo().username; } catch { return process.env.USERNAME || ''; }
}

/* Get-Printer through PowerShell costs a few hundred milliseconds on a till, and
 * it ran on every single receipt. The printer set changes when someone installs a
 * printer, not between two bills, so keep the answer for two minutes and force a
 * fresh read only when a print asks for a printer the cache does not have. */
let printersCache = { at: 0, value: null };
const PRINTERS_TTL_MS = 120000;

async function listPrinters(opts) {
  const fresh = !!(opts && opts.fresh);
  if (!fresh && printersCache.value && Date.now() - printersCache.at < PRINTERS_TTL_MS) {
    return printersCache.value;
  }
  if (process.platform !== 'win32') {
    if (DRY_RUN) return MOCK_PRINTERS;
    throw Object.assign(new Error('printer listing is only implemented on Windows'), { status: 501 });
  }
  const ps = [
    '$ErrorActionPreference="Stop";',
    '$def = (Get-CimInstance Win32_Printer | Where-Object { $_.Default } | Select-Object -First 1).Name;',
    '$list = Get-Printer | Select-Object Name,DriverName,PortName,PrinterStatus;',
    // The port address lets a network receipt printer be kicked straight over TCP,
    // which does not depend on the Windows driver understanding ESC/POS.
    '$ports = Get-PrinterPort | Select-Object Name,PrinterHostAddress;',
    '[pscustomobject]@{ default = $def; printers = @($list); ports = @($ports) } | ConvertTo-Json -Compress -Depth 4',
  ].join(' ');
  const out = await execFileP('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], 20000);
  const parsed = JSON.parse(out || '{}');
  const raw = Array.isArray(parsed.printers) ? parsed.printers : parsed.printers ? [parsed.printers] : [];
  const ports = Array.isArray(parsed.ports) ? parsed.ports : parsed.ports ? [parsed.ports] : [];
  const hostFor = {};
  for (const p of ports) {
    const addr = String(p.PrinterHostAddress || '').trim();
    // Only a real IP/hostname. A USB or local port reports nothing here.
    if (addr && /^[A-Za-z0-9.\-:]+$/.test(addr)) hostFor[String(p.Name)] = addr;
  }
  const mapped = raw.map((p) => ({
    name: p.Name,
    driver: p.DriverName,
    port: p.PortName,
    host: hostFor[String(p.PortName)] || '',
    status: p.PrinterStatus,
    default: parsed.default ? p.Name === parsed.default : false,
  }));
  printersCache = { at: Date.now(), value: mapped };
  return mapped;
}

function browserCandidates() {
  const roots = [
    process.env['PROGRAMFILES(X86)'],
    process.env.PROGRAMFILES,
    process.env.LOCALAPPDATA,
  ].filter(Boolean);
  const rels = [
    ['Microsoft', 'Edge', 'Application', 'msedge.exe'],
    ['Google', 'Chrome', 'Application', 'chrome.exe'],
  ];
  const out = [];
  for (const rel of rels) {
    for (const root of roots) {
      const p = path.join(root, ...rel);
      if (fs.existsSync(p) && out.indexOf(p) === -1) { out.push(p); break; }
    }
  }
  return out;
}

function findBrowser() {
  const list = browserCandidates();
  return list.length ? list[0] : null;
}

function execFileCapture(file, args, timeoutMs) {
  return new Promise((resolve) => {
    execFile(file, args, { timeout: timeoutMs || 30000, windowsHide: true, maxBuffer: 8 * 1024 * 1024 }, (err, stdout, stderr) => {
      const code = err && typeof err.code === 'number' ? err.code : (err ? -1 : 0);
      resolve({
        code,
        killed: !!(err && err.killed),
        stdout: String(stdout || ''),
        stderr: String(stderr || (err && err.message) || ''),
      });
    });
  });
}

const sleepMs = (ms) => new Promise((r) => setTimeout(r, ms));

function appDir() {
  try {
    if (typeof __dirname === 'string' && __dirname) return __dirname;
  } catch {
    /* __dirname is not defined in a single-executable build */
  }
  return path.dirname(process.execPath);
}

function findSumatra() {
  const candidates = [
    path.join(appDir(), 'SumatraPDF.exe'),
    path.join(path.dirname(process.execPath), 'SumatraPDF.exe'),
    'C:\\Program Files\\SumatraPDF\\SumatraPDF.exe',
  ];
  return candidates.find((p) => fs.existsSync(p)) || null;
}

/* The render profile is shared between receipts, so only one browser may use it
 * at a time: a second Chromium started on a profile that is already in use hands
 * the request to the running instance and never writes the PDF, which is exactly
 * the "nothing came out" failure this agent exists to avoid. Prints queue here
 * instead, and a kitchen ticket waits for the receipt in front of it. */
let renderChain = Promise.resolve();
function withRenderLock(fn) {
  const run = renderChain.then(fn, fn);
  renderChain = run.then(() => {}, () => {});
  return run;
}

function renderPdf(html, title, outPath) {
  return withRenderLock(() => renderPdfNow(html, title, outPath));
}

async function renderPdfNow(html, title, outPath) {
  if (DRY_RUN) {
    const stamp = crypto.randomBytes(6).toString('hex');
    const pdfPath = outPath || path.join(OUT_DIR, `ticket-${stamp}.pdf`);
    fs.writeFileSync(pdfPath, `%PDF-1.4\n% dry-run stand-in for the rendered ticket "${title || 'ticket'}"\n% html bytes: ${html.length}\n`);
    return { pdfPath, title };
  }
  const renderStart = Date.now();
  const browsers = browserCandidates();
  if (!browsers.length) {
    log('render failed: no Chromium browser found (looked for msedge.exe and chrome.exe under Program Files and LocalAppData)');
    throw Object.assign(new Error('no Chromium browser found to render the ticket'), { status: 503 });
  }
  ensureHome();
  const stamp = crypto.randomBytes(6).toString('hex');
  const htmlPath = path.join(OUT_DIR, `ticket-${stamp}.html`);
  const pdfPath = outPath || path.join(OUT_DIR, `ticket-${stamp}.pdf`);
  fs.writeFileSync(htmlPath, html, 'utf8');
  const pageUrl = pathToFileURL(htmlPath).href;
  const problems = [];

  for (const browser of browsers) {
    /* One profile, kept warm between receipts. Creating and tearing down a
     * browser profile per ticket was most of the wait: the browser spends that
     * time initialising a fresh user-data directory before it renders anything.
     * It lives in our own writable folder, never in the system temp dir, because
     * a profile there can be locked or cleaned up mid-print. If a print fails we
     * wipe it and the next attempt starts from a clean one. */
    const profileDir = path.join(OUT_DIR, 'render-profile');
    try { fs.mkdirSync(profileDir, { recursive: true }); } catch { /* keep going */ }
    const base = [
      '--headless=new',
      '--disable-gpu',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-extensions',
      `--user-data-dir=${profileDir}`,
      '--no-pdf-header-footer',
      '--print-to-pdf-no-header',
      `--print-to-pdf=${pdfPath}`,
    ];
    const variants = [
      // The receipt is static HTML: it paints as soon as it parses. A four second
      // virtual-time budget made every ticket wait for content that never changes.
      { name: 'default', flags: base.concat(['--virtual-time-budget=1200', pageUrl]) },
      { name: 'slow', flags: base.concat(['--run-all-compositor-stages-before-draw', '--virtual-time-budget=4000', pageUrl]) },
    ];
    for (const variant of variants) {
      log(`render: browser=${browser} variant=${variant.name} profile=${profileDir} out=${pdfPath}`);
      const launchStart = Date.now();
      const res = await execFileCapture(browser, variant.flags, 45000);
      const launchMs = Date.now() - launchStart;
      const waitStart = Date.now();
      // The browser exits after writing the file, so this is a safety net; a
      // 200ms tick still added up to 200ms of pure waiting to every receipt.
      for (let i = 0; i < 240 && !fs.existsSync(pdfPath); i++) await sleepMs(25);
      const waitMs = Date.now() - waitStart;
      const size = fs.existsSync(pdfPath) ? fs.statSync(pdfPath).size : 0;
      log(`render result: browser=${path.basename(browser)} variant=${variant.name} exit=${res.code} killed=${res.killed} pdf=${size} bytes` +
        (res.stderr ? ` stderr=${res.stderr.replace(/\s+/g, ' ').slice(0, 300)}` : ''));
      if (size > 200) {
        try { fs.unlinkSync(htmlPath); } catch { /* keep going */ }
        return { pdfPath, title, launchMs, waitMs, renderMs: Date.now() - renderStart };
      }
      problems.push(`${path.basename(browser)}/${variant.name} exit=${res.code}${res.killed ? ' (timed out)' : ''} pdf=${size} bytes`);
      // A profile that just failed may be what failed; start the next try clean.
      try { fs.rmSync(profileDir, { recursive: true, force: true }); } catch { /* keep going */ }
      try { fs.mkdirSync(profileDir, { recursive: true }); } catch { /* keep going */ }
    }
  }

  // Keep the html so the next attempt can be diagnosed, and say so.
  log(`render failed: ${problems.join(' | ')} | html kept at ${htmlPath}`);
  throw Object.assign(new Error(`render failed (${problems.join(' | ')}), html kept at ${htmlPath}`), { status: 502 });
}

async function sendToPrinter(printerName, pdfPath) {
  if (DRY_RUN || process.platform !== 'win32') {
    const dest = path.join(OUT_DIR, `${printerName.replace(/[^A-Za-z0-9._-]+/g, '_')}-${Date.now()}.pdf`);
    fs.copyFileSync(pdfPath, dest);
    log(`dry-run print to "${printerName}" -> ${dest}`);
    return { dryRun: true, file: dest };
  }
  const sumatra = findSumatra();
  if (!sumatra) throw Object.assign(new Error('SumatraPDF.exe is missing next to the agent'), { status: 503 });
  await execFileP(sumatra, ['-print-to', printerName, '-silent', '-exit-when-done', '-print-settings', 'noscale', pdfPath], 60000);
  return { dryRun: false };
}

/* ------------------------------------------------------------- rate limit */

const printTimes = [];
function printAllowed() {
  const now = Date.now();
  while (printTimes.length && now - printTimes[0] > 60000) printTimes.shift();
  if (printTimes.length >= PRINT_RATE_PER_MIN) return false;
  printTimes.push(now);
  return true;
}

/* ---------------------------------------------------------------- pairing */

let pairing = { code: null, expiresAt: 0 };
const pairAttempts = [];
let pairAttemptsBlockedUntil = 0;

function newPairingCode() {
  pairing = {
    code: String(crypto.randomInt(0, 1000000)).padStart(6, '0'),
    expiresAt: Date.now() + PAIR_CODE_TTL_MS,
  };
  ensureHome();
  fs.writeFileSync(
    CODE_FILE,
    `Tashgheel Print Agent pairing code: ${pairing.code}\nExpires: ${new Date(pairing.expiresAt).toISOString()}\n`
  );
  log(`pairing code ${pairing.code} (expires ${new Date(pairing.expiresAt).toISOString()})`);
  return pairing.code;
}

function pairAllowed() {
  const now = Date.now();
  while (pairAttempts.length && now - pairAttempts[0] > 60000) pairAttempts.shift();
  if (now < pairAttemptsBlockedUntil) return false;
  if (pairAttempts.length >= 5) {
    pairAttemptsBlockedUntil = now + 60000;
    return false;
  }
  pairAttempts.push(now);
  return true;
}

/* ------------------------------------------------------------------ token */

function currentTokenHash() {
  const cfg = readConfig();
  return cfg.tokenHash || null;
}

function authorised(req) {
  const header = req.headers['authorization'] || '';
  const m = /^Bearer\s+(.+)$/i.exec(header);
  if (!m) return false;
  const hash = currentTokenHash();
  if (!hash) return false;
  return safeEqual(sha256(m[1].trim()), hash);
}

/* A page that is not ours gets a 403, and the log says which address asked and
 * for what, once a minute per origin: enough to diagnose a till whose app is
 * served from somewhere new, without letting a looping page fill the log. */
const refusedOrigins = new Map();
function noteRefusedOrigin(origin, route) {
  const key = String(origin || '(no origin)');
  const now = Date.now();
  const last = refusedOrigins.get(key) || 0;
  if (now - last < 60000) return;
  refusedOrigins.set(key, now);
  if (refusedOrigins.size > 50) refusedOrigins.clear();
  log(`refused origin ${key} for ${route}; this agent answers ${ALLOWED_ORIGINS.join(', ')}`);
}

/* ----------------------------------------------------------------- routes */

async function handle(req, res) {
  const origin = req.headers.origin;
  const url = new URL(req.url, `http://${HOST}:${PORT}`);
  const route = `${req.method} ${url.pathname}`;

  // Preflight (including Chrome's Private Network Access preflight).
  if (req.method === 'OPTIONS') {
    if (!originAllowed(origin)) return json(res, 403, { error: 'origin not allowed' }, null);
    const headers = {
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Authorization, Content-Type',
      'Access-Control-Max-Age': '600',
    };
    if (String(req.headers['access-control-request-private-network'] || '').toLowerCase() === 'true') {
      headers['Access-Control-Allow-Private-Network'] = 'true';
    }
    applyCors(headers, origin);
    res.writeHead(204, headers);
    return res.end();
  }
  /* Health is answered before the origin gate, on purpose. It carries no token,
   * no printer name and nothing a stranger could use, and it is the one call an
   * operator can make from a browser address bar to see whether the agent is
   * alive at all. Gating it made a running agent answer "origin not allowed",
   * which reads exactly like a broken agent. The CORS header is still only sent
   * to our own origins, so a foreign page learns nothing it can act on. */
  if (req.method === 'GET' && url.pathname === '/health') {
    return json(
      res,
      200,
      {
        status: 'ok',
        version: VERSION,
        features: ['drawer', 'drawer-tcp', 'save-pdf', 'auto-pair'],
        warm: warmState,
        paired: !!currentTokenHash(),
        user: runningAsUser(),
        elevated: isElevated(),
        platform: process.platform,
        dryRun: DRY_RUN,
        origins: ALLOWED_ORIGINS,
      },
      originAllowed(origin) ? origin : null
    );
  }

  // Every real call must come from the app's own origin.
  if (!originAllowed(origin)) {
    noteRefusedOrigin(origin, route);
    return json(res, 403, { error: 'origin not allowed' }, null);
  }

  // Lets the admin page ask the running agent for the code it is expecting,
  // so nobody has to read a file or retype six digits. Loopback only, and only
  // the app's own origins get an answer.
  if (req.method === 'GET' && url.pathname === '/pair-code') {
    /* Always hand out a live code, even when this agent already holds a token.
     * A pairing belongs to one browser on one site address. When that browser
     * loses its token (a new profile, cleared site data, the other Tashgheel
     * address, a reinstall) the old answer here said "already paired" and the
     * page refused to pair, so the till stayed dead until somebody deleted
     * config.json by hand. The origin allowlist above is what keeps this safe:
     * only the Tashgheel app can ask. */
    if (!pairing.code || Date.now() > pairing.expiresAt) newPairingCode();
    return json(res, 200, { code: pairing.code, expiresAt: new Date(pairing.expiresAt).toISOString() }, origin);
  }

  if (req.method === 'POST' && url.pathname === '/pair') {
    const ctype = String(req.headers['content-type'] || '');
    if (!ctype.includes('application/json')) return json(res, 415, { error: 'application/json required' }, origin);
    if (!pairAllowed()) return json(res, 429, { error: 'too many pairing attempts, wait a minute' }, origin);
    const body = await readBody(req);
    if (!pairing.code || Date.now() > pairing.expiresAt) {
      return json(res, 409, { error: 'pairing code expired, look at the agent tray window' }, origin);
    }
    if (!body || typeof body.code !== 'string' || !safeEqual(body.code.trim(), pairing.code)) {
      const mask = (v) => {
        const str = String(v == null ? '' : v).trim();
        if (!str) return '(empty)';
        const ascii = str.replace(/[^0-9]/g, '');
        return `${str.slice(0, 2)}**** len=${str.length} digits=${ascii.length} ascii=${/^[0-9]+$/.test(str)}`;
      };
      log(`pairing attempt rejected: received ${mask(body && body.code)} expected ${mask(pairing.code)}`);
      return json(res, 401, { error: 'wrong pairing code' }, origin);
    }
    const token = crypto.randomBytes(32).toString('base64url');
    const cfg = readConfig();
    cfg.tokenHash = sha256(token);
    cfg.tokenCreatedAt = new Date().toISOString();
    cfg.label = typeof body.label === 'string' ? body.label.slice(0, 120) : null;
    writeConfig(cfg);
    pairing = { code: null, expiresAt: 0 };
    try { fs.unlinkSync(CODE_FILE); } catch { /* fine */ }
    log(`paired with ${cfg.label || 'unnamed computer'}`);
    return json(res, 200, { token, label: cfg.label }, origin);
  }

  /* Repair a pairing this browser lost, without a code for the user to type.
   * The gate is the Origin header, which the browser sets and page script cannot
   * forge, and it must match one of our own hosts exactly: the same allowlist
   * check that every other route already passes. A machine that has never been
   * paired still needs the six-digit code, so a stolen laptop or a fresh install
   * cannot be paired by a page alone. */
  if (req.method === 'POST' && url.pathname === '/auto-pair') {
    const ctype = String(req.headers['content-type'] || '');
    if (!ctype.includes('application/json')) return json(res, 415, { error: 'application/json required' }, origin);
    if (!pairAllowed()) return json(res, 429, { error: 'too many pairing attempts, wait a minute' }, origin);
    const cfgAuto = readConfig();
    if (!cfgAuto.tokenHash) {
      return json(res, 409, { error: 'this computer was never paired, use the pairing code' }, origin);
    }
    const token = crypto.randomBytes(32).toString('base64url');
    cfgAuto.tokenHash = sha256(token);
    cfgAuto.tokenCreatedAt = new Date().toISOString();
    cfgAuto.label = 'auto-pair ' + origin;
    writeConfig(cfgAuto);
    log(`auto-pair from ${origin} at ${new Date().toISOString()} (the previous token was retired)`);
    return json(res, 200, { token, auto: true, origin }, origin);
  }

  // Everything below needs the paired token.
  if (!authorised(req)) {
    return json(res, 401, { error: 'not paired, or the token is wrong', code: 'not-paired' }, origin);
  }

  if (req.method === 'GET' && url.pathname === '/printers') {
    const printers = await listPrinters();
    return json(res, 200, { printers }, origin);
  }

  /* Save a document as a PDF the user keeps. Same renderer as a print, but the
     file is written where he can find it and nothing is sent to a printer. */
  if (req.method === 'POST' && url.pathname === '/save-pdf') {
    const ctype = String(req.headers['content-type'] || '');
    if (!ctype.includes('application/json')) return json(res, 415, { error: 'application/json required' }, origin);
    if (!printAllowed()) return json(res, 429, { error: 'too fast', code: 'busy' }, origin);
    const body = await readBody(req);
    const html = body && typeof body.html === 'string' ? body.html : '';
    if (!html) return json(res, 400, { error: 'html is required' }, origin);
    const title = body && typeof body.title === 'string' ? body.title.trim() : '';
    // Keep the manager's own words, including Arabic: Windows file names take
    // them fine, and "تقرير الموردين-2026-12-09-1720.pdf" is readable in the
    // folder where the app told him to look. Only strip what Windows rejects.
    const safeTitle = (title || 'report')
      .replace(/[\\/:*?"<>|\r\n\t]+/g, ' ')
      .replace(/\s+/g, ' ')
      .replace(/[. ]+$/, '')
      .trim()
      .slice(0, 60) || 'report';
    const d = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const stamp = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
    const outPath = path.join(REPORTS_DIR, `${safeTitle}-${stamp}.pdf`);
    try { fs.mkdirSync(REPORTS_DIR, { recursive: true }); } catch (err) {
      log(`save-pdf: cannot create ${REPORTS_DIR}: ${err.message}`);
      return json(res, 500, { error: `cannot create the reports folder: ${err.message}`, code: 'save-failed' }, origin);
    }
    try {
      await renderPdf(html, title || 'report', outPath);
    } catch (err) {
      log(`save-pdf failed for "${title || 'report'}": ${err.message}`);
      return json(res, 502, { error: err.message, code: 'render-failed' }, origin);
    }
    log(`report saved: ${outPath}`);
    return json(res, 200, { saved: true, path: outPath, folder: REPORTS_DIR }, origin);
  }

  if (req.method === 'POST' && url.pathname === '/print') {
    const ctype = String(req.headers['content-type'] || '');
    if (!ctype.includes('application/json')) return json(res, 415, { error: 'application/json required' }, origin);
    if (!printAllowed()) return json(res, 429, { error: 'printing too fast', code: 'busy' }, origin);
    const body = await readBody(req);
    const printerName = body && typeof body.printer === 'string' ? body.printer.trim() : '';
    const html = body && typeof body.html === 'string' ? body.html : '';
    const wantsEscpos = body && body.transport === 'escpos';
    const escposHost = wantsEscpos && typeof body.host === 'string' ? body.host.trim() : '';
    if (!printerName && !escposHost) return json(res, 400, { error: 'printer is required' }, origin);
    if (!html && !wantsEscpos) return json(res, 400, { error: 'html is required' }, origin);
    if (wantsEscpos) {
      const lines = Array.isArray(body.lines) ? body.lines : null;
      if (!lines) return json(res, 400, { error: 'lines are required for the escpos transport' }, origin);
      const rawBuf = escposDoc({ lines, codePage: body.codePage, cut: body.cut !== false, drawer: body.drawer === true, drawerPin: body.drawerPin });
      if (escposHost) {
        const rawTcp = await escposTcp(escposHost, Number(body.port) || 9100, rawBuf);
        log(`raw escpos sent to ${escposHost} (${rawBuf.length} bytes)`);
        return json(res, 200, Object.assign({ printed: true }, rawTcp), origin);
      }
      const escPrinters = await listPrinters();
      const escMatch = escPrinters.find((p) => p.name.toLowerCase() === printerName.toLowerCase());
      if (!escMatch) return json(res, 404, { error: `printer not found on this computer: ${printerName}`, code: 'printer-not-found', printer: printerName }, origin);
      const rawLocal = await escposWindowsRaw(escMatch.name, rawBuf);
      log(`raw escpos sent to "${escMatch.name}" (${rawBuf.length} bytes)`);
      return json(res, 200, Object.assign({ printed: true, printer: escMatch.name }, rawLocal), origin);
    }

    skipWarmForRealWork();
    const tReq = Date.now();
    const printersStart = Date.now();
    let printers = await listPrinters();
    let listMs = Date.now() - printersStart;
    let match = printers.find((p) => p.name.toLowerCase() === printerName.toLowerCase());
    if (!match) {
      const reStart = Date.now();
      printers = await listPrinters({ fresh: true });
      listMs += Date.now() - reStart;
      match = printers.find((p) => p.name.toLowerCase() === printerName.toLowerCase());
    }
    if (!match) return json(res, 404, { error: `printer not found on this computer: ${printerName}`, code: 'printer-not-found', printer: printerName, printers: printers.map((p) => p.name) }, origin);
    const started = Date.now();
    let pdfPath = null;
    let renderInfo = {};
    try {
      ({ pdfPath, ...renderInfo } = await renderPdf(html, body.title));
    } catch (err) {
      log(`render failed for "${body.title || 'ticket'}": ${err.message}`);
      return json(res, 502, { error: err.message, code: 'render-failed' }, origin);
    }
    let result;
    const spoolStart = Date.now();
    try {
      result = await sendToPrinter(match.name, pdfPath);
    } catch (err) {
      log(`print failed on "${match.name}": ${err.message}`);
      try { fs.unlinkSync(pdfPath); } catch { /* keep going */ }
      return json(res, 502, { error: err.message, code: 'print-failed', printer: match.name }, origin);
    }
    try { fs.unlinkSync(pdfPath); } catch { /* keep going */ }
    let drawer = null;
    if (body.drawer === true) {
      const pin = body.drawerPin === 5 ? 5 : 2;
      try {
        // SumatraPDF hands the receipt to the spooler and returns; the RAW pulse
        // must not race the receipt stream, so wait until the queue is empty.
        const waited = await waitForQueueIdle(match.name, 20000);
        if (waited) log(`drawer pulse waited ${waited}ms for the receipt to leave the queue`);
        const askedHost = typeof body.drawerHost === 'string' ? body.drawerHost.trim() : '';
        drawer = await pulseDrawer({
          printer: match.name,
          host: askedHost || match.host || '',
          port: body.drawerPort,
          pin: pin,
        });
      } catch (err) {
        drawer = { ok: false, error: err.message };
        log(`drawer pulse failed on "${match.name}": ${err.message}`);
      }
    }
    const timings = {
      list: listMs,
      render: renderInfo.renderMs || 0,
      renderLaunch: renderInfo.launchMs || 0,
      renderWait: renderInfo.waitMs || 0,
      spooler: Date.now() - spoolStart,
      before: started - tReq,
      agent: Date.now() - tReq,
    };
    log(`printed "${body.title || 'ticket'}" to "${match.name}" in ${Date.now() - started}ms` +
      ` [list ${timings.list}ms, render ${timings.render}ms (launch ${timings.renderLaunch}, wait ${timings.renderWait}), spooler ${timings.spooler}ms, before ${timings.before}ms, agent ${timings.agent}ms]`);
    return json(res, 200, { printed: true, printer: match.name, ms: Date.now() - started, timings, ...result, drawer }, origin);
  }

  if (req.method === 'POST' && url.pathname === '/drawer') {
    const ctype = String(req.headers['content-type'] || '');
    if (!ctype.includes('application/json')) return json(res, 415, { error: 'application/json required' }, origin);
    const body = await readBody(req);
    const drawerPrinter = body && typeof body.printer === 'string' ? body.printer.trim() : '';
    let drawerHost = body && typeof body.host === 'string' ? body.host.trim() : '';
    if (!drawerPrinter && !drawerHost) return json(res, 400, { error: 'printer is required' }, origin);
    if (drawerPrinter) {
      const drawerPrinters = await listPrinters();
      const drawerMatch = drawerPrinters.find((p) => p.name.toLowerCase() === drawerPrinter.toLowerCase());
      if (!drawerMatch) return json(res, 404, { error: `printer not found on this computer: ${drawerPrinter}`, printers: drawerPrinters.map((p) => p.name) }, origin);
      if (!drawerHost) drawerHost = drawerMatch.host || '';
    }
    try {
      const opened = await pulseDrawer({ printer: drawerPrinter, host: drawerHost, port: body && body.port, pin: body && body.pin });
      return json(res, 200, opened, origin);
    } catch (err) {
      log(`drawer pulse failed on "${drawerPrinter || drawerHost}": ${err.message}`);
      return json(res, 502, { ok: false, error: err.message, printer: drawerPrinter, host: drawerHost }, origin);
    }
  }

  if (req.method === 'POST' && url.pathname === '/render-pdf') {
    const ctype = String(req.headers['content-type'] || '');
    if (!ctype.includes('application/json')) return json(res, 415, { error: 'application/json required' }, origin);
    const body = await readBody(req);
    const html = body && typeof body.html === 'string' ? body.html : '';
    if (!html) return json(res, 400, { error: 'html is required' }, origin);
    const rawName = body && typeof body.file === 'string' ? body.file.replace(/[^A-Za-z0-9._-]/g, '_') : '';
    const outPath = rawName ? path.join(OUT_DIR, rawName) : undefined;
    const rendered = await renderPdf(html, body.title, outPath);
    const bytes = fs.existsSync(rendered.pdfPath) ? fs.statSync(rendered.pdfPath).size : 0;
    log(`rendered PDF ${rendered.pdfPath} (${bytes} bytes)`);
    return json(res, 200, { file: rendered.pdfPath, bytes: bytes }, origin);
  }

  if (req.method === 'POST' && url.pathname === '/test-print') {
    const body = await readBody(req);
    const printerName = body && typeof body.printer === 'string' ? body.printer.trim() : '';
    if (!printerName) return json(res, 400, { error: 'printer is required' }, origin);
    const printers = await listPrinters();
    const match = printers.find((p) => p.name.toLowerCase() === printerName.toLowerCase());
    if (!match) return json(res, 404, { error: `printer not found on this computer: ${printerName}` }, origin);
    const html = testPageHtml(match.name);
    const { pdfPath } = await renderPdf(html, 'test page');
    const result = await sendToPrinter(match.name, pdfPath);
    try { fs.unlinkSync(pdfPath); } catch { /* keep going */ }
    log(`test page sent to "${match.name}"`);
    return json(res, 200, { printed: true, printer: match.name, ...result }, origin);
  }

  return json(res, 404, { error: `no route for ${route}` }, origin);
}

function testPageHtml(printerName) {
  const when = new Date().toISOString();
  return `<!doctype html><html><head><meta charset="utf-8"><style>
  @page { size: 80mm auto; margin: 0 }
  body { width: 72mm; margin: 0 auto; font-family: "Segoe UI", Arial, sans-serif; font-size: 12px; }
  h1 { font-size: 15px; margin: 6px 0; text-align: center }
  p { margin: 4px 0 }
  .line { border-top: 1px dashed #000; margin: 8px 0 }
  </style></head><body>
  <h1>Tashgheel print agent</h1>
  <p>Test page printed from the local agent.</p>
  <div class="line"></div>
  <p>Printer: ${printerName.replace(/[<>&]/g, '')}</p>
  <p>Version: ${VERSION}</p>
  <p>When: ${when}</p>
  <div class="line"></div>
  <p>If you can read this, the agent can print silently to this printer.</p>
  </body></html>`;
}

/* ------------------------------------------------------------------- main */

function sweepOldFiles() {
  try {
    if (!fs.existsSync(OUT_DIR)) return;
    const now = Date.now();
    const entries = fs.readdirSync(OUT_DIR).map((name) => {
      const full = path.join(OUT_DIR, name);
      let st = null;
      try { st = fs.statSync(full); } catch { /* vanished */ }
      return { name, full, mtime: st ? st.mtimeMs : 0, dir: st ? st.isDirectory() : false };
    }).sort((a, b) => b.mtime - a.mtime);

    const pdfs = entries.filter((e) => /^ticket-.*\.pdf$/i.test(e.name) && !e.dir);
    pdfs.slice(3).forEach((e) => { try { fs.unlinkSync(e.full); } catch { /* keep going */ } });

    entries.forEach((e) => {
      if (now - e.mtime < 3600000) return;
      if (e.dir && (e.name.startsWith('profile-') || e.name.startsWith('tashgheel-'))) {
        try { fs.rmSync(e.full, { recursive: true, force: true }); } catch { /* keep going */ }
      } else if (!e.dir && /\.(html|tmp)$/i.test(e.name)) {
        try { fs.unlinkSync(e.full); } catch { /* keep going */ }
      }
    });
  } catch { /* housekeeping must never break printing */ }
}

/* ------------------------------------------------- one-file installer mode */

/* Tashgheel-Print-Setup.exe is this same program with the package appended to
 * the end of the file: a small table of names and offsets, then the bytes of
 * every support file. Started from anywhere that is not the install folder, it
 * installs itself and starts the tray; started from the install folder it is the
 * agent. One file to download, no zip, no separate .bat to find. */
const BUNDLE_MAGIC = 'TSGSETUP';

function readBundle(exePath) {
  let fd;
  try {
    fd = fs.openSync(exePath, 'r');
    const size = fs.fstatSync(fd).size;
    if (size < 32) return null;
    const footer = Buffer.alloc(16);
    fs.readSync(fd, footer, 0, 16, size - 16);
    if (footer.slice(8, 16).toString('latin1') !== BUNDLE_MAGIC) return null;
    const length = Number(footer.readBigUInt64LE(0));
    if (!length || length > size - 16) return null;
    const bundle = Buffer.alloc(length);
    fs.readSync(fd, bundle, 0, length, size - 16 - length);
    const head = bundle.slice(0, 4).readUInt32LE(0);
    const table = JSON.parse(bundle.slice(4, 4 + head).toString('utf8'));
    return { table, body: bundle.slice(4 + head) };
  } catch {
    return null;
  } finally {
    if (fd !== undefined) { try { fs.closeSync(fd); } catch { /* gone */ } }
  }
}

function installDirPath() {
  return path.join(HOME_DIR, 'app');
}

function isInstalledLocation() {
  try {
    const here = path.resolve(process.execPath).toLowerCase();
    const want = path.resolve(path.join(installDirPath(), 'TashgheelPrintAgent.exe')).toLowerCase();
    return here === want;
  } catch {
    return false;
  }
}

function runPowerShell(script, timeoutMs) {
  return new Promise((resolve) => {
    const psPath = path.join(HOME_DIR, 'install-step.ps1');
    try { fs.writeFileSync(psPath, '\ufeff' + script, 'utf8'); } catch { return resolve({ ok: false, out: 'cannot write script' }); }
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', psPath], { timeout: timeoutMs || 60000, windowsHide: true }, (err, stdout, stderr) => {
      resolve({ ok: !err, out: String(stdout || '') + String(stderr || '') });
    });
  });
}

async function stopRunningCopies() {
  await new Promise((resolve) => {
    execFile('taskkill.exe', ['/F', '/IM', 'TashgheelPrintAgent.exe'], { windowsHide: true }, () => resolve());
  });
  await runPowerShell(
    [
      "$me = $PID",
      "Get-CimInstance Win32_Process -ErrorAction SilentlyContinue |",
      "  Where-Object { $_.CommandLine -and ($_.CommandLine -like '*TashgheelPrintTray.ps1*') } |",
      "  ForEach-Object { try { Stop-Process -Id $_.ProcessId -Force -ErrorAction Stop } catch { } }",
    ].join('\r\n'),
    30000
  );
  await new Promise((r) => setTimeout(r, 1500));
}

async function installSelf() {
  ensureHome();
  const dir = installDirPath();
  const bundle = readBundle(process.execPath);
  if (!bundle) {
    showNotice('ملف التثبيت ناقص', 'الملف اللي اتفتح مش ملف تثبيت كامل. نزّله تاني من Admin > Printing.');
    return 2;
  }
  log(`installer: installing into ${dir} (${bundle.table.files.length} support files)`);
  try {
    await stopRunningCopies();
    fs.mkdirSync(dir, { recursive: true });
    const selfTarget = path.join(dir, 'TashgheelPrintAgent.exe');
    if (path.resolve(selfTarget).toLowerCase() !== path.resolve(process.execPath).toLowerCase()) {
      fs.copyFileSync(process.execPath, selfTarget);
    }
    for (const entry of bundle.table.files) {
      const bytes = bundle.body.slice(entry.offset, entry.offset + entry.size);
      fs.writeFileSync(path.join(dir, entry.name), bytes);
    }
  } catch (err) {
    log(`installer: could not copy the files: ${err.message}`);
    showNotice('التثبيت مكملش', `مقدرتش أنسخ الملفات: ${err.message}\n\nالملفات في: ${dir}`);
    return 1;
  }

  const trayVbs = path.join(dir, 'launch-tray.vbs');
  const wscript = path.join(process.env.WINDIR || 'C:\\Windows', 'System32', 'wscript.exe');
  const runValue = `"${wscript}" "${trayVbs}"`;

  const reg = await new Promise((resolve) => {
    execFile(
      'reg.exe',
      ['add', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run', '/v', 'TashgheelPrintAgent', '/t', 'REG_SZ', '/d', runValue, '/f'],
      { windowsHide: true },
      (err) => resolve(!err)
    );
  });

  const shortcut = await runPowerShell(
    [
      "$startup = [Environment]::GetFolderPath('Startup')",
      "$lnk = Join-Path $startup 'Tashgheel Print Agent.lnk'",
      "$sh = New-Object -ComObject WScript.Shell",
      "$sc = $sh.CreateShortcut($lnk)",
      `$sc.TargetPath = '${wscript.replace(/'/g, "''")}'`,
      `$sc.Arguments = '"${trayVbs.replace(/'/g, "''")}"'`,
      `$sc.WorkingDirectory = '${dir.replace(/'/g, "''")}'`,
      "$sc.Description = 'Tashgheel Print Agent'",
      "$sc.Save()",
      "if (Test-Path -LiteralPath $lnk) { 'shortcut ok' } else { 'shortcut missing' }",
    ].join('\r\n'),
    60000
  );

  const startTray = () => {
    try {
      /* No hand-written quotes: Node quotes the argument itself, and a
       * pre-quoted path reaches wscript as a name that does not exist, which
       * fails with no message at all. */
      const child = spawn(wscript, [trayVbs], { detached: true, stdio: 'ignore', windowsHide: true, cwd: dir });
      child.on('error', (err) => log(`installer: tray spawn error: ${err.message}`));
      child.unref();
      return true;
    } catch (err) {
      log(`installer: could not start the tray: ${err.message}`);
      return false;
    }
  };
  const waitHealth = async (seconds) => {
    for (let i = 0; i < seconds; i++) {
      const h = await probeRunningCopy(PORT, 1500);
      if (h) return h;
      await new Promise((r) => setTimeout(r, 1000));
    }
    return null;
  };

  startTray();
  let health = await waitHealth(25);
  if (!health) {
    /* The tray can lose the race with a copy that is still shutting down, which
     * is what the installer script learned the hard way. One more try, then the
     * agent on its own without the tray, so printing works even if the icon does
     * not appear. */
    log('installer: no answer yet, starting the tray once more');
    await new Promise((r) => setTimeout(r, 3000));
    startTray();
    health = await waitHealth(25);
  }
  if (!health) {
    log('installer: still nothing, starting the agent without the tray');
    try {
      const agentExe = path.join(dir, 'TashgheelPrintAgent.exe');
      const child = spawn(agentExe, [], { detached: true, stdio: 'ignore', windowsHide: true, cwd: dir });
      child.on('error', (err) => log(`installer: agent spawn error: ${err.message}`));
      child.unref();
    } catch (err) {
      log(`installer: could not start the agent: ${err.message}`);
    }
    health = await waitHealth(20);
  }

  const autostartOk = reg || String(shortcut.out).includes('shortcut ok');
  if (!health) {
    log(`installer: the agent did not answer after install (reg ${reg}, shortcut ${String(shortcut.out).trim()})`);
    showNotice(
      'التثبيت خلص بس البرنامج مش شغال',
      `الملفات اتثبتت في:\n${dir}\n\nبس البرنامج مش بيرد على المنفذ ${PORT}.\n\nاقفل الرسالة دي وشغّل Tashgheel-Print-Setup.exe تاني، ولو كرر ابعت السجلات من:\n${HOME_DIR}`
    );
    return 1;
  }

  log(`installer: done, agent ${health.version} answering, autostart ${autostartOk ? 'ok' : 'not registered'}`);
  showNotice(
    'تم تثبيت برنامج الطباعة',
    `الإصدار ${health.version} شغال دلوقتي وهيفتح لوحده مع ويندوز.\n\nهتلاقي أيقونته جنب الساعة.\n\n` +
      (health.paired
        ? 'الكمبيوتر مربوط بالبرنامج بالفعل، فمفيش حاجة تعملها.'
        : 'افتح Admin > Printing واضغط "اربط الكمبيوتر ده تاني" مرة واحدة.')
  );
  return 0;
}

/* ------------------------------------------------------- visible messages */

/* A double-click that flashes and disappears tells the user nothing, and that is
 * how two nights of printing were lost. Anything that stops the agent at startup,
 * or a second launch that finds the port taken, says so in a window, in Arabic,
 * with the one thing to do about it. */
function psQuote(value) {
  return "'" + String(value == null ? '' : value).replace(/'/g, "''") + "'";
}

function dialogsAllowed() {
  if (process.platform !== 'win32') return false;
  if (DRY_RUN) return false;
  if (process.env.TASHGHEEL_PRINT_NO_DIALOG === '1') return false;
  return true;
}

function showNotice(title, body) {
  log(`notice: ${title} | ${String(body).replace(/\s+/g, ' ')}`);
  if (!dialogsAllowed()) {
    console.log(`${title}: ${body}`);
    return;
  }
  try {
    ensureHome();
    const psPath = path.join(HOME_DIR, 'notice.ps1');
    const script = [
      'Add-Type -AssemblyName System.Windows.Forms',
      `$t = ${psQuote(title)}`,
      `$b = ${psQuote(body)}`,
      '[void][System.Windows.Forms.MessageBox]::Show($b, $t, [System.Windows.Forms.MessageBoxButtons]::OK, [System.Windows.Forms.MessageBoxIcon]::Warning)',
    ].join('\r\n');
    /* A BOM, or Windows PowerShell reads the Arabic as ANSI garbage. */
    fs.writeFileSync(psPath, '\ufeff' + script, 'utf8');
    const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', psPath], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    });
    child.unref();
  } catch (err) {
    log(`could not show a message window: ${err.message}`);
  }
}

/* Is one of ours already on the port? Our own agent answers /health with a
 * version; anything else on that port does not. */
function probeRunningCopy(port, timeoutMs) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (value) => {
      if (done) return;
      done = true;
      resolve(value);
    };
    let req;
    try {
      req = http.request(
        {
          host: HOST,
          port: port || PORT,
          method: 'GET',
          path: '/health',
          headers: { Origin: ALLOWED_ORIGINS[0] || 'https://fb.itqansolutions.org' },
          timeout: timeoutMs || 1500,
        },
        (res) => {
          const chunks = [];
          res.on('data', (c) => chunks.push(c));
          res.on('end', () => {
            let body = null;
            try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { body = null; }
            if (res.statusCode === 200 && body && body.status === 'ok' && typeof body.version === 'string') finish(body);
            else finish(null);
          });
        }
      );
    } catch {
      return finish(null);
    }
    req.on('timeout', () => { try { req.destroy(); } catch { /* gone */ } finish(null); });
    req.on('error', () => finish(null));
    req.end();
  });
}

/* What the renderer warm-up last did, so /health can answer whether the browser
 * is already open. Kept at module scope because /health is served from handle(). */
let warmState = { status: 'pending', ms: 0, error: '', attempts: 0 };

/* A receipt that arrives while the warm-up is still queued must not wait behind a
 * page nobody asked for. The warm-up yields, and the receipt renders instead. */
let warmTimer = null;
let warmStarted = false;
function skipWarmForRealWork() {
  if (warmTimer && !warmStarted) {
    clearTimeout(warmTimer);
    warmTimer = null;
    log('renderer warm-up skipped: a real print arrived first');
  }
}

async function start() {
  ensureHome();
  writeConfig(readConfig());

  /* One copy per PC. A second launch used to die at the bind with nothing on
   * screen, which looks exactly like a broken program. Ask the port who holds it
   * before binding. */
  const already = await probeRunningCopy(PORT, 1500);
  if (already) {
    showNotice(
      'برنامج الطباعة شغال بالفعل',
      `النسخة ${already.version} شغالة على الكمبيوتر ده على المنفذ ${PORT}.` +
        (already.paired
          ? '\n\nوالكمبيوتر مربوط بيها، فمفيش حاجة تعملها.'
          : '\n\nوالكمبيوتر لسه مش مربوط بيها. اربطه من Admin > Printing.') +
        '\n\nلو مش لاقي أيقونتها جنب الساعة، اقفلها من Task Manager وشغّل INSTALL.bat مرة واحدة.'
    );
    return null;
  }

  const server = http.createServer((req, res) => {
    handle(req, res).catch((err) => {
      const status = err && err.status ? err.status : 500;
      log(`error ${req.method} ${req.url}: ${err.message}`);
      try {
        json(res, status, { error: err.message }, originAllowed(req.headers.origin) ? req.headers.origin : null);
      } catch {
        /* response already gone */
      }
    });
  });
  server.on('error', (err) => {
    log(`cannot listen on ${HOST}:${PORT}: ${err.message}`);
    if (err && err.code === 'EADDRINUSE') {
      showNotice(
        'منفذ الطباعة مشغول',
        `المنفذ ${PORT} واخده برنامج تاني، فبرنامج الطباعة مش قادر يشتغل.` +
          '\n\nاقفل البرنامج اللي واخد المنفذ، أو أعد تشغيل الكمبيوتر، وبعدين شغّل INSTALL.bat مرة واحدة.'
      );
    } else {
      showNotice(
        'برنامج الطباعة مش قادر يبدأ',
        `حصل خطأ: ${err.message}\n\nالسجلات في: ${HOME_DIR}`
      );
    }
    process.exit(1);
  });
  server.listen(PORT, HOST, () => {
    // Only the copy that owns the port issues a code, so the code file can
    // never belong to a second copy that failed to bind and died.
    sweepOldFiles();
    const code = newPairingCode();
    log(`Tashgheel print agent ${VERSION} listening on http://${HOST}:${PORT} (dryRun=${DRY_RUN})`);
    log(`allowed origins: ${ALLOWED_ORIGINS.join(', ')}`);
    log(`pairing code: ${code}`);
    log(`renderer warm-up: the listener is up, starting the warm-up`);
    warmRenderer();
  });

  /* The very first receipt after a reboot paid the browser's cold start, about
   * six seconds on a runner, because nothing had opened the render profile yet.
   * Render one throwaway page in the background as soon as the agent is up, so the
   * first real receipt finds the browser already initialised. It warms even before
   * the machine is paired: pairing happens seconds later, and the receipt after it
   * is exactly the one that used to wait for the browser. */
  let warmTries = 0;
  function warmRenderer() {
    log(`renderer warm-up: called (dryRun=${DRY_RUN})`);
    if (DRY_RUN) return;
    const attempt = () => {
      if (warmTries >= 3) return;
      warmTries++;
      const warmPath = path.join(OUT_DIR, 'warm-up.pdf');
      let warmJob;
      try {
        ensureHome();
        warmJob = withRenderLock(() => renderPdfNow('<html><body style="font-family:Arial">warm-up</body></html>', 'warm-up', warmPath));
      } catch (err) {
        log(`renderer warm-up failed (attempt ${warmTries}): ${err.message}`);
        setTimeout(attempt, 15000);
        return;
      }
      warmJob.then((r) => {
        try { fs.unlinkSync(r.pdfPath); } catch { /* keep going */ }
        warmState = { status: 'ok', ms: r.renderMs || 0, error: '', attempts: warmTries };
        log(`renderer warmed in ${r.renderMs || 0}ms (attempt ${warmTries})`);
      }).catch((err) => {
        warmState = { status: 'failed', ms: 0, error: err.message, attempts: warmTries };
        log(`renderer warm-up failed (attempt ${warmTries}): ${err.message}`);
        setTimeout(attempt, 15000);
      });
    };
    warmTimer = setTimeout(() => { warmStarted = true; attempt(); }, 2000);
  }

  /* Self-healing: if the listener stops answering while the process is still
   * alive, rebuild it rather than sit there looking healthy while the till
   * cannot print. Three misses in a row, one a minute. */
  let misses = 0;
  const watchdog = setInterval(async () => {
    const live = await probeRunningCopy(PORT, 2500);
    misses = live ? 0 : misses + 1;
    if (misses < 3) return;
    misses = 0;
    log('watchdog: the agent stopped answering on its own port, restarting the listener');
    try { server.close(); } catch { /* already closed */ }
    try {
      server.listen(PORT, HOST, () => log(`listening again on http://${HOST}:${PORT}`));
    } catch (err) {
      log(`watchdog could not restart the listener: ${err.message}`);
    }
  }, 60000);
  watchdog.unref();

  const shutdown = () => {
    log('shutting down');
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 2000);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
  return server;
}

/* ------------------------------------------------- ESC/POS raw printing */

const ESC = 0x1b;
const GS = 0x1d;

function escposDoc(doc) {
  const d = doc || {};
  const parts = [];
  const push = (...bytes) => parts.push(Buffer.from(bytes));
  const text = (s) => parts.push(Buffer.from(String(s), 'latin1'));
  push(ESC, 0x40); // initialise
  if (d.codePage) push(ESC, 0x74, d.codePage & 0xff);
  for (const line of d.lines || []) {
    const align = line.align === 'center' ? 1 : line.align === 'right' ? 2 : 0;
    push(ESC, 0x61, align);
    push(ESC, 0x45, line.bold ? 1 : 0);
    const size = line.size === 2 ? 0x11 : line.size === 1.5 ? 0x01 : 0x00;
    push(GS, 0x21, size);
    text(line.text == null ? '' : line.text);
    push(0x0a);
  }
  push(ESC, 0x61, 0);
  push(ESC, 0x45, 0);
  push(GS, 0x21, 0x00);
  push(0x0a, 0x0a, 0x0a);
  if (d.drawer) push(ESC, 0x70, d.drawerPin === 5 ? 0x01 : 0x00, 0x19, 0xfa);
  if (d.cut !== false) push(GS, 0x56, 0x42, 0x00);
  return Buffer.concat(parts);
}

function escposTcp(host, port, buf, timeoutMs) {
  const p = port || 9100;
  if (DRY_RUN) {
    const dest = path.join(OUT_DIR, 'raw-tcp-' + Date.now() + '.bin');
    fs.writeFileSync(dest, buf);
    log(`dry-run drawer tcp pulse to ${host}:${p} (${buf.length} bytes) -> ${dest}`);
    return Promise.resolve({ transport: 'escpos-tcp', host: host, port: p, bytes: buf.length, dryRun: true, file: dest });
  }
  return new Promise((resolve, reject) => {
    const sock = net.connect({ host: host, port: p });
    let settled = false;
    const done = (err) => {
      if (settled) return;
      settled = true;
      try { sock.destroy(); } catch { /* ignore */ }
      if (err) reject(err);
      else resolve({ transport: 'escpos-tcp', host: host, port: p, bytes: buf.length });
    };
    sock.setTimeout(timeoutMs || 8000, () => done(new Error('printer did not answer on ' + host + ':' + p)));
    sock.on('error', (e) => done(new Error('cannot reach the printer on ' + host + ':' + p + ' (' + (e.code || e.message) + ')')));
    sock.on('connect', () => sock.write(buf, () => sock.end(() => done(null))));
  });
}
const RAWPRINT_PS = [
  'param([Parameter(Mandatory=$true)][string]$Printer, [Parameter(Mandatory=$true)][string]$Path)',
  '$ErrorActionPreference = "Stop"',
  '$code = @"',
  'using System;',
  'using System.IO;',
  'using System.Runtime.InteropServices;',
  'public class RawPrinter {',
  '  [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)] public class DOCINFOA {',
  '    [MarshalAs(UnmanagedType.LPWStr)] public string pDocName;',
  '    [MarshalAs(UnmanagedType.LPWStr)] public string pOutputFile;',
  '    [MarshalAs(UnmanagedType.LPWStr)] public string pDataType;',
  '  }',
  '  [DllImport("winspool.drv", CharSet=CharSet.Unicode, SetLastError=true)] public static extern bool OpenPrinter(string name, out IntPtr h, IntPtr d);',
  '  [DllImport("winspool.drv", SetLastError=true)] public static extern bool ClosePrinter(IntPtr h);',
  '  [DllImport("winspool.drv", CharSet=CharSet.Unicode, SetLastError=true)] public static extern bool StartDocPrinter(IntPtr h, int level, DOCINFOA info);',
  '  [DllImport("winspool.drv", SetLastError=true)] public static extern bool EndDocPrinter(IntPtr h);',
  '  [DllImport("winspool.drv", SetLastError=true)] public static extern bool StartPagePrinter(IntPtr h);',
  '  [DllImport("winspool.drv", SetLastError=true)] public static extern bool EndPagePrinter(IntPtr h);',
  '  [DllImport("winspool.drv", SetLastError=true)] public static extern bool WritePrinter(IntPtr h, IntPtr bytes, int count, out int written);',
  '  public static string Send(string printer, string file) {',
  '    IntPtr h;',
  '    if (!OpenPrinter(printer, out h, IntPtr.Zero)) return "OpenPrinter failed: " + Marshal.GetLastWin32Error();',
  '    var info = new DOCINFOA(); info.pDocName = "Tashgheel raw ticket"; info.pDataType = "RAW";',
  '    if (!StartDocPrinter(h, 1, info)) { ClosePrinter(h); return "StartDocPrinter failed: " + Marshal.GetLastWin32Error(); }',
  '    StartPagePrinter(h);',
  '    byte[] data = File.ReadAllBytes(file);',
  '    IntPtr ptr = Marshal.AllocCoTaskMem(data.Length);',
  '    Marshal.Copy(data, 0, ptr, data.Length);',
  '    int written;',
  '    bool ok = WritePrinter(h, ptr, data.Length, out written);',
  '    Marshal.FreeCoTaskMem(ptr);',
  '    EndPagePrinter(h); EndDocPrinter(h); ClosePrinter(h);',
  '    return ok ? ("sent " + written + " bytes") : ("WritePrinter failed: " + Marshal.GetLastWin32Error());',
  '  }',
  '}',
  '"@',
  'Add-Type -TypeDefinition $code -Language CSharp',
  '$result = [RawPrinter]::Send($Printer, $Path)',
  'Write-Output $result',
  'if ($result -notlike "sent *") { exit 1 }'
].join('\r\n');

async function escposWindowsRaw(printerName, buf) {
  if (DRY_RUN || process.platform !== 'win32') {
    const dest = path.join(OUT_DIR, 'raw-' + Date.now() + '.bin');
    fs.writeFileSync(dest, buf);
    log('dry-run raw escpos to "' + printerName + '" -> ' + dest);
    return { transport: 'escpos-raw', printer: printerName, bytes: buf.length, dryRun: true, file: dest };
  }
  ensureHome();
  const psPath = path.join(HOME_DIR, 'rawprint.ps1');
  fs.writeFileSync(psPath, RAWPRINT_PS, 'utf8');
  const binPath = path.join(OUT_DIR, 'raw-' + Date.now() + '.bin');
  fs.writeFileSync(binPath, buf);
  const out = await execFileP('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', psPath, '-Printer', printerName, '-Path', binPath], 30000);
  try { fs.unlinkSync(binPath); } catch { /* keep going */ }
  const line = String(out).trim().split('\n').pop().trim();
  if (!/^sent /.test(line)) throw Object.assign(new Error(line || 'raw print failed'), { status: 502 });
  return { transport: 'escpos-raw', printer: printerName, bytes: buf.length, detail: line };
}

/* ------------------------------------------------------ cash drawer pulse */

/* The drawer hangs off the printer's DK (RJ11) port and opens on ESC p. Two
 * ways to deliver those five bytes:
 *   - TCP straight to the printer's own address:9100, which works whatever
 *     Windows driver or port type the queue uses;
 *   - through the Windows queue as a RAW job, which needs the queue to pass
 *     raw ESC/POS bytes through untouched.
 * The TCP route is preferred when the printer has a network address. */
function drawerKick(pin) {
  return escposDoc({ lines: [], cut: false, drawer: true, drawerPin: pin === 5 ? 5 : 2 });
}

async function pulseDrawer(opts) {
  const o = opts || {};
  const pin = o.pin === 5 ? 5 : 2;
  const kick = drawerKick(pin);
  const host = String(o.host || '').trim();
  const port = Number(o.port) || 9100;
  if (host) {
    const res = await escposTcp(host, port, kick);
    log(`drawer pulse (pin ${pin}, ${kick.length} bytes) sent over TCP to ${host}:${port}`);
    return Object.assign({ ok: true, transport: 'escpos-tcp', pin: pin, bytes: kick.length }, res);
  }
  if (!o.printer) throw new Error('no printer and no network address to send the drawer pulse to');
  const res = await escposWindowsRaw(o.printer, kick);
  log(`drawer pulse (pin ${pin}, ${kick.length} bytes) sent to the Windows queue "${o.printer}"`);
  return Object.assign({ ok: true, transport: 'escpos-raw', pin: pin, bytes: kick.length }, res);
}

const QUEUE_PS = [
  'param([Parameter(Mandatory=$true)][string]$Printer)',
  '$ErrorActionPreference = "SilentlyContinue"',
  '$jobs = @(Get-PrintJob -PrinterName $Printer)',
  'Write-Output $jobs.Count',
].join('\r\n');

/* SumatraPDF returns once the job is in the spooler, not when the paper is out.
 * A RAW pulse queued at that moment can land in the middle of the receipt, and
 * a printer that is still receiving a page drops it. So wait for the queue to
 * drain first. Best effort: a failure here never blocks the print. */
async function waitForQueueIdle(printerName, timeoutMs) {
  if (DRY_RUN || process.platform !== 'win32' || !printerName) return 0;
  const started = Date.now();
  const deadline = started + (timeoutMs || 20000);
  ensureHome();
  const psPath = path.join(HOME_DIR, 'queuecount.ps1');
  try { fs.writeFileSync(psPath, QUEUE_PS, 'utf8'); } catch { return 0; }
  let last = -1;
  while (Date.now() < deadline) {
    let count = -1;
    try {
      const out = await execFileP('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', psPath, '-Printer', printerName], 15000);
      count = Number(String(out).trim().split('\n').pop().trim());
    } catch {
      return 0;
    }
    if (count === 0) return Date.now() - started;
    if (count !== last) { log(`queue "${printerName}" still has ${count === -1 ? '?' : count} job(s); waiting before the drawer pulse`); last = count; }
    await sleepMs(700);
  }
  log(`queue "${printerName}" did not empty in ${timeoutMs}ms; sending the drawer pulse anyway`);
  return Date.now() - started;
}
function sampleSettings(paperWidth) {
  const small = paperWidth === 58;
  return {
    paperWidth: small ? 58 : 80,
    contentWidthMm: small ? 48 : 72,
    baseFontPx: small ? 9.5 : 11.5,
    cellFontPx: small ? 8.5 : 11,
    headingFontPx: small ? 12 : 15,
    summaryFontPx: small ? 10 : 12,
    footerFontPx: small ? 9 : 10.5,
  };
}

function sampleReceiptHtml(paperWidth) {
  const ps = sampleSettings(paperWidth);
  const rows = [
    ['Chicken Shawarma', '2', '45.00', '90.00'],
    ['Mixed Grill Plate', '1', '120.00', '120.00'],
    ['Pepsi 330ml', '3', '15.00', '45.00'],
    ['Extra Garlic Sauce', '2', '5.00', '10.00'],
  ].map(function (r) {
    return '<tr><td>' + r[0] + '</td><td>' + r[1] + '</td><td>' + r[2] + '</td><td>' + r[3] + '</td></tr>';
  }).join('');
  const css = [
    '@page { size: ' + ps.paperWidth + 'mm auto; margin: 0; }',
    'html, body { margin: 0; padding: 0; }',
    'body { font-family: "Segoe UI", Arial, sans-serif; font-size: ' + ps.baseFontPx + 'px; color: #000; }',
    '.receipt-container { width: ' + ps.contentWidthMm + 'mm; margin: 0 auto; padding: 2mm 0; }',
    'h2 { font-size: ' + ps.headingFontPx + 'px; margin: 2px 0; text-align: center; }',
    '.center { text-align: center; margin: 1px 0; }',
    'table { width: 100%; border-collapse: collapse; margin-top: 4px; }',
    'th, td { font-size: ' + ps.cellFontPx + 'px; padding: 1px 0; }',
    'th { border-bottom: 1px solid #000; text-align: left; }',
    'td:nth-child(2), th:nth-child(2) { text-align: center; }',
    'td:nth-child(3), td:nth-child(4), th:nth-child(3), th:nth-child(4) { text-align: right; }',
    '.summary { margin-top: 6px; border-top: 1px solid #000; padding-top: 4px; font-size: ' + ps.summaryFontPx + 'px; font-weight: bold; }',
    '.summary p { display: flex; justify-content: space-between; margin: 2px 0; }',
    '.footer { text-align: center; margin-top: 8px; border-top: 1px dashed #000; padding-top: 4px; font-size: ' + ps.footerFontPx + 'px; }',
    '.ruler { font-family: monospace; font-size: ' + ps.cellFontPx + 'px; text-align: center; margin-top: 6px; }',
  ].join('\n  ');
  return '<!doctype html><html><head><meta charset="utf-8"><title>Test receipt ' + ps.paperWidth + 'mm</title><style>\n  ' + css + '\n  </style></head><body>\n' +
    '<div class="receipt-container">\n' +
    '  <h2>Tashgheel Test Restaurant</h2>\n' +
    '  <p class="center">12 Nile Street, Cairo</p>\n' +
    '  <p class="center">Order #TEST-0001 - 08/12/2026 19:45</p>\n' +
    '  <table><thead><tr><th>Item</th><th>Qty</th><th>Price</th><th>Total</th></tr></thead><tbody>' + rows + '</tbody></table>\n' +
    '  <div class="summary">\n' +
    '    <p><span>Subtotal</span><span>265.00</span></p>\n' +
    '    <p><span>Service 12%</span><span>31.80</span></p>\n' +
    '    <p><span>VAT 14%</span><span>41.55</span></p>\n' +
    '    <p><span>Total</span><span>338.35</span></p>\n' +
    '  </div>\n' +
    '  <p class="footer">Thank you - Tashgheel POS test print<br>Paper width: ' + ps.paperWidth + 'mm</p>\n' +
    '  <p class="ruler">|1234567890|1234567890|1234567890|</p>\n' +
    '</div>\n</body></html>';
}
function sampleKitchenTicketHtml(paperWidth) {
  const ps = sampleSettings(paperWidth);
  const css = [
    '@page { size: ' + ps.paperWidth + 'mm auto; margin: 0; }',
    'html, body { margin: 0; padding: 0; }',
    'body { font-family: "Segoe UI", Arial, sans-serif; font-size: ' + ps.baseFontPx + 'px; }',
    '.wrap { width: ' + ps.contentWidthMm + 'mm; margin: 0 auto; padding: 2mm 0; }',
    'h2 { font-size: ' + (ps.headingFontPx + 3) + 'px; margin: 0; text-align: center; }',
    '.meta { font-size: ' + ps.cellFontPx + 'px; text-align: center; margin: 2px 0 6px; }',
    '.item { display: flex; justify-content: space-between; font-size: ' + (ps.baseFontPx + 2) + 'px; font-weight: bold; margin: 3px 0; }',
    '.note { font-size: ' + ps.cellFontPx + 'px; font-style: italic; margin: 0 0 4px 6px; }',
    '.station { border: 1px solid #000; padding: 2px 4px; font-size: ' + ps.cellFontPx + 'px; display: inline-block; }',
  ].join('\n  ');
  return '<!doctype html><html><head><meta charset="utf-8"><title>Kitchen ticket ' + ps.paperWidth + 'mm</title><style>\n  ' + css + '\n  </style></head><body><div class="wrap">\n' +
    '  <h2>KITCHEN</h2>\n' +
    '  <p class="meta">Order #TEST-0001 - Table 7 - 19:45</p>\n' +
    '  <p class="station">STATION: Hot Kitchen</p>\n' +
    '  <div class="item"><span>2 x Chicken Shawarma</span><span></span></div>\n' +
    '  <p class="note">no pickles</p>\n' +
    '  <div class="item"><span>1 x Mixed Grill Plate</span><span></span></div>\n' +
    '  <p class="note">well done</p>\n' +
    '  <div class="item"><span>2 x Extra Garlic Sauce</span><span></span></div>\n' +
    '</div></body></html>';
}

function desktopDir() {
  const home = os.homedir();
  const candidates = [
    process.env.USERPROFILE ? path.join(process.env.USERPROFILE, 'Desktop') : null,
    process.env.OneDrive ? path.join(process.env.OneDrive, 'Desktop') : null,
    process.env.OneDriveConsumer ? path.join(process.env.OneDriveConsumer, 'Desktop') : null,
    path.join(home, 'Desktop'),
    home,
  ].filter(Boolean);
  const found = candidates.find(function (p) { try { return fs.statSync(p).isDirectory(); } catch (e) { return false; } });
  return found || home;
}

async function cliExportTest(dirArg) {
  const dir = dirArg || path.join(desktopDir(), 'Tashgheel-Print-Test');
  fs.mkdirSync(dir, { recursive: true });
  const jobs = [
    ['receipt-58mm.pdf', sampleReceiptHtml(58), 'test receipt 58mm'],
    ['receipt-80mm.pdf', sampleReceiptHtml(80), 'test receipt 80mm'],
    ['kitchen-ticket-58mm.pdf', sampleKitchenTicketHtml(58), 'test kitchen ticket 58mm'],
  ];
  console.log('Rendering test documents with the same renderer the agent prints with...');
  for (const job of jobs) {
    const out = path.join(dir, job[0]);
    const res = await renderPdf(job[1], job[2], out);
    const size = fs.existsSync(res.pdfPath) ? fs.statSync(res.pdfPath).size : 0;
    console.log((size ? 'OK   ' : 'FAIL ') + res.pdfPath + ' (' + size + ' bytes)');
  }
  console.log('');
  console.log('Folder: ' + dir);
  console.log('Send these three PDFs back.');
  return 0;
}
function httpJson(port, method, pathName, opts) {
  const o = opts || {};
  return new Promise((resolve, reject) => {
    const body = o.body ? Buffer.from(JSON.stringify(o.body)) : null;
    const headers = Object.assign({}, o.headers || {});
    if (body) {
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = body.length;
    }
    const req = http.request({ host: '127.0.0.1', port: port, method: method, path: pathName, headers: headers }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        let parsed = null;
        try { parsed = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch (e) { parsed = null; }
        resolve({ status: res.statusCode, headers: res.headers, body: parsed });
      });
    });
    req.on('error', reject);
    req.setTimeout(30000, () => req.destroy(new Error('request timed out')));
    if (body) req.write(body);
    req.end();
  });
}

async function cliSelftest() {
  const port = PORT + 3;
  const tmpHome = path.join(os.tmpdir(), 'tashgheel-selftest-' + Date.now());
  const origin = 'https://fb.itqansolutions.org';
  const results = [];
  const check = (name, ok, extra) => results.push((ok ? 'PASS  ' : 'FAIL  ') + name + (extra ? '  [' + extra + ']' : ''));

  const child = require('child_process').spawn(process.execPath, [], {
    env: Object.assign({}, process.env, {
      TASHGHEEL_PRINT_PORT: String(port),
      TASHGHEEL_PRINT_HOME: tmpHome,
      /* A test must never wait on a message box. */
      TASHGHEEL_PRINT_NO_DIALOG: '1',
    }),
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const code = await new Promise((resolve, reject) => {
    let buf = '';
    const timer = setTimeout(() => reject(new Error('the agent did not start')), 20000);
    const onData = (d) => {
      buf += d.toString();
      const m = /pairing code: (\d{6})/.exec(buf);
      if (m) { clearTimeout(timer); resolve(m[1]); }
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', onData);
  });
  console.log('started a second copy on 127.0.0.1:' + port + ', pairing code ' + code);

  const pre = await httpJson(port, 'OPTIONS', '/printers', {
    headers: { Origin: origin, 'Access-Control-Request-Method': 'GET', 'Access-Control-Request-Private-Network': 'true' },
  });
  check('preflight answers the app origin', pre.status === 204 && pre.headers['access-control-allow-origin'] === origin, 'status ' + pre.status);
  check('preflight allows private network access', pre.headers['access-control-allow-private-network'] === 'true');

  const noToken = await httpJson(port, 'GET', '/printers', { headers: { Origin: origin } });
  check('printers refused without a token', noToken.status === 401, 'status ' + noToken.status);

  const foreign = await httpJson(port, 'GET', '/printers', { headers: { Origin: 'https://evil.example' } });
  check('foreign origin refused', foreign.status === 403, 'status ' + foreign.status);

  const paired = await httpJson(port, 'POST', '/pair', { headers: { Origin: origin }, body: { code: code, label: 'selftest' } });
  const token = paired.body && paired.body.token;
  check('pairing returns a token', paired.status === 200 && !!token, 'status ' + paired.status);

  const auth = { Origin: origin, Authorization: 'Bearer ' + token };
  const list = await httpJson(port, 'GET', '/printers', { headers: auth });
  const names = ((list.body && list.body.printers) || []).map((p) => p.name);
  check('printer list works with the token', list.status === 200, names.length + ' printer(s): ' + (names.join(', ') || 'none'));

  const render = await httpJson(port, 'POST', '/render-pdf', { headers: auth, body: { html: sampleReceiptHtml(80), title: 'selftest', file: 'selftest-render.pdf' } });
  const rendered = render.body && render.body.file;
  const size = rendered && fs.existsSync(rendered) ? fs.statSync(rendered).size : 0;
  check('authenticated render produced a PDF', render.status === 200 && size > 1000, size + ' bytes');

  child.kill('SIGTERM');
  await new Promise((res) => child.on('exit', res));

  console.log('');
  for (const line of results) console.log(line);
  const failed = results.filter((r) => r.indexOf('FAIL') === 0).length;
  console.log('');
  console.log((results.length - failed) + ' passed, ' + failed + ' failed');
  return failed ? 1 : 0;
}

async function cliRawTest(target) {
  const doc = {
    lines: [
      { text: 'TASHGHEEL TEST', align: 'center', bold: true, size: 2 },
      { text: 'Raw ESC/POS path', align: 'center' },
      { text: '------------------------------' },
      { text: 'Order TEST-0001   Table 7' },
      { text: '2 x Chicken Shawarma' },
      { text: '1 x Mixed Grill Plate' },
      { text: '------------------------------' },
      { text: 'If you can read this, the', align: 'center' },
      { text: 'raw path works on this printer', align: 'center' },
    ],
  };
  const buf = escposDoc(doc);
  let res;
  if (target && target.indexOf(':') !== -1) {
    const bits = target.split(':');
    res = await escposTcp(bits[0], Number(bits[1] || 9100), buf);
  } else {
    const printers = await listPrinters();
    const fallback = printers.find((p) => p.default) || printers[0] || {};
    const name = target || fallback.name;
    if (!name) { console.log('No printer to send to.'); return 2; }
    res = await escposWindowsRaw(name, buf);
  }
  console.log(JSON.stringify(res));
  return 0;
}

/* ------------------------------------------------------------- cli modes */

async function cliDiagnostics() {
  const lines = [];
  const push = (s) => { lines.push(s); };
  push('Tashgheel print agent diagnostics');
  push(`generated: ${new Date().toISOString()}`);
  push(`agent version: ${VERSION}`);
  push(`platform: ${process.platform} ${process.arch}`);
  push(`node: ${process.version}`);
  push(`executable: ${process.execPath}`);
  push(`home dir: ${HOME_DIR}`);
  push(`allowed origins: ${ALLOWED_ORIGINS.join(', ')}`);
  const cfg = readConfig();
  push(`paired: ${cfg.tokenHash ? `yes, at ${cfg.tokenCreatedAt || 'unknown time'} as "${cfg.label || 'unnamed'}"` : 'no'}`);
  push(`pairing code file: ${fs.existsSync(CODE_FILE) ? CODE_FILE : 'none (already paired)'}`);

  push('');
  push('--- port check ---');
  const portFree = await new Promise((resolve) => {
    const srv = http.createServer();
    srv.once('error', (e) => resolve(`cannot listen on ${HOST}:${PORT} (${e.code || e.message}) - another copy of the agent is probably running, which is fine`));
    srv.listen(PORT, HOST, () => srv.close(() => resolve(`free: nothing else is listening on ${HOST}:${PORT}`)));
  });
  push(portFree);

  push('');
  push('--- printers on this computer ---');
  try {
    const printers = await listPrinters();
    if (!printers.length) push('no printers found (normal on a machine with no printer attached)');
    for (const p of printers) push(`${p.default ? '* ' : '  '}${p.name} | driver: ${p.driver} | port: ${p.port}${p.host ? ` (${p.host})` : ''} | status: ${p.status}`);
  } catch (e) {
    push(`printer listing failed: ${e.message}`);
  }

  push('');
  push('--- print pipeline ---');
  push(`browser for rendering: ${findBrowser() || 'NOT FOUND (no Edge or Chrome)'}`);
  push(`SumatraPDF for printing: ${findSumatra() || 'NOT FOUND'}`);

  push('');
  push(`--- last 40 log lines (${LOG_FILE}) ---`);
  try {
    const logText = fs.readFileSync(LOG_FILE, 'utf8').trim().split('\n').slice(-40).join('\n');
    push(logText || '(log is empty)');
  } catch {
    push('(no log file yet)');
  }

  const text = lines.join('\n');
  ensureHome();
  fs.writeFileSync(path.join(HOME_DIR, 'diagnostics.txt'), text + '\n');
  console.log(text);
  return 0;
}

async function cliListPrinters() {
  const printers = await listPrinters();
  if (!printers.length) {
    console.log('No printers found on this computer.');
    return 0;
  }
  console.log(`${printers.length} printer(s) found:`);
  for (const p of printers) console.log(`${p.default ? '*' : ' '} ${p.name}  [${p.driver} on ${p.port}, ${p.status}]`);
  return 0;
}

async function cliOpenDrawer(nameArg, pinArg) {
  const pin = Number(pinArg) === 5 ? 5 : 2;
  // "192.168.1.50" or "192.168.1.50:9100" kicks the printer directly.
  if (nameArg && /^[0-9]{1,3}(\.[0-9]{1,3}){3}(:[0-9]+)?$/.test(nameArg)) {
    const bits = nameArg.split(':');
    const res = await pulseDrawer({ host: bits[0], port: bits[1], pin: pin });
    console.log('Drawer pulse sent over TCP to ' + bits[0] + ':' + (bits[1] || 9100) + ' (' + res.bytes + ' bytes).');
    if (res.dryRun) console.log('Dry run file: ' + res.file);
    return 0;
  }
  const printers = await listPrinters();
  if (!printers.length) { console.log('No printers found on this computer.'); return 2; }
  const target = nameArg
    ? printers.find((p) => p.name.toLowerCase() === String(nameArg).toLowerCase())
    : printers.find((p) => p.default) || printers[0];
  if (!target) { console.log('Printer not found: ' + nameArg); console.log('Available: ' + printers.map((p) => p.name).join(', ')); return 2; }
  const res = await pulseDrawer({ printer: target.name, host: target.host || '', pin: pin });
  console.log('Drawer pulse sent to "' + target.name + '" (' + res.bytes + ' bytes' +
    (res.transport === 'escpos-tcp' ? ', over TCP to ' + res.host + ':' + res.port : ', through the Windows queue') + ').');
  if (res.dryRun) console.log('Dry run file: ' + res.file);
  return 0;
}

async function cliTestPrint(nameArg) {
  const printers = await listPrinters();
  if (!printers.length) {
    console.log('No printers found on this computer, so there is nothing to print to.');
    return 2;
  }
  let target = null;
  if (nameArg) {
    target = printers.find((p) => p.name.toLowerCase() === String(nameArg).toLowerCase());
    if (!target) {
      console.log(`Printer not found: ${nameArg}`);
      console.log(`Available printers: ${printers.map((p) => p.name).join(', ')}`);
      return 2;
    }
  } else {
    target = printers.find((p) => p.default) || printers[0];
  }
  console.log(`Printing a test page to "${target.name}"...`);
  const { pdfPath } = await renderPdf(testPageHtml(target.name), 'test page');
  const res = await sendToPrinter(target.name, pdfPath);
  try { fs.unlinkSync(pdfPath); } catch { /* keep going */ }
  log(`test page (cli) sent to "${target.name}"`);
  console.log(res.dryRun ? `Dry run: would have printed to "${target.name}" -> ${res.file}` : `Sent to "${target.name}". Check the printer.`);
  return 0;
}

async function cli() {
  const args = process.argv.slice(2);
  ensureHome();
  if (args.includes('--diagnose')) return cliDiagnostics();
  if (args.includes('--list-printers')) return cliListPrinters();
  if (args.includes('--selftest')) return cliSelftest();
  const ei = args.indexOf('--export-test');
  if (ei !== -1) {
    const next = args[ei + 1];
    return cliExportTest(next && !next.startsWith('--') ? next : null);
  }
  const ri = args.indexOf('--raw-test');
  if (ri !== -1) {
    const next = args[ri + 1];
    return cliRawTest(next && !next.startsWith('--') ? next : null);
  }
  const di = args.indexOf('--open-drawer');
  if (di !== -1) {
    const next = args[di + 1];
    const pi = args.indexOf('--drawer-pin');
    const pin = pi !== -1 ? args[pi + 1] : null;
    return cliOpenDrawer(next && !next.startsWith('--') ? next : null, pin);
  }
  const ti = args.indexOf('--test-print');
  if (ti !== -1) {
    const next = args[ti + 1];
    return cliTestPrint(next && !next.startsWith('--') ? next : null);
  }
  if (args.includes('--version')) { console.log(VERSION); return 0; }
  if (args.includes('--install')) return installSelf();
  /* A downloaded Tashgheel-Print-Setup.exe runs from Downloads and installs
   * itself. The installed copy, or anything started with an argument, is the
   * agent. TASHGHEEL_PRINT_AGENT_MODE forces agent mode for tests. */
  if (!args.length && process.env.TASHGHEEL_PRINT_AGENT_MODE !== '1' && !isInstalledLocation()) {
    const bundle = readBundle(process.execPath);
    if (bundle) return installSelf();
  }
  await start();
  return null;
}

cli()
  .then((code) => { if (typeof code === 'number') process.exit(code); })
  .catch((err) => { console.error('print agent error:', err.message); process.exit(1); });

module.exports = { start, listPrinters, MOCK_PRINTERS, VERSION };
