import {describe,expect,it} from 'vitest';
import {departmentStructure,departmentStructureFor,obCoalDepartmentMaster,obCoalSameDepartment,OB_COAL_GENERAL_SUBDEPARTMENT} from './joiningDepartments';

/* Owner, 4 Dec 2026 ("DEPARTMENT MASTER.xlsx"): new departments and designations for OB / COAL only; nothing old changes. */
const same=(value:string)=>value.toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const find=(structure:typeof departmentStructure,name:string)=>structure[Object.keys(structure).find(key=>same(key)===same(obCoalSameDepartment[name]||name))||''];

describe('OB / COAL department master',()=>{
 const obCoal=departmentStructureFor('OB / COAL');

 it('adds Commercial only for Nagpur Corporate Office and Chandrapur Head Office',()=>{
  const corporate=departmentStructureFor('Corporate / HO');
  expect(corporate).not.toBe(departmentStructure);
  expect(corporate.Commercial).toEqual({subdepartments:['General'],designations:['Executive']});
  expect(obCoal.Commercial).toBeUndefined();
  expect(departmentStructureFor()).toBe(departmentStructure);
  expect(Object.keys(departmentStructure)).toHaveLength(24);
  expect(departmentStructure.MANWAY).toBeUndefined();
  expect(departmentStructure.Store.designations).toEqual(['Manager','Officer','Storekeeper','Inventory Executive','HELPER']);
 });

 it('keeps every old department, sub-department and designation in OB / COAL, in the same order',()=>{
  for(const [name,old] of Object.entries(departmentStructure)){
   expect(obCoal[name].subdepartments).toEqual(old.subdepartments);
   expect(obCoal[name].designations.slice(0,old.designations.length)).toEqual(old.designations);
  }
  expect(Object.keys(obCoal).slice(0,Object.keys(departmentStructure).length)).toEqual(Object.keys(departmentStructure));
 });

 it('offers every department and designation of the Excel in OB / COAL',()=>{
  expect(Object.keys(obCoalDepartmentMaster)).toHaveLength(16);
  for(const [name,designations] of Object.entries(obCoalDepartmentMaster)){
   const entry=find(obCoal,name);
   expect(entry,name).toBeTruthy();
   for(const designation of designations)expect(entry.designations.some(value=>same(value)===same(designation)),`${name} › ${designation}`).toBe(true);
  }
 });

 it('adds the OB / COAL-only departments with the one sub-department General',()=>{
  const added=Object.keys(obCoal).filter(name=>!departmentStructure[name]);
  expect(added).toEqual(['Drill Department','MANWAY','MIS','PROJECT HEAD']);
  for(const name of added)expect(obCoal[name].subdepartments).toEqual([OB_COAL_GENERAL_SUBDEPARTMENT]);
  expect(obCoal.MANWAY.designations).toEqual(['TIME KEEPER','MANWAY INCHARGE','MANWAY SUPERVISOR','EXECUTIVE']);
  expect(obCoal['Drill Department']).toEqual({
   subdepartments:[OB_COAL_GENERAL_SUBDEPARTMENT],
   designations:['Drill Helper','Drill Mechanic','Drill Supervisor'],
  });
 });

 it('never lists a department twice: ADMIN, HR and ELECTRICIAN are Administration, Human Resources and Electrical',()=>{
  expect(new Set(Object.keys(obCoal).map(same)).size).toBe(Object.keys(obCoal).length);
  for(const name of ['ADMIN','HR','ELECTRICIAN','Admin','Hr','Electrician'])expect(obCoal[name]).toBeUndefined();
  expect(obCoal.Administration.designations).toEqual(['Manager','Officer','Executive','Office Assistant','CAMP SUPERVISOR','MESS INCHARGE','MESS SUPERVISOR','CAMP HELPER','LAUNDRYMAN','OFFICE EXECUTIVE']);
  expect(obCoal['Human Resources'].designations).toEqual(['Manager','Executive','Officer','Recruiter','ASST. EXECUTIVE','DATA ENTRY OPERATOR','SR. EXECUTIVE','SR. MANAGER','ASST MANAGER']);
  expect(obCoal.Electrical.designations).toEqual(['Manager','Engineer','Electrician','Supervisor','AUTO ELECTRICIAN','ASST. ELECTRICIAN','AC ELECTRICIAN','SENIOR HELPER','ELECTRICIAN HELPER']);
  expect(obCoal.Electrical.subdepartments).toEqual(departmentStructure.Electrical.subdepartments);
 });

 it('adds to a department that exists only what it did not have, and lists nothing twice',()=>{
  expect(obCoal.Accounts.designations).toEqual(['CA','Manager','Accountant','Executive']);
  expect(obCoal.Driver.designations).toEqual(['Volvo Driver','Eicher Driver','LMV Driver','Tipper Driver','Service Van Driver','Bus Driver','Water tanker driver','DIESEL TANKER DRIVER','SHIFT VAN DRIVER']);
  expect(obCoal.Operator.designations).toEqual(['Loader Operator','Dumper Operator','Grader Operator','Drill Operator','Excavator Operator','DOZER OPERATOR','HYDRA OPERATOR']);
  for(const [name,entry] of Object.entries(obCoal))expect(new Set(entry.designations.map(same)).size,name).toBe(entry.designations.length);
  expect(obCoal['MAINTENANCE TIPPER'].designations.filter(value=>same(value)==='asst tyre fitter')).toHaveLength(1);
 });
});

for(const group of ['Corporate / HO','OB / COAL'] as const)it(`offers HELPER once for all sub-departments of the six requested departments in ${group}`,()=>{
 const structure=departmentStructureFor(group);
 for(const department of ['Maintenance','HSD','Mechanical','Store','MAINTENANCE HEMM','MAINTENANCE TIPPER']){
  const entry=structure[department];
  expect(entry.subdepartments.length,department).toBeGreaterThan(0);
  expect(entry.designations.filter(value=>same(value)==='helper'),department).toEqual(['HELPER']);
 }
});
