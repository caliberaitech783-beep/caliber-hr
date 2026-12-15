import {fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import {afterEach,expect,it,vi} from 'vitest';
import Recruitment,{type Candidate,type Opening} from './Recruitment';

vi.mock('./joiningDrafts',()=>({saveJoiningDraft:vi.fn(async()=>{})}));
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals();sessionStorage.clear();});

const grant='a'.repeat(43);
const opening=(extra:Partial<Opening>={}):Opening=>({id:'o1',number:'REQ/26-27/001',siteId:'s1',site:'Jayant OB',siteCode:'NCL-JAYANT',group:'OB / COAL',department:'Production',
 designation:'Manager – Mining',track:'staff',posts:2,reason:'New post',replacing:'',needBy:'2027-01-31',scheme:'Non-HPC',salary:'₹85,000 a month',qualification:'B.E. Mining',
 experience:'10 years',work:'',rounds:['HR round','Director round'],steps:[{label:'PM / HOD',approvers:['pmjayant']},{label:'Regional HR',approvers:['vinodpinjarkar']},{label:'Director',approvers:['mohitchadda']}],
 stage:0,status:'PENDING',channels:[],keptOpen:'',history:[{at:'2026-12-15T05:00:00Z',by:'jayantsitehr',action:'Raised'}],createdBy:'jayantsitehr',createdAt:'2026-12-15T05:00:00Z',
 version:1,finals:0,active:0,offersWaiting:0,filled:false,applyLink:'',waitingFor:['pmjayant'],canApprove:false,...extra});
const candidate=(extra:Partial<Candidate>={}):Candidate=>({id:'c1',openingId:'o1',name:'Anil Verma',mobile:'9000000001',email:'',place:'',experience:'',expectedSalary:'₹80,000',
 licence:'',source:'Naukri.com',stage:'Director round',tfNumber:'',offer:null,rejected:'',pool:false,joiningSentAt:null,history:[],version:1,...extra});
const list=(openings:Opening[],extra={})=>({openings,sites:[{id:'s1',code:'NCL-JAYANT',name:'Jayant OB'}],channels:['Caliber careers page','Naukri.com'],sources:['Walk-in','Naukri.com'],
 reasons:['New post','Replacement','Project expansion'],schemes:['HPC','Non-HPC'],director:false,canManage:true,today:'2026-12-15',careersUrl:'https://hrpulse.cmll.in/careers.html',...extra});
const stages=['Applied','Shortlisted','HR round','Director round','Offer for approval','Offer sent','Final'];

