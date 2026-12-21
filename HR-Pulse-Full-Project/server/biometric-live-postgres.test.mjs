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
  const queued=[];
  const live=createBiometricLive(pool,{now:()=>new Date(clock),log:()=>{},extra:()=>'dhruv.p',
    queue:async(db,key,actors,message,bot,markup)=>{queued.push({key,actors:[...actors],message,bot,markup});}});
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
  // The connection steps: once to the HR of each site with no machine in touch, and one list to the senior people.
  assert.equal(queued.length,3);
  // Sasti has no Site HR: its steps go to the senior people on the bot, to forward.
  assert.deepEqual(queued[1].actors,['rohitkarade','vinodpinjarkar']);assert.match(queued[1].message,/^➡️ PLEASE FORWARD to the HR of SASTI[^\n]*no Site HR[\s\S]*🔌 CONNECT THE BIOMETRIC MACHINE[\s\S]*• Office: NO serial no\./);
  queued.splice(1,1);
  assert.deepEqual(queued[0].actors,['majri.hr']);assert.match(queued[0].key,new RegExp(`^bio-live:connect:${majri.id}:`));
  assert.match(queued[0].message,/^🔌 CONNECT THE BIOMETRIC MACHINE TO HR PULSE\n📍 MAJRI/);assert.match(queued[0].message,/Server Address hr-api-cmll-783\.azurewebsites\.net/);
  assert.match(queued[0].message,/• Main gate: serial no\. MAJ001\n• Workshop: serial no\. MAJ002/);
  assert.deepEqual(queued[1].actors,['rohitkarade','vinodpinjarkar']);
  assert.match(queued[1].message,/sent to majri\.hr/);assert.match(queued[1].message,/NOT sent to the site, no Site HR \(HR Manager\) set[^\n]*sent to you to forward[^\n]*1 of 2 machines with no serial no\./);
  seen=await board();
  assert.deepEqual(seen.sites.find(one=>one.id===majri.id).connect.sentTo,['majri.hr']);assert.equal(seen.sites.find(one=>one.id===sasti.id).connect.sentTo.length,0);
  assert.equal(seen.connectSteps.length,5);
  // Sent again from the screen: a login of the site, not inside 10 minutes; a site with no Site HR says so.
  const again=input=>live.biometricLive(input.by,'connect-steps','POST',new URLSearchParams(),{site:input.site});
  await assert.rejects(again({by:sastiHr,site:majri.id}),error=>error.status===403);
  assert.deepEqual((await again({by:majriHr,site:majri.id})).sent,['majri.hr']);
  await assert.rejects(again({by:majriHr,site:majri.id}),error=>error.status===429);
  assert.deepEqual(seen.sites.find(one=>one.id===sasti.id).connect.forwardTo,['rohitkarade','vinodpinjarkar']);
  assert.deepEqual(await again({by:rohit,site:sasti.id}),{ok:true,sent:[],forward:['rohitkarade','vinodpinjarkar'],missing:[]});
  assert.equal(queued.length,4);assert.match(queued[3].message,/^➡️ PLEASE FORWARD/);
  queued.length=0;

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

  // One machine of Majri goes silent: amber, no outage, no Telegram.
  await run(30,'MAJ001','SAS001');
  seen=await board();
  assert.equal(majriLine().status,'partly');assert.match(majriLine().reason,/Workshop silent while the site's other machines were in touch/);
  assert.equal(seen.outages.length,0);assert.equal(queued.length,0);
  const nineAm=majriLine().cells[9];
  assert.equal(nineAm.state,'amber');assert.deepEqual(nineAm.silent,['Workshop']);
  assert.equal(majriLine().machines.find(one=>one.name==='Main gate').cells[9].state,'green');

  // Both go silent. At 15 minutes an outage line; before 2 hours nobody is told.
  const silentFrom=new Date(clock);
  await run(16,'SAS001');
  seen=await board();
  assert.equal(majriLine().status,'down');
  assert.equal(seen.outages.length,1);
  const outageId=seen.outages[0].id;
  assert.equal(seen.outages[0].startedAt,silentFrom.toISOString(),'the outage starts at the last call, not when it was noticed');
  assert.equal(seen.outages[0].state,'open');assert.equal(queued.length,0);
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
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM hr_bio_live_outages')).rows[0].n,1,'the restart made no outage for Sasti');

  // Majri is back. Nothing for 10 minutes, then "live again".
  const backAt=new Date(clock.getTime()+60000);
  await run(9,'MAJ001','SAS001');
  assert.equal(queued.length,6);
  await run(3,'MAJ001','SAS001');
  assert.equal(queued.length,8);
  assert.match(queued[6].message,/^🟢 BIOMETRIC LIVE AGAIN\n📍 MAJRI/);assert.equal(queued[6].key,`bio-live:${outageId}:live`);
  seen=await board();
  assert.equal(majriLine().status,'partly','the Workshop machine is still silent, the site is no longer red');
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
  assert.equal((await pool.query("SELECT count(*)::int AS n FROM hr_audit WHERE kind='biometricLive'")).rows[0].n,4);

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
