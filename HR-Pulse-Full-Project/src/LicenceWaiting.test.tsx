import {afterEach,expect,it,vi} from 'vitest';
import {act,fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import LicenceWaiting from './LicenceWaiting';

/* Licences waiting for RHR's OTP under Serial No. 4 (owner, 21 Dec 2026): many renewed licences, one OTP. Made-up people. */
afterEach(()=>vi.unstubAllGlobals());
it('ticked licences are sent as one list and saved by its OTP; one refused is named; a change kept in the box shows at once',async()=>{
  const calls:{url:string;body?:Record<string,unknown>}[]=[],saved=vi.fn();
  const row=(n:number)=>({id:'r'+n,person:'p'+n,code:'CMLL'+n,name:'DRIVER '+n,site:'Majri OB',rhr:['Virat Singh'],fields:[`MH34 OLD${n}, valid upto 01-12-2026 → MH34 NEW${n}, valid upto 01-12-2031`],requestedBy:'HR One',at:'21-12-2026, 11:30',note:'',batch:null as string|null});
  let rows=[row(1),row(2)];let batches:object[]=[];
  vi.stubGlobal('fetch',vi.fn(async(url:string,init?:RequestInit)=>{
    const body=init?.body?JSON.parse(String(init.body)):undefined;calls.push({url,body});
    if(!body)return Response.json({max:60,minutes:15,rows,batches});
    if(body.action==='send'){batches=[{id:'b1',sentTo:['Virat Singh'],count:2,requestedBy:'HR One',expires:'2026-12-21T06:15:00Z',triesLeft:5,mine:true}];rows=rows.map(one=>({...one,batch:'b1'}));return Response.json({batches});}
    rows=[];batches=[];
    return Response.json({saved:[{code:'CMLL1',name:'DRIVER 1',dlNo:'MH34 NEW1',dlTillLabel:'01-12-2031'}],refused:[{code:'CMLL2',name:'DRIVER 2',reason:'The licence on record was changed meanwhile.'}]});
  }));
  render(<div className="dash"><LicenceWaiting grant={'a'.repeat(43)} refresh={0} open={()=>{}} onSaved={saved}/></div>);
  fireEvent.click(await screen.findByRole('button',{name:/Licences waiting for RHR's OTP/}));
  const list=screen.getByRole('region',{name:"Licences waiting for RHR's OTP"});
  expect(calls[0].url).toContain('licence-updates?list=1');
  expect(within(list).getByText(/MH34 OLD1, valid upto 01-12-2026 → MH34 NEW1/)).toBeTruthy();
  rows=[...rows,row(3)];act(()=>{window.dispatchEvent(new Event('hr-licence-waiting'));});
  await within(list).findByText('DRIVER 3');rows=rows.slice(0,2);act(()=>{window.dispatchEvent(new Event('hr-licence-waiting'));});
  await waitFor(()=>expect(within(list).queryByText('DRIVER 3')).toBeNull());
  fireEvent.click(within(list).getByRole('button',{name:'Tick all'}));
  fireEvent.click(within(list).getByRole('button',{name:'Send OTP for 2 ticked'}));
  fireEvent.change(await within(list).findByLabelText('OTP from Virat Singh'),{target:{value:'482913'}});
  fireEvent.click(within(list).getByRole('button',{name:'Verify and save 2'}));
  await waitFor(()=>expect(within(list).getByRole('status').textContent).toContain('the licence of CMLL1 DRIVER 1 is now MH34 NEW1, valid upto 01-12-2031. Not saved: CMLL2 DRIVER 2: The licence on record was changed meanwhile.'));
  expect(calls.find(call=>call.body?.action==='send')?.body).toEqual({action:'send',ids:['r1','r2']});
  expect(calls.find(call=>call.body?.action==='verify')?.body).toEqual({action:'verify',batch:'b1',otp:'482913'});
  expect(saved).toHaveBeenCalledTimes(1);
});
