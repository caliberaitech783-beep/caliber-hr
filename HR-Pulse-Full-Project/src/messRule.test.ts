// The salary feed's mess (server/mess-rule.mjs) must be what the joining form's Food (Mess) Deduction shows (foodRule),
// and its starting master the website's (owner, 2 Dec 2026: the Mess Master in salary).
import {describe,expect,it} from 'vitest';
import {STARTING_MESS_MASTER,messFor} from '../server/mess-rule.mjs';
import {DEFAULT_MESS_SITES,MESS_PLANS,fmtP,foodRule,messAmt,specialRates} from './salaryCalc';

describe('mess rule in salary',()=>{
 it('starts from the website master',()=>{
  expect(JSON.parse(JSON.stringify(STARTING_MESS_MASTER))).toEqual(JSON.parse(JSON.stringify({sites:DEFAULT_MESS_SITES,plans:MESS_PLANS})));
 });
 it('agrees with foodRule on every site, scheme, category, plan and special approval',()=>{
  let checked=0;
  for(const site of DEFAULT_MESS_SITES)for(const type of ['HPC','NON'])for(const acc of ['Camp','NonCamp'])
   for(const plan of site.plans?MESS_PLANS.map(p=>p.id):[''])
    for(const sp of type==='NON'&&!site.plans?['',...specialRates(site.site).map(p=>p.id)]:['']){
     const office={'Salary Type':type,'Site / Project':site.site,'Accommodation Category':acc,'Mess Plan':plan,'Special Approval (food)':sp};
     const form=foodRule(site.site,type,acc,sp,plan),sent=messFor(office,null);
     expect(sent,`${site.site} ${type} ${acc} ${plan} ${sp}`).not.toBeNull();
     expect([sent!.messUnit,sent!.messAmount]).toEqual([form!.t,form!.t==='none'?0:form!.r]);
     checked++;
    }
  expect(checked).toBeGreaterThan(30);
 });
 it('sends nothing when the record does not say',()=>{
  expect(messFor({'Salary Type':'HPC','Site / Project':'Majri OB'},null)).toBeNull();
  expect(messFor({'Salary Type':'HPC','Site / Project':'Jayant OB East'},null)).toBeNull();
  expect(messFor({'Salary Type':'STD','Site / Project':'Majri OB','Accommodation Category':'Camp'},null)).toBeNull();
  expect(messFor({'Salary Type':'HPC','Site / Project':'Somewhere','Accommodation Category':'Camp'},null)).toBeNull();
 });
});

// Owner, 4 Dec 2026: "my mess amount is 102.50 ... dont make it roundup to 103".
describe('mess deduction keeps its paise',()=>{
  it('₹102.50 a day stays ₹102.50, and × paid days is to the paisa',()=>{
    const rule={t:'day' as const,r:102.5,food:'Allowed',rem:'',label:''};
    expect(messAmt(rule,1)).toBe(102.5);
    expect(messAmt(rule,27)).toBe(2767.5);
    expect(fmtP(102.5)).toBe('₹102.50');
    expect(fmtP(2665)).toBe('₹2,665');
  });
});
