export const MAJRI_NON_HPC_EMPLOYEE_NUMBERS = Object.freeze([
  '17239','3482','14577','17823','6127','8390','1458','17824','1139','1460','7390','6179',
  '17806','6151','13069','8391','21074','18809','19169','3704','18315','15024','6889','1220',
  '8961','14458','8874','21310','16991','13903','6398','20677','21234','19446','20621','20253',
  '20839','13790','21512','19608','17800','8658','6187','12112','14455','17281','9706','8618',
  '6943','6427','17190','1141','16036','13247','2383','2393','18169','18733','14459','17389',
  '16216','5407','1203','15033','20252','12130','9241','9169','5408','6157','9213','9933',
  '17803','8599','20579','1408','17592','13598','6475','788','13992','9885','15064','18519',
  '13833','5396','16068','15297','906','3494','13115','8614','15475','14543','14477','6890',
  '18165','18171','12068','14970','13301','6400','17822','9158','21353','13604','18343','9199',
  '16091','15216','7855','6966','14495','6936','14436','8783','5398','21381','13986','13096',
  '6433','1482','14347','15669','21379','15036','6188','1431','789','954','3417','4402',
  '20006','8417','9229','17989','8151','6970','14786','16591','15356','596','3516','6160',
  '14415','9606','17801','14535','1490','6116','2374','21136','1493','3439','6949','9330',
  '8767','13336','19679','6534','15111','12173','13300','13130','13395','20833','13711','984',
  '15688','13890','6431','17721','1494','8959','15533','1182','18072','13988','6098','20457',
  '13073','782','9657','20585','17279','14462','6495','12814','3017','17774','791','3443',
  '18445','6444','13131','13979','20458','15206','17335','1457','1437','8852','15051','13900',
  '6794','18306','1150','14482','1191','13088','18095','17342','1403','19441','5374','1023',
  '1024','6899','617','12141','8619','1503','9098','2411','6931','9732','1206','9838',
  '13812','1415','13865','9209','9333','14541','8831','3323','18340','13870','1194','15037',
  '9097','13253','7836','6142','13692','18172','7392','599','21382','1152','1050','16763',
  '13864','1052','8292','20005','5388','8555','14172','15132','20687','15205','17802','7916',
  '6155','1207','13636','1134','13212','16205','14576','601','15407','15461','7097','8998',
  '6131','14456','7751','7948','7852','15052','13059','18246','20681','13310','13659','6129',
  '5919','18168','15214','19473','14069','20580','20634','17932','14337','5384','9099','6963',
  '1417','8867','14081','1137','614','13252','20254','20682','13058','15535','19328','20265',
  '20631','3465','9420','603','6113','2322','8393','18892','15038','12924','15023','1099',
  '20680','12949','7904','604','1155','4367','6824','14497','21380','3265','15371','20620',
]);

export const MAJRI_NON_HPC_MIGRATION = 'majri-non-hpc-2026-12-01';

const salaryLabels = ['SALARYSCHEME','SALARYSCHEMENAME','SALARYSTRUCTURESCHEME','SALARYTYPE'];

export async function applyMajriNonHpcSalaryMigration(pool) {
  const db=await pool.connect();
  try {
    await db.query('BEGIN');
    await db.query('SELECT pg_advisory_xact_lock(hashtext($1))',[MAJRI_NON_HPC_MIGRATION]);
    const done=await db.query(`SELECT 1 FROM hr_audit
      WHERE action='DATA_MIGRATION' AND kind='employeeMasterRegister'
        AND detail->>'migration'=$1 LIMIT 1`,[MAJRI_NON_HPC_MIGRATION]);
    if(done.rowCount){
      await db.query('COMMIT');
      return {applied:false,updated:0};
    }

    const changed=await db.query(`
      WITH targets AS (
        SELECT r.id,r.data
        FROM hr_employee_master_register r
        WHERE r.site_code='WCL-MAJRI'
          AND regexp_replace(COALESCE(r.data->>'employeeId',''),'[^0-9]','','g')=ANY($1::text[])
          AND btrim(COALESCE(r.data->>'salaryScheme',''))=''
          AND btrim(COALESCE(r.data->>'salaryType',''))=''
          AND NOT EXISTS (
            SELECT 1
            FROM jsonb_array_elements(CASE WHEN jsonb_typeof(r.data->'sources')='array' THEN r.data->'sources' ELSE '[]'::jsonb END) source
            CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(source->'fields')='array' THEN source->'fields' ELSE '[]'::jsonb END) field
            WHERE regexp_replace(upper(COALESCE(field->>0,'')),'[^A-Z0-9]','','g')=ANY($2::text[])
              AND btrim(COALESCE(field->>1,''))<>''
          )
          AND NOT EXISTS (
            SELECT 1 FROM hr_records e
            WHERE e.kind='employees' AND e.status IN ('ACTIVE','APPROVED','INACTIVE')
              AND regexp_replace(COALESCE(e.data->>'Employee Code',e.data->>'employeeId',e.code),'[^0-9]','','g')
                  =regexp_replace(COALESCE(r.data->>'employeeId',''),'[^0-9]','','g')
              AND COALESCE(NULLIF(btrim(e.data->>'salaryScheme'),''),
                           NULLIF(btrim(e.data->>'salaryType'),''),
                           NULLIF(btrim(e.data->'officeData'->>'Salary Type'),''),
                           NULLIF(btrim(e.data->'officeData'->>'Salary Structure /Scheme'),'')) IS NOT NULL
          )
        ),
        updated AS (
          UPDATE hr_employee_master_register r
          SET data=jsonb_set(r.data,'{salaryScheme}',to_jsonb('NON'::text),true),
              version=r.version+1
          FROM targets t
          WHERE r.id=t.id
          RETURNING r.id,r.data->>'employeeId' AS employee_id,r.name
        )
        INSERT INTO hr_audit(actor,action,kind,record_id,detail)
        SELECT 'deployment','SET_SALARY_SCHEME','employeeMasterRegister',id,
          jsonb_build_object('field','salaryScheme','previous','','value','NON',
            'site','WCL-MAJRI','migration',$3::text,'employeeId',employee_id,'name',name)
        FROM updated
        RETURNING record_id`,
      [MAJRI_NON_HPC_EMPLOYEE_NUMBERS,salaryLabels,MAJRI_NON_HPC_MIGRATION]);

    await db.query(`INSERT INTO hr_audit(actor,action,kind,detail)
      VALUES('deployment','DATA_MIGRATION','employeeMasterRegister',
        jsonb_build_object('migration',$1::text,'requested',$2::int,'updated',$3::int,
          'field','salaryScheme','value','NON','site','WCL-MAJRI'))`,
      [MAJRI_NON_HPC_MIGRATION,MAJRI_NON_HPC_EMPLOYEE_NUMBERS.length,changed.rowCount]);
    await db.query('COMMIT');
    return {applied:true,updated:changed.rowCount};
  } catch(error) {
    await db.query('ROLLBACK').catch(()=>{});
    throw error;
  } finally {
    db.release();
  }
}

