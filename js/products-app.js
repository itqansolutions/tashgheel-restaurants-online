// Locale-independent add-on category detection (see js/addon-category.js).
// Reuse the shared matcher when loaded; never re-declare it (a same-named top-level
// function overwrites the global and then delegates to itself -> infinite recursion).
var isAddonCategory = window.isAddonCategory || function (name) {
    return /add-?ons?|extras?|اضافات|اضافه/i.test(String(name || ''));
};
// Menu Management Logic (formerly Spare Parts)
// Uses db.js and EnhancedSecurity

const t = (key) => {
  const lang = localStorage.getItem('pos_language') || 'en';
  if (window.translations && window.translations[key]) {
    return window.translations[key][lang];
  }
  return key;
};

// products-app.js (Menu Management)
window.currentPage = 'menu';

// -- Modal language helpers -------------------------------------------------
// The item modal is bilingual in both directions: the Arabic UI shows Arabic
// only and the English UI shows English only. Static labels carry data-en /
// data-ar attributes; generated rows are rendered through M(en, ar).
function menuLangIsAr() {
  return (localStorage.getItem('pos_language') || 'en') === 'ar';
}
function M(en, ar) {
  return menuLangIsAr() ? ar : en;
}
window.applyProductModalLanguage = function () {
  const modal = document.getElementById('productModal');
  if (!modal) return;
  modal.querySelectorAll('[data-en]').forEach(function (el) {
    const value = menuLangIsAr() ? el.getAttribute('data-ar') : el.getAttribute('data-en');
    if (value !== null) el.textContent = value;
  });
  modal.querySelectorAll('[data-en-placeholder]').forEach(function (el) {
    const value = menuLangIsAr() ? el.getAttribute('data-ar-placeholder') : el.getAttribute('data-en-placeholder');
    if (value !== null) el.setAttribute('placeholder', value);
  });
  try { renderSizesTable(); } catch (e) {}
  try { renderRecipeSizeButtons(); } catch (e) {}
  try { renderSingleRecipeTable(); } catch (e) {}
  try { renderBundleItems(); } catch (e) {}
  try { updateItemTypeHint(); } catch (e) {}
  // The shared file-input control is built once, in whatever language the page
  // loaded in; relabel it so the image picker follows a language switch.
  const fileInput = document.getElementById('product-image-file');
  const wrap = fileInput && fileInput.nextElementSibling;
  if (wrap && wrap.classList.contains('file-input-ui')) {
    const choose = wrap.querySelector('button');
    const name = wrap.querySelector('span');
    if (choose) choose.textContent = menuLangIsAr() ? 'اختيار ملف' : 'Choose File';
    if (name) name.textContent = fileInput.files && fileInput.files[0]
      ? fileInput.files[0].name
      : (menuLangIsAr() ? 'لم يتم اختيار ملف' : 'No file chosen');
  }
};


function showToast(msg) {
  const div = document.createElement('div');
  div.innerText = msg;
  div.style.cssText = 'position:fixed;bottom:20px;right:20px;background:#333;color:#fff;padding:12px 24px;border-radius:8px;z-index:9999;box-shadow:0 4px 10px rgba(0,0,0,0.2);font-weight:bold;';
  document.body.appendChild(div);
  setTimeout(() => { div.style.transition = 'opacity 0.5s'; div.style.opacity = '0'; setTimeout(() => div.remove(), 500); }, 3000);
}

window.switchTab = function (tabName) {
  // Update button active state
  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.classList.remove('active', 'text-blue-600', 'border-blue-600');
    btn.classList.add('text-slate-500', 'border-transparent');
  });
  
  // Find current button by its onclick attribute prefix or exactly
  const btn = Array.from(document.querySelectorAll('.tab-btn')).find(b => b.getAttribute('onclick')?.includes(`'${tabName}'`));
  if (btn) {
    btn.classList.add('active', 'text-blue-600', 'border-blue-600');
    btn.classList.remove('text-slate-500', 'border-transparent');
  }

  // Scroll to section
  const section = document.getElementById(`section-${tabName}`);
  if (section) {
    section.scrollIntoView({ behavior: 'smooth', block: 'start' });
    
    // Pulse animation/effect to draw attention
    section.classList.add('ring-2', 'ring-blue-500/20');
    setTimeout(() => {
      section.classList.remove('ring-2', 'ring-blue-500/20');
    }, 1500);
  }
}

window.setItemType = function(type) {
  document.getElementById('product-type').value = type;
  
  const btns = {
    service: document.getElementById('type-service-btn'),
    simple: document.getElementById('type-simple-btn'),
    recipe: document.getElementById('type-recipe-btn'),
    bundle: document.getElementById('type-bundle-btn')
  };
  


  Object.keys(btns).forEach(k => {
    if (!btns[k]) return;
    if (k === type) {
      btns[k].className = 'py-2.5 px-3 rounded-md text-sm font-medium transition-all flex items-center justify-center gap-2 bg-blue-600 text-white shadow-sm';
    } else {
      btns[k].className = 'py-2.5 px-3 rounded-md text-sm font-medium transition-all flex items-center justify-center gap-2 bg-transparent text-slate-600 hover:text-slate-900 hover:bg-slate-50';
    }
  });

  updateItemTypeHint();

  // Show/Hide sections and update navigation tabs
  const inventorySection = document.getElementById('section-inventory');
  if (inventorySection) inventorySection.style.display = type === 'simple' ? 'block' : 'none';

  const recipeSection = document.getElementById('section-recipe');
  if (recipeSection) recipeSection.style.display = type === 'recipe' ? 'block' : 'none';
  
  const navInventory = document.getElementById('tab-nav-inventory');
  if (navInventory) navInventory.style.display = type === 'simple' ? 'block' : 'none';

  const navRecipe = document.getElementById('tab-nav-recipe');
  if (navRecipe) navRecipe.style.display = type === 'recipe' ? 'block' : 'none';

  const bundleSection = document.getElementById('bundle-section');
  if (bundleSection) bundleSection.style.display = type === 'bundle' ? 'block' : 'none';
  const recipeSizeStep = document.getElementById('recipe-size-step');
  if (recipeSizeStep) recipeSizeStep.style.display = (type === 'recipe' && document.getElementById('product-has-sizes').checked) ? 'block' : 'none';
  if (type === 'recipe') ensureRecipeSizeSelected();
  if (type === 'bundle') {
    const sizesCheck = document.getElementById('product-has-sizes');
    if (sizesCheck && sizesCheck.checked) { sizesCheck.checked = false; toggleSizesSection(); }
    loadBundleItemDropdown();
    renderBundleItems();
  }
}

function updateItemTypeHint() {
  const hintEl = document.getElementById('item-type-hint');
  if (!hintEl) return;
  const type = (document.getElementById('product-type') || {}).value || 'simple';
  const hints = {
    service: M('For services (e.g. delivery, setup). No recipe, no stock tracking.',
      'للخدمات (زي التوصيل أو التجهيز). مفيش وصفة ومفيش متابعة مخزون.'),
    simple: M('For pre-packaged items (e.g. bottled water). Direct stock tracking, manual cost.',
      'للأصناف الجاهزة (زي المياه). بيتابع مخزونها مباشرة، والتكلفة بتتكتب بإيدك.'),
    recipe: M('For cooked/prepared items (e.g. burgers, coffee). Cost comes from the recipe ingredients and stock is deducted from the raw materials.',
      'للأصناف اللي بتتحضر (زي البرجر والقهوة). التكلفة بتتحسب من مكونات الوصفة، والمخزون بيتخصم من الخامات.'),
    bundle: M('An offer/box: several items sold together at one price you set. Stock is deducted from the items inside the offer.',
      'عرض/بوكس: أكتر من صنف يتباعوا بسعر واحد تحدده أنت. المخزون بيتخصم من الأصناف اللي جوه العرض.')
  };
  hintEl.textContent = hints[type] || '';
}

// Keep a size selected whenever the item has sizes, so the recipe step always
// shows which size's recipe is being edited instead of a dead-end message.
function ensureRecipeSizeSelected() {
  const sizesToggle = document.getElementById('product-has-sizes');
  const hasSizes = !!(sizesToggle && sizesToggle.checked);
  if (!hasSizes || !currentSizes.length) { currentEditingSizeId = null; return; }
  const stillThere = currentSizes.some(function (s) { return String(s.id) === String(currentEditingSizeId); });
  if (!stillThere) {
    currentEditingSizeId = currentSizes[0].id;
    currentSingleRecipe = [...(currentSizes[0].recipe || [])];
  }
  renderRecipeSizeButtons();
  renderSingleRecipeTable();
}

window.editRecipeForSize = function (sizeId) {
  switchTab('recipe');
  // We need to trigger the size selection
  // Simulate click on the button generated by currentSizes
  // OR just set state and render.
  currentEditingSizeId = sizeId;
  const s = currentSizes.find(sz => sz.id == sizeId);
  if (s) {
    currentSingleRecipe = s.recipe || [];
    renderRecipeSizeButtons();
    renderSingleRecipeTable();
  }
}

// Category Inline Logic
window.toggleCategoryInput = function () {
  const div = document.getElementById('new-category-container');
  if (div) div.style.display = (div.style.display === 'none') ? 'flex' : 'none';
  document.getElementById('new-category-input').focus();
}

window.saveNewCategory = function () {
  const input = document.getElementById('new-category-input');
  const cat = input.value.trim();
  if (cat) {
    const categories = window.DB.getCategories();
    // Case insensitive check
    if (!categories.some(c => c.toLowerCase() === cat.toLowerCase())) {
      categories.push(cat);
      window.DB.saveCategories(categories);
      loadCategories();
      document.getElementById('product-category').value = cat;
      input.value = '';
      toggleCategoryInput();
    } else {
      alert('Category already exists');
    }
  }
}
// Removed legacy quickAddCategory

// ...

// FIXED: Add-ons Dropdown Logic
function loadAddonsDropdown() {
  const products = window.DB.getParts();
  // Filter products by Category name containing 'Add-on' or 'Extra' (case insensitive)
  const addonItems = products.filter(p => isAddonCategory(p.category));

  const select = document.getElementById('addon-select');
  if (!select) return;

  if (addonItems.length === 0) {
    select.innerHTML = '<option value="">No Add-ons found. Create items with category "Add-ons"</option>';
  } else {
    select.innerHTML = '<option value="">-- Select Add-on --</option>';
  }

  addonItems.forEach(item => {
    // Don't show if already in list
    if (allowedAddons.includes(item.id)) return;
    const opt = document.createElement('option');
    opt.value = item.id;
    opt.textContent = `${item.name} (${parseFloat(item.price).toFixed(2)})`;
    select.appendChild(opt);
  });
}

