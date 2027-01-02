import {useEffect,useMemo,useRef,useState} from 'react';
import {matchesSmartSearch} from '../server/smart-search.mjs';
import {Download,FileUp,KeyRound,Lock,RefreshCw,Save,Search,Trash2,TriangleAlert,Upload} from 'lucide-react';
import {api,type Lookup} from './api';
import {downloadExcel,excelAccept} from './excelFiles';
import {readManualExcel} from './manualAttendanceSheet';
import './manual-biometric.css';
import './rectification.css';
import RectificationOtp,{type Approval,type ImportedRectification} from './RectificationOtp';
import RectificationUnlock from './RectificationUnlock';
import {readRectificationExcel,RECTIFICATION_COLUMNS} from './rectificationExcel';
import ImportPreview from './smartPrint/ImportPreview';
import SmartPrintToolbar from './smartPrint/SmartPrintToolbar';
import {listKey} from './smartPrint/smartPrintModel';
import {timeTaken} from './timeTaken';
import {SortableHeader,useTableSort} from './sorting/SortableHeader';
import {siteNameChoices} from './offeredSites';
import LoadTimer,{noteLoad,secondsText} from './LoadTimer';

/* Attendance Management › Biometric Attendance › Rectification and Final Report (owner, 29 Nov 2026).
   Rectification: the manual attendance Excel against Other Staff. MP, HD, DO, HM or A (A: 14 Dec 2026) in biometric with P in the
   Excel can be changed to P* (owner, 29 Nov 2026; the Excel has only P and A).
   Final Report: one status per person and day, following biometric with its corrections; fixed once locked.
   Edit is locked: a change needs a Director's OTP, requested by the site's Office HR (RectificationOtp.tsx).
   The rules are in server/dat-rectification.mjs. One component for both tabs, so the site and dates stay chosen. */

type Kind='ok'|'editable'|'corrected'|'none'|'mismatch';
/** The Directors' OTP request that made a P* (server readEdits); none for a correction made before the OTP. */
export type RectCorrection={requestedBy:string;requestedAt:string;directors:string[];approvedBy:string;approvedAt:string};
export type RectDay={date:string;bio:string;tone:string;minutes:number;calc:string[];punches:string[];onePunch?:'In'|'Out';manual:string;kind:Kind;remark:string;editable:boolean;locked:boolean;correctedBy:string;correctedAt?:string;correction?:RectCorrection|null;final:string;exception?:boolean;rosterChange?:boolean};
export type RectPerson={key:string;biometricId:string;code:string;name:string;designation:string;department:string;inExcel:boolean;days:RectDay[]};
type LockLine={day:string;by:string;at:string};
type PunchConflict={employeeId:string;name:string;date:string;biometricIds:string[];machines:string[];wrongSite:boolean;reason?:string};
export type RectData={site:string;from:string;to:string;dates:string[];locks:LockLine[];manualMissing:string[];manual:{fileName:string;uploadedBy:string;uploadedAt:string}|null;people:RectPerson[];validation?:{safeToLock:boolean;conflicts:PunchConflict[]};approval?:Approval};
type FinalDay={date:string;code:string;bio:string;manual:string;minutes:number;remark:string;rosterChange?:boolean;correction?:Partial<RectCorrection>&{by?:string;at?:string}};
type FinalPerson={key:string;code:string;name:string;designation:string;department:string;days:FinalDay[];totals:{present:number;leave:number;unpaidLeave?:number;od:number;vtc?:number;ph:number;wo:number;absent:number;check:number}};
export type FinalData={site:string;from:string;to:string;dates:string[];manualMissing:string[];locks:LockLine[];people:FinalPerson[]};

