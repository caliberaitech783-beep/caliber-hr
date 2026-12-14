import {test} from 'node:test';
import assert from 'node:assert/strict';
import {resolveLegacyJoiningCompany} from './joining-company.mjs';
test('legacy WCL form uses the active Sasti JV mapping rather than the CMLL default',async()=>{
 const input={companyId:'cmll',siteId:'sasti'};
 await resolveLegacyJoiningCompany({async query(sql,args){assert.deepEqual(args,['sasti','cmll']);assert.match(sql,/s.code='WCL-SASTI'/);assert.match(sql,/old.code='CMLL'/);return {rows:[{company_id:'jv'}]};}},input,{'Joining Category *':'WCL'});
 assert.equal(input.companyId,'jv');
});
test('explicit company categories and unrelated sites/companies retain validation',async()=>{
 const noQuery={query(){throw Error('Unexpected query');}};
 for(const category of ['CMPL SCR JOINT VENTURE','CORPORATE','HO',undefined]){const input={companyId:'other',siteId:'sasti'};await resolveLegacyJoiningCompany(noQuery,input,{'Joining Category *':category});assert.equal(input.companyId,'other');}
 const input={companyId:'other',siteId:'other-site'};await resolveLegacyJoiningCompany({query:async()=>({rows:[]})},input,{'Joining Category *':'WCL'});assert.equal(input.companyId,'other');
});
