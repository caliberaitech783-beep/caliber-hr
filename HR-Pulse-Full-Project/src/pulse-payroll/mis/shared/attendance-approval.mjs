// Attendance approval of trip card batches, day by day for every site (owner, 27 Nov 2026).
// A site's day (all its batches of that report date) goes up four levels and is then locked:
//   Level 1 · Site HR (verify attendance) → Level 2 · Office HR (cross-check and validate)
//   → Level 3 · RHR, Regional HR (review) → Level 4 · Directors (final approval) → Locked.
// Each approver gets one Telegram message per site and day with Approve / Send back, or does the same from
// Masters › Attendance Approval (Trip Cards). Site HR can send a day back with a reason: it returns to the batch creators
// and starts again at Level 1.
// Frozen from the first approval (owner, 29 Nov 2026: "If b approves a, then any batch of a can not be edited, deleted by a
// and not even by b ... if change has to happen then it is only director who can do it"): once Site HR approves a day,
// its batches cannot be reopened, added, moved or deleted and its cards cannot change, for the batch makers and for every
// approver alike, at Office HR, RHR, Directors and after the lock. Office HR, RHR and Directors only approve; a day that
// needs a correction is reopened with a Director's OTP (unlockDay below), and then climbs the four levels again.
// The approvers are set per site (Site HR, Office HR), per region (RHR) or for all sites (any level).
// This file holds the pure rules; server/routes/attendance-approval.mjs holds the tables, routes and Telegram.
import {REGION_DATA,displaySiteName} from './region-scope.mjs';
import {canonicalSiteName} from './site-location.mjs';

export const APPROVAL_LEVELS=Object.freeze([
 {level:1,key:'siteHr',label:'Site HR',task:'Verify attendance'},
 {level:2,key:'officeHr',label:'Office HR',task:'Cross-check and validate'},
 {level:3,key:'rhr',label:'RHR',task:'Regional review'},
 {level:4,key:'director',label:'Directors',task:'Final approval'},
]);
export const LOCKED_LEVEL=5;
// The level from which a day is frozen: Site HR (Level 1) has approved it. Sent back, reopened and open days are Level 1.
export const FROZEN_LEVEL=2;
export const isFrozenLevel=level=>Number(level)>=FROZEN_LEVEL;
export const FROZEN_HELP='To correct it, ask a Director for the reopen OTP on Masters › Attendance Approval (Trip Cards).';
export const ALL_SITES='*';
// The days that go through approval: trip card batches from 1 Nov 2026 up to 30 Nov 2026 (owner, 27 Nov 2026: up to
// 20 Nov; 3 Dec 2026: the whole of November, so 21 to 30 Nov are locked for the November muster).
// The Azure setting ATTENDANCE_APPROVAL_UNTIL=YYYY-MM-DD moves the last day.
export const APPROVAL_FROM='2026-11-01';
// Owner, 8 Dec 2026 (the 10-days-ahead hard rule, shared/batch-hr-gate.mjs): December goes through approval too.
export const APPROVAL_UNTIL_DEFAULT='2026-12-31';
export const SEND_BACK_REASON_MIN=5;
export const ATTENDANCE_LOCKED_SQLSTATE='CA423';

export function approvalUntil(env=process.env){
 const value=String(env?.ATTENDANCE_APPROVAL_UNTIL||'').trim();
 // December approval was enabled on 8 Dec 2026, but production retained the former whole-November override.
 // Retire only that obsolete value; explicit test windows and future extensions keep their existing meaning.
 if(value==='2026-11-30')return APPROVAL_UNTIL_DEFAULT;
 return /^\d{4}-\d{2}-\d{2}$/.test(value)&&value>=APPROVAL_FROM?value:APPROVAL_UNTIL_DEFAULT;
}
export const levelInfo=level=>APPROVAL_LEVELS.find(one=>one.level===Number(level))||null;
export const levelLabel=level=>Number(level)>=LOCKED_LEVEL?'Locked':levelInfo(level)?.label||'';

