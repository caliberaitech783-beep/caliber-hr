// HR calendar of trip card people with no biometric line (owner, 28 Nov 2026): leave, OD, holidays and absent days.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {checkHrCalendar, employeeNumber, loadHrCalendar} from './attendance-register.mjs';

const fakeDb = ({people = [], holidays = [], leaves = [], ods = [], compOffs = []}) => {
  const asked = [];
  return {asked, query: async (sql, values) => {
    asked.push(sql);
    if (sql.includes('hr_attendance_policy')) return {rows: []};
    if (sql.includes("kind='employees'") && sql.includes('UNION ALL')) return {rows: people.filter(p => values[0].includes(p.number))};
    if (sql.includes("kind='holidays'")) return {rows: holidays};
    if (sql.includes("kind='leaveRequests'")) return {rows: leaves};
    if (sql.includes("kind='outDutyRequests'")) return {rows: ods};
    if (sql.includes('FROM hr_comp_offs')) return {rows: compOffs.filter(c => values[0].includes(c.number))};
    throw new Error('unexpected query ' + sql.slice(0, 60));
  }};
};
const driver = {source: 'joined', id: 'emp-1', code: 'CMLL83111', name: 'Anoop Paul', site_id: 'site-majri', site_code: 'MJR', site: 'Majri OC', site_type: 'Site',
  designation: 'Driver', department: 'Operations', number: '83111'};

test('one person whatever the prefix: CMPL, CMLL, leading zeros', () => {
  assert.equal(employeeNumber('CMPL83111'), '83111');
  assert.equal(employeeNumber('cmll 083111'), '83111');
  assert.equal(employeeNumber('83111'), '83111');
  assert.equal(employeeNumber('D-77X'), '');
});

test('a trip card driver gets approved leave, OD, the site holiday and absent days from HR', async () => {
  const db = fakeDb({people: [driver],
    holidays: [{date: '2027-01-26', site_id: 'site-majri', name: 'Republic Day'}, {date: '2027-01-26', site_id: 'site-other', name: 'Other site'}],
    leaves: [{employee_id: 'emp-1', from_date: '2027-01-06', to_date: '2027-01-07', leave_type: 'CL Casual leave'}],
    ods: [{employee_id: 'emp-1', from_date: '2027-01-21', to_date: '2027-01-24'}]});
  const {rows} = await loadHrCalendar(db, ['CMPL83111'], '2027-01-01', '2027-01-31', '2027-02-01');
  assert.equal(rows.length, 1);
  const marks = Object.fromEntries(rows[0].days.map(d => [d.date.slice(8), d.calendar]));
  assert.deepEqual([marks['06'], marks['07'], marks['21'], marks['24'], marks['26'], marks['13']], ['PL', 'PL', 'OD', 'OD', 'H', '']);
  assert.equal(rows[0].designation, 'Driver');
  assert.ok(!('in' in rows[0].days[0]), 'no punches or pay are sent');
});

test('a number two people hold is left out; nothing is read for no codes', async () => {
  const twin = {...driver, id: 'emp-2', name: 'Someone Else'};
  assert.deepEqual((await loadHrCalendar(fakeDb({people: [driver, twin]}), ['83111'], '2027-01-01', '2027-01-31', '2027-02-01')).rows, []);
  const empty = fakeDb({});
  assert.deepEqual((await loadHrCalendar(empty, ['', 'X1'], '2027-01-01', '2027-01-31', '2027-02-01')).rows, []);
  assert.equal(empty.asked.length, 0);
});

test('a register line without a joined employee still gets the site holiday', async () => {
  const line = {...driver, source: 'register', id: 'reg-1'};
  const {rows} = await loadHrCalendar(fakeDb({people: [line], holidays: [{date: '2027-01-26', site_id: 'site-majri', name: 'Republic Day'}]}),
    ['CMLL83111'], '2027-01-25', '2027-01-27', '2027-02-01');
  assert.deepEqual(rows[0].days.map(d => d.calendar), ['', 'H', '']);
});

test('an Employee Master line gets its own approved leave and OD (kept against the line id)', async () => {
  const line = {...driver, source: 'register', id: 'reg-1', code: 'CMPL1203', number: '1203', designation: 'Time Keeper'};
  const db = fakeDb({people: [line],
    leaves: [{employee_id: 'reg-1', from_date: '2026-11-02', to_date: '2026-11-03', leave_type: ''}],
    ods: [{employee_id: 'reg-1', from_date: '2026-11-05', to_date: '2026-11-05'}]});
  const {rows} = await loadHrCalendar(db, ['CMPL1203'], '2026-11-01', '2026-11-05', '2026-12-01');
  assert.deepEqual(rows[0].days.map(d => d.calendar), ['', 'PL', 'PL', '', 'OD']);
});

