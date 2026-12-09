/**
 * Tashgheel Restaurants - Salesmen & Payroll App
 * Manages Staff, Attendance, Financials (Loans/Bonuses), and Payroll.
 * Tracks Achieved Sales instead of Service Visits.
 */

// Hybrid Translation Helper (T: 't' and 'tr' are used as local variable names below)
const T = (keyOrEn, ar) => {
  const lang = localStorage.getItem('pos_language') || 'en';
  if (ar !== undefined) return lang === 'ar' ? ar : keyOrEn;
  if (window.translations && window.translations[keyOrEn]) {
    return window.translations[keyOrEn][lang];
  }
  return keyOrEn;
};

// Global State
let allEmployees = [];
let attendanceData = {}; // Key: "YYYY-MM-DD", Value: { empId: { actualHours: 8, status: 'present' } }
let financialData = []; // Array of Transactions
let payrollData = {}; // Key: "YYYY-MM", Value: { status: 'closed', data: [...] }
let employeeTargets = {}; // Key: "YYYY-MM", Value: { empId: { target: 10000, achieved: 0 } }

// Initialization
document.addEventListener('DOMContentLoaded', () => {
  // 1. Initialize Tabs
  setupTabs();

  // 2. Setup Pickers BEFORE loading data: the targets table reads the month/year
  //    selects, and an empty picker renders every stored target as 0.
  setupDatePickers();

  // 3. Load Data
  loadAllData();

  // 4. Server data can land after first paint; re-read the store and re-render
  //    then, so a table of zeros is never left on screen (or saved over the
  //    real targets).
  if (window.SystemReady) {
    refreshTargetsFromStore(true);
  } else {
    window.addEventListener('SystemDataReady', () => refreshTargetsFromStore(true));
  }

  // 5. Re-render JS-built content when the language switches
  window.addEventListener('languageChanged', () => {
    setupDatePickers();
    renderEmployeesTable();
    loadTargetsTable();
    loadFinancialHistory();
  });
});

function setupTabs() {
  const tabs = document.querySelectorAll('.tab-btn');
  const contents = document.querySelectorAll('.tab-content');

  tabs.forEach(tab => {
    tab.addEventListener('click', () => {
      // Remove active
      tabs.forEach(t => t.classList.remove('active'));
      contents.forEach(c => c.classList.remove('active'));

      // Add active
      tab.classList.add('active');
      document.getElementById(tab.dataset.tab).classList.add('active');

      // Targets are stored data: if the table was never rendered (data or
      // pickers were not ready at load), render it now. Never re-render a
      // table the user may already be editing.
      if (tab.dataset.tab === 'tab-targets' && !document.querySelector('.target-input')) {
        refreshTargetsFromStore(true);
      }
    });
  });
}

function setupDatePickers() {
  // Today for Attendance
  document.getElementById('attendance-date').valueAsDate = new Date();

  // Financial Form Date
  document.getElementById('fin-date').valueAsDate = new Date();

  // Payroll Selects
  populateMonthYearSelects('payroll-month', 'payroll-year');
  populateMonthYearSelects('hist-month', 'hist-year');

  // Targets Month (month/year selects so month names follow the UI language)
  populateMonthYearSelects('targets-month', 'targets-year');
}

function populateMonthYearSelects(monthId, yearId) {
  const monthSelect = document.getElementById(monthId);
  const yearSelect = document.getElementById(yearId);

  if (!monthSelect || !yearSelect) return;

  const months = (localStorage.getItem('pos_language') || 'en') === 'ar'
    ? ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"]
    : ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  monthSelect.innerHTML = months.map((m, i) => `<option value="${i + 1}">${m}</option>`).join('');

  // Set current month
  monthSelect.value = new Date().getMonth() + 1;

  const currentYear = new Date().getFullYear();
  yearSelect.innerHTML = '';
  for (let y = currentYear - 1; y <= currentYear + 1; y++) {
    yearSelect.innerHTML += `<option value="${y}">${y}</option>`;
  }
  yearSelect.value = currentYear;
}


