// Categories must survive: saved through the data layer, read back from the server
// copy when this till has never seen them, and shown in the POS even before a
// product uses them.
const fs = require('fs');
const vm = require('vm');
const path = require('path');

const REPO = path.join(__dirname, '..');
let failures = 0;
function check(name, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) failures++;
  console.log((ok ? 'PASS ' : 'FAIL ') + name + (ok ? '' : ' (got ' + JSON.stringify(got) + ', want ' + JSON.stringify(want) + ')'));
}

function loadDb(store, dataCache, secure) {
  const sandbox = {
    console,
    localStorage: {
      getItem: k => (k in store ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); },
      removeItem: k => { delete store[k]; },
    },
    window: {},
  };
  sandbox.window = sandbox;
  sandbox.DataCache = dataCache || {};
  sandbox.EnhancedSecurity = { getSecureData: k => (secure && k in secure ? secure[k] : null) };
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(REPO, 'js', 'db.js'), 'utf8'), sandbox);
  return sandbox;
}

// 1. a till that has never created a category reads the server copy and keeps it
{
  const store = { tenant_id: 'T1' };
  const db = loadDb(store, { categories: ['مشويات', 'مشروبات'] });
  check('reads the server list when the tenant key is empty', db.DB.getCategories(), ['مشويات', 'مشروبات']);
  check('and stores it in the tenant key', JSON.parse(store['tenant_T1_categories']), ['مشويات', 'مشروبات']);
}

// 2. the backup key (what login writes) is also a source
{
  const store = { tenant_id: 'T1' };
  const db = loadDb(store, {}, { categories: ['حلويات'] });
  check('reads the login backup copy', db.DB.getCategories(), ['حلويات']);
}

// 3. a local list wins over the cache inside the same session
{
  const store = { tenant_id: 'T1', tenant_T1_categories: JSON.stringify(['محلي']) };
  const db = loadDb(store, { categories: ['من السيرفر'] });
  check('tenant key wins when it exists', db.DB.getCategories(), ['محلي']);
}

// 4. the legacy unscoped key still migrates
{
  const store = { tenant_id: 'T1', categories: JSON.stringify(['قديم']) };
  const db = loadDb(store, {});
  check('legacy key still migrates', db.DB.getCategories(), ['قديم']);
}

// 5. the menu screen no longer writes the legacy key by hand
{
  const src = fs.readFileSync(path.join(REPO, 'js', 'products-app.js'), 'utf8');
  const fn = src.slice(src.indexOf('function handleAddCategory'), src.indexOf('window.deleteProduct'));
  check('menu form saves through the data layer', /window\.DB\.saveCategories/.test(fn), true);
  check('menu form no longer writes the legacy key', /localStorage\.setItem\(\s*["']categories["']/.test(fn), false);
}

// 6. the POS strip is the stored list unioned with the categories in use
{
  const src = fs.readFileSync(path.join(REPO, 'js', 'pos-app.js'), 'utf8');
  check('POS strip reads the stored list', /getCategories\s*\(/.test(src.slice(src.indexOf('categoryFilterContainer'), src.indexOf('categoryFilterContainer') + 1200)), true);
  check('POS strip still includes categories used by products', /usedCats/.test(src), true);
}

console.log(failures ? failures + ' failure(s)' : 'all category checks passed');
process.exit(failures ? 1 : 0);
