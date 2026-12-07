// The salary feed's mess (server/mess-rule.mjs) must be what the joining form's Food (Mess) Deduction shows (foodRule),
// and its starting master the website's (owner, 2 Dec 2026: the Mess Master in salary).
import {describe,expect,it} from 'vitest';
import {STARTING_MESS_MASTER,messFor,messSiteCandidates,messSiteName} from '../server/mess-rule.mjs';
import {DEFAULT_MESS_SITES,MESS_PLANS,fmtP,foodRule,messAmt,specialRates} from './salaryCalc';
import {salaryAutoFill,siteProjectChoices} from './SalaryFields';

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

describe('designation-specific mess deduction',()=>{
  const master={sites:[{site:'DUDHICHUA EAST OB',company:'CMLL',plans:false,rules:[
    {category:'NonCamp',duty:'Fixed',rate:500,per:'month',food:'Allowed',remark:''},
    {category:'NonCamp',duty:'Fixed',designation:'Drill Helper, Drill Operator',rate:113,per:'day',food:'Allowed',remark:''},
  ]}],plans:STARTING_MESS_MASTER.plans} as any;
  it('uses ₹113/day for Drill Helper and Drill Operator, and ₹500/month for other designations',()=>{
    const office=(designation:string)=>({'Salary Type':'NON','Site / Project':'Dudhichua OB East','Accommodation Category':'NonCamp','Designation *':designation});
    expect(messFor(office('DRILL HELPER'),master)).toMatchObject({messUnit:'day',messAmount:113});
    expect(messFor(office('Drill Operator'),master)).toMatchObject({messUnit:'day',messAmount:113});
    expect(messFor(office('Electrician'),master)).toMatchObject({messUnit:'month',messAmount:500});
    expect(foodRule('Dudhichua OB East','NON','NonCamp','','',master.sites,'Drill Helper')).toMatchObject({t:'day',r:113});
    expect(messAmt(foodRule('Dudhichua OB East','NON','NonCamp','','',master.sites,'Drill Operator'),27)).toBe(3051);
  });
});

