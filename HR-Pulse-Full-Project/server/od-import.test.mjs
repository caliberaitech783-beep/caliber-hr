import test from 'node:test';
import assert from 'node:assert/strict';
import {odDate,odDutyType,odSiteKey,readOdLine,placeOdEmployee,importOutDuty} from './od-import.mjs';

const MAJRI = '30000000-0000-4000-8000-000000000001', SASTI = '30000000-0000-4000-8000-000000000002';
const JOINED = '10000000-0000-4000-8000-000000000001', REG = '20000000-0000-4000-8000-000000000001', REG_SASTI = '20000000-0000-4000-8000-000000000002';
const sites = [{id: MAJRI, code: 'MAJ', name: 'Majri OB'}, {id: SASTI, code: 'SAS', name: 'Sasti OB'}];
const line = (extra = {}) => ({line: 2, employeeId: 'CMLL0101', employeeName: '', site: '', dutyType: '', fromDate: '2026-12-02', toDate: '2026-12-03',
  visitLocation: 'Nagpur office', purpose: 'Medical test', authorityName: 'R. Kumar', reportingTo: '', ...extra});

test('dates are read as typed in a sheet and must be real', () => {
  assert.equal(odDate('2026-12-01'), '2026-12-01');
  assert.equal(odDate('01-12-2026'), '2026-12-01');
  assert.equal(odDate('1/12/2026'), '2026-12-01');
  assert.equal(odDate('01.12.2026'), '2026-12-01');
  assert.equal(odDate('1 Dec 2026'), '2026-12-01');
  assert.equal(odDate('01-Dec-2026'), '2026-12-01');
  assert.equal(odDate('31-02-2026'), '');
  assert.equal(odDate('tomorrow'), '');
  assert.equal(odDutyType(''), 'On duty');
  assert.equal(odDutyType('VTC'), 'VTC training');
  assert.equal(odDutyType('Picnic'), null);
});

test('a line that cannot be read gives its reason', () => {
  const reason = extra => readOdLine(line(extra)).reason;
  assert.equal(reason({}), undefined);
  assert.match(reason({employeeId: ''}), /No Employee ID/);
  assert.match(reason({employeeId: 'CMLL6665/1'}), /not a number/);
  assert.match(reason({fromDate: '45-12-2026'}), /From date "45-12-2026" is not a date/);
  assert.match(reason({toDate: '2026-12-01'}), /To date is before From date/);
  assert.match(reason({dutyType: 'VTC'}), /VTC centre/);
  assert.match(reason({visitLocation: ''}), /Place to visit/);
  assert.match(reason({purpose: ''}), /Purpose/);
  assert.equal(readOdLine(line({toDate: ''})).wanted.toDate, '2026-12-02');
});

test('the Employee ID is matched as CMPL = CMLL = leading zeros, by site when it is on two lines', () => {
  const people = [{id: REG, code: 'CMPL101', name: 'Ramesh Yadav', site_id: MAJRI}, {id: REG_SASTI, code: '0101', name: 'Ramesh Yadav', site_id: SASTI}];
  assert.match(placeOdEmployee(readOdLine(line()).wanted, people, sites).reason, /on 2 lines \(Majri OB, Sasti OB\): fill the Site column/);
  assert.equal(placeOdEmployee(readOdLine(line({site: 'majri ob'})).wanted, people, sites).person.id, REG);
  assert.equal(placeOdEmployee(readOdLine(line({site: 'SAS'})).wanted, people, sites).person.id, REG_SASTI);
  assert.match(placeOdEmployee(readOdLine(line({site: 'Jayant OB'})).wanted, people, sites).reason, /not one of your sites/);
  assert.match(placeOdEmployee(readOdLine(line({employeeId: '999'})).wanted, people, sites).reason, /not in Employee Master/);
  assert.match(placeOdEmployee(readOdLine(line({site: 'Majri OB', employeeName: 'Suresh Patil'})).wanted, people, sites).reason, /is Ramesh Yadav in Employee Master/);
});

test('OD import treats every Dhoptala Site Master and Excel alias as the same selected site', () => {
  const dhoptala = {id: MAJRI, code: 'WCL-DHOPTALA', name: 'Dhoptala OC (2nd)'};
  const people = [{id: REG, code: 'CMPL101', name: 'Ramesh Yadav', site_id: MAJRI}];
  for (const alias of ['DHOPTALA OB 2ND', 'Dhoptala OB', 'Dhoptala OC (2nd)', 'WCL-DHOPTALA']) {
    assert.equal(odSiteKey(alias), 'wcl-dhoptala');
    assert.equal(placeOdEmployee(readOdLine(line({site: alias})).wanted, people, [dhoptala]).person.id, REG);
  }
});

