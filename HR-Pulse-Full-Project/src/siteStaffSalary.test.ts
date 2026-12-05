import {describe,expect,it} from 'vitest';
import {SALARY_TYPES,compute,foodRule,type CalcInput} from './salaryCalc';

/* SITE_STAFF (owner, 4 Dec 2026): Non-HPC in every rule, a public holiday never paid. */
const base:CalcInput={r:1409,sal:31000,md:31,pd:26,month:10,oi:0,ot:0,ph:2,od:0,site:'Majri OB',acc:'Camp',sp:'',plan:'',state:''};
describe('SITE_STAFF salary scheme',()=>{
 it('is offered on the joining form',()=>{expect(SALARY_TYPES.map(t=>t.value)).toContain('SITE_STAFF');});
 it('pays as Non-HPC without the PH ex-gratia',()=>{
  const non=compute('NON',base),site=compute('SITE_STAFF',base);
  for(const key of ['perday','earn','basic','oa','gross','pf','pt','mess','net'])expect(site[key]).toBe(non[key]);
  expect(non.exph).toBe(2000);
  expect([site.exph,site.ex,site.pay]).toEqual([0,0,site.net]);
 });
 it('takes the Non-HPC mess rule and special approvals',()=>{
  expect(foodRule('Sasti OB','SITE_STAFF','Camp','SP1','')).toEqual(foodRule('Sasti OB','NON','Camp','SP1',''));
 });
});
