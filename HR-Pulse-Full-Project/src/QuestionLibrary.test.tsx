import {fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import {afterEach,expect,it,vi} from 'vitest';
import Recruitment,{type Candidate,type Opening} from './Recruitment';
import type {Entry,LibraryRow,Paper} from './questionBank';

/* Recruitment Management › Question Library (owner, 15 Dec 2026, "yes as recommended, build it in HR Pulse"): the tab,
   the profile filling a new opening, the question paper of a round with its marks, and the reason below the pass mark. */
vi.mock('./joiningDrafts',()=>({saveJoiningDraft:vi.fn(async()=>{})}));
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals();sessionStorage.clear();});
const grant='a'.repeat(43);
const profile={minYears:3,qualification:'BCom – Bachelor of Commerce, with Tally',licence:'Not needed',work:['Keeps the books of the site.','Checks vendor bills against GRN and PO.'],judged:['Accounting basics']};
const row=(extra:Partial<LibraryRow>={}):LibraryRow=>({key:'accounts|accountant',department:'Accounts',designation:'Accountant',level:'executive',track:'staff',hindi:false,profile,
 pass:{W:60,T:60,H:50},status:'DRAFT',checkedBy:'',checkedAt:null,version:3,counts:{W:2,T:1,H:0},toConfirm:1,...extra});
const common=row({key:'*|common hr round',department:'*',designation:'Common HR round',level:'all',counts:{W:0,T:0,H:14},toConfirm:0});
const library={library:[common,row(),row({key:'production|manager',department:'Production',designation:'Manager',level:'manager',profile:{...profile,minYears:10,qualification:'BE Mining'}})],
 heads:[],canEditAll:true,myDepartments:[],sets:{W:'Written test',T:'Technical round',H:'HR round'},passMarks:{W:60,T:60,H:50},
 types:{W:{MCQ:2,Short:4,Practical:6},T:{Oral:10,Practical:10},H:{Rating:5}},levels:{E:'Easy',M:'Medium',H:'Hard'},roundSets:{}};
const entry:Entry={...row(),history:[{at:'2026-12-15T05:00:00Z',by:'seed',action:'Written as a draft'}],commonHr:[{set:'H',type:'Rating',lv:'E',marks:5,en:'Why this job?',for:'all'}],
 questions:[{set:'W',type:'MCQ',lv:'E',marks:2,en:'GST on ₹1,000 at 18% is:',opts:[['₹18'],['₹180'],['₹118'],['₹1,180']],ans:1},
  {set:'W',type:'Short',lv:'M',marks:4,en:'Write the steps of a bank reconciliation.',look:['Book vs bank, timing items, corrections'],check:'Confirm the current TDS rates.'},
  {set:'T',type:'Oral',lv:'M',marks:10,en:'Show how you pass a vendor bill.',look:['GRN, PO, rate, tax']}]};
const opening=(extra:Partial<Opening>={}):Opening=>({id:'o1',number:'REQ/26-27/009',siteId:'s1',site:'Jayant OB',siteCode:'NCL-JAYANT',group:'OB / COAL',department:'Accounts',
 designation:'Accountant',track:'staff',posts:2,reason:'New post',replacing:'',needBy:'2027-01-31',scheme:'Non-HPC',salary:'₹35,000 a month',qualification:'BCom',
 experience:'3 years',work:'',rounds:['HR round','Written test','Technical round (HOD)'],steps:[],stage:3,status:'OPEN',channels:[],keptOpen:'',history:[],createdBy:'jayantsitehr',
 createdAt:'2026-12-15T05:00:00Z',version:4,finals:0,active:2,offersWaiting:0,filled:false,applyLink:'',waitingFor:[],canApprove:false,...extra});
const candidate=(extra:Partial<Candidate>={}):Candidate=>({id:'c1',openingId:'o1',name:'Anita Rao',mobile:'9000000011',email:'',place:'',experience:'',expectedSalary:'',
 licence:'',source:'Walk-in',stage:'Written test',tfNumber:'',offer:null,rejected:'',pool:false,joiningSentAt:null,history:[],version:2,...extra});
