import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {hierarchyRecipients,createTelegram,deliverTelegram,trialBot,trialOtpMessage,trialClosedNote,closedOtpText,closeTelegramMessages} from './telegram.mjs';
import {trialStatusRoster,trialStatusInvite} from './trial-status-bot.mjs';

/* Two sites with their own people; Regional HR and Directors come from trial-routing.mjs. */
const site=(code,group,people)=>({code,data:{code,group,steps:[
 {stage:1,label:'HR Manager',approvers:[people.hr]},{stage:1,label:'Driver Trainer',approvers:[people.trainer]},
 {stage:1,label:'Project Manager',approvers:[people.pm]},{stage:2,label:'Office HR — either one',approvers:[people.ohr]},
 {stage:2,label:'HR Manager — either one',approvers:[]},{stage:2,label:'Final approval — any one',approvers:[]}]}});
const rows=[site('NCL-JAYANT','NCL',{hr:'amitsingh',trainer:'jayanttrainer',pm:'gulnawaz',ohr:'apurvakopulwar'}),
 site('WCL-SASTI','WCL',{hr:'sastihr',trainer:'sastitrainer',pm:'sastipm',ohr:'sastiohr'})];
const db={query:async()=>({rows})};
const actors=async(stage,siteName)=>(await hierarchyRecipients(db,stage,{site:siteName})).map(r=>r.actor);

test('each trial step reaches only the next person of that site',async()=>{
 assert.deepEqual(await actors('part1','Jayant OB East'),['jayanttrainer'],'Site HR starts → only the Driver Trainer of Jayant');
 assert.deepEqual(await actors('part1','Sasti OB'),['sastitrainer']);
 assert.deepEqual(await actors('result','Jayant OB East'),['gulnawaz'],'trial PASS / FAIL → only the PM of Jayant');
 assert.deepEqual(await actors('ohr','Jayant OB East'),['apurvakopulwar'],'PM approves → only Office HR of Jayant');
 assert.deepEqual(await actors('rhr','Jayant OB East'),['vinodpinjarkar'],'NCL → Vinod Pinjarkar');
 assert.deepEqual(await actors('rhr','Sasti OB'),['viratsingh'],'WCL → Virat Singh');
 assert.deepEqual((await actors('director','Sasti OB')).sort(),['manishchadda','mohitchadda','rahulchadda']);
});

test('the roster lists everyone on the trial routes in route order, without the offices',async()=>{
 const recipients=await hierarchyRecipients(db,'all');
 const roster=trialStatusRoster([...recipients,{actor:'mayuriumate',site:'Nagpur Office',role:'HR Manager'}],['Jayant OB East','Sasti OB']);
 const by=actor=>roster.find(p=>p.actor===actor);
 assert.equal(roster[0].stage,'Site HR');
 assert.deepEqual(by('jayanttrainer').roles,['Driver Trainer · Jayant OB East']);
 assert.deepEqual(by('mohitchadda').roles,['Director · all sites']);
 assert.deepEqual(by('vinodpinjarkar').roles,['Regional HR · Jayant OB East']);
 assert.equal(by('mayuriumate'),undefined);
 assert.match(trialStatusInvite({roles:['PM · Jayant OB East'],url:'https://t.me/x?start=y',botUsername:'CMLLTrialStatusBot'}),/@CMLLTrialStatusBot[\s\S]*Your step: PM · Jayant OB East[\s\S]*https:\/\/t\.me\/x\?start=y/);
});

const withEnv=async(values,fn)=>{const old=Object.fromEntries(Object.keys(values).map(k=>[k,process.env[k]]));Object.assign(process.env,values);
 try{return await fn();}finally{for(const [k,v] of Object.entries(old))if(v===undefined)delete process.env[k];else process.env[k]=v;}};
const trialStatusEnv={TELEGRAM_TRIAL_STATUS_BOT_TOKEN:'ts-token',TELEGRAM_TRIAL_STATUS_BOT_USERNAME:'CMLLTrialStatusBot',TELEGRAM_TRIAL_STATUS_WEBHOOK_SECRET:'ts-secret'};

test('trial messages use the Trial Status bot once it is set up',async()=>{
 await withEnv({TELEGRAM_TRIAL_STATUS_BOT_TOKEN:'',TELEGRAM_TRIAL_STATUS_BOT_USERNAME:''},async()=>assert.equal(trialBot(),'trial'));
 await withEnv(trialStatusEnv,async()=>assert.equal(trialBot(),'trial-status'));
});

