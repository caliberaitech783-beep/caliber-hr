import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {derive, validate, clean, addMonths, formNo, FIELDS, HR_STATUS} from './probation-rules.mjs';
import {createProbation} from './probation.mjs';
import {routeNeed} from './user-access-catalog.mjs';

// Employee Master › Probation Evaluation (owner, 23 Dec 2026: "Yes, build it"): the rules of the form.
const rated = marks => Object.fromEntries(['progressInWork', 'abilityToLearn', 'initiativeDisplayed', 'communicationSkill', 'behaviourConduct', 'punctualityRegularity'].map((k, i) => [k, String(marks[i])]));
const base = (extra = {}) => ({employeeId: 'CMLL1001', employeeName: 'Ramesh Kumar', designation: 'Dumper Operator', department: 'Operations', location: 'Majri OB',
  dateOfJoining: '2026-05-25', probationMonths: '6', appraiserEmpId: 'CMLL201', appraiserName: 'S. K. Mishra', extendedEarlier: 'No', disciplinary: 'None', training: 'Completed',
  ...rated([4, 3, 3, 3, 3, 3]), remarks: 'Steady and careful.', recommendation: 'Confirm', ...extra});

test('the score suggests Confirm from 18, Extend from 12, Terminate below', () => {
  assert.deepEqual([derive(rated([3, 3, 3, 3, 3, 3])).total, derive(rated([3, 3, 3, 3, 3, 3])).suggestion], [18, 'Confirm']);
  assert.equal(derive(rated([3, 3, 3, 3, 3, 2])).suggestion, 'Extend');
  assert.equal(derive(rated([2, 2, 2, 2, 2, 2])).suggestion, 'Extend');
  assert.equal(derive(rated([2, 2, 2, 2, 2, 1])).suggestion, 'Terminate');
  assert.deepEqual([derive({progressInWork: '4'}).suggestion, derive({progressInWork: '4'}).rated], ['', 1]);
  assert.equal(derive({progressInWork: '9'}).ratings.progressInWork, null);
});

test('due date: joining + probation months − 1 day, or the last extension; the month end is kept', () => {
  assert.equal(derive(base()).due, '2026-11-24');
  assert.equal(derive(base()).effective, '2026-11-25');
  assert.equal(derive(base({extendedEarlier: 'Yes', extendedTo: '2027-02-24'})).due, '2027-02-24');
  assert.equal(addMonths('2026-08-31', 6), '2027-02-28');
  assert.equal(derive(base({dateOfJoining: 'nonsense'})).due, '');
  const extend = derive(base({recommendation: 'Extend', extensionPeriod: '3'}));
  assert.deepEqual([extend.extendedUpto, extend.effective], ['2027-02-24', '2026-11-25']);
});

test('the Director is needed for a termination, a repeat extension or a confirmation below 18', () => {
  assert.equal(derive(base()).directorRequired, false);
  assert.equal(derive(base({recommendation: 'Terminate'})).directorRequired, true);
  assert.equal(derive(base({recommendation: 'Extend'})).directorRequired, false);
  assert.equal(derive(base({recommendation: 'Extend', extendedEarlier: 'Yes'})).directorRequired, true);
  assert.equal(derive(base({...rated([2, 2, 2, 2, 2, 2])})).directorRequired, true);
  // The HOD's changed recommendation decides it.
  assert.equal(derive(base({hodDecision: 'Changed recommendation', hodRecommendation: 'Terminate'})).directorRequired, true);
});

