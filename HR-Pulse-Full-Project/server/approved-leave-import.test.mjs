// Leave requests › Import approved leave (owner, 1 Dec 2026, Majri OB's Nov-26 leave sheet: paid as working, already approved).
import test from 'node:test';
import assert from 'node:assert/strict';
import {readLeaveLine,importApprovedLeave} from './approved-leave-import.mjs';

const MAJRI = '30000000-0000-4000-8000-000000000001';
const JOINED = '10000000-0000-4000-8000-000000000001', REG = '20000000-0000-4000-8000-000000000001';
const sites = [{id: MAJRI, code: 'MAJ', name: 'Majri OB'}];
const line = (extra = {}) => ({line: 2, employeeId: 'CMPL1203', employeeName: 'BINOD KUMAR PANDEY', site: '', fromDate: '2026-11-02', toDate: '2026-11-11', days: '10', ...extra});

test('a line that cannot be read gives its reason; the sheet day count must match the dates', () => {
  const reason = extra => readLeaveLine(line(extra)).reason;
  assert.equal(reason({}), undefined);
  assert.equal(readLeaveLine(line()).wanted.count, 10);
  assert.match(reason({employeeId: ''}), /No Employee ID/);
  assert.match(reason({employeeId: 'CMPL1203/1'}), /not a number/);
  assert.match(reason({fromDate: 'soon'}), /From date "soon" is not a date/);
  assert.match(reason({toDate: '2026-11-01'}), /before From date/);
  assert.match(reason({days: '9'}), /Approved days 9 is not the 10 days/);
  assert.match(reason({toDate: '2027-03-01', days: ''}), /up to 92 days/);
  assert.equal(readLeaveLine(line({toDate: '', days: '1'})).wanted.toDate, '2026-11-02');
  assert.deepEqual(readLeaveLine(line({leaveType: 'PL', fields: {'Employee ID': 'CMPL1203', Extra: 'kept'}})).wanted.excelFields, {'Employee ID': 'CMPL1203', Extra: 'kept'});
});

function setup({existing = []} = {}) {
  const inserts = [], audits = [], locks = [];
  const db = {query: async (sql, params) => {
    if (sql.includes('pg_advisory_xact_lock')) { locks.push(params[0]); return {rows: []}; }
    if (sql.includes("kind='employees'")) return {rows: [{id: JOINED, code: 'CMLL0500', name: 'Anil Joined', site_id: MAJRI}]};
    if (sql.includes('hr_employee_master_register')) return {rows: [
      {id: REG, name: 'Binod Kumar Pandey', site_id: MAJRI, data: {employeeId: 'CMPL1203', status: 'ACTIVE'}},
      {id: '20000000-0000-4000-8000-000000000009', name: 'Left Man', site_id: MAJRI, data: {employeeId: 'CMLL300', status: 'LEFT'}},
    ]};
    if (sql.includes("kind='sites'")) return {rows: sites};
    if (sql.includes("kind='leaveRequests' AND status IN")) return {rows: existing.filter(row => params[0].includes(row.employee_id))};
    if (sql.startsWith('INSERT INTO hr_records')) { inserts.push({sql, params}); return {rows: [{id: 'new-' + inserts.length, code: params[1]}]}; }
    if (sql.startsWith('INSERT INTO hr_audit')) { audits.push(params); return {rows: []}; }
    throw new Error('unexpected ' + sql);
  }};
  const service = {async requestPreview(profile, params) {
    assert.equal(params.get('kind'), 'leaveRequests');
    const id = params.get('employeeId');
    return {employee: {name: id === REG ? 'Binod Kumar Pandey' : 'Anil Joined', companyId: 'c1', siteId: MAJRI, department: 'Manway', designation: 'Time Keeper'}, route: null};
  }};
  const transaction = fn => fn(db);
  return {db, service, transaction, inserts, audits, locks};
}
const profile = {actor: 'sitehr'};

test('check places Employee Master lines and joined employees and lists the rest; nothing is saved', async () => {
  const {db, service, transaction, inserts} = setup({existing: [{code: 'LR-old', status: 'APPROVED', employee_id: JOINED, from_date: '2026-11-04', to_date: '2026-11-04'}]});
  const result = await importApprovedLeave({pool: db, transaction, service, profile, scope: [MAJRI], body: {lines: [
    line(), line({line: 3, employeeId: 'CMLL500', employeeName: '', days: ''}), line({line: 4, employeeId: 'CMLL300', employeeName: ''}),
    line({line: 5, fromDate: '2026-11-11', toDate: '2026-11-12', days: '2'}), line({line: 6, employeeName: 'Suresh Patil'}),
  ]}});
  assert.equal(inserts.length, 0);
  const [ok, clash, left, twin, other] = result.lines;
  assert.deepEqual({...ok}, {line: 2, ok: true, employeeCode: 'CMPL1203', employeeName: 'Binod Kumar Pandey', site: 'Majri OB', department: 'Manway', designation: 'Time Keeper',
    fromDate: '2026-11-02', toDate: '2026-11-11', days: 10, reason: 'Approved leave (Excel import)'});
  assert.match(clash.reason, /Already has leave LR-old \(APPROVED\)/);
  assert.match(left.reason, /not in Employee Master/);
  assert.match(twin.reason, /Line 2 of the file already has a leave/);
  assert.match(other.reason, /is Binod Kumar Pandey in Employee Master, not Suresh Patil/);
});

