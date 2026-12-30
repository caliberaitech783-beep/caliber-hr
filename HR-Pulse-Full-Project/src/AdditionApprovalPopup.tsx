import {useEffect,useMemo,useRef,useState} from 'react';
import {matchesSmartSearch} from '../server/smart-search.mjs';
import {api} from './api';
import {employeeLine,myTurn,trialLine,type AdditionApproval,type Line,type Tab,type WaitingTrial} from './approvalLines';
import {SortableHeader,useTableSort} from './sorting/SortableHeader';
import {RejectKindChoice,type RejectKind} from './CandidateGate';
import './addition-popup.css';
import './approval-popup.css';
export {myTurn,otpTurn,roleTitle,type AdditionApproval} from './approvalLines';

/* Owner, 20 Nov 2026: whoever's turn it is on an employee addition (Site HR → PM / HOD → Office HR → Regional HR →
   Directors) gets this pop-up when they open Caliber HR and can Approve / Reject here.
   Owner, 14 Dec 2026 ("Yes, build as shown"): one list with name, department, designation and reference, a tick box first on
   each line, approve or reject all ticked names together, one Directors' OTP for all ticked employees, and the vehicle
   trial forms of the Driver Trainer, PM, Office HR, Regional HR and the Directors in the same pop-up. */
type View={t:'person'|'ok'|'no'|'otp';lines:Line[]};
const POLL_MS=120_000,OTP_MAX=40,FILE_MAX=3*1024*1024;
const seenKey='hr-addition-popup-seen';
const readSeen=():string[]=>{try{return JSON.parse(sessionStorage.getItem(seenKey)||'[]');}catch{return [];}};
const writeSeen=(ids:string[])=>{try{sessionStorage.setItem(seenKey,JSON.stringify(ids));}catch{/* private window */}};
const clock=(at?:string)=>at?new Date(at).toLocaleTimeString('en-IN',{timeZone:'Asia/Kolkata',hour:'2-digit',minute:'2-digit',hour12:false}):'';
const initials=(name:string)=>name.split(/\s+/).filter(Boolean).slice(0,2).map(word=>word[0].toUpperCase()).join('');
const people=(lines:Line[])=>lines.length===1?lines[0].name:`${lines.length} people`;
const unique=(values:string[])=>[...new Set(values.filter(Boolean))].sort((a,b)=>a.localeCompare(b));
const groupKey=(lines:Line[])=>lines.map(line=>line.id).sort().join();
const readFile=(file:File)=>new Promise<{name:string;mime:string;data:string}>((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve({name:file.name,mime:file.type,data:String(reader.result).split(',')[1]||''});reader.onerror=()=>reject(new Error('The result file could not be read. Choose it again.'));reader.readAsDataURL(file);});
const sortValue=(line:Line,key:string):unknown=>key==='waiting'?line.days:key==='step'?line.at:line[key as 'name'|'department'|'designation'|'reference'|'site'];

type Props={grant:string;actor:string;
 /** the login has Approval Management (new employees) / Employee Master (vehicle trials) */
 employees?:boolean;trials?:boolean;onOpenApprovals?:(id:string)=>void;onOpenTrials?:()=>void};
