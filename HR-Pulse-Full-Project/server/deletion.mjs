import {canWrite,selfOnly} from './modules.mjs';
import {assignedSites,siteIds,scopeSql} from './scope.mjs';
import {balance} from './leave.mjs';
import {requestSiteFilterSql} from './request-site-filter.mjs';
import {deleteOnlyHere} from './employee-delete-rules.mjs';
export const deletableKinds=['employees','holidays','leaveTypes','leavePolicies','leavePeriods','leaveAllocations','leaveRequests','leaveEncashments','leaveBlocks','outDutyRequests'];
const fail=(message,status=409)=>{throw Object.assign(new Error(message),{status});};
function authorize(profile,kind){if(!deletableKinds.includes(kind))fail('Deletion is not supported for this module',400);if(!canWrite(profile,kind))fail('Your permissions do not allow deletion',403);if(assignedSites(profile)!==null&&!['employees','holidays','leaveBlocks','leaveAllocations','leaveRequests','leaveEncashments','outDutyRequests'].includes(kind))fail('Global masters require access to all sites',403);}
function requestSite(input,label='request'){const siteId=String(input?.siteId||'');if(!/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(siteId))fail(`Select Site / Office before deleting ${label} records`,400);return siteId;}
const leaveSite=input=>requestSite(input,'leave');
/* Security audit, 8 Dec 2026, finding 5: the Leave menu gives an employee login write access to leave and OD, and that
   alone opened Delete all for the whole site, approved requests included. An employee login deletes only what it raised
   itself, one selection at a time, and never through Delete all. */
