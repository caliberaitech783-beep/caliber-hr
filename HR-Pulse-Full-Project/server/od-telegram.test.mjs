import test from 'node:test';
import assert from 'node:assert/strict';
import {odDeliveryBot,odMarkup,parseOdCallback,odMessage,queueOdStep} from './od-telegram.mjs';
const id='12345678-1234-1234-1234-123456789abc';
test('OD alone uses CMLLHRBOT when active and preserves the existing fallback otherwise',()=>{assert.equal(odDeliveryBot(true,'leave-request'),'mt');assert.equal(odDeliveryBot(false,'leave-request'),'leave-request');});
test('OD Telegram buttons carry the approval and stage',()=>{const markup=odMarkup(id,1);assert.equal(markup.inline_keyboard[0][0].callback_data,`od:${id}:1:approve`);assert.deepEqual(parseOdCallback(`od:${id}:1:reject`),{id,stage:1,approve:false});assert.equal(parseOdCallback('od:bad:0:approve'),null);});
test('OD message contains OD details instead of leave wording',()=>{const text=odMessage({code:'OD12/2026',name:'Ravi',data:{employeeName:'Ravi',outDutyDate:'2026-12-02',toDate:'2026-12-03',purpose:'Meeting',visitLocation:'Nagpur'}},'SUBMITTED',{siteName:'Majri OB',nextRole:'HOD'});assert.match(text,/OD REQUEST/);assert.match(text,/Majri OB/);assert.match(text,/Meeting/);assert.match(text,/Your approval is required as HOD/);assert.doesNotMatch(text,/LEAVE REQUEST/);});
test('only the current OD step is queued and the sender is excluded',async()=>{const sent=[];const queue=async(...args)=>sent.push(args);const recipients=await queueOdStep({},queue,{key:'k',approvalId:id,record:{code:'OD1',name:'Ravi',data:{}},steps:[{label:'HOD',approvers:['hod','sender']},{label:'Regional HR',approvers:['rhr']}],stage:0,siteName:'Majri',sender:'sender',bot:'leave-request'});assert.deepEqual(recipients,['hod']);assert.deepEqual(sent[0][2],['hod']);assert.equal(sent[0][5].inline_keyboard[0][0].text,'✅ Approve');});

test('NCL Telegram prompts follow all three assigned stages',async()=>{
 const {odApprovalWorkflow}=await import('./out-duty.mjs');
 const steps=odApprovalWorkflow({type:'site',siteCode:'NCL-DUDE',nclRoute:true,pm:'pm',officeHr:'office',regionalHr:'regional'}).data.steps;
 for(const [stage,role] of ['Project Manager','Office HR','Regional HR'].entries()){
  const sent=[];
  await queueOdStep({},async(...args)=>sent.push(args),{key:'od',approvalId:id,record:{code:'OD',data:{}},steps,stage,siteName:'East',sender:'sitehr',bot:'mt'});
  assert.deepEqual(sent[0][2],[['pm','office','regional'][stage]]);
  assert.ok(sent[0][3].includes('Your approval is required as '+role));
  assert.deepEqual(sent[0][5],odMarkup(id,stage));
 }
});
