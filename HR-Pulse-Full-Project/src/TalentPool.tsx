import {useEffect,useMemo,useState,type FormEvent} from 'react';
import {matchesSmartSearch} from '../server/smart-search.mjs';
import {Plus,RefreshCw,Search,Star,UserCheck,X} from 'lucide-react';
import {api} from './api';
import {SortableHeader,useTableSort} from './sorting/SortableHeader';
import {Pills,SidePanel} from './MasterParts';
import {siteDisplayName} from './siteNames';
import {CRITERIA,DOCUMENTS,JOBS,LICENCES,START_WEIGHTS,WEIGHT_MAX,band,dmy,fitOf,nextStep,rankFor,stopsOf,type Fit,type Need,type TalentPerson,type Weights} from '../server/talent-fit.mjs';
import './talent-pool.css';
import {Choice} from './Choice';
import {siteChoices} from './offeredSites';
/* Owner, 15 Dec 2026: "add dropdowns in talent pool panels too". Each list ends with "Other (type it)". */
const TP_REASONS={
 notSuitable:['Licence not valid for the job','Not enough experience','Failed an earlier vehicle trial','Poor attendance in earlier service','Not interested in the job','Not reachable on the mobile','Not fit in the medical'],
 remove:['Added twice','Wrong entry','Joined another company','Asked to be removed','Not reachable for a long time'],
 closeOpening:['All posts filled','Filled by a transfer','Requirement cancelled','Opening raised by mistake']};
const MIN_YEARS=['0','1','2','3','4','5','6','7','8','10','12','15'],MIN_YEAR_NAMES:Record<string,string>={'0':'No minimum','1':'1 year'};
const YEARS=['0','0.5','1','2','3','4','5','6','8','10','12','15','20','25'],YEAR_NAMES:Record<string,string>={'0':'Fresher','0.5':'6 months','1':'1 year'};

/* Employee Management › Talent Pool and Fit Analyzer (owner, 15 Dec 2026: "Build it as shown", after the clickable
   preview docs/Talent-Pool-Preview.html). The server reads the pool (server/talent-pool.mjs); the scores are worked out
   here by server/talent-fit.mjs, so a weight moved on Fit rules ranks again at once. Nothing on this page hires,
   approves or pays: the next step opens the form HR Pulse already has. */
type Site={id:string;name:string;code:string;region:string};
type Opening={id:string;code:string;siteId:string;site:string;job:string;post:string;licence:string;minYears:number;posts:number;salaryType:string;preferLocal:boolean;remarks:string;addedBy:string;addedAt:string;closedAt:string|null;closeReason:string|null};
type Mark={id:string;key:string;openingId:string|null;mark:'SHORTLIST'|'NOT_SUITABLE';reason:string;by:string;at:string};
type Pool={today:string;people:TalentPerson[];olderCount:number;older:boolean;attendanceRead:boolean;sites:Site[];allSites:{name:string;code:string;region:string}[];openings:Opening[];marks:Mark[];weights:Weights;rulesVersion:number;rulesBy:string;rulesAt:string|null;canEditRules:boolean};
type NeedForm=Need&{posts:number;salaryType:string;openingId:string};
export type TalentStep={menu:'Trial Form'|'Employee Management';note:string};
const SOURCES:Record<string,[string,string]>={trial:['Trial – not joined','tp-trial'],trialFail:['Trial failed','tp-fail'],ex:['Ex-employee','tp-ex'],walkin:['Walk-in','tp-walk'],referral:['Referral','tp-ref']};
const FILTERS=[{value:'',label:'All'},{value:'trial',label:'Trial – not joined'},{value:'trialFail',label:'Trial failed'},{value:'ex',label:'Ex-employees'},{value:'new',label:'Walk-ins & referrals'},{value:'blocked',label:'Cannot be taken'}] as const;
type Filter=typeof FILTERS[number]['value'];
const TABS=['Talent Pool','Fit Analyzer','Openings','Fit rules'] as const;
type Tab=typeof TABS[number];
const ringColour={ok:'#1f8a4c',info:'#2f5fb3',warn:'#b85f06',bad:'#c62f3b'};
const yrs=(value:number|null)=>value===null?'—':`${value} yr${value===1?'':'s'}`;
const site=(name:string)=>name?siteDisplayName(name):'—';
/* Owner, 15 Dec 2026: a site list with counts offers the offered sites only (src/offeredSites.ts). */
const counted=(list:{name:string;count:number}[],keep:string)=>siteChoices(list,o=>({value:o.name,name:site(o.name)}),list.some(o=>o.name===keep)?keep:'').map(c=>({...c,count:list.find(o=>o.name===c.value)?.count||0}));
const blankNeed=(sites:Site[]):NeedForm=>({site:sites[0]?.name||'',job:JOBS[0].job,licence:JOBS[0].licence,minYears:2,preferLocal:true,posts:1,salaryType:'HPC',openingId:''});
const needOf=(o:Opening):NeedForm=>({site:o.site,job:o.job,licence:o.licence,minYears:o.minYears,preferLocal:o.preferLocal,posts:o.posts,salaryType:o.salaryType,openingId:o.id});

function Ring({fit}:{fit:Fit}){
 if(fit.score===null)return <div className="tp-ring tp-ring-x" aria-label="Cannot be taken"><b>✕</b></div>;
 const b=band(fit.score);
 return <div className="tp-ring" style={{['--p' as string]:fit.score,['--c' as string]:ringColour[b.tone]}} aria-label={`Fit ${fit.score} of 100, ${b.name}`}><b>{fit.score}</b></div>;
}
function Bars({fit,weights}:{fit:Fit;weights:Weights}){
 return <div className="tp-bars">{CRITERIA.map(c=>{const p=Math.round(fit.parts[c.key]*100),tone=p>=80?'ok':p>=50?'warn':'bad';
  return <div key={c.key} className="tp-bar" title={`${c.name}: ${fit.why[c.key]}`}><i><em className={weights[c.key]?tone:'off'} style={{width:p+'%'}}/></i>{c.short}</div>;})}</div>;
}
function Chips({fit}:{fit:Fit}){
 return <div className="tp-chips">{fit.stops.length?fit.stops.map(s=><span key={s} className="tp-chip bad">✕ {s}</span>):fit.gaps.map(([tone,g])=><span key={g} className={'tp-chip '+tone}>{g}</span>)}</div>;
}
function Source({person}:{person:TalentPerson}){const [label,cls]=SOURCES[person.source]||['',''];return <span className={'tp-badge '+cls}>{label}</span>;}