document.addEventListener("DOMContentLoaded", () => {
  // EnhancedSecurity.init() is now auto-handled by auth.js

  // REMOVED: Legacy session check - conflicts with web Cookie auth flow
  // The session is now validated server-side via HTTP-Only cookies.
  // auth.js -> resolveBranchAndStart handles auth checks.
  // if (!window.isSessionValid()) {
  //   window.location.href = 'index.html';
  //   return;
  // }

  loadProducts();
  loadCategories();

  const productForm = document.getElementById("product-form");
  if (productForm) {
    productForm.addEventListener("submit", handleAddProduct);
  }

  const categoryForm = document.getElementById("category-form");
  if (categoryForm) {
    categoryForm.addEventListener("submit", handleAddCategory);
  }

  const allowAllAddonsCheckbox = document.getElementById('allow-all-addons');
  if (allowAllAddonsCheckbox) {
    allowAllAddonsCheckbox.addEventListener('change', toggleAddonsContainer);
  }
});

// Load Menu Items
function loadProducts() {
  const products = window.DB.getParts();
  const tbody = document.getElementById("product-table-body");
  if (!tbody) return;
  tbody.innerHTML = "";

  // Keep defaults
  let categories = window.DB.getCategories();
  let categoriesChanged = false;

  if (categories.length === 0) {
    const defaults = ["Meals", "Drinks", "Desserts", "Appetizers", "Add-ons"];
    defaults.forEach(c => categories.push(c));
    categoriesChanged = true;
  } else if (!categories.some(c => (window.isAddonCategory ? window.isAddonCategory(c) : String(c).toLowerCase().includes('add-on')))) {
    // Ensure an add-ons bucket exists, in the menu's own language. A tenant that
    // already names it الإضافات must not get a second English "Add-ons" category.
    categories.push((localStorage.getItem('pos_language') || 'en') === 'ar' ? 'الإضافات' : 'Add-ons');
    categoriesChanged = true;
  }

  if (categoriesChanged) {
    window.DB.saveCategories(categories);
  }

  if (products.length === 0) {
    tbody.innerHTML = '<tr><td colspan="7" style="text-align:center;">No menu items found.</td></tr>';
    return;
  }

  products.forEach((p) => {
    const row = document.createElement("tr");
    row.className = "hover:bg-slate-50 transition-colors group";

    let calcCost = parseFloat(p.cost || 0);

    const imgHtml = p.image
      ? `<img src="${p.image}" class="w-10 h-10 rounded-lg object-cover border border-slate-200" onerror="this.src='https://via.placeholder.com/40?text=IMG'">`
      : `<div class="w-10 h-10 rounded-lg bg-slate-100 flex items-center justify-center text-slate-400"><span class="material-symbols-outlined text-[18px]">image_not_supported</span></div>`;

    row.innerHTML = `
          <td class="px-6 py-4">${imgHtml}</td>
          <td class="px-6 py-4 text-sm font-medium text-slate-600">${p.partNumber || '-'}</td>
          <td class="px-6 py-4">
              <div class="text-sm font-bold text-slate-800">${p.name}</div>
              ${p.hasSizes ? '<span class="text-[10px] bg-blue-100 text-blue-700 px-1.5 py-0.5 rounded border border-blue-200">Multiple Sizes</span>' : ''}
              ${(p.itemType === 'bundle' || p.type === 'bundle') ? `<span class="text-[10px] bg-indigo-100 text-indigo-700 px-1.5 py-0.5 rounded border border-indigo-200">عرض / ${(p.bundleItems || []).length} أصناف</span>` : ''}
          </td>
          <td class="px-6 py-4 text-sm text-slate-600">
              <span class="bg-slate-100 text-slate-600 px-2 py-1 rounded text-xs font-medium border border-slate-200">${p.category || 'Uncategorized'}</span>
          </td>
          <td class="px-6 py-4 text-right text-sm font-bold text-slate-800">${parseFloat(p.price || 0).toFixed(2)}</td>
          <td class="px-6 py-4 text-right text-sm text-slate-500">${calcCost.toFixed(2)}</td>
          <td class="px-6 py-4 text-center">
              <div class="flex items-center justify-center gap-2">
                  <button class="w-8 h-8 flex items-center justify-center bg-blue-50 text-blue-600 rounded-lg hover:bg-blue-100 transition-colors" onclick="editProduct(${p.id})" title="Edit">
                      <span class="material-symbols-outlined text-[18px]">edit</span>
                  </button>
                  <button class="w-8 h-8 flex items-center justify-center bg-amber-50 text-amber-600 rounded-lg hover:bg-amber-100 transition-colors" onclick="openRecipe(${p.id})" title="Recipe">
                      <span class="material-symbols-outlined text-[18px]">menu_book</span>
                  </button>
                  <button class="w-8 h-8 flex items-center justify-center bg-red-50 text-red-600 rounded-lg hover:bg-red-100 transition-colors" onclick="deleteProduct(${p.id})" title="Delete">
                      <span class="material-symbols-outlined text-[18px]">delete</span>
                  </button>
              </div>
          </td>
      `;
    tbody.appendChild(row);
  });
}

// Global Add-ons & Sizes State
let allowedAddons = []; // Array of Product IDs
// Option groups: { id, name, min, max, required, choices: [{ productId, priceDelta }] }
let currentOptionGroups = [];
let currentBundleItems = []; // [{ productId, sizeId, sizeName, qty }] for bundle/box products
let currentSizes = []; // { id: timestamp, name, price, cost: 0, recipe: [] }
let currentSingleRecipe = [];
let productEditSnapshot = null;
let currentEditingSizeId = null; // null = single/main product


function openProductModal() {
  productEditSnapshot = null;
  const form = document.getElementById('product-form');
  if (form) form.reset();

  document.getElementById('product-id').value = '';
  document.getElementById('productModalTitle').textContent = t('add_product') || 'Add Product';
  document.getElementById('product-image').value = '';
  renderProductImagePreview('');
  productImageStatus('');

  // Set default Item Type to 'simple'
  setItemType('simple');

  // Bundle Reset
  currentBundleItems = [];
  renderBundleItems();

  // Option groups Reset
  currentOptionGroups = [];
  renderOptionGroups();
  const groupNameInput = document.getElementById('option-group-name');
  if (groupNameInput) groupNameInput.value = '';

  // Addons Reset
  allowedAddons = [];
  const allowAllMsg = document.getElementById('allow-all-addons');
  if (allowAllMsg) allowAllMsg.checked = false;
  toggleAddonsContainer();
  loadAddonsDropdown();
  renderAllowedAddons();

  // Sizes Reset
  currentSizes = [];
  const hasSizesCheck = document.getElementById('product-has-sizes');
  if (hasSizesCheck) hasSizesCheck.checked = false;
  toggleSizesSection();
  renderSizesTable();

  // Single Recipe Reset
  currentSingleRecipe = [];
  loadSingleRecipeIngredientsDropdown();
  renderSingleRecipeTable();

  document.getElementById('productModalTitle').textContent = M('Add Product', 'إضافة صنف');
  applyProductModalLanguage();
  document.getElementById('productModal').style.display = 'flex';

  // Reset navigation active tab highlight
  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.classList.remove('active', 'text-blue-600', 'border-blue-600');
    btn.classList.add('text-slate-500', 'border-transparent');
  });
  const basicBtn = Array.from(document.querySelectorAll('.tab-btn')).find(b => b.getAttribute('onclick')?.includes("'basic'"));
  if (basicBtn) {
    basicBtn.classList.add('active', 'text-blue-600', 'border-blue-600');
    basicBtn.classList.remove('text-slate-500', 'border-transparent');
  }
}

function toggleSizesSection() {
  const sizesToggle = document.getElementById('product-has-sizes');
  const hasSizes = !!(sizesToggle && sizesToggle.checked);
  const sizeMode = document.getElementById('pricing-sizes-mode');
  const singleMode = document.getElementById('pricing-single-mode');
  const recipeSelector = document.getElementById('recipe-size-selector-container');
  const recipeSizeStep = document.getElementById('recipe-size-step');
  const itemType = (document.getElementById('product-type') || {}).value || 'simple';
  const msgDiv = document.getElementById('recipe-context-msg');

  if (sizeMode) sizeMode.style.display = hasSizes ? 'block' : 'none';
  if (singleMode) singleMode.style.display = hasSizes ? 'none' : 'block';

  if (hasSizes) {
    // Each size carries its own recipe. Pick the first one straight away so the
    // manager never lands on an empty table wondering where the recipe went.
    if (itemType === 'recipe') ensureRecipeSizeSelected();
    if (recipeSelector) recipeSelector.style.display = 'flex';
    if (recipeSizeStep) recipeSizeStep.style.display = itemType === 'recipe' ? 'block' : 'none';
    if (msgDiv) {
      if (itemType !== 'recipe') {
        msgDiv.style.display = 'none';
      } else {
        const sz = currentSizes.find(function (x) { return String(x.id) === String(currentEditingSizeId); });
        msgDiv.textContent = sz
          ? M('Editing the recipe of: ' + sz.name, 'بتعدل وصفة مقاس: ' + sz.name)
          : M('Add a size first, then give each size its own recipe.', 'ضيف مقاس الأول، وبعدها اكتب وصفة لكل مقاس.');
        msgDiv.style.display = 'block';
      }
    }
    if (currentSizes.length) renderRecipeSizeButtons();
  } else {
    currentEditingSizeId = null;
    if (recipeSelector) recipeSelector.style.display = 'none';
    if (recipeSizeStep) recipeSizeStep.style.display = 'none';
    if (msgDiv) {
      if (itemType === 'recipe') {
        msgDiv.textContent = M('Editing the recipe of the item itself (no sizes).', 'بتعدل وصفة الصنف نفسه (من غير مقاسات).');
        msgDiv.style.display = 'block';
      } else {
        msgDiv.style.display = 'none';
      }
    }
  }
}

