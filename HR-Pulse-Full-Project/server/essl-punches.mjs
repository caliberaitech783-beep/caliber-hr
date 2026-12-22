/* Attendance punches fetched from eSSL by themselves (22 Dec 2026): the machines send every punch to the eSSL server; a
   small program on the eSSL server PC (docs/essl-agent/Send-EsslPunches.ps1) posts the new ones here every 5 minutes with
   the eSSL key (ESSL_SYNC_KEY, header X-ESSL-Key). They are kept in hr_dat_punches, where the .DAT import keeps its
   punches, so every attendance rule, Rectification, the lock, payroll and Pulse-II read them as before. A punch that
   comes both ways is kept once.

   POST /api/integrations/essl/punches {punches:[{serial,userId,at:'YYYY-MM-DD HH:MM:SS',direction,verify?}]}
     → {ok,received,added,waiting:{machine,locked},skipped:{reason:count}}

   - A punch that cannot be read is counted in `skipped` and left out; it never fails the whole post (the program would
     send the same punches for ever).
   - Punches before ESSL_PUNCHES_FROM are not taken: those dates stay from their .DAT files.
   - A punch of a machine that is not an Active machine of the Machine Master (by serial no.), or of a day that is locked
     (Manual Biometric lock or Rectification › Lock attendance), waits in hr_essl_punch_waiting. Every post takes in the
     waiting punches whose machine is now in the Machine Master and whose day is not locked. A locked day never changes.
   - The punches of a machine and month hang on one hr_dat_imports line ("eSSL auto fetch 2026-12", by eSSL), so Machine
     Master's Last import, Biometric Live and Biometric status see them. */
import {keyMatches} from './attendance.mjs';

export const ESSL_PUNCHES_FROM='2026-12-01',MAX_ESSL_PUNCHES=2000,ESSL_PUNCH_STALE_MINUTES=30,ESSL_ACTOR='eSSL';
export const ESSL_PUNCH_SCHEMA=`
CREATE TABLE IF NOT EXISTS hr_essl_punch_waiting(serial text NOT NULL, biometric_id text NOT NULL, punched_at timestamp NOT NULL, verify text NOT NULL DEFAULT '',
 punch_type text NOT NULL, received_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(serial,biometric_id,punched_at));
CREATE TABLE IF NOT EXISTS hr_essl_punch_state(id boolean PRIMARY KEY DEFAULT true CHECK(id), received_at timestamptz, posts bigint NOT NULL DEFAULT 0,
 received bigint NOT NULL DEFAULT 0, added bigint NOT NULL DEFAULT 0, last_punch timestamp);
`;

const SERIAL=/^[A-Za-z0-9_.-]{1,40}$/,ID=/^[A-Za-z0-9_.-]{1,24}$/,CODE=/^\d{0,3}$/,STAMP=/^(\d{4}-\d{2}-\d{2})[ T]([01]\d|2[0-3]):([0-5]\d):([0-5]\d)(?:\.\d+)?$/;
const fail=(message,status=400)=>Object.assign(new Error(message),{status});
const iso=value=>value?new Date(value).toISOString():null;
const indiaStamp=at=>new Date(at.getTime()+5.5*3600000).toISOString().slice(0,19).replace('T',' ');
const validDay=day=>Number.isFinite(Date.parse(day))&&new Date(day).toISOString().slice(0,10)===day;

/** eSSL's word for the key pressed, as the .DAT file's code: 0 In, 1 Out (4 and 5 are the overtime keys). '' when unreadable. */
export function esslKeyCode(value){
 const text=String(value??'').trim().toLowerCase();
 if(['0','1','4','5'].includes(text))return text;
 if(text==='in'||text==='i'||text==='checkin'||text==='check-in')return '0';
 if(text==='out'||text==='o'||text==='checkout'||text==='check-out')return '1';
 return '';
}

/** What the program posted, read: the punches that can be kept and a count of those that cannot, by reason. */
export function esslPunches(input,at=new Date()){
 const list=input?.punches;
 if(!Array.isArray(list))return {error:'Send {punches:[…]}.'};
 if(list.length>MAX_ESSL_PUNCHES)return {error:`Send up to ${MAX_ESSL_PUNCHES} punches at a time.`};
 const punches=[],skipped={},seen=new Set(),skip=reason=>{skipped[reason]=(skipped[reason]||0)+1;},latest=indiaStamp(new Date(at.getTime()+10*60_000));
 for(const row of list){
  const serial=String(row?.serial??'').trim(),biometricId=String(row?.userId??row?.biometricId??'').trim(),stamp=STAMP.exec(String(row?.at??row?.punchedAt??'').trim());
  const verify=String(row?.verify??'').trim(),punchType=esslKeyCode(row?.direction??row?.punchType);
  if(!SERIAL.test(serial)){skip('no machine serial no.');continue;}
  if(!ID.test(biometricId)){skip('no machine user ID');continue;}
  if(!stamp||!validDay(stamp[1])){skip('time not readable');continue;}
  const punchedAt=`${stamp[1]} ${stamp[2]}:${stamp[3]}:${stamp[4]}`;
  if(punchedAt.slice(0,10)<ESSL_PUNCHES_FROM){skip('before '+ESSL_PUNCHES_FROM);continue;}
  if(punchedAt>latest){skip('time is after now');continue;}
  if(!punchType){skip('no In / Out key');continue;}
  const key=serial.toLowerCase()+'|'+biometricId+'|'+punchedAt;
  if(seen.has(key))continue;
  seen.add(key);
  punches.push({serial:serial.toLowerCase(),biometricId,punchedAt,verify:CODE.test(verify)?verify:'',punchType});
 }
 return {punches,skipped,received:list.length};
}

