import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createEmployeeDocuments} from './employee-documents.mjs';

/* Owner, 28 Dec 2026: "everyone should be viewing anything attached documenet by the site hr". Whoever is on the
   approval of a joining form reads its documents; everybody else is held by the menu and the site as before. */
const SITE='00000000-0000-4000-8000-000000000001',OTHER='00000000-0000-4000-8000-000000000002',EMP='00000000-0000-4000-8000-000000000010';
const params=text=>new URLSearchParams(text);
function pool({approvals=[],documents=[]}={}){
 const inserted=[];
 return {inserted,async query(sql,values=[]){
  if(/FROM hr_approvals/.test(sql))return {rows:approvals};
  if(/kind='employees' AND code=/.test(sql))return {rows:values[0]==='CMLL23091'?[{id:EMP,code:'CMLL23091',name:'Sheshman',data:{siteId:SITE}}]:[]};
  if(/kind='sites'/.test(sql))return {rows:[{id:SITE,code:'ncl-jayant'},{id:OTHER,code:'wcl-majri'}].filter(site=>values[0].includes(site.code)).map(({id})=>({id}))};
  if(/^INSERT INTO hr_records/.test(sql)){inserted.push(values);return {rows:[]};}
  if(/AS type,data->>'name' AS name/.test(sql))return {rows:documents.map(d=>({type:d.documentType,name:d.name}))};
  if(/kind='employeeDocuments'/.test(sql)){const found=documents.find(d=>d.documentType===values[1]);return {rows:found?[{data:found}]:[]};}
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
