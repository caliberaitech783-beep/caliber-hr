import {fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import {afterEach,expect,it,vi} from 'vitest';
import {utils,write} from 'xlsx';
import EmployeeMasterImport from './EmployeeMasterImport';

/* The one Import of Employee Master (owner, 23 Dec 2026, Employee-Master-Import-Export-Preview.html, "Yes, build it"). */
afterEach(()=>{
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function excel(name:string,sheets:Record<string,unknown[][]>) {
  const workbook = utils.book_new();
  for (const [sheet,rows] of Object.entries(sheets)) utils.book_append_sheet(workbook,utils.aoa_to_sheet(rows),sheet);
  const bytes = write(workbook,{type:'array',bookType:'xlsx'}) as ArrayBuffer;
  const file = new File([bytes],name);
  Object.defineProperty(file,'arrayBuffer',{value:async()=>bytes});
  return file;
}
const sites = [{code:'WCL-MAJRI',label:'Majri OB'},{code:'WCL-SASTI',label:'Sasti OB'}];
const majri = () => excel('Majri OB contract.xlsx',{Sheet1:[
  ['SR NO','EMP CODE','NAME','DESIGNATION','AADHAR NUMBER','GATE PASS NO','STATUS'],
  [1,'CMLL101','Asha Verma','Tyre Helper','452188301234','GP-11','ACTIVE'],
  [2,'CMLL102','Ravi Meshram','Helper','','GP-12','ACTIVE'],
  [3,'CMLL103','Mahesh Patel','Fitter','','','ACTIVE'],
  [4,'','No Number','Fitter','','',''],
]});
const held = {twoValues:0,twoLines:0,otherSite:0,otherName:1,joined:0,notFound:0};
const answer = (applied:boolean,rows:{employeeId:string}[]) => {
  const has = (id:string) => rows.some(row=>row.employeeId===id);
  return {applied,rows:rows.length,people:rows.length,updated:has('CMLL101')?1:0,added:has('CMLL102')?1:0,same:0,
    updatedList:has('CMLL101')?[{employeeId:'CMLL101',name:'Asha Verma',site:'Majri OB',sheet:'Sheet1',row:2,changes:[
      {field:'designation',label:'Designation',from:'HELPER',to:'Tyre Helper'},{field:'source:AADHAARNO',label:'Aadhaar No. *',from:'',to:'452188301234'}]}]:[],
    addedList:has('CMLL102')?[{employeeId:'CMLL102',name:'Ravi Meshram',site:'Majri OB',department:'',designation:'Helper'}]:[],
    ...(has('CMLL101')?{mandatory:1,mandatoryList:[{employeeId:'CMLL101',name:'Asha Verma',missing:['UAN','Bank name']}]}:{}),
    held:applied?{...held,otherName:0}:held,
    lists:{twoValues:[],twoLines:[],otherSite:[],joined:[],notFound:[],otherName:applied?[]:[{employeeId:'CMLL103',name:'Mahesh Patel',sheet:'Sheet1',row:4,detail:'Employee Master: MAHESH PATIL'}]},
    ignored:0,ignoredList:[],siteOptions:sites,newIds:has('CMLL102')?['CMLL102']:[]};
};

it('one window, four steps: columns, an unknown heading pointed by hand, new people only when ticked, then the result',async()=>{
  const posts:Record<string,unknown>[] = [];
  vi.stubGlobal('fetch',vi.fn(async(_url:string,options?:RequestInit)=>{
    const body = JSON.parse(String(options?.body));
    posts.push(body);
    if (body.headings) return Response.json({canPoint:true,headings:[]});
    if(body.requestOtp)return Response.json({approvalId:'test',sentTo:['Director'],expires:new Date(Date.now()+900000).toISOString()});
    return Response.json({...answer(body.apply,body.rows),planHash:'checked'});
  }));
  const files: Blob[] = [];
  vi.spyOn(URL,'createObjectURL').mockImplementation(blob=>{files.push(blob as Blob);return 'blob:x';});
  vi.spyOn(URL,'revokeObjectURL').mockImplementation(()=>undefined);
  const done = vi.fn(), hourWise = vi.fn();
  render(<EmployeeMasterImport grant={'a'.repeat(43)} sites={sites} siteCode="WCL-MAJRI" onDone={done} onHourWise={hourWise}/>);
  fireEvent.click(screen.getByRole('button',{name:'Import'}));
  const box = within(screen.getByRole('dialog',{name:'Import employees from Excel'}));
  await waitFor(()=>expect(posts).toEqual([{headings:'read'}]));

  // Step 1: the file is read; HR is told what it was read as. Nothing is sent yet.
  fireEvent.change(box.getByLabelText('Excel file of employees'),{target:{files:[majri()]}});
  expect(await box.findByText(/Read as/)).toHaveTextContent('Read as employee details: 3 lines with an Employee ID, 1 left out.');
  expect(box.getByText('Majri OB contract.xlsx · 1 sheet · 4 lines')).toBeVisible();
  expect(box.getByLabelText(/Site of this file/)).toHaveValue('WCL-MAJRI');
  expect(posts).toHaveLength(1);
  fireEvent.click(box.getByRole('button',{name:'Next'}));

  // Step 2: where each column goes. A heading HR Pulse does not know is not imported until it is pointed.
  const columns = within(box.getByRole('table',{name:'Columns of Sheet1'}));
  const goes = (heading:string) => within(columns.getByRole('cell',{name:heading}).closest('tr')!).getAllByRole('cell')[1];
  expect(goes('EMP CODE')).toHaveTextContent('Employee ID');
  expect(goes('AADHAR NUMBER')).toHaveTextContent('Aadhaar No.');
  expect(goes('STATUS')).toHaveTextContent('Not read: never changed by a file');
  expect(columns.queryByLabelText('Where STATUS goes')).toBeNull();
  const gate = columns.getByLabelText('Where GATE PASS NO goes');
  expect(gate).toHaveValue('');
  expect(within(gate).queryByRole('option',{name:/Other imported columns/})).toBeNull();
  fireEvent.change(gate,{target:{value:'category'}});
  expect(box.getByRole('checkbox',{name:/Remember my choices/})).toBeChecked();
  fireEvent.click(box.getByRole('button',{name:'Next'}));

  // The choice is remembered for every login, and the check is sent with the column to keep.
  await waitFor(()=>expect(posts).toHaveLength(3));
  expect(posts[1]).toEqual({headings:[{heading:'GATE PASS NO',target:'category'}]});
  expect(posts[2]).toMatchObject({apply:false,full:true,siteCode:'WCL-MAJRI',file:'Majri OB contract.xlsx',extra:[]});
  const sent = posts[2].rows as {employeeId:string;values:Record<string,string>}[];
  expect(sent.map(row=>row.employeeId)).toEqual(['CMLL101','CMLL102','CMLL103']);
  expect(sent[0].values).toMatchObject({name:'Asha Verma',designation:'Tyre Helper','source:AADHAARNO':'452188301234',category:'GP-11'});

  // Step 3: tiles. Updates are ticked, new people are not.
  const tiles = within(await box.findByRole('group',{name:'Lines of the file'}));
  expect(tiles.getAllByRole('button').map(tile=>tile.textContent)).toEqual(['1Will update','1New people','0Already the same','2Held','0Cells skipped','1Mandatory missing']);
  // The Column Status file (26 Dec 2026): what each employee will still be missing, listed only.
  fireEvent.click(tiles.getByRole('button',{name:/Mandatory missing/}));
  expect(box.getByText(/Listed only: no line is held for it/)).toBeInTheDocument();
  expect(box.getByText('UAN, Bank name')).toBeInTheDocument();
  fireEvent.click(tiles.getByRole('button',{name:/Will update/}));
  expect(box.getByRole('checkbox',{name:'Update CMLL101 Asha Verma'})).toBeChecked();
  expect(box.getByText('Designation: HELPER → Tyre Helper')).toBeVisible();
  expect(box.getByText('Aadhaar No. *: (blank) → 452188301234')).toBeVisible();
  expect(box.getByRole('button',{name:'Send Director OTP'})).toBeEnabled();
  fireEvent.click(tiles.getByRole('button',{name:/Held/}));
  expect(box.getByText('Another name on this Employee ID in Employee Master: Employee Master: MAHESH PATIL')).toBeVisible();
  expect(box.getByText('No Employee ID on this row')).toBeVisible();
  fireEvent.click(tiles.getByRole('button',{name:/New people/}));
  const add = box.getByRole('checkbox',{name:'Add CMLL102 Ravi Meshram'});
  expect(add).not.toBeChecked();
  fireEvent.click(add);
  fireEvent.click(box.getByRole('button',{name:'Send Director OTP'}));

  const code=await box.findByLabelText('Director OTP');
  expect(posts[4]).toMatchObject({apply:false,requestOtp:true,planHash:'checked'});
  fireEvent.change(code,{target:{value:'123456'}});
  fireEvent.click(box.getByRole('button',{name:'Verify & apply'}));
  // Only the ticked Employee IDs are saved; the held line is not sent.
  await waitFor(()=>expect(posts).toHaveLength(6));
  expect(posts[5]).toMatchObject({apply:true,approvalId:'test',otp:'123456',planHash:'checked',siteCode:'WCL-MAJRI',extra:[]});
  expect((posts[5].rows as {employeeId:string}[]).map(row=>row.employeeId)).toEqual(['CMLL101','CMLL102']);

  // Step 4: what was saved, and the held lines as an Excel with the reason.
  const saved = within(await box.findByRole('group',{name:'What was saved'}));
  expect(saved.getByText('employees updated').parentElement).toHaveTextContent('1employees updated');
  expect(saved.getByText('details changed').parentElement).toHaveTextContent('2details changed');
  expect(saved.getByText('new employees added').parentElement).toHaveTextContent('1new employees added');
  expect(saved.getByText('held').parentElement).toHaveTextContent('2held');
  fireEvent.click(box.getByRole('button',{name:'Download the held lines as Excel, with the reason'}));
  await waitFor(()=>expect(files).toHaveLength(1));
  const ExcelJS=(await import('exceljs')).default,book=new ExcelJS.Workbook();
  await book.xlsx.load(await files[0].arrayBuffer());
  const text=JSON.stringify(book.getWorksheet('Held lines')!.getSheetValues());
  expect(text).toContain('CMLL103');expect(text).toContain('MAHESH PATIL');expect(text).toContain('No Employee ID on this row');
  expect(done).not.toHaveBeenCalled();
  fireEvent.click(box.getAllByRole('button',{name:'Close'})[0]);
  expect(done).toHaveBeenCalledWith('Employee Master updated from Majri OB contract.xlsx: 1 employee changed, 1 new employee added.');
  expect(hourWise).not.toHaveBeenCalled();
},60000);

it('a site login sees an unknown heading as not read; a remembered heading is read by itself',async()=>{
  const posts:Record<string,unknown>[] = [];
  vi.stubGlobal('fetch',vi.fn(async(_url:string,options?:RequestInit)=>{
    const body = JSON.parse(String(options?.body));
    posts.push(body);
    if (body.headings) return Response.json({canPoint:false,headings:[{key:'GATEPASSNO',heading:'GATE PASS NO',target:'other'},{key:'WORKERTYPE',heading:'Worker type',target:'category'}]});
    if(body.requestOtp)return Response.json({approvalId:'test',sentTo:['Director'],expires:new Date(Date.now()+900000).toISOString()});
    return Response.json({...answer(body.apply,body.rows),planHash:'checked'});
  }));
  render(<EmployeeMasterImport grant={'a'.repeat(43)} sites={sites} onDone={vi.fn()} onHourWise={vi.fn()}/>);
  fireEvent.click(screen.getByRole('button',{name:'Import'}));
  const box = within(screen.getByRole('dialog',{name:'Import employees from Excel'}));
  await waitFor(()=>expect(posts).toHaveLength(1));
  fireEvent.change(box.getByLabelText('Excel file of employees'),{target:{files:[excel('site.xlsx',{Sheet1:[
    ['Employee ID','Name','Gate pass no','WORKER TYPE','SHOE SIZE'],['CMLL101','Asha Verma','GP-11','Contract','8']]})]}});
  await box.findByText(/Read as/);
  expect(box.getByLabelText(/Site of this file/)).toHaveValue('');
  fireEvent.click(box.getByRole('button',{name:'Next'}));
  const columns = within(box.getByRole('table',{name:'Columns of Sheet1'}));
  const goes = (heading:string) => within(columns.getByRole('cell',{name:heading}).closest('tr')!).getAllByRole('cell')[1];
  expect(goes('Gate pass no')).toHaveTextContent('Not read (no column for it)');
  expect(goes('WORKER TYPE')).toHaveTextContent('Category');
  expect(goes('SHOE SIZE')).toHaveTextContent('Not read (no column for it)');
  expect(columns.queryByRole('combobox')).toBeNull();
  expect(box.queryByRole('checkbox',{name:/Remember my choices/})).toBeNull();
  fireEvent.click(box.getByRole('button',{name:'Next'}));
  await waitFor(()=>expect(posts).toHaveLength(2));
  expect(posts[1]).toMatchObject({apply:false,siteCode:'',extra:[]});
  expect((posts[1].rows as {values:Record<string,string>}[])[0].values).toMatchObject({category:'Contract'});
  expect((posts[1].rows as {values:Record<string,string>}[])[0].values).not.toHaveProperty('source:GATEPASSNO');
  expect((posts[1].rows as {values:Record<string,string>}[])[0].values).not.toHaveProperty('source:SHOESIZE');
});

it('a sheet with no Employee ID heading is read as the hour-wise sheet and handed to its reader',async()=>{
  vi.stubGlobal('fetch',vi.fn(async()=>Response.json({canPoint:false,headings:[]})));
  const hourWise = vi.fn();
  render(<EmployeeMasterImport grant={'a'.repeat(43)} sites={sites} onDone={vi.fn()} onHourWise={hourWise}/>);
  fireEvent.click(screen.getByRole('button',{name:'Import'}));
  const box = within(screen.getByRole('dialog',{name:'Import employees from Excel'}));
  const file = excel('hour wise.xlsx',{'GOURI POUNI OB':[['SL.NO','EMO ID','CMLL ID','NAME','Shift Hours'],[1,20287,'CMLL20287','THIRD MAN','11 Hrs Day']]});
  fireEvent.change(box.getByLabelText('Excel file of employees'),{target:{files:[file]}});
  expect(await box.findByText(/Read as an/)).toHaveTextContent('Read as an hour-wise sheet');
  fireEvent.click(box.getByRole('button',{name:'Next'}));
  expect(hourWise).toHaveBeenCalledWith(file);
  expect(screen.queryByRole('dialog',{name:'Import employees from Excel'})).toBeNull();
});

it('says so when the file is neither', async()=>{
  vi.stubGlobal('fetch',vi.fn(async()=>Response.json({canPoint:false,headings:[]})));
  render(<EmployeeMasterImport grant={'a'.repeat(43)} sites={sites} onDone={vi.fn()} onHourWise={vi.fn()}/>);
  fireEvent.click(screen.getByRole('button',{name:'Import'}));
  const box = within(screen.getByRole('dialog',{name:'Import employees from Excel'}));
  fireEvent.change(box.getByLabelText('Excel file of employees'),{target:{files:[excel('notes.xlsx',{Sheet1:[['Remarks'],['hello']]})]}});
  expect(await box.findByRole('alert')).toHaveTextContent('No line with an Employee ID was found in this file.');
  expect(box.getByRole('button',{name:'Next'})).toBeDisabled();
});
