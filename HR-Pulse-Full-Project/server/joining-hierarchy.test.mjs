import {test} from 'node:test';
import assert from 'node:assert/strict';
import {hierarchyTemplates,validateHierarchy,nextApproval,approvalSteps,createHierarchies,withDriverTrainer,employeeHierarchy,isDriverOperator,joiningSiteReference} from './joining-hierarchy.mjs';
const configured=()=>({...hierarchyTemplates[0],enabled:true,steps:hierarchyTemplates[0].steps.map((s,i)=>({...s,approvers:i===3?['office-one','office-two']:i===4?['hr-one','hr-two']:i===5?['cmd','director','vp']:['site-'+i]}))});
test('unassigned hierarchies can be saved only as disabled',()=>{assert.equal(validateHierarchy({...hierarchyTemplates[0],enabled:false}).enabled,false);assert.throws(()=>validateHierarchy({...hierarchyTemplates[0],enabled:true}),/Assign/);assert.equal(validateHierarchy(configured()).steps.length,6);});
test('helpers use the Office Staff joining hierarchy, not Driver and Operator',()=>{assert.equal(isDriverOperator('TIPPER HELPER'),false);assert.equal(isDriverOperator('HELPER'),false);assert.equal(isDriverOperator('TIPPER DRIVER'),true);assert.equal(isDriverOperator('LATHE OPERATOR'),true);});
test('site approvals stay sequential and either HR and final approver advance once',()=>{const steps=validateHierarchy(configured()).steps;const a={stage:0,requested_by:'requester',approval_steps:steps,approvers:steps.flatMap(s=>s.approvers)};assert.throws(()=>nextApproval(a,'hr-one','APPROVED'),e=>e.status===403);assert.deepEqual(nextApproval(a,'site-0','APPROVED'),{stage:1,state:'PENDING'});a.stage=2;assert.deepEqual(nextApproval(a,'site-2','APPROVED'),{stage:3,state:'PENDING'});a.stage=3;for(const actor of ['office-one','office-two'])assert.deepEqual(nextApproval(a,actor,'APPROVED'),{stage:4,state:'PENDING'});a.stage=4;for(const actor of ['hr-one','hr-two'])assert.deepEqual(nextApproval(a,actor,'APPROVED'),{stage:5,state:'PENDING'});a.stage=5;for(const actor of ['cmd','director','vp'])assert.deepEqual(nextApproval(a,actor,'APPROVED'),{stage:6,state:'APPROVED'});assert.throws(()=>nextApproval(a,'hr-two','APPROVED'),e=>e.status===403);assert.equal(nextApproval(a,'cmd','REJECTED').state,'REJECTED');});
test('legacy approvals remain compatible and self-approval is blocked',()=>{const a={approvers:['alice','bob'],stage:0,requested_by:'alice'};assert.equal(approvalSteps(a).length,2);assert.throws(()=>nextApproval(a,'alice','APPROVED'),e=>e.status===403);});
test('rejects duplicate approvers and hierarchy edits by site-restricted users',async()=>{const data=configured();data.steps[1].approvers=['site-0'];assert.throws(()=>validateHierarchy(data),/only one step/);const service=createHierarchies({});await assert.rejects(service.saveHierarchy({permissions:{hrDesktopAccess:['Master Configuration'],site:'NCL-DUDE'}},configured()),e=>e.status===403);});

test('Jayant starts with HR Manager and saved legacy steps retain remaining assignments',async()=>{
 const {currentHierarchy,employeeHierarchy}=await import('./joining-hierarchy.mjs');
 const template=hierarchyTemplates.find(t=>t.code==='NCL-JAYANT');
 assert.equal(template.steps.length,6);assert.equal(template.steps[0].label,'HR Manager');assert.equal(template.steps[3].label,'Office HR — either one');
 const steps=template.steps.map((s,i)=>({...s,approvers:['user-'+i]}));
 const data={...template,steps:[{stage:1,label:'HR Executive',approvers:['executive']},...steps]};
 assert.deepEqual(currentHierarchy(data).steps,steps);
 assert.equal(data.steps.length,7);
 const db={query:async sql=>({rows:sql.startsWith('SELECT code')?[{code:template.code}]:[{data}]})};
 assert.deepEqual((await employeeHierarchy(db,'site-id')).data.steps,steps);
 assert.deepEqual(approvalSteps({approval_steps:data.steps}),data.steps);
});

test('Nagpur requires sequential site approvals then any one final approver',()=>{
 const template=hierarchyTemplates.find(t=>t.code==='CMLL-CO');
 const data=validateHierarchy({...template,enabled:true,steps:template.steps.map((s,i)=>({...s,approvers:i===2?['cmd','vp']:['nagpur-'+i]}))});
 const a={requested_by:'requester',stage:0,approval_steps:data.steps};
 assert.throws(()=>nextApproval(a,'nagpur-1','APPROVED'),e=>e.status===403);
 for(let i=0;i<2;i++){a.stage=i;assert.equal(nextApproval(a,'nagpur-'+i,'APPROVED').state,'PENDING');}
 a.stage=2;for(const actor of ['cmd','vp'])assert.equal(nextApproval(a,actor,'APPROVED').state,'APPROVED');
});

