import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildRectification, cleanManual, compareDay, finalCode, finalReportCode, finalTotals, manualKind} from './dat-rectification.mjs';

test('only a missing punch with a manual P can be edited', () => {
  assert.deepEqual(compareDay({status: 'P', punches: 2, mark: 'P'}), {kind: 'ok', remark: '', final: 'P'});
  assert.deepEqual(compareDay({status: 'MP', punches: 1, mark: 'P'}), {kind: 'missing', remark: 'Missing punch', final: 'MP'});
  assert.deepEqual(compareDay({status: 'MP', punches: 1, mark: 'P', edit: {remark: 'Out not pressed'}}), {kind: 'corrected', remark: 'Out not pressed', final: 'P*'});
  assert.deepEqual(compareDay({status: 'A', punches: 0, mark: 'P'}), {kind: 'none', remark: 'Marked red, no edit', final: 'A'});
  // A correction never changes anything but MP + manual P.
  for (const [status, mark] of [['A', 'P'], ['DO', 'P'], ['HD', 'P'], ['HM', 'P'], ['MP', 'A'], ['MP', ''], ['MP', 'HD'], ['P', 'A']]) {
    const day = compareDay({status, punches: 1, mark, edit: {remark: 'x'}});
    assert.ok(!['missing', 'corrected'].includes(day.kind), status + mark);
    assert.equal(day.final, status);
  }
  assert.equal(compareDay({status: 'A', punches: 0, mark: 'A'}).kind, 'ok');
  assert.equal(compareDay({status: 'A', punches: 2, mark: 'P'}).remark, 'Short hours in bio, no edit');
  assert.equal(compareDay({status: 'P', punches: 2, mark: 'a'}).remark, 'Present in bio, manual A, no edit');
  assert.deepEqual(['P', ' pp', 'HD', 'Ab', 'PL', '-', '', 'ZZ'].map(manualKind), ['present', 'present', 'half', 'absent', 'leave', 'blank', 'blank', 'other']);
});

test('final code: leave, OD and holiday fill a day biometric does not show as worked', () => {
  assert.deepEqual([['A', 'L'], ['A', 'H'], ['MP', 'OD'], ['P', 'H'], ['P*', 'L'], ['A', '']].map(([c, k]) => finalCode(c, k)), ['L', 'PH', 'OD', 'P', 'P*', 'A']);
  assert.deepEqual(['P', 'P*', 'HD', 'MP', 'A', 'DO', 'HM', 'L', 'OD', 'PH', 'WO', ''].map(finalReportCode), ['P', 'P', 'HD', 'A', 'A', 'A', 'A', 'L', 'OD', 'PH', 'WO', '']);
  assert.deepEqual(finalTotals(['P', 'P*', 'HD', 'MP', 'A', 'L', 'OD', 'PH', 'DO', 'HM', '']), {present: 2.5, leave: 1, od: 1, ph: 1, wo: 0, absent: 4.5, check: 0});
});

const day = (date, status, punches = 0) => ({date, status, tone: '', minutes: 0, calc: [], punches: Array.from({length: punches}, () => ({time: '09:00 AM', kind: 'In'}))});
const D = ['2026-11-01', '2026-11-02'];
const register = {dates: D, machines: [{days: ['2026-11-01']}], people: [
  {biometricId: '1207', code: 'CMPL1207', name: 'Santosh', designation: 'SHIFT INCHARGE', department: 'MINING', days: [day(D[0], 'MP', 1), day(D[1], 'P', 2)]},
  {biometricId: '50', code: 'CMPL50', name: 'Driver', designation: 'TIPPER DRIVER', department: 'DRIVER', days: [day(D[0], 'MP', 1), day(D[1], 'P', 2)]}]};
const mark = (empId, d, m, extra = {}) => ({empId, aForm: '', name: 'N ' + empId, designation: 'CLERK', day: d, mark: m, ...extra});