// Weekly Off and C-Off (owner, 2 Dec 2026): the person's own weekly off is WO; an approved C-off is C (HC half), paid as present.
test('a person\'s own weekly off is WO and an approved C-off is C or HC', async () => {
  const line = {...driver, source: 'register', id: 'reg-9', code: 'CMPL4410', number: '4410', designation: 'Supervisor', weekly_off: 'Wednesday'};
  const db = fakeDb({people: [line], compOffs: [{number: '4410', date: '2026-11-16', part: 1}, {number: '4410', date: '2026-11-17', part: 0.5}, {number: '99', date: '2026-11-19', part: 1}]});
  const {rows} = await loadHrCalendar(db, ['CMLL4410'], '2026-11-16', '2026-11-19', '2026-12-01');
  assert.deepEqual(rows[0].days.map(d => d.calendar), ['C', 'HC', 'WO', '']);
});

test('an office person with no Weekly Off keeps Sunday; a site person with none has no weekly off', async () => {
  const office = {...driver, source: 'register', id: 'reg-o', code: 'CMPL5', number: '5', designation: 'Accountant', site_type: 'Office', weekly_off: ''};
  const site = {...driver, source: 'register', id: 'reg-s', code: 'CMPL6', number: '6', designation: 'Supervisor', site_type: '', weekly_off: ''};
  const {rows} = await loadHrCalendar(fakeDb({people: [office, site]}), ['5', '6'], '2026-11-29', '2026-11-30', '2026-12-01');
  const byCode = Object.fromEntries(rows.map(r => [r.code, r.days.map(d => d.calendar)]));
  assert.deepEqual(byCode.CMPL5, ['WO', '']);
  assert.deepEqual(byCode.CMPL6, ['', '']);
});

// Owner, 3 Dec 2026: CMLL19648's approved OD (01–30 Nov, against his Employee Master line) showed A in the Final Report.
const palai = {source: 'register', id: 'line-19648', code: 'CMLL19648', name: 'SARBESWAR PALAI', site_id: 'site-dhoptala', site_code: 'DHP', site: 'Dhoptala OB 2nd',
  site_type: 'Site', designation: 'MIS REPORTER', department: 'MIS', number: '19648', status: 'ACTIVE'};
const novOd = {employee_id: 'line-19648', employee_number: '19648', from_date: '2026-11-01', to_date: '2026-11-30'};
const marksOf = rows => rows[0].days.map(d => d.calendar);

test('a draft or rejected joining form does not hide the Employee Master line and its OD', async () => {
  const draft = {...palai, source: 'joined', id: 'form-1', status: 'DRAFT'}, rejected = {...palai, source: 'joined', id: 'form-2', status: 'REJECTED'};
  const {rows} = await loadHrCalendar(fakeDb({people: [palai, draft, rejected], ods: [novOd]}), ['CMPL19648'], '2026-11-01', '2026-11-03', '2026-12-03');
  assert.equal(rows.length, 1);
  assert.deepEqual(marksOf(rows), ['OD', 'OD', 'OD']);
});

test('two lines of one number: the one at the site being read is the person', async () => {
  const nagpur = {...palai, id: 'line-nagpur', site_id: 'site-nagpur', site: 'Nagpur Office'};
  const db = () => fakeDb({people: [palai, nagpur], ods: [novOd]});
  assert.deepEqual((await loadHrCalendar(db(), ['19648'], '2026-11-01', '2026-11-02', '2026-12-03')).rows, [], 'no site: still left out');
  const {rows} = await loadHrCalendar(db(), ['19648'], '2026-11-01', '2026-11-02', '2026-12-03', {siteId: 'site-dhoptala'});
  assert.equal(rows[0].site, 'Dhoptala OB 2nd');
  assert.deepEqual(marksOf(rows), ['OD', 'OD']);
});

// Owner, 5 Dec 2026 ("plz put a hard rule"): Gauri Pauni OB's November Final Report locked CMLL18726's approved leave of
// 1-10 Nov as ten A, because two Employee Master lines held his number at the same site and nobody was picked.
test('two lines of one number at one site under one name are one person: the leave kept against either line is read', async () => {
  const junk = {...palai, id: 'line-junk', name: 'Sarbeswar  Palai\r\nMIS REPORTER ·', designation: '', weekly_off: ''};
  const leave = {employee_id: 'line-junk', from_date: '2026-11-04', to_date: '2026-11-05', leave_type: 'PL Paid leave'};
  const db = () => fakeDb({people: [junk, palai], leaves: [leave], ods: [novOd]});
  for (const options of [{siteId: 'site-dhoptala'}, undefined]) {
    const {rows} = await loadHrCalendar(db(), ['19648'], '2026-11-01', '2026-11-05', '2026-12-03', options);
    assert.equal(rows.length, 1, 'one row, not one per line');
    assert.equal(rows[0].name, palai.name, 'the fullest line is the person');
    assert.deepEqual(marksOf(rows).slice(3), ['PL', 'PL']);
  }
  const check = await checkHrCalendar(db(), 'CMLL19648', '2026-11-01', '2026-11-05', '2026-12-03', 'site-dhoptala');
  assert.equal(check.picked, palai.id);
  assert.match(check.decision.reason, /fullest of the Employee Master lines that hold this number at one site under one name/);
});

