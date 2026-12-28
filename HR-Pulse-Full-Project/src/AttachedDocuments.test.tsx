import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {cleanup,fireEvent,render,screen,within} from '@testing-library/react';
import LocalEmployeeReviewForm from './LocalEmployeeReviewForm';
import {api} from './api';
vi.mock('./api',()=>({api:vi.fn(),savedSession:()=>({grant:'g'})}));
vi.mock('./joiningDrafts',()=>({getEmployeeDocument:async()=>undefined}));

/* Owner, 28 Dec 2026: the review form showed an uploaded document only as its file name. Every document attached by
   the Site HR now has View, for whoever opens the form. */
const record={id:'r1',code:'CMLL23091',name:'Sheshman',data:{officeData:{'Employee Code':'CMLL23091','Full Name *':'Sheshman',
 'Bank proof / cancelled cheque':'WhatsApp Image 2026-12-25 at 10.44.37 AM.jpeg','Candidate photo':'photo.jpg','Remarks for PAN':'seen original','Reference Name':'AMLORI GM'}}};
beforeEach(()=>{vi.mocked(api).mockReset();URL.createObjectURL=vi.fn(()=>'blob:doc');URL.revokeObjectURL=vi.fn();});
afterEach(()=>{cleanup();localStorage.clear();});
const serve=(list:unknown,file?:unknown)=>vi.mocked(api).mockImplementation(async(_grant,path)=>{if(String(path).includes('list=1')){if(list instanceof Error)throw list;return list as never;}if(!file)throw Error('Document not found');return file as never;});

it('lists every attached document with View, also the bulk ones the form does not name',async()=>{
 serve([{documentType:'Bank proof / cancelled cheque',name:'WhatsApp Image 2026-12-25 at 10.44.37 AM.jpeg'},{documentType:'Bulk - passbook.pdf',name:'passbook.pdf'}],{name:'cheque.jpeg',mime:'image/jpeg',content:btoa('x')});
 render(<LocalEmployeeReviewForm record={record} owner="officehr"/>);
 const box=await screen.findByRole('group',{name:'Documents attached'});
 expect(within(box).getAllByRole('button').map(button=>button.getAttribute('aria-label'))).toEqual(['View Bank proof / cancelled cheque','View Bulk - passbook.pdf','View Candidate photo']);
 expect(within(box).queryByText(/seen original|AMLORI/)).toBeNull();   /* a remark or a name is no document */
 fireEvent.click(within(box).getByRole('button',{name:'View Bank proof / cancelled cheque'}));
 const view=await screen.findByRole('dialog',{name:'Bank proof / cancelled cheque document'});
 expect(within(view).getByRole('img',{name:'Bank proof / cancelled cheque'}).getAttribute('src')).toBe('blob:doc');
 expect(vi.mocked(api).mock.calls.at(-1)![1]).toBe('employee-documents?employeeCode=CMLL23091&documentType=Bank%20proof%20%2F%20cancelled%20cheque');
 expect(within(view).getByRole('link',{name:'Download'}).getAttribute('download')).toBe('cheque.jpeg');
 fireEvent.click(within(view).getByRole('button',{name:'Close'}));
 expect(screen.queryByRole('dialog',{name:/document$/})).toBeNull();
});

it('a PDF opens as a PDF, and the list still shows when the server cannot list',async()=>{
 serve(Error('older server'),{name:'cheque.pdf',mime:'application/pdf',content:btoa('x')});
 render(<LocalEmployeeReviewForm record={record} owner="officehr" readOnly/>);
 fireEvent.click(await screen.findByRole('button',{name:'View Candidate photo'}));
 const view=await screen.findByRole('dialog',{name:'Candidate photo document'});
 expect(view.querySelector('object[type="application/pdf"]')).toBeTruthy();
});

it('says so when the file was never uploaded, and when nothing is attached',async()=>{
 serve([]);
 const {unmount}=render(<LocalEmployeeReviewForm record={record} owner="officehr"/>);
 fireEvent.click(await screen.findByRole('button',{name:'View Candidate photo'}));
 expect((await screen.findByRole('alert')).textContent).toMatch(/Candidate photo: the file is not in HR Pulse/);
 unmount();
 render(<LocalEmployeeReviewForm record={{...record,data:{officeData:{'Full Name *':'Sheshman'}}}} owner="officehr"/>);
 expect(await screen.findByText('None attached to this form.')).toBeTruthy();
});