test('a personal Trial Status link connects that login on the Trial Status bot',async()=>{
 await withEnv(trialStatusEnv,async()=>{const writes=[];
  const db={release(){},async query(s,v){writes.push([s,v]);if(s.startsWith('INSERT INTO hr_telegram_trial_status_updates'))return {rowCount:1};
   if(s.startsWith('DELETE FROM hr_telegram_link_tokens')){assert.equal(v[0],createHash('sha256').update('c'.repeat(32)).digest('hex'));return {rows:[{actor:'jayanttrainer',bot:'trial-status'}]};}
   if(s.startsWith('SELECT actor'))return {rows:[]};return {rows:[],rowCount:1};}};
  await createTelegram({connect:async()=>db}).telegramWebhook('ts-secret',{update_id:7,message:{chat:{type:'private',id:789},from:{id:789},text:'/start '+'c'.repeat(32)}},'trial-status');
  const binding=writes.find(([s])=>s.startsWith('INSERT INTO hr_telegram_accounts'));
  assert.deepEqual(binding[1],['jayanttrainer','789',false,false,false,false,true,false,false]);
  assert.ok(writes.some(([s,v])=>s.startsWith('UPDATE hr_telegram_outbox')&&v[1]==='trial-status'),'waiting trial messages are retried at once');
  assert.ok(!writes.some(([s])=>s.startsWith('INSERT INTO hr_telegram_updates')),'Trial Status updates are kept apart from the other bots');
 });
});

test('Trial Status messages leave on the Trial Status bot, never on CMLL HR',async()=>{
 await withEnv({...trialStatusEnv,TELEGRAM_MT_BOT_TOKEN:'mt',TELEGRAM_MT_BOT_USERNAME:'CMLLHRBOT',TELEGRAM_MT_WEBHOOK_SECRET:'mt-secret'},async()=>{
  const sent=[];const db={release(){},async query(s){if(s.startsWith('SELECT o.'))return {rows:[{id:1,bot:'trial-status',actor:'gulnawaz',chat_id:'55',mt_hr_enabled:true,message:'m'}]};return {rows:[]};}};
  await deliverTelegram({connect:async()=>db},async(chat,text,bot)=>{sent.push([chat,bot]);});
  assert.deepEqual(sent,[['55','trial-status']]);
 });
});