// One key per site, whatever spelling a batch carries ("Sasti OB", "SASTI II" → Sasti OC).
export const siteKey=value=>canonicalSiteName(value)||String(value||'').trim().toLowerCase();
export const siteLabel=value=>displaySiteName(value);
export function siteRegion(site){
 const key=siteKey(site);
 return REGION_DATA.find(region=>region.sites.some(one=>siteKey(one)===key))?.code||'';
}
export const knownSites=()=>REGION_DATA.flatMap(region=>region.sites.map(site=>({site,region:region.code})));
// An approver line's scope: a site, a region code (WCL / NCL) or every site.
export const scopeOptions=()=>[{value:ALL_SITES,label:'All sites'},...REGION_DATA.map(r=>({value:r.code,label:`Region ${r.code} (all its sites)`})),...knownSites().map(s=>({value:s.site,label:s.site}))];
export function normalScope(value){
 const raw=String(value||'').trim();
 if(raw===ALL_SITES)return ALL_SITES;
 const region=REGION_DATA.find(r=>r.code.toLowerCase()===raw.toLowerCase());
 if(region)return region.code;
 const site=knownSites().find(s=>siteKey(s.site)===siteKey(raw));
 return site?site.site:'';
}
export function scopeCovers(scope,site){
 if(scope===ALL_SITES)return true;
 if(REGION_DATA.some(r=>r.code===scope))return siteRegion(site)===scope;
 return siteKey(scope)===siteKey(site);
}
// approvers: [{level,scope,login}] → the logins that approve this site at this level.
export function approversFor(approvers,site,level){
 return [...new Set((approvers||[]).filter(a=>Number(a.level)===Number(level)&&scopeCovers(a.scope,site)).map(a=>String(a.login||'').trim().toLowerCase()).filter(Boolean))];
}
// The levels and sites one login approves, for the "connect your Telegram" pop-up (owner, 28 Nov 2026):
// → [{level,label,sites:[...]}] by level; All sites and a region read as such.
export function approverRoles(approvers,login){
 const who=String(login||'').trim().toLowerCase();if(!who)return [];
 const byLevel=new Map();
 for(const a of approvers||[]){
  if(String(a.login||'').trim().toLowerCase()!==who||!levelInfo(a.level))continue;
  const sites=byLevel.get(Number(a.level))||byLevel.set(Number(a.level),[]).get(Number(a.level));
  const name=a.scope===ALL_SITES?'All sites':REGION_DATA.some(r=>r.code===a.scope)?`Region ${a.scope}`:String(a.scope||'');
  if(name&&!sites.includes(name))sites.push(name);
 }
 return [...byLevel].sort((a,b)=>a[0]-b[0]).map(([level,sites])=>({level,label:levelInfo(level).label,sites}));
}
export function canApprove(approvers,login,site,level){
 return approversFor(approvers,site,level).includes(String(login||'').trim().toLowerCase());
}

// batches: [{id,site,reportDate,shift,closedAt,closureRevision,createdBy}] of the approval window, not deleted or archived.
// → one line per site and date: its batches, whether every one is closed, and a signature that changes whenever a
// batch of the day is added, reopened or closed again (so a corrected day starts again at Level 1).
export function groupDays(batches){
 const days=new Map();
 for(const batch of batches||[]){
  const key=siteKey(batch.site)+'|'+batch.reportDate;
  let day=days.get(key);
  if(!day){day={site:siteLabel(batch.site),siteKey:siteKey(batch.site),date:batch.reportDate,batches:[],rawSites:new Set()};days.set(key,day);}
  day.batches.push(batch);day.rawSites.add(String(batch.site||'').trim().toLowerCase());
 }
 return [...days.values()].map(day=>{
  const batches=[...day.batches].sort((a,b)=>String(a.shift).localeCompare(String(b.shift)));
  const open=batches.filter(b=>!b.closedAt);
  return {...day,rawSites:[...day.rawSites],batches,ready:batches.length>0&&!open.length,open:open.length,
   signature:batches.map(b=>`${b.id}:${b.closureRevision||0}:${b.closedAt?new Date(b.closedAt).toISOString():'open'}`).sort().join(','),
   creators:[...new Set(batches.map(b=>String(b.createdBy||'').trim().toLowerCase()).filter(Boolean))]};
 }).sort((a,b)=>a.site.localeCompare(b.site)||a.date.localeCompare(b.date));
}

// The saved state of a day: {level 1..4 waiting, 5 locked; signature; trail[]; sentBack}. A day not saved yet is
// at Level 1 once all its batches are closed. A day whose batches changed after approvals began (a batch reopened,
// added or closed again) drops back to Level 1 with its trail kept. A locked day never moves.
export function reconcileDay(saved,day,{at}){
 if(saved&&Number(saved.level)>=LOCKED_LEVEL)return {state:saved,changed:false};
 if(!day.ready){
  if(!saved)return {state:null,changed:false};
  if(saved.status==='not_ready')return {state:saved,changed:false};
  return {state:{...saved,status:'not_ready',level:1,signature:day.signature,trail:[...(saved.trail||[]),{level:Number(saved.level)||1,action:'batch_reopened',at}]},changed:true};
 }
 if(!saved)return {state:{level:1,status:'waiting',signature:day.signature,trail:[],sentBack:null},changed:true};
 if(saved.signature===day.signature&&saved.status!=='not_ready')return {state:saved,changed:false};
 const corrected=saved.status==='sent_back'||saved.status==='not_ready'||Number(saved.level)>1;
 return {state:{...saved,level:1,status:'waiting',signature:day.signature,corrected:corrected||Boolean(saved.corrected),
  trail:[...(saved.trail||[]),{level:Number(saved.level)||1,action:'batches_changed',at}]},changed:true};
}