export default function TalentPool({grant,onStep}:{grant:string;onStep?:(step:TalentStep)=>void}){
 const[data,setData]=useState<Pool|null>(null),[older,setOlder]=useState(false),[loading,setLoading]=useState(true),[error,setError]=useState(''),[message,setMessage]=useState('');
 const[tab,setTab]=useState<Tab>('Talent Pool'),[filter,setFilter]=useState<Filter>(''),[job,setJob]=useState(''),[regionF,setRegionF]=useState(''),[siteF,setSiteF]=useState(''),[fitSiteF,setFitSiteF]=useState(''),[openSiteF,setOpenSiteF]=useState(''),[rulesSiteF,setRulesSiteF]=useState(''),[query,setQuery]=useState('');
 const[need,setNeed]=useState<NeedForm|null>(null),[hide,setHide]=useState(false),[picks,setPicks]=useState<string[]>([]);
 const[weights,setWeights]=useState<Weights>({...START_WEIGHTS});
 const[profileKey,setProfileKey]=useState(''),[comparing,setComparing]=useState(false),[adding,setAdding]=useState(false),[opening,setOpening]=useState(false);
 const[reasonFor,setReasonFor]=useState<{kind:'notSuitable'|'remove'|'closeOpening';id:string;name:string}|null>(null),[reason,setReason]=useState('');
 const[busy,setBusy]=useState(false),[panelError,setPanelError]=useState('');
 async function load(withOlder=older){
  setLoading(true);setError('');
  try{const result=await api<Pool>(grant,'talent-pool'+(withOlder?'?older=1':''),'GET',undefined,60000);setData(result);setWeights(result.weights);
   setNeed(current=>current||(result.openings.find(o=>!o.closedAt)?needOf(result.openings.find(o=>!o.closedAt)!):blankNeed(result.sites)));}
  catch(e){setError((e as Error).message);}finally{setLoading(false);}
 }
 useEffect(()=>{void load(older);},[grant,older]);
 async function act(body:Record<string,unknown>,done:string){
  setBusy(true);setPanelError('');
  try{await api(grant,'talent-pool','POST',body);setMessage(done);await load();return true;}
  catch(e){setPanelError((e as Error).message);return false;}finally{setBusy(false);}
 }
 const today=data?.today||'',people=data?.people||[],sitesForFit=data?.allSites||[];
 const notSuitable=useMemo(()=>new Map((data?.marks||[]).filter(m=>m.mark==='NOT_SUITABLE').map(m=>[m.key,m])),[data]);
 const shortlisted=(key:string,openingId?:string)=>(data?.marks||[]).find(m=>m.mark==='SHORTLIST'&&m.key===key&&(!openingId||m.openingId===openingId));
 const blocked=(p:TalentPerson)=>stopsOf(p,null,today).length>0;
 const counts={all:people.length,trial:people.filter(p=>p.source==='trial').length,ex:people.filter(p=>p.source==='ex').length,
  fresh:people.filter(p=>p.source==='walkin'||p.source==='referral').length,blocked:people.filter(blocked).length};
 const shown=people.filter(p=>{
  if(filter==='new'&&!['walkin','referral'].includes(p.source))return false;
  if(filter==='blocked'&&!blocked(p))return false;
  if(filter&&filter!=='new'&&filter!=='blocked'&&p.source!==filter)return false;
  if(job&&!p.jobs.includes(job))return false;
  if(regionF&&!p.near.some(n=>sitesForFit.find(s=>s.name===n)?.region===regionF))return false;
  if(siteF&&p.site!==siteF)return false;
  return matchesSmartSearch(query,p.name,p.ref,p.site,p.home,p.service?.designation);
 });
 const regionOf=(name:string)=>sitesForFit.find(s=>s.name===name)?.region||'';
 const siteCounts=(region:string)=>{const n=new Map<string,number>();for(const p of people)if(p.site&&(!region||!regionOf(p.site)||regionOf(p.site)===region))n.set(p.site,(n.get(p.site)||0)+1);
  return [...n].map(([name,count])=>({name,count})).sort((a,b)=>site(a.name).localeCompare(site(b.name)));};
 const siteOptions=useMemo(()=>siteCounts(regionF),[people,regionF,sitesForFit]);
 const fitSiteOptions=useMemo(()=>siteCounts(''),[people,sitesForFit]);
 const status=(p:TalentPerson):[string,string]=>{const s=stopsOf(p,null,today);if(s.length)return ['Cannot be taken','bad'];if(notSuitable.has(p.key))return ['Not suitable','grey'];if(shortlisted(p.key))return ['Shortlisted','info'];
  if(p.trial?.cleared)return ['Joining pending','ok'];if(p.trial&&p.trial.stage.startsWith('With'))return ['In approval','warn'];return ['Available','ok'];};
 const table=useTableSort(shown,(p,key)=>key==='name'?p.name:key==='source'?SOURCES[p.source]?.[0]:key==='post'?p.post:key==='licence'?p.licence.till:key==='years'?p.years:key==='trial'?p.trial?.on:
  key==='service'?p.service?.attendance?.pct??p.service?.left:key==='site'?p.site:key==='docs'?Object.values(p.docs).filter(Boolean).length:key==='updated'?p.updated:status(p)[0],{key:'updated',direction:'desc'});
 const ranked=useMemo(()=>need&&data?rankFor(people,need,weights,today,sitesForFit,new Set(notSuitable.keys())):[],[need,data,weights,people,today,notSuitable,sitesForFit]);
 const rankedShown=fitSiteF?ranked.filter(r=>r.person.site===fitSiteF):ranked;
 const allOpenings=data?.openings||[];
 const openingSites=useMemo(()=>{const n=new Map<string,number>();for(const o of allOpenings)if(o.site)n.set(o.site,(n.get(o.site)||0)+1);
  return [...n].map(([name,count])=>({name,count})).sort((a,b)=>site(a.name).localeCompare(site(b.name)));},[allOpenings]);
 const openingsShown=openSiteF?allOpenings.filter(o=>o.site===openSiteF):allOpenings;
 const profile=people.find(p=>p.key===profileKey);
 const openOpenings=(data?.openings||[]).filter(o=>!o.closedAt);
 function step(p:TalentPerson,n:Need){
  const s=nextStep(p,n);
  if(s==='Shortlist'){if(need?.openingId)void act({action:'shortlist',key:p.key,openingId:need.openingId},`${p.name} is shortlisted.`);else setMessage('Choose an opening in "What we need" to shortlist for it.');return;}
  const note=s==='Start rejoining'?`Rejoining ${p.name}: open the Rejoining Form tab and search ${p.ref||'the old Employee ID'}. The 3-month and Director rules there apply.`
   :s==='Fill joining form'?`${p.name} (${p.trial?.formNo}) is cleared to join: open the trial and take it to the Joining Form. The TF number merges into the new Employee ID at joining.`
   :`Trial for ${p.name}${p.mobile?' ('+p.mobile+')':''}: fill the Vehicle Trial Form for ${site(n.site)} (${n.job}) and send it to the Driver Trainer.`;
  onStep?.({menu:s==='Start rejoining'?'Employee Management':'Trial Form',note});
 }
 if(loading&&!data)return <section className="tp" aria-busy="true"><p role="status">Reading the Talent Pool…</p></section>;
 if(!data)return <section className="tp"><p role="alert" className="tp-error">{error||'The Talent Pool could not be read.'} <button className="mp-ghost" onClick={()=>void load()}>Try again</button></p></section>;
 return <section className="tp">
  <div className="tp-title"><div><h1>Talent Pool</h1><p>Everyone we could hire next or again: trial candidates not joined, ex-employees, walk-ins and referrals. The Fit Analyzer ranks them for an opening.</p></div>
   <div className="tp-acts"><button className="mp-ghost" onClick={()=>void load()} disabled={loading}><RefreshCw size={15}/> Refresh</button><button className="mp-add" onClick={()=>{setPanelError('');setAdding(true);}}><Plus size={16}/> Add candidate</button></div></div>
  {message&&<p className="tp-message" role="status">{message} <button aria-label="Dismiss" onClick={()=>setMessage('')}><X size={14}/></button></p>}
  {error&&<p className="tp-error" role="alert">{error}</p>}
  <div className="tp-tiles">{([['','In the pool',counts.all],['trial','Trial – not joined',counts.trial],['ex','Ex-employees',counts.ex],['new','Walk-ins & referrals',counts.fresh],['blocked','Cannot be taken now',counts.blocked]] as [Filter,string,number][]).map(([k,label,n])=>
   <button key={label} className={'tp-tile'+(filter===k&&tab==='Talent Pool'?' on':'')+(k==='blocked'?' bad':'')} onClick={()=>{setFilter(k);setTab('Talent Pool');}}><span>{label}</span><b>{n}</b></button>)}</div>
  <div className="tp-tabs" role="tablist">{TABS.map(t=><button key={t} role="tab" aria-selected={tab===t} className={tab===t?'on':''} onClick={()=>setTab(t)}>{t}{t==='Openings'&&<em>{openOpenings.length}</em>}</button>)}</div>

  {tab==='Talent Pool'&&<div className="mp-card">
   <div className="tp-bar-row"><Pills label="Source" options={FILTERS} value={filter} onChange={setFilter}/>
    <select aria-label="Job" value={job} onChange={e=>setJob(e.target.value)}><option value="">All jobs</option>{JOBS.map(j=><option key={j.job}>{j.job}</option>)}</select>
    <select aria-label="Region" value={regionF} onChange={e=>{const r=e.target.value;setRegionF(r);if(r&&siteF&&regionOf(siteF)&&regionOf(siteF)!==r)setSiteF('');}}><option value="">NCL and WCL</option><option>NCL</option><option>WCL</option></select>
    <select aria-label="Site" value={siteF} onChange={e=>setSiteF(e.target.value)}><option value="">All sites</option>{counted(siteOptions,siteF).map(o=><option key={o.value} value={o.value}>{o.label} ({o.count})</option>)}{siteF&&!siteOptions.some(o=>o.name===siteF)&&<option value={siteF}>{site(siteF)} (0)</option>}</select>
    <label className="tp-search"><Search size={15}/><input type="search" aria-label="Search the pool" data-smart-search placeholder="Name, TF no., Employee ID, site" value={query} onChange={e=>setQuery(e.target.value)}/></label>
    <label className="tp-check"><input type="checkbox" checked={older} onChange={e=>setOlder(e.target.checked)}/> Show older too{!older&&data.olderCount?` (${data.olderCount})`:''}</label>
    <span className="mp-note">{shown.length} of {people.length}</span></div>
   <div className="mp-table-wrap"><table className="mp-table tp-table"><thead><tr>
    {([['Candidate','name'],['Source','source'],['Post / jobs','post'],['Licence','licence'],['Experience','years'],['Last trial','trial'],['Earlier service','service'],['Site','site'],['Docs','docs'],['Updated','updated'],['Status','status']] as const).map(([l,k])=><SortableHeader key={k} label={l} sortKey={k} sort={table.sort} onSort={table.onSort}/>)}
   </tr></thead><tbody>{table.sorted.map(p=>{const [st,tone]=status(p),stop=stopsOf(p,null,today)[0];return <tr key={p.key} className="tp-row" onClick={()=>setProfileKey(p.key)}>
    <td className="mp-who"><strong>{p.name}{shortlisted(p.key)&&<Star size={13} className="tp-star-on"/>}</strong><span>{p.ref||'—'}{p.mobile?' · '+p.mobile:''}</span></td>
    <td><Source person={p}/></td>
    <td>{p.post||'—'}<span className="mp-dim tp-block">{p.jobs.join(', ')||'job not known'}</span></td>
    <td>{p.licence.classes.join(' + ')||(p.licence.onRecord?'On record':'—')}{p.licence.till&&<span className={'mp-dim tp-block'+(p.licence.till<today?' tp-bad':'')}>{p.licence.till<today?'expired ':'till '}{dmy(p.licence.till)}</span>}</td>
    <td>{yrs(p.years)}{p.source==='ex'&&p.years!==null&&<span className="mp-dim tp-block">with Caliber</span>}</td>
    <td>{p.trial?<><b className={p.trial.result==='PASS'?'tp-ok':p.trial.result==='FAIL'?'tp-bad':''}>{p.trial.result||'Waiting'}</b> {p.trial.jobs.join(', ')}<span className="mp-dim tp-block">{dmy(p.trial.on)} · {p.trial.stage}</span></>:'—'}</td>
    <td>{p.service?<>{site(p.service.site)}<span className="mp-dim tp-block">{p.service.attendance?p.service.attendance.pct+'% · ':''}{p.service.left?'left '+dmy(p.service.left):'leaving date not written'}</span></>:'—'}</td>
    <td>{site(p.site)}</td>
    <td title={DOCUMENTS.map(([k,n])=>(p.docs[k]?'✓ ':'✕ ')+n).join('\n')}>{Object.values(p.docs).filter(Boolean).length}/5</td>
    <td>{dmy(p.updated)||'—'}</td>
    <td><span className={'mp-chip '+(tone==='bad'?'warn':tone==='warn'?'amber':tone==='info'?'':tone)}>{st}</span>{stop&&<span className="mp-dim tp-block tp-bad">{stop}</span>}</td>
   </tr>;})}</tbody></table>{!shown.length&&<p className="mp-empty">Nobody in the pool matches.</p>}</div>
  </div>}

  {tab==='Fit Analyzer'&&need&&<div className="tp-an">
   <div className="mp-card tp-need"><h2>What we need</h2><p className="mp-sub">Pick an opening, or change the boxes for any need.</p>
    <label>Opening<select value={need.openingId} onChange={e=>{const o=openOpenings.find(x=>x.id===e.target.value);setNeed(o?needOf(o):{...need,openingId:''});setPicks([]);}}><option value="">— Any need (type below) —</option>{openOpenings.map(o=><option key={o.id} value={o.id}>{o.code} · {o.posts} × {o.job} · {site(o.site)}</option>)}</select></label>
    <label>Site<select value={need.site} onChange={e=>setNeed({...need,site:e.target.value,openingId:''})}>{siteChoices(sitesForFit,s=>({value:s.name,name:site(s.name)}),need.site).map(s=><option key={s.value} value={s.value}>{s.label}</option>)}</select></label>
    <label>Candidates from site<select aria-label="Candidates from site" value={fitSiteF} onChange={e=>{setFitSiteF(e.target.value);setPicks([]);}}><option value="">All sites</option>{counted(fitSiteOptions,fitSiteF).map(o=><option key={o.value} value={o.value}>{o.label} ({o.count})</option>)}{fitSiteF&&!fitSiteOptions.some(o=>o.name===fitSiteF)&&<option value={fitSiteF}>{site(fitSiteF)} (0)</option>}</select></label>
    <label>Job / vehicle<select value={need.job} onChange={e=>{const j=JOBS.find(x=>x.job===e.target.value)!;setNeed({...need,job:j.job,licence:j.licence,openingId:''});}}>{JOBS.map(j=><option key={j.job} value={j.job}>{j.job} ({j.post})</option>)}</select></label>
    <div className="tp-two"><label>Licence needed<select value={need.licence} onChange={e=>setNeed({...need,licence:e.target.value,openingId:''})}>{LICENCES.map(l=><option key={l}>{l}</option>)}</select></label>
     <label>Min. experience (yrs)<Choice label="Min. experience (yrs)" type="number" value={String(need.minYears)} options={MIN_YEARS} names={MIN_YEAR_NAMES} onChange={v=>setNeed({...need,minYears:Math.max(0,Math.min(40,Number(v)||0)),openingId:''})}/></label></div>
    <div className="tp-two"><label>Posts<input type="number" min={1} max={500} value={need.posts} onChange={e=>setNeed({...need,posts:Math.max(1,Number(e.target.value)||1)})}/></label>
     <label>Salary type<select value={need.salaryType} onChange={e=>setNeed({...need,salaryType:e.target.value})}><option>HPC</option><option>Non-HPC</option><option>Site Staff</option></select></label></div>
    <label className="tp-check"><input type="checkbox" checked={need.preferLocal} onChange={e=>setNeed({...need,preferLocal:e.target.checked,openingId:''})}/> Prefer people local to the site</label>
    <label className="tp-check"><input type="checkbox" checked={hide} onChange={e=>setHide(e.target.checked)}/> Hide people who cannot be taken</label>
    {!data.attendanceRead&&<p className="mp-note">The attendance of earlier service could not be read just now: it counts as neutral.</p>}
   </div>
   <div>{(()=>{const ok=rankedShown.filter(r=>!r.fit.stops.length&&!r.off),n=(name:string)=>ok.filter(r=>band(r.fit.score!).name===name).length;
    return <div className="tp-summary"><b>{need.posts} post{need.posts>1?'s':''} · {need.job} · {site(need.site)}{fitSiteF?' · candidates from '+site(fitSiteF):''}</b>
     <span className="mp-chip ok">{n('Strong fit')} strong</span><span className="mp-chip">{n('Good fit')} good</span><span className="mp-chip amber">{n('Possible')} possible</span><span className="mp-chip warn">{n('Weak')} weak</span>
     <span className="mp-chip grey">{rankedShown.length-ok.length} cannot be taken / not suitable</span></div>;})()}
    {(()=>{let rank=0;const rows=rankedShown.filter(r=>!hide||(!r.fit.stops.length&&!r.off));
     if(!rows.length)return <p className="mp-empty">{fitSiteF?'Nobody from '+site(fitSiteF)+' to rank.':'Nobody in the pool to rank.'}</p>;
     return rows.map(({person:p,fit,off})=>{const stopped=fit.stops.length>0;if(!stopped&&!off)rank++;const b=fit.score!==null?band(fit.score):null;const nxt=nextStep(p,need);
      return <div key={p.key} className={'tp-fit'+(stopped||off?' tp-dim':'')} onClick={()=>setProfileKey(p.key)}>
       <input type="checkbox" aria-label={'Compare '+p.name} disabled={stopped} checked={picks.includes(p.key)} onClick={e=>e.stopPropagation()} onChange={e=>setPicks(current=>e.target.checked?(current.length>=3?current:[...current,p.key]):current.filter(k=>k!==p.key))}/>
       <span className="tp-rank">{stopped||off?'—':rank}</span><Ring fit={fit}/>
       <div className="tp-who"><b>{p.name}</b> <Source person={p}/>{!stopped&&!off&&rank<=need.posts&&<span className="mp-chip ok">In the first {need.posts}</span>}{off&&<span className="mp-chip grey">Not suitable</span>}{shortlisted(p.key,need.openingId||undefined)&&<span className="mp-chip">★ Shortlisted</span>}
        <span className="mp-dim tp-block">{p.ref} · {p.jobs.join(', ')||'job not known'} · {yrs(p.years)}{p.home?' · '+p.home:''}</span>
        {b&&!stopped&&<span className={'tp-band '+b.tone}>{b.name}</span>}<Chips fit={fit}/></div>
       <Bars fit={fit} weights={weights}/>
       <div className="tp-fit-acts"><button className="mp-ghost mp-small" onClick={e=>{e.stopPropagation();setProfileKey(p.key);}}>Why this score</button>
        {!stopped&&<button className="mp-add tp-small" disabled={busy} onClick={e=>{e.stopPropagation();step(p,need);}}>{nxt}</button>}</div>
      </div>;});})()}
    {picks.length>=2&&<div className="tp-cmpbar"><span>{picks.length} ticked: {picks.map(k=>people.find(p=>p.key===k)?.name).join(', ')}</span><button className="mp-ghost mp-small" onClick={()=>setComparing(true)}>Compare side by side</button><button className="tp-link" onClick={()=>setPicks([])}>Clear</button></div>}
   </div></div>}

  {tab==='Openings'&&<>
   <div className="tp-bar-row"><select aria-label="Openings site" value={openSiteF} onChange={e=>setOpenSiteF(e.target.value)}><option value="">All sites</option>{counted(openingSites,openSiteF).map(o=><option key={o.value} value={o.value}>{o.label} ({o.count})</option>)}{openSiteF&&!openingSites.some(o=>o.name===openSiteF)&&<option value={openSiteF}>{site(openSiteF)} (0)</option>}</select>
    <span className="mp-note">{openingsShown.length} of {allOpenings.length} openings</span></div>
   <div className="tp-vgrid">{openingsShown.map(o=>{const n=needOf(o),fits=people.map(p=>fitOf(p,n,weights,today,sitesForFit)).filter(f=>f.score!==null);
    const strong=fits.filter(f=>f.score!>=80).length,good=fits.filter(f=>f.score!>=60&&f.score!<80).length,shorts=(data.marks||[]).filter(m=>m.mark==='SHORTLIST'&&m.openingId===o.id).length,pct=(x:number)=>Math.min(100,x/o.posts*100);
    return <div key={o.id} className={'mp-card tp-vac'+(o.closedAt?' tp-dim':'')}><span className="mp-dim">{o.code} · {o.addedBy} · {dmy(String(o.addedAt).slice(0,10))}</span>
     <h2>{o.posts} × {o.job}</h2><p className="mp-sub">{site(o.site)} · {o.licence} · {o.minYears}+ yrs · {o.salaryType||'—'}{o.preferLocal?' · local preferred':''}</p>
     {o.closedAt?<p className="mp-note">Closed: {o.closeReason}</p>:<><div className="tp-fill"><i className="ok" style={{width:pct(strong)+'%'}}/><i className="info" style={{width:pct(good)+'%'}}/></div>
      <p className="tp-nums"><b className="tp-ok">{strong}</b> strong · <b>{good}</b> good · <b>{shorts}</b> shortlisted · for {o.posts} posts</p>
      <div className="mp-acts"><button className="mp-add tp-small" onClick={()=>{setNeed(n);setPicks([]);setTab('Fit Analyzer');}}>Analyse fit</button><button className="mp-ghost mp-small" onClick={()=>{setReason('');setPanelError('');setReasonFor({kind:'closeOpening',id:o.id,name:o.code});}}>Close</button></div></>}
    </div>;})}
   <button className="mp-card tp-new" onClick={()=>{setPanelError('');setOpening(true);}}><Plus size={18}/> New opening</button></div></>}

  {tab==='Fit rules'&&<div className="tp-rules">
   <div className="mp-card"><h2>How a fit is scored</h2><p className="mp-sub">Move a weight and the Fit Analyzer ranks again at once. The score is out of 100 whatever the weights add up to.{data.rulesBy?` Saved by ${data.rulesBy}.`:''}</p>
    {CRITERIA.map(c=><div key={c.key} className="tp-w"><div><b>{c.name}</b><span className="mp-dim tp-block">{c.about}</span></div>
     <input type="range" min={0} max={WEIGHT_MAX} step={5} aria-label={c.name+' weight'} value={weights[c.key]} onChange={e=>setWeights({...weights,[c.key]:Number(e.target.value)})}/><b>{weights[c.key]}</b></div>)}
    <div className="mp-acts tp-left"><span className="mp-note">Weights add up to {Object.values(weights).reduce((a,b)=>a+b,0)}</span>
     <button className="mp-ghost mp-small" onClick={()=>setWeights(data.weights)}>Undo changes</button><button className="mp-ghost mp-small" onClick={()=>setWeights({...START_WEIGHTS})}>Starting weights</button>
     {data.canEditRules?<button className="mp-add tp-small" disabled={busy||JSON.stringify(weights)===JSON.stringify(data.weights)} onClick={()=>void act({action:'weights',weights,version:data.rulesVersion},'The fit weights are saved for every site.')}>Save for every site</button>
      :<span className="mp-note">Only a head office login saves the weights. What you move here is for your screen only.</span>}</div>
    {panelError&&tab==='Fit rules'&&<p className="tp-error" role="alert">{panelError}</p>}
   </div>
   <div>{need&&(()=>{const rows=rulesSiteF?ranked.filter(r=>r.person.site===rulesSiteF):ranked,ok=rows.filter(r=>!r.fit.stops.length&&!r.off),n=(name:string)=>ok.filter(r=>band(r.fit.score!).name===name).length;
    return <div className="mp-card"><h2>See the weights on a site</h2><p className="mp-sub">How the weights above place the candidates of a site, for {need.job} at {site(need.site)} (What we need on the Fit Analyzer). It changes as you move a weight.</p>
     <div className="tp-bar-row"><select aria-label="Fit rules site" value={rulesSiteF} onChange={e=>setRulesSiteF(e.target.value)}><option value="">All sites</option>{counted(fitSiteOptions,rulesSiteF).map(o=><option key={o.value} value={o.value}>{o.label} ({o.count})</option>)}{rulesSiteF&&!fitSiteOptions.some(o=>o.name===rulesSiteF)&&<option value={rulesSiteF}>{site(rulesSiteF)} (0)</option>}</select></div>
     <p className="tp-summary"><span className="mp-chip ok">{n('Strong fit')} strong</span><span className="mp-chip">{n('Good fit')} good</span><span className="mp-chip amber">{n('Possible')} possible</span><span className="mp-chip warn">{n('Weak')} weak</span><span className="mp-chip grey">{rows.length-ok.length} cannot be taken / not suitable</span></p>
     {ok.length?<ol className="tp-list" aria-label="Top of the site">{ok.slice(0,5).map(r=><li key={r.person.key}><b>{r.fit.score}</b> {r.person.name} <span className="mp-dim">{r.person.ref}</span></li>)}</ol>:<p className="mp-empty">Nobody to rank here.</p>}
    </div>;})()}
    <div className="mp-card"><h2>Never taken (hard stops)</h2><p className="mp-sub">HR Pulse's own rules. A person caught by one has ✕ and no score, and no next step.</p>
    <ul className="tp-list"><li><b>Directors rejected the trial</b> — their decision is final, for that Aadhaar.</li><li><b>Under 18 years</b> on today's date.</li><li><b>Rejoining within 3 months</b> of the last exit — "can rejoin from …".</li><li><b>Licence expired</b> for a job that needs a licence.</li><li><b>Re-trial date not reached</b> after a failed trial.</li></ul>
    <h2>Warnings (can be taken)</h2><ul className="tp-list"><li><span className="mp-chip amber">Director needed</span> left as Absconded or Terminated.</li><li><span className="mp-chip amber">Renew licence</span> expires within 60 days.</li><li><span className="mp-chip amber">Trial needed</span> no trial passed for this job.</li></ul></div>
    <div className="mp-card"><h2>Bands</h2><p className="tp-summary"><span className="mp-chip ok">80+ Strong fit</span><span className="mp-chip">60–79 Good fit</span><span className="mp-chip amber">40–59 Possible</span><span className="mp-chip warn">below 40 Weak</span></p></div></div>
  </div>}

  {profile&&need&&<ProfilePanel person={profile} need={need} weights={weights} today={today} sites={sitesForFit} busy={busy} notSuitable={notSuitable.get(profile.key)} shortlist={shortlisted(profile.key,need.openingId||undefined)}
   onClose={()=>setProfileKey('')} onStep={()=>{setProfileKey('');step(profile,need);}}
   onShortlist={()=>need.openingId?void act({action:'shortlist',key:profile.key,openingId:need.openingId},`${profile.name} is shortlisted.`):setMessage('Choose an opening in "What we need" to shortlist for it.')}
   onUnmark={id=>void act({action:'unmark',id},'Done.')} onNotSuitable={()=>{setReason('');setPanelError('');setReasonFor({kind:'notSuitable',id:profile.key,name:profile.name});}}
   onRemove={profile.source==='walkin'||profile.source==='referral'?()=>{setReason('');setPanelError('');setReasonFor({kind:'remove',id:profile.id,name:profile.name});}:undefined}/>}
  {comparing&&need&&<ComparePanel people={picks.map(k=>people.find(p=>p.key===k)).filter((p):p is TalentPerson=>!!p)} need={need} weights={weights} today={today} sites={sitesForFit} onClose={()=>setComparing(false)} onStep={p=>{setComparing(false);step(p,need);}}/>}
  {reasonFor&&<SidePanel title={reasonFor.kind==='notSuitable'?'Not suitable':reasonFor.kind==='remove'?'Remove from the pool':'Close opening'} sub={reasonFor.name} busy={busy} onClose={()=>setReasonFor(null)}>
   <form className="tp-form" onSubmit={async(e:FormEvent)=>{e.preventDefault();const ok=await act(reasonFor.kind==='notSuitable'?{action:'notSuitable',key:reasonFor.id,reason}:{action:reasonFor.kind,id:reasonFor.id,reason},
     reasonFor.kind==='notSuitable'?`${reasonFor.name} is marked not suitable.`:reasonFor.kind==='remove'?`${reasonFor.name} is removed from the pool.`:`${reasonFor.name} is closed.`);if(ok){setReasonFor(null);setProfileKey('');}}}>
    <p className="mp-sub">{reasonFor.kind==='notSuitable'?'The person stays in the pool, marked, at the bottom of every ranking.':reasonFor.kind==='remove'?'The line is kept with the reason; it is not deleted.':'Its shortlist goes with it. The opening is kept with the reason.'}</p>
    <label>Reason<Choice key={reasonFor.kind+reasonFor.id} label="Reason" value={reason} options={reasonFor.kind==='notSuitable'?TP_REASONS.notSuitable:reasonFor.kind==='remove'?TP_REASONS.remove:TP_REASONS.closeOpening} onChange={setReason} maxLength={500} required/></label>
    {panelError&&<p className="tp-error" role="alert">{panelError}</p>}
    <div className="mp-acts"><button type="button" className="mp-ghost" onClick={()=>setReasonFor(null)}>Cancel</button><button className="mp-add" disabled={busy||reason.trim().length<5}>Save</button></div></form></SidePanel>}
  {adding&&<AddPanel sites={data.sites} allSites={sitesForFit} busy={busy} error={panelError} onClose={()=>setAdding(false)} onSave={async body=>{if(await act({action:'add',...body},`${body.name} is added to the pool.`))setAdding(false);}}/>}
  {opening&&<OpeningPanel sites={data.sites} busy={busy} error={panelError} onClose={()=>setOpening(false)} onSave={async body=>{if(await act({action:'opening',...body},'The opening is added.'))setOpening(false);}}/>}
 </section>;
}

