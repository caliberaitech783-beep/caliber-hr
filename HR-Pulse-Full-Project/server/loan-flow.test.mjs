// Approval Master › Loan (owner, 15 Dec 2026): Office HR → RHR → Director for every site.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createLoanFlows, flowReady, loanRoute, suggestedLoanFlow, validateLoanFlow} from './loan-flow.mjs';

const MAJRI = {id: '30000000-0000-4000-8000-000000000001', code: 'WCL-MAJRI', name: 'Majri OC'};
const JAYANT = {id: '30000000-0000-4000-8000-000000000002', code: 'NCL-JAYANT', name: 'Jayant OB'};
const HO = {id: '30000000-0000-4000-8000-000000000003', code: 'CMLL-HO', name: 'Chandrapur HO'};
function database({saved = [], rectification = []} = {}) {
  const statements = [];
  const db = {release() {}, query: async (sql, params) => {
    statements.push({sql, params});
    if (sql.includes("kind='sites'") && sql.includes('ORDER BY name')) return {rows: [HO, JAYANT, MAJRI]};
    if (sql.includes("kind='sites'") && sql.includes('id::text=$1')) return {rows: [MAJRI, JAYANT, HO].filter(s => s.id === params[0])};
    if (sql.includes("kind='sites'") && sql.includes('code=$1')) return {rows: [MAJRI, JAYANT, HO].filter(s => s.code === params[0])};
    if (sql.includes("kind='loanFlows'") && sql.includes('code=$1')) return {rows: saved.filter(r => r.code === params[0])};
    if (sql.includes("kind='loanFlows'")) return {rows: saved};
    if (sql.includes('hr_dat_otp_routes')) return {rows: rectification};
    return {rows: [], rowCount: 1};
  }};
  return {statements, pool: {connect: async () => db, query: db.query}};
}
const head = {actor: 'hrhead', permissions: {hrDesktopAccess: ['Approval Management']}};

test('usernames are checked, lower-cased and every step is needed', () => {
  assert.deepEqual(validateLoanFlow({officeHr: 'A.Shah, b_k', rhr: 'ViratSingh', directors: ['mohitchadda', 'MohitChadda']}),
    {officeHr: ['a.shah', 'b_k'], rhr: ['viratsingh'], directors: ['mohitchadda']});
  assert.throws(() => validateLoanFlow({officeHr: 'a', rhr: '', directors: 'd'}), /RHR/);
  assert.throws(() => validateLoanFlow({officeHr: 'a b!', rhr: 'r', directors: 'd'}), /not a Pulse username/);
});

test('a site never saved uses its region RHR, the three Directors and its Rectification OTP Office HR', () => {
  assert.deepEqual(suggestedLoanFlow('NCL-JAYANT', ['Ravi']), {officeHr: ['ravi'], rhr: ['vinodpinjarkar'], directors: ['mohitchadda', 'manishchadda', 'rahulchadda']});
  assert.deepEqual(suggestedLoanFlow('WCL-MAJRI').rhr, ['viratsingh']);
  assert.equal(flowReady(suggestedLoanFlow('WCL-MAJRI')), false);
  assert.equal(flowReady(suggestedLoanFlow('CMLL-HO', ['x'])), false);
  assert.equal(flowReady(suggestedLoanFlow('WCL-MAJRI', ['x'])), true);
});

test('the list shows every site, saved or suggested; the route of a site is the saved line first', async () => {
  const {pool} = database({saved: [{code: 'WCL-MAJRI', data: {officeHr: ['majrihr'], rhr: ['viratsingh'], directors: ['manishchadda']}}],
    rectification: [{site: JAYANT.id, office_hr: ['jayanthr']}]});
  const list = await createLoanFlows(pool).loanFlows(head);
  assert.equal(list.canWrite, true);
  assert.deepEqual(list.sites.map(s => [s.code, s.source, s.ready]), [['CMLL-HO', 'suggested', false], ['NCL-JAYANT', 'suggested', true], ['WCL-MAJRI', 'saved', true]]);
  assert.deepEqual((await loanRoute(pool, MAJRI.id)).route.directors, ['manishchadda']);
  assert.deepEqual((await loanRoute(pool, JAYANT.id)).route.officeHr, ['jayanthr']);
  assert.equal((await loanRoute(pool, 'nope')).site, null);
  await assert.rejects(createLoanFlows(pool).loanFlows({actor: 'x', permissions: {hrDesktopAccess: ['Payroll Management']}}), /Approval Master permission/);
});

test('only a head office login saves; the save is audited with the line before', async () => {
  const {pool, statements} = database();
  await assert.rejects(createLoanFlows(pool).saveLoanFlow({...head, permissions: {...head.permissions, site: 'Majri OC'}}, {code: 'WCL-MAJRI', officeHr: 'a', rhr: 'b', directors: 'c'}), /head office/);
  const done = await createLoanFlows(pool).saveLoanFlow(head, {code: 'WCL-MAJRI', officeHr: 'majrihr', rhr: 'viratsingh', directors: 'mohitchadda,rahulchadda'});
  assert.deepEqual(done.route.directors, ['mohitchadda', 'rahulchadda']);
  assert.ok(statements.some(s => /INSERT INTO hr_records/.test(s.sql) && s.params[0] === 'WCL-MAJRI'));
  assert.ok(statements.some(s => /CONFIGURE_LOAN_FLOW/.test(s.sql)));
  await assert.rejects(createLoanFlows(pool).saveLoanFlow(head, {code: 'NOPE', officeHr: 'a', rhr: 'b', directors: 'c'}), /No such site/);
});
