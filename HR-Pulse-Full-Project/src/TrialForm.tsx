import TrialAadhaarHistory,{type TrialCheck} from './TrialAadhaarHistory';
import {matchesSmartSearch} from '../server/smart-search.mjs';
import FormInput from './BirthDateInput';
import {ageText} from './age';
import {lazy,Suspense,useEffect,useId,useRef,useState,type ReactNode} from 'react';
import {Camera,Printer,Save,Send,X} from 'lucide-react';
import {api,savedSession,type Profile} from './api';
import {AadhaarUpload} from './EmployeeLocation';
import './trial-form.css';
import {prepareTrialJoining,saveTrialHandoff,type TrialChecklistDocuments,type TrialHandoff} from './trialHandoff';
import type {JoiningDraft} from './joiningDrafts';
import type {Trial} from './trial-workflow-preview/records';
import {departmentStructureFor} from './joiningDepartments';
import {companyRegions,pulseTrialSites,trialSitesByRegion} from './siteRights';
import {siteDisplayName} from './siteNames';
import {SortableHeader,useTableSort} from './sorting/SortableHeader';
import {siteChoices} from './offeredSites';
export {pulseTrialSites};

const TrialWorkflowPreview=lazy(()=>import('./trial-workflow-preview/TrialWorkflowPreview'));

/* Trial Joining Form – Driver & Operator. Mirrors Trial_Joining_Form_Driver_Operator.docx.
   Shown under Employee Master whenever the OB / COAL employee group is selected. */
export type TrialSelection={employeeGroup:'Corporate / HO'|'OB / COAL';company:string;region:string;site:string;department:string;subdepartment:string;designation:string};
const SELECTION_KEY='hrPulse.employeeSelection',COUNTER_KEY='hrPulse.trialForm.counter';
function trialDraftKey(){const p=savedSession()?.profile,owner=p?.actor||p?.username||p?.email;return 'hrPulse.trialForm'+(owner?'.'+encodeURIComponent(owner):'');}
export type TrialSnapshot={formNo:string;step:number;values:Record<string,string>;checks:Record<string,boolean>;photo:string;savedAt:number};
export type TrialDraft=TrialSnapshot&{name:string;site:string;company:string;department:string};
export function listTrialDrafts():TrialDraft[]{try{const list=JSON.parse(localStorage.getItem(trialDraftKey()+'.drafts')||'[]');return Array.isArray(list)?list:[];}catch{return [];}}
function writeTrialDrafts(list:TrialDraft[]){try{localStorage.setItem(trialDraftKey()+'.drafts',JSON.stringify(list.slice(0,200)));}catch{/* storage full or unavailable */}}
export function upsertTrialDraft(draft:TrialDraft){writeTrialDrafts([draft,...listTrialDrafts().filter(d=>d.formNo!==draft.formNo)]);}
export function removeTrialDrafts(formNos:string[]){writeTrialDrafts(listTrialDrafts().filter(d=>!formNos.includes(d.formNo)));}
const companyShort:Record<string,string>={'Caliber Mining And Logistics Ltd':'CMLL','Caliber Mining And Logistics Ltd SCR JV':'CMPL SCR JV','KSR FREIGHT CARRIERS':'KSR','CHADDA TRADING COMPANY':'CHADDA TRADING CO.'};
const trialRegions=['WCL','NCL'];
const trialDepartments=['Driver','Operator'];
export const emptySelection:TrialSelection={employeeGroup:'Corporate / HO',company:'',region:'',site:'',department:'',subdepartment:'',designation:''};
export function loadSelection():TrialSelection{try{return {...emptySelection,...JSON.parse(localStorage.getItem(SELECTION_KEY)||sessionStorage.getItem(SELECTION_KEY)||'{}')};}catch{return emptySelection;}}
export function saveSelection(selection:TrialSelection){try{localStorage.setItem(SELECTION_KEY,JSON.stringify(selection));}catch{/* storage unavailable */}}
export const showsTrialForm=(selection:TrialSelection)=>selection.employeeGroup==='OB / COAL';
function fiscalYear(){const d=new Date(),start=d.getMonth()<3?d.getFullYear()-1:d.getFullYear();return `${start}-${String(start+1).slice(-2)}`;}
function nextFormNo(){let n=0;try{n=Number(localStorage.getItem(COUNTER_KEY)||0)+1;localStorage.setItem(COUNTER_KEY,String(n));}catch{n=Date.now()%10000;}return `TF/${fiscalYear()}/${String(n).padStart(3,'0')}`;}
/* The server's next number, moved past the numbers this browser's drafts already hold (a draft is kept by its number). */
function seriesNumber(next:string){const at=next.lastIndexOf('/')+1,prefix=next.slice(0,at),used=listTrialDrafts().filter(d=>d.formNo.startsWith(prefix)).map(d=>Number(d.formNo.slice(at))||0);return prefix+String(Math.max(Number(next.slice(at))||1,...used.map(n=>n+1))).padStart(3,'0');}
const digits=(v:string,max:number)=>v.replace(/\D/g,'').slice(0,max);

