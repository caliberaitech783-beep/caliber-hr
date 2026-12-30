import {afterEach,expect,it,vi} from 'vitest';
import {fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import PersonForm from './PersonForm';
import {departmentStructureFor} from './joiningDepartments';

/* Owner, 29 Dec 2026 (docs/Designation-Change-RHR-OTP-Preview.html, "Build all ten"): the Designation of an employee who joined
   through the joining form is locked on the HR Analytics employee form. It is changed only through Change designation, with a
   designation of the department master and a reason; alone it goes straight to the RHR. The person is made up. */
afterEach(()=>vi.unstubAllGlobals());
const grant='a'.repeat(43),MASTER=Object.values(departmentStructureFor('OB / COAL'))[0].designations[0];
function server({locked=true,waiting=null as null|Record<string,unknown>}={}){
  const calls:{url:string;body?:Record<string,unknown>}[]=[];
  vi.stubGlobal('fetch',vi.fn(async(url:string,init?:RequestInit)=>{
    const body=init?.body?JSON.parse(String(init.body)):undefined,method=init?.method||'GET';calls.push({url,body});
    if(url.includes('person-scans'))return Response.json({missing:[],aadhaar:null,bank:null});
    if(url.includes('status=1'))return Response.json({status:'Working',absent:0,lastPresent:'2026-12-20',note:''});
    if(method==='GET')return Response.json({designationLocked:locked,mandatory:['designation'],lists:{},person:{id:'p1',code:'CMLL90021',name:'SAMPLE EXECUTIVE',site:'Dhoptala OB 2nd',gone:false,source:locked?'Joining form':'Excel import in HR'},
      values:{designation:'Executive',branch:'MAIN'},line:null,form:7,referenceTypes:[],workingHours:[],today:'2026-12-29',rhr:['Virat Singh'],siteHr:'Adapa Lakshmana Rao',waiting});
    if(body?.action==='check')return Response.json({duplicates:{}});
    return Response.json({waiting:true,id:'r1',stage:'RHR',siteHr:null,code:'CMLL90021',name:'SAMPLE EXECUTIVE',fields:['Designation'],rhr:['Virat Singh'],batch:{id:'b1',step:'RHR',sentTo:['Virat Singh'],count:1,requestedBy:'HR One',expires:'2026-12-29T13:00:00.000Z',triesLeft:5,mine:true}});
  }));
  return calls;
}
const draw=(onSaved=(_message:string)=>{})=>render(<div className="dash"><PersonForm grant={grant} person="p1" onSaved={onSaved}/></div>);

it('the box of a joined employee is locked; Change designation asks a master designation and a reason, and sends it to the RHR alone',async()=>{
  const calls=server(),said:string[]=[];draw(message=>said.push(message));
  const group=await screen.findByRole('group',{name:'Designation'});
  const onRecord=within(group).getByLabelText('Designation on record') as HTMLInputElement;
  expect(onRecord.value).toBe('Executive');expect(onRecord.disabled).toBe(true);
  expect(within(group).queryByLabelText('New designation')).toBeNull();expect(group.textContent).toContain('Locked: this employee joined through the joining form');
  const send=()=>screen.getByRole('button',{name:/^Send OTP to/}) as HTMLButtonElement;
  await waitFor(()=>expect(send().textContent).toBe('Send OTP to Site HR'));expect(send().disabled).toBe(true);
  fireEvent.click(within(group).getByRole('button',{name:'Change designation (RHR\'s OTP)'}));
  // Words that are not a designation of the master stop it; so does a missing reason.
  fireEvent.change(within(group).getByLabelText('New designation'),{target:{value:'Chief of Everything'}});
  expect(group.textContent).toContain('Choose the new designation from the department master.');expect(send().disabled).toBe(true);
  fireEvent.change(within(group).getByLabelText('New designation'),{target:{value:MASTER.toLowerCase()}});
  expect(group.textContent).toContain('Give the reason for the designation change');expect(send().disabled).toBe(true);
  fireEvent.change(within(group).getByLabelText('Reason for the designation change'),{target:{value:'Promotion'}});
  // Alone, it needs only the RHR's OTP: the button says so, though this login's other boxes go to the Site HR first.
  await waitFor(()=>expect(send().disabled).toBe(false));expect(send().textContent).toBe('Send OTP to RHR');expect(group.textContent).toContain('Needs only the RHR\'s OTP.');
  fireEvent.click(send());
  await waitFor(()=>expect(said.length).toBe(1));
  const sent=calls.find(call=>call.body&&!call.body.action&&call.body.fields)!.body!;
  expect(sent.fields).toEqual({designation:MASTER});expect(sent.designationReason).toBe('Promotion');expect(sent.send).toBe(true);
});

it('with another box changed too the route is the Site HR\'s first; Cancel puts the designation back; a typed reason is sent',async()=>{
  const calls=server();draw();
  const group=await screen.findByRole('group',{name:'Designation'});
  fireEvent.click(within(group).getByRole('button',{name:/^Change designation/}));
  fireEvent.change(within(group).getByLabelText('New designation'),{target:{value:MASTER}});
  fireEvent.change(within(group).getByLabelText('Reason for the designation change'),{target:{value:'Other (type it)'}});
  fireEvent.change(within(group).getByLabelText('Reason, typed'),{target:{value:'Moved to the weighbridge'}});
  fireEvent.change(screen.getByLabelText(/^Branch/),{target:{value:'CITY'}});
  const send=()=>screen.getByRole('button',{name:/^Send OTP to/}) as HTMLButtonElement;
  await waitFor(()=>expect(send().disabled).toBe(false));expect(send().textContent).toBe('Send OTP to Site HR');
  fireEvent.click(screen.getByRole('button',{name:'Keep in waiting list'}));
  await waitFor(()=>expect(calls.some(call=>call.body?.designationReason==='Moved to the weighbridge')).toBe(true));
  expect(calls.find(call=>call.body?.designationReason)!.body!.fields).toEqual({designation:MASTER,branch:'CITY'});
});

it('an employee from Excel keeps the open Designation box, and a waiting designation change shows its reason',async()=>{
  server({locked:false});const {unmount}=draw();
  const box=await screen.findByLabelText(/^Designation/) as HTMLInputElement;
  expect(box.disabled).toBe(false);expect(screen.queryByRole('group',{name:'Designation'})).toBeNull();unmount();
  server({waiting:{id:'r1',stage:'RHR',fields:['Designation'],designation:{from:'Executive',to:MASTER,reason:'Promotion'},values:{designation:MASTER},requestedBy:'HR One',at:'29-12-2026, 18:40',note:'',mayEdit:true,batch:null}});draw();
  const wait=await screen.findByRole('group',{name:'Waiting for RHR\'s OTP'});
  expect(wait.textContent).toContain(`Designation change: Executive → ${MASTER} · reason: Promotion`);
});
