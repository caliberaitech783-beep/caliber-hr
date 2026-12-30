import {afterEach,expect,it,vi} from 'vitest';
import {fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import BankAccounts,{accountLines,salaryLines} from './BankAccounts';

/* Bank accounts of an employee (owner, 30 Dec 2026): several accounts, one Active for salary; Add and Make Active wait for
   the Site HR's OTP, then the RHR's; Salary by bank. The server is a stand-in and the people are made up. */
afterEach(()=>vi.unstubAllGlobals());
const grant='a'.repeat(43);
type Account={id:string;bankName:string;accountNo:string;ifsc:string;branch:string;active:boolean;used:{from:string;to:string;known:boolean;reason:string;by:string;at:string}[];file:boolean;fileName:string;origin:string;addedBy:string;at:string;approvedBy:string[]};
const sbi:Account={id:'a1',bankName:'State Bank of India',accountNo:'39996200001',ifsc:'SBIN0003360',branch:'Chainpur',active:true,used:[{from:'',to:'',known:false,reason:'On record before Bank accounts',by:'',at:''}],file:false,fileName:'',origin:'RECORD',addedBy:'On record',at:'',approvedBy:[]};
const bob:Account={id:'a2',bankName:'Bank of Baroda',accountNo:'25480100009876',ifsc:'BARB0SINGRA',branch:'Singrauli',active:false,used:[],file:true,fileName:'bob.png',origin:'ADDED',addedBy:'Majri HR',at:'12-12-2026, 15:20',approvedBy:['Manohar Sheshrao Deoke','Virat Singh']};
const pnb:Account={id:'a3',bankName:'Punjab National Bank',accountNo:'60512340098',ifsc:'PUNB0413000',branch:'Singrauli',active:false,used:[],file:true,fileName:'pnb.png',origin:'ADDED',addedBy:'Majri HR',at:'30-12-2026, 11:42',approvedBy:['Manohar Sheshrao Deoke','Virat Singh']};
const person={id:'p1',code:'CMLL90001',name:'RAMESH YADAV',site:'Majri OB',gone:false};
const pendingOf=(kind:'ADD'|'ACTIVATE',stage:'SITE'|'RHR',detail:Record<string,string>)=>({id:'r1',kind,stage,sentTo:[stage==='SITE'?'Manohar Sheshrao Deoke':'Virat Singh'],expires:'2026-12-30T07:00:00Z',live:true,triesLeft:5,requestedBy:'Majri HR',at:'30-12-2026, 11:30',mine:true,detail});

function server({stage='SITE' as 'SITE'|'RHR',payroll=true,salaryRead=true}={}){
  const calls:{url:string;method:string;body?:Record<string,unknown>}[]=[];
  let accounts:Account[]=[sbi,bob],pending:ReturnType<typeof pendingOf>|null=null;
  const view=()=>({person,minutes:60,stage,siteHr:stage==='SITE'?'Manohar Sheshrao Deoke':null,rhr:['Virat Singh'],payroll,accounts,pending});
  vi.stubGlobal('fetch',vi.fn(async(url:string,init?:RequestInit)=>{
    const body=init?.body?JSON.parse(String(init.body)):undefined,method=init?.method||'GET';calls.push({url,method,body});
    if(method==='GET'&&url.includes('file='))return Response.json({mime:'image/png',name:'bob.png',data:btoa('png')});
    if(method==='GET'&&url.includes('salary=1'))return Response.json({...view(),salary:{read:salaryRead,amounts:payroll,from:'2026-11',
      months:[{month:'2026-11',label:'Nov 2026',account:'a1',net:payroll?44180:null,status:'Approved',by:'list'}],next:{month:'2026-12',label:'Dec 2026',account:accounts.find(one=>one.active)?.id}}});
    if(method==='GET')return Response.json(view());
    if(body?.action==='add'){
      if(body.accountNo==='30111222333')return Response.json({error:'Account no. 30111222333 is already the bank account of CMLL90002 MAHESH SAHU (Majri OB). One account cannot be on two employees.'},{status:409});
      pending=pendingOf('ADD',stage,{bankName:String(body.bankName),accountNo:String(body.accountNo),ifsc:String(body.ifsc),branch:String(body.branch)});return Response.json({waiting:true,pending});}
    if(body?.action==='activate'){pending=pendingOf('ACTIVATE',stage,{account:String(body.account),reason:String(body.reason),fromMonth:'2026-12'});return Response.json({waiting:true,pending});}
    if(body?.action==='verify'){
      if(body.otp==='000000')return Response.json({error:'Wrong OTP. 4 attempts left.'},{status:400});
      if(pending!.stage==='SITE'){pending={...pending!,stage:'RHR',sentTo:['Virat Singh']};return Response.json({forwarded:true,pending});}
      const done=pending!;pending=null;
      if(done.kind==='ADD'){accounts=[...accounts,pnb];return Response.json({done:'ADD',changed:false});}
      accounts=accounts.map(one=>({...one,active:one.id===done.detail.account,used:one.id===done.detail.account?[{from:'Dec 2026',to:'',known:true,reason:done.detail.reason,by:'Majri HR',at:''}]:one.id==='a1'?[{...sbi.used[0],to:'Nov 2026'}]:one.used}));
      return Response.json({done:'ACTIVATE',changed:true,fromMonth:'2026-12'});}
    if(body?.action==='cancel'){pending=null;return Response.json({cancelled:true});}
    if(body?.action==='resend')return Response.json({sent:true,pending});
    if(body?.action==='remove'){accounts=accounts.filter(one=>one.id!==body.account);return Response.json({removed:true});}
    return Response.json({});
  }));
  return calls;
}
const open=(onClose=vi.fn())=>{render(<BankAccounts grant={grant} person="p1" onClose={onClose}/>);return onClose;};
const rowOf=(name:string)=>screen.getByRole('cell',{name}).closest('tr')!;
const otp=(value:string)=>{fireEvent.change(screen.getByLabelText('OTP'),{target:{value}});fireEvent.click(screen.getByRole('button',{name:'Verify'}));};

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

it('Add bank account: every box and the passbook are needed; the Site HR\'s OTP, then the RHR\'s; added as Inactive',async()=>{
  const calls=server(),onClose=open();
  fireEvent.click(await screen.findByRole('button',{name:'Add bank account'}));
  const send=screen.getByRole('button',{name:'Send OTP to Site HR (Manohar Sheshrao Deoke)'}) as HTMLButtonElement;
  expect(send.disabled).toBe(true);expect(screen.getByText('Enter the bank name.')).toBeTruthy();
  fireEvent.change(screen.getByLabelText('Bank name'),{target:{value:'Punjab National Bank'}});
  fireEvent.change(screen.getByLabelText('Account no.'),{target:{value:'6051 2340 098'}});
  expect((screen.getByLabelText('Account no.') as HTMLInputElement).value).toBe('60512340098');
  fireEvent.change(screen.getByLabelText('IFSC code'),{target:{value:'punb0413000'}});
  fireEvent.change(screen.getByLabelText('Branch'),{target:{value:'Singrauli'}});
  expect(send.disabled).toBe(true);expect(screen.getByText('Upload the passbook or a cancelled cheque of this account.')).toBeTruthy();
  // A file that is not a picture or PDF is refused on the screen.
  fireEvent.change(screen.getByLabelText('Passbook or cancelled cheque'),{target:{files:[new File(['x'],'notes.txt',{type:'text/plain'})]}});
  await screen.findByText('The passbook must be a PNG, JPEG or PDF.');
  fireEvent.change(screen.getByLabelText('Passbook or cancelled cheque'),{target:{files:[new File(['png'],'pnb.png',{type:'image/png'})]}});
  await screen.findByText('pnb.png');
  await waitFor(()=>expect(send.disabled).toBe(false));
  fireEvent.click(send);
  await screen.findByText(/Add bank account: waiting for the Site HR's OTP \(1st OTP\)/);
  const sent=calls.find(call=>call.body?.action==='add')!.body!;
  expect([sent.person,sent.bankName,sent.accountNo,sent.ifsc,sent.branch]).toEqual(['p1','Punjab National Bank','60512340098','PUNB0413000','Singrauli']);
  expect(String((sent.file as {data:string}).data)).toMatch(/^data:image\/png;base64,/);
  // While it waits nothing else can be asked for.
  expect(screen.queryByRole('button',{name:'Add bank account'})).toBeNull();
  expect((screen.getByRole('button',{name:'Make Bank of Baroda 25480100009876 Active'}) as HTMLButtonElement).disabled).toBe(true);
  // A wrong OTP is said and the box is emptied; the right one passes it to the RHR; the RHR's adds the account.
  otp('000000');
  await screen.findByText('Wrong OTP. 4 attempts left.');
  await waitFor(()=>expect((screen.getByLabelText('OTP') as HTMLInputElement).value).toBe(''));
  otp('123456');
  await screen.findByText(/The Site HR's OTP is accepted. An OTP is now sent to Virat Singh/);
  await screen.findByText(/Add bank account: waiting for the RHR's OTP/);
  otp('654321');
  await screen.findByText(/Added as Inactive. The salary still goes to the Active account/);
  // The list is read again after the OTP.
  await screen.findByRole('cell',{name:'Punjab National Bank'});
  expect(within(rowOf('Punjab National Bank')).getByText('Inactive')).toBeTruthy();
  expect(within(rowOf('State Bank of India')).getByText('Active')).toBeTruthy();
  // Adding changed nothing in the Employee Master: closing tells the page so.
  fireEvent.click(screen.getByRole('button',{name:'Close bank accounts'}));
  expect(onClose).toHaveBeenCalledWith(false);
});

it('a duplicate account is refused in the server\'s words; Cancel this request closes the OTP box',async()=>{
  server({stage:'RHR'});open();
  fireEvent.click(await screen.findByRole('button',{name:'Add bank account'}));
  fireEvent.change(screen.getByLabelText('Bank name'),{target:{value:'Union Bank'}});
  fireEvent.change(screen.getByLabelText('Account no.'),{target:{value:'30111222333'}});
  fireEvent.change(screen.getByLabelText('IFSC code'),{target:{value:'UBIN0548341'}});
  fireEvent.change(screen.getByLabelText('Branch'),{target:{value:'Ballarpur'}});
  fireEvent.change(screen.getByLabelText('Passbook or cancelled cheque'),{target:{files:[new File(['png'],'u.png',{type:'image/png'})]}});
  // The Site HR or an RHR asks: straight to the RHR.
  const send=await screen.findByRole('button',{name:'Send OTP to RHR'}) as HTMLButtonElement;
  await waitFor(()=>expect(send.disabled).toBe(false));
  fireEvent.click(send);
  await screen.findByText(/already the bank account of CMLL90002 MAHESH SAHU/);
  expect(screen.getByLabelText('Bank name')).toBeTruthy();
  fireEvent.change(screen.getByLabelText('Account no.'),{target:{value:'60512340098'}});
  fireEvent.click(send);
  await screen.findByText(/waiting for the RHR's OTP/);
  fireEvent.click(screen.getByRole('button',{name:'Cancel this request'}));
  await screen.findByText('The request is cancelled. Nothing was changed.');
  await waitFor(()=>expect(screen.queryByLabelText('OTP')).toBeNull());
});

it('Make Active: a reason, both OTPs, then the new account is Active and the old one stays as Inactive',async()=>{
  const calls=server(),onClose=open();
  fireEvent.click(await screen.findByRole('button',{name:'Make Bank of Baroda 25480100009876 Active'}));
  expect(screen.getByText(/becomes Inactive and stays in the list/)).toBeTruthy();
  const send=screen.getByRole('button',{name:'Send OTP to Site HR (Manohar Sheshrao Deoke)'}) as HTMLButtonElement;
  expect(send.disabled).toBe(true);
  // "Other" is typed.
  fireEvent.change(screen.getByLabelText('Reason'),{target:{value:'Other (type it)'}});
  fireEvent.change(screen.getByLabelText('Reason, typed'),{target:{value:'Salary account moved by the bank'}});
  fireEvent.click(send);
  await screen.findByText(/Make Active for salary: waiting for the Site HR's OTP/);
  expect(calls.find(call=>call.body?.action==='activate')!.body).toEqual({action:'activate',person:'p1',account:'a2',reason:'Salary account moved by the bank'});
  expect(screen.getByText(/Bank of Baroda · 25480100009876 becomes Active from the Dec 2026 salary/)).toBeTruthy();
  otp('123456');
  await screen.findByText(/waiting for the RHR's OTP/);
  otp('654321');
  await screen.findByText(/This account is Active from the Dec 2026 salary; the earlier one is kept as Inactive. The Directors are told on Telegram./);
  await screen.findByText('Dec 2026 to now');
  expect(within(rowOf('Bank of Baroda')).getByText('Active')).toBeTruthy();expect(within(rowOf('Bank of Baroda')).getByText('Dec 2026 to now')).toBeTruthy();
  const old=within(rowOf('State Bank of India'));
  expect(old.getByText('Inactive')).toBeTruthy();expect(old.getByText('Not known to Nov 2026')).toBeTruthy();
  // It received salary: Make Active is offered again, never Remove.
  expect(old.getByRole('button',{name:/Make State Bank of India/})).toBeTruthy();expect(old.queryByRole('button',{name:/Remove/})).toBeNull();
  // The Employee Master changed: closing tells the page to read again.
  fireEvent.keyDown(document,{key:'Escape'});
  expect(onClose).toHaveBeenCalledWith(true);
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
  // A request waits: the OTP box is shown, never a second Add form.
  vi.stubGlobal('fetch',vi.fn(async()=>Response.json({person,minutes:60,stage:'SITE',siteHr:'Manohar Sheshrao Deoke',rhr:['Virat Singh'],payroll:true,accounts:[sbi,bob],
    pending:pendingOf('ADD','SITE',{bankName:'Punjab National Bank',accountNo:'60512340098',ifsc:'PUNB0413000',branch:'Singrauli'})})));
  render(<BankAccounts grant={grant} person="p1" start="add" onClose={vi.fn()}/>);
  await screen.findByLabelText('OTP');
  expect(screen.queryByRole('group',{name:'Add bank account'})).toBeNull();
});
