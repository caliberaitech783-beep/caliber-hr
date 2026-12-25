import {useEffect,useMemo,useRef,useState} from 'react';
import {FilePenLine,IdCard,ListPlus,Pencil,RefreshCw,Send,ShieldCheck} from 'lucide-react';
import {api} from './api';
import {departmentStructureFor} from './joiningDepartments';

/* The employee's form on the person card of HR Analytics (owner, 21 Dec 2026: "the joining form should get directly
   opened here … Designation, UAN, Bank Details, VTC, PAN, Reference By … editable … directly shown into employee
   master after saving from here"). It opens with the card for a login that may edit Employee Master.
   Saved only after the RHR's OTP (owner, 21 Dec 2026: "while updating the employee data here also i need otp to rhr"):
   the form keeps the change in the waiting list, or asks the OTP for it at once; the right OTP writes where the
   Employee Master reads (server/person-form.mjs), then the card is read again. */

type Values={designation:string;department:string;category:string;workingHours:string;resident:string;uan:string;pan:string;bankName:string;ifscCode:string;branch:string;accountNo:string;vtcNo:string;vtcTill:string;refType:string;refName:string};
export type OtpBatch={id:string;step?:'SITE'|'RHR';sentTo:string[];count:number;requestedBy:string;expires:string;triesLeft:number;mine:boolean};
type Waiting={id:string;stage?:'SITE'|'RHR'|'BACK';mayReject?:boolean;mayEdit?:boolean;fields:string[];values:Partial<Values>;requestedBy:string;at:string;note:string;batch:OtpBatch|null};
type View={person:{id:string;code:string;name:string;site:string;gone:boolean;source:string};values:Values;line:number|null;form:number|null;referenceTypes:string[];residentTypes?:string[];workingHours?:string[];today:string;rhr?:string[];siteHr?:string|null;waiting?:Waiting|null;licence?:{dlNo:string;dlTillLabel:string;expired:boolean}|null};
type Kept={waiting:true;id:string;stage?:'SITE'|'RHR';siteHr?:string|null;code:string;name:string;fields:string[];rhr:string[];batch?:OtpBatch;notSent?:string};
export type OtpResult={saved:{code:string;name:string}[];refused:{code:string;name:string;reason:string}[]};
/** The clock time an OTP is valid till, in India. */
export const validTill=(iso:string)=>new Date(iso).toLocaleTimeString('en-IN',{timeZone:'Asia/Kolkata',hour:'2-digit',minute:'2-digit'});
/** What the right OTP did, in words. */
export const otpWords=(out:OtpResult&{forwarded?:{code:string;name:string;rhr:string[]}[]})=>out.forwarded?.length
  ?`Site HR's OTP accepted: ${out.forwarded.map(one=>`${one.code} ${one.name}`).join(', ')} now waits for the RHR's OTP (${[...new Set(out.forwarded.flatMap(one=>one.rhr))].join(' / ')}). Nothing is in the Employee Master yet.`
  :[out.saved.length?`RHR's OTP accepted: saved ${out.saved.map(one=>`${one.code} ${one.name}`).join(', ')}. Employee Master now shows it.`:'RHR\'s OTP accepted, but nothing was saved.',
  ...out.refused.map(one=>`Not saved: ${one.code} ${one.name}: ${one.reason}`)].join(' ');
type Field=keyof Values;
/* The waiting list's Edit button of a person: the form of that person opens with its boxes open for editing. */
export const editNext={person:''};

