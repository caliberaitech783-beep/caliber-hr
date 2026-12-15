import {fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import {afterEach,expect,it,vi} from 'vitest';
import AuditTrail,{changeSummary,printRow,type AuditLine} from './AuditTrail';

/* Reports › Audit Trail (owner, 15 Dec 2026): the page shows what the server sends; nothing on it changes a line. Made-up people. */
const client={rid:'r1',actor:'majrihr',name:'Priya Sharma',role:'Site HR',sites:'WCL-MAJRI',ip:'49.36.10.2',browser:'Chrome 131',os:'Windows 10 / 11',device:'Desktop',via:'HR Pulse web page',path:'/api/leave-cancel',ua:'Mozilla/5.0 Chrome/131'};
const line=(over:Partial<AuditLine>):AuditLine=>({id:'41',at:'2026-12-15T15:10:00Z',when:'15-12-2026, 20:40:00',actor:'majrihr',action:'CANCEL_APPROVED',cls:'Cancel',kind:'leaveRequests',module:'Leave Request',
  recordId:'11111111-1111-4111-8111-111111111111',detail:{reason:'Wrong dates'},client,sealed:true,sealNo:7,flags:['After hours','Approved data'],changeCount:1,
  changes:[{id:'9',table:'hr_records',module:'Leave Request',rowKey:'11111111-1111-4111-8111-111111111111',op:'UPDATE',at:'2026-12-15T15:10:00Z',before:null,
    changes:[{field:'status',path:'status',before:'APPROVED',after:'CANCELLED'}]}],...over});
const lines=[line({}),line({id:'40',action:'DELETE',cls:'Delete',flags:[],sealed:false,sealNo:null,client:null,detail:{count:3},changes:[],changeCount:0})];
const list={lines,total:2,offset:0,pageSize:100,tabs:{Delete:1,Edit:0,Cancel:1,Approve:0,Other:0},today:{all:2,Delete:1,Edit:0,Cancel:1,Approve:0,Other:0,flagged:1},
  from:'2026-12-09',to:'2026-12-15',users:[{actor:'majrihr',name:'Priya Sharma',count:2}],modules:[{kind:'leaveRequests',name:'Leave Request',count:2}]};
const settings={rules:{mass:true,approved:true,bank:true,hours:false,device:false,daily:true},updatedBy:'',updatedAt:'',sealed:7,unsealed:1,lastCheck:null,directors:['mohitchadda','manishchadda','rahulchadda']};
function serve(){
  const asked:string[]=[],posts:Record<string,unknown>[]=[];
  vi.stubGlobal('fetch',vi.fn(async(url:string,init?:RequestInit)=>{
    asked.push(String(url));
    if(init?.method==='POST'){const body=JSON.parse(String(init.body));posts.push(body);return Response.json(body.action==='settings'?{...settings,rules:body.rules}:{ok:true,checked:7});}
    const u=new URL(String(url));const view=u.searchParams.get('view');
    if(view==='line')return Response.json({...line({}),sameRequest:[],canShowFull:false,changes:[{...line({}).changes[0],changes:[...line({}).changes[0].changes,{field:'IFSC Code',path:'data.officeData.IFSC Code',before:'SBIN0001234',after:'HDFC0000001'}]}]});
    if(view==='settings')return Response.json(settings);
    if(view==='users')return Response.json({users:[{actor:'majrihr',name:'Priya Sharma',role:'Site HR',sites:'WCL-MAJRI',actions:2,deleted:1,edited:0,cancelled:1,approved:0,last:'15-12-2026, 20:40:00',devices:['49.36.10.2 · Chrome 131 · Windows 10 / 11']}]});
    return Response.json(list);
  }));
  return {asked,posts};
}
afterEach(()=>vi.unstubAllGlobals());

it('lists every line with who, when, what changed and from where',async()=>{
  serve();
  render(<AuditTrail grant={'a'.repeat(43)}/>);
  const row=(await screen.findAllByText('15-12-2026, 20:40:00'))[0].closest('tr')!;
  expect(within(row).getByText('Priya Sharma')).toBeInTheDocument();
  expect(within(row).getByText('status: APPROVED → CANCELLED')).toBeInTheDocument();
  expect(within(row).getByText('Chrome 131 · Windows 10 / 11 · 49.36.10.2')).toBeInTheDocument();
  expect(within(row).getByText('Approved data')).toBeInTheDocument();
  expect(screen.getByText('Not recorded (before 15 Dec 2026)')).toBeInTheDocument();
  expect(screen.getByRole('button',{name:/1\s*Flagged/})).toBeInTheDocument();
});

it('opens a line in a side panel with the changes field by field, and closes on Escape',async()=>{
  const {asked}=serve();
  render(<AuditTrail grant={'a'.repeat(43)}/>);
  fireEvent.click((await screen.findAllByText('status: APPROVED → CANCELLED'))[0]);
  const panel=await screen.findByRole('dialog',{name:'Audit line 41'});
  expect(panel.tagName).toBe('DIV');
  await waitFor(()=>expect(within(panel).getByText('HDFC0000001')).toBeInTheDocument());
  expect(within(panel).getByText('SBIN0001234')).toBeInTheDocument();
  expect(within(panel).getByText(/IP address: 49\.36\.10\.2/)).toBeInTheDocument();
  expect(within(panel).getByText(/Sealed \(no\. 7\)/)).toBeInTheDocument();
  expect(within(panel).queryByText(/Show full Aadhaar/)).toBeNull();
  expect(asked.some(u=>u.includes('view=line&id=41'))).toBe(true);
  fireEvent.keyDown(window,{key:'Escape'});
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('asks the server for one kind of line on its tab, and for flagged lines only',async()=>{
  const {asked}=serve();
  render(<AuditTrail grant={'a'.repeat(43)}/>);
  await screen.findAllByText('15-12-2026, 20:40:00');
  fireEvent.click(screen.getByRole('tab',{name:/Deletions/}));
  await waitFor(()=>expect(asked.some(u=>u.includes('cls=Delete'))).toBe(true));
  fireEvent.click(screen.getByLabelText('Flagged only'));
  await waitFor(()=>expect(asked.some(u=>u.includes('cls=Delete')&&u.includes('flag=1'))).toBe(true));
  fireEvent.click(screen.getByRole('tab',{name:/By user/}));
  expect(await screen.findByText('49.36.10.2 · Chrome 131 · Windows 10 / 11')).toBeInTheDocument();
});

it('saves the alert switches, and checks the seals',async()=>{
  const {posts}=serve();
  render(<AuditTrail grant={'a'.repeat(43)}/>);
  fireEvent.click(screen.getByRole('tab',{name:/Telegram alerts/}));
  const hours=await screen.findByRole('switch',{name:/Change after office hours/});
  expect(hours).not.toBeChecked();
  fireEvent.click(hours);
  await waitFor(()=>expect(posts[0]).toEqual({action:'settings',rules:{...settings.rules,hours:true}}));
  fireEvent.click(screen.getByRole('button',{name:'Check seals'}));
  expect(await screen.findByText(/All 7 sealed lines are as they were written/)).toBeInTheDocument();
});

it('prints and downloads the same words the table shows',()=>{
  expect(changeSummary(line({}))).toBe('status: APPROVED → CANCELLED');
  expect(changeSummary(lines[1])).toBe('3 records');
  expect(printRow(line({}))).toMatchObject({user:'majrihr',name:'Priya Sharma',type:'Cancelled',ip:'49.36.10.2',flags:'After hours, Approved data'});
});