test('two lines of one number at one site under different names are two people: still left out', async () => {
  const other = {...palai, id: 'line-other', name: 'SOMEONE ELSE'};
  const {rows} = await loadHrCalendar(fakeDb({people: [palai, other], ods: [novOd]}), ['19648'], '2026-11-01', '2026-11-02', '2026-12-03', {siteId: 'site-dhoptala'});
  assert.deepEqual(rows, []);
  const check = await checkHrCalendar(fakeDb({people: [palai, other], ods: [novOd]}), 'CMLL19648', '2026-11-01', '2026-11-02', '2026-12-03', 'site-dhoptala');
  assert.match(check.decision.reason, /2 Employee Master lines share this number/);
});

test('lines of one number at two sites stay undecided, and two at the site being read win over a third elsewhere', async () => {
  const twin = {...palai, id: 'line-twin', designation: ''}, nagpur = {...palai, id: 'line-nagpur', site_id: 'site-nagpur', site: 'Nagpur Office'};
  const db = () => fakeDb({people: [twin, palai, nagpur], ods: [novOd]});
  assert.deepEqual((await loadHrCalendar(db(), ['19648'], '2026-11-01', '2026-11-02', '2026-12-03')).rows, [], 'no site given, two sites: left out');
  assert.deepEqual((await loadHrCalendar(db(), ['19648'], '2026-11-01', '2026-11-02', '2026-12-03', {siteId: 'site-other'})).rows, [], 'none at the site read');
  const {rows} = await loadHrCalendar(db(), ['19648'], '2026-11-01', '2026-11-02', '2026-12-03', {siteId: 'site-dhoptala'});
  assert.equal(rows.length, 1);
  assert.equal(rows[0].site, 'Dhoptala OB 2nd');
  const noSite = {...palai, id: 'line-a', site_id: ''}, noSite2 = {...palai, id: 'line-b', site_id: ''};
  assert.deepEqual((await loadHrCalendar(fakeDb({people: [noSite, noSite2]}), ['19648'], '2026-11-01', '2026-11-02', '2026-12-03')).rows, [], 'two lines with no site: left out');
});

test('leave and OD kept against the register line count for the joined employee of the same number', async () => {
  const joined = {...palai, source: 'joined', id: 'emp-19648', status: 'ACTIVE'};
  const leave = {employee_id: 'line-19648', from_date: '2026-11-04', to_date: '2026-11-04', leave_type: 'CL Casual leave'};
  const {rows} = await loadHrCalendar(fakeDb({people: [joined, palai], leaves: [leave], ods: [{...novOd, to_date: '2026-11-03'}]}),
    ['CMLL19648'], '2026-11-01', '2026-11-05', '2026-12-03');
  assert.deepEqual(marksOf(rows), ['OD', 'OD', 'OD', 'PL', '']);
});

test('calendar check says which record is picked and why, and lists the OD requests read', async () => {
  const nagpur = {...palai, id: 'line-nagpur', site_id: 'site-nagpur', site: 'Nagpur Office'};
  const out = await checkHrCalendar(fakeDb({people: [palai, nagpur], ods: [novOd]}), 'CMLL19648', '2026-11-01', '2026-11-02', '2026-12-03');
  assert.equal(out.number, '19648');
  assert.equal(out.records.length, 2);
  assert.equal(out.decision.picked, '');
  assert.match(out.decision.reason, /2 Employee Master lines/);
  assert.deepEqual(out.days, []);
  const here = await checkHrCalendar(fakeDb({people: [palai, nagpur], ods: [novOd]}), 'CMLL19648', '2026-11-01', '2026-11-02', '2026-12-03', 'site-dhoptala');
  assert.equal(here.picked, 'line-19648');
  assert.deepEqual(here.days.map(d => d.calendar), ['OD', 'OD']);
  assert.equal((await checkHrCalendar(fakeDb({}), 'abc', '2026-11-01', '2026-11-02', '2026-12-03')).number, '');
});
