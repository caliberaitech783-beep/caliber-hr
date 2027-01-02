import {useCallback,useEffect,useRef,useState} from 'react';
import {api} from './api';
import {siteDisplayName} from './siteNames';
import {Pills} from './MasterParts';
import LetterBulk from './LetterBulk';
import LetterHistory from './LetterHistory';
import LetterRegister from './LetterRegister';
import {act,readLetter,readPerson,type Letter,type LetterForm,type PersonView} from './letters';
import './letters.css';

/* Official Correspondence (owner, 23 Dec 2026, with his file Official_Correspondence.html and the 12 letter drafts: "Approved,
   build it"): his form of employee letters and notices, shown in a frame (public/official-correspondence.html). The wording of
   the letters is in that file. This page gives it the employee of an Employee ID from Employee Master.
   Letters, replies and withdrawals are kept in HR Pulse since 2 Jan 2027 (server/letters.mjs; owner: bulk letters and the history of
   every employee, docs/Official-Correspondence-Bulk-And-History-Preview.html, "Yes, build it"). Only the single form's own drafts
   stay in the browser. */

type Row={employeeId:string;name:string;region:string;site:string;department:string;designation:string;contact:string;email:string;status:string;
 source?:string;sourceValues?:Record<string,string>};
export type LetterEmployee={id:string;name:string;designation:string;department:string;location:string;siteName:string;dateOfJoining:string;
 address:string;email:string;mobile:string;salutation?:string};
type Store={history(id:string):Promise<PersonView>;letter(id:string):Promise<Letter>;issue(input:Record<string,unknown>):Promise<{letter:Letter}>;
 reply(input:Record<string,unknown>):Promise<unknown>;withdraw(input:Record<string,unknown>):Promise<unknown>;emailed(input:Record<string,unknown>):Promise<unknown>};
declare global {interface Window {hrLetterEmployee?:(id:string)=>Promise<LetterEmployee|null>;hrLetters?:Store;hrLetterForm?:LetterForm}}

/** CMPL123 = CMLL123 = CML0123 = 123. */
const numberOf=(id:string)=>String(id||'').replace(/\D/g,'').replace(/^0+/,'');
const nameKey=(name:string)=>String(name||'').toLowerCase().replace(/[^a-z]/g,'');
const LEFT=/^(left|exited|terminated|absconded|inactive|resigned)$/i;
/** 25-06-2026 (as Employee Master writes a joining date) → 2026-06-25; anything else is left for HR to fill. */
const isoDate=(text:string)=>{const m=/^(\d{2})-(\d{2})-(\d{4})$/.exec(String(text||'').trim());return m?`${m[3]}-${m[2]}-${m[1]}`:'';};

export function letterEmployee(row:Row):LetterEmployee{
 const site=siteDisplayName(row.site||''),region=String(row.region||'').toUpperCase();
 const office=/nagpur|corporate/i.test(site)?'CO':/chandrapur|head office/i.test(site)?'HO':'';
 const location=office||(region==='NCL'||region==='WCL'?region:'');
 return {id:row.employeeId,name:row.name,designation:row.designation||'',department:row.department||'',location,siteName:office?'':site,
  dateOfJoining:isoDate(row.sourceValues?.JOININGDATE||''),address:row.sourceValues?.PERMANENTADDRESS||'',email:row.email||'',
  mobile:/^\d{10}$/.test(row.contact||'')?row.contact:'',...(/^(f|female)$/i.test((row.sourceValues?.GENDER||'').trim())?{salutation:'Ms.'}:{})};
}

/** The one person of the number in Employee Master, as the login may see it. Two people on one number, or nobody: null (HR types the details). */
export async function findLetterEmployee(grant:string,typed:string):Promise<LetterEmployee|null>{
 const number=numberOf(typed);if(!number)return null;
 for(const search of [...new Set([typed.trim(),`CMLL${number}`,number])]){
  const read=await api<{rows:Row[]}>(grant,`employee-master-register?${new URLSearchParams({site:'',search,page:'1'})}`);
  const rows=(read.rows||[]).filter(row=>row.source!=='trial'&&numberOf(row.employeeId)===number);
  if(!rows.length)continue;
  if(new Set(rows.map(row=>nameKey(row.name))).size>1)return null;
  return letterEmployee(rows.find(row=>!LEFT.test(String(row.status||'').trim()))||rows[0]);
 }
 return null;
}

const FORM='./official-correspondence.html',SANDBOX='allow-scripts allow-forms allow-modals allow-same-origin allow-downloads allow-popups allow-popups-to-escape-sandbox';
const formOf=(frame:HTMLIFrameElement|null)=>{try{return frame?.contentWindow?.hrLetterForm||null;}catch{return null;}};
/** The form of a frame once it has opened. */
async function ready(frame:()=>HTMLIFrameElement|null):Promise<LetterForm>{
 for(let i=0;i<300;i++){const form=formOf(frame());if(form)return form;await new Promise(next=>setTimeout(next,100));}
 throw new Error('The letter form did not open. Reload the page.');
}
type Tab='single'|'bulk'|'history'|'register';
type Waiting={key:string}&Record<string,unknown>;