test('the Excel is matched by employee number; drivers are left out; an Excel line with no punch is listed', () => {
  const manual = [mark('CMLL1207', D[0], 'P'), mark('CMLL1207', D[1], 'P'), mark('CMPL50', D[0], 'P'), mark('CMPL1408', D[0], 'P'), mark('CMPL1408', D[1], 'P'),
    mark('CMPL77', D[0], 'P', {designation: 'DUMPER OPERATOR'}), mark('CMPL88', D[0], 'P')];
  const people = buildRectification({register, manual, edits: [], locked: new Set(), master: new Map([['88', {code: 'CMPL88', name: 'X', designation: 'DRIVER', department: ''}]])});
  assert.deepEqual(people.map(p => p.code), ['CMPL1408', 'CMPL1207']);
  assert.deepEqual(people[0].days.map(d => [d.bio, d.kind, d.editable]), [['A', 'none', false], ['DO', 'none', false]]);
  assert.deepEqual(people[1].days.map(d => [d.kind, d.editable, d.final]), [['missing', true, 'MP'], ['ok', false, 'P']]);
  const edited = buildRectification({register, manual, edits: [{biometricId: '1207', day: D[0], remark: 'ok', by: 'hr'}], locked: new Set([D[0]])}).find(p => p.code === 'CMPL1207').days[0];
  assert.deepEqual([edited.kind, edited.final, edited.editable, edited.correctedBy], ['corrected', 'P*', false, 'hr']);
});

test('an NCL site is matched by A-Form No. when the employee number does not match', () => {
  const ncl = {...register, people: [{...register.people[0], biometricId: '9', code: 'CMPL1207'}]};
  const people = buildRectification({register: ncl, manual: [mark('T-5', D[0], 'P', {aForm: '9'})], edits: [], locked: new Set(), aForm: true});
  assert.equal(people.length, 1);
  assert.equal(people[0].days[0].kind, 'missing');
});

test('the uploaded marks are cleaned: dates outside the range and repeated IDs are left out', () => {
  const {rows, duplicates} = cleanManual([{id: 'cmpl1', marks: {[D[0]]: 'p', '2026-12-01': 'P', [D[1]]: ''}}, {id: 'CMLL0001', marks: {[D[0]]: 'A'}}], D[0], D[1]);
  assert.deepEqual(rows.map(r => [r.empId, r.day, r.mark]), [['CMPL1', D[0], 'P']]);
  assert.deepEqual(duplicates, ['CMLL0001']);
  assert.throws(() => cleanManual([{id: '1', marks: {}}], D[0], D[1]), /no attendance between 01-11-2026 and 02-11-2026/);
});

test('Biometric Exception Master: a listed day is never a mismatch or an edit; leave and holidays still show', () => {
  const ex = date => ({...day(date, 'P'), tone: 'green', exception: true, calc: ['On the Biometric Exception Master: no punch needed → P']});
  const listed = {dates: D, machines: [{days: D}], people: [
    {biometricId: 'EX-CMLL4100', code: 'CMLL4100', name: 'Ravi', designation: 'MANAGER', department: 'ADMIN', days: [ex(D[0]), ex(D[1])]},
    {biometricId: '77', code: 'CMLL77', name: 'Asha', designation: 'CLERK', department: 'HR', days: [day(D[0], 'P', 2), day(D[1], 'A')]}]};
  const calendar = new Map([['4100', new Map([[D[1], 'L']])], ['77', new Map([[D[1], 'L']])]]);
  const people = buildRectification({register: listed, manual: [mark('CMLL4100', D[0], 'A')], edits: [], locked: new Set(), calendar});
  const ravi = people.find(p => p.code === 'CMLL4100');
  assert.deepEqual(ravi.days.map(d => [d.bio, d.kind, d.editable, d.final, d.exception]), [['P', 'ok', false, 'P', true], ['P', 'ok', false, 'L', true]]);
  assert.equal(ravi.days[0].remark, 'Biometric exception: present, no punch needed');
  assert.deepEqual(people.find(p => p.code === 'CMLL77').days.map(d => [d.bio, d.final]), [['P', 'P'], ['A', 'L']], 'everyone else as before');
});
