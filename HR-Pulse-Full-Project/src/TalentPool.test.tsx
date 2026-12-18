import {fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import {afterEach,expect,it,vi} from 'vitest';
import TalentPool from './TalentPool';

// Talent Pool and Fit Analyzer (owner, 15 Dec 2026: "Build it as shown").
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals();});
const MAJRI='30000000-0000-4000-8000-000000000001';
const base={source:'walkin',siteId:MAJRI,site:'Majri OB',post:'Driver',licence:{classes:['HMV'],till:'2029-01-01',onRecord:true},trial:null,service:null,dob:'1990-01-01',
 mobile:'90•••••001',aadhaar:'XXXX XXXX 0001',home:'',near:['Majri OB'],docs:{aadhaar:true,pan:true,bank:true,licence:true,medical:true},directorRejected:false,updated:'2026-12-10'};
const people=[
 {...base,key:'trial:1',id:'1',source:'trial',name:'Ravi Kumar',ref:'TF/2026-27/001',jobs:['Dumper / Tipper'],years:6,trial:{result:'PASS',on:'2026-12-01',jobs:['Dumper / Tipper'],stage:'Cleared by the Directors · joining pending',site:'Majri OB',cleared:true,formNo:'TF/2026-27/001'}},
 {...base,key:'pool:2',id:'40000000-0000-4000-8000-000000000002',name:'Sunil Yadav',ref:'Walk-in',jobs:['Dumper / Tipper'],years:1,docs:{aadhaar:true}},
 {...base,key:'trial:3',id:'3',source:'trialFail',name:'Refused Man',ref:'TF/2026-27/003',jobs:['Dumper / Tipper'],years:9,directorRejected:true},
 {...base,key:'ex:4',id:'4',source:'ex',name:'Old Driver',ref:'CMLL44',jobs:['Dumper / Tipper'],years:4,service:{site:'Majri OB',designation:'Tipper Driver',joined:'2021-01-01',left:'2026-11-20',reason:'',attendance:{pct:91,days:150}}},
];
const answer=(extra={})=>({today:'2026-12-15',people,olderCount:2,older:false,attendanceRead:true,sites:[{id:MAJRI,name:'Majri OB',code:'WCL-MAJRI',region:'WCL'}],
 allSites:[{name:'Majri OB',code:'WCL-MAJRI',region:'WCL'},{name:'Sasti OB',code:'WCL-SASTI',region:'WCL'}],
 openings:[{id:'50000000-0000-4000-8000-000000000001',code:'OP/26-27/0001',siteId:MAJRI,site:'Majri OB',job:'Dumper / Tipper',post:'Driver',licence:'HMV',minYears:3,posts:2,salaryType:'HPC',preferLocal:true,remarks:'',addedBy:'majri-hr',addedAt:'2026-12-12T05:00:00Z',closedAt:null,closeReason:null}],
 marks:[],weights:{licence:25,exp:25,trial:15,service:15,local:10,docs:10},rulesVersion:0,rulesBy:'',rulesAt:null,canEditRules:false,...extra});
function server(extra={}){
 const posts:Record<string,unknown>[]=[];
 vi.stubGlobal('fetch',vi.fn(async(_url:string,options?:RequestInit)=>{
  if(options?.method==='POST'){const body=JSON.parse(String(options.body));posts.push(body);return Response.json({added:true,done:true});}
  return Response.json(answer(extra));
 }));
 return posts;
}

it('lists the pool with counts, filters it, and opens a person with the reasons of the score',async()=>{
 server();
 render(<TalentPool grant={'a'.repeat(43)}/>);
 expect(await screen.findByText('Ravi Kumar')).toBeInTheDocument();
 expect(screen.getByRole('button',{name:/In the pool\s*4/})).toBeInTheDocument();
 expect(screen.getByRole('button',{name:/Cannot be taken now\s*2/})).toBeInTheDocument();
 fireEvent.click(screen.getByRole('button',{name:/Cannot be taken now/}));
 const table=screen.getByRole('table');
 expect(within(table).getByText('Refused Man')).toBeInTheDocument();
 expect(within(table).getByText(/can rejoin from 20-02-2027/)).toBeInTheDocument();
 expect(within(table).queryByText('Ravi Kumar')).toBeNull();
 fireEvent.click(screen.getByRole('button',{name:/In the pool/}));
 fireEvent.click(within(screen.getByRole('table')).getByText('Sunil Yadav'));
 const panel=await screen.findByRole('dialog',{name:'Sunil Yadav'});
 expect(within(panel).getByText('Why this score')).toBeInTheDocument();
 expect(within(panel).getByText('1 yrs on Dumper / Tipper · need 3')).toBeInTheDocument();
 expect(within(panel).getByText('XXXX XXXX 0001')).toBeInTheDocument();
});

