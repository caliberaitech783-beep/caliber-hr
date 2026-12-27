import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {trialReviewStage} from './trial-review.mjs';
import {trialAccess,requireTrialRole,trialRoleLabels,assignedTrialSites} from './trial-access.mjs';
const assignedHierarchy=(actor='hr')=>({code:'NCL-JAYANT',data:{group:'NCL',steps:Object.values(trialRoleLabels).map(label=>({label,approvers:[actor]}))}});
test('admin access is read-only and each assigned user receives only their hierarchy role',async()=>{
 const db={query:async()=>({rows:[{code:'NCL-DUDE',data:{group:'NCL',steps:Object.entries(trialRoleLabels).map(([role,label])=>({label,approvers:[role==='hr'?'ankittiwari':role]}))}}]})};
 const target={site:'Dudhichua OB East'};
 assert.deepEqual(await trialAccess(db,{actor:'admin',permissions:{hrDesktopAccess:['Master Configuration']}},target),{roles:[],overview:true});
 assert.deepEqual(await trialAccess(db,{actor:'unassigned',permissions:{hrDesktopAccess:['Employee Master']}},target),{roles:[],overview:false});
 for(const role of Object.keys(trialRoleLabels)){
  const profile={actor:role==='hr'?'ankittiwari':role,permissions:{site:'NCL-DUDE'}};
  assert.deepEqual(await trialAccess(db,profile,target),{roles:[role],overview:false});
  await requireTrialRole(db,profile,role,target);
  await assert.rejects(requireTrialRole(db,{...profile,permissions:{site:'NCL-JAYANT'}},role,target),{status:403});
 }
 for(const [route,reviewer] of [['trial-part1',''],['trial-result',''],['trial-batch-result',''],['trial-forms',''],['trial-approval','pm']]){
  await assert.rejects(createTelegram(db).telegramApi({actor:'admin',permissions:{hrDesktopAccess:['Employee Master']}},route,'POST',{...target,reviewer}),{status:403});
 }
 const admin={actor:'admin',permissions:{hrDesktopAccess:['Employee Master','Master Configuration']}};
 const beforeSelection=await createTelegram({query:async()=>assert.fail('No site query before site selection')}).telegramApi(admin,'trial-trainer','POST',{site:''});
 assert.deepEqual(beforeSelection.roles,[]);assert.equal(beforeSelection.overview,true);
 await assert.rejects(requireTrialRole(db,admin,'hr',{site:''}),{status:403});
 const access=await createTelegram(db).telegramApi(admin,'trial-trainer','POST',target);
 assert.deepEqual(access.roles,[]);assert.equal(access.overview,true);
 const disabled={query:async()=>({rows:[]})};
 await assert.rejects(requireTrialRole(disabled,{actor:'ankittiwari',permissions:{}},'hr',target),{status:403});
});
test('trial reviews cannot skip PM, Office HR, Regional HR or Director',()=>{
 const roles=['pm','ohr','rhr','director'];
 const approvals=roles.map(role=>({role,action:'Approved',at:'2026-11-19T12:00:00Z'}));
 for(let index=0;index<=roles.length;index++)assert.equal(trialReviewStage(approvals.slice(0,index)),roles[index]||'done');
 assert.equal(trialReviewStage(approvals.filter(h=>h.role!=='ohr')),'ohr');
 assert.equal(trialReviewStage(approvals,'2026-11-19T13:00:00Z'),'pm');
});
test('Pulse User Master Trial role-site assignments drive workflow authority',async()=>{
 const db={query:async()=>assert.fail('Pulse assignments must not depend on the legacy hierarchy')};
 const assignment=(role,site='WCL-SASTI')=>({role,allSites:false,sites:[{code:site,name:'Sasti OC',region:'WCL'}]});
 for(const [role,workflowRole] of Object.entries({PM:'pm','HR Manager':'hr','Driver Trainer':'trainer','Office HR':'ohr','Regional HR':'rhr',Director:'director'})){
  const profile={actor:'pulse-user',permissions:{hrAccountStatus:'Active',hrTrialAssignments:[assignment(role)],hrDesktopAccess:['Employee Master']}};
  assert.deepEqual(await trialAccess(db,profile,{site:'Sasti OB'}),{roles:[workflowRole],overview:false});
  assert.deepEqual(await trialAccess(db,profile,{site:'Jayant OB East'}),{roles:[],overview:false});
 }
 assert.deepEqual(await trialAccess(db,{actor:'admin',permissions:{hrAccountStatus:'Active',hrTrialAssignments:[{role:'Trial Admin',allSites:true,sites:[]}]}},{site:'Jayant OB East'}),{roles:[],overview:true});
 assert.deepEqual(await trialAccess(db,{actor:'inactive',permissions:{hrAccountStatus:'Inactive',hrTrialAssignments:[assignment('PM')]}},{site:'Sasti OB'}),{roles:[],overview:false});
});
test('Pulse Trial assignments freeze a user to only their assigned sites',()=>{
 const profile={permissions:{hrAccountStatus:'Active',site:'All Sites',hrTrialAssignments:[{role:'HR Manager',allSites:false,sites:[{code:'WCL-DHOPTALA',name:'Dhoptala OB'}]}]}};
 assert.deepEqual(assignedTrialSites(profile).map(site=>site.code),['WCL-DHOPTALA']);
 assert.equal(assignedTrialSites({permissions:{hrAccountStatus:'Active',hrTrialAssignments:[{role:'Trial Admin',allSites:true,sites:[]}]}}),null);
 assert.deepEqual(assignedTrialSites({...profile,permissions:{...profile.permissions,hrAccountStatus:'Inactive'}}),[]);
});
test('an assigned user sees forms that reached their step (later decisions stay visible); admin sees a read-only overview',async()=>{
 const records=[{id:'pm',data:{site:'Jayant OB East',pendingRole:'pm',stage:'RESULT'}},{id:'office',data:{site:'Jayant OB East',pendingRole:'ohr',stage:'APPROVAL'}},{id:'trainer',data:{site:'Jayant OB East',stage:'PART1'}}];
 const pool={query:async sql=>sql.includes("kind='joiningHierarchies'")?{rows:[{code:'NCL-JAYANT',data:{group:'NCL',steps:[{label:'Project Manager',approvers:['pm']}]}}]}:{rows:records}};
 const service=createTelegram(pool),target={site:'Jayant OB East',region:'NCL'};
 const assigned={actor:'pm',permissions:{site:'NCL-JAYANT',hrDesktopAccess:['Employee Master']}};
 assert.deepEqual((await service.telegramApi(assigned,'trial-review-queue','POST',target)).rows.map(row=>row.id),['pm','office']);
 assert.deepEqual((await service.telegramApi({...assigned,actor:'unassigned'},'trial-review-queue','POST',target)).rows,[]);
 const admin={actor:'admin',permissions:{hrDesktopAccess:['Employee Master','Master Configuration']}};
 assert.deepEqual((await service.telegramApi(admin,'trial-review-queue','POST',target)).rows.map(row=>row.id),['pm','office','trainer']);
});
test('every assigned workflow role retains read-only access to a cleared trial and its approval history',async()=>{
 const cleared={id:'cleared',data:{site:'Dudhichua OB East',stage:'CLEARED',pendingRole:'',history:[{role:'pm',action:'Approved',by:'Sanskar'},{role:'ohr',action:'Approved',by:'Office HR'},{role:'rhr',action:'Approved',by:'Regional HR'},{role:'director',action:'Approved',by:'Director'}]}};
 const pool={query:async()=>({rows:[cleared]})};
 for(const role of ['Driver Trainer','PM','Office HR','Regional HR','Director']){
  const profile={actor:role.toLowerCase().replace(/\s/g,''),permissions:{hrDesktopAccess:['Employee Master'],hrAccountStatus:'Active',hrTrialAssignments:[{role,allSites:false,sites:[{code:'NCL-DUDE',name:'Dudhichua East OC'}]}]}};
  const out=await createTelegram(pool).telegramApi(profile,'trial-review-queue','POST',{site:'Dudhichua OB East',region:'NCL'});
  assert.deepEqual(out.rows.map(row=>row.id),['cleared'],role);assert.equal(out.rows[0].history.length,4);
 }
});
test('the approval endpoint rejects Director review while PM is still pending',async()=>{
 const db={release(){},query:async sql=>sql.includes("kind='joiningHierarchies'")?{rows:[assignedHierarchy('admin')]}:sql.includes('SELECT id,data')?{rows:[{id:'trial',data:{fields:{Result:'PASS'},history:[]}}]}:{rows:[]}};
 const service=createTelegram({query:db.query,connect:async()=>db});
 await assert.rejects(service.telegramApi({actor:'admin',permissions:{hrDesktopAccess:['Employee Master']}},'trial-approval','POST',{
  reviewer:'director',approved:true,site:'Jayant OB East',region:'NCL',rows:[{formNo:'TF/2026-27/0001',fields:{Result:'PASS'},history:[{role:'director',action:'Approved'}]}],
 }),{status:409});
});
test('web approval keeps the authenticated Pulse PM role and site assignment',async()=>{
 const stored={id:'trial',data:{site:'Dudhichua OB East',fields:{Result:'PASS','Name of candidate':'Candidate'},history:[],attachments:[]}};
 const db={release(){},async query(sql){if(sql.includes("SELECT id,data FROM hr_records WHERE kind='trialForms'"))return {rows:[stored]};return {rows:[],rowCount:1};}};
 const profile={actor:'sanskarmanoHare'.toLowerCase(),name:'Sanskar Manohare',permissions:{hrDesktopAccess:['Employee Master'],hrAccountStatus:'Active',hrTrialAssignments:[{role:'PM',allSites:false,sites:[{code:'NCL-DUDE',name:'Dudhichua East OC'}]}]}};
 const service=createTelegram({query:db.query,connect:async()=>db}),input={reviewer:'pm',approved:true,site:'Dudhichua OB East',region:'NCL',rows:[{formNo:'TF/2026-27/0010',fields:{Result:'PASS'}}]};
 const approved=await service.telegramApi(profile,'trial-approval','POST',input);
 assert.equal(approved.saved,true);assert.equal(approved.stage,'ohr','the PM approves directly, no OTP (owner, 21 Nov 2026)');
 stored.data.history=[];
 const out=await service.telegramApi(profile,'trial-approval','POST',{...input,approved:false,note:'Licence doubtful'});
 assert.equal(out.saved,true);assert.equal(out.stage,'reject');
});
test('Jayant Step 2 matches old site names and still requires site access and a trial role',async()=>{
 const data={site:'Jayant OB East',formNo:'TF/348',stage:'CLEARED',fields:{Result:'PASS'},attachments:[{kind:'aadhaar'}]};
 const api=createTelegram({async query(sql,args){
  if(sql.includes("kind='trialJoinings'"))return {rows:[]};
  assert.ok(sql.includes("status='ACTIVE' AND code=$1"));
  const [code,scope]=args;
  return {rows:code===data.formNo&&scope.includes(data.site.toLowerCase())?[{data}]:[]};
 }});
 const open=(site,roles=true,joiningStatusOnly=true)=>api.telegramApi({permissions:{site,adminLevel:'Site',hrDesktopAccess:['Employee Master'],hrTrialAssignments:roles?[{role:'HR Manager',sites:[{code:'NCL-JAYANT'}]}]:[]}},'trial-form','POST',{formNo:data.formNo,joiningStatusOnly});
 for(const name of ['Jayant OC','Jayant OB','NCL-JAYANT','NCL-JAYANT-W','Jayant OB West']){
  assert.deepEqual(await open(name),{data:{joined:null}});
  assert.deepEqual((await open(name,true,false)).data.attachments,data.attachments);
 }
 for(const site of ['Majri OB',''])await assert.rejects(open(site),{status:404});
 await assert.rejects(open('Jayant OB',false),{status:403});
 assert.equal((await trialAccess({query:async()=>({rows:[assignedHierarchy()]})},{actor:'hr',permissions:{site:'Jayant OB West'}},data)).roles.includes('hr'),true);
});
test('shared review queue is site-scoped and omits uploaded file payloads',async()=>{
 let query,args;
 const pool={query:async(sql,values)=>{if(sql.includes("kind='joiningHierarchies'"))return {rows:[assignedHierarchy('pm')]};if(sql.includes("kind='trialJoinings'"))return {rows:[{name:'TF/1',data:{formNo:'TF/1',employeeCode:'EMP-1',employeeId:'employee-id'}}]};query=sql;args=values;return {rows:[{id:'trial-id',data:{formNo:'TF/1',history:[],fields:{Result:'PASS'},pendingRole:'pm',attachments:[{data:'private-file'}]}}]};}};
 const service=createTelegram(pool),profile={actor:'pm',permissions:{hrDesktopAccess:['Employee Master'],site:'NCL-JAYANT'}};
 const out=await service.telegramApi(profile,'trial-review-queue','POST',{site:'Jayant OB East',region:'NCL'});
 assert.deepEqual(args[0],['ncl-jayant','jayant ob east','jayant ob','jayant oc','jayant oc east','jayant']);
 assert.deepEqual(args[1],args[0]);
 assert.match(query,/\$2::text\[\] IS NULL/);
 assert.equal(out.rows[0].id,'trial-id');assert.ok(!JSON.stringify(out).includes('private-file'));
 assert.deepEqual(out.rows[0].joined,{employeeCode:'EMP-1',employeeId:'employee-id'});
 await assert.rejects(service.telegramApi({...profile,permissions:{}},'trial-review-queue','POST',{}),{status:403});
});
import {createTelegram,validateTelegramHierarchy,telegramSteps,webhookSecretValid,queueTelegram,deliverTelegram,leaveMessage,trialTrainerFor,requireTrialUploads,keepTrialDocuments} from './telegram.mjs';
test('trial identity documents survive result and approval attachment updates',()=>{
 const old=[{name:'aadhaar.jpg',mime:'image/jpeg',kind:'aadhaar',data:'YWFk'} ,{name:'licence.jpg',mime:'image/jpeg',kind:'drivingLicence',data:'ZGk='}];
 const next=[{name:'result.pdf',mime:'application/pdf',kind:'trialResult',data:'cGRm'}];
 const merged=keepTrialDocuments(old,next);
 assert.deepEqual(merged.map(file=>file.kind),['trialResult','aadhaar','drivingLicence']);
});
test('leave templates distinguish intermediate approval and include verified decision details',()=>{
 const record={code:'LR-1024',name:'Test Employee',data:{fromDate:'2026-10-29',toDate:'2026-10-30',chargeHandedOverTo:'Colleague'}};
 const details={siteName:'Nagpur CO',actor:'hr',name:'HR Manager',telegramId:'123456',at:'2026-10-29T10:00:00Z',comments:'Dates unavailable'};
 const approved=leaveMessage(record,'APPROVED',details);
 for(const text of ['✅ LEAVE REQUEST APPROVED','🏢 Site Name: Nagpur CO','Request ID: LR-1024','Employee: Test Employee','Approved By: HR Manager','Approver Telegram ID: 123456','03:30:00 pm IST','Status: APPROVED','Charge handed over to: Colleague'])assert.ok(approved.includes(text),text);
 const pending=leaveMessage(record,'PENDING',details);assert.match(pending,/Awaiting Regional HR approval/);assert.match(pending,/Status: PENDING/);
 const rejected=leaveMessage(record,'REJECTED',{...details,telegramId:null});assert.match(rejected,/Rejected By: HR Manager/);assert.match(rejected,/Not connected/);assert.match(rejected,/Dates unavailable/);
 const submitted=leaveMessage(record,'SUBMITTED',{siteName:'Jayant OB'});assert.match(submitted,/🏢 Site Name: Jayant OB/);assert.match(submitted,/Awaiting Site HR/);assert.doesNotMatch(submitted,/Approved By/);
});
import {nextApproval} from './joining-hierarchy.mjs';
import {telegramLeaveFlow,additionBot,leaveBot,trialBot,MT_LINK_SPENT,MT_NOT_CONNECTED,reconcileMainBot,sameLogin,mtMoveText} from './telegram.mjs';
test('legacy leave routes require one director before final Regional HR',async()=>{
 for(const code of ['CMLL-CO','CMLL-HO','NCL-JAYANT']){
  const flow=await telegramLeaveFlow({query:async()=>({rows:[{code,data:{siteHr:'hod',regionalHr:'hr',directors:['director'],enabled:true}}]})},'site');
  const firstRole=code==='NCL-JAYANT'?'Site HR':'HOD';
  assert.equal(flow.firstRole,firstRole);
  const steps=telegramSteps(flow);assert.equal(steps.length,3);assert.equal(steps[0].label,'HOD (concerned) — any one');assert.deepEqual(steps[1].approvers,['director']);assert.deepEqual(steps[2].approvers,['hr']);
  const record={code:'LR-1',name:'Employee',data:{fromDate:'2026-10-29',toDate:'2026-10-30'}};
  assert.ok(leaveMessage(record,'SUBMITTED',{firstRole}).includes('Awaiting '+firstRole+' approval'));
  assert.ok(leaveMessage(record,'PENDING',{firstRole}).includes(firstRole.toUpperCase()+' APPROVED'));
 }
});
const config={siteHr:'AMITSINGH',regionalHr:'VINODPINJARKAR',directors:'MANISHCHADDA,MOHITCHADDA,RAHULCHADDA',enabled:true};
test('Jayant route requires one assigned director before final Regional HR',()=>{
 const c=validateTelegramHierarchy(config);assert.equal(c.siteHr,'amitsingh');assert.equal(c.directors.length,3);
 const a={requested_by:'employee',stage:0,approval_steps:telegramSteps(c)};
 assert.throws(()=>nextApproval(a,'manishchadda','APPROVED'),e=>e.status===403);
 assert.throws(()=>nextApproval(a,'vinodpinjarkar','APPROVED'),e=>e.status===403);
 assert.equal(nextApproval(a,'amitsingh','APPROVED').state,'PENDING');
 assert.throws(()=>nextApproval({...a,stage:1},'vinodpinjarkar','APPROVED'),e=>e.status===403);for(const director of c.directors)assert.deepEqual(nextApproval({...a,stage:1},director,'APPROVED'),{stage:2,state:'PENDING'});assert.equal(nextApproval({...a,stage:2},'vinodpinjarkar','APPROVED').state,'APPROVED');
 assert.throws(()=>validateTelegramHierarchy({...config,regionalHr:'AMITSINGH'}));
});
test('webhook secret must match, and hierarchy mutation requires unrestricted master access',async()=>{
 assert.equal(webhookSecretValid('x','x'),true);assert.equal(webhookSecretValid('x','xx'),false);assert.equal(webhookSecretValid(undefined,'x'),false);
 const svc=createTelegram({query:()=>{throw new Error('must not query');}});
 await assert.rejects(svc.telegramApi({actor:'user',permissions:{hrDesktopAccess:['Employee Master']}},'hierarchies','POST',config),e=>e.status===403);
 await assert.rejects(svc.telegramApi({actor:'user',permissions:{hrDesktopAccess:['Master Configuration'],site:'Jayant'}},'hierarchies','POST',config),e=>e.status===403);
});
test('queue deduplicates recipients and uses durable unique event keys',async()=>{
 const writes=[];await queueTelegram({query:async(s,v)=>{assert.match(s,/ON CONFLICT DO NOTHING/);writes.push(v);}},'event',['AMIT','amit','','vinod'],'status');
 assert.deepEqual(writes.map(x=>x[1]),['amit','vinod']);
});
test('private one-time connection binds the signed-in actor, never a supplied username',async()=>{
 const previous=process.env.TELEGRAM_WEBHOOK_SECRET;process.env.TELEGRAM_WEBHOOK_SECRET='secret';
 let consumed=false;const writes=[];const db={release(){},async query(s,v){writes.push([s,v]);if(s.startsWith('INSERT INTO hr_telegram_updates'))return {rowCount:1};if(s.startsWith('DELETE FROM hr_telegram_link_tokens')){assert.equal(v[0],createHash('sha256').update('a'.repeat(32)).digest('hex'));if(consumed)return {rows:[]};consumed=true;return {rows:[{actor:'amitsingh',bot:'leave'}]};}if(s.startsWith('SELECT actor'))return {rows:[]};return {rows:[],rowCount:1};}};
 try{const svc=createTelegram({connect:async()=>db});const update={update_id:1,message:{chat:{type:'private',id:123},from:{id:123},text:'/start '+'a'.repeat(32)}};
 await assert.rejects(svc.telegramWebhook('bad',update),e=>e.status===403);
 await svc.telegramWebhook('secret',update);await svc.telegramWebhook('secret',{...update,update_id:2});
 const bindings=writes.filter(([s])=>s.startsWith('INSERT INTO hr_telegram_accounts'));assert.equal(bindings.length,1);assert.deepEqual(bindings[0][1],['amitsingh','123',true,false,false,false,false,false,false]);
 }finally{if(previous===undefined)delete process.env.TELEGRAM_WEBHOOK_SECRET;else process.env.TELEGRAM_WEBHOOK_SECRET=previous;}
});
test('trial bot connection is tracked separately and retries only trial messages',async()=>{
 const previous=process.env.TELEGRAM_TRIAL_WEBHOOK_SECRET;process.env.TELEGRAM_TRIAL_WEBHOOK_SECRET='trial-secret';const writes=[];
 const db={release(){},async query(s,v){writes.push([s,v]);if(s.startsWith('INSERT INTO hr_telegram_updates'))return {rowCount:1};if(s.startsWith('DELETE FROM hr_telegram_link_tokens'))return {rows:[{actor:'sajadali',bot:'trial'}]};if(s.startsWith('SELECT actor'))return {rows:[]};return {rows:[],rowCount:1};}};
 try{await createTelegram({connect:async()=>db}).telegramWebhook('trial-secret',{update_id:3,message:{chat:{type:'private',id:456},from:{id:456},text:'/start '+'b'.repeat(32)}},'trial');
 const binding=writes.find(([s])=>s.startsWith('INSERT INTO hr_telegram_accounts'));assert.deepEqual(binding[1],['sajadali','456',false,true,false,false,false,false,false]);
 const retry=writes.find(([s])=>s.startsWith('UPDATE hr_telegram_outbox'));assert.deepEqual(retry[1],['sajadali','trial']);
 }finally{if(previous===undefined)delete process.env.TELEGRAM_TRIAL_WEBHOOK_SECRET;else process.env.TELEGRAM_TRIAL_WEBHOOK_SECRET=previous;}
});
test('unconnected recipients remain queued without sending',async()=>{
 const previous=process.env.TELEGRAM_BOT_TOKEN;process.env.TELEGRAM_BOT_TOKEN='test';let sent=0;const writes=[];
 const db={release(){},async query(s,v){writes.push(s);return {rows:s.startsWith('SELECT o.')?[{id:1,chat_id:null}]:[]};}};
 try{await deliverTelegram({connect:async()=>db},async()=>{sent++;});assert.equal(sent,0);assert.ok(writes.some(s=>s.includes('Recipient has not connected')));}finally{if(previous===undefined)delete process.env.TELEGRAM_BOT_TOKEN;else process.env.TELEGRAM_BOT_TOKEN=previous;}
});
test('MT HR routes all three notification types only for recipients who linked the new bot',async t=>{
 const settings={TELEGRAM_MT_BOT_TOKEN:'test',TELEGRAM_MT_BOT_USERNAME:'TestMtBot',TELEGRAM_MT_WEBHOOK_SECRET:'test-secret'};
 const previous=Object.fromEntries(Object.keys(settings).map(key=>[key,process.env[key]]));
 Object.assign(process.env,settings);
 t.after(()=>{for(const [key,value] of Object.entries(previous)){if(value===undefined)delete process.env[key];else process.env[key]=value;}});
 for(const bot of ['leave','trial','joining']){
  for(const linked of [true,false]){
   const markup={inline_keyboard:[[{text:'Test',callback_data:'test'}]]};
   const job={id:1,chat_id:'123',bot,mt_hr_enabled:linked,message:'Test message',markup};
   const db={release(){},async query(sql){return {rows:sql.startsWith('SELECT o.')?[job]:[]};}};
   const send=t.mock.fn();
   await deliverTelegram({connect:async()=>db},send);
   assert.deepEqual(send.mock.calls[0].arguments,['123','Test message',linked?'mt':bot,markup,[]]);
  }
 }
});
test('CMLLHRBOT sends Employee Track notifications with its three workflow links',async t=>{
 const settings={TELEGRAM_MT_BOT_TOKEN:'test',TELEGRAM_MT_BOT_USERNAME:'CMLLHRBOT',TELEGRAM_MT_WEBHOOK_SECRET:'test-secret',
  TELEGRAM_EMPLOYEE_TRACK_BOT_TOKEN:'old',TELEGRAM_EMPLOYEE_TRACK_BOT_USERNAME:'EmployeeTrackBot',TELEGRAM_EMPLOYEE_TRACK_WEBHOOK_SECRET:'old',
  TELEGRAM_LEAVE_REQUEST_BOT_TOKEN:'old',TELEGRAM_LEAVE_REQUEST_BOT_USERNAME:'LeaveRequestBot',TELEGRAM_LEAVE_REQUEST_WEBHOOK_SECRET:'old',
  TELEGRAM_TRIAL_STATUS_BOT_TOKEN:'old',TELEGRAM_TRIAL_STATUS_BOT_USERNAME:'TrialStatusBot',TELEGRAM_TRIAL_STATUS_WEBHOOK_SECRET:'old'};
 const previous=Object.fromEntries(Object.keys(settings).map(key=>[key,process.env[key]]));
 Object.assign(process.env,settings);
 t.after(()=>{for(const [key,value] of Object.entries(previous)){if(value===undefined)delete process.env[key];else process.env[key]=value;}});
 assert.deepEqual([additionBot(),leaveBot(),trialBot()],['mt','mt','mt']);
 const job={id:1,chat_id:'123',bot:'nagpur',mt_hr_enabled:true,message:'Assigned next step'};
 const db={release(){},async query(sql){return {rows:sql.startsWith('SELECT o.')?[job]:[]};}};
 const send=t.mock.fn();
 await deliverTelegram({connect:async()=>db},send);
 const [chat,message,bot,markup]=send.mock.calls[0].arguments;
 assert.deepEqual([chat,message,bot],['123','Assigned next step','mt']);
 assert.deepEqual(markup.inline_keyboard.slice(0,3).flat().map(button=>[button.text,new URL(button.url).searchParams.get('hrWorkflow')]),[
  ['Trial Status','trial'],['Employee Track','employee'],['Leave Request','leave']
 ]);
});
test('multiple HR users allow any one per stage and reject cross-stage overlap',()=>{
 const c=validateTelegramHierarchy({...config,siteHr:' AMITSINGH, APURVAKOPULWAR,amitsingh ',regionalHr:'VINODPINJARKAR, MAYURIUMATE'});
 const steps=telegramSteps(c);assert.deepEqual(steps[0].approvers,['amitsingh','apurvakopulwar']);assert.deepEqual(steps[2].approvers,['vinodpinjarkar','mayuriumate']);
 for(const site of steps[0].approvers){const a={requested_by:'employee',stage:0,approval_steps:steps};const first=nextApproval(a,site,'APPROVED');assert.equal(first.stage,1);assert.equal(first.state,'PENDING');for(const director of steps[1].approvers){const second=nextApproval({...a,...first},director,'APPROVED');assert.equal(second.state,'PENDING');for(const regional of steps[2].approvers)assert.equal(nextApproval({...a,...second},regional,'APPROVED').state,'APPROVED');}assert.throws(()=>nextApproval({...a,...first},site,'APPROVED'),e=>e.status===403);}
 assert.throws(()=>validateTelegramHierarchy({...config,siteHr:'amit,vinod',regionalHr:'vinod,mayuri'}));
});
test('notifications expand comma-separated HR groups to individual recipients',async()=>{
 const actors=[];await queueTelegram({query:async(_s,v)=>actors.push(v[1])},'event',['amit,apurva','vinod,mayuri','AMIT'],'message');assert.deepEqual(actors,['amit','apurva','vinod','mayuri']);
});

