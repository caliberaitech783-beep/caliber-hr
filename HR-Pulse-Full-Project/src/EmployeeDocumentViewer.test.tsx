import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {cleanup,fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import EmployeeView,{type ViewBlock} from './EmployeeView';
import {compareDetails,documentType} from './EmployeeDocumentViewer';
import {api} from './api';
vi.mock('./api',()=>({api:vi.fn(),savedSession:()=>({grant:'g'})}));
vi.mock('./joiningDrafts',()=>({getEmployeeDocument:async()=>undefined}));

/* Owner, 29 Dec 2026, on the Document Checklist of CMLL22832 showing only the file's name: "I am unable to view and
   preview the document so that I can check the details are correct or not"; "Build as recommended: viewer with details
   beside it, view only, audit line". */
const blocks:ViewBlock[]=[
  {name:'Joining & Personal Details',items:[{key:'name',label:'Full Name *',value:'Aarif Mohammad'},{key:'dob',label:'Date of Birth',value:'12-03-1996'},
    {key:'aadhaar',label:'Aadhaar No. *',value:'XXXX XXXX 4321'},{key:'father',label:'Father / Spouse Name *',value:''},{key:'mobile',label:'Mobile *',value:'9000000000'}]},
  {name:'Family Details',items:[{key:'fdob',label:'Family Date of Birth',value:'1995-06-05'},{key:'fa',label:'Aadhaar Number',value:'669063799224'},{key:'fn',label:'Family Member Name',value:'Someone Else'}]},
  {name:'Bank Details',items:[{key:'bank',label:'Bank Name',value:'State Bank of India'},{key:'account',label:'Bank Account No',value:'30112233445'},{key:'ifsc',label:'IFSC Code',value:'SBIN0001234'}]},
  {name:'Document Checklist',items:[{key:'d1',label:'Aadhaar (masked display)',value:'WhatsApp Image 2026-12-12 at 3.18.52 PM.jpeg'},
    {key:'d2',label:'Bank proof / cancelled cheque',value:''},{key:'d3',label:'CANDIDATE PHOTO',value:'photo.jpeg'}]},
  {name:'Assets',items:[],assets:true},
];
const person={id:'e1',name:'Aarif Mohammad',employeeId:'CMLL22832',site:'Dhoptala OB 2nd',status:'ACTIVE',source:'joining' as const};
const files:string[]=[];
const serve=(file?:(type:string)=>unknown)=>vi.mocked(api).mockImplementation(async(_grant,path,method)=>{
  const text=String(path);
  if(method==='POST')return {id:'new'} as never;
  if(text.startsWith('employee-documents')){files.push(text);const found=file?.(new URLSearchParams(text.split('?')[1]).get('documentType')||'');if(!found)throw Error('Document not found');if(found instanceof Error)throw found;return found as never;}
  return {name:'Aarif Mohammad',sources:[],source:'joining'} as never;
});
const open=async()=>{
  render(<EmployeeView employee={person} blocks={blocks} tone="green" grant="g" onClose={()=>{}} onEdit={()=>{}} onAssets={()=>{}}/>);
  fireEvent.click(screen.getByRole('button',{name:/Document Checklist/}));
};
beforeEach(()=>{vi.mocked(api).mockReset();files.length=0;URL.createObjectURL=vi.fn(()=>'blob:doc');URL.revokeObjectURL=vi.fn();});
afterEach(cleanup);

it('a filled document of the checklist opens with the details to check it against; a blank one has nothing to press',async()=>{
  serve(()=>({name:'aadhaar.jpeg',mime:'image/jpeg',content:btoa('x')}));
  await open();
  expect(screen.getAllByRole('button',{name:/^View /}).map(button=>button.getAttribute('aria-label'))).toEqual(['View Aadhaar (masked display)','View CANDIDATE PHOTO']);
  fireEvent.click(screen.getByRole('button',{name:'View Aadhaar (masked display)'}));
  const view=await screen.findByRole('dialog',{name:'Aadhaar (masked display) document'});
  expect((await within(view).findByRole('img',{name:'Aadhaar (masked display)'})).getAttribute('src')).toBe('blob:doc');
  expect(files).toEqual(['employee-documents?employeeCode=CMLL22832&documentType=Aadhaar%20(masked%20display)']);
  const side=within(view).getByRole('group',{name:'Check against'});
  expect(Array.from(side.querySelectorAll('dt')).map(node=>node.textContent)).toEqual(['Full Name *','Date of Birth','Aadhaar No. *','Father / Spouse Name *']);
  expect(within(side).getByText('XXXX XXXX 4321')).toBeTruthy();
  expect(within(side).getByText('— not filled')).toBeTruthy();   /* a blank detail is said, not hidden */
  expect(within(side).queryByText('State Bank of India')).toBeNull();
});

it('is view only: no Download and no Open in new tab',async()=>{
  serve(()=>({name:'aadhaar.jpeg',mime:'image/jpeg',content:btoa('x')}));
  await open();
  fireEvent.click(screen.getByRole('button',{name:'View Aadhaar (masked display)'}));
  const view=await screen.findByRole('dialog',{name:/document$/});
  await within(view).findByRole('img');
  expect(within(view).queryByRole('link')).toBeNull();
  expect(view.querySelector('[download]')).toBeNull();
  expect(within(view).queryByText(/download|new tab/i)).toBeNull();
});

it('Next goes to the next filled document by its checklist name, zoom steps, and a document read once is not read again',async()=>{
  serve(type=>({name:type+'.jpeg',mime:'image/jpeg',content:btoa('x')}));
  await open();
  fireEvent.click(screen.getByRole('button',{name:'View Aadhaar (masked display)'}));
  const first=await screen.findByRole('dialog',{name:'Aadhaar (masked display) document'});
  await within(first).findByRole('img');
  fireEvent.click(within(first).getByRole('button',{name:'Zoom in'}));
  expect(within(first).getByRole('img').style.width).toBe('150%');
  expect(within(first).getByRole('button',{name:'‹ Previous'})).toBeDisabled();
  fireEvent.click(within(first).getByRole('button',{name:'Next ›'}));
  const second=await screen.findByRole('dialog',{name:'CANDIDATE PHOTO document'});
  await within(second).findByRole('img',{name:'CANDIDATE PHOTO'});
  expect(within(second).getByRole('img').style.width).toBe('100%');
  expect(files.at(-1)).toBe('employee-documents?employeeCode=CMLL22832&documentType=Candidate%20photo');
  fireEvent.click(within(second).getByRole('button',{name:'‹ Previous'}));
  await screen.findByRole('dialog',{name:'Aadhaar (masked display) document'});
  expect(files.length).toBe(2);   /* so one Audit Trail line a document, not one a press */
});

it('a PDF opens as a PDF with the browser toolbar off',async()=>{
  serve(()=>({name:'aadhaar.pdf',mime:'application/pdf',content:btoa('x')}));
  await open();
  fireEvent.click(screen.getByRole('button',{name:'View Aadhaar (masked display)'}));
  const view=await screen.findByRole('dialog',{name:/document$/});
  await waitFor(()=>expect(view.querySelector('iframe')?.getAttribute('src')).toBe('blob:doc#toolbar=0&navpanes=0'));
  expect(within(view).getByRole('button',{name:'Rotate'})).toBeDisabled();
});

it('says so when only the name was saved, and the original can be uploaded there',async()=>{
  serve();
  await open();
  fireEvent.click(screen.getByRole('button',{name:'View Aadhaar (masked display)'}));
  const view=await screen.findByRole('dialog',{name:/document$/});
  expect(await within(view).findByText(/This file is not in HR Pulse\./)).toBeTruthy();
  const original=new File(['x'],'aadhaar.jpeg',{type:'image/jpeg'});
  fireEvent.change(within(view).getByLabelText('Upload original Aadhaar (masked display)'),{target:{files:[original]}});
  await within(view).findByRole('img',{name:'Aadhaar (masked display)'});
  const post=vi.mocked(api).mock.calls.find(call=>call[2]==='POST')!;
  expect(post[1]).toBe('employee-documents');
  expect(post[3]).toMatchObject({employeeCode:'CMLL22832',documentType:'Aadhaar (masked display)',name:'aadhaar.jpeg'});
});

it('a refusal of the server is said as it is, never as a missing file',async()=>{
  serve(()=>Error('This employee is outside your assigned Pulse site'));
  await open();
  fireEvent.click(screen.getByRole('button',{name:'View Aadhaar (masked display)'}));
  const view=await screen.findByRole('dialog',{name:/document$/});
  expect((await within(view).findByRole('alert')).textContent).toBe('This employee is outside your assigned Pulse site');
  expect(within(view).queryByText(/Upload original/)).toBeNull();
});

it('each document is checked against its own details',()=>{
  expect(compareDetails('Bank proof / cancelled cheque',blocks).map(([label])=>label)).toEqual(['Full Name *','Bank Name','Bank Account No','IFSC Code']);
  expect(compareDetails('Some other paper',blocks).map(([label])=>label)).toEqual(['Full Name *','Father / Spouse Name *','Date of Birth']);
  expect(documentType('CANDIDATE PHOTO')).toBe('Candidate photo');
  expect(documentType('Gate pass copy')).toBe('Gate pass copy');
});

/* 29 Dec 2026, on live: "it is taking much more time while viewing the document". */
it('a document closed and opened again in the same View is not read again',async()=>{
  serve(()=>({name:'aadhaar.jpeg',mime:'image/jpeg',content:btoa('x')}));
  await open();
  fireEvent.click(screen.getByRole('button',{name:'View Aadhaar (masked display)'}));
  await within(await screen.findByRole('dialog',{name:/document$/})).findByRole('img');
  fireEvent.click(screen.getByRole('button',{name:'Close document'}));
  expect(screen.queryByRole('dialog',{name:/document$/})).toBeNull();
  fireEvent.click(screen.getByRole('button',{name:'View Aadhaar (masked display)'}));
  expect(within(screen.getByRole('dialog',{name:/document$/})).getByRole('img')).toBeTruthy();   /* at once, no "Reading" */
  expect(files.length).toBe(1);
});

it('an employee with two codes is asked for both at the same time, and the first that has the file is shown',async()=>{
  let waiting=0,most=0;
  vi.mocked(api).mockImplementation(async(_grant,path)=>{
    const text=String(path);
    if(!text.startsWith('employee-documents'))return {name:'Aarif Mohammad',sources:[],joined:{code:'CMPL22832',status:'ACTIVE'}} as never;
    files.push(text);most=Math.max(most,++waiting);await new Promise(resolve=>setTimeout(resolve,20));waiting--;
    if(text.includes('CMLL22832'))throw Error('Document not found');
    return {name:'from-joining-form.jpeg',mime:'image/jpeg',content:btoa('x')} as never;
  });
  render(<EmployeeView employee={{...person,source:undefined}} blocks={blocks} tone="green" grant="g" onClose={()=>{}} onEdit={()=>{}} onAssets={()=>{}}/>);
  await screen.findByText(/Joined through HR Pulse \(joining form CMPL22832/);
  fireEvent.click(screen.getByRole('button',{name:/Document Checklist/}));
  fireEvent.click(screen.getByRole('button',{name:'View Aadhaar (masked display)'}));
  const view=await screen.findByRole('dialog',{name:/document$/});
  await within(view).findByRole('img');
  expect(within(view).getByText(/from-joining-form\.jpeg/)).toBeTruthy();
  expect(files.map(text=>new URLSearchParams(text.split('?')[1]).get('employeeCode'))).toEqual(['CMLL22832','CMPL22832']);
  expect(most).toBe(2);   /* together, not one after the other */
});

it('a family member\'s date of birth and Aadhaar are never set beside the employee\'s document',()=>{
  const labels=compareDetails('Aadhaar (masked display)',blocks).map(([label])=>label);
  expect(labels).toEqual(['Full Name *','Date of Birth','Aadhaar No. *','Father / Spouse Name *']);
  const loose:ViewBlock[]=[{name:'Joining & Personal Details',items:[{key:'a',label:'Date of Birth',value:'1'},{key:'b',label:'Family Date of Birth',value:'2'},{key:'c',label:'Aadhaar No.',value:'3'},{key:'d',label:'Aadhaar Number of nominee',value:'4'}]}];
  expect(compareDetails('Aadhaar (masked display)',loose).map(([label])=>label)).toEqual(['Date of Birth','Aadhaar No.']);
});