function setup({existing = [], submitFails = false, previewFails = false} = {}) {
  const saved = [], submitted = [];
  const pool = {query: async (sql, params) => {
    if (sql.includes("kind='employees'")) return {rows: [{id: JOINED, code: 'CMLL0500', name: 'Anil Joined', site_id: MAJRI}]};
    if (sql.includes('hr_employee_master_register')) return {rows: [
      {id: REG, name: 'Ramesh Yadav', site_id: MAJRI, data: {employeeId: 'CMPL101', status: 'ACTIVE'}},
      {id: '20000000-0000-4000-8000-000000000009', name: 'Left Man', site_id: MAJRI, data: {employeeId: 'CMLL300', status: 'LEFT'}},
    ]};
    if (sql.includes("SELECT 1 FROM hr_records WHERE kind='sites'")) return {rows: [{}], rowCount: 1};
    if (sql.includes("kind='sites'")) return {rows: params?.[0] ? sites.filter(site => params[0].includes(site.id)) : sites};
    if (sql.includes("kind='outDutyRequests'")) return {rows: existing.filter(row => params[0].includes(row.employee_id))};
    throw new Error('unexpected ' + sql);
  }};
  const service = {
    async requestPreview(profile, params) {
      if (previewFails) throw Object.assign(new Error('Employee not found'), {status: 404});
      const id = params.get('employeeId');
      return {employee: {name: id === REG ? 'Ramesh Yadav' : 'Anil Joined', companyId: 'c1', siteId: MAJRI, department: 'Operations', designation: 'Dumper Operator', reportingTo: 'S. Rao'},
        route: ['HOD (concerned)', 'Regional HR'], routeNote: ''};
    },
    async save(profile, kind, data) { assert.equal(kind, 'outDutyRequests'); saved.push(data); return {id: 'od-' + saved.length, version: 1, code: `OD${saved.length}/2026`, status: 'DRAFT'}; },
    async submit(profile, kind, id, version) { if (submitFails) throw new Error('Configure the HOD (concerned)'); submitted.push({kind, id, version}); },
  };
  return {pool, service, saved, submitted};
}
const profile = {actor: 'sitehr'};

test('check places Employee Master lines and joined employees by their own id and lists the rest', async () => {
  const {pool, service, saved} = setup({existing: [{code: 'OD7/2026', status: 'PENDING', employee_id: JOINED, from_date: '2026-12-03', to_date: '2026-12-04'}]});
  const result = await importOutDuty({pool, service, profile, scope: [MAJRI], body: {siteId: MAJRI, lines: [
    line({line: 2}),
    line({line: 3, employeeId: 'CMPL500'}),
    line({line: 4, employeeId: 'CMLL300'}),
    line({line: 5, toDate: '2026-12-01'}),
    line({line: 6, fromDate: '2026-12-03', toDate: '2026-12-03'}),
  ]}});
  assert.equal(saved.length, 0, 'check saves nothing');
  const [ok, clash, left, dates, twin] = result.lines;
  assert.deepEqual({...ok}, {line: 2, ok: true, employeeCode: 'CMPL101', employeeName: 'Ramesh Yadav', site: 'Majri OB', department: 'Operations', designation: 'Dumper Operator',
    dutyType: 'On duty', fromDate: '2026-12-02', toDate: '2026-12-03', visitLocation: 'Nagpur office', purpose: 'Medical test', authorityName: 'R. Kumar', reportingTo: 'S. Rao', route: 'HOD (concerned) → Regional HR'});
  assert.match(clash.reason, /Already has OD OD7\/2026 \(PENDING\)/);
  assert.match(left.reason, /not in Employee Master/);
  assert.match(dates.reason, /before From date/);
  assert.match(twin.reason, /Line 2 of the file already has an OD/);
});

