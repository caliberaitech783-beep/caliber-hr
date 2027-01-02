/* User Access (owner, 18 Dec 2026: "now i want to give preveledges and access of this HR to user wise"; shown the
   clickable preview docs/User-Access-Preview.html with seven questions, each with a suggested answer: "Yes, build it").
   This file is the one list of what can be given, shared by the server and the screen (typed by the .d.mts):
   - CATALOG: every menu and sub menu of the side menu, in its order, with the Pulse menu names it stands for;
   - a cell {lv, del, exp, imp}: lv 0 No access, 1 View, 2 Edit; Delete and Import need Edit, Print / Export needs View;
   - effective(): a role's cells with the user's own lines over them;
   - routeNeed(): which line an API request needs, and at what level. A path it does not know is not governed. */

export const LEVELS = Object.freeze(['No access', 'View', 'Edit']);
const SEP = '›';
export const keyOf = (menu, sub) => sub ? menu + SEP + sub : menu;

/* [group, menu (the page's name in Workspace), label shown, Pulse menus, [sub, label?, extra Pulse menus?]...] */
const TREE = [
  ['', 'Dashboard', 'HR Analytics', ['Dashboard']],
  ['', 'Task Management', 'Task Management', []],
  ['People', 'Employee Master', 'Employee Management', ['Employee Master'],
    ['Corporate / HO'], ['OB / COAL'], ['Trial Form'], ['Talent Pool'], ['Employee Management', 'Add New Employee'],
    ['Leave / OD / Gatepass / VTC', '', ['Leave / OD / Gatepass']], ['Employee Transfer'], ['Official Correspondence'], ['Probation Evaluation'], ['Employee Separation'], ['Employee Master']],
  ['People', 'Employee Onboarding', '', ['Employee Onboarding']],
  ['People', 'Employee Directory', '', ['Employee Directory']],
  ['People', 'Recruitment Management', '', ['Recruitment Management']],
  ['People', 'Training and Development', '', ['Training and Development']],
  ['People', 'Performance Management', '', ['Performance Management']],
  ['Time and pay', 'Attendance Management', '', ['Attendance Management'],
    ['Trip card and logbook'], ['Biometric Attendance'], ['Shift roster']],
  ['Time and pay', 'Payroll Management', '', ['Payroll Management'],
    ['Payroll Dashboard'], ['Salary Scheme'], ['Payroll Processing'], ['Final Attendance Roster'], ['Other Income & Deductions'],
    ['Salary Headcount Reconciliation'], ['Salary Processing'], ['LPC Salary'], ['Salary Increment'], ['Gratuity'], ['Salary Hold'], ['Loan and Advances'], ['Expense Claims']],
  ['Time and pay', 'Calendar', '', ['Calendar']],
  ['Approvals', 'Approval Management', 'Approvals (Employee Verify, Completed Form, approval pop-up)', ['Approval Management']],
  ['Approvals', 'Approval Master', 'Approval Hierarchy', ['Approval Master']],
  ['Approvals', 'Telegram Hierarchy', '', ['Telegram Hierarchy']],
  ['Setup', 'Master Configuration', '', ['Master Configuration'],
    ['Shift Master', '', ['Shift Management']], ['Working Hour Master'], ['Holiday & Leave Master', '', ['Holiday & Leave']],
    ['Biometric Exception Master'], ['Paid Training Master'], ['Masters', 'Company, sites, departments and other masters']],
  ['Setup', 'Asset Management', '', ['Asset Management']],
  ['Setup', 'Other Masters', '', [],
    ['Mess Master'], ['Salary Head Master'], ['HR Policy Master'], ['Import / Export']],
  ['Setup', 'Administration & Settings', '', ['Administration & Settings', 'Administration']],
  ['Reports', 'Reports & MIS', '', ['Reports & MIS']],
  ['Reports', 'Compliance & Statutory', '', ['Compliance & Statutory']],
  ['Reports', 'Audit Logs', 'Audit Trail', ['Audit Logs']],
  ['More', 'Others', '', ['Others']],
];
/** Lines never set here: their people are fixed lists in the code. */
export const FIXED = Object.freeze({
  'Audit Logs': 'Fixed list: the Directors, an all-site Admin login and named logins',
  [keyOf('Payroll Management', 'Salary Hold')]: 'Fixed list: the three RHR and the three Directors',
});
export const CATALOG = Object.freeze(TREE.map(([group, menu, label, pulse, ...subs]) => Object.freeze({
  group, menu, label: label || menu, pulse,
  subs: Object.freeze(subs.map(([sub, subLabel, extra]) => Object.freeze({key: keyOf(menu, sub), sub, label: subLabel || sub, pulse: extra || []}))),
})));
/** Every line that takes a level: a menu without sub menus, or each sub menu. */
export const KEYS = Object.freeze(CATALOG.flatMap(m => m.subs.length ? m.subs.map(s => s.key) : [m.menu]));
const LABELS = new Map(CATALOG.flatMap(m => m.subs.length ? m.subs.map(s => [s.key, m.label + ' › ' + s.label]) : [[m.menu, m.label]]));
export const labelOf = key => LABELS.get(key) || key;
export const keysOfMenu = menu => { const m = CATALOG.find(x => x.menu === menu); return m ? (m.subs.length ? m.subs.map(s => s.key) : [m.menu]) : []; };

