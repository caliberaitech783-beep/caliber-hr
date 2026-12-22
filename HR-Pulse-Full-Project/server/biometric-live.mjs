// Serial No. 3 of the Dashboard, "Biometric Live" (owner, 21 Dec 2026). The rules and his words are in
// biometric-live-rules.mjs; this file is the door for the machines, the minute count, the watch that tells on the
// CALIBER HR bot, and what the screen reads and saves.
//
//  - The door (/iclock/…): a machine of the Machine Master (hr_dat_machines, by its serial no.) calling in is noted as
//    in touch. NOTHING ELSE is taken: no punch, no user, no log. Attendance stays the .DAT import, as since 28 Nov 2026.
//    The machine is told to send nothing; whatever it still sends is thrown away unread. A serial no. the Machine Master
//    does not know is answered the same way and only listed (so HR can see a machine that calls but is not entered).
//  - The count: once a minute one server writes, for every machine that has ever called, one counted minute in the
//    India hour, in touch or not (hr_bio_live_hours). Minutes HR Pulse itself was not running are simply not counted,
//    so they show grey, never red.
//  - The watch, in the same minute: a site whose every connected machine is silent for 15 minutes gets an outage line;
//    at 2 hours the alert goes, then a reminder every 2 hours; back for 10 minutes, "live again". Each once: the state
//    is in the outage line, so a restart or a release repeats nothing.
//  - It never changes a machine, an import, a punch or attendance.
//  - From the eSSL server (owner, 21 Dec 2026, "auto update in hr pulse all devices as per the essl app"): the machines
//    call eSSL, not this door. A small program on the eSSL server PC (docs/essl-agent) posts eSSL's device list every
//    minute to /api/integrations/essl/devices with its own key (ESSL_SYNC_KEY). Each device's last contact is written
//    on its machine of the Machine Master, by serial no.; a device the Machine Master does not hold is only listed.
//    When the list stops coming for 5 minutes nothing is counted or judged: the screen says so, no machine turns red.
//  - One machine silent while others of its site are in touch gets an outage line of its own (machine_key): the Site
//    HR alone is told at 2 hours, then once a day. The month's scorecard counts whole-site outages only.
//  - The connection steps of the first build are gone: the machines stay pointed at eSSL.
import {queueTelegram} from './telegram.mjs';
import {siteIds} from './scope.mjs';
import {keyMatches} from './attendance.mjs';
import {SITE_HR_LABEL} from './site-staff-routing.mjs';
import {LIVE_WITHIN_SECONDS,OPEN_AFTER_MINUTES,BACK_STEADY_MINUTES,RESUME_GRACE_MINUTES,ALERT_EVERY_MINUTES,ANSWER_HOURS,HEADS,SENIOR_LOGINS,STATUS_LABEL,ANSWER_LABEL,
 siteStatus,hourCell,systemFinding,partlyReason,alertsDue,alertText,liveText,answerState,countedHead,checkReason,checkDecision,scorecard,mayConfirm,extraLogins,headLabel,
 indiaTime,indiaDay,duration,lower,FEED_STALE_MINUTES,machineFinding,machineAlertsDue,machineAlertText,machineLiveText,esslDevices} from './biometric-live-rules.mjs';

export const BIO_LIVE_SCHEMA=`
CREATE TABLE IF NOT EXISTS hr_bio_live_contacts(machine_key text PRIMARY KEY, first_contact timestamptz NOT NULL, last_contact timestamptz NOT NULL, contacts bigint NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS hr_bio_live_unknown(serial text PRIMARY KEY, first_seen timestamptz NOT NULL, last_seen timestamptz NOT NULL, hits bigint NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS hr_bio_live_hours(machine_key text NOT NULL, hour timestamp NOT NULL, ticks integer NOT NULL DEFAULT 0, live integer NOT NULL DEFAULT 0, PRIMARY KEY(machine_key,hour));
CREATE INDEX IF NOT EXISTS hr_bio_live_hours_hour ON hr_bio_live_hours(hour);
CREATE TABLE IF NOT EXISTS hr_bio_live_state(id boolean PRIMARY KEY DEFAULT true CHECK(id), last_tick timestamptz, resumed_at timestamptz, counting_since timestamptz);
CREATE TABLE IF NOT EXISTS hr_bio_live_outages(
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, site_id uuid NOT NULL, site_name text NOT NULL DEFAULT '',
 started_at timestamptz NOT NULL, opened_at timestamptz NOT NULL, back_at timestamptz, ended_at timestamptz,
 alerts integer NOT NULL DEFAULT 0, last_alert_at timestamptz, machines jsonb NOT NULL DEFAULT '[]',
 system_head text NOT NULL DEFAULT 'unknown', system_proof text NOT NULL DEFAULT 'likely', system_reason text NOT NULL DEFAULT '',
 ack_by text, ack_at timestamptz, site_head text, site_reason text, site_by text, site_at timestamptz,
 decision text, final_head text, delay_head text, decided_by text, decided_at timestamptz, decision_remark text);
CREATE UNIQUE INDEX IF NOT EXISTS hr_bio_live_outages_open ON hr_bio_live_outages(site_id) WHERE ended_at IS NULL;
CREATE INDEX IF NOT EXISTS hr_bio_live_outages_started ON hr_bio_live_outages(started_at);
CREATE TABLE IF NOT EXISTS hr_bio_live_log(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, outage_id bigint NOT NULL, at timestamptz NOT NULL, what text NOT NULL, detail text NOT NULL DEFAULT '');
CREATE INDEX IF NOT EXISTS hr_bio_live_log_outage ON hr_bio_live_log(outage_id,id);
CREATE TABLE IF NOT EXISTS hr_bio_live_connect(site_id uuid PRIMARY KEY, sent_at timestamptz NOT NULL, sent_to jsonb NOT NULL DEFAULT '[]', missing jsonb NOT NULL DEFAULT '[]', sent_by text NOT NULL DEFAULT 'system', times integer NOT NULL DEFAULT 1);
ALTER TABLE hr_bio_live_connect ADD COLUMN IF NOT EXISTS forward_to jsonb NOT NULL DEFAULT '[]';
ALTER TABLE hr_bio_live_contacts ADD COLUMN IF NOT EXISTS essl_name text NOT NULL DEFAULT '';
ALTER TABLE hr_bio_live_unknown ADD COLUMN IF NOT EXISTS name text NOT NULL DEFAULT '';
ALTER TABLE hr_bio_live_unknown ADD COLUMN IF NOT EXISTS last_ping timestamptz;
ALTER TABLE hr_bio_live_state ADD COLUMN IF NOT EXISTS feed_at timestamptz;
ALTER TABLE hr_bio_live_state ADD COLUMN IF NOT EXISTS feed_devices integer NOT NULL DEFAULT 0;
ALTER TABLE hr_bio_live_outages ADD COLUMN IF NOT EXISTS machine_key text;
DROP INDEX IF EXISTS hr_bio_live_outages_open;
CREATE UNIQUE INDEX IF NOT EXISTS hr_bio_live_outages_open_one ON hr_bio_live_outages(site_id,(COALESCE(machine_key,''))) WHERE ended_at IS NULL;`;

