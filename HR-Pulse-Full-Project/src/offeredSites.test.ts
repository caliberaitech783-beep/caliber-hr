import {describe,expect,it} from 'vitest';
import {offeredSiteLabel,siteIdChoices,siteNameChoices} from './offeredSites';

// The Site / Office list of the Leave page as the owner sent it (15 Dec 2026), with the codes of the Site Master.
const siteMaster=[
 ['1','CHADDA TRADING CO.','CHADDA'],['2','Chandrapur Head Office','CMLL-HO'],['3','CMPL SCR JV','CMPL-SCR'],['4','Corporate','CORP'],
 ['5','Dhoptala OB 2nd','WCL-DHOPTALA'],['6','Dudhichua OB East','NCL-DUDE'],['7','Dudhichua OB West','NCL-DUDW'],
 ['8','Gauri Pauni OB 2nd','WCL-GAURI-PAUNI'],['9','Gauri Pauni OB 2nd','WCL-GAURI'],['10','Lalpeth OB','WCL-LALPETH'],
 ['11','Jayant OB','NCL-JAYANT'],['12','KSR FREIGHT CARRIERS','KSR'],['13','Majri OC','WCL-MAJRI'],['14','Nagpur Corporate Office','CMLL-CO'],
 ['15','Sasti OC','WCL-SASTI'],['16','WCL-HQ-NGP','WCL-HQ-NGP'],['17','WCL-SITE-NGP','WCL-SITE-NGP'],
].map(([id,name,code])=>({id,name,code}));

describe('site dropdowns offer the nine payroll sites and Lalpeth OB',()=>{
 it('lists them once each, in the owner’s order, under their names',()=>{
  expect(siteIdChoices(siteMaster).map(choice=>choice.label)).toEqual(['Dhoptala OB 2nd','Dudhichua OB East','Dudhichua OB West','Gauri Pauni OB 2nd','Jayant OB','Lalpeth OB','Majri OB','Sasti OB','Chandrapur HO','Nagpur Corporate Office']);
 });
 it('sends the same value as before and takes WCL-GAURI for Gauri Pauni',()=>{
  const choices=siteIdChoices(siteMaster);
  expect(choices.find(choice=>choice.label==='Majri OB')?.value).toBe('13');
  expect(choices.find(choice=>choice.label==='Gauri Pauni OB 2nd')?.value).toBe('9');
 });
 it('keeps a site already chosen that is not offered',()=>{
  expect(siteIdChoices(siteMaster,'12').at(-1)).toEqual({value:'12',label:'KSR FREIGHT CARRIERS'});
  expect(siteIdChoices(siteMaster,'gone')).toHaveLength(10);
 });
 it('reads lists of site names, keeping the name as the value',()=>{
  expect(siteNameChoices(['Corporate','Majri OC','Sasti OC','Dudhichua OC'],'')).toEqual([{value:'Dudhichua OC',label:'Dudhichua OB West'},{value:'Majri OC',label:'Majri OB'},{value:'Sasti OC',label:'Sasti OB'}]);
  expect(siteNameChoices(['Majri OC','Corporate'],'Corporate').map(choice=>choice.value)).toEqual(['Majri OC','Corporate']);
 });
 it('leaves a login with none of these sites its own list',()=>{
  expect(siteNameChoices(['KSR FREIGHT CARRIERS','Corporate']).map(choice=>choice.label)).toEqual(['KSR FREIGHT CARRIERS','Corporate']);
 });
 it('does not take Corporate for the Nagpur Corporate Office',()=>{
  expect(offeredSiteLabel('Corporate','CORP')).toBeNull();
  expect(offeredSiteLabel('Corporate Office')).toBe('Nagpur Corporate Office');
 });
});
