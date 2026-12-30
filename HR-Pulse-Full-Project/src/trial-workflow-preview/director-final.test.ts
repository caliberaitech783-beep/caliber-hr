import {describe,expect,it} from 'vitest';
import {candidateProblem,directorDecided,type Candidate,type Trial} from './records';

/* Owner, 21 Nov 2026: a Director's decision is final; a rejected candidate cannot be sent through a fresh trial. */
const candidate={name:'Vishal',mobile:'1234567894',aadhaar:'123412341234',vehicles:['Dumper/Tipper'],otherVehicle:'',trialDate:'2026-11-21T10:00',
 docs:{dl:{seen:'Yes',remarks:''},medical:{seen:'Yes',remarks:''}}} as unknown as Candidate;
const trial=(stage:string,history:Trial['history'])=>({aadhaar:'123412341234',stage,result:'PASS',history} as unknown as Trial);
const at='2026-11-21T10:00:00Z';

describe('Director final decision',()=>{
 /* Owner, 30 Dec 2026: the Directors' rejection is no longer for ever. The form itself stays closed; a new trial is for the
    server to decide (3 months, then the Directors' OTP), so the screen's own check no longer stops it. */
 it('leaves a fresh trial of a candidate the Directors rejected to the server',()=>{
  const rejected=trial('rejected',[{role:'director',action:'Rejected',by:'Mohit',at,note:'x'}]);
  expect(directorDecided(rejected)).toBe(true);
  expect(candidateProblem(candidate,[rejected])).toBe('');
 });
 it('still allows a new trial after an earlier step rejected the candidate',()=>{
  const rejected=trial('rejected',[{role:'pm',action:'Rejected',by:'PM',at,note:'x'}]);
  expect(directorDecided(rejected)).toBe(false);
  expect(candidateProblem(candidate,[rejected])).not.toMatch(/Directors rejected/);
 });
});