function ProfilePanel({person:p,need,weights,today,sites,busy,notSuitable,shortlist,onClose,onStep,onShortlist,onUnmark,onNotSuitable,onRemove}:{person:TalentPerson;need:Need;weights:Weights;today:string;sites:{name:string;code:string}[];busy:boolean;
 notSuitable?:Mark;shortlist?:Mark;onClose:()=>void;onStep:()=>void;onShortlist:()=>void;onUnmark:(id:string)=>void;onNotSuitable:()=>void;onRemove?:()=>void}){
 const fit=fitOf(p,need,weights,today,sites),b=fit.score!==null?band(fit.score):null,total=Object.values(weights).reduce((a,c)=>a+c,0)||1;
 const history:[string,string][]=[];
 if(p.service?.joined)history.push([p.service.joined,`Joined Caliber at ${site(p.service.site)} as ${p.service.designation||'—'}`]);
 if(p.service?.left)history.push([p.service.left,`Left${p.service.reason?': '+p.service.reason:''}${p.service.attendance?` · ${p.service.attendance.pct}% attendance in ${p.service.attendance.days} locked days`:''}`]);
 if(p.trial)history.push([p.trial.on,`Trial ${p.trial.formNo}: ${p.trial.result||'result not entered'}${p.trial.jobs.length?' on '+p.trial.jobs.join(', '):''} at ${site(p.trial.site)} · ${p.trial.stage}`]);
 if(p.source==='walkin'||p.source==='referral')history.push([p.updated,`Added to the pool${p.addedBy?' by '+p.addedBy:''}`]);
 history.sort((a,c)=>a[0]<c[0]?-1:1);
 return <SidePanel title={p.name} sub={<><Source person={p}/> {p.ref} · fit for {need.job} at {site(need.site)}</>} busy={busy} onClose={onClose}>
  <div className="tp-panel">
   <div className="tp-head"><Ring fit={fit}/><div>{b?<span className={'tp-band '+b.tone}>{b.name}</span>:<span className="tp-band bad">Cannot be taken</span>}<Chips fit={fit}/></div></div>
   <h3>Why this score</h3>
   <table className="mp-table tp-bk"><thead><tr><th>Check</th><th>Weight</th><th>Got</th><th>Points</th><th>What we found</th></tr></thead><tbody>
    {CRITERIA.map(c=>{const part=fit.parts[c.key];return <tr key={c.key}><td>{c.name}</td><td className="mp-num">{weights[c.key]}</td><td className={'mp-num '+(part>=.8?'tp-ok':part>=.5?'tp-warn':'tp-bad')}><b>{Math.round(part*100)}%</b></td><td className="mp-num">{(weights[c.key]*part/total*100).toFixed(1)}</td><td className="mp-dim">{fit.why[c.key]}</td></tr>;})}
   </tbody><tfoot><tr><td colSpan={3}>Total</td><td className="mp-num">{fit.score??'—'}</td><td/></tr></tfoot></table>
   <h3>Details</h3>
   <dl className="tp-kv"><dt>Reference</dt><dd>{p.ref||'—'}</dd><dt>Aadhaar</dt><dd>{p.aadhaar||'Not on record'}</dd><dt>Mobile</dt><dd>{p.mobile||'—'}</dd><dt>Date of birth</dt><dd>{dmy(p.dob)||'—'}</dd>
    <dt>Site</dt><dd>{site(p.site)}</dd><dt>Local to</dt><dd>{p.near.map(site).join(', ')||'—'}{p.home?' · '+p.home:''}</dd><dt>Post / jobs</dt><dd>{p.post||'—'} · {p.jobs.join(', ')||'job not known'}</dd>
    <dt>Licence</dt><dd>{p.licence.classes.join(' + ')||(p.licence.onRecord?'On record, class not written':'Not on record')}{p.licence.till?' · till '+dmy(p.licence.till):''}</dd><dt>Experience</dt><dd>{yrs(p.years)}</dd>
    {p.referredBy&&<><dt>Referred by</dt><dd>{p.referredBy}</dd></>}{p.remarks&&<><dt>Remarks</dt><dd>{p.remarks}</dd></>}</dl>
   <h3>Documents</h3><dl className="tp-kv">{DOCUMENTS.map(([k,n])=><><dt key={k+'t'}>{n}</dt><dd key={k} className={p.docs[k]?'tp-ok':'tp-bad'}>{p.docs[k]?'On record':'Missing'}</dd></>)}</dl>
   {history.length>0&&<><h3>History</h3><ol className="tp-tl">{history.map(([d,t])=><li key={d+t}><b>{dmy(d)||'—'}</b> · {t}</li>)}</ol></>}
   {notSuitable&&<p className="mp-note">Marked not suitable by {notSuitable.by}: {notSuitable.reason} <button className="tp-link" disabled={busy} onClick={()=>onUnmark(notSuitable.id)}>Undo</button></p>}
   <div className="mp-acts">{onRemove&&<button className="mp-ghost mp-danger" onClick={onRemove}>Remove</button>}
    {!fit.stops.length&&<>{shortlist?<button className="mp-ghost" disabled={busy} onClick={()=>onUnmark(shortlist.id)}><Star size={14} className="tp-star-on"/> Shortlisted</button>:<button className="mp-ghost" disabled={busy} onClick={onShortlist}><Star size={14}/> Shortlist</button>}
     {!notSuitable&&<button className="mp-ghost" onClick={onNotSuitable}>Not suitable</button>}<button className="mp-add" onClick={onStep}><UserCheck size={15}/> {nextStep(p,need)}</button></>}</div>
  </div></SidePanel>;
}

