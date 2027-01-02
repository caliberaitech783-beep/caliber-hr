import {Fragment} from 'react';
import {ExternalLink,RefreshCw} from 'lucide-react';
import {matchesSmartSearch} from '../server/smart-search.mjs';
import {useEffect,useRef,useState} from 'react';
import {api} from './api';
import RosterStepTable,{type Column} from './RosterStepTable';
import PulseIIPayrollPage from './PulseIIPayrollPages';
import RosterLockPanel,{type RosterState,type UnlockRequest} from './RosterLockPanel';
import LoadTimer,{noteLoad,secondsText} from './LoadTimer';
import './final-roster.css';

/* Payroll Management › Final Attendance Roster (owner, 12 Dec 2026). HR Pulse's own page: the roster as Pulse-II works
   it out and keeps it (server/final-roster-view.mjs). Final marks, the lock and the unlock are done here (RosterLockPanel);
   decisions, OT and the PH Master stay on Pulse-II's page, which "Make changes" shows. */

type Day={mark?:string;note?:string;provisional?:{mark?:string};ot?:number;inTime?:string;outTime?:string};
type Person={number:string;employeeId:string;name:string;designation?:string;category:string;joinedOn?:string;joinedFrom?:string;gatePassCut?:number;days:Record<string,Day>;
 counts:Record<string,number>;payableDays:number;workingDays?:number;phWorkedDays?:number;otDays?:number;openIssues:number};
type Mark={mark:string;show?:string;label:string};
type Final={name?:string;by?:string}|null;
type Site={site:string;siteKey:string;roster1:Final;roster2:Final;lockedAt:string|null;lockedBy:string;summary:{people?:number;payableDays?:number;otDays?:number}|null};
type Roster={builtAt?:string;days:string[];people:Person[];marks:Mark[];categoryLabel:Record<string,string>;locked:boolean;lockedBy?:string;lockedAt?:string;closesOn?:string;state?:RosterState;refusals?:{roster1?:string;roster2?:string;lock?:string};directors?:string[];unlockRequest?:UnlockRequest|null;
 summary:{drivers:number;staff:number;missPunch:number;pendingDays:number};holidays?:{date:string;name:string}[];waiting?:unknown[];
 biometric?:{machineAsked?:boolean;machineRead?:boolean};hrLeave?:{read?:boolean}};

const FIRST_MONTH='2026-11';
const thisMonth=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit'}).format(new Date()).slice(0,7);
const shortDate=(date?:string)=>date?date.slice(8,10)+'-'+date.slice(5,7)+'-'+date.slice(2,4):'';
const stamp=(value?:string|null)=>value?new Date(value).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}):'';
const markClass=(mark?:string)=>'hfr-mark hfr-'+String(mark||'none').replace('?','wait').replace(/[^A-Za-z]/g,'').toLowerCase();
const fullDate=(date?:string)=>date?date.slice(8,10)+'-'+date.slice(5,7)+'-'+date.slice(2,4):'';
const JOINED:Record<string,string>={hr:'HR Pulse',earlier:'HR Pulse, or earlier',assumed:'Assumed: none in HR Pulse'};
const monthName=(month:string)=>new Date(month+'-01T00:00:00Z').toLocaleDateString('en-IN',{month:'long',year:'numeric',timeZone:'UTC'});
const finalText=(mark:Final)=>mark?`Final · ${mark.name||mark.by}`:'Not final';
/* The loading timer (owner, 22 Dec 2026). Pulse-II waits 60 seconds at most for a roster (server/final-roster-view.mjs)
   and sends one answer at the end, so the four things it reads are listed, never ticked off one by one. */
const WAIT_LIMIT=60;
const READS=['Trip cards (Pulse-II)','Machine punches (HR Pulse)','Approved leave and OD','Days locked by the Directors'];
// The roster came from the copy Pulse-II keeps a few minutes when it was worked out well before it was asked for.
const KEPT_BEFORE_MS=30000;
type Load={startedAt:number;fresh:boolean;failed?:number};

/* The three day figures, worked out as Pulse-II's page does (caliber-mis src/final-roster.jsx): a holiday worked is one
   working day and one PH day; a holiday paid but not worked is one PH day. Total = working + PH. */