function addSizeVariant() {
  const name = document.getElementById('size-name').value.trim();
  const code = document.getElementById('size-code').value.trim();
  const price = parseFloat(document.getElementById('size-price').value);
  const priceDineIn = parseFloat(document.getElementById('size-price-dinein').value) || undefined;
  const priceDelivery = parseFloat(document.getElementById('size-price-delivery').value) || undefined;

  if (!name || isNaN(price)) return alert(M('Enter the size name and price', 'اكتب اسم المقاس والسعر'));

  // Check for duplicate code
  const codeExists = currentSizes.some(s => s.code === code) || (window.DB.getParts().some(p => p.partNumber === code && p.id != document.getElementById('product-id').value));
  if (code && codeExists) return alert(M('This code is already used by another item', 'الكود ده مستخدم في صنف تاني'));

  currentSizes.push({
    id: Date.now(),
    name: name,
    code: code,
    price: price,
    priceDineIn: priceDineIn,
    priceDelivery: priceDelivery,
    cost: 0,
    recipe: []
  });

  document.getElementById('size-name').value = '';
  document.getElementById('size-code').value = '';
  document.getElementById('size-price').value = '';
  document.getElementById('size-price-dinein').value = '';
  document.getElementById('size-price-delivery').value = '';
  renderSizesTable();
  if ((document.getElementById('product-type') || {}).value === 'recipe') ensureRecipeSizeSelected();
}

function removeSizeVariant(index) {
  const removed = currentSizes[index];
  currentSizes.splice(index, 1);
  if (removed && String(removed.id) === String(currentEditingSizeId)) {
    currentEditingSizeId = null;
    currentSingleRecipe = [];
  }
  renderSizesTable();
  renderRecipeSizeButtons();
  if ((document.getElementById('product-type') || {}).value === 'recipe') ensureRecipeSizeSelected();
}

function renderSizesTable() {
  const tbody = document.getElementById('sizes-table-body');
  if (!tbody) return;
  tbody.innerHTML = '';
  const isRecipe = (document.getElementById('product-type') || {}).value === 'recipe';

  if (!currentSizes.length) {
    const tr = document.createElement('tr');
    tr.innerHTML = '<td colspan="8" class="px-4 py-6 text-center text-sm text-slate-400">' +
      M('No sizes yet. Type the size name and price in the last row, then press Add.', 'لسه مفيش مقاسات. اكتب اسم المقاس والسعر في السطر الأخير واضغط إضافة.') +
      '</td>';
    tbody.appendChild(tr);
    return;
  }

  currentSizes.forEach((s, idx) => {
    const tr = document.createElement('tr');
    const recipeCount = (s.recipe || []).length;
    const recipeCell = isRecipe
      ? `<button type="button" class="px-3 py-1.5 rounded-lg text-xs font-semibold ${recipeCount ? 'bg-blue-50 text-blue-700 hover:bg-blue-100' : 'bg-amber-50 text-amber-700 hover:bg-amber-100'}" onclick="editRecipeForSize('${s.id}')">${recipeCount ? M('Recipe', 'الوصفة') + ' (' + recipeCount + ')' : M('Add recipe', 'أضف وصفة')}</button>`
      : '<span class="text-xs text-slate-400">-</span>';
    tr.innerHTML = `
      <td class="px-4 py-3 font-medium text-slate-800">${s.name}</td>
      <td class="px-4 py-3 text-slate-600">${s.code || '-'}</td>
      <td class="px-4 py-3 font-semibold text-slate-800">${Number(s.price || 0).toFixed(2)}</td>
      <td class="px-4 py-3 text-slate-600">${(s.priceDineIn !== undefined && s.priceDineIn !== null) ? Number(s.priceDineIn).toFixed(2) : '-'}</td>
      <td class="px-4 py-3 text-slate-600">${(s.priceDelivery !== undefined && s.priceDelivery !== null) ? Number(s.priceDelivery).toFixed(2) : '-'}</td>
      <td class="px-4 py-3 text-slate-600" id="size-cost-${s.id}">${Number(s.cost || 0).toFixed(2)}</td>
      <td class="px-4 py-3">${recipeCell}</td>
      <td class="px-4 py-3"><button type="button" onclick="removeSizeVariant(${idx})" class="text-red-500 hover:text-red-700 font-bold transition-colors">x</button></td>
    `;
    tbody.appendChild(tr);
  });
}

// Expose
window.addAllowedAddon = addAllowedAddon;
window.removeAllowedAddon = removeAllowedAddon;
window.toggleAddonsContainer = toggleAddonsContainer;
window.toggleSizesSection = toggleSizesSection;
window.addSizeVariant = addSizeVariant;
window.removeSizeVariant = removeSizeVariant;
window.renderSizesTable = renderSizesTable;

function toggleAddonsContainer() {
  const checkbox = document.getElementById('allow-all-addons');
  const container = document.getElementById('specific-addons-container');

  if (checkbox && container) {
    const isAll = checkbox.checked;
    container.style.display = isAll ? 'none' : 'block';
  }
}

function addAllowedAddon() {
  const select = document.getElementById('addon-select');
  const val = select.value;
  if (!val) return;

  if (!allowedAddons.includes(parseInt(val))) {
    allowedAddons.push(parseInt(val));
    renderAllowedAddons();
    loadAddonsDropdown(); // refresh to hide selected
  }
}

function removeAllowedAddon(id) {
  allowedAddons = allowedAddons.filter(aid => aid !== id);
  renderAllowedAddons();
  loadAddonsDropdown();
}

function renderAllowedAddons() {
  const container = document.getElementById('allowed-addons-list');
  container.innerHTML = '';

  allowedAddons.forEach(id => {
    const item = window.DB.getPart(id);
    if (!item) return;

    const div = document.createElement('div');
    div.style.background = '#f9f9f9';
    div.style.padding = '5px 10px';
    div.style.marginBottom = '5px';
    div.style.display = 'flex';
    div.style.justifyContent = 'space-between';
    div.innerHTML = `
      <span>${item.name}</span>
      <button type="button" onclick="removeAllowedAddon(${id})" style="color:red;border:none;background:none;cursor:pointer;">x</button>
    `;
    container.appendChild(div);
  });
}

// Expose
window.addAllowedAddon = addAllowedAddon;
window.removeAllowedAddon = removeAllowedAddon;
window.toggleAddonsContainer = toggleAddonsContainer;

// ---- Option groups: "choose 2" / "choose 4" boxes -------------------------
function optionChoiceProducts() {
  const editing = String(document.getElementById('product-id')?.value || '');
  return window.DB.getParts().filter(function (p) {
    if (String(p.id) === editing) return false;
    return !(p.itemType === 'bundle' || p.type === 'bundle');
  });
}

window.addOptionGroup = function () {
  const name = (document.getElementById('option-group-name').value || '').trim();
  const min = parseInt(document.getElementById('option-group-min').value, 10);
  const max = parseInt(document.getElementById('option-group-max').value, 10);
  const required = document.getElementById('option-group-required').checked;
  if (!name) return alert(M('Give the group a name', 'اكتب اسم المجموعة'));
  if (!Number.isFinite(max) || max < 1) return alert(M('The maximum must be at least 1', 'الأكثر لازم يكون 1 على الأقل'));
  if (!Number.isFinite(min) || min < 0) return alert(M('The minimum cannot be negative', 'الأقل مش ينفع يكون بالسالب'));
  if (min > max) return alert(M('The minimum cannot be more than the maximum', 'الأقل مش ينفع يكون أكبر من الأكثر'));
  if (required && min === 0) return alert(M('A required group needs a minimum of at least 1', 'المجموعة الإجبارية لازم الأقل فيها 1 على الأقل'));
  currentOptionGroups.push({ id: 'G' + Date.now() + Math.floor(Math.random() * 1000), name: name, min: min, max: max, required: required, choices: [] });
  document.getElementById('option-group-name').value = '';
  renderOptionGroups();
};

window.removeOptionGroup = function (index) {
  currentOptionGroups.splice(index, 1);
  renderOptionGroups();
};

window.addOptionChoice = function (groupIndex) {
  const select = document.getElementById('option-choice-select-' + groupIndex);
  const deltaInput = document.getElementById('option-choice-delta-' + groupIndex);
  if (!select || !select.value) return alert(M('Pick an item to offer', 'اختار صنف يتعرض'));
  const delta = parseFloat(deltaInput && deltaInput.value) || 0;
  if (delta < 0) return alert(M('A choice cannot make the price lower', 'الاختيار مش ينفع يقلل السعر'));
  const group = currentOptionGroups[groupIndex];
  if (!group) return;
  if ((group.choices || []).some(function (choice) { return String(choice.productId) === String(select.value); })) {
    return alert(M('This item is already in the group', 'الصنف ده موجود في المجموعة بالفعل'));
  }
  group.choices.push({ productId: String(select.value), priceDelta: delta });
  if (deltaInput) deltaInput.value = '0';
  renderOptionGroups();
};

window.removeOptionChoice = function (groupIndex, choiceIndex) {
  const group = currentOptionGroups[groupIndex];
  if (!group) return;
  group.choices.splice(choiceIndex, 1);
  renderOptionGroups();
};