const BOXES:{title:string;fields:[Field,string,{max?:number;hint?:string;upper?:boolean;digits?:boolean;date?:boolean}][]}[]=[
  {title:'Identity and statutory',fields:[['uan','UAN',{max:12,hint:'12 digits',digits:true}],['pan','PAN',{max:10,hint:'e.g. ABCPS1234K',upper:true}]]},
  {title:'Bank details',fields:[['bankName','Bank name',{max:80}],['ifscCode','IFSC code',{max:11,hint:'e.g. SBIN0001234',upper:true}],['branch','Branch',{max:80}],['accountNo','Account no.',{max:18,hint:'9 to 18 digits',digits:true}]]},
  {title:'VTC',fields:[['vtcNo','VT certificate no.',{max:80}],['vtcTill','VTC valid upto',{date:true}]]},
];
/* Every designation of both department masters, once each, for the list under the Designation box. */
const once=(names:string[])=>[...new Map(names.map(name=>name.trim()).filter(Boolean).map(name=>[name.toLowerCase(),name] as const)).values()].sort((a,b)=>a.localeCompare(b));
const DEPARTMENTS=once((['OB / COAL','Corporate / HO'] as const).flatMap(group=>Object.keys(departmentStructureFor(group))));
/* The joining form's Employee Category list; the box is typed freely, because an Excel line may hold another word (SKILLED…). */
const CATEGORIES=['Staff','Worker','Driver','Operator','Security','Contract'];
const EMPTY:Values={designation:'',department:'',category:'',workingHours:'',resident:'',uan:'',pan:'',bankName:'',ifscCode:'',branch:'',accountNo:'',vtcNo:'',vtcTill:'',refType:'',refName:''};
const DESIGNATIONS=[...new Map((['OB / COAL','Corporate / HO'] as const).flatMap(group=>Object.values(departmentStructureFor(group)).flatMap(one=>one.designations)).map(name=>name.trim()).filter(Boolean).map(name=>[name.toLowerCase(),name] as const)).values()].sort((a,b)=>a.localeCompare(b));

/* draft / onDraft: the boxes typed and not sent yet. The card is read again when a licence is saved from it, which
   draws this form anew; the panel keeps the typed boxes and hands them back, so they are not lost (25 Dec 2026). */
