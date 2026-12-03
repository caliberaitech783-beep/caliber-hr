// Owner, 3 Dec 2026: Employee Master showed Bansh Kumar Patel (18535) as LEFT although he is active.
// Apply the correction once, with an audit trail. A future genuine LEFT change must remain untouched.
export const EMPLOYEE_STATUS_CORRECTION = 'employee-18535-active-2026-12-03';
export const EMPLOYEE_STATUS_NUMBER = '18535';
export const EMPLOYEE_STATUS_NAME = 'BANSH KUMAR PATEL';

export async function applyEmployeeStatusCorrection(pool) {
  const db=await pool.connect();
  try {
    await db.query('BEGIN');
    await db.query('SELECT pg_advisory_xact_lock(hashtext($1))',[EMPLOYEE_STATUS_CORRECTION]);
    const done=await db.query(`SELECT COALESCE((detail->>'updated')::int,0) AS updated FROM hr_audit
      WHERE action='DATA_MIGRATION' AND kind='employeeMasterRegister'
        AND detail->>'migration'=$1 LIMIT 1`,[EMPLOYEE_STATUS_CORRECTION]);
    if(done.rowCount){
      await db.query('COMMIT');
      return {applied:false,updated:Number(done.rows[0]?.updated)||0};
    }

    const changed=await db.query(`
      WITH updated AS (
        UPDATE hr_employee_master_register
        SET data=data||jsonb_build_object('status','ACTIVE','leavingDate',''),
            version=version+1
        WHERE regexp_replace(COALESCE(data->>'employeeId',''),'[^0-9]','','g')=$1
          AND upper(btrim(regexp_replace(name,'[^[:alnum:]]+',' ','g')))= $2
          AND (upper(btrim(COALESCE(data->>'status',''))) <> 'ACTIVE'
            OR btrim(COALESCE(data->>'leavingDate','')) <> '')
        RETURNING id,name,data->>'employeeId' AS employee_id
      )
      INSERT INTO hr_audit(actor,action,kind,record_id,detail)
      SELECT 'deployment','CORRECT_STATUS','employeeMasterRegister',id,
        jsonb_build_object('migration',$3::text,'employeeId',employee_id,'name',name,
          'field','status','previous','LEFT','value','ACTIVE','leavingDateCleared',true)
      FROM updated
      RETURNING record_id`,[EMPLOYEE_STATUS_NUMBER,EMPLOYEE_STATUS_NAME,EMPLOYEE_STATUS_CORRECTION]);

    // A joining/update-existing record with the same employee number overrides the imported register row on screen.
    // Correct that narrow source too, otherwise an INACTIVE joining record would continue to display LEFT.
    const joined=await db.query(`
      WITH updated AS (
        UPDATE hr_records
        SET status='ACTIVE',data=data||jsonb_build_object('leavingDate',''),
            version=version+1,updated_by='deployment',updated_at=now()
        WHERE kind='employees'
          AND regexp_replace(COALESCE(code,data->>'employeeId',''),'[^0-9]','','g')=$1
          AND upper(btrim(regexp_replace(name,'[^[:alnum:]]+',' ','g')))= $2
          AND (status='INACTIVE' OR btrim(COALESCE(data->>'leavingDate','')) <> '')
        RETURNING id,name,code
      )
      INSERT INTO hr_audit(actor,action,kind,record_id,detail)
      SELECT 'deployment','CORRECT_STATUS','employees',id,
        jsonb_build_object('migration',$3::text,'employeeId',code,'name',name,
          'field','status','previous','INACTIVE','value','ACTIVE','leavingDateCleared',true)
      FROM updated
      RETURNING record_id`,[EMPLOYEE_STATUS_NUMBER,EMPLOYEE_STATUS_NAME,EMPLOYEE_STATUS_CORRECTION]);

    const updated=changed.rowCount+joined.rowCount;

    await db.query(`INSERT INTO hr_audit(actor,action,kind,detail)
      VALUES('deployment','DATA_MIGRATION','employeeMasterRegister',
        jsonb_build_object('migration',$1::text,'employeeId',$2::text,'name',$3::text,
          'field','status','value','ACTIVE','updated',$4::int))`,
      [EMPLOYEE_STATUS_CORRECTION,EMPLOYEE_STATUS_NUMBER,EMPLOYEE_STATUS_NAME,updated]);
    await db.query('COMMIT');
    return {applied:true,updated};
  } catch(error) {
    await db.query('ROLLBACK').catch(()=>{});
    throw error;
  } finally {
    db.release();
  }
}
