// Dashboard › Working now (owner, 3 Dec 2026, on the Dashboard: "also show how many users are working on which site").
// Asked what to count, he chose the logins signed in right now, in both softwares (HR Pulse and Pulse-II).
//  - HR Pulse: every signed-in call notes its login here (hr_working_now), at most once a minute a login. An open
//    HR Pulse tab asks for its configuration every minute, so a login seen in the last 3 minutes has HR Pulse open.
//  - Pulse-II: its own sessions seen in the same 3 minutes, read with the key both servers share
//    (GET /api/integrations/hr/working-now, X-HR-Pulse-Key; MIS_SYNC_KEY here, HR_SYNC_KEY there), at most once in
//    30 seconds. Pulse-II not answering never stops the answer: the count is then HR Pulse's alone and says so.
// One login is one line, under the site Pulse gives it; several sites, every site and no site are groups of their
// own, so the groups add up to the total. A login limited to sites sees its own sites only.
// Nothing here may refuse or slow another request: the note is never waited for and never throws.
import {assignedSites} from './scope.mjs';
import {hrSiteCode,SITE_NAMES} from './mis-site-move.mjs';

export const WORKING_WINDOW_SECONDS=180;
export const NOTE_EVERY_MS=60_000;
export const PULSE_II_EVERY_MS=30_000;
export const WORKING_NOW_SCHEMA=`CREATE TABLE IF NOT EXISTS hr_working_now (
 actor text PRIMARY KEY, name text NOT NULL DEFAULT '', scope text NOT NULL DEFAULT 'none', sites text[] NOT NULL DEFAULT '{}',
 seen_at timestamptz NOT NULL DEFAULT now())`;
export const WORKING_GROUPS={several:'More than one site',all:'All sites',none:'No site given'};
export const HR_PULSE='HR Pulse',PULSE_II='Pulse-II';
const MIS_ORIGIN='https://pulse-ll.cmll.in';
const SITE_MASTER_EVERY_MS=5*60_000;
const SCOPES=['site','several','all','none'];

const text=value=>value===null||value===undefined?'':String(value).trim();
const clean=(value,max)=>text(value).replace(/[\u0000-\u001f\u007f]+/g,' ').slice(0,max);
const lower=value=>text(value).toLowerCase();

// Where Pulse places a login: one site, several, every site or none (scope.mjs reads the same field for access).
export function placeOf(profile){
 let scope;
 try{scope=assignedSites(profile||{});}catch{return {scope:'none',sites:[]};}
 if(scope===null)return {scope:'all',sites:[]};
 const raw=profile?.permissions?.site;
 const values=(Array.isArray(raw)?raw:[raw]).flatMap(value=>text(value).split('|')).map(value=>clean(value,80)).filter(Boolean);
 const sites=values.filter((value,index)=>values.findIndex(other=>other.toLowerCase()===value.toLowerCase())===index).slice(0,40);
 return sites.length>1?{scope:'several',sites}:sites.length?{scope:'site',sites}:{scope:'none',sites:[]};
}

// One site, however it is written. The seven mines go by HR's Site Master code (hrSiteCode reads Pulse-II's and
// HR's spellings alike); any other place by its name in small letters, "OC" read as "OB".
const plainKey=name=>lower(name).replace(/\(\s*2nd\s*\)/g,' 2nd').replace(/[^a-z0-9]+/g,' ').replace(/\boc\b/g,'ob').trim();
export function siteReader(masters=[]){
 const byAny=new Map(),byCode=new Map();
 for(const master of masters){
  if(text(master.code))byCode.set(text(master.code),master);
  for(const value of [master.id,master.code,master.name])if(text(value))byAny.set(lower(value),master);
 }
 return value=>{
  const code=hrSiteCode(value),master=byAny.get(lower(value))||byCode.get(code);
  if(master)return {key:'site:'+text(master.code),name:text(master.name)||clean(value,80)};
  if(code)return {key:'site:'+code,name:SITE_NAMES[code]};
  return {key:'name:'+plainKey(value),name:clean(value,80)};
 };
}

// What Pulse-II sends for a login. Anything that is not a login line is dropped.
export function readPulseIILogins(result){
 const list=Array.isArray(result?.logins)?result.logins:[];
 const out=[];
 for(const line of list.slice(0,2000)){
  const login=lower(clean(line?.login,80))||lower(clean(line?.name,80));
  if(!login)continue;
  const sites=(Array.isArray(line?.sites)?line.sites:[]).map(value=>clean(value,80)).filter(Boolean).slice(0,40);
  const scope=SCOPES.includes(line?.scope)?line.scope:sites.length>1?'several':sites.length?'site':'none';
  const seen=new Date(line?.lastSeenAt||0);
  out.push({login,name:clean(line?.name,80)||login,scope,sites,place:clean(line?.place,120),seenAt:Number.isNaN(seen.getTime())?null:seen.toISOString()});
 }
 return out;
}

/* The answer for one login. present: HR Pulse's lines {actor,name,scope,sites,seen_at}; pulse: Pulse-II's lines from
   readPulseIILogins (or null when it did not answer); read: siteReader(); me: the asking login's profile. */