test('apply saves each line as APPROVED leave paid as working, by the record id, with an audit line', async () => {
  const {db, service, transaction, inserts, audits, locks} = setup();
  const result = await importApprovedLeave({pool: db, transaction, service, profile, scope: null,
    body: {apply: true, fileName: 'Leave Details Majri OB Nov-26.xlsx', lines: [line({company:'CMLL',leaveType:'PL',period:'Nov 2026',halfDay:'No',chargeHandedOverTo:'A Kumar',fields:{'Employee ID':'CMPL1203','Leave type':'PL',Extra:'kept'}}), line({line: 3, employeeId: '500', employeeName: '', days: ''})]}});
  assert.equal(result.imported, 2);
  assert.deepEqual(locks, ['hr-approved-leave-import']);
  assert.ok(inserts.every(i => i.sql.includes("'APPROVED'")), 'saved approved');
  const first = inserts[0].params[3];
  assert.equal(first.employeeId, REG);
  assert.equal(first.empCode, 'CMPL1203');
  assert.equal(first.paidAsWorking, 'Yes');
  assert.equal(first.lockedImport, 'Yes');
  assert.equal(first.chargeHandedOverTo, 'A Kumar');
  assert.equal(first.importedCompany, 'CMLL');
  assert.equal(first.importedLeaveType, 'PL');
  assert.equal(first.importedPeriod, 'Nov 2026');
  assert.deepEqual(first.importedExcelFields, {'Employee ID':'CMPL1203','Leave type':'PL',Extra:'kept'});
  assert.equal(first.days, 10);
  assert.equal(first.importedFrom, 'Leave Details Majri OB Nov-26.xlsx');
  assert.equal(first.importedBy, 'sitehr');
  assert.equal(inserts[1].params[3].employeeId, JOINED);
  assert.deepEqual(audits.map(a => a[1]), ['IMPORT_APPROVED', 'IMPORT_APPROVED']);
  assert.equal(audits[0][4].file, 'Leave Details Majri OB Nov-26.xlsx');
});

test('apply saves nothing when a chosen line can no longer be placed; the line count is limited', async () => {
  const {db, service, transaction, inserts} = setup({existing: [{code: 'LR-old', status: 'PENDING', employee_id: REG, from_date: '2026-11-10', to_date: '2026-11-10'}]});
  const result = await importApprovedLeave({pool: db, transaction, service, profile, scope: null, body: {apply: true, lines: [line({line: 3, employeeId: '500', days: '', employeeName: ''}), line()]}});
  assert.equal(result.imported, 0);
  assert.equal(inserts.length, 0);
  assert.deepEqual(result.held.map(h => h.line), [2]);
  await assert.rejects(importApprovedLeave({pool: db, transaction, service, profile, scope: null, body: {lines: []}}), /Import 1–500/);
});

test('approved leave uses the employee posting when Gauri OB and OC share an alias', async () => {
  const OC='30000000-0000-4000-8000-000000000002';
  const {db,service,transaction,inserts}=setup();
  const original=db.query.bind(db);
  db.query=async(sql,params)=>{
    if(sql.includes("kind='sites'"))return {rows:[{id:OC,code:'WCL-GAURI-PAUNI',name:'Gauri Pauni OC'},{id:MAJRI,code:'WCL-GAURI',name:'Gauri Pauni OB'}]};
    return original(sql,params);
  };
  for(const site of ['Gouri Pouni OB 2nd','Gouri Pauni OB 2nd']) {
    const result=await importApprovedLeave({pool:db,transaction,service,profile,scope:[MAJRI,OC],body:{apply:true,lines:[line({site})]}});
    assert.equal(result.imported,1);
    assert.deepEqual(result.held,[]);
    const saved=inserts.at(-1).params[3];
    assert.equal(saved.employeeId,REG);
    assert.equal(saved.siteId,MAJRI);
    assert.equal(saved.lockedImport,'Yes');
    assert.equal(saved.paidAsWorking,'Yes');
  }
});