test('the final decision goes down the chain: appraiser → HOD → Director', () => {
  assert.equal(derive({}).finalStatus, 'Pending appraiser recommendation');
  assert.equal(derive(base()).finalStatus, 'Pending HOD approval');
  const approved = derive(base({hodDecision: 'Approved'}));
  assert.deepEqual([approved.final.rec, approved.finalStatus, approved.letter, approved.finalEffective], ['Confirm', 'Ready for HR', 'Confirmation letter', '2026-11-25']);
  assert.equal(derive(base({hodDecision: 'Sent back'})).finalStatus, 'Sent back by HOD');
  assert.equal(derive(base({recommendation: 'Terminate', hodDecision: 'Approved'})).finalStatus, 'Pending Director approval');
  const changed = derive(base({hodDecision: 'Approved', directorDecision: 'Changed recommendation', directorRecommendation: 'Extend', directorExtensionPeriod: '6'}));
  assert.deepEqual([changed.final.rec, changed.finalText, changed.finalExtendedUpto, changed.letter], ['Extend', 'Extend probation by 6 months', '2027-05-24', 'Extension letter']);
  assert.equal(derive(base({hodDecision: 'Approved', hrStatus: HR_STATUS[1]})).verified, true);
  assert.equal(derive(base({hrStatus: HR_STATUS[1]})).verified, false);
  assert.equal(derive(base({hodDecision: 'Approved', hrStatus: 'On hold'})).verified, false);
});

test('a submit is stopped by what is missing, in plain words', () => {
  assert.deepEqual(validate(base()), []);
  assert.ok(validate({}).includes('Employee ID is required.'));
  assert.ok(validate(base({progressInWork: '1'})).includes('Give a reason for the low rating on “Progress in work”.'));
  assert.deepEqual(validate(base({progressInWork: '1', progressInWorkComment: 'Slow on the dumper'})), []);
  assert.deepEqual(validate(base({recommendation: 'Extend'})), ['Select the extension period (3 or 6 months).', 'Select the reason for extension.']);
  assert.deepEqual(validate(base({recommendation: 'Terminate', terminationReason: 'Misconduct', lastWorkingDate: '2026-01-01'})), ['Last working date can’t be before the date of joining.']);
  assert.deepEqual(validate(base({disciplinary: 'Written warning'})), ['Give details of the incident.']);
  assert.deepEqual(validate(base({hodDecision: 'Sent back', hodName: 'A. Patnaik'})), ['HOD remarks are required when the recommendation is changed or sent back.']);
  assert.deepEqual(validate(base({hrStatus: HR_STATUS[1]})), ['HR can verify only after all required approvals are complete.']);
  assert.deepEqual(validate(base({hodDecision: 'Approved', hodName: 'A. Patnaik', hrStatus: HR_STATUS[0]})), ['Enter the letter ref. no.']);
  assert.deepEqual(validate(base({extendedEarlier: 'Yes', extensionCount: '1', extendedFrom: '2026-11-25', extendedTo: '2026-11-25'})), ['Last extension ‘to’ date must be after the ‘from’ date.']);
  // A value the form does not offer is refused.
  assert.deepEqual(validate(base({training: 'Maybe'})), ['Induction & safety training: choose from the list.']);
  assert.deepEqual(validate(base({daysAbsent: '-3'})), ['Days absent: a whole number from 0 to 366.']);
});

test('only the boxes of the form are kept, as trimmed text', () => {
  const kept = clean({employeeId: '  CMLL1 ', remarks: 'x'.repeat(3000), hacker: 'yes', daysAbsent: 4});
  assert.deepEqual([kept.employeeId, kept.remarks.length, kept.daysAbsent, 'hacker' in kept, Object.keys(kept).length], ['CMLL1', 2000, '4', false, FIELDS.length]);
  assert.equal(formNo(7, '2026-12-23T06:00:00Z'), 'PE/26-27/0007');
  assert.equal(formNo(7, '2027-03-31T20:00:00Z'), 'PE/27-28/0007');   // 1 April in India
});

