// Dashboard › Serial No. 3, Biometric Live (biometric-live.mjs) on a real database: machines calling, the minute
// count, an outage with its alert, reminders and "live again", the site's reason and the confirmation. Made-up machines.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import {createBiometricLive} from './biometric-live.mjs';

const schema=name=>readFile(new URL('./'+name,import.meta.url),'utf8');
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const admin={actor:'head.office',name:'Head Office',role:'super',permissions:{application:'HR',adminLevel:'Super Admin'}};
const majriHr={actor:'majri.hr',name:'Majri HR',permissions:{application:'HR',adminLevel:'Site Admin',site:'WCL-MAJRI'}};
const sastiHr={actor:'sasti.hr',name:'Sasti HR',permissions:{application:'HR',adminLevel:'Site Admin',site:'WCL-SASTI'}};
const rohit={actor:'rohitkarade',name:'Rohit Karade',role:'super',permissions:{application:'HR',adminLevel:'Admin'}};
const call=serial=>new URLSearchParams('SN='+serial);

/** The whole check, on a pool whose search_path is an empty schema. Exported for a local database. */
export async function bioLiveScenario(pool){
  const base=(await schema('schema.sql')).split('\n'),later=base.filter(row=>/^\s*ALTER TABLE hr_telegram_/.test(row));
  await pool.query(base.filter(row=>!later.includes(row)).join('\n'));
  for(const file of ['asset-schema.sql','telegram-schema.sql'])await pool.query(await schema(file));
  if(later.length)await pool.query(later.join('\n'));
  await pool.query(await schema('attendance-schema.sql'));
  const site=async code=>(await pool.query("SELECT id::text AS id,name FROM hr_records WHERE kind='sites' AND code=$1",[code])).rows[0];
  const majri=await site('WCL-MAJRI'),sasti=await site('WCL-SASTI');
  assert.ok(majri&&sasti,'the seeded sites');
  await pool.query(`INSERT INTO hr_dat_machines(machine_key,site_id,machine_no,name,serial_no) VALUES($1,$2,1,'Main gate','MAJ001'),($3,$2,2,'Workshop','MAJ002'),($4,$5,1,'Gate','SAS001'),($6,$5,2,'Office','')`,
    [majri.id+':1',majri.id,majri.id+':2',sasti.id+':1',sasti.id,sasti.id+':2']);
  await pool.query(`INSERT INTO hr_records(id,kind,code,name,data,status,created_by,updated_by) VALUES($1,'joiningHierarchies','WCL-MAJRI','Majri',$2,'ACTIVE','test','test')`,
    [id(900),JSON.stringify({steps:[{label:'HR Manager',approvers:['Majri.HR']}]})]);
  await pool.query("INSERT INTO hr_telegram_accounts(actor,telegram_user_id,chat_id) VALUES('majri.hr','601','601'),('rohitkarade','602','602'),('vinodpinjarkar','603','603')");

  let clock=new Date('2026-12-21T03:00:00Z'); // 08:30 in India
  const move=minutes=>{clock=new Date(clock.getTime()+minutes*60000);};
  // queued: the whole-site messages. machineQueued: one machine of a site down (to the Site HR only).
  const queued=[],machineQueued=[],KEY='k'.repeat(40);
  const live=createBiometricLive(pool,{now:()=>new Date(clock),log:()=>{},extra:()=>'dhruv.p',esslKey:()=>KEY,
    queue:async(db,key,actors,message,bot,markup)=>{(/BIOMETRIC MACHINE/.test(message)?machineQueued:queued).push({key,actors:[...actors],message,bot,markup});}});
  const whole=list=>list.filter(one=>!one.machineKey);
  const board=(profile=admin,date='')=>live.biometricLive(profile,'','GET',new URLSearchParams(date?'date='+date:''),{});
  const beat=async(...serials)=>{for(const serial of serials)await live.biometricLiveMachine('GET','/iclock/getrequest',call(serial));};
  /** minutes of running: the machines named call each minute, and the minute is counted. */
  const run=async(minutes,...serials)=>{let last;for(let i=0;i<minutes;i++){move(1);await beat(...serials);last=await live.biometricLiveTick();}return last;};

  // Before any machine has called: every site is "Awaiting contact", and nothing is alarmed.
  assert.deepEqual((await live.biometricLiveTick()).done,true);
  let seen=await board();
  assert.deepEqual(seen.sites.map(one=>[one.name,one.status]),[[majri.name,'awaiting'],[sasti.name,'awaiting']].sort((a,b)=>a[0].localeCompare(b[0])));
  await run(20);
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM hr_bio_live_outages')).rows[0].n,0,'a site that never called gets no outage');
  // No connection steps go any more: the machines stay pointed at eSSL.
  assert.equal(queued.length,0);
  await assert.rejects(live.biometricLive(majriHr,'connect-steps','POST',new URLSearchParams(),{site:majri.id}),error=>error.status===410);

  // The machines call. A serial the Machine Master does not know is listed, nothing more.
  await run(10,'MAJ001','maj002','SAS001','STRANGER9');
  seen=await board();
  const majriLine=()=>seen.sites.find(one=>one.id===majri.id),sastiLine=()=>seen.sites.find(one=>one.id===sasti.id);
  assert.equal(majriLine().status,'live');assert.equal(majriLine().live,2);
  assert.equal(sastiLine().status,'live');assert.equal(sastiLine().noSerial,1,'the Sasti machine with no serial no. is only listed');
  assert.deepEqual(seen.unknown.map(one=>one.serial),['STRANGER9']);
  assert.equal((await board(majriHr)).unknown.length,0,'a site login is not shown the unknown serials');
  assert.deepEqual((await board(majriHr)).sites.map(one=>one.id),[majri.id],'a site login sees its own site');
  assert.deepEqual(seen.told,{linked:['rohitkarade','vinodpinjarkar'],missing:['viratsingh','anoop','stupal','dhruv.p']});
  // No punch and no old machine line was written by a call.
  for(const table of ['hr_attendance_punches','hr_dat_punches','hr_attendance_devices'])assert.equal((await pool.query(`SELECT count(*)::int AS n FROM ${table}`)).rows[0].n,0,table);

  // One machine of Majri goes silent: amber, a line for that machine after 15 minutes, no Telegram before 2 hours.
  await run(30,'MAJ001','SAS001');
  seen=await board();
  assert.equal(majriLine().status,'partly');assert.match(majriLine().reason,/Workshop silent while the site's other machines were in touch/);
  assert.equal(whole(seen.outages).length,0);assert.equal(queued.length,0);assert.equal(machineQueued.length,0);
  assert.equal(seen.outages.length,1);assert.equal(seen.outages[0].machine,'Workshop');assert.equal(seen.outages[0].systemHeadLabel,'Machine fault');
  const workshop=()=>majriLine().machines.find(one=>one.name==='Workshop');
  assert.equal(workshop().outage,seen.outages[0].id);assert.ok(workshop().downSince);assert.match(workshop().reason,/This machine or its cable/);assert.equal(workshop().answeredBy,'System');
  assert.equal(majriLine().offline,1);
  const nineAm=majriLine().cells[9];
  assert.equal(nineAm.state,'amber');assert.deepEqual(nineAm.silent,['Workshop']);
  assert.equal(majriLine().machines.find(one=>one.name==='Main gate').cells[9].state,'green');

  // Both go silent. At 15 minutes an outage line; before 2 hours nobody is told.
  const silentFrom=new Date(clock);
  await run(16,'SAS001');
  seen=await board();
  assert.equal(majriLine().status,'down');
  assert.equal(whole(seen.outages).length,1);
  const outageId=whole(seen.outages)[0].id;
  assert.equal(whole(seen.outages)[0].startedAt,silentFrom.toISOString(),'the outage starts at the last call, not when it was noticed');
  assert.equal(whole(seen.outages)[0].state,'open');assert.equal(queued.length,0);
  await run(100,'SAS001');
  assert.equal(queued.length,0,'1 hour 56 minutes: not yet');

  // 2 hours: the alert, to the Site HR (with "I am on it") and to the seniors who are on the bot.
  await run(5,'SAS001');
  assert.equal(queued.length,2);
  assert.deepEqual(queued[0].actors,['majri.hr']);assert.equal(queued[0].markup.inline_keyboard[0][0].callback_data,`bl:ack:${outageId}`);
  assert.deepEqual(queued[1].actors,['rohitkarade','vinodpinjarkar']);assert.equal(queued[1].markup.inline_keyboard.length,1,'the seniors get no "I am on it" button');
  assert.equal(queued[0].bot,'mt');assert.equal(queued[0].key,`bio-live:${outageId}:a1`);
  assert.match(queued[0].message,/^🔴 BIOMETRIC NOT LIVE\n📍 MAJRI/);assert.match(queued[0].message,/Machines: Main gate/);
  // Nothing more for the next 2 hours, however many minutes pass.
  await run(60,'SAS001');
  assert.equal(queued.length,2);

  // "I am on it" from Telegram: once.
  assert.match((await live.bioLiveTap('majri.hr',`bl:ack:${outageId}`)).text,/Noted/);
  assert.match((await live.bioLiveTap('rohitkarade',`bl:ack:${outageId}`)).text,/Already noted/);
  assert.equal((await live.bioLiveTap('majri.hr','bl:other')).text,'Unknown action');

  // 4 hours: Reminder 1, saying who is on it, without the button now.
  await run(60,'SAS001');
  assert.equal(queued.length,4);
  assert.match(queued[2].message,/Reminder 1[\s\S]*On it: majri\.hr/);assert.equal(queued[2].key,`bio-live:${outageId}:a2`);
  assert.equal(queued[2].markup.inline_keyboard.length,1);

  // HR Pulse itself stops for 5 hours. When it runs again nothing is judged for 5 minutes, then ONE reminder goes, not two.
  move(300);
  assert.deepEqual(await live.biometricLiveTick(),{done:true,watched:false});
  await run(4,'SAS001');
  assert.equal(queued.length,4,'inside the 5 minutes after the restart');
  await run(3,'SAS001');
  assert.equal(queued.length,6);assert.match(queued[4].message,/Reminder 3/);
  seen=await board();
  // The hours HR Pulse was not running are grey, not red.
  const stopped=majriLine().cells.findIndex((cell,hour)=>hour>10&&cell.state==='grey');
  assert.ok(stopped>0,'an hour with nothing counted is grey');
  assert.equal(sastiLine().status,'live','Sasti called again within the minute');
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM hr_bio_live_outages WHERE machine_key IS NULL')).rows[0].n,1,'the restart made no outage for Sasti');

  // Majri is back. Nothing for 10 minutes, then "live again".
  const backAt=new Date(clock.getTime()+60000);
  await run(9,'MAJ001','SAS001');
  assert.equal(queued.length,6);
  await run(3,'MAJ001','SAS001');
  assert.equal(queued.length,8);
  assert.match(queued[6].message,/^🟢 BIOMETRIC LIVE AGAIN\n📍 MAJRI/);assert.equal(queued[6].key,`bio-live:${outageId}:live`);
  seen=await board();
  assert.equal(majriLine().status,'partly','the Workshop machine is still silent, the site is no longer red');
  // The Workshop machine alone: while the whole site was down its alert waited; now it goes, to the Site HR only.
  assert.equal(machineQueued.length,1);assert.deepEqual(machineQueued[0].actors,['majri.hr']);
  assert.match(machineQueued[0].message,/^🔴 BIOMETRIC MACHINE NOT LIVE\n📍 MAJRI[^\n]* · Workshop \(MAJ002\)/);
  const done=seen.outages.find(one=>one.id===outageId);
  assert.equal(done.endedAt,backAt.toISOString(),'ended when it first came back');
  assert.equal(done.state,'waiting');assert.equal(done.ackBy,'majri.hr');
  assert.deepEqual(done.log.map(row=>row.what),['opened','alert','on-it','reminder 1','reminder 3','live-again']);
  // A second minute by another server at the same time does nothing.
  assert.deepEqual(await live.biometricLiveTick(),{done:false});

  // The site's reason: a login of the site only.
  const post=(profile,route,input)=>live.biometricLive(profile,route,'POST',new URLSearchParams(),input);
  await assert.rejects(post(sastiHr,'reason',{id:outageId,head:'power',reason:'Feeder fault from 9 to 2'}),error=>error.status===403);
  await assert.rejects(post(majriHr,'reason',{id:outageId,head:'power',reason:'x'}),/at least 5 letters/);
  await post(majriHr,'reason',{id:outageId,head:'power',reason:'Feeder fault from 9 to 2'});
  seen=await board();
  assert.equal(seen.outages.find(one=>one.id===outageId).state,'answered');
  // Confirming: Virat, Vinod or Rohit only.
  await assert.rejects(post(admin,'decide',{id:outageId,decision:'pass'}),error=>error.status===403);
  await assert.rejects(post(majriHr,'decide',{id:outageId,decision:'pass'}),error=>error.status===403);
  await post(rohit,'decide',{id:outageId,decision:'reject',head:'site-staff',delayHead:'site-staff',remark:'The PC was switched off at night'});
  seen=await board();
  const decided=seen.outages.find(one=>one.id===outageId);
  assert.equal(decided.state,'confirmed');assert.equal(decided.finalHeadLabel,'Site staff');assert.equal(decided.decidedBy,'rohitkarade');assert.equal(decided.siteHeadLabel,'Power');
  await assert.rejects(post(majriHr,'reason',{id:outageId,head:'internet',reason:'It was the internet'}),error=>error.status===409);
  assert.equal((await pool.query("SELECT count(*)::int AS n FROM hr_audit WHERE kind='biometricLive'")).rows[0].n,2);

  // The month: one line for Majri, its hours under the confirmed head.
  const month=await live.biometricLive(admin,'','GET',new URLSearchParams('view=month'),{});
  assert.equal(month.month,'2026-12');assert.equal(month.lines.length,1);
  assert.equal(month.lines[0].site,majri.name);assert.equal(month.lines[0].outages,1);assert.deepEqual(Object.keys(month.lines[0].heads),['site-staff']);
  assert.equal((await live.biometricLive(sastiHr,'','GET',new URLSearchParams('view=month'),{})).lines.length,0);

  // An outage under 2 hours tells nobody, coming or going.
  const before=queued.length;
  await run(40,'MAJ001');
  seen=await board();
  assert.equal(sastiLine().status,'down');
  await run(15,'MAJ001','SAS001');
  seen=await board();
  const short=seen.outages.find(one=>one.siteId===sasti.id);
  assert.ok(short.endedAt);assert.equal(short.state,'short');assert.equal(queued.length,before);
  await assert.rejects(board(admin,'2027-01-01'),/last 3 months/);

  // ---- The list from the eSSL server PC ----
  const feed=(devices,key=KEY)=>live.biometricLiveFeed(key,{devices});
  await assert.rejects(feed([],'wrong'.repeat(8)),error=>error.status===401);
  await assert.rejects(live.biometricLiveFeed(KEY,{}),/Send \{devices/);
  move(30);
  const got=await feed([{serial:'MAJ001',name:'main gate majri',shortName:'MJR M1',secondsAgo:20},{serial:'maj002',name:'workshop',shortName:'MJR M2',secondsAgo:7200},
    {serial:'SAS001',shortName:'SST M1',secondsAgo:40},{serial:'CHD0002',name:'STORE Chandrapur HO',shortName:'CHD M2',secondsAgo:15},{serial:'NEVER01',secondsAgo:null},{serial:'bad serial'}]);
  assert.equal(got.devices,5);assert.equal(got.matched,3);assert.deepEqual(got.notInMachineMaster,['CHD0002','NEVER01']);
  assert.deepEqual(await live.biometricLiveTick(),{done:true,watched:false},'30 minutes without a count: nothing is judged in that minute');
  seen=await board();
  assert.equal(seen.feed.stale,false);assert.equal(seen.feed.devices,5);assert.equal(seen.feed.at,clock.toISOString());
  assert.equal(majriLine().status,'partly');assert.equal(sastiLine().status,'live');
  assert.equal(majriLine().machines.find(one=>one.name==='Main gate').esslName,'MJR M1 · main gate majri');
  assert.equal(majriLine().machines.find(one=>one.name==='Main gate').lastContact,new Date(clock.getTime()-20000).toISOString(),'last contact is the arrival less the seconds eSSL says');
  const chd=seen.unknown.find(one=>one.serial==='CHD0002');
  assert.equal(chd.name,'CHD M2 · STORE Chandrapur HO');assert.equal(chd.online,true);assert.equal(chd.listed,true);
  assert.equal(seen.unknown.find(one=>one.serial==='NEVER01').online,false);
  assert.equal(seen.unknown.find(one=>one.serial==='STRANGER9').listed,false,'the serial that only called the old door is not in the eSSL list');
  // The list stops coming: nothing is counted or judged, and no machine turns red because of the link.
  move(20);
  assert.deepEqual(await live.biometricLiveTick(),{done:true,watched:false,feed:'stale'});
  seen=await board();
  assert.equal(seen.feed.stale,true);assert.equal(sastiLine().status,'live','shown as when the list last came');assert.equal(majriLine().status,'partly');
  // It comes again: the machines are judged again at once.
  await feed([{serial:'MAJ001',secondsAgo:5},{serial:'MAJ002',secondsAgo:9},{serial:'SAS001',secondsAgo:900}]);
  seen=await board();
  assert.equal(seen.feed.stale,false);assert.equal(majriLine().status,'live');assert.equal(sastiLine().status,'down');
}

// CI runs this only against its disposable PostgreSQL service, never production.
test('Biometric Live: calls, the hour grid, alerts, reminders, live again, the reason and its confirmation',{skip:process.env.HR_QUERY_TEST_DATABASE!=='true',timeout:120000},async()=>{
  assert.equal(process.env.PGDATABASE,'hr_query_test');
  const {default:pg}=await import('pg');
  const setup=new pg.Pool({max:1});
  await setup.query('DROP SCHEMA IF EXISTS bio_live_test CASCADE; CREATE SCHEMA bio_live_test');await setup.end();
  const pool=new pg.Pool({max:5,statement_timeout:5000,query_timeout:6000,options:'-c search_path=bio_live_test'});
  try{await bioLiveScenario(pool);}finally{await pool.end();}
});
