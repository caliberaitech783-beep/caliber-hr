import test from 'node:test';
import assert from 'node:assert/strict';
import {createTelegram} from './telegram.mjs';
import {trialRoleLabels} from './trial-access.mjs';
import {directorDecided} from './trial-review.mjs';

/* Owner, 21 Nov 2026: once a Director clears or rejects a candidate, the form is closed for good. */
const hierarchy={code:'NCL-DUDE',data:{group:'NCL',steps:Object.values(trialRoleLabels).map(label=>({label,approvers:['ankit']}))}};
const profile={actor:'ankit',name:'Ankit Tiwari',permissions:{hrDesktopAccess:['Employee Master'],site:'NCL-DUDE'}};
const fields={'Name of candidate':'Vishal','Mobile no.':'1234567894','Aadhaar no.':'123412341234',Result:'PASS'};
const approvals=[{role:'pm',action:'Approved'},{role:'ohr',action:'Approved'},{role:'rhr',action:'Approved'}];
const cleared={site:'Dudhichua OB East',stage:'CLEARED',fields,history:[...approvals,{role:'director',action:'Approved'}]};
const rejected={site:'Dudhichua OB East',stage:'REJECTED',fields,history:[...approvals,{role:'director',action:'Rejected'}],lastDecision:{reviewer:'director'}};
function api(saved,{rejectedCode='',rejectedAt='',clearance=null}={}){
 const writes=[];
 const db={release(){},query:async(sql,values=[])=>{
  if(sql.includes("kind='joiningHierarchies'"))return {rows:[hierarchy]};
  /* the rejections of an Aadhaar, as candidate-block-rules.mjs reads them from the trial forms */
  if(sql.includes("t.data->'lastDecision' AS last"))return {rows:rejectedCode?[{id:'r1',code:rejectedCode,name:'Vishal',status:'REJECTED',aadhaar:'123412341234',site:'Dudhichua OB East',stage:'REJECTED',last:{reviewer:'director',at:rejectedAt},history:[{role:'director',action:'Rejected',by:'Mohit Chadda',at:rejectedAt,note:'Not suitable'}],result:'PASS',candidate:'Vishal'}]:[]};
  if(sql.includes('FROM hr_candidate_clearances'))return {rows:clearance?[clearance]:[]};
  if(sql.includes("kind='trialForms' AND code=$1"))return {rows:saved?[{id:'f1',data:saved}]:[]};
  if(sql.includes("code = ANY($1) OR data->>'batchId'=$2"))return {rows:saved?[{code:'TF/2026-27/0001',data:saved}]:[]};
  if(sql.includes("data->>'batchId'=$1 FOR UPDATE"))return {rows:saved?[{id:'f1',code:'TF/2026-27/0001',data:saved}]:[]};
  if(/^(UPDATE|INSERT)/.test(sql.trim())){writes.push(sql);if(/RETURNING id/.test(sql))return {rows:[{id:'n1'}]};}
  return {rows:[]};
 }};
 return {writes,call:(route,input)=>createTelegram({query:db.query,connect:async()=>db}).telegramApi(profile,route,'POST',input)};
}
const input={formNo:'TF/2026-27/0001',site:'Dudhichua OB East',region:'NCL',fields};

test('a Director decision closes the form; earlier decisions do not',()=>{
 assert.equal(directorDecided(cleared),true);
 assert.equal(directorDecided(rejected),true);
 assert.equal(directorDecided({stage:'REJECTED',history:[{role:'pm',action:'Rejected'}],lastDecision:{reviewer:'pm'}}),false);
 assert.equal(directorDecided({stage:'APPROVAL',history:approvals}),false);
});

for(const [label,saved] of [['cleared',cleared],['rejected',rejected]]){
 test(`a trial result cannot be entered again on a form the Directors ${label}`,async()=>{
  const {call,writes}=api(saved);
  await assert.rejects(call('trial-result',input),e=>e.status===409&&/final decision/.test(e.message));
  await assert.rejects(call('trial-forms',input),e=>e.status===409&&/final decision/.test(e.message));
  await assert.rejects(call('trial-batch-result',{batchId:'B1',site:'Dudhichua OB East',results:[{formNo:input.formNo,result:'PASS'}],rows:[{formNo:input.formNo,fields,attachments:[{name:'x.pdf',kind:'trialResult',data:'eA=='}]}]}),e=>e.status===409);
  assert.equal(writes.length,0);
 });
}

/* Owner, 30 Dec 2026: a rejection is no longer for ever. 3 months, then the Directors' OTP opens one form. */
const daysAgo=n=>new Date(Date.now()-n*86_400_000).toISOString();
const part1={site:'Dudhichua OB East',region:'NCL',candidates:[{formNo:'TF/2026-27/0009',fields}]};
test('a candidate rejected less than 3 months ago is refused a fresh Part 1 trial until the Directors\' OTP',async()=>{
 const {call,writes}=api(null,{rejectedCode:'TF/2026-27/0001',rejectedAt:daysAgo(20)});
 await assert.rejects(call('trial-part1',part1),e=>e.status===409&&e.code==='CANDIDATE_BLOCKED'&&/only with the Directors' OTP/.test(e.message)&&/by Director/.test(e.message));
 assert.equal(writes.length,0);
});
test('after 3 months the Part 1 trial needs the Regional HR\'s OTP, and is saved once it opened the form',async()=>{
 const locked=api(null,{rejectedCode:'TF/2026-27/0001',rejectedAt:daysAgo(120)});
 await assert.rejects(locked.call('trial-part1',part1),e=>e.status===409&&e.code==='CANDIDATE_OTP_NEEDED'&&/Regional HR's OTP/.test(e.message));
 assert.equal(locked.writes.length,0);
 const opened=api(null,{rejectedCode:'TF/2026-27/0001',rejectedAt:daysAgo(120),clearance:{id:'c1',status:'OPEN',opened_at:daysAgo(1),valid_till:new Date(Date.now()+29*86_400_000).toISOString(),site_key:'dudhichua ob east',site_name:'Dudhichua OB East',used_form:null}});
 const out=await opened.call('trial-part1',part1);
 assert.equal(out.saved,true);
 assert.ok(opened.writes.some(sql=>sql.includes('UPDATE hr_candidate_clearances SET used_form')),'the clearance is kept for this one form');
 const other=api(null,{rejectedCode:'TF/2026-27/0001',rejectedAt:daysAgo(120),clearance:{id:'c1',status:'OPEN',opened_at:daysAgo(1),valid_till:new Date(Date.now()+29*86_400_000).toISOString(),site_key:'dudhichua ob east',site_name:'Dudhichua OB East',used_form:'TF/2026-27/0005'}});
 await assert.rejects(other.call('trial-part1',part1),e=>e.status===409&&/opened one form/.test(e.message));
});