window.renderOptionGroups = function () {
  const list = document.getElementById('option-groups-list');
  if (!list) return;
  list.innerHTML = '';
  if (!currentOptionGroups.length) {
    list.innerHTML = '<p class="text-xs text-slate-400">' + M('No choices yet. Add a group when the item asks the cashier to pick, like a box of 6 that says "choose 4".', 'لسه مفيش اختيارات. ضيف مجموعة لو الصنف بيطلب من الكاشير يختار، زي بوكس 6 مكتوب عليه "اختار 4".') + '</p>';
    return;
  }
  const products = optionChoiceProducts();
  currentOptionGroups.forEach(function (group, groupIndex) {
    const card = document.createElement('div');
    card.className = 'border border-slate-200 rounded-xl p-3 bg-slate-50 space-y-2';
    const need = Number(group.min) === Number(group.max) ? String(group.max) : (group.min + ' - ' + group.max);
    const head = document.createElement('div');
    head.className = 'flex items-center justify-between gap-2';
    head.innerHTML = '<div><span class="font-bold text-sm text-slate-800">' + group.name + '</span>'
      + '<span class="ml-2 text-[11px] px-2 py-0.5 rounded bg-indigo-100 text-indigo-700 font-bold">' + M('choose ', 'اختار ') + need + '</span>'
      + '<span class="ml-2 text-[11px] px-2 py-0.5 rounded ' + (group.required !== false ? 'bg-amber-100 text-amber-700' : 'bg-slate-200 text-slate-600') + ' font-bold">'
      + (group.required !== false ? M('required', 'إجباري') : M('optional', 'اختياري')) + '</span></div>'
      + '<button type="button" onclick="removeOptionGroup(' + groupIndex + ')" class="text-red-500 hover:text-red-700 font-bold text-sm">' + M('Remove group', 'حذف المجموعة') + '</button>';
    card.appendChild(head);

    const choices = document.createElement('div');
    choices.className = 'space-y-1';
    if (!(group.choices || []).length) {
      choices.innerHTML = '<p class="text-xs text-slate-400">' + M('No items in this group yet.', 'مفيش أصناف في المجموعة دي لسه.') + '</p>';
    }
    (group.choices || []).forEach(function (choice, choiceIndex) {
      const part = window.DB.getPart(choice.productId);
      const row = document.createElement('div');
      row.className = 'flex items-center justify-between gap-2 bg-white border border-slate-200 rounded-lg px-3 py-1.5';
      row.innerHTML = '<span class="text-sm text-slate-700">' + (part ? part.name : M('Item #', 'صنف #') + choice.productId) + '</span>'
        + '<span class="flex items-center gap-3"><span class="text-xs font-bold ' + (Number(choice.priceDelta) > 0 ? 'text-amber-700' : 'text-slate-500') + '">'
        + (Number(choice.priceDelta) > 0 ? '+' + Number(choice.priceDelta).toFixed(2) : M('included', 'داخل السعر')) + '</span>'
        + '<button type="button" onclick="removeOptionChoice(' + groupIndex + ',' + choiceIndex + ')" class="text-red-500 hover:text-red-700 font-bold">x</button></span>';
      choices.appendChild(row);
    });
    card.appendChild(choices);

    const adder = document.createElement('div');
    adder.className = 'flex flex-wrap gap-2 items-center';
    const optionsHtml = products.map(function (p) {
      return '<option value="' + p.id + '">' + (p.name || '') + '</option>';
    }).join('');
    adder.innerHTML = '<select id="option-choice-select-' + groupIndex + '" class="flex-1 min-w-[160px] px-3 py-2 border border-slate-200 rounded-lg bg-white text-sm">' + optionsHtml + '</select>'
      + '<input type="number" id="option-choice-delta-' + groupIndex + '" step="0.01" min="0" value="0" class="w-24 px-3 py-2 border border-slate-200 rounded-lg text-sm" title="' + M('Price added by this choice', 'السعر اللي بيزيد بالاختيار') + '">'
      + '<button type="button" onclick="addOptionChoice(' + groupIndex + ')" class="px-3 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-sm font-bold">' + M('+ Add choice', '+ إضافة اختيار') + '</button>';
    card.appendChild(adder);
    list.appendChild(card);
  });
};

// CRUD
async function handleAddProduct(e) {
  e.preventDefault();

  const id = document.getElementById("product-id").value;
  const partNumber = document.getElementById("product-code").value.trim();
  const name = document.getElementById("product-name").value.trim();
  const category = document.getElementById("product-category").value;
  const image = document.getElementById("product-image").value.trim();
  const stock = parseFloat(document.getElementById("product-stock").value) || 0;

  const hasSizes = document.getElementById('product-has-sizes').checked;
  const itemType = document.getElementById('product-type').value || 'simple';

  if (!name) return alert(M('Item name is required', 'اسم الصنف مطلوب'));
  if (itemType === 'bundle' && (!Array.isArray(currentBundleItems) || currentBundleItems.length < 2)) return alert(M('An offer needs at least two items', 'العرض لازم يكون فيه صنفين على الأقل'));

  // 💾 Flush any in-progress size recipe edit before saving
  if (hasSizes && currentEditingSizeId) {
    const editingSize = currentSizes.find(sz => sz.id == currentEditingSizeId);
    if (editingSize) {
      editingSize.recipe = [...currentSingleRecipe];
      // cost is already kept current by renderSingleRecipeTable
    }
  }

  let price = 0;
  let cost = 0;

  if (hasSizes) {
    if (currentSizes.length === 0) return alert(M('Add at least one size first', 'ضيف مقاس واحد على الأقل'));
    price = Math.min(...currentSizes.map(s => s.price));
    // Use the lowest size cost (from recipe calculation or sizes themselves)
    cost = Math.min(...currentSizes.map(s => s.cost || 0));
  } else {
    // Single Product
    price = parseFloat(document.getElementById("product-price").value);
    
    if (itemType === 'recipe') {
      // Cost: prefer recipe-calculated cost if recipe exists
      if (currentSingleRecipe.length > 0) {
        const totalEl = document.getElementById('display-total-cost');
        cost = totalEl ? (parseFloat(totalEl.textContent) || 0) : 0;
      } else {
        cost = 0;
      }
    } else if (itemType === 'simple') {
      cost = parseFloat(document.getElementById("product-cost").value) || 0;
    } else if (itemType === 'bundle') {
      const parts = window.DB.getParts();
      cost = currentBundleItems.reduce((sum, line) => {
        const component = parts.find(p => String(p.id) === String(line.productId));
        if (!component) return sum;
        const size = component.hasSizes ? (component.sizes || []).find(s => String(s.id) === String(line.sizeId)) : null;
        return sum + Number((size ? size.cost : component.cost) || 0) * Number(line.qty || 0);
      }, 0);
    } else {
      cost = 0;
    }

    if (isNaN(price)) return alert(M('Enter the price', 'اكتب السعر'));
  }

  if(itemType==='recipe') {
    try {
      const calculate=recipe=>(recipe||[]).reduce((sum,line)=>sum+window.recipeLineCost(line,window.DB.getIngredient(line.ingredientId)),0);
      if(hasSizes){const ids=currentSizes.map(size=>size.id);if(ids.some(id=>id===null||id===undefined||String(id).trim()==='')||new Set(ids.map(String)).size!==ids.length)throw new Error('Recipe sizes need unique identifiers');currentSizes=currentSizes.map(size=>({...size,cost:calculate(size.recipe)}));cost=Math.min(...currentSizes.map(size=>size.cost));}
      else cost=calculate(currentSingleRecipe);
    }catch(err){alert(M('Recipe needs review: ', 'الوصفة محتاجة مراجعة: ')+err.message);return;}
  }
  const allowAllAddons = document.getElementById('allow-all-addons').checked;
  const pDineIn = (!hasSizes) ? (parseFloat(document.getElementById("product-price-dinein").value) || undefined) : undefined;
  const pDelivery = (!hasSizes) ? (parseFloat(document.getElementById("product-price-delivery").value) || undefined) : undefined;

  // Clear recipe arrays depending on itemType
  const finalRecipe = (itemType === 'recipe') ? (hasSizes ? [] : currentSingleRecipe) : [];
  
  let finalSizes = currentSizes;
  if (hasSizes) {
    finalSizes = currentSizes.map(sz => {
      return {
        ...sz,
        recipe: itemType === 'recipe' ? (sz.recipe || []) : [],
        cost: itemType === 'recipe' ? (sz.cost || 0) : (sz.cost || 0)
      };
    });
  }

  const previousProduct = id ? productEditSnapshot : null;
  const newProduct = {
    id: id ? parseInt(id) : Date.now(),
    partNumber,
    name,
    category,
    price,
    priceDineIn: pDineIn,
    priceDelivery: pDelivery,
    cost,
    image,
    stock: itemType === 'simple' ? stock : 0,
    allowAllAddons: allowAllAddons,
    allowedAddons: allowAllAddons ? [] : allowedAddons,

    // Recipe Logic
    recipe: finalRecipe,
    type: itemType === 'bundle' ? 'bundle' : (itemType === 'recipe' ? 'composite' : (itemType === 'service' ? 'service' : 'simple')),
    itemType: itemType, // Explicit save
    bundleItems: itemType === 'bundle' ? currentBundleItems.map(line => ({ productId: String(line.productId), qty: Number(line.qty) || 1, sizeId: line.sizeId || null, sizeName: line.sizeName || '' })) : [],

    hasSizes: hasSizes,
    sizes: hasSizes ? finalSizes : [],
    // Choices inside the item ("choose 2" boxes). Empty means the item has none.
    optionGroups: currentOptionGroups.map(function (group) {
      return {
        id: String(group.id),
        name: String(group.name || '').trim(),
        min: Number(group.min) || 0,
        max: Number(group.max) || 0,
        required: group.required !== false,
        choices: (group.choices || []).map(function (choice) {
          return { productId: String(choice.productId), priceDelta: Number(choice.priceDelta) || 0 };
        })
      };
    }).filter(function (group) { return group.name && group.choices.length; }),
    createdAt: id ? undefined : new Date().toISOString()
  };

  try {
    if (window.electronAPI?.isWebAdapter) {
      const result = await window.apiFetch('/products/save', { method: 'POST', body: JSON.stringify({ product: newProduct, expectedUpdatedAt: previousProduct?.updatedAt || null, expectedStockRevision: previousProduct?.stockRevision || null, expectedStock: Number(previousProduct?.stock || 0), stockChanged: !previousProduct || stock !== Number(previousProduct.stock || 0) }) });
      if (!result?.success) throw new Error(result?.error || 'Menu item was not saved');
      const products = window.DB.getParts().slice();
      const index = products.findIndex(p => String(p.id) === String(newProduct.id));
      const savedProduct = result.product || newProduct;
      if (index >= 0) products[index] = { ...products[index], ...savedProduct }; else products.push(savedProduct);
      window.DataCache.spare_parts = products;
    } else if (!await window.DB.savePart(newProduct)) throw new Error('Menu item was not saved');
  } catch (err) { alert(M('Save failed: ', 'الحفظ فشل: ') + err.message); return; }

  e.target.reset();

  closeProductModal();
  loadProducts();
  showToast(localStorage.getItem('pos_language') === 'ar' ? '✅ تم حفظ الصنف!' : '✅ Menu Item Saved!');
}

// -- Menu image: paste a link or upload a file ------------------------------
// Both paths end in the same place: the item's `image` string, which every
// screen already renders (POS tiles, menu table, public store, aggregator feed).
const MAX_IMAGE_FILE_BYTES = 12 * 1024 * 1024;
const IMAGE_MAX_SIDE = 900;

function productImageStatus(text, tone) {
  const el = document.getElementById('product-image-status');
  if (!el) return;
  el.textContent = text || '';
  el.className = 'text-xs ' + (tone === 'error' ? 'text-red-600' : tone === 'ok' ? 'text-green-600' : 'text-slate-500');
}