function server(handler:(path:string,body?:Record<string,unknown>)=>unknown){
 const posts:Record<string,unknown>[]=[];
 vi.stubGlobal('fetch',vi.fn(async(url:string,options?:RequestInit)=>{
  const path=String(url).replace(/^.*\/api\//,'');
  const body=options?.method==='POST'?JSON.parse(String(options.body)):undefined;
  if(body)posts.push(body);
  const answer=handler(path,body);
  return answer instanceof Response?answer:Response.json(answer);
 }));
 return posts;
}

it('raises a requisition: rounds follow the designation, and a driver post takes the trial track',async()=>{
 const posts=server((path,body)=>body?{created:true,number:'REQ/26-27/002',waitingFor:'PM / HOD'}:list([]));
 const notice=vi.fn();
 render(<Recruitment grant={grant} actor="jayantsitehr" notice={notice}/>);
 expect(await screen.findByText(/No opening yet/)).toBeInTheDocument();
 fireEvent.click(screen.getByRole('button',{name:/New opening/}));
 const panel=screen.getByRole('dialog',{name:'New opening'});
 const field=(name:string)=>within(panel).getByLabelText(name);
 // Department and designation are dropdowns of the department master; "Other (type it)" opens a box to type in.
 fireEvent.change(field('Department'),{target:{value:'Production'}});
 const offered=[...(field('Designation') as HTMLSelectElement).options].map(o=>o.value);
 expect(offered).toEqual(expect.arrayContaining(['Manager','PRODUCTION MANAGER','Supervisor']));
 expect(offered.at(-1)).toBe('Other (type it)');
 fireEvent.change(field('Designation'),{target:{value:'Other (type it)'}});
 fireEvent.change(field('Designation (typed)'),{target:{value:'Manager – Mining'}});
 expect(within(panel).getByLabelText('Round 3')).toHaveValue('Director round');
 fireEvent.change(field('Department'),{target:{value:'Driver'}});
 expect(field('Designation')).toHaveValue('');
 fireEvent.change(field('Designation'),{target:{value:'LMV Driver'}});
 expect(within(panel).getByText(/Document check → Oral \/ written test → Vehicle trial/)).toBeInTheDocument();
 fireEvent.change(field('Department'),{target:{value:'Accounts'}});
 fireEvent.change(field('Designation'),{target:{value:'Accountant'}});
 fireEvent.change(field('Needed by'),{target:{value:'2027-01-31'}});
 fireEvent.change(field('Salary scheme'),{target:{value:'Non-HPC'}});
 fireEvent.change(field('Salary / range'),{target:{value:'₹35,000 a month'}});
 fireEvent.change(field('Qualification'),{target:{value:'BCom – Bachelor of Commerce'}});
 fireEvent.change(field('Experience'),{target:{value:'3 years'}});
 fireEvent.click(within(panel).getByRole('button',{name:'Send for approval'}));
 await waitFor(()=>expect(notice).toHaveBeenCalledWith('REQ/26-27/002 raised; waiting for PM / HOD.'));
 expect(posts[0]).toMatchObject({action:'create',siteId:'s1',department:'Accounts',designation:'Accountant',posts:1,qualification:'BCom – Bachelor of Commerce',experience:'3 years',rounds:['Technical round (HOD)','HR round']});
});

it('the approver of the step approves; the others only see whom it waits for',async()=>{
 const posts=server((path,body)=>body?{approved:true,final:false}:list([opening({canApprove:true}),opening({id:'o2',number:'REQ/26-27/003'})],{canManage:false}));
 render(<Recruitment grant={grant} actor="pmjayant" notice={()=>{}}/>);
 const rows=await screen.findAllByRole('row');
 expect(within(rows[1]).getByRole('button',{name:/Approve/})).toBeInTheDocument();
 expect(within(rows[2]).queryByRole('button',{name:/Approve/})).not.toBeInTheDocument();
 expect(screen.queryByRole('button',{name:/New opening/})).not.toBeInTheDocument();
 fireEvent.click(within(rows[1]).getByRole('button',{name:/Approve/}));
 await waitFor(()=>expect(posts).toEqual([{action:'approve',id:'o1',version:1}]));
});

it('the popup comes when the last post is filled, and closes the opening',async()=>{
 let closed=false;
 const open=opening({status:'OPEN',stage:3,waitingFor:[],finals:1,active:1,applyLink:'https://hrpulse.cmll.in/careers.html?job=REQ-26-27-001'});
 const posts=server((path,body)=>{
  if(body?.action==='move')return {moved:true,stage:'Final',finals:2,posts:2,filled:true};
  if(body?.action==='close'){closed=true;return {closed:true,pooled:1};}
  if(path.startsWith('recruitment?opening='))return {opening:{...open,version:closed?3:2},stages,director:false,canManage:true,
   candidates:[candidate({id:'c0',name:'Bina Sahu',stage:'Final'}),candidate({stage:'Offer sent',offer:{salary:'₹85,000',joiningDate:'2027-01-02',proposedBy:'jayantsitehr',approvedBy:'manishchadda'}})]};
  return list([closed?{...open,status:'CLOSED'}:open]);
 });
 const notice=vi.fn();
 render(<Recruitment grant={grant} actor="jayantsitehr" notice={notice}/>);
 fireEvent.click(await screen.findByRole('button',{name:'Candidates'}));
 const sent=await screen.findByRole('region',{name:'Offer sent'});
 fireEvent.click(within(sent).getByRole('button',{name:/Offer accepted/}));
 const popup=await screen.findByRole('dialog',{name:'All 2 posts are filled'});
 expect(await within(popup).findByText(/Bina Sahu/)).toBeInTheDocument();
 fireEvent.click(within(popup).getByRole('button',{name:'Close opening'}));
 await waitFor(()=>expect(posts.at(-1)).toEqual({action:'close',id:'o1',version:2}));
 await waitFor(()=>expect(notice).toHaveBeenCalledWith('REQ/26-27/001 closed: off the careers page.'));
});

it('a Director approves an offer, and an offer cannot skip the Director',async()=>{
 const open=opening({status:'OPEN',stage:3,waitingFor:[],offersWaiting:1});
 const posts=server((path,body)=>body?{approved:true}:path.startsWith('recruitment?opening=')?{opening:open,stages,director:true,canManage:false,
  candidates:[candidate({stage:'Offer for approval',offer:{salary:'₹85,000',joiningDate:'2027-01-02',proposedBy:'jayantsitehr'}})]}:list([open],{director:true,canManage:false}));
 render(<Recruitment grant={grant} actor="mohitchadda" notice={()=>{}}/>);
 expect(await screen.findByText('1 offer for a Director')).toBeInTheDocument();
 fireEvent.click(screen.getByRole('button',{name:'Candidates'}));
 const waiting=await screen.findByRole('region',{name:'Offer for approval'});
 fireEvent.click(within(waiting).getByRole('button',{name:/Approve offer/}));
 await waitFor(()=>expect(posts).toEqual([{action:'approveOffer',openingId:'o1',candidateId:'c1',version:1}]));
});

it('the stage before the offer asks the salary and joining date; the vehicle trial asks the Trial Form number',async()=>{
 const open=opening({status:'OPEN',stage:3,waitingFor:[]});
 const posts=server((path,body)=>body?{moved:true,stage:'Offer for approval',finals:0,posts:2,filled:false}:path.startsWith('recruitment?opening=')?{opening:open,stages,director:false,canManage:true,
  candidates:[candidate()]}:list([open]));
 render(<Recruitment grant={grant} actor="jayantsitehr" notice={()=>{}}/>);
 fireEvent.click(await screen.findByRole('button',{name:'Candidates'}));
 const round=await screen.findByRole('region',{name:'Director round'});
 fireEvent.click(within(round).getByRole('button',{name:/Next/}));
 const panel=screen.getByRole('dialog',{name:'Offer for Anil Verma'});
 // the salary is a dropdown: the opening's salary to start, the candidate's expected salary, or typed
 expect(within(panel).getByLabelText('Offered salary')).toHaveValue('₹85,000 a month');
 fireEvent.change(within(panel).getByLabelText('Offered salary'),{target:{value:'₹80,000'}});
 fireEvent.change(within(panel).getByLabelText('Joining date'),{target:{value:'2027-01-02'}});
 fireEvent.click(within(panel).getByRole('button',{name:'Send to the Directors'}));
 await waitFor(()=>expect(posts[0]).toEqual({action:'move',openingId:'o1',candidateId:'c1',version:1,salary:'₹80,000',joiningDate:'2027-01-02'}));
});

it('the vehicle trial picks the Trial Form from the trials passed at the site, the candidate\'s own first',async()=>{
 const open=opening({status:'OPEN',stage:3,waitingFor:[],track:'driver',designation:'LMV Driver',department:'Driver',rounds:[]});
 const driverStages=['Applied','Shortlisted','Document check','Vehicle trial','Medical / VT','Offer for approval','Offer sent','Final'];
 const posts=server((path,body)=>body?{moved:true,stage:'Medical / VT',finals:0,posts:2,filled:false}
  :path.startsWith('recruitment?trials=')?{trials:[{number:'TF/2026-27/020',name:'Ravi Kumar',on:'2026-12-10'},{number:'TF/2026-27/015',name:'Anil Verma',on:'2026-12-01'}]}
  :path.startsWith('recruitment?opening=')?{opening:open,stages:driverStages,director:false,canManage:true,candidates:[candidate({stage:'Vehicle trial'})]}:list([open]));
 render(<Recruitment grant={grant} actor="jayantsitehr" notice={()=>{}}/>);
 fireEvent.click(await screen.findByRole('button',{name:'Candidates'}));
 const round=await screen.findByRole('region',{name:'Vehicle trial'});
 fireEvent.click(within(round).getByRole('button',{name:/Trial passed/}));
 const panel=screen.getByRole('dialog',{name:'Trial passed: Anil Verma'});
 const pick=await within(panel).findByLabelText('Trial Form');
 expect([...(pick as HTMLSelectElement).options].map(o=>o.textContent)).toEqual(['Choose…','TF/2026-27/015 · Anil Verma · 01-12-2026','TF/2026-27/020 · Ravi Kumar · 10-12-2026','Other (type it)']);
 fireEvent.change(pick,{target:{value:'TF/2026-27/015'}});
 fireEvent.click(within(panel).getByRole('button',{name:'Trial passed'}));
 await waitFor(()=>expect(posts[0]).toMatchObject({action:'move',candidateId:'c1',tfNumber:'TF/2026-27/015'}));
});

it('reads the candidates again by itself, so an application from the careers page shows without Refresh',async()=>{
 const open=opening({status:'OPEN',stage:3,waitingFor:[]});
 let candidates=[candidate()];
 vi.useFakeTimers({shouldAdvanceTime:true});
 try{
 server(path=>path.startsWith('recruitment?opening=')?{opening:open,stages,director:false,canManage:true,candidates}:list([open]));
 render(<Recruitment grant={grant} actor="jayantsitehr" notice={()=>{}}/>);
 fireEvent.click(await screen.findByRole('button',{name:'Candidates'}));
 await screen.findByRole('region',{name:'Director round'});
 expect(screen.queryByText('Arjun')).toBeNull();
 candidates=[...candidates,candidate({id:'c2',name:'Arjun',stage:'Applied',source:'LinkedIn'})];
 await vi.advanceTimersByTimeAsync(60_000);
 expect(await screen.findByText('Arjun')).toBeInTheDocument();
 }finally{vi.useRealTimers();}
});

const techStages=['Applied','Shortlisted','Technical round (HOD)','HR round','Offer for approval','Offer sent','Final'];
it('the Technical round: HR waits for the HOD, the HOD passes or fails it',async()=>{
 const open=opening({status:'OPEN',stage:3,waitingFor:[],rounds:['Technical round (HOD)','HR round']});
 const atTech=candidate({stage:'Technical round (HOD)',interview:{hods:['pmjayant'],sent:1,sentBy:'jayantsitehr',sentAt:'2026-12-15T05:00:00Z'}});
 const answer=(canManage:boolean)=>(path:string,body?:Record<string,unknown>)=>body?{decided:true,result:body.result,stage:'HR round'}:
  path.startsWith('recruitment?opening=')?{opening:open,stages:techStages,director:false,canManage,candidates:[atTech]}:list([{...open,interviewsMine:canManage?0:1}],{canManage});
 // Site HR: no Next at the Technical round, only who it waits for, Send again and Reject.
 server(answer(true));
 const first=render(<Recruitment grant={grant} actor="jayantsitehr" notice={()=>{}}/>);
 fireEvent.click(await screen.findByRole('button',{name:'Candidates'}));
 let round=await screen.findByRole('region',{name:'Technical round (HOD)'});
 expect(within(round).getByText('With pmjayant (HOD) or a Director')).toBeInTheDocument();
 expect(within(round).queryByRole('button',{name:/Next|Pass/})).toBeNull();
 expect(within(round).getByRole('button',{name:'Send again'})).toBeInTheDocument();
 first.unmount();vi.unstubAllGlobals();
 // The PM (the site's HOD), without the menu: the opening is waiting for him; he passes, or fails with a reason.
 const posts=server(answer(false));
 const notice=vi.fn();
 render(<Recruitment grant={grant} actor="pmjayant" notice={notice}/>);
 expect(await screen.findByText('1 Technical round waiting for you')).toBeInTheDocument();
 fireEvent.click(await screen.findByRole('button',{name:'Candidates'}));
 round=await screen.findByRole('region',{name:'Technical round (HOD)'});
 fireEvent.click(within(round).getByRole('button',{name:'Pass'}));
 await waitFor(()=>expect(posts.at(-1)).toEqual({action:'interview',openingId:'o1',candidateId:'c1',version:1,result:'PASS'}));
 expect(notice).toHaveBeenCalledWith('Anil Verma passed the Technical round. The HR round is next.');
 fireEvent.click(within(round).getByRole('button',{name:'Fail'}));
 const panel=await screen.findByRole('dialog',{name:'Fail Anil Verma'});
 fireEvent.change(within(panel).getByLabelText('Reason'),{target:{value:'Not enough technical knowledge'}});
 fireEvent.click(within(panel).getByRole('button',{name:'Fail'}));
 await waitFor(()=>expect(posts.at(-1)).toMatchObject({action:'interview',result:'FAIL',reason:'Not enough technical knowledge'}));
});

it('an office: Next to the Technical round asks HR to pick the HOD',async()=>{
 const open=opening({status:'OPEN',stage:3,waitingFor:[],site:'Nagpur CO',siteCode:'CMLL-CO',group:'Corporate / HO',rounds:['Technical round (HOD)','HR round']});
 const posts=server((path,body)=>body?{moved:true,stage:'Technical round (HOD)',finals:0,posts:1,filled:false}:path.startsWith('recruitment?opening=')
  ?{opening:open,stages:techStages,director:false,canManage:true,candidates:[candidate({stage:'Shortlisted'})],hodChoices:[{actor:'deptheadnagpur',name:'Dept Head'}]}:list([open]));
 render(<Recruitment grant={grant} actor="nagpurhr" notice={()=>{}}/>);
 fireEvent.click(await screen.findByRole('button',{name:'Candidates'}));
 fireEvent.click(within(await screen.findByRole('region',{name:'Shortlisted'})).getByRole('button',{name:/Next/}));
 const panel=await screen.findByRole('dialog',{name:'Technical round: Anil Verma'});
 fireEvent.change(within(panel).getByLabelText('HOD'),{target:{value:'deptheadnagpur'}});
 expect(within(panel).getByRole('option',{name:'Dept Head (deptheadnagpur)'})).toBeInTheDocument();
 fireEvent.click(within(panel).getByRole('button',{name:'Send to the HOD'}));
 await waitFor(()=>expect(posts.at(-1)).toEqual({action:'move',openingId:'o1',candidateId:'c1',version:1,hod:'deptheadnagpur'}));
});