/* Owner, 21 Nov 2026: the PM approves directly like the Driver Trainer; only Directors approve by OTP. */
test('the PM approves directly in HRMS (no OTP) and the form moves to Office HR',async()=>{
 await withEnv(trialStatusEnv,async()=>{
  const records=new Map([['trialForms:TF/1',{id:'f1',code:'TF/1',data:{formNo:'TF/1',site:'Jayant OB East',fields:{Result:'PASS','Name of candidate':'Ramesh Yadav'},history:[],pendingRole:'pm'}}]]);
  const outbox=[];
  const db={release(){},async query(sql,v=[]){
   if(/^(BEGIN|COMMIT|ROLLBACK)/.test(sql))return {rows:[]};
   if(sql.includes("kind='joiningHierarchies'"))return {rows};
   if(sql.includes("kind='trialForms' AND code = ANY"))return {rows:v[0].map(code=>records.get('trialForms:'+code)).filter(Boolean)};
   if(sql.includes("SELECT id,data FROM hr_records WHERE kind='trialForms' AND code=$1"))return {rows:[records.get('trialForms:'+v[0])].filter(Boolean)};
   if(sql.startsWith('UPDATE hr_records SET data=$1,status=$2')){const r=[...records.values()].find(x=>x.id===v[3]);r.data=v[0];return {rowCount:1};}
   if(sql.includes("kind='trialOtps'")&&sql.startsWith('SELECT'))return {rows:[records.get('trialOtps:'+v[0])].filter(Boolean)};
   if(sql.includes("'trialOtps'")&&sql.startsWith('INSERT')){records.set('trialOtps:'+v[0],{data:v[2]});return {rowCount:1};}
   if(sql.includes("kind='trialOtps'")&&sql.startsWith('UPDATE')){records.get('trialOtps:'+v[0]).data=v[1];return {rowCount:1};}
   if(sql.startsWith('INSERT INTO hr_telegram_outbox')){outbox.push({actor:v[1],message:v[2],bot:v[3],markup:JSON.parse(v[4]||'null')});return {rowCount:1};}
   if(sql.startsWith('INSERT INTO hr_telegram_files'))return {rows:[{id:1}]};
   return {rows:[],rowCount:1};}};
  const pool={query:db.query,connect:async()=>db},service=createTelegram(pool);
  const ohr={actor:'apurvakopulwar',name:'Apurva Kopulwar',permissions:{hrDesktopAccess:['Employee Master'],hrAccountStatus:'Active',hrTrialAssignments:[{role:'Office HR',sites:[{code:'NCL-JAYANT'}]}]}};
  const target={site:'Jayant OB East',region:'NCL'};
  const pm={...ohr,actor:'gulnawaz',name:'PM Sir',permissions:{...ohr.permissions,hrTrialAssignments:[{role:'PM',sites:[{code:'NCL-JAYANT'}]}]}};
  await assert.rejects(service.telegramApi(ohr,'trial-otp','POST',{...target,reviewer:'pm',formNos:['TF/1']}),{status:400},'there is no PM OTP any more');
  await assert.rejects(service.telegramApi(ohr,'trial-approval','POST',{...target,reviewer:'pm',approved:true,rows:[{formNo:'TF/1',fields:{Result:'PASS'}}]}),{status:403},'only the PM approves the PM step');
  const out=await service.telegramApi(pm,'trial-approval','POST',{...target,reviewer:'pm',approved:true,rows:[{formNo:'TF/1',fields:{Result:'PASS','Name of candidate':'Ramesh Yadav'}}]});
  assert.equal(out.stage,'ohr');
  assert.equal(records.get('trialForms:TF/1').data.pendingRole,'ohr');
  assert.equal(records.get('trialForms:TF/1').data.history[0].action,'Approved');
  assert.deepEqual(outbox.map(o=>o.actor),['apurvakopulwar'],'after the PM, the form goes to Office HR');
  assert.deepEqual(outbox[0].markup.inline_keyboard[0].map(b=>b.text),['✅ Approve','❌ Decline']);
 });
});

test('a PASS goes to the PM with Approve and Decline buttons; Office HR is not asked for a PM OTP',async()=>{
 await withEnv(trialStatusEnv,async()=>{
  const outbox=[];
  const db={release(){},async query(sql,v=[]){
   if(sql.includes("kind='joiningHierarchies'"))return {rows};
   if(sql.startsWith('INSERT INTO hr_telegram_outbox')){outbox.push({key:v[0],actor:v[1],message:v[2],bot:v[3],markup:JSON.parse(v[4]||'null')});return {rowCount:1};}
   if(sql.startsWith('INSERT INTO hr_telegram_files'))return {rows:[{id:1}]};
   if(sql.includes('RETURNING id'))return {rows:[{id:'new'}]};
   return {rows:[],rowCount:1};}};
  const service=createTelegram({query:db.query,connect:async()=>db});
  const trainer={actor:'jayanttrainer',name:'Rakesh Singh',permissions:{hrDesktopAccess:['Employee Master'],hrAccountStatus:'Active',hrTrialAssignments:[{role:'Driver Trainer',sites:[{code:'NCL-JAYANT'}]}]}};
  const files=[{name:'r.pdf',mime:'application/pdf',kind:'trialResult',data:'QQ=='},{name:'v.mp4',mime:'video/mp4',kind:'drivingVideo',data:'QQ=='}];
  const send=(formNo,Result)=>service.telegramApi(trainer,'trial-result','POST',{formNo,site:'Jayant OB East',region:'NCL',fields:{Result,'Name of candidate':'Ramesh Yadav','If FAIL – reason':Result==='FAIL'?'Could not reverse':''},attachments:files});
  await send('TF/9','PASS');
  assert.deepEqual(outbox.map(o=>[o.actor,o.bot]),[['gulnawaz','trial-status']],'only the PM is told');
  assert.deepEqual(outbox[0].markup?.inline_keyboard[0].map(b=>b.text),['✅ Approve','❌ Decline'],'the PM approves on Telegram');
  assert.doesNotMatch(outbox[0].message,/OTP/);
  outbox.length=0;
  await send('TF/10','FAIL');
  assert.deepEqual(outbox.map(o=>o.actor),['gulnawaz'],'a failed candidate goes to the PM only');
 });
});