function renderProductImagePreview(url) {
  const box = document.getElementById('product-image-preview');
  const clear = document.getElementById('product-image-clear');
  if (!box) return;
  const value = String(url || '').trim();
  box.innerHTML = '';
  if (value) {
    const img = document.createElement('img');
    img.className = 'w-full h-full object-cover';
    img.alt = '';
    img.onerror = function () {
      box.innerHTML = '<span class="material-symbols-outlined text-red-400">broken_image</span>';
    };
    img.src = value;
    box.appendChild(img);
  } else {
    box.innerHTML = '<span class="material-symbols-outlined">image</span>';
  }
  if (clear) clear.classList.toggle('hidden', !value);
}

window.previewProductImage = function () {
  const input = document.getElementById('product-image');
  renderProductImagePreview(input ? input.value : '');
};

window.clearProductImage = function () {
  const input = document.getElementById('product-image');
  if (input) input.value = '';
  const file = document.getElementById('product-image-file');
  if (file) file.value = '';
  renderProductImagePreview('');
  productImageStatus('');
};

function loadImageElement(src) {
  return new Promise(function (resolve, reject) {
    const img = new Image();
    img.onload = function () { resolve(img); };
    img.onerror = function () { reject(new Error(M('That file is not a readable image', 'الملف ده مش صورة مقروءة'))); };
    img.src = src;
  });
}

function readFileAsDataUrl(file) {
  return new Promise(function (resolve, reject) {
    const reader = new FileReader();
    reader.onload = function () { resolve(String(reader.result || '')); };
    reader.onerror = function () { reject(new Error(M('Could not read that file', 'مش قادر أقرا الملف'))); };
    reader.readAsDataURL(file);
  });
}

// Menu tiles are 176x250 at most, so 900px on the long side stays sharp on a
// retina screen while keeping the stored file small.
async function shrinkMenuImage(dataUrl) {
  const img = await loadImageElement(dataUrl);
  const sourceWidth = img.naturalWidth || img.width;
  const sourceHeight = img.naturalHeight || img.height;
  const scale = Math.min(1, IMAGE_MAX_SIDE / Math.max(sourceWidth, sourceHeight));
  const width = Math.max(1, Math.round(sourceWidth * scale));
  const height = Math.max(1, Math.round(sourceHeight * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);
  const webp = canvas.toDataURL('image/webp', 0.85);
  let out = webp.indexOf('data:image/webp') === 0 ? webp : canvas.toDataURL('image/jpeg', 0.85);
  if (out.length > 900 * 1024) out = canvas.toDataURL('image/jpeg', 0.7);
  return out;
}

window.uploadProductImage = async function (fileInput) {
  const file = fileInput && fileInput.files ? fileInput.files[0] : null;
  if (!file) return;
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) {
    alert(M('Choose a JPG, PNG or WEBP image', 'اختار صورة JPG أو PNG أو WEBP'));
    fileInput.value = '';
    return;
  }
  if (file.size > MAX_IMAGE_FILE_BYTES) {
    alert(M('That photo is too large. Use one under 12 MB.', 'الصورة كبيرة أوي. استخدم صورة أقل من ١٢ ميجا.'));
    fileInput.value = '';
    return;
  }
  const button = fileInput && fileInput.nextElementSibling ? fileInput.nextElementSibling.querySelector('button') : null;
  if (button) button.disabled = true;
  productImageStatus(M('Uploading...', 'بيرفع...'));
  try {
    const shrunk = await shrinkMenuImage(await readFileAsDataUrl(file));
    const result = await window.apiFetch('/media/product-image', {
      method: 'POST',
      body: JSON.stringify({ dataUrl: shrunk })
    });
    if (!result || !result.url) throw new Error((result && result.error) || M('Upload failed', 'الرفع فشل'));
    const input = document.getElementById('product-image');
    if (input) input.value = result.url;
    renderProductImagePreview(result.url);
    productImageStatus(M('Uploaded. Save the item to keep it.', 'اترفعت. احفظ الصنف عشان تتحفظ.'), 'ok');
  } catch (err) {
    productImageStatus('', 'error');
    alert(M('Upload failed: ', 'الرفع فشل: ') + (err && err.message ? err.message : ''));
    const input = document.getElementById('product-image');
    renderProductImagePreview(input ? input.value : '');
  } finally {
    if (button) button.disabled = false;
    fileInput.value = '';
  }
};

window.editProduct = (id) => {
  const product = window.DB.getPart(id);
  if (!product) return;
  productEditSnapshot = JSON.parse(JSON.stringify(product));

  document.getElementById("product-id").value = product.id;
  document.getElementById("product-code").value = product.partNumber || "";
  document.getElementById("product-name").value = product.name;
  document.getElementById("product-category").value = product.category || "";

  document.getElementById("product-price").value = product.price;
  document.getElementById("product-cost").value = product.cost || 0;

  document.getElementById("product-image").value = product.image || "";
  renderProductImagePreview(product.image || "");
  productImageStatus('');
  
  const vendorEl = document.getElementById("product-vendor");
  if (vendorEl) vendorEl.value = product.vendorId || "";
  
  document.getElementById("product-stock").value = product.stock || 0;

  // Load and apply Item Type (Service / Simple / Recipe)
  let type = product.itemType || product.type;
  if (type === 'composite') type = 'recipe'; // Map legacy composite to recipe
  if (!type) {
    // Infer for legacy products
    if (product.recipe && product.recipe.length > 0) {
      type = 'recipe';
    } else if (product.sizes && product.sizes.some(s => s.recipe && s.recipe.length > 0)) {
      type = 'recipe';
    } else {
      type = 'simple';
    }
  }
  setItemType(type);

  // Load option groups
  currentOptionGroups = Array.isArray(product.optionGroups)
    ? product.optionGroups.map(group => ({
        id: group.id != null ? group.id : Date.now() + Math.random(),
        name: group.name || '',
        min: Number(group.min) || 0,
        max: Number(group.max) || 0,
        required: group.required !== false,
        choices: (group.choices || []).map(choice => ({ productId: String(choice.productId ?? choice.id), priceDelta: Number(choice.priceDelta) || 0 }))
      }))
    : [];
  renderOptionGroups();

  // Load bundle items
  currentBundleItems = Array.isArray(product.bundleItems) ? product.bundleItems.map(line => ({ ...line })) : [];
  if (type === 'bundle') { loadBundleItemDropdown(); renderBundleItems(); }

  // Load Add-ons state
  const allowAllCheck = document.getElementById('allow-all-addons');
  if (allowAllCheck) allowAllCheck.checked = !!product.allowAllAddons;
  allowedAddons = product.allowedAddons || [];
  toggleAddonsContainer();
  loadAddonsDropdown();
  renderAllowedAddons();

  // Load Sizes state
  const hasSizesCheck = document.getElementById('product-has-sizes');
  if (hasSizesCheck) hasSizesCheck.checked = !!product.hasSizes;
  currentSizes = product.sizes || [];
  toggleSizesSection();
  renderSizesTable();

  // Load Single Recipe state. For a sized recipe item the recipe lives on each
  // size, so open the first size's recipe instead of an empty table.
  if (type === 'recipe' && !product.hasSizes) {
    currentSingleRecipe = product.recipe || [];
  } else if (type === 'recipe' && product.hasSizes) {
    const firstSize = currentSizes[0];
    currentEditingSizeId = firstSize ? firstSize.id : null;
    currentSingleRecipe = [...((firstSize && firstSize.recipe) || [])];
  } else {
    currentSingleRecipe = [];
  }
  renderSingleRecipeTable();
  renderRecipeSizeButtons();
  // Ensure dropdown loaded
  loadSingleRecipeIngredientsDropdown();

  applyProductModalLanguage();
  if (type === 'recipe' && product.hasSizes) ensureRecipeSizeSelected();
  document.getElementById('productModalTitle').textContent = M('Edit Product', 'تعديل الصنف');
  document.getElementById('productModal').style.display = 'flex';
  
  // Reset navigation active tab highlight
  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.classList.remove('active', 'text-blue-600', 'border-blue-600');
    btn.classList.add('text-slate-500', 'border-transparent');
  });
  const basicBtn = Array.from(document.querySelectorAll('.tab-btn')).find(b => b.getAttribute('onclick')?.includes("'basic'"));
  if (basicBtn) {
    basicBtn.classList.add('active', 'text-blue-600', 'border-blue-600');
    basicBtn.classList.remove('text-slate-500', 'border-transparent');
  }
};

// ... Rest of CRUD ...

// Recipe Logic
let currentRecipeProductId = null;
let currentRecipeSizeId = null; // New: If editing a specific size
let currentRecipe = [];

function openRecipe(productId, sizeId = null) {
  // New Behavior: Open the Edit Modal and switch to Recipe Tab
  window.editProduct(productId);

  // If a specific size was requested (legacy), try to switch to it
  if (sizeId) {
    setTimeout(() => {
      window.editRecipeForSize(sizeId);
    }, 100); // Small delay to let modal open and render
  } else {
    window.switchTab('recipe');
  }
}

// Removing legacy modal setup code (setupRecipeSizeSelector) as it is unused now.
function setupRecipeSizeSelector(product) { }


function setupRecipeSizeSelector(product) {
  const container = document.getElementById('recipe-size-selector-container');
  // We need to inject this container into HTML first or assume it exists.
  // I'll add it to products.html via separate edit.

  if (!container) return; // Fail safe

  container.innerHTML = '';

  if (product.hasSizes) {
    container.style.display = 'block';
    const label = document.createElement('span');
    label.textContent = "Select Size to Edit: ";
    container.appendChild(label);

    product.sizes.forEach(size => {
      const btn = document.createElement('button');
      btn.className = 'btn btn-sm btn-secondary';
      btn.style.marginRight = '5px';
      btn.textContent = size.name;
      btn.onclick = () => loadRecipeForSize(size.id);
      container.appendChild(btn);
    });

    // Clear table initially until size picked
    document.getElementById('recipeTableBody').innerHTML = '<tr><td colspan="7">Please select a size above</td></tr>';
    currentRecipe = [];
  } else {
    container.style.display = 'none';
    loadRecipeForSize(null); // Load root recipe
  }
}

function loadRecipeForSize(sizeId) {
  const product = window.DB.getPart(currentRecipeProductId);
  currentRecipeSizeId = sizeId;

  // Highlight active button? (skip for now)

  if (product.hasSizes && sizeId) {
    const size = product.sizes.find(s => s.id == sizeId);
    currentRecipe = size ? (size.recipe || []) : [];
  } else {
    currentRecipe = product.recipe || [];
  }

  renderRecipeTable();
}

