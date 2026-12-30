/* Employee Master › Employee Separation: the rules, shared by the server and the screen (owner, 30 Dec 2026, with his
   own page employee-separation.html: "create the employee separation for all ... after doing this process it should auto
   generate the exit date and add the addational doc type", POSH separation; "that employee should be inactive or
   deactive after seperation is done and F&F is also done").
   No database and no Node module here: the browser loads this file. */
export const POSH = 'POSH separation';
/** Doc Type → its details (his list), and POSH separation. */
export const DOC_TYPES = Object.freeze({
  Resignation: ['Better job', 'Personal or family reasons', 'Health reasons', 'Higher studies', 'Relocation', 'Without notice'],
  Termination: ['Misconduct', 'Poor performance', 'Safety rule violation', 'Fraud or theft', 'Long unauthorised absence'],
  [POSH]: ['Terminated after the inquiry', 'Resigned during or after the inquiry'],
  Absconding: ['Stopped reporting to duty', 'Did not return from leave'],
  Retirement: ['Retirement age reached', 'Voluntary retirement (VRS)'],
  'End of contract': ['Contract period completed', 'Contract not renewed'],
  'Not confirmed after trial': [],
  Retrenchment: ['Surplus manpower', 'Site or project closure'],
  'Mutual separation': [],
  'Medically unfit': [],
  'Death in service': ['Illness or natural', 'Accident at work', 'Accident outside work'],
  Transfer: ['To group company', 'To another contractor'],
  Other: [],
});
/** No acceptance date or notice is asked: the last working day is typed. */
export const NO_NOTICE = Object.freeze(['Absconding', 'Death in service', POSH]);
/** Nobody is interviewed. */
export const NO_INTERVIEW = Object.freeze(['Absconding', 'Death in service']);
export const SHORTFALL = Object.freeze(['Recover from settlement', 'Waived']);

export const STEPS = Object.freeze([
  {key: 'siteHr', name: 'Site HR'}, {key: 'pm', name: 'PM'}, {key: 'officeHr', name: 'Office HR'},
  {key: 'rhr', name: 'Regional HR'}, {key: 'directors', name: 'Director'},
]);
export const stepName = key => STEPS.find(s => s.key === key)?.name || key;
export const STATUS_TEXT = Object.freeze({DRAFT: 'Draft', PENDING: 'In approval', RETURNED: 'Returned for correction', APPROVED: 'Approved, F&F pending',
  CLOSED: 'Separated, inactive', REJECTED: 'Rejected', CANCELLED: 'Cancelled'});