async function loadAllData() {
  // 1. Employees from DB (Salesmen/Technicians)
  allEmployees = window.DB.getSalesmen() || [];
  renderEmployeesTable();
  populateEmployeeSelects();

  // 2. Attendance
  // Stored in 'config' or new key? Let's use 'expenses' logic or a new key 'attendance'
  // DB.js doesn't have getAttendance. We can use EnhancedSecurity directly for new keys.
  attendanceData = window.EnhancedSecurity.getSecureData('attendance') || {};

  // 3. Financials (Loans/Bonus)
  // We can store this in 'expenses' with a special flag OR new 'emp_financials'
  financialData = window.EnhancedSecurity.getSecureData('emp_financials') || [];
  if (typeof renderFinancialHistory === 'function') {
    renderFinancialHistory();
  }

  // 4. Payroll History
  payrollData = window.EnhancedSecurity.getSecureData('payroll_history') || {};

  // 5. Targets
  employeeTargets = window.EnhancedSecurity.getSecureData('emp_targets') || {};
  loadTargetsTable(); // For default month

  console.log("✅ All Payroll Data Loaded");
}

// ================= TAB 1: STAFF MANAGEMENT =================
// Display-only label for the built-in roles; custom roles pass through unchanged.
function roleDisplayName(role) {
  const map = {
    'Manager': T('role_manager'), 'Cashier': T('role_cashier'), 'Waiter': T('role_waiter'),
    'Delivery Man': T('role_delivery'), 'Chef': T('role_chef')
  };
  return map[role] || role || T('staff_fallback');
}

function renderEmployeesTable() {
  const tbody = document.getElementById('employees-table-body');
  tbody.innerHTML = '';

  allEmployees.forEach(emp => {
    const tr = document.createElement('tr');
    tr.className = "hover:bg-slate-50 transition-colors group";

    tr.innerHTML = `
            <td class="px-6 py-4 font-medium text-slate-900">${emp.name}</td>
            <td class="px-6 py-4">
                <span class="px-2 py-1 rounded-full text-xs font-bold bg-blue-50 text-blue-700 border border-blue-100">${roleDisplayName(emp.role)}</span>
            </td>
            <td class="px-6 py-4 font-mono text-slate-600">${parseFloat(emp.baseSalary || 0).toFixed(2)}</td>
            <td class="px-6 py-4 text-slate-500">${emp.shiftHours || 9} ${T('h', 'س')}</td>
            <td class="px-6 py-4 text-slate-500">${emp.mobile || '-'}</td>
            <td class="px-6 py-4 flex gap-2">
                <button class="w-8 h-8 flex items-center justify-center bg-amber-50 text-amber-600 hover:bg-amber-100 rounded-lg transition-colors border border-amber-100" onclick="editEmployee(${emp.id})">
                    <span class="material-symbols-outlined text-[18px]">edit</span>
                </button>
                <button class="w-8 h-8 flex items-center justify-center bg-red-50 text-red-600 hover:bg-red-100 rounded-lg transition-colors border border-red-100" onclick="deleteEmployee(${emp.id})">
                    <span class="material-symbols-outlined text-[18px]">delete</span>
                </button>
            </td>
        `;
    tbody.appendChild(tr);
  });
}

// Modal Functions
let editingEmpId = null;

window.toggleRoleOther = function() {
  const select = document.getElementById('emp-role-select');
  const otherInput = document.getElementById('emp-role-other');
  if (select && otherInput) {
    if (select.value === 'Other') {
      otherInput.classList.remove('hidden');
      otherInput.focus();
    } else {
      otherInput.classList.add('hidden');
      otherInput.value = '';
    }
  }
};

// Open Modal
function openEmployeeModal() {
  editingEmpId = null;
  document.getElementById('employee-form').reset();

  const roleOther = document.getElementById('emp-role-other');
  if (roleOther) {
    roleOther.value = '';
    roleOther.classList.add('hidden');
  }

  // Populate Linked User Dropdown
  const userSelect = document.getElementById('emp-user-link');
  if (userSelect) {
    userSelect.innerHTML = '<option value="">' + T('none_option') + '</option>';

    let users = [];
    // 1. Try Shared DB Access
    if (window.DB && window.DB.getUsers) {
      users = window.DB.getUsers();
    }

    // 2. Try Secure Storage Direct
    if ((!users || users.length === 0) && window.EnhancedSecurity) {
      users = window.EnhancedSecurity.getSecureData('users') || [];
    }

    // 3. Try LocalStorage Direct
    if (!users || users.length === 0) {
      try {
        users = JSON.parse(localStorage.getItem('users') || '[]');
      } catch (e) { }
    }

    console.log("Employees Page: Loaded Users ->", users);

    if (users && users.length > 0) {
      // Deduplicate
      const seen = new Set();
      users.forEach(u => {
        if (u.username && !seen.has(u.username)) {
          seen.add(u.username);
          const opt = document.createElement('option');
          opt.value = u.username;
          opt.textContent = `${u.username} (${u.role || 'User'})`;
          userSelect.appendChild(opt);
        }
      });
    } else {
      const opt = document.createElement('option');
      opt.value = "";
      opt.textContent = T('no_users_found');
      opt.disabled = true;
      userSelect.appendChild(opt);
    }
  }

  document.getElementById('employee-modal').style.display = 'flex';
}