export function approveDay(saved,{login,name,at,source}){
 const level=Number(saved.level);
 if(level>=LOCKED_LEVEL)throw Object.assign(new Error('This day is already locked.'),{status:409});
 if(saved.status!=='waiting')throw Object.assign(new Error(saved.status==='sent_back'?'This day was sent back. It waits for the batch creators to correct it.':saved.status==='unlocked'?'This day was reopened with the OTP of a Director for a correction. It waits for the batch to be reopened and closed again.':'Not every batch of this day is closed.'),{status:409});
 const next=level+1;
 return {...saved,level:next,status:next>=LOCKED_LEVEL?'locked':'waiting',sentBack:null,corrected:false,
  lockedAt:next>=LOCKED_LEVEL?at:saved.lockedAt||null,
  trail:[...(saved.trail||[]),{level,action:'approved',by:login,name:name||login,at,source}]};
}

export function sendBackDay(saved,{login,name,at,source,reason}){
 const level=Number(saved.level);
 if(level>=LOCKED_LEVEL)throw Object.assign(new Error('This day is already locked.'),{status:409});
 if(isFrozenLevel(level))throw Object.assign(new Error('This day is frozen since Site HR approved it: nobody can change it now. '+FROZEN_HELP),{status:409});
 if(saved.status!=='waiting')throw Object.assign(new Error('This day is not waiting for approval.'),{status:409});
 const why=String(reason||'').replace(/\s+/g,' ').trim().slice(0,500);
 if(why.length<SEND_BACK_REASON_MIN)throw Object.assign(new Error('Write why this day is sent back.'),{status:400});
 const entry={level,action:'sent_back',by:login,name:name||login,at,source,reason:why};
 return {...saved,level:1,status:'sent_back',sentBack:entry,trail:[...(saved.trail||[]),entry]};
}

// A sent-back day waits for the batch creators. When they have corrected it (a batch reopened and closed again, so
// the signature changes) reconcileDay puts it back at Level 1. Site HR may also take it back as it is.
export function resumeDay(saved,{login,name,at,source}){
 if(!['sent_back','unlocked'].includes(saved.status))throw Object.assign(new Error('This day was not sent back or unlocked.'),{status:409});
 return {...saved,status:'waiting',level:1,sentBack:null,corrected:true,trail:[...(saved.trail||[]),{level:1,action:'taken_back',by:login,name:name||login,at,source}]};
}

// A date with no batch at a site (owner, 30 Nov 2026: "Lock a day that has no batch"). Without a batch a date never reaches
// Site HR, so it can never be locked and the month's Roster 1 can never be final (Lalpeth OC has no batch at all). Site HR
// marks such a date "No work at site" with a reason; the mark is Site HR's approval, so the date is frozen at once (no batch
// can be created for it) and climbs Office HR, RHR and Directors like any day. Drivers and operators are then A that day
// in the Final Attendance Roster unless they have OD, VTC or a public holiday. It is never automatic: sites enter their
// shifts up to a week late, so an empty date is not a no-work date. A Director's OTP reopens it like any frozen day, which
// takes the mark away.
export const NO_WORK_REASON_MIN=10;
export const noWorkSignature=id=>`no-work:${id}`;
// records: live marks [{id,site,siteKey,date,reason,markedBy,markedName,markedAt}]. A date that has a batch keeps its
// batch day: a mark never hides a batch (a batch can only appear on a marked date under a spelling the freeze missed).
export function withNoWorkDays(days,records=[]){
 const have=new Set((days||[]).map(day=>day.siteKey+'|'+day.date));
 const marked=(records||[]).filter(r=>!have.has(r.siteKey+'|'+r.date)).map(r=>({site:siteLabel(r.site),siteKey:r.siteKey,date:r.date,batches:[],rawSites:[],
  ready:true,open:0,signature:noWorkSignature(r.id),creators:[],noWork:{id:r.id,reason:r.reason,by:r.markedBy,name:r.markedName||r.markedBy,at:r.markedAt}}));
 return [...(days||[]),...marked].sort((a,b)=>a.site.localeCompare(b.site)||a.date.localeCompare(b.date));
}
// The dates of the window, up to the day before today (India), on which a site has neither a batch nor a live mark.
// sites: the site names the login may see.
export function noBatchDates({days=[],sites=[],from,to}){
 const have=new Set((days||[]).map(day=>day.siteKey+'|'+day.date));
 const out=[];
 if(!from||!to||to<from)return out;
 for(const site of sites){
  const key=siteKey(site);
  for(let date=from;date<=to;date=addDay(date))if(!have.has(key+'|'+date))out.push({site:siteLabel(site),siteKey:key,region:siteRegion(site),date});
 }
 return out;
}
const addDay=date=>new Date(Date.parse(date+'T00:00:00Z')+86400000).toISOString().slice(0,10);