const list=(openings:Opening[],extra={})=>({openings,sites:[{id:'s1',code:'NCL-JAYANT',name:'Jayant OB'}],channels:['Caliber careers page'],sources:['Walk-in'],
 reasons:['New post','Replacement','Project expansion'],schemes:['HPC','Non-HPC'],director:false,canManage:true,today:'2026-12-15',careersUrl:'',library:true,...extra});
const paper:Paper={set:'W',title:'Written test',round:'Written test',department:'Accounts',designation:'Accountant',hindi:false,passMark:60,max:6,status:'DRAFT',fixedBy:'jayantsitehr',
 fixedAt:'2026-12-15T06:00:00Z',questions:entry.questions.filter(q=>q.set==='W')};
function server(handler:(path:string,body?:Record<string,unknown>)=>unknown){
 const posts:Record<string,unknown>[]=[];
 vi.stubGlobal('fetch',vi.fn(async(url:string,options?:RequestInit)=>{
  const path=decodeURIComponent(String(url).replace(/^.*\/api\//,''));
  const body=options?.method==='POST'?JSON.parse(String(options.body)):undefined;
  if(body)posts.push(body);
  return Response.json(handler(path,body));
 }));
 return posts;
}

it('the Question Library tab: designations, the profile, the sets, and a question added',async()=>{
 const posts=server((path,body)=>body?{saved:true}:path==='recruitment?library=list'?library:path.startsWith('recruitment?library=entry')?{entry,canEdit:true}:list([]));
 render(<Recruitment grant={grant} actor="jayantsitehr" notice={()=>{}}/>);
 fireEvent.click(await screen.findByRole('button',{name:'Question Library'}));
 expect(await screen.findByText('Step 1 · Designations')).toBeInTheDocument();
 expect(screen.getByText('Common HR round')).toBeInTheDocument();
 expect(screen.getByText('10 years')).toBeInTheDocument();
 fireEvent.click(screen.getByRole('button',{name:'Accountant'}));
 expect(await screen.findByText('Step 2 · Accountant · Accounts')).toBeInTheDocument();
 expect(within(screen.getByText('Profile of the post').closest('div.ql-profile') as HTMLElement).getByText('3 years')).toBeInTheDocument();
 expect(screen.getByText(/To confirm before use:/)).toBeInTheDocument();
 expect(screen.getByRole('button',{name:/Written test · 2/})).toBeInTheDocument();
 fireEvent.click(screen.getByRole('button',{name:/HR round · 1/}));
 expect(screen.getByText('Why this job?')).toBeInTheDocument();
 fireEvent.click(screen.getByRole('button',{name:/Written test · 2/}));
 fireEvent.click(screen.getByRole('button',{name:/Add question/}));
 const panel=screen.getByRole('dialog',{name:'Add question'});
 fireEvent.change(within(panel).getByLabelText('Question'),{target:{value:'Which voucher records a cash payment?'}});
 ['Payment','Receipt','Journal','Contra'].forEach((o,i)=>fireEvent.change(within(panel).getByLabelText(`Option ${'abcd'[i]}`),{target:{value:o}}));
 fireEvent.click(within(panel).getByLabelText('Option a is right'));
 fireEvent.click(within(panel).getByRole('button',{name:'Save'}));
 await waitFor(()=>expect(posts.at(-1)).toMatchObject({action:'libQuestion',department:'Accounts',designation:'Accountant',version:3,index:-1,set:'W',
  question:{type:'MCQ',marks:2,en:'Which voucher records a cash payment?',ans:0,opts:[['Payment',''],['Receipt',''],['Journal',''],['Contra','']]}}));
});

it('a new opening takes Experience, Qualification, Work and the rounds from the profile',async()=>{
 const posts=server((path,body)=>body?{created:true,number:'REQ/26-27/010',waitingFor:'PM / HOD'}:path==='recruitment?library=list'?library:list([]));
 render(<Recruitment grant={grant} actor="jayantsitehr" notice={()=>{}}/>);
 fireEvent.click(await screen.findByRole('button',{name:/New opening/}));
 const panel=screen.getByRole('dialog',{name:'New opening'});
 const field=(name:string)=>within(panel).getByLabelText(name);
 fireEvent.change(field('Department'),{target:{value:'Accounts'}});
 fireEvent.change(field('Designation'),{target:{value:'Accountant'}});
 expect(await within(panel).findByText(/Profile of the post/)).toBeInTheDocument();
 await waitFor(()=>expect(field('Experience')).toHaveValue('3 years'));
 expect(within(panel).getByLabelText(/Work/)).toHaveValue('Keeps the books of the site. Checks vendor bills against GRN and PO.');
 expect(within(panel).getByLabelText('Round 2')).toHaveValue('Written test');
 // The Production Manager: 10 years, so a Director round too.
 fireEvent.change(field('Department'),{target:{value:'Production'}});
 fireEvent.change(field('Designation'),{target:{value:'Manager'}});
 await waitFor(()=>expect(field('Experience')).toHaveValue('10 – 15 years'));
 expect(within(panel).getByLabelText('Round 4')).toHaveValue('Director round');
 expect(posts).toEqual([]);
});

it('the question paper of a round: marks written, saved, and below the pass mark only with a reason',async()=>{
 const below=candidate({id:'c2',name:'Babu Lal',scores:{'Written test':{marks:[0,0],total:0,max:6,percent:0,passMark:60,pass:false,by:'jayantsitehr',at:'2026-12-15T07:00:00Z'}}});
 const one={opening:opening(),stages:['Applied','Shortlisted','HR round','Written test','Technical round (HOD)','Offer for approval','Offer sent','Final'],candidates:[candidate(),below],director:false,canManage:true};
 const posts=server((path,body)=>body?.action==='paper'?{paper,fixed:true}:body?.action==='score'?{saved:true,total:5,max:6,percent:83,passMark:60,pass:true}:body?{moved:true,stage:'Technical round (HOD)',finals:0,posts:2,filled:false}
  :path.startsWith('recruitment?opening=')?one:list([opening()]));
 const notice=vi.fn();
 render(<Recruitment grant={grant} actor="jayantsitehr" notice={notice}/>);
 fireEvent.click(await screen.findByRole('button',{name:'Candidates'}));
 const column=await screen.findByRole('region',{name:'Written test'});
 expect(within(column).getByText('Written test 0% ✗')).toBeInTheDocument();
 fireEvent.click(within(column).getAllByRole('button',{name:'Question paper'})[0]);
 const panel=await screen.findByRole('dialog',{name:'Written test · Anita Rao'});
 expect(within(panel).getByText(/same paper for every candidate of REQ\/26-27\/009/)).toBeInTheDocument();
 expect(within(panel).getByRole('button',{name:'Save marks'})).toBeDisabled();
 fireEvent.click(within(panel).getByRole('button',{name:'Right (2)'}));
 fireEvent.change(within(panel).getByLabelText('Marks of question 2'),{target:{value:'3'}});
 expect(within(panel).getByRole('status')).toHaveTextContent('2 of 2 marked · 5 / 6 · 83%');
 fireEvent.click(within(panel).getByRole('button',{name:'Save marks'}));
 await waitFor(()=>expect(posts.find(p=>p.action==='score')).toMatchObject({openingId:'o1',candidateId:'c1',version:2,round:'Written test',marks:[2,3]}));
 // Babu Lal is below the pass mark: Next asks the reason, which goes with the move.
 const card=within(await screen.findByRole('region',{name:'Written test'})).getByText('Babu Lal').closest('article')!;
 fireEvent.click(within(card as HTMLElement).getByRole('button',{name:/Next/}));
 const ask=await screen.findByRole('dialog',{name:'Babu Lal: below the pass mark'});
 expect(within(ask).getByText(/0\/6 \(0%\), pass mark 60%/)).toBeInTheDocument();
 fireEvent.change(within(ask).getByLabelText('Reason'),{target:{value:'Language difficulty, answered well when asked orally'}});
 fireEvent.click(within(ask).getByRole('button',{name:'Move on'}));
 await waitFor(()=>expect(posts.find(p=>p.action==='move')).toMatchObject({candidateId:'c2',belowReason:'Language difficulty, answered well when asked orally'}));
});
