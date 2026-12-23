// Employee Master › Probation Evaluation: the rules, shared by the server (probation.mjs) and the form
// (public/probation-evaluation-form.html, through the page around it). Typed by probation-rules.d.mts.
//
// Score: six attributes, 0 to 4 each, 24 in all. 18 or more suggests Confirm, 12 to 17 Extend, below 12 Terminate.
// The chain: appraiser → HOD → Director (only for a termination, a repeat extension or a confirmation below 18) → HR.

export const PASS = 18, MAX = 24, EXTEND_BAND = 12;
export const ATTR = Object.freeze([
  ['progressInWork', 'Progress in work', 'Quality and pace of the work assigned'],
  ['abilityToLearn', 'Ability to learn', 'Picks up the job, equipment and procedures'],
  ['initiativeDisplayed', 'Initiative displayed', 'Acts without being told; raises problems early'],
  ['communicationSkill', 'Communication skill', 'Clear with supervisors and co-workers'],
  ['behaviourConduct', 'Behaviour & conduct in general', 'Discipline, safety and respect at work'],
  ['punctualityRegularity', 'Punctuality & regularity', 'Attendance and reporting on time']
]);
export const SCALE = Object.freeze([[4, 'Excellent'], [3, 'Good'], [2, 'Average'], [1, 'Poor'], [0, 'Not acceptable']]);
export const RECS = Object.freeze(['Confirm', 'Extend', 'Terminate']);
export const REC_LABEL = Object.freeze({Confirm: 'Confirm', Extend: 'Extend probation', Terminate: 'Terminate'});
export const LETTER = Object.freeze({Confirm: 'Confirmation letter', Extend: 'Extension letter', Terminate: 'Termination letter'});
export const PERIODS = Object.freeze(['3', '6']);
export const DISCIPLINARY = Object.freeze(['None', 'Verbal warning', 'Written warning', 'Show cause notice', 'Accident / safety incident', 'Suspension']);
export const TRAINING = Object.freeze(['Completed', 'Partially completed', 'Not completed']);
export const EXTENSION_REASONS = Object.freeze(['Performance below standard', 'Attendance / punctuality', 'Conduct / discipline', 'Training not completed', 'Needs more time to assess']);
export const TERMINATION_REASONS = Object.freeze(['Unsatisfactory performance', 'Misconduct', 'Poor attendance', 'Safety violation', 'Not fit for the role']);
export const DECISIONS = Object.freeze(['Approved', 'Changed recommendation', 'Sent back']);
export const HR_STATUS = Object.freeze(['Verified – letter issued', 'Verified – letter pending', 'On hold']);
export const STATUS_TEXT = Object.freeze({DRAFT: 'Draft', OPEN: 'In progress', CLOSED: 'Closed'});
/** The four details that are always Employee Master's own (the form shows them read only). */
export const MASTER_FIELDS = Object.freeze(['employeeName', 'designation', 'department', 'location']);

const LONG = new Set(['strengths', 'improvements', 'remarks']);
const approver = p => ['EmpId', 'Name', 'Designation', 'Date', 'Decision', 'Recommendation', 'ExtensionPeriod', 'Remarks'].map(x => p + x);
/** The HOD's and the Director's boxes: written only by their own decision (probation.mjs), never typed by anyone else. */
export const APPROVER_FIELDS = Object.freeze([...approver('hod'), ...approver('director')]);
export const HR_FIELDS = Object.freeze(['hrEmpId', 'hrName', 'hrDesignation', 'hrDate', 'hrStatus', 'letterRef', 'hrRemarks']);
/** Every box of the form. Nothing else is kept. */
export const FIELDS = Object.freeze([
  'employeeId', ...MASTER_FIELDS, 'dateOfJoining', 'probationMonths', 'appraiserEmpId', 'appraiserName', 'appraiserDesignation',
  'extendedEarlier', 'extensionCount', 'extendedFrom', 'extendedTo', 'daysAbsent', 'lateMarks', 'disciplinary', 'disciplinaryDetails', 'training',
  ...ATTR.map(([k]) => k), ...ATTR.map(([k]) => k + 'Comment'), ...LONG,
  'recommendation', 'extensionPeriod', 'extensionReason', 'terminationReason', 'lastWorkingDate',
  ...APPROVER_FIELDS, ...HR_FIELDS
]);

const at = day => new Date(day + 'T00:00:00Z');
export const isDay = value => /^\d{4}-\d{2}-\d{2}$/.test(String(value)) && !Number.isNaN(at(value).getTime()) && at(value).toISOString().slice(0, 10) === value;
export const addDays = (day, n) => new Date(at(day).getTime() + n * 864e5).toISOString().slice(0, 10);
/** Calendar months; the 31st of a month with no 31st is that month's last day (31 Aug + 6 months = 28 Feb). */
export function addMonths(day, n) {
  const d = at(day), date = d.getUTCDate();
  d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + n);
  d.setUTCDate(Math.min(date, new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate()));
  return d.toISOString().slice(0, 10);
}
export const dmy = day => String(day || '').split('-').reverse().join('-');

