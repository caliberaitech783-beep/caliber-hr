// The approvals popup (owner, 14 Dec 2026): one Directors' OTP for all ticked new employees, "Approve all" on Telegram, and
// the vehicle trial forms waiting for a login, on a real database. The people below are made up.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import {createService} from './service.mjs';
import {createTelegram,closeTelegramMessages} from './telegram.mjs';
import {DIRECTORS_OTP_LABEL} from './employee-track.mjs';

const schema=name=>readFile(new URL('./'+name,import.meta.url),'utf8');
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const login=(actor,menus=['Approval Management','Employee Master'])=>({actor,name:actor.toUpperCase(),permissions:{application:'HR',hrDesktopAccess:menus}});
const rhr=login('vinodpinjarkar'),director=login('mohitchadda'),pm=login('gulnawaz'),trainer=login('jayanttrainer',['Employee Master']),stranger=login('someone');
const settle=()=>new Promise(resolve=>setTimeout(resolve,150));
// Closing the earlier Telegram messages runs after the commit and is never waited for: wait until it is done (5 s at most).
const until=async check=>{for(let i=0;i<50;i++){if(await check())return true;await new Promise(resolve=>setTimeout(resolve,100));}return check();};

/** The whole check, on a pool whose search_path is an empty schema (CI: PostgreSQL 17). Exported for a local database. */
export async function approvalPopupScenario(pool){
  const base=(await schema('schema.sql')).split('\n'),later=base.filter(row=>/^\s*ALTER TABLE hr_telegram_/.test(row));
  await pool.query(base.filter(row=>!later.includes(row)).join('\n'));
  for(const file of ['asset-schema.sql','telegram-schema.sql'])await pool.query(await schema(file));
  if(later.length)await pool.query(later.join('\n'));
  for(const file of ['attendance-schema.sql','employee-changes-schema.sql'])await pool.query(await schema(file));
  const site=(await pool.query("SELECT id::text AS id FROM hr_records WHERE kind='sites' AND code='NCL-JAYANT'")).rows[0];
  const edits=[];
  const service=createService(pool,{closeMessages:(p,input)=>closeTelegramMessages(p,input,async(...args)=>{edits.push(args);})});
  const directors=['mohitchadda','manishchadda','rahulchadda'];
  const steps=[{stage:1,label:'HR Manager — either one',approvers:['vinodpinjarkar']},{stage:2,label:DIRECTORS_OTP_LABEL,approvers:directors,otp:true,otpBy:['vinodpinjarkar']}];
  const people=['Amit Sahu','Bina Das','Chetan Pal','Deepa Rao','Eknath Uike'];
  for(const [i,name] of people.entries()){
    const data={siteId:site.id,officeData:{'Department *':'Mining','Designation *':'Helper','Reference Name':'Ref '+i}};
    await pool.query("INSERT INTO hr_records(id,kind,code,name,data,status,created_by,updated_by) VALUES($1,'employees',$2,$3,$4,'PENDING','sitehr','sitehr')",[id(i+1),'S10'+i,name,JSON.stringify(data)]);
    await pool.query("INSERT INTO hr_approvals(id,record_id,approvers,record_snapshot,stage,state,requested_by,approval_steps) VALUES($1,$2,$3,$4,0,'PENDING','sitehr',$5)",[id(101+i),id(i+1),JSON.stringify(steps.flatMap(s=>s.approvers)),JSON.stringify({code:'S10'+i,name,data}),JSON.stringify(steps)]);
  }
  const form=n=>id(100+n),approval=async n=>(await pool.query('SELECT * FROM hr_approvals WHERE id=$1',[form(n)])).rows[0];
  const status=async n=>(await pool.query('SELECT status FROM hr_records WHERE id=$1',[id(n)])).rows[0].status;
  const outbox=async like=>(await pool.query('SELECT * FROM hr_telegram_outbox WHERE event_key LIKE $1 ORDER BY id',[like])).rows;
  const otpOf=message=>message.match(/OTP: (\d{6})/)[1];
  const minuteLater=()=>pool.query("UPDATE hr_records SET data=jsonb_set(data,'{requestedAt}',to_jsonb('2026-01-01T00:00:00.000Z'::text)) WHERE kind='leaveOtps'");
  const wrongOf=right=>right==='100000'?'100001':'100000';

  // The popup's list holds department, designation and reference.
  const list=await service.employeeApprovals(rhr);
  assert.equal(list.length,5);
  assert.equal(list[0].data.officeData['Reference Name'].slice(0,3),'Ref');

  // Regional HR approves the five one after the other: each Director gets one message and one OTP per employee, as before.
  for(const n of [1,2,3,4,5])assert.deepEqual((await service.decide(rhr,form(n),{decision:'APPROVED',version:1})).otpSentTo,directors);
  await assert.rejects(service.employeeGroupOtp(rhr,{ids:[form(1),form(2)]}),{status:429,message:/^Amit Sahu: An OTP was sent less than a minute ago/});
  await minuteLater();

  // One OTP for three of them.
  const three=[form(3),form(1),form(2)];
  await assert.rejects(service.employeeGroupOtp(stranger,{ids:three}),{status:403});
  await assert.rejects(service.employeeGroupOtp(director,{ids:three}),{status:403},'a Director approves directly, and never asks for the OTP');
  await assert.rejects(service.employeeGroupOtp(rhr,{ids:[]}),/Tick the employees first/);
  await assert.rejects(service.employeeGroupOtp(rhr,{ids:Array.from({length:41},(_,i)=>id(5000+i))}),/up to 40 employees/);
  const sent=await service.employeeGroupOtp(rhr,{ids:three});await settle();
  assert.deepEqual(sent.sentTo,directors);
  let messages=await outbox('employee-otp-group:%');
  assert.deepEqual(messages.map(m=>m.actor).sort(),[...directors].sort(),'one message each, not three');
  assert.match(messages[0].message,/ONE OTP FOR 3 NEW EMPLOYEES[\s\S]*1\. Amit Sahu \(S100\) – Helper, [\s\S]*3\. Chetan Pal/);
  assert.equal(messages[0].markup.inline_keyboard[0][0].text,'✅ Approve all 3');
  assert.ok(Buffer.byteLength(messages[0].markup.inline_keyboard[0][0].callback_data)<=64);
  for(const n of [1,2,3])assert.ok(await until(async()=>(await outbox(`employee-otp:${form(n)}:%`)).every(m=>m.closed_at)),'the earlier OTP message of each is closed');
  assert.ok((await outbox(`employee-otp:${form(4)}:%`)).every(m=>!m.closed_at),'the other employees keep theirs');
  const first=otpOf(messages[0].message);

  // It is only for exactly these three, and is never entered for one of them alone.
  await assert.rejects(service.employeeGroupOtp(rhr,{ids:[form(1),form(2)],otp:first},true),/Send one OTP for exactly these employees first/);
  await assert.rejects(service.employeeGroupOtp(rhr,{ids:[...three,form(4)],otp:first},true),/Send one OTP for exactly these employees first/);
  await assert.rejects(service.leaveOtp(rhr,form(1),{otp:first},true),{status:409,message:/sent for 3 employees together/});
  // A wrong OTP approves nobody and counts for everyone; ticking other names does not bring the count back to zero.
  await assert.rejects(service.employeeGroupOtp(rhr,{ids:three,otp:wrongOf(first)},true),/Wrong OTP \(4 attempts left\)/);
  assert.equal((await approval(1)).state,'PENDING');
  const wrongTotals=async()=>(await pool.query("SELECT (data->>'wrongTotal')::int AS n FROM hr_records WHERE kind='leaveOtps' ORDER BY code")).rows.map(r=>r.n);
  assert.deepEqual(await wrongTotals(),[1,1,1,0,0]);

  // Resend: the older message is closed and the older OTP refused.
  await assert.rejects(service.employeeGroupOtp(rhr,{ids:three}),{status:429});
  await minuteLater();await service.employeeGroupOtp(rhr,{ids:three});await settle();
  messages=await outbox('employee-otp-group:%');
  assert.equal(messages.filter(m=>!m.closed_at).length,3);
  const second=otpOf(messages.at(-1).message);
  assert.deepEqual(await wrongTotals(),[1,1,1,0,0],'the wrong tries are carried into the new OTP');
  if(first!==second)await assert.rejects(service.employeeGroupOtp(rhr,{ids:three,otp:first},true),/Wrong OTP/);

  // A Director rejects one of them meanwhile: the OTP makes the other two Active and never the rejected one.
  await service.decide(director,form(2),{decision:'REJECTED',version:(await approval(2)).version,comments:'Papers missing'});
  const done=await service.employeeGroupOtp(rhr,{ids:three,otp:second},true);await settle();
  assert.deepEqual(done,{status:'APPROVED',approved:[form(1),form(3)],skipped:['Bina Das']});
  assert.deepEqual([await status(1),await status(2),await status(3),await status(4)],['ACTIVE','REJECTED','ACTIVE','PENDING']);
  assert.match((await approval(1)).history.at(-1).comments,/Directors' OTP entered by VINODPINJARKAR \(Regional HR\), one OTP for 3 employees/);
  assert.equal((await outbox(`${form(1)}:otp:%`))[0].actor,'sitehr','Site HR hears the result of each');
  assert.ok((await outbox('employee-otp-group:%')).every(m=>m.closed_at),'nobody in it waits any more: the message is closed');
  await assert.rejects(service.employeeGroupOtp(rhr,{ids:three,otp:second},true),{status:409},'single use');
  await assert.rejects(service.employeeGroupOtp(rhr,{ids:three}),{status:409,message:/not waiting for the Directors any more/});

  // "Approve all" on Telegram by a Director; someone else's tap does nothing.
  await minuteLater();await service.employeeGroupOtp(rhr,{ids:[form(4),form(5)]});await settle();
  const last=(await outbox('employee-otp-group:%')).filter(m=>!m.closed_at)[0],data=last.markup.inline_keyboard[0][0].callback_data;
  const env={TELEGRAM_EMPLOYEE_TRACK_BOT_TOKEN:'et',TELEGRAM_EMPLOYEE_TRACK_BOT_USERNAME:'EtBot',TELEGRAM_EMPLOYEE_TRACK_WEBHOOK_SECRET:'et-secret'};
  const before=Object.fromEntries(Object.keys(env).map(key=>[key,process.env[key]])),oldFetch=globalThis.fetch,calls=[];
  Object.assign(process.env,env);globalThis.fetch=async(url,options)=>{calls.push([String(url).split('/').at(-1),JSON.parse(options.body)]);return {ok:true,json:async()=>({ok:true})};};
  try{
    await pool.query("INSERT INTO hr_telegram_accounts(actor,telegram_user_id,chat_id,employee_track_connected) VALUES('mohitchadda','501','501',true),('gulnawaz','502','502',true)");
    const tap=(n,from)=>service.telegramWebhook('et-secret',{update_id:n,callback_query:{id:'cb'+n,from:{id:from},data,message:{message_id:9,chat:{id:from}}}},'employee-track');
    await tap(1,502);assert.equal(calls.at(-1)[1].text,'You are not the approver for this step');assert.equal(await status(4),'PENDING');
    await tap(2,501);await settle();
    assert.deepEqual([await status(4),await status(5)],['ACTIVE','ACTIVE']);
    assert.equal((await approval(4)).history.at(-1).actor,'mohitchadda');
    await tap(3,501);assert.ok(calls.some(([,body])=>/Already decided/.test(body.text||'')));
  }finally{globalThis.fetch=oldFetch;for(const [key,value] of Object.entries(before))if(value===undefined)delete process.env[key];else process.env[key]=value;}

  // ---- Vehicle trials ----
  const route={code:'NCL-JAYANT',group:'NCL',enabled:true,steps:[{stage:1,label:'HR Manager',approvers:['amitsingh']},{stage:1,label:'Driver Trainer',approvers:['jayanttrainer']},{stage:1,label:'Project Manager',approvers:['gulnawaz']},{stage:2,label:'Office HR — either one',approvers:['officehr']},{stage:2,label:'HR Manager — either one',approvers:['vinodpinjarkar']},{stage:2,label:'Final approval — any one',approvers:directors}]};
  await pool.query("INSERT INTO hr_records(id,kind,code,name,data,status,created_by,updated_by) VALUES($1,'joiningHierarchies','NCL-JAYANT','Jayant',$2,'ACTIVE','t','t') ON CONFLICT(kind,code) DO UPDATE SET data=$2,status='ACTIVE'",[id(700),JSON.stringify(route)]);
  const trial=(n,data)=>pool.query("INSERT INTO hr_records(id,kind,code,name,data,status,created_by,updated_by) VALUES($1,'trialForms',$2,'x',$3,'ACTIVE','t','t')",[id(800+n),'TF/'+n,JSON.stringify({formNo:'TF/'+n,site:'Jayant OB East',company:'CMLL',department:'Driver',batchId:'B1',part1At:'2026-12-01T05:00:00.000Z',part1Name:'Site HR',docs:{dl:'Yes'},
    attachments:[{name:'r.jpg',mime:'image/jpeg',kind:'trialResult',data:'QUJD'}],fields:{'Name of candidate':'Trial '+n,'Post applied for':'Driver','Referred by':'Suresh','Aadhaar no.':'23450000000'+n,...data.fields},...Object.fromEntries(Object.entries(data).filter(([key])=>key!=='fields'))})]);
  const passed={stage:'RESULT',pendingRole:'pm',resultAt:'2026-12-02T05:00:00.000Z',history:[],fields:{Result:'PASS'}};
  await trial(1,{stage:'PART1'});await trial(2,passed);await trial(3,passed);await trial(4,{...passed,fields:{Result:'FAIL'},pendingRole:''});
  const fresh=()=>createTelegram(pool,{closeMessages:async()=>{}});   /* a new one each time: the list is kept for 20 seconds */
  const waiting=async profile=>(await fresh().telegramApi(profile,'trial-awaiting','GET',{})).rows;
  const forPm=await waiting(pm);
  assert.deepEqual(forPm.map(r=>[r.formNo,r.role]).sort(),[['TF/2','pm'],['TF/3','pm']],'a FAIL waits for nobody');
  assert.equal(forPm[0].attachments,undefined,'no files in the list');
  assert.equal(forPm[0].fields['Referred by'],'Suresh');
  assert.equal(JSON.stringify(forPm).includes('2345000000'),false,'no Aadhaar number in the list');
  assert.deepEqual((await waiting(trainer)).map(r=>[r.formNo,r.role,r.trainers]),[['TF/1','trainer',['jayanttrainer']]]);
  assert.deepEqual(await waiting(stranger),[]);
  assert.deepEqual(await waiting(login('gulnawaz',['Approval Management'])),[],'no Employee Master menu, no trial forms');

  const decide=(profile,input)=>fresh().telegramApi(profile,'trial-decide','POST',input);
  await assert.rejects(decide(stranger,{reviewer:'pm',formNos:['TF/2'],approved:true}),{status:403});
  await assert.rejects(decide(pm,{reviewer:'pm',formNos:['TF/2'],approved:false}),/Write the reason/);
  await assert.rejects(decide(pm,{reviewer:'pm',formNos:['TF/2','TF/1'],approved:true}),{status:409},'one that is not at this step stops them all');
  assert.equal((await decide(pm,{reviewer:'pm',formNos:['TF/2','TF/3'],approved:true})).stage,'ohr');
  const saved=(await pool.query("SELECT data FROM hr_records WHERE kind='trialForms' AND code='TF/2'")).rows[0].data;
  assert.deepEqual([saved.pendingRole,saved.docs.dl,saved.attachments.length,saved.fields['Referred by'],saved.site],['ohr','Yes',1,'Suresh','Jayant OB East'],'the saved form is kept whole');
  assert.deepEqual(await waiting(pm),[]);
  assert.deepEqual((await waiting(login('officehr'))).map(r=>r.formNo).sort(),['TF/2','TF/3']);
  const toOffice=(await pool.query("SELECT message FROM hr_telegram_outbox WHERE actor='officehr' AND event_key LIKE 'trial-approval:%'")).rows;
  assert.equal(toOffice.length,1,'one Telegram message for the batch');
  await assert.rejects(decide(pm,{reviewer:'pm',formNos:['TF/2'],approved:true}),{status:409},'not twice');
  assert.equal((await decide(login('officehr'),{reviewer:'ohr',formNos:['TF/3'],approved:false,note:'Licence expired'})).stage,'reject');
  assert.deepEqual((await waiting(login('officehr'))).map(r=>r.formNo),['TF/2']);

  // The Driver Trainer's result from the popup: the file is needed, the saved details and documents stay.
  const result=(profile,input)=>fresh().telegramApi(profile,'trial-popup-result','POST',input),file={name:'result.pdf',mime:'application/pdf',data:'QUJDRA=='};
  await assert.rejects(result(pm,{formNo:'TF/1',result:'PASS',file}),{status:403});
  await assert.rejects(result(trainer,{formNo:'TF/1',result:'PASS'}),/Upload the trial result file/);
  await assert.rejects(result(trainer,{formNo:'TF/1',result:'FAIL',file}),/Write the reason/);
  await result(trainer,{formNo:'TF/1',result:'PASS',file});
  const judged=(await pool.query("SELECT data FROM hr_records WHERE kind='trialForms' AND code='TF/1'")).rows[0].data;
  assert.deepEqual([judged.stage,judged.fields.Result,judged.fields['Referred by'],judged.company,judged.attachments.map(a=>a.name)],['RESULT','PASS','Suresh','CMLL',['result.pdf']]);
  assert.deepEqual((await waiting(pm)).map(r=>r.formNo),['TF/1'],'now it is the PM\'s turn');
  await assert.rejects(result(trainer,{formNo:'TF/1',result:'FAIL',reason:'x',file}),{status:409},'not twice from the popup');
  // Two Driver Trainers: PASS only when both say Yes.
  route.steps[1].approvers=['jayanttrainer','trainertwo'];
  await pool.query("UPDATE hr_records SET data=$1 WHERE kind='joiningHierarchies' AND code='NCL-JAYANT'",[JSON.stringify(route)]);
  await trial(5,{stage:'PART1'});
  await assert.rejects(result(trainer,{formNo:'TF/5',result:'PASS',file}),/Yes from every Driver Trainer/);
  await assert.rejects(result(trainer,{formNo:'TF/5',result:'FAIL',reason:'Weak reversing',file}),/which Driver Trainer said No/);
  await result(trainer,{formNo:'TF/5',result:'FAIL',reason:'Weak reversing',no:['trainertwo'],file});
  assert.equal((await pool.query("SELECT data->'fields'->>'Trainer votes' AS v FROM hr_records WHERE kind='trialForms' AND code='TF/5'")).rows[0].v,'jayanttrainer: YES; trainertwo: NO');
}

// CI runs this only against its disposable PostgreSQL service, never production.
test('the approvals popup: one OTP for many employees and the trial forms of a login',{skip:process.env.HR_QUERY_TEST_DATABASE!=='true',timeout:120000},async()=>{
  assert.equal(process.env.PGDATABASE,'hr_query_test');
  const {default:pg}=await import('pg');
  const setup=new pg.Pool({max:1});
  await setup.query('DROP SCHEMA IF EXISTS approval_popup_test CASCADE; CREATE SCHEMA approval_popup_test');await setup.end();
  const pool=new pg.Pool({max:5,statement_timeout:5000,query_timeout:6000,options:'-c search_path=approval_popup_test'});
  try{await approvalPopupScenario(pool);}finally{await pool.end();}
});