test('who may open it: Employee Master; any other login only what waits for it; governed by User Access', async () => {
  const service = createProbation({query: async () => ({rows: []})});
  // Without the menu a login only sees what waits for it on a route; the lookup, the save and the delete are refused.
  for (const profile of [{actor: 'pay', permissions: {hrDesktopAccess: ['Payroll Management']}}, {actor: 'pm', assignedRole: 'PM', permissions: {hrDesktopAccess: ['Employee Master']}},
    {actor: 'emp', permissions: {hrDesktopAccess: ['Employee Master'], leaveOnly: true}}]) {
    assert.equal((await service.probation(profile, new URLSearchParams())).approverOnly, true);
    await assert.rejects(service.probation(profile, new URLSearchParams('find=CMLL1')), error => error.status === 403);
    await assert.rejects(service.probationAction(profile, {action: 'save', fields: {}}), error => error.status === 403);
    await assert.rejects(service.probationAction(profile, {action: 'delete', id: 'x'}), error => error.status === 403);
  }
  assert.deepEqual((await service.probation({actor: 'hr', permissions: {hrDesktopAccess: ['Employee Master']}}, new URLSearchParams())).evaluations, []);
  assert.ok(routeNeed('GET', '/api/probation'));
});

test('the form shown in the page takes its rules from the page around it, and names every box', () => {
  const html = readFileSync(new URL('../public/probation-evaluation-form.html', import.meta.url), 'utf8');
  assert.match(html, /parent\.hrProbation/);
  assert.doesNotMatch(html, /fonts\.googleapis|localStorage/);
  const built = ['hod', 'director'].flatMap(p => ['EmpId', 'Name', 'Designation', 'Date', 'Decision', 'Recommendation', 'ExtensionPeriod', 'Remarks'].map(x => p + x));
  const ratings = FIELDS.filter(k => /^(progressInWork|abilityToLearn|initiativeDisplayed|communicationSkill|behaviourConduct|punctualityRegularity)/.test(k));
  for (const key of FIELDS) if (!built.includes(key) && !ratings.includes(key)) assert.match(html, new RegExp(`name="${key}"`), key);
});

test('who decides a step: the HOD of the route or a Director, a Director at theirs, never the one who submitted', async () => {
  const {canDecide, waitingStep, askedAt, probationNotice, askMarkup} = await import('./probation.mjs');
  const row = (finalStatus, extra = {}) => ({status: 'OPEN', finalStatus, approval: {route: {hod: ['pm'], directors: ['d1', 'd2']}, raisedBy: 'hr'}, ...extra});
  assert.deepEqual([waitingStep('OPEN', 'Pending HOD approval'), waitingStep('OPEN', 'Pending Director approval'), waitingStep('OPEN', 'Ready for HR'), waitingStep('DRAFT', 'Pending HOD approval')], ['hod', 'director', '', '']);
  assert.deepEqual(['pm', 'd1', 'hr', 'x'].map(a => canDecide(row('Pending HOD approval'), a)), [true, true, false, false]);
  assert.deepEqual(['pm', 'd2'].map(a => canDecide(row('Pending Director approval'), a)), [false, true]);
  assert.equal(canDecide(row('Pending Director approval', {approval: {route: {hod: [], directors: ['d1']}, raisedBy: 'd1'}}), 'd1'), false);
  assert.equal(canDecide(row('Pending HOD approval', {approval: null}), 'pm'), false);
  // A PM who submitted it himself leaves the step: the Directors are asked.
  assert.deepEqual(askedAt({route: {hod: [], directors: ['d1', 'd2']}}, 'hod'), ['d1', 'd2']);
  assert.equal(askMarkup('x', 'director', 3).inline_keyboard[0][1].callback_data, 'pe:s:x:D:3');
  const text = probationNotice('hod', {no: 'PE/26-27/0001', name: 'Ramesh', employeeId: 'CMLL1', site: 'Majri OB', designation: '', fields: base()}, 'sitehr');
  assert.match(text, /HOD APPROVAL\nPE\/26-27\/0001 · Ramesh \(CMLL1\) · Majri OB\nScore 19 \/ 24 · suggested: Confirm\nAppraiser \(S\. K\. Mishra\) recommends: Confirm\nDue for confirmation: 24-11-2026\nSent by sitehr/);
});