/* Stable row helpers – declared at module scope so React keeps the uncontrolled inputs mounted across re-renders. */
function Row({label,children}:{label:string;children?:ReactNode}){
 const id=useId();
 return <div className="tf-row">{children?<span className="tf-label">{label}</span>:<label className="tf-label" htmlFor={id}>{label}</label>}
  <div className="tf-value">{children||<input id={id} name={label}/>}</div></div>;
}
const Chk=({name,options}:{name:string;options:string[]})=><span className="tf-chk">{options.map(o=><label key={o}><input type="checkbox" name={name} value={o}/> {o}</label>)}</span>;
const Radio=({name,options}:{name:string;options:string[]})=><span className="tf-chk">{options.map(o=><label key={o}><input type="radio" name={name} value={o}/> {o}</label>)}</span>;
const YesNo=({name}:{name:string})=><select name={name} defaultValue=""><option value="">Select</option><option>Yes</option><option>No</option></select>;
type TrialFormProps = {
 profile?: Profile;
 selection: TrialSelection;
 onPassed?: (draft: JoiningDraft) => void;
 owner?: string;
 legacyOwner?: string;
};
export default function TrialForm({selection,onPassed,owner: draftOwner,legacyOwner,profile:configuredProfile}: TrialFormProps) {
 const session=savedSession(),profile=configuredProfile||session?.profile;
 const owner=draftOwner??(profile?.actor||profile?.username||profile?.email||'local');
 const [scope,setScope]=useState(selection);
 const [resolvedSites,setResolvedSites]=useState<{region:string;site:string}[]|null|undefined>();
 useEffect(()=>setScope(selection),[selection]);
 useEffect(()=>{if(!session?.grant)return;let active=true;void api<{admin:boolean;sites:{region:string;site:string}[]}>(session.grant,'telegram/trial-scope').then(result=>{if(active)setResolvedSites(result.admin?null:result.sites);}).catch(()=>{if(active)setResolvedSites(undefined);});return()=>{active=false;};},[session?.grant]);
 const pulseSites=resolvedSites===undefined?pulseTrialSites(profile?.permissions?.site,profile?.permissions?.adminLevel):resolvedSites;
 const allowedRegions=companyRegions(scope.company,pulseSites===null?trialRegions:[...new Set(pulseSites.map(item=>item.region))]);
 const lockedSite=pulseSites?.length===1&&allowedRegions.includes(pulseSites[0].region)?pulseSites[0]:undefined;
 const region=lockedSite?.region||(allowedRegions.includes(scope.region)?scope.region:'');
 const allowedSites=pulseSites===null?(trialSitesByRegion[region]||[]):pulseSites.filter(item=>item.region===region).map(item=>item.site);
 const site=lockedSite?.site||(allowedSites.includes(scope.site)?scope.site:'');
 const {company, department, subdepartment, designation, employeeGroup} = scope;
 const departmentOptions=trialDepartments.includes(department)?departmentStructureFor(employeeGroup)[department]:undefined;
 const siteOptions=allowedSites;
 const update=(change:Partial<TrialSelection>)=>{const next={...scope,...change};setScope(next);saveSelection(next);};
 async function join(rows: Trial[],documents:TrialChecklistDocuments) {
  const draft=await prepareTrialJoining(rows,scope,owner,documents);
  if (!draft?.trialHandoff) return;
  saveTrialHandoff(draft.trialHandoff,{});
  return ()=>onPassed?.(draft);
 }
 return <><section className="trial-scope" aria-label="Trial Form selection"><div className="trial-scope-filters"><label>Region<select aria-label="Trial region" value={region} disabled={allowedRegions.length===1} onChange={event=>update({region:event.target.value,site:''})}><option value="">Select region</option>{allowedRegions.map(value=><option key={value}>{value}</option>)}</select></label><label>Site<select aria-label="Trial site" value={site} disabled={Boolean(lockedSite)||!siteOptions.length} onChange={event=>update({site:event.target.value})}><option value="">Select site</option>{siteChoices(siteOptions,value=>({value,name:siteDisplayName(value)}),site).map(choice=><option key={choice.value} value={choice.value}>{choice.label}</option>)}</select></label><label>Department<select aria-label="Trial department" value={trialDepartments.includes(department)?department:''} onChange={event=>update({department:event.target.value,subdepartment:'',designation:''})}><option value="">Select department</option>{trialDepartments.map(value=><option key={value}>{value}</option>)}</select></label><label>Sub-department<select aria-label="Trial sub-department" value={departmentOptions?.subdepartments.includes(subdepartment)?subdepartment:''} disabled={!departmentOptions} onChange={event=>update({subdepartment:event.target.value})}><option value="">Sub-department</option>{departmentOptions?.subdepartments.map(value=><option key={value}>{value}</option>)}</select></label><label>Designation<select aria-label="Trial designation" value={departmentOptions?.designations.includes(designation)?designation:''} disabled={!departmentOptions} onChange={event=>update({designation:event.target.value})}><option value="">Designation</option>{departmentOptions?.designations.map(value=><option key={value}>{value}</option>)}</select></label></div></section><Suspense fallback={<p role="status">Loading Trial Form…</p>}><TrialWorkflowPreview owner={owner} legacyOwner={legacyOwner} name={profile?.name||profile?.username||profile?.actor||''} site={site} region={region} group={employeeGroup} company={companyShort[company]||company} department={trialDepartments.includes(department)?department:''} designation={designation} onCleared={onPassed?join:undefined}/></Suspense></>;
}