it('ranks the pool for an opening; people who cannot be taken have no score and no next step',async()=>{
 server();
 const steps:unknown[]=[];
 render(<TalentPool grant={'a'.repeat(43)} onStep={step=>steps.push(step)}/>);
 await screen.findByText('Ravi Kumar');
 fireEvent.click(screen.getByRole('tab',{name:'Fit Analyzer'}));
 const rows=document.querySelectorAll('.tp-fit');
 expect(rows[0]).toHaveTextContent('Ravi Kumar');
 expect(rows[0]).toHaveTextContent('Strong fit');
 expect(rows[0]).toHaveTextContent('In the first 2');
 expect(screen.getAllByLabelText('Cannot be taken')).toHaveLength(2);
 fireEvent.click(within(rows[0] as HTMLElement).getByRole('button',{name:'Fill joining form'}));
 expect(steps).toEqual([expect.objectContaining({menu:'Trial Form',note:expect.stringContaining('TF/2026-27/001')})]);
});

it('a weight moved on Fit rules changes the ranking; a site login cannot save it',async()=>{
 server();
 render(<TalentPool grant={'a'.repeat(43)}/>);
 await screen.findByText('Ravi Kumar');
 fireEvent.click(screen.getByRole('tab',{name:'Fit rules'}));
 expect(screen.getByText(/Only a head office login saves the weights/)).toBeInTheDocument();
 expect(screen.queryByRole('button',{name:'Save for every site'})).toBeNull();
 fireEvent.change(screen.getByLabelText('Documents ready weight'),{target:{value:'0'}});
 expect(screen.getByText('Weights add up to 90')).toBeInTheDocument();
});

it('adds a walk-in and an opening through the side panels',async()=>{
 const posts=server({canEditRules:true});
 render(<TalentPool grant={'a'.repeat(43)}/>);
 await screen.findByText('Ravi Kumar');
 fireEvent.click(screen.getByRole('button',{name:'Add candidate'}));
 const panel=screen.getByRole('dialog',{name:'Add candidate'});
 fireEvent.change(within(panel).getByLabelText('Full name'),{target:{value:'New Person'}});
 fireEvent.change(within(panel).getByLabelText('Aadhaar No.'),{target:{value:'123412341234'}});
 fireEvent.change(within(panel).getByLabelText('Mobile'),{target:{value:'9000000009'}});
 fireEvent.click(within(panel).getByLabelText('Excavator'));
 fireEvent.change(within(panel).getByLabelText('Experience (years)'),{target:{value:'5'}});
 fireEvent.click(within(panel).getByRole('button',{name:'Add to pool'}));
 await waitFor(()=>expect(posts).toHaveLength(1));
 expect(posts[0]).toMatchObject({action:'add',name:'New Person',aadhaar:'123412341234',jobs:['Excavator'],siteId:MAJRI,years:'5'});
 expect(await screen.findByText('New Person is added to the pool.')).toBeInTheDocument();
 fireEvent.click(screen.getByRole('tab',{name:/Openings/}));
 fireEvent.click(screen.getByRole('button',{name:/New opening/}));
 const newOpening=screen.getByRole('dialog',{name:'New opening'});
 expect(within(newOpening).getByLabelText('Min. experience (yrs)')).toHaveValue('2');
 fireEvent.change(within(newOpening).getByLabelText('Min. experience (yrs)'),{target:{value:'Other (type it)'}});
 fireEvent.change(within(newOpening).getByLabelText('Min. experience (yrs) (typed)'),{target:{value:'9'}});
 fireEvent.click(within(newOpening).getByRole('button',{name:'Add opening'}));
 await waitFor(()=>expect(posts).toHaveLength(2));
 expect(posts[1]).toMatchObject({action:'opening',siteId:MAJRI,job:'Dumper / Tipper',licence:'HMV',posts:1,minYears:9});
});

it('Not suitable takes its reason from a list',async()=>{
 const posts=server();
 render(<TalentPool grant={'a'.repeat(43)}/>);
 fireEvent.click(within(await screen.findByRole('table')).getByText('Sunil Yadav'));
 const person=await screen.findByRole('dialog',{name:'Sunil Yadav'});
 fireEvent.click(within(person).getByRole('button',{name:/Not suitable/}));
 const panel=await screen.findByRole('dialog',{name:'Not suitable'});
 const reason=within(panel).getByLabelText('Reason') as HTMLSelectElement;
 expect([...reason.options].map(o=>o.value)).toContain('Not enough experience');
 fireEvent.change(reason,{target:{value:'Not enough experience'}});
 fireEvent.click(within(panel).getByRole('button',{name:'Save'}));
 await waitFor(()=>expect(posts).toHaveLength(1));
 expect(posts[0]).toMatchObject({action:'notSuitable',key:'pool:2',reason:'Not enough experience'});
});