function closeEmployeeModal() {
  document.getElementById('employee-modal').style.display = 'none';
}

function editEmployee(id) {
  const emp = allEmployees.find(e => e.id === id);
  if (!emp) return;

  // Make sure dropdown options exist by calling openEmployeeModal first
  openEmployeeModal();

  editingEmpId = id;
  document.getElementById('emp-name').value = emp.name;
  
  const standardRoles = ["Manager", "Cashier", "Waiter", "Delivery Man", "Chef"];
  const roleSelect = document.getElementById('emp-role-select');
  const roleOther = document.getElementById('emp-role-other');
  if (roleSelect && roleOther) {
    if (standardRoles.includes(emp.role)) {
      roleSelect.value = emp.role;
      roleOther.value = '';
      roleOther.classList.add('hidden');
    } else {
      roleSelect.value = 'Other';
      roleOther.value = emp.role || '';
      roleOther.classList.remove('hidden');
    }
  }

  document.getElementById('emp-nid').value = emp.nationalId || '';
  document.getElementById('emp-phone').value = emp.mobile || '';
  document.getElementById('emp-salary').value = emp.baseSalary || '';
  document.getElementById('emp-days').value = emp.workingDays || 26;
  document.getElementById('emp-hours').value = emp.shiftHours || 9;
  document.getElementById('emp-address').value = emp.address || '';
  
  const userLink = document.getElementById('emp-user-link');
  if (userLink) {
    userLink.value = emp.linkedUser || '';
  }

  document.getElementById('employee-modal').style.display = 'flex';
}

function deleteEmployee(id) {
  if (confirm(T('Are you sure you want to delete this employee?', 'هل أنت متأكد من حذف هذا الموظف؟'))) {
    window.DB.deleteSalesman(id);
    loadAllData();
  }
}

// Form Submit
document.getElementById('employee-form').addEventListener('submit', (e) => {
  e.preventDefault();

  const roleSelect = document.getElementById('emp-role-select');
  let selectedRole = roleSelect ? roleSelect.value : '';
  if (selectedRole === 'Other') {
    selectedRole = document.getElementById('emp-role-other')?.value.trim() || 'Other';
  }

  const newEmp = {
    id: editingEmpId || Date.now(),
    name: document.getElementById('emp-name').value,
    role: selectedRole,
    nationalId: document.getElementById('emp-nid').value,
    mobile: document.getElementById('emp-phone').value,
    baseSalary: parseFloat(document.getElementById('emp-salary').value) || 0,
    workingDays: parseInt(document.getElementById('emp-days').value) || 26,
    shiftHours: parseInt(document.getElementById('emp-hours').value) || 9,
    address: document.getElementById('emp-address').value,
    linkedUser: document.getElementById('emp-user-link')?.value || ''
  };

  window.DB.saveSalesman(newEmp);
  closeEmployeeModal();
  loadAllData();
});


