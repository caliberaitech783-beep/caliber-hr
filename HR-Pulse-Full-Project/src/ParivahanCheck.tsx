import {useEffect,useRef,useState} from 'react';
import {Copy,ExternalLink,FileCheck2,ImagePlus,RefreshCw,ShieldCheck,X} from 'lucide-react';
import {api} from './api';
import {copyText} from './copyText';
import {checkedAt,type LicenceCheck} from './LicenceUpdate';

/* Checked on Parivahan, by hand and free (owner, 23 Dec 2026, docs/Parivahan-Check-Preview.html with seven questions and
   a suggested answer each: "Yes, build it"). HR opens Parivahan's DL Status page in a new tab, types the DL number, the
   date of birth and the captcha there, and records here what Parivahan showed, with a screenshot of the answer as proof.
   HR Pulse never opens Parivahan by itself, never types its captcha and never reads its page. A check only reads: it
   never changes the licence on record. Server: licence-update.mjs (action parivahan), licence-verify.mjs (record). */
export type ParivahanInfo={url:string;classes:string[];statuses:string[];dob:string;dobLabel:string;transport:boolean;last:LicenceCheck|null};
export type ParivahanPerson={id:string;code:string;name:string;site:string;designation:string;dlNo:string;dlTillLabel:string};
export type ParivahanDone=LicenceCheck&{source?:string;sourceLabel?:string;shot?:string;due?:string;problem?:boolean;told?:number};
export const SHOT_MAX=2*1024*1024;
/** The state of a licence from its first two letters (JH02… → Jharkhand), as Sarathi's state list names it. */
const STATES:Record<string,string>={AN:'Andaman and Nicobar',AP:'Andhra Pradesh',AR:'Arunachal Pradesh',AS:'Assam',BR:'Bihar',CH:'Chandigarh',CG:'Chhattisgarh',DL:'Delhi',GA:'Goa',GJ:'Gujarat',HR:'Haryana',HP:'Himachal Pradesh',JK:'Jammu and Kashmir',JH:'Jharkhand',KA:'Karnataka',KL:'Kerala',LA:'Ladakh',LD:'Lakshadweep',MP:'Madhya Pradesh',MH:'Maharashtra',MN:'Manipur',ML:'Meghalaya',MZ:'Mizoram',NL:'Nagaland',OD:'Odisha',OR:'Odisha',PY:'Pondicherry',PB:'Punjab',RJ:'Rajasthan',SK:'Sikkim',TN:'Tamil Nadu',TG:'Telangana',TS:'Telangana',TR:'Tripura',DD:'UT of DNH and DD',DN:'UT of DNH and DD',UP:'Uttar Pradesh',UK:'Uttarakhand',UA:'Uttarakhand',WB:'West Bengal'};
const prefixOf=(dlNo:string)=>String(dlNo||'').replace(/[^A-Za-z0-9]/g,'').slice(0,2).toUpperCase();
export const dlState=(dlNo:string)=>STATES[prefixOf(dlNo)]||'';
/** Sarathi's own code of the state (its state list), where it differs from the DL number's two letters. */
const SARATHI_CODE:Record<string,string>={OR:'OD',TS:'TG',UA:'UK',DN:'DD'};
export const sarathiState=(dlNo:string)=>{const p=prefixOf(dlNo);return STATES[p]?SARATHI_CODE[p]||p:'';};
/* Sarathi takes the state chosen by a form posted to it (checked 24 Dec 2026 from hrpulse.cmll.in), so the button opens Sarathi
   on the licence's state. DL Search itself cannot be linked to: Sarathi answers 403 unless it is clicked in its own menu. */
const SARATHI_STATE_POST='https://sarathi.parivahan.gov.in/sarathiservice/stateSelectBean.do';
const dmy=(iso?:string)=>iso&&/^\d{4}-\d{2}-\d{2}$/.test(iso)?iso.split('-').reverse().join('-'):'';

/** Opens the screenshot kept with a check in a new tab. */
export async function openShot(grant:string,check:string){
  const file=await api<{mime:string;name:string;data:string}>(grant,'licence-updates?shot='+encodeURIComponent(check));
  const bytes=Uint8Array.from(atob(file.data),char=>char.charCodeAt(0));
  const url=URL.createObjectURL(new Blob([bytes],{type:file.mime}));
  window.open(url,'_blank','noopener');window.setTimeout(()=>URL.revokeObjectURL(url),60_000);
}

