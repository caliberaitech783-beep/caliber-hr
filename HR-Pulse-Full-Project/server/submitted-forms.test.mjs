import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createTelegram} from './telegram.mjs';
import {formLocations,joiningEditor,joiningReader,trialReader} from './submitted-forms.mjs';
import {verifiedTrial} from './trial-joining.mjs';
import {keyOf} from './user-access-catalog.mjs';
const login=(actor,site)=>({actor,permissions:{application:'HR',site,hrDesktopAccess:['Employee Master','Approval Management'],hrTrialAssignments:[]}});
const jay=login('B','NCL-JAYANT'),other=login('C','WCL-SASTI');
const site='Jayant OB East',formNo='TF/2026-27/0001';
const records=[{id:'jay',code:'NCL-JAYANT',name:site},{id:'sas',code:'WCL-SASTI',name:'Sasti OB'}];
const pool={async query(sql){
 if(sql.includes("kind='sites'")&&sql.startsWith('SELECT id::text,code,name'))return {rows:records};
 if(sql.includes("kind='trialJoinings'"))return {rows:[]};
 if(sql.includes("kind='trialForms'")){
  assert.match(sql,/status IN \('ACTIVE','REJECTED'\)/);
  return {rows:[{id:'one',created_by:'A',created_at:'2026-12-25',data:{site,formNo,stage:'PART1',attachments:['hidden']}}]};
 }
 throw Error(sql);
}};
test('HR without hierarchy steps sees site submissions and can start joining, without approval rights',async()=>{
 const api=createTelegram(pool),target={site,region:'NCL'};
 const access=await api.telegramApi(jay,'trial-trainer','POST',target);
 assert.deepEqual(access.roles,[]);
 assert.equal(access.overview,true);
 assert.equal(access.canStartJoining,true);
 const read=profile=>api.telegramApi(profile,'trial-review-queue','POST',target);
 const [row]=(await read(jay)).rows;
 assert.equal(row.submittedBy,'A');
 assert.equal(row.submittedAt,'2026-12-25');
 assert.equal(row.attachments,undefined);
 assert.deepEqual((await read(other)).rows,[]);
 await assert.rejects(api.telegramApi(jay,'trial-part1','POST',target),{status:403});
 await assert.rejects(api.telegramApi(jay,'trial-approval','POST',{...target,reviewer:'pm'}),{status:403});
});
test('only HR logins with form rights receive site-wide visibility',async()=>{
 for(const p of ['employee','pm','trainer'].map(loginType=>({...jay,loginType}))){
  assert.equal(trialReader(p),false);assert.equal(joiningReader(p),false);
 }
 const reader={...jay,userAccess:{cells:{[keyOf('Employee Master','Trial Form')]:{lv:1},[keyOf('Employee Master','Employee Management')]:{lv:1}}}};
 assert.equal(trialReader(reader),true);assert.equal(joiningEditor(reader),false);
 assert.deepEqual((await formLocations(pool,login('region',['jay','WCL-SASTI']))).ids,['jay','sas']);
 assert.deepEqual((await formLocations(pool,login('A','Jayant OC'))).ids,['jay']);
 assert.deepEqual((await formLocations(pool,login('X','unknown'))).ids,[]);
});
test('the saved form is authoritative for the final trial decision, site and candidate',async()=>{
 const history=['pm','ohr','rhr','director'].map(role=>({role,action:'Approved'}));
 const data={site,stage:'CLEARED',history,fields:{Result:'PASS','Aadhaar no.':'123456789012','Post applied for':'Driver'}};
 const id='00000000-0000-4000-8000-000000000007';
 const run=(record)=>verifiedTrial({query:async()=>({rows:[{id,data:record}]})},{site,formNo},{},{'Employee Category':'Driver','Department *':'Driver','Trial Form No.':formNo,'Aadhaar No. *':'123456789012'});
 assert.equal((await run(data)).id,id);
 for(const change of [{site:'Sasti OB'},{stage:'REJECTED'},{history:history.slice(0,3)},{fields:{...data.fields,'Aadhaar no.':'000000000000'}}])await assert.rejects(run({...data,...change}));
});
