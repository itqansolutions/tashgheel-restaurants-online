/* The Users screen has to say what it grants before it saves, and it must not be able
 * to save an account nobody can sign in with. The rules and the sentence live in
 * js/user-permissions.js, which the server loads too, so these tests exercise the
 * real module rather than a copy of its text. */
const fs = require('fs');
const path = require('path');
const UP = require('../js/user-permissions');

let pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('PASS ' + name); }
  else { fail++; console.log('FAIL ' + name + (detail ? ' -> ' + detail : '')); }
}
const read = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');

// ---------- the sentence the admin reads before saving ----------
{
  const admin = UP.describeAccess('admin', []);
  check('an admin is told he sees everything', admin.full === true && /كل الشاشات/.test(admin.headline));
  check('an admin is told the boxes do not apply to him', /مش بتحدد له حاجة/.test(admin.detail));

  const cashier = UP.describeAccess('cashier', ['pos.html', 'receipts.html']);
  check('a cashier sees the pages named in Arabic', /نقطة البيع/.test(cashier.headline) && /الفواتير/.test(cashier.headline));
  /* Dine-in has its own box now, so the till no longer promises the tables. */
  check('a cashier is told the till brings delivery', /نقطة البيع معاها التوصيل والدليفري/.test(cashier.detail));
  check('and is not promised tables the till does not bring', !/الطاولات/.test(cashier.detail));
  check('a cashier is not offered the admin panel', !/لوحة التحكم/.test(cashier.headline));

  const empty = UP.describeAccess('cashier', []);
  check('no pages reads as blocked, in words', empty.blocked === true && /مش هيعرف يدخل/.test(empty.headline));

  const one = UP.describeAccess('manager', ['reports.html']);
  check('one page reads as one screen', /شاشة واحدة/.test(one.detail), one.detail);
}

// ---------- the list itself ----------
{
  const clean = UP.normalize(['POS.HTML', 'pos.html', 'unknown.html', null, 'receipts.html']);
  check('unknown and repeated pages are dropped', clean.length === 2 && clean[0] === 'pos.html' && clean[1] === 'receipts.html', clean.join(','));
  check('every grantable page has an Arabic name', UP.PAGES.every(p => p.ar && p.ar.length > 1));
  check('the page list covers what the sidebar can show', ['pos.html', 'products.html', 'inventory.html', 'kitchen.html', 'customers.html', 'receipts.html', 'reports.html', 'admin.html', 'vendors.html', 'expenses.html', 'salesmen.html', 'backup.html'].every(k => UP.PAGES.some(p => p.key === k)));
  check('roles read in Arabic', UP.roleLabel('cashier') === 'كاشير' && UP.roleLabel('admin') === 'أدمن');
}

// ---------- the two saves that lock someone out ----------
{
  const selfDemote = UP.validateSave({ actorId: 'u1', actorRole: 'admin', targetId: 'u1', role: 'cashier', pages: ['pos.html'] });
  check('an admin cannot demote himself', selfDemote.ok === false && selfDemote.errors[0].code === 'SELF_LOCKOUT');
  check('and he is told why', /تقفل نفسك برّه لوحة التحكم/.test(selfDemote.errors[0].ar));

  const otherDemote = UP.validateSave({ actorId: 'u1', actorRole: 'admin', targetId: 'u2', role: 'cashier', pages: ['pos.html'] });
  check('another admin can still be demoted', otherDemote.ok === true);

  const selfKeep = UP.validateSave({ actorId: 'u1', actorRole: 'admin', targetId: 'u1', role: 'admin', pages: [] });
  check('an admin saving himself as admin is fine', selfKeep.ok === true);

  const noPages = UP.validateSave({ actorId: 'u1', actorRole: 'admin', targetId: 'u2', role: 'cashier', pages: [] });
  check('a user with no pages cannot be saved', noPages.ok === false && noPages.errors[0].code === 'NO_PAGES');
  check('and the reason says what to do', /اختر صفحة واحدة على الأقل/.test(noPages.errors[0].ar));

  const adminNoPages = UP.validateSave({ actorId: 'u1', actorRole: 'admin', targetId: 'u2', role: 'admin', pages: [] });
  check('an admin needs no page boxes', adminNoPages.ok === true);

  const good = UP.validateSave({ actorId: 'u1', actorRole: 'admin', targetId: 'u2', role: 'cashier', pages: ['pos.html'] });
  check('a cashier with the till saves', good.ok === true);
}

// ---------- the screen ----------
{
  const html = read('admin.html');
  check('the screen loads the shared permission model', /<script src="js\/user-permissions\.js"><\/script>/.test(html));
  check('select all and clear all are there', /setAllAccess\(true\)/.test(html) && /setAllAccess\(false\)/.test(html));
  check('the line that says what the user will see is there', /id="user-access-preview"/.test(html) && /id="user-access-headline"/.test(html));
  check('the save error has a place to show', /id="user-form-error"/.test(html));
  check('the users table shows the granted pages', /data-i18n-key="user_pages_col"/.test(html) && /id="user-table-body"/.test(html));
  check('the fields the old screen had are still there',
    ['new-username', 'new-password', 'new-fullname', 'user-role-select', 'user-role-other', 'user-branch-select'].every(id => html.includes('id="' + id + '"')));
  check('the permission boxes keep the name the save reads', /name="access" value="pos.html"/.test(html));
  check('the labels are Arabic', /اسم المستخدم/.test(html) && /كلمة المرور/.test(html) && /الاسم\s+الكامل/.test(html) && /الفرع/.test(html));
  check('no English left in the user block', !/Add New User|Existing Users|POS Sales|Assign Branch/.test(html));

  const app = read('js/admin-app.js');
  check('saving one action re-reads the server list', /await loadUsers\(\);[\s\S]{0,400}Read back what the server now holds/.test(app));
  check('the row shows the pages the server returned', /function pagesCell/.test(app) && /UP\.pageLabel/.test(app));
  check('the save is blocked with the reason, not an alert', /showFormError\(check\.errors/.test(app) && !/alert\('Fill all fields'\)/.test(app));
  check('the preview follows the boxes and the role', /window\.updateAccessPreview = function/.test(app) && /onchange="updateAccessPreview\(\)"/.test(html));
}

// ---------- the server enforces the same two rules ----------
{
  const route = read('server/routes/users.js');
  check('the route loads the shared model', /require\('\.\.\/\.\.\/js\/user-permissions'\)/.test(route));
  check('create refuses a locked-out account', /accessRefusal\(\{[\s\S]{0,300}role: role/.test(route));
  check('update checks the row as it will be after the save', /pages: allowedPages !== undefined \? allowedPages : \(user\.allowedPages \|\| \[\]\)/.test(route));
  check('the refusal carries the reason and a code', /res\.status\(400\)\.json\(\{ msg: refusal\.ar, code: refusal\.code/.test(route));
  check('the route still keeps role and pages as the stored truth',
    /allowedPages: allowedPages && allowedPages\.length \? UserPermissions\.storedPages\(allowedPages\)/.test(route) &&
    /updateData\.allowedPages = allowedPages\.length \? UserPermissions\.storedPages\(allowedPages\) : allowedPages/.test(route));
  /* Every save carries the marker, so the account's list becomes the whole truth from
   * then on and the dine-in fallback stops applying to it. */
  check('every save writes the tables marker', /storedPages\(allowedPages\)/.test(route) && /PAGES_MARKER = 'tables-v1'/.test(read('js/user-permissions.js')));

  const sw = read('sw.js');
  check('the new file is cached for offline tills', /'\/js\/user-permissions\.js'/.test(sw));
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
