import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createEmployeeDocuments,buildEmployeeDocumentIndex,DOCUMENT_INDEX} from './employee-documents.mjs';

/* Owner, 28 Dec 2026: "everyone should be viewing anything attached documenet by the site hr". Whoever is on the
   approval of a joining form reads its documents; everybody else is held by the menu and the site as before. */
const SITE='00000000-0000-4000-8000-000000000001',OTHER='00000000-0000-4000-8000-000000000002',EMP='00000000-0000-4000-8000-000000000010';
const params=text=>new URLSearchParams(text);
function pool({approvals=[],documents=[]}={}){
 const inserted=[],audit=[];
 return {inserted,audit,async query(sql,values=[]){
  if(/FROM hr_approvals/.test(sql))return {rows:approvals};
  if(/kind='employees' AND code=/.test(sql))return {rows:values[0]==='CMLL23091'?[{id:EMP,code:'CMLL23091',name:'Sheshman',data:{siteId:SITE}}]:[]};
  if(/kind='sites'/.test(sql))return {rows:[{id:SITE,code:'ncl-jayant'},{id:OTHER,code:'wcl-majri'}].filter(site=>values[0].includes(site.code)).map(({id})=>({id}))};
  if(/^INSERT INTO hr_audit/.test(sql)){audit.push({action:/'([A-Z_]+)','employeeDocuments'/.exec(sql)?.[1],actor:values[0],recordId:values[1],detail:values[2]});return {rows:[]};}
  if(/^INSERT INTO hr_records/.test(sql)){inserted.push(values);return {rows:[]};}
  if(/AS type,data->>'name' AS name/.test(sql))return {rows:documents.map(d=>({type:d.documentType,name:d.name}))};
  if(/kind='employeeDocuments'/.test(sql)){const found=documents.find(d=>d.documentType===values[1]);return {rows:found?[{id:'00000000-0000-4000-8000-0000000000d1',data:found}]:[]};}
  return {rows:[]};
 }};
}
const login=(actor,menus,site)=>({actor,name:actor,permissions:{application:'HR',adminLevel:'Site',site,hrDesktopAccess:menus}});
const cheque={documentType:'Bank proof / cancelled cheque',name:'WhatsApp Image.jpeg',mime:'image/jpeg',content:'/9j/'};
const older={documentType:'Bank proof / cancelled cheque',name:'old.jpeg',mime:'image/jpeg',content:'/9j/'};
const bulk={documentType:'Bulk - passbook.pdf',name:'passbook.pdf',mime:'application/pdf',content:'JVBERi0='};
const route=[{approvers:['pm'],approval_steps:[{label:'Project Manager',approvers:['pm']},{label:'Office HR',approvers:['officehr']},{label:'Directors',approvers:['mohitchadda'],otp:true,otpBy:['vinodpinjarkar']}],requested_by:'amitsinghraghuwanshi'}];

test('everyone on the approval of a form opens and lists its documents, whatever the menus and sites of the login',async()=>{
 const docs=createEmployeeDocuments(pool({approvals:route,documents:[cheque,older,bulk]}));
 for(const actor of ['pm','officehr','OfficeHR','mohitchadda','vinodpinjarkar','amitsinghraghuwanshi']){
  const profile=login(actor,['Approval Management'],'WCL-MAJRI');
  assert.equal((await docs.employeeDocuments(profile,params('employeeCode=CMLL23091&documentType='+encodeURIComponent(cheque.documentType)),undefined)).name,'WhatsApp Image.jpeg',actor);
  assert.deepEqual(await docs.employeeDocuments(profile,params('employeeCode=CMLL23091&list=1'),undefined),
   [{documentType:cheque.documentType,name:'WhatsApp Image.jpeg'},{documentType:bulk.documentType,name:'passbook.pdf'}],'the newest of each document, never the file');
 }
});

test('a login that is not on the approval is held by its menus and its sites, as before',async()=>{
 const docs=createEmployeeDocuments(pool({approvals:route,documents:[cheque]}));
 const ask=profile=>docs.employeeDocuments(profile,params('employeeCode=CMLL23091&list=1'),undefined);
 await assert.rejects(ask(login('stranger',['Approval Management'],'NCL-JAYANT')),{status:403,message:/Employee access is required/});
 await assert.rejects(ask(login('othersite',['Employee Master'],'WCL-MAJRI')),{status:403,message:/outside your assigned Pulse site/});
 assert.equal((await ask(login('sitehr',['Employee Master'],'NCL-JAYANT'))).length,1);
 await assert.rejects(ask(login('',['Approval Management'],'WCL-MAJRI')),{status:403},'a login with no username is nobody on the route');
});