/* Owner, 21 Nov 2026: Directors approve two ways – directly (HRMS or Telegram Approve), or by OTP through Office HR when out of station. */
test('Directors get Approve buttons and approve directly; the OTP through Office HR still works as the backup',async()=>{
 await withEnv(trialStatusEnv,async()=>{
  const at='2026-11-21T06:00:00Z',approved=role=>({role,action:'Approved',by:role,at});
  const form=(formNo,history,pendingRole)=>['trialForms:'+formNo,{id:formNo,code:formNo,data:{formNo,site:'Jayant OB East',resultAt:'2026-11-21T05:00:00Z',fields:{Result:'PASS','Name of candidate':'Cand '+formNo},history,pendingRole}}];
  const records=new Map([form('TF/20',[approved('pm'),approved('ohr')],'rhr'),form('TF/21',[approved('pm'),approved('ohr'),approved('rhr')],'director')]);
  const outbox=[],groups=[];
  const db={release(){},async query(sql,v=[]){
   if(/^(BEGIN|COMMIT|ROLLBACK)/.test(sql))return {rows:[]};
   if(sql.includes("kind='joiningHierarchies'"))return {rows};
   if(sql.includes("kind='trialForms' AND code = ANY"))return {rows:v[0].map(code=>records.get('trialForms:'+code)).filter(Boolean)};
   if(sql.includes("SELECT id,data FROM hr_records WHERE kind='trialForms' AND code=$1"))return {rows:[records.get('trialForms:'+v[0])].filter(Boolean)};
   if(sql.startsWith('UPDATE hr_records SET data=$1,status=$2')){const r=[...records.values()].find(x=>x.id===v[3]);r.data=v[0];return {rowCount:1};}
   if(sql.includes("kind='trialApprovals' AND status='PENDING'")&&sql.startsWith('SELECT'))return {rows:groups.filter(g=>g.role===v[0]&&JSON.stringify(g.formNos)===v[1]).map(g=>({code:g.code}))};
   if(sql.includes("'trialApprovals'")&&sql.startsWith('INSERT')){groups.push({code:v[0],...v[2]});return {rowCount:1};}
   if(sql.includes("kind='trialOtps'")&&sql.startsWith('SELECT'))return {rows:[records.get('trialOtps:'+v[0])].filter(Boolean)};
   if(sql.includes("'trialOtps'")&&sql.startsWith('INSERT')){records.set('trialOtps:'+v[0],{data:v[2]});return {rowCount:1};}
   if(sql.includes("kind='trialOtps'")&&sql.startsWith('UPDATE')){records.get('trialOtps:'+v[0]).data=v[1];return {rowCount:1};}
   if(sql.startsWith('INSERT INTO hr_telegram_outbox')){outbox.push({actor:v[1],message:v[2],markup:JSON.parse(v[4]||'null')});return {rowCount:1};}
   if(sql.startsWith('INSERT INTO hr_telegram_files'))return {rows:[{id:1}]};
   return {rows:[],rowCount:1};}};
  const service=createTelegram({query:db.query,connect:async()=>db});
  const person=(actor,role)=>({actor,name:actor,permissions:{hrDesktopAccess:['Employee Master'],hrAccountStatus:'Active',hrTrialAssignments:[{role,sites:[{code:'NCL-JAYANT'}]}]}});
  const target={site:'Jayant OB East',region:'NCL'};
  /* Regional HR approves → the three Directors get Approve / Decline; Office HR is told about the OTP backup, without buttons */
  const rhr=await service.telegramApi(person('vinodpinjarkar','Regional HR'),'trial-approval','POST',{...target,reviewer:'rhr',approved:true,rows:[{formNo:'TF/20',fields:{Result:'PASS'}}]});
  assert.equal(rhr.stage,'director');
  const directors=outbox.filter(o=>o.markup);
  assert.deepEqual(directors.map(o=>o.actor).sort(),['manishchadda','mohitchadda','rahulchadda']);
  assert.deepEqual(directors[0].markup.inline_keyboard[0].map(b=>b.text),['✅ Approve','❌ Decline']);
  const backup=outbox.filter(o=>!o.markup);
  assert.deepEqual(backup.map(o=>o.actor),['apurvakopulwar']);
  assert.match(backup[0].message,/out of station[\s\S]*Request OTP from Directors/);
  /* a Director approves directly in HRMS: cleared to join */
  const direct=await service.telegramApi(person('mohitchadda','Director'),'trial-approval','POST',{...target,reviewer:'director',approved:true,rows:[{formNo:'TF/20',fields:{Result:'PASS'}}]});
  assert.equal(direct.stage,'final');
  /* the OTP backup: Office HR requests it, the Director's message keeps Approve, Office HR enters the OTP */
  outbox.length=0;
  const ohr=person('apurvakopulwar','Office HR');
  await service.telegramApi(ohr,'trial-otp','POST',{...target,reviewer:'director',formNos:['TF/21']});
  assert.deepEqual(outbox.map(o=>o.actor).sort(),['manishchadda','mohitchadda','rahulchadda']);
  assert.deepEqual(outbox[0].markup.inline_keyboard[0].map(b=>b.text),['✅ Approve','❌ Decline']);
  const otp=outbox[0].message.match(/OTP: (\d{6})/)[1];
  const viaOtp=await service.telegramApi(ohr,'trial-otp-verify','POST',{...target,reviewer:'director',formNos:['TF/21'],otp});
  assert.equal(viaOtp.stage,'final');
 });
});