function saveRecipe() {
  if (!currentRecipeProductId) return;
  const product = window.DB.getPart(currentRecipeProductId);
  if (!product) return;

  const total = parseFloat(document.getElementById('recipeTotalCost').textContent) || 0;

  if (product.hasSizes && currentRecipeSizeId) {
    const sizeIndex = product.sizes.findIndex(s => s.id == currentRecipeSizeId);
    if (sizeIndex >= 0) {
      product.sizes[sizeIndex].recipe = currentRecipe;
      product.sizes[sizeIndex].cost = total; // Update Size Cost
    }
    // Update Main Product Cost range (optional)
    product.cost = Math.min(...product.sizes.map(s => s.cost));
  } else {
    product.recipe = currentRecipe;
    product.cost = total; // Update Product Cost
  }

  window.DB.savePart(product);
  alert('Recipe saved and Cost updated!');
  closeRecipeModal();
  loadProducts();
}

function loadRecipeIngredientsDropdown() {
  const ingredients = window.DB.getIngredients();
  const select = document.getElementById('recipe-ingredient');
  select.innerHTML = '<option value="">-- Select Ingredient --</option>';

  ingredients.forEach(ing => {
    const opt = document.createElement('option');
    opt.value = ing.id;
    opt.textContent = `${ing.name} (${unitLabel(ing.unit)}) - ${parseFloat(ing.cost).toFixed(2)}`;
    select.appendChild(opt);
  });
}

function addIngredientToRecipe() {
  const ingredientId = document.getElementById('recipe-ingredient').value;
  const qty = parseFloat(document.getElementById('recipe-qty').value);
  const wasteVal = parseFloat(document.getElementById('recipe-waste').value) || 0;
  const wasteType = document.getElementById('recipe-waste-type').value;

  if (!ingredientId || isNaN(qty) || qty <= 0) return alert('Please select ingredient and valid quantity');

  const ingredient = window.DB.getIngredient(ingredientId);

  // Add to list
  currentRecipe.push({
    ingredientId: parseInt(ingredientId),
    name: ingredient.name,
    unit: ingredient.unit,
    qty: qty,
    wasteValue: wasteVal,
    wasteType: wasteType, // 'percent' or 'fixed'
    costPerUnit: ingredient.cost
  });

  renderRecipeTable();

  // Reset inputs
  document.getElementById('recipe-qty').value = '';
  document.getElementById('recipe-waste').value = 0;
}

// Consolidated Recipe Render
window.renderSingleRecipeTable = function () {
  const tbody = document.getElementById('single-recipe-body');
  if (!tbody) return;

  tbody.innerHTML = '';
  let totalCost = 0;

  currentSingleRecipe.forEach((item, index) => {
    const ingredient = window.DB.getIngredient(item.ingredientId);
    const unitCost = parseFloat(item.costPerUnit || (ingredient ? ingredient.cost : 0));
    const netQty = parseFloat(item.qty);
    const wasteVal = parseFloat(item.wasteValue || 0);
    const wasteType = item.wasteType || 'percent';

    let grossQty = 0;
    if (wasteType === 'fixed') {
      grossQty = netQty + wasteVal;
    } else {
      const yieldPercent = (100 - wasteVal) / 100;
      grossQty = (yieldPercent > 0) ? netQty / yieldPercent : netQty;
    }

    let lineCost;
    try {lineCost=window.recipeLineCost(item,ingredient);}catch(e){lineCost=NaN;}
    totalCost += lineCost;

    const row = document.createElement('tr');
    row.innerHTML = `
            <td>${item.name}</td>
            <td>${netQty}</td>
            <td>${unitLabel(item.unit)}</td>
            <td>${wasteType === 'fixed' ? wasteVal : wasteVal + '%'}</td>
            <td>${Number.isFinite(lineCost)?lineCost.toFixed(2):"Needs review"}</td>
            <td><button type="button" class="btn btn-sm btn-danger" onclick="removeSingleRecipeItem(${index})">x</button></td>
        `;
    tbody.appendChild(row);
  });

  const displayTotal = document.getElementById('display-total-cost');
  if (displayTotal) displayTotal.textContent = (Number.isFinite(totalCost)?totalCost.toFixed(2):"Needs review");

  const hiddenCost = document.getElementById('product-cost');
  if (hiddenCost && document.getElementById('product-type').value === 'recipe') hiddenCost.value = Number.isFinite(totalCost)?totalCost.toFixed(2):"";

  // Update Size Cost in Memory + live cost cell in sizes table
  if (currentEditingSizeId && document.getElementById('product-type').value === 'recipe') {
    const s = currentSizes.find(sz => sz.id == currentEditingSizeId);
    if (s) {
      s.cost = totalCost;
      // Refresh the cost cell in the sizes table (if the tab is visible)
      const costCell = document.getElementById(`size-cost-${s.id}`);
      if (costCell) costCell.textContent = (Number.isFinite(totalCost)?totalCost.toFixed(2):"Needs review");
    }
  }
}

window.removeSingleRecipeItem = function (index) {
  currentSingleRecipe.splice(index, 1);
  renderSingleRecipeTable();
}

function saveRecipe() {
  if (!currentRecipeProductId) return;

  const product = window.DB.getPart(currentRecipeProductId);
  if (product) {
    product.recipe = currentRecipe;

    // specific logic: Update Product Cost Field based on Recipe Total?
    const total = parseFloat(document.getElementById('recipeTotalCost').textContent);
    product.cost = total; // Update the "Cost" field automatically

    window.DB.savePart(product);
    alert('Recipe saved and Cost updated!');
    closeRecipeModal();
    loadProducts(); // Refresh list
  }
}

function closeRecipeModal() {
  document.getElementById('recipeModal').style.display = 'none';
}

// Expose
window.openRecipe = openRecipe;
window.closeRecipeModal = closeRecipeModal;
// window.addIngredientToRecipe and removeRecipeItem were deleted. 
// We keep openRecipe because it is still called by the "Recipe" button in the table (legacy).
// Helpers for Categories which were missing or overwritten
function loadCategories() {
  const categories = window.DB.getCategories();
  const select = document.getElementById("product-category");
  const list = document.getElementById("category-list");

  if (!select || !list) return;

  select.innerHTML = '<option value="">-- Select --</option>';
  list.innerHTML = "";

  categories.forEach(cat => {
    const opt = document.createElement("option");
    opt.value = cat;
    opt.textContent = cat;
    select.appendChild(opt);

    const li = document.createElement("li");
    li.className = "flex justify-between items-center bg-slate-50 px-3 py-2 rounded-lg border border-slate-100 hover:border-blue-200 transition-colors group";
    const label = document.createElement('span');
    label.className = 'text-sm font-medium text-slate-700';
    label.textContent = cat;
    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'w-7 h-7 flex items-center justify-center text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors';
    del.title = (localStorage.getItem('pos_language') || 'en') === 'ar' ? 'حذف القسم' : 'Delete category';
    del.innerHTML = '<span class="material-symbols-outlined text-[16px]">delete</span>';
    del.addEventListener('click', () => window.deleteCategory(cat));
    li.appendChild(label);
    li.appendChild(del);
    list.appendChild(li);
  });
}

// Delete a category. A category that still holds items is never dropped
// silently: the user names an existing category to move them to first.
window.deleteCategory = async function (cat) {
  const ar = (localStorage.getItem('pos_language') || 'en') === 'ar';
  const inUse = (window.DB.getParts() || []).filter(p => (p.category || '') === cat);

  if (inUse.length === 0) {
    if (!confirm(ar ? `حذف القسم "${cat}"؟` : `Delete the category "${cat}"?`)) return;
    removeCategory(cat);
    return;
  }

  const others = window.DB.getCategories().filter(c => c !== cat);
  const answer = prompt(
    ar
      ? `القسم "${cat}" مستخدم في ${inUse.length} صنف.\nاكتب اسم القسم البديل لنقل الأصناف إليه ثم يُحذف، أو اترك الحقل فارغًا للإلغاء.\nالأقسام المتاحة: ${others.join(' / ')}`
      : `"${cat}" is used by ${inUse.length} item(s).\nType an existing category to move them to it and delete this one, or leave empty to cancel.\nAvailable: ${others.join(' / ')}`
  );
  if (answer === null) return;
  const target = answer.trim();
  if (!target) return;
  const match = others.find(c => c.toLowerCase() === target.toLowerCase());
  if (!match) {
    alert(ar ? 'القسم البديل غير موجود. لم يتغير شيء.' : 'That category does not exist. Nothing changed.');
    return;
  }

  let failed = 0;
  for (const p of inUse) {
    const ok = await window.DB.savePart({ id: p.id, category: match });
    if (ok === false) failed++;
  }
  if (failed) {
    alert(ar ? 'تعذر نقل بعض الأصناف، لم يُحذف القسم.' : 'Some items could not be moved. The category was not deleted.');
    loadCategories();
    return;
  }

  removeCategory(cat);
  if (typeof loadProducts === 'function') loadProducts();
  alert(ar ? `تم نقل ${inUse.length} صنف إلى "${match}" وحذف القسم "${cat}".` : `Moved ${inUse.length} item(s) to "${match}" and deleted "${cat}".`);
};

function removeCategory(cat) {
  window.DB.saveCategories(window.DB.getCategories().filter(c => c !== cat));
  loadCategories();
}

// Menu PDF Export
window.exportMenuPDF = function () {
  if (!window.jspdf) return alert('PDF Library not loaded');
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF();

  const shopName = localStorage.getItem('shopName') || 'My Restaurant';
  // Logo? Handling base64 logo in PDF is tricky if not pre-loaded. We'll skip or use simple text for now.

  // Header
  doc.setFontSize(22);
  doc.text(shopName, 105, 20, { align: 'center' });
  doc.setFontSize(14);
  doc.text('Menu', 105, 30, { align: 'center' });

  const products = window.DB.getParts();
  const categories = [...new Set(products.map(p => p.category || 'Uncategorized'))].sort();

  let yPos = 40;

  categories.forEach(cat => {
    // Category Header
    doc.setFontSize(16);
    doc.setTextColor(41, 128, 185); // Blue
    doc.text(cat, 14, yPos);
    yPos += 8;

    // Table
    const items = products.filter(p => (p.category || 'Uncategorized') === cat);
    const tableData = items.map(p => {
      // Price Logic (Ranges if size)
      let priceStr = parseFloat(p.price || 0).toFixed(2);
      if (p.hasSizes && p.sizes && p.sizes.length) {
        const min = Math.min(...p.sizes.map(s => s.price));
        priceStr = `${min.toFixed(2)}+`;
      }
      return [p.name, p.partNumber || '-', priceStr];
    });

    doc.autoTable({
      startY: yPos,
      head: [['Item', 'Code', 'Price']],
      body: tableData,
      theme: 'grid',
      headStyles: { fillColor: [66, 66, 66] },
      margin: { left: 14, right: 14 },
      didDrawPage: (data) => {
        // simple footer or something?
      }
    });

    yPos = doc.lastAutoTable.finalY + 15; // Space for next category

    // Page break if needed? autoTable handles its own page breaks, but manual yPos might drift?
    // simple check
    if (yPos > 250) {
      doc.addPage();
      yPos = 20;
    }
  });

  doc.save('Menu_Export.pdf');
};