const MAX_DAYS=31,PAGE=300;
const show=(day:string)=>day.split('-').reverse().join('-');
const india=()=>new Date(Date.now()+330*60_000).toISOString().slice(0,10);
const n=(value:number)=>value.toLocaleString('en-IN');
const when=(at:string)=>{const t=Date.parse(at);return Number.isFinite(t)?new Date(t).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',hour12:true}).toUpperCase():at;};
const WEEKDAY=['Su','Mo','Tu','We','Th','Fr','Sa'];
/** Bio Att as the page shows it: a missing punch is an orange MP (owner, 29 Nov 2026), no punch is "Missing" in red. */
export const bioLabel=(d:Pick<RectDay,'bio'|'kind'|'punches'>)=>d.kind==='corrected'?'P*':d.kind==='none'&&d.bio==='A'?'Missing':d.bio;
/** MP has the colours of Other Staff: pink for a single punch, blue for multiple punches (14 Dec 2026). */
const bioClass=(d:RectDay)=>d.bio==='MP'&&d.kind!=='corrected'?'dat-code '+(d.onePunch?'dat-mp-one':'dat-mp'):'rect-bio rect-'+(d.kind==='corrected'?'fixed':d.bio==='P'&&d.rosterChange?'roster':d.bio==='P'?'p':d.bio==='HD'||d.bio==='HM'?'orange':'red');
const editableBio=(bio:string)=>(d:RectDay)=>d.kind==='editable'&&d.bio===bio;
const FILTERS:[string,string,(d:RectDay)=>boolean][]=[['editable','All editable',d=>d.editable],
 ['MP1','Single punch (MP, editable)',d=>editableBio('MP')(d)&&Boolean(d.onePunch)],['MP','Multiple punches (MP, editable)',d=>editableBio('MP')(d)&&!d.onePunch],['HD','Half day (HD, editable)',editableBio('HD')],['DO','Device outage (DO, editable)',editableBio('DO')],['HM','Hours missing (HM, editable)',editableBio('HM')],['A','Absent (A, editable)',d=>editableBio('A')(d)&&d.punches.length===0],
 ['corrected','Corrected (P*)',d=>d.kind==='corrected']];
/* Two more lists beside Rectification (owner, 15 Dec 2026: "Present in DAT & not in sheet" and "Present in Sheet but Absent
   on DAT"), rules as agreed on docs/Rectification-DAT-vs-Sheet-Preview.html:
   - DAT: biometric P or HD, and the sheet does not say P or HD (A, blank, another mark, or the person is not in the sheet).
     Dates with no sheet uploaded and Biometric Exception days are left out. MP is not "present in DAT". View only.
   - Sheet: the sheet says P or HD, and biometric is A with no punch at all ("Missing"). DO is not absent (the machine was
     down). A line editable in Rectification keeps its Directors' OTP edit to P*.
   manualSays is manualKind of server/dat-rectification.mjs. */
export const manualSays=(mark:string)=>{const m=String(mark??'').toUpperCase().replace(/\s+/g,'');
 return !m||/^[-–—]+$/.test(m)||m==='NA'||m==='N/A'?'blank':['HD','HP','P/2','½P'].includes(m)?'half':m==='P'||m==='PP'?'present':['A','AB','ABS'].includes(m)?'absent':'other';};
type Tab='rectify'|'dat'|'sheet';
type Filter=[string,string,(d:RectDay,p:RectPerson)=>boolean];
const sheetCame=(d:RectDay)=>['present','half'].includes(manualSays(d.manual));
export const presentInDat=(d:RectDay,missing:Set<string>)=>!missing.has(d.date)&&!d.exception&&(d.bio==='P'||d.bio==='HD')&&!sheetCame(d);
export const presentInSheet=(d:RectDay)=>sheetCame(d)&&d.bio==='A'&&d.punches.length===0;
const says=(d:RectDay,p:RectPerson)=>p.inExcel?manualSays(d.manual):'missing';
const DAT_FILTERS:Filter[]=[['all','All',()=>true],['absent','Sheet says A',(d,p)=>says(d,p)==='absent'],['blank','Blank in sheet',(d,p)=>says(d,p)==='blank'],
 ['other','Leave or another mark in sheet',(d,p)=>says(d,p)==='other'],['missing','Not in the sheet at all',(d,p)=>says(d,p)==='missing']];
const SHEET_FILTERS:Filter[]=[['all','All',()=>true],['edit',"Can edit with Directors' OTP",d=>d.kind==='editable'],['corrected','Corrected (P*)',d=>d.kind==='corrected'],['view','View only',d=>!d.editable]];
const TABS:[Tab,string][]=[['rectify','Rectification'],['dat','Present in DAT, not in sheet'],['sheet','Present in sheet, absent on DAT']];
/** The Remark of a line in the two lists: why it is there. */
const listRemark=(tab:Tab,d:RectDay,p:RectPerson)=>{
 const mark=String(d.manual||'').trim().toUpperCase(),worked=d.bio==='HD'?'Half day in DAT':'Present in DAT';
 if(tab==='dat')return !p.inExcel?`${worked}, name not in the manual sheet`:manualSays(d.manual)==='blank'?`${worked}, blank in the sheet`:`${worked}, sheet says ${mark}`;
 if(tab==='sheet')return d.kind==='corrected'?`Corrected to P*${d.remark?`: ${d.remark}`:''}`:!p.biometricId?'In the sheet, no punch in any of these dates':`Absent in DAT, sheet says ${mark}${d.editable?'':', no edit'}`;
 return d.remark;
};
/* Print/Export of the three lists (owner, 15 Dec 2026: "add the same download to the Rectification page", as on the trial
   forms: who approved, the date and time and the time taken). Every line of the list chosen, not only those shown; a P* names
   who asked for it, the Directors the OTP went to, who entered the OTP, when, and the time from the request to the approval. */
export const RECT_EXPORT_COLUMNS=[
 {key:'code',label:'Employee ID'},{key:'name',label:'Name'},{key:'designation',label:'Designation'},{key:'department',label:'Department'},
 {key:'date',label:'Date'},{key:'bio',label:'Bio Att'},{key:'punches',label:'Punches'},{key:'manual',label:'Manual Att'},{key:'remark',label:'Remark'},
 {key:'locked',label:'Locked'},{key:'otp',label:"Directors' OTP"},{key:'requestedBy',label:'Requested by'},{key:'requestedAt',label:'Requested on'},
 {key:'directors',label:'OTP sent to (Directors)'},{key:'approvedBy',label:'OTP entered by'},{key:'approvedAt',label:'Approved on'},{key:'took',label:'Time taken'},
];
const stampText=(at:string)=>{const t=Date.parse(at||'');return Number.isFinite(t)?new Date(t).toLocaleString('en-GB',{timeZone:'Asia/Kolkata',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}).replace(/\//g,'-').replace(',',''):'';};
export function rectificationLines(rows:{p:RectPerson;d:RectDay}[],remark:(d:RectDay,p:RectPerson)=>string,manualText:(d:RectDay,p:RectPerson)=>string){
 return rows.map(({p,d})=>{
  const c=d.correction,approvedAt=c?.approvedAt||(d.kind==='corrected'?d.correctedAt||'':'');
  return {code:p.code,name:p.name,designation:p.designation||'',department:p.department||'',date:show(d.date),bio:bioLabel(d),punches:d.punches.join(', '),
   manual:manualText(d,p),remark:remark(d,p)||'',locked:d.locked?'Locked':'',
   otp:d.kind==='corrected'?'Approved (P*)':d.kind==='editable'?'Can be changed with the OTP':'',
   requestedBy:c?.requestedBy||'',requestedAt:stampText(c?.requestedAt||''),directors:(c?.directors||[]).join(', '),
   approvedBy:c?.approvedBy||(d.kind==='corrected'?d.correctedBy.replace(/\s*\(Directors' OTP\)$/,''):''),approvedAt:stampText(approvedAt),
   took:c?timeTaken(c.requestedAt,c.approvedAt):''};
 });
}
/* Final Report's Print/Export (owner, 15 Dec 2026: "add the same download to the Final Report page"): the grid as shown
   (search too), every person, then each P* with its Directors' OTP request and the time taken, and who locked the days. */
export function finalReportExport(data:FinalData,people:FinalPerson[],totals:[string,keyof FinalPerson['totals']][]){
 const locked=new Set(data.locks.map(l=>l.day)),head=(d:string)=>show(d)+(locked.has(d)?'':' (not locked)');
 const columns=[{key:'code',label:'Employee ID'},{key:'name',label:'Name'},{key:'designation',label:'Designation'},{key:'department',label:'Department'},
  ...data.dates.map(d=>({key:'d'+d,label:head(d)})),...totals.map(([label,k])=>({key:'t'+k,label})),
  {key:'pStar',label:'P* days'},{key:'pStarDetail',label:'P* approvals (who asked, Directors, OTP entered by, date and time, time taken)'},
  {key:'lockedBy',label:'Locked by'},{key:'lockedOn',label:'Locked on'}];
 const lockedBy=[...new Set(data.locks.map(l=>l.by).filter(Boolean))].join(', ');
 const lockedOn=[...new Set(data.locks.map(l=>stampText(l.at)).filter(Boolean))].join(', ')+(data.locks.length&&locked.size<data.dates.length?` (${data.dates.length-locked.size} day${data.dates.length-locked.size===1?'':'s'} not locked)`:'');
 const approval=(d:FinalDay)=>{const c=d.correction||{},who=c.approvedBy||(c.by||'').replace(/\s*\(Directors' OTP\)$/,'');
  return [show(d.date)+(d.remark?' '+d.remark:''),c.requestedBy&&`asked by ${c.requestedBy}${c.requestedAt?' on '+stampText(c.requestedAt):''}`,c.directors?.length&&'OTP sent to '+c.directors.join(', '),
   who&&`OTP entered by ${who}${c.approvedAt||c.at?' on '+stampText(c.approvedAt||c.at||''):''}`,c.requestedAt&&c.approvedAt&&'took '+timeTaken(c.requestedAt,c.approvedAt)].filter(Boolean).join(' · ');};
 const rows=people.map(p=>{const stars=p.days.filter(d=>finalReportCode(d.code)==='P*');
  return {code:p.code,name:p.name,designation:p.designation||'',department:p.department||'',...Object.fromEntries(p.days.map(d=>['d'+d.date,finalReportCode(d.code)])),
   ...Object.fromEntries(totals.map(([,k])=>['t'+k,String(p.totals[k]??0)])),pStar:stars.length?String(stars.length):'',pStarDetail:stars.map(approval).join('; '),
   lockedBy:data.locks.length?lockedBy:'',lockedOn:data.locks.length?lockedOn:''};});
 return {columns,rows};
}
export const finalReportCode=(code:string)=>['MP','DO','HM'].includes(code)?'A':code;
const finalClass=(code:string)=>'rect-final rect-'+({P:'plain','P*':'fixed',HD:'orange',A:'red',PL:'fixed',L:'red',CO:'orange',C:'plain',HC:'orange',OD:'fixed',PH:'p',WO:'plain'} as Record<string,string>)[finalReportCode(code)];
const FINAL_KEY:[string,string][]=[['P','Present'],['P*','Present after rectification'],['HD','Half day'],['A','Absent'],['PL','Paid leave (approved)'],['L','Leave not approved / unpaid type (not paid)'],['CO','Comp off'],['C','C-off taken (paid as present)'],['HC','Half day C-off'],['OD','OD form'],['VTC','VTC training (not paid)'],['PH','Public holiday'],['WO','Weekly off']];

export default function Rectification({grant,view}:{grant:string;view:'rectify'|'final'}){
 const today=india();
 const [sites,setSites]=useState<string[]|null>(null),[site,setSite]=useState(''),[from,setFrom]=useState(today.slice(0,8)+'01'),[to,setTo]=useState(today),[error,setError]=useState('');
 useEffect(()=>{let live=true;api<Lookup[]>(grant,'lookups').then(rows=>{if(live)setSites([...new Set((Array.isArray(rows)?rows:[]).filter(r=>r.kind==='sites').map(r=>r.name).filter(Boolean))].sort());})
  .catch(e=>{if(live){setSites([]);setError((e as Error).message);}});return()=>{live=false;};},[grant]);
 const count=from&&to&&to>=from?Math.round((Date.parse(to)-Date.parse(from))/86_400_000)+1:0;
 const rangeError=!from||!to?'Choose both dates.':to<from?'The end date must be on or after the start date.':count>MAX_DAYS?`Choose up to ${MAX_DAYS} days.`:'';
 const ready=Boolean(site)&&!rangeError,key=[site,from,to].join('|');
 const filters=<><label>Site<select value={site} onChange={e=>setSite(e.target.value)} aria-invalid={!site}><option value="">{sites===null?'Loading sites…':'Select site'}</option>{siteNameChoices(sites||[],site).map(s=><option key={s.value} value={s.value}>{s.label}</option>)}</select></label>
  <label>From date<input type="date" value={from} max={to||today} onChange={e=>setFrom(e.target.value)}/></label>
  <label>To date<input type="date" value={to} min={from} max={today} onChange={e=>setTo(e.target.value)}/></label></>;
 const notes=<>{error&&<p className="error" role="alert">Sites could not be loaded: {error}</p>}{rangeError&&<p className="error" role="alert">{rangeError}</p>}{!site&&<p className="roster-hint">Select a site first.</p>}</>;
 return <section className="data-card manual-biometric rectification" aria-label={view==='final'?'Final Report':'Rectification'}>
  {view==='final'?<FinalReport key={key} grant={grant} site={site} from={from} to={to} ready={ready} filters={filters} notes={notes}/>
   :<Rectify key={key} grant={grant} site={site} from={from} to={to} ready={ready} filters={filters} notes={notes}/>}
 </section>;
}
const IMPORT_COLUMNS=[['code','Employee ID'],['name','Name'],['designation','Designation'],['date','Date'],['bio','Bio Att'],['manual','Manual Att'],['reason','Rectification Reason'],['row','Excel row']].map(([key,label])=>({key,label}));
const errorText=(e:{row:number;id:string;error:string})=>`Row ${e.row}: ${e.id||'missing Employee ID'} — ${e.error}.`;
type Props={grant:string;site:string;from:string;to:string;ready:boolean;filters:React.ReactNode;notes:React.ReactNode};

/* The loading timer, as on Final Attendance Roster (owner, 2 Jan 2027). One ask waits 90 seconds and api() asks up to three
   times for a read, so 270 seconds is the longest the page really waits. */
const ASK_MS=90_000,LOAD_LIMIT=270;
const usualSpan=(from:string,to:string)=>Date.parse(to)-Date.parse(from)<7*86_400_000?'week':'month';
const LOAD_READS=['Machine punches','Manual attendance (Excel)','Approved leave, OD and holidays','Corrections and locked days'];

function Rectify({grant,site,from,to,ready,filters,notes}:Props){
 const [data,setData]=useState<RectData|null>(null),[busy,setBusy]=useState(''),[problem,setProblem]=useState(''),[message,setMessage]=useState('');
 const [tab,setTab]=useState<Tab>('rectify'),[filter,setFilter]=useState('editable'),[search,setSearch]=useState(''),[shown,setShown]=useState(PAGE);
 const [timer,setTimer]=useState<{startedAt:number;failed?:number}|null>(null),[took,setTook]=useState('');
 const [confirm,setConfirm]=useState(false),[saveAllSignal,setSaveAllSignal]=useState(0);
 const [imported,setImported]=useState<{id:number;rows:ImportedRectification[]}|undefined>(),[importErrors,setImportErrors]=useState<string[]>([]);
 /* Import with filter (owner, 1 Dec 2026: "add import with filter to Rectification too"): the valid lines of the Excel open in
    ImportPreview first; only the lines shown and ticked go to the Directors' OTP panel, which still selects nothing without the OTP. */
 const [importing,setImporting]=useState<{file:string;valid:ImportedRectification[];shown:Record<string,string>[];errors:{row:number;id:string;error:string}[]}>();
 const input=useRef<HTMLInputElement>(null),rectificationInput=useRef<HTMLInputElement>(null),live=useRef(true);
 useEffect(()=>{live.current=true;return()=>{live.current=false;};},[]);
 const usualKey=`rectification:${site}:${usualSpan(from,to)}`;
 async function load(){
  // A month takes longer than a few days, so the usual time is remembered apart for each.
  const startedAt=Date.now(),seconds=()=>(Date.now()-startedAt)/1000;
  setBusy(b=>b||'load');setTimer({startedAt});setTook('');
  try{const read=await api<RectData>(grant,'attendance/dat/rectification?'+new URLSearchParams({site,from,to}),'GET',undefined,ASK_MS);if(live.current){const s=seconds();noteLoad(usualKey,s);setTimer(null);setTook(`Loaded in ${secondsText(s)}`);setData(read);}}
  catch(e){if(live.current){setProblem((e as Error).message);setData(null);setTimer({startedAt,failed:seconds()});}}
  finally{if(live.current)setBusy('');}
 }
 useEffect(()=>{if(ready)void load();},[]); // eslint-disable-line react-hooks/exhaustive-deps
 async function upload(list:FileList|null){
  const file=list?.[0];if(!file)return;
  setBusy('upload');setProblem('');setMessage('');setConfirm(false);
  try{
   const sheet=await readManualExcel(file,from,to);
   const saved=await api<{employees:number;days:number;duplicates:string[]}>(grant,'attendance/dat/rectification/manual','POST',{site,from,to,fileName:file.name,people:sheet.people},90_000);
   setMessage(`${file.name}: ${n(saved.employees)} employees read for ${sheet.dates.length} day${sheet.dates.length===1?'':'s'}.`+(saved.duplicates.length?` Same Employee ID twice, first line kept: ${saved.duplicates.slice(0,10).join(', ')}${saved.duplicates.length>10?' …':''}.`:''));
   await load();
  }catch(e){setProblem((e as Error).message);setBusy('');}
  finally{if(input.current)input.current.value='';}
 }
 async function removeManual(){
  if(!data?.manual)return;
  const typed=window.prompt(`Delete ${data.manual.fileName} and its manual attendance data for ${site} from ${show(from)} to ${show(to)}? Biometric punches and approved rectifications are kept. Type DELETE MANUAL to continue.`);
  if(typed!=='DELETE MANUAL')return;
  setBusy('delete-manual');setProblem('');setMessage('');setConfirm(false);
  try{const removed=await api<{deleted:number;employees:number;days:number}>(grant,'attendance/dat/rectification/manual/delete','POST',{site,from,to},90_000);
   setMessage(`Manual attendance deleted: ${n(removed.employees)} employees across ${n(removed.days)} day${removed.days===1?'':'s'}. Biometric attendance was kept.`);await load();}
  catch(e){setProblem((e as Error).message);setBusy('');}
 }
 async function lock(){
  setBusy('lock');setProblem('');setMessage('');
  try{const done=await api<{locked:string[];employees:number}>(grant,'attendance/dat/rectification/lock','POST',{site,from,to},90_000);
   setConfirm(false);setMessage(`Attendance locked: ${done.locked.length} day${done.locked.length===1?'':'s'}, ${n(done.employees)} employees. See Final Report.`);await load();}
  catch(e){setProblem((e as Error).message);setBusy('');}
 }
 const all=useMemo(()=>(data?.people||[]).flatMap(p=>p.days.map(d=>({p,d}))),[data]);
 /* The tab picks the lines, the Show filter narrows them (owner, 15 Dec 2026). */
 const lists=useMemo(()=>{const missing=new Set(data?.manualMissing||[]);
  const within=(list:Filter[],inTab:(d:RectDay)=>boolean):Filter[]=>list.map(([id,label,t])=>[id,label,(d,p)=>inTab(d)&&t(d,p)]);
  return {rectify:FILTERS as Filter[],dat:within(DAT_FILTERS,d=>presentInDat(d,missing)),sheet:within(SHEET_FILTERS,presentInSheet)} as Record<Tab,Filter[]>;},[data]);
 const list=lists[tab];
 const counts=useMemo(()=>Object.fromEntries(list.map(([id,,test])=>[id,all.filter(r=>test(r.d,r.p)).length])),[all,list]);
 const tabCounts=useMemo(()=>Object.fromEntries(TABS.map(([id])=>[id,all.filter(r=>lists[id][0][2](r.d,r.p)).length])) as Record<Tab,number>,[all,lists]);
 const chosen=list.find(f=>f[0]===filter)||list[0];
 const needle=search.trim().toLowerCase(),test=chosen[2];
 const rows=useMemo(()=>all.filter(({p,d})=>test(d,p)&&matchesSmartSearch(needle,p.code,p.name,p.designation)),[all,test,needle]);
 const remarkOf=(d:RectDay,p:RectPerson)=>listRemark(tab,d,p);
 function pickTab(next:Tab){setTab(next);setFilter(lists[next][0][0]);setShown(PAGE);}
 /* One-click heading sorting (owner, 30 Nov 2026, sorting audit): display only. The Excel export, Save All and the
    Directors' OTP panel work on the lines themselves, never on the order shown. */
 const {sorted,sort,onSort}=useTableSort(rows,({p,d},key)=>key==='code'?p.code:key==='name'?p.name:key==='designation'?p.designation:key==='date'?d.date:key==='bio'?bioLabel(d):key==='manual'?d.manual:remarkOf(d,p));
 const head=(label:string,key:string,className?:string)=><SortableHeader className={className} label={label} sortKey={key} sort={sort} onSort={onSort}/>;
 const lockedAll=Boolean(data&&data.locks.length===data.dates.length),anyLocked=Boolean(data?.locks.length);
 const openMissing=all.filter(r=>r.d.kind==='editable'&&!r.d.locked).length;
 async function exportExcel(){
  setBusy('export');setProblem('');
  const prefix={rectify:'rectification',dat:'present-in-dat-not-in-sheet',sheet:'present-in-sheet-absent-on-dat'}[tab];
  try{await downloadExcel(`${prefix}-${site.replace(/[^A-Za-z0-9]+/g,'-').toLowerCase()}-${from}-to-${to}.xlsx`,
   RECTIFICATION_COLUMNS,rows.map(({p,d})=>({
    'Employee ID':p.code,Name:p.name,Designation:p.designation||'—',Date:show(d.date),'Bio Att':bioLabel(d),Rectified:'','Rectification Reason':'','Manual Att':d.manual||(tab==='dat'&&!p.inExcel?'Not in sheet':'—'),Remark:remarkOf(d,p)||'—'})));}
  catch(e){setProblem((e as Error).message);}finally{setBusy('');}
 }
 async function importRectifications(list:FileList|null){const file=list?.[0];if(!file||!data)return;setBusy('import');setProblem('');setMessage('');setImportErrors([]);
  try{const lines=await readRectificationExcel(file),editable=new Map(all.filter(r=>r.d.kind==='editable').map(r=>[`${r.p.code.toUpperCase()}|${r.d.date}`,r]));
   const valid:ImportedRectification[]=[],shownRows:Record<string,string>[]=[],errors:{row:number;id:string;error:string}[]=[],seen=new Set<string>();
   for(const line of lines){const k=`${line.employeeId.toUpperCase()}|${line.date}`,found=editable.get(k);
    let error='';if(!line.date)error='invalid Date';else if(seen.has(k))error='duplicate employee and date';else if(!found)error='case is no longer editable';else if(line.bio!==found.d.bio)error=`Bio Att changed (current ${found.d.bio})`;else if(line.rectified!=='P')error='Rectified must be P';else if(line.reason.trim().length<3)error='Rectification Reason must have at least 3 characters';
    if(error)errors.push({row:line.row,id:line.employeeId,error});else{const current=found!;seen.add(k);valid.push({code:current.p.code,date:current.d.date,bio:current.d.bio,reason:line.reason.trim()});
     shownRows.push({code:current.p.code,name:current.p.name,designation:current.p.designation||'',date:show(current.d.date),bio:bioLabel(current.d),manual:current.d.manual||'',reason:line.reason.trim(),row:String(line.row)});}}
   if(valid.length)setImporting({file:file.name,valid,shown:shownRows,errors});else{setImportErrors(errors.map(errorText));setMessage(`${file.name}: no valid case to select; ${n(errors.length)} invalid row${errors.length===1?'':'s'} not selected.`);}
  }catch(e){setProblem((e as Error).message);}finally{setBusy('');if(rectificationInput.current)rectificationInput.current.value='';}}
 function chooseImported(indexes:number[]){
  if(!importing)return;const {file,valid,errors}=importing,left=valid.length-indexes.length;
  setImportErrors(errors.map(errorText));setImported({id:Date.now(),rows:indexes.map(i=>valid[i])});setImporting(undefined);
  setMessage(`${file}: ${n(indexes.length)} valid case${indexes.length===1?'':'s'} selected for Directors' OTP${errors.length?`; ${n(errors.length)} invalid row${errors.length===1?'':'s'} not selected`:''}${left?`; ${n(left)} left out by the filters`:''}.`);
 }
 return <>
  {importing&&<ImportPreview title={`Rectification · ${site}`} fileName={importing.file} columns={IMPORT_COLUMNS} rows={importing.shown}
   problems={importing.errors.map(e=>({where:`Row ${e.row}`,name:e.id||'missing Employee ID',message:e.error}))}
   notes={["The lines chosen are selected in the Directors' OTP panel below. Nothing changes until a Director's OTP is entered."]}
   onImport={async indexes=>chooseImported(indexes)} onClose={()=>setImporting(undefined)}/>}
  <div className="attendance-filters rect-filters">{filters}
   <div className="rect-field"><span>Manual attendance (Excel)</span><button type="button" className="rect-upload" disabled={!ready||Boolean(busy)||anyLocked} title={anyLocked?'These dates have locked attendance':undefined} onClick={()=>input.current?.click()}>
    {busy==='upload'?<RefreshCw className="spin"/>:<Upload/>}{busy==='upload'?'Uploading…':'Upload Excel file'}</button></div>
   <input ref={input} type="file" hidden accept={excelAccept} aria-label="Manual attendance Excel file" onChange={e=>void upload(e.target.files)}/>
  </div>
  {notes}
  {problem&&<p className="error" role="alert">{problem}</p>}
  {message&&<p className="attendance-success" role="status">{message}</p>}
  {ready&&timer&&<LoadTimer key={timer.startedAt} title={timer.failed!==undefined?`Waited ${secondsText(timer.failed)}. The rectification of ${site} did not open.`:`Reading the rectification of ${site}${data?' again':''} · ${show(from)} → ${show(to)}`}
   startedAt={timer.startedAt} limit={LOAD_LIMIT} usualKey={usualKey} reading={LOAD_READS}
   failed={timer.failed===undefined?undefined:{seconds:timer.failed,message:'Press Try again to read it once more.',onRetry:()=>{setProblem('');void load();}}}/>}
  {took&&!timer&&<p className="rect-took" title="From the moment the page asked to the moment the attendance arrived.">{took}</p>}
  {data&&!data.manual&&<p className="roster-hint">Upload the manual attendance Excel of {site} for {show(from)} → {show(to)}. It is compared with Other Staff and the mismatches are shown here.</p>}
  {data?.manual&&<>
   <div className="rect-manual-file"><p className="roster-saved">Manual attendance: <b>{data.manual.fileName}</b> · uploaded by {data.manual.uploadedBy} · {when(data.manual.uploadedAt)} · {n(data.people.length)} employees (drivers and operators not included)</p>
    <button type="button" className="rect-delete-manual" disabled={Boolean(busy)||anyLocked} title={anyLocked?'Unlock the selected attendance dates before deleting this file':undefined} onClick={()=>void removeManual()}>
     {busy==='delete-manual'?<RefreshCw className="spin"/>:<Trash2/>}{busy==='delete-manual'?'Deleting…':'Delete uploaded file'}</button></div>
   {data.manualMissing.length>0&&<p className="roster-warn" role="alert"><TriangleAlert/>No manual attendance for {data.manualMissing.slice(0,8).map(show).join(', ')}{data.manualMissing.length>8?` and ${data.manualMissing.length-8} more days`:''}. Upload an Excel with these dates, or choose fewer dates, before locking.</p>}
   <div className="rect-tabs" role="tablist" aria-label="Lists">{TABS.map(([id,label])=><button key={id} type="button" role="tab" aria-selected={tab===id} className={'rect-tab-'+id} onClick={()=>pickTab(id)}>{label}{' '}<b>{n(tabCounts[id])}</b></button>)}</div>
   {tab==='dat'&&<p className="rect-tab-note rect-tab-note-dat"><b>Biometric shows P or HD, but the manual sheet does not show the person present</b>: the sheet says A, the date is blank, it has leave or another mark, or the person is not in the sheet. View only: biometric already counts the day.{data.manualMissing.length>0&&' Dates with no manual sheet uploaded are left out.'}</p>}
   {tab==='sheet'&&<p className="rect-tab-note rect-tab-note-sheet"><b>The manual sheet says P or HD, but biometric has no punch that day</b>. A line marked Directors' OTP can be changed to P*, as in Rectification. A person with no punch in any of these dates cannot be changed. Device outage (DO) days are not listed.</p>}
   <div className="attendance-filters">
    <label>Show<select aria-label="Show" value={chosen[0]} onChange={e=>{setFilter(e.target.value);setShown(PAGE);}}>{list.map(([id,label])=><option key={id} value={id}>{label} ({n(counts[id])})</option>)}</select></label>
    <label className="dat-search"><Search/><input type="search" data-smart-search aria-label="Search employee" placeholder="Employee ID, name, designation…" value={search} onChange={e=>{setSearch(e.target.value);setShown(PAGE);}}/></label>
    <button type="button" disabled={!rows.length||Boolean(busy)} onClick={()=>void exportExcel()}><Download/>{busy==='export'?'Preparing…':'Export Excel'}</button>
    {tab!=='dat'&&<button type="button" disabled={Boolean(busy)||!data.approval?.canRequest} onClick={()=>rectificationInput.current?.click()}><FileUp/>{busy==='import'?'Reading…':'Import Rectification Excel'}</button>}
    <input ref={rectificationInput} type="file" hidden accept={excelAccept} aria-label="Rectification Excel file" onChange={e=>void importRectifications(e.target.files)}/>
   </div>
   {importErrors.length>0&&<div className="roster-warn rect-import-preview" role="alert"><b>{n(importErrors.length)} imported row{importErrors.length===1?'':'s'} need correction:</b><ul>{importErrors.slice(0,10).map(e=><li key={e}>{e}</li>)}</ul>{importErrors.length>10&&<p>And {n(importErrors.length-10)} more. Correct the Excel and import it again.</p>}</div>}
   <RectificationOtp key={data.approval?.pending?.id||'none'} grant={grant} site={site} data={data} saveAllSignal={saveAllSignal} imported={imported}
    view={{key:tab+'|'+chosen[0]+'|'+needle,label:(tab==='rectify'?'':TABS.find(t=>t[0]===tab)![1]+' › ')+chosen[1],corrected:chosen[0]==='corrected',test:(p,d)=>test(d,p)&&matchesSmartSearch(needle,p.code,p.name,p.designation)}} onApplied={async text=>{setMessage(text);setImported(undefined);setImportErrors([]);await load();}}/>
   <SmartPrintToolbar title={TABS.find(t=>t[0]===tab)![1]} subtitle={`${site} · ${show(from)} to ${show(to)} · ${chosen[1]}`} list={listKey('Rectification '+tab,RECT_EXPORT_COLUMNS)} columns={RECT_EXPORT_COLUMNS}
    count={{shown:Math.min(shown,rows.length),total:rows.length}} note="Every line of this list is printed, also those below Show more."
    read={()=>({columns:RECT_EXPORT_COLUMNS,rows:rectificationLines(rows,remarkOf,(d,p)=>d.manual||(tab==='dat'&&!p.inExcel?'Not in sheet':''))})}/>
   <div className="attendance-table freeze-head"><table className="rect-table" aria-label="Bio vs manual attendance" data-smart-print="manual">
    <thead><tr>{head('Employee ID','code')}{head('Name','name')}{head('Designation','designation')}{head('Date','date')}{head('Bio Att','bio','rect-centre')}{head('Manual Att','manual','rect-centre')}{head('Remark','remark')}</tr></thead>
    <tbody>{rows.length?sorted.slice(0,shown).map(({p,d})=><tr key={p.key+'|'+d.date} className={'rect-row-'+d.kind}>
     <td>{p.code}</td><td>{p.name}</td><td>{p.designation||'—'}</td><td>{show(d.date)}</td>
     <td className="rect-centre"><b className={bioClass(d)} title={d.calc.join('\n')}>{bioLabel(d)}</b>{d.punches.length>0&&(d.bio!=='P'||tab==='dat')&&<small className="register-sub">{d.punches.join(', ')}</small>}</td>
     <td className="rect-centre">{d.manual||(tab==='dat'&&!p.inExcel?<span className="rect-grey">Not in sheet</span>:'—')}</td>
     <td>{remarkOf(d,p)?<span className={d.kind==='none'?'rect-red':undefined} title={tab==='rectify'?undefined:d.remark||undefined}>{remarkOf(d,p)}</span>:'–'}{d.locked&&<span className="rect-locked"><Lock/>Locked</span>}
      {d.editable&&<span className="rect-locked" title="Edit is locked: change it with the Directors' OTP"><KeyRound/>Directors' OTP</span>}</td></tr>)
     :<tr><td colSpan={7} className="attendance-empty">{all.length?'Nothing to show for this choice.':`No Other Staff attendance for ${site} in these dates.`}</td></tr>}</tbody>
   </table></div>
   {rows.length>shown&&<p className="help-text">{n(shown)} of {n(rows.length)} lines shown. <button type="button" className="link-button" onClick={()=>setShown(shown+PAGE)}>Show more</button></p>}
   <div className="rect-cards">
    <div className="rect-card rect-card-p"><h4>Present in both</h4><p>Bio IN and OUT plus manual P: marked P.</p></div>
    <div className="rect-card rect-card-orange"><h4>MP, HD, DO, HM or A in bio</h4><p>Single punch, multiple punches, half day, device outage, working hours missing or absent, with manual P: changed to P* only with a Director's OTP. With manual A: no edit.</p></div>
   </div>
   <div className="rect-foot"><p><b>Attendance roster:</b> final attendance follows Bio Att, including corrections, once locked.</p>
    {lockedAll?<span className="rect-locked"><Lock/>Locked by {data.locks[0].by} · {when(data.locks[0].at)}</span>
     :<span className="rect-actions"><button type="button" className="rect-save-all" disabled={Boolean(busy)||!openMissing||!data.approval?.canRequest} title="Select every editable case below for one Directors' OTP" onClick={()=>setSaveAllSignal(n=>n+1)}><Save/>Save All</button>
      <button type="button" className="rect-lock" disabled={Boolean(busy)||data.manualMissing.length>0||!data.people.length||data.validation?.safeToLock===false} onClick={()=>setConfirm(true)}><Lock/>Lock attendance</button></span>}</div>
   {data.validation?.conflicts.length?<LockConflicts site={site} from={from} to={to} conflicts={data.validation.conflicts}/>:null}
   {confirm&&!lockedAll&&<div className="roster-warn rect-confirm" role="alertdialog" aria-label="Lock attendance"><p><TriangleAlert/><b>Lock {site}, {show(from)} → {show(to)}?</b> After locking, these days cannot be uploaded again, and a change needs a Director's OTP.{openMissing>0&&` ${n(openMissing)} editable day${openMissing===1?' is':'s are'} not corrected and will stay as in bio (MP, HD, DO, HM or A).`}</p>
    <button type="button" className="rect-lock" disabled={Boolean(busy)} onClick={()=>void lock()}>{busy==='lock'?'Locking…':'Yes, lock attendance'}</button><button type="button" disabled={Boolean(busy)} onClick={()=>setConfirm(false)}>Cancel</button></div>}
   <RectificationUnlock key={'unlock-'+(data.approval?.unlockPending?.id||'none')+'-'+data.locks.length} grant={grant} site={site} from={from} to={to} data={data} onUnlocked={async text=>{setMessage(text);await load();}}/>
  </>}
 </>;
}

/** Every line that stops the lock (owner, 7 Dec 2026: "list banao"), with the machine and why, and an Excel of it. */
function LockConflicts({site,from,to,conflicts}:{site:string;from:string;to:string;conflicts:PunchConflict[]}){
 const reasonOf=(c:PunchConflict)=>c.reason||(c.wrongSite?'Punched on a machine of another site or with no site':"Punched on this site's machine but calculated A: check Manual Biometric › Unknown IDs");
 const {sorted,sort,onSort}=useTableSort(conflicts,(c,key)=>key==='code'?c.employeeId:key==='name'?c.name:key==='date'?c.date:key==='id'?c.biometricIds.join(', '):key==='machine'?c.machines.join(', '):reasonOf(c));
 const head=(label:string,key:string)=><SortableHeader label={label} sortKey={key} sort={sort} onSort={onSort}/>;
 const [problem,setProblem]=useState('');
 async function download(){setProblem('');
  try{await downloadExcel(`lock-stopped-${site.replace(/[^A-Za-z0-9]+/g,'-').toLowerCase()}-${from}-to-${to}.xlsx`,['Sr No','Employee ID','Name','Date','Machine user ID','Machine','Reason'],
   sorted.map((c,i)=>({'Sr No':i+1,'Employee ID':c.employeeId,Name:c.name,Date:show(c.date),'Machine user ID':c.biometricIds.join(', '),Machine:c.machines.join(', '),Reason:reasonOf(c)})),{title:'Lines that stop the lock',lines:[`${site} · ${show(from)} to ${show(to)}`]});}
  catch(e){setProblem((e as Error).message);}
 }
 return <div className="rect-conflicts">
  <p className="roster-warn" role="alert"><TriangleAlert/><b>Lock stopped:</b> {n(conflicts.length)} employee-date record{conflicts.length===1?' has':'s have'} raw DAT punches but {conflicts.length===1?'is':'are'} calculated Absent. Correct each line below (Employee Master, Manual Biometric › Unknown IDs or the machine's site), then show attendance again.</p>
  <div className="rect-conflicts-bar"><b>Lines that stop the lock</b><button type="button" onClick={()=>void download()}><Download/>Download Excel</button></div>
  {problem&&<p className="form-error" role="alert">{problem}</p>}
  <div className="attendance-table freeze-head rect-conflicts-table"><table className="rect-table" aria-label="Lines that stop the lock">
   <thead><tr><th>Sr No</th>{head('Employee ID','code')}{head('Name','name')}{head('Date','date')}{head('Machine user ID','id')}{head('Machine','machine')}{head('Reason','reason')}</tr></thead>
   <tbody>{sorted.map((c,i)=><tr key={c.employeeId+'|'+c.date}><td>{i+1}</td><td>{c.employeeId}</td><td>{c.name||'—'}</td><td>{show(c.date)}</td><td>{c.biometricIds.join(', ')||'—'}</td><td>{c.machines.join(', ')||'—'}</td><td>{reasonOf(c)}</td></tr>)}</tbody>
  </table></div>
 </div>;
}

function FinalReport({grant,site,from,to,ready,filters,notes}:Props){
 const [data,setData]=useState<FinalData|null>(null),[problem,setProblem]=useState(''),[search,setSearch]=useState('');
 const [reload,setReload]=useState(0),[refreshing,setRefreshing]=useState(false),[refreshed,setRefreshed]=useState('');
 const [timer,setTimer]=useState<{startedAt:number;failed?:number}|null>(null),[took,setTook]=useState('');
 const usualKey=`final-report:${site}:${usualSpan(from,to)}`;
 useEffect(()=>{if(!ready)return;let live=true;
  const startedAt=Date.now(),seconds=()=>(Date.now()-startedAt)/1000;setTimer({startedAt});setTook('');
  api<FinalData>(grant,'attendance/dat/final?'+new URLSearchParams({site,from,to}),'GET',undefined,ASK_MS).then(r=>{if(live){const s=seconds();noteLoad(usualKey,s);setTimer(null);setTook(`Loaded in ${secondsText(s)}`);setData(r);}})
   .catch(e=>{if(live){setProblem((e as Error).message);setTimer({startedAt,failed:seconds()});}});
  return()=>{live=false;};},[reload]); // eslint-disable-line react-hooks/exhaustive-deps
 // Refresh locked days: a locked A takes the approved leave / OD / holiday / weekly off the HR calendar now gives,
 // and an OUT-only biometric day becomes P under the all-site single-punch rule. From 1 Nov 2026 a locked A, MP or HD
 // whose biometric day is P by the first In → last Out hard rule (owner, 5 Dec 2026) becomes P.
 async function refreshLocked(){
  if(!window.confirm(`Refresh locked days of ${site} (${show(from)} → ${show(to)})?\n\nFrom 1 Nov 2026 a locked A, MP or HD becomes P when the biometric day is P by the hard rule: first In → last Out of the day, whatever the hours. Otherwise a locked A changes only for approved leave / OD / VTC / C-off / public holiday / weekly off, or, up to 30 Nov 2026, when the biometric day has OUT punch(es) but no IN punch. OUT-only then becomes P, unless the manual sheet says A: then manual A wins, and an OUT-only P refreshed earlier goes back to A. Working hours missing (HM) up to 30 Nov 2026 becomes P, unless the manual sheet says A. A locked PH inside approved paid leave becomes PL (hard rule: a public holiday inside PL is PL). An IN-only punch, P* correction and every other locked status stay.`))return;
  setRefreshing(true);setRefreshed('');setProblem('');
  try{
   const r=await api<{updated:number;employees:{code:string;name:string;days:{date:string;to:string}[]}[]}>(grant,'attendance/dat/final/refresh','POST',{site,from,to},120_000);
   setRefreshed(r.updated?`${n(r.updated)} locked day${r.updated===1?'':'s'} updated: `+r.employees.map(e=>`${e.code} ${e.name} (${[...new Set(e.days.map(d=>d.to))].join('/')} × ${e.days.length})`).join(', ')+'.'
    :'Nothing to update: every locked day already matches the HR calendar, the OUT-only punch rule and the first In → last Out rule.');
   setReload(x=>x+1);
  }catch(e){setProblem((e as Error).message);}finally{setRefreshing(false);}
 }
 const needle=search.trim().toLowerCase();
 const people=(data?.people||[]).filter(p=>matchesSmartSearch(needle,p.code,p.name,p.designation,p.department));
 const locked=new Set(data?.locks.map(l=>l.day)),open=data?data.dates.length-locked.size:0;
 const TOTALS:[string,keyof FinalPerson['totals']][]=[['Present','present'],['PL (paid)','leave'],['L (not paid)','unpaidLeave'],['OD','od'],['VTC','vtc'],['PH','ph'],['WO','wo'],['Absent','absent']];
 // The Employee and total columns sort (owner, 30 Nov 2026, sorting audit); the date columns stay plain and the Excel keeps its order.
 const {sorted,sort,onSort}=useTableSort(people,(p,key)=>key==='name'?p.name:p.totals[key as keyof FinalPerson['totals']]);
 async function exportExcel(){
  if(!data)return;
  const head=(d:string)=>show(d)+(locked.has(d)?'':' (not locked)');
  await downloadExcel(`final-report-${site.replace(/[^A-Za-z0-9]+/g,'-').toLowerCase()}-${from}-to-${to}.xlsx`,['Sr. No.','Employee ID','Name','Designation','Department',...data.dates.map(head),...TOTALS.map(t=>t[0])],
   data.people.map((p,i)=>({'Sr. No.':i+1,'Employee ID':p.code,Name:p.name,Designation:p.designation,Department:p.department,...Object.fromEntries(p.days.map(d=>[head(d.date),finalReportCode(d.code)])),...Object.fromEntries(TOTALS.map(([label,k])=>[label,p.totals[k]]))})),{title:'Final Report',lines:[`${site} · ${show(from)} to ${show(to)}`]});
 }
 return <>
  <div className="attendance-filters">{filters}
   {data&&<label className="dat-search"><Search/><input type="search" data-smart-search aria-label="Search employee" placeholder="Employee ID, name, designation…" value={search} onChange={e=>setSearch(e.target.value)}/></label>}
   {data&&<button type="button" disabled={!data.people.length} onClick={()=>void exportExcel()}><Download/>Download Excel</button>}
   {data&&data.locks.length>0&&<button type="button" disabled={refreshing} onClick={()=>void refreshLocked()} title="Bring approved leave, OD, holidays, OUT-only punches and first In → last Out days (from 1 Nov 2026) into locked days"><RefreshCw/>{refreshing?'Refreshing…':'Refresh leave / OD / punches on locked days'}</button>}</div>
  {notes}
  {refreshed&&<p className="attendance-success" role="status">{refreshed}</p>}
  {problem&&<p className="error" role="alert">{problem}</p>}
  {ready&&timer&&<LoadTimer key={timer.startedAt} title={timer.failed!==undefined?`Waited ${secondsText(timer.failed)}. The final report of ${site} did not open.`:`Reading the final report of ${site}${data?' again':''} · ${show(from)} → ${show(to)}`}
   startedAt={timer.startedAt} limit={LOAD_LIMIT} usualKey={usualKey} reading={LOAD_READS}
   failed={timer.failed===undefined?undefined:{seconds:timer.failed,message:'Press Try again to read it once more.',onRetry:()=>{setProblem('');setReload(x=>x+1);}}}/>}
  {took&&!timer&&<p className="rect-took" title="From the moment the page asked to the moment the report arrived.">{took}</p>}
  {data&&<>
   {data.manualMissing?.length>0&&<p className="roster-warn" role="status"><TriangleAlert/>{n(data.manualMissing.length)} selected day{data.manualMissing.length===1?' is':'s are'} not in the uploaded manual attendance and {data.manualMissing.length===1?'is':'are'} excluded from this Final Report and its totals: {data.manualMissing.slice(0,8).map(show).join(', ')}{data.manualMissing.length>8?` and ${n(data.manualMissing.length-8)} more`:''}.</p>}
   {data.dates.length===0?<p className="roster-warn" role="status"><TriangleAlert/>No selected date is covered by the uploaded manual attendance yet.</p>
    :open===0?<p className="attendance-success" role="status">Locked covered dates: {show(data.dates[0])} → {show(data.dates[data.dates.length-1])}, by {data.locks[0].by} · {when(data.locks[0].at)}</p>
    :<p className="roster-warn" role="status"><TriangleAlert/>{locked.size?`${open} of ${data.dates.length} days are`:'These days are'} not locked yet: shown as they stand now, and can still change until “Lock attendance” in Rectification.</p>}
   {(()=>{const columns=finalReportExport(data,[],TOTALS).columns;return <SmartPrintToolbar title="Final Report" subtitle={`${site} · ${show(from)} to ${show(to)}`} list={listKey('Final report',columns)} columns={columns}
    count={{shown:people.length,total:data.people.length}} read={()=>finalReportExport(data,people,TOTALS)}/>;})()}
   <div className="attendance-table freeze-head"><table className="register-grid dat-grid rect-final-grid" aria-label="Final report" data-smart-print="manual">
    <thead><tr><th>Sr. No.</th><SortableHeader className="dat-fixed" label="Employee" sortKey="name" sort={sort} onSort={onSort} data-smart-print-columns={JSON.stringify(['Employee ID','Employee Name','Designation'])}/>{data.dates.map(d=><th key={d} className={locked.has(d)?undefined:'rect-open-day'} title={locked.has(d)?'Locked':'Not locked'}>{Number(d.slice(8))}<small className="register-sub">{WEEKDAY[new Date(d+'T00:00:00Z').getUTCDay()]}</small></th>)}{TOTALS.map(([label,k])=><SortableHeader key={label} label={label} sortKey={k} sort={sort} onSort={onSort}/>)}</tr></thead>
    <tbody>{people.length?sorted.map((p,index)=><tr key={p.key}><td>{index+1}</td><td className="dat-fixed dat-name" data-smart-print-values={JSON.stringify([p.code,p.name,p.designation])}><strong>{p.name}</strong><small className="register-sub">{[p.code,p.designation].filter(Boolean).join(' · ')}</small></td>
     {p.days.map(d=>{const code=finalReportCode(d.code);return <td key={d.date}>{code?<b className={finalClass(code)+(d.rosterChange?' rect-roster':'')} title={[`Bio ${d.bio||'—'}, manual ${d.manual||'—'}`,d.remark].filter(Boolean).join('\n')}>{code}</b>:'—'}</td>;})}
     {TOTALS.map(([label,k])=><td key={label} className={'roster-total'+(k==='absent'&&p.totals.absent?' rect-red':'')}>{p.totals[k]??0}</td>)}</tr>)
     :<tr><td colSpan={data.dates.length+9} className="attendance-empty">{data.people.length?'No employee matches the search.':`No Other Staff attendance for ${site} in these dates.`}</td></tr>}</tbody>
   </table></div>
   <div className="dat-key rect-key" aria-label="Final report key">{FINAL_KEY.map(([code,label])=><span key={code}><b className={finalClass(code)}>{code}</b>{label}</span>)}<span><b className={finalClass('P')+' rect-roster'}>P</b>Roster change: night shift, then day shift In by 01:00 PM (4 h concession)</span></div>
  </>}
  {ready&&<CalendarCheck grant={grant} site={site} from={from} to={to}/>}
 </>;
}

type CheckRecord={source:string;id:string;code:string;name:string;status:string;site:string};
type CheckOd={id:string;code:string;status:string;employee_id:string;employee_number:string|null;from_date:string;to_date:string;duty_type:string|null};
type CheckData={number:string;error?:string;records:CheckRecord[];odRequests:CheckOd[];decision:{joinedLive:number;registerLines:number;picked:string;reason:string}|null;
 picked:string;odsRead:unknown[];odsUsed:unknown[];leavesRead:unknown[];days:{date:string;calendar:string}[]};
/** Calendar check (owner, 3 Dec 2026): why an approved leave or OD does or does not reach Rectification and the Final Report. Read only. */
function CalendarCheck({grant,site,from,to}:{grant:string;site:string;from:string;to:string}){
 const [code,setCode]=useState(''),[result,setResult]=useState<CheckData|null>(null),[problem,setProblem]=useState(''),[busy,setBusy]=useState(false);
 async function run(){
  setBusy(true);setProblem('');setResult(null);
  try{setResult(await api<CheckData>(grant,'attendance/calendar-check?'+new URLSearchParams({code:code.trim(),site,from,to}),'GET',undefined,60_000));}
  catch(e){setProblem((e as Error).message);}finally{setBusy(false);}
 }
 const marks=result?.days.reduce<Record<string,number>>((a,d)=>{const k=d.calendar||'none';a[k]=(a[k]||0)+1;return a;},{});
 return <details className="rect-calendar-check">
  <summary>Calendar check: why is leave / OD not shown?</summary>
  <form className="attendance-filters" onSubmit={e=>{e.preventDefault();void run();}}>
   <label>Employee ID<input value={code} onChange={e=>setCode(e.target.value)} placeholder="CMLL19648" aria-label="Employee ID to check"/></label>
   <button type="submit" disabled={busy||!code.trim()}><Search/>{busy?'Checking…':'Check'}</button>
  </form>
  {problem&&<p className="error" role="alert">{problem}</p>}
  {result?.error&&<p className="roster-warn" role="status">{result.error}</p>}
  {result&&!result.error&&<div className="rect-check-result">
   <p><strong>Decision:</strong> {result.decision?.picked?`picked ${result.decision.picked}`:'person left out'} — {result.decision?.reason||'—'}</p>
   <p><strong>Calendar marks {show(from)} → {show(to)}:</strong> {marks&&Object.keys(marks).length?Object.entries(marks).map(([k,v])=>`${k} × ${v}`).join(', '):'no days (person left out)'}</p>
   <p><strong>OD read:</strong> {result.odsRead.length} · <strong>OD used:</strong> {result.odsUsed.length} · <strong>Leave read:</strong> {result.leavesRead.length}</p>
   <table className="register-grid" aria-label="Records with this number"><thead><tr><th>Record</th><th>ID</th><th>Code</th><th>Name</th><th>Status</th><th>Site</th></tr></thead>
    <tbody>{result.records.length?result.records.map(r=><tr key={r.source+r.id}><td>{r.source==='joined'?'Employee record':'Employee Master line'}</td><td><small>{r.id}</small></td><td>{r.code}</td><td>{r.name}</td><td>{r.status||'—'}</td><td>{r.site||'—'}</td></tr>)
     :<tr><td colSpan={6}>No record holds this number.</td></tr>}</tbody></table>
   <table className="register-grid" aria-label="OD requests of this number"><thead><tr><th>OD request</th><th>Status</th><th>Dates</th><th>Linked to</th><th>Number</th><th>Duty type</th></tr></thead>
    <tbody>{result.odRequests.length?result.odRequests.map(o=><tr key={o.id}><td>{o.code}</td><td>{o.status}</td><td>{show(o.from_date)} → {show(o.to_date)}</td><td><small>{o.employee_id}</small></td><td>{o.employee_number||'—'}</td><td>{o.duty_type||'—'}</td></tr>)
     :<tr><td colSpan={6}>No OD request in these dates.</td></tr>}</tbody></table>
  </div>}
 </details>;
}