export function CurrentTrialForm({selection,onPassed}:{selection:TrialSelection;onPassed?:(handoff:TrialHandoff)=>void;canManage?:boolean}){
 const DRAFT_KEY=trialDraftKey();
 const form=useRef<HTMLFormElement>(null),[step,setStep]=useState(0),[photo,setPhoto]=useState<File|undefined>(),[photo2,setPhoto2]=useState<File|undefined>(),[formNo]=useState(()=>{try{return localStorage.getItem(DRAFT_KEY+'.no')||sessionStorage.getItem(DRAFT_KEY+'.no')||'';}catch{return '';}}),[saved,setSaved]=useState(''),[error,setError]=useState(''),[candidatePhoto,setCandidatePhoto]=useState<string>(''),[dobValue,setDobValue]=useState(''),photoInput=useRef<HTMLInputElement>(null),pendingHandoff=useRef<TrialHandoff|null>(null),copyRef=useRef<(()=>void)|null>(null),[popup,setPopup]=useState<{result:string;message:string;connected:string[];recipients:number;bot?:string;configured?:boolean;issues?:string[]}|null>(null),[saving,setSaving]=useState(false);
 const[trialCheck,setTrialCheck]=useState<TrialCheck>({aadhaar:'',complete:false,pending:false,blocked:false,error:false}),historyRef=useRef(trialCheck);historyRef.current=trialCheck;
 const no=useRef(formNo),fresh=useRef(!formNo),[,renumbered]=useState('');if(!no.current){no.current=nextFormNo();try{localStorage.setItem(DRAFT_KEY+'.no',no.current);}catch{/* ignore */}}
 const heading=`${companyShort[selection.company]||selection.company||'CMLL'}  –  ${(selection.site||'SITE').toUpperCase()}`;
 /* After the Aadhaar is read into the hidden joining-style fields, copy them into the trial form and open it. */
 /* Autosave: every change is kept in this browser (per form no.) so a refresh, notification or navigation does not lose the form. */
 const AUTOSAVE=DRAFT_KEY+'.autosave';
 const snapshot=()=>{const f=form.current;if(!f)return null;const values:Record<string,string>={},checks:Record<string,boolean>={};for(const el of Array.from(f.elements)){if(!(el instanceof HTMLInputElement||el instanceof HTMLSelectElement||el instanceof HTMLTextAreaElement)||!el.name||el.type==='file')continue;if(el instanceof HTMLInputElement&&['checkbox','radio'].includes(el.type)){checks[el.name+'|'+el.value]=el.checked;continue;}values[el.name]=el.value;}return {formNo:no.current,step,values,checks,photo:candidatePhoto,savedAt:Date.now()};};
 const persist=()=>{if(historyRef.current.blocked)return;try{const snap=snapshot();if(snap)localStorage.setItem(AUTOSAVE,JSON.stringify(snap));}catch{/* storage full or unavailable */}};
 const applySnapshot=(saved:TrialSnapshot)=>{const f=form.current;if(!f||!saved.formNo)return;{if(saved.formNo!==no.current){no.current=saved.formNo;try{localStorage.setItem(DRAFT_KEY+'.no',saved.formNo);}catch{/* ignore */}}for(const [name,value] of Object.entries(saved.values||{})){const el=f.elements.namedItem(name) as HTMLInputElement|HTMLSelectElement|HTMLTextAreaElement|RadioNodeList|null;if(el&&!(el instanceof RadioNodeList)&&'value' in el){el.value=value;if(/birth|aadhaar/i.test(name))el.dispatchEvent(new Event('input',{bubbles:true}));}}
   for(const [key,checked] of Object.entries(saved.checks||{})){const [name,value]=key.split('|');const boxes:HTMLInputElement[]=Array.prototype.slice.call(f.querySelectorAll('input'));const box=boxes.find(b=>b.name===name&&b.value===value);if(box)box.checked=checked;}
   setCandidatePhoto(saved.photo||'');setStep(saved.step===1?1:0);setDobValue((saved.values||{})['Date of birth / Age']||'');}};
 useEffect(()=>{const f=form.current;if(!f)return;let saved:TrialSnapshot|null=null;try{saved=JSON.parse(localStorage.getItem(AUTOSAVE)||'null');}catch{saved=null;}
  if(saved)applySnapshot(saved);
  const onChange=()=>persist();f.addEventListener('input',onChange);f.addEventListener('change',onChange);return()=>{f.removeEventListener('input',onChange);f.removeEventListener('change',onChange);};},[]);
 useEffect(()=>{persist();},[step,candidatePhoto]);
 /* A new form continues the series of the server; the browser's own number stays only while the server cannot be asked. */
 useEffect(()=>{const grant=savedSession()?.grant,shown=no.current;if(!grant||!fresh.current)return;Promise.resolve(api<{formNo?:string}>(grant,'telegram/trial-next-number')).then(out=>{if(!out?.formNo||no.current!==shown)return;no.current=seriesNumber(out.formNo);try{localStorage.setItem(DRAFT_KEY+'.no',no.current);}catch{/* ignore */}renumbered(no.current);persist();}).catch(()=>{});},[]);
 useEffect(()=>{const f=form.current;if(!f)return;const copy=()=>{const v=(n:string)=>(f.elements.namedItem(n) as HTMLInputElement|null)?.value||'';const set=(n:string,val:string)=>{const el=f.elements.namedItem(n) as HTMLInputElement|null;if(el&&!el.value&&val){el.value=val;if(/birth|aadhaar/i.test(n))el.dispatchEvent(new Event('input',{bubbles:true}));}};
  set('Name of candidate',v('Full Name as per Aadhaar')||v('Full Name'));set("Father's name",v('Father / Spouse Name'));const dob=v('Date of Birth');if(dob)set('Date of birth / Age',dob.split('-').reverse().join('/'));set('Aadhaar no.',digits(v('Aadhaar No.'),12));set('Address',v('Permanent Address'));
  };
  copyRef.current=copy;f.addEventListener('change',copy);f.addEventListener('input',copy);const timer=setInterval(copy,1500);return()=>{f.removeEventListener('change',copy);f.removeEventListener('input',copy);clearInterval(timer);};},[]);
 useEffect(()=>{copyRef.current?.();},[step,photo,photo2]);
 useEffect(()=>{const f=form.current;if(!f)return;const post=f.elements.namedItem('Post applied for') as RadioNodeList|null;if(post&&!post.value&&['Driver','Operator'].includes(selection.department))post.value=selection.department;},[selection.department,step]);
 /* Named drafts: kept in this browser until the trial form is saved or the draft is deleted. */
 const[drafts,setDrafts]=useState<TrialDraft[]>(()=>listTrialDrafts()),[showDrafts,setShowDrafts]=useState(false),[selectedDrafts,setSelectedDrafts]=useState<Set<string>>(new Set()),[draftMsg,setDraftMsg]=useState('');
 /* One-click heading sorting (owner, 30 Nov 2026, sorting audit). A tick is held by Form No., so it stays on its draft. */
 const draftSort=useTableSort(drafts,(d,key)=>key==='formNo'?d.formNo:key==='name'?d.name:key==='post'?d.values['Post applied for']||d.department||'':key==='site'?d.site||'':d.savedAt);
 function saveDraft(){if(trialCheck.blocked||trialCheck.pending){setError('This candidate has already passed, or the previous-result check is still running. A new trial cannot be saved.');return;}const snap=snapshot();if(!snap)return;const name=snap.values['Name of candidate']||'';upsertTrialDraft({...snap,name,site:selection.site,company:selection.company,department:selection.department});setDrafts(listTrialDrafts());setDraftMsg(`Draft ${snap.formNo} saved${name?' for '+name:''} · ${new Date().toLocaleTimeString()}`);setError('');}
 function resumeDraft(d:TrialDraft){no.current=d.formNo;try{localStorage.setItem(DRAFT_KEY+'.no',d.formNo);}catch{/* ignore */}const f=form.current;if(f){f.reset();for(const el of Array.from(f.elements)){if(el instanceof HTMLInputElement&&['checkbox','radio'].includes(el.type))el.checked=false;}}applySnapshot(d);persist();setShowDrafts(false);setDraftMsg(`Draft ${d.formNo} opened – continue and click Save Trial Form when done.`);}
 function deleteDrafts(formNos:string[]){if(!formNos.length||!window.confirm(`Delete ${formNos.length} trial draft${formNos.length>1?'s':''}? Saved details will be removed from this browser.`))return;removeTrialDrafts(formNos);setDrafts(listTrialDrafts());setSelectedDrafts(new Set());}
 async function save(){const f=form.current;if(!f)return;setError('');const data:Record<string,string>={};for(const el of Array.from(f.elements)){if(!(el instanceof HTMLInputElement||el instanceof HTMLSelectElement||el instanceof HTMLTextAreaElement)||!el.name||el.type==='file')continue;if(el instanceof HTMLInputElement&&['checkbox','radio'].includes(el.type)){if(el.checked)data[el.name]=(data[el.name]?data[el.name]+', ':'')+el.value;continue;}data[el.name]=el.value;}
  const aadhaar=digits(data['Aadhaar no.']||'',12);if(trialCheck.blocked){setError('This candidate has already passed. View the previous result or start another trial.');return;}if(!trialCheck.complete||trialCheck.aadhaar!==aadhaar||trialCheck.pending||trialCheck.error){setError('Enter the 12-digit Aadhaar number and wait for the previous-result check before saving.');return;}
  data['Name of candidate']=data['Name of candidate']?.trim()||'';
  if(!data['Name of candidate']){setError('Candidate name is required.');return;}
  if(!['PASS','FAIL'].includes(data['Result'])){setError('Select the trial Result (PASS / FAIL) before saving.');return;}
  const record={formNo:no.current,heading,...selection,savedAt:new Date().toISOString(),fields:data,photo:candidatePhoto||undefined};

  const grant=savedSession()?.grant;if(!grant){setError('Sign in again to save the trial form.');return;}
  setSaving(true);let tg:{result:string;message:string;connected:string[];recipients:number;bot?:string;configured?:boolean;issues?:string[]}|null=null;
  try{const out=await api<{result:string;formNo?:string;telegram:{recipients:number;connected:string[];message:string;bot?:string;configured?:boolean;issues?:string[]}}>(grant,'telegram/trial-forms','POST',{formNo:no.current,heading,site:selection.site,region:selection.region,group:selection.employeeGroup,company:selection.company,department:selection.department,fields:data});tg={result:out.result,...out.telegram};if(out.formNo&&out.formNo!==no.current){removeTrialDrafts([no.current]);no.current=out.formNo;record.formNo=out.formNo;}try{const list=JSON.parse(localStorage.getItem(DRAFT_KEY)||'[]');list.unshift(record);localStorage.setItem(DRAFT_KEY,JSON.stringify(list.slice(0,200)));}catch{/* ignore */}localStorage.removeItem(AUTOSAVE);setPopup(tg);removeTrialDrafts([no.current]);}
  catch(e){setError((e as Error).message);setSaving(false);return;}
  finally{setSaving(false);}
  if(data['Result']==='PASS'){const v=(n:string)=>(f.elements.namedItem(n) as HTMLInputElement|null)?.value||'',dobRaw=v('Date of Birth'),post=data['If PASS – recommended for']||data['Post applied for']||selection.department;
   const fields:Record<string,string>={'Full Name':data['Name of candidate'],'Full Name as per Aadhaar':v('Full Name as per Aadhaar')||data['Name of candidate'],'Father / Spouse Name':data["Father's name"],'Date of Birth':dobRaw,'Gender':v('Gender'),'Mobile':data['Mobile no.'],'Aadhaar No.':data['Aadhaar no.'],'Permanent Address':data['Address'],'Reference Name':data['Referred by'],'Driving Licence No.':data['Driving licence no. & class'],'DL Valid Upto':data['DL valid up to'],'Trial Form No.':no.current,'Trial Result':`PASS – ${post}${data['Machine']?' · '+data['Machine']:''}`};
   const handoff:TrialHandoff={id:no.current,formNo:no.current,name:data['Name of candidate'],site:selection.site,post,fields,photo:candidatePhoto||undefined};saveTrialHandoff(handoff,{photo,photo2});
   setSaved(`Trial form ${no.current} saved – PASS. Close the Telegram preview to open Employee Management with the details filled in.`);pendingHandoff.current=handoff;return;}
  setSaved(`Trial form ${no.current} saved for ${data['Name of candidate']} · ${heading}${data['Result']?' · Result: '+data['Result']+' – candidate not sent to Employee Management':''}.`);}
 function closePopup(){setPopup(null);try{localStorage.removeItem(DRAFT_KEY+'.no');sessionStorage.removeItem(DRAFT_KEY+'.no');localStorage.removeItem(AUTOSAVE);}catch{/* ignore */}const h=pendingHandoff.current;if(h){pendingHandoff.current=null;onPassed?.(h);}else window.location.reload();}
 return <div className="joining-form trial-form">
  <div className="tf-draftbar"><button type="button" className={showDrafts?'':'active'} onClick={()=>setShowDrafts(false)}>Create</button><button type="button" className={showDrafts?'active':''} onClick={()=>{setDrafts(listTrialDrafts());setShowDrafts(true);}}>Drafts ({drafts.length})</button>{draftMsg&&<span className="tf-draftmsg" role="status">{draftMsg}</span>}</div>
  {showDrafts&&<section className="data-card tf-drafts" aria-label="Saved trial drafts"><div className="tf-drafts-head"><h3>Saved trial form drafts</h3>{drafts.length>0&&<div className="tf-drafts-actions"><button type="button" disabled={!selectedDrafts.size} onClick={()=>deleteDrafts([...selectedDrafts])}>Delete selected ({selectedDrafts.size})</button><button type="button" onClick={()=>deleteDrafts(drafts.map(d=>d.formNo))}>Delete all</button></div>}</div>
   {drafts.length===0?<p className="help-text">No drafts yet. Fill the trial form and click <b>Save Draft</b> to keep it here for later.</p>:<table className="tf-drafts-table"><thead><tr><th><input type="checkbox" aria-label="Select all drafts" checked={selectedDrafts.size===drafts.length} onChange={e=>setSelectedDrafts(e.target.checked?new Set(drafts.map(d=>d.formNo)):new Set())}/></th><SortableHeader label="Form No." sortKey="formNo" sort={draftSort.sort} onSort={draftSort.onSort}/><SortableHeader label="Candidate" sortKey="name" sort={draftSort.sort} onSort={draftSort.onSort}/><SortableHeader label="Post" sortKey="post" sort={draftSort.sort} onSort={draftSort.onSort}/><SortableHeader label="Site" sortKey="site" sort={draftSort.sort} onSort={draftSort.onSort}/><SortableHeader label="Saved" sortKey="saved" sort={draftSort.sort} onSort={draftSort.onSort}/><th></th></tr></thead><tbody>{draftSort.sorted.map(d=><tr key={d.formNo}><td><input type="checkbox" aria-label={`Select draft ${d.formNo}`} checked={selectedDrafts.has(d.formNo)} onChange={e=>setSelectedDrafts(prev=>{const next=new Set(prev);if(e.target.checked)next.add(d.formNo);else next.delete(d.formNo);return next;})}/></td><td>{d.formNo}</td><td>{d.name||<i>(no name yet)</i>}</td><td>{d.values['Post applied for']||d.department||''}</td><td>{d.site||''}</td><td>{new Date(d.savedAt).toLocaleString()}</td><td><button type="button" className="next" onClick={()=>resumeDraft(d)}>Open</button> <button type="button" onClick={()=>deleteDrafts([d.formNo])}>Delete</button></td></tr>)}</tbody></table>}
  </section>}
  <form data-smart-print="manual" ref={form} noValidate autoComplete="off" hidden={showDrafts} onSubmit={e=>{e.preventDefault();save();}}>
  <div className="joining-steps" style={{gridTemplateColumns:'repeat(2,minmax(0,1fr))'}}><button type="button" className={step===0?'active':''} onClick={()=>setStep(0)}><i>1</i><span>Upload Aadhaar Card</span></button><button type="button" className={step===1?'active':''} onClick={()=>setStep(1)}><i>2</i><span>Trial Joining Form – Driver &amp; Operator</span></button></div>
  <div className="joining-card">
   <div hidden={step!==0}>
    <div className="joining-heading"><div><h2>Trial Form – Upload Aadhaar Card</h2><p>Same procedure as the joining form. Candidate name, father's name, date of birth, Aadhaar number and address are filled into the trial form from the Aadhaar.</p></div></div>
    <AadhaarUpload form={form} photo={photo} photo2={photo2} onPhoto={setPhoto} onPhoto2={setPhoto2}/>
    {/* hidden joining-style fields that AadhaarUpload fills */}
    <div hidden>{['Full Name','Full Name as per Aadhaar','Father / Spouse Name','Date of Birth','Gender','Aadhaar No.','Permanent Address'].map(n=><input key={n} name={n} readOnly/>)}</div>
    <div className="joining-actions"><button type="button" disabled>Previous</button><button type="button" onClick={saveDraft}><Save/> Save Draft</button><button type="button" className="next" onClick={()=>setStep(1)}>Save &amp; Continue</button></div>
   </div>
   <div className="tf-print-sheet" hidden={step!==1}>
    <fieldset className="tf-view-fields" disabled={trialCheck.blocked}><div className="tf">
     <div className="tf-hd"><b>{heading.split('  –  ')[0]}</b><span>Trial Joining – Driver &amp; Operator</span><span className="tf-site">{heading.split('  –  ')[1]}</span></div>
     <div className="tf-sheet">
     <h3>TRIAL JOINING FORM – DRIVER &amp; OPERATOR</h3><p className="tf-note">Candidate joins only after the vehicle / machine trial result is PASS.</p>
     <div className="tf-section-bar"><h4>1. Candidate details</h4><label>Form No. <input name="Form No." value={no.current} readOnly className="tf-ro" size={16}/></label></div>
     <div className="tf-details">
      <div className="tf-rows">
      <Row label="Name of candidate"/><Row label="Father's name"/><Row label="Date of birth / Age"><span className="tf-dob"><FormInput birthDate showAge={false} name="Date of birth / Age" placeholder="DD/MM/YYYY" onBirthDateValue={setDobValue} onChange={event=>{const original=form.current?.elements.namedItem('Date of Birth') as HTMLInputElement|null;if(original)original.value=event.target.value;}}/><span className="tf-age" aria-live="polite">{ageText(dobValue)?`Age: ${ageText(dobValue)}`:''}</span></span></Row>
      <Row label="Mobile no."><input name="Mobile no." inputMode="numeric" maxLength={10} placeholder="10-digit mobile" onInput={e=>{const i=e.currentTarget;i.value=digits(i.value,10);}}/></Row>
      <Row label="Aadhaar no."><FormInput name="Aadhaar no." aria-label="Aadhaar no." inputMode="numeric" maxLength={12} onInput={e=>{const i=e.currentTarget;i.value=digits(i.value,12);}}/><TrialAadhaarHistory form={form} currentFormNo={no.current} onCheck={setTrialCheck}/></Row>
      <Row label="Address"/>
      </div>
      <div className="tf-photo"><input ref={photoInput} type="file" accept="image/*" capture="user" hidden aria-label="Upload candidate photo" onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(!f)return;if(f.size>5*1024*1024){setError('Photo must be 5 MB or smaller.');return;}const r=new FileReader();r.onload=()=>setCandidatePhoto(String(r.result));r.readAsDataURL(f);}}/>
       {candidatePhoto?<><img src={candidatePhoto} alt="Candidate"/><div className="tf-photo-actions"><button type="button" onClick={()=>photoInput.current?.click()}>Change</button><button type="button" aria-label="Remove photo" onClick={()=>setCandidatePhoto('')}><X/></button></div></>:<button type="button" className="tf-photo-upload" onClick={()=>photoInput.current?.click()}><Camera/><span>Upload photo</span><small>Camera or gallery</small></button>}</div>
     </div>
     <div className="tf-rows tf-posting">
      <Row label="Post applied for"><Radio name="Post applied for" options={['Driver','Operator']}/></Row>
      <Row label="Vehicle / equipment for trial"><Chk name="Vehicle / equipment for trial" options={['Dumper/Tipper','Excavator','Loader','Dozer','Grader']}/><input name="Other equipment" className="tf-inline" placeholder="Other"/></Row>
      <Row label="Driving licence no. & class"><input name="Driving licence no. & class" placeholder="DL number – class (HMV / LMV / Transport)"/></Row>
      <Row label="DL valid up to"><input name="DL valid up to" type="date"/></Row>
      <Row label="Total experience (years)"><input name="Total experience (years)" type="number" min={0} step={0.5}/></Row>
      <Row label="Previous employer"/>
      <Row label="Trial date & time"><input name="Trial date & time" type="datetime-local"/></Row>
      <Row label="Referred by"/>
     </div>
     <div className="tf-section-bar"><h4>2. Document check (before trial)</h4><p>No trial if the driving licence or medical fitness is missing.</p></div>
     <div className="tf-table-wrap"><table><thead><tr><th scope="col">Document</th><th scope="col">Seen (Yes / No)</th><th scope="col">Remarks</th></tr></thead><tbody>
      <tr><td>Original driving licence (valid, class)</td><td><YesNo name="Seen – Original driving licence"/></td><td><input name="Remarks – Original driving licence"/></td></tr>
      <tr><td>Original licence (HEMM, LMV, Heavy)</td><td><YesNo name="Seen – Original licence (HEMM, LMV, Heavy)"/></td><td><input name="Remarks – Original licence (HEMM, LMV, Heavy)"/></td></tr>
      <tr><td>Aadhaar card</td><td><select name="Seen – Aadhaar card" defaultValue={photo||photo2?'Yes':''}><option value="">Select</option><option>Yes</option><option>No</option></select></td><td><input name="Remarks – Aadhaar card" defaultValue={photo||photo2?'Uploaded in step 1':''}/></td></tr>
     </tbody></table></div>
     <div className="tf-section-bar"><h4>Part 2 – Trial result</h4><span>Driver Trainer</span></div>
     <div className="tf-rows tf-result">
      <Row label="Result"><Radio name="Result" options={['PASS','FAIL']}/></Row>
      <Row label="If PASS – recommended for"><Radio name="If PASS – recommended for" options={['Driver','Operator']}/> – Machine: <input name="Machine" className="tf-inline"/></Row>
      <Row label="If FAIL – reason"/><Row label="Trial conducted by"><input name="Trial conducted by" placeholder="Driver Trainer name"/></Row>
      <Row label="Re-trial allowed after (date)"><input name="Re-trial allowed after (date)" type="date"/></Row><Row label="Examiner remarks"/>
     </div>
     <div className="tf-sign"><span>DRIVER TRAINER</span><span>HR MANAGER</span><span>PM SIR</span></div>
     </div>
    </div>
    </fieldset>
    {error&&<p className="employee-import-error" role="alert">{error}</p>}{saved&&<p className="shift-success" role="status">{saved}</p>}
    <div className="joining-actions"><button type="button" onClick={()=>setStep(0)}>Previous</button><button type="button" onClick={()=>{if(!trialCheck.blocked&&!window.confirm('Clear this trial form and start a new one? Unsaved details will be removed.'))return;try{localStorage.removeItem(AUTOSAVE);localStorage.removeItem(DRAFT_KEY+'.no');sessionStorage.removeItem(DRAFT_KEY+'.no');}catch{/* ignore */}window.location.reload();}}>{trialCheck.blocked?'Start another trial':'New form'}</button><button type="button" disabled={trialCheck.blocked||trialCheck.pending} onClick={saveDraft}><Save/> Save Draft</button><button type="button" onClick={()=>window.print()}><Printer/> Print / Download PDF</button><button type="submit" className="next" disabled={saving||trialCheck.blocked||trialCheck.pending||!trialCheck.complete||trialCheck.error}><Save/> {saving?'Saving…':'Save Trial Form'}</button></div>
   </div>
  </div>
 </form>
  {popup&&<div className="salary-ov" onClick={()=>closePopup()}><div className="salary-md tf-tg" role="dialog" aria-label="Telegram message" onClick={e=>e.stopPropagation()}>
   <div className="salary-mh"><h4><Send/> Trial notification</h4><button type="button" className="salary-x" aria-label="Close" onClick={()=>closePopup()}><X/></button></div>
   <pre className="tf-tg-msg">{popup.message}</pre>
   <p className="tf-tg-status">{popup.configured===false?'Telegram setup is pending.':popup.recipients===0?'No one is assigned to the next step for this site – set it in Approval Master › Trial Hierarchy.':popup.connected.length?`Notification queued via @${popup.bot||'CMLLHRBOT'}.`:'Notification queued. Manage invites in Telegram Hierarchy › CMLLHRBOT.'}</p>
   <div className="joining-actions"><button type="button" className="next" onClick={()=>closePopup()}>OK</button></div></div></div>}
 </div>;}


