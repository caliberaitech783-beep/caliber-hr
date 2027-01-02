// Salary Tracker (owner, 2 Dec 2026): one screen to follow a month's salary site by site across payroll Sr 1 to 13.
// Drawn in the owner's report steps: Step 1 one line per site (13 boxes, where it stands, who it waits with, the last
// movement, who is signed in, the problems of the last 24 hours); Step 2 the pressed site: where it stands Sr by Sr,
// its people, and the refused or failed requests they saw; Step 3 a pressed person's payroll actions and problems.
// The screen only reads. It changes nothing, and it does not open the reads of the other payroll screens.
// Rule: shared/salary-tracker.mjs; reads: server/routes/salary-tracker.mjs.
import React,{useEffect,useMemo,useRef,useState} from 'react';
import {TRACKER_STEPS,STATE_LABEL,defaultTrackerMonth,trackerStamp,idleWords,dayBox} from '../shared/salary-tracker.mjs';
import {monthLabel} from '../shared/final-roster.mjs';
import './caliber-recheck.css';
import './attendance-masters.css';
import './salary-tracker.css';
import {pulsePage} from '../../bridge';

const count=value=>Number(value||0).toLocaleString('en-IN');
const shortDate=date=>date?date.slice(8,10)+'-'+date.slice(5,7)+'-'+date.slice(0,4):'';
const indiaToday=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const STATES=['done','work','stop','none','optional'];
const LEGEND={done:'the step is complete',work:'someone has it in hand, or it is their turn',stop:'it cannot move until the stop is cleared',none:'the salary has not reached this step',optional:'may be skipped'};

const State=({state})=><span className={'st-chip st-'+state}>{STATE_LABEL[state]||''}</span>;
const Boxes=({steps})=><span className="st-boxes">{steps.map(step=><span key={step.sr} className={'st-box st-'+step.state}
 title={`Sr ${step.sr} · ${TRACKER_STEPS[step.sr-1]?.title||''} · ${STATE_LABEL[step.state]||''}`}>{step.sr}</span>)}</span>;
// What stops a step, and what is still to be put right under a step already done, are counted together as "to fix".
const toFix=line=>line.stops?.length?`${count(line.stops.length)} to fix`:'';
const standsText=line=>line.standsAt?`Sr ${line.standsAt.sr} · ${line.standsAt.title}`:toFix(line)?`Every step is done · ${toFix(line)}`:'Every step is complete';