export function workingGroups({present=[],pulse=null,read=siteReader(),me={}}={}){
 const people=new Map();
 const placed=(scope,sites,place='')=>{
  const found=[...new Map(sites.map(site=>read(site)).filter(site=>site.key.length>5).map(site=>[site.key,site])).values()];
  if(scope==='all')return {scope:'all',sites:[],place:''};
  if(found.length===1)return {scope:'site',sites:found,place:''};
  if(found.length>1)return {scope:'several',sites:found,place:''};
  return scope==='several'&&place?{scope:'several',sites:[],place}:{scope:'none',sites:[],place:''};
 };
 for(const row of present){
  const login=lower(row.actor);if(!login)continue;
  people.set(login,{login,name:text(row.name)||login,...placed(row.scope,Array.isArray(row.sites)?row.sites:[]),software:[HR_PULSE],seenAt:row.seen_at?new Date(row.seen_at).toISOString():null});
 }
 for(const line of pulse||[]){
  const before=people.get(line.login);
  if(before){
   before.software=[HR_PULSE,PULSE_II];
   if(line.seenAt&&(!before.seenAt||line.seenAt>before.seenAt))before.seenAt=line.seenAt;
  }else people.set(line.login,{login:line.login,name:line.name,...placed(line.scope,line.sites,line.place),software:[PULSE_II],seenAt:line.seenAt});
 }
 // A login limited to sites sees those sites only: the logins of one of its sites, and a login whose every site is one of its own.
 const mine=placeOf(me),everySite=mine.scope==='all',own=new Set(mine.sites.map(site=>read(site).key)),myLogin=lower(me?.actor);
 const shown=[...people.values()].filter(person=>everySite||person.login===myLogin||
  (person.sites.length>0&&person.sites.every(site=>own.has(site.key))));
 const groups=new Map();
 for(const person of shown){
  const single=person.scope==='site';
  const key=single?person.sites[0].key:person.scope,site=single?person.sites[0].name:WORKING_GROUPS[person.scope];
  if(!groups.has(key))groups.set(key,{key,site,kind:person.scope,count:0,logins:[]});
  const group=groups.get(key);
  group.count++;
  group.logins.push({name:person.name,login:person.login,software:person.software,seenAt:person.seenAt,
   ...(person.scope==='several'?{sites:person.sites.length?person.sites.map(site=>site.name):[person.place]}:{})});
 }
 const order=kind=>SCOPES.indexOf(kind);
 const list=[...groups.values()].sort((a,b)=>order(a.kind)-order(b.kind)||b.count-a.count||a.site.localeCompare(b.site));
 for(const group of list)group.logins.sort((a,b)=>a.name.localeCompare(b.name)||a.login.localeCompare(b.login));
 return {total:shown.length,groups:list,everySite};
}

export function createWorkingNow(pool,{request=fetch,key=()=>process.env.MIS_SYNC_KEY,origin=MIS_ORIGIN,now=Date.now,log=console.error}={}){
 let schema=null;
 const ensure=()=>schema??=pool.query(WORKING_NOW_SCHEMA).catch(error=>{schema=null;throw error;});
 const noted=new Map();
 let masters={at:-Infinity,rows:[]},pulse={at:-Infinity,value:null},reading=null;

 // Called for every signed-in request, never waited for. A failure only means this login is noted a minute later.
 function noteWorking(profile){
  try{
   const actor=lower(clean(profile?.actor,80));
   if(!actor)return;
   const at=now();
   if(at-(noted.get(actor)??-Infinity)<NOTE_EVERY_MS)return;
   if(noted.size>5000)noted.clear();
   noted.set(actor,at);
   const place=placeOf(profile);
   void ensure().then(()=>pool.query(`INSERT INTO hr_working_now(actor,name,scope,sites,seen_at) VALUES($1,$2,$3,$4,now())
     ON CONFLICT(actor) DO UPDATE SET name=EXCLUDED.name,scope=EXCLUDED.scope,sites=EXCLUDED.sites,seen_at=now()`,
    [actor,clean(profile?.name,80)||actor,place.scope,place.sites])).catch(()=>{noted.delete(actor);});
  }catch{/* a note must never fail the request */}
 }

 async function siteMasters(){
  if(now()-masters.at<SITE_MASTER_EVERY_MS)return masters.rows;
  const rows=(await pool.query("SELECT id::text AS id,code,name FROM hr_records WHERE kind='sites'")).rows;
  masters={at:now(),rows};
  return rows;
 }

 // Pulse-II's list, kept for 30 seconds whether it answered or not, and asked once however many logins are waiting.
 async function pulseII(){
  if(now()-pulse.at<PULSE_II_EVERY_MS)return pulse.value;
  return reading??=(async()=>{
   let value={ok:false,logins:null};
   try{
    const secret=key();
    if(typeof secret==='string'&&secret.length>=32){
     const response=await request(new URL('/api/integrations/hr/working-now',origin),{headers:{'X-HR-Pulse-Key':secret,Accept:'application/json'},redirect:'error',signal:AbortSignal.timeout(4000)});
     if(response.ok)value={ok:true,logins:readPulseIILogins(await response.json())};
     else if(response.status!==404)log('Working now: Pulse-II answered '+response.status);
    }
   }catch{/* not counted this time */}
   pulse={at:now(),value};
   reading=null;
   return value;
  })();
 }

 async function workingNow(profile){
  await ensure();
  const [present,sites,mis]=await Promise.all([
   pool.query('SELECT actor,name,scope,sites,seen_at FROM hr_working_now WHERE seen_at>now()-make_interval(secs=>$1)',[WORKING_WINDOW_SECONDS]).then(result=>result.rows),
   siteMasters(),pulseII()]);
  // The asking login is signed in now, whether or not its own note has been written yet.
  const actor=lower(profile?.actor);
  if(actor&&!present.some(row=>lower(row.actor)===actor)){
   const place=placeOf(profile);
   present.push({actor,name:clean(profile?.name,80)||actor,scope:place.scope,sites:place.sites,seen_at:new Date(now())});
  }
  return {asOf:new Date(now()).toISOString(),withinMinutes:WORKING_WINDOW_SECONDS/60,pulseII:Boolean(mis?.ok),
   ...workingGroups({present,pulse:mis?.ok?mis.logins:null,read:siteReader(sites),me:profile})};
 }

 return {noteWorking,workingNow};
}