test('being on the approval never lets a login attach a document',async()=>{
 const db=pool({approvals:route});
 await assert.rejects(createEmployeeDocuments(db).employeeDocuments(login('pm',['Approval Management'],'NCL-JAYANT'),params(''),
  {employeeCode:'CMLL23091',documentType:'PAN',name:'pan.jpg',mime:'image/jpeg',content:'/9j/'}),{status:403});
 assert.equal(db.inserted.length,0);
});

/* Owner, 29 Dec 2026: every opening of a document is a line of the Audit Trail; the list, a refusal and a missing file are not. */
test('opening a document writes who opened whose document, and never the file',async()=>{
 const db=pool({documents:[cheque]}),docs=createEmployeeDocuments(db),hr=login('sitehr',['Employee Master'],'NCL-JAYANT');
 await docs.employeeDocuments(hr,params('employeeCode=CMLL23091&list=1'),undefined);
 assert.equal(db.audit.length,0,'the list hands over no file');
 await docs.employeeDocuments(hr,params('employeeCode=CMLL23091&documentType='+encodeURIComponent(cheque.documentType)),undefined);
 assert.deepEqual(db.audit,[{action:'VIEW_DOCUMENT',actor:'sitehr',recordId:'00000000-0000-4000-8000-0000000000d1',
  detail:{employeeCode:'CMLL23091',employeeName:'Sheshman',documentType:cheque.documentType,name:'WhatsApp Image.jpeg'}}]);
 assert.doesNotMatch(JSON.stringify(db.audit),/9j/,'the file is never in the line');
 await assert.rejects(docs.employeeDocuments(hr,params('employeeCode=CMLL23091&documentType=PAN'),undefined),{status:404});
 await assert.rejects(docs.employeeDocuments(login('othersite',['Employee Master'],'WCL-MAJRI'),params('employeeCode=CMLL23091&documentType='+encodeURIComponent(cheque.documentType)),undefined),{status:403});
 assert.equal(db.audit.length,1,'a missing file and a refused login write no line');
});

test('no file is handed over when the Audit Trail line cannot be written',async()=>{
 const db=pool({documents:[cheque]}),query=db.query;
 db.query=async(sql,values)=>{if(/^INSERT INTO hr_audit/.test(sql))throw new Error('audit down');return query(sql,values);};
 await assert.rejects(createEmployeeDocuments(db).employeeDocuments(login('sitehr',['Employee Master'],'NCL-JAYANT'),params('employeeCode=CMLL23091&documentType='+encodeURIComponent(cheque.documentType)),undefined),/audit down/);
});

/* 29 Dec 2026: the index that finds one employee's document. Built once; an interrupted build is dropped and built again. */
test('the document index is built once, and a broken one is dropped first',async()=>{
 const run=async found=>{const asked=[];let released=false;
  const result=await buildEmployeeDocumentIndex(async()=>({async query(sql){asked.push(sql);return {rows:/FROM pg_class/.test(sql)&&found?[found]:[]};},release(){released=true;}}));
  assert.equal(released,true);return {result,asked:asked.slice(1)};};
 const fresh=await run();
 assert.deepEqual(fresh.result,{status:'ok',built:true});
 assert.equal(fresh.asked.length,1);
 assert.match(fresh.asked[0],new RegExp(`^CREATE INDEX CONCURRENTLY IF NOT EXISTS ${DOCUMENT_INDEX} ON hr_records\\(\\(data->>'employeeId'\\),\\(data->>'documentType'\\),updated_at DESC\\) WHERE kind='employeeDocuments'$`));
 assert.deepEqual(await run({valid:true}),{result:{status:'ok',built:false},asked:[]});
 const broken=await run({valid:false});
 assert.match(broken.asked[0],/^DROP INDEX CONCURRENTLY IF EXISTS/);assert.match(broken.asked[1],/^CREATE INDEX CONCURRENTLY/);
});

test('the reads keep the words the index is built on',async()=>{
 const asked=[],db=pool({documents:[cheque]}),query=db.query;
 db.query=async(sql,values)=>{asked.push(sql);return query(sql,values);};
 const docs=createEmployeeDocuments(db),hr=login('sitehr',['Employee Master'],'NCL-JAYANT');
 await docs.employeeDocuments(hr,params('employeeCode=CMLL23091&list=1'),undefined);
 await docs.employeeDocuments(hr,params('employeeCode=CMLL23091&documentType='+encodeURIComponent(cheque.documentType)),undefined);
 const reads=asked.filter(sql=>/^SELECT/.test(sql)&&/kind='employeeDocuments'/.test(sql));
 assert.equal(reads.length,2);
 for(const sql of reads)assert.match(sql,/WHERE kind='employeeDocuments' AND data->>'employeeId'=\$1/);
});