/* 20 Nov 2026: the PM's OTP was stuck behind messages for people who never linked a bot. */
test('a deliverable OTP is sent in the same sweep even behind many unlinked recipients',async()=>{
 await withEnv(trialStatusEnv,async()=>{
  const queue=[...Array.from({length:80},(_,i)=>({id:i+1,bot:'leave',actor:'nobody'+i,chat_id:null,message:'old'})),{id:81,bot:'trial-status',actor:'gulnawaz',chat_id:'55',message:'OTP: 123456'}];
  let sql='';const db={release(){},async query(s){if(s.startsWith('SELECT o.')){sql=s;return {rows:queue};}return {rows:[]};}};
  const sent=[];await deliverTelegram({connect:async()=>db},async(chat,text,bot)=>{sent.push([chat,text,bot]);});
  assert.match(sql,/LIMIT 100 /);
  assert.deepEqual(sent,[['55','OTP: 123456','trial-status']]);
 });
});
test('one sweep sends at most five messages; the rest stay due',async()=>{
 await withEnv(trialStatusEnv,async()=>{
  const queue=Array.from({length:8},(_,i)=>({id:i+1,bot:'trial-status',actor:'p'+i,chat_id:String(i),message:'m'}));
  const writes=[];const db={release(){},async query(s,v){if(s.startsWith('SELECT o.'))return {rows:queue};writes.push([s,v]);return {rows:[]};}};
  let sent=0;await deliverTelegram({connect:async()=>db},async()=>{sent++;});
  assert.equal(sent,5);
  assert.equal(writes.filter(([s])=>s.includes("state='SENT'")).length,5);
 });
});

/* Owner, 5 Dec 2026 ("fix the same in the trial form's Directors' OTP too"): once a trial step is decided, every Telegram
   message carrying its Approve / Decline buttons is closed with the result; a Resend closes the older OTP messages. */