const hrOnly=profile=>{if(selfOnly(profile))fail('Delete all is for HR logins. You can delete only your own requests.',403);};
const ownOnly=(profile,rows)=>{if(selfOnly(profile)&&rows.some(row=>row.created_by!==profile.actor))fail('You can delete only the requests you raised yourself.',403);if(selfOnly(profile)&&rows.some(row=>['PENDING','APPROVED'].includes(row.status)))fail('A request that is pending or approved cannot be deleted. Ask HR to cancel it.',409);};
export function createDeletion(pool){return {
 async deletePreview(profile,kind,input={}){
  authorize(profile,kind);
  const selectedSite=kind==='leaveRequests'&&input?.siteId?leaveSite(input):'';
  const drafts=kind==='leaveRequests'?" AND r.status='DRAFT' AND NOT EXISTS (SELECT 1 FROM hr_approvals a WHERE a.record_id=r.id)":'';
  const siteFilter=selectedSite?' AND '+requestSiteFilterSql('r','$4'):'';
  const rows=(await pool.query('SELECT r.id,r.version FROM hr_records r WHERE r.kind=$1 AND '+scopeSql('r','$2','$3')+drafts+siteFilter+' ORDER BY r.id LIMIT 10001',[kind,await siteIds(pool,profile),profile.actor,...(selectedSite?[selectedSite]:[])])).rows;
  if(rows.length>10000)fail('Delete individual records first; bulk deletion supports 10,000 records');
  return {records:rows};
 },
 async deleteRecords(profile,kind,input){authorize(profile,kind);const selectedSite=kind==='leaveRequests'&&input?.siteId?leaveSite(input):'';const targets=input.records;if(!Array.isArray(targets)||!targets.length||targets.length>10000||targets.some(r=>!r||!/^[0-9a-f-]{36}$/i.test(r.id)||!Number.isInteger(r.version))||new Set(targets.map(r=>r.id)).size!==targets.length)fail('Invalid deletion selection',400);
 const db=await pool.connect();try{await db.query('BEGIN');await db.query('LOCK TABLE hr_records IN SHARE ROW EXCLUSIVE MODE');const ids=targets.map(r=>r.id);const siteFilter=selectedSite?' AND '+requestSiteFilterSql('r','$5'):'';const rows=(await db.query('SELECT r.* FROM hr_records r WHERE r.kind=$1 AND r.id=ANY($2::uuid[]) AND '+scopeSql('r','$3','$4')+siteFilter+' FOR UPDATE',[kind,ids,await siteIds(db,profile),profile.actor,...(selectedSite?[selectedSite]:[])])).rows;if(rows.length!==targets.length)fail('Records changed or are outside the selected site. Reload before deleting.');
 ownOnly(profile,rows);
 // An employee (not a draft or a rejected form) is deleted only by the RHR with the owners' OTP (employee-delete.mjs).
 if(kind==='employees'&&rows.some(row=>['ACTIVE','APPROVED','INACTIVE'].includes(row.status)))throw deleteOnlyHere();
 for(const row of rows){
  if(row.version!==targets.find(t=>t.id===row.id).version)fail('A record changed. Reload before deleting.');
  if(kind==='leaveRequests'&&row.status!=='DRAFT')fail('Only draft leave requests can be deleted.');
  if(kind!=='outDutyRequests'&&['PENDING','APPROVED'].includes(row.status))fail('Pending or approved records cannot be deleted. Resolve the request first.');
  if(!(row.data.__importDraft==='true'&&row.created_by===profile.actor)&&assignedSites(profile)!==null&&['holidays','leaveBlocks'].includes(kind)&&!row.data.siteId)fail('Global records require access to all sites',403);
  if(kind==='leaveEncashments'&&row.created_by!==profile.actor)fail('Only the requester can delete this request',403);
  if(kind==='leaveAllocations'&&row.data.__importDraft!=='true'){
   const b=await balance(db,row.data.employeeId,row.data.leaveTypeId,row.data.periodId);
   if(b.used+b.reserved>0)fail('Allocation has used or reserved days');
  }
 }
 const refs=await db.query("SELECT r.code FROM hr_records r WHERE NOT(r.id=ANY($1::uuid[])) AND EXISTS (SELECT 1 FROM jsonb_each_text(r.data) f WHERE f.value=ANY($2::text[])) LIMIT 1",[ids,ids]);if(refs.rowCount)fail('Records are still referenced by '+refs.rows[0].code+'. Nothing was deleted.');
 if(kind!=='outDutyRequests'&&(await db.query('SELECT 1 FROM hr_approvals WHERE record_id=ANY($1::uuid[]) LIMIT 1',[ids])).rowCount)fail('Records with approval history cannot be deleted');
 if(kind==='outDutyRequests')await db.query('DELETE FROM hr_approvals WHERE record_id=ANY($1::uuid[])',[ids]);
 for(const r of rows)await db.query("INSERT INTO hr_audit(actor,action,kind,record_id,detail) VALUES($1,$2,$3,$4,$5)",[profile.actor,kind==='outDutyRequests'?'PURGE_OD':'DELETE',kind,r.id,{code:r.code,name:r.name,status:r.status,...(kind==='outDutyRequests'?{singleRecord:true}:{})}]);
 await db.query('DELETE FROM hr_records WHERE kind=$1 AND id=ANY($2::uuid[])',[kind,ids]);await db.query('COMMIT');return {deleted:rows.length};
 }catch(e){await db.query('ROLLBACK');throw e;}finally{db.release();}
 },
 async deleteLeavePreview(profile,input={}){
  authorize(profile,'leaveRequests');hrOnly(profile);
  const selectedSite=leaveSite(input);
  const rows=(await pool.query("SELECT r.id,r.version FROM hr_records r WHERE r.kind='leaveRequests' AND "+scopeSql('r','$1','$2')+' AND '+requestSiteFilterSql('r','$3')+' ORDER BY r.id LIMIT 10001',[await siteIds(pool,profile),profile.actor,selectedSite])).rows;
  if(rows.length>10000)fail('Delete individual records first; bulk deletion supports 10,000 records');
  return {records:rows};
 },
 async deleteLeaveRecords(profile,input){
  authorize(profile,'leaveRequests');hrOnly(profile);
  if(input.confirmation!=='DELETE ALL LEAVE RECORDS')fail('Type DELETE ALL LEAVE RECORDS to confirm',400);
  const selectedSite=leaveSite(input);
  const targets=input.records;
  if(!Array.isArray(targets)||!targets.length||targets.length>10000||targets.some(r=>!r||!/^[0-9a-f-]{36}$/i.test(r.id)||!Number.isInteger(r.version))||new Set(targets.map(r=>r.id)).size!==targets.length)fail('Invalid deletion selection',400);
  const db=await pool.connect();try{await db.query('BEGIN');await db.query('LOCK TABLE hr_records IN SHARE ROW EXCLUSIVE MODE');const ids=targets.map(r=>r.id);
   const rows=(await db.query("SELECT r.* FROM hr_records r WHERE r.kind='leaveRequests' AND r.id=ANY($1::uuid[]) AND "+scopeSql('r','$2','$3')+' AND '+requestSiteFilterSql('r','$4')+' FOR UPDATE',[ids,await siteIds(db,profile),profile.actor,selectedSite])).rows;
   if(rows.length!==targets.length)fail('Records changed or are outside the selected site. Reload before deleting.');
   if(rows.some(row=>row.version!==targets.find(target=>target.id===row.id).version))fail('A record changed. Reload before deleting.');
   const refs=await db.query("SELECT r.code FROM hr_records r WHERE NOT(r.id=ANY($1::uuid[])) AND EXISTS (SELECT 1 FROM jsonb_each_text(r.data) f WHERE f.value=ANY($2::text[])) LIMIT 1",[ids,ids]);
   if(refs.rowCount)fail('Records are still referenced by '+refs.rows[0].code+'. Nothing was deleted.');
   for(const row of rows)await db.query("INSERT INTO hr_audit(actor,action,kind,record_id,detail) VALUES($1,'PURGE_LEAVE','leaveRequests',$2,$3)",[profile.actor,row.id,{code:row.code,name:row.name,status:row.status}]);
   await db.query('DELETE FROM hr_approvals WHERE record_id=ANY($1::uuid[])',[ids]);
   await db.query("DELETE FROM hr_records WHERE kind='leaveRequests' AND id=ANY($1::uuid[])",[ids]);
   await db.query('COMMIT');return {deleted:rows.length};
  }catch(e){await db.query('ROLLBACK');throw e;}finally{db.release();}
 },
 async deleteOdPreview(profile,input={}){
  authorize(profile,'outDutyRequests');hrOnly(profile);
  const selectedSite=requestSite(input,'OD');
  const rows=(await pool.query("SELECT r.id,r.version FROM hr_records r WHERE r.kind='outDutyRequests' AND "+scopeSql('r','$1','$2')+' AND '+requestSiteFilterSql('r','$3')+' ORDER BY r.id LIMIT 10001',[await siteIds(pool,profile),profile.actor,selectedSite])).rows;
  if(rows.length>10000)fail('Delete individual records first; bulk deletion supports 10,000 records');
  return {records:rows};
 },
 async deleteOdRecords(profile,input){
  authorize(profile,'outDutyRequests');hrOnly(profile);
  if(input.confirmation!=='DELETE ALL OD RECORDS')fail('Type DELETE ALL OD RECORDS to confirm',400);
  const selectedSite=requestSite(input,'OD'),targets=input.records;
  if(!Array.isArray(targets)||!targets.length||targets.length>10000||targets.some(r=>!r||!/^[0-9a-f-]{36}$/i.test(r.id)||!Number.isInteger(r.version))||new Set(targets.map(r=>r.id)).size!==targets.length)fail('Invalid deletion selection',400);
  const db=await pool.connect();try{await db.query('BEGIN');await db.query('LOCK TABLE hr_records IN SHARE ROW EXCLUSIVE MODE');const ids=targets.map(r=>r.id);
   const rows=(await db.query("SELECT r.* FROM hr_records r WHERE r.kind='outDutyRequests' AND r.id=ANY($1::uuid[]) AND "+scopeSql('r','$2','$3')+' AND '+requestSiteFilterSql('r','$4')+' FOR UPDATE',[ids,await siteIds(db,profile),profile.actor,selectedSite])).rows;
   if(rows.length!==targets.length)fail('OD records changed or are outside the selected site. Reload before deleting.');
   if(rows.some(row=>row.version!==targets.find(target=>target.id===row.id).version))fail('An OD record changed. Reload before deleting.');
   for(const row of rows)await db.query("INSERT INTO hr_audit(actor,action,kind,record_id,detail) VALUES($1,'PURGE_OD','outDutyRequests',$2,$3)",[profile.actor,row.id,{code:row.code,name:row.name,status:row.status,siteId:selectedSite}]);
   await db.query('DELETE FROM hr_approvals WHERE record_id=ANY($1::uuid[])',[ids]);
   await db.query("DELETE FROM hr_records WHERE kind='outDutyRequests' AND id=ANY($1::uuid[])",[ids]);
   await db.query('COMMIT');return {deleted:rows.length};
  }catch(e){await db.query('ROLLBACK');throw e;}finally{db.release();}
 },
 async deleteAllocationPreview(profile,input={}){
  authorize(profile,'leaveAllocations');
  const selectedSite=requestSite(input,'leave allocation');
  const rows=(await pool.query("SELECT r.id,r.version FROM hr_records r WHERE r.kind='leaveAllocations' AND "+scopeSql('r','$1','$2')+' AND '+requestSiteFilterSql('r','$3')+' ORDER BY r.id LIMIT 10001',[await siteIds(pool,profile),profile.actor,selectedSite])).rows;
  if(rows.length>10000)fail('Delete individual records first; bulk deletion supports 10,000 records');
  return {records:rows};
 },
 async deleteAllocationRecords(profile,input){
  authorize(profile,'leaveAllocations');
  if(input.confirmation!=='DELETE ALL SITE ALLOCATIONS')fail('Type DELETE ALL SITE ALLOCATIONS to confirm',400);
  const selectedSite=requestSite(input,'leave allocation'),targets=input.records;
  if(!Array.isArray(targets)||!targets.length||targets.length>10000||targets.some(r=>!r||!/^[0-9a-f-]{36}$/i.test(r.id)||!Number.isInteger(r.version))||new Set(targets.map(r=>r.id)).size!==targets.length)fail('Invalid deletion selection',400);
  const db=await pool.connect();try{await db.query('BEGIN');await db.query('LOCK TABLE hr_records IN SHARE ROW EXCLUSIVE MODE');const ids=targets.map(r=>r.id);
   const rows=(await db.query("SELECT r.* FROM hr_records r WHERE r.kind='leaveAllocations' AND r.id=ANY($1::uuid[]) AND "+scopeSql('r','$2','$3')+' AND '+requestSiteFilterSql('r','$4')+' FOR UPDATE',[ids,await siteIds(db,profile),profile.actor,selectedSite])).rows;
   if(rows.length!==targets.length)fail('Leave allocations changed or are outside the selected site. Reload before deleting.');
   if(rows.some(row=>row.version!==targets.find(target=>target.id===row.id).version))fail('A leave allocation changed. Reload before deleting.');
   for(const row of rows)await db.query("INSERT INTO hr_audit(actor,action,kind,record_id,detail) VALUES($1,'PURGE_SITE_ALLOCATIONS','leaveAllocations',$2,$3)",[profile.actor,row.id,{code:row.code,name:row.name,status:row.status,siteId:selectedSite}]);
   await db.query('DELETE FROM hr_approvals WHERE record_id=ANY($1::uuid[])',[ids]);
   await db.query("DELETE FROM hr_records WHERE kind='leaveAllocations' AND id=ANY($1::uuid[])",[ids]);
   await db.query('COMMIT');return {deleted:rows.length};
  }catch(e){await db.query('ROLLBACK');throw e;}finally{db.release();}
 }
};}
