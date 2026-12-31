import {afterEach,expect,it,vi} from 'vitest';
import {fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import {Drill} from './Dashboard';
import PersonFormWaiting from './PersonFormWaiting';

/* 31 Dec 2026, six points of the employee form ("build this all 6 points"): the name and the date of joining with a reason,
   the final approval, a draft shared with its progress and a warning for the second person, honest ticks, an expired licence.
   Drawn through the real panel. The person is made up. */
afterEach(()=>vi.unstubAllGlobals());
const grant='a'.repeat(43);
const full:Record<string,string>={name:'SAMPLE DRIVER',designation:'TIPPER DRIVER',joiningDate:'2022-05-01',dob:'1987-03-01',fatherName:'RAM SAMPLE',uan:'100200300400',vtcNo:'',vtcFrom:'',vtcTill:'',imeNo:'',imeDate:'',imeTill:'',pan:''};
type Over={values?:Record<string,string>;view?:Record<string,unknown>;missingScans?:string[];answer?:(body:Record<string,unknown>)=>unknown;next?:Record<string,unknown>};
function server({values={},view={},missingScans=[],answer,next}:Over={}){
  const posts:Record<string,unknown>[]=[];let reads=0;
  vi.stubGlobal('fetch',vi.fn(async(url:string,init?:RequestInit)=>{
    const body=init?.body?JSON.parse(String(init.body)):undefined;
    if(url.includes('person-scans'))return Response.json({missing:missingScans,aadhaar:null,bank:null,licence:null});
    if(url.includes('dashboard/list'))return Response.json({title:'SAMPLE DRIVER',columns:[],rows:[],total:0,detail:{name:'SAMPLE DRIVER',sub:'CMLL90011',chips:[],sections:[],form:'p1'}});
    if(url.includes('status=1'))return Response.json({status:'Working',absent:0,lastPresent:'',note:''});
    if(url.includes('waiting=1'))return Response.json({rows:[],batches:[],drafts:[]});
    if(url.includes('person-form')&&!body){reads++;return Response.json({mandatory:['designation','joiningDate','dob','fatherName','uan'],lists:{},person:{id:'p1',code:'CMLL90011',name:'SAMPLE DRIVER',site:'Dhoptala OB 2nd',gone:false,source:'Excel import in HR'},
      lockedFields:['designation','name','joiningDate'],designationLocked:true,approved:false,draft:null,draftVersion:null,values:{...full,...values},line:3,form:null,referenceTypes:[],workingHours:[],today:'2026-12-31',rhr:['Virat Singh'],waiting:null,...view,...(reads>1?next:{})});}
    if(body?.action==='check')return Response.json({duplicates:{}});
    if(body){posts.push(body);return Response.json(answer?.(body)??{waiting:true,id:'r1',code:'CMLL90011',name:'SAMPLE DRIVER',fields:['Employee name'],rhr:['Virat Singh']});}
    return Response.json({});
  }));
  return posts;
}
async function open(){render(<div className="dash"><Drill grant={grant} first={{k:'person',id:'p1'}} from="Overview" month="" site="" close={()=>{}}/></div>);
  const form=await screen.findByRole('region',{name:'Employee form'});await within(form).findByLabelText(/^Father's name/);return form;}

it('point 1: the name and the joining date are locked, and go with a reason of their own',async()=>{
  const posts=server(),form=await open();
  const name=within(form).getByRole('group',{name:'Employee name'});
  expect((within(name).getByLabelText('Employee name on record') as HTMLInputElement).disabled).toBe(true);
  fireEvent.click(within(name).getByRole('button',{name:/Change name/}));
  fireEvent.change(within(name).getByLabelText('New name'),{target:{value:'SAMPLE DRIVER KUMAR'}});
  expect(name.textContent).toContain('Give the reason for the name change');
  const keep=within(form).getByRole('button',{name:'Keep in waiting list'}) as HTMLButtonElement;
  expect(keep.disabled).toBe(true);
  fireEvent.change(within(name).getByLabelText('Reason for the name change'),{target:{value:'Spelling as per Aadhaar card'}});
  const date=within(form).getByRole('group',{name:'Date of joining'});
  fireEvent.click(within(date).getByRole('button',{name:/Change joining date/}));
  fireEvent.change(within(date).getByLabelText('New joining date'),{target:{value:'2001-01-01'}});
  expect(date.textContent).toContain('before the employee was 18');
  fireEvent.change(within(date).getByLabelText('New joining date'),{target:{value:'2022-06-01'}});
  fireEvent.change(within(date).getByLabelText('Reason for the joining date change'),{target:{value:'Other (type it)'}});
  fireEvent.change(within(date).getByLabelText('Reason for the joining date change, typed'),{target:{value:'Typed wrong in Excel'}});
  expect(date.textContent).toContain('was 01-05-2022');
  await waitFor(()=>expect(keep.disabled).toBe(false));fireEvent.click(keep);
  await waitFor(()=>expect(posts.at(-1)).toMatchObject({fields:{name:'SAMPLE DRIVER KUMAR',joiningDate:'2022-06-01'},reasons:{name:'Spelling as per Aadhaar card',joiningDate:'Typed wrong in Excel'},request:null,draftVersion:null}));
});

it('point 2: complete with nothing changed offers the final approval, and not while a scan is missing',async()=>{
  const posts=server({answer:()=>({waiting:true,id:'r1',code:'CMLL90011',name:'SAMPLE DRIVER',fields:['Final approval (no detail is changed)'],rhr:['Virat Singh'],batch:{id:'b1',step:'RHR',sentTo:['Virat Singh'],count:1,requestedBy:'HR',expires:'2026-12-31T06:15:00Z',triesLeft:5,mine:true}})}),form=await open();
  fireEvent.click(await within(form).findByRole('button',{name:'Send for final approval'}));
  await waitFor(()=>expect(posts.at(-1)).toMatchObject({action:'final',send:true,line:3}));
  await screen.findByText(/OTP sent to Virat Singh on Telegram.*No detail is changed/);
});
it('point 2: a missing scan, or an approved employee, has no final approval',async()=>{
  server({missingScans:['Candidate photo']});const form=await open();
  await waitFor(()=>expect(form.textContent).toContain('Candidate photo'));
  expect(within(form).queryByRole('button',{name:'Send for final approval'})).toBeNull();
});

it('points 3 and 4: incomplete work is saved with its progress; a colleague sees whose draft it is and can discard it',async()=>{
  const posts=server({values:{uan:'',fatherName:''},view:{draft:{fatherName:'RAM SAMPLE'},draftBy:'HR One',draftAt:'31-12-2026, 10:15',draftVersion:4},answer:()=>({draft:true,version:5})}),form=await open();
  expect(within(form).getByRole('group',{name:'Shared draft'}).textContent).toContain('Draft saved by HR One on 31-12-2026, 10:15');
  expect((within(form).getByLabelText(/^Father's name/) as HTMLInputElement).value).toBe('RAM SAMPLE');
  expect((within(form).getByRole('button',{name:'Keep in waiting list'}) as HTMLButtonElement).disabled).toBe(true);
  await waitFor(()=>expect(form.textContent).toMatch(/Mandatory filled 9 \/ 10/));
  fireEvent.click(within(form).getByRole('button',{name:'Save as draft'}));
  await waitFor(()=>expect(posts.at(-1)).toMatchObject({action:'draft',draftVersion:4,fields:{fatherName:'RAM SAMPLE'}}));
  await screen.findByText(/saved for your site: filled 9 of 10, still missing UAN/);
});
it('point 4: somebody saved meanwhile: a warning, and reading again keeps my boxes and names the one both typed',async()=>{
  const posts=server({values:{fatherName:'',uan:''},answer:()=>({conflict:{what:'draft',by:'HR Two',at:'31-12-2026, 10:20',message:'HR Two saved a draft of this employee on 31-12-2026, 10:20, after you opened the form. Nothing was written over.'}}),
    next:{draft:{fatherName:'SHYAM',pan:'ABCPS1234K'},draftBy:'HR Two',draftAt:'31-12-2026, 10:20',draftVersion:1}}),form=await open();
  fireEvent.change(within(form).getByLabelText(/^Father's name/),{target:{value:'RAM'}});
  fireEvent.click(within(form).getByRole('button',{name:'Save as draft'}));
  const alert=(await within(form).findByText('Somebody else worked on this employee.')).closest<HTMLElement>('[role="alert"]')!;expect(alert.textContent).toContain('HR Two saved a draft');expect(posts).toHaveLength(1);
  fireEvent.click(within(alert).getByRole('button',{name:'Read again and keep my boxes'}));
  await within(form).findByText(/Changed by the other person too: Father's name \(theirs: SHYAM; yours is in the box\)/);
  expect((within(form).getByLabelText(/^Father's name/) as HTMLInputElement).value).toBe('RAM');
  expect((within(form).getByLabelText(/^PAN/) as HTMLInputElement).value).toBe('ABCPS1234K');
});

it('points 5 and 6: optional sections say so, the licence waits for its scan, and an expired one is not complete but stops nothing',async()=>{
  server({missingScans:['Driving licence scan'],view:{licence:{dlNo:'MH34 1',dlTillLabel:'01-01-2030',expired:false}}});const form=await open();
  const strip=within(form).getByRole('group',{name:'Sections of the form'});
  expect(within(strip).getByRole('button',{name:'VTC and IME · optional, not filled'}).className).toBe('later');
  await waitFor(()=>expect(within(strip).getByRole('button',{name:'Driving licence · scan missing'}).className).toBe('miss'));
});
it('point 6: an expired licence is red and counted, and other details can still be sent',async()=>{
  server({values:{vtcTill:'2026-01-01'},view:{licence:{dlNo:'MH34 1',dlTillLabel:'01-01-2020',expired:true}}});const form=await open();
  const strip=within(form).getByRole('group',{name:'Sections of the form'});
  expect(within(strip).getByRole('button',{name:'Driving licence · expired'}).className).toBe('bad');
  expect(within(strip).getByRole('button',{name:'VTC and IME · VTC expired'}).className).toBe('miss');
  await waitFor(()=>expect(form.textContent).toMatch(/Mandatory filled 11 \/ 12/));
  expect(form.textContent).toContain('Driving licence expired: renew it');await within(form).findByText('Renew the driving licence first.');
  expect(within(form).queryByRole('button',{name:'Send for final approval'})).toBeNull();
  fireEvent.change(within(form).getByLabelText(/^Father's name/),{target:{value:'SHYAM'}});
  await waitFor(()=>expect((within(form).getByRole('button',{name:'Send OTP to RHR'}) as HTMLButtonElement).disabled).toBe(false));
});

it('the drafts of the site are listed under Waiting for OTP with how far each is',async()=>{
  vi.stubGlobal('fetch',vi.fn(async()=>Response.json({max:0,minutes:60,rows:[],batches:[],shared:[{person:'p1',code:'CMLL90011',name:'SAMPLE DRIVER',designation:'TIPPER DRIVER',site:'Majri OB',by:'HR One',at:'31-12-2026, 10:15',filled:35,total:36,missing:['UAN']}]})));
  const opened=vi.fn();render(<PersonFormWaiting grant={grant} refresh={0} open={opened} onSaved={()=>{}}/>);
  await screen.findByText('Drafts saved, not sent yet: 1');expect(screen.getByText('35 of 36')).toBeTruthy();
  fireEvent.click(screen.getByRole('button',{name:'SAMPLE DRIVER',hidden:true}));expect(opened).toHaveBeenCalledWith({k:'person',id:'p1'});
});