export default function AdditionApprovalPopup({grant,actor,employees=true,trials=false,onOpenApprovals,onOpenTrials}:Props){
 const[lines,setLines]=useState<Line[]>([]),[open,setOpen]=useState(false),[chosenTab,setTab]=useState<Tab>('e');
 const[ticked,setTicked]=useState<Set<string>>(new Set()),[query,setQuery]=useState(''),[site,setSite]=useState(''),[department,setDepartment]=useState(''),[designation,setDesignation]=useState('');
 const[view,setView]=useState<View|null>(null),[busy,setBusy]=useState(''),[done,setDone]=useState(''),[error,setError]=useState(''),[problem,setProblem]=useState('');
 const[reason,setReason]=useState(''),[saidNo,setSaidNo]=useState<string[]>([]),[allYes,setAllYes]=useState(false),[files,setFiles]=useState<Record<string,File>>({});
 /* Owner, 5 Dec 2026 ("it prints the wrong OTP"): the box holds only what was typed for the names shown above it. It is
    emptied when a new OTP is sent, when the OTP is refused or accepted, when the names leave the list and when it is closed. */
 const[otp,setOtp]=useState(''),[otpNote,setOtpNote]=useState('');
 const held=useRef<{e:Line[];t:Line[]}>({e:[],t:[]}),decided=useRef(new Set<string>()),groupSent=useRef<{names:string;till:string}|null>(null),picker=useRef<HTMLInputElement>(null),pickFor=useRef('');

 async function load(){
  if(!actor)return;
  const [additions,forms]=await Promise.allSettled([
   employees?api<AdditionApproval[]>(grant,'approvals'):Promise.resolve([]),
   trials?api<{rows?:WaitingTrial[]}>(grant,'telegram/trial-awaiting'):Promise.resolve({rows:[]}),
  ]);
  /* a list that could not be read keeps what it showed */
  if(additions.status==='fulfilled'&&Array.isArray(additions.value))held.current.e=additions.value.filter(row=>myTurn(row,actor)).map(row=>employeeLine(row,actor));
  if(forms.status==='fulfilled')held.current.t=(forms.value?.rows||[]).map(trialLine);
  const all=[...held.current.e,...held.current.t].filter(line=>!decided.current.has(line.key)).sort((a,b)=>a.since.localeCompare(b.since));
  const keys=new Set(all.map(line=>line.key)),seen=readSeen();
  setLines(all);
  setTicked(current=>[...current].every(key=>keys.has(key))?current:new Set([...current].filter(key=>keys.has(key))));
  setView(current=>current&&!current.lines.some(line=>keys.has(line.key))?null:current);
  if(all.some(line=>!seen.includes(line.key)))setOpen(true);
 }
 useEffect(()=>{void load();const timer=window.setInterval(()=>{if(document.visibilityState!=='hidden')void load();},POLL_MS);return()=>window.clearInterval(timer);},[grant,actor,employees,trials]);
 useEffect(()=>{setProblem('');if(!view){setOtp('');setOtpNote('');}},[view]);
 useEffect(()=>{
  if(!view||busy)return;
  const key=(event:KeyboardEvent)=>{if(event.key==='Escape')setView(null);};
  window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key);
 },[view,busy]);

 const count=(tab:Tab)=>lines.filter(line=>line.tab===tab).length;
 const tabs=([['e','New employees'],['o',"Waiting for Directors' OTP"],['r',count('t')?'Trial results to give':'Vehicle trials'],['t','Vehicle trials']] as [Tab,string][]).filter(([key])=>count(key)>0);
 const tab:Tab=tabs.some(([key])=>key===chosenTab)?chosenTab:tabs[0]?.[0]||'e';
 const inTab=useMemo(()=>lines.filter(line=>line.tab===tab),[lines,tab]);
 const shown=useMemo(()=>{
  return inTab.filter(line=>matchesSmartSearch(query,line.name,line.code,line.reference,line.designation)&&(!site||line.site===site)&&(!department||line.department===department)&&(!designation||line.designation===designation));
 },[inTab,query,site,department,designation]);
 const {sorted,sort,onSort}=useTableSort(shown,sortValue);
 const canTick=(line:Line)=>line.tab!=='r'||!!files[line.key];
 const tickable=sorted.filter(canTick).slice(0,tab==='o'?OTP_MAX:undefined);
 const picked=inTab.filter(line=>ticked.has(line.key)),allTicked=tickable.length>0&&tickable.every(line=>ticked.has(line.key));
 const yes=tab==='r'?'Pass':'Approve',no=tab==='r'?'Fail':'Reject';

 /* Owner, 30 Dec 2026: a Reject is "Send back for correction" or "Reject the candidate" (blocked 3 months, then the Directors' OTP); a FAIL always blocks. */
 const[rejectKind,setRejectKind]=useState<RejectKind>('correction');
 function show(next:View){setRejectKind('correction');setReason('');setSaidNo([]);setAllYes(false);setOtp('');setOtpNote('');setError('');setView(next);}
 function changeTab(next:Tab){setTab(next);setQuery('');setSite('');setDepartment('');setDesignation('');setTicked(new Set());setDone('');setError('');}
 function later(){writeSeen([...new Set([...readSeen(),...lines.map(line=>line.key)])]);setView(null);setDone('');setError('');setOpen(false);}
 function tick(line:Line,on:boolean){
  if(on&&tab==='o'&&picked.length>=OTP_MAX){setError(`One OTP can cover up to ${OTP_MAX} employees.`);return;}
  setError('');setDone('');
  setTicked(current=>{const next=new Set(current);if(on)next.add(line.key);else next.delete(line.key);return next;});
 }
 function tickAll(on:boolean){
  setDone('');setError(on&&tab==='o'&&sorted.length>OTP_MAX?`One OTP can cover up to ${OTP_MAX} employees: the first ${OTP_MAX} are ticked.`:'');
  setTicked(on?new Set(tickable.map(line=>line.key)):new Set());
 }
 function finish(finished:Line[],message:string,failures:string[]){
  const gone=new Set(finished.map(line=>line.key));gone.forEach(key=>decided.current.add(key));
  setLines(current=>current.filter(line=>!gone.has(line.key)));
  setTicked(current=>new Set([...current].filter(key=>!gone.has(key))));
  setView(null);setDone(finished.length?message:'');setError(failures.length?`Not saved: ${failures.join('; ')}`:'');
 }
 function chooseFile(line:Line){pickFor.current=line.key;picker.current?.click();}
 function addFile(file?:File){
  const line=lines.find(item=>item.key===pickFor.current);if(!file||!line)return;
  setDone('');
  if(!/^(application\/pdf|image\/jpeg|image\/png)$/.test(file.type)){setError('Choose a PDF, JPG or PNG file.');return;}
  if(file.size>FILE_MAX){setError('Choose a result file up to 3 MB.');return;}
  setFiles(current=>({...current,[line.key]:file}));setError('');setDone(`${line.name}: result file "${file.name}" added. Now press Pass or Fail.`);
 }

 async function decide(chosen:Line[],approved:boolean){
  const note=reason.trim();
  if(!approved&&!note){setProblem('Write the reason first.');return;}
  const several=chosen.filter(line=>line.tab==='r'&&line.trainers.length>1);
  if(approved&&several.length&&!allYes){setProblem('PASS needs a Yes from every Driver Trainer. Tick the box to confirm it.');return;}
  if(!approved&&several.some(line=>!line.trainers.some(name=>saidNo.includes(name)))){setProblem('Choose which Driver Trainer said No.');return;}
  setProblem('');setDone('');setError('');setBusy('Saving…');
  const finished:Line[]=[],failures:string[]=[];let otpSent=false,n=0;
  const oneByOne=chosen.filter(line=>line.tab!=='t'),forms=chosen.filter(line=>line.tab==='t');
  try{
   for(const line of oneByOne){
    n++;if(oneByOne.length>1)setBusy(`Saving ${n} of ${oneByOne.length}…`);
    try{
     if(line.tab==='r')await api(grant,'telegram/trial-popup-result','POST',{formNo:line.id,result:approved?'PASS':'FAIL',reason:note,allYes:approved&&allYes,no:approved?[]:saidNo,file:await readFile(files[line.key])},90_000);
     else{
      const out=await api<{otpSentTo?:string[]}>(grant,`approvals/${line.id}/decision`,'POST',{version:line.version,decision:approved?'APPROVED':'REJECTED',comments:note,...(approved?{}:{rejectKind})});
      if(out?.otpSentTo)otpSent=true;
     }
     finished.push(line);
    }catch(cause){failures.push(`${line.name} – ${(cause as Error).message}`);}
   }
   for(const role of unique(forms.map(line=>line.role||''))){
    const group=forms.filter(line=>line.role===role);
    for(let from=0;from<group.length;from+=100){   /* the server takes 100 forms at a time */
     const part=group.slice(from,from+100);
     try{await api(grant,'telegram/trial-decide','POST',{reviewer:role,formNos:part.map(line=>line.id),approved,note,...(approved?{}:{rejectKind})},90_000);finished.push(...part);}
     catch(cause){failures.push(`${part.map(line=>line.name).join(', ')} – ${(cause as Error).message}`);}
    }
   }
   const trainer=tab==='r',next=unique(finished.map(line=>line.next)).join(' / ');
   finish(finished,!approved?`${people(finished)}: ${trainer?'marked Fail. Blocked: taken again only with the Directors\' or Regional HR\'s OTP':rejectKind==='candidate'?'candidate rejected. Blocked: taken again only with the Directors\' or Regional HR\'s OTP':'sent back for correction, not blocked'}. The reason was sent to Site HR.`
    :otpSent?`${people(finished)}: approved. The Directors got Approve / Reject with an OTP on Telegram. If none of them can approve, use "Waiting for Directors' OTP".`
    :`${people(finished)}: ${trainer?'passed':'approved'}, ${next}.`,failures);
   await load();
  }finally{setBusy('');}
 }

 /* The Directors' OTP: one employee has an OTP of its own, several ticked together get one OTP for all (employeeGroupOtp in server/service.mjs). */
 async function sendOtp(chosen:Line[]){
  setOtp('');setOtpNote('');setProblem('');setBusy('Sending…');
  try{
   const one=chosen.length===1;
   const out=await api<{sentTo?:string[];expires?:string}>(grant,one?`approvals/${chosen[0].id}/otp`:'approvals/employees/otp','POST',one?{}:{ids:chosen.map(line=>line.id)});
   groupSent.current=one?null:{names:groupKey(chosen),till:out?.expires||''};
   setOtpNote(`New OTP sent to the Directors (${out?.sentTo?.join(' / ')||'none linked'}). Any earlier OTP no longer works.${out?.expires?` Valid till ${clock(out.expires)} IST.`:''}`);
  }catch(cause){setProblem((cause as Error).message);}finally{setBusy('');}
 }
 function askOtp(chosen:Line[]){
  show({t:'otp',lines:chosen});
  if(chosen.length===1)return;   /* the Directors already have the OTP of this one employee */
  const sent=groupSent.current;
  if(sent?.names===groupKey(chosen)&&new Date(sent.till).getTime()>Date.now())setOtpNote(`The OTP for these employees was already sent. Valid till ${clock(sent.till)} IST.`);
  else void sendOtp(chosen);
 }
 async function enterOtp(chosen:Line[]){
  if(otp.length!==6){setProblem('Enter all 6 digits.');return;}
  setProblem('');setBusy('Checking…');
  try{
   const one=chosen.length===1;
   const out=await api<{approved?:string[];skipped?:string[]}>(grant,one?`approvals/${chosen[0].id}/otp-verify`:'approvals/employees/otp-verify','POST',one?{otp}:{ids:chosen.map(line=>line.id),otp});
   const finished=one||!out?.approved?chosen:chosen.filter(line=>out.approved!.includes(line.id));
   groupSent.current=null;
   finish(finished,`${people(finished)}: Directors' OTP accepted, now Active.${out?.skipped?.length?` Not changed, already decided or sent a newer OTP: ${out.skipped.join(', ')}.`:''}`,[]);
   await load();
  }catch(cause){setProblem((cause as Error).message);}finally{setOtp('');setBusy('');}
 }

 if(!lines.length&&!done&&!error)return null;
 if(!open)return lines.length?<button type="button" className="addition-popup-chip" onClick={()=>setOpen(true)}>👤 {lines.length} approval{lines.length===1?'':'s'} waiting for you</button>:null;

 const late=lines.filter(line=>line.days>2).length,roles=unique(lines.map(line=>line.me.replace(/^Directors.*/,'Director'))).join(' and ');
 const act=(line:Line)=>tab==='o'?askOtp([line]):show({t:'ok',lines:[line]});
 const filter=(label:string,value:string,set:(value:string)=>void,key:'site'|'department'|'designation',all:string)=><select aria-label={label} value={value} onChange={event=>{set(event.target.value);setTicked(new Set());}}><option value="">{all}</option>{unique(inTab.map(line=>line[key])).map(item=><option key={item}>{item}</option>)}</select>;
 const head=(label:string,key:string)=><SortableHeader label={label} sortKey={key} sort={sort} onSort={onSort}/>;
 const nameList=(chosen:Line[])=><ul>{chosen.map(line=><li key={line.key}><b>{line.name}</b><span className="apv-sub">{[line.designation,line.site].filter(Boolean).join(', ')}</span></li>)}</ul>;
 const details=(items:[string,string][])=><dl>{items.filter(([,value])=>value).map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>;

 function person(line:Line){
  const openForm=line.role?onOpenTrials:onOpenApprovals;
  return <div className="apv-panel" role="dialog" aria-label={line.name}>
   <div className="apv-ph"><span className="apv-av" aria-hidden="true">{initials(line.name)}</span><div><h2>{line.name}</h2><span className="apv-sub">{line.code}</span></div><button type="button" className="apv-x" aria-label="Close details" autoFocus onClick={()=>setView(null)}>×</button></div>
   <div className="apv-pb">
    <h3>Job</h3>{details([['Department',line.department],['Designation',line.designation],['Site',line.site],['Vehicle',line.vehicle],['Experience',line.experience&&`${line.experience} years`],...line.job])}
    <h3>Reference</h3>{line.reference||line.referenceType?details([['Reference name',line.reference],['Reference type',line.referenceType]]):<p>No reference was entered.</p>}
    <h3>Personal</h3>{details(line.personal)}
    <h3>{line.role?'Documents seen by Site HR':'Documents uploaded'}</h3>{line.papers.length?<p className="apv-papers">{line.papers.map(name=><span className="apv-chip good" key={name}>{name}</span>)}</p>:<p>None.</p>}
    <h3>Approval route</h3><ol>{line.steps.map((step,index)=><li key={index} className={index<line.at?'d':index===line.at?'c':''}><i>{index<line.at?'✓':index+1}</i><span><b>{step}</b><span className="apv-sub">{index===line.at?'Waiting now':index>line.at?'Not reached yet':index===0?`Sent by ${line.sentBy||'Site HR'}`:'Done'}</span></span></li>)}</ol>
   </div>
   <div className="apv-pf">{openForm&&<button type="button" className="apv-btn" onClick={()=>{later();openForm(line.id);}}>Open full form</button>}<span className="apv-sp"/>
    {tab!=='o'&&canTick(line)&&<button type="button" className="apv-btn no" onClick={()=>show({t:'no',lines:[line]})}>{no}</button>}
    {canTick(line)?<button type="button" className="apv-btn pri" onClick={()=>act(line)}>{tab==='o'?'Enter OTP':yes}</button>:<button type="button" className="apv-btn" onClick={()=>chooseFile(line)}>Upload result</button>}</div>
  </div>;
 }
 function otpBox(chosen:Line[]){
  const one=chosen.length===1;
  return <div className="apv-box" role="dialog" aria-label="Directors' OTP">
   <h2>Directors' OTP for {one?'1 employee':`${chosen.length} employees`}</h2>{nameList(chosen)}
   <p>{one?'The Directors have the OTP of this employee on Telegram. Ask any one Director for it, or press Resend OTP for a new one.':'The Directors get one Telegram message with these names and one OTP. Ask any one Director for it.'} It is valid for 15 minutes.</p>
   {otpNote&&<p className="apv-note ok" role="status">{otpNote}</p>}
   <label>OTP from a Director<input className="apv-otp" inputMode="numeric" autoComplete="off" autoFocus name={`director-otp-${one?chosen[0].id:'group'}`} aria-describedby="apv-otp-help" maxLength={6} value={otp} onChange={event=>setOtp(event.target.value.replace(/\D/g,''))} onKeyDown={event=>{if(event.key==='Enter'&&!busy)void enterOtp(chosen);}}/></label>
   <p id="apv-otp-help" className="apv-help">Enter only the OTP of the newest Telegram message for <b>{one?`${chosen[0].name} (${chosen[0].code})`:`these ${chosen.length} employees`}</b>.</p>
   {problem&&<p className="apv-err" role="alert">{problem}</p>}
   <div className="apv-bf"><button type="button" className="apv-btn" disabled={!!busy} onClick={()=>setView(null)}>Cancel</button><button type="button" className="apv-btn" disabled={!!busy} onClick={()=>void sendOtp(chosen)}>Resend OTP</button><button type="button" className="apv-btn pri" disabled={!!busy||otp.length!==6} onClick={()=>void enterOtp(chosen)}>{busy||`Approve ${chosen.length}`}</button></div>
  </div>;
 }
 function confirmBox(chosen:Line[],ok:boolean){
  const one=chosen.length===1,word=ok?yes:no,trainers=unique(chosen.filter(line=>line.tab==='r'&&line.trainers.length>1).flatMap(line=>line.trainers));
  return <div className="apv-box" role="dialog" aria-label={`${word} ${one?chosen[0].name:`${chosen.length} people`}`}>
   <h2>{word} {one?'1 person':`${chosen.length} people`}?</h2>{nameList(chosen)}
   {ok?<p>After this, {one?'the form':'each form'}: <b>{unique(chosen.map(line=>line.next)).join(' / ')}</b>.</p>
    :<label>Reason (sent to Site HR)<textarea rows={3} autoFocus maxLength={chosen[0].role?300:2000} value={reason} onChange={event=>setReason(event.target.value)}/></label>}
   {!ok&&(tab==='r'?<p className="apv-help">A FAIL blocks the candidate at every site: a new trial needs the Directors' or Regional HR's OTP.</p>:<RejectKindChoice name="apv-reject-kind" value={rejectKind} onChange={setRejectKind} many={!one}/>)}
   {trainers.length>0&&(ok?<label className="apv-check"><input type="checkbox" checked={allYes} onChange={event=>setAllYes(event.target.checked)}/>Every Driver Trainer said Yes: {trainers.join(', ')}</label>
    :<fieldset><legend>Which Driver Trainer said No?</legend>{trainers.map(name=><label className="apv-check" key={name}><input type="checkbox" checked={saidNo.includes(name)} onChange={event=>setSaidNo(current=>event.target.checked?[...current,name]:current.filter(item=>item!==name))}/>{name}</label>)}</fieldset>)}
   {problem&&<p className="apv-err" role="alert">{problem}</p>}
   <div className="apv-bf"><button type="button" className="apv-btn" disabled={!!busy} onClick={()=>setView(null)}>Cancel</button><button type="button" className={`apv-btn ${ok?'pri':'no'}`} autoFocus={ok} disabled={!!busy} onClick={()=>void decide(chosen,ok)}>{busy||(!ok&&tab!=='r'?(rejectKind==='candidate'?`Reject and block ${chosen.length}`:`Send back ${chosen.length}`):`${word} ${chosen.length}`)}</button></div>
  </div>;
 }

 return <div className="apv">
  <div className="apv-pop" role="dialog" aria-modal="true" aria-labelledby="apv-title">
   <div className="apv-head"><div><h2 id="apv-title">Waiting for your approval</h2><p>{lines.length?<>You are approving as <b>{roles}</b>. {lines.length} waiting{late?`, ${late} for more than 2 days`:''}.</>:'Nothing else is waiting for you.'}</p></div><button type="button" className="apv-x" aria-label="Close" disabled={!!busy} onClick={later}>×</button></div>
   {tabs.length>0&&<div className="apv-tabs" role="tablist">{tabs.map(([key,label])=><button type="button" role="tab" key={key} aria-selected={key===tab} disabled={!!busy} onClick={()=>changeTab(key)}>{label}<b>{count(key)}</b></button>)}</div>}
   {inTab.length>0&&<div className="apv-tools"><input type="search" aria-label="Search" data-smart-search placeholder="Search name, ID, designation or reference" value={query} onChange={event=>{setQuery(event.target.value);setTicked(new Set());}}/>
    {filter('Site',site,setSite,'site','All sites')}{filter('Department',department,setDepartment,'department','All departments')}{filter('Designation',designation,setDesignation,'designation','All designations')}</div>}
   {done&&<p className="apv-note ok" role="status">{done}</p>}
   {error&&<p className="apv-note bad" role="alert">{error}</p>}
   {tab==='o'&&inTab.length>0&&<p className="apv-note info">A Director can approve these directly. If no Director is available, tick the employees, send one OTP for all of them, and enter it here.</p>}
   {tab==='r'&&inTab.length>0&&<p className="apv-note info">Upload the trial result file first. A candidate without it cannot be ticked.</p>}
   <input ref={picker} type="file" hidden accept="application/pdf,image/jpeg,image/png" aria-label="Trial result file" onChange={event=>{const file=event.target.files?.[0];event.target.value='';addFile(file);}}/>
   <div className="apv-list">{sorted.length?<table>
    <thead><tr><th><input type="checkbox" aria-label="Tick all shown" checked={allTicked} disabled={!tickable.length||!!busy} onChange={event=>tickAll(event.target.checked)}/></th>
     {head('Employee name','name')}{head('Department','department')}{head('Designation','designation')}{head('Reference','reference')}{head('Site','site')}{head('Approval step','step')}{head('Waiting','waiting')}<th aria-label="Actions"/></tr></thead>
    <tbody>{sorted.map(line=><tr key={line.key} className={ticked.has(line.key)?'on':''}>
     <td><input type="checkbox" aria-label={`Tick ${line.name}`} checked={ticked.has(line.key)} disabled={!canTick(line)||!!busy} onChange={event=>tick(line,event.target.checked)}/></td>
     <td><div className="apv-who"><span className="apv-av" aria-hidden="true">{initials(line.name)}</span><span><button type="button" onClick={()=>show({t:'person',lines:[line]})}>{line.name}</button><span className="apv-sub">{line.code}</span></span></div></td>
     <td data-l="Department">{line.department||'—'}</td>
     <td data-l="Designation">{line.designation||'—'}{line.vehicle&&<span className="apv-sub">{line.vehicle}{line.experience?`, ${line.experience} yrs`:''}</span>}</td>
     <td data-l="Reference">{line.reference||'—'}{line.referenceType&&<span className="apv-sub">{line.referenceType}</span>}</td>
     <td data-l="Site">{line.site||'—'}{line.sentBy&&<span className="apv-sub">Sent by {line.sentBy}</span>}</td>
     <td data-l="Approval step"><span className="apv-dots" aria-hidden="true">{line.steps.map((_,index)=><i key={index} className={index<line.at?'d':index===line.at?'c':''}/>)}</span><span className="apv-sub">Step {line.at+1} of {line.steps.length}: {line.steps[line.at]}</span></td>
     <td data-l="Waiting"><span className={`apv-chip ${line.days>2?'bad':line.days?'warn':''}`}>{line.days?`${line.days} day${line.days>1?'s':''}`:'Today'}</span></td>
     <td className="apv-a"><div className="apv-acts">{canTick(line)?<button type="button" className="apv-btn sm pri" aria-label={`${tab==='o'?'Enter OTP for':yes} ${line.name}`} disabled={!!busy} onClick={()=>act(line)}>{tab==='o'?'Enter OTP':yes}</button>
      :<button type="button" className="apv-btn sm" aria-label={`Upload result of ${line.name}`} disabled={!!busy} onClick={()=>chooseFile(line)}>Upload result</button>}<button type="button" className="apv-btn sm" aria-label={`View ${line.name}`} onClick={()=>show({t:'person',lines:[line]})}>View</button></div></td>
    </tr>)}</tbody></table>:<div className="apv-empty">{inTab.length?'No one matches this search.':'Nothing is waiting for you here.'}</div>}</div>
   <div className={`apv-foot${picked.length?' on':''}`}>{picked.length?<><b>{picked.length} ticked</b><button type="button" className="apv-link" onClick={()=>setTicked(new Set())}>Clear</button><span className="apv-sp"/>
     {tab!=='o'&&<button type="button" className="apv-btn no" disabled={!!busy} onClick={()=>show({t:'no',lines:picked})}>{no} {picked.length}</button>}
     <button type="button" className="apv-btn pri" disabled={!!busy} onClick={()=>tab==='o'?askOtp(picked):show({t:'ok',lines:picked})}>{tab!=='o'?`${yes} ${picked.length}`:picked.length===1?'Enter OTP for 1':`Send one OTP for ${picked.length}`}</button></>
    :<><span>{inTab.length?`Tick one or more names to ${tab==='r'?'pass or fail':'approve'} them together.`:''}</span><span className="apv-sp"/><button type="button" className="apv-btn" onClick={later}>{lines.length?'Later':'Close'}</button></>}</div>
   {view&&<div className="apv-shade" onMouseDown={event=>{if(event.target===event.currentTarget&&view.t==='person')setView(null);}}>{view.t==='person'?person(view.lines[0]):view.t==='otp'?otpBox(view.lines):confirmBox(view.lines,view.t==='ok')}</div>}
  </div>
 </div>;
}