export const NONE = Object.freeze({lv: 0, del: false, exp: false, imp: false});
export const FULL = Object.freeze({lv: 2, del: true, exp: true, imp: true});
/** A cell as it may be kept: Delete and Import only with Edit, Print / Export only with View or Edit. */
export function cell(value) {
  const lv = [0, 1, 2].includes(Number(value?.lv)) ? Number(value.lv) : 0;
  return {lv, del: lv === 2 && value?.del === true, exp: lv > 0 && value?.exp !== false, imp: lv === 2 && value?.imp === true};
}
export const sameCell = (a, b) => { const x = cell(a), y = cell(b); return x.lv === y.lv && x.del === y.del && x.exp === y.exp && x.imp === y.imp; };
/** Only the catalogue's own lines, each a clean cell; the fixed lines are never kept. */
export function cleanAccess(input, {sparse = false} = {}) {
  const out = {};
  for (const key of KEYS) {
    if (FIXED[key]) continue;
    if (input && Object.hasOwn(input, key)) out[key] = cell(input[key]);
    else if (!sparse) out[key] = {...NONE};
  }
  return out;
}
/** What a login has: its role's lines with its own lines over them. */
export function effective(roleAccess, own) {
  const out = {};
  for (const key of KEYS) {
    if (FIXED[key]) continue;
    out[key] = cell(own && Object.hasOwn(own, key) ? own[key] : roleAccess?.[key]);
  }
  return out;
}
/** The Pulse menu names a set of cells opens (what the screen's older checks ask for). */
export function pulseMenus(cells) {
  const menus = new Set();
  for (const m of CATALOG) {
    const open = (m.subs.length ? m.subs : [{key: m.menu, pulse: []}]).filter(s => cells?.[s.key]?.lv > 0);
    if (!open.length) continue;
    m.pulse.forEach(x => menus.add(x));
    open.forEach(s => s.pulse.forEach(x => menus.add(x)));
  }
  return [...menus];
}

/* The role templates the page starts with (seeded once; a role HR changed is never put back). They are a starting
   point written with the preview, not the owner's rulings: the Directors and an all-site Admin set them. */
