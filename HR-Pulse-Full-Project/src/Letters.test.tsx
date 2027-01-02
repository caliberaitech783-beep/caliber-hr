// @vitest-environment jsdom
import {readFileSync} from 'node:fs';
// @ts-expect-error jsdom, the test environment's own package, ships no types
import {JSDOM} from 'jsdom';
import {fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import {beforeEach,describe,expect,it,vi} from 'vitest';
import {read,utils} from 'xlsx';
import {api} from './api';
import LetterBulk from './LetterBulk';
import LetterHistory from './LetterHistory';
import LetterRegister from './LetterRegister';
import {COLUMNS,columnsOf,letterTemplate,readDay,readRows} from './letterColumns';
import {TYPES,zipBlob,type Letter,type LetterForm,type Made} from './letters';
import type {LetterType} from '../server/letter-rules.mjs';
import {safeHtml} from '../server/letter-rules.mjs';

/* Official Correspondence (owner, 2 Jan 2027): bulk letters, employee history and register. The letters are made by the real form. */
vi.mock('./api',async original=>({...await original<object>(),api:vi.fn()}));
const html=readFileSync('public/official-correspondence.html','utf8');
type Page={hrLetterForm:LetterForm;document:Document;localStorage:Storage;refresh():void;loadHistory(id:string):Promise<void>;Event:typeof Event};
const open=():Page=>new JSDOM(html,{runScripts:'dangerously',pretendToBeVisual:true,url:'https://hr.test/official-correspondence.html'}).window;
const page=open(),form=page.hrLetterForm,TODAY=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const back=(days:number)=>new Date(Date.parse(TODAY+'T00:00:00Z')-days*864e5).toISOString().slice(0,10),ahead=(days:number)=>back(-days);
const kept=(type:LetterType,more:Partial<Letter>={}):Letter=>({id:type+(more.date||''),ref:`CML/HR/${type}/2026-27/1001-1`,batch:'',employeeId:'CMLL1001',employeeName:'Ramesh Kumar',site:'Majri OC',designation:'Helper',department:'Operations',type,date:back(20),
 status:'ISSUED',withdrawn:false,withdrawnOn:'',withdrawnBy:'',withdrawReason:'',replyStatus:'Reply received – not satisfactory',replyDate:back(15),replyWithin:3,emails:[],imported:false,issuedBy:'hr',issuedAt:back(20)+'T05:00:00Z',
 charges:[{misconduct:'Negligence of duty',date:back(25),place:'the workshop',details:'you slept during the night shift'} as never],months:null,extTo:null,confirmFrom:null,absentSince:null,suspendFrom:null,revokeFrom:null,closureOutcome:null,final:false,letterLang:'en',officeLang:'en',prevRef:'',...more});
const person=(code:string,name:string,more:object={})=>({employeeId:code,name,region:'WCL',site:'Majri OC',department:'Operations',designation:'Helper',status:'ACTIVE',left:false,contact:'',email:'',salutation:'Mr.',sourceValues:{JOININGDATE:'2026-07-20'},...more});
const BASE={employeeId:'CMLL1001',employeeName:'Ramesh Kumar',designation:'Helper',department:'Operations',location:'WCL',siteName:'Majri OB',dateOfJoining:'2026-07-20',salutation:'Mr.',letterDate:TODAY,deliveryMode:'By hand',letterLang:'en',officeLang:'en'};
const CHARGE={misconduct:'Violation of safety rules',date:back(3),place:'the haul road',details:'you drove without a seat belt'};
const make=(type:LetterType,fields:Record<string,string|boolean>={},more:{charges?:Record<string,string>[];history?:Letter[];taken?:string[];draft?:boolean}={}):Made=>
 form.makeLetter({type,fields:{...BASE,...fields},charges:more.charges||[],history:more.history||[],taken:more.taken||[],draft:!!more.draft});
const words=(made:Made)=>{const box=document.createElement('div');box.innerHTML=made.record.html.employee;return (box.textContent||'').replace(/\s+/g,' ');};
function sound(made:Made){
 expect(made.errors).toEqual([]);
 for(const text of [made.record.html.employee,made.record.html.office]){expect(text).not.toMatch(/undefined|NaN|\[object|class="blank"/);expect(safeHtml(text)).toBe(true);}
 expect(words(made)).toContain('Ramesh Kumar');
}

describe('the letter form makes every bulk letter',()=>{
 const ALL:Record<LetterType,[Record<string,string>,{charges?:Record<string,string>[];history?:Letter[];draft?:boolean}?]>={
  ABS:[{absentSince:back(8),reportWithin:'3'}],WRN:[{warningLevel:'FIRST'},{charges:[CHARGE]}],SCN:[{replyWithin:'2'},{charges:[CHARGE]}],CHS:[{replyWithin:'7'},{history:[kept('SCN')]}],
  ENQ:[{enquiryOn:ahead(10),enquiryTime:'11:00',enquiryVenue:'the site office',enquiryOfficer:'A. Rao'},{history:[kept('CHS')]}],
  SSC:[{enquiryReportDate:back(2),enquiryBy:'A. Rao',findings:'ALL',punishment:'DIS',replyWithin:'7'},{history:[kept('CHS')]}],
  SUS:[{suspensionType:'PENDING',suspendFrom:TODAY,suspendDays:'UFO'},{history:[kept('CHS')],draft:true}],
  REV:[{revokeFrom:TODAY,revokeOutcome:'CLEARED',revTreatment:'DUTY'},{history:[kept('SUS',{suspendFrom:back(18)})]}],CLO:[{closureOutcome:'ACCEPTED',closeReplyDate:back(15)},{history:[kept('SCN')]}],
  TER:[{terminationType:'DIS',lastWorkingDate:TODAY,noticeOption:'NONE',enquiryReportDate:back(12)},{history:[kept('SSC',{enquiryReportDate:back(25)} as never)],draft:true}],
  CNF:[{probationDue:back(1),probationMonths:'6'}],EXT:[{probationDue:back(1),probationMonths:'6',extendMonths:'3',extendReason:'Conduct / discipline'}]};
 it.each(TYPES.map(([t])=>t))('%s is complete, with no blank left and nothing unsafe in it',type=>{sound(make(type,...ALL[type]));});
 it('takes the charges of the earlier letter from the history, and holds an employee without it',()=>{
  const made=make('ENQ',...ALL.ENQ);
  expect(made.earlier?.type).toBe('CHS');
  expect(made.record.charges).toMatchObject([{misconduct:'Negligence of duty'}]);
  const without=make('ENQ',ALL.ENQ[0]);
  expect(without.earlier).toBeNull();
  expect(without.errors.length).toBeGreaterThan(0);
  // a withdrawn charge sheet is no charge sheet
  expect(make('ENQ',ALL.ENQ[0],{history:[kept('CHS',{withdrawn:true,status:'WITHDRAWN'})]}).earlier).toBeNull();
 });
 it('gives the full employee number in the ref. no., and never a number already used',()=>{
  const ref=(id:string,more={})=>make('WRN',{warningLevel:'FIRST',employeeId:id},{charges:[CHARGE],...more}).record.ref;
  expect(ref('CMLL90001')).toMatch(/^CML\/HR\/WRN\/\d{4}-\d{2}\/90001-1$/);
  expect(ref('CMLL80001')).toMatch(/\/80001-1$/);
  expect(ref('CMLL90001',{taken:[ref('CMLL90001')]})).toMatch(/\/90001-2$/);
 });
 it('carries nothing from one employee to the next',()=>{
  make('SCN',{replyWithin:'2',reportTo:'x',address:'Old address 5'},{charges:[CHARGE]});
  const next=make('CNF',{employeeId:'CMLL1002',employeeName:'Ramesh Kumar Two',probationDue:back(1),probationMonths:'6'});
  expect(next.record.charges).toEqual([]);expect(words(next)).not.toContain('Old address 5');expect(words(next)).not.toContain('seat belt');
 });
 it('puts many letters in one print, the letterhead once and no script',()=>{
  const list=[make('WRN',{warningLevel:'FIRST'},{charges:[CHARGE]}).record,make('SCN',{replyWithin:'2'},{charges:[CHARGE]}).record],doc=new DOMParser().parseFromString(form.lettersDocument(list,['employee','office'],'Batch'),'text/html');
  expect(doc.querySelectorAll('.pr-page')).toHaveLength(4);expect(doc.querySelectorAll('.pr-head')).toHaveLength(1);expect(doc.querySelectorAll('script')).toHaveLength(0);
 });
});

describe('the Excel of a letter type',()=>{
 it.each(TYPES.map(([t])=>t))('%s: the blank Excel is read back by its own headings',async type=>{
  const sample=Object.fromEntries(columnsOf(type).map(c=>[c.key,c.kind==='date'?'2026-12-28':c.kind==='time'?'11:30':c.kind==='list'?c.options![c.options!.length-1][0]:'you text']));
  const book=read(new Uint8Array(await letterTemplate(type,[{id:'CMLL1001',values:sample,reason:'Not ticked'}])),{type:'array'}),rows=utils.sheet_to_json<unknown[]>(book.Sheets[book.SheetNames[0]],{header:1,raw:true,defval:''});
  const back=readRows(rows,type);
  expect(back.missing).toEqual([]);expect(back.rows).toEqual([{line:2,id:'CMLL1001',values:sample,bad:{}}]);
 });
 it('reads a date without guessing, and names what it cannot read',()=>{
  expect([readDay(46384),readDay('28-12-2026'),readDay('28/12/2026'),readDay('28 Dec 2026'),readDay('2026-12-28'),readDay('')]).toEqual(['2026-12-28','2026-12-28','2026-12-28','2026-12-28','2026-12-28','']);
  expect([readDay('12/28/2026'),readDay('28/12/26'),readDay('30-02-2026'),readDay('soon')]).toEqual([null,null,null,null]);
  const out=readRows([['x'],['Emp ID','Misconduct','Incident Date','Details','Reply within'],['CMLL1','Sleeping','28-12-2026','you…','48 Hours'],['','','','','']],'SCN');
  expect(out.rows).toHaveLength(1);expect(out.rows[0]).toMatchObject({line:3,values:{'charge.date':'2026-12-28',replyWithin:'2'},bad:{'charge.misconduct':'Sleeping'}});
  expect(()=>readRows([['Name'],['A']],'SCN')).toThrow(/Employee ID/);
  expect(()=>readRows([['Employee ID'],...Array.from({length:201},(_,i)=>['CMLL'+(i+1)])],'SCN')).toThrow(/up to 200/);
 });
 it('fills only boxes the form has, with values the form takes',()=>{
  const lf=page.document.getElementById('lf') as HTMLFormElement;
  for(const [type] of TYPES)for(const column of COLUMNS[type]){
   if(column.key.startsWith('charge.'))continue;
   const field=lf.elements.namedItem(column.key) as HTMLSelectElement|null;
   expect(field,`${type} ${column.key}`).toBeTruthy();
   for(const [value] of column.options||[]){field!.value=value;expect(field!.value,`${type} ${column.key}`).toBe(value);}
  }
 });
});

describe('Bulk letters',()=>{
 let posts:Record<string,unknown>[]=[],people:Record<string,unknown>={};
 const entry=(p:object|null,letters:Letter[]=[],problem='')=>({person:p,problem,letters,taken:[]});
 beforeEach(()=>{posts=[];people={'1001':entry(person('CMLL1001','Ramesh Kumar')),'1002':entry(person('CMLL1002','Sunita Devi',{salutation:'Ms.'}),[kept('SCN',{employeeId:'CMLL1002',replyStatus:''})]),'1003':entry(person('CMLL1003','Gone Man',{left:true})),'1004':entry(null,[],'Not found in Employee Master')};
  vi.mocked(api).mockImplementation(async(_g,path,_m,body)=>{
   if(path==='hr-letters/check')return {today:TODAY,people} as never;
   const b=body as {action:string;letters:{ref:string;employeeId:string;employeeName:string;type:string;date:string;replyWithin:number}[]};posts.push(b as never);
   return {batch:'LB/26-27/0007',draft:['SUS','TER'].includes(b.letters[0].type),refused:[],saved:b.letters.map((l,i)=>({...kept(l.type as LetterType,l as never),id:'n'+i}))} as never;
  });});
 const show=()=>render(<LetterBulk grant="g" today={TODAY} form={async()=>form} onIssued={vi.fn()} onPerson={vi.fn()} onDrafts={vi.fn()}/>);
 const same=(label:string,value:string)=>{const all=screen.getAllByLabelText(label),box=all[0];fireEvent.change(box,{target:{value}});fireEvent.blur(box);};
 async function check(ids:string){fireEvent.change(screen.getByLabelText('Employee IDs'),{target:{value:ids}});fireEvent.click(screen.getByRole('button',{name:'Check these IDs'}));await screen.findByRole('region',{name:'Employees of the file'});await waitFor(()=>expect(screen.queryByText(/Making the letters/)).toBeNull());}
 const line=(text:string)=>within(screen.getByRole('region',{name:'Employees of the file'})).getAllByText(text)[0].closest('tr')!;

 it('holds what cannot be issued, asks about what needs a look, and issues only the ticked lines',async()=>{
  show();fireEvent.click(screen.getByRole('button',{name:/Show cause notice/}));
  await check('CMLL1001 1002, CMLL1003 CMLL1004 CMPL01001');
  // Nothing filled yet: every line says what is missing
  expect(screen.getByRole('button',{name:'Issue 0 letters'})).toBeDisabled();
  same('Misconduct','Insubordination / refusal to follow instructions');same('Incident date',back(2));same('What happened','you refused the work given');same('Reply within','2');
  await screen.findByRole('button',{name:'Issue 1 letter'});
  expect(within(line('Ramesh Kumar')).getAllByText('Ready')).toHaveLength(1);
  const waiting=line('Sunita Devi');
  expect(within(waiting).getByText('Please check')).toBeInTheDocument();expect(within(waiting).getByText(/still has no reply/)).toBeInTheDocument();
  expect(within(line('Gone Man')).getByText('This employee has left')).toBeInTheDocument();
  expect(screen.getAllByText('Not found in Employee Master').length).toBeGreaterThan(0);
  expect(screen.getByText('Same employee is twice in the file')).toBeInTheDocument();
  fireEvent.click(within(waiting).getByRole('checkbox'));
  fireEvent.click(screen.getByRole('button',{name:'Issue 2 letters'}));
  await screen.findByRole('heading',{name:'2 letters issued'});
  const sent=posts[0].letters as {employeeId:string;ref:string;html:{employee:string;office:string}}[];
  expect(sent.map(l=>l.employeeId)).toEqual(['CMLL1001','CMLL1002']);
  expect(sent[1].html.employee).toContain('Ms. Sunita Devi');expect(sent[0].html.employee).toContain('you refused the work given');
  expect(new Set(sent.map(l=>l.ref)).size).toBe(2);
 });
 it('reads an Excel; a line’s own cell wins over what is the same for everyone',async()=>{
  const {container}=show();fireEvent.click(screen.getByRole('button',{name:/^Warning letter/}));
  same('Warning level','FIRST');same('Misconduct','Negligence of duty');same('Incident date',back(2));same('What happened','you left the gate open');
  const file=new File([await letterTemplate('WRN',[{id:'CMLL1001',values:{'charge.details':'you damaged the pump'},reason:''},{id:'CMLL1002',values:{warningLevel:'FINAL'},reason:''}])],'w.xlsx');
  fireEvent.change(container.querySelector('input[type=file]')!,{target:{files:[file]}});
  fireEvent.click(await screen.findByRole('button',{name:'Issue 2 letters'}));
  await screen.findByRole('heading',{name:'2 letters issued'});
  const [a,b]=posts[0].letters as {html:{employee:string}}[];
  expect(a.html.employee).toContain('you damaged the pump');expect(b.html.employee).toContain('you left the gate open');expect(b.html.employee).toMatch(/final warning/i);
 },15000);
 it('asks for a reason when the letter is backdated',async()=>{
  show();fireEvent.click(screen.getByRole('button',{name:/^Absence notice/}));same('Absent since',back(9));same('Report within','3');
  await check('1001');await screen.findByRole('button',{name:'Issue 1 letter'});
  fireEvent.change(screen.getByLabelText('Letter date'),{target:{value:back(1)}});
  await screen.findByRole('button',{name:'Issue 0 letters'});same('Reason for backdating','Sent to the site late');
  await screen.findByRole('button',{name:'Issue 1 letter'});
 });
 it('prepares a suspension as a draft only',async()=>{
  show();fireEvent.click(screen.getByRole('button',{name:/^Suspension order/}));
  same('Suspension type','PENDING');same('Suspended from',TODAY);same('Period','UFO');same('Misconduct','Theft / fraud / dishonesty');same('Incident date',back(2));same('What happened','you took diesel from the tank');
  await check('1001');fireEvent.click(await screen.findByRole('button',{name:'Save 1 draft'}));
  await screen.findByRole('heading',{name:'1 draft prepared'});expect(screen.getByText(/Nothing is issued yet/)).toBeInTheDocument();expect(screen.queryByRole('button',{name:/Print all/})).toBeNull();
 });
});

describe('Employee history and register',()=>{
 const letters=[kept('WRN',{id:'w2',date:back(5),issuedAt:back(5)+'T05:00:00Z',ref:'W-2'}),kept('SCN',{id:'s1',replyStatus:'',date:back(30),ref:'S-1'}),kept('WRN',{id:'w0',date:back(50),ref:'W-0',withdrawn:true,status:'WITHDRAWN',withdrawReason:'Wrong person',withdrawnOn:back(49)}),kept('WRN',{id:'w1',date:back(60),issuedAt:back(60)+'T05:00:00Z',ref:'W-1'})];
 let posts:object[]=[];
 beforeEach(()=>{posts=[];vi.mocked(api).mockImplementation(async(_g,path,method,body)=>{
  if(method==='POST'){posts.push(body as object);return {saved:true} as never;}
  if(path.startsWith('hr-letters?view=person'))return {today:TODAY,problem:'',person:person('CMLL1001','Ramesh Kumar'),letters,taken:[]} as never;
  if(path==='hr-letters')return {today:TODAY,sites:[{id:'s',code:'WCL-MAJRI',name:'Majri OC'}],letters:letters.map(l=>({...l,number:'1001',person:{employeeId:'CMLL1001',name:'Ramesh Kumar',site:'Majri OC',designation:'Helper',left:false}})),
   drafts:[{...kept('SUS',{id:'d1',status:'DRAFT',ref:''}),number:'1001',person:{employeeId:'CMLL1001',name:'Ramesh Kumar',site:'Majri OC',designation:'Helper',left:false}}]} as never;
  throw Error(path);});});
 it('says how many times each notice was given, what is overdue, and keeps a withdrawn letter uncounted',async()=>{
  const changed=vi.fn();render(<LetterHistory grant="g" person="CMLL1001" type="" form={async()=>form} onChanged={changed} onSingle={vi.fn()}/>);
  expect(await screen.findByText('3 letters in all, 3 in the last 12 months.')).toBeInTheDocument();
  expect(screen.getByRole('button',{name:/2\s*Warning letter/})).toBeInTheDocument();expect(screen.getByText(/1 reply overdue/)).toBeInTheDocument();
  const row=(ref:string)=>screen.getByText(ref).closest('tr')!;
  expect(within(row('W-2')).getAllByRole('cell')[2]).toHaveTextContent('2');expect(within(row('W-1')).getAllByRole('cell')[2]).toHaveTextContent('1');expect(row('W-0')).toHaveTextContent(/Withdrawn, not counted.*Wrong person/);
  fireEvent.click(screen.getByRole('button',{name:'Record reply to S-1'}));fireEvent.change(screen.getByLabelText('Reply date'),{target:{value:back(1)}});fireEvent.click(screen.getByRole('button',{name:'Save reply'}));
  await waitFor(()=>expect(posts[0]).toEqual({action:'reply',id:'s1',replyStatus:'Reply received – satisfactory',replyDate:back(1)}));
  await waitFor(()=>expect(screen.getByRole('button',{name:'Withdraw W-2'})).toBeEnabled());
  fireEvent.click(screen.getByRole('button',{name:'Withdraw W-2'}));expect(await screen.findByRole('button',{name:'Withdraw this letter'})).toBeDisabled();
  fireEvent.change(screen.getByLabelText('Why is it withdrawn?'),{target:{value:'Wrong employee'}});await waitFor(()=>expect(screen.getByRole('button',{name:'Withdraw this letter'})).toBeEnabled());fireEvent.click(screen.getByRole('button',{name:'Withdraw this letter'}));
  await waitFor(()=>expect(posts[1]).toEqual({action:'withdraw',id:'w2',reason:'Wrong employee'}));expect(changed).toHaveBeenCalled();
 });
 it('the register counts by type and opens the history at the number pressed; drafts wait there',async()=>{
  const go=vi.fn(),prepared=vi.fn();render(<LetterRegister grant="g" stamp={0} show="with" onPerson={go} onPrepared={prepared} onChanged={vi.fn()}/>);
  fireEvent.click(await screen.findByTitle('Warning letter: see them'));expect(go).toHaveBeenCalledWith('CMLL1001','WRN');
  expect(screen.getByTitle('Warning letter: see them')).toHaveTextContent('2');expect(screen.getByRole('cell',{name:'Majri OB'})).toBeInTheDocument();
  expect(screen.getByRole('button',{name:/^1\s*3 or more in 12 months/})).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button',{name:/Drafts to approve/}));fireEvent.click(screen.getByRole('button',{name:'Approve and issue: Ramesh Kumar'}));expect(prepared).toHaveBeenCalledWith('d1');
 });
});

describe('the single form',()=>{
 const old=()=>{const own=open();(own as unknown as {Element:typeof Element}).Element.prototype.scrollIntoView=()=>{};own.localStorage.setItem('caliber-letters-issued',JSON.stringify([{...kept('WRN',{id:undefined as never,ref:'OLD-1'}),details:{},letterHtml:'<p>old</p>'}]));return own;};
 it('lists a PC’s own letters until they are sent, and never removes them from the PC',()=>{
  const own=old(),[mine]=own.hrLetterForm.localLetters() as unknown as {key:string;record:{html:{office:string}}}[];
  expect(mine.record.html.office).toBe('<p>old</p>');
  own.hrLetterForm.markSent([mine.key]);expect(own.hrLetterForm.localLetters()).toEqual([]);
  expect(own.localStorage.getItem('caliber-letters-issued')).toContain('OLD-1');
 });
 it('inside HR Pulse Issue saves on the server, and a refusal leaves the form open with the reason',async()=>{
  const own=old() as Page&{letterStore:()=>object},server:Letter[]=[];let refuse=true;
  const issue=vi.fn(async({letter}:{letter:Letter;draftId:string})=>{if(refuse)throw Error('This ref. no. is used');const saved={...letter,id:'n1',status:'ISSUED',withdrawn:false,replyStatus:'',emails:[]};server.push(saved);return {letter:saved};});
  own.letterStore=()=>({history:async()=>({letters:server,taken:[]}),issue});
  own.hrLetterForm.makeLetter({type:'WRN',fields:{...BASE,warningLevel:'FIRST'},charges:[CHARGE],history:[],taken:[],draft:false});
  const lf=own.document.getElementById('lf')!,errors=own.document.getElementById('errors')!,submit=()=>lf.dispatchEvent(new own.Event('submit',{bubbles:true,cancelable:true}));
  submit();await waitFor(()=>expect(errors.textContent).toContain('This ref. no. is used'));
  refuse=false;submit();await waitFor(()=>expect(own.document.body.textContent).toContain('It is saved in HR Pulse'));
  expect(issue.mock.calls[1][0].letter).toMatchObject({type:'WRN',employeeId:'CMLL1001',designation:'Helper'});
  expect((issue.mock.calls[1][0].letter as unknown as {html:{office:string}}).html.office).toContain('Ramesh Kumar');
  expect(JSON.parse(own.localStorage.getItem('caliber-letters-issued')!)).toHaveLength(1);
 });
});

it('a ZIP of the letters opens again',async()=>{
 const blob=await zipBlob([{name:'a.pdf',blob:new Blob(['one'])},{name:'b.pdf',blob:new Blob(['two two'])}]),bytes=new Uint8Array(await blob.arrayBuffer());
 const {CFB}=await import('xlsx'),zip=CFB.read(bytes,{type:'buffer'} as never);
 expect(new TextDecoder().decode(new Uint8Array(CFB.find(zip,'b.pdf')!.content as never))).toBe('two two');
 expect(new TextDecoder().decode(bytes.slice(0,2))).toBe('PK');
});