// Days go up in date order (owner, 17 Dec 2026, Dudhichua East OC: 10-12 was approved by Site HR and Office HR while
// 05-12 to 09-12 still waited at Site HR: "before closing 1 to 9 user directly close 10th day batch?"). A site's date is
// approved at a level only when every earlier date of the site, from DAY_ORDER_FROM, is past that level. An earlier date
// with no batch and no "No work at site" mark, or with a batch open, stands at Site HR, so it holds every later date
// until its batches are closed or Site HR marks it (owner's choice, the same day). November 2026 is not held: its
// salary was made before this rule.
export const DAY_ORDER_FROM='2026-12-01';
// levels: Map date → {level, open} of one site: every date that has a batch day or a mark (open = a batch of it is open).
// → the earlier dates (from `from`) not past `level` yet, oldest first: [{date,level,noBatch,open}].
export function earlierWaiting({date,level,levels=new Map(),from=DAY_ORDER_FROM}){
 const out=[];
 if(!date)return out;
 for(let day=from;day<date;day=addDay(day)){
  const one=levels.get(day);
  const at=one?(one.open?1:Number(one.level)||1):1;
  if(at<=Number(level))out.push({date:day,level:at,noBatch:!one,open:Boolean(one?.open)});
 }
 return out;
}
// The earlier dates that this approver cannot clear by approving in date order: a lower level, an open batch, no batch.
export const heldBy=(waiting,level)=>waiting.filter(one=>one.noBatch||one.open||one.level<Number(level));
const shortList=dates=>dates.length>6?`${dates.slice(0,6).map(d=>fmtDate(d).slice(0,5)).join(', ')} and ${dates.length-6} more`:dates.map(d=>fmtDate(d).slice(0,5)).join(', ');
// The refusal when a date is approved before the dates before it.
export function orderRefusal({site,date,waiting}){
 const parts=[];
 const none=waiting.filter(w=>w.noBatch).map(w=>w.date),open=waiting.filter(w=>w.open).map(w=>w.date);
 const byLevel=new Map();for(const w of waiting)if(!w.noBatch&&!w.open)(byLevel.get(w.level)||byLevel.set(w.level,[]).get(w.level)).push(w.date);
 for(const [level,dates] of [...byLevel].sort((a,b)=>a[0]-b[0]))parts.push(`${shortList(dates)} still at ${levelLabel(level)}`);
 if(open.length)parts.push(`${shortList(open)} with a batch open`);
 if(none.length)parts.push(`${shortList(none)} with no batch (make its batches, or Site HR marks it "No work at site")`);
 return `Days are approved in date order: ${siteLabel(site)} · ${fmtDate(date)} waits for the days before it: ${parts.join('; ')}.`;
}
export const indiaDate=ms=>new Date(Number(ms)+330*60000).toISOString().slice(0,10);
// Site HR marks the date: the mark and Site HR's approval in one step, so the day waits at Office HR, frozen.
export function markNoWorkDay(saved,{login,name,at,source,reason,signature}){
 if(saved&&isFrozenLevel(saved.level))throw Object.assign(new Error('This date is already frozen by attendance approval. '+FROZEN_HELP),{status:409});
 const why=String(reason||'').replace(/\s+/g,' ').trim().slice(0,500);
 if(why.length<NO_WORK_REASON_MIN)throw Object.assign(new Error(`Write why there was no work at the site that day (at least ${NO_WORK_REASON_MIN} letters).`),{status:400});
 const by=String(login||'').trim().toLowerCase(),who=name||by;
 return {level:FROZEN_LEVEL,status:'waiting',signature,corrected:false,sentBack:null,lockedAt:null,
  trail:[...(saved?.trail||[]),{level:1,action:'no_work_marked',by,name:who,at,source,reason:why},{level:1,action:'approved',by,name:who,at,source}]};
}

