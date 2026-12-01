import {fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import {afterEach,expect,it,vi} from 'vitest';
import {utils,write} from 'xlsx';
import EmployeeMasterRegister from './EmployeeMasterRegister';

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
  // Status, skill, salary scheme and region never leave the browser; the site is the one chosen on the page.
  expect(posts[0]).toMatchObject({apply:false,siteCode:'WCL-MAJRI',file:'Majri OB - 502 Contract Employees.xlsx'});
  expect(posts[0].rows[0]).toEqual({sheet:'Majri OB Contract',row:2,employeeId:'CMLL17239',site:'Majri OB',values:{
    name:'AAKASH DWIVEDI',department:'MAINTENANCE/TIPPER',designation:'TYRE HELPER',category:'Contract',reportingTo:'Sappa Lovaraju',
    contact:'8770329416',email:'24',workingHours:'12 hours',aFormNo:'2351'}});
  expect(JSON.stringify(posts[0])).not.toMatch(/Non-HPC|STATUS/);
  expect(dialog).toHaveTextContent('Designation: HELPER → TYRE HELPER');
  expect(dialog).toHaveTextContent('Email "24" is not an email address');
  expect(dialog).toHaveTextContent('In Employee Master at this site but not in the lines checked: 1');
  expect(dialog).toHaveTextContent('Not used: Serial No, REGION, STATUS, SALARY SCHEME, SKILL.');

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