// Owner, 6 Dec 2026: the Mess Master holds Dudhichua as "DUDHICHUA OB" (Camp / Non-Camp rules), while the joining form and
// Employee Master name it "Dhudhichua OB East" / "Dudhichua OB West": FOOD (MESS) was ₹0 because no site matched.
describe('a Mess Master site under another name of the same mine',()=>{
 const rule=(category:string,duty:string,rate:number,per:string)=>({category,duty,rate,per,food:'Allowed',remark:''});
 const DUDHICHUA={site:'DUDHICHUA OB',company:'CMLL',plans:false,rules:[rule('Camp','HPC',150,'day'),rule('NonCamp','Fixed',500,'month'),
  rule('Camp','Fixed',500,'month'),rule('NonCamp','HPC',500,'month'),rule('NonCamp','Fixed',113,'day')]};
 const onlyNew={sites:[...STARTING_MESS_MASTER.sites.filter(s=>!/dhudhichua/i.test(s.site)),DUDHICHUA],plans:STARTING_MESS_MASTER.plans};
 const both={sites:[...STARTING_MESS_MASTER.sites,DUDHICHUA],plans:STARTING_MESS_MASTER.plans};
 it('the joining form and Employee Master names find DUDHICHUA OB',()=>{
  for(const name of ['Dhudhichua OB East','Dhudhichua OB West','Dudhichua OB East','Dudichua OB West',messSiteName('Dudhichua East OC')])
   expect(messFor({'Salary Type':'HPC','Site / Project':name,'Accommodation Category':'Camp'},onlyNew),name).toMatchObject({messUnit:'day',messAmount:150});
  expect(messFor({'Salary Type':'NON','Site / Project':'Dhudhichua OB East','Accommodation Category':'NonCamp'},onlyNew)).toMatchObject({messUnit:'month',messAmount:500});
  expect(messFor({'Salary Type':'SITE_STAFF','Site / Project':'Dhudhichua OB West','Accommodation Category':'Camp'},onlyNew)).toMatchObject({messUnit:'month',messAmount:500});
  expect(messFor({'Salary Type':'NON','Site / Project':'Dhudhichua OB East','Special Approval (food)':'SP2'},onlyNew)).toMatchObject({messUnit:'day',messAmount:113});
 });
 it('with the old mess-plan sites still on the master: a saved plan keeps its plan, no plan takes DUDHICHUA OB',()=>{
  expect(messFor({'Salary Type':'HPC','Site / Project':'Dhudhichua OB East','Mess Plan':'D113','Accommodation Category':'Camp'},both)).toMatchObject({messUnit:'day',messAmount:113});
  expect(messFor({'Salary Type':'HPC','Site / Project':'Dhudhichua OB East','Accommodation Category':'Camp'},both)).toMatchObject({messUnit:'day',messAmount:150});
 });
 // Owner, 6 Dec 2026: "rename DUDHICHUA OB to DUDHICHUA OB WEST in mess master", beside the saved DUDHICHUA EAST OB.
 it('after the rename: West finds DUDHICHUA OB WEST in any capitals, East finds DUDHICHUA EAST OB',()=>{
  const west={...DUDHICHUA,site:'DUDHICHUA OB WEST'},east={...DUDHICHUA,site:'DUDHICHUA EAST OB',rules:[rule('Camp','HPC',205,'day')]};
  const renamed={sites:[...STARTING_MESS_MASTER.sites.filter(s=>!/dhudhichua/i.test(s.site)),west,east],plans:STARTING_MESS_MASTER.plans};
  for(const name of ['Dudhichua OB West','DUDHICHUA OB WEST','Dhudhichua OB West',messSiteName('Dudhichua OB West')])
   expect(messFor({'Salary Type':'HPC','Site / Project':name,'Accommodation Category':'Camp'},renamed),name).toMatchObject({messUnit:'day',messAmount:150,messRule:'DUDHICHUA OB WEST · Camp · HPC'});
  for(const name of ['Dudhichua OB East','Dhudhichua OB East'])
   expect(messFor({'Salary Type':'HPC','Site / Project':name,'Accommodation Category':'Camp'},renamed),name).toMatchObject({messAmount:205});
  expect(siteProjectChoices(renamed.sites.map(s=>s.site),{site:'Dudhichua OB West'})).toEqual(['DUDHICHUA OB WEST']);
 });
 it('never takes the other side, another mine, or a site that is nowhere on the master',()=>{
  expect(messSiteCandidates('Jayant OB East',['Jayant OB West','DUDHICHUA OB'])).toEqual([]);
  expect(messSiteCandidates('Jayant OB',['Jayant OB West','Jayant OB East'])).toEqual(['Jayant OB West','Jayant OB East']);
  expect(messSiteCandidates('Majri OC',['Majri OB','Sasti OB'])).toEqual(['Majri OB']);
  expect(messSiteCandidates('majri  ob',['Majri OB'])).toEqual(['Majri OB']);
  expect(messFor({'Salary Type':'HPC','Site / Project':'Somewhere','Accommodation Category':'Camp'},onlyNew)).toBeNull();
 });
 it('the joining form offers and fills DUDHICHUA OB, and its food preview agrees with the salary feed',()=>{
  const names=onlyNew.sites.map(s=>s.site);
  expect(siteProjectChoices(names,{site:'Dudhichua OB East'})).toEqual(['DUDHICHUA OB']);
  expect(siteProjectChoices(names,{permittedSites:['Dudhichua OB West']})).toEqual(['DUDHICHUA OB']);
  expect(salaryAutoFill({site:'Dudhichua OB West'},'','',names)['Site / Project']).toBe('DUDHICHUA OB');
  expect(siteProjectChoices(STARTING_MESS_MASTER.sites.map(s=>s.site),{site:'Dudhichua OB East'})).toEqual(['Dhudhichua OB East']);
  const sites=onlyNew.sites as any;
  expect(foodRule('Dhudhichua OB East','HPC','Camp','','',sites)?.r).toBe(150);
  expect(foodRule('DUDHICHUA OB','NON','NonCamp','','',sites)).toMatchObject({t:'month',r:500});
 });
});