test('saved Nagpur hierarchy removes HOD while preserving assigned usernames',async()=>{
 const {currentHierarchy}=await import('./joining-hierarchy.mjs');
 const template=hierarchyTemplates.find(t=>t.code==='CMLL-CO');
 assert.equal(template.group,'Corporate Office');
 assert.deepEqual(template.steps.map(s=>s.label),['HR Executive','HR Manager','Final approval — any one']);
 const steps=template.steps.map((s,i)=>({...s,approvers:['assigned-'+i]}));
 const saved={...template,group:'CO/HO',steps:[steps[0],{stage:1,label:'HOD',approvers:[]},...steps.slice(1)]};
 assert.deepEqual(currentHierarchy(saved).steps,steps);
 assert.equal(saved.steps.length,4);
 const service=createHierarchies({query:async()=>({rows:[{code:saved.code,data:saved,status:'ACTIVE'}]})});
 const {rows}=await service.hierarchies({permissions:{hrDesktopAccess:['Master Configuration']}});
 const nagpur=rows.find(row=>row.code===saved.code);
 assert.equal(nagpur.group,'Corporate Office');
 assert.deepEqual(nagpur.steps,steps);
});

test('NCL and WCL add Driver Trainer before Project Manager; Nagpur does not',()=>{
 for(const t of hierarchyTemplates)assert.deepEqual(t.steps.slice(1,3).map(s=>s.label),["NCL","WCL"].includes(t.group)?['Driver Trainer','Project Manager']:t.steps.slice(1,3).map(s=>s.label));
 assert.deepEqual(hierarchyTemplates.filter(t=>t.group==='WCL').map(t=>t.name),['Sasti OB','Dhoptala OB','Gauri Pauni OB','Majri OB','Hindustan Lalpeth OC']);
 assert.ok(!hierarchyTemplates.find(t=>t.code==='CMLL-CO').steps.some(s=>s.label==='Driver Trainer'));
});
test('joining display names resolve to the Site Master code used by Approval Master',()=>{
 assert.equal(joiningSiteReference('Sasti OB'),'WCL-SASTI');
 assert.equal(joiningSiteReference('Sasti OC'),'WCL-SASTI');
 assert.equal(joiningSiteReference('Majri OC'),'WCL-MAJRI');
 assert.equal(joiningSiteReference('Dhoptala OB 2nd'),'WCL-DHOPTALA');
 assert.equal(joiningSiteReference('Gouri Pauni OB 2nd'),'WCL-GAURI');
 assert.equal(joiningSiteReference('Dudhichua East OB'),'NCL-DUDE');
 assert.equal(joiningSiteReference('not configured'),'not configured');
});
test('saved NCL hierarchies show an empty Driver Trainer step before Project Manager',()=>{
 const saved={code:'NCL-JAYANT',group:'NCL',steps:[{stage:1,label:'HR Manager',approvers:['a']},{stage:1,label:'Project Manager',approvers:['b']},{stage:2,label:'HR Manager — either one',approvers:['c']},{stage:2,label:'Final approval — any one',approvers:['d']}]};
 const shown=withDriverTrainer(saved);
 assert.deepEqual(shown.steps.map(s=>s.label),['HR Manager','Driver Trainer','Project Manager','HR Manager — either one','Final approval — any one']);
 assert.deepEqual(shown.steps[1].approvers,[]);assert.equal(withDriverTrainer(shown),shown);assert.equal(saved.steps.length,4);
});
test('WCL sites keep the previous flow until their hierarchy is enabled',async()=>{
 const db={query:async sql=>({rows:sql.startsWith('SELECT code')?[{code:'WCL-SASTI'}]:[]})};
 assert.equal(await employeeHierarchy(db,'site-id'),null);
 const ncl={query:async sql=>({rows:sql.startsWith('SELECT code')?[{code:'NCL-JAYANT'}]:[]})};
 await assert.rejects(employeeHierarchy(ncl,'site-id'),e=>e.status===409);
});

