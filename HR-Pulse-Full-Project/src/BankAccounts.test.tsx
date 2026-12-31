import {afterEach,expect,it,vi} from 'vitest';
import {fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import BankAccounts,{accountLines,salaryLines} from './BankAccounts';

/* Bank accounts of an employee (owner, 30 Dec 2026): several accounts, one Active for salary; a change is kept in the waiting
   list or its OTP is asked at once, from the RHR only (31 Dec 2026); Salary by bank. The server is a stand-in and the people are made up. */
afterEach(()=>vi.unstubAllGlobals());
const grant='a'.repeat(43);
type Account={id:string;bankName:string;accountNo:string;ifsc:string;branch:string;active:boolean;used:{from:string;to:string;known:boolean;reason:string;by:string;at:string}[];file:boolean;fileName:string;origin:string;addedBy:string;at:string;approvedBy:string[]};
const sbi:Account={id:'a1',bankName:'State Bank of India',accountNo:'39996200001',ifsc:'SBIN0003360',branch:'Chainpur',active:true,used:[{from:'',to:'',known:false,reason:'On record before Bank accounts',by:'',at:''}],file:false,fileName:'',origin:'RECORD',addedBy:'On record',at:'',approvedBy:[]};
const bob:Account={id:'a2',bankName:'Bank of Baroda',accountNo:'25480100009876',ifsc:'BARB0SINGRA',branch:'Singrauli',active:false,used:[],file:true,fileName:'bob.png',origin:'ADDED',addedBy:'Majri HR',at:'12-12-2026, 15:20',approvedBy:['Manohar Sheshrao Deoke','Virat Singh']};
const pnb:Account={id:'a3',bankName:'Punjab National Bank',accountNo:'60512340098',ifsc:'PUNB0413000',branch:'Singrauli',active:false,used:[],file:true,fileName:'pnb.png',origin:'ADDED',addedBy:'Majri HR',at:'30-12-2026, 11:42',approvedBy:['Manohar Sheshrao Deoke','Virat Singh']};
const person={id:'p1',code:'CMLL90001',name:'RAMESH YADAV',site:'Majri OB',gone:false};
const batch={id:'b1',sentTo:['Virat Singh'],count:1,expires:'2026-12-31T07:00:00Z',at:'31-12-2026, 11:30',triesLeft:5,requestedBy:'Majri HR',mine:true};
type Change={id:string;kind:string;state:string;note:string;salary:boolean;reason:string;bankName:string;accountNo:string;ifsc:string;branch:string;file:boolean;by:string;at:string;batch:typeof batch|null};
const changeOf=(more:Partial<Change>):Change=>({id:'r1',kind:'ADD',state:'RHR',note:'',salary:true,reason:'',bankName:'',accountNo:'',ifsc:'',branch:'',file:true,by:'Majri HR',at:'31-12-2026, 11:28',batch:null,...more});

function server({payroll=true,salaryRead=true,start=null as Change|null,busyOtp=false}={}){
  const calls:{url:string;method:string;body?:Record<string,unknown>}[]=[];
  let accounts:Account[]=[sbi,bob],pending=start,target='';
  const view=()=>({person,minutes:60,rhr:['Virat Singh'],payroll,accounts,pending});
  const send=()=>{pending={...pending!,state:'SENT',batch};};
  vi.stubGlobal('fetch',vi.fn(async(url:string,init?:RequestInit)=>{
    const body=init?.body?JSON.parse(String(init.body)):undefined,method=init?.method||'GET';calls.push({url,method,body});
    if(method==='GET'&&url.includes('file='))return Response.json({mime:'image/png',name:'bob.png',data:btoa('png')});
    if(method==='GET'&&url.includes('salary=1'))return Response.json({...view(),salary:{read:salaryRead,amounts:payroll,from:'2026-11',
      months:[{month:'2026-11',label:'Nov 2026',account:'a1',net:payroll?44180:null,status:'Approved',by:'list'}],next:{month:'2026-12',label:'Dec 2026',account:accounts.find(one=>one.active)?.id}}});
    if(method==='GET')return Response.json(view());
    if(body?.action==='add'||body?.action==='activate'){
      if(body.accountNo==='30111222333')return Response.json({error:'Account no. 30111222333 is already the bank account of CMLL90002 MAHESH SAHU (Majri OB). One account cannot be on two employees.'},{status:409});
      const from=body.action==='activate'?accounts.find(one=>one.id===body.account)!:body;target=String(body.account||'');
      pending=changeOf({kind:body.action==='add'?'ADD':'ACTIVATE',salary:body.action==='activate'||body.use==='salary',reason:String(body.reason||''),bankName:String(from.bankName),accountNo:String(from.accountNo),ifsc:String(from.ifsc),branch:String(from.branch)});
      if(body.send&&!busyOtp)send();
      return Response.json({kept:true,sent:Boolean(body.send)&&!busyOtp,...(body.send&&busyOtp?{notSent:'You asked for an OTP less than a minute ago.'}:{}),pending});}
    if(body?.action==='send'||body?.action==='resend'){send();return Response.json({batches:[batch]});}
    if(body?.action==='verify'){
      if(body.otp==='000000')return Response.json({error:'Wrong OTP. 4 attempts left.'},{status:400});
      const done=pending!;pending=null;
      if(done.kind==='ADD')accounts=[...accounts,pnb];
      const now=target||'a3';
      if(done.salary)accounts=accounts.map(one=>({...one,active:one.id===now,used:one.id===now?[{from:'Dec 2026',to:'',known:true,reason:done.reason,by:'Majri HR',at:''}]:one.id==='a1'?[{...sbi.used[0],to:'Nov 2026'}]:one.used}));
      return Response.json({saved:[{code:'CMLL90001',name:'RAMESH YADAV',salary:done.salary,from:done.salary?'Dec 2026':''}],refused:[]});}
    if(body?.action==='cancel'){pending={...pending!,state:'RHR',batch:null};return Response.json({cancelled:true});}
    if(body?.action==='drop'){pending=null;return Response.json({removed:true});}
    if(body?.action==='remove'){accounts=accounts.filter(one=>one.id!==body.account);return Response.json({removed:true});}
    return Response.json({});
  }));
  return calls;
}
const open=(onClose=vi.fn())=>{render(<BankAccounts grant={grant} person="p1" onClose={onClose}/>);return onClose;};
const rowOf=(name:string)=>screen.getByRole('cell',{name}).closest('tr')!;
const otp=(value:string)=>{fireEvent.change(screen.getByLabelText('OTP'),{target:{value}});fireEvent.click(screen.getByRole('button',{name:/^Verify and save/}));};
const fill=(more={})=>{for(const [label,value] of Object.entries({'Bank name':'Punjab National Bank','Account no.':'6051 2340 098','IFSC code':'punb0413000',Branch:'Singrauli',...more}))fireEvent.change(screen.getByLabelText(label),{target:{value}});
  fireEvent.change(screen.getByLabelText('Passbook or cancelled cheque'),{target:{files:[new File(['png'],'pnb.png',{type:'image/png'})]}});};
const enabled=async(name:string)=>{const button=screen.getByRole('button',{name}) as HTMLButtonElement;await waitFor(()=>expect(button.disabled).toBe(false));return button;};

it('lists every account with the one Active; only an account never used for salary can be removed',async()=>{
  server();open();
  await screen.findByRole('cell',{name:'State Bank of India'});
  expect(screen.getByRole('dialog',{name:'Bank accounts'})).toBeTruthy();
  expect(screen.getByText('RAMESH YADAV · CMLL90001 · Majri OB')).toBeTruthy();
  const active=within(rowOf('State Bank of India'));
  expect(active.getByText('Active')).toBeTruthy();expect(active.getByText('Salary goes here')).toBeTruthy();expect(active.getByText('Not known to now')).toBeTruthy();
  expect(active.queryByRole('button',{name:/Make/})).toBeNull();expect(active.queryByRole('button',{name:/Remove/})).toBeNull();
  const idle=within(rowOf('Bank of Baroda'));
  expect(idle.getByText('Inactive')).toBeTruthy();expect(idle.getByText('Never used for salary')).toBeTruthy();
  expect(idle.getByRole('button',{name:'Make Bank of Baroda 25480100009876 Active'})).toBeTruthy();
  // Remove asks a reason, then the account leaves the list.
  fireEvent.click(idle.getByRole('button',{name:'Remove Bank of Baroda 25480100009876'}));
  const remove=screen.getByRole('button',{name:'Remove account'}) as HTMLButtonElement;
  expect(remove.disabled).toBe(true);
  fireEvent.change(screen.getByLabelText('Reason'),{target:{value:'Entered by mistake'}});
  fireEvent.click(remove);
  await screen.findByText('The account is removed from the list.');
  await waitFor(()=>expect(screen.queryByRole('cell',{name:'Bank of Baroda'})).toBeNull());
});

it('Add bank account for salary: every box, the passbook and a reason; kept in the waiting list with no OTP and nothing changed',async()=>{
  const calls=server(),onClose=open();
  fireEvent.click(await screen.findByRole('button',{name:'Add bank account'}));
  const keep=screen.getByRole('button',{name:'Keep in waiting list'}) as HTMLButtonElement;
  expect(keep.disabled).toBe(true);expect(screen.getByText('Enter the bank name.')).toBeTruthy();
  expect((screen.getByRole('radio',{name:/Use this account for salary/}) as HTMLInputElement).checked).toBe(true);
  // A file that is not a picture or PDF is refused on the screen.
  fireEvent.change(screen.getByLabelText('Passbook or cancelled cheque'),{target:{files:[new File(['x'],'notes.txt',{type:'text/plain'})]}});
  await screen.findByText('The passbook must be a PNG, JPEG or PDF.');
  fill();await screen.findByText('pnb.png');
  expect(await screen.findByText('Choose the reason.')).toBeTruthy();expect(keep.disabled).toBe(true);
  fireEvent.change(screen.getByLabelText('Reason'),{target:{value:'Other account closed'}});
  fireEvent.click(await enabled('Keep in waiting list'));
  await screen.findByText(/Kept in the bank waiting list. Nothing is changed yet/);
  const sent=calls.find(call=>call.body?.action==='add')!.body!;
  expect([sent.person,sent.bankName,sent.accountNo,sent.ifsc,sent.branch,sent.use,sent.reason,sent.send]).toEqual(['p1','Punjab National Bank','60512340098','PUNB0413000','Singrauli','salary','Other account closed',undefined]);
  expect(String((sent.file as {data:string}).data)).toMatch(/^data:image\/png;base64,/);
  await screen.findByRole('group',{name:"Change waiting for the RHR's OTP"});
  expect(screen.queryByLabelText('OTP')).toBeNull();expect(screen.queryByText(/Site HR/)).toBeNull();
  expect(within(rowOf('State Bank of India')).getByText('Active')).toBeTruthy();
  fireEvent.click(screen.getByRole('button',{name:'Remove from waiting list'}));
  await screen.findByText('Taken out of the waiting list. Nothing was changed.');
  fireEvent.click(screen.getByRole('button',{name:'Close bank accounts'}));
  expect(onClose).toHaveBeenCalledWith(false);
});

it('Send OTP to RHR for this one: one OTP, added and Active together; a wrong OTP empties the box',async()=>{
  server();const onClose=open();
  fireEvent.click(await screen.findByRole('button',{name:'Add bank account'}));
  fill();fireEvent.change(screen.getByLabelText('Reason'),{target:{value:'Other account closed'}});
  fireEvent.click(await enabled('Send OTP to RHR for this one'));
  await screen.findByText(/its OTP is sent to Virat Singh on Telegram/);
  await screen.findByRole('group',{name:'OTP of Virat Singh'});
  // While its OTP is out nothing else can be asked for.
  expect(screen.queryByRole('button',{name:'Add bank account'})).toBeNull();
  expect((screen.getByRole('button',{name:'Make Bank of Baroda 25480100009876 Active'}) as HTMLButtonElement).disabled).toBe(true);
  otp('000000');
  await screen.findByText('Wrong OTP. 4 attempts left.');
  await waitFor(()=>expect((screen.getByLabelText('OTP') as HTMLInputElement).value).toBe(''));
  otp('123456');
  await screen.findByText(/Saved in Employee Master. This account is Active from the Dec 2026 salary; the earlier one is kept as Inactive/);
  await screen.findByRole('cell',{name:'Punjab National Bank'});
  expect(within(rowOf('Punjab National Bank')).getByText('Active')).toBeTruthy();expect(within(rowOf('State Bank of India')).getByText('Inactive')).toBeTruthy();
  fireEvent.keyDown(document,{key:'Escape'});
  expect(onClose).toHaveBeenCalledWith(true);
});

it('Only keep it on record needs no reason; a duplicate is refused in the server\'s words; an OTP refused for the minute never loses the change',async()=>{
  const calls=server({busyOtp:true});open();
  fireEvent.click(await screen.findByRole('button',{name:'Add bank account'}));
  fireEvent.click(screen.getByRole('radio',{name:/Only keep it on record/}));
  expect(screen.queryByLabelText('Reason')).toBeNull();
  fill({'Account no.':'30111222333'});
  fireEvent.click(await enabled('Send OTP to RHR for this one'));
  await screen.findByText(/already the bank account of CMLL90002 MAHESH SAHU/);
  fireEvent.change(screen.getByLabelText('Account no.'),{target:{value:'60512340098'}});
  fireEvent.click(await enabled('Send OTP to RHR for this one'));
  await screen.findByText(/Kept in the bank waiting list.*The OTP was not sent: You asked for an OTP less than a minute ago/);
  expect(calls.filter(call=>call.body?.action==='add').at(-1)!.body!.use).toBe('record');
  await screen.findByText(/Only kept on record, as Inactive/);
});

it('Make Active: a reason, then the RHR\'s one OTP; Cancel keeps the change in the list',async()=>{
  const calls=server();open();
  fireEvent.click(await screen.findByRole('button',{name:'Make Bank of Baroda 25480100009876 Active'}));
  expect(screen.getByText(/becomes Inactive and stays in the list/)).toBeTruthy();
  // "Other" is typed.
  fireEvent.change(screen.getByLabelText('Reason'),{target:{value:'Other (type it)'}});
  fireEvent.change(screen.getByLabelText('Reason, typed'),{target:{value:'Salary account moved by the bank'}});
  fireEvent.click(await enabled('Send OTP to RHR for this one'));
  await screen.findByRole('group',{name:'OTP of Virat Singh'});
  expect(calls.find(call=>call.body?.action==='activate')!.body).toEqual({action:'activate',person:'p1',account:'a2',reason:'Salary account moved by the bank',send:true});
  fireEvent.click(screen.getByRole('button',{name:'Cancel this request'}));
  await screen.findByText(/The change is still in the waiting list/);
  fireEvent.click(await screen.findByRole('button',{name:'Send OTP to RHR for this one'}));
  await screen.findByLabelText('OTP');otp('123456');
  await screen.findByText(/Active from the Dec 2026 salary/);
  await screen.findByText('Dec 2026 to now');
  const old=within(rowOf('State Bank of India'));
  expect(old.getByText('Not known to Nov 2026')).toBeTruthy();
  // It received salary: Make Active is offered again, never Remove.
  expect(old.getByRole('button',{name:/Make State Bank of India/})).toBeTruthy();expect(old.queryByRole('button',{name:/Remove/})).toBeNull();
});

it('a change the RHR sent back says why, and the account is added again in its place',async()=>{
  server({start:changeOf({state:'BACK',note:'Passbook is not readable',bankName:'Punjab National Bank',accountNo:'60512340098'})});open();
  await screen.findByText('Sent back by the RHR');
  expect(screen.getByText('Passbook is not readable')).toBeTruthy();
  expect(screen.queryByRole('button',{name:'Send OTP to RHR for this one'})).toBeNull();
  expect(screen.getByRole('button',{name:'Add bank account'})).toBeTruthy();
});

it('Salary by bank: each month under the account it was credited to, with the total; amounts only with Payroll Management',async()=>{
  server();open();
  await screen.findByRole('cell',{name:'State Bank of India'});
  fireEvent.click(screen.getByRole('tab',{name:'Salary by bank'}));
  await screen.findByText('Nov 2026');
  expect(screen.getByText(/State Bank of India · 39996200001 · SBIN0003360/)).toBeTruthy();
  expect(screen.getAllByRole('cell',{name:'44,180'})).toHaveLength(2);
  expect(screen.getByText('Total credited to this account (1 month)')).toBeTruthy();
  expect(screen.getByText(/the Dec 2026 salary will be credited to/)).toBeTruthy();
});

it('Salary by bank without Payroll Management shows the months, never an amount; an unread Pulse-II is said',async()=>{
  server({payroll:false,salaryRead:false});open();
  await screen.findByRole('cell',{name:'State Bank of India'});
  fireEvent.click(screen.getByRole('tab',{name:'Salary by bank'}));
  await screen.findByText('Nov 2026');
  expect(screen.queryByRole('columnheader',{name:'Net pay (₹)'})).toBeNull();
  expect(screen.queryByText(/Total credited/)).toBeNull();
  expect(screen.getByRole('alert').textContent).toMatch(/could not be read from Pulse-II/);
  expect(screen.getByText(/Amounts are shown to a login with Payroll Management/)).toBeTruthy();
});

/* Owner, 30 Dec 2026: "add print/export on the bank accounts window also". The shared toolbar over both tables; the lines
   are made from the answer, so the Actions buttons are not printed and every salary month names its account. */
it('both tables have Actions and Print/Export; Smart Print lists every account, and every salary month with its account',async()=>{
  server();open();
  await screen.findByRole('cell',{name:'State Bank of India'});
  const bar=screen.getByRole('toolbar',{name:'Bank accounts actions'});
  expect(bar).toHaveTextContent(/2\s*records/);
  expect(within(bar).getByRole('button',{name:/Actions/})).toBeTruthy();
  fireEvent.click(within(bar).getByRole('button',{name:/Print\/Export/}));
  expect(screen.getByRole('menuitem',{name:'Download as PDF'})).toBeTruthy();expect(screen.getByRole('menuitem',{name:'Download as Excel'})).toBeTruthy();
  fireEvent.click(screen.getByRole('menuitem',{name:'Smart Print'}));
  const print=await screen.findByRole('dialog',{name:/Smart Print/});
  await waitFor(()=>expect(print).toHaveTextContent(/Bank\s*of\s*Baroda/));
  expect(print).toHaveTextContent(/RAMESH\s*YADAV/);expect(print).toHaveTextContent(/Never\s*used\s*for\s*salary/);
  expect(print).not.toHaveTextContent(/Make\s*Active/);
  // Escape closes Smart Print only: the Bank accounts window under it stays.
  fireEvent.keyDown(print,{key:'Escape'});
  await waitFor(()=>expect(screen.queryByRole('dialog',{name:/Smart Print/})).toBeNull());
  expect(screen.getByRole('dialog',{name:'Bank accounts'})).toBeTruthy();
  fireEvent.click(screen.getByRole('tab',{name:'Salary by bank'}));
  await screen.findByText('Nov 2026');
  expect(screen.getByRole('toolbar',{name:'Salary by bank actions'})).toHaveTextContent(/1\s*records/);
});

it('the printed lines: an account with its periods and approvers; a month with its account; no amount without Payroll Management',()=>{
  const used={...bob,active:true,used:[{from:'Dec 2026',to:'',known:true,reason:'',by:'',at:''}]},old={...sbi,active:false,used:[{...sbi.used[0],to:'Nov 2026'}]};
  expect(accountLines([old,used])).toEqual([
    {bank:'State Bank of India',account:'39996200001',ifsc:'SBIN0003360',branch:'Chainpur',status:'Inactive',used:'Not known to Nov 2026',addedBy:'On record',addedAt:'',approvedBy:'',passbook:'Not uploaded here'},
    {bank:'Bank of Baroda',account:'25480100009876',ifsc:'BARB0SINGRA',branch:'Singrauli',status:'Active',used:'Dec 2026 to now',addedBy:'Majri HR',addedAt:'12-12-2026, 15:20',approvedBy:'Manohar Sheshrao Deoke, Virat Singh',passbook:'bob.png'}]);
  const months=[{month:'2026-12',label:'Dec 2026',account:'a2',net:41000.5,status:'Saved',by:'list'},{month:'2026-11',label:'Nov 2026',account:'a1',net:44180,status:'Approved',by:'list'},{month:'2026-10',label:'Oct 2026',account:null,net:100,status:'Approved',by:'list'}];
  expect(salaryLines(months,[old,used],true)).toEqual([
    {month:'Oct 2026',bank:'Not known',account:'',ifsc:'',accountStatus:'',net:'100',status:'Approved'},
    {month:'Nov 2026',bank:'State Bank of India',account:'39996200001',ifsc:'SBIN0003360',accountStatus:'Inactive',net:'44,180',status:'Approved'},
    {month:'Dec 2026',bank:'Bank of Baroda',account:'25480100009876',ifsc:'BARB0SINGRA',accountStatus:'Active',net:'41,000.50',status:'Saved'}]);
  expect(salaryLines(months,[old,used],false).every(line=>!('net' in line))).toBe(true);
});

// Owner, 30 Dec 2026: the second bank account from both edit screens opens the window on Add bank account.
it('start="add" opens Add bank account at once, but not over a request that waits for its OTP',async()=>{
  server();
  const first=render(<BankAccounts grant={grant} person="p1" start="add" onClose={vi.fn()}/>);
  const group=await screen.findByRole('group',{name:'Add bank account'});
  fireEvent.change(within(group).getByLabelText(/^Bank name/),{target:{value:'Punjab National Bank'}});
  first.unmount();
  // A change waits for its OTP: the OTP box is shown, never a second Add form.
  server({start:changeOf({state:'SENT',batch,bankName:'Punjab National Bank',accountNo:'60512340098'})});
  render(<BankAccounts grant={grant} person="p1" start="add" onClose={vi.fn()}/>);
  await screen.findByLabelText('OTP');
  expect(screen.queryByRole('group',{name:'Add bank account'})).toBeNull();
});