// ================= TAB 2: ATTENDANCE =================
function loadAttendanceForDate() {
  const date = document.getElementById('attendance-date').value;
  if (!date) return;

  const tbody = document.getElementById('attendance-table-body');
  tbody.innerHTML = '';

  const daysData = attendanceData[date] || {};

  allEmployees.forEach(emp => {
    // Get existing record OR default
    const record = daysData[emp.id] || { actualHours: emp.shiftHours || 9, status: 'present' }; // Default to full shift

    const expected = emp.shiftHours || 9;
    const diff = record.actualHours - expected;
    const statusColorClass = diff < 0 ? 'text-red-600' : (diff > 0 ? 'text-green-600' : 'text-slate-400');
    const diffText = diff > 0 ? `+${diff}` : `${diff}`;

    const tr = document.createElement('tr');
    tr.className = "hover:bg-slate-50 transition-colors";

    tr.innerHTML = `
            <td class="px-4 py-3 font-medium text-slate-900">${emp.name}</td>
            <td class="px-4 py-3 text-slate-500">${expected} ${T('H', 'س')}</td>
            <td class="px-4 py-3">
                <input type="number" class="w-24 p-1 border border-slate-300 rounded text-center focus:ring-2 focus:ring-blue-500 outline-none text-sm font-bold bg-white" 
                       value="${record.actualHours}" 
                       min="0" max="24" step="0.5"
                       onchange="updateAttendanceRow(this, ${expected}, ${emp.id})">
            </td>
            <td class="px-4 py-3 font-bold ${statusColorClass} font-mono">${diffText} ${T('H', 'س')}</td>
            <td class="px-4 py-3">
                <select class="p-1 border border-slate-300 rounded text-sm bg-white focus:ring-2 focus:ring-blue-500 outline-none" onchange="updateAttendanceStatus(this, ${emp.id})">
                    <option value="present" ${record.status === 'present' ? 'selected' : ''}>${T('status_present')}</option>
                    <option value="absent" ${record.status === 'absent' ? 'selected' : 'class="text-red-500"'}>${T('status_absent')}</option>
                    <option value="leave" ${record.status === 'leave' ? 'selected' : ''}>${T('status_leave')}</option>
                    <option value="off" ${record.status === 'off' ? 'selected' : ''}>${T('status_off')}</option>
                </select>
            </td>
        `;
    // Store ref to data
    tr.dataset.empid = emp.id;
    tbody.appendChild(tr);
  });
}

function updateAttendanceRow(input, expected, empId) {
  const actual = parseFloat(input.value) || 0;
  const diff = actual - expected;
  const tdDiff = input.parentElement.nextElementSibling;

  tdDiff.textContent = (diff > 0 ? '+' : '') + diff + ' ' + T('H', 'س');
  tdDiff.style.color = diff < 0 ? 'red' : (diff > 0 ? 'green' : 'black');
}

function saveAttendance() {
  const date = document.getElementById('attendance-date').value;
  if (!date) return;

  const tbody = document.getElementById('attendance-table-body');
  const rows = tbody.querySelectorAll('tr');

  if (!attendanceData[date]) attendanceData[date] = {};

  rows.forEach(row => {
    const empId = row.dataset.empid;
    const actual = parseFloat(row.querySelector('input[type="number"]').value) || 0;
    const status = row.querySelector('select').value;

    attendanceData[date][empId] = {
      actualHours: status === 'absent' ? 0 : actual,
      status: status
    };
  });

  window.EnhancedSecurity.storeSecureData('attendance', attendanceData);
  alert(T('Attendance Saved Successfully for ', 'تم حفظ الحضور بنجاح ليوم ') + date);
}

// ================= TAB 2a: TARGETS =================
function targetsPickerValue() {
  const monthEl = document.getElementById('targets-month');
  const yearEl = document.getElementById('targets-year');
  if (!monthEl || !yearEl) return null;
  const m = parseInt(monthEl.value, 10);
  const y = parseInt(yearEl.value, 10);
  // An unpopulated picker must not turn into the key "NaN-NaN", which would
  // render every target as 0 and let حفظ overwrite the stored values.
  if (!m || !y) return null;
  return `${y}-${String(m).padStart(2, '0')}`; // YYYY-MM
}

// Re-read the target store (boot hydration can finish after the first render)
// and redraw the table, unless the user is already typing in it.
function refreshTargetsFromStore(reloadEmployees) {
  employeeTargets = window.EnhancedSecurity.getSecureData('emp_targets') || {};
  if (reloadEmployees) {
    allEmployees = window.DB.getSalesmen() || [];
    renderEmployeesTable();
    populateEmployeeSelects();
  }
  if (document.querySelector('.target-input[data-dirty="1"]')) return;
  loadTargetsTable();
}

