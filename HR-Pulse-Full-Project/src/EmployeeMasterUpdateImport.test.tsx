import {fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import {afterEach,expect,it,vi} from 'vitest';
import {utils,write} from 'xlsx';
import EmployeeMasterRegister from './EmployeeMasterRegister';
import {BANK_LABELS,PAY_LABELS,PERSONAL_LABELS,POSTING_LABELS,readEmployeeMasterUpdateSheets} from '../server/employee-master-update-sheet.mjs';
import {employeeUpdateSections} from './employeeUpdateSections';

afterEach(()=>{
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

// The layout of Majri OB's contract sheet (owner, 1 Dec 2026).
function contractFile() {
  const workbook = utils.book_new();
  utils.book_append_sheet(workbook,utils.aoa_to_sheet([
    ['Serial No','EMPLOYEE ID','','A-FORM NO','NAME','REGION','SITE / OFFICE','DEPARTMENT','DESIGNATION','CATEGORY','REPORTING TO','CONTACT','EMAIL','STATUS','WORKING HOURS','SALARY SCHEME','SKILL'],
    [1,'CMLL17239','CMPL17239',2351,'AAKASH DWIVEDI','WCL','Majri OB','MAINTENANCE/TIPPER','TYRE HELPER','Contract','Sappa Lovaraju',8770329416,24,24,'12 hours','Non-HPC Salary',''],
    [2,'CMLL3482','CMPL3482',663,'ABHAY KUMAR SINGH','WCL','Majri OB','HSD','DIESEL HELPER','Contract','AKHILESH SINGH',9162776934,24,24,'9 hours','Non-HPC Salary',''],
  ]),'Majri OB Contract');
  const bytes = write(workbook,{type:'array',bookType:'xlsx'}) as ArrayBuffer;
  const file = new File([bytes],'Majri OB - 502 Contract Employees.xlsx');
  Object.defineProperty(file,'arrayBuffer',{value:async()=>bytes});
  return file;
}

const answer = (applied:boolean,people:number)=>({applied,rows:people,people,duplicates:0,updated:1,added:0,same:people-1,
  fieldCounts:{designation:1},updatedList:[{employeeId:'CMLL17239',name:'AAKASH DWIVEDI',site:'Majri OB',sheet:'Majri OB Contract',row:2,
    changes:[{field:'designation',label:'Designation',from:'HELPER',to:'TYRE HELPER'}]}],addedList:[],
  held:{twoValues:0,twoLines:0,otherSite:0,otherName:0,joined:0,notFound:0},lists:{twoValues:[],twoLines:[],otherSite:[],otherName:[],joined:[],notFound:[]},
  ignored:1,ignoredList:[{employeeId:'CMLL17239',name:'AAKASH DWIVEDI',sheet:'Majri OB Contract',row:2,detail:'Email "24" is not an email address'}],
  notInFile:1,notInFileList:[{employeeId:'CMLL999',name:'OLD MAN',status:'ACTIVE'}],siteOptions:[{code:'WCL-MAJRI',label:'Majri OB'}],listLimit:2000});

it('previews the changes field by field, lets lines be left out, and applies exactly the lines checked',async()=>{
  const posts:{apply:boolean;siteCode:string;file:string;rows:{employeeId:string;values:Record<string,string>}[]}[] = [];
  vi.stubGlobal('fetch',vi.fn(async(url:string,options?:RequestInit)=>{
    if (url.endsWith('/employee-master-update')) {
      const input = JSON.parse(String(options?.body));
      posts.push(input);
      return Response.json(answer(input.apply,input.rows.length));
    }
    return Response.json({rows:[],total:0,pageSize:50,sites:[{code:'WCL-MAJRI',label:'Majri OB'}],canImport:true});
  }));
  render(<EmployeeMasterRegister grant={'a'.repeat(43)}/>);
  fireEvent.change(await screen.findByLabelText('Update Employee Master from Excel'),{target:{files:[contractFile()]}});
  const dialog = await screen.findByRole('dialog',{name:'Update Employee Master from Excel'},{timeout:10000});
  // Status and region never leave the browser; the site is the one chosen on the page.
  expect(posts[0]).toMatchObject({apply:false,siteCode:'WCL-MAJRI',file:'Majri OB - 502 Contract Employees.xlsx'});
  expect(posts[0].rows[0]).toEqual({sheet:'Majri OB Contract',row:2,employeeId:'CMLL17239',site:'Majri OB',values:{
    name:'AAKASH DWIVEDI',department:'MAINTENANCE/TIPPER',designation:'TYRE HELPER',category:'Contract',reportingTo:'Sappa Lovaraju',
    contact:'8770329416',email:'24',workingHours:'12 hours',aFormNo:'2351',salaryScheme:'Non-HPC Salary'}});
  expect(JSON.stringify(posts[0])).not.toMatch(/STATUS|REGION/);
  expect(dialog).toHaveTextContent('Designation: HELPER → TYRE HELPER');
  expect(dialog).toHaveTextContent('Email "24" is not an email address');
  expect(dialog).toHaveTextContent('In Employee Master at this site but not in the lines checked: 1');
  expect(dialog).toHaveTextContent('Not used: Serial No, REGION, STATUS.');

  // Leave the second person out: Apply waits for Check chosen lines.
  fireEvent.click(within(dialog).getByRole('checkbox',{name:'Apply CMLL3482 ABHAY KUMAR SINGH'}));
  const applyButton = within(dialog).getByRole('button',{name:'Apply 1 update and 0 additions'});
  expect(applyButton).toBeDisabled();
  fireEvent.click(within(dialog).getByRole('button',{name:'Check chosen lines'}));
  await waitFor(()=>expect(posts).toHaveLength(2));
  expect(posts[1].rows.map(row=>row.employeeId)).toEqual(['CMLL17239']);
  await waitFor(()=>expect(applyButton).toBeEnabled());
  fireEvent.click(applyButton);
  await waitFor(()=>expect(posts).toHaveLength(3));
  expect(posts[2]).toMatchObject({apply:true,siteCode:'WCL-MAJRI'});
  expect(posts[2].rows).toEqual(posts[1].rows);
  expect(await screen.findByText(/Employee Master updated: 1 employee changed, 0 new employees added, 0 already the same\./)).toBeInTheDocument();
},20000);

// Owner, 3 Dec 2026: "specific import button for specific salary details".
it('shows Import Salary Details on the Salary Details tab only, and sends only the salary columns',async()=>{
  const posts:{apply:boolean;section?:string;rows:{employeeId:string;values:Record<string,string>}[]}[] = [];
  vi.stubGlobal('fetch',vi.fn(async(url:string,options?:RequestInit)=>{
    if (url.endsWith('/employee-master-update')) {
      const input = JSON.parse(String(options?.body));
      posts.push(input);
      return Response.json({...answer(input.apply,input.rows.length),notInFile:0,notInFileList:[],ignored:0,ignoredList:[],
        updatedList:[{employeeId:'CMLL17239',name:'AAKASH DWIVEDI',site:'Majri OB',sheet:'Salary Details',row:2,changes:[{field:'monthlyGrossSalary',label:'Monthly Gross Salary',from:'18000',to:'18500'}]}]});
    }
    return Response.json({rows:[],total:0,pageSize:50,sites:[{code:'WCL-MAJRI',label:'Majri OB'}],canImport:true});
  }));
  render(<EmployeeMasterRegister grant={'a'.repeat(43)}/>);
  await screen.findByLabelText('Update Employee Master from Excel');
  expect(screen.queryByLabelText('Import Salary Details from Excel')).toBeNull();
  fireEvent.click(within(screen.getByLabelText('Employee Master detail sections')).getByRole('button',{name:/Salary Details/}));
  const workbook = utils.book_new();
  utils.book_append_sheet(workbook,utils.aoa_to_sheet([
    ['SERIAL NO','EMPLOYEE ID','NAME','SITE / OFFICE','CAMP / NON-CAMP','MESS PLAN','SALARY SCHEME','SKILL','MONTHLY GROSS SALARY','NON-HPC FIXED SALARY','DESIGNATION'],
    [1,'CMLL17239','AAKASH DWIVEDI','Majri OB','Camp','','NON-HPC','','18500','','TYRE HELPER'],
  ]),'Salary Details');
  const bytes = write(workbook,{type:'array',bookType:'xlsx'}) as ArrayBuffer;
  const file = new File([bytes],'hr-employee-master-salary-details.xlsx');
  Object.defineProperty(file,'arrayBuffer',{value:async()=>bytes});
  fireEvent.change(screen.getByLabelText('Import Salary Details from Excel'),{target:{files:[file]}});
  const dialog = await screen.findByRole('dialog',{name:'Import Salary Details from Excel'},{timeout:10000});
  expect(posts[0]).toMatchObject({apply:false,section:'salary',siteCode:'WCL-MAJRI'});
  expect(posts[0].rows[0].values).toEqual({name:'AAKASH DWIVEDI',salaryScheme:'NON-HPC',skill:'',monthlyGrossSalary:'18500',fixedSalary:'',accommodation:'Camp',messPlan:''});
  expect(dialog).toHaveTextContent('Monthly Gross Salary: 18000 → 18500');
  expect(dialog).toHaveTextContent('Not used: SERIAL NO, DESIGNATION.');
  fireEvent.click(within(dialog).getByRole('button',{name:'Apply 1 update'}));
  await waitFor(()=>expect(posts).toHaveLength(2));
  expect(posts[1]).toMatchObject({apply:true,section:'salary'});
  expect(await screen.findByText(/Salary Details updated: 1 employee changed/)).toBeInTheDocument();
},20000);

// Owner, 12 Dec 2026: "while uploading everything at once, all tabs need to be updated at once".
it('reads the columns of all four tabs from one file, and only the bank ones for a bank file',()=>{
  const rows=[['Employee ID','Name','Designation','Mobile *','Date of Birth','Aadhaar No. *','Salary Scheme','Bank Account No','Bank Name','IFSC Code','Payment Mode','Status'],
    ['CMLL101','RAM KUMAR','HELPER','9876543210','1/2/90','1.23457E+11','HPC','4.0722E+10','SBI','SBIN0000504','BANK','LEFT']];
  const rawRows=[rows[0],['CMLL101','RAM KUMAR','HELPER',9876543210,32874,123456789012,'HPC',40721809015,'SBI','SBIN0000504','BANK','LEFT']];
  const all=readEmployeeMasterUpdateSheets([{name:'All',rows,rawRows}]);
  expect(all.entries[0].values).toEqual({name:'RAM KUMAR',designation:'HELPER',contact:'9876543210','source:DATEOFBIRTH':'01-01-1990',
    'source:AADHAARNO':'123456789012',salaryScheme:'HPC',accountNo:'40721809015',bankName:'SBI',ifscCode:'SBIN0000504','source:PAYMENTMODE':'BANK'});
  expect(all.sheets[0].ignored).toEqual(['Status']);
  const bank=readEmployeeMasterUpdateSheets([{name:'Bank',rows,rawRows}],'bank');
  expect(Object.keys(bank.entries[0].values)).toEqual(['name','accountNo','bankName','ifscCode','source:PAYMENTMODE']);
});

it('keeps the tab columns the upload knows the same as those of Update Existing Employee',()=>{
  const key=(label:string)=>label.toUpperCase().replace(/[^A-Z0-9]/g,'');
  const known=new Set([...PERSONAL_LABELS,...POSTING_LABELS,...PAY_LABELS,...BANK_LABELS].map(key));
  const onTabs=employeeUpdateSections.slice(0,4).flatMap(section=>section.columns.map(key));
  for(const label of known)expect(onTabs).toContain(label);
});

it('shows Import Bank Details on the Bank Details tab only',async()=>{
  vi.stubGlobal('fetch',vi.fn(async()=>Response.json({rows:[],total:0,pageSize:50,sites:[{code:'WCL-MAJRI',label:'Majri OB'}],canImport:true})));
  render(<EmployeeMasterRegister grant={'a'.repeat(43)}/>);
  await screen.findByLabelText('Update Employee Master from Excel');
  expect(screen.queryByLabelText('Import Bank Details from Excel')).toBeNull();
  fireEvent.click(within(screen.getByLabelText('Employee Master detail sections')).getByRole('button',{name:/Bank Details/}));
  expect(screen.getByLabelText('Import Bank Details from Excel')).toBeInTheDocument();
});