/** The form's boxes as trimmed text, known boxes only (2,000 letters for the three long ones, 300 for the rest). */
export function clean(input) {
  const out = {};
  for (const key of FIELDS) {
    const value = input?.[key];
    out[key] = value === null || value === undefined ? '' : String(value).replace(/\0/g, '').trim().slice(0, LONG.has(key) ? 2000 : 300);
  }
  return out;
}

const financialYear = iso => {
  const [y, m] = new Intl.DateTimeFormat('en-CA', {timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit'}).format(new Date(iso || Date.now())).split('-').map(Number);
  const start = m >= 4 ? y : y - 1;
  return `${String(start).slice(2)}-${String(start + 1).slice(2)}`;
};
export const formNo = (number, addedAt) => `PE/${financialYear(addedAt)}/${String(number).padStart(4, '0')}`;

/** Everything the form works out from its boxes. `input` is the boxes as typed; nothing here is saved by itself. */
export function derive(input) {
  const f = clean(input);
  const ratings = {};
  for (const [k] of ATTR) ratings[k] = /^[0-4]$/.test(f[k]) ? Number(f[k]) : null;
  const marks = Object.values(ratings), rated = marks.filter(v => v !== null).length, allRated = rated === ATTR.length;
  const total = marks.reduce((sum, v) => sum + (v || 0), 0);
  const suggestion = !allRated ? '' : total >= PASS ? 'Confirm' : total >= EXTEND_BAND ? 'Extend' : 'Terminate';

  const extended = f.extendedEarlier === 'Yes';
  const due = extended && isDay(f.extendedTo) ? f.extendedTo
    : isDay(f.dateOfJoining) && PERIODS.includes(f.probationMonths) ? addDays(addMonths(f.dateOfJoining, Number(f.probationMonths)), -1) : '';
  const effectiveOf = rec => rec === 'Terminate' ? (isDay(f.lastWorkingDate) ? f.lastWorkingDate : '') : (rec === 'Confirm' || rec === 'Extend') && due ? addDays(due, 1) : '';
  const uptoOf = (rec, period) => rec === 'Extend' && PERIODS.includes(period) && due ? addMonths(due, Number(period)) : '';

  const rec = RECS.includes(f.recommendation) ? f.recommendation : '';
  const hodRec = f.hodDecision === 'Changed recommendation' && RECS.includes(f.hodRecommendation) ? f.hodRecommendation : rec;
  // Director approval: a termination, a repeat extension, or a confirmation below the minimum score.
  const directorRequired = hodRec === 'Terminate' || (hodRec === 'Extend' && extended) || (hodRec === 'Confirm' && allRated && total < PASS);

  // Down the chain: appraiser → HOD → Director.
  let finalRec = rec, period = f.extensionPeriod, status = rec ? '' : 'Pending appraiser recommendation';
  for (const [p, who] of [['hod', 'HOD'], ['director', 'Director']]) {
    if (status) break;
    const decision = f[p + 'Decision'];
    if (p === 'director' && !decision && !directorRequired) continue;
    if (!decision) { status = `Pending ${who} approval`; break; }
    if (decision === 'Sent back') { status = `Sent back by ${who}`; break; }
    if (decision === 'Changed recommendation' && RECS.includes(f[p + 'Recommendation'])) { finalRec = f[p + 'Recommendation']; period = f[p + 'ExtensionPeriod']; }
  }
  const final = {rec: status ? '' : finalRec, period: status ? '' : period, status};
  const finalText = final.rec ? (final.rec === 'Extend' ? `Extend probation${final.period ? ` by ${final.period} months` : ''}` : final.rec) : status;

  const warnings = [];
  if (suggestion && rec && rec !== suggestion) warnings.push(`The recommendation differs from the score-based suggestion (${REC_LABEL[suggestion]}). Explain why in the overall remarks.`);
  if (rec === 'Extend' && extended) {
    const n = Number(f.extensionCount) || 1;
    warnings.push(n >= 2 ? `Probation has already been extended ${n} times. A further extension is not allowed without director approval.`
      : 'Probation has already been extended once. A second extension needs director approval.');
  }
  if ((rec === 'Confirm' || rec === 'Extend') && !due) warnings.push('Enter the date of joining and probation period to calculate the dates.');

  return {ratings, rated, allRated, total, suggestion, extended, due, recommendation: rec, effective: effectiveOf(rec), extendedUpto: uptoOf(rec, f.extensionPeriod),
    directorRequired, final, finalText, finalStatus: status || 'Ready for HR', finalEffective: final.rec ? effectiveOf(final.rec) : '',
    finalExtendedUpto: final.rec ? uptoOf(final.rec, final.period) : '', letter: final.rec ? LETTER[final.rec] : '', warnings,
    verified: !status && f.hrStatus.startsWith('Verified')};
}

/** What stops a submit: one sentence each, in the form's order. An empty list means it can be submitted. */
export function validate(input) {
  const f = clean(input), d = derive(f), e = [];
  const need = {employeeId: 'Employee ID', employeeName: 'Employee name', designation: 'Designation', department: 'Department', location: 'Location / site',
    dateOfJoining: 'Date of joining', probationMonths: 'Probation period', appraiserEmpId: 'Appraiser emp. ID', appraiserName: 'Appraiser name'};
  for (const k in need) if (!f[k]) e.push(`${need[k]} is required.`);
  const day = (k, label) => { if (f[k] && !isDay(f[k])) e.push(`${label}: not a date.`); };
  const oneOf = (k, list, label) => { if (f[k] && !list.includes(f[k])) e.push(`${label}: choose from the list.`); };
  const count = (k, label, max) => { if (f[k] && !(/^\d{1,4}$/.test(f[k]) && Number(f[k]) <= max)) e.push(`${label}: a whole number from 0 to ${max}.`); };
  day('dateOfJoining', 'Date of joining'); oneOf('probationMonths', PERIODS, 'Probation period');

  if (!f.extendedEarlier) e.push('Select whether probation was extended earlier.');
  oneOf('extendedEarlier', ['Yes', 'No'], 'Extended earlier');
  if (d.extended) {
    if (!f.extensionCount) e.push('Select the number of extensions.');
    oneOf('extensionCount', ['1', '2', '3'], 'Number of extensions');
    if (!f.extendedFrom || !f.extendedTo) e.push('Enter the last extension from and to dates.');
    else if (!isDay(f.extendedFrom) || !isDay(f.extendedTo)) e.push('Last extension: not a date.');
    else if (f.extendedTo <= f.extendedFrom) e.push('Last extension ‘to’ date must be after the ‘from’ date.');
  }
  count('daysAbsent', 'Days absent', 366); count('lateMarks', 'Late marks', 999);
  if (!f.disciplinary) e.push('Select the disciplinary record.');
  oneOf('disciplinary', DISCIPLINARY, 'Disciplinary record');
  if (f.disciplinary && f.disciplinary !== 'None' && !f.disciplinaryDetails) e.push('Give details of the incident.');
  if (!f.training) e.push('Select the induction & safety training status.');
  oneOf('training', TRAINING, 'Induction & safety training');

  for (const [k, label] of ATTR) {
    if (d.ratings[k] === null) e.push(`Rate “${label}”.`);
    else if (d.ratings[k] <= 1 && !f[k + 'Comment']) e.push(`Give a reason for the low rating on “${label}”.`);
  }
  if (!f.remarks) e.push('Overall remarks are required.');
  if (!f.recommendation) e.push('Select a recommendation.');
  oneOf('recommendation', RECS, 'Recommendation');
  if (f.recommendation === 'Extend') {
    if (!f.extensionPeriod) e.push('Select the extension period (3 or 6 months).');
    oneOf('extensionPeriod', PERIODS, 'Extension period');
    if (!f.extensionReason) e.push('Select the reason for extension.');
    oneOf('extensionReason', EXTENSION_REASONS, 'Reason for extension');
  }
  if (f.recommendation === 'Terminate') {
    if (!f.terminationReason) e.push('Select the reason for termination.');
    oneOf('terminationReason', TERMINATION_REASONS, 'Reason for termination');
    if (!f.lastWorkingDate) e.push('Enter the last working date.');
    else if (!isDay(f.lastWorkingDate)) e.push('Last working date: not a date.');
    else if (isDay(f.dateOfJoining) && f.lastWorkingDate < f.dateOfJoining) e.push('Last working date can’t be before the date of joining.');
  }
  for (const [p, who] of [['hod', 'HOD'], ['director', 'Director']]) {
    const decision = f[p + 'Decision'];
    if (!decision) continue;
    oneOf(p + 'Decision', DECISIONS, `${who} decision`); day(p + 'Date', `${who} date`);
    if (!f[p + 'Name']) e.push(`Enter the ${who} name or emp. ID.`);
    if (decision === 'Changed recommendation') {
      if (!f[p + 'Recommendation']) e.push(`Select the ${who}’s revised recommendation.`);
      oneOf(p + 'Recommendation', RECS, `${who}’s revised recommendation`);
      if (f[p + 'Recommendation'] === 'Extend' && !f[p + 'ExtensionPeriod']) e.push(`Select the ${who}’s extension period.`);
      oneOf(p + 'ExtensionPeriod', PERIODS, `${who}’s extension period`);
    }
    if (decision !== 'Approved' && !f[p + 'Remarks']) e.push(`${who} remarks are required when the recommendation is changed or sent back.`);
  }
  oneOf('hrStatus', HR_STATUS, 'HR status'); day('hrDate', 'HR date');
  if (f.hrStatus && !d.final.rec) e.push('HR can verify only after all required approvals are complete.');
  if (f.hrStatus === HR_STATUS[0] && !f.letterRef) e.push('Enter the letter ref. no.');
  return e;
}
