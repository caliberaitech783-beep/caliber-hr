import {afterEach,expect,it,vi} from 'vitest';
import {fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import {Drill} from './Dashboard';
import {listedFrom,personList} from './PersonFormPage';

/* The employee form as a full page, employee wise (29 Dec 2026, docs/Employee-Form-Full-Page-Preview.html, nine points):
   a name pressed in a list opens the page with the employees of that list on the left, Previous / Next, the form in the
   middle and its status on the right; leaving with boxes typed and not kept asks once. Drawn through the real panel on
   stand-in answers. The people are made up. */
afterEach(()=>{vi.unstubAllGlobals();personList.people=[];});
const grant='a'.repeat(43);
const PEOPLE=[['p1','CMLL90001','SAMPLE DRIVER ONE'],['p2','CMLL90002','SAMPLE DRIVER TWO'],['p3','CMLL90003','SAMPLE DRIVER THREE']] as const;
const MANDATORY=['fatherName','designation','mobile','refName'];
function server({form=true,short=false}:{form?:boolean;short?:boolean}={}){
  const calls:{url:string;method:string;body?:Record<string,unknown>}[]=[];const kept=new Set<string>();
  vi.stubGlobal('fetch',vi.fn(async(url:string,init?:RequestInit)=>{
    const body=init?.body?JSON.parse(String(init.body)):undefined,method=init?.method||'GET';calls.push({url,method,body});
    const ask=new URL(url,'http://x').searchParams;
    if(url.includes('dashboard/list')){
      const spec=JSON.parse(ask.get('list')||'{}');
      if(spec.k==='person'){const one=PEOPLE.find(person=>person[0]===spec.id)!;
        return Response.json({title:one[2],columns:[],rows:[],total:0,detail:{name:one[2],sub:one[1]+' · TIPPER DRIVER · Dhoptala OC',chips:[{text:'Active',tone:'good'}],sections:[{title:'Identity and statutory',items:[{label:'Bank account',value:'On record'}]}],...(form?{form:one[0]}:{})}});}
      return Response.json({title:'Excel import in HR · Dhoptala OB 2nd',columns:[{key:'code',label:'Employee code'},{key:'name',label:'Name'},{key:'missing',label:'Still missing'}],total:3,
        rows:PEOPLE.map(([id,code,name],index)=>({code,name,designation:'TIPPER DRIVER',missing:index===2?'Nothing missing: save the form once':'Father\'s name, Mobile number',open:{k:'person',id}}))});
    }
    if(url.includes('person-scans'))return Response.json({missing:[],aadhaar:null,bank:null});
    if(url.includes('person-form')&&ask.get('waiting'))return Response.json({rows:[...kept].map(person=>({person,batch:null})).concat([{person:'p3',batch:'b9'}] as never)});
    if(url.includes('person-form')&&ask.get('status'))return Response.json({status:'Working',absent:0,lastPresent:'',note:''});
    if(url.includes('person-form')&&method==='GET'){const one=PEOPLE.find(person=>person[0]===ask.get('person'))!;
      return Response.json({mandatory:short?["fatherName","designation"]:MANDATORY,lists:{},person:{id:one[0],code:one[1],name:one[2],site:'Dhoptala OB 2nd',gone:false,source:'Excel import in HR'},values:{designation:'TIPPER DRIVER'},line:3,form:null,referenceTypes:[],workingHours:[],today:'2026-12-29',rhr:['Virat Singh'],waiting:null});}
    if(url.includes('person-form')&&body?.action==='check')return Response.json({duplicates:{}});
    if(url.includes('person-form')){kept.add(String(body?.person));return Response.json({waiting:true,id:'r1',code:'CMLL90001',name:'SAMPLE DRIVER ONE',fields:['Father\'s name'],rhr:['Virat Singh']});}
    return Response.json({});
  }));
  return calls;
}
const list=()=>render(<div className="dash"><Drill grant={grant} first={{k:'driverMaster',from:'excel'}} from="Overview" month="" site="" close={()=>{}}/></div>);
const page=()=>screen.findByRole('dialog',{name:/^Employee form of/});
const opened=(calls:{url:string}[],id:string)=>calls.some(call=>call.url.includes('person-form?person='+id));

it('a name pressed in a list opens the full page with the employees of that list, and Previous / Next move between them',async()=>{
  const calls=server();list();
  fireEvent.click(await screen.findByRole('button',{name:'CMLL90001'}));
  const full=await page();
  expect(full.className).toContain('pf-full');
  const people=within(full).getByRole('group',{name:'Employees of this list'});
  expect(within(people).getAllByRole('button').filter(button=>button.className==='pf-pl').length).toBe(3);
  expect(people.textContent).toContain('2 missing');expect(people.textContent).toContain('Nothing missing');
  // Who waits for an OTP is marked from the waiting list.
  await waitFor(()=>expect(within(people).getByText('Waiting RHR OTP',{selector:'em'})).toBeTruthy());
  const nav=within(full).getByRole('group',{name:'Move between employees'});
  expect(nav.textContent).toContain('Employee 1 of 3');
  expect((within(nav).getByRole('button',{name:'Previous'}) as HTMLButtonElement).disabled).toBe(true);
  // The form is in the middle, its count and buttons on the right.
  const side=await within(full).findByRole('group',{name:'Status of this employee\'s form'});
  await waitFor(()=>expect(within(side).getByRole('group',{name:'Mandatory boxes'}).textContent).toContain('Mandatory filled 6 / 9'));
  expect(within(side).getByRole('button',{name:/Keep and open next employee/})).toBeTruthy();
  fireEvent.click(within(nav).getByRole('button',{name:'Next'}));
  await waitFor(()=>expect(opened(calls,'p2')).toBe(true));
  await waitFor(()=>expect(screen.getByRole('dialog',{name:'Employee form of SAMPLE DRIVER TWO'})).toBeTruthy());
  expect(within(screen.getByRole('group',{name:'Move between employees'})).getByText(/Employee 2 of 3/)).toBeTruthy();
  // The chips narrow the list on the left.
  fireEvent.click(within(screen.getByRole('group',{name:'Which employees'})).getByRole('button',{name:/^Waiting OTP/}));
  expect(screen.getByRole('group',{name:'Employees of this list'}).querySelectorAll('.pf-pl').length).toBe(1);
});

it('a line of Still missing goes to its box',async()=>{
  server();list();
  fireEvent.click(await screen.findByRole('button',{name:'CMLL90001'}));
  const side=await within(await page()).findByRole('group',{name:'Status of this employee\'s form'});
  fireEvent.click(within(side).getByRole('button',{name:'Mobile number'}));
  await waitFor(()=>expect(document.activeElement).toBe(screen.getByLabelText(/^Mobile number/)));
});

it('leaving with boxes typed and not kept asks once: stay, leave without keeping, or keep in the waiting list',async()=>{
  const calls=server({short:true});list();
  fireEvent.click(await screen.findByRole('button',{name:'CMLL90001'}));
  const full=await page();
  fireEvent.change(await within(full).findByLabelText(/^Father's name/),{target:{value:'RAM SAMPLE'}});
  const next=()=>fireEvent.click(within(screen.getByRole('group',{name:'Move between employees'})).getByRole('button',{name:'Next'}));
  next();
  let ask=await screen.findByRole('alertdialog',{name:'Boxes typed and not kept'});
  expect(ask.textContent).toContain('1 box typed for SAMPLE DRIVER ONE is not kept');
  fireEvent.click(within(ask).getByRole('button',{name:'Stay here'}));
  expect(screen.queryByRole('alertdialog')).toBeNull();expect(opened(calls,'p2')).toBe(false);
  expect((screen.getByLabelText(/^Father's name/) as HTMLInputElement).value).toBe('RAM SAMPLE');
  // Keep in waiting list keeps the change, without asking the OTP, and then moves on.
  next();ask=await screen.findByRole('alertdialog',{name:'Boxes typed and not kept'});
  fireEvent.click(within(ask).getByRole('button',{name:'Keep in waiting list'}));
  await waitFor(()=>expect(opened(calls,'p2')).toBe(true));
  const post=calls.find(call=>call.method==='POST'&&call.url.includes('person-form')&&!call.body?.action)!;
  expect(post.body).toMatchObject({person:'p1',fields:{fatherName:'RAM SAMPLE'}});expect(post.body!.send).toBeUndefined();
  expect((await screen.findByText(/Kept in the waiting list/)).textContent).toContain('Father\'s name');
  // Leave without keeping sends nothing.
  fireEvent.change(await screen.findByLabelText(/^Father's name/),{target:{value:'SHYAM SAMPLE'}});
  const before=calls.filter(call=>call.method==='POST'&&!call.body?.action).length;
  next();fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button',{name:'Leave without keeping'}));
  await waitFor(()=>expect(opened(calls,'p3')).toBe(true));
  expect(calls.filter(call=>call.method==='POST'&&!call.body?.action).length).toBe(before);
});

it('Keep and open next employee keeps the change and opens the next one of the list',async()=>{
  const calls=server({short:true});list();
  fireEvent.click(await screen.findByRole('button',{name:'CMLL90001'}));
  const full=await page();
  const button=()=>screen.getByRole('button',{name:/Keep and open next employee/}) as HTMLButtonElement;
  await within(full).findByLabelText(/^Father's name/);
  expect(button().disabled).toBe(true);
  fireEvent.change(screen.getByLabelText(/^Father's name/),{target:{value:'RAM SAMPLE'}});
  // Scan status loads separately from the editable fields. Wait until saving is available.
  await waitFor(()=>expect(button()).toBeEnabled());
  fireEvent.click(button());
  await waitFor(()=>expect(opened(calls,'p2')).toBe(true));
  expect(calls.some(call=>call.method==='POST'&&call.body?.person==='p1'&&!call.body?.send)).toBe(true);
  expect((await screen.findByText(/The next employee is open/)).textContent).toContain('Kept in the waiting list');
  // The employee kept is marked in the list on the left.
  await waitFor(()=>expect(within(screen.getByRole('group',{name:'Employees of this list'})).getByText('Kept',{selector:'em'})).toBeTruthy());
});

it('a login that may only read keeps the side card: no full page, no list of employees',async()=>{
  server({form:false});list();
  fireEvent.click(await screen.findByRole('button',{name:'CMLL90001'}));
  await screen.findByText('On record');
  expect(screen.queryByRole('dialog',{name:/^Employee form of/})).toBeNull();
  expect(screen.getByRole('dialog').className).not.toContain('pf-full');
});

it('the rows of a list become the page\'s employees, with what each still lacks',()=>{
  const people=listedFrom([{code:'CMLL1',name:'A ONE',designation:'DRIVER',missing:['UAN','PAN'],status:'Partly',open:{k:'person',id:'a'}},{code:'CMLL2',name:'B TWO',missing:[],open:{k:'person',id:'b'}},{code:'X',name:'Site',open:{k:'people',site:'s'}}]);
  expect(people).toEqual([{id:'a',code:'CMLL1',name:'A ONE',sub:'DRIVER',missing:2,status:'Partly',open:{k:'person',id:'a'}},{id:'b',code:'CMLL2',name:'B TWO',sub:'',missing:0,open:{k:'person',id:'b'}}]);
});