type Recipient={phone:string;name:string;actor?:string;scope?:string;site?:string;role?:string;source?:string;connected?:boolean;issue?:string};
export function TrialRecipients({stage='result'}:{stage?:'part1'|'result'}){
 const[list,setList]=useState<Recipient[]>([]),[auto,setAuto]=useState<Recipient[]>([]),[bot,setBot]=useState(''),[configured,setConfigured]=useState(true),[links,setLinks]=useState<Record<string,string>>({}),[msg,setMsg]=useState(''),[err,setErr]=useState(''),grant=savedSession()?.grant||'';
 const load=async()=>{try{const r=await api<{recipients:Recipient[];part1Recipients:Recipient[];hierarchy?:{part1:Recipient[];result:Recipient[]};botUsername:string;configured:boolean}>(grant,'telegram/trial-recipients');setList(stage==='part1'?r.part1Recipients||[]:r.recipients);setAuto(stage==='part1'?r.hierarchy?.part1||[]:r.hierarchy?.result||[]);setBot(r.botUsername);setConfigured(r.configured);try{sessionStorage.setItem('hrPulse.trialRecipients',JSON.stringify([...r.recipients,...(r.part1Recipients||[])]));}catch{/* ignore */}}catch(e){setErr((e as Error).message);}};
 useEffect(()=>{void load();},[]);
 const save=async(next:Recipient[])=>{setErr('');setMsg('');try{await api(grant,'telegram/trial-recipients','POST',{recipients:next,stage});await load();setMsg('Recipients saved.');}catch(e){setErr((e as Error).message);}};
 const connect=async(key:string,r0:Recipient)=>{setErr('');try{const r=await api<{url:string}>(grant,'telegram/trial-connect','POST',r0.actor?{actor:r0.actor}:{phone:r0.phone});setLinks({...links,[key]:r.url});}catch(e){setErr((e as Error).message);}};
 const keyOf=(r:Recipient)=>r.actor||r.phone;
 /* One-click heading sorting of the hierarchy list (owner, 30 Nov 2026, sorting audit); the manual list below is typed
    into and keeps its order. */
 const[find,setFind]=useState('');
 const autoSort=useTableSort(auto,(r,key)=>key==='site'?r.site:key==='role'?r.role:key==='actor'?r.actor:r.connected?'Connected':'Not connected');
 const[diag,setDiag]=useState('');
 const[scopeOptions,setScopeOptions]=useState<string[]>([]);
 useEffect(()=>{void api<{rows:{name?:string;code?:string;data?:{region?:string}}[]}>(grant,'records/sites?page=1&pageSize=200').then(r=>{const names=new Set<string>(['ALL','NCL','WCL']);for(const x of r.rows||[]){if(x.name)names.add(x.name);if(x.data?.region)names.add(x.data.region);}setScopeOptions([...names]);}).catch(()=>setScopeOptions(['ALL','NCL','WCL']));},[grant]);
 const checkBot=async()=>{setErr('');setDiag('Checking…');try{const d=await api<{tokenSet:boolean;usernameSet:string;secretSet:boolean;me:{ok:boolean;result?:{username:string};description?:string}|null;webhook:{ok:boolean;result?:{url:string;pending_update_count:number;last_error_message?:string;last_error_date?:number}}|null;registered:{ok?:boolean;description?:string}|null;outbox:{actor:string;state:string;attempts:number;last_error:string|null;sent_at:string|null}[]}>(grant,'telegram/trial-status');
  const lines=[`Token set: ${d.tokenSet?'yes':'NO'} · Username set: ${d.usernameSet||'NO'} · Webhook secret set: ${d.secretSet?'yes':'NO'}`,`Bot check (getMe): ${d.me?d.me.ok?'OK – @'+d.me.result?.username:'FAILED – '+d.me.description:'skipped (no token)'}`,`Webhook: ${d.webhook?.ok?(d.webhook.result?.url||'(none)')+' · pending '+d.webhook.result?.pending_update_count+(d.webhook.result?.last_error_message?' · last error: '+d.webhook.result.last_error_message:''):'unknown'}`,`Re-register: ${d.registered?.ok?'OK':d.registered?.description||'—'}`,'Recent trial messages:',...(d.outbox.length?d.outbox.map(o=>`  ${o.actor} – ${o.state}${o.sent_at?' (sent)':''}${o.last_error?' – '+o.last_error:''}`):['  none yet'])];
  setDiag(lines.join('\n'));await load();}catch(e){setDiag('');setErr((e as Error).message);}};
 return <div className="joining-card tf-recipients"><h3><Send/> {stage==='part1'?'Legacy Part 1 list (the assigned Driver Trainer receives Part 1)':'Also told when a candidate is cleared to join'}</h3>
  <p className="help-text">Telegram delivery{bot?` via @${bot}`:''}. Manage approval connections under Telegram Hierarchy › CMLLHRBOT.{!configured&&' Telegram setup is pending.'}</p>
  {err&&<p className="employee-import-error" role="alert">{err}</p>}{msg&&<p className="shift-success" role="status">{msg}</p>}
  <div className="tf-auto"><h4>From Approval Master › Hierarchy › Driver &amp; Operator</h4>
   <p className="help-text">{stage==='part1'?'Each site\'s Driver Trainer step.':'Stage by stage: trial result → Project Manager; PM approved → Office HR; Office HR approved → HR Manager — either one (Regional HR); Regional HR approved → Final approval (Directors); Directors approved → everyone in the chain + Site HR.'} These people receive the message for their own site only. The manual list below is for extra people.</p>
   {auto.length?<><input data-smart-search type="search" className="am-search" aria-label="Find a recipient" placeholder="Find site, role or username…" value={find} onChange={e=>setFind(e.target.value)}/><div className="am-table-wrap"><table className="tf-recipient-table"><thead><tr><SortableHeader label="Site" sortKey="site" sort={autoSort.sort} onSort={autoSort.onSort}/><SortableHeader label="Role" sortKey="role" sort={autoSort.sort} onSort={autoSort.onSort}/><SortableHeader label="Pulse username" sortKey="actor" sort={autoSort.sort} onSort={autoSort.onSort}/><SortableHeader label="Status" sortKey="status" sort={autoSort.sort} onSort={autoSort.onSort}/><th></th></tr></thead><tbody>{autoSort.sorted.filter(r=>matchesSmartSearch(find,r.site,r.role,r.actor)).map(r=><tr key={r.site+'|'+r.actor+auto.indexOf(r)}><td>{r.site}</td><td>{r.role}</td><td>{r.actor}</td><td>{r.connected?<span className="salary-status approved">Connected</span>:<span className="salary-status pending">Not connected</span>}{r.issue&&<small style={{display:'block',color:'#9a5a00',marginTop:4}}>{r.issue}</small>}{links['h:'+r.actor]&&<div className="tf-link"><input readOnly value={links['h:'+r.actor]} onFocus={e=>e.currentTarget.select()}/><a href={`https://t.me/share/url?url=${encodeURIComponent(links['h:'+r.actor])}&text=${encodeURIComponent('Open this link and tap Start to receive vehicle trial messages from Caliber HR')}`} target="_blank" rel="noreferrer">Share on Telegram</a></div>}</td><td className="salary-site-actions"><button type="button" className="shift-remove" onClick={()=>void connect('h:'+r.actor,{name:r.actor||'',phone:'',actor:r.actor})}>{links['h:'+r.actor]?'New link':'Connect link'}</button></td></tr>)}</tbody></table></div></>:<p className="help-text">No usernames assigned yet in Approval Master › Hierarchy for these steps.</p>}
  </div>
  <details className="am-more"><summary>Extra people (manual){list.length?` · ${list.length}`:''}</summary>
  <p className="help-text"><b>Sites / groups:</b> comma-separated site names and groups (region such as NCL / WCL, company, or employee group). A message for a site goes only to people whose list names that site or its group; leave blank for every site.</p>
  <datalist id="tf-scope-options">{scopeOptions.map(o=><option key={o} value={o}/>)}</datalist>
  <table className="tf-recipient-table"><thead><tr><th>Name</th><th>Pulse username (if they already use the leave bot)</th><th>Mobile (Telegram number)</th><th>Sites / groups (blank = all)</th><th>Status</th><th></th></tr></thead><tbody>
   {list.map((r,i)=><tr key={i}><td><input value={r.name} onChange={e=>setList(list.map((x,j)=>j===i?{...x,name:e.target.value}:x))} placeholder="Name"/></td><td><input value={r.actor||''} onChange={e=>setList(list.map((x,j)=>j===i?{...x,actor:e.target.value.toLowerCase()}:x))} placeholder="e.g. apurvakopulwar"/></td><td><input value={r.phone} inputMode="numeric" maxLength={10} onChange={e=>setList(list.map((x,j)=>j===i?{...x,phone:e.target.value.replace(/\D/g,'').slice(0,10)}:x))}/></td><td><input value={r.scope||''} list="tf-scope-options" onChange={e=>setList(list.map((x,j)=>j===i?{...x,scope:e.target.value}:x))} placeholder="e.g. Jayant OB East, NCL"/></td>
    <td>{r.connected?<span className="salary-status approved">Connected</span>:<span className="salary-status pending">Not connected</span>}{r.issue&&<small style={{display:'block',color:'#9a5a00',marginTop:4}}>{r.issue}</small>}{links[keyOf(r)]&&<div className="tf-link"><input readOnly value={links[keyOf(r)]} onFocus={e=>e.currentTarget.select()}/><a href={`https://t.me/share/url?url=${encodeURIComponent(links[keyOf(r)])}&text=${encodeURIComponent('Open this link and tap Start to receive vehicle trial results from Caliber HR')}`} target="_blank" rel="noreferrer">Share on Telegram</a><button type="button" className="shift-remove" onClick={()=>{void navigator.clipboard?.writeText(links[keyOf(r)]);}}>Copy</button></div>}</td>
    <td className="salary-site-actions">{(r.actor||r.phone.length===10)&&<button type="button" className="shift-remove" onClick={()=>void connect(keyOf(r),r)}>{links[keyOf(r)]?'New link':'Connect link'}</button>}<button type="button" className="shift-remove" aria-label="Remove recipient" onClick={()=>void save(list.filter((_,j)=>j!==i))}><X/></button></td></tr>)}
   {!list.length&&<tr><td colSpan={6} className="shift-empty">No recipients yet</td></tr>}
  </tbody></table>
  {diag&&<pre className="tf-diag">{diag}</pre>}<div className="salary-site-foot"><button type="button" className="shift-remove salary-btn" onClick={()=>setList([...list,{phone:'',name:''}])}>+ Add person</button><button type="button" className="shift-remove salary-btn" onClick={()=>void checkBot()}>Check bot</button><button type="button" className="shift-add salary-save" onClick={()=>void save(list)}>Save recipients</button>{bot?<small>Bot: @{bot}</small>:<small>Trial bot not configured on server</small>}</div></details>
 </div>;}