export default function OfficialCorrespondence({grant}:{grant:string}){
 const[tab,setTab]=useState<Tab>('single'),[today,setToday]=useState(()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date()));
 const[person,setPerson]=useState({id:'',type:'',n:0}),[stamp,setStamp]=useState(0),[drafts,setDrafts]=useState(false),[second,setSecond]=useState(false);
 const[waiting,setWaiting]=useState<Waiting[]>([]),[sending,setSending]=useState(''),[note,setNote]=useState(''),[error,setError]=useState('');
 const single=useRef<HTMLIFrameElement>(null),maker=useRef<HTMLIFrameElement>(null);
 const changed=useCallback(()=>setStamp(n=>n+1),[]);
 // The second copy of the form, out of sight: bulk letters, printing and PDF never touch what is typed in the single form.
 const form=useCallback(()=>{setSecond(true);return ready(()=>maker.current);},[]);
 useEffect(()=>{
  const act1=(action:string)=>async(input:Record<string,unknown>)=>{const r=await act<never>(grant,{...input,action});changed();return r;};
  window.hrLetterEmployee=id=>findLetterEmployee(grant,id).catch(()=>null);
  window.hrLetters={history:async id=>{const r=await readPerson(grant,id);setToday(r.today);return r;},letter:id=>readLetter(grant,id),issue:act1('issue'),reply:act1('reply'),withdraw:act1('withdraw'),emailed:act1('emailed')};
  return()=>{delete window.hrLetterEmployee;delete window.hrLetters;};
 },[grant,changed]);
 const look=()=>{const found=formOf(single.current)?.localLetters()||[];setWaiting(found as Waiting[]);};
 async function send(){
  setError('');setNote('');let done=0;const held:{ref:string;employeeId:string;message:string}[]=[];
  try{
   for(let i=0;i<waiting.length;i+=5){
    setSending(`${i} of ${waiting.length}`);
    const r=await act<{done:string[];held:{key:string;ref:string;employeeId:string;message:string}[]}>(grant,{action:'import',letters:waiting.slice(i,i+5)},60000);
    formOf(single.current)?.markSent(r.done);done+=r.done.length;held.push(...r.held);
   }
   setNote(`${done} letter${done===1?'':'s'} of this PC ${done===1?'is':'are'} now in HR Pulse.${held.length?` Not sent: ${held.map(h=>`${h.ref||h.employeeId} (${h.message})`).join(' ')}`:''}`);
  }catch(e){setError(`${(e as Error).message} The letters already sent are safe; press the button again for the rest.`);}finally{setSending('');look();changed();}
 }
 const openPerson=(id:string,type='')=>{setPerson(p=>({id,type,n:p.n+1}));setTab('history');};
 const toSingle=async(work:(f:LetterForm)=>Promise<void>)=>{setTab('single');setError('');try{await work(await ready(()=>single.current));}catch(e){setError((e as Error).message);}};
 return <section className="lt-page shift-master" aria-label="Official Correspondence">
  <div className="mp-bar"><Pills label="Official Correspondence tabs" value={tab} onChange={value=>{setTab(value);setDrafts(false);setNote('');setError('');}} options={[{value:'single',label:'Single letter'},{value:'bulk',label:'Bulk letters'},{value:'history',label:'Employee history'},{value:'register',label:'Letter register'}]}/></div>
  {!!waiting.length&&<div className="lt-pc"><span><b>{waiting.length} letter{waiting.length===1?' was':'s were'} issued on this PC before</b> and can be seen only here.</span><button type="button" className="primary mp-add" disabled={!!sending} onClick={()=>void send()}>{sending?`Sending ${sending}`:'Send this PC’s letters to HR Pulse'}</button></div>}
  {note&&<p className="shift-success" role="status">{note}</p>}{error&&<p className="error" role="alert">{error}</p>}
  <div hidden={tab!=='single'}><p className="notice" role="note">Issued letters are saved in HR Pulse. “Save as draft” keeps the draft on this PC only.</p>
   <iframe ref={single} title="Official Correspondence" src={FORM} onLoad={look} style={{height:'calc(100dvh - 170px)',minHeight:600,width:'100%',border:0,display:'block'}} sandbox={SANDBOX}/></div>
  {second&&<iframe ref={maker} title="Letter maker" aria-hidden="true" tabIndex={-1} src={FORM} style={{position:'fixed',left:-2000,top:0,width:1200,height:900,border:0,visibility:'hidden'}} sandbox={SANDBOX}/>}
  <div hidden={tab!=='bulk'}><LetterBulk grant={grant} today={today} form={form} onIssued={changed} onPerson={openPerson} onDrafts={()=>{setDrafts(true);setTab('register');}}/></div>
  {tab==='history'&&<LetterHistory key={person.n} grant={grant} person={person.id} type={person.type} form={form} onChanged={changed} onSingle={id=>void toSingle(f=>f.openEmployee(id))}/>}
  {tab==='register'&&<LetterRegister grant={grant} stamp={stamp} show={drafts?'drafts':'with'} onPerson={openPerson} onChanged={changed} onPrepared={id=>void toSingle(async f=>f.openPrepared(await readLetter(grant,id)))}/>}
 </section>;
}
