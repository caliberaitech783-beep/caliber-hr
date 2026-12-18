import test from 'node:test';
import assert from 'node:assert/strict';
import {payrollSites,payrollSiteName} from './payroll-sites.mjs';

// The Site Master as the live list showed it on 15 Dec 2026 (codes as HR Pulse keeps them).
const master=[
 ['1','WCL-DHOPTALA','Dhoptala OC'],['2','NCL-DUDE','Dudhichua OB East'],['3','NCL-DUDW','Dudhichua OB West'],['4','WCL-GAURI','Gauri Pauni OB'],
 ['5','WCL-GAURI-PAUNI','Gauri Pauni OC'],['6','NCL-JAYANT','Jayant OB'],['7','WCL-MAJRI','Majri OC'],['8','WCL-SASTI','Sasti OC'],['9','CMLL-HO','Chandrapur HO'],
 ['10','CMLL-CO','Nagpur CO'],['11','CMLL-CORP','Corporate'],['12','KSR','KSR FREIGHT CARRIERS'],['13','CMPL-SCR-JV','CMPL SCR JV'],['14','WCL-HQ-NGP','WCL-HQ-NGP'],['15','WCL-LALPETH','Hindustan Lalpeth OC'],
].map(([id,code,name])=>({id,code,name,status:'ACTIVE'}));
const db=rows=>({query:async(_sql,[codes,scope])=>({rows:rows.filter(row=>codes.includes(row.code)&&(!scope||scope.includes(row.id)))})});

test('Payroll offers the nine sites and Lalpeth OB, under the names the owner gave, in his order',async()=>{
 const list=await payrollSites(db(master),null);
 assert.deepEqual(list.map(site=>[site.id,site.name]),[['1','Dhoptala OB 2nd'],['2','Dudhichua OB East'],['3','Dudhichua OB West'],['4','Gauri Pauni OB 2nd'],
  ['6','Jayant OB'],['15','Lalpeth OB'],['7','Majri OB'],['8','Sasti OB'],['9','Chandrapur HO'],['10','Nagpur Corporate Office']]);
});

test('a login sees only its own sites of the ten',async()=>{
 assert.deepEqual((await payrollSites(db(master),['7','11'])).map(site=>site.name),['Majri OB']);
});

test('the second Gauri Pauni line is used only when the first is not in the Site Master',async()=>{
 assert.deepEqual((await payrollSites(db(master.filter(site=>site.code!=='WCL-GAURI')),null)).find(site=>site.name==='Gauri Pauni OB 2nd')?.id,'5');
});

test('LPC Salary names a site as the list does',()=>{
 assert.equal(payrollSiteName({code:'WCL-MAJRI',name:'Majri OC'}),'Majri OB');
 assert.equal(payrollSiteName({code:'CMLL-CO',name:'Nagpur CO'}),'Nagpur Corporate Office');
 assert.equal(payrollSiteName({code:'KSR',name:'KSR FREIGHT CARRIERS'}),'KSR FREIGHT CARRIERS');
});