it('narrows the pool to one site with the Site list (owner, 15 Dec 2026: "need ther location tab to select here")',async()=>{
 server({people:[...people,{...base,key:'pool:9',id:'40000000-0000-4000-8000-000000000009',name:'Sasti Walkin',ref:'Walk-in',site:'Sasti OB',near:['Sasti OB'],jobs:['Dumper / Tipper'],years:3}]});
 render(<TalentPool grant={'a'.repeat(43)}/>);
 await screen.findByText('Sasti Walkin');
 const pick=screen.getByLabelText('Site') as HTMLSelectElement;
 expect([...pick.options].map(o=>o.textContent)).toEqual(['All sites','Majri OB (4)','Sasti OB (1)']);
 fireEvent.change(pick,{target:{value:'Sasti OB'}});
 const table=screen.getByRole('table');
 expect(within(table).getByText('Sasti Walkin')).toBeInTheDocument();
 expect(within(table).queryByText('Ravi Kumar')).toBeNull();
 fireEvent.change(pick,{target:{value:''}});
 expect(within(screen.getByRole('table')).getByText('Ravi Kumar')).toBeInTheDocument();
});

it('ranks only the candidates of one site with the Fit Analyzer\'s site list',async()=>{
 server({people:[...people,{...base,key:'pool:9',id:'40000000-0000-4000-8000-000000000009',name:'Sasti Walkin',ref:'Walk-in',site:'Sasti OB',near:['Sasti OB'],jobs:['Dumper / Tipper'],years:3}]});
 render(<TalentPool grant={'a'.repeat(43)}/>);
 await screen.findByText('Sasti Walkin');
 fireEvent.click(screen.getByRole('tab',{name:'Fit Analyzer'}));
 expect(document.querySelectorAll('.tp-fit')).toHaveLength(5);
 const pick=screen.getByLabelText('Candidates from site') as HTMLSelectElement;
 expect([...pick.options].map(o=>o.textContent)).toEqual(['All sites','Majri OB (4)','Sasti OB (1)']);
 fireEvent.change(pick,{target:{value:'Sasti OB'}});
 const rows=document.querySelectorAll('.tp-fit');
 expect(rows).toHaveLength(1);
 expect(rows[0]).toHaveTextContent('Sasti Walkin');
 expect(screen.getByText(/candidates from Sasti OB/)).toBeInTheDocument();
});

it('shows the openings of one site with the Openings site list',async()=>{
 const majri=answer().openings[0];
 server({openings:[majri,{...majri,id:'50000000-0000-4000-8000-000000000002',code:'OP/26-27/0002',site:'Sasti OB',job:'Excavator',posts:1}]});
 render(<TalentPool grant={'a'.repeat(43)}/>);
 await screen.findByText('Ravi Kumar');
 fireEvent.click(screen.getByRole('tab',{name:/Openings/}));
 expect(screen.getByText('2 × Dumper / Tipper')).toBeInTheDocument();
 const pick=screen.getByLabelText('Openings site') as HTMLSelectElement;
 expect([...pick.options].map(o=>o.textContent)).toEqual(['All sites','Majri OB (1)','Sasti OB (1)']);
 fireEvent.change(pick,{target:{value:'Sasti OB'}});
 expect(screen.getByText('1 × Excavator')).toBeInTheDocument();
 expect(screen.queryByText('2 × Dumper / Tipper')).toBeNull();
 expect(screen.getByText('1 of 2 openings')).toBeInTheDocument();
});

it('shows how the weights place one site\'s candidates on Fit rules',async()=>{
 server({people:[...people,{...base,key:'pool:9',id:'40000000-0000-4000-8000-000000000009',name:'Sasti Walkin',ref:'Walk-in',site:'Sasti OB',near:['Sasti OB'],jobs:['Dumper / Tipper'],years:3}]});
 render(<TalentPool grant={'a'.repeat(43)}/>);
 await screen.findByText('Sasti Walkin');
 fireEvent.click(screen.getByRole('tab',{name:'Fit rules'}));
 const pick=screen.getByLabelText('Fit rules site') as HTMLSelectElement;
 expect([...pick.options].map(o=>o.textContent)).toEqual(['All sites','Majri OB (4)','Sasti OB (1)']);
 expect(within(screen.getByRole('list',{name:'Top of the site'})).getByText(/Ravi Kumar/)).toBeInTheDocument();
 fireEvent.change(pick,{target:{value:'Sasti OB'}});
 const top=screen.getByRole('list',{name:'Top of the site'});
 expect(within(top).getByText(/Sasti Walkin/)).toBeInTheDocument();
 expect(within(top).queryByText(/Ravi Kumar/)).toBeNull();
});