function loadTargetsTable() {
  const month = targetsPickerValue();
  if (!month) return;

  const tbody = document.getElementById('targets-table-body');
  if (!tbody) return;
  tbody.innerHTML = '';

  const monthTargets = employeeTargets[month] || {};

  allEmployees.forEach(emp => {
    const tVal = monthTargets[emp.id] ? monthTargets[emp.id].target : 0;

    const tr = document.createElement('tr');
    tr.className = "hover:bg-slate-50 transition-colors";
    tr.innerHTML = `
            <td class="px-6 py-3 font-medium text-slate-900">${emp.name}</td>
            <td class="px-6 py-3">
                <div class="flex items-center gap-2">
                    <span class="text-slate-400 font-bold">${T('EGP', 'ج.م')}</span>
                    <input type="number" class="target-input w-32 p-2 border border-slate-300 rounded-lg text-right font-mono font-bold focus:ring-2 focus:ring-green-500 outline-none" data-empid="${emp.id}" value="${tVal}">
                </div>
            </td>
        `;
    const input = tr.querySelector('.target-input');
    if (input) input.addEventListener('input', () => { input.dataset.dirty = '1'; });
    tbody.appendChild(tr);
  });
}

async function saveTargets() {
  const month = targetsPickerValue();
  if (!month) { alert(T('Select Month', 'اختر الشهر')); return; }

  const inputs = document.querySelectorAll('.target-input');
  // Nothing rendered means the store was not read yet: saving would write an
  // empty/zeroed month over the real targets.
  if (!inputs.length) { alert(T('Targets are still loading. Reload the page and try again.', 'الأهداف لسه بتتحمل. أعد تحميل الصفحة وحاول تاني.')); return; }

  if (!employeeTargets[month]) employeeTargets[month] = {};

  inputs.forEach(input => {
    const empId = input.dataset.empid;
    const val = parseFloat(input.value) || 0;
    const stored = employeeTargets[month][empId];

    // A field the user never touched that shows 0 while a real target is
    // stored was not rendered from the store. Keep the stored target instead
    // of zeroing it.
    if (input.dataset.dirty !== '1' && stored && (parseFloat(stored.target) || 0) !== 0 && val === 0) return;

    employeeTargets[month][empId] = {
      target: val,
      achieved: 0 // Will be calc'd dynamically
    };
  });

  const saved = await window.EnhancedSecurity.storeSecureData('emp_targets', employeeTargets);
  if (saved === false) {
    alert(T('Targets were not saved. Check the connection and try again.', 'الأهداف ما اتحفظتش. راجع الاتصال وحاول تاني.'));
    return;
  }
  alert(T('Targets Saved!', 'تم حفظ الأهداف!'));
}


// ================= TAB 3: FINANCIALS =================
function populateEmployeeSelects() {
  const s1 = document.getElementById('fin-employee');
  s1.innerHTML = '';
  allEmployees.forEach(e => {
    s1.innerHTML += `<option value="${e.id}">${e.name}</option>`;
  });
  // Trigger history load
  loadFinancialHistory();
}

document.getElementById('financial-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const empId = document.getElementById('fin-employee').value;
  const type = document.getElementById('fin-type').value;
  const amount = parseFloat(document.getElementById('fin-amount').value);
  const date = document.getElementById('fin-date').value;
  const reason = document.getElementById('fin-reason').value;

  const emp = allEmployees.find(x => x.id == empId);

  const trans = {
    id: Date.now(),
    empId,
    empName: emp ? emp.name : 'Unknown',
    type,
    amount,
    date,
    reason
  };

  financialData.push(trans);
  window.EnhancedSecurity.storeSecureData('emp_financials', financialData);

  alert(T('Transaction Added', 'تمت إضافة الحركة'));
  e.target.reset();
  document.getElementById('fin-date').valueAsDate = new Date();
  loadFinancialHistory();
});

