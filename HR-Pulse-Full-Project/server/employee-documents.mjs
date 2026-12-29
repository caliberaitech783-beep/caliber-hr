import {randomUUID} from 'node:crypto';
import {canRead,canWrite,selfOnly} from './modules.mjs';
import {siteIds} from './scope.mjs';
import {validateDocument} from './holiday-documents.mjs';
const fail=(message,status=400)=>{throw Object.assign(new Error(message),{status});};
function legacyDocument(row,documentType){
 const value=row.data?.[documentType];
 if(value&&typeof value==='object'&&typeof value.content==='string')return validateDocument(value);
 if(typeof value!=='string'||!value.startsWith('data:'))return null;
 const match=/^data:([^;,]+);base64,(.+)$/s.exec(value);if(!match)return null;
 return validateDocument({name:`${documentType}.${match[1]==='application/pdf'?'pdf':match[1]==='image/png'?'png':'jpg'}`,mime:match[1],content:match[2]});
}
const same=(a,b)=>!!String(a||'').trim()&&String(a||'').trim().toLowerCase()===String(b||'').trim().toLowerCase();
/* every username named in an approval's steps: approvers and otpBy, however deep they are kept */
function named(value,out=[]){
 if(typeof value==='string')out.push(value);
 else if(Array.isArray(value))for(const item of value)named(item,out);
 else if(value&&typeof value==='object')for(const key of ['approvers','otpBy'])named(value[key],out);
 return out;
}
/* Owner, 29 Dec 2026 ("it is taking much more time while viewing the document"; "Build and release: index, ..."):
   a document is kept whole in its record (the file inside data), and the only index was (kind,status), so finding one
   employee's document opened every stored file. This index goes straight to the employee and the document.
   Built after the server starts, without blocking saves, on a connection with no 5-second limit; an interrupted
   build is dropped and built again. Without it everything still works, only slower. The two reads below must keep
   kind='employeeDocuments' and data->>'employeeId' = ... exactly as written, or the index is not used. */
export const DOCUMENT_INDEX='hr_records_employee_documents';
export async function buildEmployeeDocumentIndex(connect){
 const client=await connect();
 try{
  const found=(await client.query('SELECT i.indisvalid AS valid FROM pg_class c JOIN pg_index i ON i.indexrelid=c.oid WHERE c.relname=$1',[DOCUMENT_INDEX])).rows[0];
  if(found?.valid)return {status:'ok',built:false};
  if(found)await client.query(`DROP INDEX CONCURRENTLY IF EXISTS ${DOCUMENT_INDEX}`);
  await client.query(`CREATE INDEX CONCURRENTLY IF NOT EXISTS ${DOCUMENT_INDEX} ON hr_records((data->>'employeeId'),(data->>'documentType'),updated_at DESC) WHERE kind='employeeDocuments'`);
  return {status:'ok',built:true};
 }finally{if(client.release)client.release();else await client.end().catch(()=>{});}
}
export function createEmployeeDocuments(pool){
 async function onApproval(recordId,actor){
  if(!String(actor||'').trim())return false;
  const {rows}=await pool.query('SELECT approvers,approval_steps,requested_by FROM hr_approvals WHERE record_id=$1',[recordId]);
  return rows.some(a=>same(a.requested_by,actor)||[...named(a.approvers),...named(a.approval_steps)].some(name=>same(name,actor)));
 }
 async function employee(profile,code,write){
  const allowed=(write?canWrite:canRead)(profile,'employees');
  if(write&&!allowed)fail('Employee access is required',403);
  const row=(await pool.query("SELECT * FROM hr_records WHERE kind='employees' AND code=$1 AND status<>'INACTIVE' ORDER BY updated_at DESC LIMIT 1",[code])).rows[0];
  if(!row)fail('Employee not found',404);
  /* Owner, 28 Dec 2026: "everyone should be viewing anything attached by the site hr". Whoever is on the approval of
     the form (who sent it, and every approver of its route) reads its documents, whatever menus and sites the login has. */
  const onRoute=!write&&await onApproval(row.id,profile.actor);
  if(!allowed&&!onRoute)fail('Employee access is required',403);
  if(!onRoute){const ids=await siteIds(pool,profile);if(ids!==null&&!ids.includes(row.data.siteId))fail('This employee is outside your assigned Pulse site',403);}
  /* Security audit, 8 Dec 2026, finding 4: an employee login opens only its own documents, never a colleague's. */
  if(selfOnly(profile)){
   if(!same(row.name,profile.name)&&!same(row.data?.actor,profile.actor))fail('You can open only your own documents',403);
  }
  return row;
 }
 return {async employeeDocuments(profile,params,input){
  const code=String(input?.employeeCode||params.get('employeeCode')||'').trim(),documentType=String(input?.documentType||params.get('documentType')||'').trim();
  /* ?list=1: what is attached to the employee (document and file name, never the file), the newest of each document. */
  if(!input&&params.get('list')==='1'){
   if(!code)fail('Employee code is required');
   const person=await employee(profile,code,false);
   const {rows}=await pool.query("SELECT data->>'documentType' AS type,data->>'name' AS name FROM hr_records WHERE kind='employeeDocuments' AND data->>'employeeId'=$1 AND status='ACTIVE' ORDER BY updated_at DESC",[person.id]);
   const seen=new Set();
   return rows.filter(r=>r.type&&!seen.has(r.type)&&seen.add(r.type)).map(r=>({documentType:r.type,name:r.name||''}));
  }
  if(!code||!documentType||documentType.length>100)fail('Employee code and document type are required');
  const row=await employee(profile,code,!!input);
  if(input){const document=validateDocument(input),id=randomUUID(),data={...document,employeeId:row.id,employeeCode:code,documentType};await pool.query("INSERT INTO hr_records(id,kind,code,name,data,status,created_by,updated_by) VALUES($1,'employeeDocuments',$2,$3,$4,'ACTIVE',$5,$5)",[id,id,document.name,data,profile.actor]);await pool.query("INSERT INTO hr_audit(actor,action,kind,record_id,detail) VALUES($1,'UPLOAD','employeeDocuments',$2,$3)",[profile.actor,id,{employeeCode:code,documentType}]);return {id};}
  /* Owner, 29 Dec 2026 ("Build as recommended ... audit line"): every opening of an employee's document is written in
     the Audit Trail: who, whose document, which one, the file's name. Never the file. An opening that is refused or
     finds no file writes none. The line is written before the file is handed over; if it cannot be written, no file is. */
  const opened=(id,name)=>pool.query("INSERT INTO hr_audit(actor,action,kind,record_id,detail) VALUES($1,'VIEW_DOCUMENT','employeeDocuments',$2,$3)",[profile.actor,id,{employeeCode:code,employeeName:row.name||'',documentType,name:name||''}]);
  const found=(await pool.query("SELECT id,data FROM hr_records WHERE kind='employeeDocuments' AND data->>'employeeId'=$1 AND data->>'documentType'=$2 AND status='ACTIVE' ORDER BY updated_at DESC LIMIT 1",[row.id,documentType])).rows[0];
  if(found){await opened(found.id,found.data?.name);return found.data;}
  const legacy=legacyDocument(row,documentType);if(!legacy)fail('Document not found',404);
  const id=randomUUID(),data={...legacy,employeeId:row.id,employeeCode:code,documentType};
  await pool.query("INSERT INTO hr_records(id,kind,code,name,data,status,created_by,updated_by) VALUES($1,'employeeDocuments',$2,$3,$4,'ACTIVE',$5,$5)",[id,id,legacy.name,data,profile.actor]);
  await opened(id,legacy.name);
  return data;
 }};
}
