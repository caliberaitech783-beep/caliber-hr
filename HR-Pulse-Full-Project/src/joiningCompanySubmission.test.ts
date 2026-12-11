import {expect,it} from 'vitest';
import {resolveJoiningFormRecords} from './EmployeeLocation';
const lookups=[
 {id:'cmll',kind:'companies',code:'CMLL',name:'CMLL'},
 {id:'jv',kind:'companies',code:'CMLL-SCR-JV',name:'CMLL SCR JV'},
 {id:'sasti',kind:'sites',code:'WCL-SASTI',name:'Sasti OC'},
];
it('regular OB joining submits the selected JV company even when the joining category is WCL',()=>{
 const records=resolveJoiningFormRecords({'Employee Code':'TEST-1','Full Name *':'Test Employee','Joining Category *':'WCL','Site *':'Sasti OB','Department *':'Production','Designation *':'BLASTING HELPER'},lookups,'Caliber Mining And Logistics Ltd SCR JV');
 expect(records[0]).toMatchObject({companyId:'jv',siteId:'sasti',name:'Test Employee'});
 expect((records[0].__officeData as Record<string,unknown>)['Joining Category *']).toBe('WCL');
});
it('regular CMLL joining retains its selected company',()=>{
 expect(resolveJoiningFormRecords({'Full Name *':'Test'},lookups,'Caliber Mining And Logistics Ltd')[0].companyId).toBe('cmll');
});
it('a missing selected company master cannot silently fall back to CMLL',()=>{
 expect(()=>resolveJoiningFormRecords({},lookups.filter(row=>row.id!=='jv'),'Caliber Mining And Logistics Ltd SCR JV')).toThrow(/active Company master/);
});
