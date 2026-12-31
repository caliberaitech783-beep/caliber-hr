/* Bank accounts of an employee (server/bank-accounts.mjs; owner, 30 Dec 2026: "the old bank also should be there, but it
   should be inactive and new bank should be active", "multiple bank accounts of single user and in that which is active and
   inactive to make the salary"; docs/Bank-Accounts-Preview.html, "Yes, build it").
   A window over the page: the accounts with which is Active, Add bank account, Make Active, Remove, the change that waits with
   the RHR's OTP, and Salary by bank. Owner, 31 Dec 2026: a change is kept in the bank waiting list (BankUpdates.tsx), so that one
   OTP takes many employees, or its OTP is asked at once; only the RHR gives an OTP. Opened from Employee Master › Bank Details and from the employee form.
   Plain <div>s (never <header>, <aside>, <nav>: the theme paints those). */
import SmartPrintToolbar from './smartPrint/SmartPrintToolbar';
import {listKey,type SpColumn} from './smartPrint/smartPrintModel';
import {useCallback,useEffect,useRef,useState} from 'react';
import {Banknote,Clock,Eye,Plus,Send,Trash2,X} from 'lucide-react';
import {api} from './api';
import BankOtp,{type OtpList} from './BankOtp';
import './bank-accounts.css';

type Used={from:string;to:string;known:boolean;reason:string;by:string;at:string};
type Account={id:string;bankName:string;accountNo:string;ifsc:string;branch:string;active:boolean;used:Used[];file:boolean;fileName:string;origin:string;addedBy:string;at:string;approvedBy:string[]};
type Pending={id:string;kind:'ADD'|'ACTIVATE';state:'RHR'|'SENT'|'BACK';note:string;salary:boolean;reason:string;bankName:string;accountNo:string;ifsc:string;branch:string;file:boolean;by:string;at:string;batch:OtpList|null};
type Month={month:string;label:string;account:string|null;net:number|null;status:string;by:string};
type Salary={read:boolean;amounts:boolean;months:Month[];from:string;next:{month:string;label:string;account:string|null}|null};
type View={person:{id:string;code:string;name:string;site:string;gone:boolean};minutes:number;rhr:string[];payroll:boolean;accounts:Account[];pending:Pending|null;salary?:Salary};
type Result={pending?:Pending;sent?:boolean;notSent?:string;saved?:{code:string;name:string;salary:boolean;from:string}[];refused?:{code:string;name:string;reason:string}[]};

export const ACTIVE_REASONS=['Other account closed','Other account frozen / inoperative',"Employee's request",'Wrong account was Active'];
/* An employee with no bank for salary yet. */
export const FIRST_REASONS=['First bank of the employee',"Employee's request"];
export const REMOVE_REASONS=['Entered by mistake','Account closed before any salary',"Not the employee's account"];
const OTHER='Other (type it)';
const MONTHS=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const monthWords=(month?:string)=>month&&/^\d{4}-\d{2}$/.test(month)?`${MONTHS[Number(month.slice(5))-1]} ${month.slice(0,4)}`:'';
const rupees=(amount:number)=>amount.toLocaleString('en-IN',{minimumFractionDigits:amount%1?2:0,maximumFractionDigits:2});
const MAX_FILE=2*1024*1024;
const readFile=(file:File)=>new Promise<string>((done,fail)=>{const reader=new FileReader();reader.onload=()=>done(String(reader.result));reader.onerror=()=>fail(new Error('The file could not be read.'));reader.readAsDataURL(file);});

/** Reason chosen from a list, or typed under "Other". */
function Reason({label,list,value,onChange,disabled}:{label:string;list:string[];value:string;onChange:(value:string)=>void;disabled:boolean}){
  const [other,setOther]=useState(false);
  return <label className="ba-field">{label} <b className="ba-req">*</b>
    <select aria-label={label} value={other?OTHER:value} disabled={disabled} onChange={event=>{const picked=event.target.value;setOther(picked===OTHER);onChange(picked===OTHER?'':picked);}}>
      <option value="">Choose the reason</option>{list.map(one=><option key={one}>{one}</option>)}<option>{OTHER}</option></select>
    {other&&<input aria-label={label+', typed'} maxLength={200} placeholder="Type the reason" value={value} disabled={disabled} onChange={event=>onChange(event.target.value)}/>}
  </label>;
}

