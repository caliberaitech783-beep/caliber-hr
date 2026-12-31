import {afterEach,expect,it,vi} from 'vitest';
import {fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import PersonFormWaiting from './PersonFormWaiting';

/* Waiting for RHR's OTP under Serial No. 1 (owner, 21 Dec 2026): the kept changes of the employee form, ticked and sent
   as one list for each RHR, saved by the list's OTP. Stand-in answers; the people are made up. */
afterEach(()=>vi.unstubAllGlobals());
const grant='a'.repeat(43);
const row=(n:number,site:string,rhr:string)=>({id:'r'+n,person:'p'+n,code:'CMLL9001'+n,name:'SAMPLE PERSON '+n,site,rhr:[rhr],fields:['UAN','PAN'],requestedBy:'HR One',at:'21-12-2026, 11:30',note:'',batch:null as string|null});

function server({refuse=false}={}){
  const calls:{url:string;method:string;body?:Record<string,unknown>}[]=[];
  let rows=[row(1,'Dhoptala OB 2nd','Virat Singh'),row(2,'Sasti OB','Virat Singh'),row(3,'Jayant OB','Vinod Pinjarkar')];
  let batches:{id:string;sentTo:string[];count:number;requestedBy:string;expires:string;triesLeft:number;mine:boolean}[]=[];
  vi.stubGlobal('fetch',vi.fn(async(url:string,init?:RequestInit)=>{
    const body=init?.body?JSON.parse(String(init.body)):undefined,method=init?.method||'GET';calls.push({url,method,body});
    if(refuse)return Response.json({error:'Edit on Employee Master is needed to open this form.'},{status:403});
    if(method==='GET')return Response.json({max:60,minutes:15,rows,batches});
    if(body.action==='send'){
      const mine=rows.filter(one=>body.ids.includes(one.id));
      batches=[...new Set(mine.map(one=>one.rhr[0]))].map((name,index)=>({id:'b'+index,sentTo:[name],count:mine.filter(one=>one.rhr[0]===name).length,requestedBy:'HR One',expires:'2026-12-21T06:15:00.000Z',triesLeft:5,mine:true}));
      rows=rows.map(one=>body.ids.includes(one.id)?{...one,batch:batches.find(b=>b.sentTo[0]===one.rhr[0])!.id}:one);
      return Response.json({batches});}
    if(body.action==='verify'){
      const mine=rows.filter(one=>one.batch===body.batch);
      rows=rows.filter(one=>one.batch!==body.batch||one.id==='r2').map(one=>one.id==='r2'?{...one,batch:null,note:'UAN was changed meanwhile. Open the form and fill it again.'}:one);
      batches=batches.filter(one=>one.id!==body.batch);
      return Response.json({saved:mine.filter(one=>one.id!=='r2').map(one=>({code:one.code,name:one.name})),refused:mine.filter(one=>one.id==='r2').map(one=>({code:one.code,name:one.name,reason:'UAN was changed meanwhile. Open the form and fill it again.'}))});}
    if(body.action==='remove'){rows=rows.filter(one=>one.id!==body.id);return Response.json({removed:true});}
    return Response.json({});
  }));
  return calls;
}

it('ticked changes go as one list to each RHR; the OTP of a list saves it and names the one that could not be saved',async()=>{
  const calls=server(),open=vi.fn(),saved=vi.fn();
  render(<div className="dash"><PersonFormWaiting grant={grant} refresh={0} open={open} onSaved={saved}/></div>);
  const opener=await screen.findByRole('button',{name:/Employee form: waiting for OTP/});
  expect(opener.textContent).toContain('3');
  expect(screen.queryByRole('region',{name:'Employee form: waiting for OTP'})).toBeNull();
  fireEvent.click(opener);
  const list=screen.getByRole('region',{name:'Employee form: waiting for OTP'});
  expect(within(list).getAllByRole('checkbox').length).toBe(3);
  const send=within(list).getByRole('button',{name:/Send OTP for 0 ticked/}) as HTMLButtonElement;
  expect(send.disabled).toBe(true);
  fireEvent.click(within(list).getByRole('button',{name:'Tick all'}));
  fireEvent.click(within(list).getByRole('button',{name:'Send OTP for 3 ticked'}));
  await waitFor(()=>expect(within(list).getByRole('status').textContent).toContain('Virat Singh for 2 employees; Vinod Pinjarkar for 1 employee'));
  expect(calls.find(call=>call.body?.action==='send')!.body).toEqual({action:'send',ids:['r1','r2','r3']});
  // Two lists, two OTP boxes; a change whose OTP is out has no tick box.
  const wcl=await within(list).findByRole('group',{name:'OTP of Virat Singh'});
  within(list).getByRole('group',{name:'OTP of Vinod Pinjarkar'});
  await waitFor(()=>expect(within(list).queryAllByRole('checkbox').length).toBe(0));
  fireEvent.change(within(wcl).getByLabelText('OTP from Virat Singh'),{target:{value:'482913'}});
  fireEvent.click(within(wcl).getByRole('button',{name:'Verify and save 2'}));
  await waitFor(()=>expect(within(list).getByRole('status').textContent).toContain('RHR\'s OTP accepted: saved CMLL90011 SAMPLE PERSON 1. Employee Master now shows it. Not saved: CMLL90012 SAMPLE PERSON 2: UAN was changed meanwhile'));
  expect(calls.find(call=>call.body?.action==='verify')!.body).toEqual({action:'verify',batch:'b0',otp:'482913'});
  expect(saved).toHaveBeenCalledTimes(1);
  // The one not saved stays, with why, and can be ticked again; a name opens the person's card.
  await waitFor(()=>expect(within(list).queryByRole('group',{name:'OTP of Virat Singh'})).toBeNull());
  expect(within(list).getByText(/Not saved: UAN was changed meanwhile/)).toBeTruthy();
  expect(within(list).getAllByRole('checkbox').length).toBe(1);
  fireEvent.click(within(list).getByRole('button',{name:'SAMPLE PERSON 2'}));
  expect(open).toHaveBeenCalledWith({k:'person',id:'p2'});
  fireEvent.click(within(list).getByRole('button',{name:'Remove the change of CMLL90012 SAMPLE PERSON 2'}));
  await waitFor(()=>expect(within(list).getByRole('status').textContent).toContain('Removed from the waiting list'));
});

it('a login that may not edit Employee Master sees nothing of the waiting list',async()=>{
  const calls=server({refuse:true});
  const {container}=render(<div className="dash"><PersonFormWaiting grant={grant} refresh={0} open={()=>{}} onSaved={()=>{}}/></div>);
  await waitFor(()=>expect(calls.length).toBeGreaterThan(0));
  expect(container.textContent).toBe('');
});

/* Owner, 22–23 Dec 2026: a junior's change waits for the Site HR's OTP first; the Site HR or the RHR can send it back
   with a reason. Stand-in answers; the people are made up, the approvers are the owner's list. */
it('the Site HR sees the 1st OTP step, who gives each OTP with mobiles, and sends a change back with a reason',async()=>{
  const calls:{body?:Record<string,unknown>}[]=[];
  let rows=[{...row(1,'Majri OB','Virat Singh'),stage:'SITE',siteHr:'Manohar Sheshrao Deoke',mayReject:true},{...row(2,'Majri OB','Virat Singh'),stage:'RHR',siteHr:'Manohar Sheshrao Deoke',mayReject:false}];
  vi.stubGlobal('fetch',vi.fn(async(url:string,init?:RequestInit)=>{
    const body=init?.body?JSON.parse(String(init.body)):undefined;calls.push({body});
    if(!body)return Response.json({max:0,minutes:60,rows,batches:[],approvers:[{site:'Majri OB',siteHr:{name:'Manohar Sheshrao Deoke',mobile:'9000000001'},rhr:[{name:'Virat Singh',mobile:''}]}]});
    if(body.action==='reject'){rows=rows.map(one=>body.ids.includes(one.id)?{...one,stage:'BACK',mayReject:false,note:'Sent back by Manohar Sheshrao Deoke on 23-12-2026, 11:00: Wrong branch'}:one);
      return Response.json({sentBack:[{code:'CMLL90011',name:'SAMPLE PERSON 1'}],reason:body.reason});}
    return Response.json({});
  }));
  render(<div className="dash"><PersonFormWaiting grant={grant} refresh={0} open={()=>{}} onSaved={()=>{}}/></div>);
  fireEvent.click(await screen.findByRole('button',{name:/Employee form: waiting for OTP/}));
  const list=screen.getByRole('region',{name:'Employee form: waiting for OTP'});
  expect(within(list).getByText(/Waiting for Site HR's OTP \(Manohar Sheshrao Deoke\)/)).toBeTruthy();
  expect(within(list).getByText(/Waiting for RHR's OTP/)).toBeTruthy();
  expect(list.textContent).toContain('Site HR Manohar Sheshrao Deoke (9000000001)');
  expect(list.textContent).toContain('valid for 1 hour');
  expect(list.textContent).toContain('one OTP takes all ticked employees of a Site HR, or of an RHR');
  fireEvent.click(within(list).getByRole('button',{name:'Send back CMLL90011 SAMPLE PERSON 1'}));
  const box=within(list).getByRole('group',{name:'Send back with a reason'});
  const go=within(box).getByRole('button',{name:'Send back'}) as HTMLButtonElement;
  expect(go.disabled).toBe(true);
  fireEvent.change(within(box).getByLabelText('Reason for sending back'),{target:{value:'Wrong branch'}});
  fireEvent.click(go);
  await waitFor(()=>expect(within(list).getByRole('status').textContent).toContain('Sent back to who filled it'));
  expect(calls.find(call=>call.body?.action==='reject')!.body).toEqual({action:'reject',ids:['r1'],reason:'Wrong branch'});
  await waitFor(()=>expect(within(list).getByText(/Sent back by Manohar Sheshrao Deoke/)).toBeTruthy());
});

/* 25 Dec 2026: region wise. Step 1 WCL / NCL, Step 2 the sites of the region pressed, Step 3 its employees; the Show box
   keeps drivers and operators; Tick all and the OTP take only what is listed. Stand-in answers, made-up people. */
it('region wise: Step 1 regions, Step 2 sites, Step 3 employees, with a driver and operator filter',async()=>{
  const calls:{body?:Record<string,unknown>}[]=[];
  const rows=[{...row(1,'Majri OB','Virat Singh'),stage:'SITE',region:'WCL',group:'Driver'},{...row(2,'Majri OB','Virat Singh'),stage:'SITE',region:'WCL',group:'Other staff'},
    {...row(3,'Sasti OB','Virat Singh'),stage:'RHR',region:'WCL',group:'Operator'},{...row(4,'Jayant OB','Vinod Pinjarkar'),stage:'SITE',region:'NCL',group:'Driver'}];
  vi.stubGlobal('fetch',vi.fn(async(_url:string,init?:RequestInit)=>{
    const body=init?.body?JSON.parse(String(init.body)):undefined;calls.push({body});
    if(!body)return Response.json({max:0,minutes:60,rows,batches:[]});
    return Response.json({batches:[{id:'b1',step:'SITE',sentTo:['Manohar Sheshrao Deoke'],count:1,requestedBy:'HR One',expires:'2026-12-25T08:00:00.000Z',triesLeft:5,mine:true}]});
  }));
  render(<div className="dash"><PersonFormWaiting grant={grant} refresh={0} open={()=>{}} onSaved={()=>{}}/></div>);
  fireEvent.click(await screen.findByRole('button',{name:/Employee form: waiting for OTP/}));
  const list=screen.getByRole('region',{name:'Employee form: waiting for OTP'});
  const cellsOf=(table:HTMLElement)=>within(table).getAllByRole('row').slice(1).map(tr=>[...tr.querySelectorAll('td')].map(td=>td.textContent));
  // Step 1: WCL before NCL, with a total; every employee is listed until a region is pressed.
  const step1=within(list).getByRole('table',{name:'Step 1 · Regions'});
  expect(cellsOf(step1)).toEqual([['WCL','3','1','1','2','1','0','0'],['NCL','1','1','0','1','0','0','0'],['Total','4','2','1','3','1','0','0']]);
  expect(within(list).queryByRole('table',{name:/Step 2/})).toBeNull();
  expect(within(list).getAllByRole('checkbox').length).toBe(4);
  // Step 2 opens under Step 1 for the region pressed; Step 3 lists that region's employees.
  fireEvent.click(within(step1).getByRole('button',{name:'WCL'}));
  const step2=within(list).getByRole('table',{name:'Step 2 · Sites of WCL'});
  expect(cellsOf(step2).map(line=>line.slice(0,2))).toEqual([['Majri OB','2'],['Sasti OB','1'],['Total','3']]);
  expect(within(list).getByRole('heading',{name:'Step 3 · Employees of WCL'})).toBeTruthy();
  expect(within(list).getAllByRole('checkbox').length).toBe(3);
  fireEvent.click(within(step2).getByRole('button',{name:'Majri OB'}));
  expect(within(list).getByRole('heading',{name:'Step 3 · Employees of Majri OB'})).toBeTruthy();
  expect(within(list).getAllByRole('checkbox').length).toBe(2);
  // The filter: drivers and operators only, in every step; Tick all and the OTP take only the listed ones.
  fireEvent.change(within(list).getByLabelText('Show employees'),{target:{value:'Drivers and operators'}});
  expect(cellsOf(within(list).getByRole('table',{name:'Step 1 · Regions'})).map(line=>line.slice(0,2))).toEqual([['WCL','2'],['NCL','1'],['Total','3']]);
  expect(within(list).getAllByRole('checkbox').length).toBe(1);
  fireEvent.click(within(list).getByRole('button',{name:'Tick all'}));
  fireEvent.click(within(list).getByRole('button',{name:'Send OTP for 1 ticked'}));
  await waitFor(()=>expect(calls.find(call=>call.body?.action==='send')?.body).toEqual({action:'send',ids:['r1']}));
  // Back to every region.
  fireEvent.click(within(list).getByRole('button',{name:'Show all regions'}));
  expect(within(list).getByRole('heading',{name:'Employees of all regions · Drivers and operators'})).toBeTruthy();
});

it('opens each OTP figure, clears hidden ticks and restores all employees from the total',async()=>{
  const rows=[{...row(1,'A','R'),stage:'SITE'},row(2,'B','R'),{...row(3,'B','R'),batch:'sent'},
    {...row(4,'A','R'),stage:'BACK'},{...row(5,'A','R'),correction:'Missing'}].map(r=>({...r,region:'NCL'}));
  const fetch=vi.fn(async()=>Response.json({rows,batches:[],minutes:60}));
  vi.stubGlobal('fetch',fetch);
  render(<PersonFormWaiting grant={grant} refresh={0} open={vi.fn()} onSaved={vi.fn()}/>);
  const group=await screen.findByRole('group',{name:'Employee form: waiting for OTP, in figures'});
  const tiles=within(group).getAllByRole('button');
  expect(tiles).toHaveLength(5);
  tiles.forEach((tile,i)=>{
    fireEvent.click(tile);
    expect(tile).toHaveAttribute('aria-pressed','true');
    expect(screen.getAllByText(/SAMPLE PERSON/).map(x=>x.textContent)).toEqual([rows[i].name]);
    if(!i)fireEvent.click(screen.getByRole('button',{name:'Tick all'}));
  });
  fireEvent.click(screen.getByRole('button',{name:/Employee form: waiting for OTP/}));
  expect(screen.getAllByText(/SAMPLE PERSON/)).toHaveLength(5);
  expect(screen.queryByRole('checkbox',{checked:true})).toBeNull();
  expect(fetch).toHaveBeenCalledTimes(1);
});

it('opens a zero figure without showing unrelated employees',async()=>{
  server();
  render(<PersonFormWaiting grant={grant} refresh={0} open={vi.fn()} onSaved={vi.fn()}/>);
  fireEvent.click(await screen.findByRole('button',{name:/0 Waiting for the Site HR/}));
  expect(screen.getByText('No employees in this status.')).toBeVisible();
  fireEvent.click(screen.getByRole('button',{name:'Show all (3)'}));
  expect(screen.getAllByRole('checkbox')).toHaveLength(3);
});

/* Owner, 31 Dec 2026: both boxes always in view. Nothing waiting, or a list that could not be read, never hides them. */
it('the box stays with nothing waiting, says when it could not be read, and is read again; the bank box stands with it',async()=>{
  let answer=()=>Response.json({error:'x'},{status:410});
  vi.stubGlobal('fetch',vi.fn(async()=>answer()));
  render(<div className="dash"><PersonFormWaiting grant={grant} refresh={0} open={vi.fn()} onSaved={vi.fn()} bank={<p>Bank box</p>}/></div>);
  const box=await screen.findByRole('group',{name:'Employee form: waiting for OTP'});
  expect(within(box).getByRole('alert')).toHaveTextContent('could not be read just now');
  expect(box.parentElement).toHaveClass('ow-pin');expect(box.parentElement).toHaveTextContent('Bank box');
  answer=()=>Response.json({rows:[],batches:[],minutes:60});
  fireEvent.click(within(box).getByRole('button',{name:'Read again'}));
  expect(await screen.findByText('0 · nothing waiting')).toBeTruthy();
  expect(within(screen.getByRole('group',{name:'Employee form: waiting for OTP, in figures'})).getAllByRole('button')).toHaveLength(5);
  expect(screen.queryByRole('alert')).toBeNull();
});