const fmtDate=value=>{const [y,m,d]=String(value||'').split('-');return d?`${d}-${m}-${y}`:String(value||'');};
export const displayDate=fmtDate;
const html=value=>String(value??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
export function istTime(value){
 if(!value)return '';
 const date=new Date(new Date(value).getTime()+330*60000);
 return `${String(date.getUTCDate()).padStart(2,'0')}-${String(date.getUTCMonth()+1).padStart(2,'0')} ${String(date.getUTCHours()).padStart(2,'0')}:${String(date.getUTCMinutes()).padStart(2,'0')}`;
}

// The Telegram message for one site and one day at one level (owner, 27 Nov 2026: one message per day).
export function approvalMessage({site,region,date,level,batches=[],summary={},trail=[],corrected=false}){
 const info=levelInfo(level);
 const done=trail.filter(t=>t.action==='approved');
 const lastDone=new Map();for(const t of done)lastDone.set(t.level,t);
 const shifts=batches.map(b=>b.shift).filter(Boolean).join(', ');
 return [
  `<blockquote>🗓 <b>ATTENDANCE APPROVAL · LEVEL ${info.level} · ${html(info.label.toUpperCase())}</b>${region&&info.level===3?` (${html(region)})`:''}\n${html(info.task)}</blockquote>`,
  '',
  `<b>${html(site)}</b> · ${html(fmtDate(date))} (one day)`,
  `Batches: ${batches.length}${shifts?` · ${html(shifts)}`:''} · all closed`,
  ...(summary.present!=null?[`Present: ${Number(summary.present).toLocaleString('en-IN')} duties · ${Number(summary.people||0).toLocaleString('en-IN')} people${summary.training?` · VTC Training ${summary.training}`:''}${summary.od?` · OD ${summary.od}`:''}`]:[]),
  ...(summary.cards!=null?[`Cards: VLB ${summary.vlb||0} · ELB ${summary.elb||0} · LMV ${summary.lmv||0}`]:[]),
  ...(corrected?['<i>Corrected after it was sent back or a batch was reopened.</i>']:[]),
  ...(lastDone.size?['',...[...lastDone.values()].sort((a,b)=>a.level-b.level).map(t=>`${html(levelLabel(t.level))}: ${html(t.name||t.by)} · ${html(istTime(t.at))} ✓`)]:[]),
  '',
  `Details: Masters › Attendance Approval (Trip Cards) › ${html(fmtDate(date))}`,
 ].join('\n');
}
// One summary message per site, level and approver (owner, 28 Nov 2026: "make it summary", after one site's 20 days
// came as 20 messages). Owner, 29 Nov 2026 ("instead of 20 messages I need 1 2 3 summary messages … just date, approve
// or reject, and site name at the top"): the site name on top, the approvals already given once, then one table line per
// date (Present, People, Batches) and a ✅ / ↩ pair of buttons per date, two dates to a row, and "Approve all N days"
// (a second tap confirms it). The server waits until an approver has stopped approving before it sends (route).
export const SUMMARY_DAYS_PER_MESSAGE=31;
export const SUMMARY_MAX_CHARS=3300;
const shortDate=value=>fmtDate(value).slice(0,5);
const shortShift=value=>String(value||'').replace(/^shift\s*/i,'S').replace(/^SIII$/,'S3').replace(/^SII$/,'S2').replace(/^SI$/,'S1');
const count=value=>Number(value||0).toLocaleString('en-IN');
function approvedBy(trail=[]){
 const last=new Map();for(const t of trail)if(t.action==='approved')last.set(t.level,t);
 return [...last.values()].sort((a,b)=>a.level-b.level).map(t=>`${levelLabel(t.level)}: ${t.name||t.by}`).join(' · ');
}
// Step 3's history as people read it (owner, 17 Dec 2026: "how it is possible when initiated from site hr and he does approval
// from telegram?"). The trail keeps only that a day's batches changed, under the level the day waited at, so the batch makers'
// work read as Site HR's. Here those lines name the site's batch makers, and a first line says who closed the batches.
// For reading only: the saved trail, the levels and the payroll exceptions do not change.
// events: the batches' own history [{batchId,shift,action,by,name,at}] (mis_vlb_batch_audit), any order.
export const BATCH_OPEN_ACTIONS=Object.freeze(['created','restored_to_batch_list','reopened']);
export const BATCH_CLOSE_ACTIONS=Object.freeze(['saved_and_locked','batch_restored','saved_lock_policy_enabled']);
export const BATCH_HISTORY_ACTIONS=Object.freeze([...BATCH_OPEN_ACTIONS,...BATCH_CLOSE_ACTIONS,'batch_deleted']);
export const BATCH_MAKERS='Site (batch makers)',AUTOMATIC='System (automatic)';
const TRAIL_WORDS={unlocked:'Reopened with Director OTP',approved:'Approved',sent_back:'Sent back',taken_back:'Taken back by Site HR',no_work_marked:'Marked no work at site'};
export function dayHistory(trail=[],events=[],{ready=false}={}){
 const ms=value=>new Date(value).getTime();
 const sorted=events.map(e=>({...e,ms:ms(e.at)})).filter(e=>Number.isFinite(e.ms)).sort((a,b)=>a.ms-b.ms);
 const uniq=list=>[...new Set(list.filter(Boolean))];
 const names=list=>uniq(list.map(e=>e.name||e.by)).join(', ');
 const shifts=list=>{const s=uniq(list.map(e=>shortShift(e.shift))).sort();return s.length?` (${s.join(', ')})`:'';};
 // The last moment up to `until` at which every batch became closed, and the closing of each batch then.
 const lastReady=until=>{
  const state=new Map();let found=null,was=false;
  for(const e of sorted){
   if(e.ms>until)break;
   if(e.action==='batch_deleted')state.delete(e.batchId);else state.set(e.batchId,e);
   const all=state.size>0&&[...state.values()].every(one=>BATCH_CLOSE_ACTIONS.includes(one.action));
   if(all&&!was)found={ms:e.ms,at:e.at,closed:[...state.values()],previous:found};else if(all)found.closed=[...state.values()];
   was=all;
  }
  return found;
 };
 const system=(what,by,at)=>({who:BATCH_MAKERS,what,by,name:by,at,source:AUTOMATIC,reason:''});
 const rows=[];
 const reached=trail[0]?lastReady(ms(trail[0].at)):ready?lastReady(Infinity):null;
 // A batch reopened and closed again between two runs leaves only `batches_changed`: the day was sent at the closing before it.
 const first=trail[0]?.action==='batches_changed'?reached?.previous:reached;
 if(first)rows.push(system(`Batches closed${shifts(first.closed)}, sent to Site HR`,names(first.closed),first.at));
 let before=first?first.ms:-Infinity;
 for(const entry of trail){
  const at=ms(entry.at),during=Number(entry.level)>1?` while at ${levelLabel(entry.level)}`:'';
  if(entry.action==='batch_reopened'){
   const from=Math.max(before,lastReady(at)?.ms??at);
   const opened=sorted.filter(e=>e.ms>from&&e.ms<=at&&BATCH_OPEN_ACTIONS.includes(e.action));
   const made=opened.filter(e=>e.action==='created'),again=opened.filter(e=>e.action!=='created');
   const what=[...(again.length?[`Batch reopened${shifts(again)}`]:[]),...(made.length?[`New batch made${shifts(made)}`]:[])].join(' · ')||'A batch was reopened or added';
   rows.push(system(what+during,names(opened),entry.at));
  }else if(entry.action==='batches_changed'){
   const done=sorted.filter(e=>e.ms>before&&e.ms<=at&&(BATCH_CLOSE_ACTIONS.includes(e.action)||e.action==='batch_deleted'));
   const gone=done.filter(e=>e.action==='batch_deleted'),closed=done.filter(e=>e.action!=='batch_deleted');
   const what=[...(gone.length?[`Batch deleted${shifts(gone)}`]:[]),...(closed.length||!gone.length?[`Batches closed${shifts(closed)}`]:[])].join(' · ');
   rows.push(system(`${what}, sent to Site HR again${during}`,names(done),entry.at));
  }else rows.push({...entry,who:levelLabel(entry.level),what:entry.action==='unlocked'&&entry.source==='OTP from RHR'?'Unlocked with RHR OTP':TRAIL_WORDS[entry.action]||entry.action});
  before=at;
 }
 return rows;
}
// One line of the table (monospace): date, Present, People, the batches' shifts; * = corrected after a send back.
export function summaryDayLine({date,batches=[],summary={},corrected=false,noWork=null}){
 const shifts=noWork?'No work':batches.map(b=>shortShift(b.shift)).filter(Boolean).join(' ')||String(batches.length);
 const present=summary.present!=null?count(summary.present):'-',people=summary.present!=null?count(summary.people):'-';
 return `${shortDate(date).padEnd(6)}${present.padStart(9)}${people.padStart(8)}  ${shifts}${corrected?' *':''}`;
}
export const SUMMARY_TABLE_HEAD='Date    Present  People  Batches';
// days: [{date,batches,summary,trail,corrected}] of one site waiting at one level → [{text,dates}], oldest first.
export function approvalSummaryMessages({site,region,level,days=[]}){
 const info=levelInfo(level);
 const sorted=[...days].sort((a,b)=>String(a.date).localeCompare(String(b.date)));
 const by=sorted.map(d=>approvedBy(d.trail));
 const lines=sorted.map(d=>summaryDayLine(d));
 const chunks=[];let current=[];let size=0;
 sorted.forEach((d,i)=>{
  const add=lines[i].length+by[i].length+2;
  if(current.length&&(current.length>=SUMMARY_DAYS_PER_MESSAGE||size+add>SUMMARY_MAX_CHARS)){chunks.push(current);current=[];size=0;}
  current.push(i);size+=add;
 });
 if(current.length)chunks.push(current);
 return chunks.map((chunk,part)=>{
  const first=sorted[chunk[0]].date,last=sorted[chunk.at(-1)].date;
  const span=chunk.length===1?fmtDate(first):`${shortDate(first)} to ${fmtDate(last)}`;
  const mine=chunk.map(i=>by[i]),same=mine.every(v=>v===mine[0])?mine[0]:null;
  const known=chunk.filter(i=>sorted[i].summary?.present!=null);
  const total=known.reduce((sum,i)=>sum+Number(sorted[i].summary.present||0),0);
  const table=[SUMMARY_TABLE_HEAD,...chunk.map(i=>lines[i]),...(chunk.length>1&&known.length?[`${'Total'.padEnd(6)}${count(total).padStart(9)}`]:[])];
  return {dates:chunk.map(i=>sorted[i].date),text:[
   `<blockquote>🗓 <b>ATTENDANCE APPROVAL · LEVEL ${info.level} · ${html(info.label.toUpperCase())}</b>${region&&info.level===3?` (${html(region)})`:''}\n${html(info.task)}</blockquote>`,
   `📍 <b>${html(String(site||'').toUpperCase())}</b>`,
   `<b>${chunk.length} day${chunk.length===1?'':'s'} waiting</b> · ${html(span)}${chunks.length>1?` (part ${part+1} of ${chunks.length})`:''}`,
   ...(same?[`✓ ${html(same)}`]:chunk.filter(i=>by[i]).map(i=>`✓ ${html(shortDate(sorted[i].date))}: ${html(by[i])}`)),
   `<pre>${html(table.join('\n'))}</pre>`,
   ...(chunk.some(i=>sorted[i].corrected)?['* corrected after it was sent back or a batch was reopened']:[]),
   ...chunk.filter(i=>sorted[i].noWork).map(i=>`No work ${html(shortDate(sorted[i].date))}: no batch; Site HR (${html(sorted[i].noWork.name||sorted[i].noWork.by)}) marked no work at the site: “${html(sorted[i].noWork.reason)}”`),
   (isFrozenLevel(info.level)?'Tap ✅ to approve a date. These days are frozen since Site HR approved them: to correct one, ask a Director for the reopen OTP on Masters › Attendance Approval (Trip Cards).'
    :'Tap ✅ to approve a date or ↩ to send it back.')+(chunk.length>1?' "Approve all" asks once more before it approves.':''),
   'Details: Masters › Attendance Approval (Trip Cards)',
  ].join('\n')};
 });
}
// Buttons: ✅ / ↩ per date, two dates to a row; "Approve all N days" (atg:<group>:a) under them when there are two or more.
// From Office HR on, a day is frozen: ✅ only, four dates to a row (owner, 29 Nov 2026). Site HR keeps Send back.
export const groupCallback=(group,action)=>`atg:${group}:${action}`;
const approveAllRow=(group,n)=>[{text:`✅ Approve all ${n} days`,callback_data:groupCallback(group,'a')}];
const confirmRow=(group,n)=>[{text:`✔ Yes, approve all ${n}`,callback_data:groupCallback(group,'y')},{text:'✖ Cancel',callback_data:groupCallback(group,'n')}];
export function summaryButtons(entries,{group=null,level=1}={}){
 const rows=[],frozen=isFrozenLevel(level),step=frozen?4:2;
 for(let i=0;i<entries.length;i+=step)rows.push(entries.slice(i,i+step).flatMap(({date,id})=>[{text:`✅ ${shortDate(date)}`,callback_data:callbackData(id,'a')},...(frozen?[]:[{text:`↩ ${shortDate(date)}`,callback_data:callbackData(id,'b')}])]));
 if(group&&entries.length>1)rows.push(approveAllRow(group,entries.length));
 return rows;
}
// The keyboard after a tap. without: a day's button id whose ✅ / ↩ go; mode: 'confirm' | 'cancel' for "Approve all".
// The "Approve all" count follows the dates still on the message, and the row goes when one date or none is left.
export function nextKeyboard(keyboard,{without=null,mode=null}={}){
 const buttons=(keyboard||[]).filter(Array.isArray).map(row=>row.filter(b=>b&&typeof b.callback_data==='string'));
 const days=buttons.map(row=>row.filter(b=>b.callback_data.startsWith('att:')&&!(without&&b.callback_data.startsWith(`att:${without}:`)))).filter(row=>row.length);
 const left=days.flat().filter(b=>b.callback_data.endsWith(':a')).length;
 const group=/^atg:([0-9a-f]{16}):/.exec(buttons.flat().find(b=>b.callback_data.startsWith('atg:'))?.callback_data||'')?.[1];
 const confirming=buttons.flat().some(b=>/^atg:[0-9a-f]{16}:y$/.test(b.callback_data));
 if(!group||left<2)return days;
 return [...days,(mode==='confirm'||(confirming&&mode!=='cancel'))?confirmRow(group,left):approveAllRow(group,left)];
}
export function lockedMessage({site,date}){
 return `🔒 <b>${html(site)} · ${html(fmtDate(date))} locked</b>\nApproved by Site HR, Office HR, RHR and Directors. The batches of this day cannot be reopened and its cards cannot change.`;
}
export function sentBackMessage({site,date,level,by,reason}){
 return `↩ <b>${html(site)} · ${html(fmtDate(date))} sent back</b> by ${html(by)} (${html(levelLabel(level))})\n<b>Reason:</b> ${html(reason)}\nReopen the batch, correct it and close it again. The day then starts again at Site HR.`;
}
export const callbackData=(id,action)=>`att:${id}:${action}`;
export function parseCallback(data){
 const match=/^att:([0-9a-f]{16}):([ab])$/.exec(String(data||''));
 if(match)return {id:match[1],action:match[2]==='a'?'approve':'back'};
 // "Approve all": a = asks to confirm, y = confirmed, n = cancelled.
 const all=/^atg:([0-9a-f]{16}):([ayn])$/.exec(String(data||''));
 return all?{group:all[1],action:{a:'all',y:'all-confirmed',n:'all-cancelled'}[all[2]]}:null;
}

// Reopen with OTP. It was the RHR's OTP for a locked day (owner, 27 Nov 2026); since 29 Nov 2026 only a Director reopens,
// and every frozen day (owner: "if change has to happen then it is only director who can do it").
// A user who needs to reopen a batch of a frozen day asks with a reason; the Directors of the site (Level 4) get a
// six-digit OTP on Telegram (WhatsApp if Telegram is not connected); the OTP entered reopens the day. The day then waits,
// like a day sent back, for its batch to be reopened, corrected and closed, and climbs the four levels again from Site HR.
export const UNLOCK_REASON_MIN=10;
export function unlockDay(saved,{login,name,at,reason,approvedBy=[],otpId}){
 if(!isFrozenLevel(saved?.level))throw Object.assign(new Error('This day is not frozen.'),{status:409});
 const entry={level:Number(saved.level),action:'unlocked',by:login,name:name||login,at,source:'OTP from a Director',reason,approvedBy,otpId};
 return {...saved,level:1,status:'unlocked',lockedAt:null,corrected:true,sentBack:entry,trail:[...(saved.trail||[]),entry]};
}
export function unlockOtpMessage({site,region,date,dates=[],requestedBy,reason,otp,minutes}){
 const selected=[...new Set((dates.length?dates:[date]).filter(Boolean))].sort();
 const when=selected.length===1?fmtDate(selected[0]):`${selected.length} selected dates: ${selected.map(fmtDate).join(', ')}`;
 return ['🔓 PULSE-II · ATTENDANCE UNLOCK',
  `${requestedBy} asks to unlock ${site} · ${when}${region?` (${region})`:''} to reopen its batches.`,
  `Reason: ${reason}`,'',
  `OTP ${otp}, valid ${minutes} minutes. Only a Director can reopen this day: share it only if it should be reopened. It then goes through Site HR, Office HR, RHR and Directors again.`].join('\n');
}
export function unlockedMessage({site,date,by,reason,directors,noWork=false}){
 return `🔓 <b>${html(site)} · ${html(fmtDate(date))} reopened</b> with the OTP of a Director (${html(directors)}) for ${html(by)}\n<b>Reason:</b> ${html(reason)}\n`
  +(noWork?'The "No work at site" mark is taken away: the batch makers may now create its batches, or Site HR marks it again.':'Reopen the batch, correct it and close it again. The day then starts again at Site HR.');
}