test('apply saves each chosen line with the record id and submits it into the OD route, never approved', async () => {
  const {pool, service, saved, submitted} = setup();
  const result = await importOutDuty({pool, service, profile, scope: null, body: {apply: true, siteId: MAJRI, lines: [line(), line({line: 3, employeeId: '500', dutyType: 'VTC', vtcCentre: 'Nagpur VTC'}), line({line: 4, employeeId: 'x1'})]}});
  assert.equal(result.submitted, 2);
  assert.deepEqual(result.codes, ['OD1/2026', 'OD2/2026']);
  assert.deepEqual(result.held, [{line: 4, reason: 'Employee ID x1 is not a number'}]);
  assert.equal(saved[0].employeeId, REG);
  assert.equal(saved[1].employeeId, JOINED);
  assert.deepEqual(saved[0], {name: 'Ramesh Yadav', employeeId: REG, companyId: 'c1', designation: 'Dumper Operator', department: 'Operations', siteId: MAJRI, dutyType: 'On duty',
    outDutyDate: '2026-12-02', toDate: '2026-12-03', vtcCentre: '', purpose: 'Medical test', visitLocation: 'Nagpur office', authorityName: 'R. Kumar', authoritySignature: 'S. Rao', employeeSignature: '', signatureDate: ''});
  assert.equal(saved[1].dutyType, 'VTC training');
  assert.equal(saved[1].vtcCentre, 'Nagpur VTC');
  assert.ok(saved.every(data => !('status' in data)), 'the browser cannot set a status');
  assert.deepEqual(submitted.map(s => s.id), ['od-1', 'od-2']);
});

test('a submit the route refuses leaves a draft with the reason; a missing preview holds the line', async () => {
  const refused = setup({submitFails: true});
  const result = await importOutDuty({pool: refused.pool, service: refused.service, profile, scope: null, body: {apply: true, siteId: MAJRI, lines: [line()]}});
  assert.equal(result.submitted, 0);
  assert.deepEqual(result.drafts, [{line: 2, code: 'OD1/2026', reason: 'Configure the HOD (concerned)'}]);
  const hidden = setup({previewFails: true});
  const checked = await importOutDuty({pool: hidden.pool, service: hidden.service, profile, scope: null, body: {siteId: MAJRI, lines: [line()]}});
  assert.equal(checked.lines[0].reason, 'Employee not found');
  await assert.rejects(importOutDuty({pool: hidden.pool, service: hidden.service, profile, scope: null, body: {siteId: MAJRI, lines: []}}), /Import 1–500/);
});

test('bulk import is restricted to the selected site and refuses missing or inaccessible site scope', async () => {
  const {pool, service} = setup();
  const checked = await importOutDuty({pool, service, profile, scope: [MAJRI], body: {siteId: MAJRI, lines: [line({site: 'Sasti OB'})]}});
  assert.match(checked.lines[0].reason, /not one of your sites/);
  await assert.rejects(importOutDuty({pool, service, profile, scope: [MAJRI], body: {lines: [line()]}}), /Select Site \/ Office/);
  await assert.rejects(importOutDuty({pool, service, profile, scope: [MAJRI], body: {siteId: SASTI, lines: [line()]}}), error => error.status === 403);
});

test('duplicate Gauri site aliases resolve by employee posting, independently of site order', () => {
  const ob={id:MAJRI,code:'WCL-GAURI',name:'Gauri Pauni OB'};
  const oc={id:SASTI,code:'WCL-GAURI-PAUNI',name:'Gauri Pauni OC'};
  const person={id:REG,code:'CMLL19216',name:'Deepak Kumar Tiwari',site_id:MAJRI};
  for(const ordered of [[oc,ob],[ob,oc]])for(const alias of ['Gouri Pouni OB 2nd','Gouri Pauni OB 2nd','Gauri Pauni OB 2nd']) {
    assert.equal(placeOdEmployee({site:alias,employeeCode:'CMPL019216'},[person],ordered).person.id,REG);
  }
  const elsewhere={...person,id:REG_SASTI,site_id:SASTI};
  assert.equal(placeOdEmployee({site:'WCL-GAURI',employeeCode:person.code},[person,elsewhere],[oc,ob]).person.id,REG);
  assert.equal(placeOdEmployee({site:'Gauri Pauni OC',employeeCode:person.code},[person,elsewhere],[ob,oc]).person.id,REG_SASTI);
  assert.match(placeOdEmployee({site:oc.name,employeeCode:person.code},[person],[ob,oc]).reason,/not in Employee Master at Gauri Pauni OC/);
  assert.match(placeOdEmployee({site:'Gouri Pauni OB 2nd',employeeCode:person.code},[person,elsewhere],[ob,oc]).reason,/exact Site name or code/);
  assert.match(placeOdEmployee({site:'Gouri Pauni OB 2nd',employeeCode:person.code},[person],[oc]).reason,/not in Employee Master/);
  assert.match(placeOdEmployee({site:'WCL-GAURI',employeeCode:person.code},[person],[oc]).reason,/not in Employee Master/);
});
