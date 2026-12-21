import {fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import {afterEach,expect,it,vi} from 'vitest';
import EmployeeMasterRegister from './EmployeeMasterRegister';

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

it('freezes only Employee ID while Serial No, Name and Actions remain movable',async()=>{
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
  expect(screen.getByRole('columnheader',{name:'ACTIONS'})).not.toHaveClass('em-pin-end');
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

// Owner, 23 Nov 2026: an employee is created, edited and deleted only in HR Pulse.
it('removes a line only after a reason and a second yes',async()=>{
  let removed = false;
  const sites = [{code:'WCL-SASTI',label:'Sasti OB'}];
  const fetchMock = vi.fn(async(url:string,options?:RequestInit)=>{
    if (options?.method==='POST') {
      expect(url).toMatch(/\/employee-master-register\/employee-1\/remove$/);
      expect(JSON.parse(String(options.body))).toEqual({version:4,reason:'Duplicate line'});
      removed = true;
      return Response.json({removed:true});
    }
    if (url.endsWith('?edit=1')) return Response.json({name:'Sample twice',version:4,siteCode:'WCL-SASTI',sites,fields:{employeeId:'CMLL001'},canRemove:true});
    return Response.json({rows:removed?[]:[{id:'employee-1',name:'Sample twice',employeeId:'CMLL001',site:'Sasti OB'}],total:removed?0:1,pageSize:50,sites,canImport:true});
  });
  vi.stubGlobal('fetch',fetchMock);
  render(<EmployeeMasterRegister grant={'a'.repeat(43)}/>);
  fireEvent.click(await screen.findByRole('button',{name:'Edit details for Sample twice'}));
  const dialog = screen.getByRole('dialog',{name:'Edit employee details'});
  const reason = await within(dialog).findByLabelText('Why it is removed');
  const start = within(dialog).getByRole('button',{name:'Remove this line'});
  expect(start).toBeDisabled();
  fireEvent.change(reason,{target:{value:'Duplicate line'}});
  fireEvent.click(start);
  expect(within(dialog).getByText('Remove Sample twice (CMLL001) from Employee Master?')).toBeVisible();
  expect(fetchMock.mock.calls.some(([,options])=>options?.method==='POST')).toBe(false);
  fireEvent.click(within(dialog).getByRole('button',{name:'Yes, remove'}));
  expect(await screen.findByText('The line was removed from Employee Master.')).toBeVisible();
  await waitFor(()=>expect(screen.queryByRole('button',{name:'Edit details for Sample twice'})).toBeNull());
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('saves the leaving date, and shows no Remove to a login that may not remove',async()=>{
  const sent:unknown[] = [];
  const sites = [{code:'WCL-SASTI',label:'Sasti OB'}];
  vi.stubGlobal('fetch',vi.fn(async(url:string,options?:RequestInit)=>{
    if (options?.method==='PATCH') {
      sent.push(JSON.parse(String(options.body)));
      return Response.json({saved:true});
    }
    if (url.endsWith('?edit=1')) return Response.json({name:'Sample left',version:4,siteCode:'WCL-SASTI',sites,fields:{employeeId:'CMLL002',status:'LEFT'},canRemove:false});
    return Response.json({rows:[{id:'employee-2',name:'Sample left',employeeId:'CMLL002',site:'Sasti OB'}],total:1,pageSize:50,sites,canImport:false});
  }));
  render(<EmployeeMasterRegister grant={'a'.repeat(43)}/>);
  fireEvent.click(await screen.findByRole('button',{name:'Edit details for Sample left'}));
  const dialog = screen.getByRole('dialog',{name:'Edit employee details'});
  const date = await within(dialog).findByLabelText('Leaving date (when Status is LEFT)');
  expect(within(dialog).queryByRole('button',{name:'Remove this line'})).toBeNull();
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
      sourceColumns:[{key:'PAYMENTMODE',label:'Payment Mode'}],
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
  // The eight sections of Update Existing Employee, then Assets (owner, 15 Dec 2026).
  expect(sections.getAllByRole('button')).toHaveLength(9);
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
  for(const section of sections.getAllByRole('button').slice(4,8)){
    fireEvent.click(section);
    expect(screen.getByRole('columnheader',{name:'EMPLOYEE ID'})).toBeVisible();
    expect(screen.getByRole('columnheader',{name:'NAME'})).toBeVisible();
  }
  fireEvent.change(screen.getByLabelText('Site'),{target:{value:'WCL-SASTI'}});
  fireEvent.change(screen.getByRole('searchbox'),{target:{value:'employee'}});
  fireEvent.click(screen.getByRole('button',{name:'Search'}));
  // Pulse's Print/Export menu (owner, 1 Dec 2026), over every line of the site and search; it prints the open section
  // (owner, 3 Dec 2026), and "Download all sections (Excel)" keeps every column.
  fireEvent.click(sections.getByRole('button',{name:/Joining & Personal Details/}));
  const download = screen.getByRole('button',{name:'Print/Export'});
  await waitFor(()=>expect(download).toBeEnabled());
  expect(screen.getByRole('button',{name:'Actions'})).toBeEnabled();
  fireEvent.click(download);
  const formats = screen.getByRole('menu',{name:'Employee Master – Joining & Personal Details export options'});
  expect(within(formats).getAllByRole('menuitem').map(button=>button.textContent)).toEqual(['Download as PDF','Download as Excel','Download all sections (Excel)','Smart Print']);
  fireEvent.keyDown(document,{key:'Escape'});
  expect(download).toHaveFocus();
  expect(download).toHaveAttribute('aria-expanded','false');
  fireEvent.click(download);
  fireEvent.click(screen.getByRole('menuitem',{name:'Download as PDF'}));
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
  const ExcelJS=(await import('exceljs')).default;
  // Salary Details downloads its own columns only.
  fireEvent.click(sections.getByRole('button',{name:/Salary Details/}));
  fireEvent.click(screen.getByRole('button',{name:'Print/Export'}));
  fireEvent.click(screen.getByRole('menuitem',{name:'Download as Excel'}));
  await waitFor(()=>expect(files).toHaveLength(2),{timeout:5000});
  const salaryBook=new ExcelJS.Workbook();
  await salaryBook.xlsx.load(await files[1].arrayBuffer());
  const salarySheet=salaryBook.getWorksheet('Salary Details')!;
  expect((salarySheet.getRow(1).values as unknown[]).filter(Boolean)).toEqual(['Serial No','EMPLOYEE ID','NAME','SITE / OFFICE','CAMP / NON-CAMP','MESS PLAN','SALARY SCHEME','SKILL','MONTHLY GROSS SALARY','NON-HPC FIXED SALARY']);
  fireEvent.click(screen.getByRole('button',{name:'Print/Export'}));
  fireEvent.click(screen.getByRole('menuitem',{name:'Download all sections (Excel)'}));
  await waitFor(()=>expect(files).toHaveLength(3),{timeout:5000});
  const book=new ExcelJS.Workbook();
  await book.xlsx.load(await files[2].arrayBuffer());
  const sheet=book.getWorksheet('Employee Master Report')!;
  expect(sheet.getRow(1).values).toEqual(expect.arrayContaining(['EMPLOYEE ID','A-FORM NO','BANK ACCOUNT NO','PAYMENT MODE','NOMINEE NAME']));
  const headers=(sheet.getRow(1).values as unknown[]).map(String);
  expect(sheet.getRow(2).getCell(headers.indexOf('NOMINEE NAME')).value).toBe('Parent One');
},15000);

it('imports with filter: shows the file first, lists lines it cannot place, and sends only the lines shown and ticked',async()=>{
  const {utils,write}=await import('xlsx');
  const sites=[{code:'WCL-GAURI',label:'Gauri Pauni OB 2nd'},{code:'NCL-JAYANT',label:'Jayant OB'}];
  const existing={id:'old',name:'Existing',employeeId:'0001',site:'Jayant OB'};
  const posts: {rows:{siteCode:string;employeeId:string}[]}[]=[];
  vi.stubGlobal('fetch',vi.fn(async(url:string,options?:RequestInit)=>{
    if(options?.method==='POST'){
      const body=JSON.parse(String(options.body));
      posts.push(body);
      return Response.json({inserted:body.rows.length,alreadyImported:0});
    }
    if(new URL(url).searchParams.has('export'))return Response.json({complete:true,rows:[existing]});
    return Response.json({rows:[existing],total:1,pageSize:50,sites,canImport:true});
  }));
  render(<EmployeeMasterRegister grant={'a'.repeat(43)}/>);
  await screen.findByText('Existing');
  fireEvent.change(screen.getByLabelText('Site'),{target:{value:'NCL-JAYANT'}});
  const picker=screen.getByLabelText('Import HR employee data');
  await waitFor(()=>expect(picker).toBeEnabled());
  const book=utils.book_new();
  utils.book_append_sheet(book,utils.aoa_to_sheet([
    ['Employee ID','Name','Site / Office','Department'],['0001','Existing','Jayant OB','Mining'],
    ['0002','Employee Two','Gauri Pouni','Mining'],['0003','Employee Three','NCL-JAYANT','Workshop'],
    ['0004','Employee Four','Unlisted site','Mining'],
  ]),'Employees');
  const file=Object.assign(new File([],'employees.xlsx'),{arrayBuffer:async()=>write(book,{type:'array',bookType:'xlsx'})});
  fireEvent.change(picker,{target:{files:[file]}});

  // Nothing is saved before HR looks at the lines.
  const dialog=await screen.findByRole('dialog',{name:'Import with filter: Employee Master'});
  expect(posts).toHaveLength(0);
  expect(within(dialog).getByText('1 line is already in Employee Master and left out.')).toBeVisible();
  expect(within(dialog).getByText('1 line cannot be imported and is left out')).toBeInTheDocument();
  expect(within(dialog).getByText('Employees row 5')).toBeInTheDocument();
  expect(within(dialog).getByRole('cell',{name:'Gauri Pauni OB 2nd'})).toBeVisible();
  expect(within(dialog).getByRole('button',{name:'Import 2 lines'})).toBeEnabled();

  // Filter: Site / Office is one of Gauri Pauni OB 2nd.
  fireEvent.click(within(dialog).getByRole('button',{name:'Add filter'}));
  fireEvent.change(within(dialog).getByRole('combobox',{name:'Column'}),{target:{value:'site'}});
  fireEvent.click(within(dialog).getByRole('button',{name:'Choose values…'}));
  fireEvent.click(screen.getByRole('checkbox',{name:/Gauri Pauni OB 2nd/}));
  fireEvent.click(screen.getByRole('button',{name:'Done'}));
  expect(within(dialog).queryByRole('cell',{name:'Employee Three'})).toBeNull();
  // Unticking and ticking a line again.
  const line=within(dialog).getByRole('checkbox',{name:'Import 0002 Employee Two'});
  fireEvent.click(line);
  expect(within(dialog).getByRole('button',{name:'Import 0 lines'})).toBeDisabled();
  fireEvent.click(line);
  fireEvent.click(within(dialog).getByRole('button',{name:'Import 1 line'}));

  expect(await screen.findByText('1 entries added. 1 already imported. 1 left out by the filters. 1 could not be read.')).toBeVisible();
  expect(screen.queryByRole('dialog',{name:'Import with filter: Employee Master'})).toBeNull();
  expect(posts).toHaveLength(1);
  expect(posts[0].rows.map(({siteCode,employeeId})=>[siteCode,employeeId])).toEqual([['WCL-GAURI','0002']]);
});

it('shows site in Bank Details, imports its Excel form, and lets an all-sites admin delete every employee',async()=>{
  const {utils,write}=await import('xlsx');const posts:unknown[]=[];
  vi.stubGlobal('fetch',vi.fn(async(url:string,options?:RequestInit)=>{
    if(options?.method==='POST'){posts.push(JSON.parse(String(options.body)));return Response.json(url.endsWith('/delete-all')?{removed:8849}:{updated:1});}
    return Response.json({rows:[{id:'1',employeeId:'CMLL123',aFormNo:'AF-009',name:'Test Employee',site:'Sasti OB',bankName:'SBI',ifscCode:'SBIN0001234',accountNo:'00123',branch:'Nagpur'}],total:1,pageSize:50,sites:[],canImport:true});
  }));
  render(<EmployeeMasterRegister grant={'a'.repeat(43)}/>);await screen.findByText('Test Employee');
  fireEvent.click(screen.getByRole('button',{name:'Bank Details'}));
  expect(screen.getAllByRole('columnheader').map(header=>header.textContent)).toEqual(['Serial No','EMPLOYEE ID','A-FORM NO','NAME','SITE / OFFICE','BANK NAME','IFSC CODE','ACCOUNT NO','BRANCH']);
  expect(screen.getByText('Sasti OB')).toBeVisible();
  expect(screen.queryByRole('columnheader',{name:'DETAILS'})).toBeNull();
  const book=utils.book_new();utils.book_append_sheet(book,utils.aoa_to_sheet([
    ['Serial No','EMPLOYEE ID','A-FORM NO','NAME','BANK NAME','IFSC CODE','ACCOUNT NO','BRANCH'],[1,'CMLL123','AF-009','Test Employee','SBI','SBIN0001234','00123','Nagpur'],
  ]),'Bank Details');
  const file=Object.assign(new File([],'bank-details.xlsx'),{arrayBuffer:async()=>write(book,{type:'array',bookType:'xlsx'})});
  fireEvent.change(screen.getByLabelText('Import Bank Details Excel'),{target:{files:[file]}});
  const preview=await screen.findByRole('dialog',{name:'Import with filter: Bank Details'});
  expect(posts).toHaveLength(0);
  fireEvent.click(within(preview).getByRole('button',{name:'Import 1 line'}));
  expect(await screen.findByText('1 employee bank detail updated.')).toBeVisible();
  expect(posts).toEqual([{rows:[{employeeId:'CMLL123',aFormNo:'AF-009',name:'Test Employee',bankName:'SBI',ifscCode:'SBIN0001234',accountNo:'00123',branch:'Nagpur'}]}]);
  vi.spyOn(window,'prompt').mockReturnValue('DELETE ALL');
  fireEvent.click(screen.getByRole('button',{name:'Delete all'}));
  expect(await screen.findByText('8,849 employee records permanently deleted.')).toBeVisible();
  expect(posts.at(-1)).toEqual({confirmation:'DELETE ALL'});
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
  expect(await screen.findByText(/Joined through HR Pulse\. The full record is under Corporate \/ HO or OB \/ COAL › Update Existing Employee\./)).toBeInTheDocument();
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

it('the redesign: status chips filter the page and Print/Export, Import ▾ opens each import, and pages are numbered',async()=>{
  const sites=[{code:'WCL-SASTI',label:'Sasti OB'}];
  const statuses=[{key:'ACTIVE',label:'ACTIVE',count:120},{key:'AUTHORISED',label:'AUTHORISED',count:30},{key:'-',label:'No status',count:2}];
  const fetchMock=vi.fn(async(url:string)=>{
    const params=new URL(url).searchParams;
    if(params.has('export'))return Response.json({complete:true,rows:[{id:'e1',name:'Asha Verma',employeeId:'CMLL7',site:'Sasti OB',status:'AUTHORISED'}]});
    const page=Number(params.get('page'));
    return Response.json({rows:[{id:`e${page}`,name:page===4?'Page Four':'Asha Verma',employeeId:'CMLL7',designation:'Fitter',site:'Sasti OB',status:params.get('status')==='AUTHORISED'?'AUTHORISED':'ACTIVE'}],
      total:params.get('status')==='AUTHORISED'?30:152,pageSize:50,sites,canImport:true,statuses});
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
  expect(chips.getAllByRole('button').map(button=>button.textContent)).toEqual(['All','ACTIVE120','AUTHORISED30','No status2']);
  fireEvent.click(chips.getByRole('button',{name:/AUTHORISED/}));
  await waitFor(()=>expect(screen.getByText(/Showing/)).toHaveTextContent('Showing 1–30 of 30'));
  const pageRead=fetchMock.mock.calls.map(([url])=>new URL(String(url))).at(-1)!;
  expect(pageRead.searchParams.get('status')).toBe('AUTHORISED');
  expect(pageRead.searchParams.get('page')).toBe('1');
  expect(chips.getByRole('button',{name:/AUTHORISED/})).toHaveAttribute('aria-pressed','true');
  fireEvent.click(screen.getByRole('button',{name:'Print/Export'}));
  fireEvent.click(screen.getByRole('menuitem',{name:'Download as PDF'}));
  await waitFor(()=>expect(files).toHaveLength(1));
  const exportRead=fetchMock.mock.calls.map(([url])=>new URL(String(url))).find(url=>url.searchParams.has('export'))!;
  expect(exportRead.searchParams.toString()).toBe('site=&search=&export=1&status=AUTHORISED');
  const pdf=await pdfWords(files[0]);
  expect(pdf).toContain('Status AUTHORISED');
  expect(pdf).toContain('0.322 0.180 0.565 rg');
  // Import ▾ lists the imports and opens the chosen one's file picker; the file boxes are no longer on the page.
  const picker=screen.getByLabelText('Update Working Hours from Excel') as HTMLInputElement;
  const opened=vi.spyOn(picker,'click').mockImplementation(()=>undefined);
  fireEvent.click(screen.getByRole('button',{name:'Import'}));
  const menu=within(screen.getByRole('menu',{name:'Import from Excel'}));
  expect(menu.getAllByRole('menuitem').map(item=>item.querySelector('b')?.textContent)).toEqual(['Add employees from Excel','Update working hours','Update details from Excel']);
  fireEvent.click(menu.getByRole('menuitem',{name:/Update working hours/}));
  expect(opened).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole('menu',{name:'Import from Excel'})).toBeNull();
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
