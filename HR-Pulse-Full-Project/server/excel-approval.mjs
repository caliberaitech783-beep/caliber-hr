import {createHash,randomInt,randomUUID} from 'node:crypto';
import {mainBotConnected,queueTelegram} from './telegram.mjs';
import {EMPLOYEE_DELETE_OWNERS as directors} from './employee-delete-rules.mjs';

const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const fail = (message,status=409) => { throw Object.assign(new Error(message),{status}); };
const unique = values => [...new Set(values.filter(Boolean))].sort();

// Called inside the import transaction after resolving actual targets, including joining form validation.
// A send always discards speculative form writes. Verification commits only with the import itself.
export async function excelApproval(db,profile,input,plan) {
  const actor=String(profile.actor||'').trim().toLowerCase();
  const {kind,updates,added,sites,columns,changes}=plan;
  const planHash=hash([actor,kind,input.file||'',input.siteCode||'',input.rows,input.extra,changes,
    added.map(a=>[a.site_id,a.site_code,a.data])]);
  if (!input.requestOtp && input.apply!==true) return {planHash};
  if (!actor) fail('Sign in again.',403);
  if (!updates && !input.approvalId && !input.requestOtp) return {};
  if (input.planHash!==planHash) fail('Director OTP required. Check the selected lines again before requesting approval.');
  const summary={kind,file:String(input.file||'').slice(0,200),updates,added:added.length,
    sites:unique([...sites,...added.map(a=>a.site_name)]),columns:unique(columns),planHash};
  const audit=(action,id)=>db.query("INSERT INTO hr_audit(actor,action,kind,record_id,detail) VALUES($1,$2,'employeeMasterRegister',$3,$4)",[profile.actor,action,id,summary]);
  if (input.requestOtp) {
    if (input.apply===true || !updates) fail('Preview the employee updates before requesting an OTP.');
    await db.query('ROLLBACK');
    await db.query('BEGIN');
    await db.query('SELECT pg_advisory_xact_lock(hashtext($1))',['excel-otp:'+actor]);
    const recent=await db.query("SELECT id FROM hr_excel_approvals WHERE actor=$1 AND requested_at>clock_timestamp()-interval '1 minute'",[actor]);
    if (recent.rows.length) fail('Wait one minute before requesting another Director OTP.',429);
    const accounts=await mainBotConnected(db,directors.map(d=>d.username));
    const recipients=directors.filter(d=>accounts.has(d.username));
    if (!recipients.length) fail('No Director is connected to the HR bot. No OTP was sent.',503);
    const id=randomUUID(), otp=String(randomInt(100000,1000000));
    const {rows:[batch]}=await db.query(`INSERT INTO hr_excel_approvals(actor,id,plan_hash,otp_hash,requested_at,expires_at)
      VALUES($1,$2,$3,$4,clock_timestamp(),clock_timestamp()+interval '15 minutes')
      ON CONFLICT(actor) DO UPDATE SET id=excluded.id,plan_hash=excluded.plan_hash,otp_hash=excluded.otp_hash,
      requested_at=excluded.requested_at,expires_at=excluded.expires_at,wrong=0 RETURNING expires_at`,
      [actor,id,planHash,hash([id,otp])]);
    const message=[
      'Employee Master • Director OTP', 'Requested by '+actor, 'File: '+summary.file.replace(/[\r\n]/g,' '),
      updates+' employee updates, '+added.length+' additions',
      'Sites: '+summary.sites.join(', '), 'Columns: '+summary.columns.join(', '),
      'OTP '+otp+' • 15 minutes • share only with the requester if approved.'
    ].join('\n');
    for(let i=0;i<message.length;i+=3500)
      await queueTelegram(db,'excel-otp:'+id+':'+i,recipients.map(d=>d.username),message.slice(i,i+3500),'mt');
    await audit('REQUEST_EXCEL_OTP',id);
    await db.query('COMMIT');
    return {approvalId:id,expires:batch.expires_at,sentTo:recipients.map(d=>d.name)};
  }
  if (!input.approvalId || !/^\d{6}$/.test(String(input.otp))) fail('Enter the six-digit Director OTP.',403);
  const {rows:[batch]}=await db.query(`SELECT id,plan_hash,otp_hash,wrong FROM hr_excel_approvals
    WHERE actor=$1 AND id::text=$2 AND otp_hash IS NOT NULL AND wrong<5 AND expires_at>clock_timestamp() FOR UPDATE`,
    [actor,input.approvalId]);
  if (!batch || batch.plan_hash!==planHash) fail('Director OTP expired, replaced, used or unavailable for these changes. Request a new OTP.',403);
  if (batch.otp_hash!==hash([batch.id,String(input.otp)])) {
    // Roll back any speculative joined edits before persisting the failed attempt.
    await db.query('ROLLBACK');
    const {rows:[row]}=await db.query('UPDATE hr_excel_approvals SET wrong=wrong+1 WHERE id=$1 AND wrong<5 AND otp_hash IS NOT NULL RETURNING wrong',[batch.id]);
    fail(row && row.wrong<5 ? 'Incorrect Director OTP. '+(5-row.wrong)+' attempts left.' : 'Director OTP unavailable. Request a new OTP.',403);
  }
  await db.query('UPDATE hr_excel_approvals SET otp_hash=NULL WHERE id=$1',[batch.id]);
  await audit('VERIFY_EXCEL_OTP',batch.id);
  return {};
}