function handleAddCategory(e) {
  e.preventDefault();
  const input = document.getElementById("new-category");
  const cat = input.value.trim();
  if (!cat) return;

  // This form used to write the legacy unscoped "categories" key directly, which
  // nothing reads once the tenant-scoped key exists: the category vanished the
  // moment it was saved and never reached the server or another till. Go through
  // the data layer so it lands in the tenant's list and syncs.
  const categories = window.DB.getCategories();
  if (!categories.some(c => String(c).toLowerCase() === cat.toLowerCase())) {
    categories.push(cat);
    window.DB.saveCategories(categories);
    loadCategories();
    if (typeof window.refreshProductCategoryOptions === 'function') window.refreshProductCategoryOptions();
  }
  input.value = "";
}

window.deleteProduct = async (id) => {
  if (await window.confirmAsync('Delete?')) {
    try { await window.DB.deletePart(id); loadProducts(); } catch(err) { alert('Removal failed: ' + err.message); }
  }
};

function closeProductModal() {
  document.getElementById('productModal').style.display = 'none';
}
window.closeProductModal = closeProductModal;

// --- Recipe Tab Logic Enhancements ---

function unitLabel(u) {
  if (localStorage.getItem('pos_language') !== 'ar') return u;
  return { pcs: 'قطعة', kg: 'كجم', g: 'جم', l: 'لتر', ml: 'مل' }[u] || u;
}

function renderRecipeSizeButtons() {
  const container = document.getElementById('recipe-size-selector-container');
  if (!container) return;
  container.innerHTML = '';
  const isRecipe = (document.getElementById('product-type') || {}).value === 'recipe';

  if (!currentSizes.length) {
    const empty = document.createElement('span');
    empty.className = 'text-xs text-slate-500';
    empty.textContent = M('This item has no sizes yet. Add sizes in the Pricing tab, then come back here to give each size its recipe.',
      'الصنف لسه من غير مقاسات. ضيف المقاسات من تبويب الأسعار، وارجع هنا تكتب وصفة كل مقاس.');
    container.appendChild(empty);
    return;
  }

  currentSizes.forEach(function (s) {
    const active = String(currentEditingSizeId) === String(s.id);
    // The size being edited keeps its lines in currentSingleRecipe until the
    // recipe is flushed, so show the live count for it.
    const count = active ? currentSingleRecipe.length : (s.recipe || []).length;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.style.cssText = 'display:flex;flex-direction:column;align-items:flex-start;gap:2px;padding:8px 12px;border-radius:10px;border:1px solid ' +
      (active ? '#2563eb' : '#cbd5e1') + ';background:' + (active ? '#2563eb' : '#ffffff') + ';color:' + (active ? '#ffffff' : '#334155') + ';font-weight:600;font-size:13px;cursor:pointer';
    const sub = document.createElement('span');
    sub.style.cssText = 'font-size:11px;font-weight:500;opacity:.85';
    sub.textContent = count
      ? (isRecipe ? M(count + ' material(s) - cost ' + Number(s.cost || 0).toFixed(2), count + ' خامة - تكلفة ' + Number(s.cost || 0).toFixed(2)) : '')
      : M('no recipe yet', 'من غير وصفة');
    btn.textContent = s.name;
    btn.appendChild(sub);
    btn.onclick = function (e) {
      e.preventDefault();
      if (currentEditingSizeId && String(currentEditingSizeId) !== String(s.id)) {
        const prev = currentSizes.find(function (sz) { return String(sz.id) === String(currentEditingSizeId); });
        if (prev) prev.recipe = [...currentSingleRecipe];
      }
      currentEditingSizeId = s.id;
      currentSingleRecipe = [...(s.recipe || [])];
      renderRecipeSizeButtons();
      renderSingleRecipeTable();
      const msgDiv = document.getElementById('recipe-context-msg');
      if (msgDiv) {
        msgDiv.textContent = M('Editing the recipe of: ' + s.name, 'بتعدل وصفة مقاس: ' + s.name);
        msgDiv.style.display = 'block';
      }
    };
    container.appendChild(btn);
  });
}

window.copyRecipeToAllSizes = function () {
  if (!currentSizes.length) return alert(M('This item has no sizes yet.', 'الصنف لسه من غير مقاسات.'));
  if (!currentEditingSizeId) return alert(M('Choose the size you just finished first.', 'اختار المقاس اللي خلصت وصفته الأول.'));
  const source = currentSizes.find(function (s) { return String(s.id) === String(currentEditingSizeId); });
  if (!source) return;
  const recipe = JSON.parse(JSON.stringify(currentSingleRecipe));
  const cost = Number(source.cost || 0);
  currentSizes.forEach(function (s) {
    if (String(s.id) === String(currentEditingSizeId)) return;
    s.recipe = JSON.parse(JSON.stringify(recipe));
    s.cost = cost;
  });
  renderSizesTable();
  renderRecipeSizeButtons();
  showToast(M('Recipe copied to all ' + currentSizes.length + ' sizes', 'الوصفة اتنسخت على ' + currentSizes.length + ' مقاسات'));
};

// Updating renderSingleRecipeTable to update Total Cost Display


// Unit Conversion Logic
const unitConversions = {
  'kg': { 'kg': 1, 'g': 0.001 },
  'g': { 'kg': 1000, 'g': 1 },
  'l': { 'l': 1, 'ml': 0.001 },
  'ml': { 'l': 1000, 'ml': 1 },
  'pcs': { 'pcs': 1 }
};

function getCompatibleUnits(baseUnit) {
  if (baseUnit === 'kg' || baseUnit === 'g') return ['kg', 'g'];
  if (baseUnit === 'l' || baseUnit === 'ml') return ['l', 'ml'];
  return [baseUnit];
}

function updateRecipeUnitOptions() {
  const ingId = document.getElementById('single-recipe-ingredient').value;
  const unitSelect = document.getElementById('single-recipe-unit');
  if (!ingId || !unitSelect) return;

  const ingredient = window.DB.getIngredient(ingId);
  if (!ingredient) return;

  const units = getCompatibleUnits(ingredient.unit);
  unitSelect.innerHTML = '';
  units.forEach(u => {
    const opt = document.createElement('option');
    opt.value = u;
    opt.textContent = u;
    if (u === ingredient.unit) opt.selected = true; // Default to base
    unitSelect.appendChild(opt);
  });
}


function loadSingleRecipeIngredientsDropdown() {
  const ingredients = window.DB.getIngredients();
  const select = document.getElementById('single-recipe-ingredient');
  if (!select) return;
  select.innerHTML = '<option value="">-- Select --</option>';

  ingredients.forEach(ing => {
    const opt = document.createElement('option');
    opt.value = ing.id;
    opt.textContent = `${ing.name} (${unitLabel(ing.unit)}) - ${parseFloat(ing.cost).toFixed(2)}`;
    select.appendChild(opt);
  });

  select.onchange = updateRecipeUnitOptions;
}

window.addIngredientToSingleRecipe = function () {
  const ingredientId = document.getElementById('single-recipe-ingredient').value;
  const qty = parseFloat(document.getElementById('single-recipe-qty').value);
  const usageUnit = document.getElementById('single-recipe-unit').value;
  const wasteVal = parseFloat(document.getElementById('single-recipe-waste').value) || 0;
  const wasteType = document.getElementById('single-recipe-waste-type').value;

  if (!ingredientId || !Number.isFinite(qty) || qty <= 0 || !Number.isFinite(wasteVal) || wasteVal<0 || (wasteType!=='fixed'&&wasteVal>=100) || !usageUnit) return alert(M('Choose the raw material, the unit and a valid quantity', 'اختار الخامة والوحدة وكمية صحيحة'));

  const ingredient = window.DB.getIngredient(ingredientId);
  const baseUnit = ingredient.unit;

  // Calculate Factor: Usage Unit -> Base Unit
  // e.g. Usage: g, Base: kg. Factor = 0.001
  let conversionFactor = 1;
  if (unitConversions[baseUnit] && unitConversions[baseUnit][usageUnit] !== undefined) {
    // Wait, structure above is Base -> Targets? No.
    // If Base is kg. Usage is g. Value is 0.001. So 500g * 0.001 = 0.5kg. Correct.
    conversionFactor = unitConversions[baseUnit][usageUnit];
  } else if (unitConversions[usageUnit] && unitConversions[usageUnit][baseUnit]) {
    // If Usage is kg, Base is g. Factor is 1000.
    conversionFactor = unitConversions[usageUnit][baseUnit];
    // Wait, logic check.
    // If I have 1kg (Usage), and Base is g. I need 1000g.
    // My table: 'kg': {'g': 0.001} means 1g = 0.001kg.
    // So if usage is 'kg' and base is 'g'. I need 'kg' -> 'g'.
    // 1 kg = 1000 g.
    // Table needs to be bi-directional or smarter.
  }

  // Revised Conversion Logic
  // We want to convert UsageQty to BaseQty.
  // usageQty * factor = baseQty.

  if (baseUnit === 'kg' && usageUnit === 'g') conversionFactor = 0.001;
  else if (baseUnit === 'g' && usageUnit === 'kg') conversionFactor = 1000;
  else if (baseUnit === 'l' && usageUnit === 'ml') conversionFactor = 0.001;
  else if (baseUnit === 'ml' && usageUnit === 'l') conversionFactor = 1000;
  else conversionFactor = 1;

  // Cost per Usage Unit
  // Cost is per Base Unit.
  // Cost per Usage Unit = Base Cost * Conversion Factor?
  // e.g. Base Cost $10/kg. Usage Unit g. Factor 0.001. Cost/g = $10 * 0.001 = $0.01. Correct.
  const costPerUsageUnit = ingredient.cost * conversionFactor;

  currentSingleRecipe.push({
    ingredientId: parseInt(ingredientId),
    name: ingredient.name,
    unit: usageUnit, // Store the Usage Unit
    baseUnit: baseUnit,
    qty: qty,
    conversionFactor: conversionFactor,
    wasteValue: wasteVal,
    wasteType: wasteType,
    costPerUnit: costPerUsageUnit // Visual Cost per Usage Unit
  });

  renderSingleRecipeTable();
  document.getElementById('single-recipe-qty').value = '';
  document.getElementById('single-recipe-waste').value = 0;
};

