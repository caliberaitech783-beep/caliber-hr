import {readFile} from 'node:fs/promises';
import {setRequestSiteColumnReady} from './request-site-filter.mjs';

// Site / Office of leave and OD requests (request-site-schema.sql). The column, the trigger that fills it and an
// index on joined employees' numbers are made once, on a dedicated connection with a longer limit, like the
// Employee Master query (employee-register-setup.mjs); the API keeps its 5-second limit.
export const requestKinds=['leaveRequests','outDutyRequests','leaveAllocations'];
const lockName='hr-request-site-ids-v2';
const readinessSql=`SELECT
  EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema=current_schema() AND table_name='hr_records' AND column_name='request_site_ids') AS column_ready,
  EXISTS(SELECT 1 FROM pg_trigger WHERE tgname='hr_request_sites' AND tgrelid=to_regclass('hr_records') AND NOT tgisinternal
    AND pg_get_triggerdef(oid) LIKE '%leaveAllocations%') AS trigger_ready,
  EXISTS(SELECT 1 FROM pg_index WHERE indexrelid=to_regclass('hr_records_employee_number') AND indisvalid AND indisready) AS index_ready`;

/** Returns {status:'ok'} once requests can be filtered by the column; any failure leaves the full filter in use. */
export async function ensureRequestSiteColumn(pool,{log=console}={}) {
  const db=await pool.connect();
  const query=(text,values)=>db.query({text,values,query_timeout:65000});
  let settings,locked=false;
  try {
    settings=(await query("SELECT current_setting('statement_timeout') AS statement_timeout,current_setting('lock_timeout') AS lock_timeout")).rows[0];
    await query("SELECT set_config('statement_timeout','60s',false),set_config('lock_timeout','5s',false)");
    await query('SELECT pg_advisory_lock(hashtext($1))',[lockName]);
    locked=true;
    // The functions follow the code of this release, so they are replaced on every start (no table lock).
    await query(await readFile(new URL('./request-site-schema.sql',import.meta.url),'utf8'));
    let {rows:[state]}=await query(readinessSql);
    // Adding a column with no default only changes the table's description; lock_timeout stops it waiting on a busy table.
    if(!state.column_ready)await query('ALTER TABLE hr_records ADD COLUMN IF NOT EXISTS request_site_ids uuid[]');
    if(!state.trigger_ready){
      await query('DROP TRIGGER IF EXISTS hr_request_sites ON hr_records');
      await query(`CREATE TRIGGER hr_request_sites BEFORE INSERT OR UPDATE ON hr_records FOR EACH ROW
        WHEN (NEW.kind IN ('leaveRequests','outDutyRequests','leaveAllocations')) EXECUTE FUNCTION hr_tag_request_sites()`);
    }
    if(!state.index_ready){
      // Finding a request's employee by number. Built without blocking saves; an interrupted build is dropped first.
      // Without it the column still works, only each save and the catch-up are slower.
      try {
        await query('DROP INDEX CONCURRENTLY IF EXISTS hr_records_employee_number');
        await query("CREATE INDEX CONCURRENTLY hr_records_employee_number ON hr_records(hr_employee_number(code)) WHERE kind='employees'");
      } catch(error) {log.error('Request site: employee number index could not be built:',error instanceof Error?error.message:error);}
    }
    ({rows:[state]}=await query(readinessSql));
    // Without the trigger, a changed request could keep an old site, so the column is used only with both in place.
    const ready=Boolean(state.column_ready&&state.trigger_ready);
    setRequestSiteColumnReady(ready);
    return {status:ready?'ok':'not ready',employeeNumberIndex:Boolean(state.index_ready)};
  } finally {
    let broken=false;
    try {
      if(locked)await query('SELECT pg_advisory_unlock(hashtext($1))',[lockName]);
      if(settings)await query("SELECT set_config('statement_timeout',$1,false),set_config('lock_timeout',$2,false)",[settings.statement_timeout,settings.lock_timeout]);
    } catch {broken=true;}
    db.release(broken);
  }
}

/** Fills request_site_ids of requests that have none yet, a small batch per statement so each stays well inside the
 * API's 5-second limit. Returns how many rows were filled. Rows whose site cannot be worked out stay NULL (full filter). */
export async function backfillRequestSites(pool,{batch=25,maxBatches=4000}={}) {
  let filled=0;
  for(let round=0;round<maxBatches;round++){
    const {rowCount}=await pool.query(`WITH pending AS (
       SELECT id FROM hr_records WHERE kind=ANY($1) AND request_site_ids IS NULL ORDER BY id LIMIT $2 FOR UPDATE SKIP LOCKED)
     UPDATE hr_records r SET request_site_ids=hr_request_site_ids(r.data) FROM pending WHERE r.id=pending.id`,[requestKinds,batch]);
    filled+=rowCount;
    if(rowCount<batch)break;
  }
  return filled;
}