export const isDay = value => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value ?? ''))) return false;
  const d = new Date(value + 'T00:00:00Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
};
export const addDays = (day, n) => new Date(Date.parse(day + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
export const dmy = day => isDay(day) ? day.split('-').reverse().join('-') : '';
const gap = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / 864e5);
const text = (value, max = 500) => String(value ?? '').trim().slice(0, max);
const wholeNotice = value => /^\d{1,3}$/.test(String(value ?? '')) && Number(value) <= 365;

export const separationNo = (n, day) => `SEP/${String(day || '').slice(0, 4)}/${String(n).padStart(4, '0')}`;

/** The last day as per notice: acceptance date + notice days. '' while either is missing. */
export const noticeEnd = f => isDay(f?.acceptanceDate) && wholeNotice(f?.notice) ? addDays(f.acceptanceDate, Number(f.notice)) : '';
/** The exit date HR Pulse gives: the last working day HR agreed, else the day the notice ends. Never typed as an exit date. */
export const exitDateOf = f => isDay(f?.lastDay) ? f.lastDay : noticeEnd(f);
/** Days of notice not served. */
export function shortDays(f) {
  const end = noticeEnd(f);
  if (!end || !isDay(f?.lastDay) || NO_NOTICE.includes(f.docType)) return 0;
  return Math.max(0, Math.min(Number(f.notice), gap(f.lastDay, end)));
}

export const FIELDS = Object.freeze(['docType', 'docDetail', 'separationDate', 'acceptanceDate', 'notice', 'lastDay', 'shortfall', 'reason', 'remark']);
export const cleanForm = input => {
  const f = Object.fromEntries(FIELDS.map(k => [k, text(input?.[k], k === 'reason' ? 2000 : k === 'remark' ? 500 : 60)]));
  if (!(DOC_TYPES[f.docType] || []).includes(f.docDetail)) f.docDetail = '';
  if (!f.lastDay) f.lastDay = noticeEnd(f);
  if (!shortDays(f)) f.shortfall = '';
  return f;
};
/** What must be corrected before Submit: {field: words}. */
export function formProblems(f, {today, joiningDate = ''} = {}) {
  const out = {}, free = NO_NOTICE.includes(f.docType);
  if (!Object.hasOwn(DOC_TYPES, f.docType)) out.docType = 'Choose the doc type.';
  if (!isDay(f.separationDate)) out.separationDate = 'Enter the separation date.';
  if (!f.acceptanceDate ? !free : !isDay(f.acceptanceDate)) out.acceptanceDate = 'Enter the acceptance date.';
  else if (f.acceptanceDate && isDay(f.separationDate) && f.acceptanceDate < f.separationDate) out.acceptanceDate = 'The acceptance date is on or after the separation date.';
  if (!f.notice ? !free : !wholeNotice(f.notice)) out.notice = 'Enter the notice period in whole days, 0 to 365.';
  if (!isDay(f.lastDay)) out.lastDay = 'Enter the last working day.';
  else if (joiningDate && f.lastDay < joiningDate) out.lastDay = `The last working day is before the joining date (${dmy(joiningDate)}).`;
  else if (today && f.lastDay > addDays(today, 400)) out.lastDay = 'The last working day is more than 400 days ahead.';
  else if (today && NO_INTERVIEW.includes(f.docType) && f.lastDay > today) out.lastDay = 'The last working day cannot be after today for this doc type.';
  if (shortDays(f) && !SHORTFALL.includes(f.shortfall)) out.shortfall = 'Choose whether the notice not served is recovered or waived.';
  if (f.reason.length < 3) out.reason = 'Enter the reason.';
  return out;
}

/* ---------- approval ---------- */
/** The next step somebody must pass, from `at` on; -1 when none is left. */
export const waitingAt = (steps, at = 0) => { for (let i = at; i < (steps || []).length; i++) if (!steps[i].skip) return i; return -1; };

/* ---------- exit checklist and full & final settlement ---------- */
export const DUES = Object.freeze(['Store', 'Accounts', 'IT', 'Camp / Mess']);
export const ITEMS = Object.freeze(['ID card', 'PPE', 'Mobile', 'SIM', 'Laptop']);
export const DUE_STATES = Object.freeze(['Pending', 'Cleared', 'Recover amount']);
export const ITEM_STATES = Object.freeze(['Pending', 'Returned', 'Not issued', 'Lost or damaged']);
/** Gratuity is not here: it is the approved claim's amount, never typed. */
export const PAY = Object.freeze([['salary', 'Pending salary'], ['leave', 'Leave encashment'], ['otherPay', 'Other payable']]);
export const CUT = Object.freeze([['notice', 'Notice recovery'], ['loan', 'Loan / advance'], ['otherCut', 'Other deduction']]);
export const REHIRE = Object.freeze(['Not decided', 'Yes', 'No']);
const AMOUNT_MAX = 100_000_000;
const amount = value => { const n = Number(value); return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : 0; };
export const badAmount = value => { const s = String(value ?? '').trim(); return s !== '' && !(Number.isFinite(Number(s)) && Number(s) >= 0 && Number(s) <= AMOUNT_MAX && /^\d*(\.\d{1,2})?$/.test(s)); };

export function cleanExit(input) {
  const row = (source, states) => ({state: states.includes(source?.state) ? source.state : 'Pending', amount: text(source?.amount, 14), by: text(source?.by, 80)});
  const day = value => isDay(text(value, 10)) ? text(value, 10) : '';
  return {
    dues: Object.fromEntries(DUES.map(k => [k, row(input?.dues?.[k], DUE_STATES)])),
    items: Object.fromEntries(ITEMS.map(k => [k, row(input?.items?.[k], ITEM_STATES)])),
    pay: Object.fromEntries(PAY.map(([k]) => [k, text(input?.pay?.[k], 14)])),
    cut: Object.fromEntries(CUT.map(([k]) => [k, text(input?.cut?.[k], 14)])),
    paidOn: day(input?.paidOn), paidRef: text(input?.paidRef, 100), note: text(input?.note, 500),
    interviewOn: day(input?.interviewOn), interviewBy: text(input?.interviewBy, 100), feedback: text(input?.feedback, 2000),
    rehire: REHIRE.includes(input?.rehire) ? input.rehire : 'Not decided',
  };
}
export const exitAmounts = x => [...DUES.map(k => x.dues[k].amount), ...ITEMS.map(k => x.items[k].amount), ...PAY.map(([k]) => x.pay[k]), ...CUT.map(([k]) => x.cut[k])];
/** The settlement: payable (gratuity of the approved claim included) − deductions − dues and items. */
export function totals(x, gratuity = 0) {
  const r = n => Math.round(n * 100) / 100;
  const pay = PAY.reduce((t, [k]) => t + amount(x.pay[k]), 0) + amount(gratuity), cut = CUT.reduce((t, [k]) => t + amount(x.cut[k]), 0);
  const dues = DUES.reduce((t, k) => t + (x.dues[k].state === 'Recover amount' ? amount(x.dues[k].amount) : 0), 0)
    + ITEMS.reduce((t, k) => t + (x.items[k].state === 'Lost or damaged' ? amount(x.items[k].amount) : 0), 0);
  return {pay: r(pay), cut: r(cut), dues: r(dues), net: r(pay - cut - dues)};
}
/**
 * What is still to finish before the F&F is done. facts: what HR Pulse's own records say about the person
 * {assets: [tag…], loanPending, gratuity: {status, statusText, no} | null}.
 */
export function exitProblems(f, x, facts, today) {
  const out = [], names = (list, states, bad) => list.filter(k => states[k].state === bad);
  const exit = exitDateOf(f);
  if (exit && today < exit) out.push(`The last working day is ${dmy(exit)}: the F&F is completed on or after that day`);
  const dues = names(DUES, x.dues, 'Pending'), items = names(ITEMS, x.items, 'Pending');
  if (dues.length) out.push('No dues from ' + dues.join(', '));
  if (items.length) out.push('Company items: ' + items.join(', '));
  const blank = [...DUES.filter(k => x.dues[k].state === 'Recover amount' && !amount(x.dues[k].amount)), ...ITEMS.filter(k => x.items[k].state === 'Lost or damaged' && !amount(x.items[k].amount))];
  if (shortDays(f) && f.shortfall === SHORTFALL[0] && !amount(x.cut.notice)) blank.push('Notice recovery');
  if (blank.length) out.push('Amount for ' + blank.join(', '));
  if (exitAmounts(x).some(badAmount)) out.push('An amount is not a number of rupees');
  if (facts?.assets?.length) out.push(`Company assets still with the employee: ${facts.assets.join(', ')} (take them back under Employee Master › Assets)`);
  if (facts?.gratuity && !['APPROVED', 'PAID', 'FORFEITED'].includes(facts.gratuity.status)) out.push(`Gratuity claim ${facts.gratuity.no} is ${String(facts.gratuity.statusText).toLowerCase()}`);
  const loan = amount(facts?.loanPending), taken = amount(x.cut.loan);
  if (taken > loan) out.push(`Loan / advance: only ₹${loan} is pending under Loan and Advances`);
  else if (taken < loan && x.note.length < 5) out.push(`Loan / advance: ₹${loan} is pending. Deduct it, or write in the settlement note why it is not`);
  if (!x.paidOn) out.push('Settlement paid on');
  else if (x.paidOn > today) out.push('The settlement date cannot be after today');
  if (!NO_INTERVIEW.includes(f.docType) && !x.interviewOn) out.push('Exit interview date');
  return out;
}