const tick=()=>new Promise(resolve=>setImmediate(resolve));
test('a closed trial OTP message keeps the candidates and the site, loses the OTP and says the result',()=>{
 const message=trialOtpMessage({reviewer:'director',forms:[{formNo:'TF/21',fields:{'Name of candidate':'Sumit Kumar Jha'}}],otp:'292625',requestedBy:'Apurva',site:'Jayant OB East'});
 const note=trialClosedNote({approved:['Sumit Kumar Jha'],by:'Directors (OTP entered by Apurva)',at:'2026-12-05T14:24:00Z',final:true});
 assert.match(note,/^✅ Approved by Directors \(OTP entered by Apurva\) on .+ – Sumit Kumar Jha\. Cleared to join\.\nNothing more to do here\.$/);
 const text=closedOtpText(message,note);
 assert.match(text,/FINAL APPROVAL – DIRECTORS[\s\S]*Sumit Kumar Jha – TF\/21[\s\S]*Site: Jayant OB East\n\n✅ Approved by Directors/);
 assert.doesNotMatch(text,/292625|Tell this OTP/);
 assert.equal(trialClosedNote({approved:['A'],declined:['B','C'],by:'Mohit',at:'2026-12-05T14:24:00Z'}).split('\n').length,3,'a batch tap says who was approved and who was declined');
 assert.match(trialClosedNote({declined:['B'],by:'Mohit',at:'2026-12-05T14:24:00Z'}),/^❌ Rejected by Mohit on .+ – B\.\nNothing more to do here\.$/);
});
test('closing by a trial approval\'s code looks at the buttons of the messages, whatever their key',async()=>{
 const calls=[];const pool={async query(s,v){calls.push([s,v]);return {rows:[]};}};
 assert.deepEqual(await closeTelegramMessages(pool,{markupLike:'%ta:TA-0123456789AB:%',note:'done'},async()=>{}),{closed:0,edited:0});
 assert.match(calls[0][0],/WHERE markup IS NOT NULL AND markup::text LIKE \$3 AND event_key LIKE \$1 AND event_key<>\$2 AND closed_at IS NULL RETURNING/);
 assert.deepEqual(calls[0][1],['%','','%ta:TA-0123456789AB:%']);
});
test('trial Directors\' step: Resend closes the older OTP messages; the OTP accepted or a Director\'s decision closes every message of it',async()=>{
 await withEnv(trialStatusEnv,async()=>{
  const at='2026-11-21T06:00:00Z',approved=role=>({role,action:'Approved',by:role,at});
  const form=(formNo,history,pendingRole)=>['trialForms:'+formNo,{id:formNo,code:formNo,data:{formNo,site:'Jayant OB East',resultAt:'2026-11-21T05:00:00Z',fields:{Result:'PASS','Name of candidate':'Cand '+formNo},history,pendingRole}}];
  const records=new Map([form('TF/20',[approved('pm'),approved('ohr')],'rhr'),form('TF/21',[approved('pm'),approved('ohr'),approved('rhr')],'director')]);
  const outbox=[],groups=[],closed=[],decided=[];
  const db={release(){},async query(sql,v=[]){
   if(/^(BEGIN|COMMIT|ROLLBACK)/.test(sql))return {rows:[]};
   if(sql.includes("kind='joiningHierarchies'"))return {rows};
   if(sql.includes("kind='trialForms' AND code = ANY"))return {rows:v[0].map(code=>records.get('trialForms:'+code)).filter(Boolean)};
   if(sql.includes("SELECT id,data FROM hr_records WHERE kind='trialForms' AND code=$1"))return {rows:[records.get('trialForms:'+v[0])].filter(Boolean)};
   if(sql.startsWith('UPDATE hr_records SET data=$1,status=$2')){const r=[...records.values()].find(x=>x.id===v[3]);r.data=v[0];return {rowCount:1};}
   if(sql.startsWith("UPDATE hr_records SET status='CLOSED',data=data||$3::jsonb")){const hit=groups.filter(g=>!g.closed&&g.role===v[0]&&v[1].some(f=>g.formNos.includes(f)));
    for(const g of hit){g.closed=true;decided.push({code:g.code,...JSON.parse(v[2])});}return {rows:hit.map(g=>({code:g.code}))};}
   if(sql.includes("kind='trialApprovals' AND status='PENDING'")&&sql.startsWith('SELECT'))return {rows:groups.filter(g=>!g.closed&&g.role===v[0]&&JSON.stringify(g.formNos)===v[1]).map(g=>({code:g.code}))};
   if(sql.includes("'trialApprovals'")&&sql.startsWith('INSERT')){groups.push({code:v[0],...v[2]});return {rowCount:1};}
   if(sql.includes("kind='trialOtps'")&&sql.startsWith('SELECT'))return {rows:[records.get('trialOtps:'+v[0])].filter(Boolean)};
   if(sql.includes("'trialOtps'")&&sql.startsWith('INSERT')){records.set('trialOtps:'+v[0],{data:v[2]});return {rowCount:1};}
   if(sql.includes("kind='trialOtps'")&&sql.startsWith('UPDATE')){records.get('trialOtps:'+v[0]).data=v[1];return {rowCount:1};}
   if(sql.startsWith('INSERT INTO hr_telegram_outbox')){outbox.push({key:v[0],actor:v[1],message:v[2],markup:JSON.parse(v[4]||'null')});return {rowCount:1};}
   if(sql.startsWith('INSERT INTO hr_telegram_files'))return {rows:[{id:1}]};
   return {rows:[],rowCount:1};}};
  const service=createTelegram({query:db.query,connect:async()=>db},{closeMessages:async(_pool,input)=>{closed.push(input);}});
  const person=(actor,role)=>({actor,name:actor,permissions:{hrDesktopAccess:['Employee Master'],hrAccountStatus:'Active',hrTrialAssignments:[{role,sites:[{code:'NCL-JAYANT'}]}]}});
  const target={site:'Jayant OB East',region:'NCL'},ohr=person('apurvakopulwar','Office HR');
  /* the first OTP closes nothing */
  await service.telegramApi(ohr,'trial-otp','POST',{...target,reviewer:'director',formNos:['TF/21']});await tick();
  assert.deepEqual(closed,[]);
  const firstKey=outbox[0].key,otpKey=firstKey.replace(/:0$/,'');
  assert.match(firstKey,/^trial-otp:TO-[0-9A-F]{12}:0$/);
  const group=groups.find(g=>g.role==='director'&&g.formNos.includes('TF/21'));
  /* Resend: the older OTP messages of these forms are closed, the new one stays open */
  outbox.length=0;
  /* one Resend a minute (security audit, finding 6) */
  await assert.rejects(service.telegramApi(ohr,'trial-otp','POST',{...target,reviewer:'director',formNos:['TF/21']}),{status:429,message:/less than a minute ago/});
  assert.equal(outbox.length,0);
  const saved=[...records].find(([k])=>k.startsWith('trialOtps:'))[1];saved.data={...saved.data,requestedAt:new Date(Date.now()-61000).toISOString(),wrongTotal:4};
  await service.telegramApi(ohr,'trial-otp','POST',{...target,reviewer:'director',formNos:['TF/21']});await tick();
  assert.equal(saved.data===undefined,false);assert.equal([...records].find(([k])=>k.startsWith('trialOtps:'))[1].data.wrongTotal,4,'wrong tries are carried into the new OTP');
  assert.equal(outbox[0].key,otpKey+':1');
  assert.deepEqual(closed.map(c=>[c.like,c.except]),[[otpKey+':%',otpKey+':1']]);
  assert.match(closed[0].note,/This OTP no longer works: a new OTP was sent/);
  assert.ok(outbox[0].markup.inline_keyboard.flat().some(b=>b.callback_data===`ta:${group.code}:a`),'the new OTP message carries the same Approve button');
  /* the OTP accepted: the approval message and every OTP message of these forms are closed with who entered it */
  closed.length=0;
  const otp=outbox[0].message.match(/OTP: (\d{6})/)[1];
  const viaOtp=await service.telegramApi(ohr,'trial-otp-verify','POST',{...target,reviewer:'director',formNos:['TF/21'],otp});await tick();
  assert.equal(viaOtp.stage,'final');
  assert.deepEqual(closed.map(c=>c.markupLike||c.like),[`%ta:${group.code}:%`,otpKey+':%']);
  for(const c of closed)assert.match(c.note,/^✅ Approved by Directors \(OTP entered by apurvakopulwar\) on .+ – Cand TF\/21\. Cleared to join\.\nNothing more to do here\.$/);
  assert.deepEqual(decided.find(d=>d.code===group.code).decision,'approved','a later tap is answered "Already approved by …"');
  /* a Director rejects another form in HRMS: the messages with that approval's buttons are closed for all the Directors */
  await service.telegramApi(person('vinodpinjarkar','Regional HR'),'trial-approval','POST',{...target,reviewer:'rhr',approved:true,rows:[{formNo:'TF/20',fields:{Result:'PASS'}}]});await tick();
  const second=groups.find(g=>g.role==='director'&&g.formNos.includes('TF/20'));
  closed.length=0;
  await service.telegramApi(person('mohitchadda','Director'),'trial-approval','POST',{...target,reviewer:'director',approved:false,note:'Not fit',rows:[{formNo:'TF/20',fields:{Result:'PASS'}}]});await tick();
  assert.deepEqual(closed.map(c=>c.markupLike),[`%ta:${second.code}:%`]);
  assert.match(closed[0].note,/^❌ Rejected by mohitchadda on .+ – Cand TF\/20\.\nNothing more to do here\.$/);
  assert.equal(decided.find(d=>d.code===second.code).decidedBy,'mohitchadda');
 });
});
