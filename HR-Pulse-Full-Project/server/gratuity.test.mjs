// Gratuity (owner, 23 Dec 2026): the rules of the claim and the nomination, and what Full & final settlement may hold.
import test from 'node:test';
import assert from 'node:assert/strict';
import {serviceOf, serviceText, gratuityOf, checkNominees, claimNo, eligibleFrom, GRATUITY_CEILING, STATUS_TEXT} from './gratuity-rules.mjs';
import {checkClaim, canDecide, firstStep, nextStep, settlementGratuity, gratuityNotice, askMarkup, hasLeft} from './gratuity.mjs';

test('service runs from the date of joining to the last working day, both counted', () => {
  assert.equal(serviceText(serviceOf('2012-08-06', '2026-11-15')), '14 y 3 m 10 d');
  assert.equal(serviceOf('2012-08-06', '2026-11-15').completedYears, 14);
  assert.equal(serviceText(serviceOf('2019-02-18', '2026-12-23')), '7 y 10 m 6 d');
  // A whole year is complete on the day before the anniversary.
  assert.deepEqual([serviceOf('2020-01-01', '2020-12-31').years, serviceOf('2020-01-01', '2020-12-30').years], [1, 0]);
  assert.equal(serviceOf('2026-12-23', '2020-01-01').completedYears, 0);
  assert.equal(serviceOf('', '2026-01-01').years, 0);
});

test('a part of a year above 6 months counts as one more year; exactly 6 months does not', () => {
  assert.equal(serviceOf('2020-01-01', '2026-06-30').completedYears, 6);
  assert.equal(serviceOf('2020-01-01', '2026-07-01').completedYears, 7);
  assert.equal(serviceOf('2019-02-18', '2026-12-23').completedYears, 8);
});

test('days HR leaves out shorten the service', () => {
  assert.equal(serviceText(serviceOf('2020-01-01', '2026-07-01', 1)), '6 y 6 m 0 d');
  assert.equal(serviceOf('2020-01-01', '2026-07-01', 1).completedYears, 6);
});

test('gratuity = Basic × 15 ÷ 26 × completed years, to the rupee, never above the ceiling', () => {
  const g = gratuityOf({joiningDate: '2012-08-06', lastDay: '2026-11-15', reason: 'Retirement / superannuation', basic: 36634});
  assert.deepEqual([g.years, g.position, g.worked, g.amount, g.capped], [14, 'ELIGIBLE', 295890, 295890, false]);
  assert.equal(gratuityOf({joiningDate: '2019-02-18', lastDay: '2026-12-23', basic: 35750}).amount, 165000);
  const top = gratuityOf({joiningDate: '1990-01-01', lastDay: '2026-12-23', basic: 500000});
  assert.deepEqual([top.capped, top.worked, top.amount], [true, GRATUITY_CEILING, GRATUITY_CEILING]);
});

test('less than 5 years is not eligible; 4 years and 240 days is "to check"; death needs no minimum', () => {
  const short = gratuityOf({joiningDate: '2025-04-14', lastDay: '2026-12-23', basic: 34866});
  assert.deepEqual([short.position, short.amount, short.eligibleFrom], ['NOT_YET', 0, '2030-04-14']);
  const check = gratuityOf({joiningDate: '2022-03-20', lastDay: '2026-12-23', basic: 37518});
  assert.deepEqual([check.position, check.service.extraDays, check.years, check.amount], ['CHECK', 279, 5, 108225]);
  assert.equal(gratuityOf({joiningDate: '2022-03-20', lastDay: '2026-11-01', basic: 37518}).position, 'NOT_YET');
  const death = gratuityOf({joiningDate: '2023-10-09', lastDay: '2026-12-02', reason: 'Death', basic: 34866});
  assert.deepEqual([death.position, death.years, death.amount], ['ELIGIBLE', 3, 60345]);
  assert.equal(eligibleFrom('2022-03-20'), '2027-03-20');
});

test('misconduct and absconded are forfeited: worked out, but ₹0 payable', () => {
  const g = gratuityOf({joiningDate: '2019-06-01', lastDay: '2026-11-20', reason: 'Termination for misconduct', basic: 35750});
  assert.deepEqual([g.forfeit, g.worked, g.amount, g.position], [true, 144375, 0, 'ELIGIBLE']);
  assert.equal(gratuityOf({joiningDate: '2019-06-01', lastDay: '2026-11-20', reason: 'Absconded', basic: 35750}).amount, 0);
  assert.equal(gratuityOf({joiningDate: '2019-06-01', lastDay: '2026-11-20', reason: 'Termination', basic: 35750}).amount, 144375);
});

test('Form F: the shares must add up to 100%', () => {
  const n = (name, share, extra = {}) => ({name, relation: 'Wife', dob: '', address: '', share, ...extra});
  assert.equal(checkNominees([n('Rekha Devi', 60), n('Aman Kumar', 40, {relation: 'Son'})]).nominees.length, 2);
  assert.match(checkNominees([n('Rekha Devi', 60), n('Aman Kumar', 30)]).error, /add up to 90%/);
  assert.match(checkNominees([]).error, /at least one/);
  assert.match(checkNominees([n('R', 100)]).error, /name/);
  assert.match(checkNominees([n('Rekha Devi', 100, {relation: 'Friend'})]).error, /relationship/);
  assert.match(checkNominees([n('Rekha Devi', 100, {dob: '31-12-1990'})]).error, /date of birth/);
  assert.match(checkNominees([n('Rekha Devi', 0)]).error, /share/);
  assert.match(checkNominees(Array.from({length: 7}, () => n('Rekha Devi', 10))).error, /At most 6/);
});

