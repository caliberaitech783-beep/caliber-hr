import test from 'node:test';
import assert from 'node:assert/strict';
import {START_WEIGHTS, addMonths, ageOn, band, checkWeights, fitOf, jobsFromText, licenceClasses, nextStep, rankFor, region, stopsOf} from './talent-fit.mjs';

// Talent Pool › Fit Analyzer (owner, 15 Dec 2026: "Build it as shown").
const TODAY = '2026-12-15';
const SITES = [{name: 'Majri OB', code: 'WCL-MAJRI'}, {name: 'Sasti OB', code: 'WCL-SASTI'}, {name: 'Jayant OB East', code: 'NCL-JAYANT'}];
const need = (extra = {}) => ({site: 'Majri OB', job: 'Dumper / Tipper', licence: 'HMV', minYears: 3, preferLocal: true, ...extra});
const person = (extra = {}) => ({
  key: 'pool:1', source: 'walkin', name: 'Ramesh', jobs: ['Dumper / Tipper'], post: 'Driver', years: 5,
  licence: {classes: ['HMV'], till: '2029-01-01', onRecord: true}, trial: null, service: null, dob: '1990-01-01',
  near: ['Majri OB'], home: '', docs: {aadhaar: true, pan: true, bank: true, licence: true, medical: true}, directorRejected: false, ...extra,
});

test('free text gives the jobs and licence classes', () => {
  assert.deepEqual(jobsFromText('TIPPER DRIVER'), ['Dumper / Tipper']);
  assert.deepEqual(jobsFromText('Excavator, Loader'), ['Excavator', 'Loader']);
  assert.deepEqual(jobsFromText('Store keeper'), []);
  assert.deepEqual(licenceClasses('MP66 2019 1234 – HMV, LMV'), ['HMV', 'LMV']);
  assert.deepEqual(licenceClasses('Transport'), ['HMV']);
  assert.deepEqual(licenceClasses('hemm'), ['HEMM']);
  assert.equal(region({code: 'NCL-JAYANT'}), 'NCL');
  assert.equal(region({code: 'HO'}), '');
  assert.equal(addMonths('2026-11-30', 3), '2027-02-28');
  assert.equal(ageOn('2008-12-16', TODAY), 17);
  assert.equal(ageOn('', TODAY), null);
});

test('a person with everything on the job is a strong fit of 100', () => {
  const fit = fitOf(person({trial: {result: 'PASS', jobs: ['Dumper / Tipper'], on: '2026-10-01', site: 'Majri OB'}, service: {site: 'Majri OB', left: '2025-01-01', reason: '', attendance: {pct: 95, days: 150}}}), need(), START_WEIGHTS, TODAY, SITES);
  assert.equal(fit.score, 100);
  assert.equal(band(fit.score).name, 'Strong fit');
  assert.deepEqual(fit.stops, []);
});

test('each check scores what HR Pulse holds and says what is missing', () => {
  const fit = fitOf(person({years: 1, jobs: ['LMV'], licence: {classes: ['LMV'], till: '', onRecord: true}, near: ['Jayant OB East'], docs: {aadhaar: true}}), need(), START_WEIGHTS, TODAY, SITES);
  assert.equal(fit.parts.licence, 0, 'an LMV licence does not drive a tipper');
  assert.equal(fit.parts.exp, 1 / 3 / 2, 'another driver job counts half');
  assert.equal(fit.parts.trial, .3);
  assert.equal(fit.parts.service, .5, 'no earlier service is neutral');
  assert.equal(fit.parts.local, .2, 'another region');
  assert.equal(fit.parts.docs, .2);
  assert.ok(fit.gaps.some(([, g]) => g === 'No HMV'));
  assert.ok(fit.gaps.some(([, g]) => g === 'Trial needed'));
  assert.equal(fitOf(person({near: ['Sasti OB']}), need(), START_WEIGHTS, TODAY, SITES).parts.local, .6, 'same region');
  assert.equal(fitOf(person({near: []}), need({preferLocal: false}), START_WEIGHTS, TODAY, SITES).parts.local, 1);
  assert.equal(fitOf(person({licence: {classes: ['HMV'], till: '2027-01-20', onRecord: true}}), need(), START_WEIGHTS, TODAY, SITES).parts.licence, .6, 'renew within 60 days');
  assert.equal(fitOf(person({licence: {classes: [], till: '', onRecord: false}}), need({job: 'Excavator', licence: 'Any licence'}), START_WEIGHTS, TODAY, SITES).parts.licence, .2);
});