test('trial Aadhaar history requires Employee Master access and a complete Aadhaar',async()=>{
 const svc=createTelegram({query:async()=>{throw Error('No query expected');}});
 await assert.rejects(svc.telegramApi({actor:'user',permissions:{hrDesktopAccess:['Master Configuration']}},'trial-history','POST',{aadhaar:'123456789012'}),e=>e.status===403);
 await assert.rejects(svc.telegramApi({actor:'user',permissions:{hrDesktopAccess:['Employee Master']}},'trial-history','POST',{aadhaar:'123'}),e=>e.status===400);
});
test('trial Aadhaar history returns only site-scoped result metadata from both trial stores',async()=>{
 let query,values;const pool={query:async(sql,args)=>{query=sql;values=args;return {rows:[
  {code:'TF/shared',kind:'trialWorkflow',data:{site:'Jayant OB East',aadhaar:'123456789012',name:'private',trialDate:'2026-11-03',result:'PASS',
   outcome:{at:'2026-11-04',post:'Operator',machine:'Excavator'}}},
  {code:'TF/old',kind:'trialForms',data:{site:'Jayant OB East',savedAt:'2026-11-01',fields:{Result:'FAIL','Trial date & time':'2026-10-31T12:30',
   'Aadhaar no.':'123456789012','Vehicle / equipment for trial':'Dozer','Post applied for':'Operator','If FAIL – reason':'Unsafe handling','Mobile no.':'private'}}},
 ]};}};
 const out=await createTelegram(pool).telegramApi({actor:'hr',permissions:{hrDesktopAccess:['Employee Master'],site:'NCL-JAYANT'}},'trial-history','POST',{aadhaar:'1234 5678 9012',excludeFormNo:'TF/current'});
 assert.deepEqual(values,['123456789012','TF/current',['ncl-jayant']]);assert.match(query,/t.code<>\$2/);assert.match(query,/regexp_replace/);assert.match(query,/\$3::text\[\] IS NULL/);assert.match(query,/EXISTS\(SELECT 1 FROM hr_records s/);
 assert.match(query,/s.id::text=t.data->>'siteId'/);
 assert.deepEqual(out,{matches:[
  {formNo:'TF/shared',result:'PASS',site:'Jayant OB East',trialDate:'2026-11-03',savedAt:'2026-11-04',post:'Operator',equipment:'Excavator',failureReason:''},
  {formNo:'TF/old',result:'FAIL',site:'Jayant OB East',trialDate:'2026-10-31T12:30',savedAt:'2026-11-01',post:'Operator',equipment:'Dozer',failureReason:'Unsafe handling'},
 ]});assert.ok(!JSON.stringify(out).includes('123456789012'));assert.ok(!JSON.stringify(out).includes('private'));
});

test('already-passed Aadhaar cannot create a trial, overwrite it, or queue Telegram',async()=>{
 for(const result of ['PASS','FAIL']){
  const sql=[];const db={query:async(query)=>{sql.push(query);if(query.includes("kind='joiningHierarchies'"))return {rows:[assignedHierarchy()]};if(query.includes("code='SETTINGS'"))return {rows:[]};if(query.includes("data->'fields'->>'Result'='PASS'"))return {rows:[{id:'passed'}]};return {rows:[]};},release(){}};
  const pool={query:db.query,connect:async()=>db};
  await assert.rejects(createTelegram(pool).telegramApi({actor:'hr',permissions:{hrDesktopAccess:['Employee Master']}},'trial-forms','POST',{site:'Jayant OB East',formNo:'TF/new',fields:{'Name of candidate':'Candidate','Aadhaar no.':'123456789012',Result:result}}),e=>e.status===409&&/already passed/.test(e.message));
  assert.ok(sql.some(query=>query.includes('pg_advisory_xact_lock')));assert.ok(sql.includes('ROLLBACK'));assert.ok(!sql.some(query=>/INSERT INTO|UPDATE hr_records|hr_telegram_outbox/.test(query)));
 }
});
test('a candidate without a previous PASS can save a re-trial',async()=>{
 const sql=[];const db={query:async(query)=>{sql.push(query);if(query.includes("kind='joiningHierarchies'"))return {rows:[assignedHierarchy()]};if(query.startsWith('INSERT INTO hr_records'))return {rows:[{id:'new'}]};return {rows:[]};},release(){}};
 const out=await createTelegram({query:db.query,connect:async()=>db}).telegramApi({actor:'hr',permissions:{hrDesktopAccess:['Employee Master']}},'trial-forms','POST',{site:'Jayant OB East',formNo:'TF/retrial',fields:{'Name of candidate':'Candidate','Aadhaar no.':'123456789012',Result:'FAIL'}});
 assert.equal(out.saved,true);assert.ok(sql.includes('COMMIT'));assert.ok(sql.some(query=>query.startsWith('INSERT INTO hr_records')));
});

test('trial Part 1 and batch messages follow the agreed formats',async()=>{
 const {trialSubmittedMessage,trialBatchResultMessage,splitTelegram}=await import('./telegram.mjs');
 const rec={formNo:'TF/2026-27/0001',site:'Jayant OB East',department:'Driver',trialBy:'driver trainer',fields:{'Name of candidate':'Apurva Dnyaninath Kopulwar','Post applied for':'Driver','Vehicle / equipment for trial':'Water Tanker','Trial date & time':'2026-11-12T10:30'}};
 const m=trialSubmittedMessage(rec);
 assert.equal(m,'🚛 VEHICLE TRIAL RESULT\n\nTrial Form Submitted\nName: Apurva Dnyaninath Kopulwar\nPost: Driver\nVehicle: Water Tanker\nExperience: –\nReferred by: –\nTrial date: 12-11-2026\nForm No: TF/2026-27/0001\nTrial by: driver trainer\nStatus: Sent to driver trainer\nSite: Jayant OB East');
 const batch=trialBatchResultMessage({batchId:'B261112-7F3A',site:'Jayant OB East',trialBy:'Raju Mahto',trialDate:'2026-11-12',vehicle:'Dumper / Tipper',post:'Driver'},[
  {formNo:'TF/1',fields:{Result:'PASS','Name of candidate':'Ramesh Kumar','Post applied for':'Driver','Total experience (years)':'5','Referred by':'Suresh'}},
  {formNo:'TF/2',fields:{Result:'FAIL','Name of candidate':'Ajay Singh','If FAIL – reason':'Poor reversing'}}],{passed:1,failed:1});
 assert.match(batch,/^🚛 BULK VEHICLE TRIAL RESULT – B261112-7F3A\nSite: JAYANT OB EAST\nTrial date: 12-11-2026\nVehicle: Dumper \/ Tipper   Post: Driver\nTrial by: Raju Mahto\nTotal: 2  ✅ PASS 1  ❌ FAIL 1\n\n✅ PASSED\n1\. Ramesh Kumar – Driver, 5 yrs, Ref: Suresh\n\n❌ FAILED\n1\. Ajay Singh – Poor reversing\n\n📎 Attachments: PASS list \(PDF \+ Excel\) · FAIL list \(PDF \+ Excel\)$/);
 const parts=splitTelegram(Array.from({length:300},(_,i)=>`${i+1}. Candidate number ${i+1} – Driver – Dumper`).join('\n'));
 assert.ok(parts.length>1&&parts.every(p=>p.length<=4000));
});

test('trial recipients are filtered by site / group scope',async()=>{
 const {recipientInScope}=await import('./telegram.mjs');
 const t={site:'Jayant OB East',region:'NCL',company:'CMLL',group:'OB / COAL'};
 assert.equal(recipientInScope({scope:''},t),true);
 assert.equal(recipientInScope({scope:'ALL'},t),true);
 assert.equal(recipientInScope({scope:'Jayant OB East'},t),true);
 assert.equal(recipientInScope({scope:'jayant ob'},t),true);
 assert.equal(recipientInScope({scope:'NCL'},t),true);
 assert.equal(recipientInScope({scope:'WCL, Umrer'},t),false);
 assert.equal(recipientInScope({scope:'Jayant OB West'},t),false);
});

test('approval stage messages follow the agreed formats',async()=>{
 const {trialApprovalMessage,joiningApprovedMessage,bulkJoiningApprovedMessage,trialFormPdf}=await import('./telegram.mjs');
 const row={formNo:'TF/2026-27/0001',site:'Jayant OB East',trialBy:'driver trainer',docs:{aadhaar:'Yes',dl:'Yes',medical:'Yes'},fields:{Result:'PASS','Name of candidate':'Apurva Dnyaninath Kopulwar','Post applied for':'Driver','Vehicle / equipment for trial':'Water Tanker','Trial date & time':'2026-11-12T10:00'},
  history:[{role:'pm',action:'Approved',at:'2026-11-12T11:50:00Z'},{role:'ohr',action:'Approved',at:'2026-11-13T05:35:00Z'}]};
 const pm=trialApprovalMessage(row,'pm',{approved:true,note:'OK for joining',at:'2026-11-12T11:50:00Z'});
 assert.match(pm,/^✅ APPROVED BY PM SIR\n\nResult: ✅ PASS\nName: Apurva Dnyaninath Kopulwar\nPost: Driver\nVehicle: Water Tanker\nExperience: –\nReferred by: –\nTrial date: 12-11-2026\nForm No: TF\/2026-27\/0001\nTrial by: driver trainer\nApproved by: PM Sir\nApproved on: 12-11-2026, 17:20\nRemark: OK for joining\nStatus: Sent to Office HR for approval\nSite: Jayant OB East$/);
 const ohr=trialApprovalMessage(row,'ohr',{approved:true,note:'Documents verified',at:'2026-11-13T05:35:00Z'});
 assert.match(ohr,/APPROVED BY OFFICE HR[\s\S]*Approved by PM Sir: 12-11-2026, 17:20\nApproved by: Office HR\nApproved on: 13-11-2026, 11:05\nDocuments: Aadhaar ✓  DL ✓  Medical ✓\nRemark: Documents verified\nStatus: Sent to Regional HR for approval/);
 const dir=trialApprovalMessage(row,'director',{approved:true,note:'',at:'2026-11-13T11:10:00Z'});
 assert.match(dir,/^🎉 FINAL APPROVAL – DIRECTORS[\s\S]*Approved by: Directors\nApproved on: 13-11-2026, 16:40\nJoining: Report to Site HR with original documents\nStatus: ✅ CLEARED TO JOIN\nSite: Jayant OB East$/);
 assert.match(joiningApprovedMessage(row),/^📢 JOINING APPROVED – CLEARED TO JOIN\n\nDear All,\nApurva Dnyaninath Kopulwar has passed the vehicle trial[\s\S]*📝 Action – Site HR[\s\S]*7\. PPE issue & ID card \/ gate pass\n\nPlease update here once joining is complete\.\nStatus: ✅ CLEARED TO JOIN$/);
 // Owner, 8 Dec 2026: each approval shows its time, and an approval after midnight shows its India day.
 assert.match(joiningApprovedMessage(row),/Approved by:\n✅ PM Sir – 12-11-2026, 17:20\n✅ Office HR – 13-11-2026, 11:05\n✅ Regional HR – –\n✅ Directors – –\n/);
 const night={...row,history:[{role:'pm',action:'Approved',at:'2026-11-12T19:30:00Z'}]};
 assert.match(joiningApprovedMessage(night),/✅ PM Sir – 13-11-2026, 01:00\n/);
 assert.match(joiningApprovedMessage(night),/Trial date: 12-11-2026\n/);
 assert.match(trialApprovalMessage(night,'ohr',{approved:true,note:'',at:'2026-11-12T20:00:00Z'}),/Approved by PM Sir: 13-11-2026, 01:00\nApproved by: Office HR\nApproved on: 13-11-2026, 01:30\n/);
 assert.match(bulkJoiningApprovedMessage('B261112-7F3A',[row,row]),/✅ PM Sir – 12-11-2026, 17:20\n/);
 assert.match(bulkJoiningApprovedMessage('B261112-7F3A',[row,row]),/^📢 BULK JOINING APPROVED – CLEARED TO JOIN[\s\S]*Batch: B261112-7F3A[\s\S]*✅ Cleared to join \(2\)\n1\. Apurva/);
 assert.equal(trialFormPdf(row,'Trial joining form').subarray(0,5).toString(),'%PDF-');
});

test('trial approvals use the active Driver & Operator steps for the form group and site',async()=>{
 const {hierarchyRecipients}=await import('./telegram.mjs');
 const step=(label,...approvers)=>({label,approvers});
 const rows=[
  {code:'CMLL-CO',status:'ACTIVE',data:{steps:[step('HR Manager','nagpurhr'),step('Final approval — any one','nagpurdir')]}},
  {code:'NCL-JAYANT',status:'ACTIVE',data:{group:'NCL',steps:[
   step('HR Manager','site'),step('Project Manager','pm1'),step('Driver Trainer','dt'),
   step('Office HR — either one','office'),step('HR Manager — either one','rhr'),step('Final approval — any one','dir'),
  ],officeSteps:[step('Project Manager','officepm'),step('Final approval — any one','officedir')]}},
  {code:'NCL-JAYANT-W',status:'ACTIVE',data:{steps:[step('Driver Trainer','westdt')]}},
  {code:'NCL-DUDE',status:'DRAFT',data:{steps:[step('Driver Trainer','disabled')]}},
  {code:'WCL-GAURI',status:'ACTIVE',data:{steps:[step('Driver Trainer','wcldt')]}},
 ];
 const db={query:async sql=>{assert.match(sql,/status='ACTIVE'/);return {rows:rows.filter(row=>row.status==='ACTIVE')};}};
 const east={site:'Jayant OB East',region:'NCL',group:'OB / COAL'};
 const actors=async(stage,target=east)=>(await hierarchyRecipients(db,stage,target)).map(r=>r.actor);
 for(const [stage,actor] of Object.entries({siteHr:'site',result:'pm1',part1:'dt',ohr:'office',rhr:'rhr',director:'dir'})){
  assert.deepEqual(await actors(stage),[actor]);
 }
 assert.deepEqual(await actors('all'),['site','dt','pm1','office','rhr','dir']);
 assert.deepEqual(await actors('part1',{site:'NCL-JAYANT-W',group:'NCL'}),['westdt']);
 assert.deepEqual(await actors('part1',{site:'Gauri Pauni OB 2nd',region:'WCL'}),['wcldt']);
 assert.deepEqual(await actors('director',{site:'Nagpur CO',region:'Nagpur Corporate Office'}),['nagpurdir']);
 assert.deepEqual(await actors('part1',{...east,region:'WCL'}),[]);
 assert.deepEqual(await actors('part1',{...east,site:'Jayant OB'}),[]);
 assert.deepEqual(await actors('part1',{...east,site:'Dudichua OB East'}),[]);
 assert.deepEqual(await actors('part1',{...east,site:''}),[]);
});

test('trial trainer comes from the active site hierarchy and only the trial result file is required',async()=>{
 const queries=[];const db={query:async(sql,args)=>{queries.push([sql,args]);if(sql.includes("kind='joiningHierarchies'"))return {rows:[{code:'NCL-JAYANT',data:{group:'NCL',steps:[{label:'Driver Trainer',approvers:['sajadali']}]}}]};if(sql.includes("kind='employees'"))return {rows:[{name:'Sajad Ali'}]};return {rows:[]};}};
 assert.deepEqual(await trialTrainerFor(db,{site:'Jayant OB East',region:'NCL',group:'OB / COAL'}),{actor:'sajadali',name:'Sajad Ali',site:'Jayant OB East',trainers:[{actor:'sajadali',name:'Sajad Ali'}]});
 assert.equal(queries.at(-1)[1][0],'sajadali');
 assert.throws(()=>requireTrialUploads([]),/trial result file/);
 assert.doesNotThrow(()=>requireTrialUploads([{kind:'trialResult'}]));
 assert.doesNotThrow(()=>requireTrialUploads([{kind:'trialResult'},{kind:'drivingVideo'}]));
});
test('joining OTP reaches an approver who started another Caliber HR bot but not the Joining bot (21 Nov 2026)',async t=>{
 const settings={TELEGRAM_BOT_TOKEN:'leave-token',TELEGRAM_JOINING_BOT_TOKEN:'joining-token'};
 const previous=Object.fromEntries(Object.keys(settings).map(key=>[key,process.env[key]]));
 Object.assign(process.env,settings);
 t.after(()=>{for(const [key,value] of Object.entries(previous)){if(value===undefined)delete process.env[key];else process.env[key]=value;}});
 const markup={inline_keyboard:[[{text:'✅ Approve',callback_data:'ja:JA-0123456789AB:approve'}]]};
 const cases=[[{joining_connected:false,leave_connected:true},'leave'],[{joining_connected:true,leave_connected:true},'joining'],[{joining_connected:false,leave_request_connected:true},'joining']];
 for(const [flags,expected] of cases){
  const job={id:1,chat_id:'777',bot:'joining',mt_hr_enabled:false,message:'Joining OTP 123456',markup,...flags};
  let sql='';const db={release(){},async query(q){if(q.startsWith('SELECT o.'))sql=q;return {rows:q.startsWith('SELECT o.')?[job]:[]};}};
  const send=t.mock.fn();
  await deliverTelegram({connect:async()=>db},send);
  assert.match(sql,/o\.bot='joining' AND \(a\.joining_connected OR a\.leave_connected OR/);
  assert.deepEqual(send.mock.calls[0].arguments,['777','Joining OTP 123456',expected,markup,[]]);
 }
});
test('joining Approve tapped on the leave bot approves the request',async()=>{
 const previous=process.env.TELEGRAM_WEBHOOK_SECRET;process.env.TELEGRAM_WEBHOOK_SECRET='leave-secret';
 const data={status:'PENDING',approvers:['vinodpinjarkar'],candidate:'Anush',expires:new Date(Date.now()+60000).toISOString()};
 const writes=[];
 const db={release(){},async query(s,v){writes.push([s,v]);if(s.startsWith('INSERT INTO hr_telegram_updates'))return {rowCount:1,rows:[{id:1}]};
  if(s.includes('FROM hr_telegram_accounts WHERE telegram_user_id'))return {rows:[{actor:'vinodpinjarkar'}]};
  if(s.includes("kind='joiningApprovals' AND code=$1 FOR UPDATE"))return {rows:[{data}]};return {rows:[],rowCount:1};}};
 const fetchMock=globalThis.fetch;globalThis.fetch=async()=>({json:async()=>({ok:true})});
 try{await createTelegram({connect:async()=>db}).telegramWebhook('leave-secret',{update_id:9,callback_query:{id:'c1',from:{id:777},data:'ja:JA-0123456789AB:approve'}},'leave');
  const update=writes.find(([s])=>s.startsWith('UPDATE hr_records SET data=$2,status=$3'));
  assert.ok(update,'request was not approved');assert.equal(update[1][2],'APPROVED');assert.equal(update[1][1].approvedBy,'vinodpinjarkar');
 }finally{globalThis.fetch=fetchMock;if(previous===undefined)delete process.env.TELEGRAM_WEBHOOK_SECRET;else process.env.TELEGRAM_WEBHOOK_SECRET=previous;}
});

test('legacy leave routes cannot skip the assigned director or finish before Regional HR',()=>{
 const steps=telegramSteps({siteHr:'hod',directors:['director-one','director-two'],regionalHr:'regional'});
 const a={requested_by:'employee',stage:0,approval_steps:steps};
 assert.throws(()=>nextApproval(a,'director-one','APPROVED'),e=>e.status===403);
 assert.deepEqual(nextApproval(a,'hod','APPROVED'),{stage:1,state:'PENDING'});
 for(const actor of steps[1].approvers){assert.deepEqual(nextApproval({...a,stage:1},actor,'APPROVED'),{stage:2,state:'PENDING'});assert.equal(nextApproval({...a,stage:1},actor,'REJECTED').state,'REJECTED');}
 assert.throws(()=>nextApproval({...a,stage:1},'regional','APPROVED'),e=>e.status===403);
 assert.deepEqual(nextApproval({...a,stage:2},'regional','APPROVED'),{stage:3,state:'APPROVED'});
 for(const missing of [{directors:[]},{regionalHr:''},{siteHr:''}])assert.throws(()=>telegramSteps({siteHr:'hod',directors:['director'],regionalHr:'regional',...missing}),e=>e.status===409);
});

/* Security audit, 8 Dec 2026, finding 1. */
const linkDb=({held,link={actor:'director1',bot:'leave'}})=>{const writes=[];return {writes,release(){},async query(s,v){writes.push([s,v]);
 if(s.startsWith('INSERT INTO hr_telegram_updates'))return {rowCount:1};
 if(s.startsWith('DELETE FROM hr_telegram_link_tokens WHERE hash'))return {rows:[link]};
 if(s.startsWith('SELECT telegram_user_id AS held_id'))return {rows:held?[{held_id:held}]:[]};
 if(s.startsWith('SELECT actor'))return {rows:[]};
 return {rows:[],rowCount:1};}};};
const startUpdate=(from,id=901)=>({update_id:id,message:{chat:{type:'private',id:from},from:{id:from},text:'/start '+'c'.repeat(32)}});
const withLeaveSecret=async fn=>{const previous=process.env.TELEGRAM_WEBHOOK_SECRET;process.env.TELEGRAM_WEBHOOK_SECRET='secret';try{await fn();}finally{if(previous===undefined)delete process.env.TELEGRAM_WEBHOOK_SECRET;else process.env.TELEGRAM_WEBHOOK_SECRET=previous;}};
test('a connect link never replaces the Telegram a login already has (audit finding 1)',()=>withLeaveSecret(async()=>{
 const db=linkDb({held:'111'});
 await createTelegram({connect:async()=>db}).telegramWebhook('secret',startUpdate(999));
 assert.equal(db.writes.filter(([s])=>s.startsWith('INSERT INTO hr_telegram_accounts')).length,0,'the Director keeps their Telegram');
 const refused=db.writes.find(([s])=>s.includes("'TELEGRAM_LINK_REFUSED'"));assert.deepEqual(refused[1],['telegram:999',{login:'director1',bot:'leave'}]);
 const warned=db.writes.find(([s,v])=>s.startsWith('INSERT INTO hr_telegram_outbox')&&v.includes('director1'));assert.ok(warned,'the real holder is told');
}));
test('the same Telegram may open a link again, and a login with no Telegram is connected, both on record',()=>withLeaveSecret(async()=>{
 for(const [held,first] of [['999',false],[null,true]]){
  const db=linkDb({held});
  await createTelegram({connect:async()=>db}).telegramWebhook('secret',startUpdate(999));
  assert.equal(db.writes.filter(([s])=>s.startsWith('INSERT INTO hr_telegram_accounts')).length,1);
  assert.deepEqual(db.writes.find(([s])=>s.includes("'TELEGRAM_LINKED'"))[1],['director1',{bot:'leave',telegram:'999',first}]);
  assert.equal(db.writes.some(([s])=>s.includes("'TELEGRAM_LINK_REFUSED'")),false);
 }
}));
test('only an administrator disconnects another login, and it is written to the audit',async()=>{
 const writes=[];const db={release(){},async query(s,v){writes.push([s,v]);return {rows:[],rowCount:1};}};const pool={connect:async()=>db,query:db.query};
 const hr={actor:'sitehr',permissions:{site:'WCL-SASTI',hrDesktopAccess:['Master Configuration','Approval Management']}};
 await assert.rejects(createTelegram(pool).telegramApi(hr,'disconnect-login','POST',{actor:'director1'}),{status:403});
 assert.equal(writes.some(([s])=>s.startsWith('DELETE FROM hr_telegram_accounts')),false);
 const admin={actor:'admin',permissions:{site:'All Sites',hrDesktopAccess:['Master Configuration']}};
 assert.deepEqual(await createTelegram(pool).telegramApi(admin,'disconnect-login','POST',{actor:' Director1 '}),{disconnected:true,login:'director1'});
 assert.deepEqual(writes.find(([s])=>s.includes("'TELEGRAM_DISCONNECTED'"))[1],['admin',{login:'director1'}]);
});

test('a recruitment tap on CMLLHRBOT goes to recruitment.mjs, after the transaction, and its answer changes the buttons',async()=>{
 const previous={secret:process.env.TELEGRAM_MT_WEBHOOK_SECRET,token:process.env.TELEGRAM_MT_BOT_TOKEN};
 process.env.TELEGRAM_MT_WEBHOOK_SECRET='mt-secret';process.env.TELEGRAM_MT_BOT_TOKEN='mt-token';
 const db={release(){},async query(s){if(s.startsWith('INSERT INTO hr_telegram_mt_updates'))return {rowCount:1,rows:[{id:1}]};
  if(s.includes('FROM hr_telegram_accounts WHERE telegram_user_id'))return {rowCount:1,rows:[{actor:'pmjayant'}]};return {rows:[],rowCount:0};}};
 const taps=[],calls=[],fetchMock=globalThis.fetch;
 globalThis.fetch=async(url,options)=>{calls.push([String(url).replace(/^.*\//,''),JSON.parse(options.body)]);return {ok:true,json:async()=>({ok:true})};};
 const markup={inline_keyboard:[[{text:'❌ Yes, reject',callback_data:'rc:R:x:0'}]]};
 try{
  await createTelegram({connect:async()=>db,query:db.query},{recruitmentTap:async(actor,data)=>{taps.push([actor,data]);return {text:'Reject REQ/26-27/001? Tap "Yes, reject".',markup};}})
   .telegramWebhook('mt-secret',{update_id:41,callback_query:{id:'cb1',from:{id:777},data:'rc:r:00000000-0000-4000-8000-000000000001:0',message:{chat:{id:777},message_id:55}}},'mt');
  assert.deepEqual(taps,[['pmjayant','rc:r:00000000-0000-4000-8000-000000000001:0']]);
  assert.deepEqual(calls.map(([method,body])=>[method,body.text||body.reply_markup]),[['answerCallbackQuery','Reject REQ/26-27/001? Tap "Yes, reject".'],['editMessageReplyMarkup',markup]]);
 }finally{globalThis.fetch=fetchMock;for(const [key,value] of [['TELEGRAM_MT_WEBHOOK_SECRET',previous.secret],['TELEGRAM_MT_BOT_TOKEN',previous.token]])if(value===undefined)delete process.env[key];else process.env[key]=value;}
});

test('a loan tap on CMLLHRBOT goes to loans.mjs, never to recruitment, and its answer changes the buttons',async()=>{
 const previous={secret:process.env.TELEGRAM_MT_WEBHOOK_SECRET,token:process.env.TELEGRAM_MT_BOT_TOKEN};
 process.env.TELEGRAM_MT_WEBHOOK_SECRET='mt-secret';process.env.TELEGRAM_MT_BOT_TOKEN='mt-token';
 const db={release(){},async query(s){if(s.startsWith('INSERT INTO hr_telegram_mt_updates'))return {rowCount:1,rows:[{id:1}]};
  if(s.includes('FROM hr_telegram_accounts WHERE telegram_user_id'))return {rowCount:1,rows:[{actor:'rhr1'}]};return {rows:[],rowCount:0};}};
 const loanTaps=[],recruitTaps=[],calls=[],fetchMock=globalThis.fetch;
 globalThis.fetch=async(url,options)=>{calls.push([String(url).replace(/^.*\//,''),JSON.parse(options.body)]);return {ok:true,json:async()=>({ok:true})};};
 const markup={inline_keyboard:[[{text:'❌ Yes, reject',callback_data:'ln:R:x:R:1'}]]};
 const data='ln:r:60000000-0000-4000-8000-000000000001:R:1';
 try{
  await createTelegram({connect:async()=>db,query:db.query},{recruitmentTap:async(actor,d)=>{recruitTaps.push(d);return {text:'no'};},loanTap:async(actor,d)=>{loanTaps.push([actor,d]);return {text:'Reject the Loan ₹1,20,000 of RAVI? Tap "Yes, reject".',markup};}})
   .telegramWebhook('mt-secret',{update_id:42,callback_query:{id:'cb2',from:{id:777},data,message:{chat:{id:777},message_id:56}}},'mt');
  assert.deepEqual([loanTaps,recruitTaps],[[['rhr1',data]],[]]);
  assert.deepEqual(calls.map(([method,body])=>[method,body.text||body.reply_markup]),[['answerCallbackQuery','Reject the Loan ₹1,20,000 of RAVI? Tap "Yes, reject".'],['editMessageReplyMarkup',markup]]);
 }finally{globalThis.fetch=fetchMock;for(const [key,value] of [['TELEGRAM_MT_WEBHOOK_SECRET',previous.secret],['TELEGRAM_MT_BOT_TOKEN',previous.token]])if(value===undefined)delete process.env[key];else process.env[key]=value;}
});

for(const code of ['NCL-JAYANT','NCL-DUDE','NCL-DUDW','WCL-DHOPTALA','WCL-GAURI','WCL-GAURI-PAUNI','WCL-LALPETH','WCL-MAJRI','WCL-SASTI'])test(code+' Leave is initiated by Site HR and requires PM, Office HR, Regional HR without OTP',async()=>{
 const input={enabled:true,hrManager:'sitehr',pm:'Manager, alternate',officeHr:'office',regionalHr:'regional',directors:['old'],hods:{Ops:'oldhod'}};
 const data=validateTelegramHierarchy(input,code);
 const flow=await telegramLeaveFlow({query:async()=>({rows:[{code,data}]})},'site');
 assert.throws(()=>telegramSteps(flow,'Ops','employee'),{status:403});
 const steps=telegramSteps(flow,'Other','sitehr');
 assert.deepEqual(steps.map(s=>s.approvers),[['manager','alternate'],['office'],['regional']]);
 assert.ok(steps.every(s=>!s.otp));
 for(const patch of [{hrManager:''},{pm:''},{officeHr:'MANAGER'},{regionalHr:'sitehr'}])assert.throws(()=>validateTelegramHierarchy({...input,...patch},code));
 const prior=validateTelegramHierarchy({...input,type:'site'});
 assert.ok(telegramSteps({...prior,siteCode:code},'Ops','employee')[1].otp);
});

test('joining uses only Pulse sites independently of trial roles',async()=>{
 const api=createTelegram({query:async(_, [scope])=>({rows:scope.includes('123')?[{code:'NCL-DUDE',name:'Dudhichua East OC'}]:[]})});
 const get=(site,extra={},route='trial-scope/joining')=>api.telegramApi({actor:'sample',permissions:{hrDesktopAccess:['Employee Master'],adminLevel:'Site',hrAccountStatus:'Active',hrTrialAssignments:[],site,...extra}},route,'GET',{});
 const codes=async(...args)=>(await get(...args)).sites.map(item=>item.code);
 assert.deepEqual(await codes('WCL-MAJRI'),['WCL-MAJRI']);
 assert.deepEqual(await codes('WCL-MAJRI',{},'trial-scope'),[]);
 assert.deepEqual(await codes('WCL-MAJRI',{hrTrialAssignments:[{allSites:true}]}),['WCL-MAJRI']);
 assert.deepEqual(await codes('Dhoptala OC (2nd)|123'),['NCL-DUDE','WCL-DHOPTALA']);
 assert.deepEqual(await codes('NCL-JAYANT-W|Jayant OB'),['NCL-JAYANT']);
 for(const value of ['Lalpeth OB','wcl-lalpeth','Hindustan Lalpeth OC','Lalpeth OC'])assert.deepEqual(await codes(value),['WCL-LALPETH']);
 for(const value of [undefined,'','Unknown','CMLL-HO'])assert.deepEqual(await get(value),{admin:false,sites:[]});
 assert.deepEqual(await codes('WCL-MAJRI',{hrAccountStatus:'Inactive'}),[]);
 assert.equal((await get('All Sites')).admin,true);
 for(const level of ['Regional','','HR'])assert.equal((await get(undefined,{adminLevel:level})).admin,true);
 assert.deepEqual(await codes(undefined,{adminLevel:'Regional',hrTrialAssignments:[{sites:[{code:'WCL-MAJRI'}]}]}),['WCL-MAJRI']);
});

/* 25 Dec 2026: a CMLLHRBOT link that no longer works must not leave a person stuck on "expired or already used". */
const spentMtLink=async account=>{const keep={};for(const [k,v] of Object.entries({TELEGRAM_MT_BOT_TOKEN:'mt',TELEGRAM_MT_BOT_USERNAME:'CMLLHRBOT',TELEGRAM_MT_WEBHOOK_SECRET:'mt-secret'})){keep[k]=process.env[k];process.env[k]=v;}
 const writes=[],sent=[];
 const db={release(){},async query(s,v){writes.push([s,v]);if(s.startsWith('INSERT INTO hr_telegram_mt_updates'))return {rowCount:1};
  if(s.startsWith('DELETE FROM hr_telegram_link_tokens WHERE hash'))return {rows:[]};
  if(s.startsWith('SELECT actor,cmll_hr_connected AS on_bot'))return {rows:account?[account]:[]};
  return {rows:[],rowCount:1};}};
 const realFetch=globalThis.fetch;globalThis.fetch=async(url,init)=>{const body=JSON.parse(init.body);sent.push(body);return new Response(JSON.stringify({ok:true}));};
 try{await createTelegram({connect:async()=>db}).telegramWebhook('mt-secret',{update_id:77,message:{chat:{type:'private',id:555},from:{id:555},text:'/start '+'f'.repeat(32)}},'mt');}
 finally{globalThis.fetch=realFetch;for(const [k,v] of Object.entries(keep))if(v===undefined)delete process.env[k];else process.env[k]=v;}
 return {writes,sent};};
test('a spent CMLLHRBOT link from a connected Telegram says it is connected already',async()=>{
 const {sent,writes}=await spentMtLink({actor:'sitehr',on_bot:true});
 assert.equal(sent.length,1);assert.match(sent[0].text,/CMLL HR is already connected to this Telegram account/);
 assert.ok(!writes.some(([s])=>s.startsWith('UPDATE hr_telegram_accounts')));
});
test('a spent CMLLHRBOT link from a Telegram account HR already knows joins it anyway, on record',async()=>{
 const {sent,writes}=await spentMtLink({actor:'sitehr',on_bot:false});
 assert.deepEqual(sent,[]);
 assert.ok(writes.some(([s,v])=>s.startsWith('UPDATE hr_telegram_accounts SET cmll_hr_connected=true')&&v[0]==='sitehr'));
 assert.ok(writes.some(([s,v])=>s.includes("'TELEGRAM_LINKED'")&&v[0]==='sitehr'&&v[1].spentLink===true));
 assert.ok(writes.some(([s,v])=>s.startsWith('INSERT INTO hr_telegram_outbox')&&v[1]==='sitehr'&&/CMLL HR is connected/.test(v[2])));
});
test('a spent CMLLHRBOT link from an unknown Telegram says how to get a new one, and the menu opens Telegram Hierarchy',async()=>{
 const {sent,writes}=await spentMtLink(null);
 assert.equal(sent.length,1);assert.equal(sent[0].text,MT_LINK_SPENT);
 assert.match(JSON.stringify(sent[0].reply_markup),/#Telegram%20Hierarchy/);assert.doesNotMatch(JSON.stringify(sent[0].reply_markup),/#Approval%20Master/);
 assert.ok(!writes.some(([s])=>s.startsWith('UPDATE hr_telegram_accounts')||s.startsWith('INSERT INTO hr_telegram_accounts')));
});

/* 25 Dec 2026: a person who pressed Start on CMLLHRBOT without a connect link stayed "Not connected" in Telegram Hierarchy. */
const plainMtStart=async account=>{const keep={};for(const [k,v] of Object.entries({TELEGRAM_MT_BOT_TOKEN:'mt',TELEGRAM_MT_BOT_USERNAME:'CMLLHRBOT',TELEGRAM_MT_WEBHOOK_SECRET:'mt-secret'})){keep[k]=process.env[k];process.env[k]=v;}
 const writes=[],sent=[];
 const db={release(){},async query(s,v){writes.push([s,v]);if(s.startsWith('INSERT INTO hr_telegram_mt_updates'))return {rowCount:1};
  if(s.startsWith('SELECT actor,cmll_hr_connected AS mt_hr_enabled'))return {rows:account?[account]:[]};
  return {rows:[],rowCount:1};}};
 const realFetch=globalThis.fetch;globalThis.fetch=async(url,init)=>{sent.push(JSON.parse(init.body));return new Response(JSON.stringify({ok:true}));};
 try{await createTelegram({connect:async()=>db}).telegramWebhook('mt-secret',{update_id:78,message:{chat:{type:'private',id:555},from:{id:555},text:'/start'}},'mt');}
 finally{globalThis.fetch=realFetch;for(const [k,v] of Object.entries(keep))if(v===undefined)delete process.env[k];else process.env[k]=v;}
 return {writes,sent};};
test('Start on CMLLHRBOT without a link connects a Telegram account HR already knows, on record',async()=>{
 const {sent,writes}=await plainMtStart({actor:'sitehr',mt_hr_enabled:false});
 assert.deepEqual(sent,[]);
 assert.ok(writes.some(([s,v])=>s.startsWith('UPDATE hr_telegram_accounts SET cmll_hr_connected=true')&&v[0]==='sitehr'&&v[1]==='555'));
 assert.ok(writes.some(([s,v])=>s.includes("'TELEGRAM_LINKED'")&&v[0]==='sitehr'&&v[1].startedWithoutLink===true));
 assert.ok(writes.some(([s,v])=>s.startsWith('INSERT INTO hr_telegram_outbox')&&v[1]==='sitehr'&&/CMLL HR is connected/.test(v[2])));
});
test('Start on CMLLHRBOT without a link from an unknown Telegram says plainly that it is not connected',async()=>{
 const {sent,writes}=await plainMtStart(null);
 assert.equal(sent.length,1);assert.equal(sent[0].text,MT_NOT_CONNECTED);assert.match(sent[0].text,/NOT connected/);
 assert.ok(!writes.some(([s])=>s.startsWith('UPDATE hr_telegram_accounts')||s.startsWith('INSERT INTO hr_telegram_accounts')));
 const on=await plainMtStart({actor:'sitehr',mt_hr_enabled:true});
 assert.match(on.sent[0].text,/CMLL HR is connected/);assert.ok(!on.writes.some(([s])=>s.startsWith('UPDATE hr_telegram_accounts')));
});
test('the CMLLHRBOT list connects the logins the bot can already reach, and only those',async()=>{
 const keep={};for(const [k,v] of Object.entries({TELEGRAM_MT_BOT_TOKEN:'mt',TELEGRAM_MT_BOT_USERNAME:'CMLLHRBOT',TELEGRAM_MT_WEBHOOK_SECRET:'mt-secret'})){keep[k]=process.env[k];process.env[k]=v;}
 const writes=[],asked=[];
 const pool={async query(s,v){writes.push([s,v]);
  if(s.startsWith('SELECT actor,telegram_user_id FROM hr_telegram_accounts WHERE NOT cmll_hr_connected'))return {rows:[{actor:'manohar',telegram_user_id:'11'},{actor:'never',telegram_user_id:'22'}]};
  return {rows:[],rowCount:1};}};
 try{
  assert.deepEqual(await reconcileMainBot(pool,['manohar','never','nobody'],async chat=>{asked.push(chat);return chat==='11';}),['manohar']);
  assert.deepEqual(asked,['11','22']);
  const updates=writes.filter(([s])=>s.startsWith('UPDATE hr_telegram_accounts SET cmll_hr_connected=true'));
  assert.equal(updates.length,1);assert.deepEqual(updates[0][1],['manohar','11']);
  assert.ok(writes.some(([s,v])=>s.includes("'TELEGRAM_LINKED'")&&v[0]==='manohar'&&v[1].startedWithoutLink===true));
  assert.deepEqual(await reconcileMainBot({async query(){throw new Error('down');}},['manohar']),[]);   /* never stops the list */
  delete process.env.TELEGRAM_MT_BOT_USERNAME;
  assert.deepEqual(await reconcileMainBot(pool,['manohar'],async()=>{throw new Error('must not be asked');}),[]);
 }finally{for(const [k,v] of Object.entries(keep))if(v===undefined)delete process.env[k];else process.env[k]=v;}
});

test('a username on a route is matched to a look-alike username that is on the bot, as a hint only',()=>{
 assert.equal(sameLogin('manoharsheshraodeoke','manohardeoke','Manohar Deoke'),true);    /* the name's first and last word */
 assert.equal(sameLogin('manoharsheshraodeoke','mdeoke','Manohar Sheshrao Deoke'),true);
 assert.equal(sameLogin('manoharsheshraodeoke','manoharsheshraodeoke1'),true);          /* one inside the other */
 assert.equal(sameLogin('manoharsheshraodeoke','manohar.s.deoke@cmll.in','') ,false);
 assert.equal(sameLogin('manoharsheshraodeoke','deepaknoriya','Deepak Noriya'),false);
 assert.equal(sameLogin('manoharsheshraodeoke','trial:9876543210',''),false);
 assert.equal(sameLogin('amit','amitsingh','Amit Singh'),false);                         /* too short to say */
});

/* 25 Dec 2026: Manohar's Telegram was on the bot under another login; his own invite answered "already linked to another HRMS account" and stopped. */
const mtMove=async(update,state)=>{const keep={};for(const [k,v] of Object.entries({TELEGRAM_MT_BOT_TOKEN:'mt',TELEGRAM_MT_BOT_USERNAME:'CMLLHRBOT',TELEGRAM_MT_WEBHOOK_SECRET:'mt-secret'})){keep[k]=process.env[k];process.env[k]=v;}
 const writes=[],sent=[];
 const db={release(){},async query(s,v){writes.push([s,v]);if(s.startsWith('INSERT INTO hr_telegram_mt_updates'))return {rowCount:1};
  if(s.startsWith('DELETE FROM hr_telegram_link_tokens WHERE hash=$1 AND expires_at>now()'))return {rows:state.link?[state.link]:[]};
  if(s.startsWith('SELECT actor FROM hr_telegram_accounts WHERE telegram_user_id=$1 OR chat_id=$1'))return {rows:[{actor:'trial:9876543210'}]};
  if(s.startsWith('SELECT 1 FROM hr_telegram_accounts WHERE actor=$1'))return {rowCount:state.own?1:0,rows:[]};
  if(s.startsWith("DELETE FROM hr_telegram_link_tokens WHERE hash=$1 AND bot='mt-move'"))return {rows:state.pending?[{actor:'manohar'}]:[]};
  if(s.startsWith('DELETE FROM hr_telegram_accounts WHERE (telegram_user_id=$1 OR chat_id=$1) AND actor<>$2'))return {rows:[{actor:'trial:9876543210'}]};
  return {rows:[],rowCount:1};}};
 const realFetch=globalThis.fetch;globalThis.fetch=async(url,init)=>{sent.push({url:String(url),...JSON.parse(init.body)});return new Response(JSON.stringify({ok:true}));};
 try{await createTelegram({connect:async()=>db}).telegramWebhook('mt-secret',update,'mt');}
 finally{globalThis.fetch=realFetch;for(const [k,v] of Object.entries(keep))if(v===undefined)delete process.env[k];else process.env[k]=v;}
 return {writes,sent};};
const opened={update_id:81,message:{chat:{type:'private',id:555},from:{id:555},text:'/start '+'a'.repeat(32)}},tapped={update_id:82,callback_query:{id:'c1',data:'mv:go',from:{id:555,first_name:'M'},message:{chat:{id:555},message_id:9}}};
test('an invite opened from a Telegram that is on another login offers to move it, and changes nothing until the tap',async()=>{
 const {sent,writes}=await mtMove(opened,{link:{actor:'manohar',bot:'mt'}});
 assert.equal(sent.length,1);assert.equal(sent[0].text,mtMoveText('trial:9876543210','manohar'));
 assert.equal(sent[0].reply_markup.inline_keyboard[0][0].callback_data,'mv:go');
 assert.ok(writes.some(([s,v])=>s.startsWith('INSERT INTO hr_telegram_link_tokens')&&s.includes("'mt-move'")&&v[1]==='manohar'));
 assert.ok(!writes.some(([s])=>s.startsWith('INSERT INTO hr_telegram_accounts')||s.startsWith('DELETE FROM hr_telegram_accounts')||s.startsWith('UPDATE hr_telegram_accounts')));
});
test('the move is never offered when the invite\'s login already has a Telegram (rule of 8 Dec 2026)',async()=>{
 const {sent,writes}=await mtMove(opened,{link:{actor:'manohar',bot:'mt'},own:true});
 assert.match(sent[0].text,/Nothing was changed/);assert.equal(JSON.stringify(sent[0].reply_markup).includes('mv:go'),false);
 assert.ok(!writes.some(([s])=>s.includes("'mt-move'")||s.startsWith('INSERT INTO hr_telegram_accounts')));
});
test('the tap moves the Telegram to the login, on record, and takes it off the other one',async()=>{
 const {writes,sent}=await mtMove(tapped,{pending:true});
 assert.ok(writes.some(([s,v])=>s.startsWith('DELETE FROM hr_telegram_accounts')&&v[0]==='555'&&v[1]==='manohar'));
 assert.ok(writes.some(([s,v])=>s.startsWith('INSERT INTO hr_telegram_accounts')&&s.includes('cmll_hr_connected')&&v[0]==='manohar'&&v[1]==='555'));
 assert.ok(writes.some(([s,v])=>s.includes("'TELEGRAM_MOVED'")&&v[0]==='manohar'&&v[1].from[0]==='trial:9876543210'));
 assert.ok(writes.some(([s,v])=>s.startsWith('INSERT INTO hr_telegram_outbox')&&v[1]==='manohar'&&/connected as "manohar"/.test(v[2])));
 assert.ok(sent.some(m=>/answerCallbackQuery/.test(m.url)&&/Moved/.test(m.text)));
});
test('a tap with no request waiting, or on a login that got a Telegram meanwhile, moves nothing',async()=>{
 for(const state of [{pending:false},{pending:true,own:true}]){
  const {writes}=await mtMove(tapped,state);
  assert.ok(!writes.some(([s])=>s.startsWith('INSERT INTO hr_telegram_accounts')||s.startsWith('DELETE FROM hr_telegram_accounts')));
 }
});