test('the claim number follows the financial year', () => {
  assert.equal(claimNo(7, '2026-12-23T10:00:00Z'), 'GRT/26-27/0007');
  assert.equal(claimNo(12, '2027-03-31'), 'GRT/26-27/0012');
  assert.equal(claimNo(1, '2027-04-01'), 'GRT/27-28/0001');
});

const person = (extra = {}) => ({name: 'Prakash Meshram', joiningDate: '2012-08-06', basic: 36634, ...extra});
const form = (extra = {}) => ({lastDay: '2026-11-15', reason: 'Resignation', breakDays: 0, basic: 36634, payee: 'The employee', ...extra});
test('the claim form: what is refused, and what the server works out', () => {
  const ok = checkClaim(form(), person(), '2026-12-23');
  assert.deepEqual([ok.worked.amount, ok.basicReason], [295890, '']);
  const refused = (f, p, pattern, opts) => assert.throws(() => checkClaim(f, p, '2026-12-23', opts), pattern);
  refused(form(), person({joiningDate: ''}), /date of joining/);
  refused(form({lastDay: '2012-01-01'}), person(), /before the date of joining/);
  refused(form({lastDay: '2027-03-01'}), person(), /days ahead/);
  refused(form({reason: 'Bored'}), person(), /reason for leaving/);
  refused(form({breakDays: -1}), person(), /Days not counted/);
  refused(form({basic: 0}), person(), /last drawn Basic/);
  // Another Basic than the one worked out needs a reason; so does a Basic when none could be worked out.
  refused(form({basic: 40000}), person(), /Write why another figure/);
  refused(form(), person({basic: 0}), /where the figure comes from/);
  assert.equal(checkClaim(form({basic: 40000, basicReason: 'Basic of the last payslip'}), person(), '2026-12-23').basicReason, 'Basic of the last payslip');
  refused(form({payee: 'Somebody'}), person(), /who is paid/);
  refused(form({reason: 'Death'}), person(), /nominee or the legal heir/);
  refused(form({payee: 'The nominee (Form F)'}), person(), /No nomination/);
  assert.equal(checkClaim(form({payee: 'The nominee (Form F)', reason: 'Death'}), person(), '2026-12-23', {nominated: true}).payee, 'The nominee (Form F)');
  refused(form({lastDay: '2026-12-20'}), person({joiningDate: '2025-04-14'}), /Not eligible/);
});

test('approval: Office HR → RHR → Director; nobody decides a claim they raised', () => {
  const route = {officeHr: ['officehr'], rhr: ['viratsingh'], directors: ['mohitchadda', 'manishchadda']};
  assert.deepEqual([firstStep(route, 'sitehr'), firstStep(route, 'OfficeHR')], ['OFFICE_HR', 'RHR']);
  assert.deepEqual(['OFFICE_HR', 'RHR', 'DIRECTOR'].map(nextStep), ['RHR', 'DIRECTOR', 'APPROVED']);
  const claim = {status: 'RHR', addedBy: 'officehr', approval: {route, raisedBy: 'officehr'}};
  assert.equal(canDecide(claim, 'ViratSingh'), true);
  assert.equal(canDecide(claim, 'mohitchadda'), false);
  assert.equal(canDecide({...claim, status: 'OFFICE_HR'}, 'officehr'), false);
  assert.equal(canDecide({...claim, status: 'APPROVED'}, 'viratsingh'), false);
});

test('Full & final settlement: gratuity only from an approved claim, never typed', () => {
  const claim = status => ({id: 'c', no: 'GRT/26-27/0001', status, statusText: STATUS_TEXT[status], amount: 295890});
  assert.equal(settlementGratuity(claim('APPROVED'), 0), 295890);
  assert.equal(settlementGratuity(claim('APPROVED'), 5), 295890);
  assert.equal(settlementGratuity(null, 0), 0);
  assert.equal(settlementGratuity(claim('RHR'), 0), 0);
  assert.throws(() => settlementGratuity(null, 1000), /only from an approved gratuity claim/);
  assert.throws(() => settlementGratuity(claim('PAID'), 1000), /already paid/);
  assert.throws(() => settlementGratuity(claim('DIRECTOR'), 1000), /waiting for director/);
});

test('the Telegram message names the claim; a forfeited one says ₹0 unless released', () => {
  const claim = {id: '00000000-0000-4000-8000-000000000001', no: 'GRT/26-27/0004', name: 'Anil Bawane', employeeId: 'CMLL7733', site: 'Jayant OB', reason: 'Termination for misconduct',
    lastDay: '2026-11-20', service: '7 y 5 m 20 d', years: 7, basic: 35750, worked: 144375, amount: 0, forfeited: true, toCheck: false, payee: 'The employee'};
  const text = gratuityNotice('DIRECTOR', claim, 'viratsingh');
  assert.match(text, /DIRECTOR APPROVAL/);
  assert.match(text, /GRT\/26-27\/0004 · Anil Bawane \(CMLL7733\) · Jayant OB/);
  assert.match(text, /payable ₹0 \(forfeited\)/);
  assert.match(text, /20-11-2026/);
  assert.match(gratuityNotice('APPROVED', {...claim, amount: 50000}, 'mohitchadda', 'Long service'), /Gratuity ₹50,000/);
  assert.equal(askMarkup(claim.id, 'DIRECTOR', 3).inline_keyboard[0][0].callback_data, `gr:a:${claim.id}:D:3`);
  assert.ok(askMarkup(claim.id, 'DIRECTOR', 3).inline_keyboard[0][0].callback_data.length <= 64);
});

test('who has left', () => {
  assert.deepEqual(['LEFT', 'left', 'Absconded', 'ACTIVE', '', 'AUTHORISED'].map(hasLeft), [true, true, true, false, false, false]);
});
