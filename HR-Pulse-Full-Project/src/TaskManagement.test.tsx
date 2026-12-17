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