function loadFinancialHistory() {
  const m = parseInt(document.getElementById('hist-month').value);
  const y = parseInt(document.getElementById('hist-year').value);

  const tbody = document.getElementById('financials-history-body');
  tbody.innerHTML = '';

  const filtered = financialData.filter(t => {
    const d = new Date(t.date);
    return d.getMonth() + 1 === m && d.getFullYear() === y;
  });

  filtered.forEach(t => {
    const row = document.createElement('tr');
    row.className = "hover:bg-slate-50 transition-colors border-b border-slate-50 last:border-0";

    const badgeClass = t.type === 'bonus'
      ? 'bg-green-100 text-green-700 border-green-200'
      : 'bg-red-100 text-red-700 border-red-200';

    const icon = t.type === 'bonus' ? 'trending_up' : 'trending_down';

    row.innerHTML = `
            <td class="px-4 py-3 text-slate-500 text-xs">${t.date}</td>
            <td class="px-4 py-3 font-medium text-slate-800">${t.empName}</td>
            <td class="px-4 py-3">
                <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-bold border ${badgeClass}">
                    <span class="material-symbols-outlined text-[14px]">${icon}</span>
                    ${t.type === 'bonus' ? T('BONUS', 'مكافأة') : T('DEDUCTION', 'خصم')}
                </span>
            </td>
            <td class="px-4 py-3 font-mono font-bold text-slate-800">${parseFloat(t.amount).toFixed(2)}</td>
            <td class="px-4 py-3 text-slate-600 text-sm max-w-xs truncate" title="${t.reason || ''}">${t.reason || '-'}</td>
            <td class="px-4 py-3">
                <button class="w-6 h-6 flex items-center justify-center bg-red-50 text-red-600 hover:bg-red-100 rounded transition-colors" onclick="deleteTransaction(${t.id})">
                    <span class="material-symbols-outlined text-[14px]">close</span>
                </button>
            </td>
        `;
    tbody.appendChild(row);
  });
}

function deleteTransaction(id) {
  if (confirm(T('Delete this transaction?', 'حذف هذه الحركة؟'))) {
    financialData = financialData.filter(t => t.id !== id);
    window.EnhancedSecurity.storeSecureData('emp_financials', financialData);
    loadFinancialHistory();
  }
}

// ================= TAB 4: PAYROLL CALCULATION =================
let currentPayrollCalculation = [];

