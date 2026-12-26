import {fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import {afterEach,expect,it,vi} from 'vitest';
import EmployeeMasterRegister,{employeeMasterTabs} from './EmployeeMasterRegister';

/** The words of a downloaded PDF: its pages are packed (reportPdfFile, 21 Dec 2026), so each is unpacked first. */
async function pdfWords(blob: Blob) {
  const bytes=new Uint8Array(await blob.arrayBuffer()),raw=new TextDecoder('latin1').decode(bytes);
  let out=raw.slice(0,20);
  for(const found of raw.matchAll(/\/Length (\d+) \/Filter \/FlateDecode >>\nstream\n/g)){
    const from=found.index+found[0].length,stream=new DecompressionStream('deflate'),writer=stream.writable.getWriter(),reader=stream.readable.getReader();
    void writer.write(bytes.slice(from,from+Number(found[1]))).then(()=>writer.close());
    for(;;){const {done,value}=await reader.read();if(done)break;out+=new TextDecoder('latin1').decode(value);}
  }
  return out;
}

afterEach(()=>{
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('pins Employee ID and row actions while Serial No and Name scroll',async()=>{
  vi.stubGlobal('fetch',vi.fn(async()=>Response.json({
    rows:[{id:'employee-1',name:'Movable Name',employeeId:'CMLL001',site:'Sasti OB'}],
    total:1,pageSize:50,sites:[{code:'WCL-SASTI',label:'Sasti OB'}],canImport:false,
  })));
  render(<EmployeeMasterRegister grant={'a'.repeat(43)}/>);
  await screen.findByText('Movable Name');
  expect(screen.getByRole('columnheader',{name:'EMPLOYEE ID'})).toHaveClass('em-pin','em-pin-id');
  expect(screen.getByRole('cell',{name:'CMLL001'})).toHaveClass('em-pin','em-pin-id');
  expect(screen.getByRole('columnheader',{name:'Serial No'})).not.toHaveClass('em-pin');
  expect(screen.getByRole('columnheader',{name:'NAME'})).not.toHaveClass('em-pin');
  expect(screen.getByRole('columnheader',{name:'ACTIONS'})).toHaveClass('em-pin','em-pin-end');
  for(const action of ['View','Edit']){
    expect(screen.getByRole('button',{name:action+' details for Movable Name'}).closest('td')).toHaveClass('em-pin','em-pin-end');
  }
});

it('shows every displayed source column in Edit, saves overrides, and refreshes the register',async()=>{
  let name = 'Before edit';
  const fetchMock = vi.fn(async(url:string,options?:RequestInit)=>{
    if (options?.method==='PATCH') {
      const input = JSON.parse(String(options.body));
      expect(url).toMatch(/\/employee-master-register\/employee-1$/);
      expect(input).toEqual({version:4,changes:{aFormNo:'AF-009',name:'After edit'},sourceChanges:{NOMINEENAME:'New Nominee'}});
      name = input.changes.name;
      return Response.json({saved:true});
    }
    const sites = [{code:'WCL-SASTI',label:'Sasti OB'}];
    if (url.endsWith('?edit=1')) return Response.json({name,version:4,siteCode:'WCL-SASTI',sites,fields:{employeeId:'CMLL001',aFormNo:'AF-001',bankName:'SBI'},sourceColumns:[{key:'NOMINEENAME',label:'Nominee Name'}],sourceValues:{NOMINEENAME:'Old Nominee'}});
    return Response.json({rows:[{id:'employee-1',name,employeeId:'CMLL001',site:'Sasti OB'}],total:1,pageSize:50,sites,canImport:false});
  });
  vi.stubGlobal('fetch',fetchMock);
  render(<EmployeeMasterRegister grant={'a'.repeat(43)}/>);
  fireEvent.click(await screen.findByRole('button',{name:'Edit details for Before edit'}));
  const dialog = screen.getByRole('dialog',{name:'Edit employee details'});
  const input = await within(dialog).findByLabelText('Name');
  expect(input).toHaveValue('Before edit');
  const aFormNo=within(dialog).getByLabelText('A-Form No');
  expect(aFormNo).toHaveValue('AF-001');
  expect(within(dialog).getByLabelText('Bank Name')).toHaveValue('SBI');
  const nominee=within(dialog).getByLabelText('Nominee Name');
  expect(nominee).toHaveValue('Old Nominee');
  fireEvent.change(aFormNo,{target:{value:'AF-009'}});
  fireEvent.change(input,{target:{value:'After edit'}});
  fireEvent.change(nominee,{target:{value:'New Nominee'}});
  fireEvent.click(within(dialog).getByRole('button',{name:'Save changes'}));
  expect(await screen.findByText('Employee details saved.')).toBeVisible();
  expect(await screen.findByRole('button',{name:'Edit details for After edit'})).toBeVisible();
  expect(screen.queryByRole('dialog')).toBeNull();
});

// Owner, 23 Nov 2026: an employee is created, edited and deleted only in HR Pulse. Edit › Remove this line is gone
// (21 Dec 2026): an employee is deleted by the RHR with the owners' OTP (EmployeeDelete.test.tsx).
it('saves the leaving date, and Edit has no Remove, even when an older server says the login may remove',async()=>{
  const sent:unknown[] = [];
  const sites = [{code:'WCL-SASTI',label:'Sasti OB'}];
  vi.stubGlobal('fetch',vi.fn(async(url:string,options?:RequestInit)=>{
    if (options?.method==='PATCH') {
      sent.push(JSON.parse(String(options.body)));
      return Response.json({saved:true});
    }
    if (url.endsWith('?edit=1')) return Response.json({name:'Sample left',version:4,siteCode:'WCL-SASTI',sites,fields:{employeeId:'CMLL002',status:'LEFT'},canRemove:true});
    return Response.json({rows:[{id:'employee-2',name:'Sample left',employeeId:'CMLL002',site:'Sasti OB'}],total:1,pageSize:50,sites,canImport:false});
  }));
  render(<EmployeeMasterRegister grant={'a'.repeat(43)}/>);
  fireEvent.click(await screen.findByRole('button',{name:'Edit details for Sample left'}));
  const dialog = screen.getByRole('dialog',{name:'Edit employee details'});
  const date = await within(dialog).findByLabelText('Leaving date (when Status is LEFT)');
  expect(within(dialog).queryByRole('button',{name:'Remove this line'})).toBeNull();
  expect(within(dialog).queryByLabelText('Why it is removed')).toBeNull();
  fireEvent.change(date,{target:{value:'2026-11-20'}});
  fireEvent.click(within(dialog).getByRole('button',{name:'Save changes'}));
  expect(await screen.findByText('Employee details saved.')).toBeVisible();
  expect(sent).toEqual([{version:4,changes:{leavingDate:'2026-11-20'}}]);
});

it('shows populated Employee Master fields and exports every source column for the full filtered report',async()=>{
  const first = {id:'1',employeeId:'CMLL001',aFormNo:'AF-001',name:'First employee',site:'Sasti OB',bankName:'SBI',ifscCode:'SBIN0001234',accountNo:'00123',branch:'Sasti',sourceValues:{PAYMENTMODE:'BANK',NOMINEENAME:'Parent One'}};
  const last = {id:'51',employeeId:'CMLL051',aFormNo:'AF-051',name:'Later & employee',site:'Sasti OB',bankName:'BOI',ifscCode:'BKID0000001',accountNo:'00456',branch:'Nagpur'};
  const fetchMock = vi.fn(async(url:string)=>{
    const params = new URL(url).searchParams;
    return Response.json(params.has('export') ? {complete:true,rows:[first,last],sourceColumns:[{key:'PAYMENTMODE',label:'Payment Mode'},{key:'NOMINEENAME',label:'Nominee Name'}]} : {
      rows:[{...first,salaryScheme:'HPC',skill:'Skilled',monthlyGrossSalary:27850,fixedSalary:null,sourceValues:{PAYMENTMODE:'BANK'}},{...last,salaryScheme:'NON',monthlyGrossSalary:31200,fixedSalary:32000}],
      sourceColumns:[{key:'PAYMENTMODE',label:'Payment Mode'},{key:'NOMINEENAME',label:'Nominee Name'}],
      total:51,pageSize:50,sites:[{code:'WCL-SASTI',label:'Sasti OB'}],canImport:false,
    });
  });
  vi.stubGlobal('fetch',fetchMock);
  const files: Blob[] = [];
  vi.spyOn(URL,'createObjectURL').mockImplementation(blob=>{files.push(blob as Blob);return 'blob:pdf';});
  vi.spyOn(URL,'revokeObjectURL').mockImplementation(()=>undefined);
  render(<EmployeeMasterRegister grant={'a'.repeat(43)}/>);
  await screen.findByText('First employee');
  const sections=within(screen.getByLabelText('Employee Master detail sections'));
  // The eight sections of Update Existing Employee with Statutory & Licence after Bank Details, then Assets
  // imported columns (owner, 23 Dec 2026).
  expect(sections.getAllByRole('button').map(button=>button.textContent?.replace(/^\d+/,''))).toEqual(['Joining & Personal Details','Job & Posting Details','Salary Details','Bank Details',
    'Statutory & Licence','Educational Details','Family Details','Previous Work Experience','Document Checklist','Assets']);
  expect(screen.getAllByRole('columnheader').map(header=>header.textContent)).toContain('A-FORM NO');
  expect(screen.getByText('AF-001')).toBeVisible();
  expect(screen.queryByRole('columnheader',{name:'NOMINEE NAME'})).toBeNull();
  fireEvent.click(sections.getByRole('button',{name:/Salary Details/}));
  expect(screen.getByRole('columnheader',{name:'EMPLOYEE ID'})).toBeVisible();
  expect(screen.getByRole('columnheader',{name:'NAME'})).toBeVisible();
  for(const heading of ['SALARY SCHEME','SKILL','MONTHLY GROSS SALARY','NON-HPC FIXED SALARY']) {
    expect(screen.getByRole('columnheader',{name:heading})).toBeVisible();
  }
  for(const value of ['HPC','Skilled','27850','31200','32000']) {
    expect(screen.getByRole('cell',{name:value})).toBeVisible();
  }
  fireEvent.click(sections.getByRole('button',{name:/Bank Details/}));
  expect(screen.getByRole('columnheader',{name:'EMPLOYEE ID'})).toBeVisible();
  expect(screen.getByRole('columnheader',{name:'NAME'})).toBeVisible();
  for(const heading of ['BANK NAME','IFSC CODE','BANK ACCOUNT NO','PAYMENT MODE'])expect(screen.getByRole('columnheader',{name:heading})).toBeVisible();
  for(const value of ['SBI','SBIN0001234','00123','BANK'])expect(screen.getByRole('cell',{name:value})).toBeVisible();
  for(const section of sections.getAllByRole('button').slice(4,9)){
    fireEvent.click(section);
    expect(screen.getByRole('columnheader',{name:'EMPLOYEE ID'})).toBeVisible();
    expect(screen.getByRole('columnheader',{name:'NAME'})).toBeVisible();
  }
  fireEvent.change(screen.getByLabelText('Site'),{target:{value:'WCL-SASTI'}});
  fireEvent.change(screen.getByRole('searchbox'),{target:{value:'employee'}});
  fireEvent.click(screen.getByRole('button',{name:'Search'}));
  // The one Export window (owner, 23 Dec 2026): which employees, which tabs, as what. It opens on the open tab.
  fireEvent.click(sections.getByRole('button',{name:/Joining & Personal Details/}));
  const download = screen.getByRole('button',{name:'Export'});
  await waitFor(()=>expect(download).toBeEnabled());
  expect(screen.getByRole('button',{name:'Actions'})).toBeEnabled();
  fireEvent.click(download);
  let box=within(screen.getByRole('dialog',{name:'Export Employee Master'}));
  expect(box.getByRole('radio',{name:/As filtered now: 51 employees.*Sasti OB · Search “employee”/})).toBeChecked();
  expect(box.getByRole('radio',{name:'Every employee of my sites'})).not.toBeChecked();
  expect(box.queryByRole('radio',{name:/ticked lines/})).toBeNull();
  expect(box.getByRole('checkbox',{name:/^Joining & Personal Details/})).toBeChecked();
  expect(box.getByRole('checkbox',{name:/^Bank Details/})).not.toBeChecked();
  // The PDF's pages are counted before the download.
  fireEvent.click(box.getByRole('radio',{name:/PDF \(A3\)/}));
  fireEvent.click(box.getByRole('button',{name:'Count the pages'}));
  expect(await box.findByText(/This PDF has/)).toHaveTextContent('1 page for 2 employees');
  fireEvent.click(box.getByRole('button',{name:'Download PDF (1 page)'}));
  await waitFor(()=>expect(files).toHaveLength(1));
  const url = fetchMock.mock.calls.map(call=>String(call[0])).find(value=>new URL(value).searchParams.has('export')) ?? '';
  expect(new URL(url).searchParams.toString()).toBe('site=WCL-SASTI&search=employee&export=1');
  const pdf = await pdfWords(files[0]);
  expect(pdf.startsWith('%PDF-1.4')).toBe(true);
  expect(pdf).toContain('Later & employee');
  expect(pdf).toContain('CMLL051');
  expect(pdf).toContain('AF-051');
  expect(pdf).not.toContain('BKID0000001');
  expect(pdf).not.toContain('(00456)');
  fireEvent.click(box.getByRole('button',{name:'Close'}));
  const ExcelJS=(await import('exceljs')).default;
  // Salary Details open: the Excel holds its own columns only.
  fireEvent.click(sections.getByRole('button',{name:/Salary Details/}));
  fireEvent.click(screen.getByRole('button',{name:'Export'}));
  box=within(screen.getByRole('dialog',{name:'Export Employee Master'}));
  fireEvent.click(box.getByRole('button',{name:'Download'}));
  await waitFor(()=>expect(files).toHaveLength(2),{timeout:5000});
  const salaryBook=new ExcelJS.Workbook();
  await salaryBook.xlsx.load(await files[1].arrayBuffer());
  const salarySheet=salaryBook.getWorksheet('Salary Details')!;
  // Line 1 names the tab over its columns; line 2 is the headings, in the tab's own order.
  expect([...new Set((salarySheet.getRow(1).values as unknown[]).filter(Boolean))]).toEqual(['Employee','Salary Details']);
  expect((salarySheet.getRow(2).values as unknown[]).filter(Boolean)).toEqual(['Serial No','EMPLOYEE ID','NAME','SITE / OFFICE','CAMP / NON-CAMP','MESS PLAN','SALARY SCHEME','SKILL','MONTHLY GROSS SALARY','NON-HPC FIXED SALARY']);
  expect(salarySheet.getRow(2).height).toBeLessThan(32);
  // Tick all: every tab's columns in one sheet, the file Import reads back. A single column can be left out.
  fireEvent.click(box.getByRole('button',{name:'Tick all'}));
  fireEvent.click(within(box.getByRole('group',{name:'Columns of Job & Posting Details'})).getByRole('checkbox',{name:'Weekly Off'}));
  fireEvent.click(box.getByRole('button',{name:'Download'}));
  await waitFor(()=>expect(files).toHaveLength(3),{timeout:5000});
  const book=new ExcelJS.Workbook();
  await book.xlsx.load(await files[2].arrayBuffer());
  const sheet=book.getWorksheet('Employee Master Report')!;
  expect(sheet.getRow(2).values).toEqual(expect.arrayContaining(['EMPLOYEE ID','A-FORM NO','BANK ACCOUNT NO','PAYMENT MODE','WORKING HOURS']));
  const headers=(sheet.getRow(2).values as unknown[]).map(String);
  // Employee Master's order: Employee ID, Name, Site, then tab by tab; a column a file never changes says so.
  expect(headers.slice(1,5)).toEqual(['Serial No','EMPLOYEE ID','NAME','SITE / OFFICE']);
  expect(headers).toContain('STATUS (NOT CHANGED BY UPLOAD)');
  expect(headers).toContain('REGION (NOT CHANGED BY UPLOAD)');
  const bandOf=(header:string)=>String(sheet.getRow(1).getCell(headers.indexOf(header)).value);
  expect([bandOf('A-FORM NO'),bandOf('WORKING HOURS'),bandOf('BANK ACCOUNT NO')]).toEqual(['Joining & Personal Details','Job & Posting Details','Bank Details']);
  expect(headers.indexOf('A-FORM NO')).toBeLessThan(headers.indexOf('WORKING HOURS'));
  expect(headers.indexOf('WORKING HOURS')).toBeLessThan(headers.indexOf('BANK ACCOUNT NO'));
  expect(headers).not.toContain('WEEKLY OFF');
  expect(headers.filter(header=>header==='A-FORM NO')).toHaveLength(1);
  expect(headers).not.toContain('NOMINEE NAME');
  // One sheet for each tab.
  fireEvent.click(box.getByRole('radio',{name:/one sheet for each tab/}));
  fireEvent.click(box.getByRole('button',{name:'Download'}));
  await waitFor(()=>expect(files).toHaveLength(4),{timeout:5000});
  const tabsBook=new ExcelJS.Workbook();
  await tabsBook.xlsx.load(await files[3].arrayBuffer());
  expect(tabsBook.worksheets.map(one=>one.name)).not.toContain('Other imported columns');
  expect(tabsBook.worksheets.map(one=>one.name)).toEqual(expect.arrayContaining(['Joining & Personal Details','Bank Details','Statutory & Licence']));
},20000);

// Owner, 23 Dec 2026 ("there are two bank details option also"): one Bank Details, the tab; the switch beside
// "Employee Master" and its own import are gone.
it('has one Bank Details, the tab, with the A-Form No., and no switch, bank import or Delete all',async()=>{
  vi.stubGlobal('fetch',vi.fn(async()=>Response.json({rows:[{id:'1',employeeId:'CMLL123',aFormNo:'AF-009',name:'Test Employee',site:'Sasti OB',bankName:'SBI',ifscCode:'SBIN0001234',accountNo:'00123',branch:'Nagpur'}],total:1,pageSize:50,sites:[],canImport:true})));
  render(<EmployeeMasterRegister grant={'a'.repeat(43)}/>);await screen.findByText('Test Employee');
  expect(screen.queryByLabelText('Employee Master reports')).toBeNull();
  expect(screen.getAllByRole('button',{name:/Bank Details/})).toHaveLength(1);
  fireEvent.click(screen.getByRole('button',{name:/Bank Details/}));
  expect(screen.getAllByRole('columnheader').map(header=>header.textContent)).toEqual(['Serial No','EMPLOYEE ID','A-FORM NO','NAME','BANK ACCOUNT NO','BANK NAME','IFSC CODE','BRANCH','ACTIONS']);
  for(const value of ['AF-009','SBI','SBIN0001234','00123','Nagpur'])expect(screen.getByRole('cell',{name:value})).toBeVisible();
  expect(screen.queryByLabelText('Import Bank Details Excel')).toBeNull();
  expect(screen.queryByLabelText('Import Bank Details from Excel')).toBeNull();
  // Delete all erased every employee without any OTP: gone (owner, 21 Dec 2026).
  expect(screen.queryByRole('button',{name:'Delete all'})).toBeNull();
});

/* Owner, 23 Dec 2026 ("most of the columns are duplicate … most of the data after importing from excel also has been
   not fetched"): a merged column sits on the tab the server names, a line with two values for it is marked, and Count filled lists where a column is blank. */
it('puts a merged column on its tab with the "2 values" mark, omits unmapped headings, and counts what is filled',async()=>{
  const sourceColumns=[{key:'UAN',label:'UAN',tab:'Statutory & Licence'},{key:'DLNUMBER',label:'DL Number',tab:'Statutory & Licence'},{key:'REMARK',label:'REMARK'}];
  const rows=[{id:'1',employeeId:'CMLL1',name:'Ram Sahu',site:'Sasti OB',sourceValues:{UAN:'101 · 202',REMARK:'Shifted'},sourceMulti:{UAN:2}},
    {id:'2',employeeId:'CMLL2',name:'Shyam Yadav',site:'Sasti OB',sourceValues:{UAN:'303'}}];
  vi.stubGlobal('fetch',vi.fn(async(url:string)=>Response.json(new URL(url).searchParams.has('export')?{complete:true,rows,sourceColumns}
    :{rows,sourceColumns,total:2,pageSize:50,sites:[],canImport:false})));
  render(<EmployeeMasterRegister grant={'a'.repeat(43)}/>);await screen.findByText('Ram Sahu');
  const sections=within(screen.getByLabelText('Employee Master detail sections'));
  expect(screen.queryByRole('columnheader',{name:'UAN'})).toBeNull();
  fireEvent.click(sections.getByRole('button',{name:/Statutory & Licence/}));
  expect(screen.getAllByRole('columnheader').map(header=>header.textContent)).toEqual(['Serial No','EMPLOYEE ID','NAME','UAN','DL NUMBER','ACTIONS']);
  expect(screen.getByText('2 values').closest('td')).toHaveTextContent('101 · 202');
  expect(screen.getAllByText(/values$/)).toHaveLength(1);
  expect(screen.queryByRole('columnheader',{name:'REMARK'})).toBeNull();
  fireEvent.click(screen.getByRole('button',{name:'Count filled'}));
  const filled=within(await screen.findByRole('group',{name:'Filled of the lines found'}));
  expect(filled.getByRole('button',{name:'UAN 2'})).toBeDisabled();
  expect(filled.getByRole('button',{name:'DL Number 0'})).toBeEnabled();
  // The empty column can be folded away; a click on a column lists the lines where it is blank.
  fireEvent.click(filled.getByLabelText(/Hide 1 empty column/));
  expect(screen.queryByRole('columnheader',{name:'DL NUMBER'})).toBeNull();
  fireEvent.click(filled.getByLabelText(/Hide 1 empty column/));
  fireEvent.click(screen.getByRole('button',{name:'DL Number 0'}));
  expect(await screen.findByRole('status',{name:'Column filters'})).toHaveTextContent('2 found');
  fireEvent.click(screen.getByRole('button',{name:'Clear column filters'}));
  expect(sections.queryByRole('button',{name:/Other imported columns/})).toBeNull();
});

it('gives an Edit action to employees who joined through HR Pulse',async()=>{
  vi.stubGlobal('fetch',vi.fn(async(url:string)=>{
    if (url.includes('/employee-master-register/joined-1')) return Response.json({name:'New Joiner',source:'joining',sources:[],fields:{employeeId:'CMLL22501',name:'New Joiner',designation:'Tipper Driver'}});
    return Response.json({rows:[
      {id:'employee-1',name:'Imported One',employeeId:'CMLL101',site:'Majri OB'},
      {id:'joined-1',name:'New Joiner',employeeId:'CMLL22501',site:'Majri OB',workingHours:'12 hours',source:'joining'},
    ],total:2,pageSize:50,sites:[{code:'WCL-MAJRI',label:'Majri OB'}],canImport:false});
  }));
  render(<EmployeeMasterRegister grant={'a'.repeat(43)}/>);
  expect(await screen.findByRole('button',{name:'Edit details for Imported One'})).toBeInTheDocument();
  expect(screen.getByRole('button',{name:'Edit details for New Joiner'})).toBeInTheDocument();
  expect(screen.queryByText('Joining form')).toBeNull();
  fireEvent.click(screen.getByRole('button',{name:'View details for New Joiner'}));
  expect(await screen.findByText(/Joined through HR Pulse: these are the joining form’s details\./)).toBeInTheDocument();
});

// Owner, 23 Dec 2026 (View of CMLL22921 showed nine lines): "it should show the block wise data"; preview
// Employee-View-Blocks-Preview.html, "Yes, build it". The blocks are the tabs and the values are the list's own.
it('View shows the details block wise, as the tabs of the list hold them',async()=>{
  const asked:string[]=[];
  vi.stubGlobal('fetch',vi.fn(async(url:string)=>{
    asked.push(url);
    if (url.includes('/asset-management/person')) return Response.json({assets:[{id:'a1',tag:'AST-0412',category:'Laptop',makeModel:'Sample Book 14',name:'',serial:'SN-1',issuedOn:'01-12-2026'}]});
    if (url.includes('/employee-master-register/line-1')) return Response.json({name:'Sample Driver',fields:{},sources:[{label:'Site workbook, row 214',fields:[['AADHAR NO','2222 3333 4444']]}]});
    return Response.json({rows:[{id:'line-1',name:'Sample Driver',employeeId:'CMLL88002',site:'Majri OB',designation:'Tipper Driver',status:'ACTIVE',contact:'9000000011',email:'',
      accountNo:'500012345678',bankName:'Sample Bank',ifscCode:'',branch:'',salaryScheme:'HPC',
      sourceValues:{AADHAARNO:'2222 3333 4444 · 2222 3333 4445',UAN:'100900800700',REMARK:'Shifted'},sourceMulti:{AADHAARNO:2}}],
      sourceColumns:[{key:'AADHAARNO',label:'Aadhaar No.',tab:'Joining & Personal Details'},{key:'PANNO',label:'PAN No.',tab:'Joining & Personal Details'},
        {key:'UAN',label:'UAN',tab:'Statutory & Licence'},{key:'REMARK',label:'REMARK'},{key:'RELAY2',label:'RELAY 2'}],
      total:1,pageSize:50,sites:[{code:'WCL-MAJRI',label:'Majri OB'}],canImport:false});
  }));
  render(<EmployeeMasterRegister grant={'a'.repeat(43)}/>);
  fireEvent.click(await screen.findByRole('button',{name:'View details for Sample Driver'}));
  const view=within(screen.getByRole('dialog',{name:'Sample Driver'}));
  const blocks=within(view.getByRole('group',{name:'Blocks'}));
  // The blocks are the tabs, in their order.
  expect(blocks.getAllByRole('button').map(button=>button.querySelector('span')?.textContent)).toEqual([...employeeMasterTabs]);
  // Joining & Personal opens first: the line's own details, then the tab's workbook columns; a blank is said.
  const personal=within(view.getByRole('region',{name:'Joining & Personal Details'}));
  expect(personal.getByText('2222 3333 4444 · 2222 3333 4445')).toBeVisible();
  expect(personal.getByText('2 values')).toBeVisible();
  expect(personal.getByText('PAN No.').nextElementSibling).toHaveTextContent('— not filled');
  fireEvent.click(personal.getByRole('button',{name:'Only missing'}));
  expect(personal.queryByText('9000000011')).toBeNull();
  expect(personal.getByText('PAN No.')).toBeVisible();
  fireEvent.click(blocks.getByRole('button',{name:/Bank Details/}));
  const bank=within(view.getByRole('region',{name:'Bank Details'}));
  // The switch stays as pressed from block to block.
  expect(bank.queryByText('500012345678')).toBeNull();
  fireEvent.click(bank.getByRole('button',{name:'All details'}));
  expect(bank.getByText('500012345678')).toBeVisible();
  expect(bank.getByText(/2 of 5 filled/)).toBeVisible();
  expect(blocks.queryByRole('button',{name:/Other imported columns/})).toBeNull();
  expect(view.queryByText(/As imported from Excel/)).toBeNull();
  // Assets are read only when the block is opened.
  expect(asked.some(url=>url.includes('/asset-management/person'))).toBe(false);
  fireEvent.click(blocks.getByRole('button',{name:/Assets/}));
  expect(await view.findByRole('cell',{name:'AST-0412'})).toBeVisible();
  // Edit opens the Edit window of the same person.
  fireEvent.click(view.getByRole('button',{name:'Edit'}));
  expect(screen.queryByRole('dialog',{name:'Sample Driver'})).toBeNull();
  await waitFor(()=>expect(asked.some(url=>url.endsWith('/employee-master-register/line-1?edit=1'))).toBe(true));
});

// Owner, 18 Dec 2026 (CMLL22675: Edit only said "This employee joined through HR Pulse…"): "give this edit option
// enabled in employee master", then "still unable to edit site office make everything editable in employee master".
// The dialog opens and saves on the joining form; only the Employee ID (and the Non-HPC fixed salary box) is greyed.
it('edits everything of an employee who joined through HR Pulse and has no Excel line',async()=>{
  let saved:unknown;
  const sites=[{code:'WCL-MAJRI',label:'Majri OB'},{code:'CMLL-CO',label:'Nagpur Corporate Office'}];
  vi.stubGlobal('fetch',vi.fn(async(url:string,options?:RequestInit)=>{
    if (options?.method==='PATCH') { saved=JSON.parse(String(options.body)); return Response.json({saved:true,joiningForm:['Designation *']}); }
    if (url.endsWith('?edit=1')) return Response.json({name:'New Joiner',version:7,siteCode:'WCL-MAJRI',sites,source:'joining',canRemove:false,
      fields:{employeeId:'CMLL22501',name:'New Joiner',designation:'Tipper Driver',status:'ACTIVE',salaryScheme:'HPC Rate (Govt daily wage)',skill:'1409'},sourceColumns:[],sourceValues:{},
      joined:{code:'CMLL22501',status:'ACTIVE',version:7},
      locked:{employeeId:'The Employee ID is the joining form\'s Employee Code, which cannot be changed.',fixedSalary:'The Non-HPC fixed salary of a joined employee is its Monthly Gross Salary: change that.'}});
    return Response.json({rows:[{id:'joined-1',name:'New Joiner',employeeId:'CMLL22501',site:'Majri OB',designation:'Tipper Driver',source:'joining'}],total:1,pageSize:50,sites,canImport:false});
  }));
  render(<EmployeeMasterRegister grant={'a'.repeat(43)}/>);
  fireEvent.click(await screen.findByRole('button',{name:'Edit details for New Joiner'}));
  expect(await screen.findByRole('note',{name:'Joined through HR Pulse'})).toHaveTextContent('Only the Employee ID cannot be changed');
  expect(screen.getByLabelText(/^Employee ID/)).toBeDisabled();
  expect(screen.getByLabelText(/^Non-HPC Fixed Salary/)).toBeDisabled();
  for (const label of [/^Salary Scheme/,/^Skill/,/^Monthly Gross Salary/,/^Status/,/^Weekly Off/,/^Camp \/ Non-Camp/,/^Leaving date/,/^Site \/ Office/]) expect(screen.getByLabelText(label)).toBeEnabled();
  expect(screen.queryByRole('region',{name:'Remove this line'})).toBeNull();
  fireEvent.change(screen.getByLabelText(/^Designation/),{target:{value:'Dumper Operator'}});
  fireEvent.change(screen.getByLabelText(/^Site \/ Office/),{target:{value:'CMLL-CO'}});
  fireEvent.change(screen.getByLabelText(/^Weekly Off/),{target:{value:'Monday'}});
  fireEvent.change(screen.getByLabelText(/^Status/),{target:{value:'LEFT'}});
  fireEvent.click(screen.getByRole('button',{name:'Save changes'}));
  await waitFor(()=>expect(saved).toEqual({version:7,joinedVersion:7,changes:{designation:'Dumper Operator',status:'LEFT',siteCode:'CMLL-CO',weeklyOff:'Monday'}}));
});

// Owner, 2 Dec 2026: "add camp/non-camp column in employee master", so the Mess Master reaches the salary of a person
// with no joining record.
it('shows Camp / Non-Camp as a column and edits it from a choice',async()=>{
  let saved:unknown;
  vi.stubGlobal('fetch',vi.fn(async(url:string,options?:RequestInit)=>{
    if (options?.method==='PATCH') { saved = JSON.parse(String(options.body)); return Response.json({saved:true}); }
    const sites = [{code:'WCL-MAJRI',label:'Majri OB'}];
    if (url.endsWith('?edit=1')) return Response.json({name:'Ram Kumar',version:2,siteCode:'WCL-MAJRI',sites,fields:{employeeId:'CMPL8812',accommodation:'NonCamp'},sourceColumns:[],sourceValues:{}});
    return Response.json({rows:[{id:'employee-1',name:'Ram Kumar',employeeId:'CMPL8812',site:'Majri OB',accommodation:'Non-Camp'}],total:1,pageSize:50,sites,canImport:false});
  }));
  render(<EmployeeMasterRegister grant={'a'.repeat(43)}/>);
  fireEvent.click(await screen.findByRole('button',{name:'Edit details for Ram Kumar'}));
  const dialog = screen.getByRole('dialog',{name:'Edit employee details'});
  const camp = await within(dialog).findByLabelText('Camp / Non-Camp (mess deduction)');
  expect(camp).toHaveValue('NonCamp');
  // Owner, 4 Dec 2026: Majri is not a mess-plan site; its ₹102.5 is the Non-Camp HPC rule.
  expect(within(dialog).queryByLabelText(/Mess Plan/)).toBeNull();
  const hint = within(dialog).getByRole('status',{name:'Mess deduction'});
  fireEvent.change(within(dialog).getByLabelText('Salary Scheme'),{target:{value:'HPC'}});
  expect(hint).toHaveTextContent('Mess deduction: ₹102.5 per day (Majri OB · NonCamp · HPC)');
  fireEvent.change(camp,{target:{value:''}});
  expect(hint).toHaveTextContent('Choose Camp / Non-Camp: at Majri OB (HPC) Camp ₹205 per day, Non-Camp ₹102.5 per day.');
  fireEvent.change(within(dialog).getByLabelText('Salary Scheme'),{target:{value:''}});
  fireEvent.change(camp,{target:{value:'Camp'}});
  fireEvent.click(within(dialog).getByRole('button',{name:'Save changes'}));
  expect(await screen.findByText('Employee details saved.')).toBeVisible();
  expect(saved).toMatchObject({version:2,changes:{accommodation:'Camp'}});
  const sections = within(screen.getByLabelText('Employee Master detail sections'));
  fireEvent.click(sections.getByRole('button',{name:/Salary Details/}));
  expect(await screen.findByRole('columnheader',{name:'CAMP / NON-CAMP'})).toBeVisible();
  expect(screen.getByText('Non-Camp')).toBeVisible();
});

// Owner, 2 Dec 2026: "add mess plan column in employee master" (Jayant, Dudhichua).
it('shows Mess Plan as a column and edits it from the Mess Master plans',async()=>{
  let saved:unknown;
  vi.stubGlobal('fetch',vi.fn(async(url:string,options?:RequestInit)=>{
    if (options?.method==='PATCH') { saved = JSON.parse(String(options.body)); return Response.json({saved:true}); }
    const sites = [{code:'NCL-JAYANT',label:'Jayant OB'}];
    if (url.endsWith('?edit=1')) return Response.json({name:'Shyam Lal',version:5,siteCode:'NCL-JAYANT',sites,fields:{employeeId:'CMPL9001',messPlan:'D113'},sourceColumns:[],sourceValues:{}});
    return Response.json({rows:[{id:'employee-1',name:'Shyam Lal',employeeId:'CMPL9001',site:'Jayant OB',messPlan:'D113 · ₹113 per day'}],total:1,pageSize:50,sites,canImport:false});
  }));
  render(<EmployeeMasterRegister grant={'a'.repeat(43)}/>);
  fireEvent.click(await screen.findByRole('button',{name:'Edit details for Shyam Lal'}));
  const dialog = screen.getByRole('dialog',{name:'Edit employee details'});
  const plan = await within(dialog).findByLabelText('Mess Plan');
  expect(plan).toHaveValue('D113');
  // Jayant is a mess-plan site: no Camp / Non-Camp box while it is blank.
  expect(within(dialog).queryByLabelText(/Camp \/ Non-Camp/)).toBeNull();
  expect(within(dialog).getByRole('status',{name:'Mess deduction'})).toHaveTextContent('Set Salary Scheme to HPC or NON-HPC');
  fireEvent.change(within(dialog).getByLabelText('Salary Scheme'),{target:{value:'HPC'}});
  expect(within(dialog).getByRole('status',{name:'Mess deduction'})).toHaveTextContent('Mess deduction: ₹113 per day (Jayant OB East · mess plan D113)');
  fireEvent.change(within(dialog).getByLabelText('Salary Scheme'),{target:{value:''}});
  expect(within(plan).getByRole('option',{name:'M500 · ₹500 per month (fixed)'})).toBeInTheDocument();
  fireEvent.change(plan,{target:{value:'M500'}});
  fireEvent.click(within(dialog).getByRole('button',{name:'Save changes'}));
  expect(await screen.findByText('Employee details saved.')).toBeVisible();
  expect(saved).toMatchObject({version:5,changes:{messPlan:'M500'}});
  fireEvent.click(within(screen.getByLabelText('Employee Master detail sections')).getByRole('button',{name:/Salary Details/}));
  expect(await screen.findByRole('columnheader',{name:'MESS PLAN'})).toBeVisible();
  expect(screen.getByText('D113 · ₹113 per day')).toBeVisible();
});

it('the redesign: status chips filter the page and the Export, Import opens its one window, and pages are numbered',async()=>{
  const sites=[{code:'WCL-SASTI',label:'Sasti OB'}];
  // The chips are groups (owner, 23 Dec 2026): Working, Left, Trial, Status not set.
  const statuses=[{key:'WORKING',label:'Working',count:120},{key:'LEFT',label:'Left',count:30},{key:'NOTSET',label:'Status not set',count:2}];
  const fetchMock=vi.fn(async(url:string)=>{
    const params=new URL(url).searchParams;
    if(params.has('export'))return Response.json({complete:true,rows:[{id:'e1',name:'Asha Verma',employeeId:'CMLL7',site:'Sasti OB',status:'LEFT'}]});
    const page=Number(params.get('page'));
    return Response.json({rows:[{id:`e${page}`,name:page===4?'Page Four':'Asha Verma',employeeId:'CMLL7',designation:'Fitter',site:'Sasti OB',status:params.get('status')==='LEFT'?'LEFT':'ACTIVE'}],
      total:params.get('status')==='LEFT'?30:152,pageSize:50,sites,canImport:true,statuses});
  });
  vi.stubGlobal('fetch',fetchMock);
  const files: Blob[] = [];
  vi.spyOn(URL,'createObjectURL').mockImplementation(blob=>{files.push(blob as Blob);return 'blob:pdf';});
  vi.spyOn(URL,'revokeObjectURL').mockImplementation(()=>undefined);
  render(<EmployeeMasterRegister grant={'a'.repeat(43)}/>);
  await screen.findByText('Asha Verma');
  expect(screen.getByText('Fitter · Sasti OB')).toBeVisible();
  // The title banner is no <header>: caliber-theme.css turns every header in .main into the 72 px top bar.
  const title=screen.getByRole('heading',{name:'Employee Master'});
  expect(title.closest('header')).toBeNull();
  expect(title.closest('.em-head')).not.toBeNull();
  expect(screen.getByText('ACTIVE',{selector:'.em-status'})).toBeVisible();
  expect(screen.getByText(/Showing/)).toHaveTextContent('Showing 1–50 of 152');
  // Pages: 1, 2, … 4 and Next; the last page asks the server for page 4.
  const pager=within(screen.getByLabelText('Employee pages'));
  expect(pager.getByRole('button',{name:'Page 1'})).toHaveAttribute('aria-current','page');
  expect(pager.getByRole('button',{name:'Previous'})).toBeDisabled();
  expect(pager.getAllByRole('button').map(button=>button.getAttribute('aria-label'))).toEqual(['Previous','Page 1','Page 2','Page 4','Next']);
  fireEvent.click(pager.getByRole('button',{name:'Page 4'}));
  expect(await screen.findByText('Page Four')).toBeVisible();
  expect(screen.getByText(/Showing/)).toHaveTextContent('Showing 151–152 of 152');
  await waitFor(()=>expect(fetchMock.mock.calls.some(([url])=>new URL(String(url)).searchParams.get('page')==='4')).toBe(true));
  // Chips: each status with its count; one chosen filters the page and is sent with Print/Export.
  const chips=within(await screen.findByRole('group',{name:'Filter by status'}));
  expect(chips.getAllByRole('button').map(button=>button.textContent)).toEqual(['All','Working120','Left30','Status not set2']);
  fireEvent.click(chips.getByRole('button',{name:/Left/}));
  await waitFor(()=>expect(screen.getByText(/Showing/)).toHaveTextContent('Showing 1–30 of 30'));
  const pageRead=fetchMock.mock.calls.map(([url])=>new URL(String(url))).at(-1)!;
  expect(pageRead.searchParams.get('status')).toBe('LEFT');
  expect(pageRead.searchParams.get('page')).toBe('1');
  expect(chips.getByRole('button',{name:/Left/})).toHaveAttribute('aria-pressed','true');
  fireEvent.click(screen.getByRole('button',{name:'Export'}));
  const box=within(screen.getByRole('dialog',{name:'Export Employee Master'}));
  expect(box.getByRole('radio',{name:/As filtered now: 30 employees.*Status Left/})).toBeChecked();
  fireEvent.click(box.getByRole('radio',{name:/PDF \(A3\)/}));
  fireEvent.click(box.getByRole('button',{name:'Count the pages'}));
  fireEvent.click(await box.findByRole('button',{name:/^Download PDF/}));
  await waitFor(()=>expect(files).toHaveLength(1));
  fireEvent.click(box.getByRole('button',{name:'Close'}));
  const exportRead=fetchMock.mock.calls.map(([url])=>new URL(String(url))).find(url=>url.searchParams.has('export'))!;
  expect(exportRead.searchParams.toString()).toBe('site=&search=&export=1&status=LEFT');
  const pdf=await pdfWords(files[0]);
  expect(pdf).toContain('Status Left');
  expect(pdf).toContain('0.322 0.180 0.565 rg');
  // One Import button: no menu of file kinds, one window of four steps.
  fireEvent.click(screen.getByRole('button',{name:'Import'}));
  expect(screen.queryByRole('menu')).toBeNull();
  const importBox=within(screen.getByRole('dialog',{name:'Import employees from Excel'}));
  expect(within(importBox.getByRole('list',{name:'Steps'})).getAllByRole('listitem').map(step=>step.textContent)).toEqual(['1Choose file','2Columns','3Check lines','4Done']);
  expect(importBox.getByRole('button',{name:'Next'})).toBeDisabled();
  expect(importBox.getByRole('button',{name:'Download current data, to correct'})).toBeEnabled();
  fireEvent.click(importBox.getByRole('button',{name:'Cancel'}));
  expect(screen.queryByRole('dialog',{name:'Import employees from Excel'})).toBeNull();
  // Clear puts the chips, site and search back.
  fireEvent.click(screen.getByRole('button',{name:'Clear'}));
  await waitFor(()=>expect(screen.getByText(/Showing/)).toHaveTextContent('Showing 1–50 of 152'));
  expect(fetchMock.mock.calls.map(([url])=>new URL(String(url))).at(-1)!.searchParams.has('status')).toBe(false);
},15000);

// Owner, 17 Dec 2026, Bansh Kumar Patel (CMPL18535 in the list, CMLL18535 in View and Edit), "Option 1": a line listed with
// a joined employee shows the joining form's details in Edit, greys what only the form's own screens change, and says the
// joining form's details are saved on the joining form (the server checks its version too).
it('Edit of a line listed with a joined employee greys the joining form\'s own fields and sends its version',async()=>{
  let saved:Record<string,unknown>|undefined;
  const sites=[{code:'NCL-DUDE',label:'Dudhichua OB East'}];
  vi.stubGlobal('fetch',vi.fn(async(url:string,options?:RequestInit)=>{
    if (options?.method==='PATCH') { saved = JSON.parse(String(options.body)); return Response.json({saved:true,joiningForm:['Designation *']}); }
    if (url.endsWith('?edit=1')) return Response.json({name:'Bansh Kumar Patel',version:3,siteCode:'NCL-DUDE',sites,
      fields:{employeeId:'CMLL18535',designation:'Water tanker driver',status:'ACTIVE',salaryScheme:'HPC'},sourceColumns:[],sourceValues:{},
      joined:{code:'CMLL18535',status:'ACTIVE',version:4},
      locked:{employeeId:'The Employee ID is the joining form\'s Employee Code, which cannot be changed.',status:'Status of a joined employee changes through the exit, not here.',
        salaryScheme:'Change the salary under Update Existing Employee › Salary Details.',siteCode:'A site move of a joined employee is an Employee Transfer.'}});
    return Response.json({rows:[{id:'employee-1',name:'Bansh Kumar Patel',employeeId:'CMLL18535',site:'Dudhichua OB East'}],total:1,pageSize:50,sites,canImport:false});
  }));
  render(<EmployeeMasterRegister grant={'a'.repeat(43)}/>);
  fireEvent.click(await screen.findByRole('button',{name:'Edit details for Bansh Kumar Patel'}));
  const dialog = screen.getByRole('dialog',{name:'Edit employee details'});
  expect(await within(dialog).findByRole('note',{name:'Joined through HR Pulse'})).toHaveTextContent('joining form CMLL18535, ACTIVE');
  expect(within(dialog).getByLabelText(/^Employee ID/)).toBeDisabled();
  expect(within(dialog).getByLabelText(/^Employee ID/)).toHaveValue('CMLL18535');
  expect(within(dialog).getByLabelText(/^Status/)).toBeDisabled();
  expect(within(dialog).getByLabelText(/^Salary Scheme/)).toBeDisabled();
  expect(within(dialog).getByLabelText('Site / Office')).toBeDisabled();
  const designation = within(dialog).getByLabelText('Designation (joining form)');
  expect(designation).toBeEnabled();
  fireEvent.change(designation,{target:{value:'Tipper driver'}});
  fireEvent.click(within(dialog).getByRole('button',{name:'Save changes'}));
  await waitFor(()=>expect(saved).toEqual({version:3,joinedVersion:4,changes:{designation:'Tipper driver'}}));
});

/* 26 Dec 2026: "add employee status column in Employee Master also". */
it('shows the automatic Employee Status beside Status on Joining & Personal Details, and says when it was not read',async()=>{
  vi.stubGlobal('fetch',vi.fn(async()=>Response.json({
    rows:[{id:'e1',name:'Away Person',employeeId:'CMLL001',site:'Majri OB',status:'ACTIVE',employeeStatus:'Leave · 42 days'},{id:'e2',name:'Gone Person',employeeId:'CMLL002',site:'Majri OB',status:'LEFT',employeeStatus:''}],
    total:2,pageSize:50,sites:[{code:'WCL-MAJRI',label:'Majri OB'}],canImport:false,employeeStatusRead:false,
  })));
  render(<EmployeeMasterRegister grant={'a'.repeat(43)}/>);
  await screen.findByText('Away Person');
  const heads=screen.getAllByRole('columnheader').map(cell=>cell.textContent);
  expect(heads.indexOf('EMPLOYEE STATUS')).toBe(heads.indexOf('STATUS')+1);
  expect(screen.getByText('Leave · 42 days')).toHaveClass('em-status','tone-warn');
  expect(screen.getByRole('status',{name:'Employee Status'})).toHaveTextContent(/not read/i);
});

/* 26 Dec 2026: "add Leave / Inactive chip in Employee Master also". */
it('has Leave and Inactive chips of the Employee Status beside the Status chips; a chip asks its list and All clears it',async()=>{
  const asked:string[]=[];
  vi.stubGlobal('fetch',vi.fn(async(input:RequestInfo|URL)=>{asked.push(String(input));return Response.json({
    rows:[{id:'e1',name:'Away Person',employeeId:'CMLL001',site:'Majri OB',status:'ACTIVE',employeeStatus:'Leave · 42 days'}],
    total:1,pageSize:50,sites:[{code:'WCL-MAJRI',label:'Majri OB'}],canImport:false,statuses:[{key:'ACTIVE',label:'Working',count:9}],
    employeeStatuses:[{key:'Leave',label:'Employee Status: Leave',count:4},{key:'Inactive',label:'Employee Status: Inactive',count:2}],
  });}));
  render(<EmployeeMasterRegister grant={'a'.repeat(43)}/>);
  await screen.findByText('Away Person');
  const chips=screen.getByRole('group',{name:'Filter by status'});
  expect(within(chips).getAllByRole('button').map(button=>button.textContent)).toEqual(['All','Working9','Employee Status: Leave4','Employee Status: Inactive2']);
  fireEvent.click(within(chips).getByRole('button',{name:/Employee Status: Leave/}));
  await waitFor(()=>expect(asked.some(url=>url.includes('employeeStatus=Leave'))).toBe(true));
  expect(within(chips).getByRole('button',{name:/Employee Status: Leave/})).toHaveAttribute('aria-pressed','true');
  expect(screen.getByText(/Employee Status Leave/)).toBeInTheDocument();
  fireEvent.click(within(chips).getByRole('button',{name:'All'}));
  await waitFor(()=>expect(asked.at(-1)).not.toContain('employeeStatus'));
});

/* 26 Dec 2026: "add the same mandatory rule on Employee Master Edit also". Starred and listed only; Save is never stopped by it. */
it('Edit stars the mandatory boxes of the Column Status file and names the blank ones, without stopping Save',async()=>{
  const patched:unknown[]=[];
  vi.stubGlobal('fetch',vi.fn(async(url:string,options?:RequestInit)=>{
    if (options?.method==='PATCH') {patched.push(JSON.parse(String(options.body)));return Response.json({saved:true});}
    const sites=[{code:'WCL-SASTI',label:'Sasti OB'}];
    if (url.endsWith('?edit=1')) return Response.json({name:'Blank Person',version:2,siteCode:'WCL-SASTI',sites,fields:{employeeId:'CMLL009',designation:'',contact:'9876543210',bankName:''},
      sourceColumns:[{key:'UAN',label:'UAN'},{key:'RESIDENT',label:'Resident'},{key:'PANNO',label:'PAN No.'}],sourceValues:{UAN:'',RESIDENT:'LOCAL',PANNO:''},
      mandatory:[{label:'Designation',keys:['designation'],also:[]},{label:'Mobile number',keys:['contact','source:MOBILE'],also:[]},{label:'UAN',keys:['source:UAN'],also:[]},
        {label:'Bank name',keys:['bankName'],also:[]},{label:'Local / Non-local',keys:['source:LOCALNONLOCAL'],also:['source:RESIDENT']},{label:'District',keys:['source:DIST'],also:[]}]});
    return Response.json({rows:[{id:'e9',name:'Blank Person',employeeId:'CMLL009',site:'Sasti OB'}],total:1,pageSize:50,sites,canImport:false});
  }));
  render(<EmployeeMasterRegister grant={'a'.repeat(43)}/>);
  fireEvent.click(await screen.findByRole('button',{name:'Edit details for Blank Person'}));
  const dialog=screen.getByRole('dialog',{name:'Edit employee details'});
  const blank=()=>within(dialog).getByRole('status',{name:'Mandatory boxes still blank'}).textContent;
  await within(dialog).findByLabelText(/^Designation/);
  // Blank: Designation, UAN and Bank name. Mobile is filled; Local / Non-local is read from Resident; District has no box here.
  expect(blank()).toContain('Mandatory boxes still blank (3): Designation, UAN, Bank name');
  const starOf=(label:RegExp)=>within(dialog).getByLabelText(label).closest('label')!.querySelector('.req');
  expect(starOf(/^Designation/)).toBeTruthy();expect(starOf(/^UAN/)).toBeTruthy();expect(starOf(/^Contact/)).toBeTruthy();
  expect(starOf(/^PAN No\./)).toBeNull();expect(starOf(/^Resident/)).toBeNull();
  fireEvent.change(within(dialog).getByLabelText(/^Designation/),{target:{value:'Helper'}});
  expect(blank()).toContain('(2): UAN, Bank name');
  // Save goes through with mandatory boxes still blank.
  fireEvent.click(within(dialog).getByRole('button',{name:'Save changes'}));
  await waitFor(()=>expect(patched).toEqual([{version:2,changes:{designation:'Helper'}}]));
});

/* 26 Dec 2026: "make Category in Edit ask for one of the four skills". */
it('Edit asks Category of an Excel line as one of the four skills; a joined employee is judged by the Skill box',async()=>{
  const patched:unknown[]=[];let joined=false;
  vi.stubGlobal('fetch',vi.fn(async(url:string,options?:RequestInit)=>{
    if (options?.method==='PATCH') {patched.push(JSON.parse(String(options.body)));return Response.json({saved:true});}
    const sites=[{code:'WCL-SASTI',label:'Sasti OB'}],mandatory=[{label:'Category',skill:true,keys:['category'],also:[]}];
    if (url.endsWith('?edit=1')) return Response.json(joined
      ?{name:'Form Person',version:1,siteCode:'WCL-SASTI',sites,fields:{employeeId:'CMLL010',category:'Driver',skill:''},mandatory,joined:{code:'CMLL010',status:'ACTIVE',version:3}}
      :{name:'Line Person',version:2,siteCode:'WCL-SASTI',sites,fields:{employeeId:'CMLL009',category:'Contract'},mandatory});
    return Response.json({rows:[{id:'e9',name:joined?'Form Person':'Line Person',employeeId:'CMLL009',site:'Sasti OB'}],total:1,pageSize:50,sites,canImport:false});
  }));
  const {unmount}=render(<EmployeeMasterRegister grant={'a'.repeat(43)}/>);
  fireEvent.click(await screen.findByRole('button',{name:'Edit details for Line Person'}));
  let dialog=screen.getByRole('dialog',{name:'Edit employee details'});
  const blank=()=>within(dialog).queryByRole('status',{name:'Mandatory boxes still blank'})?.textContent??'';
  const box=await within(dialog).findByLabelText(/^Category \(skill\)/) as HTMLSelectElement;
  // "Contract" is on record but is no skill: shown, asked again, and Category is still blank.
  expect([...box.options].map(option=>option.textContent)).toEqual(['Not set','Contract – not one of the four: choose it here','Highly Skilled','Skilled','Semi-skilled','Unskilled']);
  expect(box.value).toBe('Contract');expect(blank()).toContain('(1): Category');
  fireEvent.change(box,{target:{value:'Skilled'}});
  expect(blank()).toBe('');
  fireEvent.click(within(dialog).getByRole('button',{name:'Save changes'}));
  await waitFor(()=>expect(patched).toEqual([{version:2,changes:{category:'Skilled'}}]));
  unmount();
  // A joined employee: the Category box is the form's Employee Category and stays a typed box; the skill is the Skill box.
  joined=true;
  render(<EmployeeMasterRegister grant={'a'.repeat(43)}/>);
  fireEvent.click(await screen.findByRole('button',{name:'Edit details for Form Person'}));
  dialog=screen.getByRole('dialog',{name:'Edit employee details'});
  const typed=await within(dialog).findByLabelText(/^Category/) as HTMLInputElement;
  expect(typed.tagName).toBe('INPUT');expect(typed.value).toBe('Driver');
  expect(blank()).toContain('(1): Category');
  fireEvent.change(within(dialog).getByLabelText(/^Skill/),{target:{value:'C'}});
  expect(blank()).toBe('');
});
