import {afterEach,expect,it,vi} from 'vitest';
import {fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import {Drill} from './Dashboard';

/* Checked with the transport department (owner, 21 Dec 2026, docs/DL-Verification-Preview.html: "Yes, build it"): only
   when the server has a verification service set. Drawn through the real list panel, on stand-in answers. The people are made up. */
afterEach(()=>vi.unstubAllGlobals());
const grant='a'.repeat(43);
const columns=[{key:'code',label:'Employee code'},{key:'name',label:'Name'},{key:'dl',label:'DL number'},{key:'till',label:'DL valid upto'}];
const verified={tone:'good',word:'Verified',notes:['Valid upto 13-08-2031','TRANS, LMV'],till:'2031-08-13',tillLabel:'13-08-2031',classes:'TRANS, LMV',status:'Active',at:'2026-12-21T06:00:00Z',by:'Office HR',dlNo:'UP64 OLD',charged:true};
const differs={...verified,tone:'warn',word:'Date differs',notes:['Transport department: valid upto 13-08-2031','TRANS, LMV']};

function server({on=true,dob=true,rate=3}={}){
  const calls:{url:string;method:string;body?:Record<string,unknown>}[]=[];
  vi.stubGlobal('fetch',vi.fn(async(url:string,init?:RequestInit)=>{
    const body=init?.body?JSON.parse(String(init.body)):undefined,method=init?.method||'GET';calls.push({url,method,body});
    if(url.includes('dashboard/list'))return Response.json({title:'Expired · Dudhichua OB West',columns,total:3,rows:[
      {code:'CMLL1',name:'FIRST DRIVER',dl:'UP64 OLD',till:'01-12-2026',open:{k:'person',id:'p1'},licence:1},
      {code:'CMLL2',name:'SECOND DRIVER',dl:'MP66 OLD',till:'05-12-2026',open:{k:'person',id:'p2'},licence:1},
      {code:'CMLL3',name:'THIRD DRIVER',dl:'JH05 OLD',till:'06-12-2026',open:{k:'person',id:'p3'},licence:1}]});
    if(url.includes('licence-updates')&&method==='GET'&&url.includes('person='))return Response.json({person:{id:'p1',code:'CMLL1',name:'FIRST DRIVER',site:'Dudhichua OB West',designation:'VOLVO DRIVER',dlNo:'UP64 OLD',dlTill:'2026-12-01',dlTillLabel:'01-12-2026'},
      rhr:['Vinod Pinjarkar'],pending:null,minutes:15,today:'2026-12-21',...(on?{verify:{enabled:true,rate,dob,last:null}}:{})});
    if(url.includes('licence-updates')&&method==='GET')return Response.json(on?{waiting:[],verify:{enabled:true,rate,max:60},checks:{p1:differs}}:{waiting:[]});
    if(body?.action==='check')return Response.json(differs);
    if(body?.action==='checkMany')return Response.json({results:(body.people as string[]).map(person=>person==='p3'?{person,tone:'plain',word:'No date of birth on record',noDob:true,charged:false}:{person,...verified})});
    return Response.json({});
  }));
  return calls;
}
const panel=()=>render(<div className="dash"><Drill grant={grant} first={{k:'licenceCompliance',what:'expired',place:'Dudhichua OB West'}} from="Overview" month="" site="" close={()=>{}}/></div>);

it('with no verification service set the lists and the box are as before',async()=>{
  server({on:false});panel();
  fireEvent.click(await screen.findByRole('button',{name:'Update licence of CMLL1 FIRST DRIVER'}));
  const box=await screen.findByRole('region',{name:'Update licence'});
  await within(box).findByText(/On record now/);
  expect(screen.queryByRole('columnheader',{name:'Checked with transport dept.'})).toBeNull();
  expect(screen.queryByRole('button',{name:/Verify/})).toBeNull();
  expect(screen.queryByRole('checkbox')).toBeNull();
});

it('the list shows the last check of each line, and Verify ticked checks only the lines ticked',async()=>{
  const calls=server();panel();
  await screen.findByRole('columnheader',{name:'Checked with transport dept.'});
  expect(screen.getByText('Date differs')).toBeTruthy();
  expect(screen.getByText('Transport department: valid upto 13-08-2031')).toBeTruthy();
  expect(screen.getAllByText('Not checked')).toHaveLength(2);
  const go=screen.getByRole('button',{name:'Verify ticked'}) as HTMLButtonElement;
  expect(go.disabled).toBe(true);
  fireEvent.click(screen.getByRole('checkbox',{name:'Tick CMLL2 SECOND DRIVER'}));
  fireEvent.click(screen.getByRole('checkbox',{name:'Tick CMLL3 THIRD DRIVER'}));
  expect(screen.getByText(/2 checks, about ₹6\./)).toBeTruthy();
  fireEvent.click(screen.getByRole('button',{name:'Verify 2 ticked'}));
  await screen.findByText(/1 of 2 checked with the transport department, 1 charged \(about ₹3\)\. 1 not checked: No date of birth on record Nothing on record was changed\./);
  expect(calls.filter(call=>call.body?.action==='checkMany').map(call=>call.body?.people)).toEqual([['p2','p3']]);
  expect(screen.getByText('Verified')).toBeTruthy();
  expect(screen.getAllByText('Not checked')).toHaveLength(1);
  expect((screen.getByRole('checkbox',{name:'Tick CMLL2 SECOND DRIVER'}) as HTMLInputElement).checked).toBe(false);
  // A search clears the ticks, so nobody hidden is checked.
  fireEvent.click(screen.getByRole('checkbox',{name:/Tick every line shown/}));
  expect(screen.getByRole('button',{name:'Verify 3 ticked'})).toBeTruthy();
  fireEvent.change(screen.getByRole('searchbox',{name:'Search in this list'}),{target:{value:'second'}});
  await waitFor(()=>expect(screen.getByRole('button',{name:'Verify ticked'})).toBeTruthy());
});

it('the box checks the number typed, shows what was found, fills an empty date and saves nothing',async()=>{
  const calls=server();panel();
  fireEvent.click(await screen.findByRole('button',{name:'Update licence of CMLL1 FIRST DRIVER'}));
  const box=await screen.findByRole('region',{name:'Update licence'});
  fireEvent.change(await within(box).findByLabelText('New DL number'),{target:{value:'up64 new1'}});
  fireEvent.click(within(box).getByRole('button',{name:'Verify with transport dept.'}));
  const result=await within(box).findByRole('status');
  expect(within(result).getByText('Date differs')).toBeTruthy();
  expect(within(result).getByText('TRANS, LMV')).toBeTruthy();
  expect((within(box).getByLabelText('New DL valid upto') as HTMLInputElement).value).toBe('2031-08-13');
  expect(calls.filter(call=>call.method==='POST').map(call=>call.body)).toEqual([{action:'check',person:'p1',dlNo:'UP64 NEW1'}]);
  expect(within(box).getByRole('button',{name:'Send OTP to RHR'})).toBeTruthy();
});

it('a person with no date of birth on record cannot be checked, and the box says why',async()=>{
  server({dob:false});panel();
  fireEvent.click(await screen.findByRole('button',{name:'Update licence of CMLL1 FIRST DRIVER'}));
  const box=await screen.findByRole('region',{name:'Update licence'});
  expect((await within(box).findByRole('button',{name:'Verify with transport dept.'}) as HTMLButtonElement).disabled).toBe(true);
  expect(within(box).getByText(/No date of birth is on record/)).toBeTruthy();
});
