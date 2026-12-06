import {test} from 'node:test';
import assert from 'node:assert/strict';
import {cleanMessMaster, createMessMaster, keptReferences, loadMessMaster, planLabel} from './mess-master.mjs';

const HPC_CAMP = {category: 'Camp', duty: 'HPC', rate: 205, per: 'day', food: 'Allowed', remark: 'Only for HPC Rate (8 hrs duty)'};
const FIX_CAMP = {category: 'Camp', duty: 'Fixed', rate: null, per: 'day', food: 'Allowed', remark: 'Fixed Rate (12 hrs duty)'};
const special = rate => ({category: 'Camp', duty: 'Fixed', rate, per: 'day', food: 'Allowed', remark: 'Fixed Rate (12 hrs duty) – special approval'});
const PLANS = [{id: 'D113', t: 'day', r: 113}, {id: 'D150', t: 'day', r: 150}, {id: 'M500', t: 'month', r: 500}, {id: 'NO', t: 'none', r: 0}];
const master = () => structuredClone({
  sites: [{site: 'Jayant OB East', company: 'CMLL', plans: true, rules: [HPC_CAMP]},
    {site: 'Majri OB', company: 'CMLL', plans: false, rules: [HPC_CAMP, FIX_CAMP]},
    {site: 'Sasti OB', company: 'CMPL SCR JV', plans: false, rules: [HPC_CAMP, FIX_CAMP, special(100), special(70)]}],
  plans: PLANS});
const HEAD_OFFICE = {actor: 'hrhead', permissions: {application: 'HR', hrDesktopAccess: ['Master Configuration']}};
const SITE_LOGIN = {actor: 'majrihr', permissions: {application: 'HR', hrDesktopAccess: ['Master Configuration'], site: 'Majri OB'}};
const NO_MENU = {actor: 'clerk', permissions: {application: 'HR', hrDesktopAccess: ['Employee Master']}};