const round2=(n:number)=>Math.round(n*100)/100;
const payable=(p:Person)=>Number(p.payableDays??p.workingDays)||0;
const phWorked=(p:Person)=>Number(p.phWorkedDays??p.counts?.['PH-W'])||0;
const phPaid=(p:Person)=>Number(p.counts?.['PH-P'])||0;
export const dayFigures=(p:Person)=>({working:Math.max(0,round2(payable(p)-phPaid(p))),ph:round2(phWorked(p)+phPaid(p)),total:round2(payable(p)+phWorked(p))});

export default function FinalRosterView({grant}:{grant:string}){
 const [month,setMonth]=useState(thisMonth);
 const [sites,setSites]=useState<Site[]|null>(null),[site,setSite]=useState(''),[roster,setRoster]=useState<Roster|null>(null),[person,setPerson]=useState('');
 const [reading,setReading]=useState(false),[error,setError]=useState(''),[query,setQuery]=useState(''),[source,setSource]=useState<'driver'|'staff'>('driver'),[changing,setChanging]=useState(false),[notice,setNotice]=useState('');
 const listRun=useRef(0),siteRun=useRef(0);
 const [listLoad,setListLoad]=useState(0),[load,setLoad]=useState<Load|null>(null),[took,setTook]=useState('');

 async function loadSites(){
  const run=++listRun.current,startedAt=Date.now();setError('');setListLoad(startedAt);
  try{const result=await api<{sites:Site[]}>(grant,`final-roster/sites?month=${month}`,'GET',undefined,65000);if(listRun.current===run){setSites(result.sites);noteLoad('roster-sites',(Date.now()-startedAt)/1000);}}
  catch(e){if(listRun.current===run){setSites([]);setError((e as Error).message);}}
  finally{if(listRun.current===run)setListLoad(0);}
 }
 async function loadSite(name:string,fresh=false){
  const run=++siteRun.current,startedAt=Date.now();setRoster(null);setPerson('');setError('');setTook('');
  if(!name){setReading(false);setLoad(null);return;}
  setReading(true);setLoad({startedAt,fresh});
  try{
   const result=await api<Roster>(grant,`final-roster/site?site=${encodeURIComponent(name)}&month=${month}${fresh?'&fresh=1':''}`,'GET',undefined,65000);
   if(siteRun.current!==run)return;
   const seconds=(Date.now()-startedAt)/1000,built=result.builtAt?Date.parse(result.builtAt):NaN;
   const kept=!fresh&&!result.locked&&startedAt-built>KEPT_BEFORE_MS;
   noteLoad('roster:'+name,seconds);setLoad(null);setRoster(result);
   setTook(kept?`Opened in ${secondsText(seconds)} from the copy kept at ${stamp(result.builtAt).slice(-5)}`:`Loaded in ${secondsText(seconds)}`);
  }
  catch(e){if(siteRun.current===run){setError((e as Error).message);setLoad({startedAt,fresh,failed:(Date.now()-startedAt)/1000});}}
  finally{if(siteRun.current===run)setReading(false);}
 }
 useEffect(()=>{if(changing)return;setSites(null);void loadSites();void loadSite(site);return()=>{listRun.current++;siteRun.current++;};},[month,changing]);

 if(changing)return <>
  <button type="button" className="secondary" onClick={()=>setChanging(false)}>Back to the HR view</button>
  <PulseIIPayrollPage name="Final Attendance Roster"/>
 </>;

 const people=(roster?.people||[]).filter(p=>p.category===source&&matchesSmartSearch(query,p.employeeId,p.name,p.designation));
 const chosen=roster?.people.find(p=>p.number===person);
 const show=(mark?:string)=>roster?.marks.find(m=>m.mark===mark)?.show||mark||'';
 const meaning=(mark?:string)=>roster?.marks.find(m=>m.mark===mark)?.label||'';
 const label=(p:Person)=>roster?.categoryLabel[p.category]||p.category;
 const holidays=new Set((roster?.holidays||[]).map(h=>h.date));
 // A day the Directors have not locked yet ('?') that Pulse-II sends with what its trip cards give (provisional): the
 // mark is shown in a dashed outline. It is not counted anywhere until the day is locked.
 const early=(day?:Day)=>day?.mark==='?'?day.provisional?.mark||'':'';
 // Pulse-II has already applied OT corrections. Never distribute a monthly total over dates.
 const hasOT=(day?:Day)=>Boolean(day&&(day.mark==='P'||day.mark==='PH-W')&&Number(day.ot)>0);
 const cellText=(day?:Day)=>early(day)?show(early(day))+' (not locked)':show(day?.mark)+(hasOT(day)?'-OT':'');
 const dayMeaning=(day:Day)=>early(day)?meaning(early(day))+' (from the trip cards: day not locked yet, not counted)':
  meaning(day.mark)+(hasOT(day)?' · '+day.ot+' OT '+(Number(day.ot)===1?'day':'days'):'');
 const Cell=({day}:{day?:Day})=>!day?.mark?null:early(day)
  ?<span className={markClass(early(day))+' is-provisional'} title={day.note||'From the trip cards. The Directors have not locked this day yet: not counted.'}>{show(early(day))}</span>
  :<span className={markClass(day.mark)+(hasOT(day)?' hfr-ot':'')}
    title={hasOT(day)?[dayMeaning(day),day.note].filter(Boolean).join(' · '):day.note||meaning(day.mark)}>{cellText(day)}</span>;

 const siteColumns:Column<Site>[]=[{key:'site',label:'Site',value:s=>s.site,render:s=><button type="button" className="hfr-link">{s.site}</button>},
  {key:'r1',label:'Roster 1 · driver / operator',value:s=>finalText(s.roster1)},{key:'r2',label:'Roster 2 · other staff',value:s=>finalText(s.roster2)},
  {key:'lock',label:'Salary roster',value:s=>s.lockedAt?'Locked · '+s.lockedBy:'Not locked',render:s=><span className={'hfr-state '+(s.lockedAt?'locked':'open')}>{s.lockedAt?'Locked · '+s.lockedBy:'Not locked'}</span>},
  {key:'people',label:'People (locked)',num:true,value:s=>s.summary?.people??'—'},{key:'days',label:'Payable days (locked)',num:true,value:s=>s.summary?.payableDays??'—'},
  {key:'ot',label:'OT days (locked)',num:true,value:s=>s.summary?.otDays??'—'}];
 const dayColumns:Column<Person>[]=[{key:'working',label:'Working days',num:true,value:p=>dayFigures(p).working},
  {key:'ph',label:'PH day',num:true,value:p=>dayFigures(p).ph,render:p=>dayFigures(p).ph?<strong className="hfr-phday">{dayFigures(p).ph}</strong>:null},
  {key:'total',label:'Total days',num:true,value:p=>dayFigures(p).total,render:p=><strong>{dayFigures(p).total}</strong>},
  ...(roster?.people.some(p=>p.otDays)?[{key:'ot',label:'OT days',num:true,value:(p:Person)=>p.otDays||0}]:[])];
 const idColumns:Column<Person>[]=[{key:'id',label:'Emp. ID',value:p=>p.employeeId},
  {key:'name',label:'Employee',value:p=>p.name,render:p=><><button type="button" className="hfr-link">{p.name}</button><small>{p.designation}</small></>},
  {key:'category',label:'Category',value:label}];
 const card=source==='driver';
 const rosterColumns:Column<Person>[]=[...idColumns,
  {key:'joined',label:'Joined',value:p=>p.joinedOn||'',render:p=>fullDate(p.joinedOn)},
  {key:'from',label:'Joining date from',value:p=>p.joinedOn?JOINED[p.joinedFrom||'']||'':''},
  ...(roster?.days||[]).map(date=>({key:'d'+date,label:date.slice(8)+(holidays.has(date)?' PH':''),value:(p:Person)=>cellText(p.days[date]),render:(p:Person)=><Cell day={p.days[date]}/>})),
  ...dayColumns.filter(c=>card||c.key!=='ot'),...(card?[]:[{key:'open',label:'Open',num:true,value:(p:Person)=>p.openIssues||''}])];
 const salaryMarks=(roster?.marks||[]).filter(m=>m.mark!=='?');
 const salaryColumns:Column<Person>[]=[...idColumns,
  ...salaryMarks.map(m=>({key:'m'+m.mark,label:m.show||m.mark,num:true,value:(p:Person)=>p.counts?.[m.mark]||0})),
  {key:'open',label:'Open issues',num:true,value:p=>p.openIssues||0},{key:'gate',label:'Gate pass cut (days)',num:true,value:p=>p.gatePassCut||0},...dayColumns];
 const sum=(pick:(p:Person)=>number)=>round2((roster?.people||[]).reduce((all,p)=>all+pick(p),0));
 const totalLine:Person|undefined=roster?.people.length?{number:'total',employeeId:'',name:'All '+roster.people.length,category:'',days:{},
  counts:Object.fromEntries(salaryMarks.map(m=>[m.mark,sum(p=>p.counts?.[m.mark]||0)])),payableDays:sum(payable),phWorkedDays:sum(phWorked),otDays:sum(p=>p.otDays||0),gatePassCut:sum(p=>p.gatePassCut||0),openIssues:sum(p=>p.openIssues||0)}:undefined;

 return <section className="data-card hfr">
  <div className="hfr-head">
   <div><h2>Final Attendance Roster</h2>
    <p className="help-text">The attendance salary is paid on, worked out and kept in Pulse-II. Single punches, OT and the PH Master are changed with “Make changes”.</p></div>
   <div className="hfr-tools">
    <label>Roster month<input type="month" min={FIRST_MONTH} value={month} onChange={e=>e.target.value&&setMonth(e.target.value)}/></label>
    <button type="button" className="secondary" disabled={reading} onClick={()=>{void loadSites();void loadSite(site,true);}}><RefreshCw/> Refresh</button>
    <button type="button" className="secondary" onClick={()=>setChanging(true)}><ExternalLink/> Make changes</button>
   </div>
  </div>
  {error&&<p className="hfr-error" role="alert">{error}</p>}

  {!sites&&listLoad>0&&<LoadTimer title={`Reading the sites of ${monthName(month)}`} startedAt={listLoad} limit={WAIT_LIMIT} usualKey="roster-sites"/>}
  <RosterStepTable title={`Step 1 · Sites · ${monthName(month)}`} about="One line per site: whether HR marked each roster final and whether the salary roster is locked. Press a site for its roster."
   label="Sites" fileName={`Final Attendance Roster sites ${month}`} columns={siteColumns} rows={sites||[]} rowKey={s=>s.site} picked={site} empty={sites?'No site to show.':'Reading…'}
   onPick={s=>{setNotice('');setSite(s.site);setQuery('');void loadSite(s.site);}}/>

  {notice&&<p className="hfr-chips" role="status"><span className="is-locked">{notice}</span></p>}
  {load&&site&&<LoadTimer key={load.startedAt} title={load.failed!==undefined?`Waited ${secondsText(load.failed)}. The roster of ${site} did not open.`:`${load.fresh?'Working out the roster of '+site+' again':'Reading the roster of '+site} · ${monthName(month)}`}
   startedAt={load.startedAt} limit={WAIT_LIMIT} usualKey={'roster:'+site} reading={READS}
   failed={load.failed===undefined?undefined:{seconds:load.failed,message:'Press Try again: it opens from where Pulse-II has reached.',onRetry:()=>void loadSite(site)}}/>}
  {roster&&<>
   {roster.closesOn&&<p className="hfr-warn">This month's roster closes on {shortDate(roster.closesOn)} and holds the days up to that date only.</p>}
   {!roster.locked&&roster.biometric?.machineAsked&&!roster.biometric.machineRead&&<p className="hfr-error" role="alert">The machine punches could not be read just now, so other staff may show absent. Press Refresh.</p>}
   {!roster.locked&&roster.hrLeave&&!roster.hrLeave.read&&<p className="hfr-error" role="alert">The approved leave and OD could not be read just now, so staff on leave or OD may show absent. Press Refresh.</p>}
   <p className="hfr-chips">
    <span><b>{roster.summary.drivers}</b> drivers / operators</span><span><b>{roster.summary.staff}</b> other staff</span>
    <span><b>{sum(p=>dayFigures(p).working)}</b> working days</span><span className="is-ph"><b>{sum(p=>dayFigures(p).ph)}</b> PH days</span>
    <span><b>{sum(p=>dayFigures(p).total)}</b> total days (working + PH)</span><span><b>{sum(p=>p.otDays||0)}</b> OT days</span>
    <span><b>{roster.summary.pendingDays}</b> days not locked by the Directors</span><span><b>{roster.summary.missPunch}</b> single punches to decide</span>
    <span className={roster.locked?'is-locked':''}>{roster.locked?`Locked for salary by ${roster.lockedBy} · ${stamp(roster.lockedAt)}`:'Live: not locked yet'}</span>
    {!roster.locked&&roster.builtAt&&<span title="Kept a few minutes so the roster opens at once. Refresh works it out again.">Worked out at {stamp(roster.builtAt).slice(-5)} · Refresh reads again</span>}
    {took&&<span className="is-locked" title="From the press to the moment the roster arrived.">{took}</span>}
   </p>
   <RosterLockPanel key={site+month} grant={grant} site={site} month={month} state={roster.state||{}} refusals={roster.refusals} locked={roster.locked} lockedBy={roster.lockedBy} lockedAt={roster.lockedAt} directors={roster.directors} unlockRequest={roster.unlockRequest}
    onChanged={message=>{setNotice(message);void loadSites();void loadSite(site);}}/>

   <div className="hfr-sources" role="tablist" aria-label="Attendance source">
    {([['driver','Trip card attendance','Drivers / operators · VLB, ELB and LMV cards',roster.summary.drivers],['staff','Biometric attendance','Other staff · machine punches',roster.summary.staff]] as const).map(([key,title,about,count])=>
     <button type="button" role="tab" key={key} aria-selected={source===key} onClick={()=>{setSource(key);setPerson('');}}><b>{title}</b><small>{about}</small><em>{count}</em></button>)}
   </div>
   <RosterStepTable title={`Step 2 · ${site} · ${card?'Trip card':'Biometric'} attendance · ${monthName(month)}`} about={card?'Drivers and operators, from the trip cards. A mark in a dashed outline is a day the Directors have not locked yet: shown, not counted. Press a line for the rule behind each day.':'Other staff, from the biometric punches. Press a line for the In and Out of each day.'}
    label="Person by date" fileName={`Final Attendance Roster ${site} ${month}`} columns={rosterColumns} rows={people} rowKey={p=>p.number} picked={person} onPick={p=>setPerson(p.number)} empty="No one to show.">
    <div className="hfr-tools">
     <label>Search<input type="search" data-smart-search value={query} onChange={e=>setQuery(e.target.value)} placeholder="ID, name or designation"/></label>
    </div>
    <p className="hfr-legend">{roster.marks.map(m=><Fragment key={m.mark}>
      <span><span className={markClass(m.mark)}>{show(m.mark)}</span> {m.label}</span>
      {card&&m.mark==='P'&&<span><span className="hfr-mark hfr-ot">P-OT</span> Present with overtime</span>}
      {card&&m.mark==='PH-W'&&<span><span className="hfr-mark hfr-phw hfr-ot">PH-W-OT</span> Public holiday worked with overtime</span>}
    </Fragment>)}{card&&<span><span className="hfr-mark hfr-p is-provisional">P</span> Dashed outline: from the trip cards, day not locked by the Directors yet (not counted)</span>}</p>
   </RosterStepTable>

   {chosen&&<RosterStepTable key={chosen.number} title={`Step 3 · ${chosen.employeeId} ${chosen.name}`} about={`${label(chosen)}${chosen.designation?' · '+chosen.designation:''} · ${chosen.payableDays} payable days`}
    label="Days of the person" fileName={`Final Attendance Roster ${chosen.employeeId} ${month}`} rowKey={r=>r.date} empty="No day of the month has arrived."
    rows={Object.entries(chosen.days).filter(([,day])=>day.mark).map(([date,day])=>({date,...day}))}
    columns={[{key:'date',label:'Date',value:r=>r.date,render:r=>shortDate(r.date)},{key:'mark',label:'Mark',value:r=>cellText(r),render:r=><Cell day={r}/>},
     {key:'meaning',label:'Meaning',value:dayMeaning},...(chosen.category==='staff'?[{key:'in',label:'In',value:(r:Day&{date:string})=>r.inTime||''},{key:'out',label:'Out',value:(r:Day&{date:string})=>r.outTime||''}]:[]),{key:'note',label:'Where it comes from',value:r=>r.note||''}]}/>}
   <RosterStepTable title={`Step 4 · Salary roster (what goes to payroll) · ${site}`} about={roster.locked?'Locked: payroll reads exactly these figures.':'A preview: payroll reads these figures only after the roster is locked for salary.'}
    label="Salary roster" fileName={`Final Attendance Roster salary ${site} ${month}`} columns={salaryColumns} rows={roster.people} total={totalLine} rowKey={p=>p.number} empty="No one at this site in the month."/>
  </>}
 </section>;
}
