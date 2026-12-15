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
 fireEvent.click(within(panel).getByRole('button',{name:'Add to pool'}));
 await waitFor(()=>expect(posts).toHaveLength(1));
 expect(posts[0]).toMatchObject({action:'add',name:'New Person',aadhaar:'123412341234',jobs:['Excavator'],siteId:MAJRI});
 expect(await screen.findByText('New Person is added to the pool.')).toBeInTheDocument();
 fireEvent.click(screen.getByRole('tab',{name:/Openings/}));
 fireEvent.click(screen.getByRole('button',{name:/New opening/}));
 fireEvent.click(within(screen.getByRole('dialog',{name:'New opening'})).getByRole('button',{name:'Add opening'}));
 await waitFor(()=>expect(posts).toHaveLength(2));
 expect(posts[1]).toMatchObject({action:'opening',siteId:MAJRI,job:'Dumper / Tipper',licence:'HMV',posts:1,minYears:2});
});

it('ranks for a Recruitment requisition and adds a person to it as Applied',async()=>{
 const REQ='60000000-0000-4000-8000-000000000001';
 const withReq=people.map(p=>p.key==='trial:1'?{...p,requisitions:[{openingId:REQ,number:'REQ/26-27/004',state:'Applied'}]}:p);
 const posts=server({people:withReq,canRecruit:true,requisitions:[{id:REQ,number:'REQ/26-27/004',site:'Majri OB',siteId:MAJRI,designation:'Tipper Driver',department:'Driver',posts:5,finals:1,
  experience:'3+ years',needBy:'2027-01-10',scheme:'HPC',job:'Dumper / Tipper',jobGuessed:false,licence:'HMV',minYears:3,salaryType:'HPC'}]});
 render(<TalentPool grant={'a'.repeat(43)}/>);
 await screen.findByText('Ravi Kumar');
 expect(within(screen.getByRole('table')).getByText('REQ/26-27/004 · Applied')).toBeInTheDocument();
 fireEvent.click(screen.getByRole('tab',{name:'Fit Analyzer'}));
 fireEvent.change(screen.getByLabelText('Opening'),{target:{value:'req:'+REQ}});
 expect(screen.getByText(/1 of 5 filled/)).toBeInTheDocument();
 const row=(name:string)=>[...document.querySelectorAll('.tp-fit')].find(r=>r.textContent?.includes(name)) as HTMLElement;
 expect(row('Ravi Kumar')).toHaveTextContent('On REQ/26-27/004');
 expect(within(row('Ravi Kumar')).queryByRole('button',{name:'Add to REQ/26-27/004'})).toBeNull();
 fireEvent.click(within(row('Sunil Yadav')).getByRole('button',{name:'Add to REQ/26-27/004'}));
 await waitFor(()=>expect(posts).toHaveLength(1));
 expect(posts[0]).toEqual({action:'toRequisition',key:'pool:2',openingId:REQ});
 expect(await screen.findByText(/Sunil Yadav is added to REQ\/26-27\/004 as Applied/)).toBeInTheDocument();
});
