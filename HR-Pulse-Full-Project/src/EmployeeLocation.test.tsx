// Form tests exercise file controls without starting the separate OCR engine.
vi.mock('./paddleOcr',()=>({readPaddlePasses:vi.fn(async()=>({text:'',warning:''})),readPaddleText:vi.fn(async()=>'')}));
import {read,utils} from 'xlsx';
import {download,downloadBlob,parseCsv} from './api';
import {employeeUpdateSections} from './employeeUpdateSections';
vi.mock('./api',async importOriginal=>({...await importOriginal<typeof import('./api')>(),download:vi.fn(),downloadBlob:vi.fn()}));
import {act,fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import {describe,expect,it,vi} from 'vitest';
import EmployeeLocation,{aadhaarDetails,lockAadhaarField,matchChecklistDocument,corporateOfficeExportGrid,joiningOfficeData,normalizeEmploymentCategory,resolveCorporateReferences,validCorporateOfficeHeaders} from './EmployeeLocation';

const officeHeaders=['Sr. No.','Joining Category *','Employee Code','Full Name *','Full Name as per Aadhar','Father / Spouse Name *','Date of Birth','Gender','Caste/category','Identification mark','BLOOD GROUP','Mobile *','Alternate Mobile','Candidate E-mail *','Aadhaar No. *','PAN No.','Present Address','Reference Type','Reference Name','Permanent Address','Emergency Contact Name','Emergency Contact Number','Site *','Department *','Sub-department *','Designation *','Grade','Employee Category','Reporting To','Joining Date *','Shift *','Resident','Employment Type','Probation Period','Confirmation Status','Salary Structure /Scheme','Monthly Gross Salary','Mess Deduction','Cost Centre / Project Code','Father Name','Spouse Name','Payment Mode','Bank Name','IFSC Code','Bank Account No','UAN','PF Account No','PF Deduction','ESIC Account No','ESIC Establishment Code','ESIC Applicable','Status'];

describe('Corporate / HO import headers',()=>{
 it('keeps Full Name editable when Aadhaar details are locked',()=>{
  const form=document.createElement('form');form.innerHTML='<input name="Full Name" value="Aadhaar Name"><input name="Aadhaar Locked" value="Full Name|Aadhaar No.">';
  lockAadhaarField(form,'Full Name');
  expect((form.elements.namedItem('Full Name') as HTMLInputElement).readOnly).toBe(false);
  expect((form.elements.namedItem('Aadhaar Locked') as HTMLInputElement).value).toBe('Aadhaar No.');
 });
 it('extracts the main Aadhaar fields from OCR text',()=>{
  expect(aadhaarDetails('APURVA PRIYADARSHINI KOPULWAR\nDOB: 06/12/2000\nFEMALE\nC/O: Dyaninath Kopulwar\nAddress: Chandrapur, Maharashtra - 442507\n8573 5149 3646')).toMatchObject({name:'APURVA PRIYADARSHINI KOPULWAR',dob:'2000-12-06',gender:'Female',uid:'857351493646',relationName:'Dyaninath Kopulwar',address:expect.stringContaining('Chandrapur')});
 });
 it('extracts letter-style Aadhaar details without an Address label',()=>{
  const result=aadhaarDetails('Government of India\nTo\nSanskar Vinod Manohare\nS/O: Vinod Manohare\nplot no-18\ngorewada road\nutthan nagar\nNatraj Society\nKatolroad\nNagpur Maharashtra - 440013\n9595554841\nYour Aadhaar No.\n2631 8416 3169\nSanskar Vinod Manohare\nDOB: 23/03/2001\nMALE');
  expect(result).toMatchObject({name:'Sanskar Vinod Manohare',relationName:'Vinod Manohare',dob:'2001-03-23',gender:'Male',uid:'263184163169'});
  expect(result.address).toContain('plot no-18');expect(result.address).toContain('440013');expect(result.address).not.toContain('9595554841');
 });
 it('removes OCR border noise around the employee name',()=>{
  expect(aadhaarDetails('To\n5 eon fee mw\n2 Sanskar Vinod Manohare 1\nS/O: Vinod Manchare\nplot no-18\nNagpur Maharashtra - 440013\nSanskar Vinod Manohare ]\nDOB: 23/03/2001\nMALE')).toMatchObject({name:'Sanskar Vinod Manohare',relationName:'Vinod Manchare'});
 });
 it('extracts a name when OCR joins it onto the DOB line',()=>{
  expect(aadhaarDetails('Government of India\nStupal Baba Moon DOB: 07/07/2004\nMale\n3774 5039 2569')).toMatchObject({name:'Stupal Baba Moon',dob:'2004-07-07',gender:'Male',uid:'377450392569',relationName:''});
 });
 it('extracts the English name when OCR merges it with Hindi text',()=>{
  expect(aadhaarDetails('भारत सरकार\nस्तूपल बाबा मून Stupal Baba Moon\nजन्म तिथि Stupal Baba Moon DOB: 07/07/2004\nपुरुष Male\n3774 5039 2569')).toMatchObject({name:'Stupal Baba Moon',relationName:'',dob:'2004-07-07',gender:'Male'});
 });
 it('rejects fragmented OCR noise instead of filling a false name',()=>{
  expect(aadhaarDetails('Government of India\nSw NE A Ee\nDOB: 07/07/2004\nMale\n3774 5039 2569')).toMatchObject({name:'',relationName:'',dob:'2004-07-07',gender:'Male'});
 });
 it('keeps an explicitly printed father name instead of inferring it from the full name',()=>{
  expect(aadhaarDetails('Stupal Baba Moon\nS/O: Ramesh Moon\nDOB: 07/07/2004\nMale')).toMatchObject({name:'Stupal Baba Moon',relationName:'Ramesh Moon'});
 });
 it('rejects Aadhaar labels misread as a father name and uses the stronger OCR pass',()=>{
  const result=aadhaarDetails('C/O: vmmenoringa AADHAAR\nDOB: 07/04/1998\nFEMALE\n--- next focused pass ---\nAPURVA PRIYADARSHINI KOPULWAR\nD/O: Dyaninath Kopulwar\nDOB: 07/04/1998\nFEMALE');
  expect(result).toMatchObject({name:'APURVA PRIYADARSHINI KOPULWAR',relationName:'Dyaninath Kopulwar',dob:'1998-04-07',gender:'Female'});
 });
 it('accepts the supplied Employee Code-first format and ignores trailing blank columns',()=>{
  const uploaded=[officeHeaders[0],officeHeaders[2],officeHeaders[1],...officeHeaders.slice(3),'','',''];
  expect(validCorporateOfficeHeaders(uploaded)).toBe(true);
  expect(validCorporateOfficeHeaders(officeHeaders)).toBe(true);
  expect(validCorporateOfficeHeaders(officeHeaders.map(header=>header==='Candidate E-mail *'?'Candidate E-mail':header))).toBe(true);
  expect(validCorporateOfficeHeaders([...uploaded,'Unexpected'])).toBe(false);
 });
 it('resolves master names and leaves unmatched optional references blank',()=>{
  const rows=resolveCorporateReferences([{siteId:'CMPL NAGPUR',departmentId:'UNKNOWN',designationId:'VP',gradeId:'A1',shiftId:'GENERAL'}],[
   {id:'company-1',kind:'companies',code:'CMLL',name:'Caliber Mining and Logistics'},
   {id:'site-1',kind:'sites',code:'NAG',name:'CMPL Nagpur'},
   {id:'designation-1',kind:'designations',code:'VP',name:'Vice President'},
   {id:'grade-1',kind:'grades',code:'GRADE-A1',name:'A1'},
   {id:'shift-1',kind:'shifts',code:'GEN',name:'General'},
  ]);
  expect(rows[0]).toMatchObject({companyId:'company-1',siteId:'site-1',departmentId:'',designationId:'designation-1',gradeId:'grade-1',shiftId:'shift-1'});
  expect(resolveCorporateReferences([{}],[{id:'old-company',kind:'companies',code:'OLD',name:'Old company'},{id:'company-1',kind:'companies',code:'CMLL',name:'Caliber Mining and Logistics'}])[0]).toMatchObject({companyId:'company-1'});
  expect(()=>resolveCorporateReferences([{}],[])).toThrow(/Caliber Mining And Logistics Ltd Company master/);
 });
 it('matches current company labels, legacy names and codes without mixing companies',()=>{
  const companies=[
   {id:'caliber',kind:'companies',code:'CMPL',name:'CALIBER MINING AND LOGISTICS LIMITED'},
   {id:'jv',kind:'companies',code:'CMPLSCRJV',name:'CMPL SCR JOINT VENTURE'},
   {id:'chadda',kind:'companies',code:'CHADDA',name:'CHADDA TRADING CO.'},
   {id:'ksr',kind:'companies',code:'KSR',name:'KSR FREIGHT CARRIERS'},
  ];
  for(const selected of ['Caliber Mining And Logistics Ltd','CALIBER MINING AND LOGISTICS LIMITED','Caliber Mining & Logistics','CMLL','CMPL'])expect(resolveCorporateReferences([{}],companies,selected)[0].companyId).toBe('caliber');
  for(const selected of ['Caliber Mining And Logistics Ltd SCR JV','CMPL SCR JOINT VENTURE','CMPL-SCR-JV'])expect(resolveCorporateReferences([{}],companies,selected)[0].companyId).toBe('jv');
  expect(resolveCorporateReferences([{}],companies,'CHADDA TRADING COMPANY')[0].companyId).toBe('chadda');
  expect(resolveCorporateReferences([{}],companies,' ksr freight carriers ')[0].companyId).toBe('ksr');
  expect(resolveCorporateReferences([{}],companies)[0].companyId).toBe('caliber');
  expect(()=>resolveCorporateReferences([{}],companies,'Unknown company')).toThrow(/active Company master/);
  expect(()=>resolveCorporateReferences([{}],[...companies,{...companies[0],id:'duplicate'}],'CMLL')).toThrow(/active Company master/);
 });
 it('normalizes spreadsheet employment categories for the API',()=>{
  expect(normalizeEmploymentCategory(' PROBATION ')).toBe('Probation');
  expect(normalizeEmploymentCategory('PERMANENT')).toBe('Permanent');
  expect(normalizeEmploymentCategory('TEMPORARY')).toBe('Contract');
  expect(normalizeEmploymentCategory(' fixed-term ')).toBe('Contract');
  expect(normalizeEmploymentCategory('TRAINEE')).toBe('Trainee');
 });
 it('exports the exact Update Existing Employee columns and displayed values',()=>{
  const grid=corporateOfficeExportGrid([{id:'1',kind:'employees',code:'EMP-1',name:'Employee One',data:{officeData:{'Sr. No.':1,'Joining Category *':'CORPORATE'}} as any,status:'DRAFT',version:1,updated_at:'2026-10-23'}]);
  const withHours=officeHeaders.flatMap(header=>header==='Shift *'?[header,'Working Hours *']:[header]);
  expect(grid[0]).toEqual(withHours.map(header=>header==='Candidate E-mail *'?'Candidate E-mail':header));
  // A workbook with the Working Hours column is taken, and so is one made before it existed.
  expect(validCorporateOfficeHeaders(grid[0])).toBe(true);
  expect(validCorporateOfficeHeaders(officeHeaders)).toBe(true);
  expect(grid[1][0]).toBe(1);
  expect(grid[1][1]).toBe('CORPORATE');
  expect(grid[1][2]).toBe('EMP-1');
  expect(grid[1][3]).toBe('Employee One');
  expect(grid[1][52]).toBe('DRAFT');
 });
 it('keeps the selected job designation separate from experience and preserves section details',()=>{
  expect(joiningOfficeData({
   'Designation':'IT Executive','Designation 1':'Assistant Manager','Designation 2':'',
   'Qualification 1':'B.Tech','Qualification 2':'','Board / University 1':'VNIT Nagpur',
   'Family Member Name 1':'Parent One','Date of Birth 1':'1970-05-20',
   'Employer Name 1':'Example Pvt Ltd','Upload Candidate photo':'candidate.jpg','Upload Aadhaar (masked display)':'aadhaar.pdf',
  })).toMatchObject({
   'Designation *':'IT Executive','Previous Designation':'Assistant Manager',Qualification:'B.Tech','Board / University':'VNIT Nagpur',
   'Family Member Name':'Parent One','Family Date of Birth':'1970-05-20','Employer Name':'Example Pvt Ltd',
   'Candidate photo':'candidate.jpg','Aadhaar (masked display)':'aadhaar.pdf',
  });
 });
});

describe('Employee Master tabs',()=>{
 it('shows only CMLL and CMPL SCR Joint Venture for OB / COAL',()=>{
  render(<EmployeeLocation employeeGroup="OB / COAL"/>);
  const options=(select:HTMLSelectElement)=>Array.from(select.options,option=>option.text);
  expect(options(screen.getByLabelText('Select company') as HTMLSelectElement)).toEqual([
   'Select company','CALIBER MINING AND LOGISTICS LIMITED','CMPL SCR JOINT VENTURE',
  ]);
 });

 it('offers only WCL as the region of CMPL SCR Joint Venture in OB / COAL',()=>{
  render(<EmployeeLocation employeeGroup="OB / COAL"/>);
  const region=screen.getByLabelText('Select region') as HTMLSelectElement;
  fireEvent.change(region,{target:{value:'NCL'}});
  fireEvent.change(screen.getByLabelText('Select company'),{target:{value:'Caliber Mining And Logistics Ltd SCR JV'}});
  expect(Array.from(region.options,option=>option.text)).toEqual(['Select region','WCL']);
  expect(region.value).toBe('');
 });

 it('keeps empty site dropdowns for Chadda and KSR in Corporate / HO',()=>{
  render(<EmployeeLocation employeeGroup="Corporate / HO"/>);
  const options=(select:HTMLSelectElement)=>Array.from(select.options,option=>option.text);
  for(const company of ['CHADDA TRADING COMPANY','KSR FREIGHT CARRIERS']){
   fireEvent.change(screen.getByLabelText('Select company'),{target:{value:company}});
   for(const region of ['Nagpur Corporate Office','Chandrapur Head Office']){
    fireEvent.change(screen.getByLabelText('Select region'),{target:{value:region}});
    const site=screen.getByLabelText('Select site') as HTMLSelectElement;
    expect(options(site)).toEqual(['Select site']);expect(site.value).toBe('');
    expect(options(document.querySelector('select[name="Site"]') as HTMLSelectElement)).toEqual(['Select']);
   }
  }
 });

 it('uploads a candidate photo from the personal-details header into the checklist',async()=>{
  const originalCreate=URL.createObjectURL,originalRevoke=URL.revokeObjectURL;
  URL.createObjectURL=vi.fn(()=> 'blob:candidate-photo');URL.revokeObjectURL=vi.fn();
  try{
   render(<EmployeeLocation/>);
   await act(async()=>{fireEvent.click(screen.getByRole('button',{name:/Joining & Personal Details/}));});
   const input=screen.getByLabelText('Upload Candidate photo') as HTMLInputElement;
   const click=vi.spyOn(input,'click');
   fireEvent.click(screen.getByRole('button',{name:'Upload Photo'}));expect(click).toHaveBeenCalledOnce();
   fireEvent.change(input,{target:{files:[new File(['photo'],'candidate.jpg',{type:'image/jpeg'})]}});
   expect(screen.getByRole('img',{name:'Candidate photo preview'}).getAttribute('src')).toBe('blob:candidate-photo');
   expect(screen.getByRole('button',{name:'Change Photo'})).toBeTruthy();
   await act(async()=>{fireEvent.click(screen.getByRole('button',{name:/Document Checklist/}));});
   expect(input.files?.[0]?.name).toBe('candidate.jpg');
   await act(async()=>{fireEvent.click(screen.getByRole('button',{name:/Joining & Personal Details/}));});
   fireEvent.click(screen.getByRole('button',{name:'Remove candidate photo'}));
   expect(screen.queryByRole('img',{name:'Candidate photo preview'})).toBeNull();
   expect(screen.getByRole('button',{name:'Upload Photo'})).toBeTruthy();
   expect(screen.queryByRole('button',{name:'Remove candidate photo'})).toBeNull();
   await act(async()=>{fireEvent.click(screen.getByRole('button',{name:/Document Checklist/}));});
   const photoRow=input.closest('tr')!;
   expect((within(photoRow).getByRole('button',{name:'Preview'}) as HTMLButtonElement).disabled).toBe(true);
  }finally{URL.createObjectURL=originalCreate;URL.revokeObjectURL=originalRevoke;}
 });

 it('exports the selected employee section as Excel with loaded values',async()=>{
  const rows=[{id:'employee-export',kind:'employees',code:'EMP-CSV',name:'Employee, Example',data:{officeData:{'Mobile *':'9876543210'}},status:'ACTIVE',version:1}];
  vi.stubGlobal('fetch',vi.fn(async()=>new Response(JSON.stringify({rows}))));
  try{
   render(<EmployeeLocation grant="test-grant"/>);
   fireEvent.click(screen.getByRole('button',{name:'Update Existing Employee'}));
   await screen.findByText('EMP-CSV');
   fireEvent.click(screen.getByRole('button',{name:/Print\/Export/}));
   fireEvent.click(screen.getByRole('menuitem',{name:'Download as Excel'}));
   await waitFor(()=>expect(downloadBlob).toHaveBeenCalled());
   const [fileName,file]=vi.mocked(downloadBlob).mock.calls.at(-1)!,workbook=read(new Uint8Array(await file.arrayBuffer()),{type:'array'});
   expect(fileName).toBe('joining-personal-details.xlsx');
   const grid=utils.sheet_to_json<string[]>(workbook.Sheets[workbook.SheetNames[0]],{header:1});
   expect(grid[0]).toContain('Employee Code');
   expect(grid[1]).toContain('EMP-CSV');expect(grid[1]).toContain('Employee, Example');
   fireEvent.click(screen.getByRole('button',{name:/Print\/Export/}));
   expect(screen.queryByRole('menuitem',{name:'Download as CSV'})).toBeNull();
  }finally{vi.unstubAllGlobals();vi.mocked(downloadBlob).mockClear();vi.mocked(download).mockClear();}
 });

 it('prints and exports loaded employee details after the print document loads',async()=>{
  const rows=[{id:'employee-1',kind:'employees',code:'EMP-PRINT',name:'Employee <img src=x>',data:{officeData:{'Mobile *':'9876543210'}},status:'ACTIVE',version:1}];
  vi.stubGlobal('fetch',vi.fn(async()=>new Response(JSON.stringify({rows}))));
  const windows:any[]=[];
  const open=vi.spyOn(window,'open').mockImplementation(()=>{
   const popup={opener:window,onload:null,document:document.implementation.createHTMLDocument(),focus:vi.fn(),print:vi.fn()};
   windows.push(popup);return popup as unknown as Window;
  });
  try{
   render(<EmployeeLocation grant="test-grant"/>);
   fireEvent.click(screen.getByRole('button',{name:'Update Existing Employee'}));
   await screen.findByText('EMP-PRINT');
   for(const action of ['Smart Print','Download as PDF']){
    fireEvent.click(screen.getByRole('button',{name:/Print\/Export/}));
    fireEvent.click(screen.getByRole('menuitem',{name:action}));
    expect(open).toHaveBeenLastCalledWith('','_blank');
    const popup=windows.at(-1);
    expect(popup.opener).toBeNull();
    expect(popup.document.body.textContent).toContain('EMP-PRINT');
    expect(popup.document.body.textContent).toMatch(/Employee\s*<img\s*src=x>/);
    expect(popup.document.body.textContent).toContain('9876543210');
    expect(popup.document.querySelector('img')).toBeNull();
    expect(popup.print).not.toHaveBeenCalled();
    popup.onload();
    expect(popup.focus).toHaveBeenCalledOnce();
    expect(popup.print).toHaveBeenCalledOnce();
   }
  }finally{open.mockRestore();vi.unstubAllGlobals();}
 });
 /* Owner, 30 Dec 2026: "add the bank accounts in the joining form". */
 it('the bank on record of a joined employee is read only in Edit, a blank bank box is still filled, and Bank accounts opens the accounts',async()=>{
  const withBank={id:'p-bank',code:'EMP-B1',name:'Bank Person',status:'ACTIVE',version:1,data:{officeData:{'Bank Name':'State Bank of India','Bank Account No':'39996200001','IFSC Code':'SBIN0003360'}}};
  const noBank={id:'p-none',code:'EMP-B2',name:'No Bank Person',status:'ACTIVE',version:1,data:{officeData:{}}};
  const asked:string[]=[];
  vi.stubGlobal('fetch',vi.fn(async(url:string)=>{asked.push(String(url));
   return String(url).includes('bank-accounts')?Response.json({person:{id:'p-bank',code:'EMP-B1',name:'Bank Person',site:'Majri OB',gone:false},minutes:60,stage:'SITE',siteHr:'Site HR',rhr:['RHR'],payroll:false,
     accounts:[{id:'a1',bankName:'State Bank of India',accountNo:'39996200001',ifsc:'SBIN0003360',branch:'',active:true,used:[],file:false,fileName:'',origin:'RECORD',addedBy:'On record',at:'',approvedBy:[]}],pending:null})
    :Response.json({rows:[withBank,noBank],total:2,pageSize:50});}));
  try{
   render(<EmployeeLocation grant="test-grant"/>);
   fireEvent.click(screen.getByRole('button',{name:'Update Existing Employee'}));
   fireEvent.click(await screen.findByRole('button',{name:'Edit Bank Person (EMP-B1)'}));
   let editor=within(screen.getByRole('dialog',{name:'Edit employee details'}));
   fireEvent.click(editor.getByRole('button',{name:'Bank Details'}));
   for(const box of ['Bank Name','Bank Account No','New Account No','IFSC Code'])expect(editor.getByLabelText(box)).toHaveAttribute('readonly');
   expect(editor.getByLabelText('Branch Name')).not.toHaveAttribute('readonly');
   expect(editor.getByRole('note',{name:'Bank accounts'})).toHaveTextContent(/changed under Bank accounts/);
   fireEvent.click(editor.getByRole('button',{name:'Bank accounts'}));
   expect(screen.queryByRole('dialog',{name:'Edit employee details'})).toBeNull();
   const accounts=await screen.findByRole('dialog',{name:'Bank accounts'});
   await within(accounts).findByRole('cell',{name:'State Bank of India'});
   expect(asked.some(url=>/bank-accounts\?person=p-bank/.test(url))).toBe(true);
   fireEvent.click(within(accounts).getByRole('button',{name:'Close bank accounts'}));
   // 30 Dec 2026: Add second bank account closes the editor and opens the accounts with Add bank account already open.
   fireEvent.click(screen.getByRole('button',{name:'Edit Bank Person (EMP-B1)'}));
   editor=within(screen.getByRole('dialog',{name:'Edit employee details'}));
   fireEvent.click(editor.getByRole('button',{name:'Bank Details'}));
   fireEvent.click(editor.getByRole('button',{name:'Add second bank account'}));
   expect(screen.queryByRole('dialog',{name:'Edit employee details'})).toBeNull();
   const adding=await screen.findByRole('dialog',{name:'Bank accounts'});
   expect(await within(adding).findByRole('group',{name:'Add bank account'})).toBeTruthy();
   fireEvent.click(within(adding).getByRole('button',{name:'Close bank accounts'}));
   // No account on record: every bank box is open, as before.
   fireEvent.click(screen.getByRole('button',{name:'Edit No Bank Person (EMP-B2)'}));
   editor=within(screen.getByRole('dialog',{name:'Edit employee details'}));
   fireEvent.click(editor.getByRole('button',{name:'Bank Details'}));
   for(const box of ['Bank Name','Bank Account No','New Account No','IFSC Code','Branch Name'])expect(editor.getByLabelText(box)).not.toHaveAttribute('readonly');
   expect(editor.getByRole('note',{name:'Bank accounts'})).toHaveTextContent(/No bank account is on record yet/);
   expect(editor.queryByRole('button',{name:'Add second bank account'})).toBeNull();
  }finally{vi.unstubAllGlobals();}
 });
 it('explains how to recover when the browser blocks print or PDF export',()=>{
  const open=vi.spyOn(window,'open').mockReturnValue(null);
  try{
   render(<EmployeeLocation/>);
   fireEvent.click(screen.getByRole('button',{name:'Update Existing Employee'}));
   fireEvent.click(screen.getByRole('button',{name:/Print\/Export/}));
   fireEvent.click(screen.getByRole('menuitem',{name:'Smart Print'}));
   expect(screen.getByText(/The print window was blocked/)).toBeTruthy();
  }finally{open.mockRestore();}
 });

 it('filters WCL sites by company and clears an incompatible selected site',()=>{
  render(<EmployeeLocation employeeGroup="OB / COAL"/>);
  const company=screen.getByLabelText('Select company');
  fireEvent.change(company,{target:{value:'Caliber Mining And Logistics Ltd SCR JV'}});
  fireEvent.change(screen.getByLabelText('Select region'),{target:{value:'WCL'}});
  const site=screen.getByLabelText('Select site') as HTMLSelectElement;
  const posting=()=>document.querySelector('select[name="Site"]') as HTMLSelectElement;
  const names=(select:HTMLSelectElement)=>Array.from(select.options,option=>option.text);
  expect(names(site)).toEqual(['Select site','Sasti OB']);
  expect(names(posting())).toEqual(['Select','Sasti OB']);
  fireEvent.change(site,{target:{value:'Sasti OB'}});
  /* A site chosen at the top is filled into the form as text, not a dropdown. */
  expect(posting()).toBeNull();
  expect((document.querySelector('input[type="hidden"][name="Site"]') as HTMLInputElement).value).toBe('Sasti OB');
  expect((screen.getByLabelText(/^Site\s*\*?$/,{selector:'input'}) as HTMLInputElement).readOnly).toBe(true);
  fireEvent.change(company,{target:{value:'Caliber Mining And Logistics Ltd'}});
  expect(site.value).toBe('');
  const postingSite=posting();
  expect(postingSite.value).toBe('');
  expect(names(site)).toEqual(['Select site','Dhoptala OB 2nd','Majri OB','Gauri Pauni OB 2nd','Lalpeth OB']);
  expect(names(posting())).toEqual(['Select','Dhoptala OB 2nd','Majri OB','Gauri Pauni OB 2nd','Lalpeth OB']);
  fireEvent.change(site,{target:{value:'Dhoptala OB'}});
  fireEvent.change(company,{target:{value:'Caliber Mining And Logistics Ltd SCR JV'}});
  expect(site.value).toBe('');
  expect(posting().value).toBe('');
  expect(names(site)).toEqual(['Select site','Sasti OB']);
  expect(names(screen.getByLabelText('Select region') as HTMLSelectElement)).toEqual(['Select region','WCL']);
  fireEvent.change(company,{target:{value:'Caliber Mining And Logistics Ltd'}});
  fireEvent.change(screen.getByLabelText('Select region'),{target:{value:'NCL'}});
  expect(names(site)).toEqual(['Select site','Jayant OB','Dudhichua OB East','Dudhichua OB West']);
  expect(names(posting())).toEqual(['Select','Jayant OB','Dudhichua OB East','Dudhichua OB West']);
 });

 it('offers only the regions and sites in the login site rights and fills a single site by itself',()=>{
  sessionStorage.setItem('hrPulseSession',JSON.stringify({grant:'',profile:{permissions:{site:'WCL-DHOPTALA|Majri OB',adminLevel:'Site'}}}));
  try{
   const view=render(<EmployeeLocation employeeGroup="OB / COAL"/>);
   fireEvent.change(screen.getByLabelText('Select company'),{target:{value:'Caliber Mining And Logistics Ltd'}});
   const region=screen.getByLabelText('Select region') as HTMLSelectElement;
   expect(Array.from(region.options,option=>option.text)).toEqual(['Select region','WCL']);
   expect(region.value).toBe('WCL');
   const site=screen.getByLabelText('Select site') as HTMLSelectElement;
   expect(Array.from(site.options,option=>option.text)).toEqual(['Select site','Dhoptala OB 2nd','Majri OB']);
   expect(site.value).toBe('');
   view.unmount();
   sessionStorage.setItem('hrPulseSession',JSON.stringify({grant:'',profile:{permissions:{site:'WCL-DHOPTALA',adminLevel:'Site'}}}));
   render(<EmployeeLocation employeeGroup="OB / COAL"/>);
   fireEvent.change(screen.getByLabelText('Select company'),{target:{value:'Caliber Mining And Logistics Ltd'}});
   expect((screen.getByLabelText('Select site') as HTMLSelectElement).value).toBe('Dhoptala OB');
   expect((document.querySelector('input[type="hidden"][name="Site"]') as HTMLInputElement).value).toBe('Dhoptala OB');
  }finally{sessionStorage.removeItem('hrPulseSession');}
 });

 it('loads only finally approved employees for Update Existing Employee',async()=>{
  const fetchMock=vi.fn(async(_url:string)=>new Response(JSON.stringify({rows:[]})));vi.stubGlobal('fetch',fetchMock);
  render(<EmployeeLocation grant="test-grant"/>);fireEvent.click(screen.getByRole('button',{name:'Update Existing Employee'}));
  await waitFor(()=>expect(fetchMock).toHaveBeenCalled());
  expect(fetchMock.mock.calls.some(([url])=>String(url).includes('records/employees?page=1&search=&status=ACTIVE'))).toBe(true);
 });
 it('imports changes to an approved employee as an edit of only the changed cells',async()=>{
  const employee={id:'e1',code:'EMP-01',name:'First Employee',status:'ACTIVE',version:2,data:{officeData:{'Employee Code':'EMP-01','Full Name *':'First Employee','Mobile *':'9876543210','Bank Account No':'00123456789'}}};
  const writes:{method?:string;body:unknown}[]=[];const notice=vi.fn();
  vi.stubGlobal('fetch',vi.fn(async(_url:string,options?:RequestInit)=>{
   if(options?.method&&options.method!=='GET'){writes.push({method:options.method,body:JSON.parse(String(options.body))});return Response.json(employee);}
   return Response.json({rows:[employee],total:1,pageSize:50});
  }));
  try{
   const {utils,write}=await import('xlsx');
   render(<EmployeeLocation grant="test-grant" notice={notice}/>);
   fireEvent.click(screen.getByRole('button',{name:'Update Existing Employee'}));
   await screen.findByRole('button',{name:'Edit First Employee (EMP-01)'});
   const columns=employeeUpdateSections[0].columns,values:Record<string,string>={'Employee Code':'EMP-01','Full Name *':'First Employee','Mobile *':'9999999999'};
   const workbook=utils.book_new();utils.book_append_sheet(workbook,utils.aoa_to_sheet([[...columns],columns.map(column=>values[column]??'')]),'Sheet1');
   const file=new File([write(workbook,{type:'array',bookType:'xlsx'})],'update.xlsx');
   Object.defineProperty(file,'arrayBuffer',{value:async()=>write(workbook,{type:'array',bookType:'xlsx'})});
   fireEvent.change(screen.getByLabelText('Import employee file'),{target:{files:[file]}});
   fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button',{name:/^Import/}));
   await waitFor(()=>expect(notice).toHaveBeenCalledWith(expect.stringContaining('1 employee')));
   expect(writes).toEqual([{method:'PATCH',body:{version:2,officeData:{'Mobile *':'9999999999'}}}]);
  }finally{vi.unstubAllGlobals();}
 });
 it('shows NCL Police verification and Self declaration as overdue after 20 days with an upload button',async()=>{
  const ncl={id:'ncl',code:'NCL-01',name:'NCL Employee',status:'ACTIVE',version:1,data:{officeData:{'Joining Category *':'NCL','Site *':'Jayant OB East','Joining Date *':'2020-01-01','Resident':'LOCAL','Police verification':'police.pdf'}}};
  vi.stubGlobal('fetch',vi.fn(async()=>Response.json({rows:[ncl],total:1,pageSize:50})));
  try{
   render(<EmployeeLocation grant="test-grant"/>);
   fireEvent.click(screen.getByRole('button',{name:'Update Existing Employee'}));
   await screen.findByRole('button',{name:'Edit NCL Employee (NCL-01)'});
   fireEvent.click(screen.getByRole('button',{name:/Document Checklist/}));
   const row=within(screen.getByRole('row',{name:/NCL-01/}));
   expect(row.getByRole('button',{name:'police.pdf'})).toBeInTheDocument();
   expect(row.getByText('Overdue – was due 21/01/2020')).toBeInTheDocument();
   expect(row.getByLabelText('Upload Self declaration form for NCL-01')).toBeInTheDocument();
   expect(row.queryByLabelText('Upload Police verification for NCL-01')).toBeNull();
  }finally{vi.unstubAllGlobals();}
 });
 it('edits the selected employee on a later page and keeps changes after a failed save',async()=>{
  const first={id:'first',code:'EMP-01',name:'First Employee',status:'ACTIVE',version:2,data:{}};
  const second={id:'second',code:'EMP-02',name:'Second Employee',status:'ACTIVE',version:4,data:{mobile:'9876543210',officeData:{Qualification:'B.Tech','Full Name as per Aadhar':'Second Employee Aadhaar','Salary Structure /Scheme':'HPC','Future Joining Field':'Future value'}}};
  const saved={...second,version:5,data:{mobile:'9999999999',officeData:{Qualification:'M.Tech','Mobile *':'9999999999'}}};
  const notice=vi.fn();let attempts=0;
  const fetchMock=vi.fn(async(url:string,options?:RequestInit)=>{
   if(options?.method==='PATCH'){
    attempts++;
    return attempts===1?Response.json({error:'Try again'},{status:500}):Response.json(saved);
   }
   return Response.json({rows:[url.includes('page=2')?second:first],total:51,pageSize:50});
  });
  vi.stubGlobal('fetch',fetchMock);
  try{
   render(<EmployeeLocation grant="test-grant" notice={notice}/>);
   fireEvent.click(screen.getByRole('button',{name:'Update Existing Employee'}));
   fireEvent.click(await screen.findByRole('button',{name:'Next'}));
   const edit=await screen.findByRole('button',{name:'Edit Second Employee (EMP-02)'});
   const table=within(screen.getByRole('region',{name:'Joining & Personal Details table'}));
   const headers=table.getAllByRole('columnheader');
   const cells=within(table.getByRole('row',{name:/EMP-02/})).getAllByRole('cell');
   expect(headers[0]).toHaveTextContent('Employee Code');
   expect(headers.at(-1)).toHaveTextContent('Actions');
   expect(cells[0]).toHaveTextContent('EMP-02');
   expect(cells.at(-1)).toContainElement(edit);
   fireEvent.click(edit);
   const editor=within(screen.getByRole('dialog',{name:'Edit employee details'}));
   expect(editor.getByLabelText('Mobile')).toHaveValue('9876543210');
   expect(editor.getByLabelText('Full Name as per Aadhar')).toHaveValue('Second Employee Aadhaar');
   expect(editor.getByRole('button',{name:'Salary Details'})).toBeInTheDocument();
   fireEvent.click(editor.getByRole('button',{name:'Salary Details'}));
   expect(editor.getByLabelText('Salary Structure /Scheme')).toHaveValue('HPC');
   expect(editor.getByRole('button',{name:'Additional Joining Fields'})).toBeInTheDocument();
   fireEvent.click(editor.getByRole('button',{name:'Additional Joining Fields'}));
   expect(editor.getByLabelText('Future Joining Field')).toHaveValue('Future value');
   fireEvent.click(editor.getByRole('button',{name:'Joining & Personal Details'}));
   fireEvent.change(editor.getByLabelText('Mobile'),{target:{value:'9999999999'}});
   fireEvent.click(editor.getByRole('button',{name:'Educational Details'}));
   expect(editor.getByLabelText('Qualification')).toHaveValue('B.Tech');
   fireEvent.change(editor.getByLabelText('Qualification'),{target:{value:'M.Tech'}});
   fireEvent.click(editor.getByRole('button',{name:'Save changes'}));
   expect(await editor.findByRole('alert')).toHaveTextContent('Try again');
   expect(editor.getByLabelText('Qualification')).toHaveValue('M.Tech');
   fireEvent.click(editor.getByRole('button',{name:'Save changes'}));
   await waitFor(()=>expect(screen.queryByRole('dialog',{name:'Edit employee details'})).toBeNull());
   const [url,options]=fetchMock.mock.calls.at(-1)!;
   expect(url).toMatch(/records\/employees\/second$/);
   expect(JSON.parse(String(options?.body))).toEqual({version:4,officeData:{'Mobile *':'9999999999',Qualification:'M.Tech'}});
   expect(screen.getByText('9999999999')).toBeInTheDocument();
   expect(notice).toHaveBeenCalledWith('Employee EMP-02 updated');
  }finally{vi.unstubAllGlobals();}
 });
 it('imports employees with filter: the file opens in a preview and only the lines shown and ticked are saved',async()=>{
  const {write,utils:xlsx}=await import('xlsx');
  const posts:unknown[]=[];
  sessionStorage.setItem('hrPulseSession',JSON.stringify({grant:'g'.repeat(43),profile:{permissions:{site:'',adminLevel:'All'}}}));
  vi.stubGlobal('fetch',vi.fn(async(url:string,options?:RequestInit)=>{
   if(options?.method==='POST'){posts.push(JSON.parse(String(options.body)));return Response.json({imported:1});}
   return Response.json(String(url).endsWith('/lookups')?[{id:'company-1',kind:'companies',code:'CMLL',name:'Caliber Mining and Logistics'}]:{rows:[],total:0,pageSize:50});
  }));
  try{
   const notice=vi.fn();
   render(<EmployeeLocation grant={'g'.repeat(43)} notice={notice}/>);
   const row=(code:string,name:string,site:string)=>({id:code,kind:'employees',code,name,data:{officeData:{'Joining Category *':'CORPORATE','Employee Code':code,'Full Name *':name,'Site *':site}} as any,status:'DRAFT',version:1,updated_at:'2026-12-01'});
   const book=xlsx.book_new();xlsx.book_append_sheet(book,xlsx.aoa_to_sheet(corporateOfficeExportGrid([row('EMP-1','Asha Rao','Nagpur Office'),row('EMP-2','Bharat Sen','Chandrapur HO')] as any)),'Employees');
   const bytes=write(book,{type:'array',bookType:'xlsx'}) as ArrayBuffer,file=new File([bytes],'office.xlsx');
   Object.defineProperty(file,'arrayBuffer',{value:async()=>bytes});
   fireEvent.change(screen.getByLabelText('Import employee file'),{target:{files:[file]}});
   const preview=await screen.findByRole('dialog',{name:/^Import with filter:/});
   expect(posts).toHaveLength(0);
   expect(within(preview).getByRole('cell',{name:'Chandrapur Head Office'})).toBeTruthy();
   fireEvent.click(within(preview).getByRole('checkbox',{name:'Import EMP-2 Bharat Sen'}));
   fireEvent.click(within(preview).getByRole('button',{name:'Import 1 line'}));
   await waitFor(()=>expect(posts).toHaveLength(1));
   expect((posts[0] as {records:{code:string}[]}).records.map(record=>record.code)).toEqual(['EMP-1']);
   await waitFor(()=>expect(screen.queryByRole('dialog',{name:/^Import with filter:/})).toBeNull());
   expect(notice).toHaveBeenCalledWith('1 employee drafts saved · 1 left out by the filters');
  }finally{vi.unstubAllGlobals();sessionStorage.removeItem('hrPulseSession');}
 });
 it('shows the requested tabs and the complete joining workflow',async()=>{
  const view=render(<EmployeeLocation/>);
  const labels=['Add Temp. Employee','Rejoining Form','Update Existing Employee','Employee Verify','Completed Form','Rejected Candidates','Reports'];
  expect(labels.map(label=>screen.getByRole('button',{name:label}))).toHaveLength(labels.length);
  expect(screen.queryByRole('button',{name:'T to P C.Id'})).toBeNull();
  expect(screen.getByRole('button',{name:'Import'})).toBeTruthy();
  fireEvent.click(screen.getByRole('button',{name:/Print\/Export/}));
  expect(screen.getByRole('menuitem',{name:/Download as PDF/})).toBeTruthy();
  expect(screen.queryByRole('menuitem',{name:/Download as CSV/})).toBeNull();
  expect(screen.getByRole('menuitem',{name:/Smart Print/})).toBeTruthy();
  expect(screen.getByRole('menuitem',{name:/Download as Excel/})).toBeTruthy();
  expect(screen.getByLabelText('Import employee file').getAttribute('accept')).toContain('.xlsx');
  expect(screen.getByLabelText('Import employee file').getAttribute('accept')).toContain('.xlsx');
  expect(screen.getByLabelText('Import employee file').getAttribute('accept')).toContain('.xls');
  for(const section of ['Upload Aadhaar Card','Joining & Personal Details','Educational Details','Family Details','Previous Work Experience','Assets','Document Checklist'])expect(screen.getByRole('button',{name:new RegExp('^[1-7]\\s*'+section)})).toBeTruthy();
  expect(screen.queryByRole('button',{name:/Job & Posting Details/})).toBeNull();
  expect(screen.queryByRole('button',{name:/Contract & Policies/})).toBeNull();
  // The joining form's Assets step (owner, 15 Dec 2026: "joining form me bhi asset dene ka step add karo").
  expect(screen.getByRole('button',{name:/^\d+\s*Assets$/})).toBeTruthy();
  expect(screen.queryByText(/Approval Tracker/i)).toBeNull();
  expect(screen.getByRole('heading',{name:'Upload Aadhaar Card'})).toBeTruthy();
  expect(screen.queryByText('Fill Data by Candidate')).toBeNull();
  expect(screen.getByLabelText(/^Full Name \*/)).toBeTruthy();
  expect(screen.getByLabelText(/Employee Code/)).toBeTruthy();
  expect(screen.getByLabelText('Employee group')).toBeTruthy();
  expect(screen.getByRole('button',{name:'Upload Aadhaar Card'})).toBeTruthy();
  expect(screen.getByRole('button',{name:'Upload Aadhaar Front Image'})).toBeTruthy();
  expect(screen.getByRole('button',{name:'Upload Aadhaar Back Image'})).toBeTruthy();
  fireEvent.click(screen.getByRole('button',{name:'Upload Aadhaar Card'}));
  expect(screen.getByRole('button',{name:'Camera'})).toBeTruthy();
  expect(screen.getByRole('button',{name:'Gallery / Document'})).toBeTruthy();
  const aadhaarInput=screen.getByLabelText('Choose Aadhaar card from gallery');
  for(const format of ['.jpg','.jpeg','.png','.pdf'])expect(aadhaarInput.getAttribute('accept')).toContain(format);
  fireEvent.change(aadhaarInput,{target:{files:[new File(['aadhaar'],'aadhaar.pdf',{type:'application/pdf'})]}});
  await act(async()=>{fireEvent.click(screen.getByRole('button',{name:/Joining & Personal Details/}));});
  expect((screen.getByLabelText(/^Full Name \*/) as HTMLInputElement).required).toBe(true);
  expect((screen.getByLabelText(/Full Name as per Aadhaar/) as HTMLInputElement).required).toBe(true);
  /* Owner, 21 Nov 2026: name boxes refuse numbers (an Aadhaar number typed there is dropped); Aadhaar No. stays 12 digits. */
  for(const nameBox of [screen.getByLabelText(/Full Name as per Aadhaar/),screen.getByLabelText(/^Full Name \*/)] as HTMLInputElement[]){
   fireEvent.input(nameBox,{target:{value:'3432442334242342344434423'}});expect(nameBox.value).toBe('');
   fireEvent.input(nameBox,{target:{value:"Ram 12 Kumar D'Souza-Rao"}});expect(nameBox.value).toBe("Ram  Kumar D'Souza-Rao");
   expect(nameBox.pattern).toBe('[^0-9]+');
  }
  const aadhaarNo=screen.getByLabelText(/^Aadhaar No\./) as HTMLInputElement;
  fireEvent.input(aadhaarNo,{target:{value:'3432 4423 3424 2342'}});expect(aadhaarNo.value).toBe('343244233424');
  expect(aadhaarNo.pattern).toBe('[0-9]{12}');
  const email=screen.getByLabelText('Candidate E-mail') as HTMLInputElement;
  expect(email.required).toBe(false);
  expect(email.checkValidity()).toBe(true);
  const pan=screen.getByLabelText(/PAN No\./) as HTMLInputElement;
  expect(pan.required).toBe(false); // optional since 26 Dec 2026 (the Column Status file)
  expect((document.querySelector('select[name="Reference Type"]') as HTMLSelectElement).required).toBe(true);
  expect((screen.getByLabelText(/Reference Name/) as HTMLInputElement).required).toBe(true);
  /* 26 Dec 2026: the file's other mandatory boxes carry the star and are listed while blank; none of them is a stop. */
  const listedBoxes=['Date of Birth','Caste / Category','UAN No.','District','State','Pincode','Accommodation Type','Local / Non-local'];
  for(const name of listedBoxes){
   const control=document.querySelector(`[name="${name}"]`) as HTMLInputElement|HTMLSelectElement|null;
   expect(control,name).toBeTruthy();expect(control!.required,name).toBe(false);
   expect(control!.closest('label')!.querySelector('.listed-star'),name).toBeTruthy();
  }
  const blank=()=>screen.getByRole('status',{name:'Mandatory boxes still blank'}).textContent;
  expect(blank()).toContain('Mandatory boxes still blank (8)');
  const district=document.querySelector('[name="District"]') as HTMLInputElement,pin=document.querySelector('[name="Pincode"]') as HTMLInputElement;
  fireEvent.input(district,{target:{value:'Chandrapur'}});
  fireEvent.input(pin,{target:{value:'44 2401x9'}});expect(pin.value).toBe('442401');
  await waitFor(()=>expect(blank()).toContain('(6)'));
  expect(blank()).not.toContain('District');expect(blank()).toContain('They do not stop Submit');
  fireEvent.input(pan,{target:{value:'axbhg2345j'}});
  expect(pan.value).toBe('AXBHG2345J');
  expect(pan.checkValidity()).toBe(true);
  expect((screen.getByLabelText(/Employee Code/) as HTMLInputElement).required).toBe(true);
  const mobile=screen.getByLabelText(/^Mobile/);
  expect((mobile as HTMLInputElement).required).toBe(true);
  expect(mobile.getAttribute('pattern')).toBe('[0-9]{10}');
  expect(mobile.getAttribute('minlength')).toBe('10');
  expect(mobile.getAttribute('maxlength')).toBe('10');
  expect((screen.getByLabelText(/Employment Type/) as HTMLSelectElement).required).toBe(true);
  expect(Array.from((screen.getByLabelText(/Employment Type/) as HTMLSelectElement).options,option=>option.textContent)).toEqual(['Select','Permanent','Fixed-term','Contract','Trainee','Temporary','Probation']);
  expect(screen.getByRole('button',{name:'Employee Category'}).getAttribute('aria-required')).toBe('true');
  const employeeCategory=screen.getByRole('button',{name:'Employee Category'});
  fireEvent.click(employeeCategory);
  fireEvent.click(screen.getByRole('option',{name:'Staff'}));
  expect(screen.getByRole('button',{name:'Employee Category'}).textContent).toContain('Staff');
  expect((screen.getByLabelText(/A-Form No\./) as HTMLInputElement).required).toBe(false);
  const joiningDate=screen.getByLabelText(/Joining Date/) as HTMLInputElement;
  expect(joiningDate.min).toBe('1000-01-01');
  expect(joiningDate.max).toBe('9999-12-31');
  fireEvent.input(joiningDate,{target:{value:'20255-06-15'}});
  expect(joiningDate.value).toBe('2025-06-15');
  fireEvent.input(joiningDate,{target:{value:'2026-06-15'}});
  expect(joiningDate.value).toBe('2026-06-15');
  fireEvent.change(screen.getByLabelText('Select company'),{target:{value:'Caliber Mining And Logistics Ltd'}});
  fireEvent.change(screen.getByLabelText('Select region'),{target:{value:'Nagpur Corporate Office'}});
  fireEvent.change(screen.getAllByLabelText('Department').find(element=>!element.hasAttribute('name'))!,{target:{value:'Production'}});
  expect(screen.getAllByRole('option',{name:'Operations'}).length).toBeGreaterThan(0);
  expect(screen.queryByRole('option',{name:'Preventive Maintenance'})).toBeNull();
  fireEvent.change(screen.getAllByLabelText('Sub-department').find(element=>!element.hasAttribute('name'))!,{target:{value:'Operations'}});
  expect(screen.getAllByRole('option',{name:'Manager'}).length).toBeGreaterThan(0);
  expect(screen.queryByRole('option',{name:'Technician'})).toBeNull();
  fireEvent.change(screen.getAllByLabelText('Designation').find(element=>!element.hasAttribute('name'))!,{target:{value:'Manager'}});
  /* Region, site and department chosen at the top are filled into the form as read-only text, not dropdowns. */
  const autoFilled=(name:string)=>document.querySelector(`input[type="hidden"][name="${name}"]`) as HTMLInputElement;
  expect(autoFilled('Joining Category').value).toBe('CORPORATE');
  expect(autoFilled('Site').value).toBe('Nagpur CO');
  expect((screen.getAllByLabelText(/^Site\s*\*?$/).at(-1) as HTMLInputElement).value).toBe('Nagpur Corporate Office');
  expect(autoFilled('Department').value).toBe('Production');
  expect(autoFilled('Sub-department').value).toBe('Operations');
  expect(autoFilled('Designation').value).toBe('Manager');
  for(const name of ['Joining Category','Site','Department','Sub-department','Designation'])expect(document.querySelector(`select[name="${name}"]`)).toBeNull();
  expect((screen.getByLabelText(/Joining Category/) as HTMLInputElement).readOnly).toBe(true);
  expect(screen.getByLabelText(/^UAN No\./)).toBeTruthy();
  expect(screen.getByLabelText('ESIC')).toBeTruthy();
  expect((screen.getByLabelText(/Reference Name/) as HTMLInputElement).required).toBe(true);
  const referenceType=screen.getByLabelText(/Reference Type/);
  expect((referenceType as HTMLSelectElement).required).toBe(true);
  expect((referenceType as HTMLSelectElement).validity.valueMissing).toBe(true);
  expect(within(referenceType).queryAllByRole('option').map(option=>option.textContent)).toEqual(['Select','Regional HR Manager','Supervisor','Driver','Others']);
  const otherReference=screen.getByLabelText('Write the other reference type') as HTMLInputElement;
  expect(otherReference.hidden).toBe(true);
  fireEvent.change(referenceType,{target:{value:'Others'}});
  expect(otherReference.hidden).toBe(false);
  expect(otherReference.required).toBe(true);
  expect(referenceType.closest('label')).toBe(otherReference.closest('label'));
  fireEvent.change(referenceType,{target:{value:'Supervisor'}});
  expect(otherReference.hidden).toBe(true);
  expect(otherReference.required).toBe(false);
  expect((screen.getByLabelText(/Emergency Contact Name/) as HTMLInputElement).required).toBe(true);
  expect((screen.getByLabelText(/Emergency Contact Number/) as HTMLInputElement).required).toBe(true);
  const salarySection=screen.getByRole('heading',{name:'Salary Details'}).closest('section')!;
  const salary=within(salarySection);
  const salaryType=salary.getByLabelText(/^Salary Type/);
  expect(salary.getByLabelText(/^PT State/)).toBeTruthy();
  expect(salary.queryByLabelText('Bank Name')).toBeNull();
  expect(within(salaryType).queryAllByRole('option').map(option=>option.textContent)).toEqual(['Select','HPC Rate (Govt daily wage)','Non-HPC (Fixed monthly salary)','SITE_STAFF (Non-HPC, PH not paid)','Standard Salary (Corporate / Head Office)','Standard Salary (Women)','Without Compliance']);
  fireEvent.change(salaryType,{target:{value:'HPC'}});
  fireEvent.change(screen.getByLabelText(/^Skill Category/),{target:{value:'1341'}});
  expect((screen.getByLabelText(/^Govt Wage Rate/) as HTMLInputElement).value).toBe('₹1,341 / day');
  expect((screen.getByLabelText(/^Gross Salary \(for 26 days\)/) as HTMLInputElement).value).toContain('₹34,866');
  const siteProject=screen.getByLabelText(/^Site \/ Project/) as HTMLSelectElement;
  expect([...siteProject.options].map(option=>option.value)).toEqual(['','Nagpur Corporate Office']);
  fireEvent.change(siteProject,{target:{value:'Nagpur Corporate Office'}});
  expect((screen.getByLabelText(/^Food \(Mess\) Deduction/) as HTMLInputElement).value).toBe('No deduction');
  fireEvent.click(salary.getByText('View full salary summary ›'));
  expect(screen.getByRole('dialog',{name:'Salary Summary'})).toBeTruthy();
  fireEvent.click(screen.getByRole('button',{name:'Close'}));
  expect(screen.getByRole('heading',{name:'Job & Posting Details'})).toBeTruthy();
  expect(screen.getByRole('heading',{name:'Bank Details'})).toBeTruthy();
  expect(screen.getByLabelText(/^Bank Name/)).toBeRequired();
  expect(screen.getByLabelText(/^Account No/)).toBeRequired();
  expect(screen.getByLabelText('New Account No')).not.toBeRequired();
  // 30 Dec 2026: the form says this is the first bank account and where more are kept.
  expect(screen.getByRole('note',{name:'Bank accounts'})).toHaveTextContent(/first bank account.*under Bank accounts/);
  // 30 Dec 2026: a second bank account can be entered, optional, kept Inactive.
  const secondBank=within(screen.getByRole('group',{name:'Second bank account'}));
  for(const box of ['Second Bank Name','Second Account No','Second IFSC Code','Second Branch Name'])expect(secondBank.getByLabelText(box)).not.toBeRequired();
  expect(screen.getByRole('note',{name:'Second bank account rule'})).toHaveTextContent(/Kept as Inactive.*once the joining is approved/);
  fireEvent.input(secondBank.getByLabelText('Second Account No'),{target:{value:'11 00-22a003300'}});
  expect(secondBank.getByLabelText('Second Account No')).toHaveValue('110022003300');
  expect(screen.getByLabelText(/^IFSC Code/)).toBeRequired();
  expect(screen.getByLabelText(/^Branch Name/)).toBeRequired();
  expect(screen.getByLabelText(/^Payment Mode/)).toBeRequired();
  expect(screen.queryByRole('option',{name:'CASH'})).toBeNull();
  expect(screen.getAllByRole('option',{name:'BANK'}).length).toBeGreaterThan(0);
  expect(screen.getByLabelText(/Employment Type/)).toBeTruthy();
  expect(screen.queryByRole('heading',{name:/Mine Compliance/})).toBeNull();
  view.rerender(<EmployeeLocation employeeGroup="OB / COAL"/>);
  expect(Array.from((screen.getByLabelText('Select region') as HTMLSelectElement).options,option=>option.text)).toEqual(['Select region','WCL','NCL']);
  expect((screen.getByLabelText('Select region') as HTMLSelectElement).value).toBe('');
  fireEvent.change(screen.getByLabelText('Choose Aadhaar card from gallery'),{target:{files:[new File(['aadhaar'],'aadhaar.pdf',{type:'application/pdf'})]}});
  await act(async()=>{fireEvent.click(screen.getByRole('button',{name:/Joining & Personal Details/}));});
  fireEvent.change(screen.getByLabelText('Select region'),{target:{value:'WCL'}});
  expect(screen.getAllByRole('option',{name:'Sasti OB'}).length).toBeGreaterThan(0);
  fireEvent.change(screen.getByLabelText('Select site'),{target:{value:'Sasti OB'}});
  expect((document.querySelector('input[type="hidden"][name="Joining Category"]') as HTMLInputElement).value).toBe('WCL');
  expect((document.querySelector('input[type="hidden"][name="Site"]') as HTMLInputElement).value).toBe('Sasti OB');
  expect(screen.queryByRole('heading',{name:/Mine Compliance/})).toBeNull();
  fireEvent.click(screen.getByRole('button',{name:'Employee Category'}));
  fireEvent.click(screen.getByRole('option',{name:'Staff'}));
  expect(screen.getByRole('heading',{name:/Mine Compliance/})).toBeTruthy();
  expect((screen.getByLabelText(/Medical Examination Date/) as HTMLInputElement).required).toBe(false);
  expect(screen.getByLabelText(/Safety Induction Date/)).toBeTruthy();
  expect(screen.queryByLabelText(/Driving Licence No/)).toBeNull();
  expect(screen.getByLabelText('Upload Driving licence')).not.toBeRequired();
  // The licence check consent is for drivers and operators only, and optional for them (owner, 24 Dec 2026).
  expect(screen.queryByLabelText('Upload Driving licence check consent')).toBeNull();
  fireEvent.click(screen.getByRole('button',{name:'Employee Category'}));
  fireEvent.click(within(screen.getByRole('listbox',{name:'Employee Category options'})).getByRole('option',{name:'Driver'}));
  expect(screen.getByRole('button',{name:'Employee Category'}).textContent).toContain('Driver');
  expect(screen.getByLabelText('Upload Driving licence check consent')).not.toBeRequired();
  expect(matchChecklistDocument('Ramesh DL consent.pdf',['Driving licence','Driving licence check consent'])).toBe('Driving licence check consent');
  expect(matchChecklistDocument('Ramesh DL.pdf',['Driving licence','Driving licence check consent'])).toBe('Driving licence');
  expect((screen.getByLabelText(/A-Form No\./) as HTMLInputElement).required).toBe(false);
  const leaveAvailable=screen.getByLabelText(/Leave Available/) as HTMLInputElement;
  expect(leaveAvailable.type).toBe('checkbox');
  expect(leaveAvailable.checked).toBe(false);
  fireEvent.click(leaveAvailable);
  expect(leaveAvailable.checked).toBe(true);
  expect(joiningOfficeData({'Leave Available':'Yes'})['Leave Available']).toBe('Yes');
  expect(screen.queryByRole('button',{name:/Mine Compliance/})).toBeNull();
  expect(screen.getByRole('heading',{name:/Mine Compliance/})).toBeTruthy();
  expect(screen.getByLabelText(/Medical Examination Date/)).toBeTruthy();
  expect((screen.getByLabelText(/Driving Licence No/) as HTMLInputElement).required).toBe(true);
  expect((screen.getByLabelText(/DL Issue Date/) as HTMLInputElement).required).toBe(true);
  expect((screen.getByLabelText(/DL Valid Upto/) as HTMLInputElement).required).toBe(true);
  expect(screen.queryByRole('button',{name:/Contract & Policies/})).toBeNull();
  // The joining form's Assets step (owner, 15 Dec 2026: "joining form me bhi asset dene ka step add karo").
  expect(screen.getByRole('button',{name:/^\d+\s*Assets$/})).toBeTruthy();
  for(const [name,value] of [['A-Form No.','AF-1'],['Full Name','Employee One'],['Full Name as per Aadhaar','Employee One'],['Employee Code','EMP-1'],['Father / Spouse Name','Parent One'],['Mobile','9876543210'],['Candidate E-mail','employee@example.com'],['Aadhaar No.','123412341234'],['PAN No.','ABCDE1234F']] as const)fireEvent.input(document.querySelector(`[name="${name}"]`)!,{target:{value}});
  fireEvent.change(screen.getByLabelText(/Joining Date/),{target:{value:'2026-10-26'}});
  fireEvent.change(screen.getByLabelText(/Shift/),{target:{value:'General'}});
  fireEvent.change(screen.getByLabelText(/Employment Type/),{target:{value:'Permanent'}});
  fireEvent.change(screen.getByLabelText(/Medical Examination Date/),{target:{value:'2026-10-26'}});
  await act(async()=>{fireEvent.click(screen.getByRole('button',{name:/Educational Details/}));});
  expect(screen.getByLabelText('Qualification 1')).toBeTruthy();
  expect(screen.getAllByRole('option',{name:'10th Pass'}).length).toBeGreaterThan(0);
  expect(screen.getAllByRole('option',{name:'12th Pass'}).length).toBeGreaterThan(0);
  const educationRows=Array.from(document.querySelectorAll('.education-table tbody tr'));
  expect(educationRows.map(row=>row.querySelector('.education-level')?.textContent)).toEqual(['10th / Matriculation','12th / Diploma','Graduation','Post Graduation','Other']);
  const optionsOf=(row:number)=>Array.from((screen.getByLabelText('Qualification '+row) as HTMLSelectElement).options,option=>option.text);
  expect(optionsOf(1)).toEqual(['Select','10th Pass','Other']);
  expect(optionsOf(2)).toEqual(['Select','12th Pass','Diploma','ITI','Other']);
  expect(optionsOf(3)).toContain('BTech – Bachelor of Technology');
  expect(optionsOf(3)).not.toContain('MBA – Master of Business Administration');
  expect(optionsOf(4)).toContain('MBA – Master of Business Administration');
  expect(optionsOf(4)).not.toContain('MBBS – Bachelor of Medicine and Bachelor of Surgery');
  expect((screen.getByLabelText('Qualification 5') as HTMLInputElement).tagName).toBe('INPUT');
  for(const level of ['10th / Matriculation','12th / Diploma','Graduation','Post Graduation','Other']){const upload=screen.getByLabelText(`Upload ${level} certificate`) as HTMLInputElement;expect(upload.type).toBe('file');expect(upload.required).toBe(false);}
  for(const control of Array.from(document.querySelectorAll<HTMLInputElement|HTMLSelectElement>('.education-table [name]')))expect(control.required).toBe(false);
  fireEvent.change(screen.getByLabelText('Qualification 1'),{target:{value:'Other'}});
  expect((screen.getByLabelText('Qualification 1') as HTMLInputElement).placeholder).toBe('Enter qualification');
  await act(async()=>{fireEvent.click(screen.getByRole('button',{name:/Family Details/}));});
  expect(screen.getByLabelText(/^Marital Status/)).toBeRequired();
  expect(screen.queryByLabelText('Dependent? (Y/N) 1')).toBeNull();
  expect(screen.getByLabelText('Family Member Name 1')).toBeTruthy();
  expect(Array.from((screen.getByLabelText('Relationship 1') as HTMLSelectElement).options,option=>option.text)).toEqual(['Select nominee','Father / Mother','Husband / Wife']);
  for(let row=2;row<=5;row++)expect(Array.from((screen.getByLabelText('Relationship '+row) as HTMLSelectElement).options,option=>option.text)).toEqual(['Select relationship','Mother','Father','Husband/Wife','Son','Daughter']);
  fireEvent.change(screen.getByLabelText('Relationship 1'),{target:{value:'Husband/Wife'}});
  expect((screen.getByLabelText('Relationship 1') as HTMLSelectElement).value).toBe('Husband/Wife');
  expect(Array.from((screen.getByLabelText('Relationship 2') as HTMLSelectElement).options).find(option=>option.value==='Husband/Wife')).toMatchObject({hidden:true,disabled:true});
  fireEvent.change(screen.getByLabelText('Relationship 2'),{target:{value:'Father'}});
  expect(Array.from((screen.getByLabelText('Relationship 3') as HTMLSelectElement).options).find(option=>option.value==='Father')).toMatchObject({hidden:true,disabled:true});
  fireEvent.change(screen.getByLabelText('Relationship 1'),{target:{value:''}});
  expect(Array.from((screen.getByLabelText('Relationship 3') as HTMLSelectElement).options).find(option=>option.value==='Husband/Wife')).toMatchObject({hidden:false,disabled:false});
  expect(screen.getByLabelText('Contact No. 1')).toBeTruthy();
  expect(screen.getByRole('columnheader',{name:'Age'})).toBeTruthy();
  const familyDob=screen.getByLabelText('Date of Birth 1') as HTMLInputElement;
  const joiningForm=familyDob.form!;
  fireEvent.input(familyDob,{target:{value:'15032000'}});
  expect(familyDob.value).toBe('15/03/2000');
  expect(screen.getByLabelText('Age 1').textContent).toMatch(/\d+ years?, \d+ months?, \d+ days?/);
  expect(screen.getByLabelText('Age 2').textContent).toBe('—');
  await act(async()=>{fireEvent.click(screen.getByRole('button',{name:/Previous Work Experience/}));});
  expect(new FormData(joiningForm).get('Date of Birth 1')).toBe('2000-03-15');
  await act(async()=>{fireEvent.click(screen.getByRole('button',{name:/Family Details/}));});
  expect(familyDob.value).toBe('15/03/2000');
  fireEvent.change(familyDob,{target:{value:''}});
  expect(screen.getByLabelText('Age 1').textContent).toBe('—');
  expect(new FormData(joiningForm).get('Date of Birth 1')).toBe('');
  await act(async()=>{fireEvent.click(screen.getByRole('button',{name:/Previous Work Experience/}));});
  expect(screen.getByLabelText('Employer Name 1')).toBeTruthy();
  const fresher=screen.getByRole('button',{name:/Fresher/});
  expect(fresher).toHaveClass('fresher-shortcut');
  fireEvent.click(fresher);
  expect(screen.getByRole('heading',{name:'Document Checklist',level:2})).toBeTruthy();
  await act(async()=>{fireEvent.click(screen.getByRole('button',{name:/Previous Work Experience/}));});
  expect((screen.getByLabelText('From Date 1') as HTMLInputElement).min).toBe('1000-01-01');
  for(let row=1;row<=5;row++)for(const label of ['From Date','To Date']){
   const input=screen.getByLabelText(label+' '+row) as HTMLInputElement;
   expect(input.max).toBe('9999-12-31');
   fireEvent.input(input,{target:{value:'20255-06-15'}});expect(input.value).toBe('2025-06-15');
   fireEvent.input(input,{target:{value:'2024-01-31'}});expect(input.value).toBe('2024-01-31');
  }
  expect(screen.getByRole('columnheader',{name:'Work Duration'})).toBeTruthy();
  fireEvent.change(screen.getByLabelText('From Date 1'),{target:{value:'2020-01-15'}});
  fireEvent.change(screen.getByLabelText('To Date 1'),{target:{value:'2023-03-20'}});
  expect(screen.getByLabelText('Work Duration 1').textContent).toBe('3 years, 2 months, 5 days');
  expect((screen.getByLabelText('To Date 1') as HTMLInputElement).min).toBe('2020-01-15');
  expect((screen.getByLabelText('From Date 2') as HTMLInputElement).min).toBe('2023-03-21');
  fireEvent.change(screen.getByLabelText('From Date 2'),{target:{value:'2023-03-20'}});
  expect((screen.getByLabelText('From Date 2') as HTMLInputElement).validationMessage).toBe('The next From Date must be after the previous To Date.');
  fireEvent.change(screen.getByLabelText('From Date 2'),{target:{value:'2023-03-21'}});
  expect((screen.getByLabelText('From Date 2') as HTMLInputElement).validationMessage).toBe('');
  fireEvent.change(screen.getByLabelText('To Date 1'),{target:{value:'2019-01-15'}});
  expect(screen.getByLabelText('Work Duration 1').textContent).toBe('Check date range');
  fireEvent.change(screen.getByLabelText('To Date 1'),{target:{value:''}});
  expect(screen.getByLabelText('Work Duration 1').textContent).toBe('—');
  expect(screen.getByLabelText('Last Drawn Salary 1')).toBeTruthy();
  expect(screen.getByLabelText('Reason for Leaving 1')).toBeTruthy();
  expect(screen.queryByLabelText('Last Drawn Salary / Reason for Leaving 1')).toBeNull();
  await act(async()=>{fireEvent.click(screen.getByRole('button',{name:/Document Checklist/}));});
  expect(screen.queryByRole('columnheader',{name:'Mandatory / Conditional'})).toBeNull();
  for(const input of screen.getAllByLabelText(/^Upload /))expect(input.getAttribute('accept')).toBe(input.getAttribute('aria-label')==='Upload Candidate photo'?'.jpg,.jpeg,.png,image/jpeg,image/png':'.jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf');
  expect((screen.getByLabelText('Upload Candidate photo') as HTMLInputElement).required).toBe(true);
  expect((screen.getByLabelText('Upload Aadhaar (masked display)') as HTMLInputElement).required).toBe(true);
  expect((screen.getByLabelText('Upload PAN') as HTMLInputElement).required).toBe(false);
  const fetchedAadhaar=screen.getByLabelText('Upload Aadhaar (masked display)') as HTMLInputElement;
  expect(fetchedAadhaar.files?.[0]?.name).toBe('aadhaar.pdf');
  expect(fetchedAadhaar.closest('tr')?.querySelector<HTMLButtonElement>('button.preview')).toBeEnabled();
  expect(fetchedAadhaar.closest('tr')?.querySelector<HTMLButtonElement>('button.remove')).toBeEnabled();
  expect(screen.getByLabelText('Upload VTC certificate')).toBeTruthy();
  expect(screen.getByLabelText('Upload Medical fitness certificate')).toBeTruthy();
  expect((screen.getByLabelText('Upload VTC certificate') as HTMLInputElement).required).toBe(false);
  expect((screen.getByLabelText('Upload Medical fitness certificate') as HTMLInputElement).required).toBe(false);
  expect(screen.getByLabelText('Upload Driving licence')).toBeRequired();
  expect(screen.getByRole('button',{name:'Bulk Upload'})).toBeTruthy();
  // Import with filter: the files open in the preview first; an unticked file is never added.
  fireEvent.change(screen.getByLabelText('Bulk upload documents'),{target:{files:[new File(['a'],'offer.pdf',{type:'application/pdf'}),new File(['b'],'photo.png',{type:'image/png'}),new File(['c'],'old scan.png',{type:'image/png'})]}});
  const bulkPreview=screen.getByRole('dialog',{name:'Import with filter: Bulk upload documents'});
  expect(screen.queryByText(/Bulk uploaded documents \(/)).toBeNull();
  fireEvent.click(within(bulkPreview).getByRole('checkbox',{name:/^Import old scan\.png/}));
  await act(async()=>{fireEvent.click(within(bulkPreview).getByRole('button',{name:'Import 2 files'}));});
  expect(screen.queryByRole('dialog',{name:/Import with filter/})).toBeNull();
  expect(await screen.findByText('Bulk uploaded documents (2)')).toBeTruthy();
  expect(screen.queryByText('old scan.png')).toBeNull();
  fireEvent.click(screen.getByText('offer.pdf').closest('tr')!.querySelector<HTMLButtonElement>('button.remove')!);
  expect(screen.getByText('Bulk uploaded documents (1)')).toBeTruthy();expect(screen.getByText('photo.png')).toBeTruthy();expect(screen.queryByText('offer.pdf')).toBeNull();
  expect(screen.getByLabelText('Upload Operator competency certificate')).toBeTruthy();
  view.rerender(<EmployeeLocation employeeGroup="Corporate / HO"/>);
  expect(Array.from((screen.getByLabelText('Select region') as HTMLSelectElement).options,option=>option.text)).toEqual(['Select region','Nagpur Corporate Office','Chandrapur Head Office']);
  expect((screen.getByLabelText('Select region') as HTMLSelectElement).value).toBe('');
  expect(screen.queryByLabelText('Select site')).toBeNull();
  expect(screen.getAllByRole('option',{name:'Nagpur Corporate Office'}).length).toBeGreaterThan(0);
  expect(screen.getAllByRole('option',{name:'Chandrapur Head Office'}).length).toBeGreaterThan(0);
  expect(screen.getByRole('option',{name:'KSR FREIGHT CARRIERS'})).toBeTruthy();
  await act(async()=>{fireEvent.click(screen.getByRole('button',{name:/Document Checklist/}));});
  expect((screen.getByLabelText('Upload VTC certificate') as HTMLInputElement).required).toBe(false);
  expect((screen.getByLabelText('Upload Medical fitness certificate') as HTMLInputElement).required).toBe(false);
  expect(screen.queryByLabelText('Upload Signed offer letter')).toBeNull();
  expect(screen.queryByLabelText('Upload Signed appointment letter')).toBeNull();
  fireEvent.click(screen.getByRole('button',{name:'Update Existing Employee'}));
  expect(screen.getByRole('button',{name:'Delete All'}).hasAttribute('disabled')).toBe(true);
  const sectionHeading=screen.getByRole('heading',{name:'Joining & Personal Details'}).parentElement?.parentElement;
  expect(sectionHeading?.querySelector('.joining-heading-tools')?.contains(screen.getByRole('button',{name:'Import'}))).toBe(true);
  expect(sectionHeading?.querySelector('.joining-heading-tools')?.contains(screen.getByRole('button',{name:/Print\/Export/}))).toBe(true);
  expect(sectionHeading?.querySelector('.joining-heading-tools')?.contains(screen.getByRole('button',{name:'Delete All'}))).toBe(true);
  expect(screen.queryByRole('textbox')).toBeNull();
  expect(screen.queryByRole('columnheader',{name:'Sr. No.'})).toBeNull();
  expect(screen.getByRole('columnheader',{name:'Employee Code'})).toBeTruthy();
  expect(screen.getByRole('columnheader',{name:'ESIC Applicable'})).toBeTruthy();
  await act(async()=>{fireEvent.click(screen.getByRole('button',{name:/Job & Posting Details/}));});
  expect(screen.getByRole('columnheader',{name:'Site *'})).toBeTruthy();
  await act(async()=>{fireEvent.click(screen.getByRole('button',{name:/Educational Details/}));});
  expect(screen.getByRole('columnheader',{name:'Qualification'})).toBeTruthy();
  view.rerender(<EmployeeLocation employeeGroup="OB / COAL"/>);
  expect(screen.getByRole('option',{name:'WCL'})).toBeTruthy();
  expect(screen.getByRole('option',{name:'NCL'})).toBeTruthy();
  fireEvent.change(screen.getByLabelText('Select region'),{target:{value:'WCL'}});
  for(const site of ['Sasti OB','Dhoptala OB 2nd','Majri OB','Gauri Pauni OB 2nd','Lalpeth OB'])expect(screen.getAllByRole('option',{name:site}).length).toBeGreaterThan(0);
  fireEvent.change(screen.getByLabelText('Select region'),{target:{value:'NCL'}});
  for(const site of ['Jayant OB','Dudhichua OB East','Dudhichua OB West'])expect(screen.getAllByRole('option',{name:site}).length).toBeGreaterThan(0);
  expect(screen.getByRole('button',{name:/Mine Compliance/})).toBeTruthy();
  fireEvent.click(screen.getByRole('button',{name:/Mine Compliance/}));
  expect(screen.getByRole('columnheader',{name:'Medical Examination Date'})).toBeTruthy();
  view.rerender(<EmployeeLocation employeeGroup="Corporate / HO"/>);
  fireEvent.click(screen.getByRole('button',{name:'Reports'}));
  expect(screen.getByRole('button',{name:'Region Employee Details'})).toBeTruthy();
  expect(screen.queryByRole('button',{name:'Department & Designation'})).toBeNull();
  fireEvent.click(screen.getByRole('button',{name:'Region Employee Details'}));
  expect(screen.getAllByRole('option',{name:'Nagpur Corporate Office'}).length).toBeGreaterThan(0);
  expect(screen.getAllByRole('option',{name:'Chandrapur Head Office'}).length).toBeGreaterThan(0);
  expect(screen.getByText('Sign in to load Pulse C-Directory.')).toBeTruthy();
 },90000);

 it('blocks Save & Continue and final submission when a required joining field is empty',async()=>{
  const {container}=render(<EmployeeLocation/>);
  fireEvent.click(screen.getByRole('button',{name:'Save & Continue'}));
  expect(screen.getByRole('alert')).toHaveTextContent('Please upload the Aadhaar document');
  const file=new File(['document'],'aadhaar.pdf',{type:'application/pdf'});
  await act(async()=>{fireEvent.change(screen.getByLabelText('Choose Aadhaar card from gallery'),{target:{files:[file]}});});
  fireEvent.click(screen.getByRole('button',{name:'Save & Continue'}));
  fireEvent.change(screen.getByLabelText('Select region'),{target:{value:'Nagpur Corporate Office'}});
  const scannedName=screen.getByLabelText(/Full Name as per Aadhaar/);
  expect(scannedName).toBeEnabled();
  fireEvent.change(scannedName,{target:{value:'   '}});
  fireEvent.click(screen.getByRole('button',{name:'Save & Continue'}));
  expect(screen.getByRole('alert')).toHaveTextContent('Full Name as per Aadhaar');
  expect(screen.getByRole('heading',{name:'Joining & Personal Details',level:2})).toBeVisible();
  fireEvent.click(screen.getByRole('button',{name:/Document Checklist/}));
  fireEvent.submit(container.querySelector('form.joining-form')!);
  expect(screen.getByRole('alert')).toHaveTextContent('Full Name as per Aadhaar');
  expect(screen.getByRole('heading',{name:'Joining & Personal Details',level:2})).toBeVisible();
 });
 it('lets the joining form pick Department, Sub-department and Designation when the top bar leaves them empty',async()=>{
  render(<EmployeeLocation/>);
  await act(async()=>{fireEvent.change(screen.getByLabelText('Choose Aadhaar card from gallery'),{target:{files:[new File(['aadhaar'],'aadhaar.pdf',{type:'application/pdf'})]}});});
  await act(async()=>{fireEvent.click(screen.getByRole('button',{name:/Joining & Personal Details/}));});
  const pick=(name:string)=>document.querySelector(`select[name="${name}"]`) as HTMLSelectElement;
  expect(pick('Sub-department').disabled).toBe(true);
  fireEvent.change(pick('Department'),{target:{value:'Maintenance'}});
  expect(pick('Department').value).toBe('Maintenance');
  expect(pick('Sub-department').disabled).toBe(false);
  expect(Array.from(pick('Sub-department').options,option=>option.value)).toEqual(['','Preventive Maintenance','Breakdown Maintenance']);
  fireEvent.change(pick('Sub-department'),{target:{value:'Breakdown Maintenance'}});
  expect(pick('Sub-department').value).toBe('Breakdown Maintenance');
  fireEvent.change(pick('Designation'),{target:{value:'Technician'}});
  expect(pick('Designation').value).toBe('Technician');
  fireEvent.change(pick('Department'),{target:{value:'Production'}});
  expect(pick('Sub-department').value).toBe('');
  expect(pick('Designation').disabled).toBe(true);
 });
 it('makes Police verification and Self declaration mandatory at joining for a WCL LOCAL resident and gives NCL 20 days',async()=>{
  render(<EmployeeLocation employeeGroup="OB / COAL"/>);
  fireEvent.change(screen.getByLabelText('Select company'),{target:{value:'Caliber Mining And Logistics Ltd'}});
  const checklist=()=>fireEvent.click(screen.getByRole('button',{name:/Document Checklist/}));
  fireEvent.change(screen.getByLabelText('Select region'),{target:{value:'WCL'}});
  fireEvent.change(document.querySelector('[name="Resident"]')!,{target:{value:'LOCAL'}});
  await act(async()=>{checklist();});
  for(const name of ['Police verification','Self declaration form']){expect(screen.getByLabelText(`Upload ${name}`)).toBeRequired();expect(screen.getByLabelText(`Upload ${name}`).closest('tr')).toHaveTextContent('Mandatory at joining (WCL)');}
  for(const resident of ['CAMP','Non-local','']){
   fireEvent.change(document.querySelector('[name="Resident"]')!,{target:{value:resident}});
   for(const name of ['Police verification','Self declaration form']){expect(screen.getByLabelText(`Upload ${name}`)).not.toBeRequired();expect(screen.getByLabelText(`Upload ${name}`).closest('tr')).toHaveTextContent('Optional – needed only for LOCAL resident');}
  }
  fireEvent.change(document.querySelector('[name="Resident"]')!,{target:{value:'LOCAL'}});
  fireEvent.change(screen.getByLabelText('Select region'),{target:{value:'NCL'}});
  for(const name of ['Police verification','Self declaration form']){expect(screen.getByLabelText(`Upload ${name}`)).not.toBeRequired();expect(screen.getByLabelText(`Upload ${name}`).closest('tr')).toHaveTextContent('Within 20 days of joining (NCL)');}
 });
 it('blocks a Corporate / HO operator submission without a driving licence upload',async()=>{
  const {container}=render(<EmployeeLocation/>);
  const setField=(name:string,value:string)=>fireEvent.change(container.querySelector(`[name="${name}"]`)!,{target:{value}});
  const upload=(label:string,name:string,type:string)=>fireEvent.change(screen.getByLabelText(label),{target:{files:[new File(['document'],name,{type})]}});
  await act(async()=>{upload('Choose Aadhaar card from gallery','aadhaar.pdf','application/pdf');});
  fireEvent.click(screen.getByRole('button',{name:/Joining & Personal Details/}));
  fireEvent.change(screen.getByLabelText('Select region'),{target:{value:'Nagpur Corporate Office'}});
  fireEvent.change(screen.getByLabelText('Department',{exact:true,selector:'select:not([name])'}),{target:{value:'Operator'}});
  fireEvent.change(screen.getByLabelText('Sub-department',{exact:true,selector:'select:not([name])'}),{target:{value:'Drilling'}});
  fireEvent.change(screen.getByLabelText('Designation',{exact:true,selector:'select:not([name])'}),{target:{value:'Drill Operator'}});
  for(const [field,value] of Object.entries({'Identification Mark':'Mole on left hand','Marital Status':'Unmarried','Full Name as per Aadhaar':'Employee One','Father / Spouse Name':'Parent One','Aadhaar No.':'234500000000','Full Name':'Employee One','Employee Code':'EMP-1','Mobile':'9876543210','Candidate E-mail':'employee@example.com','PAN No.':'ABCDE1234F','Present Address':'Nagpur','Reference Type':'Supervisor','Reference Name':'Supervisor One','Emergency Contact Name':'Contact One','Emergency Contact Number':'9876543211','Reporting To':'Manager','Joining Date':'2026-11-12','Shift':'General','Working Hours':'12 hours','Employment Type':'Permanent','Salary Type':'STD','Monthly Gross Salary':'30000','Site / Project':'Nagpur Corporate Office','Bank Name':'State Bank of India','Account No':'1234567890','IFSC Code':'SBIN0001234','Branch Name':'Nagpur','Payment Mode':'BANK'}))setField(field,value);
  const employment=screen.getByLabelText(/Employment Type/) as HTMLSelectElement;
  employment.add(new Option('Unsupported','Unsupported'));
  setField('Employment Type','Unsupported');
  fireEvent.click(screen.getByRole('button',{name:'Save & Continue'}));
  expect(screen.getByRole('alert')).toHaveTextContent('valid Employment Type');
  setField('Employment Type','Probation');
  fireEvent.click(screen.getByRole('button',{name:'Save & Continue'}));
  expect(screen.getByRole('heading',{name:'Educational Details',level:2})).toBeVisible();
  for(const [field,value] of Object.entries({'Family Member Name 1':'Parent One','Relationship 1':'Father/Mother','Aadhaar Number 1':'234500000001','Date of Birth 1':'1970-01-01','Contact No. 1':'9876543212','Occupation 1':'Home'}))setField(field,value);
  fireEvent.click(screen.getByRole('button',{name:/Document Checklist/}));
  upload('Upload Candidate photo','photo.jpg','image/jpeg');
  upload('Upload Aadhaar (masked display)','aadhaar.pdf','application/pdf');
  // 29 Dec 2026: the bank passbook (or a cancelled cheque) is mandatory for everybody; it is shown and asked by its new name.
  expect(screen.getByLabelText('Upload Bank proof / cancelled cheque')).toBeRequired();
  expect(screen.getByText('Bank passbook / cancelled cheque')).toBeVisible();
  fireEvent.click(screen.getByRole('button',{name:'Submit Employee'}));
  expect(screen.getByRole('alert')).toHaveTextContent('Please upload the mandatory document: Bank passbook / cancelled cheque.');
  upload('Upload Bank proof / cancelled cheque','passbook.jpg','image/jpeg');
  expect(screen.getByLabelText('Upload Driving licence')).toBeRequired();
  fireEvent.click(screen.getByRole('button',{name:'Submit Employee'}));
  expect(screen.getByRole('alert')).toHaveTextContent('Please upload the mandatory document: Driving licence.');
 });
 it('stops an unmarried employee whose row 1 nominee is a husband or wife',async()=>{
  const {container}=render(<EmployeeLocation/>);
  const setField=(name:string,value:string)=>fireEvent.change(container.querySelector(`[name="${name}"]`)!,{target:{value}});
  const upload=(label:string,name:string,type:string)=>fireEvent.change(screen.getByLabelText(label),{target:{files:[new File(['document'],name,{type})]}});
  await act(async()=>{upload('Choose Aadhaar card from gallery','aadhaar.pdf','application/pdf');});
  fireEvent.click(screen.getByRole('button',{name:/Joining & Personal Details/}));
  fireEvent.change(screen.getByLabelText('Select region'),{target:{value:'Nagpur Corporate Office'}});
  fireEvent.change(screen.getByLabelText('Department',{exact:true,selector:'select:not([name])'}),{target:{value:'Operator'}});
  fireEvent.change(screen.getByLabelText('Sub-department',{exact:true,selector:'select:not([name])'}),{target:{value:'Drilling'}});
  fireEvent.change(screen.getByLabelText('Designation',{exact:true,selector:'select:not([name])'}),{target:{value:'Drill Operator'}});
  for(const [field,value] of Object.entries({'Identification Mark':'Mole on left hand','Marital Status':'Married','Full Name as per Aadhaar':'Employee One','Father / Spouse Name':'Parent One','Aadhaar No.':'234500000000','Full Name':'Employee One','Employee Code':'EMP-1','Mobile':'9876543210','Candidate E-mail':'employee@example.com','PAN No.':'ABCDE1234F','Present Address':'Nagpur','Reference Type':'Supervisor','Reference Name':'Supervisor One','Emergency Contact Name':'Contact One','Emergency Contact Number':'9876543211','Reporting To':'Manager','Joining Date':'2026-11-12','Shift':'General','Working Hours':'12 hours','Employment Type':'Permanent','Salary Type':'STD','Monthly Gross Salary':'30000','Site / Project':'Nagpur Corporate Office','Bank Name':'State Bank of India','Account No':'1234567890','IFSC Code':'SBIN0001234','Branch Name':'Nagpur','Payment Mode':'BANK'}))setField(field,value);
  for(const [field,value] of Object.entries({'Family Member Name 1':'Partner One','Relationship 1':'Husband/Wife','Aadhaar Number 1':'234500000001','Date of Birth 1':'1990-01-01','Contact No. 1':'9876543212','Occupation 1':'Home'}))setField(field,value);
  setField('Marital Status','Unmarried');
  fireEvent.click(screen.getByRole('button',{name:/Document Checklist/}));
  upload('Upload Candidate photo','photo.jpg','image/jpeg');
  upload('Upload Aadhaar (masked display)','aadhaar.pdf','application/pdf');
  upload('Upload Bank proof / cancelled cheque','passbook.jpg','image/jpeg');
  upload('Upload Driving licence','licence.pdf','application/pdf');
  fireEvent.click(screen.getByRole('button',{name:'Submit Employee'}));
  expect(screen.getByRole('alert')).toHaveTextContent('Row 1 is the nominee: select Father / Mother.');
 });
});


describe('Aadhaar printed field positions',()=>{
 it('prefers the holder name above DOB over repeated names in the address',()=>{
  const text='To\nOther Person Name\nS/O: Sanjay Umate\nOther Person Name\nAddress: D/O: Sanjay Umate, House 12\nNagpur Maharashtra 440013\nमयुरी संजय उमाटे\nMayuri Sanjay Umate\nजन्म तारीख/DOB: 07/04/1998\nFEMALE';
  expect(aadhaarDetails(text)).toMatchObject({name:'Mayuri Sanjay Umate',relationName:'Sanjay Umate',dob:'1998-04-07',address:expect.stringContaining('D/O: Sanjay Umate')});
 });
 it('reads the S/O line and includes it in a letter address',()=>{
  expect(aadhaarDetails('To\nArun Vijay Sharma\nS/O: Vijay Sharma\nHouse 12\nNagpur 440013\nArun Vijay Sharma\nDOB: 01/02/1990')).toMatchObject({name:'Arun Vijay Sharma',relationName:'Vijay Sharma',address:expect.stringContaining('S/O: Vijay Sharma')});
 });
 it('does not use an address relationship as the holder name when immediately above DOB',()=>{
  expect(aadhaarDetails('To\nArun Vijay Sharma\nS/O: Vijay Sharma\nDOB: 01/02/1990').name).toBe('Arun Vijay Sharma');
 });
 it('does not guess a father name from the holder name on a front-only card',()=>{
  expect(aadhaarDetails('Mayuri Sanjay Umate\nDOB: 07/04/1998\nFEMALE')).toMatchObject({name:'Mayuri Sanjay Umate',relationName:''});
 });
});

it('matches bulk file names to checklist documents',()=>{const names=['Candidate photo','Aadhaar (masked display)','PAN','Education certificates','Bank proof / cancelled cheque'];expect(matchChecklistDocument('Rahul_PAN.pdf',names)).toBe('PAN');expect(matchChecklistDocument('aadhar-card.jpg',names)).toBe('Aadhaar (masked display)');expect(matchChecklistDocument('passport photo.png',names)).toBe('Candidate photo');expect(matchChecklistDocument('10th marksheet.pdf',names)).toBe('Education certificates');expect(matchChecklistDocument('cancelled cheque.jpg',names)).toBe('Bank proof / cancelled cheque');expect(matchChecklistDocument('company.pdf',names)).toBeUndefined();expect(matchChecklistDocument('driving licence.pdf',names)).toBeUndefined();});
it('matches joined, numbered and camel-case bulk file names',()=>{const names=['Candidate photo','Aadhaar (masked display)','PAN','Bank proof / cancelled cheque','Address proof'];
 for(const name of ['AadharCard.jpg','AADHAAR.pdf','aadhar1.jpg','e-aadhaar front.png','myaadhaarcopy.pdf','Adhar_back.jpeg'])expect(matchChecklistDocument(name,names),name).toBe('Aadhaar (masked display)');
 for(const name of ['PANCARD.pdf','pan card.jpg','PanCard.png','pan1.jpg','Pan_No.pdf','PAN-front.jpeg'])expect(matchChecklistDocument(name,names),name).toBe('PAN');
 expect(matchChecklistDocument('Passbook.pdf',names)).toBe('Bank proof / cancelled cheque');expect(matchChecklistDocument('PassportPhoto.jpg',names)).toBe('Candidate photo');
 for(const name of ['company.pdf','panel.jpg','Japan trip.jpg','checklist.pdf','Ai-Camera-Plan.pdf','dudhichua east oc shift master.jpeg'])expect(matchChecklistDocument(name,names),name).toBeUndefined();});

for(const group of ['Corporate / HO','OB / COAL'] as const)it(group+' requires family details and family Aadhaar number',()=>{
 render(<EmployeeLocation employeeGroup={group}/>);
 fireEvent.click(screen.getByRole('button',{name:/Joining & Personal Details/}));
 expect(screen.getByLabelText(/^Marital Status/)).toBeRequired();
 fireEvent.click(screen.getByRole('button',{name:/Family Details/}));
 expect(screen.getByLabelText('Family Member Name 1')).toBeRequired();
 expect(screen.getByLabelText('Relationship 1')).toBeRequired();
 expect(screen.getByLabelText('Aadhaar Number 1')).toBeRequired();
 expect(screen.queryByLabelText('Upload Family Aadhaar 1')).toBeNull();
 const nomineeOptions=()=>within(screen.getByLabelText('Relationship 1')).getAllByRole('option').map(o=>o.textContent);
 expect(screen.getByText('Nominee')).toBeTruthy();
 expect(nomineeOptions()).toEqual(['Select nominee','Father / Mother']);
 fireEvent.change(screen.getByLabelText(/^Marital Status/),{target:{value:'Married'}});
 expect(nomineeOptions()).toEqual(['Select nominee','Father / Mother','Husband / Wife']);
 expect(within(screen.getByLabelText('Relationship 2')).getAllByRole('option').map(o=>o.textContent)).toContain('Son');
 expect(screen.getAllByRole('heading',{name:'Family Details*'})).toHaveLength(2);
 expect(screen.queryByText('Family Details are mandatory.')).toBeNull();
 const aadhaar=screen.getByLabelText('Aadhaar Number 3');
 expect(aadhaar).not.toBeRequired();
 fireEvent.change(screen.getByLabelText('Family Member Name 3'),{target:{value:'Parent Three'}});
 expect(aadhaar).toBeRequired();
 fireEvent.input(aadhaar,{target:{value:'2345-0000-0003'}});
 expect(aadhaar).toHaveValue('234500000003');
});
it('preserves family row positions and Aadhaar numbers when earlier rows are empty',()=>{
 expect(joiningOfficeData({'Marital Status':'Married','Family Member Name 3':'Parent Three','Relationship 3':'Mother','Aadhaar Number 3':'234500000003'})).toMatchObject({'Marital Status':'Married','Family Member Name':' |  | Parent Three',Relationship:' |  | Mother','Aadhaar Number':' |  | 234500000003'});
});

it('fills the joining region and site from Pulse even with no trial assignments',async()=>{
 sessionStorage.setItem('hrPulseSession',JSON.stringify({grant:'sample',profile:{permissions:{adminLevel:'Site',site:'123',hrTrialAssignments:[]}}}));
 vi.stubGlobal('fetch',async(url:string)=>Response.json(url.endsWith('/telegram/trial-scope/joining')?{admin:false,sites:[{region:'WCL',site:'Majri OB'}]}:{admin:false,sites:[]}));
 try{
  render(<EmployeeLocation grant="sample" employeeGroup="OB / COAL"/>);
  fireEvent.change(screen.getByLabelText('Select company'),{target:{value:'Caliber Mining And Logistics Ltd'}});
  const region=screen.getByLabelText('Select region') as HTMLSelectElement;
  await waitFor(()=>expect(region.value).toBe('WCL'));
  expect(Array.from(region.options,o=>o.text)).toEqual(['Select region','WCL']);
  await waitFor(()=>expect((screen.getByLabelText('Select site') as HTMLSelectElement).value).toBe('Majri OB'));
 }finally{vi.unstubAllGlobals();sessionStorage.removeItem('hrPulseSession');}
});