/* Print/Export (owner, 30 Dec 2026): the shared toolbar over both tables. The lines are made from the answer, not read off
   the screen: the Actions column is buttons, and the Salary by bank table joins lines under each account. */
const ACCOUNT_COLUMNS:SpColumn[]=[['bank','Bank name'],['account','Account no.'],['ifsc','IFSC code'],['branch','Branch'],['status','Status'],['used','Salary credited here'],
  ['addedBy','Added by'],['addedAt','Added on'],['approvedBy','Approved by (OTP)'],['passbook','Passbook']].map(([key,label])=>({key,label}));
export const accountLines=(accounts:Account[])=>accounts.map(one=>({bank:one.bankName,account:one.accountNo,ifsc:one.ifsc,branch:one.branch,status:one.active?'Active':'Inactive',
  used:one.used.length?one.used.map(span=>(span.from||'Not known')+' to '+(span.to||'now')).join('; '):'Never used for salary',
  addedBy:one.addedBy,addedAt:one.origin==='RECORD'?'':one.at,approvedBy:one.approvedBy.join(', '),passbook:one.file?one.fileName||'On record':'Not uploaded here'}));
const salaryColumns=(amounts:boolean):SpColumn[]=>[['month','Salary month'],['bank','Bank name'],['account','Account no.'],['ifsc','IFSC code'],['accountStatus','Account is now'],
  ...(amounts?[['net','Net pay (₹)']]:[]),['status','Sheet status']].map(([key,label])=>({key,label}));
export const salaryLines=(months:Month[],accounts:Account[],amounts:boolean)=>[...months].sort((a,b)=>a.month.localeCompare(b.month)).map(one=>{
  const account=accounts.find(item=>item.id===one.account);
  return {month:one.label,bank:account?.bankName||'Not known',account:account?.accountNo||'',ifsc:account?.ifsc||'',accountStatus:account?account.active?'Active':'Inactive':'',
    ...(amounts?{net:one.net==null?'':rupees(one.net)}:{}),status:one.status};});
/* start="add" (owner, 30 Dec 2026: the second bank account from both edit screens): the window opens with Add bank account already
   open, unless a change waits or the person has left. */