async function calculatePayrollPreview() {
  const m = parseInt(document.getElementById('payroll-month').value);
  const y = parseInt(document.getElementById('payroll-year').value);
  const payrollKey = `${y}-${String(m).padStart(2, '0')}`;

  console.log(`Calculating Payroll for ${payrollKey}`);

  // Check if valid period
  if (payrollData[payrollKey] && payrollData[payrollKey].status === 'closed') {
    renderClosedPayroll(payrollData[payrollKey]);
    return;
  }

  // Prepare Calculation
  const reportDate = new Date().toLocaleDateString();
  const printDateEl = document.getElementById('print-date');
  if (printDateEl) printDateEl.textContent = T(`Period: ${m}/${y} - Generated: ${reportDate}`, `الفترة: ${m}/${y} - أُصدر: ${reportDate}`);

  const tbody = document.getElementById('payroll-preview-body');
  tbody.innerHTML = '<tr><td colspan="8" class="text-center py-4"><div class="inline-block w-6 h-6 border-2 border-blue-500 border-t-transparent rounded-full animate-spin"></div> ' + T('Calculating...', 'جار الحساب...') + '</td></tr>';

  try {
    // Fetch necessary data
    // 1. Sales (Restaurants: Sales Orders) - FETCH FROM SERVER
    const startDate = `${y}-${String(m).padStart(2, '0')}-01`;
    const endDate = new Date(y, m, 0).toISOString().split('T')[0]; // Last day of month

    let monthSales = [];
    try {
      const salesData = await window.apiFetch(`/reports/history?from=${startDate}&to=${endDate}`);
      monthSales = salesData.sales || [];
    } catch (err) {
      console.error("Failed to fetch sales for payroll:", err);
      tbody.innerHTML = `<tr><td colspan="8" class="text-center text-red-500">${T('Error fetching sales data. Please check connection.', 'خطأ في جلب بيانات المبيعات. تحقق من الاتصال.')}</td></tr>`;
      return;
    }

    // 2. Financials
    const monthFinancials = financialData.filter(t => {
      const d = new Date(t.date);
      return d.getMonth() + 1 === m && d.getFullYear() === y;
    });

    // 3. Attendance
    // Filter attendance keys that match YYYY-MM
    // attendanceData keys are YYYY-MM-DD
    const monthAttendance = {};
    Object.keys(attendanceData).forEach(dateStr => {
      const d = new Date(dateStr);
      if (d.getMonth() + 1 === m && d.getFullYear() === y) {
        // Merge inner data
        const dayData = attendanceData[dateStr];
        Object.keys(dayData).forEach(empId => {
          if (!monthAttendance[empId]) monthAttendance[empId] = { totalHours: 0, presentDays: 0, absentDays: 0 };
          const record = dayData[empId];
          if (record.status === 'present' || record.status === 'leave') {
            monthAttendance[empId].totalHours += parseFloat(record.actualHours || 0);
            monthAttendance[empId].presentDays++;
          } else if (record.status === 'absent') {
            monthAttendance[empId].absentDays++;
          }
        });
      }
    });

    currentPayrollCalculation = [];

    // Calculate per Employee
    allEmployees.forEach(emp => {
      // A. Basic Info
      const baseSalary = parseFloat(emp.baseSalary) || 0;
      const expectedDays = parseFloat(emp.workingDays) || 26;
      const shiftHours = parseFloat(emp.shiftHours) || 9;

      // Hourly Rate (Simplistic: Base / (Days * Hours))
      // Or Base / 30 / Hours?
      // Let's use Base / (ExpectedDays * ShiftHours)
      let hourlyRate = 0;
      if (expectedDays > 0 && shiftHours > 0) {
        hourlyRate = baseSalary / (expectedDays * shiftHours);
      }

      // B. Attendance Calc
      const att = monthAttendance[emp.id] || { totalHours: 0, presentDays: 0 };
      const expectedMonthHours = expectedDays * shiftHours;
      const diffHours = att.totalHours - expectedMonthHours;

      // Value of Diff
      // Overtime = Rate * 1.5? (Configurable?) Let's assume 1.0 for simplicity or 1.5 for positive
      let diffValue = diffHours * hourlyRate;
      // If negative (shortage), usually 1.0 rate deduction.
      // If positive (overtime), maybe 1.5 rate?
      if (diffHours > 0) diffValue = diffHours * (hourlyRate); // * 1.5 for OT?

      // C. Financials
      const empTrans = monthFinancials.filter(t => t.empId == emp.id);
      const deductions = empTrans.filter(t => t.type === 'deduction').reduce((sum, t) => sum + t.amount, 0);
      const bonuses = empTrans.filter(t => t.type === 'bonus').reduce((sum, t) => sum + t.amount, 0);

      // D. Sales Commission
      // Filter Sales where salesman OR cashier is this employee
      const empSales = monthSales.filter(s =>
        (s.salesman && s.salesman === emp.name) ||
        (s.cashier && s.cashier === emp.name) ||
        (s.createdBy && s.createdBy === emp.username) // Also check createdBy username
      );
      const achievedSales = empSales.reduce((sum, s) => sum + (parseFloat(s.total) || 0), 0);

      // Target Logic
      let commission = 0;
      const targetObj = employeeTargets[payrollKey] ? employeeTargets[payrollKey][emp.id] : null;
      if (targetObj && targetObj.target > 0) {
        if (achievedSales >= targetObj.target) {
          // Reached Target!
          // 1% Commission? 0.5%?
          commission = achievedSales * 0.01; // Example 1%
        }
      }

      // Final Salary
      // Formula: Base + DiffValue(OT/Shortage) - Deductions + Bonuses + Commission
      const finalSalary = baseSalary + diffValue - deductions + bonuses + commission;

      currentPayrollCalculation.push({
        empId: emp.id,
        name: emp.name,
        baseSalary: baseSalary.toFixed(2),
        actualHours: att.totalHours,
        diffHours: diffHours.toFixed(1),
        diffValue: diffValue.toFixed(2),
        deductions: deductions.toFixed(2),
        bonuses: bonuses.toFixed(2),
        achievedSales: achievedSales.toFixed(2),
        commission: commission.toFixed(2),
        finalSalary: Math.max(0, finalSalary).toFixed(2) // No negative salary
      });
    });

    renderPayrollTable(currentPayrollCalculation, false);

  } catch (err) {
    console.error("Payroll Calculation Error:", err);
    tbody.innerHTML = `<tr><td colspan="8" class="text-center text-red-500">${T('Error calculating payroll: ', 'خطأ في حساب الرواتب: ')}${err.message}</td></tr>`;
  }
}


