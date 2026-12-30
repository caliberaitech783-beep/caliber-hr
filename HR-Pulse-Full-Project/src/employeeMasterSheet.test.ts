import {expect,it} from 'vitest';
import {employeeMasterLayout,employeeMasterSheet} from './employeeMasterSheet';
import {readEmployeeMasterUpdateSheets,UPDATE_FIELDS} from '../server/employee-master-update-sheet.mjs';

/* Employee Master's one Excel layout (owner, 23 Dec 2026: every column of Employee Master, in its order). */
const identity=[{key:'employeeId',label:'Employee ID'},{key:'name',label:'Name'},{key:'site',label:'Site / Office'}];
const tabs=[
  {name:'Joining & Personal Details',columns:[{key:'employeeId',label:'Employee ID'},{key:'contact',label:'Contact'},{key:'status',label:'Status'},{key:'source:AADHAARNO',label:'Aadhaar No.'}]},
  {name:'Job & Posting Details',columns:[{key:'region',label:'Region'},{key:'department',label:'Department'},{key:'source:SUBDEPARTMENT',label:'Sub-department *'}]},
  {name:'Educational Details',columns:[{key:'source:QUALIFICATION',label:'Qualification'}]},
  {name:'Family Details',columns:[{key:'source:FAMILYMEMBERNAME',label:'Family Member Name'},{key:'source:CONTACTNO',label:'Contact No.'}]},
  {name:'Previous Work Experience',columns:[{key:'source:EMPLOYERNAME',label:'Employer Name'},{key:'contact',label:'Contact'}]},
  {name:'Empty tab',columns:[]},
];

it('lays the columns out tab by tab, each once, and marks what an upload does not change',()=>{
  const {columns,headings,bands}=employeeMasterLayout(identity,tabs);
  expect(columns.map(column=>column.key)).toEqual(['employeeId','name','site','contact','status','source:AADHAARNO','region','department','source:SUBDEPARTMENT','source:QUALIFICATION','source:FAMILYMEMBERNAME','source:CONTACTNO','source:EMPLOYERNAME']);
  expect(headings).toEqual(['Employee ID','Name','Site / Office','Contact','Status (not changed by upload)','Aadhaar No.','Region (not changed by upload)','Department','Sub-department *','Qualification','Family Member Name','Contact No. (not changed by upload)','Employer Name']);
  expect(bands).toEqual([{label:'',span:1},{label:'Employee',span:3},{label:'Joining & Personal Details',span:3},{label:'Job & Posting Details',span:3},{label:'Educational Details',span:1},{label:'Family Details',span:2},{label:'Previous Work Experience',span:1}]);
  expect(bands.reduce((sum,band)=>sum+band.span,0)).toBe(columns.length+1);
});

it('the file is read back by Import: the band is passed over, every column an upload changes arrives',async()=>{
  const value=(row:Record<string,unknown>,key:string)=>String(row[key]??'');
  const blob=await employeeMasterSheet('Employee Master Report',identity,tabs,[{employeeId:'CMLL101',name:'Asha Verma',site:'Majri OB',contact:'9876543210',status:'ACTIVE',region:'WCL',
    department:'HEMM','source:AADHAARNO':'452188301234','source:SUBDEPARTMENT':'Tyre','source:QUALIFICATION':'ITI','source:FAMILYMEMBERNAME':'Sita','source:CONTACTNO':'9','source:EMPLOYERNAME':'ABC'}],value);
  const {read,utils}=await import('xlsx'),book=read(await blob.arrayBuffer(),{type:'array'}),sheet=book.Sheets[book.SheetNames[0]];
  const rows=utils.sheet_to_json<unknown[]>(sheet,{header:1,defval:'',raw:false});
  expect(rows[0].filter(Boolean)).toEqual(['Employee','Joining & Personal Details','Job & Posting Details','Educational Details','Family Details','Previous Work Experience']);
  expect(rows[1].slice(0,4)).toEqual(['Serial No','EMPLOYEE ID','NAME','SITE / OFFICE']);
  const back=readEmployeeMasterUpdateSheets([{name:'S',rows}]);
  expect(back.entries).toEqual([{sheet:'S',row:3,employeeId:'CMLL101',site:'Majri OB',values:{name:'Asha Verma',department:'HEMM',contact:'9876543210',
    'source:AADHAARNO':'452188301234','source:SUBDEPARTMENT':'Tyre','source:QUALIFICATION':'ITI','source:FAMILYMEMBERNAME':'Sita','source:EMPLOYERNAME':'ABC'}}]);
  // The blank format: the same two lines and no employee.
  const blank=read(await (await employeeMasterSheet('Employee Master blank format',identity,tabs,[],value)).arrayBuffer(),{type:'array'});
  const blankRows=utils.sheet_to_json<unknown[]>(blank.Sheets[blank.SheetNames[0]],{header:1,defval:'',raw:false});
  expect(blankRows).toHaveLength(2);
  expect(blankRows[1]).toEqual(rows[1]);
});

it('every tab column Import reads has a place in the update fields',()=>{
  const labels=new Set(UPDATE_FIELDS.map(([,label])=>label));
  for (const label of ['Sub-department *','Qualification','Board / University','Institute / College','Year of Passing','Percentage / CGPA','Family Member Name','Relationship','Family Date of Birth','Occupation','Dependent? (Y/N)',
    'Employer Name','Previous Designation','From Date','To Date','Last Drawn Salary','Reason for Leaving']) expect(labels.has(label),label).toBe(true);
});

// Owner, 30 Dec 2026: "add the second bank account in Employee Master import also".
it('the four columns of a second bank account are read by Import, so the file says nothing against them',async()=>{
  const {SECOND_BANK_FIELDS}=await import('../server/employee-master-update-sheet.mjs');
  const {headings}=employeeMasterLayout([{key:'employeeId',label:'Employee ID'},{key:'name',label:'Name'}],
    [{name:'Bank Details',columns:[{key:'accountNo',label:'Account No'},...SECOND_BANK_FIELDS.map(([key,label])=>({key,label}))]}]);
  expect(headings.slice(2)).toEqual(['Account No','Second Bank Name','Second Account No','Second IFSC Code','Second Branch Name']);
});