export default function BankAccounts({grant,person,onClose,start}:{grant:string;person:string;onClose:(changed:boolean)=>void;start?:'add'}){
  const [view,setView]=useState<View>();
  const [error,setError]=useState('');
  const [message,setMessage]=useState('');
  const [busy,setBusy]=useState('');
  const [tab,setTab]=useState<'accounts'|'salary'>('accounts');
  const [panel,setPanel]=useState<''|'add'|'activate'|'remove'>('');
  const [target,setTarget]=useState<Account>();
  const [form,setForm]=useState({bankName:'',accountNo:'',ifsc:'',branch:''});
  const [file,setFile]=useState<{name:string;data:string}>();
  const [reason,setReason]=useState('');
  const [use,setUse]=useState<'salary'|'record'>('salary');
  const [shown,setShown]=useState<{name:string;mime:string;url:string}>();
  const [again,setAgain]=useState(0);
  const changed=useRef(false);
  const close=useRef(onClose);close.current=onClose;
  const picker=useRef<HTMLInputElement>(null);

  const load=useCallback(async(salary:boolean)=>{
    setError('');
    try{setView(await api<View>(grant,`bank-accounts?person=${encodeURIComponent(person)}${salary?'&salary=1':''}`,'GET',undefined,salary?120000:30000));}
    catch(problem){setError(problem instanceof Error?problem.message:'The bank accounts could not be read.');}
  },[grant,person]);
  useEffect(()=>{void load(tab==='salary');},[load,tab,again]);
  const started=useRef(false);
  useEffect(()=>{if(start!=='add'||started.current||!view)return;started.current=true;if(!view.pending&&!view.person.gone)setPanel('add');},[start,view]);
  useEffect(()=>{
    // Escape closes the window, unless Smart Print or one of its menus is open on top of it.
    const key=(event:KeyboardEvent)=>{if(event.key==='Escape'&&!document.querySelector('.smart-print-backdrop,.sp-menu-popover')){if(shown)setShown(undefined);else close.current(changed.current);}};
    document.addEventListener('keydown',key);return()=>document.removeEventListener('keydown',key);
  },[shown]);
  useEffect(()=>()=>{if(shown)URL.revokeObjectURL(shown.url);},[shown]);

  const shut=()=>{setPanel('');setTarget(undefined);setForm({bankName:'',accountNo:'',ifsc:'',branch:''});setFile(undefined);setReason('');setUse('salary');};
  async function act(name:string,body:Record<string,unknown>,after:(out:Result)=>string){
    setBusy(name);setError('');setMessage('');
    try{
      const out=await api<Result>(grant,'bank-accounts','POST',body,220000);
      setMessage(after(out));shut();setAgain(count=>count+1);
    }catch(problem){setError(problem instanceof Error?problem.message:'This could not be done.');if(name==='verify')setAgain(count=>count+1);}
    finally{setBusy('');}
  }
  const keptWords=(out:Result)=>out.sent?`Kept, and its OTP is sent to ${out.pending?.batch?.sentTo.join(' / ')||'the RHR'} on Telegram. Nothing changes until the OTP is entered.`
    :`Kept in the bank waiting list. Nothing is changed yet.${out.notSent?' The OTP was not sent: '+out.notSent:' Open the waiting list to send one OTP for this and other employees together.'}`;
  /* The two ways to go on: keep it for one OTP with others, or ask the OTP of this one now. */
  const asks=(name:string,problem:boolean,body:Record<string,unknown>)=><>
    <button type="button" className="ba-go" disabled={off||problem} onClick={()=>void act(name,body,keptWords)}><Clock aria-hidden="true"/>{busy===name?'Saving…':'Keep in waiting list'}</button>
    <button type="button" disabled={off||problem} onClick={()=>void act(name,{...body,send:true},keptWords)}><Send aria-hidden="true"/>Send OTP to RHR for this one</button></>;
  async function choose(list:FileList|null){
    const one=list?.[0];if(!one)return;
    if(!/^(image\/(png|jpeg)|application\/pdf)$/.test(one.type)){setError('The passbook must be a PNG, JPEG or PDF.');return;}
    if(one.size>MAX_FILE){setError('The passbook file is larger than 2 MB. Take the photo again at a lower size.');return;}
    setError('');setFile({name:one.name,data:await readFile(one)});
  }
  async function open(account:Account){
    setBusy('file');setError('');
    try{
      const got=await api<{mime:string;name:string;data:string}>(grant,`bank-accounts?person=${encodeURIComponent(person)}&file=${account.id}`);
      const bytes=Uint8Array.from(atob(got.data),letter=>letter.charCodeAt(0));
      setShown({name:got.name,mime:got.mime,url:URL.createObjectURL(new Blob([bytes],{type:got.mime}))});
    }catch(problem){setError(problem instanceof Error?problem.message:'The passbook could not be opened.');}
    finally{setBusy('');}
  }

  const off=Boolean(busy),active=view?.accounts.find(one=>one.active),wait=view?.pending||null;
  const addProblem=form.bankName.trim().length<3?'Enter the bank name.':!/^\d{9,18}$/.test(form.accountNo)?'Account no. is 9 to 18 digits.':!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(form.ifsc)?'IFSC is 11 characters and its 5th is a zero, e.g. SBIN0001234.'
    :form.branch.trim().length<2?'Enter the branch.':!file?'Upload the passbook or a cancelled cheque of this account.':use==='salary'&&reason.trim().length<5?'Choose the reason.':'';
  const rhr=view?.rhr.join(' / ')||'the RHR';
  const byId=(id?:string|null)=>view?.accounts.find(one=>one.id===id);
  const who=view?[view.person.name,view.person.code,view.person.site].join(' · '):'';
  const usedWords=(account:Account)=>account.used.length?account.used.map((one,index)=><span key={index} className="ba-used">{one.from||'Not known'} to {one.to||'now'}</span>)
    :<span className="ba-quiet">Never used for salary</span>;

  return <div className="ba-shade" onMouseDown={event=>{if(event.target===event.currentTarget)onClose(changed.current);}}>
    <div className="ba-box" role="dialog" aria-modal="true" aria-label="Bank accounts">
      <div className="ba-head">
        <Banknote aria-hidden="true"/>
        <div><h2>Bank accounts</h2>{view&&<p>{view.person.name} · {view.person.code} · {view.person.site}</p>}</div>
        <button type="button" className="ba-close" aria-label="Close bank accounts" onClick={()=>onClose(changed.current)}><X aria-hidden="true"/></button>
      </div>
      <div className="ba-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab==='accounts'} className={tab==='accounts'?'on':undefined} onClick={()=>setTab('accounts')}>Bank accounts</button>
        <button type="button" role="tab" aria-selected={tab==='salary'} className={tab==='salary'?'on':undefined} onClick={()=>setTab('salary')}>Salary by bank</button>
      </div>
      <div className="ba-body">
        {error&&<p className="ba-note bad" role="alert">{error}</p>}
        {message&&<p className="ba-note ok" role="status">{message}</p>}
        {!view&&!error&&<p className="ba-quiet" role="status">Reading the bank accounts…</p>}

        {view&&tab==='accounts'&&<>
          {view.person.gone&&<p className="ba-note">This employee has left: the accounts are shown, nothing is changed.</p>}
          {view.accounts.length>0&&<SmartPrintToolbar title="Bank accounts" subtitle={who} list={listKey('Bank accounts of an employee',ACCOUNT_COLUMNS)} columns={ACCOUNT_COLUMNS}
            count={{shown:view.accounts.length,total:view.accounts.length}} read={()=>({columns:ACCOUNT_COLUMNS,rows:accountLines(view.accounts)})}/>}
          {view.accounts.length?<div className="ba-scroll"><table className="ba-table ba-acting" data-smart-print="manual">
            <thead><tr><th>Sr.</th><th>Bank name</th><th>Account no.</th><th>IFSC code</th><th>Branch</th><th>Status</th><th>Salary credited here</th><th>Added by · approved by</th><th>Passbook</th><th>Actions</th></tr></thead>
            <tbody>{view.accounts.map((account,index)=><tr key={account.id} className={account.active?'on':undefined}>
              <td>{index+1}</td><td>{account.bankName||'—'}</td><td className="ba-num">{account.accountNo}</td><td className="ba-num">{account.ifsc||'—'}</td><td>{account.branch||'—'}</td>
              <td><span className={'ba-pill '+(account.active?'on':'off')}>{account.active?'Active':'Inactive'}</span>{account.active&&<small>Salary goes here</small>}</td>
              <td>{usedWords(account)}</td>
              <td>{account.addedBy}{account.origin!=='RECORD'&&<small>{account.at}{account.approvedBy.length?' · OTP: '+account.approvedBy.join(', '):''}</small>}</td>
              <td>{account.file?<button type="button" className="ba-link" disabled={off} aria-label={`View the passbook of ${account.bankName}`} onClick={()=>void open(account)}><Eye aria-hidden="true"/>View</button>:<span className="ba-quiet">Not uploaded here</span>}</td>
              <td><div className="ba-acts">
                {!account.active&&!view.person.gone&&<button type="button" className="ba-go" disabled={off||Boolean(panel)||wait?.state==='SENT'} aria-label={`Make ${account.bankName} ${account.accountNo} Active`} onClick={()=>{setMessage('');setTarget(account);setPanel('activate');}}>Make Active</button>}
                {!account.active&&!account.used.length&&!view.person.gone&&<button type="button" disabled={off||Boolean(panel)} aria-label={`Remove ${account.bankName} ${account.accountNo}`} onClick={()=>{setMessage('');setTarget(account);setPanel('remove');}}><Trash2 aria-hidden="true"/>Remove</button>}
                {account.active&&<span className="ba-quiet">—</span>}
              </div></td>
            </tr>)}</tbody>
          </table></div>:<p className="ba-note">No bank is on record for this employee. Add the account below and use it for salary.</p>}
          <p className="ba-rule">Any number of accounts can be kept. <b>Exactly one is Active</b>: the whole salary of a month goes to it. An account that received a salary is never removed.</p>

          {wait&&<div className="ba-panel" role="group" aria-label="Change waiting for the RHR's OTP">
            <h3>{wait.state==='BACK'?'Sent back by the RHR':wait.note?'Not saved: still in the waiting list':wait.state==='SENT'?'OTP sent to the RHR':"In the waiting list for the RHR's OTP"}</h3>
            <p><b>{wait.bankName} · {wait.accountNo}</b> · {wait.ifsc} · {wait.branch}. {wait.salary?`For salary. Reason: ${wait.reason}`:'Only kept on record, as Inactive.'}</p>
            {wait.note&&<p className="ba-note bad">{wait.note}</p>}
            <p className="ba-quiet">Entered by {wait.by} on {wait.at}. {wait.state==='BACK'||wait.note?'Add the account again correctly: it takes the place of this one.':'A newer change takes the place of this one.'}</p>
            {wait.batch?<BankOtp batch={wait.batch} busy={off} onVerify={otp=>act('verify',{action:'verify',batch:wait.batch!.id,otp},out=>{
                const saved=out.saved||[],refused=out.refused||[],me=saved.find(one=>one.code===view.person.code);
                if(saved.length)changed.current=true;
                return [me?me.salary?`Saved in Employee Master. This account is Active from ${me.from?'the '+me.from+' salary':'the next salary sheet'}; the earlier one is kept as Inactive.`:'Added as Inactive. The salary stays with the Active account.':'',
                  saved.length>(me?1:0)?`${saved.length} of the list are saved.`:'',refused.length?`Not saved: ${refused.map(one=>`${one.name} (${one.reason})`).join('; ')}`:''].filter(Boolean).join(' ');})}
              onResend={()=>act('resend',{action:'resend',batch:wait.batch!.id},()=>'A new OTP is sent. The earlier OTP no longer works.')} onCancel={()=>act('cancel',{action:'cancel',batch:wait.batch!.id},()=>'The OTP request is cancelled. The change is still in the waiting list.')}/>
            :<div className="ba-row">
              {wait.state==='RHR'&&<button type="button" className="ba-go" disabled={off} onClick={()=>void act('send',{action:'send',ids:[wait.id]},()=>`The OTP is sent to ${rhr} on Telegram.`)}><Send aria-hidden="true"/>{busy==='send'?'Sending…':'Send OTP to RHR for this one'}</button>}
              <button type="button" disabled={off} onClick={()=>void act('drop',{action:'drop',id:wait.id},()=>'Taken out of the waiting list. Nothing was changed.')}><Trash2 aria-hidden="true"/>Remove from waiting list</button>
            </div>}
          </div>}

          {wait?.state!=='SENT'&&!panel&&!view.person.gone&&<div className="ba-row"><button type="button" className="ba-go" disabled={off} onClick={()=>{setMessage('');setPanel('add');}}><Plus aria-hidden="true"/>Add bank account</button></div>}

          {panel==='add'&&<div className="ba-panel" role="group" aria-label="Add bank account">
            <h3>Add bank account</h3>
            <div className="ba-grid">
              <label className="ba-field">Bank name <b className="ba-req">*</b><input aria-label="Bank name" maxLength={120} value={form.bankName} disabled={off} onChange={event=>setForm({...form,bankName:event.target.value})}/></label>
              <label className="ba-field">Account no. <b className="ba-req">*</b><input aria-label="Account no." inputMode="numeric" maxLength={18} placeholder="9 to 18 digits" value={form.accountNo} disabled={off} onChange={event=>setForm({...form,accountNo:event.target.value.replace(/\D/g,'')})}/></label>
              <label className="ba-field">IFSC code <b className="ba-req">*</b><input aria-label="IFSC code" maxLength={11} placeholder="e.g. SBIN0001234" value={form.ifsc} disabled={off} onChange={event=>setForm({...form,ifsc:event.target.value.toUpperCase().replace(/\s/g,'')})}/></label>
              <label className="ba-field">Branch <b className="ba-req">*</b><input aria-label="Branch" maxLength={120} value={form.branch} disabled={off} onChange={event=>setForm({...form,branch:event.target.value})}/></label>
            </div>
            <div className="ba-row">
              <input ref={picker} type="file" hidden aria-label="Passbook or cancelled cheque" accept="image/png,image/jpeg,application/pdf" onChange={event=>{void choose(event.target.files);event.target.value='';}}/>
              <button type="button" disabled={off} onClick={()=>picker.current?.click()}>{file?'Change file':'Upload passbook / cancelled cheque'}</button>
              <span className="ba-quiet">{file?file.name:'PNG, JPEG or PDF up to 2 MB.'} <b className="ba-req">*</b></span>
            </div>
            <div className="ba-use" role="radiogroup" aria-label="Use of this account">
              <label><input type="radio" name="bank-use" checked={use==='salary'} disabled={off} onChange={()=>setUse('salary')}/><span><b>Use this account for salary</b><small>It becomes Active after the RHR's OTP.{active?' The present account stays in the list as Inactive.':''}</small></span></label>
              <label><input type="radio" name="bank-use" checked={use==='record'} disabled={off} onChange={()=>setUse('record')}/><span><b>Only keep it on record</b><small>It is added as Inactive. {active?'The salary stays with the present account.':'The employee still has no bank for salary.'}</small></span></label>
            </div>
            {use==='salary'&&<div className="ba-grid"><Reason label="Reason" list={active?ACTIVE_REASONS:FIRST_REASONS} value={reason} onChange={setReason} disabled={off}/></div>}
            {addProblem&&<p className="ba-quiet">{addProblem}</p>}
            <div className="ba-row">
              {asks('add',Boolean(addProblem),{action:'add',person,...form,file,use,...(use==='salary'?{reason}:{})})}
              <button type="button" disabled={off} onClick={shut}>Cancel</button>
            </div>
            <p className="ba-quiet">Nothing changes in Employee Master before the OTP of {rhr}. With many employees to update, keep each in the waiting list: one OTP then takes all of them.</p>
          </div>}

          {panel==='activate'&&target&&<div className="ba-panel" role="group" aria-label="Make Active for salary">
            <h3>Make Active for salary</h3>
            <p><b>{target.bankName} · {target.accountNo}</b> becomes Active.{active&&<> <b>{active.bankName} · {active.accountNo}</b> becomes Inactive and stays in the list.</>}</p>
            <p className="ba-quiet">The new account is used from the first month the Director has not approved yet. A month already approved keeps the present account.</p>
            <div className="ba-grid"><Reason label="Reason" list={ACTIVE_REASONS} value={reason} onChange={setReason} disabled={off}/></div>
            <div className="ba-row">
              {asks('activate',reason.trim().length<5,{action:'activate',person,account:target.id,reason})}
              <button type="button" disabled={off} onClick={shut}>Cancel</button>
            </div>
          </div>}

          {panel==='remove'&&target&&<div className="ba-panel warn" role="group" aria-label="Remove account">
            <h3>Remove account</h3>
            <p><b>{target.bankName} · {target.accountNo}</b> never received a salary, so it can be removed. The Audit Trail keeps who removed it and why.</p>
            <div className="ba-grid"><Reason label="Reason" list={REMOVE_REASONS} value={reason} onChange={setReason} disabled={off}/></div>
            <div className="ba-row">
              <button type="button" className="ba-go" disabled={off||reason.trim().length<5} onClick={()=>void act('remove',{action:'remove',person,account:target.id,reason},()=>'The account is removed from the list.')}>{busy==='remove'?'Removing…':'Remove account'}</button>
              <button type="button" disabled={off} onClick={shut}>Cancel</button>
            </div>
          </div>}
        </>}

        {view&&tab==='salary'&&(view.salary?<>
          {!view.salary.read&&<p className="ba-note bad" role="alert">The saved salary sheets could not be read from Pulse-II just now, so some months may be missing. Try again in a minute.</p>}
          {view.salary.months.length>0&&(()=>{const columns=salaryColumns(view.salary!.amounts);return <SmartPrintToolbar title="Salary by bank" subtitle={who} list={listKey('Salary by bank of an employee',columns)} columns={columns}
            count={{shown:view.salary!.months.length,total:view.salary!.months.length}} note="One line for each salary month, under the account it was credited to."
            read={()=>({columns,rows:salaryLines(view.salary!.months,view.accounts,view.salary!.amounts)})}/>;})()}
          {view.salary.months.length?<div className="ba-scroll"><table className="ba-table" data-smart-print="manual">
            <thead><tr><th>Salary month</th><th>Bank name</th><th>Account no.</th><th>IFSC code</th>{view.salary.amounts&&<th className="ba-num">Net pay (₹)</th>}<th>Status</th></tr></thead>
            <tbody>{view.accounts.map(account=>{
              const mine=view.salary!.months.filter(one=>one.account===account.id);
              if(!mine.length)return null;
              const total=mine.reduce((sum,one)=>sum+(one.net||0),0);
              return [<tr key={account.id} className="ba-group"><td colSpan={view.salary!.amounts?6:5}>{account.bankName} · {account.accountNo} · {account.ifsc} <span className={'ba-pill '+(account.active?'on':'off')}>{account.active?'Active':'Inactive'}</span></td></tr>,
                ...mine.map(one=><tr key={account.id+one.month}><td>{one.label}</td><td>{account.bankName}</td><td className="ba-num">{account.accountNo}</td><td className="ba-num">{account.ifsc}</td>
                  {view.salary!.amounts&&<td className="ba-num">{one.net===null?'—':rupees(one.net)}</td>}<td><span className={'ba-pill '+(one.status==='Approved'?'on':'wait')}>{one.status}</span></td></tr>),
                ...(view.salary!.amounts?[<tr key={account.id+'-total'} className="ba-total"><td colSpan={4}>Total credited to this account ({mine.length} {mine.length===1?'month':'months'})</td><td className="ba-num">{rupees(total)}</td><td/></tr>]:[])];
            })}
            {view.salary.months.some(one=>!byId(one.account))&&<tr className="ba-group"><td colSpan={view.salary.amounts?6:5}>Bank not known for: {view.salary.months.filter(one=>!byId(one.account)).map(one=>one.label).join(', ')}</td></tr>}
            </tbody>
          </table></div>:<p className="ba-note">This employee is on no saved salary sheet of {view.person.site} from {monthWords(view.salary.from)} on.</p>}
          {view.salary.next&&active&&<p className="ba-rule">Next: the {view.salary.next.label||'next'} salary{view.salary.next.label?'':' sheet'} will be credited to <b>{active.bankName} · {active.accountNo}</b> (the Active account).</p>}
          <p className="ba-quiet">Read from the saved salary sheets of Pulse-II for this site, {monthWords(view.salary.from)} onward, six months back at most. Each month stands under the account that was Active for it in this list. A sheet not approved yet takes the new account; a month the Director approved never changes.{view.salary.amounts?'':' Amounts are shown to a login with Payroll Management.'}</p>
        </>:<p className="ba-quiet" role="status">Reading the salary sheets from Pulse-II… this can take up to a minute.</p>)}
      </div>
      {shown&&<div className="ba-file" role="group" aria-label="Passbook">
        <div className="ba-row"><b>{shown.name}</b><button type="button" onClick={()=>setShown(undefined)}>Close document</button></div>
        {shown.mime==='application/pdf'?<iframe title={shown.name} src={shown.url+'#toolbar=0'}/>:<img alt={shown.name} src={shown.url}/>}
      </div>}
    </div>
  </div>;
}
