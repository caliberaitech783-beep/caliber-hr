import {afterEach,expect,it,vi} from 'vitest';
import {fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import {Drill} from './Dashboard';

/* Update licence (owner, 21 Dec 2026): every driving-licence line of a list has the button; the new DL number is saved
   only after the RHR's OTP. Drawn through the real list panel. The people are made up. */
afterEach(()=>vi.unstubAllGlobals());
const grant='a'.repeat(43);
const columns=[{key:'code',label:'Employee code'},{key:'name',label:'Name'},{key:'dl',label:'DL number'},{key:'till',label:'DL valid upto'}];
const batch={id:'b1',sentTo:['Vinod Pinjarkar'],count:1,requestedBy:'Asker',expires:'2026-12-21T06:00:00Z',triesLeft:5,mine:true};
const pending={id:'11111111-2222-4333-8444-555555555555',dlNo:'UP64 20260012345',dlTill:'2031-12-20',dlTillLabel:'20-12-2031',requestedBy:'Asker',at:'21-12-2026, 11:15',note:'',batch};

function server({waiting=[] as string[],wrong=false,first=false}={}){
  const calls:{url:string;method:string;body?:Record<string,unknown>}[]=[];let saved=false;
  vi.stubGlobal('fetch',vi.fn(async(url:string,init?:RequestInit)=>{
    const body=init?.body?JSON.parse(String(init.body)):undefined,method=init?.method||'GET';calls.push({url,method,body});
    if(url.includes('dashboard/list'))return Response.json({title:'Expired · Dudhichua OB West',columns,total:2,rows:[
      {code:'CMLL1',name:'FIRST DRIVER',dl:saved?'UP64 20260012345':'UP64 OLD',till:saved?'20-12-2031':'01-12-2026',open:{k:'person',id:'p1'},licence:1},
      {code:'CMLL2',name:'SECOND DRIVER',dl:'MP66 OLD',till:'05-12-2026',open:{k:'person',id:'p2'},licence:1}]});
    if(first&&url.includes('licence-updates')&&method==='GET'&&url.includes('person='))return Response.json({person:{id:'p1',code:'CMLL1',name:'FIRST DRIVER',site:'Dudhichua OB West',designation:'VOLVO DRIVER',dlNo:'UP64 OLD',dlTill:'',dlTillLabel:''},rhr:['Vinod Pinjarkar'],pending:null,minutes:15,today:'2026-12-21',firstEntry:true});
    if(first&&body?.action==='request'&&String(body.dlNo).replace(/\s/g,'')==='UP64OLD')return Response.json({saved:true,first:true,code:'CMLL1',name:'FIRST DRIVER',dlNo:'UP64 OLD',dlTill:'2031-12-20',dlTillLabel:'20-12-2031'});
    if(url.includes('licence-updates')&&method==='GET'&&url.includes('person='))return Response.json({person:{id:'p1',code:'CMLL1',name:'FIRST DRIVER',site:'Dudhichua OB West',designation:'VOLVO DRIVER',dlNo:'UP64 OLD',dlTill:'2026-12-01',dlTillLabel:'01-12-2026'},
      rhr:['Vinod Pinjarkar'],pending:waiting.length?pending:null,minutes:15,today:'2026-12-21'});
    if(url.includes('licence-updates')&&method==='GET')return Response.json({waiting});
    if(body?.action==='request')return Response.json(pending);
    if(body?.action==='keep')return Response.json({...pending,batch:null});
    if(body?.action==='remove')return Response.json({removed:true});
    if(body?.action==='verify'){if(wrong)return Response.json({error:'Wrong OTP. 4 attempts left.'},{status:400});saved=true;return Response.json({saved:[{code:'CMLL1',name:'FIRST DRIVER',dlNo:'UP64 20260012345',dlTill:'2031-12-20',dlTillLabel:'20-12-2031'}],refused:[]});}
    if(body?.action==='cancel')return Response.json({cancelled:true});
    return Response.json({});
  }));
  return calls;
}
const panel=()=>render(<div className="dash"><Drill grant={grant} first={{k:'licenceCompliance',what:'expired',place:'Dudhichua OB West'}} from="Overview" month="" site="" close={()=>{}}/></div>);

it('every licence line has Update licence; the new number goes to the RHR for an OTP and is saved only with it',async()=>{
  const calls=server();panel();
  const first=await screen.findByRole('button',{name:'Update licence of CMLL1 FIRST DRIVER'});
  expect(screen.getByRole('button',{name:'Update licence of CMLL2 SECOND DRIVER'})).toBeTruthy();
  expect(screen.getByRole('columnheader',{name:'Licence'})).toBeTruthy();
  fireEvent.click(first);
  const box=await screen.findByRole('region',{name:'Update licence'});
  await within(box).findByText(/On record now/);
  expect(box.textContent).toContain('UP64 OLD');expect(box.textContent).toContain('Vinod Pinjarkar');
  // Nothing is sent without both the number and the date.
  fireEvent.click(within(box).getByRole('button',{name:'Send OTP to RHR'}));
  expect((await within(box).findByRole('alert')).textContent).toContain('Enter the new DL number.');
  fireEvent.change(within(box).getByLabelText('New DL number'),{target:{value:'up64 20260012345'}});
  fireEvent.click(within(box).getByRole('button',{name:'Send OTP to RHR'}));
  expect((await within(box).findByRole('alert')).textContent).toContain('DL Valid Upto');
  expect(calls.some(call=>call.body?.action==='request')).toBe(false);
  fireEvent.change(within(box).getByLabelText('New DL valid upto'),{target:{value:'2031-12-20'}});
  fireEvent.click(within(box).getByRole('button',{name:'Send OTP to RHR'}));
  const otp=await within(box).findByLabelText("RHR's OTP");
  expect(calls.find(call=>call.body?.action==='request')?.body).toEqual({action:'request',person:'p1',dlNo:'UP64 20260012345',dlTill:'2031-12-20'});
  // The line now says an OTP is waiting.
  expect(screen.getByRole('button',{name:'Update licence of CMLL1 FIRST DRIVER'}).textContent).toContain('Enter RHR OTP');
  fireEvent.click(within(box).getByRole('button',{name:'Verify and save'}));
  expect((await within(box).findByRole('alert')).textContent).toContain('6-digit OTP');
  fireEvent.change(otp,{target:{value:'12a3456'}});
  expect((otp as HTMLInputElement).value).toBe('123456');
  fireEvent.click(within(box).getByRole('button',{name:'Verify and save'}));
  expect((await screen.findByRole('status')).textContent).toContain("RHR's OTP accepted: the licence of CMLL1 FIRST DRIVER is now UP64 20260012345, valid upto 20-12-2031");
  expect(calls.find(call=>call.body?.action==='verify')?.body).toEqual({action:'verify',batch:'b1',otp:'123456'});
  // The box closes and the list is read again with the new number.
  await waitFor(()=>expect(screen.queryByRole('region',{name:'Update licence'})).toBeNull());
  await screen.findByText('UP64 20260012345');
  expect(calls.filter(call=>call.url.includes('dashboard/list')).length).toBe(2);
});

it('a waiting OTP is shown on the line and in the box; a wrong OTP is said in place; the request can be cancelled',async()=>{
  const calls=server({waiting:['p1'],wrong:true});panel();
  const first=await screen.findByRole('button',{name:'Update licence of CMLL1 FIRST DRIVER'});
  await waitFor(()=>expect(first.textContent).toContain('Enter RHR OTP'));
  expect(screen.getByRole('button',{name:'Update licence of CMLL2 SECOND DRIVER'}).textContent).toContain('Update licence');
  fireEvent.click(first);
  const box=await screen.findByRole('region',{name:'Update licence'});
  const otp=await within(box).findByLabelText("RHR's OTP");
  expect((within(box).getByLabelText('New DL number') as HTMLInputElement).value).toBe('UP64 20260012345');
  fireEvent.change(otp,{target:{value:'654321'}});
  fireEvent.click(within(box).getByRole('button',{name:'Verify and save'}));
  expect((await within(box).findByRole('alert')).textContent).toContain('Wrong OTP. 4 attempts left.');
  expect(screen.getByRole('region',{name:'Update licence'})).toBeTruthy();
  fireEvent.click(within(box).getByRole('button',{name:'Cancel this request'}));
  await waitFor(()=>expect(within(box).queryByLabelText("RHR's OTP")).toBeNull());
  expect(calls.find(call=>call.body?.action==='cancel')?.body).toEqual({action:'cancel',batch:'b1'});
  // The change itself stays in the waiting list until it is sent again or removed.
  expect(screen.getByRole('button',{name:'Update licence of CMLL1 FIRST DRIVER'}).textContent).toContain('Kept, OTP not sent');
  fireEvent.click(within(within(box).getByRole('group',{name:'Kept in the waiting list'})).getByRole('button',{name:'Remove this change'}));
  await waitFor(()=>expect(screen.getByRole('button',{name:'Update licence of CMLL1 FIRST DRIVER'}).textContent).toContain('Update licence'));
  expect(calls.find(call=>call.body?.action==='remove')?.body).toEqual({action:'remove',id:pending.id});
});

it('a list with no licence line has no Licence column',async()=>{
  vi.stubGlobal('fetch',vi.fn(async()=>Response.json({title:'Active employees',columns,total:1,rows:[{code:'CMLL9',name:'A CLERK',dl:'',till:'',open:{k:'person',id:'p9'}}]})));
  render(<div className="dash"><Drill grant={grant} first={{k:'people',f:'active'}} from="Overview" month="" site="" close={()=>{}}/></div>);
  await screen.findByText('A CLERK');
  expect(screen.queryByRole('columnheader',{name:'Licence'})).toBeNull();
  expect(screen.queryByRole('button',{name:/Update licence/})).toBeNull();
});

it('a first entry (no DL date on record, the DL number left as it is) is saved at once; a changed number asks for the OTP',async()=>{
  const calls=server({first:true});panel();
  fireEvent.click(await screen.findByRole('button',{name:'Update licence of CMLL1 FIRST DRIVER'}));
  const box=await screen.findByRole('region',{name:'Update licence'});
  await within(box).findByText(/First entry/);
  // The number on record is filled in; typing another one is a change, which needs the RHR.
  const number=within(box).getByLabelText('New DL number') as HTMLInputElement;
  expect(number.value).toBe('UP64 OLD');
  fireEvent.change(number,{target:{value:'UP64 NEW'}});
  expect(within(box).getByRole('button',{name:'Send OTP to RHR'})).toBeTruthy();
  fireEvent.change(number,{target:{value:'up64 old'}});
  fireEvent.change(within(box).getByLabelText('New DL valid upto'),{target:{value:'2031-12-20'}});
  fireEvent.click(within(box).getByRole('button',{name:'Save licence'}));
  expect((await screen.findByRole('status')).textContent).toContain('Saved, first entry: the licence of CMLL1 FIRST DRIVER is now UP64 OLD, valid upto 20-12-2031');
  expect(calls.some(call=>call.body?.action==='verify')).toBe(false);
});

it('Keep in waiting list keeps the change without an OTP, and the list under Serial No. 4 is told',async()=>{
  const calls=server(),told=vi.fn();window.addEventListener('hr-licence-waiting',told);panel();
  fireEvent.click(await screen.findByRole('button',{name:'Update licence of CMLL1 FIRST DRIVER'}));
  const box=await screen.findByRole('region',{name:'Update licence'});
  fireEvent.change(await within(box).findByLabelText('New DL number'),{target:{value:'up64 20260012345'}});
  fireEvent.change(within(box).getByLabelText('New DL valid upto'),{target:{value:'2031-12-20'}});
  fireEvent.click(within(box).getByRole('button',{name:'Keep in waiting list'}));
  expect((await within(box).findByRole('group',{name:'Kept in the waiting list'})).textContent).toContain('Not saved yet');
  expect(calls.find(call=>call.method==='POST')?.body).toEqual({action:'keep',person:'p1',dlNo:'UP64 20260012345',dlTill:'2031-12-20'});
  expect(within(box).queryByLabelText("RHR's OTP")).toBeNull();
  expect(screen.getByRole('button',{name:'Update licence of CMLL1 FIRST DRIVER'}).textContent).toContain('Kept, OTP not sent');
  expect(told).toHaveBeenCalledTimes(1);window.removeEventListener('hr-licence-waiting',told);
});
