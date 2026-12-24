import {afterEach,expect,it,vi} from 'vitest';
import {fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import {Drill} from './Dashboard';
import ParivahanList from './ParivahanList';

/* Checked on Parivahan by hand (owner, 23 Dec 2026, docs/Parivahan-Check-Preview.html: "Yes, build it"). Drawn through the
   real list panel and Serial No. 4's check list, on stand-in answers. The people are made up. */
afterEach(()=>vi.unstubAllGlobals());
const grant='a'.repeat(43);
const columns=[{key:'code',label:'Employee code'},{key:'name',label:'Name'},{key:'dl',label:'DL number'},{key:'till',label:'DL valid upto'}];
const info={url:'https://sarathi.parivahan.gov.in/sarathiservice/stateSelection.do',classes:['MCWG','LMV','LMV-TR','HMV / HGMV','HPMV / HTV','TRANS','OTHER'],statuses:['Active','Expired','Suspended'],dob:'1986-03-14',dobLabel:'14-03-1986',transport:true,last:null};
const person=(id:string,code:string,name:string)=>({id,code,name,site:'Sasti OB',designation:'TIPPER DRIVER',dlNo:'MH34 20150012345',dlTill:'2027-05-30',dlTillLabel:'30-05-2027'});
const saidVerified={tone:'good',word:'Verified',notes:['Valid upto 30-05-2027','HMV / HGMV, TRANS'],at:'2026-12-23T06:00:00Z',by:'Sasti HR',dlNo:'MH34 20150012345',source:'PARIVAHAN',sourceLabel:'Parivahan (by hand)',shot:'c1',due:'2027-06-21',problem:false};
const png=()=>new File([new Uint8Array([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a,1,2,3])],'answer.png',{type:'image/png'});

function server(){
  const calls:{url:string;method:string;body?:Record<string,unknown>}[]=[];
  vi.stubGlobal('fetch',vi.fn(async(url:string,init?:RequestInit)=>{
    const body=init?.body?JSON.parse(String(init.body)):undefined,method=init?.method||'GET';calls.push({url,method,body});
    if(url.includes('dashboard/list'))return Response.json({title:'Expired · Sasti OB',columns,total:2,rows:[
      {code:'CMLL1',name:'RAMESH YADAV',dl:'MH34 20150012345',till:'30-05-2027',open:{k:'person',id:'p1'},licence:1},
      {code:'CMLL2',name:'DEEPAK KUMAR',dl:'MP66 20120004821',till:'31-12-2026',open:{k:'person',id:'p2'},licence:1}]});
    if(url.includes('parivahan=1'))return Response.json({today:'2026-12-23',url:info.url,days:180,count:{all:3,toCheck:2,verified:0,differs:0,problem:1,noDob:1,noDl:0},rows:[
      {id:'p1',code:'CMLL1',name:'RAMESH YADAV',site:'Sasti OB',designation:'TIPPER DRIVER',dlNo:'MH34 20150012345',dlTill:'2027-05-30',dlTillLabel:'30-05-2027',heavy:true,expiring:true,dob:true,due:true,why:'Heavy vehicle · expires within 6 months',last:null},
      {id:'p2',code:'CMLL2',name:'DEEPAK KUMAR',site:'Majri OB',designation:'DUMPER DRIVER',dlNo:'MP66 20120004821',dlTill:'2026-12-31',dlTillLabel:'31-12-2026',heavy:true,expiring:true,dob:true,due:true,why:'Heavy vehicle',last:null},
      {id:'p3',code:'CMLL3',name:'SANJAY PATEL',site:'Sasti OB',designation:'DOZER OPERATOR',dlNo:'MH34 1',dlTill:'',dlTillLabel:'',heavy:false,expiring:false,dob:false,due:true,why:'Operator',last:null},
      {id:'p4',code:'CMLL4',name:'MOHD ARIF',site:'Sasti OB',designation:'VOLVO DRIVER',dlNo:'MH29 2',dlTill:'2028-09-04',dlTillLabel:'04-09-2028',heavy:true,expiring:false,dob:true,due:false,why:'Heavy vehicle',
        last:{word:'No transport class',tone:'warn',by:'Sasti HR',at:'2026-12-20T06:00:00Z',source:'PARIVAHAN',sourceLabel:'Parivahan (by hand)',due:'2027-06-18',dueLabel:'18-06-2027',shot:'c9'}}]});
    if(url.includes('licence-updates')&&method==='GET'&&url.includes('person=')){const id=new URL(url,'http://x').searchParams.get('person')||'p1';
      return Response.json({person:person(id,id==='p2'?'CMLL2':'CMLL1',id==='p2'?'DEEPAK KUMAR':'RAMESH YADAV'),rhr:['Virat Singh'],pending:null,minutes:15,today:'2026-12-23',parivahan:info});}
    if(url.includes('licence-updates')&&method==='GET')return Response.json({waiting:[],checks:{},parivahan:true});
    if(body?.action==='parivahan')return Response.json({...saidVerified,word:(body.classes as string[]).includes('TRANS')?'Verified':'No transport class',tone:(body.classes as string[]).includes('TRANS')?'good':'warn'});
    return Response.json({});
  }));
  return calls;
}
async function fill(scope:HTMLElement,{trans=true}={}){
  fireEvent.change(within(scope).getByLabelText('Name as on Parivahan'),{target:{value:'ramesh yadav'}});
  fireEvent.change(within(scope).getByLabelText(/^Transport valid upto/),{target:{value:'2027-05-30'}});
  fireEvent.click(within(scope).getByRole('checkbox',{name:'HMV / HGMV'}));
  if(trans)fireEvent.click(within(scope).getByRole('checkbox',{name:'Trans'}));
}
async function addShot(scope:HTMLElement){
  fireEvent.change(within(scope).getByLabelText("Screenshot of Parivahan's answer"),{target:{files:[png()]}});
  await within(scope).findByText(/answer\.png · 1 KB · kept as proof/);
}

it('the licence box checks the licence on Parivahan: copy, open, screenshot, what Parivahan showed, the result',async()=>{
  const calls=server();
  render(<div className="dash"><Drill grant={grant} first={{k:'licenceCompliance',what:'expired',place:'Sasti OB'}} from="Overview" month="" site="" close={()=>{}}/></div>);
  // With no paid service the column reads Checked on Parivahan, with no ticks or Verify ticked.
  await screen.findByRole('columnheader',{name:'Checked on Parivahan'});
  expect(screen.queryByRole('button',{name:/Verify/})).toBeNull();
  fireEvent.click(await screen.findByRole('button',{name:'Update licence of CMLL1 RAMESH YADAV'}));
  const box=await screen.findByRole('region',{name:'Update licence'});
  fireEvent.click(await within(box).findByRole('button',{name:'Check on Parivahan'}));
  const form=within(box).getByRole('group',{name:'Check on Parivahan'});
  const open=within(form).getByRole('button',{name:'Open Sarathi · Maharashtra'});
  const post=open.closest('form') as HTMLFormElement;
  expect([post.method,post.action,post.target,(post.elements.namedItem('stName') as HTMLInputElement).value]).toEqual(['post','https://sarathi.parivahan.gov.in/sarathiservice/stateSelectBean.do','_blank','MH']);
  expect(within(form).getByText(/Others › DL Search/)).toBeTruthy();
  expect(within(form).getByText('Maharashtra')).toBeTruthy();
  expect(within(form).getByText(/14-03-1986/)).toBeTruthy();
  fireEvent.click(within(form).getByRole('button',{name:'Save check'}));
  expect(await within(form).findByText(/Add the screenshot of Parivahan's answer/)).toBeTruthy();
  expect(calls.some(call=>call.body?.action==='parivahan')).toBe(false);
  await addShot(form);
  await fill(form);
  fireEvent.click(within(form).getByRole('button',{name:'Save check'}));
  await within(form).findByText('Verified');
  const sent=calls.find(call=>call.body?.action==='parivahan')?.body;
  expect(sent).toMatchObject({person:'p1',found:true,name:'RAMESH YADAV',status:'Active',till:'',tillTransport:'2027-05-30',classes:['HMV / HGMV','TRANS'],file:{name:'answer.png',data:'iVBORw0KGgoBAgM='}});
  expect(within(form).getByRole('button',{name:"Screenshot of Parivahan's answer"})).toBeTruthy();
  // The list's column shows the check at once, marked Parivahan.
  await waitFor(()=>expect(screen.getAllByText('Verified').length).toBeGreaterThan(1));
});

it('the check list puts the drivers to check first, filters, and opens the next line after a save',async()=>{
  const calls=server(),open=vi.fn();
  render(<div className="dash"><ParivahanList grant={grant} refresh={0} open={open}/></div>);
  expect(calls.some(call=>call.url.includes('parivahan=1'))).toBe(false);
  fireEvent.click(screen.getByRole('button',{name:/Parivahan check list/}));
  await screen.findByText('RAMESH YADAV');
  // To check: only those due with a date of birth and a DL number.
  expect(screen.getByRole('button',{name:'To check 2'}).getAttribute('aria-pressed')).toBe('true');
  expect(screen.queryByText('SANJAY PATEL')).toBeNull();
  fireEvent.click(screen.getByRole('button',{name:'Problem 1'}));
  await screen.findByText('MOHD ARIF');
  expect(screen.getByText('No transport class')).toBeTruthy();
  fireEvent.click(screen.getByRole('button',{name:'No date of birth 1'}));
  expect(await screen.findByText('No date of birth on record')).toBeTruthy();
  expect((screen.getByRole('button',{name:'Check on Parivahan'}) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByRole('button',{name:'To check 2'}));
  fireEvent.click(screen.getByRole('button',{name:'RAMESH YADAV'}));
  expect(open).toHaveBeenCalledWith({k:'person',id:'p1'});
  fireEvent.click(screen.getAllByRole('button',{name:'Check on Parivahan'})[0]);
  const box=await screen.findByRole('region',{name:'Check on Parivahan'});
  await within(box).findByText(/CMLL1 RAMESH YADAV/);
  const form=within(box).getByRole('group',{name:'Check on Parivahan'});
  await addShot(form);await fill(form,{trans:false});
  fireEvent.click(within(form).getByRole('button',{name:'Save check'}));
  expect(await screen.findByText('CMLL1 RAMESH YADAV: No transport class. Next: CMLL2 DEEPAK KUMAR.')).toBeTruthy();
  expect(await screen.findByText(/CMLL2 DEEPAK KUMAR/,{selector:'h4'})).toBeTruthy();
});
