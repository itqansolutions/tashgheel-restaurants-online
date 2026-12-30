// admin-app.js
// Local translations removed, using global translations.js

// admin-app.js
// Local translations removed, using global translations.js

document.addEventListener('DOMContentLoaded', () => {
  // === Shop Settings ===
  const shopNameInput = document.getElementById('shop-name');

  // Show User Info in Header
  const user = window.getCurrentUser();
  if (user) {
    const nameEl = document.getElementById('currentUserName');
    const roleEl = document.getElementById('userRole');
    if (nameEl) nameEl.textContent = user.fullName;
    if (roleEl) roleEl.textContent = user.role;
  }
  const shopAddressInput = document.getElementById('shop-address');
  const shopLogoInput = document.getElementById('shop-logo');
  const logoPreview = document.getElementById('logo-preview');
  const logoPlaceholder = document.getElementById('logo-placeholder');
  const shopForm = document.getElementById('shop-settings-form');
  const footerMessageInput = document.getElementById('footer-message');
  const orderNumberLabelInput = document.getElementById('order-number-label');
  const deadStockDaysInput = document.getElementById('dead-stock-days');

  let uploadedLogoBase64 = '';

  function loadShopSettingsFromStorage() {
    const savedName = localStorage.getItem('shopName');
    const savedAddress = localStorage.getItem('shopAddress');
    const savedLogo = localStorage.getItem('shopLogo');
    const savedFooter = localStorage.getItem('footerMessage');
    const savedOrderLabel = localStorage.getItem('orderNumberLabel');
    const s = window.EnhancedSecurity?.getSecureData('shop_settings') || {};
    const savedDeadStock = s.deadStockDays || '';

    if (savedName && shopNameInput) shopNameInput.value = savedName;
    if (savedAddress && shopAddressInput) shopAddressInput.value = savedAddress;
    if (savedLogo && logoPreview) {
      logoPreview.src = savedLogo;
      logoPreview.style.display = 'block';
      if (logoPlaceholder) logoPlaceholder.style.display = 'none';
      uploadedLogoBase64 = savedLogo;
    }
    if (savedFooter && footerMessageInput) footerMessageInput.value = savedFooter;
    if (orderNumberLabelInput) orderNumberLabelInput.value = savedOrderLabel || '';
    if (deadStockDaysInput) deadStockDaysInput.value = savedDeadStock;
  }

  loadShopSettingsFromStorage();

  // Reload everything on SystemDataReady event
  window.addEventListener('SystemDataReady', () => {
    loadShopSettingsFromStorage();
    if (typeof loadFeatureToggles === 'function') loadFeatureToggles();
    if (typeof loadPinStatus === 'function') loadPinStatus();
  });

  shopLogoInput.addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (file && file.type.startsWith('image/')) {
      const reader = new FileReader();
      reader.onload = () => {
        uploadedLogoBase64 = reader.result;
        logoPreview.src = uploadedLogoBase64;
        logoPreview.style.display = 'block';
        if (logoPlaceholder) logoPlaceholder.style.display = 'none';
      };
      reader.readAsDataURL(file);
    }
  });

  shopForm.addEventListener('submit', async (e) => {
    e.preventDefault();

    // Preserve existing feature toggles when re-saving shop settings
    const existingSettings = window.EnhancedSecurity?.getSecureData('shop_settings') || {};

    const settings = {
      ...existingSettings, // Preserve all existing fields including feature flags
      shopName: shopNameInput.value.trim(),
      shopAddress: shopAddressInput.value.trim(),
      footerMessage: footerMessageInput.value.trim(),
      orderNumberLabel: (orderNumberLabelInput ? orderNumberLabelInput.value : '').trim(),
      deadStockDays: parseInt(deadStockDaysInput?.value) || 30,
      shopLogo: uploadedLogoBase64.startsWith('data:image') ? uploadedLogoBase64 : (existingSettings.shopLogo || '')
    };

    // Save to EnhancedSecurity for secure persistence
    if (window.EnhancedSecurity && window.EnhancedSecurity.storeSecureData) {
      window.EnhancedSecurity.storeSecureData('shop_settings', settings);
    }

    // Also save to localStorage for immediate UI updates
    localStorage.setItem('shopName', settings.shopName);
    localStorage.setItem('shopAddress', settings.shopAddress);
    localStorage.setItem('footerMessage', settings.footerMessage);
    // Empty means the app's default label, so an empty field clears the override.
    if (settings.orderNumberLabel) localStorage.setItem('orderNumberLabel', settings.orderNumberLabel);
    else localStorage.removeItem('orderNumberLabel');
    if (settings.shopLogo) {
      localStorage.setItem('shopLogo', settings.shopLogo);
    }

    showToast('✅ Settings saved successfully!');
  });

  // === Feature Toggles ===
  // Load current feature toggle states
  function loadFeatureToggles() {
    const s = window.EnhancedSecurity?.getSecureData('shop_settings') || {};
    const kitchenToggle = document.getElementById('toggle-kitchen');
    const dineinToggle = document.getElementById('toggle-dinein');
    if (kitchenToggle) kitchenToggle.checked = s.enableKitchen !== false; // Default true
    if (dineinToggle) dineinToggle.checked = s.enableDineIn !== false;   // Default true
    const qrToggle = document.getElementById('toggle-qr');
    if (qrToggle) qrToggle.checked = s.qrOrderingEnabled !== false;      // Default on
  }
  loadFeatureToggles();

  // Save feature toggle on change (global so onchange= in HTML can call it)
  // The switch used to flip silently: if the save failed the toggle stayed moved
  // and reverted on the next load, which reads as "the toggle does nothing".
  // Now the save is awaited, the sidebar is repainted straight away, and a
  // failure puts the switch back and says so.
  window.saveFeatureToggles = async function () {
    const isAr = (localStorage.getItem('pos_language') || 'en') === 'ar';
    const existing = window.EnhancedSecurity?.getSecureData('shop_settings') || {};
    const kitchenToggle = document.getElementById('toggle-kitchen');
    const dineinToggle = document.getElementById('toggle-dinein');
    const qrToggle = document.getElementById('toggle-qr');
    const updated = {
      ...existing,
      qrOrderingEnabled: qrToggle ? qrToggle.checked : existing.qrOrderingEnabled !== false,
      enableKitchen: kitchenToggle ? kitchenToggle.checked : true,
      enableDineIn: dineinToggle ? dineinToggle.checked : true
    };
    let saved = true;
    try {
      if (window.EnhancedSecurity?.storeSecureData) {
        saved = await window.EnhancedSecurity.storeSecureData('shop_settings', updated);
      }
    } catch (e) {
      saved = false;
    }
    if (saved === false) {
      if (typeof loadFeatureToggles === 'function') loadFeatureToggles();
      showToast(isAr
        ? '❌ مقدرتش أحفظ التغيير. راجع الاتصال وحاول تاني.'
        : '❌ Could not save the change. Check the connection and try again.');
      return;
    }
    // Repaint the menu so the change shows on this page load, not the next one.
    if (typeof window.refreshNavigation === 'function') {
      try { window.refreshNavigation(); } catch (e) { /* menu repaint is best effort */ }
    }
    const kitchenLabel = kitchenToggle?.checked ? 'enabled' : 'disabled';
    showToast(isAr
      ? '✅ اتحفظ. الميزة اتطبق على القائمة في نفس اللحظة.'
      : `✅ Saved. Kitchen feature ${kitchenLabel} and the menu is updated.`);
  };

  // === Manager PIN ===
  function loadPinStatus() {
    const s = window.EnhancedSecurity?.getSecureData('shop_settings') || {};
    const statusEl = document.getElementById('pin-status');
    if (statusEl) {
      statusEl.textContent = s.managerPin
        ? `✅ Manager PIN is set (${s.managerPin.length} digits). Staff will be prompted before hard actions.`
        : '⬜ No PIN set — hard actions (discount, remove item, cancel) require no confirmation.';
      statusEl.className = s.managerPin ? 'text-xs text-green-600 font-semibold' : 'text-xs text-slate-500';
    }
  }
  loadPinStatus();

  window.saveManagerPin = function () {
    const pin = document.getElementById('manager-pin-input')?.value.trim();
    const confirm = document.getElementById('manager-pin-confirm')?.value.trim();
    if (!pin) { showToast('❌ PIN cannot be empty. Use "Remove PIN" to disable.', 'error'); return; }
    if (pin.length < 4) { showToast('❌ PIN must be at least 4 digits.', 'error'); return; }
    if (!/^\d+$/.test(pin)) { showToast('❌ PIN must contain only numbers.', 'error'); return; }
    if (pin !== confirm) { showToast('❌ PINs do not match. Please re-enter.', 'error'); return; }

    const existing = window.EnhancedSecurity?.getSecureData('shop_settings') || {};
    window.EnhancedSecurity?.storeSecureData('shop_settings', { ...existing, managerPin: pin });
    document.getElementById('manager-pin-input').value = '';
    document.getElementById('manager-pin-confirm').value = '';
    loadPinStatus();
    showToast('✅ Manager PIN saved. Staff will be prompted for hard actions.');
  };

  window.clearManagerPin = async function () {
    if (!(await window.confirmAsync('Remove the Manager PIN? Hard actions will no longer require authorization.'))) return;
    const existing = window.EnhancedSecurity?.getSecureData('shop_settings') || {};
    delete existing.managerPin;
    window.EnhancedSecurity?.storeSecureData('shop_settings', existing);
    loadPinStatus();
    showToast('✅ Manager PIN removed. Hard actions now require no PIN.');
  };

  // === User Management ===
  /* The page list, the sentence under the boxes and the two rules that stop a save
   * from locking anyone out all come from js/user-permissions.js, which the server
   * loads too. The screen never decides a permission on its own: it reads the list
   * back from /api/users after every save. */
  const UP = window.UserPermissions || null;
  const userForm = document.getElementById('user-form');
  const usernameInput = document.getElementById('new-username');
  const passwordInput = document.getElementById('new-password');
  const fullnameInput = document.getElementById('new-fullname');
  const userTableBody = document.getElementById('user-table-body');
  const formError = document.getElementById('user-form-error');
  const previewHeadline = document.getElementById('user-access-headline');
  const previewDetail = document.getElementById('user-access-detail');
  let editingUserId = null;

  function accessBoxes() {
    return Array.from(document.querySelectorAll('#user-form input[name="access"]'));
  }
  function selectedPages() {
    return accessBoxes().filter(cb => cb.checked).map(cb => cb.value);
  }
  function currentRole() {
    const select = document.getElementById('user-role-select');
    let role = select ? select.value : '';
    if (role === 'Other') {
      const other = document.getElementById('user-role-other');
      role = other ? other.value.trim() : '';
    }
    return role;
  }
  function actorUser() {
    try { return typeof window.getCurrentUser === 'function' ? window.getCurrentUser() : null; }
    catch (e) { return null; }
  }
  function showFormError(text) {
    if (!formError) return;
    formError.textContent = text || '';
    formError.classList.toggle('hidden', !text);
  }

  /* Select all / clear all for the permission boxes. */
  window.setAllAccess = function (on) {
    accessBoxes().forEach(cb => { cb.checked = !!on; });
    window.updateAccessPreview();
  };

  /* The line that says what this account will see when it signs in, before saving. */
  window.updateAccessPreview = function () {
    if (!UP) return;
    const role = currentRole();
    const described = UP.describeAccess(role, selectedPages());
    const self = actorUser();
    const editingSelf = editingUserId && self && String(self.id) === String(editingUserId);
    let detail = described.detail;
    if (editingSelf && UP.hasFullAccess(self.role)) {
      detail += ' ده حسابك انت: الدور لازم يفضل أدمن عشان متقفلش نفسك برّه لوحة التحكم.';
    }
    if (previewHeadline) {
      previewHeadline.textContent = described.headline;
      previewHeadline.className = 'text-sm font-bold ' + (described.blocked ? 'text-red-600' : 'text-slate-800');
    }
    if (previewDetail) previewDetail.textContent = detail;
  };

  function pagesCell(user) {
    if (!UP) return '';
    const described = UP.describeAccess(user.role, user.allowedPages);
    if (described.full) {
      return '<span class="inline-block px-2 py-0.5 rounded bg-slate-100 text-slate-600 text-[11px] font-bold" data-pages-full>كل الشاشات</span>';
    }
    if (!described.pages.length) {
      return '<span class="inline-block px-2 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200 text-[11px] font-bold">مفيش صفحات مختارة — هيدخل على نقطة البيع بس</span>';
    }
    return described.pages.map(function (key) {
      return '<span class="inline-block px-2 py-0.5 mr-1 mb-1 rounded bg-blue-50 text-blue-700 border border-blue-100 text-[11px] font-bold">' +
        UP.pageLabel(key) + '</span>';
    }).join('');
  }

  async function loadUsers() {
    if (window.apiFetchUsers) {
      try { await window.apiFetchUsers(); } catch (e) { console.error(e); }
    }

    const users = typeof getActiveUsers === 'function' ? getActiveUsers() : [];
    userTableBody.innerHTML = '';

    if (users.length === 0) {
      userTableBody.innerHTML = '<tr><td colspan="4" class="px-4 py-6 text-center text-slate-500">مفيش مستخدمين نشطين.</td></tr>';
      return;
    }

    const self = actorUser();

    users.forEach((user) => {
      const row = document.createElement('tr');
      row.className = "hover:bg-slate-50 transition-colors group";
      row.setAttribute('data-user-row', String(user.id));

      let badgeClass = "bg-slate-100 text-slate-600";
      if (user.role === 'admin') badgeClass = "bg-red-100 text-red-700 border border-red-200";
      else if (user.role === 'manager') badgeClass = "bg-purple-100 text-purple-700 border border-purple-200";
      else if (user.role === 'cashier') badgeClass = "bg-green-100 text-green-700 border border-green-200";

      const isSelf = self && String(self.id) === String(user.id);
      const roleLabel = UP ? UP.roleLabel(user.role) : user.role;

      row.innerHTML = `
        <td class="px-4 py-3">
            <div class="font-bold text-slate-800">${user.username}${isSelf ? ' <span class="text-[10px] font-bold text-blue-600">(حسابك)</span>' : ''}</div>
            <div class="text-xs text-slate-500">${user.fullName || user.username}</div>
        </td>
        <td class="px-4 py-3">
            <span class="inline-block px-2 py-0.5 rounded text-[10px] uppercase font-bold tracking-wide ${badgeClass}" title="${user.role}">${roleLabel}</span>
        </td>
        <td class="px-4 py-3 max-w-[18rem]">${pagesCell(user)}</td>
        <td class="px-4 py-3 text-right whitespace-nowrap">
             <button onclick="handleEditUser('${user.id}')" class="w-8 h-8 inline-flex items-center justify-center bg-blue-50 text-blue-600 hover:bg-blue-100 rounded-lg transition-colors border border-blue-100 mr-1" title="تعديل الدور والصفحات"><span class="material-symbols-outlined text-[16px]">edit</span></button>
             ${(user.username !== 'admin' && !isSelf) ?
          `<button onclick="handleDeleteUser('${user.id}')" class="w-8 h-8 inline-flex items-center justify-center bg-red-50 text-red-600 hover:bg-red-100 rounded-lg transition-colors border border-red-100" title="حذف المستخدم"><span class="material-symbols-outlined text-[16px]">delete</span></button>` :
          `<span class="text-[11px] text-slate-400 font-bold">محمي</span>`
        }
        </td>
      `;
      userTableBody.appendChild(row);
    });
  }

  function flashRow(id) {
    const row = userTableBody && userTableBody.querySelector('[data-user-row="' + id + '"]');
    if (!row) return;
    row.classList.add('bg-green-50');
    setTimeout(() => row.classList.remove('bg-green-50'), 2500);
  }

  // === Edit user ===
  window.handleEditUser = function (id) {
    const users = typeof getActiveUsers === 'function' ? getActiveUsers() : [];
    const u = users.find(x => String(x.id) === String(id));
    if (!u) return alert('المستخدم مش موجود.');

    editingUserId = id;
    usernameInput.value = u.username || '';
    fullnameInput.value = u.fullName || '';
    passwordInput.value = '';
    passwordInput.removeAttribute('required');
    passwordInput.placeholder = 'سيبه فاضي لو مش هتغيّر كلمة المرور';

    const roleSelect = document.getElementById('user-role-select');
    const roleOther = document.getElementById('user-role-other');
    const knownRoles = Array.from(roleSelect.options).map(o => o.value);
    if (knownRoles.includes(u.role)) {
      roleSelect.value = u.role;
      roleOther.style.display = 'none';
      roleOther.value = '';
    } else {
      roleSelect.value = 'Other';
      roleOther.style.display = 'block';
      roleOther.value = u.role || '';
    }

    /* Show what the account can actually open today, not just what was stored: an
     * account saved before the Tables permission existed has dine-in without a
     * tables.html entry, and a save here would otherwise take it away silently. */
    const shownPages = (window.UserPermissions && typeof window.UserPermissions.effectivePages === 'function')
      ? window.UserPermissions.effectivePages(u.allowedPages)
      : (Array.isArray(u.allowedPages) ? u.allowedPages : []);
    accessBoxes().forEach(cb => {
      cb.checked = shownPages.includes(cb.value);
    });

    const branchSelect = document.getElementById('user-branch-select');
    if (branchSelect) branchSelect.value = u.defaultBranchId || (Array.isArray(u.branchIds) && u.branchIds[0]) || '';

    const submitBtn = userForm.querySelector('button[type="submit"]');
    if (submitBtn) submitBtn.innerHTML = '<span class="material-symbols-outlined text-[18px]">save</span> <span id="user-submit-label">حفظ التعديلات</span>';
    let cancelBtn = document.getElementById('cancel-edit-user-btn');
    if (!cancelBtn) {
      cancelBtn = document.createElement('button');
      cancelBtn.type = 'button';
      cancelBtn.id = 'cancel-edit-user-btn';
      cancelBtn.className = 'px-5 py-2 bg-slate-200 hover:bg-slate-300 text-slate-700 font-bold rounded-lg transition-all flex items-center gap-2';
      cancelBtn.textContent = 'إلغاء التعديل';
      cancelBtn.onclick = () => window.cancelEditUser();
      if (submitBtn && submitBtn.parentElement) submitBtn.parentElement.appendChild(cancelBtn);
    }
    cancelBtn.style.display = '';
    showFormError('');
    window.updateAccessPreview();
    userForm.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  window.cancelEditUser = function () {
    editingUserId = null;
    userForm.reset();
    passwordInput.setAttribute('required', '');
    passwordInput.placeholder = '';
    accessBoxes().forEach(cb => cb.checked = false);
    const submitBtn = userForm.querySelector('button[type="submit"]');
    if (submitBtn) submitBtn.innerHTML = '<span class="material-symbols-outlined text-[18px]">save</span> <span id="user-submit-label">حفظ المستخدم</span>';
    const cancelBtn = document.getElementById('cancel-edit-user-btn');
    if (cancelBtn) cancelBtn.style.display = 'none';
    const roleOther = document.getElementById('user-role-other');
    if (roleOther) { roleOther.style.display = 'none'; roleOther.value = ''; }
    showFormError('');
    window.updateAccessPreview();
  };

  window.handleDeleteUser = async function (id) {
    try {
      const confirmed = await confirm('تحذف المستخدم ده؟ مش هيقدر يدخل تاني.');
      if (!confirmed) return;

      await deleteUser(id);
      await loadUsers();
      showToast('تم حذف المستخدم');
    } catch (e) {
      showToast('مش عارف أحذف: ' + e.message);
    }
  };

  // Toggle Other Role in Admin
  window.toggleAdminRoleOther = function () {
    const val = document.getElementById('user-role-select').value;
    const other = document.getElementById('user-role-other');
    if (val === 'Other') {
      other.style.display = 'block';
      other.focus();
    } else {
      other.style.display = 'none';
      other.value = '';
    }
    window.updateAccessPreview();
  };

  userForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const username = usernameInput.value.trim();
    const password = passwordInput.value.trim();
    const fullName = fullnameInput.value.trim();
    const role = currentRole();
    const allowedPages = selectedPages();

    const branchSelect = document.getElementById('user-branch-select');
    const assignedBranchId = branchSelect ? branchSelect.value : '';

    if (!username || !fullName || !role || (!editingUserId && !password)) {
      showFormError('كمّل الحقول: اسم المستخدم، الاسم بالكامل، الدور' + (editingUserId ? '.' : '، وكلمة المرور.'));
      return;
    }

    const self = actorUser();
    const check = UP ? UP.validateSave({
      actorId: self && self.id,
      actorRole: self && self.role,
      targetId: editingUserId,
      role: role,
      pages: allowedPages
    }) : { ok: true, errors: [] };
    if (!check.ok) {
      showFormError(check.errors.map(x => x.ar).join(' '));
      return;
    }
    showFormError('');

    const submitBtn = userForm.querySelector('button[type="submit"]');
    if (submitBtn) submitBtn.disabled = true;

    try {
      const wasEditing = !!editingUserId;
      const targetId = editingUserId;

      if (wasEditing) {
        const updateData = { username, fullName, role, allowedPages };
        if (password) updateData.password = password;
        updateData.branchIds = assignedBranchId ? [assignedBranchId] : [];
        updateData.defaultBranchId = assignedBranchId || null;
        await editUser(targetId, updateData);
      } else {
        await addUser({
          username,
          password,
          role,
          fullName,
          allowedPages,
          branchIds: assignedBranchId ? [assignedBranchId] : [],
          defaultBranchId: assignedBranchId || null
        });
      }

      window.cancelEditUser();
      await loadUsers();

      /* Read back what the server now holds, and say it in the same words the row shows. */
      const saved = (typeof getActiveUsers === 'function' ? getActiveUsers() : []).find(u =>
        wasEditing ? String(u.id) === String(targetId) : u.username === username);
      if (saved) {
        flashRow(saved.id);
        const back = UP ? UP.describeAccess(saved.role, saved.allowedPages) : null;
        showToast((wasEditing ? 'تم حفظ التعديلات' : 'تم إنشاء المستخدم') +
          ' — ' + (UP ? UP.roleLabel(saved.role) : saved.role) +
          (back ? ' · ' + back.headline : ''));
      } else {
        showToast('اتحفظ على السيرفر، بس مش لاقي المستخدم في القايمة — اعمل تحديث للصفحة.');
      }
    } catch (err) {
      showFormError((err && err.message) ? err.message : 'مش عارف أحفظ، جرّب تاني.');
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
  });

  window.updateAccessPreview();
  loadUsers();

  function showToast(msg) {
    // Simple custom toast to avoid alert
    const div = document.createElement('div');
    div.innerText = msg;
    div.style.position = 'fixed';
    div.style.bottom = '20px';
    div.style.right = '20px';
    div.style.backgroundColor = '#333';
    div.style.color = '#fff';
    div.style.padding = '12px 24px';
    div.style.borderRadius = '8px';
    div.style.zIndex = '9999';
    div.style.boxShadow = '0 4px 10px rgba(0,0,0,0.2)';
    document.body.appendChild(div);
    setTimeout(() => {
      div.style.transition = 'opacity 0.5s';
      div.style.opacity = '0';
      setTimeout(() => div.remove(), 500);
    }, 3000);
  }

  // === Store Link Logic ===
  const storeLinkInput = document.getElementById('store-link-display');
  const storeLinkBtn = document.getElementById('store-link-btn');

  function updateStoreLink() {
    if (!storeLinkInput) return;

    // Get current Tenant ID from user context (injected by auth.js usually)
    const user = window.getCurrentUser();
    const tenantId = user ? user.tenantId : 'global';

    // Construct Link
    const baseUrl = window.location.origin;
    const link = `${baseUrl}/online_ordering.html?oid=${tenantId}`;

    storeLinkInput.value = link;
    storeLinkBtn.href = link;
  }

  window.copyStoreLink = function () {
    if (!storeLinkInput) return;
    storeLinkInput.select();
    navigator.clipboard.writeText(storeLinkInput.value).then(() => {
      showToast('✅ Link copied to clipboard');
    }).catch(err => {
      console.error('Copy failed', err);
      showToast('❌ Copy failed');
    });
  };

  // call on load
  updateStoreLink();

  // Re-render when language changes
  window.addEventListener('languageChanged', () => {
    // loadUsers(); 
  });

  // === Branch Management ===
  const branchForm = document.getElementById('branch-form');
  const branchTableBody = document.getElementById('branch-table-body');

  async function loadBranches() {
    try {
      let branches = [];
      if (window.apiFetch) {
        try {
          // Use new dedicated API
          branches = await window.apiFetch('/branches?includeInactive=1');
        } catch (e) {
          console.warn('Fallback to legacy/local branches');
          branches = JSON.parse(localStorage.getItem('branches') || '[]');
        }
      } else {
        branches = JSON.parse(localStorage.getItem('branches') || '[]');
      }

      // Populate branch table (if exists)
      if (branchTableBody) {
        branchTableBody.innerHTML = '';

        if (branches.length === 0) {
          branchTableBody.innerHTML = '<tr><td colspan="5" style="text-align:center;color:#777;">No branches yet. Add one above!</td></tr>';
          return;
        }

        branches.forEach((branch) => {
          const row = document.createElement('tr');
          const branchId = branch._id || branch.id;
          row.className = "hover:bg-slate-50 transition-colors group";

          row.innerHTML = `
          <td class="px-4 py-3">
            <div class="font-bold text-slate-800">${branch.name || 'Unnamed'}${branch.isActive === false ? ' <span class="ml-2 bg-slate-100 text-slate-500 px-2 py-0.5 rounded-lg text-[10px] font-bold border border-slate-200 align-middle">Inactive</span>' : ''}</div>
            <div class="text-xs text-slate-500">${branch.address || '-'}</div>
          </td>
          <td class="px-4 py-3">
              <span class="bg-blue-50 text-blue-700 px-2 py-1 rounded-lg text-xs font-mono font-bold border border-blue-100">${branch.code || '-'}</span>
          </td>
          <td class="px-4 py-3 text-slate-600 text-sm">${branch.phone || '-'}</td>
          <td class="px-4 py-3 text-slate-600 text-sm">${branch.settings?.taxRate || branch.taxRate || 0}%</td>
          <td class="px-4 py-3 text-right">
            ${branch.isActive === false
              ? '<span class="text-xs text-slate-400 font-bold">Deactivated</span>'
              : `<button onclick="handleDeleteBranch('${branchId}')" class="w-8 h-8 inline-flex items-center justify-center bg-red-50 text-red-600 hover:bg-red-100 rounded-lg transition-colors border border-red-100" title="Deactivate"><span class="material-symbols-outlined text-[16px]">block</span></button>`}
          </td>
        `;
          branchTableBody.appendChild(row);
        });
      }

      // Also populate user branch dropdown (if exists)
      const userBranchSelect = document.getElementById('user-branch-select');
      if (userBranchSelect) {
        const keep = userBranchSelect.value;
        userBranchSelect.innerHTML = '<option value="">-- اختر الفرع --</option>';
        branches.filter(branch => branch.isActive !== false).forEach(branch => {
          const opt = document.createElement('option');
          opt.value = branch._id || branch.id;
          opt.textContent = branch.name + (branch.code ? ` (${branch.code})` : '');
          userBranchSelect.appendChild(opt);
        });
        /* One branch: pick it instead of leaving the picker empty, because a staff
         * account with no branch cannot open a shift ("Access Denied to this Branch"). */
        if (keep) userBranchSelect.value = keep;
        else if (userBranchSelect.options.length === 2) userBranchSelect.selectedIndex = 1;
      }

    } catch (e) {
      console.error('Error loading branches:', e);
    }
  }

  window.handleDeleteBranch = async function (branchId) {
    if (!(await window.confirmAsync('Deactivate this branch? It disappears from the branch pickers, and its sales and history are kept.'))) return;

    try {
      if (window.apiFetch) {
        await window.apiFetch(`/branches/${branchId}`, { method: 'DELETE' });
      } else {
        let branches = JSON.parse(localStorage.getItem('branches') || '[]');
        branches = branches.filter(b => (b._id || b.id) !== branchId);
        localStorage.setItem('branches', JSON.stringify(branches));
      }
      showToast('🚫 Branch deactivated');
      loadBranches();
    } catch (e) {
      alert('Error: ' + e.message);
    }
  };

  if (branchForm) {
    branchForm.addEventListener('submit', async (e) => {
      e.preventDefault();

      const name = document.getElementById('branch-name').value.trim();
      const code = document.getElementById('branch-code').value.trim().toUpperCase();
      const phone = document.getElementById('branch-phone').value.trim();
      const address = document.getElementById('branch-address').value.trim();
      const taxRate = parseFloat(document.getElementById('branch-tax').value) || 0;

      if (!name || !code) return alert('Name and code required');

      const newBranch = {
        name, code, phone, address, isActive: true,
        settings: { taxRate, currency: 'EGP' } // Backend handles creation date/id
      };

      try {
        if (window.apiFetch) {
          await window.apiFetch('/branches', {
            method: 'POST',
            body: JSON.stringify(newBranch)
          });
        } else {
          // Local Fallback
          const branches = JSON.parse(localStorage.getItem('branches') || '[]');
          newBranch.id = 'branch_' + Date.now();
          branches.push(newBranch);
          localStorage.setItem('branches', JSON.stringify(branches));
        }

        showToast('✅ Branch created!');
        branchForm.reset();
        loadBranches();
      } catch (e) {
        console.error(e);
        alert('Error: ' + (e.message || 'Failed to create branch'));
      }
    });
  }

  loadBranches();

  // === Tax Management ===
  const taxForm = document.getElementById('tax-form');
  const taxTableBody = document.getElementById('tax-table-body');
  let currentLoadedTaxes = [];

  async function loadTaxes() {
    try {
      let taxes = [];
      if (window.apiFetch) {
        const result = await window.apiFetch('/taxes');
        taxes = result || [];
        currentLoadedTaxes = taxes;
      } else {
        console.warn('Tax API not available in local mode');
        return;
      }

      if (taxTableBody) {
        taxTableBody.innerHTML = '';
        if (taxes.length === 0) {
          taxTableBody.innerHTML = '<tr><td colspan="4" style="text-align:center;color:#777;">No taxes configured.</td></tr>';
          return;
        }

        taxes.forEach(tax => {
          const taxId = tax.id || tax._id;
          const row = document.createElement('tr');
          row.className = "hover:bg-slate-50 transition-colors group";

          const statusBadge = tax.enabled
            ? '<span class="bg-green-100 text-green-700 px-2 py-0.5 rounded text-xs font-bold">Enabled</span>'
            : '<span class="bg-slate-100 text-slate-500 px-2 py-0.5 rounded text-xs font-bold">Disabled</span>';

          let types = [];
          if (Array.isArray(tax.orderTypes)) types = tax.orderTypes;
          else if (typeof tax.orderTypes === 'string') {
            try { types = JSON.parse(tax.orderTypes); } catch(e) { types = []; }
          }

          let scopeBadges = '';
          if (!types || types.length === 0) {
            scopeBadges = '<span class="text-[10px] text-amber-700 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded font-bold">None</span>';
          } else if (types.length === 3) {
            scopeBadges = '<span class="text-[10px] text-indigo-700 bg-indigo-50 border border-indigo-200 px-1.5 py-0.5 rounded font-bold">' + (localStorage.getItem('pos_language') === 'ar' ? 'كل الأنواع' : 'All Types') + '</span>';
          } else {
            scopeBadges = types.map(t => {
              const label = t === 'dine_in' ? 'Dine In' : (t === 'take_away' ? 'Take Away' : 'Delivery');
              return `<span class="text-[10px] text-slate-700 bg-slate-100 border border-slate-200 px-1.5 py-0.5 rounded">${label}</span>`;
            }).join(' ');
          }

          row.innerHTML = `
             <td class="px-4 py-3 font-bold text-slate-800">${tax.name}</td>
             <td class="px-4 py-3 font-mono text-slate-600">${tax.percentage}%</td>
             <td class="px-4 py-3">
                <div class="flex flex-col gap-1.5">
                  <div>${statusBadge}</div>
                  <div class="flex flex-wrap gap-1">${scopeBadges}</div>
                </div>
             </td>
             <td class="px-4 py-3 text-right">
                <div class="inline-flex items-center gap-1">
                  <button onclick="handleEditTax('${taxId}')" class="w-8 h-8 inline-flex items-center justify-center bg-blue-50 text-blue-600 hover:bg-blue-100 rounded-lg transition-colors border border-blue-100" title="Edit">
                    <span class="material-symbols-outlined text-[16px]">edit</span>
                  </button>
                  <button onclick="handleDeleteTax('${taxId}')" class="w-8 h-8 inline-flex items-center justify-center bg-red-50 text-red-600 hover:bg-red-100 rounded-lg transition-colors border border-red-100" title="Delete">
                    <span class="material-symbols-outlined text-[16px]">delete</span>
                  </button>
                </div>
             </td>
           `;
          taxTableBody.appendChild(row);
        });
      }
    } catch (e) {
      console.error('Error loading taxes:', e);
    }
  }

  window.resetTaxForm = function() {
    if (!taxForm) return;
    taxForm.reset();
    document.getElementById('tax-id').value = '';
    document.getElementById('tax-enabled').checked = true;
    document.querySelectorAll('input[name="tax-scope"]').forEach(cb => cb.checked = true);
    document.getElementById('tax-cancel-btn')?.classList.add('hidden');
    const submitText = document.getElementById('tax-submit-text');
    if (submitText) submitText.textContent = 'Save Tax';
  };

  window.handleEditTax = function(taxId) {
    const tax = currentLoadedTaxes.find(t => (t.id || t._id) === taxId);
    if (!tax) return;

    document.getElementById('tax-id').value = taxId;
    document.getElementById('tax-name').value = tax.name || '';
    document.getElementById('tax-percentage').value = tax.percentage !== undefined ? tax.percentage : '';
    document.getElementById('tax-enabled').checked = tax.enabled !== false;

    let types = [];
    if (Array.isArray(tax.orderTypes)) types = tax.orderTypes;
    else if (typeof tax.orderTypes === 'string') {
      try { types = JSON.parse(tax.orderTypes); } catch(e) { types = []; }
    }
    document.querySelectorAll('input[name="tax-scope"]').forEach(cb => {
      cb.checked = types.includes(cb.value);
    });

    document.getElementById('tax-cancel-btn')?.classList.remove('hidden');
    const submitText = document.getElementById('tax-submit-text');
    if (submitText) submitText.textContent = 'Update Tax';

    taxForm.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  if (taxForm) {
    taxForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const taxId = document.getElementById('tax-id').value;
      const name = document.getElementById('tax-name').value.trim();
      const percentage = parseFloat(document.getElementById('tax-percentage').value);
      const enabled = document.getElementById('tax-enabled').checked;

      // Gather Order Types
      const orderTypes = Array.from(document.querySelectorAll('input[name="tax-scope"]:checked')).map(cb => cb.value);

      if (!name || isNaN(percentage)) return alert('Invalid inputs');

      try {
        if (taxId) {
          await window.apiFetch(`/taxes/${taxId}`, {
            method: 'PUT',
            body: JSON.stringify({ name, percentage, enabled, orderTypes })
          });
          showToast('✅ Tax updated!');
        } else {
          await window.apiFetch('/taxes', {
            method: 'POST',
            body: JSON.stringify({ name, percentage, enabled, orderTypes })
          });
          showToast('✅ Tax saved!');
        }
        resetTaxForm();
        loadTaxes();
      } catch (e) {
        alert('Error saving tax: ' + e.message);
      }
    });
  }

  window.handleDeleteTax = async function (id) {
    if (!(await window.confirmAsync('Delete this tax?'))) return;
    try {
      await window.apiFetch(`/taxes/${id}`, { method: 'DELETE' });
      showToast('🗑️ Tax deleted');
      loadTaxes();
    } catch (e) {
      alert('Error: ' + e.message);
    }
  };

  // === Kitchen Printers Mappings ===
  // The menu items live under the 'spare_parts' data key (that is what DB.getParts
  // reads and what the menu pages write; 'products' is only its legacy fallback).
  // Reading 'products' straight from storage left this list empty on every
  // account, however many categories the menu actually had.
  function mappingCategories() {
    let products = [];
    try {
      products = (window.DB && typeof window.DB.getParts === 'function')
        ? (window.DB.getParts() || [])
        : (window.EnhancedSecurity?.getSecureData('products') || []);
    } catch (e) { products = []; }
    const seen = {}, out = [];
    (Array.isArray(products) ? products : []).forEach(function (p) {
      const cat = String((p && p.category) || '').trim();
      if (cat && !seen[cat]) { seen[cat] = 1; out.push(cat); }
    });
    return out.sort(function (a, b) { return a.localeCompare(b); });
  }

  // Refills the category list of the rows already on screen without touching
  // what is picked in them, so a refresh of the menu cannot wipe a choice.
  function refreshMappingCategoryOptions() {
    const categories = mappingCategories();
    document.querySelectorAll('.mapping-category').forEach(function (sel) {
      const current = sel.value;
      let html = '<option value="">' + (categories.length ? '-- Select Category --' : '-- No menu categories yet --') + '</option>';
      categories.forEach(function (cat) {
        html += '<option value="' + agentEsc(cat) + '"' + (cat === current ? ' selected' : '') + '>' + agentEsc(cat) + '</option>';
      });
      if (current && categories.indexOf(current) === -1) {
        html += '<option value="' + agentEsc(current) + '" selected>' + agentEsc(current) + '</option>';
      }
      sel.innerHTML = html;
    });
  }

  // The rows are first drawn before the account's menu has arrived from the
  // server, so remember that build and redo it once the data is in.
  let printerMappingsBuiltBeforeData = false;

  window.addPrinterMappingRow = function(category = '', printer = '') {
    const container = document.getElementById('printer-mappings-list');
    if (!container) return;

    const categories = mappingCategories();

    const row = document.createElement('div');
    row.className = "flex items-center gap-3 p-3 bg-slate-50 rounded-xl border border-slate-100 printer-mapping-row";

    const stationOptions = (window.getStationNames ? window.getStationNames() : []).map(function (n) {
      return '<option value="' + n + '"' + (n === printer ? ' selected' : '') + '>' + n + '</option>';
    }).join('');

    let optionsHtml = `<option value="">${categories.length ? '-- Select Category --' : '-- No menu categories yet --'}</option>`;
    categories.forEach(cat => {
      optionsHtml += `<option value="${agentEsc(cat)}" ${cat === category ? 'selected' : ''}>${agentEsc(cat)}</option>`;
    });

    row.innerHTML = `
      <div class="flex-1">
        <label class="block text-[10px] font-bold text-slate-400 uppercase mb-0.5">Product Category</label>
        <select class="w-full p-2 border border-slate-200 rounded-lg bg-white text-sm font-medium outline-none mapping-category">
          ${optionsHtml}
        </select>
      </div>
      <div class="flex-1">
        <label class="block text-[10px] font-bold text-slate-400 uppercase mb-0.5">Station</label>
        <select class="w-full p-2 border border-slate-200 rounded-lg bg-white text-sm font-medium outline-none mapping-station">
          <option value="">-- Select Station --</option>
          ${stationOptions}
        </select>
      </div>
      <button type="button" onclick="this.closest('.printer-mapping-row').remove()" class="mt-4 p-2 text-rose-500 hover:bg-rose-50 rounded-lg transition-colors flex items-center justify-center">
        <span class="material-symbols-outlined text-sm">delete</span>
      </button>
    `;
    container.appendChild(row);
  };

  window.loadPrinterMappings = function() {
    const container = document.getElementById('printer-mappings-list');
    if (!container) return;
    container.innerHTML = '';
    printerMappingsBuiltBeforeData = !window.SystemReady;

    const settings = window.EnhancedSecurity?.getSecureData('shop_settings') || {};
    const printers = settings.printers || {};

    Object.entries(printers).forEach(([category, printer]) => {
      window.addPrinterMappingRow(category, printer);
    });

    if (Object.keys(printers).length === 0) {
      window.addPrinterMappingRow();
    }
  };

  window.savePrinterMappings = function() {
    const rows = document.querySelectorAll('.printer-mapping-row');
    const printers = {};

    rows.forEach(row => {
      const categorySelect = row.querySelector('.mapping-category');
      const printerInput = row.querySelector('.mapping-station');
      if (categorySelect && printerInput) {
        const category = categorySelect.value;
        const printer = printerInput.value.trim();
        if (category && printer) {
          printers[category] = printer;
        }
      }
    });

    const existing = window.EnhancedSecurity?.getSecureData('shop_settings') || {};
    const updated = {
      ...existing,
      printers: printers
    };

    if (window.EnhancedSecurity?.storeSecureData) {
      window.EnhancedSecurity.storeSecureData('shop_settings', updated);
    }

    showToast('✅ Printer mappings saved successfully!');
  };

  // === Print Settings (paper width / silent print / station) ===
  window.loadPrintSettings = function() {
    const settings = window.EnhancedSecurity?.getSecureData('shop_settings') || {};
    const widthSelect = document.getElementById('printPaperWidth');
    if (widthSelect) widthSelect.value = String(settings.paperWidth || localStorage.getItem('paperWidth') || '80');
    const silentBox = document.getElementById('printSilent');
    if (silentBox) silentBox.checked = settings.silentPrint === true || settings.silentPrint === 'yes' || localStorage.getItem('silentPrint') === '1';
    const stationInput = document.getElementById('printStation');
    if (stationInput) stationInput.value = localStorage.getItem('printStation') || '';
  };

  window.savePrintSettings = async function() {
    const widthSelect = document.getElementById('printPaperWidth');
    const silentBox = document.getElementById('printSilent');
    const stationInput = document.getElementById('printStation');
    const paperWidth = widthSelect && widthSelect.value === '58' ? '58' : '80';
    const silentPrint = !!(silentBox && silentBox.checked);
    const station = (stationInput ? stationInput.value : '').trim();

    const existing = window.EnhancedSecurity?.getSecureData('shop_settings') || {};
    const updated = { ...existing, paperWidth: paperWidth, silentPrint: silentPrint };

    let saved = true;
    if (window.EnhancedSecurity?.storeSecureData) {
      saved = await window.EnhancedSecurity.storeSecureData('shop_settings', updated);
    }

    // Mirrors for the print paths that read plain localStorage
    try {
      localStorage.setItem('paperWidth', paperWidth);
      localStorage.setItem('silentPrint', silentPrint ? '1' : '0');
      localStorage.setItem('printStation', station);
    } catch (e) {}

    if (saved === false) {
      showToast('⚠️ Print settings saved on this device only (server sync failed).');
    } else {
      showToast('✅ Print settings saved.');
    }
  };

  // === Print agent and stations (printers on this PC) ===
  function agentEsc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  window.__agentPrinters = [];

  // Arabic for everything the print-agent card says, because these strings are
  // built in JS and never pass through the page translator.
  function agentAr() { return (localStorage.getItem('pos_language') || 'en') === 'ar'; }
  function agentT(en, ar) { return agentAr() ? ar : en; }

  function setAgentStatus(text, ok) {
    const el = document.getElementById('printAgentStatus');
    if (!el) return;
    el.textContent = text;
    el.className = 'text-xs ' + (ok ? 'text-emerald-600' : 'text-slate-500');
  }

  function stationNamesFromSettings() {
    const settings = window.EnhancedSecurity?.getSecureData('shop_settings') || {};
    if (Array.isArray(settings.stationNames)) return settings.stationNames.slice();
    const seen = {}, out = [];
    Object.values(settings.printers || {}).forEach(function (v) {
      const s = String(v || '').trim();
      if (s && !seen[s]) { seen[s] = 1; out.push(s); }
    });
    return out;
  }
  window.getStationNames = stationNamesFromSettings;

  // The printer choices were only ever kept in this browser's localStorage, and
  // the copy the app writes to the account (shop_settings.agentPrinters) was
  // never read back. So a new PC, a cleared profile or another browser knew
  // nothing about the printer that was set up. Seed the local map from the
  // account copy when this browser has none.
  window.restorePrinterMap = function () {
    if (!window.PrintAgent) return null;
    const map = window.PrintAgent.getMap();
    const localHasChoice = !!(map.receipt || map.reportPrinter || Object.keys(map.stations || {}).length);
    if (localHasChoice) return map;
    const saved = (window.EnhancedSecurity?.getSecureData('shop_settings') || {}).agentPrinters || {};
    const savedStations = saved.stations && typeof saved.stations === 'object' ? saved.stations : {};
    if (!saved.receipt && !saved.reportPrinter && !Object.keys(savedStations).length) return map;
    const merged = Object.assign({}, map);
    if (saved.receipt) merged.receipt = saved.receipt;
    if (saved.reportPrinter) merged.reportPrinter = saved.reportPrinter;
    if (saved.reportMode) merged.reportMode = saved.reportMode;
    if (typeof saved.drawerOnPrint === 'boolean') merged.drawerOnPrint = saved.drawerOnPrint;
    if (saved.drawerPin === 5 || saved.drawerPin === 2) merged.drawerPin = saved.drawerPin;
    if (typeof saved.drawerHost === 'string') merged.drawerHost = saved.drawerHost;
    merged.stations = Object.assign({}, savedStations);
    window.PrintAgent.setMap(merged);
    return merged;
  };

  // Status line from the saved map alone, without asking the print program.
  window.statusFromPrintMap = function () {
    if (!window.PrintAgent || !document.getElementById('printAgentStatus')) return;
    const map = window.PrintAgent.getMap();
    if (!map.receipt) {
      setAgentStatus(agentT('One step left: press "Set up printing".',
        'فاضل خطوة واحدة: اضغط "ظبط الطباعة".'), false);
      return;
    }
    setAgentStatus(agentT('Silent printing is working on this computer. Receipts go to ' + map.receipt + '.',
      'الطباعة الصامتة شغالة على الكمبيوتر ده. الإيصالات بتروح على ' + map.receipt + '.'), true);
  };

  window.loadPrintAgent = function () {
    if (!document.getElementById('printAgentStatus')) return;
    if (!window.PrintAgent) {
      setAgentStatus(agentT('Print agent client did not load on this page.', 'عميل برنامج الطباعة لم يُحمَّل على الصفحة دي. أعد تحميل الصفحة.'), false);
      return;
    }
    // The download link sits right under this line, so the sentence has to point
    // at it: on a PC that never had the helper, "press Set up printing" alone
    // tells him to do something that cannot work yet.
    const notRunning = agentT('The print program is not running on this computer: download it from the "Download the print program" link below, install it, then press "Set up printing".',
      'برنامج الطباعة مش شغال على الكمبيوتر ده: نزّله من لينك "تحميل برنامج الطباعة" اللي تحت وثبّته، وبعدين اضغط "ظبط الطباعة".');
    const showSavedChoices = function (note) {
      if (window.__printersLoadedOnce) return; // a real list is already on screen
      window.restorePrinterMap();
      window.renderPrinterMapping([], note);
    };
    window.PrintAgent.health().then(function (h) {
      /* The agent answered and refused this page's address. Saying "not running"
       * here sent people to reinstall a program that was already running. */
      if (h && h.status === 'refused') {
        setAgentStatus(agentT('The print program is running on this computer, but it does not accept this page address (' + (h.origin || '') + '). Open the app from its usual address, or allow local network access for this site, then reload.',
          'برنامج الطباعة شغال على الكمبيوتر ده، بس مش قابِل عنوان الصفحة دي (' + (h.origin || '') + '). افتح البرنامج من عنوانه المعتاد، أو اسمح للموقع بالوصول للشبكة المحلية، وبعدين أعد تحميل الصفحة.'), false);
        showSavedChoices(agentT('The print program is running but will not answer this page address, so the printer list cannot be read. The saved choices are below.',
          'برنامج الطباعة شغال بس مش بيرد على عنوان الصفحة دي، فمش قادر أقرأ قائمة الطابعات. اختياراتك المحفوظة تحت.'));
        return;
      }
      if (!h || h.status !== 'ok') {
        setAgentStatus(notRunning, false);
        showSavedChoices(agentT('The print program is not running on this computer, so the printer list cannot be read. The saved choices are below.',
          'برنامج الطباعة مش شغال على الكمبيوتر ده، فمش قادر أقرأ قائمة الطابعات. اختياراتك المحفوظة تحت.'));
        return;
      }
      window.restorePrinterMap();
      if (!h.paired) {
        setAgentStatus(agentT('One step left: press "Set up printing".',
          'فاضل خطوة واحدة: اضغط "ظبط الطباعة".'), false);
        showSavedChoices(agentT('This computer is not paired with the print program yet, so the printer list cannot be read. The saved choices are below.',
          'الكمبيوتر ده لسه مش مربوط ببرنامج الطباعة، فمش قادر أقرأ قائمة الطابعات. اختياراتك المحفوظة تحت.'));
        return;
      }
      // The agent knows it is paired, but this browser still needs its own token:
      // without it every printer call comes back 401 while the status line would
      // happily say printing works.
      if (!window.PrintAgent.isPaired()) {
        setAgentStatus(agentT('One step left: press "Set up printing".',
          'فاضل خطوة واحدة: اضغط "ظبط الطباعة".'), false);
        showSavedChoices(agentT('This browser is not paired with the print program yet, so the printer list cannot be read. Press "Set up printing".',
          'المتصفح ده لسه مش مربوط ببرنامج الطباعة، فمش قادر أقرأ قائمة الطابعات. اضغط "ظبط الطباعة".'));
        return;
      }
      window.statusFromPrintMap();
      // A refresh used to empty the card: the printer list was only ever built by
      // the detect button. Load it here so the saved printer is on screen again.
      if (!window.__printersLoadedOnce) window.detectPrintersForAgent();
    }, function () {
      setAgentStatus(notRunning, false);
      showSavedChoices(agentT('The print program is not running on this computer, so the printer list cannot be read. The saved choices are below.',
        'برنامج الطباعة مش شغال على الكمبيوتر ده، فمش قادر أقرأ قائمة الطابعات. اختياراتك المحفوظة تحت.'));
    });
  };

  window.pairPrintAgent = async function () {
    if (!window.PrintAgent) return;
    // The code comes from the agent itself, so check it is running before asking
    // for a password he cannot see anywhere.
    let h = null;
    try { h = await window.PrintAgent.health(); } catch (e) { h = null; }
    if (h && h.status === 'refused') {
      showToast(agentT('⚠️ The print program is running but does not accept this page address (' + (h.origin || '') + '). Open the app from its usual address, or allow local network access for this site, then reload.',
        '⚠️ برنامج الطباعة شغال بس مش قابِل عنوان الصفحة دي (' + (h.origin || '') + '). افتح البرنامج من عنوانه المعتاد، أو اسمح للموقع بالوصول للشبكة المحلية، وبعدين أعد تحميل الصفحة.'));
      return;
    }
    if (!h || h.status !== 'ok') {
      showToast(agentT('⚠️ The print agent is not running on this computer. Open "Tashgheel Print Agent" from the Start menu, then pair again.',
        '⚠️ برنامج الطباعة مش شغال على الكمبيوتر ده. دبل كليك على TashgheelPrintAgent.exe في فولدر النسخة وسيبه شغال، وبعدين اربط تاني.'));
      window.loadPrintAgent();
      return;
    }
    // Ask the running agent for its current code first: the code he reads in a
    // file or a window can belong to a copy that is not the one answering.
    let code = '';
    try {
      const live = await window.PrintAgent.pairCode();
      if (live && live.paired) {
        showToast(agentT('This computer is already paired with the print agent.', 'الكمبيوتر ده مربوط بالفعل ببرنامج الطباعة.'));
        window.loadPrintAgent();
        window.detectPrintersForAgent();
        return;
      }
      if (live && live.code) code = String(live.code);
    } catch (e) { /* older agent: fall back to asking for the code */ }
    if (!code) {
      code = prompt(agentT('Type the 6-digit pairing code shown in the print agent window on this computer:',
        'اكتب كود الربط (٦ أرقام) اللي ظاهر في نافذة برنامج الطباعة على الكمبيوتر ده:')) || '';
    }
    if (!code) return;
    try {
      await window.PrintAgent.pair(code, 'admin screen');
      showToast(agentT('✅ This computer is paired with the print agent.', '✅ الكمبيوتر ده اتربط ببرنامج الطباعة.'));
      window.loadPrintAgent();
      window.detectPrintersForAgent();
    } catch (e) {
      window.loadPrintAgent();
      const wrongCode = String(e && e.message || '').toLowerCase().indexOf('code') !== -1;
      showToast(wrongCode
        ? agentT('⚠️ Pairing failed: ' + e.message, '⚠️ الكود غلط. شوف الكود الحالي في نافذة برنامج الطباعة واكتبه تاني.')
        : agentT('⚠️ Pairing failed: ' + e.message, '⚠️ الربط فشل: برنامج الطباعة مش شغال على الكمبيوتر ده.'));
    }
  };

  function printerOptions(selected) {
    const list = window.__agentPrinters || [];
    let html = '<option value="">' + agentT('(no printer)', '(بدون طابعة)') + '</option>';
    list.forEach(function (p) {
      html += '<option value="' + agentEsc(p.name) + '"' + (p.name === selected ? ' selected' : '') + '>' + agentEsc(p.name) + '</option>';
    });
    if (selected && !list.some(function (p) { return p.name === selected; })) {
      html += '<option value="' + agentEsc(selected) + '" selected>' + agentEsc(selected) + ' (not found now)</option>';
    }
    return html;
  }
  // Builds the printer card from the saved map. It renders even when the list of
  // Windows printers is empty, so a refresh shows the saved choice instead of
  // an empty box waiting for someone to press a button.
  window.renderPrinterMapping = function (printers, note) {
    const box = document.getElementById('printAgentMapping');
    if (!box || !window.PrintAgent) return;
    window.__agentPrinters = Array.isArray(printers) ? printers : [];
    const map = window.PrintAgent.getMap();
    box.innerHTML = (note ? '<p class="text-xs text-rose-600">' + agentEsc(note) + '</p>' : '') +
      '<label class="block text-xs font-bold text-slate-500 uppercase mb-1">' + agentT('Cashier printer (receipt, pre-bill and invoice)', 'طابعة الكاشير (الإيصال والفاتورة المبدئية والفاتورة)') + '</label>' +
      '<select id="agentPrinterReceipt" class="w-full md:w-64 p-2 border border-slate-200 rounded-lg bg-white text-sm outline-none">' + printerOptions(map.receipt || '') + '</select>' +
      '<label class="flex items-center gap-2 pt-2 text-sm text-slate-700"><input type="checkbox" id="agentDrawerOnPrint" class="w-4 h-4"' + (map.drawerOnPrint === false ? '' : ' checked') + ' /> ' + agentT('Open the cash drawer when a receipt prints', 'افتح درج الكاشير مع طباعة الإيصال') + '</label>' +
      '<p class="text-xs text-slate-500">' + agentT('The drawer must be plugged into the printer drawer port (RJ11) and the printer must accept ESC/POS commands. Kitchen tickets never open it.', 'الدرج لازم يكون متوصل في مخرج الدرج في الطابعة (RJ11) والطابعة تقبل أوامر ESC/POS. تيكيت المطبخ مش بيفتح الدرج.') + '</p>' +
      '<div class="flex flex-wrap items-end gap-3 pt-2">' +
      '<label class="block text-xs font-bold text-slate-500 uppercase">' + agentT('Drawer pin', 'بين الدرج') +
      '<select id="agentDrawerPin" class="block mt-1 p-2 border border-slate-200 rounded-lg bg-white text-sm outline-none">' +
      '<option value="2"' + ((map.drawerPin === 5) ? '' : ' selected') + '>2</option>' +
      '<option value="5"' + (map.drawerPin === 5 ? ' selected' : '') + '>5</option>' +
      '</select></label>' +
      '<label class="block text-xs font-bold text-slate-500 uppercase">' + agentT('Printer IP (optional)', 'IP الطابعة (اختياري)') +
      '<input id="agentDrawerHost" type="text" dir="ltr" value="' + agentEsc(map.drawerHost || '') + '" placeholder="192.168.1.50" class="block mt-1 w-40 p-2 border border-slate-200 rounded-lg bg-white text-sm outline-none" /></label>' +
      '<button type="button" onclick="testCashDrawer()" class="px-3 py-1.5 border border-slate-200 hover:bg-slate-50 text-slate-700 font-bold rounded-lg text-xs">' + agentT('Open the drawer now', 'افتح الدرج دلوقتي') + '</button>' +
      '</div>' +
      '<p class="text-xs text-slate-500">' + agentT('Leave the IP empty and the pulse goes through the Windows printer queue. Fill it in and the pulse goes straight to the printer over the network, which works even when Windows uses the Generic / Text Only driver. Pin 2 is the usual one; try 5 if the drawer stays shut.', 'لو سيبت الـIP فاضي، أمر فتح الدرج بيروح عن طريق طابور الويندوز. لو كتبته، الأمر بيروح للطابعة مباشرة على الشبكة، وده بيشتغل حتى لو الويندوز مستخدم درايفر Generic / Text Only. البين الافتراضي 2، وجرّب 5 لو الدرج مفتحش.') + '</p>' +
      '<label class="block text-xs font-bold text-slate-500 uppercase mb-1 pt-3">' + agentT('Reports printer (A4 paper)', 'طابعة التقارير (ورق A4)') + '</label>' +
      '<select id="agentPrinterReport" class="w-full md:w-64 p-2 border border-slate-200 rounded-lg bg-white text-sm outline-none">' + printerOptions(map.reportPrinter || '') + '</select>' +
      '<label class="block text-xs font-bold text-slate-500 uppercase mb-1 pt-3">' + agentT('Reports output', 'طريقة إخراج التقارير') + '</label>' +
      '<select id="agentReportMode" class="w-full md:w-64 p-2 border border-slate-200 rounded-lg bg-white text-sm outline-none">' +
      '<option value="printer"' + ((map.reportMode || 'printer') === 'printer' ? ' selected' : '') + '>' + agentT('Print on the reports printer', 'طباعة على طابعة التقارير') + '</option>' +
      '<option value="pdf"' + (map.reportMode === 'pdf' ? ' selected' : '') + '>' + agentT('Save a PDF on this PC', 'حفظ PDF على الجهاز') + '</option>' +
      '</select>' +
      '<p class="text-xs text-slate-500">' + agentT('Reports print on their own A4 printer, or get saved as a PDF you can find later. Invoices print on the cashier printer above.', 'التقارير بتطبع على طابعة A4 لوحدها، أو بتتحفظ PDF تلاقيه بعدين. الفواتير بتطبع على طابعة الكاشير اللي فوق.') + '</p>' +
      '<div class="pt-2"><button type="button" onclick="testPrintAgent()" class="px-3 py-1.5 border border-slate-200 hover:bg-slate-50 text-slate-700 font-bold rounded-lg text-xs">' + agentT('Print test page', 'اطبع صفحة اختبار') + '</button></div>';
    window.loadStations();
    // A printer picked in a list is a choice already made: save it right away,
    // so a refresh cannot lose a pick that was never followed by a Save button.
    const receiptSel = document.getElementById('agentPrinterReceipt');
    if (receiptSel) receiptSel.addEventListener('change', function () {
      window.savePrintMap({ receipt: receiptSel.value });
      if (window.statusFromPrintMap) window.statusFromPrintMap();
      showToast(agentT('✅ Saved: receipts print on ' + (receiptSel.value || 'no printer') + '.',
        '✅ اتحفظ: الإيصالات بتطبع على ' + (receiptSel.value || 'بدون طابعة') + '.'));
    });
    const reportSel = document.getElementById('agentPrinterReport');
    if (reportSel) reportSel.addEventListener('change', function () {
      window.savePrintMap({ reportPrinter: reportSel.value });
      showToast(agentT('✅ Saved: reports print on ' + (reportSel.value || 'no printer') + '.',
        '✅ اتحفظ: التقارير بتطبع على ' + (reportSel.value || 'بدون طابعة') + '.'));
    });
    const reportModeSel = document.getElementById('agentReportMode');
    if (reportModeSel) reportModeSel.addEventListener('change', function () {
      window.savePrintMap({ reportMode: reportModeSel.value });
    });
    const drawerEl = document.getElementById('agentDrawerOnPrint');
    if (drawerEl) drawerEl.addEventListener('change', function () {
      window.savePrintMap({ drawerOnPrint: !!drawerEl.checked });
    });
    const drawerPinEl = document.getElementById('agentDrawerPin');
    if (drawerPinEl) drawerPinEl.addEventListener('change', function () {
      window.savePrintMap({ drawerPin: drawerPinEl.value === '5' ? 5 : 2 });
    });
    const drawerHostEl = document.getElementById('agentDrawerHost');
    if (drawerHostEl) drawerHostEl.addEventListener('change', function () {
      window.savePrintMap({ drawerHost: drawerHostEl.value.trim() });
    });
  };

  /* Open the drawer once, with nothing else printed, so the setup is proved
     rather than assumed. */
  window.testCashDrawer = async function () {
    if (!window.PrintAgent) return;
    const hostEl = document.getElementById('agentDrawerHost');
    if (hostEl && window.savePrintMap) window.savePrintMap({ drawerHost: hostEl.value.trim() });
    const res = await window.PrintAgent.testDrawer();
    if (res && res.ok) {
      showToast(agentT(
        '✅ Drawer pulse sent' + (res.transport === 'escpos-tcp' ? ' to ' + res.host + ' over the network' : ' through the Windows printer queue') + '. If the drawer stayed shut, check its cable in the printer DK port and that the drawer has power.',
        '✅ أمر فتح الدرج اتبعت' + (res.transport === 'escpos-tcp' ? ' على ' + res.host + ' على الشبكة' : ' عن طريق طابور الويندوز') + '. لو الدرج مقفلش، اتأكد إن الكابل في بورت DK في ضهر الطابعة والدرج واخد كهربا.'));
      return;
    }
    const why = window.PrintAgent.explainDrawer ? window.PrintAgent.explainDrawer(res) : '';
    showToast('⚠️ ' + (why || agentT('The drawer pulse did not go out.', 'أمر فتح الدرج مابعتش.')));
  };

  window.detectPrintersForAgent = async function () {
    const box = document.getElementById('printAgentMapping');
    if (!box || !window.PrintAgent) return;
    window.__printersLoadedOnce = true;
    box.innerHTML = '<p class="text-xs text-slate-500">Looking for printers on this computer...</p>';
    let printers = [];
    try {
      printers = await window.PrintAgent.printers();
    } catch (e) {
      // 401 means the program is running but this browser lost its pairing token:
      // saying "not running" there sends the operator hunting for the wrong fault.
      const unpaired = !!(e && (e.status === 401 || (e.data && e.data.code === 'not-paired')));
      window.renderPrinterMapping([], unpaired
        ? agentT('This browser is not paired with the print program, so the printer list cannot be read. Press "Set up printing". The saved choices are below.',
          'المتصفح ده مش مربوط ببرنامج الطباعة، فمش قادر أقرأ قائمة الطابعات. اضغط "ظبط الطباعة". اختياراتك المحفوظة تحت.')
        : agentT('The print program is not running on this computer, so the printer list cannot be read. The saved choices are below.',
          'برنامج الطباعة مش شغال على الكمبيوتر ده، فمش قادر أقرأ قائمة الطابعات. اختياراتك المحفوظة تحت.'));
      return;
    }
    if (!printers.length) {
      window.renderPrinterMapping([], agentT('Windows reports no printers on this computer. Install the printer, then detect again.',
        'ويندوز مش شايف أي طابعة على الكمبيوتر ده. ركّب الطابعة وبعدين اكتشف تاني.'));
      return;
    }
    window.renderPrinterMapping(printers, '');
    showToast(agentT('Found ' + printers.length + ' printer(s) on this computer.', 'لقيت ' + printers.length + ' طابعة على الكمبيوتر ده.'));
  };
  window.addStationRow = function (name, printer) {
    const list = document.getElementById('station-list');
    if (!list) return;
    if (list.querySelector('p')) list.innerHTML = '';
    const row = document.createElement('div');
    row.className = 'flex flex-wrap items-center gap-2 station-row';
    row.innerHTML = '<input type="text" value="' + agentEsc(name || '') + '" placeholder="Station name, e.g. Bar" class="station-name w-40 p-2 border border-slate-200 rounded-lg bg-white text-sm outline-none" />' +
      '<select class="station-printer w-64 p-2 border border-slate-200 rounded-lg bg-white text-sm outline-none">' + printerOptions(printer || '') + '</select>' +
      '<button type="button" class="station-remove p-2 text-rose-500 hover:bg-rose-50 rounded-lg"><span class="material-symbols-outlined text-sm">delete</span></button>';
    row.querySelector('.station-remove').addEventListener('click', function () { row.remove(); });
    // Same reason as the cashier printer: a station's printer is saved as soon as
    // it is chosen, not only when the Save stations button is pressed.
    const persistStations = function () {
      const stations = {};
      document.querySelectorAll('.station-row').forEach(function (r) {
        const n = r.querySelector('.station-name');
        const p = r.querySelector('.station-printer');
        if (n && p && n.value.trim() && p.value) stations[n.value.trim()] = p.value;
      });
      window.savePrintMap({ stations: stations });
    };
    row.querySelector('.station-printer').addEventListener('change', persistStations);
    row.querySelector('.station-name').addEventListener('change', persistStations);
    list.appendChild(row);
  };

  window.loadStations = function () {
    const list = document.getElementById('station-list');
    if (!list) return;
    const names = stationNamesFromSettings();
    const map = (window.PrintAgent ? window.PrintAgent.getMap().stations : {}) || {};
    list.innerHTML = names.length ? '' : '<p class="text-xs text-slate-500">No stations yet. Detect printers above, then add a station for each printer.</p>';
    names.forEach(function (n) { window.addStationRow(n, map[n] || ''); });
    refreshMappingStationOptions();
    refreshMappingCategoryOptions();
  };
  function refreshMappingStationOptions() {
    const names = stationNamesFromSettings();
    document.querySelectorAll('.mapping-station').forEach(function (sel) {
      const current = sel.value;
      sel.innerHTML = '<option value="">-- Select Station --</option>' + names.map(function (n) {
        return '<option value="' + agentEsc(n) + '"' + (n === current ? ' selected' : '') + '>' + agentEsc(n) + '</option>';
      }).join('');
    });
  }

  window.saveStations = function () {
    const names = [];
    const stations = {};
    document.querySelectorAll('.station-row').forEach(function (row) {
      const nameEl = row.querySelector('.station-name');
      const printerEl = row.querySelector('.station-printer');
      const name = nameEl ? nameEl.value.trim() : '';
      if (!name) return;
      if (names.indexOf(name) === -1) names.push(name);
      if (printerEl && printerEl.value) stations[name] = printerEl.value;
    });
    const existing = window.EnhancedSecurity?.getSecureData('shop_settings') || {};
    const receiptSel = document.getElementById('agentPrinterReceipt');
    const receipt = receiptSel ? receiptSel.value : ((window.PrintAgent ? window.PrintAgent.getMap().receipt : '') || '');
    const drawerEl = document.getElementById('agentDrawerOnPrint');
    const drawerOnPrint = drawerEl ? !!drawerEl.checked : (window.PrintAgent ? window.PrintAgent.drawerOnPrint() : true);
    const drawerPinEl = document.getElementById('agentDrawerPin');
    const drawerPin = drawerPinEl && drawerPinEl.value === '5' ? 5 : 2;
    const drawerHostEl = document.getElementById('agentDrawerHost');
    const drawerHost = drawerHostEl ? drawerHostEl.value.trim() : ((window.PrintAgent ? window.PrintAgent.getMap().drawerHost : '') || '');
    const reportSel = document.getElementById('agentPrinterReport');
    const reportModeSel = document.getElementById('agentReportMode');
    const reportPrinter = reportSel ? reportSel.value : ((window.PrintAgent ? window.PrintAgent.getMap().reportPrinter : '') || '');
    const reportMode = reportModeSel ? reportModeSel.value : ((window.PrintAgent ? window.PrintAgent.getMap().reportMode : '') || 'printer');
    const updated = Object.assign({}, existing, { stationNames: names, agentPrinters: { receipt: receipt, stations: stations, drawerOnPrint: drawerOnPrint, drawerPin: drawerPin, drawerHost: drawerHost, reportPrinter: reportPrinter, reportMode: reportMode } });
    if (window.EnhancedSecurity?.storeSecureData) window.EnhancedSecurity.storeSecureData('shop_settings', updated);
    if (window.PrintAgent) {
      const m = window.PrintAgent.getMap();
      m.stations = stations;
      m.receipt = receipt;
      m.drawerOnPrint = drawerOnPrint;
      m.drawerPin = drawerPin;
      m.drawerHost = drawerHost;
      m.reportPrinter = reportPrinter;
      m.reportMode = reportMode;
      window.PrintAgent.setMap(m);
    }
    refreshMappingStationOptions();
    showToast(agentT('✅ Stations and their printers saved for this computer.', '✅ المحطات وطابعاتها اتحفظت للكمبيوتر ده.'));
  };

  window.saveAgentPrinterMap = window.saveStations;

  window.testPrintAgent = async function () {
    if (!window.PrintAgent) return;
    const sel = document.getElementById('agentPrinterReceipt');
    const printer = (sel && sel.value) || (window.PrintAgent.getMap().receipt || '');
    if (!printer) { showToast(agentT('⚠️ Set up printing first.', '⚠️ اضغط "ظبط الطباعة" الأول.')); return; }
    try {
      await window.PrintAgent.testPrint(printer);
      showToast(agentT('🖨️ Test page sent to ' + printer + '.', '🖨️ صفحة الاختبار اتبعتت لـ ' + printer + '.'));
    } catch (e) {
      showToast(agentT('⚠️ The test page did not print: ', '⚠️ صفحة الاختبار مطبعتش: ') + e.message);
    }
  };

  // ─── Admin > Printing: one job, one button, three steps ──────────────
  window.savePrintMap = function (patch) {
    const existing = window.EnhancedSecurity?.getSecureData('shop_settings') || {};
    const next = Object.assign({}, existing.agentPrinters || {}, patch || {});
    const updated = Object.assign({}, existing, { agentPrinters: next });
    if (window.EnhancedSecurity?.storeSecureData) window.EnhancedSecurity.storeSecureData('shop_settings', updated);
    if (window.PrintAgent) {
      const m = window.PrintAgent.getMap();
      Object.keys(next).forEach(function (k) {
        if (k === 'stations') { m.stations = next.stations; } else { m[k] = next[k]; }
      });
      window.PrintAgent.setMap(m);
    }
    return next;
  };

  // The print program is installed per PC, so a new till needs the file itself.
  // One stable address, refreshed by every print-agent release.
  /* One file: the setup exe installs itself, starts the tray and starts with
   * Windows. The zip is still on the release page for anyone who wants the
   * manual route, but nobody should have to find a .bat inside a folder. */
  var PRINT_AGENT_DOWNLOAD_URL = 'https://github.com/itqansolutions/tashgheel-restaurants-online/releases/latest/download/Tashgheel-Print-Setup.exe';
  /* The button always fetches the newest release, so the number on the card must
   * not go stale. It is shown from this constant first and corrected from the
   * release itself when GitHub answers; a till that is offline or rate limited
   * still sees a true number, just possibly one release behind. Change this line
   * when a release ships. */
  var PRINT_AGENT_VERSION = '0.3.27';
  var PRINT_AGENT_RELEASE_API = 'https://api.github.com/repos/itqansolutions/tashgheel-restaurants-online/releases/latest';

  window.renderPrintingCard = function () {
    const simple = document.getElementById('printingSimple');
    const actions = document.getElementById('advancedAgentActions');
    const summary = document.getElementById('advancedSummary');
    const map = window.PrintAgent ? window.PrintAgent.getMap() : {};
    if (simple && !document.getElementById('setupPrintingBtn')) {
      const row = document.createElement('div');
      row.className = 'flex flex-wrap items-center gap-2 shrink-0';
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.id = 'setupPrintingBtn';
      btn.className = 'px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-lg text-sm transition-all active:scale-95';
      btn.textContent = agentT('Set up printing', 'ظبط الطباعة');
      btn.addEventListener('click', function () { window.setupPrinting(); });
      row.appendChild(btn);
      const test = document.createElement('button');
      test.type = 'button';
      test.className = 'px-3 py-1.5 border border-slate-200 hover:bg-slate-50 text-slate-700 font-bold rounded-lg text-xs transition-all active:scale-95';
      test.textContent = agentT('Print a test page', 'اطبع صفحة اختبار');
      test.addEventListener('click', function () { window.testPrintAgent(); });
      row.appendChild(test);
      simple.appendChild(row);
    }
    // The download sits in the simple card on purpose: a PC that has never had
    // the helper is exactly the PC where this is the only thing to press.
    if (simple && !document.getElementById('printAgentDownload')) {
      const card = document.createElement('div');
      card.className = 'w-full rounded-xl border border-blue-100 bg-blue-50 p-3 mt-3 flex flex-col gap-2';

      const head = document.createElement('div');
      head.className = 'flex items-center gap-2';
      const headIcon = document.createElement('span');
      headIcon.className = 'material-symbols-outlined text-blue-600 text-xl';
      headIcon.textContent = 'print';
      head.appendChild(headIcon);
      const title = document.createElement('span');
      title.className = 'font-bold text-slate-800 text-sm';
      title.textContent = agentT('The print program', 'برنامج الطباعة');
      head.appendChild(title);
      const pill = document.createElement('span');
      pill.id = 'printAgentVersion';
      pill.className = 'px-2 py-0.5 rounded-full bg-white border border-blue-100 font-bold text-slate-600';
      pill.style.fontSize = '11px';
      pill.textContent = agentT('version ', 'الإصدار ') + PRINT_AGENT_VERSION;
      head.appendChild(pill);
      card.appendChild(head);

      const what = document.createElement('p');
      what.className = 'text-xs text-slate-600 leading-relaxed';
      what.style.textAlign = 'start';
      what.textContent = agentT(
        'Installs itself on this PC, starts with Windows, sits next to the clock in the tray, and pairs this till with the printer.',
        'بينزّل نفسه على الكمبيوتر ده، بيفتح لوحده مع ويندوز، أيقونته جنب الساعة، وبيوصل الكاشير بالطابعة.');
      card.appendChild(what);

      const link = document.createElement('a');
      link.id = 'printAgentDownload';
      link.href = PRINT_AGENT_DOWNLOAD_URL;
      link.setAttribute('download', '');
      /* A new tab on purpose: on a till, the download must never replace the page
       * that is in the middle of a shift. */
      link.target = '_blank';
      link.rel = 'noopener';
      link.className = 'inline-flex items-center justify-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-lg text-sm transition-all active:scale-95 w-fit';
      const dlIcon = document.createElement('span');
      dlIcon.className = 'material-symbols-outlined text-base';
      dlIcon.textContent = 'download';
      link.appendChild(dlIcon);
      link.appendChild(document.createTextNode(agentT('Download the print program', 'تحميل برنامج الطباعة')));
      card.appendChild(link);

      const hint = document.createElement('p');
      hint.className = 'text-slate-500 leading-relaxed';
      hint.style.fontSize = '11px';
      hint.style.textAlign = 'start';
      hint.textContent = agentT(
        'If Windows shows the blue box, press More info then Run anyway. When it finishes, press "Set up printing".',
        'لو ويندوز طلّع الرسالة الزرقاء: اضغط More info ثم Run anyway. لما يخلص، اضغط "ظبط الطباعة".');
      card.appendChild(hint);

      simple.appendChild(card);

      // The newest release, when GitHub answers. Never blocks the card.
      try {
        const ctrl = new AbortController();
        const t = setTimeout(function () { ctrl.abort(); }, 4000);
        fetch(PRINT_AGENT_RELEASE_API, { cache: 'no-store', signal: ctrl.signal })
          .then(function (r) { clearTimeout(t); return r.ok ? r.json() : null; })
          .then(function (rel) {
            const tag = rel && rel.tag_name ? String(rel.tag_name).replace(/^print-agent-/, '') : '';
            if (!tag) return;
            const el = document.getElementById('printAgentVersion');
            if (el) el.textContent = agentT('version ', 'الإصدار ') + tag;
          })
          .catch(function () { clearTimeout(t); });
      } catch (e) { /* the constant above stands */ }
    }
    if (summary) summary.textContent = agentT('Advanced options', 'خيارات متقدمة');
    if (actions && !actions.dataset.ready) {
      actions.dataset.ready = '1';
      const mk = function (labelEn, labelAr, fn, primary) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = primary
          ? 'px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-lg text-xs transition-all active:scale-95'
          : 'px-3 py-1.5 border border-slate-200 hover:bg-slate-50 text-slate-700 font-bold rounded-lg text-xs transition-all active:scale-95';
        b.textContent = agentT(labelEn, labelAr);
        b.addEventListener('click', fn);
        return b;
      };
      actions.appendChild(mk('Find the printers again', 'اكتشف الطابعات تاني', function () { window.detectPrintersForAgent(); }));
      actions.appendChild(mk('Save the printer choices', 'احفظ اختيارات الطابعات', function () { window.saveStations(); }, true));
      actions.appendChild(mk('Pair this computer again', 'اربط الكمبيوتر ده تاني', function () { window.pairPrintAgent(); }));
      actions.appendChild(mk('More than one kitchen printer', 'أكتر من طابعة مطبخ', function () {
        const card = document.getElementById('advancedKitchenCard');
        if (card) { card.classList.remove('hidden'); card.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
      }));
    }
  };

  window.setupPrinting = async function () {
    if (!window.PrintAgent) {
      setAgentStatus(agentT('The print client did not load. Reload this page and try again.',
        'عميل الطباعة مش محمّل. أعد تحميل الصفحة وجرب تاني.'), false);
      return;
    }
    setAgentStatus(agentT('Checking this computer...', 'بيفحص الكمبيوتر ده...'), false);
    let h = null;
    try { h = await window.PrintAgent.health(); } catch (e) { h = null; }
    if (!h || h.status !== 'ok') {
      setAgentStatus(agentT('The print helper is not running. Open "Tashgheel Print Agent" from the Start menu, then press the button again.',
        'برنامج الطباعة مش شغال. افتح "Tashgheel Print Agent" من قائمة ابدأ وبعدين اضغط الزرار تاني.'), false);
      return;
    }
    if (!h.paired) {
      setAgentStatus(agentT('Pairing this computer...', 'بيربط الكمبيوتر ده...'), false);
      try {
        const live = await window.PrintAgent.pairCode();
        if (live && live.code) await window.PrintAgent.pair(String(live.code), 'admin setup');
      } catch (e) { /* fall through to the check below */ }
      try { h = await window.PrintAgent.health(); } catch (e) { h = null; }
      if (!h || !h.paired) {
        setAgentStatus(agentT('The pairing did not finish. Press the button once more.',
          'الربط مكملش. اضغط الزرار مرة كمان.'), false);
        return;
      }
    }
    let printers = [];
    try { printers = await window.PrintAgent.printers(); } catch (e) { printers = []; }
    if (!printers.length) {
      setAgentStatus(agentT('Windows shows no printer on this computer. Add the printer in Windows, then press the button again.',
        'ويندوز مش شايف أي طابعة على الكمبيوتر ده. ضيف الطابعة من ويندوز وبعدين اضغط الزرار تاني.'), false);
      return;
    }
    window.__agentPrinters = printers;
    const map = window.PrintAgent.getMap();
    const pick = function () {
      const d = printers.filter(function (p) { return p && (p.default === true || p.isDefault === true); })[0];
      return (d || printers[0]).name;
    };
    const patch = {};
    if (!map.receipt) patch.receipt = pick();
    if (!map.reportPrinter) patch.reportPrinter = pick();
    if (!map.reportMode) patch.reportMode = 'printer';
    if (map.drawerOnPrint === undefined) patch.drawerOnPrint = true;
    if (Object.keys(patch).length) window.savePrintMap(patch);
    const m2 = window.PrintAgent.getMap();
    setAgentStatus(agentT('Silent printing is working on this computer. Receipts go to ' + m2.receipt + '.',
      'الطباعة الصامتة شغالة على الكمبيوتر ده. الإيصالات بتروح على ' + m2.receipt + '.'), true);
    try { window.detectPrintersForAgent(); } catch (e) {}
    showToast(agentT('✅ Printing is set up. Print a test page to be sure.', '✅ الطباعة اتظبطت. اطبع صفحة اختبار تتأكد.'));
  };

  // === Shift History ===
  window.loadShiftHistory = async function() {
    const tableBody = document.getElementById('shift-history-table-body');
    if (!tableBody) return;

    try {
      tableBody.innerHTML = `
        <tr>
          <td colspan="9" class="px-4 py-8 text-center text-slate-400">Loading shift history...</td>
        </tr>
      `;

      const shifts = await window.apiFetch('/shifts/history');
      if (!shifts || shifts.length === 0) {
        tableBody.innerHTML = `
          <tr>
            <td colspan="9" class="px-4 py-8 text-center text-slate-400">No shifts found in history.</td>
          </tr>
        `;
        return;
      }

      tableBody.innerHTML = '';
      shifts.forEach(shift => {
        // Dates follow the UI language: Arabic digits and no English AM/PM in the Arabic screen.
        const dateLocale = (localStorage.getItem('pos_language') || 'en') === 'ar' ? 'ar-EG' : undefined;
        const openedDate = new Date(shift.openedAt).toLocaleString(dateLocale);
        const closedDate = shift.closedAt ? new Date(shift.closedAt).toLocaleString(dateLocale) : '<span class="px-2 py-0.5 rounded-full bg-green-100 text-green-700 text-[10px] font-bold uppercase">Active</span>';
        
        const opening = parseFloat(shift.openingCash || 0).toFixed(2);
        const expected = parseFloat(shift.expectedCash || 0).toFixed(2);
        const actual = shift.closedAt ? parseFloat(shift.closingCash || 0).toFixed(2) : '-';
        
        let diffHtml = '-';
        if (shift.closedAt) {
          const diff = parseFloat(shift.difference || 0);
          if (diff === 0) {
            diffHtml = `<span class="text-green-600 font-semibold">0.00</span>`;
          } else if (diff > 0) {
            diffHtml = `<span class="text-green-600 font-semibold">+${diff.toFixed(2)}</span>`;
          } else {
            diffHtml = `<span class="text-red-600 font-semibold">${diff.toFixed(2)}</span>`;
          }
        }

        const cashierName = shift.cashier?.fullName || shift.cashier?.username || 'Unknown';
        const notes = shift.notes || '';

        const row = document.createElement('tr');
        row.className = "hover:bg-slate-50 transition-colors";
        row.innerHTML = `
          <td class="px-4 py-3 font-semibold text-slate-800">${cashierName}</td>
          <td class="px-4 py-3 whitespace-nowrap">${openedDate}</td>
          <td class="px-4 py-3 whitespace-nowrap">${closedDate}</td>
          <td class="px-4 py-3 text-right font-mono">${opening}</td>
          <td class="px-4 py-3 text-right font-mono">${expected}</td>
          <td class="px-4 py-3 text-right font-mono">${actual}</td>
          <td class="px-4 py-3 text-right font-mono">${diffHtml}</td>
          <td class="px-4 py-3 max-w-[200px] truncate" title="${notes}">${notes}</td>
          <td class="px-4 py-3 text-center">
            <button type="button" onclick="openShiftReport('${shift.id}')"
              class="text-[11px] font-bold px-2.5 py-1 rounded-lg bg-blue-50 text-blue-700 hover:bg-blue-100 whitespace-nowrap">تقرير</button>
          </td>
        `;
        tableBody.appendChild(row);
      });
    } catch (e) {
      console.error('Failed to load shift history:', e);
      tableBody.innerHTML = `
        <tr>
          <td colspan="9" class="px-4 py-8 text-center text-rose-500 font-semibold">Failed to load shifts: ${e.message}</td>
        </tr>
      `;
    }
  };

  /* === Shift report ===
   * A shift is its own unit: the report covers the whole window from opening to
   * closing, whatever the calendar day. Sales come from the server by shift id, so a
   * receipt rung after midnight is in this shift and in no other. */
  const shiftReportState = { summary: null };

  const shiftReportText = (en, ar) => ((localStorage.getItem('pos_language') || 'en') === 'ar' ? ar : en);
  const shiftMoney = (v) => (Number(v) || 0).toFixed(2);
  const shiftWhen = (iso) => iso ? new Date(iso).toLocaleString((localStorage.getItem('pos_language') || 'en') === 'ar' ? 'ar-EG' : undefined) : '—';

  window.closeShiftReport = function () {
    const modal = document.getElementById('shiftReportModal');
    if (modal) { modal.classList.add('hidden'); modal.classList.remove('flex'); }
  };

  window.openShiftReport = async function (shiftId) {
    const modal = document.getElementById('shiftReportModal');
    const body = document.getElementById('shiftReportBody');
    const windowLine = document.getElementById('shiftReportWindow');
    if (!modal || !body) return;
    modal.classList.remove('hidden');
    modal.classList.add('flex');
    body.innerHTML = `<p class="text-sm text-slate-400">${shiftReportText('Loading…', 'جارِ التحميل…')}</p>`;
    if (windowLine) windowLine.textContent = '';
    try {
      const summary = await window.apiFetch('/shifts/' + shiftId + '/summary');
      if (!summary || !summary.totals) throw new Error(shiftReportText('The shift report is unavailable', 'تقرير الوردية مش متاح'));
      shiftReportState.summary = summary;
      const t = summary.totals;
      const w = summary.window;
      const cashier = (summary.shift.cashier && (summary.shift.cashier.fullName || summary.shift.cashier.username)) || '—';
      if (windowLine) {
        windowLine.textContent = shiftReportText(
          `Opened ${shiftWhen(w.openedAt)} → ${w.open ? 'still open' : 'closed ' + shiftWhen(w.closedAt)} · ${w.hours} h · cashier ${cashier}`,
          `من ${shiftWhen(w.openedAt)} إلى ${w.open ? 'لسه مفتوحة' : shiftWhen(w.closedAt)} · ${w.hours} ساعة · الكاشير ${cashier}`
        );
      }
      const stat = (label, value, tone) => `<div class="rounded-lg border border-slate-200 p-3">
          <div class="text-[10px] font-bold text-slate-500 mb-1">${label}</div>
          <div class="text-lg font-black ${tone || 'text-slate-800'}">${value}</div>
        </div>`;
      const salesRows = (summary.sales || []).map(s => `<tr class="border-b border-slate-100">
          <td class="py-1.5 px-2 font-mono">${s.receiptNo || '—'}</td>
          <td class="py-1.5 px-2 whitespace-nowrap">${shiftWhen(s.date)}</td>
          <td class="py-1.5 px-2">${s.orderType || ''}${s.tableName ? ' · ' + s.tableName : ''}</td>
          <td class="py-1.5 px-2">${s.method || ''}</td>
          <td class="py-1.5 px-2">${s.cashier || ''}</td>
          <td class="py-1.5 px-2 text-center ${s.status === 'finished' ? 'text-emerald-700' : 'text-rose-600'}">${s.status === 'finished' ? shiftReportText('done', 'مكتملة') : (s.status === 'void' ? shiftReportText('void', 'ملغية') : shiftReportText('returned', 'مرتجعة'))}</td>
          <td class="py-1.5 px-2 text-left font-mono">${shiftMoney(s.total)}</td>
        </tr>`).join('');
      const dayRows = (summary.byDay || []).map(d => `<tr class="border-b border-slate-100">
          <td class="py-1 px-2 font-mono">${d.date}</td>
          <td class="py-1 px-2 text-center">${d.salesCount}</td>
          <td class="py-1 px-2 text-center">${d.voidCount}</td>
          <td class="py-1 px-2 text-left font-mono">${shiftMoney(d.total)}</td>
        </tr>`).join('');
      body.innerHTML = `
        <div class="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-4">
          ${stat(shiftReportText('Shift sales', 'مبيعات الوردية'), shiftMoney(t.totalSales), 'text-emerald-700')}
          ${stat(shiftReportText('Receipts', 'عدد الفواتير'), t.salesCount)}
          ${stat(shiftReportText('Cash', 'نقدي'), shiftMoney(t.cashTotal))}
          ${stat(shiftReportText('Card', 'بطاقة'), shiftMoney(t.cardTotal))}
          ${stat(shiftReportText('Mobile', 'موبايل'), shiftMoney(t.mobileTotal))}
          ${stat(shiftReportText('Delivery apps', 'تطبيقات التوصيل'), shiftMoney((t.talabatCashTotal || 0) + (t.talabatVisaTotal || 0)))}
          ${stat(shiftReportText('Cash expenses', 'مصروفات نقدية'), shiftMoney(t.cashExpenses))}
          ${stat(shiftReportText('Expected drawer', 'المتوقع في الدرج'), shiftMoney(t.expectedCash), 'text-blue-700')}
          ${summary.shift.closedAt ? stat(shiftReportText('Counted drawer', 'العدّ الفعلي'), shiftMoney(summary.shift.closingCash)) : ''}
          ${summary.shift.closedAt ? stat(shiftReportText('Difference', 'الفرق'), shiftMoney(summary.shift.difference), Math.abs(Number(summary.shift.difference) || 0) < 0.005 ? 'text-emerald-700' : 'text-rose-600') : ''}
          ${stat(shiftReportText('Voided', 'ملغية'), `${t.voidsCount} · ${shiftMoney(t.voidsValue)}`, 'text-rose-600')}
          ${stat(shiftReportText('Opening cash', 'النقدية الافتتاحية'), shiftMoney(summary.shift.openingCash))}
        </div>
        <p class="text-[11px] text-slate-500 mb-3">${shiftReportText(
          'Every receipt rung between opening and closing is in this shift. Midnight does not split it and does not move a receipt to another day.',
          'كل فاتورة اتضربت بين فتح الوردية وقفلها محسوبة هنا. نص الليل مش بيقسمها ومش بينقل فاتورة ليوم تاني.')}</p>
        <h3 class="font-bold text-sm text-slate-700 mb-1">${shiftReportText('The shift by day (for reading only)', 'توزيع الوردية على الأيام (للعرض فقط)')}</h3>
        <table class="w-full text-xs mb-4">
          <thead><tr class="bg-slate-50 text-slate-500"><th class="py-1 px-2 text-right">${shiftReportText('Day', 'اليوم')}</th><th class="py-1 px-2">${shiftReportText('Receipts', 'فواتير')}</th><th class="py-1 px-2">${shiftReportText('Voided', 'ملغية')}</th><th class="py-1 px-2 text-left">${shiftReportText('Total', 'الإجمالي')}</th></tr></thead>
          <tbody>${dayRows || `<tr><td colspan="4" class="py-2 px-2 text-slate-400">${shiftReportText('No receipts in this shift', 'مفيش فواتير في الوردية دي')}</td></tr>`}</tbody>
        </table>
        <h3 class="font-bold text-sm text-slate-700 mb-1">${shiftReportText('Receipts in the shift', 'فواتير الوردية')}</h3>
        <table class="w-full text-xs">
          <thead><tr class="bg-slate-50 text-slate-500">
            <th class="py-1 px-2 text-right">${shiftReportText('No.', 'رقم')}</th>
            <th class="py-1 px-2 text-right">${shiftReportText('Time', 'الوقت')}</th>
            <th class="py-1 px-2 text-right">${shiftReportText('Type', 'النوع')}</th>
            <th class="py-1 px-2 text-right">${shiftReportText('Method', 'الطريقة')}</th>
            <th class="py-1 px-2 text-right">${shiftReportText('Cashier', 'الكاشير')}</th>
            <th class="py-1 px-2">${shiftReportText('Status', 'الحالة')}</th>
            <th class="py-1 px-2 text-left">${shiftReportText('Total', 'الإجمالي')}</th>
          </tr></thead>
          <tbody>${salesRows || `<tr><td colspan="7" class="py-2 px-2 text-slate-400">${shiftReportText('No receipts in this shift', 'مفيش فواتير في الوردية دي')}</td></tr>`}</tbody>
        </table>`;
    } catch (e) {
      body.innerHTML = `<p class="text-sm text-rose-600 font-semibold">${e.message}</p>`;
    }
  };

  /* The paper the cashier hands over, in the order Ali asked for: sales broken down by
   * how they were paid, then the expenses of the shift whatever they were paid with,
   * then the discounts, the net, the order count and the cancelled count. The drawer
   * section underneath is what the counted cash is reconciled against and stays as it
   * was. Net sales and the expected drawer are two different figures on purpose: one is
   * what the shift earned, the other is what should be in the box. */
  window.printShiftReport = function () {
    const summary = shiftReportState.summary;
    if (!summary || !summary.totals) return;
    const t = summary.totals;
    const w = summary.window;
    const ar = (localStorage.getItem('pos_language') || 'en') === 'ar';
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
    if (window.printHtml) window.printHtml(html, { kind: 'report', title: L('Shift closing report', 'تقرير إغلاق وردية') });
    else { const win = window.open('', '_blank'); if (win) { win.document.write(html); win.print(); } }
  };

  // Initial Load
  if (window.apiFetch) {
    loadTaxes();
    loadShiftHistory();
  }
  loadPrinterMappings();
  loadPrintSettings();
  if (window.renderPrintingCard) window.renderPrintingCard();
  window.restorePrinterMap();
  loadStations();
  loadPrintAgent();
  // Shop settings land a moment after first paint; the account copy of the
  // printer choices can only be read once they do.
  window.addEventListener('SystemDataReady', function () {
    window.restorePrinterMap();
    if (typeof window.loadStations === 'function') window.loadStations();
    if (typeof window.loadPrintAgent === 'function') window.loadPrintAgent();
    // A row list drawn before the menu and the settings landed has an empty
    // category list and cannot show saved mappings; draw it again now.
    if (printerMappingsBuiltBeforeData) {
      printerMappingsBuiltBeforeData = false;
      window.loadPrinterMappings();
    } else {
      refreshMappingCategoryOptions();
    }
  });

});