function ComparePanel({people,need,weights,today,sites,onClose,onStep}:{people:TalentPerson[];need:Need;weights:Weights;today:string;sites:{name:string;code:string}[];onClose:()=>void;onStep:(p:TalentPerson)=>void}){
 const fits=people.map(p=>({p,fit:fitOf(p,need,weights,today,sites)}));
 const best=(key:keyof Weights)=>Math.max(...fits.map(x=>x.fit.parts[key])),top=Math.max(...fits.map(x=>x.fit.score??-1));
 return <SidePanel title={`Compare ${people.length} people`} sub={`${need.job} · ${site(need.site)}`} onClose={onClose}>
  <div className="mp-table-wrap"><table className="mp-table tp-cmp"><thead><tr><th/>{fits.map(x=><th key={x.p.key}>{x.p.name}</th>)}</tr></thead><tbody>
   <tr><td>Fit score</td>{fits.map(x=><td key={x.p.key} className={x.fit.score===top?'tp-best':''}><b>{x.fit.score??'✕'}</b> {x.fit.score!==null?band(x.fit.score).name:''}</td>)}</tr>
   <tr><td>Source</td>{fits.map(x=><td key={x.p.key}><Source person={x.p}/> {x.p.ref}</td>)}</tr>
   {CRITERIA.map(c=><tr key={c.key}><td>{c.name}</td>{fits.map(x=><td key={x.p.key} className={x.fit.parts[c.key]===best(c.key)?'tp-best':''}><b>{Math.round(x.fit.parts[c.key]*100)}%</b><span className="mp-dim tp-block">{x.fit.why[c.key]}</span></td>)}</tr>)}
   <tr><td>Watch out</td>{fits.map(x=><td key={x.p.key}><Chips fit={x.fit}/></td>)}</tr>
   <tr><td>Next step</td>{fits.map(x=><td key={x.p.key}>{!x.fit.stops.length&&<button className="mp-add tp-small" onClick={()=>onStep(x.p)}>{nextStep(x.p,need)}</button>}</td>)}</tr>
  </tbody></table></div><p className="mp-note">Green: the best of the ones ticked on that line.</p></SidePanel>;
}