/** What the last check says, with who made it, where and when. */
export function CheckSaid({grant,check}:{grant:string;check:ParivahanDone}){
  const [problem,setProblem]=useState('');
  return <div className={'dash-lic-res '+check.tone} role="status"><b>{check.word}</b>{(check.notes||[]).map(note=><span key={note}>{note}</span>)}
    {check.at&&<small>{check.sourceLabel?`${check.sourceLabel} · `:''}Checked {checkedAt(check.at)}{check.by?` · ${check.by}`:''}{check.dlNo?` · DL ${check.dlNo}`:''}{check.due?` · due again ${dmy(check.due)}`:''}{check.reused?' · checked recently, not charged again':''}</small>}
    {check.shot&&<button type="button" className="pv-shotbtn" onClick={()=>{setProblem('');openShot(grant,check.shot||'').catch(error=>setProblem((error as Error).message));}}><FileCheck2 aria-hidden="true"/>Screenshot of Parivahan's answer</button>}
    {check.problem&&<small>{check.told?`The site's PM and the RHR were told on CMLLHRBOT (${check.told}).`:'Nobody could be told on Telegram: tell the site\'s PM and the RHR yourself.'}</small>}
    {problem&&<small className="error">{problem}</small>}</div>;
}

/** The form: copy, open Parivahan, the screenshot, what Parivahan showed, Save check. */
export function ParivahanForm({grant,person,info,onSaved}:{grant:string;person:ParivahanPerson;info:ParivahanInfo;onSaved:(check:ParivahanDone)=>void}){
  const [found,setFound]=useState(true),[name,setName]=useState(''),[status,setStatus]=useState('Active'),[till,setTill]=useState(''),[tillTransport,setTillTransport]=useState('');
  const [classes,setClasses]=useState<Set<string>>(new Set()),[file,setFile]=useState<{name:string;data:string;size:number}|null>(null),[copied,setCopied]=useState('');
  const [busy,setBusy]=useState(false),[problem,setProblem]=useState(''),[done,setDone]=useState<ParivahanDone|null>(null),input=useRef<HTMLInputElement>(null);
  useEffect(()=>{setFound(true);setName('');setStatus('Active');setTill('');setTillTransport('');setClasses(new Set());setFile(null);setDone(null);setProblem('');},[person.id]);
  const copy=async(what:'dl'|'dob')=>{const text=what==='dl'?person.dlNo.replace(/\s+/g,''):info.dobLabel;
    setProblem('');
    if(await copyText(text)){setCopied(what);window.setTimeout(()=>setCopied(''),1500);}else setProblem(`Copy did not work here: type ${text} on Parivahan.`);};
  function take(picked:File|null|undefined){
    setProblem('');
    if(!picked)return;
    if(!/^(image\/png|image\/jpeg|application\/pdf)$/.test(picked.type))return setProblem('The screenshot must be a PNG, JPEG or PDF.');
    if(picked.size>SHOT_MAX)return setProblem('The screenshot is larger than 2 MB. Crop it to Parivahan\'s answer.');
    const reader=new FileReader();
    reader.onload=()=>setFile({name:picked.name||'parivahan-answer.png',data:String(reader.result||'').replace(/^data:[^,]*,/,''),size:picked.size});
    reader.onerror=()=>setProblem('The screenshot could not be read. Add it again.');
    reader.readAsDataURL(picked);
  }
  async function save(){
    setProblem('');
    if(!file)return setProblem('Add the screenshot of Parivahan\'s answer: it is the proof of the check.');
    if(found){
      if(!name.trim())return setProblem('Type the name as Parivahan shows it.');
      if(!till&&!tillTransport)return setProblem('Type the valid upto date Parivahan shows (non-transport, transport, or both).');
      if(!classes.size)return setProblem('Tick the vehicle classes Parivahan shows.');
    }
    setBusy(true);
    try{const out=await api<ParivahanDone>(grant,'licence-updates','POST',{action:'parivahan',person:person.id,found,name:name.trim(),status,till,tillTransport,classes:[...classes],file:{name:file.name,data:file.data}},60_000);
      setDone(out);onSaved(out);}
    catch(error){setProblem((error as Error).message);}finally{setBusy(false);}
  }
  if(!info.dob)return <p className="dash-note">No date of birth is on record, and Parivahan asks for it. Enter it in Employee Master › Edit, then check this licence.</p>;
  if(!person.dlNo)return <p className="dash-note">No DL number is on record. Enter it with Update licence, then check it on Parivahan.</p>;
  return <div className="pv" role="group" aria-label="Check on Parivahan" onPaste={event=>{const one=event.clipboardData?.files?.[0];if(one){event.preventDefault();take(one);}}}>
    <p className="pv-rec">On record: DL <b>{person.dlNo}</b> · born <b>{info.dobLabel}</b> · valid upto <b>{person.dlTillLabel||'not entered'}</b> · {info.transport?'heavy vehicle: a transport class is needed':'no transport class needed'}</p>
    <div className="pv-steps">
      <button type="button" onClick={()=>void copy('dl')}><Copy aria-hidden="true"/>{copied==='dl'?'Copied':'Copy DL number'}</button>
      <button type="button" onClick={()=>void copy('dob')}><Copy aria-hidden="true"/>{copied==='dob'?'Copied':'Copy date of birth'}</button>
      {sarathiState(person.dlNo)
        ?<form method="post" action={SARATHI_STATE_POST} target="_blank" rel="noopener" className="pv-open-form"><input type="hidden" name="stName" value={sarathiState(person.dlNo)}/>
          <button type="submit" className="pv-open"><ExternalLink aria-hidden="true"/>Open Sarathi · {dlState(person.dlNo)}</button></form>
        :<a className="pv-open" href={info.url} target="_blank" rel="noopener noreferrer"><ExternalLink aria-hidden="true"/>Open Parivahan Sarathi</a>}
    </div>
    <ol className="dash-note pv-how">
      <li>{dlState(person.dlNo)?<>Sarathi opens on <b>{dlState(person.dlNo)}</b> (close its notice with ✕ if one shows).</>:<>On Sarathi, choose the state of the licence (its first two letters).</>}</li>
      <li>In the menu, open <b>Others › DL Search</b>. Sarathi asks a mobile number and its OTP once: use your own office mobile.</li>
      <li>Paste the DL number and the date of birth, type the captcha and search.</li>
      <li>Take a screenshot of the answer (Windows: Win + Shift + S) and paste it here.</li>
    </ol>
    <div className={'pv-drop'+(file?' on':'')} onDragOver={event=>event.preventDefault()} onDrop={event=>{event.preventDefault();take(event.dataTransfer?.files?.[0]);}}>
      {file?<span><FileCheck2 aria-hidden="true"/>{file.name} · {Math.max(1,Math.round(file.size/1024))} KB · kept as proof</span>:<span><ImagePlus aria-hidden="true"/>Paste (Ctrl + V), drop or choose the screenshot of Parivahan's answer</span>}
      <button type="button" onClick={()=>input.current?.click()}>{file?'Change':'Choose file'}</button>
      {file&&<button type="button" aria-label="Remove the screenshot" onClick={()=>setFile(null)}><X aria-hidden="true"/></button>}
      <input ref={input} type="file" hidden aria-label="Screenshot of Parivahan's answer" accept="image/png,image/jpeg,application/pdf" onChange={event=>{take(event.target.files?.[0]);event.target.value='';}}/>
    </div>
    <label className="pv-tick"><input type="checkbox" checked={found} onChange={event=>setFound(event.target.checked)}/>Parivahan found the licence</label>
    {found&&<div className="pv-grid">
      <label>Name as on Parivahan<input value={name} maxLength={80} onChange={event=>setName(event.target.value.toUpperCase())}/></label>
      <label>Status<select value={status} onChange={event=>setStatus(event.target.value)}>{info.statuses.map(one=><option key={one}>{one}</option>)}</select></label>
      <label>Non-transport valid upto<input type="date" value={till} onChange={event=>setTill(event.target.value)}/></label>
      <label>Transport valid upto{info.transport?'':' (blank if none)'}<input type="date" value={tillTransport} onChange={event=>setTillTransport(event.target.value)}/></label>
      <fieldset className="pv-classes"><legend>Vehicle classes</legend>{info.classes.map(one=><label key={one}><input type="checkbox" checked={classes.has(one)} onChange={event=>setClasses(current=>{const next=new Set(current);if(event.target.checked)next.add(one);else next.delete(one);return next;})}/>{one==='TRANS'?'Trans':one==='OTHER'?'Other':one}</label>)}</fieldset>
    </div>}
    <div className="pv-save"><button type="button" className="dash-lic-go" disabled={busy} onClick={()=>void save()}>{busy?<RefreshCw className="spin" aria-hidden="true"/>:<ShieldCheck aria-hidden="true"/>}{busy?'Saving…':'Save check'}</button>
      <span>It only records what Parivahan showed: nothing on record is changed.</span></div>
    {done&&<CheckSaid grant={grant} check={done}/>}
    {problem&&<p className="error" role="alert">{problem}</p>}
  </div>;
}

/** The box opened from the Parivahan check list: reads the person, then the form. */
export default function ParivahanBox({grant,person,onClose,onSaved}:{grant:string;person:string;onClose:()=>void;onSaved:(person:string,check:ParivahanDone)=>void}){
  const [view,setView]=useState<{person:ParivahanPerson;parivahan:ParivahanInfo}|null>(null),[problem,setProblem]=useState(''),box=useRef<HTMLElement>(null);
  useEffect(()=>{let live=true;setView(null);setProblem('');
    api<{person:ParivahanPerson;parivahan:ParivahanInfo}>(grant,'licence-updates?person='+encodeURIComponent(person)).then(out=>{if(live)setView(out);}).catch(error=>{if(live)setProblem((error as Error).message);});
    box.current?.scrollIntoView?.({block:'nearest'});return()=>{live=false;};},[grant,person]);
  return <section ref={box} className="dash-lic" aria-label="Check on Parivahan">
    <h4><ShieldCheck aria-hidden="true"/>Check on Parivahan{view?` · ${view.person.code} ${view.person.name}`:''}<button type="button" className="sq" aria-label="Close check on Parivahan" onClick={onClose}><X aria-hidden="true"/></button></h4>
    {!view&&!problem&&<p role="status">Reading the licence on record…</p>}
    {view&&<><p className="dash-lic-now">{[view.person.designation,view.person.site].filter(Boolean).join(' · ')}</p>
      {view.parivahan.last&&<CheckSaid grant={grant} check={view.parivahan.last}/>}
      <ParivahanForm grant={grant} person={view.person} info={view.parivahan} onSaved={check=>onSaved(person,check)}/></>}
    {problem&&<p className="error" role="alert">{problem}</p>}
  </section>;
}
