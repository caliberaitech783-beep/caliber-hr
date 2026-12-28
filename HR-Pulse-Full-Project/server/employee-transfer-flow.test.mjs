import test from 'node:test';
import assert from 'node:assert/strict';
import {validateTransferCommon,validateTransferSite,transferSteps,transferWorkflow,requesterTransferSteps} from './employee-transfer-flow.mjs';
import {nextApproval} from './joining-hierarchy.mjs';
test('transfer route: Site HR → PM → Office HR → Regional HR Head → Director (any one)',()=>{
 const common=validateTransferCommon({officeHr:'Office.One, office.two',regionalHrHead:'rhr.head',directors:'mohit,manish',enabled:true});
 const site=validateTransferSite({siteHr:'site.hr',pm:'pm.sir'});
 const steps=transferSteps(common,site);
 assert.deepEqual(steps.map(s=>s.approvers),[['site.hr'],['pm.sir'],['office.one','office.two'],['rhr.head'],['mohit','manish']]);
 let a={requested_by:'hr.user',stage:0,approval_steps:steps};
 assert.throws(()=>nextApproval(a,'pm.sir','APPROVED'),e=>e.status===403);
 for(const u of ['site.hr','pm.sir','office.two','rhr.head'])a={...a,...nextApproval(a,u,'APPROVED')};
 assert.equal(a.state,'PENDING');assert.equal(nextApproval(a,'manish','APPROVED').state,'APPROVED');
});
test('transfer flow is inactive until enabled and needs the from-site approvers',async()=>{
 assert.equal(transferSteps({enabled:false},{siteHr:'a',pm:'b'}),null);
 assert.throws(()=>transferSteps({enabled:true,officeHr:'o',regionalHrHead:'r',directors:'d'},null),e=>e.status===409);
 const db={query:async(sql,params)=>({rows:sql.includes("code='COMMON'")?[{data:{enabled:true,officeHr:'o',regionalHrHead:'r',directors:'d'}}]:sql.startsWith('SELECT code')?[{code:'NCL-JAYANT'}]:params?.[0]==='NCL-JAYANT'?[{data:{siteHr:'s',pm:'p'}}]:[]})};
 assert.equal((await transferWorkflow(db,'site-id')).data.steps.length,5);
 assert.throws(()=>validateTransferCommon({officeHr:'',regionalHrHead:'r',directors:'d'}),/Office HR/);
});
/* Owner, 28 Dec 2026: "Own submission counts as the Site HR step; a sole later approver is still refused". */
test('a Site HR who raises the transfer has done the Site HR step; a sole later approver is refused',async()=>{
 const steps=transferSteps(validateTransferCommon({officeHr:'office.one,office.two',regionalHrHead:'rhr.head',directors:'mohit,manish',enabled:true}),validateTransferSite({siteHr:'site.hr,site.two',pm:'pm.sir'}));
 assert.deepEqual(requesterTransferSteps(steps,'hr.user'),steps);
 const own=requesterTransferSteps(steps,'Site.HR');
 assert.deepEqual(own.map(s=>s.approvers),[['pm.sir'],['office.one','office.two'],['rhr.head'],['mohit','manish']]);
 assert.equal(nextApproval({requested_by:'site.hr',stage:0,approval_steps:own},'pm.sir','APPROVED').state,'PENDING');
 /* on a later step with others: left out, the others approve */
 assert.deepEqual(requesterTransferSteps(steps,'office.one').map(s=>s.approvers),[['site.hr','site.two'],['pm.sir'],['office.two'],['rhr.head'],['mohit','manish']]);
 assert.deepEqual(steps[2].approvers,['office.one','office.two']);
 /* alone on a later step: refused, naming the step */
 assert.throws(()=>requesterTransferSteps(steps,'pm.sir'),e=>e.status===409&&/PM \(from location\) step/.test(e.message));
 assert.throws(()=>requesterTransferSteps(steps,'rhr.head'),e=>e.status===409&&/Regional HR Head step/.test(e.message));
 /* Site HR and also the only PM: the Site HR step is done, the PM step still refuses */
 const both=transferSteps({enabled:true,officeHr:'o',regionalHrHead:'r',directors:'d'},{siteHr:'s',pm:'s'});
 assert.throws(()=>requesterTransferSteps(both,'s'),e=>e.status===409);
 const db={query:async(sql,params)=>({rows:sql.includes("code='COMMON'")?[{data:{enabled:true,officeHr:'o',regionalHrHead:'r',directors:'d'}}]:sql.startsWith('SELECT code')?[{code:'WCL-SASTI'}]:params?.[0]==='WCL-SASTI'?[{data:{siteHr:'s',pm:'p'}}]:[]})};
 const mine=(await transferWorkflow(db,'site-id','s')).data.steps;
 assert.equal(mine.length,4);assert.ok(!mine.flatMap(x=>x.approvers).includes('s'));
});