export default function PersonForm({grant,person,onSaved,onLicence,draft,onDraft}:{grant:string;person:string;onSaved:(message:string)=>void;onLicence?:()=>void;draft?:Record<string,string>;onDraft?:(values:Record<string,string>)=>void}){
  const kept=useRef(draft),tell=useRef(onDraft);kept.current=draft;tell.current=onDraft;
  const [reason,setReason]=useState(''),[backing,setBacking]=useState(false),[editing,setEditing]=useState(false);
  const [view,setView]=useState<View|null>(null),[typed,setTyped]=useState<Values|null>(null),[busy,setBusy]=useState('load'),[problem,setProblem]=useState(''),[again,setAgain]=useState(0),[otp,setOtp]=useState('');
  useEffect(()=>{
    let live=true;setBusy('load');setProblem('');setView(null);setTyped(null);setEditing(false);
    api<View>(grant,'person-form?person='+encodeURIComponent(person)).then(out=>{if(!live)return;const values={...EMPTY,...out.values};setView({...out,values});setTyped({...values,...(out.waiting?.values||{}),...(!out.waiting||out.waiting.stage==='BACK'?kept.current||{}:{})});setOtp('');
      if(editNext.person===person){editNext.person='';setEditing(Boolean(out.waiting?.mayEdit));}})
      .catch(error=>{if(live)setProblem((error as Error).message);}).finally(()=>{if(live)setBusy('');});
    return()=>{live=false;};
  },[grant,person,again]);
  const changed=useMemo(()=>view&&typed?(Object.keys(typed) as Field[]).filter(field=>typed[field].trim()!==view.values[field]):[],[view,typed]);
  useEffect(()=>{if(view&&typed&&(!view.waiting||view.waiting.stage==='BACK'))tell.current?.(Object.fromEntries(changed.map(field=>[field,typed[field]])));},[view,typed,changed]);
  const set=(field:Field,value:string)=>setTyped(current=>current?{...current,[field]:value}:current);
  const rhr=view?.rhr?.join(' / ')||'the RHR',wait=view?.waiting||null,sentBack=wait?.stage==='BACK';
  /* Who gives the OTPs of this login's change: the Site HR first for the site's HR team, then the RHR. */
  const chain=view?.siteHr?`the Site HR's OTP (${view.siteHr}), then the RHR's (${rhr})`:`the OTP of ${rhr}`;
  /* The form's two buttons: keep the change in the waiting list, or keep it and ask its OTP at once. Nothing is saved yet. */
  async function keep(send:boolean){
    if(!view||!typed)return;
    setProblem('');
    if(!changed.length)return setProblem('Make a change before saving.');
    setBusy(send?'send':'keep');
    try{
      const out=await api<Kept>(grant,'person-form','POST',{person,line:view.line,form:view.form,fields:Object.fromEntries(changed.map(field=>[field,typed[field].trim()])),...(send?{send:true}:{})},60_000);
      const what=`${out.fields.join(', ')} of ${out.code} ${out.name}`;
      onSaved(out.batch?`${out.batch.step==='SITE'?'1st OTP (Site HR) sent to':'OTP sent to'} ${out.batch.sentTo.join(' / ')} on Telegram for ${what}. Enter it below; nothing is saved until ${out.batch.step==='SITE'?'the RHR\'s OTP after it':'then'}.`
        :`Kept in the waiting list: ${what}. Nothing is saved until ${out.siteHr?`the Site HR's OTP (${out.siteHr}) and then the RHR's (${out.rhr.join(' / ')})`:`the OTP of ${out.rhr.join(' / ')}`}.${out.notSent?' '+out.notSent:''}`);
    }catch(error){setProblem((error as Error).message);setBusy('');}
  }
  /* A change that waits: ask its OTP, enter it, cancel the OTP, or take the change out of the list. */
  async function act(name:string,body:Record<string,unknown>,done:(out:unknown)=>void){
    setProblem('');setBusy(name);
    try{done(await api<unknown>(grant,'person-form','POST',body,60_000));}
    catch(error){setProblem((error as Error).message);setBusy('');}
  }
  const reload=()=>setAgain(count=>count+1);
  /* Owner, 25 Dec 2026: a kept change is edited before its OTP is asked (Edit details); never once an OTP was given. */
  const edit=editing&&Boolean(wait?.mayEdit),open=!wait||sentBack||edit;
  const stopEdit=()=>{setEditing(false);setProblem('');if(view)setTyped({...view.values,...(wait?.values||{})});};
  const off=Boolean(busy)||Boolean(view?.person.gone)||!open;
  const noBank=view&&!(view.values.accountNo&&view.values.ifscCode);
  const miss=(field:Field)=>view&&!view.values[field]?' miss':'';
  return <section className="dash-pform" aria-label="Employee form">
    <h4><FilePenLine aria-hidden="true"/>Employee form{view?` · ${view.person.source}`:''}</h4>
    {busy==='load'&&<p role="status">Reading the form…</p>}
    {view&&typed&&<>
      {noBank&&<p className="dash-pform-alert" role="alert"><b>No bank details.</b> This person's salary cannot go in the bank file, and no payslip is generated, until the bank name, IFSC code and account no. are entered below.</p>}
      {view.person.gone&&<p className="dash-note">This employee has left. Their details are changed in Employee Master › Edit.</p>}
      {wait&&sentBack&&<div className="dash-pform-wait" role="group" aria-label="Sent back">
        <p><b>Sent back.</b> {wait.note} The boxes below hold the change that was sent back ({wait.fields.join(', ')}): correct them and send again. Nothing was saved.</p>
      </div>}
      {wait&&!sentBack&&<div className="dash-pform-wait" role="group" aria-label={wait.stage==='SITE'?'Waiting for Site HR\'s OTP':'Waiting for RHR\'s OTP'}>
        <p><b>{wait.stage==='SITE'?'Waiting for the Site HR\'s OTP (1st OTP), then the RHR\'s.':`Waiting for RHR's OTP (${rhr}).`}</b> {wait.fields.join(', ')} · asked by {wait.requestedBy} on {wait.at}. The boxes below show the change; it is not in the Employee Master yet.</p>
        {wait.note&&<p className="warn">Not saved at the last OTP: {wait.note}</p>}
        {edit?<p><b>Editing this change.</b> Correct the boxes below, then press Save changes or send the OTP. The corrected change takes the place of this one; nothing is in the Employee Master until the OTP.</p>
        :wait.batch?<div className="dash-lic-otp">
          <p><ShieldCheck aria-hidden="true"/><span>{wait.batch.step==='SITE'?'1st OTP (Site HR) sent to':'OTP sent to'} <b>{wait.batch.sentTo.join(' / ')}</b> on Telegram, valid till {validTill(wait.batch.expires)}.{wait.batch.count>1?` It is one list of ${wait.batch.count} employees: the OTP saves all of them.`:''}{!wait.batch.mine?` Only ${wait.batch.requestedBy}, who asked, or ${wait.batch.step==='SITE'?'the Site HR':'the RHR'} can enter it.`:''}</span></p>
          {wait.batch.mine&&<><input aria-label="OTP from the RHR" inputMode="numeric" autoComplete="off" name={'pform-otp-'+wait.batch.id} maxLength={6} placeholder="6 digits" value={otp} disabled={Boolean(busy)} onChange={event=>setOtp(event.target.value.replace(/\D/g,''))}/>
            <button type="button" className="dash-lic-go" disabled={Boolean(busy)||otp.length!==6} onClick={()=>void act('verify',{action:'verify',batch:wait.batch!.id,otp},out=>onSaved(otpWords(out as OtpResult)))}>{busy==='verify'?'Saving…':wait.batch.step==='SITE'?'Verify and send to RHR':'Verify and save'}</button>
            <button type="button" disabled={Boolean(busy)} onClick={()=>void act('cancel',{action:'cancel',batch:wait.batch!.id},reload)}>Cancel this request</button></>}
        </div>:<div className="dash-pform-foot">
          {wait.mayEdit&&<button type="button" disabled={Boolean(busy)} onClick={()=>setEditing(true)}><Pencil aria-hidden="true"/>Edit details</button>}
          <button type="button" className="dash-lic-go" disabled={Boolean(busy)} onClick={()=>void act('send',{action:'send',ids:[wait.id]},reload)}><Send aria-hidden="true"/>{busy==='send'?'Sending…':wait.stage==='SITE'?'Send OTP to Site HR':'Send OTP to RHR'}</button>
          <span>{wait.stage==='SITE'?'Or send it with others of this site from "Waiting for OTP" under Serial No. 1: one OTP of the Site HR for all ticked.':'Or send it with others from "Waiting for OTP" under Serial No. 1.'}</span></div>}
        {!edit&&wait.mayReject&&(backing?<div className="dash-lic-otp" role="group" aria-label="Send back with a reason">
          <input aria-label="Reason for sending back" maxLength={300} placeholder="Reason (needed)" value={reason} disabled={Boolean(busy)} onChange={event=>setReason(event.target.value)}/>
          <button type="button" className="dash-lic-go" disabled={Boolean(busy)||reason.trim().length<5} onClick={()=>void act('reject',{action:'reject',ids:[wait.id],reason},()=>onSaved(`Sent back with the reason: ${wait.fields.join(', ')} of ${view.person.code} ${view.person.name}. Nothing was saved.`))}>{busy==='reject'?'Sending back…':'Send back'}</button>
          <button type="button" disabled={Boolean(busy)} onClick={()=>setBacking(false)}>Close</button></div>
          :<button type="button" className="dash-pform-drop" disabled={Boolean(busy)} onClick={()=>{setBacking(true);setReason('');}}>Send back with a reason</button>)}
        <button type="button" className="dash-pform-drop" disabled={Boolean(busy)} onClick={()=>void act('remove',{action:'remove',id:wait.id},()=>{
          /* Asked 25 Dec 2026: after Remove the user fills the entry again. The form opens for typing with the removed entry still
             in its boxes (handed back as the typed draft), so only the wrong box is corrected; it is a new change, from the 1st OTP. */
          const held=Object.fromEntries(Object.entries(wait.values||{}).map(([field,value])=>[field,String(value??'')]));
          onSaved(`Removed from the waiting list: ${wait.fields.join(', ')} of ${view.person.code} ${view.person.name}. Nothing was changed. The boxes below still hold what was entered: correct them and keep or send again.`);
          tell.current?.(held);})}>Remove this change</button>
      </div>}
      <h5>Job</h5>
      <div className="dash-pform-grid">
        <label>Designation<input list="dash-pform-designations" value={typed.designation} maxLength={80} disabled={off} onChange={event=>set('designation',event.target.value)}/>
          <datalist id="dash-pform-designations">{DESIGNATIONS.map(name=><option key={name} value={name}/>)}</datalist><em>Type to search the department master</em></label>
        <label>Department<input className={miss('department').trim()} list="dash-pform-departments" value={typed.department} maxLength={80} disabled={off} onChange={event=>set('department',event.target.value)}/>
          <datalist id="dash-pform-departments">{DEPARTMENTS.map(name=><option key={name} value={name}/>)}</datalist>{!view.values.department&&<em className="warn">Missing: enter it here</em>}</label>
        <label>Employee category<input className={miss('category').trim()} list="dash-pform-categories" value={typed.category} maxLength={80} disabled={off} onChange={event=>set('category',event.target.value)}/>
          <datalist id="dash-pform-categories">{CATEGORIES.map(name=><option key={name} value={name}/>)}</datalist>{!view.values.category&&<em className="warn">Missing: enter it here</em>}</label>
        <label>Working hours<select className={miss('workingHours').trim()} value={typed.workingHours} disabled={off} onChange={event=>set('workingHours',event.target.value)}>
          <option value="">Not set</option>{[...new Set([...(view.workingHours||[]),typed.workingHours].filter(Boolean))].map(one=><option key={one}>{one}</option>)}</select>{!view.values.workingHours&&<em className="warn">Missing: choose it here</em>}</label>
        <label>Resident<select className={miss('resident').trim()} value={typed.resident} disabled={off} onChange={event=>set('resident',event.target.value)}>
          <option value="">Not set</option>{[...new Set([...(view.residentTypes||['CAMP','LOCAL','Non-local']),typed.resident].filter(Boolean))].map(one=><option key={one}>{one}</option>)}</select>{!view.values.resident&&<em className="warn">Missing: choose it here</em>}</label>
      </div>
      {BOXES.map(group=><div key={group.title}><h5>{group.title}</h5><div className="dash-pform-grid">
        {group.fields.map(([field,label,o])=><label key={field}>{label}
          <input className={miss(field).trim()} type={o.date?'date':'text'} inputMode={o.digits?'numeric':undefined} value={typed[field]} maxLength={o.max} placeholder={o.hint} disabled={off}
            onChange={event=>set(field,o.digits?event.target.value.replace(/\D/g,''):o.upper?event.target.value.toUpperCase():event.target.value)}/>
          {!view.values[field]&&<em className="warn">Missing: enter it here</em>}</label>)}
      </div></div>)}
      <h5>Reference by</h5>
      <div className="dash-pform-grid">
        <label>Reference type<select className={miss('refType').trim()} value={typed.refType} disabled={off} onChange={event=>set('refType',event.target.value)}>
          <option value="">Not set</option>{[...new Set([...view.referenceTypes,typed.refType].filter(Boolean))].map(one=><option key={one}>{one}</option>)}</select></label>
        <label>Reference name<input className={miss('refName').trim()} value={typed.refName} maxLength={80} placeholder="Name, and Employee ID if an employee" disabled={off} onChange={event=>set('refName',event.target.value)}/></label>
      </div>
      {/* The driving licence of a driver or operator: shown here, changed only in the Update licence box (one place, its own rules). */}
      {view.licence&&<><h5>Driving licence</h5>
        <div className="dash-pform-lic">
          <span>DL number <b>{view.licence.dlNo||'not entered'}</b> · valid upto <b>{view.licence.dlTillLabel||'not entered'}</b>{view.licence.expired&&<em className="warn"> Expired</em>}
            {!(view.licence.dlNo&&view.licence.dlTillLabel)&&<em className="warn"> Missing: enter it with the button</em>}</span>
          {onLicence&&!view.person.gone&&<button type="button" disabled={Boolean(busy)} onClick={onLicence}><IdCard aria-hidden="true"/>{view.licence.dlTillLabel?'Update licence':'Enter licence'}</button>}
        </div></>}
      <div className="dash-pform-foot">
        {open&&<><button type="button" className="dash-lic-go" disabled={off||!changed.length} onClick={()=>void keep(true)}>{busy==='send'?<RefreshCw className="spin" aria-hidden="true"/>:<Send aria-hidden="true"/>}{busy==='send'?'Sending…':view.siteHr?'Send OTP to Site HR':'Send OTP to RHR'}</button>
          <button type="button" disabled={off||!changed.length} onClick={()=>void keep(false)}><ListPlus aria-hidden="true"/>{busy==='keep'?'Keeping…':edit?'Save changes':'Keep in waiting list'}</button>
          {edit&&<button type="button" disabled={Boolean(busy)} onClick={stopEdit}>Cancel edit</button>}</>}
        <button type="button" onClick={()=>{window.location.hash='#Employee Master';}}>Open Employee Master</button>
        {open&&<span>{changed.length?`${changed.length} box${changed.length===1?'':'es'} changed · `:''}Saved only after {chain}.</span>}
      </div>
    </>}
    {problem&&<p className="error" role="alert">{problem}</p>}
  </section>;
}