function AddPanel({sites,allSites,busy,error,onClose,onSave}:{sites:Site[];allSites:{name:string}[];busy:boolean;error:string;onClose:()=>void;onSave:(body:Record<string,unknown>&{name:string})=>void}){
 const[f,setF]=useState({source:'walkin',referredBy:'',name:'',aadhaar:'',mobile:'',dob:'',home:'',siteId:sites[0]?.id||'',near:[] as string[],post:'',jobs:[] as string[],years:'',licenceClasses:[] as string[],licenceNo:'',licenceTill:'',docs:{} as Record<string,boolean>,remarks:''});
 const set=(k:keyof typeof f)=>(e:{target:{value:string}})=>setF({...f,[k]:e.target.value});
 const toggle=(k:'near'|'jobs'|'licenceClasses',v:string)=>setF({...f,[k]:f[k].includes(v)?f[k].filter(x=>x!==v):[...f[k],v]});
 return <SidePanel title="Add candidate" sub="Walk-ins and referrals. Trial candidates and employees who left come in by themselves." busy={busy} onClose={onClose}>
  <form className="tp-form" onSubmit={e=>{e.preventDefault();onSave({...f,name:f.name.trim()});}}>
   <div className="tp-two"><label>Source<select value={f.source} onChange={set('source')}><option value="walkin">Walk-in</option><option value="referral">Referral</option></select></label>
    {f.source==='referral'&&<label>Referred by (Employee ID)<input value={f.referredBy} onChange={set('referredBy')} placeholder="CMLL…" required/></label>}</div>
   <label>Full name<input value={f.name} onChange={set('name')} required minLength={2} maxLength={100}/></label>
   <div className="tp-two"><label>Aadhaar No.<input value={f.aadhaar} onChange={set('aadhaar')} inputMode="numeric" required placeholder="12 digits"/></label><label>Mobile<input value={f.mobile} onChange={set('mobile')} inputMode="numeric" required placeholder="10 digits"/></label></div>
   <div className="tp-two"><label>Date of birth<input type="date" value={f.dob} onChange={set('dob')}/></label><label>Home (village, district)<input value={f.home} onChange={set('home')} maxLength={100}/></label></div>
   <label>Added at site<select value={f.siteId} onChange={set('siteId')}>{siteChoices(sites,s=>({value:s.id,name:site(s.name)}),f.siteId).map(s=><option key={s.value} value={s.value}>{s.label}</option>)}</select></label>
   <fieldset><legend>Local to (blank: the site above)</legend><div className="tp-boxes">{allSites.map(s=><label key={s.name}><input type="checkbox" checked={f.near.includes(s.name)} onChange={()=>toggle('near',s.name)}/> {site(s.name)}</label>)}</div></fieldset>
   <div className="tp-two"><label>Post<select value={f.post} onChange={set('post')}><option value="">—</option><option>Driver</option><option>Operator</option></select></label><label>Experience (years)<Choice label="Experience (years)" type="number" value={String(f.years)} options={YEARS} names={YEAR_NAMES} onChange={v=>setF({...f,years:v})}/></label></div>
   <fieldset><legend>Jobs / vehicles</legend><div className="tp-boxes">{JOBS.map(j=><label key={j.job}><input type="checkbox" checked={f.jobs.includes(j.job)} onChange={()=>toggle('jobs',j.job)}/> {j.job}</label>)}</div></fieldset>
   <fieldset><legend>Licence class</legend><div className="tp-boxes">{['HMV','LMV','HEMM'].map(c=><label key={c}><input type="checkbox" checked={f.licenceClasses.includes(c)} onChange={()=>toggle('licenceClasses',c)}/> {c}</label>)}</div></fieldset>
   <div className="tp-two"><label>Licence No.<input value={f.licenceNo} onChange={set('licenceNo')} maxLength={40}/></label><label>Licence valid till<input type="date" value={f.licenceTill} onChange={set('licenceTill')}/></label></div>
   <fieldset><legend>Documents seen</legend><div className="tp-boxes">{DOCUMENTS.map(([k,n])=><label key={k}><input type="checkbox" checked={!!f.docs[k]} onChange={e=>setF({...f,docs:{...f.docs,[k]:e.target.checked}})}/> {n}</label>)}</div></fieldset>
   <label>Remarks<textarea rows={2} value={f.remarks} onChange={set('remarks')} maxLength={500}/></label>
   {error&&<p className="tp-error" role="alert">{error}</p>}
   <div className="mp-acts"><button type="button" className="mp-ghost" onClick={onClose}>Cancel</button><button className="mp-add" disabled={busy}>Add to pool</button></div>
  </form></SidePanel>;
}