const SERIAL=/^[A-Za-z0-9_.-]{1,40}$/;
/** A machine's call is written at most this often; the calls come every few seconds. */
export const TOUCH_EVERY_MS=30_000;
export const UNKNOWN_KEPT=300;
export const SCREEN_URL='https://hrpulse.cmll.in/';
/** What the machine is told at its hand-shake: send nothing (no attendance log, no user, no photo), ask again every 30 seconds. */
export const handshake=serial=>[`GET OPTION FROM: ${serial}`,'ErrorDelay=60','Delay=30','TransTimes=00:00;14:05','TransInterval=1','TransFlag=0000000000','Realtime=0','Encrypt=None'].join('\n')+'\n';

const fail=(message,status=400)=>Object.assign(new Error(message),{status});
const iso=value=>value?new Date(value).toISOString():null;
const validDay=value=>/^\d{4}-\d{2}-\d{2}$/.test(value)&&!Number.isNaN(Date.parse(value))&&new Date(Date.parse(value)).toISOString().slice(0,10)===value;
const addDays=(day,n)=>new Date(Date.parse(day)+n*86400000).toISOString().slice(0,10);

/** Virat Singh's login is written two ways (viratsing, viratsingh): the spelling that is not his login is not reported as missing. */
const oneSpelling=(missing,linked)=>missing.filter(login=>!login.startsWith('viratsing')||(!linked.some(other=>other.startsWith('viratsing'))&&login==='viratsingh'));
const outageView=row=>({id:Number(row.id),siteId:String(row.site_id),site:row.site_name,machineKey:row.machine_key||'',machine:row.machine_key?(Array.isArray(row.machines)&&row.machines[0])||'':'',startedAt:iso(row.started_at),openedAt:iso(row.opened_at),backAt:iso(row.back_at),endedAt:iso(row.ended_at),
 alerts:Number(row.alerts)||0,lastAlertAt:iso(row.last_alert_at),machines:Array.isArray(row.machines)?row.machines:[],
 systemHead:row.system_head,systemProof:row.system_proof,systemReason:row.system_reason,ackBy:row.ack_by||'',ackAt:iso(row.ack_at),
 siteHead:row.site_head||'',siteReason:row.site_reason||'',siteBy:row.site_by||'',siteAt:iso(row.site_at),
 decision:row.decision||'',finalHead:row.final_head||'',delayHead:row.delay_head||'',decidedBy:row.decided_by||'',decidedAt:iso(row.decided_at),decisionRemark:row.decision_remark||''});