export function createEsslPunches(pool,{now=()=>new Date(),esslKey=()=>process.env.ESSL_SYNC_KEY}={}){
 let schema=null;
 const ensure=()=>schema??=pool.query(ESSL_PUNCH_SCHEMA).catch(error=>{schema=null;throw error;});
 const tx=async fn=>{const db=await pool.connect();try{await db.query('BEGIN');const out=await fn(db);await db.query('COMMIT');return out;}catch(error){await db.query('ROLLBACK');throw error;}finally{db.release();}};
 // A waiting punch that can be taken in: its machine is an Active machine of the Machine Master and its day is not locked.
 const READY=`SELECT w.serial,w.biometric_id,to_char(w.punched_at,'YYYY-MM-DD HH24:MI:SS') AS at,w.verify,w.punch_type,m.machine_key,m.site_id::text AS site_id,s.name AS site_name,m.machine_no
   FROM hr_essl_punch_waiting w
   JOIN LATERAL (SELECT machine_key,site_id,machine_no FROM hr_dat_machines WHERE deleted_at IS NULL AND active AND serial_no<>'' AND lower(serial_no)=w.serial ORDER BY machine_key LIMIT 1) m ON true
   JOIN hr_records s ON s.id=m.site_id
   WHERE NOT EXISTS(SELECT 1 FROM hr_dat_locks l WHERE l.site_id=m.site_id AND l.day=w.punched_at::date)
     AND NOT EXISTS(SELECT 1 FROM hr_manual_biometric_days d WHERE d.site=s.name AND d.day=w.punched_at::date)
   ORDER BY w.punched_at LIMIT $1`;
 const WAITING=`SELECT count(*) FILTER(WHERE m.machine_key IS NULL)::int AS machine,count(*) FILTER(WHERE m.machine_key IS NOT NULL)::int AS locked
   FROM hr_essl_punch_waiting w LEFT JOIN LATERAL (SELECT machine_key FROM hr_dat_machines WHERE deleted_at IS NULL AND active AND serial_no<>'' AND lower(serial_no)=w.serial LIMIT 1) m ON true`;

 /** Takes in the waiting punches that are ready, a machine and month at a time. Returns how many were new. */
 async function takeIn(db,limit){
  const ready=(await db.query(READY,[limit])).rows;
  if(!ready.length)return 0;
  const groups=new Map();
  for(const row of ready){const key=row.machine_key+'|'+row.at.slice(0,7);if(!groups.has(key))groups.set(key,[]);groups.get(key).push(row);}
  let added=0;
  for(const rows of groups.values()){
   const first=rows[0],fileName='eSSL auto fetch '+first.at.slice(0,7),days=rows.map(row=>row.at.slice(0,10)).sort();
   let id=(await db.query('SELECT id FROM hr_dat_imports WHERE machine_key=$1 AND file_name=$2 AND imported_by=$3 ORDER BY id LIMIT 1',[first.machine_key,fileName,ESSL_ACTOR])).rows[0]?.id;
   if(!id){
    id=(await db.query(`INSERT INTO hr_dat_imports(machine_key,site_id,site_name,file_name,imported_by,finished) VALUES($1,$2,$3,$4,$5,true) RETURNING id`,
     [first.machine_key,first.site_id,first.site_name,fileName,ESSL_ACTOR])).rows[0].id;
    await db.query("INSERT INTO hr_audit(actor,action,kind,record_id,detail) VALUES($1,'ESSL_PUNCH_FETCH_STARTED','attendance',NULL,$2)",
     [ESSL_ACTOR,{site:first.site_name,machineNo:Number(first.machine_no),serial:first.serial,month:first.at.slice(0,7)}]);
   }
   const fresh=(await db.query(`INSERT INTO hr_dat_punches(device_serial,biometric_id,punched_at,verify,punch_type,import_id)
     SELECT $1,x.b,x.t::timestamp,x.v,x.p,$6 FROM unnest($2::text[],$3::text[],$4::text[],$5::text[]) AS x(b,t,v,p)
     ON CONFLICT(device_serial,biometric_id,punched_at) DO NOTHING`,
    [first.machine_key,rows.map(row=>row.biometric_id),rows.map(row=>row.at),rows.map(row=>row.verify),rows.map(row=>row.punch_type),id])).rowCount||0;
   await db.query(`UPDATE hr_dat_imports SET received=received+$2,added=added+$3,from_day=least(from_day,$4::date),to_day=greatest(to_day,$5::date),imported_at=$6 WHERE id=$1`,
    [id,rows.length,fresh,days[0],days.at(-1),now()]);
   await db.query(`DELETE FROM hr_essl_punch_waiting w USING unnest($1::text[],$2::text[],$3::text[]) AS x(s,b,t) WHERE w.serial=x.s AND w.biometric_id=x.b AND w.punched_at=x.t::timestamp`,
    [rows.map(row=>row.serial),rows.map(row=>row.biometric_id),rows.map(row=>row.at)]);
   added+=fresh;
  }
  return added;
 }

 /** One post of the program on the eSSL server PC. */
 async function feed(key,input){
  const expected=esslKey();
  if(typeof expected!=='string'||expected.length<32)throw fail('The eSSL link is not configured in HR Pulse (ESSL_SYNC_KEY).',503);
  if(!keyMatches(expected,key))throw fail('Invalid eSSL key',401);
  const at=now(),read=esslPunches(input,at);
  if(read.error)throw fail(read.error);
  await ensure();
  return tx(async db=>{
   // One post at a time: two at once could both make the month's import line of a machine.
   await db.query("SELECT pg_advisory_xact_lock(hashtext('hr-essl-punches'))");
   const list=read.punches;
   if(list.length)await db.query(`INSERT INTO hr_essl_punch_waiting(serial,biometric_id,punched_at,verify,punch_type,received_at)
     SELECT x.s,x.b,x.t::timestamp,x.v,x.p,$6 FROM unnest($1::text[],$2::text[],$3::text[],$4::text[],$5::text[]) AS x(s,b,t,v,p)
     ON CONFLICT(serial,biometric_id,punched_at) DO NOTHING`,
    [list.map(p=>p.serial),list.map(p=>p.biometricId),list.map(p=>p.punchedAt),list.map(p=>p.verify),list.map(p=>p.punchType),at]);
   // The punches just posted, and any that waited for a machine to be entered or a day to be unlocked.
   const added=await takeIn(db,MAX_ESSL_PUNCHES*3);
   const last=list.reduce((max,p)=>p.punchedAt>max?p.punchedAt:max,'');
   await db.query(`INSERT INTO hr_essl_punch_state(id,received_at,posts,received,added,last_punch) VALUES(true,$1,1,$2,$3,$4::timestamp)
     ON CONFLICT(id) DO UPDATE SET received_at=EXCLUDED.received_at,posts=hr_essl_punch_state.posts+1,received=hr_essl_punch_state.received+EXCLUDED.received,
      added=hr_essl_punch_state.added+EXCLUDED.added,last_punch=GREATEST(hr_essl_punch_state.last_punch,EXCLUDED.last_punch)`,[at,list.length,added,last||null]);
   const waiting=(await db.query(WAITING)).rows[0];
   return {ok:true,receivedAt:iso(at),received:read.received,added,waiting:{machine:waiting.machine,locked:waiting.locked},skipped:read.skipped};
  });
 }

 /** For Biometric Live: when punches last came from eSSL, and how many wait. Null when the tables cannot be read. */
 async function summary(db=pool){
  try{
   await ensure();
   const state=(await db.query(`SELECT received_at,posts::int,added::float8 AS added,to_char(last_punch,'YYYY-MM-DD"T"HH24:MI:SS') AS last_punch FROM hr_essl_punch_state`)).rows[0];
   const waiting=(await db.query(WAITING)).rows[0],serials=(await db.query(`SELECT w.serial,count(*)::int AS n FROM hr_essl_punch_waiting w
     WHERE NOT EXISTS(SELECT 1 FROM hr_dat_machines m WHERE m.deleted_at IS NULL AND m.active AND m.serial_no<>'' AND lower(m.serial_no)=w.serial) GROUP BY w.serial ORDER BY n DESC LIMIT 20`)).rows;
   const at=state?.received_at?new Date(state.received_at):null;
   return {at:iso(at),stale:Boolean(at)&&now()-at>ESSL_PUNCH_STALE_MINUTES*60_000,staleMinutes:ESSL_PUNCH_STALE_MINUTES,from:ESSL_PUNCHES_FROM,added:Number(state?.added)||0,
    lastPunch:state?.last_punch?state.last_punch+'+05:30':null,waiting:{machine:waiting.machine,locked:waiting.locked,serials:serials.map(row=>({serial:row.serial,punches:row.n}))}};
  }catch{return null;}
 }

 return {esslPunchFeed:feed,esslPunchSummary:summary};
}