test('the master is checked and put in its saved form', () => {
  const clean = cleanMessMaster(master());
  assert.deepEqual(clean.sites[0].rules, [], 'a mess-plan site keeps no rules');
  assert.deepEqual(clean.plans.map(p => p.label), ['₹113 per day', '₹150 per day', '₹500 per month (fixed)', 'No mess – food not taken']);
  assert.equal(planLabel({t: 'day', r: 102.5}), '₹102.5 per day');
  const rateZero = master(); rateZero.sites[1].rules[0].rate = '0';
  assert.equal(cleanMessMaster(rateZero).sites[1].rules[0].rate, null, '0 is no deduction');
  assert.equal(cleanMessMaster({...master(), sites: [{site: '  Majri  OB ', company: 'CMLL', rules: [{...HPC_CAMP, rate: '102.50'}]}]}).sites[0].site, 'Majri OB');
  const bad = (change, pattern) => { const m = master(); change(m); assert.throws(() => cleanMessMaster(m), pattern); };
  bad(m => { m.sites[2].site = 'majri ob'; }, /majri ob is on the master twice/);
  bad(m => { m.sites[1].company = ' '; }, /Majri OB: enter the company/);
  bad(m => { m.sites[1].rules[0].rate = -5; }, /Majri OB, rule 1: the deduction must be/);
  bad(m => { m.sites[1].rules[0].rate = 205.555; }, /rule 1: the deduction must be/);
  bad(m => { m.sites[1].rules[0].category = 'Hostel'; }, /rule 1: choose the Camp \/ Non-Camp category/);
  bad(m => { m.plans = m.plans.filter(p => p.id !== 'NO'); }, /Keep the plan "No mess/);
  bad(m => { m.plans.push({id: 'D113', t: 'day', r: 90}); }, /D113 is on the list twice/);
  bad(m => { m.plans[0].r = ''; }, /Mess plan 1: enter the rate/);
  assert.throws(() => cleanMessMaster({sites: []}), /Send the sites and the mess plans/);
});

test('a save keeps what joining forms store: plan codes, and the number of special approval rates', () => {
  const before = cleanMessMaster(master());
  assert.doesNotThrow(() => keptReferences(null, before), 'nothing saved yet: nothing to keep');
  const rated = master(); rated.sites[2].rules[2].rate = 110; rated.plans[0].r = 120;
  assert.doesNotThrow(() => keptReferences(before, cleanMessMaster(rated)), 'a rate may change');
  const added = master(); added.plans.splice(3, 0, {id: 'P1', t: 'day', r: 90}); added.sites.push({site: 'Gauri Pauni OB', company: 'CMLL', rules: [HPC_CAMP]});
  assert.doesNotThrow(() => keptReferences(before, cleanMessMaster(added)), 'plans and sites may be added');
  const dropPlan = master(); dropPlan.plans = dropPlan.plans.filter(p => p.id !== 'D150');
  assert.throws(() => keptReferences(before, cleanMessMaster(dropPlan)), /₹150 per day is saved on joining forms and cannot be removed/);
  const dropSpecial = master(); dropSpecial.sites[2].rules.pop();
  assert.throws(() => keptReferences(before, cleanMessMaster(dropSpecial)), /Sasti OB: the special approval rates .* Keep 2 Fixed-rate rules with a rate/);
  const blankSpecial = master(); blankSpecial.sites[2].rules[3].rate = null;
  assert.throws(() => keptReferences(before, cleanMessMaster(blankSpecial)), /Sasti OB/);
});

function fake(saved = null) {
  const state = {row: saved, audit: [], committed: 0, rolledBack: 0};
  const query = async (sql, p = []) => {
    if (/^(BEGIN|COMMIT|ROLLBACK)$/.test(sql)) { if (sql === 'COMMIT') state.committed++; if (sql === 'ROLLBACK') state.rolledBack++; return {rows: []}; }
    if (/SELECT .* FROM hr_mess_master WHERE id=1/s.test(sql)) return {rows: state.row ? [state.row] : []};
    if (/INSERT INTO hr_mess_master/.test(sql)) {
      state.row = {sites: JSON.parse(p[0]), plans: JSON.parse(p[1]), version: (state.row?.version || 0) + 1, updated_by: p[2], updated_at: '2026-12-01T12:00:00Z'};
      return {rows: [state.row]};
    }
    if (/INSERT INTO hr_audit/.test(sql)) { state.audit.push({actor: p[0], detail: JSON.parse(p[1]), sql}); return {rows: []}; }
    throw new Error('Unexpected query: ' + sql);
  };
  return {state, pool: {query, connect: async () => ({query, release() {}})}};
}

test('nothing saved: the website keeps its starting master; a missing table is the same', async () => {
  const {pool} = fake();
  assert.equal(await loadMessMaster(pool), null);
  assert.equal(await loadMessMaster({query: async () => { throw Object.assign(new Error('no table'), {code: '42P01'}); }}), null);
  const service = createMessMaster(pool);
  assert.deepEqual(await service.messMaster(HEAD_OFFICE), {master: null, version: 0, updatedBy: '', updatedAt: '', canWrite: true});
  assert.equal((await service.messMaster(SITE_LOGIN)).canWrite, false, 'a site login reads only');
  await assert.rejects(service.messMaster(NO_MENU), {status: 403});
});

test('a head office login saves at once with an audit line; others cannot; a stale version is refused', async () => {
  const {pool, state} = fake();
  const service = createMessMaster(pool);
  const change = master(); change.sites[1].rules[0].rate = 215;
  await assert.rejects(service.saveMessMaster(SITE_LOGIN, {...change, version: 0}), {status: 403});
  await assert.rejects(service.saveMessMaster(NO_MENU, {...change, version: 0}), {status: 403});
  assert.equal(state.row, null);

  const saved = await service.saveMessMaster(HEAD_OFFICE, {...change, version: 0});
  assert.equal(saved.version, 1);
  assert.equal(saved.updatedBy, 'hrhead');
  assert.equal(saved.master.sites[1].rules[0].rate, 215);
  assert.deepEqual(await loadMessMaster(pool), saved.master, 'every login gets it with the configuration');
  assert.equal(state.audit.length, 1);
  assert.match(state.audit[0].sql, /'SET_MESS_MASTER'/);
  assert.equal(state.audit[0].detail.before, null);
  assert.equal(state.audit[0].detail.after.sites[1].rules[0].rate, 215);

  await assert.rejects(service.saveMessMaster(HEAD_OFFICE, {...change, version: 0}), {status: 409}, 'somebody saved since');
  const again = master(); again.sites[1].rules[0].rate = 220;
  const second = await service.saveMessMaster(HEAD_OFFICE, {...again, version: 1});
  assert.equal(second.version, 2);
  assert.equal(state.audit[1].detail.before.sites[1].rules[0].rate, 215, 'the audit keeps the master before');

  const dropped = master(); dropped.plans = dropped.plans.filter(p => p.id !== 'M500');
  await assert.rejects(service.saveMessMaster(HEAD_OFFICE, {...dropped, version: 2}), /cannot be removed/);
  assert.equal(state.row.version, 2, 'a refused save changes nothing');
  assert.equal(state.audit.length, 2);
});