export function createBiometricLive(pool,{queue=queueTelegram,now=()=>new Date(),log=console.error,extra=()=>process.env.BIO_LIVE_EXTRA_LOGINS,esslKey=()=>process.env.ESSL_SYNC_KEY,punchSummary=async()=>null}={}){
 let schema=null;
 const ensure=()=>schema??=pool.query(BIO_LIVE_SCHEMA).catch(error=>{schema=null;throw error;});
 const one=async fn=>{const db=await pool.connect();try{return await fn(db);}finally{db.release();}};
 const tx=fn=>one(async db=>{await db.query('BEGIN');try{const out=await fn(db);await db.query('COMMIT');return out;}catch(error){await db.query('ROLLBACK');throw error;}});
 const touched=new Map(),unknownSeen=new Map();

 // ---- The door ----
 /** One call of a machine: {text} is the plain reply (always 200, as the machines expect). Never throws. */
 async function machine(method,path,params){
  const serial=String(params.get('SN')||'').trim(),action=String(path).replace(/^\/iclock\//,'').replace(/\.aspx$/,'');
  const reply={text:action==='cdata'&&method==='GET'&&SERIAL.test(serial)?handshake(serial):'OK'};
  if(!SERIAL.test(serial))return reply;
  try{
   const key=serial.toLowerCase(),at=now(),last=touched.get(key);
   if(last&&at-last.at<TOUCH_EVERY_MS)return reply;
   if(unknownSeen.has(key)&&at-unknownSeen.get(key)<5*60_000)return reply;
   await ensure();
   const known=(await pool.query(`INSERT INTO hr_bio_live_contacts(machine_key,first_contact,last_contact)
     SELECT m.machine_key,$2,$2 FROM hr_dat_machines m WHERE m.deleted_at IS NULL AND m.active AND m.serial_no<>'' AND lower(m.serial_no)=$1 ORDER BY m.machine_key LIMIT 1
     ON CONFLICT(machine_key) DO UPDATE SET last_contact=GREATEST(hr_bio_live_contacts.last_contact,EXCLUDED.last_contact),contacts=hr_bio_live_contacts.contacts+1 RETURNING machine_key`,[key,at])).rowCount>0;
   if(known){if(touched.size>5000)touched.clear();touched.set(key,{at});unknownSeen.delete(key);return reply;}
   // Not in the Machine Master: listed for HR, a bounded list (the door has no key, anyone can call it).
   if(unknownSeen.size>2000)unknownSeen.clear();
   unknownSeen.set(key,at);
   await pool.query(`INSERT INTO hr_bio_live_unknown(serial,first_seen,last_seen) SELECT $1,$2,$2 WHERE (SELECT count(*) FROM hr_bio_live_unknown)<$3 OR EXISTS(SELECT 1 FROM hr_bio_live_unknown WHERE serial=$1)
     ON CONFLICT(serial) DO UPDATE SET last_seen=EXCLUDED.last_seen,hits=hr_bio_live_unknown.hits+1`,[serial.slice(0,40),at,UNKNOWN_KEPT]);
  }catch(error){log('Biometric Live: a machine call could not be noted: '+(error?.message||error));}
  return reply;
 }

 // ---- The list from the eSSL server PC ----
 /** One post of the program on the eSSL server PC: every device with how long ago eSSL heard from it. */
 async function feed(key,input){
  const expected=esslKey();
  if(typeof expected!=='string'||expected.length<32)throw fail('The eSSL link is not configured in HR Pulse (ESSL_SYNC_KEY).',503);
  if(!keyMatches(expected,key))throw fail('Invalid eSSL key',401);
  const at=now(),read=esslDevices(input,at);
  if(read.error)throw fail(read.error);
  await ensure();
  return tx(async db=>{
   const keys=read.devices.map(device=>device.key);
   const known=new Set((await db.query(`SELECT lower(serial_no) AS serial FROM hr_dat_machines WHERE deleted_at IS NULL AND active AND serial_no<>'' AND lower(serial_no)=ANY($1)`,[keys])).rows.map(row=>row.serial));
   const mine=read.devices.filter(device=>known.has(device.key)),heard=mine.filter(device=>device.lastContact),others=read.devices.filter(device=>!known.has(device.key));
   if(heard.length)await db.query(`INSERT INTO hr_bio_live_contacts(machine_key,first_contact,last_contact,essl_name)
     SELECT DISTINCT ON(m.machine_key) m.machine_key,d.at,d.at,d.name FROM unnest($1::text[],$2::timestamptz[],$3::text[]) AS d(serial,at,name)
      JOIN hr_dat_machines m ON m.deleted_at IS NULL AND m.active AND m.serial_no<>'' AND lower(m.serial_no)=d.serial ORDER BY m.machine_key,d.at DESC
     ON CONFLICT(machine_key) DO UPDATE SET last_contact=GREATEST(hr_bio_live_contacts.last_contact,EXCLUDED.last_contact),essl_name=EXCLUDED.essl_name,contacts=hr_bio_live_contacts.contacts+1`,
    [heard.map(device=>device.key),heard.map(device=>device.lastContact),heard.map(device=>device.name)]);
   if(known.size)await db.query('DELETE FROM hr_bio_live_unknown WHERE lower(serial)=ANY($1)',[[...known]]);
   if(others.length)await db.query(`INSERT INTO hr_bio_live_unknown(serial,first_seen,last_seen,name,last_ping)
     SELECT d.serial,$4,$4,d.name,d.at FROM unnest($1::text[],$2::timestamptz[],$3::text[]) AS d(serial,at,name)
     ON CONFLICT(serial) DO UPDATE SET last_seen=EXCLUDED.last_seen,name=EXCLUDED.name,last_ping=EXCLUDED.last_ping,hits=hr_bio_live_unknown.hits+1`,
    [others.map(device=>device.serial),others.map(device=>device.lastContact),others.map(device=>device.name),at]);
   await db.query(`INSERT INTO hr_bio_live_state(id,feed_at,feed_devices) VALUES(true,$1,$2) ON CONFLICT(id) DO UPDATE SET feed_at=EXCLUDED.feed_at,feed_devices=EXCLUDED.feed_devices`,[at,read.devices.length]);
   return {ok:true,receivedAt:iso(at),devices:read.devices.length,matched:mine.length,notInMachineMaster:others.map(device=>device.serial)};
  });
 }

 // ---- Reading the machines ----
 const machinesOf=async(db,scope)=>(await db.query(`SELECT m.machine_key AS key,m.machine_no AS no,m.name,m.location,m.serial_no AS serial,m.site_id::text AS "siteId",s.name AS site,s.code,
    c.first_contact AS "firstContact",c.last_contact AS "lastContact",COALESCE(c.essl_name,'') AS "esslName"
   FROM hr_dat_machines m JOIN hr_records s ON s.id=m.site_id LEFT JOIN hr_bio_live_contacts c ON c.machine_key=m.machine_key
   WHERE m.deleted_at IS NULL AND m.active AND ($1::uuid[] IS NULL OR m.site_id=ANY($1::uuid[])) ORDER BY s.name,m.machine_no`,[scope])).rows;
 const bySite=machines=>{const sites=new Map();for(const machine of machines){if(!sites.has(machine.siteId))sites.set(machine.siteId,{id:machine.siteId,name:machine.site,code:machine.code,machines:[]});sites.get(machine.siteId).machines.push(machine);}return [...sites.values()];};
 const label=machine=>machine.name||machine.location||`Machine ${machine.no}`;

 async function siteHrOf(db,code){
  const steps=(await db.query(`SELECT data FROM hr_records WHERE kind='joiningHierarchies' AND code=$1`,[code])).rows[0]?.data?.steps||[];
  return [...new Set((steps.find(step=>step.label===SITE_HR_LABEL)?.approvers||[]).map(lower).filter(Boolean))];
 }
 /** Only logins that have a Telegram account are queued: a message for anyone else would wait in the outbox for ever. */
 async function linkedOf(db,logins){
  const wanted=[...new Set(logins.map(lower).filter(Boolean))];
  if(!wanted.length)return {linked:[],missing:[]};
  const found=new Set((await db.query('SELECT lower(actor) AS actor FROM hr_telegram_accounts WHERE lower(actor)=ANY($1)',[wanted])).rows.map(row=>row.actor));
  return {linked:wanted.filter(login=>found.has(login)),missing:wanted.filter(login=>!found.has(login))};
 }
 const seniors=()=>[...new Set([...SENIOR_LOGINS,...extraLogins(extra())])];
 const note=(db,id,at,what,detail='')=>db.query('INSERT INTO hr_bio_live_log(outage_id,at,what,detail) VALUES($1,$2,$3,$4)',[id,at,what,String(detail).slice(0,900)]);

 async function tell(db,outage,site,at,text,key,withAck,siteOnly=false){
  const siteHr=await siteHrOf(db,site.code),hr=await linkedOf(db,siteHr),top=siteOnly?{linked:[],missing:[]}:await linkedOf(db,seniors().filter(login=>!siteHr.includes(login)));
  const open=[{text:'Open Biometric Live',url:SCREEN_URL}];
  if(hr.linked.length)await queue(db,key,hr.linked,text,'mt',{inline_keyboard:withAck?[[{text:'👍 I am on it',callback_data:`bl:ack:${outage.id}`}],open]:[open]});
  if(top.linked.length)await queue(db,key,top.linked,text,'mt',{inline_keyboard:[open]});
  const missing=oneSpelling([...hr.missing,...top.missing],[...hr.linked,...top.linked]);
  return {sent:[...hr.linked,...top.linked],missing,siteHr};
 }

 // ---- The minute: count, then watch ----
 /** Called every minute by every server; only one of them does the minute. */
 async function tick(){
  await ensure();
  const at=now();
  return tx(async db=>{
   const state=(await db.query(`INSERT INTO hr_bio_live_state(id,last_tick,resumed_at,counting_since) VALUES(true,$1,$1,$1)
     ON CONFLICT(id) DO UPDATE SET resumed_at=CASE WHEN hr_bio_live_state.last_tick IS NULL OR hr_bio_live_state.last_tick<$1::timestamptz-make_interval(mins=>$2) THEN $1 ELSE hr_bio_live_state.resumed_at END,last_tick=$1
     WHERE hr_bio_live_state.last_tick IS NULL OR hr_bio_live_state.last_tick<$1::timestamptz-interval '45 seconds' RETURNING resumed_at,feed_at`,[at,RESUME_GRACE_MINUTES])).rows[0];
   if(!state)return {done:false};
   // The eSSL list has stopped coming: what we hold is old because of the link, not the machines. Nothing is counted (grey) or judged.
   if(state.feed_at&&at-new Date(state.feed_at)>FEED_STALE_MINUTES*60_000)return {done:true,watched:false,feed:'stale'};
   await db.query(`INSERT INTO hr_bio_live_hours(machine_key,hour,ticks,live)
     SELECT c.machine_key,date_trunc('hour',$1::timestamptz AT TIME ZONE 'Asia/Kolkata'),1,(c.last_contact>$1::timestamptz-make_interval(secs=>$2))::int
     FROM hr_bio_live_contacts c JOIN hr_dat_machines m ON m.machine_key=c.machine_key WHERE m.deleted_at IS NULL AND m.active
     ON CONFLICT(machine_key,hour) DO UPDATE SET ticks=hr_bio_live_hours.ticks+1,live=hr_bio_live_hours.live+EXCLUDED.live`,[at,LIVE_WITHIN_SECONDS]);
   // HR Pulse itself was not running: the machines' last calls are old because of us. Nothing is judged yet.
   if(at-new Date(state.resumed_at)<RESUME_GRACE_MINUTES*60_000)return {done:true,watched:false};
   const sites=bySite(await machinesOf(db,null)).map(site=>({...site,...siteStatus(site.machines,at)}));
   const openRows=(await db.query('SELECT * FROM hr_bio_live_outages WHERE ended_at IS NULL FOR UPDATE')).rows;
   const open=new Map(openRows.filter(row=>!row.machine_key).map(row=>[String(row.site_id),row])),machineOpen=new Map(openRows.filter(row=>row.machine_key).map(row=>[row.machine_key,row]));
   const out={done:true,watched:true,opened:0,alerts:0,closed:0};
   for(const site of sites){
    const row=open.get(site.id);
    if(!row){
     if(site.status!=='down'||site.silentMinutes<OPEN_AFTER_MINUTES)continue;
     const finding=systemFinding(site,sites.filter(other=>other.id!==site.id));
     const made=(await db.query(`INSERT INTO hr_bio_live_outages(site_id,site_name,started_at,opened_at,machines,system_head,system_proof,system_reason) VALUES($1,$2,$3,$4,$5,$6,$7,$8)
       ON CONFLICT DO NOTHING RETURNING id`,[site.id,site.name,site.lastContact,at,JSON.stringify(site.machines.filter(m=>m.state==='silent').map(label)),finding.head,finding.proof,finding.reason])).rows[0];
     if(made){await note(db,made.id,at,'opened',`Silent since ${indiaTime(site.lastContact)}. ${finding.reason}`);out.opened++;}
     continue;
    }
    const outage=outageView(row);
    if(site.status==='down'||site.status==='awaiting'||site.status==='none'){
     if(site.status!=='down'){ // its machines left the Machine Master: nothing can be watched any more
      await db.query('UPDATE hr_bio_live_outages SET ended_at=$2,back_at=$2 WHERE id=$1',[outage.id,at]);await note(db,outage.id,at,'closed','The site has no connected machine in the Machine Master any more.');out.closed++;continue;
     }
     if(outage.backAt){await db.query('UPDATE hr_bio_live_outages SET back_at=NULL WHERE id=$1',[outage.id]);await note(db,outage.id,at,'silent-again','Came back for a few minutes and went silent again.');}
     const due=alertsDue(outage.startedAt,at);
     if(due>outage.alerts){
      const text=alertText({site:site.name,startedAt:outage.startedAt,now:at,machines:outage.machines,reason:outage.systemReason,number:due,ackBy:outage.ackBy});
      const told=await tell(db,outage,site,at,text,`bio-live:${outage.id}:a${due}`,!outage.ackAt);
      await db.query('UPDATE hr_bio_live_outages SET alerts=$2,last_alert_at=$3 WHERE id=$1',[outage.id,due,at]);
      await note(db,outage.id,at,due<=1?'alert':`reminder ${due-1}`,`To ${told.sent.join(', ')||'nobody'}${told.missing.length?`. Not on the CALIBER HR bot: ${told.missing.join(', ')}`:''}${told.siteHr.length?'':'. No Site HR is set for this site in Approval Master › Hierarchy'}`);
      out.alerts++;
     }
     continue;
    }
    // Some machine of the site is in touch again.
    if(!outage.backAt){await db.query('UPDATE hr_bio_live_outages SET back_at=$2 WHERE id=$1',[outage.id,at]);continue;}
    if(at-new Date(outage.backAt)<BACK_STEADY_MINUTES*60_000)continue;
    await db.query('UPDATE hr_bio_live_outages SET ended_at=back_at WHERE id=$1',[outage.id]);
    if(outage.alerts>0){
     const told=await tell(db,outage,site,at,liveText({site:site.name,startedAt:outage.startedAt,endedAt:outage.backAt,alerts:outage.alerts}),`bio-live:${outage.id}:live`,false);
     await note(db,outage.id,at,'live-again',`To ${told.sent.join(', ')||'nobody'}`);
    }else await note(db,outage.id,at,'live-again','Back before the 2-hour alert: nobody was told.');
    out.closed++;
   }
   // One machine silent while the site's other machines are in touch: its own line, told to the Site HR only.
   const all=new Map();for(const site of sites)for(const machine of site.machines)all.set(machine.key,{machine,site});
   for(const [key,row] of machineOpen){
    const hit=all.get(key),outage=outageView(row);
    if(!hit||(hit.machine.state!=='silent'&&hit.machine.state!=='live')){
     await db.query('UPDATE hr_bio_live_outages SET ended_at=$2,back_at=$2 WHERE id=$1',[outage.id,at]);await note(db,outage.id,at,'closed','The machine is not in the Machine Master any more.');out.closed++;continue;
    }
    const {machine,site}=hit;
    if(machine.state==='silent'){
     if(outage.backAt){await db.query('UPDATE hr_bio_live_outages SET back_at=NULL WHERE id=$1',[outage.id]);await note(db,outage.id,at,'silent-again','Came back for a few minutes and went silent again.');}
     const due=machineAlertsDue(outage.startedAt,at);
     // While the whole site is down its own alert goes; the machine's waits.
     if(site.status==='partly'&&due>outage.alerts){
      const text=machineAlertText({site:site.name,machine:label(machine),serial:machine.serial,startedAt:outage.startedAt,now:at,reason:outage.systemReason,number:due,ackBy:outage.ackBy});
      const told=await tell(db,outage,site,at,text,`bio-live:${outage.id}:a${due}`,!outage.ackAt,true);
      await db.query('UPDATE hr_bio_live_outages SET alerts=$2,last_alert_at=$3 WHERE id=$1',[outage.id,due,at]);
      await note(db,outage.id,at,due<=1?'alert':`reminder ${due-1}`,`To ${told.sent.join(', ')||'nobody'}${told.missing.length?`. Not on the CALIBER HR bot: ${told.missing.join(', ')}`:''}${told.siteHr.length?'':'. No Site HR is set for this site in Approval Master › Hierarchy'}`);
      out.alerts++;
     }
     continue;
    }
    if(!outage.backAt){await db.query('UPDATE hr_bio_live_outages SET back_at=$2 WHERE id=$1',[outage.id,at]);continue;}
    if(at-new Date(outage.backAt)<BACK_STEADY_MINUTES*60_000)continue;
    await db.query('UPDATE hr_bio_live_outages SET ended_at=back_at WHERE id=$1',[outage.id]);
    if(outage.alerts>0){
     const told=await tell(db,outage,site,at,machineLiveText({site:site.name,machine:label(machine),startedAt:outage.startedAt,endedAt:outage.backAt}),`bio-live:${outage.id}:live`,false,true);
     await note(db,outage.id,at,'live-again',`To ${told.sent.join(', ')||'nobody'}`);
    }else await note(db,outage.id,at,'live-again','Back before the 2-hour alert: nobody was told.');
    out.closed++;
   }
   for(const site of sites)if(site.status==='partly')for(const machine of site.machines){
    if(machine.state!=='silent'||machineOpen.has(machine.key)||at-new Date(machine.lastContact)<OPEN_AFTER_MINUTES*60_000)continue;
    const finding=machineFinding();
    const made=(await db.query(`INSERT INTO hr_bio_live_outages(site_id,site_name,machine_key,started_at,opened_at,machines,system_head,system_proof,system_reason) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)
      ON CONFLICT DO NOTHING RETURNING id`,[site.id,site.name,machine.key,machine.lastContact,at,JSON.stringify([label(machine)]),finding.head,finding.proof,finding.reason])).rows[0];
    if(made){await note(db,made.id,at,'opened',`${label(machine)} silent since ${indiaTime(machine.lastContact)}. ${finding.reason}`);out.opened++;}
   }
   return out;
  });
 }

 // ---- A tap on the CALIBER HR bot: 👍 I am on it ----
 async function bioLiveTap(actor,data){
  const id=String(data).match(/^bl:ack:(\d{1,12})$/)?.[1];
  if(!id)return {text:'Unknown action'};
  await ensure();
  const at=now();
  const row=(await pool.query('UPDATE hr_bio_live_outages SET ack_by=$2,ack_at=$3 WHERE id=$1 AND ack_at IS NULL RETURNING id',[id,lower(actor),at])).rows[0];
  if(row)await note(pool,id,at,'on-it',`${lower(actor)} from Telegram`);
  return {text:row?'Noted: you are on it.':'Already noted.',markup:{inline_keyboard:[[{text:'Open Biometric Live',url:SCREEN_URL}]]}};
 }

 // ---- The screen ----
 async function board(profile,params){
  await ensure();
  const at=now(),today=indiaDay(at),date=String(params.get('date')||today);
  if(!validDay(date)||date>today||date<addDays(today,-92))throw fail('Choose a date of the last 3 months.');
  return one(async db=>{
   const scope=await siteIds(db,profile),machines=await machinesOf(db,scope),keys=machines.map(machine=>machine.key);
   const hours=(await db.query(`SELECT machine_key AS key,extract(hour FROM hour)::int AS h,ticks,live FROM hr_bio_live_hours WHERE machine_key=ANY($1) AND hour>=$2::date AND hour<$2::date+1`,[keys,date])).rows;
   const state=(await db.query('SELECT last_tick,counting_since,feed_at,feed_devices FROM hr_bio_live_state')).rows[0];
   // The eSSL list has stopped coming: the machines are shown as they were when it last came, never all red because of the link.
   const feedAt=state?.feed_at?new Date(state.feed_at):null,feedStale=Boolean(feedAt)&&at-feedAt>FEED_STALE_MINUTES*60_000,judge=feedStale?feedAt:at;
   const siteList=bySite(machines),ids=siteList.map(site=>site.id);
   const outages=(await db.query(`SELECT * FROM hr_bio_live_outages WHERE site_id=ANY($1::uuid[]) AND (ended_at IS NULL OR (started_at<($2::date+1)::timestamp AT TIME ZONE 'Asia/Kolkata' AND ended_at>=$2::date::timestamp AT TIME ZONE 'Asia/Kolkata'))
     ORDER BY started_at DESC LIMIT 400`,[ids,date])).rows.map(outageView);
   const logs=outages.length?(await db.query('SELECT outage_id,at,what,detail FROM hr_bio_live_log WHERE outage_id=ANY($1) ORDER BY id',[outages.map(outage=>outage.id)])).rows:[];
   const imports=(await db.query(`SELECT site_id::text AS id,max(imported_at) AS at FROM hr_dat_imports WHERE site_id=ANY($1::uuid[]) GROUP BY site_id`,[ids])).rows;
   const cellsOf=machineKeys=>Array.from({length:24},(_,h)=>hourCell(hours.filter(row=>row.h===h&&machineKeys.includes(row.key))));
   const nowHour=date===today?new Date(at.getTime()+5.5*3600000).getUTCHours():-1;
   const sites=[];
   for(const site of siteList){
    const status=siteStatus(site.machines,judge),open=outages.find(outage=>outage.siteId===site.id&&!outage.endedAt&&!outage.machineKey)||null;
    const names=new Map(site.machines.map(machine=>[machine.key,label(machine)]));
    const cells=cellsOf(site.machines.map(machine=>machine.key)).map(cell=>({state:cell.state,minutes:cell.minutes,counted:cell.counted,silent:cell.silent.map(key=>names.get(key))}));
    const silentNow=status.machines.filter(machine=>machine.state==='silent').map(label);
    const said=outage=>outage?.siteAt?`${headLabel(outage.siteHead)}: ${outage.siteReason}`:'';
    const reason=status.status==='down'?(said(open)||open?.systemReason||systemFinding(status,[]).reason):status.status==='partly'?partlyReason(silentNow):
     status.status==='awaiting'?(feedAt?'No machine of this site is in the eSSL list under the serial no. the Machine Master holds. Check each serial no. in Biometric Attendance › Machine Master.':'The eSSL device list has not been received yet.'):
     status.noSerial&&!status.connected?'The Machine Master has no serial no. for the machines of this site.':'';
    const hr=await siteHrOf(db,site.code);
    sites.push({id:site.id,name:site.name,status:status.status,statusLabel:STATUS_LABEL[status.status],total:status.total,connected:status.connected,live:status.live,awaiting:status.awaiting,noSerial:status.noSerial,
     lastContact:status.lastContact,silentMinutes:status.silentMinutes,reason,outage:open?.id||null,lastImport:iso(imports.find(row=>row.id===site.id)?.at),siteHr:hr,cells,
     offline:status.connected-status.live,
     machines:status.machines.map(machine=>{
      const silent=machine.state==='silent',own=outages.find(outage=>outage.machineKey===machine.key&&!outage.endedAt)||null,line=silent?(own||(status.status==='down'?open:null)):null;
      const answerBy=line?.alerts?indiaTime(new Date(new Date(line.startedAt).getTime()+(ALERT_EVERY_MINUTES+ANSWER_HOURS*60)*60_000)):'';
      return {key:machine.key,name:label(machine),esslName:machine.esslName||'',location:machine.location||'',serial:machine.serial||'',state:machine.state,firstContact:iso(machine.firstContact),lastContact:iso(machine.lastContact),
      downSince:silent?iso(machine.lastContact):null,downMinutes:silent?Math.max(0,Math.floor((judge-new Date(machine.lastContact))/60000)):0,outage:line?.id||null,
      reason:!silent?(machine.state==='awaiting'?'Not in the eSSL list under this serial no., or eSSL has never heard from it.':machine.state==='no-serial'?'The Machine Master has no serial no. for this machine.':''):
       said(line)||line?.systemReason||(status.status==='down'?systemFinding(status,[]).reason:machineFinding().reason),
      answeredBy:!silent?'':line?.decidedAt?`${line.siteBy||'Not answered by site'} · ${line.decision==='passed'?'passed':'set'} by ${line.decidedBy}`:line?.siteAt?`${line.siteBy} · to be confirmed`:
       line?.alerts?(answerState(line,at)==='not-answered'?'Not answered by site':`System · site to answer by ${answerBy}`):'System',
      cells:cellsOf([machine.key]).map(cell=>({state:cell.state,minutes:cell.minutes,counted:cell.counted}))};})});
   }
   const told=await linkedOf(db,seniors());
   // Punches fetched from eSSL by themselves (essl-punches.mjs): when they last came and how many wait.
   const punchFeed=await punchSummary(db);
   const unknown=scope===null?(await db.query('SELECT serial,name,last_ping AS "lastPing",first_seen AS "firstSeen",last_seen AS "lastSeen",hits::int FROM hr_bio_live_unknown ORDER BY last_seen DESC LIMIT 50')).rows:[];
   return {asOf:indiaTime(at),now:iso(at),date,today,nowHour,countingSince:iso(state?.counting_since),lastCount:iso(state?.last_tick),
    rules:{liveWithinMinutes:LIVE_WITHIN_SECONDS/60,alertHours:ALERT_EVERY_MINUTES/60,answerHours:ANSWER_HOURS},heads:HEADS.map(([key,name,about])=>({key,name,about})),
    feed:{at:iso(feedAt),stale:feedStale,devices:Number(state?.feed_devices)||0,staleMinutes:FEED_STALE_MINUTES},punchFeed,canConfirm:mayConfirm(profile?.actor),everySite:scope===null,told:{linked:told.linked,missing:oneSpelling(told.missing,told.linked)},
    sites,outages:outages.map(outage=>({...outage,state:answerState(outage,at),stateLabel:ANSWER_LABEL[answerState(outage,at)],counted:countedHead(outage,at),systemHeadLabel:headLabel(outage.systemHead),siteHeadLabel:headLabel(outage.siteHead),
     finalHeadLabel:headLabel(outage.finalHead),delayHeadLabel:headLabel(outage.delayHead),minutes:Math.max(0,Math.floor((new Date(outage.endedAt||at)-new Date(outage.startedAt))/60000)),
     log:logs.filter(row=>Number(row.outage_id)===outage.id).map(row=>({at:iso(row.at),what:row.what,detail:row.detail}))})),
    unknown:unknown.map(row=>({serial:row.serial,name:row.name||'',lastPing:iso(row.lastPing),online:Boolean(row.lastPing)&&judge-new Date(row.lastPing)<=LIVE_WITHIN_SECONDS*1000,
     listed:Boolean(feedAt)&&Math.abs(new Date(row.lastSeen)-feedAt)<60_000,firstSeen:iso(row.firstSeen),lastSeen:iso(row.lastSeen),hits:row.hits}))};
  });
 }

 async function month(profile,params){
  await ensure();
  const at=now(),thisMonth=indiaDay(at).slice(0,7),key=String(params.get('month')||thisMonth);
  if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(key)||key>thisMonth)throw fail('Choose a month.');
  return one(async db=>{
   const scope=await siteIds(db,profile);
   const rows=(await db.query(`SELECT * FROM hr_bio_live_outages WHERE machine_key IS NULL AND ($1::uuid[] IS NULL OR site_id=ANY($1::uuid[])) AND to_char(started_at AT TIME ZONE 'Asia/Kolkata','YYYY-MM')=$2 ORDER BY started_at DESC LIMIT 2000`,[scope,key])).rows.map(outageView);
   // The hours nothing was counted in are not in the scorecard: the list was not coming, or came first later.
   const counted=new Set((await db.query(`SELECT DISTINCT to_char(hour,'YYYY-MM-DD"T"HH24') AS h FROM hr_bio_live_hours WHERE ticks>0 AND hour>=($1||'-01')::date`,[key])).rows.map(row=>row.h));
   return {asOf:indiaTime(at),month:key,heads:[...HEADS.map(([value,name])=>({key:value,name})),{key:'not-answered',name:'Not answered by site'}],
    lines:scorecard(rows,at,counted).map(line=>({...line,time:duration(line.minutes),average:duration(line.averageMinutes),ack:line.ackMinutes===null?'':duration(line.ackMinutes)}))};
  });
 }

 async function outageFor(db,profile,id){
  if(!/^\d{1,12}$/.test(String(id)))throw fail('Choose an outage.');
  const row=(await db.query('SELECT * FROM hr_bio_live_outages WHERE id=$1 FOR UPDATE',[id])).rows[0];
  if(!row)throw fail('This outage is not found.',404);
  const scope=await siteIds(db,profile);
  if(scope!==null&&!scope.map(String).includes(String(row.site_id)))throw fail('This site is not of your login.',403);
  return outageView(row);
 }
 const audit=(db,actor,action,detail)=>db.query("INSERT INTO hr_audit(actor,action,kind,record_id,detail) VALUES($1,$2,'biometricLive',NULL,$3)",[actor,action,detail]);

 /** The site's reason for an outage. Any login of the site; changed freely until one of the three has confirmed. */
 async function reason(profile,input){
  await ensure();
  return tx(async db=>{
   const outage=await outageFor(db,profile,input?.id),checked=checkReason(input),at=now();
   if(checked.error)throw fail(checked.error);
   if(outage.decidedAt)throw fail('The responsibility of this outage is confirmed. Only Virat Singh, Vinod Pinjarkar or Rohit Karade can change it.',409);
   await db.query('UPDATE hr_bio_live_outages SET site_head=$2,site_reason=$3,site_by=$4,site_at=$5 WHERE id=$1',[outage.id,checked.head,checked.reason,lower(profile.actor),at]);
   await note(db,outage.id,at,'site-reason',`${lower(profile.actor)}: ${headLabel(checked.head)}. ${checked.reason}`);
   await audit(db,profile.actor,'BIOMETRIC_LIVE_REASON',{outage:outage.id,site:outage.site,head:checked.head,reason:checked.reason});
   return {ok:true};
  });
 }
 /** Pass the site's answer, or reject it and set the responsibility: Virat Singh, Vinod Pinjarkar or Rohit Karade. */
 async function decide(profile,input){
  await ensure();
  if(!mayConfirm(profile?.actor))throw fail('The responsibility is confirmed by Virat Singh, Vinod Pinjarkar or Rohit Karade.',403);
  return tx(async db=>{
   const outage=await outageFor(db,{...profile,permissions:{...profile.permissions,site:'*'}},input?.id),checked=checkDecision(input,outage),at=now();
   if(checked.error)throw fail(checked.error);
   await db.query('UPDATE hr_bio_live_outages SET decision=$2,final_head=$3,delay_head=NULLIF($4,\'\'),decided_by=$5,decided_at=$6,decision_remark=$7 WHERE id=$1',
    [outage.id,checked.decision==='pass'?'passed':'rejected',checked.head,checked.delayHead,lower(profile.actor),at,checked.remark]);
   await note(db,outage.id,at,checked.decision==='pass'?'passed':'rejected',`${lower(profile.actor)}: ${headLabel(checked.head)}${checked.delayHead?`; delay: ${headLabel(checked.delayHead)}`:''}${checked.remark?`. ${checked.remark}`:''}`);
   await audit(db,profile.actor,'BIOMETRIC_LIVE_DECISION',{outage:outage.id,site:outage.site,decision:checked.decision,head:checked.head,delayHead:checked.delayHead,remark:checked.remark});
   return {ok:true};
  });
 }
 /** "I am on it" from the screen. */
 async function onIt(profile,input){
  await ensure();
  return tx(async db=>{
   const outage=await outageFor(db,profile,input?.id),at=now();
   if(outage.ackAt)return {ok:true,already:true};
   await db.query('UPDATE hr_bio_live_outages SET ack_by=$2,ack_at=$3 WHERE id=$1',[outage.id,lower(profile.actor),at]);
   await note(db,outage.id,at,'on-it',`${lower(profile.actor)} from HR Pulse`);
   return {ok:true};
  });
 }

 /* The connection steps of the first build are gone (owner, 21 Dec 2026, preview point 5): the machines stay pointed at eSSL. */
 const connectSteps=async()=>{throw fail('The connection steps are no longer sent: the machines stay connected to the eSSL server, and HR Pulse reads their status from it.',410);};

 async function biometricLive(profile,route,method,params,input){
  if(method==='POST'&&route==='connect-steps')return connectSteps(profile,input);
  if(method==='GET'&&route==='')return String(params.get('view')||'')==='month'?month(profile,params):board(profile,params);
  if(method==='POST'&&route==='reason')return reason(profile,input);
  if(method==='POST'&&route==='decide')return decide(profile,input);
  if(method==='POST'&&route==='on-it')return onIt(profile,input);
  throw fail('Not found',404);
 }

 return {biometricLive,biometricLiveMachine:machine,biometricLiveFeed:feed,biometricLiveTick:tick,bioLiveTap};
}