test('Chandrapur HO appears in its own group and starts unassigned',()=>{const t=hierarchyTemplates.find(t=>t.code==='CMLL-HO');assert.equal(t.group,'Chandrapur HO');assert.equal(t.name,'Chandrapur HO');assert.ok(t.steps.every(s=>!s.approvers.length));});
test('saved NCL/WCL hierarchies show an empty Office HR step before HR Manager — either one',async()=>{
 const {withOfficeHr}=await import('./joining-hierarchy.mjs');
 const saved={code:'NCL-JAYANT',group:'NCL',steps:[{stage:1,label:'HR Manager',approvers:['a']},{stage:1,label:'Project Manager',approvers:['b']},{stage:1,label:'Driver Trainer',approvers:['t']},{stage:2,label:'HR Manager — either one',approvers:['c']},{stage:2,label:'Final approval — any one',approvers:['d']}]};
 const shown=withOfficeHr(saved);
 assert.deepEqual(shown.steps.map(s=>s.label),['HR Manager','Project Manager','Driver Trainer','Office HR — either one','HR Manager — either one','Final approval — any one']);
 assert.deepEqual(shown.steps[3].approvers,[]);assert.equal(withOfficeHr(shown),shown);assert.equal(saved.steps.length,5);
 assert.ok(!withOfficeHr(hierarchyTemplates.find(t=>t.code==='CMLL-CO')).steps.some(s=>s.label==='Office HR — either one'));
});

test('saved trainer moves before PM while preserving assignments and pending approval routes',async()=>{
 for(const group of ['NCL','WCL']){
  const template=hierarchyTemplates.find(t=>t.group===group);
  const steps=template.steps.map((s,i)=>({...s,approvers:['assigned-'+i]}));
  const saved={...template,steps:[steps[0],steps[2],steps[1],...steps.slice(3)]};
  assert.deepEqual(withDriverTrainer(saved).steps,steps);
  const db={query:async sql=>({rows:sql.startsWith('SELECT code')?[{code:template.code}]:[{code:template.code,data:saved,status:'ACTIVE'}]})};
  const result=await createHierarchies(db).hierarchies({permissions:{hrDesktopAccess:['Master Configuration']}});
  assert.deepEqual(result.rows.find(r=>r.code===template.code).steps,steps);
  assert.deepEqual((await employeeHierarchy(db,'site-id')).data.steps,steps);
  /* Office staff (site staff): Regional HR and Directors are fixed region-wise (site-staff-routing.mjs); the other steps keep their assignments. */
  const office=(await employeeHierarchy(db,'site-id',{driverOperator:false})).data.steps;
  assert.deepEqual(office.map(s=>s.label),steps.filter(s=>s.label!=='Driver Trainer').map(s=>s.label));
  assert.deepEqual(office.slice(0,3).map(s=>s.approvers),steps.filter(s=>s.label!=='Driver Trainer').slice(0,3).map(s=>s.approvers));
  assert.deepEqual(office[3].approvers,[group==='NCL'?'vinodpinjarkar':'viratsingh']);
  assert.deepEqual(office[4].approvers,['mohitchadda','manishchadda','rahulchadda']);
  assert.deepEqual(approvalSteps({approval_steps:saved.steps}),saved.steps);
 }
});

test('HR Managers share one step on both site tabs and in both offices',async()=>{
 const {employeeTrackSteps}=await import('./employee-track.mjs');
 const {initiatedSteps}=await import('./site-staff-routing.mjs');
 const managers=Array.from({length:12},(_,i)=>'manager'+i);
 for(const code of ['NCL-DUDE','CMLL-HO','CMLL-CO']){
  const template=hierarchyTemplates.find(t=>t.code===code);
  const steps=template.steps.map((s,i)=>({...s,approvers:s.label==='HR Manager'?managers:['user'+i]}));
  const officeSteps=steps.filter(s=>s.label!=='Driver Trainer').map(s=>s.label==='HR Manager'?{...s,approvers:['alice','bob']}:s);
  const saved=validateHierarchy({...template,steps,enabled:true,...(code==='NCL-DUDE'?{officeSteps}:{})});
  if(saved.officeSteps){
   assert.deepEqual(saved.officeSteps[0].approvers,['alice','bob']);
   assert.deepEqual(initiatedSteps(saved.officeSteps,'Alice')[0].approvers,['bob']);
   assert.deepEqual(saved.officeSteps.at(-2).approvers,['vinodpinjarkar']);
   for(const i of [1,2])assert.throws(()=>validateHierarchy({...saved,steps:steps.map((s,j)=>i===j?{...s,approvers:['one','two']}:s)}),/exactly one/);
  }
  const route=employeeTrackSteps({code,steps:saved.steps,requester:'manager0'});
  assert.deepEqual(route[0].approvers,managers.slice(1));
  const a={approval_steps:route,stage:0,requested_by:'manager0'};
  assert.throws(()=>nextApproval(a,'manager0','APPROVED'),/self-approval/);
  assert.equal(nextApproval(a,'manager1','REJECTED').state,'REJECTED');
  a.stage=nextApproval(a,'manager11','APPROVED').stage;
  assert.throws(()=>nextApproval(a,'manager1','APPROVED'),/current assigned/);
 }
});
