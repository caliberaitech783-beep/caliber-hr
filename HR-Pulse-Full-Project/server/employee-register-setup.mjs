import {readFile} from 'node:fs/promises';
import {createEmployeeMasterRegister} from './employee-master-register.mjs';

const readinessSql=`SELECT
  to_regprocedure('public.hr_employee_register_visible(text,text,jsonb)') IS NOT NULL AS predicate_ready,
  EXISTS(SELECT 1 FROM pg_index WHERE indexrelid=to_regclass('public.hr_employee_register_visible_number')
    AND indisvalid AND indisready) AS index_ready,
  (SELECT prosrc FROM pg_proc WHERE oid=to_regprocedure('public.hr_employee_register_visible(text,text,jsonb)')) AS source`;

const schemaSql=()=>readFile(new URL('./employee-register-query-schema.sql',import.meta.url),'utf8');
const plain=text=>String(text??'').replace(/\s+/g,' ').trim();
/** The rule of hr_employee_register_visible as the schema file has it now. */
export const predicateBody=sql=>plain(sql.slice(sql.indexOf('$predicate$')+11,sql.lastIndexOf('$predicate$')));

// Concurrent index creation is outside a transaction. A dedicated connection
// keeps its longer DDL timeout separate from the unchanged 5-second API limit.
export async function ensureEmployeeRegisterQuery(pool) {
  const db=await pool.connect();
  const query=(text,values)=>db.query({text,values,query_timeout:65000});
  let settings,locked=false;
  try {
    // A rule that differs from the schema file (a release changed who is listed) is replaced and its index rebuilt:
    // an index keeps the entries of the rule it was built with.
    const sql=await schemaSql(),wanted=predicateBody(sql);
    const ready=async()=>{const {rows:[state]}=await query(readinessSql);return state.predicate_ready&&state.index_ready&&plain(state.source)===wanted;};
    if(await ready())return;
    settings=(await query("SELECT current_setting('statement_timeout') AS statement_timeout,current_setting('lock_timeout') AS lock_timeout")).rows[0];
    await query("SELECT set_config('statement_timeout','60s',false),set_config('lock_timeout','5s',false)");
    await query("SELECT pg_advisory_lock(hashtext('hr-employee-register-query-v1'))");
    locked=true;
    if(await ready())return;
    const indexStart=sql.indexOf('CREATE INDEX CONCURRENTLY');
    if(indexStart<0)throw new Error('Employee register index migration is incomplete');
    await query(sql.slice(0,indexStart));
    // An interrupted concurrent build can leave an invalid index behind.
    await query('DROP INDEX CONCURRENTLY IF EXISTS hr_employee_register_visible_number');
    await query(sql.slice(indexStart));
    if(!await ready())throw new Error('Employee register query index is not ready');
  } finally {
    let broken=false;
    try {
      if(locked)await query("SELECT pg_advisory_unlock(hashtext('hr-employee-register-query-v1'))");
      if(settings)await query("SELECT set_config('statement_timeout',$1,false),set_config('lock_timeout',$2,false)",[settings.statement_timeout,settings.lock_timeout]);
    } catch {broken=true;}
    db.release(broken);
  }
}

// Exercise the real combined page, total and site list before a new release is
// marked ready. Only status and timing leave this function; no employee data.
export async function verifyEmployeeRegisterQuery(pool) {
  const started=performance.now();
  const result=await createEmployeeMasterRegister(pool).employeeMasterRegister({
    actor:'deployment-readiness',permissions:{hrDesktopAccess:['Master Configuration','Employee Master']},
  },new URLSearchParams());
  if(!Number.isInteger(result.total)||result.total<0||!Array.isArray(result.rows)||
    !Array.isArray(result.sites)||result.rows.length>result.pageSize||result.pageSize!==50) {
    throw new Error('Employee Master deployment check returned an invalid page');
  }
  return {status:'ok',durationMs:Math.round(performance.now()-started)};
}