function OpeningPanel({sites,busy,error,onClose,onSave}:{sites:Site[];busy:boolean;error:string;onClose:()=>void;onSave:(body:Record<string,unknown>)=>void}){
 const[f,setF]=useState({siteId:sites[0]?.id||'',job:JOBS[0].job,licence:JOBS[0].licence,minYears:'2',posts:'1',salaryType:'HPC',preferLocal:true,remarks:''});
 return <SidePanel title="New opening" sub="Site HR adds the posts to fill. The Fit Analyzer ranks the pool for it." busy={busy} onClose={onClose}>
  <form className="tp-form" onSubmit={e=>{e.preventDefault();onSave({...f,minYears:Number(f.minYears),posts:Number(f.posts)});}}>
   <label>Site<select value={f.siteId} onChange={e=>setF({...f,siteId:e.target.value})}>{siteChoices(sites,s=>({value:s.id,name:site(s.name)}),f.siteId).map(s=><option key={s.value} value={s.value}>{s.label}</option>)}</select></label>
   <label>Job / vehicle<select value={f.job} onChange={e=>{const j=JOBS.find(x=>x.job===e.target.value)!;setF({...f,job:j.job,licence:j.licence});}}>{JOBS.map(j=><option key={j.job} value={j.job}>{j.job} ({j.post})</option>)}</select></label>
   <div className="tp-two"><label>Licence needed<select value={f.licence} onChange={e=>setF({...f,licence:e.target.value})}>{LICENCES.map(l=><option key={l}>{l}</option>)}</select></label>
    <label>Min. experience (yrs)<Choice label="Min. experience (yrs)" type="number" value={String(f.minYears)} options={MIN_YEARS} names={MIN_YEAR_NAMES} onChange={v=>setF({...f,minYears:v})}/></label></div>
   <div className="tp-two"><label>Posts<input type="number" min={1} max={500} value={f.posts} onChange={e=>setF({...f,posts:e.target.value})} required/></label>
    <label>Salary type<select value={f.salaryType} onChange={e=>setF({...f,salaryType:e.target.value})}><option>HPC</option><option>Non-HPC</option><option>Site Staff</option></select></label></div>
   <label className="tp-check"><input type="checkbox" checked={f.preferLocal} onChange={e=>setF({...f,preferLocal:e.target.checked})}/> Prefer people local to the site</label>
   <label>Remarks<textarea rows={2} value={f.remarks} onChange={e=>setF({...f,remarks:e.target.value})} maxLength={500}/></label>
   {error&&<p className="tp-error" role="alert">{error}</p>}
   <div className="mp-acts"><button type="button" className="mp-ghost" onClick={onClose}>Cancel</button><button className="mp-add" disabled={busy}>Add opening</button></div>
  </form></SidePanel>;
}
