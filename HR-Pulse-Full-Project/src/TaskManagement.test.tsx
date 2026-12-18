import {fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import {afterEach,expect,it,vi} from 'vitest';
import TaskManagement,{type Task,type TasksAnswer} from './TaskManagement';

/* Task Management (owner, 15 Dec 2026): the page shows what the server sends and asks it for every change. Made-up people. */
const task=(over:Partial<Task>):Task=>({id:'t1',number:'T-0001',title:'Collect bank details',details:'',category:'Joining & documents',siteId:'s1',site:'Dudhichua OB West',siteCode:'NCL-DUDW',
 assignee:'dudwhr',givenBy:'vinodpinjarkar',due:'2026-12-12',firstDue:'2026-12-12',priority:'High',status:'DOING',waitingOn:'',steps:[{text:'Get the list',done:true},{text:'Enter',done:false}],
 employees:['CMPL6219'],proofNeeded:false,checkNeeded:true,repeat:'',series:null,source:'manual',submittedOn:null,doneOn:null,doneBy:'',
 updates:[{at:'2026-12-14T05:00:00Z',by:'dudwhr',kind:'comment',text:'14 of 23 collected'}],lastUpdateAt:'2026-12-14T05:00:00Z',createdAt:'2026-12-10T05:00:00Z',version:3,files:[],...over});
const answer=(over:Partial<TasksAnswer>={}):TasksAnswer=>({
 me:{actor:'vinodpinjarkar',name:'Vinod Pinjarkar',role:'Regional HR',scope:'several',sites:['NCL-DUDW','NCL-JAYANT'],seenAt:null,canGiveOthers:true},
 team:[{actor:'dudwhr',name:'Priya Sharma',role:'Site HR',scope:'site',sites:['NCL-DUDW'],seenAt:null},{actor:'jayanthr',name:'Rakesh Yadav',role:'Site HR',scope:'site',sites:['NCL-JAYANT'],seenAt:null}],
 tasks:[task({}),task({id:'t2',number:'T-0002',title:'Lock November attendance',assignee:'jayanthr',siteId:'s2',site:'Jayant OB',siteCode:'NCL-JAYANT',status:'REVIEW',due:'2026-12-16',firstDue:'2026-12-16',submittedOn:'2026-12-15',steps:[]}),
  task({id:'t3',number:'T-0003',title:'Exit interviews',assignee:'jayanthr',siteId:'s2',site:'Jayant OB',siteCode:'NCL-JAYANT',status:'DONE',due:'2026-12-10',firstDue:'2026-12-10',doneOn:'2026-12-09',submittedOn:'2026-12-09'})],
 names:{vinodpinjarkar:'Vinod Pinjarkar',dudwhr:'Priya Sharma',jayanthr:'Rakesh Yadav'},sites:[{id:'s1',code:'NCL-DUDW',name:'Dudhichua OB West',keys:['NCL-DUDW']},{id:'s2',code:'NCL-JAYANT',name:'Jayant OB',keys:['NCL-JAYANT']}],today:'2026-12-15',
 categories:['Joining & documents','Attendance','Other'],priorities:['High','Medium','Low'],
 status:{TODO:'Not started',DOING:'In progress',WAITING:'Waiting on someone',REVIEW:'Sent for checking',DONE:'Done',CANCELLED:'Cancelled'},
 repeats:{'':'Only once',MONTH:'Every month',QUARTER:'Every quarter',YEAR:'Every year'},fileMax:3*1024*1024,...over});
function serve(data:TasksAnswer){
 const posts:Record<string,unknown>[]=[];
 vi.stubGlobal('fetch',vi.fn(async(_url:string,init?:RequestInit)=>{if(init?.method==='POST'){const body=JSON.parse(String(init.body));posts.push(body);return Response.json(body.action==='create'?{made:[{id:'t1',number:'T-0009',assignee:'dudwhr'}]}:{ok:true});}return Response.json(data);}));
 return posts;
}
afterEach(()=>vi.unstubAllGlobals());

it('shows each person of the team with their open, late and done tasks',async()=>{
 serve(answer());
 render(<TaskManagement grant={'a'.repeat(43)} notice={()=>{}}/>);
 const priya=await screen.findByRole('button',{name:/Priya Sharma/});
 expect(within(priya).getByText('Needs attention')).toBeInTheDocument();
 expect(within(priya).getByText('3 days late')).toBeInTheDocument();
 const rakesh=screen.getByRole('button',{name:/Rakesh Yadav/});
 expect(within(rakesh).getByText('100%')).toBeInTheDocument();
 // Headline figures: 2 open, 1 late, 1 waiting for my check, 1 done this month.
 const late=screen.getByRole('button',{name:/^Late/});
 expect(within(late).getByText('1')).toBeInTheDocument();
 expect(within(screen.getByRole('button',{name:/Waiting for your check/})).getByText('1')).toBeInTheDocument();
 // The person's panel lists their tasks; a task opens from it.
 fireEvent.click(priya);
 expect(await screen.findByRole('heading',{name:'Priya Sharma'})).toBeInTheDocument();
 fireEvent.click(within(screen.getByRole('dialog',{name:'Details'})).getByRole('button',{name:/Collect bank details/}));
 expect(await screen.findByRole('heading',{name:'Collect bank details'})).toBeInTheDocument();
 expect(screen.getByText('14 of 23 collected')).toBeInTheDocument();
});

it('lets the giver check and close, and send back only with a reason',async()=>{
 const posts=serve(answer());
 render(<TaskManagement grant={'a'.repeat(43)} notice={()=>{}}/>);
 fireEvent.click(await screen.findByRole('tab',{name:/All tasks/}));
 fireEvent.click(screen.getByText('Lock November attendance'));
 fireEvent.click(await screen.findByRole('button',{name:'Send back'}));
 const save=screen.getByRole('button',{name:'Save'});
 expect(save).toBeDisabled();
 fireEvent.change(screen.getByLabelText('What is still missing?'),{target:{value:'PM signature missing'}});
 fireEvent.click(save);
 await waitFor(()=>expect(posts).toContainEqual({action:'sendBack',id:'t2',version:3,reason:'PM signature missing'}));
 expect(screen.queryByRole('button',{name:'Start work'})).not.toBeInTheDocument();
});

it('gives a task for one location, only to the people who work there',async()=>{
 const posts=serve(answer());
 render(<TaskManagement grant={'a'.repeat(43)} notice={()=>{}}/>);
 fireEvent.click(await screen.findByRole('button',{name:/Assign task/}));
 const dialog=await screen.findByRole('dialog',{name:'Assign a task'});
 expect(within(dialog).getByText(/Choose the location first/)).toBeInTheDocument();
 expect(within(dialog).queryByText('Priya Sharma')).not.toBeInTheDocument();
 fireEvent.change(within(dialog).getByLabelText('Location'),{target:{value:'s1'}});
 expect(within(dialog).getByText('Priya Sharma')).toBeInTheDocument();
 expect(within(dialog).queryByText('Rakesh Yadav')).not.toBeInTheDocument();
 fireEvent.change(within(dialog).getByPlaceholderText(/PF nomination/),{target:{value:'Collect PF nomination forms'}});
 fireEvent.click(within(dialog).getByText('Priya Sharma'));
 fireEvent.change(dialog.querySelector('input[type=date]')!,{target:{value:'2026-12-20'}});
 fireEvent.change(within(dialog).getByPlaceholderText(/Get list from/),{target:{value:'Get list\n\nCollect forms'}});
 // Another location drops the people who do not work there.
 fireEvent.change(within(dialog).getByLabelText('Location'),{target:{value:'s2'}});
 expect(within(dialog).getByText('Rakesh Yadav')).toBeInTheDocument();
 expect(within(dialog).queryByText('Priya Sharma')).not.toBeInTheDocument();
 fireEvent.click(within(dialog).getByRole('button',{name:'Assign'}));
 expect(await within(dialog).findByText('Pick at least one person.')).toBeInTheDocument();
 fireEvent.change(within(dialog).getByLabelText('Location'),{target:{value:'s1'}});
 fireEvent.click(within(dialog).getByText('Priya Sharma'));
 fireEvent.click(within(dialog).getByRole('button',{name:'Assign'}));
 await waitFor(()=>expect(posts[0]).toMatchObject({action:'create',title:'Collect PF nomination forms',assignees:['dudwhr'],due:'2026-12-20',steps:['Get list','Collect forms'],siteId:'s1'}));
});

it('the Location row shows one location: its people, its tasks and its figures',async()=>{
 serve(answer());
 render(<TaskManagement grant={'a'.repeat(43)} notice={()=>{}}/>);
 await screen.findByRole('button',{name:/Priya Sharma/});
 const row=screen.getByRole('group',{name:'Location'});
 fireEvent.click(within(row).getByRole('button',{name:/Jayant OB/}));
 expect(screen.queryByRole('button',{name:/Priya Sharma/})).not.toBeInTheDocument();
 expect(screen.getByRole('button',{name:/Rakesh Yadav/})).toBeInTheDocument();
 expect(within(screen.getByRole('button',{name:/^Late/})).getByText('0')).toBeInTheDocument();
 // Assign task starts at the location shown.
 fireEvent.click(screen.getByRole('button',{name:/Assign task at Jayant OB/}));
 const dialog=await screen.findByRole('dialog',{name:'Assign a task'});
 expect((within(dialog).getByLabelText('Location') as HTMLSelectElement).value).toBe('s2');
 fireEvent.click(within(dialog).getByRole('button',{name:'Cancel'}));
 fireEvent.click(within(row).getByRole('button',{name:/Dudhichua OB West/}));
 expect(screen.getByRole('button',{name:/Priya Sharma/})).toBeInTheDocument();
 fireEvent.click(within(row).getByRole('button',{name:/All locations/}));
 expect(screen.getByRole('button',{name:/Rakesh Yadav/})).toBeInTheDocument();
});

it('a one-site login sees its own status and gives tasks to itself',async()=>{
 serve(answer({me:{actor:'dudwhr',name:'Priya Sharma',role:'Site HR',scope:'site',sites:['NCL-DUDW'],seenAt:null,canGiveOthers:false},team:[]}));
 render(<TaskManagement grant={'a'.repeat(43)} notice={()=>{}}/>);
 expect(await screen.findByRole('tab',{name:/My status/})).toBeInTheDocument();
 fireEvent.click(screen.getByRole('button',{name:/Priya Sharma/}));
 await screen.findByRole('heading',{name:'Priya Sharma'});
 fireEvent.click(within(screen.getByRole('dialog',{name:'Details'})).getByRole('button',{name:/Collect bank details/}));
 expect(await screen.findByRole('button',{name:'Send for checking'})).toBeInTheDocument();
 expect(screen.queryByRole('button',{name:'Check and close'})).not.toBeInTheDocument();
});

/* HOD teams (owner, 17 Dec 2026): the team comes from Pulse C-Directory's Reports to. Made-up people. */
const hodAnswer=(over:Partial<TasksAnswer>={}):TasksAnswer=>answer({
 me:{actor:'rajeshv',name:'Rajesh Verma',role:'HR',scope:'site',sites:['CMLL-CO'],seenAt:null,canGiveOthers:true,keys:['rajeshv','emp:101'],dirKey:'emp:101',hr:false,hod:true,
  line:{designation:'GENERAL MANAGER',department:'MAINTENANCE',category:'A1',site:'Corporate Office, Nagpur',managerNames:['MOHIT CHADDA']}},
 team:[
  {actor:'sunil',name:'Sunil Nair',role:'HR',scope:'site',sites:['CMLL-CO'],seenAt:null,keys:['sunil','emp:102'],dirKey:'emp:102',fromDir:true,login:true,depth:1,designation:'DY. GENERAL MANAGER',department:'MAINTENANCE',place:'Corporate Office, Nagpur',managers:['emp:101'],managerNames:['RAJESH VERMA']},
  {actor:'emp:103',name:'PRAKASH YADAV',role:'SR. ENGINEER',scope:'site',sites:['NCL-DUDW'],seenAt:null,keys:['emp:103'],dirKey:'emp:103',fromDir:true,login:false,depth:2,designation:'SR. ENGINEER HEMM',department:'MAINTENANCE',place:'Dudhichua OB West',managers:['emp:102'],managerNames:['SUNIL NAIR']},
  {actor:'imrank',name:'Imran Khan',role:'HR',scope:'site',sites:['NCL-JAYANT'],seenAt:null,keys:['imrank','emp:104'],dirKey:'emp:104',fromDir:true,login:true,depth:2,designation:'MECHANIC SUPERVISOR',department:'MAINTENANCE',place:'Jayant OB',managers:['emp:102'],managerNames:['SUNIL NAIR']}],
 tasks:[task({id:'h1',number:'T-0101',title:'Check brake liners',assignee:'emp:103',givenBy:'rajeshv',status:'TODO',steps:[],due:'2026-12-20',firstDue:'2026-12-20'}),
  task({id:'h2',number:'T-0102',title:'Fire extinguisher refill',assignee:'imrank',givenBy:'sunil',siteId:'s2',site:'Jayant OB',status:'DOING',steps:[]})],
 names:{rajeshv:'Rajesh Verma',sunil:'Sunil Nair','emp:103':'PRAKASH YADAV',imrank:'Imran Khan'},
 directory:{ok:true,error:'',count:20,canCheck:false,unmatched:[],unlinked:[]},...over});

it('an HOD opens on My team: the whole chain from C-Directory, and Direct reports only',async()=>{
 serve(hodAnswer());
 render(<TaskManagement grant={'a'.repeat(43)} notice={()=>{}}/>);
 expect(await screen.findByRole('tab',{name:/My team/,selected:true})).toBeInTheDocument();
 expect(screen.getByText(/HOD of 3 in C-Directory · reports to MOHIT CHADDA/)).toBeInTheDocument();
 const tree=()=>document.querySelector('.tm-tree') as HTMLElement;
 expect(within(tree()).getByRole('button',{name:/^Sunil Nair/})).toBeInTheDocument();
 expect(within(tree()).getByRole('button',{name:/^PRAKASH YADAV/})).toBeInTheDocument();
 expect(within(tree()).getByText('No login')).toBeInTheDocument();
 expect(screen.queryByRole('tab',{name:/C-Dir check/})).not.toBeInTheDocument();
 fireEvent.click(screen.getByRole('button',{name:'Direct reports'}));
 expect(within(tree()).queryByRole('button',{name:/^PRAKASH YADAV/})).not.toBeInTheDocument();
 expect(within(tree()).getByRole('button',{name:/^Sunil Nair/})).toBeInTheDocument();
});

it('Give to lists the team at the location first, the rest on asking, grouped by Reports to',async()=>{
 const posts=serve(hodAnswer());
 render(<TaskManagement grant={'a'.repeat(43)} notice={()=>{}}/>);
 await screen.findByRole('tab',{name:/My team/});
 fireEvent.click(screen.getByRole('button',{name:/Assign task/}));
 const dialog=await screen.findByRole('dialog',{name:'Assign a task'});
 fireEvent.change(within(dialog).getByLabelText('Location'),{target:{value:'s1'}});
 expect(within(dialog).getByText('Reports to SUNIL NAIR')).toBeInTheDocument();
 expect(within(dialog).getByText('PRAKASH YADAV')).toBeInTheDocument();
 expect(within(dialog).queryByText('Imran Khan')).not.toBeInTheDocument();
 fireEvent.click(within(dialog).getByRole('button',{name:/Also show the 2 of your team based at other locations/}));
 expect(within(dialog).getByText('Imran Khan')).toBeInTheDocument();
 expect(within(dialog).getByText('Reports to you')).toBeInTheDocument();
 fireEvent.click(within(dialog).getByText('PRAKASH YADAV'));
 fireEvent.click(within(dialog).getByText('Imran Khan'));
 fireEvent.change(within(dialog).getByPlaceholderText(/PF nomination/),{target:{value:'Check brake liners of every dumper'}});
 fireEvent.change(dialog.querySelector('input[type=date]')!,{target:{value:'2026-12-20'}});
 fireEvent.click(within(dialog).getByRole('button',{name:'Assign'}));
 await waitFor(()=>expect(posts[0]).toMatchObject({action:'create',assignees:['emp:103','imrank'],siteId:'s1'}));
});

it('the giver does the steps for a person without a login, never for one with a login',async()=>{
 serve(hodAnswer());
 render(<TaskManagement grant={'a'.repeat(43)} notice={()=>{}}/>);
 await screen.findByRole('tab',{name:/My team/});
 fireEvent.click(screen.getByRole('tab',{name:/All tasks/}));
 fireEvent.click(screen.getByText('Check brake liners'));
 expect(await screen.findByText(/has no HR Pulse login: you do the steps/)).toBeInTheDocument();
 expect(screen.getByRole('button',{name:'Start work'})).toBeInTheDocument();
 expect(screen.getByRole('button',{name:'Finish and close'})).toBeInTheDocument();
 fireEvent.click(screen.getByRole('button',{name:'Close'}));
 fireEvent.click(screen.getByText('Fire extinguisher refill'));
 await screen.findByRole('heading',{name:'Fire extinguisher refill'});
 expect(screen.queryByRole('button',{name:'Start work'})).not.toBeInTheDocument();
});

it('C-Dir check lists the Reports to that matches nobody, for HR logins',async()=>{
 serve(hodAnswer({me:{...hodAnswer().me,hr:true},directory:{ok:true,error:'',count:20,canCheck:true,
  unmatched:[{key:'emp:106',name:'ARJUN MEHTA',employeeId:'CMPL106',designation:'SHIFT IN-CHARGE',department:'PRODUCTION',site:'Majri OB',reportsTo:'R. KUMAR',reason:'Nobody is named R KUMAR'}],
  unlinked:[{actor:'dudwhr',name:'Priya Sharma',role:'Site HR'}]}}));
 render(<TaskManagement grant={'a'.repeat(43)} notice={()=>{}}/>);
 fireEvent.click(await screen.findByRole('tab',{name:/C-Dir check/}));
 expect(screen.getByText('ARJUN MEHTA')).toBeInTheDocument();
 expect(screen.getByText('R. KUMAR')).toBeInTheDocument();
 expect(screen.getByText('Nobody is named R KUMAR')).toBeInTheDocument();
 expect(screen.getByText(/Priya Sharma · Site HR/)).toBeInTheDocument();
});

it('says when C-Directory could not be read',async()=>{
 serve(answer({directory:{ok:false,error:'C-Directory could not be read from Pulse (down). Teams from Reports to are not shown.',count:0,canCheck:true,unmatched:[],unlinked:[]}}));
 render(<TaskManagement grant={'a'.repeat(43)} notice={()=>{}}/>);
 expect(await screen.findByText(/Teams from Reports to are not shown/)).toBeInTheDocument();
 expect(screen.queryByRole('tab',{name:/My team/})).not.toBeInTheDocument();
});

/* Location-wise people (owner, 18 Dec 2026, docs/Task-Management-Final-Preview.html): a one-location login sees every
   person of its location in Employee Master by department, and gives tasks to any of them. */
const majriHr=()=>answer({
 me:{actor:'majrihr',name:'Pooja Thakur',role:'Site HR',scope:'site',sites:['WCL-MAJRI'],seenAt:null,canGiveOthers:true,lead:true,hr:true},
 team:[],tasks:[task({id:'m1',number:'T-0011',title:'Licence copy',assignee:'emp:7001',givenBy:'majrihr',siteId:'sm',site:'Majri OB',siteCode:'WCL-MAJRI',due:'2026-12-14',firstDue:'2026-12-14'})],
 names:{majrihr:'Pooja Thakur'},sites:[{id:'sm',code:'WCL-MAJRI',name:'Majri OB',keys:['WCL-MAJRI']}]});
const majriPeople=[
 {actor:'emp:7001',keys:['emp:7001'],name:'Ramesh Yadav',role:'VLB Driver',scope:'site',sites:['WCL-MAJRI'],seenAt:null,employeeId:'CMLL7001',designation:'VLB Driver',department:'Driver',reportsTo:'Shift In-charge',login:false,atSite:true},
 {actor:'emp:7002',keys:['emp:7002'],name:'Suresh Sahu',role:'LMV Driver',scope:'site',sites:['WCL-MAJRI'],seenAt:null,employeeId:'CMLL7002',designation:'LMV Driver',department:'Driver',reportsTo:'',login:false,atSite:true},
 {actor:'imrank',keys:['imrank','emp:104'],name:'Imran Khan',role:'Mechanic',scope:'site',sites:['WCL-MAJRI'],seenAt:null,employeeId:'CMPL104',designation:'Mechanic',department:'Maintenance',reportsTo:'Sunil Nair',login:true,atSite:true}];
function serveLocation(data:TasksAnswer){
 const posts:Record<string,unknown>[]=[],asked:string[]=[];
 vi.stubGlobal('fetch',vi.fn(async(url:string,init?:RequestInit)=>{
  if(init?.method==='POST'){const body=JSON.parse(String(init.body));posts.push(body);return Response.json({made:[{id:'m1',number:'T-0012',assignee:'emp:7002'}]});}
  if(String(url).includes('tasks?people=')){asked.push(String(url));return Response.json({site:data.sites[0],people:majriPeople,error:''});}
  return Response.json(data);}));
 return {posts,asked};
}

it('a one-location login opens on People at the location: everyone of Employee Master there, by department',async()=>{
 const {asked}=serveLocation(majriHr());
 render(<TaskManagement grant={'a'.repeat(43)} notice={()=>{}}/>);
 expect(await screen.findByRole('heading',{name:'People at Majri OB'})).toBeInTheDocument();
 expect(asked[0]).toMatch(/tasks\?people=sm$/);
 const driver=screen.getByRole('button',{name:/Driver.*2 people/});
 expect(within(driver).getByText('1 open tasks')).toBeInTheDocument();
 expect(within(driver).getByText('1 late')).toBeInTheDocument();
 expect(screen.queryByText('Ramesh Yadav')).not.toBeInTheDocument();
 fireEvent.click(driver);
 expect(screen.getByText('Ramesh Yadav')).toBeInTheDocument();
 expect(screen.getByText(/VLB Driver · Reports to Shift In-charge/)).toBeInTheDocument();
 // Search opens every department.
 fireEvent.change(screen.getByRole('searchbox',{name:'Find a person at the location'}),{target:{value:'CMPL104'}});
 expect(screen.getByText('Imran Khan')).toBeInTheDocument();expect(screen.queryByText('Ramesh Yadav')).not.toBeInTheDocument();
});

it('Give to lists the location from Employee Master, by department, with Tick all',async()=>{
 const {posts}=serveLocation(majriHr());
 render(<TaskManagement grant={'a'.repeat(43)} notice={()=>{}}/>);
 await screen.findByRole('heading',{name:'People at Majri OB'});
 fireEvent.click(screen.getByRole('button',{name:/Assign task/}));
 const form=screen.getByRole('dialog',{name:'Assign a task'});
 expect(within(form).getByText(/everyone of Majri OB in Employee Master/)).toBeInTheDocument();
 fireEvent.click(within(form).getByRole('button',{name:'Tick all 2'}));
 expect(within(form).getByText('2 ticked')).toBeInTheDocument();
 fireEvent.change(within(form).getByPlaceholderText(/Collect PF nomination/),{target:{value:'Licence copy of every driver'}});
 fireEvent.change(within(form).getByLabelText('Finish by'),{target:{value:'2026-12-20'}});
 fireEvent.click(within(form).getByRole('button',{name:'Assign'}));
 await waitFor(()=>expect(posts[0]).toMatchObject({action:'create',siteId:'sm',assignees:['emp:7001','emp:7002']}));
});