function renderPayrollTable(data, isClosed) {
  const tbody = document.getElementById('payroll-preview-body');
  tbody.innerHTML = '';

  // UI Controls
  const banner = document.getElementById('payroll-status-banner');
  const closeBtn = document.getElementById('btn-close-payroll');

  if (isClosed) {
    banner.className = 'alert alert-success';
    banner.textContent = T('🔒 This Payroll Period is CLOSED.', '🔒 فترة الرواتب هذه مغلقة.');
    banner.style.display = 'block';
    closeBtn.style.display = 'none';

    // Disable inputs?
  } else {
    banner.style.display = 'none';
    closeBtn.style.display = 'inline-block';
  }

  let grandTotal = 0;

  data.forEach(row => {
    grandTotal += parseFloat(row.finalSalary);

    const tr = document.createElement('tr');
    tr.className = "hover:bg-slate-50 transition-colors border-b border-slate-200 last:border-0";

    tr.innerHTML = `
            <td class="px-4 py-3">
                <div class="font-bold text-slate-800">${row.name}</div>
            </td>
            <td class="px-4 py-3 font-mono text-slate-500">${row.baseSalary}</td>
            <td class="px-4 py-3 text-slate-600">${row.actualHours}</td>
            <td class="px-4 py-3 font-mono font-bold ${parseFloat(row.diffValue) < 0 ? 'text-red-500' : 'text-green-600'}">
                ${row.diffValue}
            </td>
            <td class="px-4 py-3 text-red-600 font-mono">- ${row.deductions}</td>
            <td class="px-4 py-3 text-green-600 font-mono">+ ${row.bonuses}</td>
            <td class="px-4 py-3 text-xs">
                <div class="font-bold text-slate-700">${row.achievedSales}</div>
                <div class="text-green-600 font-bold">(${T('Comm', 'عمولة')}: ${row.commission})</div>
            </td>
            <td class="px-4 py-3 font-mono text-lg font-bold text-blue-700 bg-blue-50/50">
                ${row.finalSalary}
            </td>
        `;
    tbody.appendChild(tr);
  });

  // Footer Row
  const ftr = document.createElement('tr');
  ftr.className = "bg-slate-100 font-bold text-slate-800 border-t-2 border-slate-300";
  ftr.innerHTML = `
        <td colspan="7" class="px-4 py-3 text-right uppercase tracking-wider text-xs text-slate-500">${T('total_payout')}</td>
        <td class="px-4 py-3 font-mono text-xl text-blue-800">${grandTotal.toFixed(2)}</td>
    `;
  tbody.appendChild(ftr);
}

function renderClosedPayroll(record) {
  document.getElementById('payroll-status-banner').textContent = T(`Closed on ${new Date(record.closedAt).toLocaleDateString()}`, `أُغلقت في ${new Date(record.closedAt).toLocaleDateString('ar-EG')}`);
  currentPayrollCalculation = record.data;
  renderPayrollTable(record.data, true);
}

function closePayrollPeriod() {
  if (!currentPayrollCalculation || currentPayrollCalculation.length === 0) {
    alert(T('Please Calculate Preview first.', 'احسب المعاينة أولًا.'));
    return;
  }

  if (!confirm(T('Are you sure you want to CLOSE this payroll period? This action is irreversible.', 'هل أنت متأكد من إغلاق فترة الرواتب هذه؟ لا يمكن التراجع عن هذا الإجراء.'))) return;

  const m = parseInt(document.getElementById('payroll-month').value);
  const y = parseInt(document.getElementById('payroll-year').value);
  const payrollKey = `${y}-${String(m).padStart(2, '0')}`;

  payrollData[payrollKey] = {
    status: 'closed',
    closedAt: new Date().toISOString(),
    closedBy: 'admin', // Get current user
    data: currentPayrollCalculation
  };

  window.EnhancedSecurity.storeSecureData('payroll_history', payrollData);

  // Optionally: Automatically archive transactions as 'paid'?
  // For now, we leave them in history.

  alert(T('Payroll Period Closed Successfully.', 'تم إغلاق فترة الرواتب بنجاح.'));
  renderPayrollTable(currentPayrollCalculation, true);
}

// Print
function printPayrollReport() {
  if (window.printPopup) {
    window.printPopup(document.documentElement.outerHTML, { kind: 'report', paper: 'A4', title: 'Payroll Report' });
    return;
  }
  window.print();
}

// Translations helper (placeholder if not exists)
// We rely on window.t from translations.js
