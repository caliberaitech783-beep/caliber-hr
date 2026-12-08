import {expect,it} from 'vitest';
import {companyDisplayName} from './companyNames';
import {resolveCorporateReferences} from './EmployeeLocation';

it('resolves the legacy company master catalog used by employee joining',()=>{
 const companies=[
  {id:'caliber',kind:'companies',code:'CMLL',name:'CMLL'},
  {id:'jv',kind:'companies',code:'CMLL-SCR-JV',name:'CMLL SCR JV'},
  {id:'chadda',kind:'companies',code:'CTC',name:'CHADDA TRADING COMPANY'},
  {id:'ksr',kind:'companies',code:'KSR',name:'KSR FREIGHT CARRIERS'},
 ];
 for(const selected of ['Caliber Mining And Logistics Ltd SCR JV','CMPL SCR JOINT VENTURE','CMLL SCR JV','CMLL-SCR-JV'])expect(resolveCorporateReferences([{}],companies,selected)[0].companyId).toBe('jv');
 expect(resolveCorporateReferences([{}],companies,'Caliber Mining And Logistics Ltd')[0].companyId).toBe('caliber');
 expect(resolveCorporateReferences([{}],companies,'CHADDA TRADING COMPANY')[0].companyId).toBe('chadda');
 expect(companyDisplayName('CMLL SCR JV','CMLL-SCR-JV')).toBe('CMPL SCR JOINT VENTURE');
 expect(companyDisplayName('CTC','CTC')).toBe('CHADDA TRADING CO.');
 expect(()=>resolveCorporateReferences([{}],companies.filter(company=>company.id!=='jv'),'Caliber Mining And Logistics Ltd SCR JV')).toThrow(/active Company master/);
});