function build(base, over = {}, full = false) {
  const out = {};
  for (const key of KEYS) {
    if (FIXED[key]) continue;
    const menu = key.split(SEP)[0], lv = key in over ? over[key] : menu in over ? over[menu] : base;
    out[key] = {lv, del: full && lv === 2, exp: lv > 0, imp: full && lv === 2};
  }
  return out;
}
const k = keyOf;
export const STARTING_ROLES = Object.freeze([
  {name: 'HR Head (all sites)', description: 'Everything, with Delete and Import.', access: build(2, {}, true)},
  {name: 'Regional HR', description: 'People, attendance and approvals of the region. Setup to view.',
    access: build(2, {'Master Configuration': 1, 'Other Masters': 1, 'Administration & Settings': 0, 'Approval Master': 1, 'Telegram Hierarchy': 1,
      'Payroll Management': 1, [k('Payroll Management', 'Salary Increment')]: 2, [k('Payroll Management', 'Loan and Advances')]: 2})},
  {name: 'Office HR', description: 'Employee records, rectification and payroll working. No setup.',
    access: build(1, {'Employee Master': 2, 'Employee Onboarding': 2, 'Recruitment Management': 2, 'Attendance Management': 2, 'Payroll Management': 2,
      [k('Payroll Management', 'Salary Scheme')]: 1, 'Task Management': 2, 'Compliance & Statutory': 2, 'Asset Management': 2,
      'Administration & Settings': 0, 'Approval Management': 2})},
  {name: 'Site HR', description: 'Own site: joining, trial form, leave and attendance. No payroll.',
    access: build(0, {'Dashboard': 1, 'Task Management': 2, 'Employee Master': 2, [k('Employee Master', 'Corporate / HO')]: 0, 'Employee Onboarding': 2,
      'Employee Directory': 1, 'Attendance Management': 2, [k('Payroll Management', 'Loan and Advances')]: 1, 'Calendar': 1,
      'Approval Management': 2, 'Asset Management': 1, 'Reports & MIS': 1})},
  {name: 'Payroll', description: 'Payroll pages to edit; attendance and employees to view.',
    access: build(0, {'Payroll Management': 2, 'Attendance Management': 1, [k('Employee Master', 'Employee Master')]: 1, [k('Employee Master', 'Employee Separation')]: 2, 'Employee Directory': 1,
      'Dashboard': 1, 'Other Masters': 1, [k('Other Masters', 'Salary Head Master')]: 2, 'Task Management': 2, 'Reports & MIS': 1})},
]);
/* The Driver Trainer login type (owner, 24 Dec 2026; login-types.mjs): fixed, never a role template. */
export const DRIVER_TRAINER_ACCESS = Object.freeze(build(0, {[k('Employee Master', 'Trial Form')]: 2, 'Approval Management': 2, 'Task Management': 2}));

/* ---- Which line a request needs -------------------------------------------------------------------------- */
const EMPLOYEE_FORMS = [k('Employee Master', 'Corporate / HO'), k('Employee Master', 'OB / COAL'), k('Employee Master', 'Employee Management'), 'Employee Onboarding'];
const LEAVE = k('Employee Master', 'Leave / OD / Gatepass / VTC');
const HOLIDAY = k('Master Configuration', 'Holiday & Leave Master');
const MASTERS = k('Master Configuration', 'Masters');
const KIND_KEYS = {
  leaveRequests: [LEAVE], outDutyRequests: [LEAVE], gatePasses: [LEAVE],
  employeeTransfers: [k('Employee Master', 'Employee Transfer')], employees: EMPLOYEE_FORMS,
  holidays: [HOLIDAY], leavePolicies: [HOLIDAY], leaveTypes: [HOLIDAY], leavePeriods: [HOLIDAY], leaveAllocations: [HOLIDAY],
  leaveEncashments: [HOLIDAY], leaveBlocks: [HOLIDAY],
  shifts: [k('Master Configuration', 'Shift Master')], workingHours: [k('Master Configuration', 'Working Hour Master')],
  companies: [MASTERS], clients: [MASTERS], regions: [MASTERS], sites: [MASTERS], departments: [MASTERS], grades: [MASTERS],
  designations: [MASTERS], workflows: [MASTERS], approvalRules: [MASTERS],
  calendarEvents: ['Calendar'],
};
/* Lists every page reads for its dropdowns: reading them is never refused. */
const LOOKUP_KINDS = new Set(['companies', 'clients', 'regions', 'sites', 'departments', 'grades', 'designations', 'workingHours', 'shifts',
  'holidays', 'leaveTypes', 'leavePolicies', 'leavePeriods', 'employees', 'workflows', 'approvalRules']);
