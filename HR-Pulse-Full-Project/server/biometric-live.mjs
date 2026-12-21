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
import {queueTelegram} from './telegram.mjs';
import {siteIds} from './scope.mjs';
import {SITE_HR_LABEL} from './site-staff-routing.mjs';
import {LIVE_WITHIN_SECONDS,OPEN_AFTER_MINUTES,BACK_STEADY_MINUTES,RESUME_GRACE_MINUTES,ALERT_EVERY_MINUTES,ANSWER_HOURS,HEADS,SENIOR_LOGINS,STATUS_LABEL,ANSWER_LABEL,
 siteStatus,hourCell,systemFinding,partlyReason,alertsDue,alertText,liveText,answerState,countedHead,checkReason,checkDecision,scorecard,mayConfirm,extraLogins,headLabel,
 indiaTime,indiaDay,duration,lower,connectText,connectSummaryText,forwardNote,CONNECT_STEPS,SERVER_ADDRESS,CONNECT_AGAIN_MINUTES} from './biometric-live-rules.mjs';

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
ALTER TABLE hr_bio_live_connect ADD COLUMN IF NOT EXISTS forward_to jsonb NOT NULL DEFAULT '[]';`;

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
const outageView=row=>({id:Number(row.id),siteId:String(row.site_id),site:row.site_name,startedAt:iso(row.started_at),openedAt:iso(row.opened_at),backAt:iso(row.back_at),endedAt:iso(row.ended_at),
 alerts:Number(row.alerts)||0,lastAlertAt:iso(row.last_alert_at),machines:Array.isArray(row.machines)?row.machines:[],
 systemHead:row.system_head,systemProof:row.system_proof,systemReason:row.system_reason,ackBy:row.ack_by||'',ackAt:iso(row.ack_at),
 siteHead:row.site_head||'',siteReason:row.site_reason||'',siteBy:row.site_by||'',siteAt:iso(row.site_at),
 decision:row.decision||'',finalHead:row.final_head||'',delayHead:row.delay_head||'',decidedBy:row.decided_by||'',decidedAt:iso(row.decided_at),decisionRemark:row.decision_remark||''});

export function createBiometricLive(pool,{queue=queueTelegram,now=()=>new Date(),log=console.error,extra=()=>process.env.BIO_LIVE_EXTRA_LOGINS}={}){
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

 // ---- Reading the machines ----
 const machinesOf=async(db,scope)=>(await db.query(`SELECT m.machine_key AS key,m.machine_no AS no,m.name,m.location,m.serial_no AS serial,m.site_id::text AS "siteId",s.name AS site,s.code,
    c.first_contact AS "firstContact",c.last_contact AS "lastContact"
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

 async function tell(db,outage,site,at,text,key,withAck){
  const siteHr=await siteHrOf(db,site.code),hr=await linkedOf(db,siteHr),top=await linkedOf(db,seniors().filter(login=>!siteHr.includes(login)));
  const open=[{text:'Open Biometric Live',url:SCREEN_URL}];
  if(hr.linked.length)await queue(db,key,hr.linked,text,'mt',{inline_keyboard:withAck?[[{text:'👍 I am on it',callback_data:`bl:ack:${outage.id}`}],open]:[open]});
  if(top.linked.length)await queue(db,key,top.linked,text,'mt',{inline_keyboard:[open]});
  const missing=oneSpelling([...hr.missing,...top.missing],[...hr.linked,...top.linked]);
  return {sent:[...hr.linked,...top.linked],missing,siteHr};
 }

 /** The connection steps to the HR of one site, with its machines. Kept once a site, so the minute sends them only once. */
 /* A Site HR who is not on the bot cannot be reached (owner, 21 Dec 2026: "send the steps to the other 3 sites also"): the site's steps then go to
    the one who pressed the button and the senior people on the bot, to forward to the site. */
 async function sendSteps(db,site,at,by,also=[]){
  const siteHr=await siteHrOf(db,site.code),hr=await linkedOf(db,siteHr),machines=site.machines.map(machine=>({name:label(machine),serial:machine.serial||''}));
  const key=`bio-live:connect:${site.id}:${at.getTime()}`,markup={inline_keyboard:[[{text:'Open Biometric Live',url:SCREEN_URL}]]},text=connectText({site:site.name,machines});
  let forward=[];
  if(hr.linked.length)await queue(db,key,hr.linked,text,'mt',markup);
  else{forward=(await linkedOf(db,[...also,...seniors()])).linked;if(forward.length)await queue(db,key,forward,forwardNote(site.name,siteHr)+text,'mt',markup);}
  await db.query(`INSERT INTO hr_bio_live_connect(site_id,sent_at,sent_to,missing,sent_by,forward_to) VALUES($1,$2,$3,$4,$5,$6)
    ON CONFLICT(site_id) DO UPDATE SET sent_at=EXCLUDED.sent_at,sent_to=EXCLUDED.sent_to,missing=EXCLUDED.missing,sent_by=EXCLUDED.sent_by,forward_to=EXCLUDED.forward_to,times=hr_bio_live_connect.times+1`,[site.id,at,JSON.stringify(hr.linked),JSON.stringify(hr.missing),by,JSON.stringify(forward)]);
  return {site:site.name,sent:hr.linked,forward,missing:hr.missing,siteHr,total:machines.length,noSerial:machines.filter(machine=>!machine.serial).length};
 }

 // ---- The minute: count, then watch ----
 /** Called every minute by every server; only one of them does the minute. */
 async function tick(){
  await ensure();
  const at=now();
  return tx(async db=>{
   const state=(await db.query(`INSERT INTO hr_bio_live_state(id,last_tick,resumed_at,counting_since) VALUES(true,$1,$1,$1)
     ON CONFLICT(id) DO UPDATE SET resumed_at=CASE WHEN hr_bio_live_state.last_tick IS NULL OR hr_bio_live_state.last_tick<$1::timestamptz-make_interval(mins=>$2) THEN $1 ELSE hr_bio_live_state.resumed_at END,last_tick=$1
     WHERE hr_bio_live_state.last_tick IS NULL OR hr_bio_live_state.last_tick<$1::timestamptz-interval '45 seconds' RETURNING resumed_at`,[at,RESUME_GRACE_MINUTES])).rows[0];
   if(!state)return {done:false};
   await db.query(`INSERT INTO hr_bio_live_hours(machine_key,hour,ticks,live)
     SELECT c.machine_key,date_trunc('hour',$1::timestamptz AT TIME ZONE 'Asia/Kolkata'),1,(c.last_contact>$1::timestamptz-make_interval(secs=>$2))::int
     FROM hr_bio_live_contacts c JOIN hr_dat_machines m ON m.machine_key=c.machine_key WHERE m.deleted_at IS NULL AND m.active
     ON CONFLICT(machine_key,hour) DO UPDATE SET ticks=hr_bio_live_hours.ticks+1,live=hr_bio_live_hours.live+EXCLUDED.live`,[at,LIVE_WITHIN_SECONDS]);
   // HR Pulse itself was not running: the machines' last calls are old because of us. Nothing is judged yet.
   if(at-new Date(state.resumed_at)<RESUME_GRACE_MINUTES*60_000)return {done:true,watched:false};
   const sites=bySite(await machinesOf(db,null)).map(site=>({...site,...siteStatus(site.machines,at)}));
   const open=new Map((await db.query('SELECT * FROM hr_bio_live_outages WHERE ended_at IS NULL FOR UPDATE')).rows.map(row=>[String(row.site_id),row]));
   const out={done:true,watched:true,opened:0,alerts:0,closed:0,steps:0};
   // A site none of whose machines has called yet: its HR gets the connection steps, once. The senior people get one list.
   const stepped=new Set((await db.query('SELECT site_id::text AS id FROM hr_bio_live_connect')).rows.map(row=>row.id)),fresh=[];
   for(const site of sites)if(site.status==='awaiting'&&!stepped.has(site.id))fresh.push(await sendSteps(db,site,at,'system'));
   if(fresh.length){
    out.steps=fresh.length;
    const top=await linkedOf(db,seniors());
    if(top.linked.length)await queue(db,`bio-live:connect-summary:${at.getTime()}`,top.linked,connectSummaryText(fresh),'mt',{inline_keyboard:[[{text:'Open Biometric Live',url:SCREEN_URL}]]});
   }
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
   const state=(await db.query('SELECT last_tick,counting_since FROM hr_bio_live_state')).rows[0];
   const siteList=bySite(machines),ids=siteList.map(site=>site.id);
   const outages=(await db.query(`SELECT * FROM hr_bio_live_outages WHERE site_id=ANY($1::uuid[]) AND (ended_at IS NULL OR (started_at<($2::date+1)::timestamp AT TIME ZONE 'Asia/Kolkata' AND ended_at>=$2::date::timestamp AT TIME ZONE 'Asia/Kolkata'))
     ORDER BY started_at DESC LIMIT 400`,[ids,date])).rows.map(outageView);
   const logs=outages.length?(await db.query('SELECT outage_id,at,what,detail FROM hr_bio_live_log WHERE outage_id=ANY($1) ORDER BY id',[outages.map(outage=>outage.id)])).rows:[];
   const imports=(await db.query(`SELECT site_id::text AS id,max(imported_at) AS at FROM hr_dat_imports WHERE site_id=ANY($1::uuid[]) GROUP BY site_id`,[ids])).rows;
   const cellsOf=machineKeys=>Array.from({length:24},(_,h)=>hourCell(hours.filter(row=>row.h===h&&machineKeys.includes(row.key))));
   const nowHour=date===today?new Date(at.getTime()+5.5*3600000).getUTCHours():-1;
   const sites=[];
   for(const site of siteList){
    const status=siteStatus(site.machines,at),open=outages.find(outage=>outage.siteId===site.id&&!outage.endedAt)||null;
    const names=new Map(site.machines.map(machine=>[machine.key,label(machine)]));
    const cells=cellsOf(site.machines.map(machine=>machine.key)).map(cell=>({state:cell.state,minutes:cell.minutes,counted:cell.counted,silent:cell.silent.map(key=>names.get(key))}));
    const silentNow=status.machines.filter(machine=>machine.state==='silent').map(label);
    const reason=status.status==='down'?(open?.systemReason||systemFinding(status,[]).reason):status.status==='partly'?partlyReason(silentNow):
     status.status==='awaiting'?'No machine of this site has called HR Pulse yet. Its cloud server setting must point to HR Pulse, and its serial no. must be in the Machine Master.':
     status.noSerial&&!status.connected?'The Machine Master has no serial no. for the machines of this site.':'';
    const hr=await siteHrOf(db,site.code);
    sites.push({id:site.id,name:site.name,status:status.status,statusLabel:STATUS_LABEL[status.status],total:status.total,connected:status.connected,live:status.live,awaiting:status.awaiting,noSerial:status.noSerial,
     lastContact:status.lastContact,silentMinutes:status.silentMinutes,reason,outage:open?.id||null,lastImport:iso(imports.find(row=>row.id===site.id)?.at),siteHr:hr,cells,
     machines:status.machines.map(machine=>({key:machine.key,name:label(machine),location:machine.location||'',serial:machine.serial||'',state:machine.state,firstContact:iso(machine.firstContact),lastContact:iso(machine.lastContact),
      cells:cellsOf([machine.key]).map(cell=>({state:cell.state,minutes:cell.minutes,counted:cell.counted}))}))});
   }
   const told=await linkedOf(db,seniors());
   const steps=new Map((await db.query('SELECT site_id::text AS id,sent_at,sent_to,missing,sent_by,times,forward_to FROM hr_bio_live_connect WHERE site_id=ANY($1::uuid[])',[ids])).rows.map(row=>[row.id,{sentAt:iso(row.sent_at),sentTo:row.sent_to||[],missing:row.missing||[],by:row.sent_by,times:Number(row.times)||1,forwardTo:row.forward_to||[]}]));
   for(const site of sites)site.connect=steps.get(site.id)||null;
   const unknown=scope===null?(await db.query('SELECT serial,first_seen AS "firstSeen",last_seen AS "lastSeen",hits::int FROM hr_bio_live_unknown ORDER BY last_seen DESC LIMIT 50')).rows:[];
   return {asOf:indiaTime(at),now:iso(at),date,today,nowHour,countingSince:iso(state?.counting_since),lastCount:iso(state?.last_tick),
    rules:{liveWithinMinutes:LIVE_WITHIN_SECONDS/60,alertHours:ALERT_EVERY_MINUTES/60,answerHours:ANSWER_HOURS},heads:HEADS.map(([key,name,about])=>({key,name,about})),
    connectSteps:CONNECT_STEPS,serverAddress:SERVER_ADDRESS,canConfirm:mayConfirm(profile?.actor),everySite:scope===null,told:{linked:told.linked,missing:oneSpelling(told.missing,told.linked)},
    sites,outages:outages.map(outage=>({...outage,state:answerState(outage,at),stateLabel:ANSWER_LABEL[answerState(outage,at)],counted:countedHead(outage,at),systemHeadLabel:headLabel(outage.systemHead),siteHeadLabel:headLabel(outage.siteHead),
     finalHeadLabel:headLabel(outage.finalHead),delayHeadLabel:headLabel(outage.delayHead),minutes:Math.max(0,Math.floor((new Date(outage.endedAt||at)-new Date(outage.startedAt))/60000)),
     log:logs.filter(row=>Number(row.outage_id)===outage.id).map(row=>({at:iso(row.at),what:row.what,detail:row.detail}))})),
    unknown:unknown.map(row=>({serial:row.serial,firstSeen:iso(row.firstSeen),lastSeen:iso(row.lastSeen),hits:row.hits}))};
  });
 }

 async function month(profile,params){
  await ensure();
  const at=now(),thisMonth=indiaDay(at).slice(0,7),key=String(params.get('month')||thisMonth);
  if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(key)||key>thisMonth)throw fail('Choose a month.');
  return one(async db=>{
   const scope=await siteIds(db,profile);
   const rows=(await db.query(`SELECT * FROM hr_bio_live_outages WHERE ($1::uuid[] IS NULL OR site_id=ANY($1::uuid[])) AND to_char(started_at AT TIME ZONE 'Asia/Kolkata','YYYY-MM')=$2 ORDER BY started_at DESC LIMIT 2000`,[scope,key])).rows.map(outageView);
   return {asOf:indiaTime(at),month:key,heads:[...HEADS.map(([value,name])=>({key:value,name})),{key:'not-answered',name:'Not answered by site'}],
    lines:scorecard(rows,at).map(line=>({...line,time:duration(line.minutes),average:duration(line.averageMinutes),ack:line.ackMinutes===null?'':duration(line.ackMinutes)}))};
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

 /** "Send the steps" from the screen: again to the HR of one site of the login, at most once in 10 minutes. */
 async function connectSteps(profile,input){
  await ensure();
  const done=await tx(async db=>{
   const scope=await siteIds(db,profile),id=String(input?.site||''),at=now();
   if(!/^[0-9a-f-]{36}$/i.test(id))throw fail('Choose a site.');
   if(scope!==null&&!scope.map(String).includes(id))throw fail('This site is not of your login.',403);
   const site=bySite(await machinesOf(db,[id]))[0];
   if(!site)throw fail('This site has no machine in the Machine Master.',404);
   const last=(await db.query('SELECT sent_at FROM hr_bio_live_connect WHERE site_id=$1 FOR UPDATE',[id])).rows[0];
   if(last&&at-new Date(last.sent_at)<CONNECT_AGAIN_MINUTES*60_000)throw fail(`The steps were sent less than ${CONNECT_AGAIN_MINUTES} minutes ago. Wait before sending again.`,429);
   const sent=await sendSteps(db,site,at,lower(profile.actor),[lower(profile.actor)]);
   await audit(db,profile.actor,'BIOMETRIC_LIVE_CONNECT_STEPS',{site:site.name,sent:sent.sent,missing:sent.missing});
   return sent;
  });
  if(!done.sent.length&&!done.forward.length)throw fail(done.siteHr.length?`Not sent: ${done.siteHr.join(', ')} ${done.siteHr.length===1?'is':'are'} not on the CALIBER HR bot.`:'Not sent: no Site HR (HR Manager) is set for this site in Approval Master › Hierarchy.',409);
  return {ok:true,sent:done.sent,forward:done.forward,missing:done.missing};
 }

 async function biometricLive(profile,route,method,params,input){
  if(method==='POST'&&route==='connect-steps')return connectSteps(profile,input);
  if(method==='GET'&&route==='')return String(params.get('view')||'')==='month'?month(profile,params):board(profile,params);
  if(method==='POST'&&route==='reason')return reason(profile,input);
  if(method==='POST'&&route==='decide')return decide(profile,input);
  if(method==='POST'&&route==='on-it')return onIt(profile,input);
  throw fail('Not found',404);
 }

 return {biometricLive,biometricLiveMachine:machine,biometricLiveTick:tick,bioLiveTap};
}