function renderSingleRecipeTable() {
  const tbody = document.getElementById('single-recipe-body');
  if (!tbody) return;
  tbody.innerHTML = '';
  let totalCost = 0;

  if (!currentSingleRecipe.length) {
    const empty = document.createElement('tr');
    empty.innerHTML = '<td colspan="6" class="px-4 py-6 text-center text-sm text-slate-400">' +
      M('No raw materials in this recipe yet. Add them above.', 'لسه مفيش خامات في الوصفة. ضيفها من فوق.') + '</td>';
    tbody.appendChild(empty);
    const totalElEmpty = document.getElementById('display-total-cost');
    if (totalElEmpty) totalElEmpty.textContent = '0.00';
    return;
  }

  currentSingleRecipe.forEach((item, index) => {
    const ingredient = window.DB.getIngredient(item.ingredientId);
    const convFactor = item.conversionFactor || 1;
    const unitCost = parseFloat(item.costPerUnit || (ingredient ? ingredient.cost * convFactor : 0));
    const netQty = parseFloat(item.qty);
    const wasteVal = parseFloat(item.wasteValue || 0);
    const wasteType = item.wasteType || 'percent';

    let grossQty = 0;
    if (wasteType === 'fixed') {
      grossQty = netQty + wasteVal;
    } else {
      if (wasteVal >= 100) grossQty = netQty;
      else {
        const yieldPercent = (100 - wasteVal) / 100;
        grossQty = netQty / yieldPercent;
      }
    }

    let lineCost;
    try { lineCost = window.recipeLineCost(item, ingredient); } catch (e) { lineCost = NaN; }
    totalCost += lineCost;

    const wasteDisplay = (wasteType === 'fixed' ? wasteVal + ' ' + M('fixed', 'ثابت') : wasteVal + '%') +
      ' <span class="text-xs text-slate-400">(' + grossQty.toFixed(3) + ' ' + unitLabel(item.unit || '') + ')</span>';

    const row = document.createElement('tr');
    row.innerHTML = `
      <td class="px-4 py-3 font-medium text-slate-700">${item.name}</td>
      <td class="px-4 py-3 text-slate-700">${netQty}</td>
      <td class="px-4 py-3 text-slate-500">${unitLabel(item.unit || '')}</td>
      <td class="px-4 py-3 text-slate-500">${wasteDisplay}</td>
      <td class="px-4 py-3 text-slate-700">${Number.isFinite(lineCost) ? lineCost.toFixed(2) : M('Needs review', 'محتاج مراجعة')}</td>
      <td class="px-4 py-3"><button type="button" class="px-2 py-1 bg-red-50 text-red-600 rounded text-xs font-bold hover:bg-red-100" onclick="removeSingleRecipeItem(${index})">x</button></td>
    `;
    tbody.appendChild(row);
  });

  const displayTotal = document.getElementById('display-total-cost');
  if (displayTotal) displayTotal.textContent = Number.isFinite(totalCost) ? totalCost.toFixed(2) : M('Needs review', 'محتاج مراجعة');

  const costInput = document.getElementById('product-cost');
  if (costInput && (document.getElementById('product-type') || {}).value === 'recipe') costInput.value = Number.isFinite(totalCost) ? totalCost.toFixed(2) : '';

  if (currentEditingSizeId && (document.getElementById('product-type') || {}).value === 'recipe') {
    const s = currentSizes.find(function (sz) { return String(sz.id) === String(currentEditingSizeId); });
    if (s) {
      s.cost = totalCost;
      const costCell = document.getElementById('size-cost-' + s.id);
      if (costCell) costCell.textContent = Number.isFinite(totalCost) ? totalCost.toFixed(2) : '-';
    }
  }
}

window.removeSingleRecipeItem = function (index) {
  currentSingleRecipe.splice(index, 1);
  renderSingleRecipeTable();
};

window.openRecipeForSizeInModal = function (index) {
  const size = currentSizes[index];
  currentRecipe = size.recipe || [];
  currentRecipeProductId = null;

  document.getElementById('recipeItemName').textContent = "Size: " + size.name;
  document.getElementById('recipeModal').style.display = 'flex';
  document.getElementById('recipeModal').dataset.mode = 'memory';
  document.getElementById('recipeModal').dataset.sizeIndex = index;

  const sel = document.getElementById('recipe-size-selector-container');
  if (sel) sel.style.display = 'none';

  renderRecipeTable();
  loadRecipeIngredientsDropdown();
};

const originalSaveRecipe = window.saveRecipe;
window.saveRecipe = function () {
  const modal = document.getElementById('recipeModal');
  if (modal.dataset.mode === 'memory') {
    const index = parseInt(modal.dataset.sizeIndex);
    if (currentSizes[index]) {
      currentSizes[index].recipe = [...currentRecipe];
      const total = parseFloat(document.getElementById('recipeTotalCost').textContent) || 0;
      currentSizes[index].cost = total;
      renderSizesTable();
      closeRecipeModal();
    }
  } else {
    originalSaveRecipe();
  }
};

window.addEventListener('SystemDataReady', () => {
  loadProducts();
  loadCategories();
});


// ===================== BUNDLES / عروض =====================
window.bundleComponentProducts = function () {
  return window.DB.getParts().filter(p => p.isActive !== false && !(p.itemType === 'bundle' || p.type === 'bundle'));
};

window.loadBundleItemDropdown = function () {
  const select = document.getElementById('bundle-item-select');
  if (!select) return;
  const previous = select.value;
  select.innerHTML = '<option value="">' + M('-- Choose an item --', '-- اختر صنف --') + '</option>';
  window.bundleComponentProducts().forEach(p => {
    const opt = document.createElement('option');
    opt.value = p.id;
    opt.textContent = p.name + (p.category ? ' - ' + p.category : '');
    select.appendChild(opt);
  });
  if (previous) select.value = previous;
  window.onBundleItemSelected();
};

window.onBundleItemSelected = function () {
  const select = document.getElementById('bundle-item-select');
  const sizeSelect = document.getElementById('bundle-item-size');
  if (!select || !sizeSelect) return;
  const product = window.DB.getPart(select.value);
  sizeSelect.innerHTML = '';
  if (product && product.hasSizes && (product.sizes || []).length) {
    sizeSelect.style.display = 'block';
    product.sizes.filter(s => s.isActive !== false).forEach(size => {
      const opt = document.createElement('option');
      opt.value = size.id;
      opt.textContent = size.name;
      sizeSelect.appendChild(opt);
    });
  } else {
    sizeSelect.style.display = 'none';
  }
};

window.addBundleItem = function () {
  const select = document.getElementById('bundle-item-select');
  const sizeSelect = document.getElementById('bundle-item-size');
  const qtyInput = document.getElementById('bundle-item-qty');
  if (!select || !select.value) return alert(M('Choose an item', 'اختار صنف'));
  const product = window.DB.getPart(select.value);
  if (!product) return alert(M('That item is not in the menu', 'الصنف مش موجود'));
  const qty = Math.max(1, Math.floor(Number(qtyInput && qtyInput.value) || 1));
  const size = product.hasSizes ? (product.sizes || []).find(s => String(s.id) === String(sizeSelect && sizeSelect.value)) : null;
  if (product.hasSizes && !size) return alert(M('Choose a size for this item', 'اختار مقاس للصنف'));
  currentBundleItems.push({ productId: String(product.id), qty, sizeId: size ? String(size.id) : null, sizeName: size ? size.name : '' });
  if (qtyInput) qtyInput.value = 1;
  renderBundleItems();
};

window.removeBundleItem = function (index) {
  currentBundleItems.splice(index, 1);
  renderBundleItems();
};

window.renderBundleItems = function () {
  const body = document.getElementById('bundle-items-body');
  if (!body) return;
  body.innerHTML = '';
  currentBundleItems.forEach((line, index) => {
    const product = window.DB.getPart(line.productId);
    const size = product && product.hasSizes ? (product.sizes || []).find(s => String(s.id) === String(line.sizeId)) : null;
    const unitPrice = Number((size ? size.price : product && product.price) || 0);
    const tr = document.createElement('tr');
    tr.className = 'border-b border-slate-100';
    tr.innerHTML = `
      <td class="px-3 py-2 font-medium text-slate-700">${product ? product.name : M('(deleted)', '(محذوف)')}</td>
      <td class="px-3 py-2 text-slate-500">${size ? size.name : '-'}</td>
      <td class="px-3 py-2 text-slate-700">${line.qty}</td>
      <td class="px-3 py-2 text-slate-500">${unitPrice.toFixed(2)}</td>
      <td class="px-3 py-2 text-right"><button type="button" onclick="removeBundleItem(${index})" class="text-red-600 text-xs font-bold">${M('Remove', 'حذف')}</button></td>
    `;
    body.appendChild(tr);
  });
  const totalEl = document.getElementById('bundle-reference-total');
  if (totalEl) {
    const total = currentBundleItems.reduce((sum, line) => {
      const product = window.DB.getPart(line.productId);
      const size = product && product.hasSizes ? (product.sizes || []).find(s => String(s.id) === String(line.sizeId)) : null;
      return sum + Number((size ? size.price : product && product.price) || 0) * Number(line.qty || 0);
    }, 0);
    totalEl.textContent = currentBundleItems.length
      ? M('Item prices if sold separately: ' + total.toFixed(2) + ' - for reference only, the offer price above is what sells.',
          'مجموع أسعار الأصناف لو اتباعوا لوحدهم: ' + total.toFixed(2) + ' - للمراجعة فقط، سعر العرض اللي فوق هو اللي هيتباع.')
      : M('No items in the offer yet.', 'لسه مفيش أصناف في العرض.');
  }
};