/** kindMenus: {kind: Pulse menu} of server/modules.mjs, for the record kinds not named above. */
export function kindKeys(kind, kindMenus = {}) {
  if (KIND_KEYS[kind]) return KIND_KEYS[kind];
  const menu = kindMenus[kind];
  return menu && KEYS.includes(menu) ? [menu] : null;
}
/* A POST that only reads (a check, a preview, a list): View is enough. */
const READ_POST = /(?:^|\/)(?:check|preview|verify|trip-calendar|calendar-check|candidates|identify|ident-check|list)$/;
const ATTENDANCE = keysOfMenu('Attendance Management');
const PAY = sub => [k('Payroll Management', sub)];
const ASSET_PAGES = ['Asset Management', k('Employee Master', 'Employee Master'), ...EMPLOYEE_FORMS];

/**
 * What a request needs: {keys, need} (any one of the keys at that level is enough), or null when the path is not
 * governed. need: 'view' | 'edit' | 'del' | 'imp'.
 */
export function routeNeed(method, path, kindMenus = {}) {
  const p = String(path || '').replace(/^\/api\//, ''), read = method === 'GET' || method === 'HEAD';
  const base = read || (method === 'POST' && READ_POST.test(p)) ? 'view' : method === 'DELETE' ? 'del' : 'edit';
  const of = (keys, need = base) => ({keys, need});
  let m;
  if (/^(dashboard(\/list)?|hr-analytics|summary)$/.test(p)) return of(['Dashboard']);
  if (p === 'tasks') return of(['Task Management']);
  if (p === 'talent-pool') return of([k('Employee Master', 'Talent Pool')]);
  if (p === 'hr-letters' || p === 'hr-letters/check') return of([k('Employee Master', 'Official Correspondence')]);
  if (p === 'probation') return of([k('Employee Master', 'Probation Evaluation')]);
  if (p === 'separations') return of([k('Employee Master', 'Employee Separation')]);
  if (/^employee-master-(register|bank-details|working-hours|update)(\/|$)/.test(p)) {
    const key = [k('Employee Master', 'Employee Master')];
    if (/delete-all$|\/remove$/.test(p)) return of(key, 'del');
    if (!read && /^employee-master-(bank-details|working-hours|update)/.test(p)) return of(key, 'imp');
    return of(key);
  }
  // The employee's form in the HR Analytics side panel shows and saves numbers: Edit, also to read it (person-form.mjs).
  if (p === 'person-form' || p === 'person-scans' || p === 'documents/read' || p === 'bank-accounts') return of([k('Employee Master', 'Employee Master')], 'edit');
  if (p === 'od-import' || p === 'leave-import') return of([LEAVE], 'imp');
  if (p === 'comp-off' || p === 'leave-cancel') return of([LEAVE], read ? 'view' : 'edit');
  if ((m = p.match(/^records\/([a-zA-Z]+)/))) {
    if (read && LOOKUP_KINDS.has(m[1])) return null;
    const keys = kindKeys(m[1], kindMenus);
    return keys ? of(keys) : null;
  }
  if ((m = p.match(/^import\/([a-zA-Z-]+)$/))) {
    if (m[1] === 'employees') return of(EMPLOYEE_FORMS, 'edit');
    if (m[1] === 'trial-employee') return of([...EMPLOYEE_FORMS, k('Employee Master', 'Trial Form')], 'edit');
    const keys = kindKeys(m[1], kindMenus);
    return keys ? of(keys, 'imp') : null;
  }
  if ((m = p.match(/^deletion\/([a-zA-Z]+)/))) { const keys = kindKeys(m[1], kindMenus); return keys ? of(keys, 'del') : null; }
  if (p === 'employee-code/next' || p === 'aadhaar/scan') return of([...EMPLOYEE_FORMS, k('Employee Master', 'Trial Form')], 'edit');
  if (read && ['approvals/employees','approvals/completed-employees'].includes(p)) return of(['Approval Management', k('Employee Master','Employee Management')]);
  if (/^approvals(\/|$)/.test(p)) return of(['Approval Management']);
  if (p === 'recruitment') return of(['Recruitment Management']);
  if ((m = p.match(/^attendance\/(.+)$/))) {
    const route = m[1];
    if (route === 'policy') return read ? null : of([k('Other Masters', 'HR Policy Master'), ...ATTENDANCE]);
    if (/^(mis(\/|$)|trip-cards$|trip-calendar$)/.test(route)) return of([k('Attendance Management', 'Trip card and logbook'), k('Attendance Management', 'Shift roster')]);
    if (route.startsWith('dat/')) return of([k('Attendance Management', 'Biometric Attendance')]);
    return of(ATTENDANCE);
  }
  if (/^biometric-exceptions(\/|$)/.test(p)) return of([k('Master Configuration', 'Biometric Exception Master')], read ? 'view' : 'edit');
  if (/^paid-trainings(\/|$)/.test(p)) return of([k('Master Configuration', 'Paid Training Master')], read ? 'view' : 'edit');
  if (p === 'payroll') return of(PAY('Payroll Processing'));
  if (p === 'lpc-salary') return of(PAY('LPC Salary'));
  if (p === 'salary-increments') return of(PAY('Salary Increment'));
  if (p === 'gratuity') return of(PAY('Gratuity'));
  if (p === 'salary-reconciliation') return of(PAY('Salary Headcount Reconciliation'));
  if (p === 'loans/import') return of(PAY('Loan and Advances'), 'imp');
  if (/^loans(\/|$)/.test(p)) return of(PAY('Loan and Advances'));
  if (/^final-roster\//.test(p)) return of(PAY('Final Attendance Roster'));
  if (/^pulse-payroll\//.test(p)) return of(PAY('Payroll Dashboard'));
  if (/^pulse-salary(\/|$)/.test(p)) return of([...PAY('Salary Processing'), ...PAY('Other Income & Deductions')]);
  if (p === 'mess-master') return read ? null : of([k('Other Masters', 'Mess Master'), k('Other Masters', 'Import / Export')]);
  if (p === 'salary-heads') return of([k('Other Masters', 'Salary Head Master')]);
  if (p === 'compliance') return of(['Compliance & Statutory']);
  if (/^asset-management\//.test(p)) return of(ASSET_PAGES);
  if (/^(hierarchies|transfer-flows|loan-flows)$/.test(p)) return read ? null : of(['Approval Master']);
  if (p === 'telegram/hierarchies') return read ? null : of(['Approval Master', 'Telegram Hierarchy']);
  if (p === 'telegram/disconnect-login') return of(['Telegram Hierarchy', 'Approval Master'], 'edit');
  if (/^(holiday-groups|holiday-documents)$/.test(p)) return read ? null : of([HOLIDAY]);
  return null;
}
const NEED_WORDS = {view: 'View', edit: 'Edit', del: 'Delete', imp: 'Import'};
export const meets = (c, need) => need === 'view' ? c?.lv >= 1 : need === 'edit' ? c?.lv >= 2 : need === 'del' ? c?.lv >= 2 && c.del === true : c?.lv >= 2 && c.imp === true;
/** '' when the cells allow the request, else the words of the refusal. */
export function refusal(cells, needed) {
  if (!needed || needed.keys.some(key => FIXED[key] || meets(cells?.[key], needed.need))) return '';
  const best = needed.keys.reduce((a, key) => (cells?.[key]?.lv || 0) > (cells?.[a]?.lv || 0) ? key : a, needed.keys[0]);
  const name = labelOf(best), lv = cells?.[best]?.lv || 0, where = ' Ask a Director or the HR Head (Administration & Settings › User Access).';
  if (!lv) return `You have no access to ${name}.` + where;
  if (needed.need === 'edit' || lv < 2) return `Your access to ${name} is View only.` + where;
  return `Your access to ${name} does not include ${NEED_WORDS[needed.need]}.` + where;
}