test('trial and earlier service', () => {
  const trial = (result, jobs, on = '2026-11-01') => fitOf(person({trial: {result, jobs, on}}), need(), START_WEIGHTS, TODAY, SITES).parts.trial;
  assert.equal(trial('PASS', ['Dumper / Tipper']), 1);
  assert.equal(trial('PASS', ['Dumper / Tipper'], '2025-06-01'), .7);
  assert.equal(trial('PASS', ['Excavator']), .5);
  assert.equal(trial('FAIL', ['Dumper / Tipper']), 0);
  assert.equal(trial('FAIL', ['Excavator']), .3);
  assert.equal(trial('', ['Dumper / Tipper']), .3);
  const service = s => fitOf(person({source: 'ex', service: {site: 'Majri OB', left: '2025-06-01', reason: '', ...s}}), need(), START_WEIGHTS, TODAY, SITES);
  assert.equal(service({attendance: {pct: 82, days: 140}}).parts.service, .75);
  assert.equal(service({attendance: null}).parts.service, .5, 'too few locked days is neutral, never invented');
  const absconded = service({reason: 'Absconded'});
  assert.equal(absconded.parts.service, 0);
  assert.ok(absconded.gaps.some(([, g]) => g === 'Director needed (Absconded)'));
  assert.notEqual(absconded.score, null, 'a warning, not a stop');
});

test('hard stops give no score', () => {
  const stops = extra => fitOf(person(extra), need(), START_WEIGHTS, TODAY, SITES);
  assert.equal(stops({directorRejected: true}).score, null);
  assert.match(stops({dob: '2009-01-01'}).stops[0], /Under 18/);
  assert.match(stops({service: {left: '2026-11-01'}}).stops[0], /can rejoin from 01-02-2027/);
  assert.equal(stops({service: {left: '2026-09-15'}}).score !== null, true, 'three months after the exit is allowed');
  assert.match(stops({retrialFrom: '2027-01-01'}).stops[0], /Re-trial allowed only from/);
  assert.match(stops({licence: {classes: ['HMV'], till: '2026-12-01', onRecord: true}}).stops[0], /Licence expired/);
  assert.deepEqual(stopsOf(person({licence: {classes: [], till: '2026-01-01'}}), need({licence: 'Not needed'}), TODAY), []);
});

test('weights move the score; the ranking puts not suitable and stopped people last', () => {
  const a = person({key: 'a', name: 'A', docs: {}}), b = person({key: 'b', name: 'B', years: 1}), c = person({key: 'c', name: 'C', directorRejected: true}), d = person({key: 'd', name: 'D'});
  const only = key => ({...Object.fromEntries(Object.keys(START_WEIGHTS).map(k => [k, 0])), [key]: 10});
  assert.equal(fitOf(a, need(), only('docs'), TODAY, SITES).score, 0);
  assert.equal(fitOf(a, need(), only('exp'), TODAY, SITES).score, 100);
  const order = rankFor([a, b, c, d], need(), START_WEIGHTS, TODAY, SITES, new Set(['d'])).map(r => r.person.key);
  assert.deepEqual(order, ['a', 'b', 'd', 'c']);
  assert.deepEqual(checkWeights({licence: 25, exp: 25, trial: 15, service: 15, local: 10, docs: 10}), START_WEIGHTS);
  assert.throws(() => checkWeights({...START_WEIGHTS, docs: 51}), /Documents ready/);
  assert.throws(() => checkWeights({...START_WEIGHTS, docs: 2.5}), /whole number/);
  assert.throws(() => checkWeights(Object.fromEntries(Object.keys(START_WEIGHTS).map(k => [k, 0]))), /At least one/);
});

test('the next step opens the form HR Pulse already has', () => {
  const pass = {result: 'PASS', jobs: ['Dumper / Tipper'], on: '2026-12-01'};
  assert.equal(nextStep(person({source: 'trial', trial: {...pass, cleared: true}}), need()), 'Fill joining form');
  assert.equal(nextStep(person({source: 'trial', trial: {...pass, cleared: false}}), need()), 'Shortlist');
  assert.equal(nextStep(person({source: 'ex'}), need()), 'Start rejoining');
  assert.equal(nextStep(person({source: 'walkin'}), need()), 'Send to Trial Form');
});
