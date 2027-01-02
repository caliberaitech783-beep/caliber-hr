import {Fragment,useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react';
import {matchesSmartSearch} from '../server/smart-search.mjs';
import {createPortal} from 'react-dom';
import {CheckCircle2,Download,FileUp,Lock,LockOpen,RefreshCw,Repeat,Search,Trash2,TriangleAlert,Upload,X} from 'lucide-react';
import {api,type Lookup} from './api';
import {batches,clockWarnings,readDatFile,type DatFile} from './datFile';
import {downloadExcel} from './excelFiles';
import './manual-biometric.css';
import ImportPreview from './smartPrint/ImportPreview';
import EmployeeAttendanceCard from './EmployeeAttendanceCard';
import DatIdLink from './DatIdLink';
import DatIdMap from './DatIdMap';
import {importState} from './DatMachineMaster';
import {SortableHeader,useTableSort} from './sorting/SortableHeader';
import SmartPrintToolbar from './smartPrint/SmartPrintToolbar';
import {listKey} from './smartPrint/smartPrintModel';
import {siteNameChoices} from './offeredSites';

/* Attendance Management › Biometric Attendance › Manual Biometric (owner, 28 Nov 2026).
   HR imports each machine's USB .DAT file (one machine at a time), checks it before anything is saved, and sees the
   site's attendance by "Attendance from DAT: Final Rules" (server/dat-rules.mjs): no guessing; every status comes from
   the punches and the Employee Master WORKING HOURS, and every day shows its calculation and its original punches. */

export type DatMachine={key:string;machineNo:number;name:string;location?:string;serialNo?:string;active?:boolean;punches:number;firstPunch:string;lastPunch:string};
export type DatCheck={site:string;matchBy:string;machine:{key:string;machineNo:number;name:string;exists:boolean;active?:boolean};alreadyHeld:number;
 people:{biometricId:string;employeeCode:string;name:string;designation:string;department:string;workingHours?:string;matches:number}[]};
export type DatImportLine={id:string;fileName:string;machineNo:number;machineName:string;fileLines:number;skipped:number;received:number;added:number;from:string;to:string;importedBy:string;importedAt:string;finished:boolean};
export type DatDay={date:string;status:'P'|'HD'|'A'|'MP'|'DO'|'HM';tone:''|'green'|'orange'|'violet'|'roster';minutes:number;calc:string[];
 /** rosterChange: night shift ended this morning, day shift In by 01:00 PM (owner, 15 Dec 2026; dat-rules.mjs Rule 12): tone 'roster'. */
 rosterChange?:boolean;
 /** marked: P by Rule 5a, with an extra or unmatched punch. box: why a day is MP, as the two lines of its box (days locked earlier have none). */
 marked?:boolean;box?:string[];
 /** wrongKey: P by Rule 5d: two punches of the same key ('In' | 'Out'), the first taken as In (owner, 29 Nov 2026). */
 wrongKey?:'In'|'Out';
 /** onePunch: the day has one punch only, an In or an Out: a pink MP (14 Dec 2026). */
 onePunch?:'In'|'Out';
 /** exception: the day is on the Biometric Exception Master: Present, no punch needed. */
 exception?:boolean;
 /** firstLast: P by the hard rule (owner, 5 Dec 2026, from 1 Nov 2026): first In → last Out of the day, whatever the hours. */
 firstLast?:boolean;
 punches:{at:string;key:string;machine:string;time:string;kind:string}[];duties:{in:string;out:string;minutes:number;inTime:string;outTime:string}[]};
export type DatTotals={P:number;POrange:number;HD:number;A:number;MP:number;DO:number;HM:number;minutes:number};
export type DatPerson={id:string;biometricId:string;code:string;name:string;designation:string;department:string;workingHours:number|null;machines:string[];days:DatDay[];totals:DatTotals;
 /** noPunch: on the Biometric Exception Master with no punch in these dates (biometricId is then "EX-" + Employee ID). */
 noPunch?:boolean};
export type DatRegister={site:string;from:string;to:string;dates:string[];machines:{key:string;machineNo:number;name:string;days:string[]}[];people:DatPerson[];
 unknown:{biometricId:string;punches:number;reason:string;machines:string[];lines?:number}[];
 // Working at another site (dat-deputation.mjs): people of other sites whose punches on this site's machines count at their own site.
 deputedOut?:{code:string;name:string;homeSite:string;machineId:string;from:string;to:string;punches:number}[]};
export type DatLock={day:string;punches:number;people:number;savedBy:string;savedAt:string};

export const BATCH=2000,MAX_DAYS=31;
const TABS=[['import','Import .DAT'],['attendance','Attendance'],['files','Imported files']] as const;
type Tab=typeof TABS[number][0];
const WEEKDAY=['Su','Mo','Tu','We','Th','Fr','Sa'];
const show=(day:string)=>day?day.split('-').reverse().join('-'):'—';
// A punch with its time (owner, 8 Dec 2026): '2026-12-01T08:15:00' → '01-12-2026 08:15'.
const showPunch=(at:string)=>at?[show(at.slice(0,10)),at.slice(11,16)].filter(Boolean).join(' '):'—';
const india=()=>new Date(Date.now()+330*60_000).toISOString().slice(0,10);
const addDays=(day:string,n:number)=>new Date(Date.parse(day+'T00:00:00Z')+n*86_400_000).toISOString().slice(0,10);
const n=(value:number)=>value.toLocaleString('en-IN');
export const hm=(minutes:number)=>`${Math.floor(minutes/60)}:${String(minutes%60).padStart(2,'0')}`;
const when=(at:string)=>{const t=Date.parse(at);return Number.isFinite(t)?new Date(t).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',hour12:true}).toUpperCase():at;};
/** The code shown in a day box. HM reads "Hours missing" in words in the calculation. */
export const dayCode=(d:Pick<DatDay,'status'>)=>d.status==='HM'?'HM':d.status;
const dayClass=(d:Pick<DatDay,'status'|'tone'|'onePunch'>)=>'dat-code dat-'+(d.status==='MP'&&d.onePunch?'mp-one':d.status==='P'?(d.tone==='orange'?'p-orange':d.tone==='violet'?'p-violet':d.tone==='roster'?'p-roster':'p'):d.status.toLowerCase());
/** The In and Out of a day for its box: first In and last Out of its duties (AM/PM, the Out with its date after midnight). */
export const dayTimes=(d:DatDay)=>d.status==='MP'?[d.punches[0]?d.punches[0].time+' '+d.punches[0].kind:'',d.punches.length>1?d.punches[d.punches.length-1].time+' '+d.punches[d.punches.length-1].kind:'']:d.duties.length?[d.duties[0].inTime,d.duties[d.duties.length-1].outTime]:d.punches.length?[d.punches[0].time+' '+d.punches[0].kind,'']:['',''];
/** The In and Out dayTimes shows, as their punch timestamps, so the In / Out columns sort in time order (an Out after midnight last). */
const dayAt=(d:DatDay):[string,string]=>d.status==='MP'?[d.punches[0]?.at||'',d.punches.length>1?d.punches[d.punches.length-1].at:'']:d.duties.length?[d.duties[0].in,d.duties[d.duties.length-1].out]:d.punches.length?[d.punches[0].at,'']:['',''];
/** The two lines of a day box. An MP box says what is missing, never two punches that look like a pair. */
export const boxLines=(d:DatDay)=>d.status==='MP'&&d.box?.length?d.box:dayTimes(d);
// From 1 Nov 2026 (owner, 5 Dec 2026, hard rule) the day is its first In → last Out, P whatever the hours: A or MP by
// hours are only for dates before it. Biometric never gives HD (owner, 3 Dec 2026: no half day).
export const STATUS_KEY:[string,string,string][]=[['P','Present: WH − 1 h or more, first In → last Out of the day','dat-p'],['P','Present (full day), hours short: any In and Out of the day from 1 Nov 2026 (before: WH ÷ 2 or more)','dat-p-orange'],['P','Present: In → Out more than 16 h (up to 24 h)','dat-p-violet'],['P','Roster change: night shift ended this morning, day shift In by 01:00 PM (4 h concession)','dat-p-roster'],
 ['A','Absent: no punch while the machine has punches (before 1 Nov 2026 also less than WH ÷ 2)','dat-a'],['MP','Miss punch: single punch, only In or only Out; HR corrects it','dat-mp-one'],['MP','Miss punch: multiple punches without a pair, less than 1 h apart (before 1 Nov 2026 also hours below the P limit with an extra punch); HR corrects it','dat-mp'],['DO','Device outage: no punch on the machine that day','dat-do'],['HM','Hours missing: WH blank in Employee Master','dat-hm']];
const MONTH=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'],WEEKDAY3=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
/** The hover card of a day box: its rows and the reason in words. Only re-words what the server calculated (Rule 4 limits from WH). */
export function dayCard(day:DatDay,wh:number|null):{title:string;rows:[string,string][];totals:[string,string][];reason:string}{
 const title=`${WEEKDAY3[new Date(day.date+'T00:00:00Z').getUTCDay()]}, ${Number(day.date.slice(8))} ${MONTH[Number(day.date.slice(5,7))-1]}`;
 const limit=(minutes:number)=>hm(Math.ceil(minutes))+' h',rows:[string,string][]=[],totals:[string,string][]=[];
 if(day.duties.length===1&&day.status!=='MP')rows.push(['In',day.duties[0].inTime],['Out',day.duties[0].outTime]);
 else day.duties.forEach(d=>rows.push([`${d.inTime} → ${d.outTime}`,hm(d.minutes)+' h']));
 if(day.status==='MP'||day.marked)for(const line of day.calc){const alone=/^(?:\d+ [A-Z][a-z]{2} )?(.+) → \((.+)\)$/.exec(line);if(alone)rows.push([alone[1],alone[2]]);}
 if(day.exception){if(day.minutes)totals.push(['Worked',hm(day.minutes)+' h']);return {title,rows,totals,reason:'Present: on the Biometric Exception Master, no punch needed'};}
 if(day.status==='MP')return {title,rows,totals,reason:day.onePunch?`Miss punch: only ${day.onePunch} punch; HR to correct`:day.duties.length&&day.box?'Miss punch: hours below the P limit, with an extra or unmatched punch; HR to correct':'Miss punch: HR to correct'};
 if(day.status==='DO')return {title,rows,totals,reason:'Device outage: no punch on the machine this day'};
 if(!day.duties.length&&!day.minutes)return {title,rows,totals,reason:day.status==='A'?'Absent: no punch; the machine has other punches this day':day.calc.join(' ')};
 totals.push(['Worked',hm(day.minutes)+' h']);
 if(day.status==='HM'||wh===null){totals.push(['Working hours (WH)','Blank']);return {title,rows,totals,reason:'Hours missing: WH blank in Employee Master'};}
 totals.push(['Working hours (WH)',limit(wh*60)]);
 const extra=day.wrongKey?`. Marked: wrong key (${day.wrongKey} → ${day.wrongKey}), first punch taken as In`:day.marked&&day.firstLast?'. Marked: out and back in between, not cut':day.marked?'. Marked: extra or unmatched punch':'';
 if(day.status==='P'&&day.tone==='violet'){totals.push(['Over','16:00 h']);return {title,rows,totals,reason:'Present: In → Out more than 16 h'+extra};}
 if(day.status==='P'&&day.tone==='roster')return {title,rows,totals,reason:'Present: roster change day, night shift ended this morning, day shift In by 01:00 PM (4 h concession)'+extra};
 if(day.status==='P'&&day.tone!=='orange'){totals.push(['Needed for P',limit((wh-1)*60)]);return {title,rows,totals,reason:'Present: worked at least WH − 1 h'+(day.firstLast?', first In → last Out of the day':'')+extra};}
 // Hard rule (owner, 5 Dec 2026): from 1 Nov 2026 an In and an Out make the day P whatever the hours; no "Needed for P".
 if(day.status==='P'&&day.firstLast)return {title,rows,totals,reason:`Present: first In → last Out of the day (hard rule from 1 Nov 2026), hours short: below ${limit((wh-1)*60)}`+extra};
 if(day.status==='P'){totals.push(['Needed for P',limit(wh*30)]);return {title,rows,totals,reason:`Present (full day), hours short: below ${limit((wh-1)*60)}`+extra};}
 totals.push(['Needed for P',limit(wh*30)]);
 return {title,rows,totals,reason:day.status==='HD'?'Half day (saved before half days were removed)':`Absent: worked below ${limit(wh*30)}`};
}
/** Drawn on the page body, so the grid's own scroll box never cuts it; under the day box, or above when there is no room. */
function DayCard({day,wh,anchor}:{day:DatDay;wh:number|null;anchor:DOMRect}){
 const box=useRef<HTMLDivElement>(null),[at,setAt]=useState<{top:number;left:number}|null>(null),card=dayCard(day,wh);
 useLayoutEffect(()=>{
  const {width,height}=box.current!.getBoundingClientRect(),below=anchor.bottom+6;
  setAt({top:below+height>window.innerHeight-8&&anchor.top-6-height>=8?anchor.top-6-height:below,left:Math.max(8,Math.min(anchor.left+anchor.width/2-width/2,window.innerWidth-width-8))});
 },[anchor,day]);
 const line=([label,value]:[string,string],i:number)=><div className="dat-tip-row" key={i}><span>{label}</span><b>{value}</b></div>;
 return createPortal(<div ref={box} id="dat-day-tip" role="tooltip" className="dat-tip" style={at?at:{top:0,left:0,visibility:'hidden'}}>
  <div className="dat-tip-head"><span>{card.title}</span><b className={dayClass(day)}>{dayCode(day)}</b></div>
  {card.rows.length>0&&<div className="dat-tip-part">{card.rows.map(line)}</div>}
  {card.totals.length>0&&<div className="dat-tip-part">{card.totals.map(line)}</div>}
  <p className={dayClass(day)+' dat-tip-why'}>{card.reason}</p>
 </div>,document.body);
}
const matchesStatus=(day:DatDay,key:string)=>key==='dat-mp-one'?day.status==='MP'&&Boolean(day.onePunch):key==='dat-mp'?day.status==='MP'&&!day.onePunch:key==='dat-p'?day.status==='P'&&day.tone!=='orange'&&day.tone!=='violet'&&day.tone!=='roster':key==='dat-p-roster'?day.status==='P'&&day.tone==='roster':key==='dat-p-violet'?day.status==='P'&&day.tone==='violet':key==='dat-p-orange'?day.status==='P'&&day.tone==='orange':day.status===key.slice(4).toUpperCase();
export type ExactAttendanceRow={person:DatPerson;day:DatDay};
/** One final attendance result per Employee Master employee and attendance date. Machine-user aliases must not inflate a result card or its drill-down. */
export function exactEmployeeDays(people:DatPerson[]):ExactAttendanceRow[]{
 const seen=new Set<string>(),rows:ExactAttendanceRow[]=[];
 for(const person of people)for(const day of person.days){
  const employee=(person.id||person.code||person.biometricId).trim().toUpperCase(),key=employee+'\u0000'+day.date;
  if(seen.has(key))continue;
  seen.add(key);rows.push({person,day});
 }
 return rows;
}
export const exactStatusRows=(people:DatPerson[],key:string)=>exactEmployeeDays(people).filter(row=>matchesStatus(row.day,key));

/** Other Staff tab (owner, 29 Nov 2026): everyone except drivers and operators. Same rule as isDriverOrOperator in
    server/attendance-policy.mjs: "DATA ENTRY OP", "DRIVER TRAINER" and "LATHE OPERATOR" are staff. */
const STAFF_TITLE=/\b(?:data\s*entry|deo|trainers?|lathe|computer)\b/i;
export const isDriverOrOperator=(designation:string,department='')=>!STAFF_TITLE.test(designation||'')
 &&(/\b(?:drivers?|operators?)\b/i.test(department||'')||/\b(?:drivers?|operators?|opr|op)\b/i.test(designation||''));
/** The Manual Biometric register without drivers and operators. Unknown IDs have no designation, so they stay on Manual Biometric only. */
export const otherStaffOnly=(data:DatRegister):DatRegister=>({...data,people:data.people.filter(p=>!isDriverOrOperator(p.designation,p.department)),unknown:[]});

/** `jump`: Machine Master › Import .DAT opens this screen on that site with that machine chosen. */
export default function ManualBiometric({grant,otherStaff=false,jump,onMachineMaster}:{grant:string;otherStaff?:boolean;jump?:{site:string;machineNo:number}|null;onMachineMaster?:()=>void}){
 const [sites,setSites]=useState<string[]|null>(null),[site,setSite]=useState(otherStaff?'':jump?.site||''),[tab,setTab]=useState<Tab>('import'),[error,setError]=useState('');
 const [range,setRange]=useState<{from:string;to:string}|null>(null);
 useEffect(()=>{let live=true;api<Lookup[]>(grant,'lookups').then(rows=>{if(live)setSites([...new Set((Array.isArray(rows)?rows:[]).filter(r=>r.kind==='sites').map(r=>r.name).filter(Boolean))].sort());})
  .catch(e=>{if(live){setSites([]);setError((e as Error).message);}});return()=>{live=false;};},[grant]);
 return <section className="data-card manual-biometric" aria-label={otherStaff?'Other Staff':'Manual Biometric'}>
  <div className="attendance-filters">
   <label>Site<select value={site} onChange={e=>setSite(e.target.value)} aria-invalid={!site}><option value="">{sites===null?'Loading sites…':'Select a site'}</option>{siteNameChoices(sites||[],site).map(s=><option key={s.value} value={s.value}>{s.label}</option>)}</select></label>
  </div>
  {error&&<p className="error" role="alert">Sites could not be loaded: {error}</p>}
  {!otherStaff&&<div className="module-tabs" role="tablist" aria-label="Manual Biometric">{TABS.map(([id,label])=><button key={id} type="button" role="tab" aria-selected={tab===id} className={tab===id?'selected':''} onClick={()=>setTab(id)}>{label}</button>)}</div>}
  {!site?<p className="roster-hint">Select a site first.</p>:otherStaff?<DatAttendance key={'staff'+site+(range?range.from+range.to:'')} grant={grant} site={site} initial={range} otherStaff/>:<>
   {tab==='import'&&<ImportDat key={site} grant={grant} site={site} initialMachine={jump&&jump.site===site?jump.machineNo:undefined} onMachineMaster={onMachineMaster} onView={(from,to)=>{setRange({from,to});setTab('attendance');}}/>}
   {tab==='attendance'&&<DatAttendance key={site+(range?range.from+range.to:'')} grant={grant} site={site} initial={range}/>}
   {tab==='files'&&<ImportedFiles key={site} grant={grant} site={site}/>}
  </>}
 </section>;
}

const PERSON_COLUMNS=[['biometricId','Machine user ID'],['employeeCode','Employee ID'],['name','Name'],['designation','Designation'],['department','Department'],['found','Employee Master'],['punches','Punches'],['in','In'],['out','Out'],['first','First punch'],['last','Last punch']].map(([key,label])=>({key,label}));
/** Import .DAT, machine-wise (owner, 12 Dec 2026): choose one of the site's Machine Master machines, then that machine's file; check it, then import. */
export function ImportDat({grant,site,onView,initialMachine,onMachineMaster}:{grant:string;site:string;onView:(from:string,to:string)=>void;initialMachine?:number;onMachineMaster?:()=>void}){
 const today=india();
 const [machines,setMachines]=useState<DatMachine[]|null>(null),[machineNo,setMachineNo]=useState(initialMachine?String(initialMachine):'');
 const [file,setFile]=useState<DatFile|null>(null),[fileError,setFileError]=useState('');
 const [check,setCheck]=useState<DatCheck|null>(null),[busy,setBusy]=useState(''),[problem,setProblem]=useState('');
 const [progress,setProgress]=useState<{sent:number;added:number;total:number}|null>(null),[done,setDone]=useState<{received:number;added:number}|null>(null);
 const [showIds,setShowIds]=useState(false),[showSkipped,setShowSkipped]=useState(false),[clockChecked,setClockChecked]=useState(false);
 /* Import with filter (owner, 1 Dec 2026: "add import with filter to the DAT attendance files too"). The unit is the machine
    user ID: a person chosen takes every punch of theirs in the file, so a duty is never cut into a false miss punch or A.
    A person left out can be imported later from the same file: punches already saved are kept once. */
 const [choosing,setChoosing]=useState(false),[leftOut,setLeftOut]=useState(0);
 const loadMachines=()=>api<{machines:DatMachine[]}>(grant,'attendance/dat/machines?'+new URLSearchParams({site})).then(r=>setMachines(r.machines||[])).catch(e=>{setMachines([]);setProblem((e as Error).message);});
 useEffect(()=>{void loadMachines();},[grant,site]); // eslint-disable-line react-hooks/exhaustive-deps
 const known=machines?.find(m=>String(m.machineNo)===machineNo&&m.active!==false);
 // The file name's machine no. (3_attlog.dat) chooses that machine when it is an Active machine of Machine Master.
 const fileSays=file?.machineNo||'',inMaster=(no:string)=>Boolean(machines?.some(m=>String(m.machineNo)===no&&m.active!==false));
 const chosen=known?machineNo:'',mismatch=Boolean(fileSays&&chosen&&fileSays!==chosen),notInMaster=Boolean(fileSays&&!chosen&&machines&&!inMaster(fileSays));
 useEffect(()=>{if(file?.machineNo&&!chosen&&inMaster(file.machineNo))setMachineNo(file.machineNo);},[file,machines]); // eslint-disable-line react-hooks/exhaustive-deps
 const master=onMachineMaster?<button type="button" className="link-button" onClick={onMachineMaster}>Open Machine Master</button>:<b>Machine Master</b>;
 const warnings=file?clockWarnings(file.from,file.to,today):[];
 const reset=()=>{setCheck(null);setDone(null);setProgress(null);setProblem('');setChoosing(false);setLeftOut(0);};
 async function pick(list:FileList|null){
  reset();setFile(null);setFileError('');setShowIds(false);setShowSkipped(false);setClockChecked(false);
  const picked=list?.[0];if(!picked)return;
  try{setFile(readDatFile(picked.name,await picked.text()));}
  catch(e){setFileError((e as Error).message);}
 }
 async function runCheck(){
  if(!file||!chosen)return;
  setBusy('check');setProblem('');setCheck(null);setDone(null);
  try{setCheck(await api<DatCheck>(grant,'attendance/dat/check','POST',{site,machineNo:Number(machineNo),from:file.from,to:file.to,ids:file.ids}));}
  catch(e){setProblem((e as Error).message);}
  finally{setBusy('');}
 }
 async function runImport(ids:Set<string>){
  if(!file||!check)return;
  const punches=file.punches.filter(p=>ids.has(p.biometricId)),parts=batches(punches,BATCH);
  setLeftOut(file.ids.length-ids.size);
  setBusy('import');setProblem('');setProgress({sent:0,added:0,total:punches.length});
  let importId:string|null=null,sent=0,added=0;
  try{
   for(let i=0;i<parts.length;i++){
    const result:{importId:string;received:number;added:number}=await api(grant,'attendance/dat/import','POST',{site,machineNo:Number(machineNo),machineName:known?.name||'',fileName:file.fileName,
     fileLines:file.lines,skipped:file.skipped.length,importId,rows:parts[i],final:i===parts.length-1},90_000);
    importId=result.importId;sent+=result.received;added+=result.added;setProgress({sent,added,total:punches.length});
   }
   setDone({received:sent,added});void loadMachines();
  }catch(e){setProblem(`Import stopped after ${n(sent)} of ${n(punches.length)} punches: ${(e as Error).message} Import the same file again: punches already saved are kept once.`);}
  finally{setBusy('');}
 }
 const found=check?.people.filter(p=>p.matches===1).length||0,twice=check?.people.filter(p=>p.matches>1).length||0,missing=check?check.people.length-found-twice:0;
 const noHours=check?.people.filter(p=>p.matches===1&&!p.workingHours).length||0;
 const personRows=useMemo(()=>{
  if(!file||!check)return [];
  const byId=new Map(check.people.map(p=>[p.biometricId,p])),count=new Map<string,{punches:number;in:number;out:number;from:string;to:string}>();
  for(const p of file.punches){const c=count.get(p.biometricId)||{punches:0,in:0,out:0,from:p.punchedAt,to:p.punchedAt};c.punches++;if(['0','4'].includes(p.punchType))c.in++;else c.out++;
   if(p.punchedAt<c.from)c.from=p.punchedAt;if(p.punchedAt>c.to)c.to=p.punchedAt;count.set(p.biometricId,c);}
  return file.ids.map(id=>{const p=byId.get(id),c=count.get(id)!;
   return {biometricId:id,employeeCode:p?.matches===1?p.employeeCode:'',name:p?.matches===1?p.name:'',designation:p?.matches===1?p.designation:'',department:p?.matches===1?p.department:'',
    found:!p||p.matches===0?'Not found':p.matches>1?'On two lines':'Found',punches:String(c.punches),in:String(c.in),out:String(c.out),first:showPunch(c.from),last:showPunch(c.to)};});
 },[file,check]);
 const span=file?Math.round((Date.parse(file.to)-Date.parse(file.from))/86_400_000)+1:0;
 const viewFrom=file?(span>MAX_DAYS?addDays(file.to,-(MAX_DAYS-1)):file.from):'';
 return <div className="dat-import">
  <div className="dat-card">
   <h3><FileUp/>Import a machine's .DAT file</h3>
   <p className="help-text">One file per machine: the attlog .DAT downloaded from the machine by USB. Step 1: choose the machine. Step 2: choose that machine's file. A file named like <code>3_attlog.dat</code> chooses machine no. 3 by itself. Key 0 or 4 is In, 1 or 5 is Out; every other line is skipped and listed with its reason.</p>
   {machines===null?<p className="roster-hint"><RefreshCw className="spin"/> Loading the machines of {site}…</p>:!machines.length?<p className="roster-hint">No machine of {site} is in Machine Master yet. Add its machines there first, then import each machine's file. {master}</p>:<>
    <p className="dat-machines-title">Machines of {site} <small>from Machine Master · {master}</small></p>
    <div className="dat-machine-cards" role="radiogroup" aria-label={`Machines of ${site}`}>{machines.map(m=>{const state=importState({active:m.active!==false,punches:m.punches,lastPunch:m.lastPunch},today),on=chosen===String(m.machineNo);
     return <button key={m.key} type="button" role="radio" aria-checked={on} aria-label={`Machine no. ${m.machineNo} ${m.name}`.trim()} disabled={m.active===false||Boolean(busy)} className={'dat-machine'+(on?' picked':'')} onClick={()=>{setMachineNo(String(m.machineNo));reset();}}>
      <span className="dat-machine-head"><b className="mm-no">{m.machineNo}</b><strong>{m.name||`Machine ${m.machineNo}`}</strong><span className={'mm-chip mm-'+state.tone}>{state.label}</span></span>
      <span className="dat-machine-line"><span>Location</span><b>{m.location||'—'}</b></span>
      <span className="dat-machine-line"><span>Serial no.</span><b>{m.serialNo||'—'}</b></span>
      <span className="dat-machine-line"><span>Punches held</span><b>{n(m.punches)}</b></span>
      <span className="dat-machine-line"><span>Imported up to</span><b>{m.lastPunch?showPunch(m.lastPunch):'—'}</b></span>
      <span className="dat-machine-pick">{m.active===false?'Inactive: takes no new file':on?<><CheckCircle2/>Machine chosen</>:<><Upload/>Import this machine's .DAT</>}</span>
     </button>;})}</div>
    <div className="attendance-filters dat-fields">
     <label>.DAT file{known?` of machine no. ${known.machineNo} · ${known.name||'—'}`:''}<input type="file" accept=".dat,.txt" aria-label=".DAT file" onChange={e=>void pick(e.target.files)}/></label>
     <button type="button" className="roster-save" disabled={!file||!chosen||Boolean(busy)} title={!chosen?'Choose the machine first':undefined} onClick={()=>void runCheck()}>{busy==='check'?<RefreshCw className="spin"/>:<CheckCircle2/>}Check file</button>
    </div></>}
   {fileError&&<p className="error" role="alert">{fileError}</p>}
   {notInMaster&&<p className="roster-warn" role="alert"><TriangleAlert/>The file name says machine no. {fileSays}, which is not an Active machine of {site} in Machine Master. Add it there first, or choose the machine this file came from. {master}</p>}
   {mismatch&&<p className="roster-warn" role="alert"><TriangleAlert/>The file name says machine no. {fileSays}, but machine no. {chosen} is chosen. Check that this is the right machine's file.</p>}
  </div>

  {file&&<div className="dat-card" aria-label="File read">
   <h3>{file.fileName}</h3>
   <dl className="dat-summary">
    <div><dt>Lines in the file</dt><dd>{n(file.lines)}</dd></div>
    <div><dt>Punches to save</dt><dd>{n(file.punches.length)}</dd></div>
    <div className={file.skipped.length?'dat-warn':''}><dt>Lines skipped</dt><dd>{file.skipped.length?<button type="button" className="link-button" onClick={()=>setShowSkipped(v=>!v)}>{n(file.skipped.length)} · {showSkipped?'hide':'show why'}</button>:'0'}</dd></div>
    <div><dt>Dates in the file</dt><dd>{show(file.from)} → {show(file.to)} <small>({span} day{span===1?'':'s'})</small></dd></div>
    <div><dt>In / Out punches</dt><dd>{n(file.keys.in)} / {n(file.keys.out)}</dd></div>
    <div><dt>Machine user IDs</dt><dd>{n(file.ids.length)}</dd></div>
    {file.repeats>0&&<div><dt>Same line twice in the file</dt><dd>{n(file.repeats)} <small>one punch, kept once</small></dd></div>}
   </dl>
   {showSkipped&&<SkippedLines skipped={file.skipped}/>}
   {warnings.length>0&&<div className="roster-warn dat-clock" role="alert"><TriangleAlert/><b>Check the machine's clock before importing.</b> {warnings.join(' ')} If the machine's date or time is wrong, do not import this file.
    <label><input type="checkbox" checked={clockChecked} onChange={e=>setClockChecked(e.target.checked)}/> The machine's clock is right; these dates are correct.</label></div>}
  </div>}

  {problem&&<p className="error" role="alert">{problem}</p>}

  {check&&file&&<div className="dat-card" aria-label="Check result">
   <h3>Check · nothing is saved yet</h3>
   <dl className="dat-summary">
    <div><dt>Machine</dt><dd>No. {check.machine.machineNo} · {check.machine.name||'—'}</dd></div>
    <div><dt>Already in HR Pulse for this machine and dates</dt><dd>{n(check.alreadyHeld)} punch{check.alreadyHeld===1?'':'es'} <small>kept once</small></dd></div>
    <div><dt>Found in Employee Master (by {check.matchBy})</dt><dd>{n(found)} of {n(check.people.length)}</dd></div>
    <div className={missing+twice?'dat-warn':''}><dt>Unknown IDs (not found / on two lines)</dt><dd>{n(missing)} / {n(twice)} <button type="button" className="link-button" onClick={()=>setShowIds(v=>!v)}>{showIds?'hide':'show'} IDs</button></dd></div>
    {noHours>0&&<div className="dat-warn"><dt>Working hours blank in Employee Master</dt><dd>{n(noHours)} <small>shown as Hours missing</small></dd></div>}
   </dl>
   {showIds&&<MachineUsers people={check.people}/>}
   <p className="help-text">Unknown IDs are still imported and listed apart in Attendance with their punch count, without a status. Add them to Employee Master and they get a status the next time attendance is shown.</p>
   {!done&&<div className="dat-actions"><button type="button" className="roster-save" disabled={Boolean(busy)||(warnings.length>0&&!clockChecked)} title={warnings.length>0&&!clockChecked?'Check the machine clock first':undefined} onClick={()=>setChoosing(true)}>{busy==='import'?<RefreshCw className="spin"/>:<Upload/>}{busy==='import'&&progress?`Importing ${n(progress.sent)} of ${n(progress.total)}…`:`Import ${n(file.punches.length)} punches`}</button>
    <button type="button" disabled={Boolean(busy)} onClick={()=>{setCheck(null);}}>Cancel</button></div>}
  </div>}

  {choosing&&file&&check&&<ImportPreview title={`Machine no. ${check.machine.machineNo} · ${site}`} fileName={file.fileName} columns={PERSON_COLUMNS} rows={personRows} unit={['machine user ID','machine user IDs']}
   notes={['One line per machine user ID. A person chosen takes every punch of theirs in the file, so no duty is cut in half. Anyone left out can be imported later from the same file.',file.skipped.length?`${n(file.skipped.length)} line${file.skipped.length===1?' was':'s were'} skipped when the file was read (see Lines skipped).`:'']}
   onImport={async indexes=>{setChoosing(false);await runImport(new Set(indexes.map(i=>personRows[i].biometricId)));}} onClose={()=>setChoosing(false)}/>}
  {done&&file&&<div className="dat-card dat-done" role="status">
   <h3><CheckCircle2/>Imported {file.fileName}</h3>
   <p>{n(done.added)} new punch{done.added===1?'':'es'} saved; {n(done.received-done.added)} {done.received-done.added===1?'was':'were'} already in HR Pulse and kept once. {n(file.skipped.length)} line{file.skipped.length===1?'':'s'} skipped.{leftOut>0?` ${n(leftOut)} machine user ID${leftOut===1?' was':'s were'} left out by the filters; import the same file again to add them.`:''}</p>
   <button type="button" className="roster-save" onClick={()=>onView(viewFrom,file.to)}>View attendance {show(viewFrom)} → {show(file.to)}</button>
  </div>}
 </div>;
}

/* One-click heading sorting (owner, 30 Nov 2026, sorting audit): every list here sorts on its headings; Sr. keeps counting
   1..n in the order shown, date columns of the grid and action columns stay plain. Display only: the export and the
   import keep their own order. */
/** The lines skipped when the file was read: sorted as a whole, the first 500 shown. */
function SkippedLines({skipped}:{skipped:DatFile['skipped']}){
 const {sorted,sort,onSort}=useTableSort(skipped,(s,key)=>key==='line'?s.line:key==='text'?s.text:s.reason);
 const head=(label:string,key:string)=><SortableHeader label={label} sortKey={key} sort={sort} onSort={onSort}/>;
 return <div className="attendance-table dat-ids"><table aria-label="Lines skipped"><thead><tr>{head('Line','line')}{head('Text','text')}{head('Reason','reason')}</tr></thead>
  <tbody>{sorted.slice(0,500).map(s=><tr key={s.line}><td>{s.line}</td><td><code>{s.text}</code></td><td>{s.reason}</td></tr>)}</tbody></table>{skipped.length>500&&<p className="help-text">First 500 of {n(skipped.length)} lines shown.</p>}</div>;
}
/** The check's machine user IDs. An ID not found or on two lines has no Employee ID or hours, so it stays last. */
function MachineUsers({people}:{people:DatCheck['people']}){
 const {sorted,sort,onSort}=useTableSort(people,(p,key)=>key==='biometricId'?p.biometricId:key==='employeeCode'?(p.matches===1?p.employeeCode:''):key==='name'?p.name:key==='designation'?p.designation:p.matches===1?p.workingHours||'':'');
 const head=(label:string,key:string)=><SortableHeader label={label} sortKey={key} sort={sort} onSort={onSort}/>;
 return <div className="attendance-table dat-ids"><table aria-label="Machine user IDs"><thead><tr>{head('Machine user ID','biometricId')}{head('Employee ID','employeeCode')}{head('Name','name')}{head('Designation','designation')}{head('Working hours','workingHours')}</tr></thead>
  <tbody>{sorted.map(p=><tr key={p.biometricId} className={p.matches===1?'':'dat-unmatched'}><td><code>{p.biometricId}</code></td><td>{p.matches>1?'On two lines':p.employeeCode||'Not found'}</td><td>{p.name||'—'}</td><td>{p.designation||'—'}</td><td>{p.matches===1?p.workingHours||'Blank':'—'}</td></tr>)}</tbody></table></div>;
}
/** Unknown IDs: machine user IDs not in Employee Master, with their punch count. An ID on more than one Employee Master
    line can be linked to one of them with a Director's OTP (owner, 6 Dec 2026: DatIdLink.tsx). */
function UnknownIdTable({unknown,onLink}:{unknown:DatRegister['unknown'];onLink?:(biometricId:string)=>void}){
 const {sorted,sort,onSort}=useTableSort(unknown,(u,key)=>key==='machines'?u.machines.join(', '):key==='punches'?u.punches:key==='reason'?u.reason:u.biometricId);
 const head=(label:string,key:string)=><SortableHeader label={label} sortKey={key} sort={sort} onSort={onSort}/>;
 return <div className="attendance-table dat-ids"><table aria-label="Unknown ID list"><thead><tr>{head('Machine user ID','biometricId')}{head('Punches in these dates','punches')}{head('Machines','machines')}{head('Why','reason')}{onLink&&<th>Action</th>}</tr></thead>
  <tbody>{sorted.map(u=><tr key={u.biometricId}><td><code>{u.biometricId}</code></td><td>{n(u.punches)}</td><td>{u.machines.join(', ')}</td><td>{u.reason}</td>
   {onLink&&<td>{(u.lines||0)>1?<button type="button" className="link-button" onClick={()=>onLink(u.biometricId)}>Link to employee</button>:'—'}</td>}</tr>)}</tbody></table></div>;
}
const GRID_TOTALS:[string,keyof DatTotals][]=[['P','P'],['P short','POrange'],['HD','HD'],['A','A'],['MP','MP'],['DO','DO'],['HM','HM'],['Hours','minutes']];
/* Print/Export of the attendance grid (owner, 15 Dec 2026: "add the same download to the Other Staff page"). The day boxes are
   buttons, which Smart Print reads as actions and leaves out, so the lines are made from the data: every person the search
   shows, one column per date (with In / Out and hours when "Codes + In / Out" is on), the totals, and who locked the days. */
const stampText=(at:string)=>{const t=Date.parse(at||'');return Number.isFinite(t)?new Date(t).toLocaleString('en-GB',{timeZone:'Asia/Kolkata',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}).replace(/\//g,'-').replace(',',''):'';};
export function attendanceExport(data:Pick<DatRegister,'dates'>,people:DatPerson[],locks:DatLock[],times:boolean){
 const locked=new Map(locks.map(l=>[l.day,l]));
 const columns=[{key:'code',label:'Employee ID'},{key:'biometricId',label:'Machine user ID'},{key:'name',label:'Name'},{key:'designation',label:'Designation'},{key:'department',label:'Department'},{key:'wh',label:'WH'},
  ...data.dates.map(d=>({key:'d'+d,label:`${show(d)} ${WEEKDAY[new Date(d+'T00:00:00Z').getUTCDay()]}`})),...GRID_TOTALS.map(([label,k])=>({key:'t'+k,label})),
  {key:'lockedBy',label:'Locked by'},{key:'lockedOn',label:'Locked on'}];
 const lockedBy=[...new Set(locks.map(l=>l.savedBy).filter(Boolean))].join(', ');
 const open=data.dates.filter(d=>!locked.has(d)).length;
 const lockedOn=[...new Set(locks.map(l=>stampText(l.savedAt)).filter(Boolean))].join(', ')+(locks.length&&open?` (${open} date${open===1?'':'s'} not locked)`:'');
 const cell=(d:DatDay)=>{const code=dayCode(d)+(d.tone==='orange'?' (short)':d.tone==='roster'?' (roster change)':'')+(d.exception?' (exception)':'');
  if(!times)return code;const [inn,out]=boxLines(d);return [code,(inn||out)&&`${inn||'—'} – ${out||'—'}`,d.minutes>0&&d.status!=='MP'&&hm(d.minutes)].filter(Boolean).join(' ');};
 const rows:Record<string,string>[]=people.map(p=>({code:p.code,biometricId:p.noPunch?'':p.biometricId,name:p.name,designation:p.designation||'',department:p.department||'',wh:p.workingHours==null?'Blank':String(p.workingHours),
  ...Object.fromEntries(p.days.map(d=>['d'+d.date,cell(d)])),...Object.fromEntries(GRID_TOTALS.map(([,k])=>['t'+k,k==='minutes'?hm(p.totals.minutes):String(p.totals[k])])),
  lockedBy:locks.length?lockedBy:'',lockedOn:locks.length?lockedOn:''}));
 return {columns,rows};
}

/** Attendance: every person's days by the final rules, with each day's calculation and original punches. */
export function DatAttendance({grant,site,initial,otherStaff=false}:{grant:string;site:string;initial:{from:string;to:string}|null;otherStaff?:boolean}){
 const today=india();
 const [from,setFrom]=useState(initial?.from||today.slice(0,8)+'01'),[to,setTo]=useState(initial?.to||today);
 const [data,setData]=useState<DatRegister|null>(null),[loading,setLoading]=useState(false),[problem,setProblem]=useState(''),[search,setSearch]=useState('');
 const [open,setOpen]=useState<{person:string;date:string}|null>(null),[times,setTimes]=useState(true),[exporting,setExporting]=useState(false);
 const [locks,setLocks]=useState<DatLock[]>([]),[action,setAction]=useState<'lock'|'unlock'|'delete'|''>(''),[message,setMessage]=useState(''),[linking,setLinking]=useState(''),[mapping,setMapping]=useState(false);
 const [drill,setDrill]=useState<{key:string;date:string}|null>(null);
 // Employee attendance card (owner, 1 Dec 2026): a click on a name opens the person's months since 1 Nov and the rating.
 const [card,setCard]=useState<{biometricId:string;name:string}|null>(null);
 const nameButton=(person:DatPerson)=>person.noPunch?<strong>{person.name}</strong>:<button type="button" className="link-button dat-person-link" title="Open month-wise attendance and rating" onClick={()=>{setTip(null);setCard({biometricId:person.biometricId,name:person.name});}}><strong>{person.name}</strong></button>;
 const [tip,setTip]=useState<{person:string;day:DatDay;wh:number|null;anchor:DOMRect;box:HTMLElement}|null>(null),tipOpen=Boolean(tip);
 useEffect(()=>{
  if(!tipOpen)return;
  // Tabbing to a box off screen scrolls it into view: the card follows a focused box, and hides on any other scroll.
  const hide=()=>setTip(null),follow=()=>setTip(t=>t&&t.box===document.activeElement?{...t,anchor:t.box.getBoundingClientRect()}:null),key=(e:KeyboardEvent)=>{if(e.key==='Escape')hide();};
  window.addEventListener('scroll',follow,true);window.addEventListener('resize',hide);window.addEventListener('keydown',key);
  return ()=>{window.removeEventListener('scroll',follow,true);window.removeEventListener('resize',hide);window.removeEventListener('keydown',key);};
 },[tipOpen]);
 const count=from&&to&&to>=from?Math.round((Date.parse(to)-Date.parse(from))/86_400_000)+1:0;
 const rangeError=!from||!to?'Choose both dates.':to<from?'The end date must be on or after the start date.':count>MAX_DAYS?`Choose up to ${MAX_DAYS} days.`:'';
 async function load(){
  if(rangeError)return;
  setLoading(true);setProblem('');setOpen(null);setDrill(null);setTip(null);
  try{
   const query=new URLSearchParams({site,from,to});
   const [register,locked]=await Promise.all([api<DatRegister>(grant,'attendance/dat/register?'+query,'GET',undefined,90_000),api<{days:DatLock[]}>(grant,'attendance/dat/locks?'+query)]);
   setData(otherStaff?otherStaffOnly(register):register);setLocks(locked.days||[]);
  }
  catch(e){setProblem((e as Error).message);setData(null);}
  finally{setLoading(false);}
 }
 useEffect(()=>{if(initial)void load();},[]); // eslint-disable-line react-hooks/exhaustive-deps
 const needle=search.trim().toLowerCase();
 const people=useMemo(()=>(data?.people||[]).filter(p=>matchesSmartSearch(needle,p.code,p.name,p.biometricId,p.designation,p.department)),[data,needle]);
 const employeeDays=useMemo(()=>exactEmployeeDays(people),[people]);
 const picked=open&&data?data.people.find(p=>p.biometricId===open.person):undefined,pickedDay=picked?.days.find(d=>d.date===open!.date);
 const lockedSet=useMemo(()=>new Set(locks.map(item=>item.day)),[locks]),pastDays=data?.dates.filter(day=>day<today)||[],unlockedDays=pastDays.filter(day=>!lockedSet.has(day)),lockedDays=data?.dates.filter(day=>lockedSet.has(day))||[];
 const drillAll=useMemo(()=>!drill?[]:employeeDays.filter(row=>matchesStatus(row.day,drill.key)),[employeeDays,drill]);
 const drillDates=useMemo(()=>data&&drill?data.dates.map(date=>({date,count:drillAll.filter(row=>row.day.date===date).length})).filter(item=>item.count):[],[data,drill,drillAll]);
 const drillRows=drill?drillAll.filter(row=>row.day.date===drill.date):[];
 const drillSort=useTableSort(drillRows,({person,day},key)=>key==='date'?day.date:key==='code'?person.code:key==='name'?person.name:key==='department'?person.department:key==='designation'?person.designation
  :key==='biometricId'?person.biometricId:key==='status'?dayCode(day):key==='in'?dayAt(day)[0]:key==='out'?dayAt(day)[1]:key==='hours'?day.minutes||'':day.calc.join(' · '));
 const gridSort=useTableSort(people,(p,key)=>key==='code'?p.code:key==='name'?p.name:key==='wh'?p.workingHours:p.totals[key as keyof DatTotals]);
 const drillHead=(label:string,key:string)=><SortableHeader label={label} sortKey={key} sort={drillSort.sort} onSort={drillSort.onSort}/>;
 const statusCount=(key:string)=>employeeDays.filter(row=>matchesStatus(row.day,key)).length;
 const pickDrill=(key:string)=>{const first=data?.dates.find(date=>employeeDays.some(row=>row.day.date===date&&matchesStatus(row.day,key)));setDrill(first?{key,date:first}:null);};
 async function refreshLocks(){if(!data)return;const result=await api<{days:DatLock[]}>(grant,'attendance/dat/locks?'+new URLSearchParams({site,from:data.from,to:data.to}));setLocks(result.days||[]);}
 async function lockAttendance(){
  if(!data||!unlockedDays.length||!window.confirm(`Lock manual attendance for ${unlockedDays.length} date${unlockedDays.length===1?'':'s'}? Imported punches on those dates cannot be changed until an administrator unlocks them.`))return;
  setAction('lock');setProblem('');setMessage('');let locked=0;
  try{
   // Lock one day per request. A production site can have hundreds of employees, and sending every day through one
   // database transaction made a large month fail as a whole. Completed days stay locked if a later day needs retry.
   for(const day of unlockedDays){const result=await api<{locked:number}>(grant,'attendance/dat/lock','POST',{site,days:[day]},90_000);locked+=result.locked;}
   await refreshLocks();setMessage(`${locked} manual attendance date${locked===1?'':'s'} locked.`);
  }catch(e){await refreshLocks().catch(()=>undefined);setProblem(locked?`${locked} date${locked===1?' was':'s were'} locked. ${(e as Error).message}`:(e as Error).message);}
  finally{setAction('');}
 }
 async function unlockAttendance(){
  if(!data||!lockedDays.length||!window.confirm(`Unlock ${lockedDays.length} manual attendance date${lockedDays.length===1?'':'s'}? The imported punches will be kept.`))return;
  setAction('unlock');setProblem('');setMessage('');try{const result=await api<{locks:number}>(grant,'attendance/dat/unlock','POST',{site,days:lockedDays});await refreshLocks();setMessage(`${result.locks} manual attendance date${result.locks===1?'':'s'} unlocked; imported punches were kept.`);}catch(e){setProblem((e as Error).message);}finally{setAction('');}
 }
 async function deleteAll(){
  if(!data)return;const confirmation=window.prompt(`Delete all imported manual attendance for ${site} from ${show(data.from)} to ${show(data.to)}? This removes the punches and locks. Type DELETE ALL to continue.`);if(confirmation!=='DELETE ALL')return;
  setAction('delete');setProblem('');setMessage('');try{const result=await api<{locks:number;punches:number}>(grant,'attendance/dat/delete-all','POST',{site,days:data.dates,confirmation});setMessage(`${n(result.punches)} punches and ${n(result.locks)} locks deleted.`);await load();}catch(e){setProblem((e as Error).message);}finally{setAction('');}
 }
 async function exportExcel(){
  if(!data)return;setExporting(true);
  try{
   if(otherStaff){const {downloadOtherStaffExcel}=await import('./manualBiometricExcel');await downloadOtherStaffExcel(data,site);return;}
   const columns=['Sr. No.','Employee ID','Machine user ID','Name','Designation','Department','WH','Date','Day','Status','In','Out','Hours','Calculation','Punches'];
   const rows=data.people.flatMap((p,i)=>p.days.map(d=>{const [inn,out]=dayTimes(d);return {'Sr. No.':i+1,'Employee ID':p.code,'Machine user ID':p.noPunch?'':p.biometricId,Name:p.name,Designation:p.designation,Department:p.department,
    WH:p.workingHours??'Blank',Date:show(d.date),Day:WEEKDAY[new Date(d.date+'T00:00:00Z').getUTCDay()],Status:d.status==='HM'?'Hours missing':d.status+(d.tone==='orange'?' (orange: hours short)':d.tone==='violet'?' (violet: over 16 h)':d.tone==='roster'?' (roster change: 4 h concession)':'')+(d.wrongKey?` (marked: wrong key ${d.wrongKey} → ${d.wrongKey})`:d.marked?' (marked: extra punch)':'')+(d.exception?' (biometric exception)':''),In:d.duties.length?inn:'',Out:d.duties.length?out:'',
    Hours:d.minutes?hm(d.minutes):'',Calculation:d.calc.join(' | '),Punches:d.punches.map(x=>`${x.time} ${x.kind} (${x.machine})`).join(', ')};}));
   for(const u of data.unknown)rows.push({'Sr. No.':'','Employee ID':'Unknown ID','Machine user ID':u.biometricId,Name:u.reason,Designation:'',Department:'',WH:'',Date:'',Day:'',Status:'',In:'',Out:'',Hours:'',Calculation:`${u.punches} punches, no status`,Punches:u.machines.join(', ')} as never);
   await downloadExcel(`manual-biometric-${site.replace(/[^A-Za-z0-9]+/g,'-').toLowerCase()}-${data.from}-to-${data.to}.xlsx`,columns,rows,{title:'Manual Biometric',lines:[`${site} · ${show(data.from)} to ${show(data.to)}`]});
  }finally{setExporting(false);}
 }
 async function exportUnknownExcel(){
  if(!data?.unknown.length)return;setExporting(true);
  try{
   const columns=['Machine user ID','Punches in these dates','Machines','Why'];
   const rows=data.unknown.map(item=>({'Machine user ID':item.biometricId,'Punches in these dates':item.punches,Machines:item.machines.join(', '),Why:item.reason}));
   await downloadExcel(`unknown-ids-${site.replace(/[^A-Za-z0-9]+/g,'-').toLowerCase()}-${data.from}-to-${data.to}.xlsx`,columns,rows,{title:'Unknown machine IDs',lines:[`${site} · ${show(data.from)} to ${show(data.to)}`]});
  }finally{setExporting(false);}
 }
 return <div className="dat-attendance">
  <div className="attendance-filters">
   <label>From<input type="date" value={from} max={to||today} onChange={e=>setFrom(e.target.value)}/></label>
   <label>To<input type="date" value={to} min={from} max={today} onChange={e=>setTo(e.target.value)}/></label>
   <button type="button" className="roster-save" disabled={Boolean(rangeError)||loading} onClick={()=>void load()}><RefreshCw className={loading?'spin':''}/>{data?'Show again':'Show attendance'}</button>
   {data&&<label className="dat-search"><Search/><input type="search" aria-label="Search employee" data-smart-search placeholder="Employee ID, name, designation…" value={search} onChange={e=>setSearch(e.target.value)}/></label>}
   {data&&<span className="roster-seg" role="group" aria-label="Day boxes"><button type="button" aria-pressed={!times} onClick={()=>setTimes(false)}>Codes only</button><button type="button" aria-pressed={times} onClick={()=>setTimes(true)}>Codes + In / Out</button></span>}
   {data&&<button type="button" disabled={exporting||!data.people.length} onClick={()=>void exportExcel()}><Download/>{exporting?'Preparing…':'Download Excel'}</button>}
   {<button type="button" aria-pressed={mapping} onClick={()=>setMapping(v=>!v)}><Repeat/>Old ID → New ID</button>}
  </div>
  {mapping&&<DatIdMap key={site} grant={grant} site={site} onClose={()=>setMapping(false)} onSaved={async text=>{setMapping(false);if(data)await load();setMessage(text);}}/>}
  {data&&<div className="dat-lock-bar" aria-label="Manual attendance controls"><span><Lock/>{lockedDays.length} of {pastDays.length} past dates locked</span>
   <button type="button" className="roster-save" disabled={Boolean(action)||!unlockedDays.length} onClick={()=>void lockAttendance()}><Lock/>{action==='lock'?'Locking…':'Lock Manual Attendance'}</button>
   <button type="button" disabled={Boolean(action)||!lockedDays.length} onClick={()=>void unlockAttendance()}><LockOpen/>{action==='unlock'?'Unlocking…':'Unlock'}</button>
   <button type="button" className="roster-delete" disabled={Boolean(action)||!data.dates.length} onClick={()=>void deleteAll()}><Trash2/>{action==='delete'?'Deleting…':'Delete All'}</button></div>}
  {rangeError&&<p className="error" role="alert">{rangeError}</p>}
  {problem&&<p className="error" role="alert">{problem}</p>}
  {message&&<p className="roster-saved" role="status">{message}</p>}
  {!data?<p className="roster-hint">{loading?'Reading the imported punches…':<>Choose the dates and press <b>Show attendance</b> to see {site}'s attendance from the imported .DAT files.</>}</p>:<>
   <div className="dat-key dat-key-drill" aria-label="Attendance result drill-down">{STATUS_KEY.map(([code,label,cls])=><button type="button" key={cls} aria-pressed={drill?.key===cls} onClick={()=>pickDrill(cls)}><b className={'dat-code '+cls}>{code}</b><span>{label}</span><strong>{n(statusCount(cls))}</strong><small>Drill down →</small></button>)}</div>
   {drill&&<section className="dat-drill" aria-label="Date-wise employee drill-down"><div className="dat-detail-head"><h3>{STATUS_KEY.find(item=>item[2]===drill.key)?.[1]} · {n(drillAll.length)} employee-date record{drillAll.length===1?'':'s'}</h3><button type="button" aria-label="Close drill-down" onClick={()=>setDrill(null)}><X/></button></div>
    <label>Date<select aria-label="Drill-down date" value={drill.date} onChange={event=>setDrill({...drill,date:event.target.value})}>{drillDates.map(item=><option key={item.date} value={item.date}>{show(item.date)} · {item.count} employee{item.count===1?'':'s'}</option>)}</select></label>
    <div className="attendance-table"><table aria-label="Exact employees by date"><thead><tr><th>Sr.</th>{drillHead('Date','date')}{drillHead('Employee ID','code')}{drillHead('Name','name')}{drillHead('Department','department')}{drillHead('Designation','designation')}{drillHead('Machine user ID','biometricId')}{drillHead('Status','status')}{drillHead('In','in')}{drillHead('Out','out')}{drillHead('Hours','hours')}{drillHead('Exact detail','calc')}</tr></thead><tbody>{drillSort.sorted.map(({person,day},index)=>{const [inn,out]=dayTimes(day);return <tr key={person.biometricId+day.date}><td>{index+1}</td><td>{show(day.date)}<small className="register-sub">{WEEKDAY[new Date(day.date+'T00:00:00Z').getUTCDay()]}</small></td><td>{person.code}</td><td>{nameButton(person)}</td><td>{person.department||'—'}</td><td>{person.designation||'—'}</td><td>{person.biometricId}</td><td><b className={dayClass(day)}>{dayCode(day)}</b></td><td>{inn||'—'}</td><td>{out||'—'}</td><td>{day.minutes?hm(day.minutes):'—'}</td><td className="dat-drill-detail">{day.calc.join(' · ')||'—'}</td></tr>;})}</tbody></table></div></section>}
   <p className="roster-saved" role="status">{n(data.people.length)} employee{data.people.length===1?'':'s'}{otherStaff?' (drivers and operators not included)':<> · {n(data.unknown.length)} unknown ID{data.unknown.length===1?'':'s'}</>} · machines: {data.machines.map(m=>`${m.machineNo}${m.name?' '+m.name:''} (${m.days.length} of ${data.dates.length} days with punches)`).join(', ')||'none imported'}. Press a day for its calculation and original punches.</p>
   {(data.deputedOut?.length||0)>0&&<p className="roster-hint" role="status" aria-label="Working from another site">Working from another site (their punches here count at their own site): {data.deputedOut!.map(d=>`${d.code} ${d.name} of ${d.homeSite}, machine ID ${d.machineId}, ${d.from.split('-').reverse().join('-')} to ${d.to.split('-').reverse().join('-')} (${d.punches} punch${d.punches===1?'':'es'})`).join('; ')}.</p>}
   <SmartPrintToolbar title={otherStaff?'Other Staff attendance':'Manual Biometric attendance'} subtitle={`${site} · ${show(data.from)} to ${show(data.to)}`}
    list={listKey(otherStaff?'Other Staff attendance':'Manual Biometric attendance',attendanceExport(data,[],locks,times).columns)} columns={attendanceExport(data,[],locks,times).columns}
    count={{shown:people.length,total:data.people.length}} read={()=>attendanceExport(data,people,locks,times)}/>
   <div className="attendance-table freeze-head"><table className="register-grid dat-grid" aria-label={otherStaff?'Other Staff attendance':'Manual Biometric attendance'} data-smart-print="manual">
    <thead><tr><th className="dat-fixed">Sr.</th><SortableHeader className="dat-fixed" label="Employee ID" sortKey="code" sort={gridSort.sort} onSort={gridSort.onSort}/><SortableHeader className="dat-fixed dat-name" label="Name" sortKey="name" sort={gridSort.sort} onSort={gridSort.onSort}/><SortableHeader label="WH" sortKey="wh" sort={gridSort.sort} onSort={gridSort.onSort}/>
     {data.dates.map(d=><th key={d} className={WEEKDAY[new Date(d+'T00:00:00Z').getUTCDay()]==='Su'?'roster-sunday':undefined}>{Number(d.slice(8))}<small className="register-sub">{WEEKDAY[new Date(d+'T00:00:00Z').getUTCDay()]}</small></th>)}
     {GRID_TOTALS.map(([label,key])=><SortableHeader key={key} label={label} sortKey={key} sort={gridSort.sort} onSort={gridSort.onSort}/>)}</tr></thead>
    <tbody>{people.length?gridSort.sorted.map((p,i)=><Fragment key={p.biometricId}><tr>
     <td className="dat-fixed">{i+1}</td><td className="dat-fixed">{p.code}<small className="register-sub">{p.noPunch?'Exception list, no punch':'ID '+p.biometricId}</small></td><td className="dat-fixed dat-name">{nameButton(p)}<small className="register-sub">{[p.designation,p.department].filter(Boolean).join(' · ')}</small></td>
     <td>{p.workingHours??<span className="dat-warn">Blank</span>}</td>
     {p.days.map(d=>{const [inn,out]=boxLines(d),on=open?.person===p.biometricId&&open.date===d.date,timed=times&&(d.duties.length>0||d.status==='MP');
      const showTip=(e:{currentTarget:HTMLElement})=>setTip({person:p.biometricId,day:d,wh:p.workingHours,anchor:e.currentTarget.getBoundingClientRect(),box:e.currentTarget}),hideTip=()=>setTip(null);return <td key={d.date} className="dat-day">
      <button type="button" className={dayClass(d)+(on?' dat-open':'')+(times?' dat-box':'')+(timed?' dat-timed':'')+(d.marked?' dat-marked':'')} aria-pressed={on} aria-label={`${p.name} ${show(d.date)}: ${d.status==='HM'?'Hours missing':d.status}${d.tone==='orange'?' (hours short)':d.tone==='violet'?' (over 16 hours)':d.tone==='roster'?' (roster change, 4 hour concession)':''}${d.onePunch?` (only ${d.onePunch} punch)`:d.wrongKey?' (wrong key)':d.marked?' (extra punch)':''}${d.exception?' (biometric exception)':''}`}
       aria-describedby={tip?.person===p.biometricId&&tip.day.date===d.date?'dat-day-tip':undefined} onMouseEnter={showTip} onMouseLeave={hideTip} onFocus={showTip} onBlur={hideTip}
       onClick={()=>{hideTip();setOpen(on?null:{person:p.biometricId,date:d.date});}}>
       <span className="dat-box-code"><b>{dayCode(d)}</b>{times&&d.minutes>0&&d.status!=='MP'&&<small className="dat-hours">{hm(d.minutes)}</small>}</span>
       {timed&&<span className="dat-box-times"><small>{inn||'—'}</small><small>{out||'—'}</small></span>}</button></td>;})}
     <td className="roster-total">{p.totals.P}</td><td className="roster-total">{p.totals.POrange}</td><td className="roster-total">{p.totals.HD}</td><td className="roster-total">{p.totals.A}</td>
     <td className="roster-total">{p.totals.MP}</td><td className="roster-total">{p.totals.DO}</td><td className="roster-total">{p.totals.HM}</td><td className="roster-total"><strong>{hm(p.totals.minutes)}</strong></td></tr>
     {picked?.biometricId===p.biometricId&&pickedDay&&<tr className="dat-detail-row"><td colSpan={data.dates.length+12}><DayDetail person={p} day={pickedDay} onClose={()=>setOpen(null)}/></td></tr>}
    </Fragment>):<tr><td colSpan={data.dates.length+12} className="attendance-empty">{data.people.length?'No employee matches the search.':`No punch of an Employee Master employee imported for ${site} in these dates.`}</td></tr>}</tbody>
   </table></div>
   {tip&&<DayCard day={tip.day} wh={tip.wh} anchor={tip.anchor}/>}
   {card&&<EmployeeAttendanceCard grant={grant} site={site} biometricId={card.biometricId} name={card.name} onClose={()=>setCard(null)}/>}
   {data.unknown.length>0&&<div className="dat-card dat-unknown" aria-label="Unknown IDs">
    <div className="dat-unknown-head"><h3>Unknown IDs · {n(data.unknown.length)} <small>no status (Rule 8)</small></h3>
     <button type="button" aria-label="Download Unknown IDs as Excel" disabled={exporting} onClick={()=>void exportUnknownExcel()}><Download/>{exporting?'Preparing…':'Download as Excel'}</button></div>
    <p className="help-text">These machine user IDs are not in Employee Master (often drivers or operators), or are on more than one Employee Master line. Their punches are kept; add them to Employee Master to get a status, or press Link to employee for an ID on more than one line.</p>
    <UnknownIdTable unknown={data.unknown} onLink={id=>setLinking(id)}/>
    {linking&&<DatIdLink key={linking} grant={grant} site={site} biometricId={linking} onClose={()=>setLinking('')}
     onLinked={async text=>{setLinking('');await load();setMessage(text);}}/>}
   </div>}
   <p className="help-text">Calculated by the DAT final rules: In key (0/4) followed by Out key (1/5) within 16:00 is one duty, counted on the In date; a key pressed again takes the first In and the last Out. Hours are whole minutes, never rounded up, and the duties of one date are added. A date with a duty and an extra or unmatched punch is P, with a dot on its box, when its hours reach the P limit (WH ÷ 2 + 1 h); below it, or with only In or only Out, it is MP for HR to correct. Times are shown with AM/PM; an Out after midnight shows its date.</p>
  </>}
 </div>;
}

/** Rules 1 and 9: one day's calculation and its original punches. */
export function DayDetail({person,day,onClose}:{person:DatPerson;day:DatDay;onClose:()=>void}){
 return <section className="dat-detail" aria-label={`${person.name} ${show(day.date)} calculation`}>
  <div className="dat-detail-head"><h4>{person.name} ({person.code}) · {show(day.date)} · <b className={dayClass(day)}>{dayCode(day)}</b> {day.status==='HM'?'Hours missing':''}</h4>
   <button type="button" aria-label="Close" onClick={onClose}><X/></button></div>
  <div className="dat-detail-body">
   <div><h5>Calculation</h5><pre className="dat-calc">{day.calc.join('\n')}</pre></div>
   <div><h5>Original punches of {show(day.date)}</h5>{day.punches.length?<table><thead><tr><th>Time</th><th>Key</th><th>Machine</th></tr></thead>
    <tbody>{day.punches.map(p=><tr key={p.at+p.key}><td>{p.time} <small>({p.at.slice(11)})</small></td><td>{p.kind} ({p.key})</td><td>{p.machine}</td></tr>)}</tbody></table>:<p className="help-text">No punch of {person.name} on this date.</p>}</div>
  </div>
 </section>;
}

/** Imported files: who imported which file for which machine, and what it added. */
export function ImportedFiles({grant,site}:{grant:string;site:string}){
 const [lines,setLines]=useState<DatImportLine[]|null>(null),[problem,setProblem]=useState(''),[message,setMessage]=useState(''),[deleting,setDeleting]=useState('');
 useEffect(()=>{let live=true;api<{imports:DatImportLine[]}>(grant,'attendance/dat/imports?'+new URLSearchParams({site})).then(r=>{if(live)setLines(r.imports||[]);}).catch(e=>{if(live){setLines([]);setProblem((e as Error).message);}});return()=>{live=false;};},[grant,site]);
 async function remove(line:DatImportLine){
  const confirmation=window.prompt(`Permanently delete ${line.fileName} and the ${n(line.added)} punches first added by it? This cannot be undone. Type DELETE PERMANENTLY to continue.`);
  if(confirmation!=='DELETE PERMANENTLY')return;
  setDeleting(line.id);setProblem('');setMessage('');
  try{const result=await api<{id:string;punches:number}>(grant,`attendance/dat/imports/${line.id}/delete`,'POST',{site,confirmation});setLines(current=>(current||[]).filter(item=>item.id!==result.id));setMessage(`${line.fileName} deleted permanently with ${n(result.punches)} punches.`);}
  catch(error){setProblem((error as Error).message);}finally{setDeleting('');}
 }
 const {sorted,sort,onSort}=useTableSort(lines||[],(l,key)=>key==='held'?l.received-l.added:l[key as keyof DatImportLine]);
 const head=(label:string,key:keyof DatImportLine|'held')=><SortableHeader label={label} sortKey={key} sort={sort} onSort={onSort}/>;
 if(problem&&!lines)return <p className="error" role="alert">{problem}</p>;
 if(!lines)return <p className="roster-hint">Loading…</p>;
 return <>{problem&&<p className="error" role="alert">{problem}</p>}{message&&<p className="roster-saved" role="status">{message}</p>}{!lines.length?<p className="roster-hint">No .DAT file imported for {site} yet.</p>:<div className="attendance-table"><table aria-label="Imported .DAT files"><thead><tr>{head('Imported','importedAt')}{head('By','importedBy')}{head('File','fileName')}{head('Machine','machineNo')}{head('Dates','from')}{head('Lines in file','fileLines')}{head('Lines skipped','skipped')}{head('Punches sent','received')}{head('New','added')}{head('Already held','held')}<th>Delete permanently</th></tr></thead>
  <tbody>{sorted.map(l=><tr key={l.id}><td>{when(l.importedAt)}</td><td>{l.importedBy||'—'}</td><td>{l.fileName}{!l.finished&&<small className="register-sub dat-warn">stopped part-way</small>}</td><td>{l.machineNo} · {l.machineName||'—'}</td>
   <td>{show(l.from)} → {show(l.to)}</td><td>{n(l.fileLines)}</td><td>{n(l.skipped)}</td><td>{n(l.received)}</td><td>{n(l.added)}</td><td>{n(l.received-l.added)}</td><td><button type="button" className="roster-delete" disabled={Boolean(deleting)} onClick={()=>void remove(l)}><Trash2/>{deleting===l.id?'Deleting…':'Delete permanently'}</button></td></tr>)}</tbody></table></div>}</>;
}
