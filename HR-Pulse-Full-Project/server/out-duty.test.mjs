import test from 'node:test';
import assert from 'node:assert/strict';
import {odApprovalWorkflow} from './out-duty.mjs';
import {nextApproval} from './joining-hierarchy.mjs';
const pending=()=>({approval_steps:odApprovalWorkflow().data.steps,requested_by:'employee',stage:0,state:'PENDING'});
test('OD requires HOD followed by Regional HR',()=>{
 const a=pending();
 assert.deepEqual(a.approval_steps.map(s=>s.approvers),[['apurvakopulwar'],['mayuriumate']]);
 assert.throws(()=>nextApproval(a,'mayuriumate','APPROVED'),e=>e.status===403);
 const first=nextApproval(a,'apurvakopulwar','APPROVED');
 assert.equal(first.state,'PENDING');assert.equal(first.stage,1);
 assert.equal(nextApproval({...a,...first},'mayuriumate','APPROVED').state,'APPROVED');
 assert.throws(()=>nextApproval({...a,...first},'apurvakopulwar','APPROVED'),e=>e.status===403);
});
test('OD rejects unauthorized and self approval; rejection ends the workflow',()=>{
 const a=pending();
 assert.throws(()=>nextApproval(a,'other','APPROVED'),e=>e.status===403);
 assert.throws(()=>nextApproval({...a,requested_by:'apurvakopulwar'},'apurvakopulwar','APPROVED'),e=>e.status===403);
 assert.equal(nextApproval(a,'apurvakopulwar','REJECTED').state,'REJECTED');
 assert.equal(nextApproval({...a,stage:1},'mayuriumate','REJECTED').state,'REJECTED');
});

import {validateOdHierarchy,odSiteFlow} from './telegram.mjs';
import {gatePassWorkflow} from './gate-pass.mjs';
const config={type:'site',hrManager:'sitehr',pm:'PM, second',officeHr:'office, backup',regionalHr:'regional',enabled:true};
for(const code of ['NCL-DUDE','NCL-DUDW','NCL-JAYANT','WCL-DHOPTALA','WCL-GAURI','WCL-GAURI-PAUNI','WCL-LALPETH','WCL-MAJRI','WCL-SASTI'])test(code+' OD requires PM, Office HR and Regional HR in order',async()=>{
 const old={type:'site',enabled:!['NCL-DUDE','WCL-LALPETH'].includes(code),hrManager:'oldhr',hods:{Ops:'hod'},regionalHr:'oldregional'};
 const od=validateOdHierarchy(config,code,old);
 const db={query:async()=>({rows:[{code,data:{od}}]})};
 const flow=await odSiteFlow(db,'site');
 const gate=await odSiteFlow(db,'site','gatePasses');
 assert.deepEqual(gatePassWorkflow(gate,'Ops'),gatePassWorkflow(old.enabled?old:null,'Ops'));
 assert.deepEqual(validateOdHierarchy(config,code,od).gateRoute,old);
 const steps=odApprovalWorkflow(flow,'no HOD').data.steps;
 assert.deepEqual(steps.map(s=>s.approvers),[['pm','second'],['office','backup'],['regional']]);
 let a={approval_steps:steps,requested_by:'sitehr',stage:0,state:'PENDING'};
 for(const actor of ['second','backup','regional']){
  assert.throws(()=>nextApproval(a,'hod','APPROVED'),e=>e.status===403);
  if(actor!=='regional')assert.throws(()=>nextApproval(a,'regional','APPROVED'),e=>e.status===403);
  assert.equal(nextApproval(a,actor,'REJECTED').state,'REJECTED');
  a={...a,...nextApproval(a,actor,'APPROVED')};
  assert.equal(a.state,actor==='regional'?'APPROVED':'PENDING');
 }
});
test('Site routes require distinct assignments and leave office and legacy routes alone',()=>{
 for(const patch of [{pm:''},{officeHr:''},{officeHr:'SECOND'},{pm:'sitehr'}])assert.throws(()=>validateOdHierarchy({...config,...patch},'NCL-DUDE'));
 for(const [siteCode,type] of [['WCL-SASTI','office'],['WCL-HQ-NGP','site'],['NCL-DUDW','office'],['NCL-OTHER','site']]){
  const flow=validateOdHierarchy({...config,type,hods:{Ops:'hod'}},siteCode);
  assert.deepEqual(odApprovalWorkflow({...flow,siteCode},'Ops').data.steps.map(s=>s.approvers),[['hod'],['regional']]);
 }
 assert.equal(odApprovalWorkflow({...config,siteCode:'NCL-JAYANT',hods:{Ops:'old'}},'Ops').data.steps[0].approvers[0],'old');
});