test('a reminder says what waits, since when, and what to do', async () => {
  const {probationNotice, REMIND_HOURS} = await import('./probation.mjs');
  const ev = {no: 'PE/26-27/0001', name: 'Ramesh', employeeId: 'CMLL1', site: 'Majri OB', finalStatus: 'Sent back by HOD', fields: {...base(), hodDecision: 'Sent back', hodRemarks: 'Rate again'}};
  assert.equal(REMIND_HOURS, 24);
  assert.match(probationNotice('hod', ev, '', '', {since: '21-12-2026 10:15', days: 2}),
    /^⏰ PROBATION EVALUATION WAITING – HOD APPROVAL\nPE\/26-27\/0001 · Ramesh \(CMLL1\) · Majri OB\nWaiting since 21-12-2026 10:15 \(2 days\)\nScore 19 \/ 24 · appraiser recommends: Confirm\nDue for confirmation: 24-11-2026\nApprove or send back below/);
  assert.match(probationNotice('back', ev, '', '', {since: '22-12-2026 10:15', days: 1}), /SENT BACK – NOT SUBMITTED AGAIN[\s\S]*\(1 day\)[\s\S]*Sent back by HOD: Rate again\nCorrect it and submit it again/);
  assert.match(probationNotice('ready', ev, '', '', {since: '23-12-2026 10:15', days: 0}), /WAITING – HR VERIFICATION\n.*\nWaiting since 23-12-2026 10:15\nScore/);
});

test('after 3 days the Regional HR of the region is told; a site of no region, both', async () => {
  const {probationNotice, probationRhr, ESCALATE_DAYS} = await import('./probation.mjs');
  assert.equal(ESCALATE_DAYS, 3);
  assert.deepEqual([probationRhr('WCL-MAJRI'), probationRhr('NCL-JAYANT'), probationRhr('CMLL-CO')], [['viratsingh'], ['vinodpinjarkar'], ['vinodpinjarkar', 'viratsingh']]);
  const ev = {no: 'PE/26-27/0001', name: 'Ramesh', employeeId: 'CMLL1', site: 'Majri OB', finalStatus: 'Pending HOD approval', fields: base()};
  assert.match(probationNotice('hod', ev, '', '', {since: '20-12-2026 10:15', days: 3, escalated: ['majripm']}),
    /^⚠️ PROBATION EVALUATION WAITING 3 DAYS – FOR THE REGIONAL HR\nPE\/26-27\/0001 · Ramesh \(CMLL1\) · Majri OB\nWaiting for the HOD’s approval, with majripm\nWaiting since 20-12-2026 10:15 \(3 days\)\nScore 19 \/ 24 · appraiser recommends: Confirm\nDue for confirmation: 24-11-2026\nThey are reminded every day\. Please follow it up\.$/);
});

test('after 7 days the Directors are told, with what it waits for', async () => {
  const {probationNotice, DIRECTOR_ESCALATE_DAYS} = await import('./probation.mjs');
  assert.equal(DIRECTOR_ESCALATE_DAYS, 7);
  const ev = {no: 'PE/26-27/0001', name: 'Ramesh', employeeId: 'CMLL1', site: 'Majri OB', finalStatus: 'Ready for HR', fields: base()};
  assert.match(probationNotice('ready', ev, '', '', {since: '16-12-2026 10:15', days: 7, escalated: ['sitehr'], level: 'directors'}),
    /^⚠️ PROBATION EVALUATION WAITING 7 DAYS – FOR THE DIRECTORS\nPE\/26-27\/0001 · Ramesh \(CMLL1\) · Majri OB\nWaiting for HR’s verification, with sitehr\nWaiting since 16-12-2026 10:15 \(7 days\)[\s\S]*They are reminded every day, and the Regional HR was told after 3 days\. Please follow it up\.$/);
});
