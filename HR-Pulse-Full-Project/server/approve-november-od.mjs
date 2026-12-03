const CODE='OD0001/01-11-2026/CMLL1695';
const EMPLOYEE_CODE='CMLL1695';
const EMPLOYEE_NAME='BIM LESH PAL';
const DAY='2026-11-01';
const ACTOR='stupal';
const clean=value=>String(value||'').trim().replace(/\s+/g,' ').toUpperCase();

export async function approveNovemberOd(pool){
 const db=await pool.connect();
 try{
  await db.query('BEGIN');
  const result=await db.query(`SELECT r.*,a.id AS approval_id,a.state AS approval_state,a.stage AS approval_stage,
   a.version AS approval_version,a.history AS approval_history,a.approval_steps,
   coalesce(e.code,m.data->>'employeeId','') AS employee_code,
   coalesce(nullif(r.data->>'employeeName',''),e.name,m.name,'') AS employee_name
   FROM hr_records r
   LEFT JOIN hr_approvals a ON a.id=(SELECT id FROM hr_approvals WHERE record_id=r.id ORDER BY created_at DESC LIMIT 1)
   LEFT JOIN hr_records e ON e.id::text=r.data->>'employeeId' AND e.kind='employees'
   LEFT JOIN hr_employee_master_register m ON m.id::text=r.data->>'employeeId'
   WHERE r.kind='outDutyRequests' AND r.code=$1 FOR UPDATE`,[CODE]);
  if(result.rowCount!==1)throw Error(`Expected exactly one OD ${CODE}; found ${result.rowCount}`);
  const row=result.rows[0],data=row.data||{};
  if(clean(row.employee_code)!==EMPLOYEE_CODE||clean(row.employee_name)!==EMPLOYEE_NAME)throw Error('OD employee does not match CMLL1695 · BIM LESH PAL');
  if(data.outDutyDate!==DAY||String(data.toDate||data.outDutyDate)!==DAY)throw Error('OD is not limited to 1 November 2026');
  if(row.status==='APPROVED'&&row.approval_state==='APPROVED'){await db.query('ROLLBACK');return {applied:false,alreadyApproved:true,id:row.id,code:row.code};}
  if(row.status!=='PENDING'||row.approval_state!=='PENDING'||!row.approval_id)throw Error(`OD is ${row.status}/${row.approval_state||'NO_APPROVAL'}, not pending`);
  const at=new Date().toISOString(),steps=Array.isArray(row.approval_steps)?row.approval_steps:[],history=Array.isArray(row.approval_history)?row.approval_history:[];
  const entry={actor:ACTOR,stage:Number(row.approval_stage||0)+1,decision:'APPROVED',comments:'Manual November 2026 OD approval authorized by Stupal Moon; Telegram approval bypassed for this record only.',at};
  await db.query("UPDATE hr_approvals SET stage=$1,state='APPROVED',history=$2,version=version+1,updated_at=now() WHERE id=$3 AND state='PENDING'",[steps.length,JSON.stringify([...history,entry]),row.approval_id]);
  await db.query("UPDATE hr_records SET status='APPROVED',version=version+1,updated_by=$1,updated_at=now() WHERE id=$2 AND status='PENDING'",[ACTOR,row.id]);
  await db.query("INSERT INTO hr_audit(actor,action,kind,record_id,detail) VALUES($1,'MANUAL_APPROVE','outDutyRequests',$2,$3)",[ACTOR,row.id,{code:row.code,employeeCode:EMPLOYEE_CODE,employeeName:EMPLOYEE_NAME,from:DAY,to:DAY,telegramBypassed:true,reason:'User-authorized November-only OD approval'}]);
  await db.query('COMMIT');
  return {applied:true,id:row.id,code:row.code,status:'APPROVED'};
 }catch(error){await db.query('ROLLBACK');throw error;}finally{db.release();}
}
