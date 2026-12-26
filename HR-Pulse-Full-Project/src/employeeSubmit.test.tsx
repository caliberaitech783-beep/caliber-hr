import {act,cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {afterEach,expect,it,vi} from 'vitest';
vi.mock('./paddleOcr',()=>({readPaddlePasses:vi.fn(async()=>({text:'',warning:''})),readPaddleText:vi.fn(async()=>'')}));
vi.mock('./joiningDrafts',async original=>({...await original<typeof import('./joiningDrafts')>(),saveJoiningDraft:vi.fn(async()=>{}),listJoiningDrafts:vi.fn(async()=>[]),saveEmployeeDocuments:vi.fn(async()=>{}),removeJoiningDraft:vi.fn(async()=>{})}));
const requests=vi.hoisted(()=>({uploadFails:false,failUpload:true,api:vi.fn()}));
vi.mock('./api',async original=>({...await original<typeof import('./api')>(),savedSession:()=>requests.uploadFails?{grant:'test-grant'}:null,api:requests.api}));
import EmployeeLocation from './EmployeeLocation';
afterEach(cleanup);

it('has no successful completed-form path that reports a draft save',async()=>{
 const source=await import('./EmployeeLocation.tsx?raw').then(module=>module.default as string);
 expect(source).not.toContain('Employee saved as draft. Assign and enable the site hierarchy before submitting for approval.');
 expect(source).toContain('result.submitted!==records.length');
 expect(source).toContain('Employee submitted for joining approval. Editing is locked.');
});

for(const uploadFails of [false,true])it(`preserves all six-step entries and documents after ${uploadFails?'document upload':'employee save'} fails`,async()=>{
 requests.uploadFails=uploadFails; requests.failUpload=true; requests.api.mockClear();
 requests.api.mockImplementation(async(_grant:string,path:string,_method?:string,body?:{id:string;version:number})=>{
  if(path==='site-drafts/joining'&&body)return {id:body.id,version:body.version+1};
  if(path==='lookups')return [{id:'company-1',kind:'companies',code:'CMLL',name:'Caliber Mining and Logistics'}];
  if(path==='import/employees')return {imported:1,submitted:1};
  if(path==='approvals/employees')return [{id:'pending-sasti',kind:'employees',code:'EMP-TEST',name:'Employee One',state:'PENDING',stage:0,approvers:['sitepm'],requested_by:'test',history:[],data:{siteName:'Sasti OB',officeData:{'Full Name *':'Employee One','Employee Category':'General Staff','Site *':'Sasti OB'}}}];
  if(path==='employee-documents'){if(requests.failUpload)throw Error('Document upload unavailable');return {saved:true};}
  if(path==='employee-code/next')return {code:'EMP-TEST'};
  return {rows:[],total:0,pageSize:50,managers:[]};
 });
 const {container}=render(<EmployeeLocation canApprove draftOwner="test" grant={uploadFails?"test-grant":undefined}/>);
 const set=(name:string,value:string)=>fireEvent.change(container.querySelector(`[name="${name}"]`)!,{target:{value}});
 const upload=(label:string,name:string,type:string)=>fireEvent.change(screen.getByLabelText(label),{target:{files:[new File(['document'],name,{type})]}});
 await act(async()=>upload('Choose Aadhaar card from gallery','aadhaar.pdf','application/pdf'));
 fireEvent.click(screen.getByRole('button',{name:'Save & Continue'}));
 fireEvent.change(screen.getByLabelText('Select company'),{target:{value:'Caliber Mining And Logistics Ltd'}});
 fireEvent.change(screen.getByLabelText('Select region'),{target:{value:'Nagpur Corporate Office'}});
 fireEvent.change(screen.getByLabelText('Department',{exact:true,selector:'select:not([name])'}),{target:{value:'Operator'}});
 fireEvent.change(screen.getByLabelText('Sub-department',{exact:true,selector:'select:not([name])'}),{target:{value:'Drilling'}});
 fireEvent.change(screen.getByLabelText('Designation',{exact:true,selector:'select:not([name])'}),{target:{value:'Drill Operator'}});
 for(const [name,value] of Object.entries({'Marital Status':'Unmarried','Full Name as per Aadhaar':'Employee One','Full Name':'Employee One','Employee Code':'EMP-TEST','Father / Spouse Name':'Parent One','Aadhaar No.':'234500000000','Mobile':'9876543210','PAN No.':'ABCDE1234F','Present Address':'Nagpur','Reference Type':'Supervisor','Reference Name':'Supervisor One','Emergency Contact Name':'Contact One','Emergency Contact Number':'9876543211','Reporting To':'Manager','Joining Date':'2026-11-12','Shift':'General','Working Hours':'12 hours','Employment Type':'Permanent','Salary Type':'STD','Monthly Gross Salary':'30000','Site / Project':'Nagpur Corporate Office','Bank Name':'State Bank of India','Account No':'1234567890','IFSC Code':'SBIN0001234','Branch Name':'Nagpur','Payment Mode':'BANK'}))set(name,value);
 fireEvent.click(screen.getByRole('button',{name:'Save & Continue'}));
 expect(screen.queryByRole('alert')?.textContent).toBeUndefined();
 expect(screen.getByRole('heading',{name:'Educational Details',level:2})).toBeVisible();
 fireEvent.click(screen.getByRole('button',{name:'Save & Continue'}));
 for(const [name,value] of Object.entries({'Family Member Name 1':'Parent One','Relationship 1':'Father/Mother','Date of Birth 1':'1970-01-01','Aadhaar Number 1':'234500000001','Contact No. 1':'9876543212','Occupation 1':'Home'}))set(name,value);
 fireEvent.click(screen.getByRole('button',{name:'Save & Continue'}));
 expect(screen.queryByRole('alert')?.textContent).toBeUndefined();
 fireEvent.click(screen.getByRole('button',{name:'Save & Continue'}));
 // The Assets step (15 Dec 2026) is optional: nothing chosen.
 fireEvent.click(screen.getByRole('button',{name:'Save & Continue'}));
 upload('Upload Candidate photo','photo.jpg','image/jpeg');
 upload('Upload Aadhaar (masked display)','aadhaar.pdf','application/pdf');
 upload('Upload Driving licence','licence.pdf','application/pdf');
 fireEvent.click(screen.getByRole('button',{name:'Submit Employee'}));
 expect(await screen.findByRole('alert',{}, {timeout:5000})).toHaveTextContent(uploadFails?'Document upload unavailable':'Sign in again before saving');
 expect(container.querySelector('[name="Full Name"]')).toHaveValue('Employee One');
 expect(container.querySelector<HTMLInputElement>('[name="Upload Candidate photo"]')?.files?.[0]?.name).toBe('photo.jpg');
 expect(screen.getByRole('heading',{name:'Document Checklist',level:2})).toBeVisible();
 if(uploadFails){
  expect(screen.getByRole('button',{name:'Retry document upload'})).toBeEnabled();
  expect(container.querySelector('[name="Full Name"]')).toBeDisabled();
  requests.failUpload=false;
  fireEvent.click(screen.getByRole('button',{name:'Retry document upload'}));
  await waitFor(()=>expect(screen.queryByRole('heading',{name:'Document Checklist',level:2})).not.toBeInTheDocument());
  expect(await screen.findByRole('heading',{name:'Employee Verify',level:2})).toBeVisible();
  expect(await screen.findByText('Employee One')).toBeVisible();
  expect(screen.getByText('PENDING',{exact:true})).toBeVisible();
  expect(requests.api.mock.calls.some(call=>call[1]==='approvals/employees')).toBe(true);
  expect(requests.api.mock.calls.filter(call=>call[1]==='import/employees')).toHaveLength(1);
  expect(requests.api.mock.calls.filter(call=>call[1]==='employee-documents').length).toBeGreaterThan(1);
 }
},20_000);