// On its own page (?page=salary-tracker) it has its heading and its month picker. Inside the Payroll Dashboard (Sr 2) the
// page passes embedded (the page has the heading), month (the page's month: the picker here is hidden), its fetcher and
// active (false while another Sr No of the page is on screen: nothing is read then).
export default function SalaryTracker({session,ReportSection,fetcher=fetch,embedded=false,month:pageMonth='',active=true}){
 const headers=useMemo(()=>({Authorization:`Bearer ${session.token}`}),[session.token]);
 const [ownMonth,setMonth]=useState(()=>defaultTrackerMonth(indiaToday()));
 const month=pageMonth||ownMonth;
 const [list,setList]=useState(null),[detail,setDetail]=useState(null),[site,setSite]=useState(''),[person,setPerson]=useState('');
 const [busy,setBusy]=useState(false),[reading,setReading]=useState(false),[error,setError]=useState('');
 const run=useRef(0),siteRun=useRef(0),readMonth=useRef('');
 // Every request of this screen is a plain read.
 const ask=async url=>{
  const response=await fetcher(url,{cache:'no-store',headers}),answer=await response.json().catch(()=>({}));
  if(!response.ok)throw new Error(answer.error||'The Salary Tracker is unavailable.');
  return answer;
 };
 const loadSites=async()=>{
  const mine=++run.current;setBusy(true);setError('');
  try{const answer=await ask('/api/salary/tracker?month='+month);if(run.current===mine)setList(answer);}
  catch(e){if(run.current===mine)setError(e.message);}
  finally{if(run.current===mine)setBusy(false);}
 };
 const loadSite=async(name=site)=>{
  if(!name)return;
  const mine=++siteRun.current;setReading(true);setError('');
  try{const answer=await ask(`/api/salary/tracker/site?site=${encodeURIComponent(name)}&month=${month}`);if(siteRun.current===mine)setDetail(answer);}
  catch(e){if(siteRun.current===mine){setError(e.message);setDetail(null);}}
  finally{if(siteRun.current===mine)setReading(false);}
 };
 const refresh=()=>{void loadSites();void loadSite();};
 // An answer that arrives after the screen is closed is dropped; a screen opened again reads again.
 useEffect(()=>()=>{run.current++;siteRun.current++;readMonth.current='';},[]);
 // The month is read once it is chosen and the screen is in front. A month changed on the page while another Sr No is
 // on screen is read when this one is shown again.
 useEffect(()=>{
  if(!active||readMonth.current===month)return;
  readMonth.current=month;setList(null);setDetail(null);setPerson('');void loadSites();if(site)void loadSite(site);
 },[month,active]);
 const openSite=name=>{setSite(name);setPerson('');setDetail(null);void loadSite(name);};
 const openPerson=login=>{setPerson(login);requestAnimationFrame(()=>document.getElementById('st-step3')?.scrollIntoView({behavior:'smooth',block:'start'}));};

 // The answer on screen may still be the month before a change of month: the titles name the month chosen.
 const sites=list?.sites||[],label=(list?.month===month&&list.monthLabel)||monthLabel(month);
 const siteColumns=[
  {key:'site',label:'Site',value:r=>r.site,render:r=><span>{r.site}{r.region&&<span className="cr-sub">{r.region}</span>}</span>},
  {key:'steps',label:'Sr 1 to 13',value:r=>r.steps.map(step=>`${step.sr} ${STATE_LABEL[step.state]}`).join(', '),render:r=><Boxes steps={r.steps}/>},
  {key:'stands',label:'Stands at',value:r=>standsText(r),render:r=><span>{standsText(r)}{r.standsAt&&<span className="cr-sub"><State state={r.standsAt.state}/></span>}</span>},
  {key:'waiting',label:'Waiting with',value:r=>r.waitingWith,render:r=><span>{r.waitingWith}{toFix(r)&&<span className="cr-sub st-stop-text" title={r.stops.join('\n')}>{toFix(r)}</span>}</span>},
  {key:'moved',label:'Last movement',value:r=>trackerStamp(r.lastMovementAt),render:r=>r.lastMovementAt
   ?<span>{trackerStamp(r.lastMovementAt)}{r.standsAt&&<span className="cr-sub">{idleWords(r.lastMovementAt,list?.readAt)}</span>}</span>:<span className="st-quiet">No movement yet</span>},
  {key:'signed',label:'Signed in now',value:r=>`${r.signedIn} of ${r.people}`,render:r=><span>{r.signedIn} of {r.people}{r.signedInNames.length>0&&<span className="cr-sub">{r.signedInNames.join(', ')}</span>}</span>},
  {key:'problems',label:'Problems (24 h)',value:r=>r.problems24h,render:r=><span className={r.problems24h>0?'st-stop-text st-figure':'st-figure'}>{count(r.problems24h)}</span>}];

 const line=detail?.line,steps=detail?.steps||[],people=detail?.people||[],problems=detail?.problems||[],actions=detail?.actions||[],days=detail?.days||[];
 const chosen=people.find(one=>one.login===person);
 const stepColumns=[
  {key:'title',label:'Payroll step',value:r=>`Sr ${r.sr} · ${r.title}`},
  {key:'state',label:'State',value:r=>STATE_LABEL[r.state]||'',render:r=><State state={r.state}/>},
  {key:'text',label:'Detail',value:r=>[r.text,...r.stops].filter(Boolean).join(' '),render:r=><span className="st-detail">{r.text}{r.stops.map((stop,i)=><span key={i} className="cr-sub st-stop-text">{stop}</span>)}</span>},
  {key:'by',label:'By',value:r=>r.by||''},
  {key:'at',label:'When',value:r=>trackerStamp(r.at)},
  {key:'open',label:'Open',value:r=>pulsePage(r.page),render:r=><a className="st-open" href={pulsePage(r.page)} data-pulse-page={r.page} target="_blank" rel="noopener noreferrer" title={'Open the screen where Sr '+r.sr+' is done'}>Open</a>}];
 const peopleColumns=[
  {key:'role',label:'Role',value:r=>r.roles.join(', ')},
  {key:'name',label:'Name',value:r=>r.name,render:r=><span>{r.name}{r.name!==r.login&&<span className="cr-sub">{r.login}</span>}</span>},
  {key:'signed',label:'Signed in now',value:r=>r.signedIn?'Yes':'No',render:r=><span className={'st-chip '+(r.signedIn?'st-done':'st-none')}>{r.signedIn?'Yes':'No'}</span>},
  {key:'seen',label:'Last seen',value:r=>trackerStamp(r.lastSeenAt)||'No sign-in on record'},
  {key:'action',label:'Last payroll action',value:r=>r.lastAction?.what||'',render:r=>r.lastAction?<span className="st-detail">{r.lastAction.what}</span>:<span className="st-quiet">None recorded</span>},
  {key:'when',label:'When',value:r=>trackerStamp(r.lastAction?.at)},
  {key:'problems',label:'Problems (7 days)',value:r=>r.problems,render:r=><span className={r.problems>0?'st-stop-text st-figure':'st-figure'}>{count(r.problems)}</span>},
  {key:'turn',label:'Turn',value:r=>r.turn?'Their turn':'',render:r=>r.turn?<span className="st-chip st-work">Their turn</span>:null}];
 const problemColumns=[
  {key:'at',label:'When',value:r=>trackerStamp(r.at)},
  {key:'name',label:'Who',value:r=>r.name},
  {key:'what',label:'Tried to',value:r=>r.what,render:r=><span>{r.what}{!r.siteNamed&&<span className="cr-sub">The request did not name a site.</span>}</span>},
  {key:'message',label:'Message',value:r=>r.message,render:r=><span className="st-detail st-stop-text">{r.message}</span>}];
 // Step 3: what the pressed person did and what refused them, newest first.
 const personRows=useMemo(()=>chosen?[
  ...actions.filter(one=>one.login===chosen.login).map((one,i)=>({key:'a'+i,at:one.at,kind:'Action',what:one.what,message:''})),
  ...problems.filter(one=>one.login===chosen.login).map(one=>({key:'p'+one.id,at:one.at,kind:'Problem',what:one.what,message:one.message})),
 ].sort((a,b)=>Date.parse(b.at)-Date.parse(a.at)):[],[chosen,actions,problems]);
 const personColumns=[
  {key:'at',label:'When',value:r=>trackerStamp(r.at)},
  {key:'kind',label:'Kind',value:r=>r.kind,render:r=><span className={'st-chip '+(r.kind==='Problem'?'st-stop':'st-done')}>{r.kind}</span>},
  {key:'what',label:'What',value:r=>r.what,render:r=><span className="st-detail">{r.what}</span>},
  {key:'message',label:'Message shown',value:r=>r.message,render:r=><span className="st-detail st-stop-text">{r.message}</span>}];
 const signedNow=people.filter(one=>one.signedIn).length;

 return <section className={embedded?'salary-tracker st-embedded':'caliber-recheck attendance-masters salary-tracker'}>
  <header className="cr-head">
   {!embedded&&<div><h1>Salary Tracker</h1>
    <p>Where the salary of each site stands across payroll Sr 1 to 13, who it waits with, who is signed in, and the problems people faced. Press a site for its steps, people and problems; press a person for what they did.
     This screen only shows; the work is done on the screen each Sr opens. “Signed in now” means the login was seen in the last 15 minutes.</p></div>}
   <div className="am-head-tools">
    {!pageMonth&&<label>Month<input type="month" value={month} min="2026-11" onChange={e=>e.target.value&&setMonth(e.target.value)}/></label>}
    <button type="button" disabled={busy||reading} onClick={refresh}>{busy||reading?'Reading…':'Refresh'}</button>
    {list?.readAt&&<span className="st-read">Read at {trackerStamp(list.readAt)}</span>}
   </div>
  </header>
  {error&&<p className="cr-error" role="alert">{error}</p>}
  {list?.range?.closesOn&&<p className="am-note" role="note">Testing: this month's roster closes on {shortDate(list.range.closesOn)}, so the tracker counts the days {shortDate(list.range.from)} to {shortDate(list.range.to)}.</p>}
  <div className="am-legend st-legend">{STATES.map(state=><span key={state}><span className={'st-box st-'+state}> </span> <strong>{STATE_LABEL[state]}</strong>: {LEGEND[state]}</span>)}</div>
  <ReportSection key="st-sites" reportKey="Salary Tracker sites" title={`Step 1 · Sites · ${label}`} category="salary-tracker-sites" dataReady={!busy} recordDateFilter={false}
   description="One line per site: the 13 payroll steps, where the salary stands, who it waits with, when it last moved, who is signed in, and the refused or failed requests of the last 24 hours. Press a site."
   rows={sites} columns={siteColumns} rowKey={r=>r.site} rowClassName={r=>r.site===site?'report-row-picked':''} onRowClick={r=>openSite(r.site)} emptyMessage={busy?'Reading…':'No site is given to your login.'}/>
  {site&&!detail&&<p className="cr-progress" role="status">{reading?`Reading ${site}…`:''}</p>}
  {detail&&line&&<>
   <div className="cr-summary" aria-label="Summary">
    <span>Stands at <strong>{standsText(line)}</strong></span><span>Waiting with <strong>{line.waitingWith}</strong></span>
    <span>Last movement <strong>{trackerStamp(line.lastMovementAt)||'none yet'}</strong>{line.standsAt&&line.lastMovementAt?' · '+idleWords(line.lastMovementAt,detail.readAt):''}</span>
    <span><strong>{signedNow} of {people.length}</strong> signed in now</span><span className={problems.length?'st-stop-text':''}><strong>{count(problems.length)}</strong> {problems.length===1?'problem':'problems'} in 7 days</span>
   </div>
   {days.length>0&&<div className="st-days" aria-label="The days of the month in Sr 1"><span className="st-days-label">Days (Sr 1)</span>
    {days.map(day=>{const box=dayBox(day);return <span key={day.date} className={'st-box st-'+box.state} title={shortDate(day.date)+' · '+box.words}>{Number(day.date.slice(8,10))}</span>;})}</div>}
   <ReportSection key={'st-steps-'+site} reportKey="Salary Tracker steps" title={`Step 2 · ${site} · Where it stands · ${label}`} category="salary-tracker-steps" dataReady={!reading} recordDateFilter={false}
    description="The 13 payroll steps of this site in order. What stops a step, or is still to be put right, is written in red under it. Open takes you to the screen where that step is done."
    rows={steps} columns={stepColumns} rowKey={r=>r.sr} rowClassName={r=>line.standsAt?.sr===r.sr?'st-row-stands':''} emptyMessage="Nothing is recorded for this site."/>
   <ReportSection key={'st-people-'+site} reportKey="Salary Tracker people" title={`Step 2 · ${site} · People`} category="salary-tracker-people" dataReady={!reading} recordDateFilter={false}
    description="Everyone named for this site on the masters, and any other login that acted on it. Signed in now: seen in the last 15 minutes. Press a person for what they did."
    rows={people} columns={peopleColumns} rowKey={r=>r.login} rowClassName={r=>r.login===person?'report-row-picked':''} onRowClick={r=>openPerson(r.login)} emptyMessage="No one is named for this site on the masters."/>
   <ReportSection key={'st-problems-'+site} reportKey="Salary Tracker problems" title={`Step 2 · ${site} · Problems faced (7 days)`} category="salary-tracker-problems" dataReady={!reading} recordDateFilter={false}
    description="Every payroll request of this site that was refused or failed in the last 7 days, with the message the person saw on the screen. Newest first."
    rows={problems} columns={problemColumns} rowKey={r=>r.id} emptyMessage="No payroll request of this site was refused or failed in the last 7 days."/>
   {chosen&&<div id="st-step3"><ReportSection key={'st-person-'+site+'-'+chosen.login} reportKey="Salary Tracker person" title={`Step 3 · ${chosen.name} · ${chosen.roles.join(', ')} · ${site}`} category="salary-tracker-person"
    dataReady={!reading} recordDateFilter={false}
    description={`${chosen.signedIn?'Signed in now.':'Not signed in now.'} ${chosen.lastSeenAt?'Last seen '+trackerStamp(chosen.lastSeenAt):'No sign-in on record'}. The payroll actions of this person on ${site} and the problems they faced, newest first.`}
    rows={personRows} columns={personColumns} rowKey={r=>r.key} emptyMessage="No payroll action or problem is recorded for this person on this site."/></div>}
  </>}
 </section>;
}
