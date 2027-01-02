/* Audit Trail (owner, 15 Dec 2026: "It need the important option for Audit Trail, where it should capture each and
 * every details where user is doing for deletion part, edition part and cancallation part with all details with user
 * name, system details date and time"; shown docs/Audit-Trail-Preview.html, "Yes, build it" with the suggested answers):
 *   1. Only the Directors and a login of every site at Admin level see it (auditViewer), and the logins named in
 *      AUDIT_NAMED_VIEWERS (16 Dec 2026: "Yes, add ANOOP").
 *   2. It records deletes, edits, cancellations and approvals (and the creates and imports HR Pulse already wrote);
 *      sign-ins, downloads and page views are not recorded.
 *   3. Telegram alerts go to the Directors on CMLLHRBOT, never to the person who did the action (auditAlerts).
 *   4. Lines are kept for ever: never changed, never removed (audit-trail-schema.sql), sealed one after another.
 * Each line carries the login and the system it came from (audit-context.mjs). The database's safety net
 * (hr_audit_changes) records every edit and delete of the main tables with old and new values, so the panel shows
 * them field by field, and an edit no screen wrote a line for still gets one (promoteChanges). */
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {isAllSiteAdmin} from './scope.mjs';
import {SITE_STAFF_DIRECTORS} from './site-staff-routing.mjs';
import {queueTelegram} from './telegram.mjs';
import {modules} from './modules.mjs';

export const AUDIT_DIRECTORS=Object.freeze(SITE_STAFF_DIRECTORS.map(d=>d.username));
const lower=v=>String(v??'').trim().toLowerCase();
/* Logins that see it besides the Directors and the all-site admins, each on the user's word (16 Dec 2026: "Yes, add
   ANOOP"). They see what an all-site admin sees; a number in full stays the Directors' alone (auditDirector). */
export const AUDIT_NAMED_VIEWERS=Object.freeze(['anoop']);
export const auditViewer=profile=>AUDIT_DIRECTORS.includes(lower(profile?.actor))||AUDIT_NAMED_VIEWERS.includes(lower(profile?.actor))||isAllSiteAdmin(profile);
const auditDirector=profile=>AUDIT_DIRECTORS.includes(lower(profile?.actor));
const fail=(message,status=400)=>{throw Object.assign(new Error(message),{status});};
const need=profile=>{if(!auditViewer(profile))fail('The Audit Trail is for the Directors and a login of every site at Admin level.',403);};

/* ---- Setting it up (index.mjs, on a connection without the 5-second limit) ---------------------------------- */
const INDEXES=[
  ['hr_audit_created','hr_audit (created_at)'],
  ['hr_audit_actor_created','hr_audit (actor, created_at)'],
  ['hr_audit_record','hr_audit (record_id) WHERE record_id IS NOT NULL'],
  ['hr_audit_rid',"hr_audit ((client->>'rid')) WHERE client IS NOT NULL"],
  ['hr_audit_unsealed','hr_audit (id) WHERE seal IS NULL'],
  ['hr_audit_seal_no','hr_audit (seal_no) WHERE seal_no IS NOT NULL'],
  ['hr_audit_changes_created','hr_audit_changes (created_at)'],
  ['hr_audit_changes_rid',"hr_audit_changes ((client->>'rid')) WHERE client IS NOT NULL"],
  ['hr_audit_changes_row','hr_audit_changes (row_key)'],
  // Driver Master Details › Updated in software (driver-master.mjs UPDATED_SQL) reads every Edit of an Employee Master line.
  ['hr_audit_register_updates',"hr_audit (record_id) WHERE kind='employeeMasterRegister' AND action='UPDATE' AND record_id IS NOT NULL"],
];
export async function setupAuditTrail(connect){
  const client=await connect();
  try{
    await client.query(await readFile(new URL('./audit-trail-schema.sql',import.meta.url),'utf8'));
    return {status:'ok'};
  }finally{if(client.release)client.release();else await client.end().catch(()=>{});}
}
/* The indexes of the page, built after start without stopping writes; one left half built by a restart is built again. */
export async function buildAuditIndexes(connect){
  const client=await connect();
  try{
    for(const [name,on] of INDEXES){
      const found=(await client.query('SELECT i.indisvalid AS valid FROM pg_class c JOIN pg_index i ON i.indexrelid=c.oid WHERE c.relname=$1',[name])).rows[0];
      if(found?.valid)continue;
      if(found)await client.query(`DROP INDEX CONCURRENTLY IF EXISTS ${name}`);
      await client.query(`CREATE INDEX CONCURRENTLY IF NOT EXISTS ${name} ON ${on}`);
    }
    return {status:'ok'};
  }finally{if(client.release)client.release();else await client.end().catch(()=>{});}
}

/* ---- Names on the screen ------------------------------------------------------------------------------------- */
const KIND_NAMES={employeeMasterRegister:'Employee Master',employees:'Employees (joining form)',loans:'Loan and Advances',loanFlows:'Approval Master › Loan',
  attendance:'Attendance',biometricExceptions:'Biometric Exception Master',compOffs:'C-Off',compliance:'Compliance & Statutory',
  complianceRegistrations:'Compliance registrations',complianceTasks:'Compliance Master',employeeDocuments:'Employee documents',
  employeeTransfers:'Employee Transfer',holidayDocuments:'Holiday documents',joiningHierarchies:'Approval Master › Hierarchy',
  leaveAllocations:'Leave Allocation',leaveRequests:'Leave Request',messMaster:'Mess Master',outDutyRequests:'OD Request',
  paidTrainings:'Paid Training Master',payroll:'Payroll',recruitment:'Recruitment',salaryHeads:'Salary Head Master',
  salaryIncrements:'Salary Increment',gratuity:'Gratuity',probation:'Probation Evaluation',separations:'Employee Separation',letters:'Official Correspondence',sites:'Site Master',talentPool:'Talent Pool',tasks:'Task Management',telegram:'Telegram',
  transferFlows:'Approval Master › Employee Transfer',trialForms:'Vehicle Trial Form',assetRegister:'Asset Register',
  gatePasses:'Gate Pass',auditTrail:'Audit Trail',
  hr_records:'HR records',hr_employee_master_register:'Employee Master',hr_salary_structure:'Salary structure',hr_payroll_period:'Payroll',
  hr_approvals:'Approvals',hr_asset_register:'Asset Register',hr_attendance_policy:'Attendance Policy',hr_attendance_devices:'Biometric machines',
  hr_biometric_exceptions:'Biometric Exception Master',hr_paid_trainings:'Paid Training Master',hr_loans:'Loan and Advances',hr_gratuity_claims:'Gratuity',hr_gratuity_nominations:'Gratuity',hr_probation_evaluations:'Probation Evaluation',hr_letters:'Official Correspondence',
  hr_loan_recoveries:'Loan recoveries',hr_salary_increments:'Salary Increment',hr_dat_machines:'Machine Master',hr_dat_imports:'.DAT imports',
  hr_dat_corrections:'Rectification',hr_dat_id_links:'Unknown IDs › links',hr_dat_id_maps:'Machine ID map',hr_dat_deputations:'Working at another site',
  hr_dat_otp_routes:'Approval Master › Rectification OTP',hr_dat_locks:'Final Report locks',hr_comp_offs:'C-Off',
  hr_talent_people:'Talent Pool',hr_talent_openings:'Talent Pool openings',hr_talent_marks:'Talent Pool marks',hr_talent_rules:'Talent Pool fit rules',
  hr_compliance_tasks:'Compliance Master',hr_compliance_registrations:'Compliance registrations',hr_compliance_filings:'Compliance filings',
  hr_recruitment_openings:'Recruitment openings',hr_recruitment_candidates:'Recruitment candidates',hr_mess_master:'Mess Master',
  hr_salary_heads:'Salary Head Master',hr_salary_head_entries:'Salary Head Master values',hr_tasks:'Task Management',hr_telegram_hierarchies:'Telegram Hierarchy'};
export function moduleName(kind){
  const k=String(kind||'');
  return KIND_NAMES[k]||modules[k]?.title||k.replace(/^hr_/,'').replace(/_/g,' ').replace(/([a-z])([A-Z])/g,'$1 $2').replace(/^./,c=>c.toUpperCase())||'—';
}
/* A field of a database change, in words: data.officeData.Bank Name → Bank Name. */
const fieldName=path=>String(path).split('.').filter(p=>!['data','officeData','fields'].includes(p)).join(' › ')||String(path);

/* Aadhaar, account, PAN and UAN numbers show their last 4 figures; a Director may ask for them in full. */
export function sensitiveKey(key){
  const s=(String(key).split('.').filter(Boolean).pop()||'').toLowerCase().replace(/[^a-z]/g,''); // 'Aadhaar No.' ends in a dot
  return /aadha?ar|accountno|accountnumber|bankaccount|^acno$|^pan(no|number|card)?$|^uan(no|number)?$/.test(s);
}
const maskText=v=>{const t=String(v??'');const digits=t.replace(/\s/g,'');return digits.length<=4?t:'XXXX'+digits.slice(-4);};
export function mask(value,key=''){
  if(value==null)return value;
  if(Array.isArray(value))return sensitiveKey(key)?value.map(v=>typeof v==='object'?mask(v,key):maskText(v)):value.map(v=>mask(v,''));
  if(typeof value==='object')return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,mask(v,k)]));
  return sensitiveKey(key)&&String(value).replace(/\s/g,'').length>4&&!/^\(large value/.test(String(value))?maskText(value):value;
}

/* ---- Flags of a line ------------------------------------------------------------------------------------------ */
const IST='Asia/Kolkata';
const istParts=at=>Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:IST,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).formatToParts(new Date(at)).map(p=>[p.type,p.value]));
export const istText=at=>{const p=istParts(at);return `${p.day}-${p.month}-${p.year}, ${p.hour}:${p.minute}:${p.second}`;};
export const istDay=at=>{const p=istParts(at);return `${p.year}-${p.month}-${p.day}`;};
export const afterHours=at=>{const h=Number(istParts(at).hour);return h<8||h>=20;};
const CHANGE_CLASSES=['Delete','Edit','Cancel'];
const APPROVED_GONE_ACTIONS=['CANCEL_APPROVED','UNLOCK_ATTENDANCE','UNLOCK_DAT_ATTENDANCE','PURGE_LEAVE','PURGE_OD','PURGE_SITE_ALLOCATIONS','PERMANENT_DELETE','REMOVE_ALL','EMPLOYEE_DELETED'];
export const BANK_FIELD=/bank|ifsc|accountno|accountnumber|account no|a\/c/i;
const cancelled=change=>['CANCELLED','WITHDRAWN'].includes(String(change.changes?.status?.[1]??change.changes?.approval_status?.[1]??change.changes?.['data.status']?.[1]??''));
const statusBefore=change=>String(change.before?.status??change.before?.approval_status??change.changes?.status?.[0]??change.changes?.approval_status?.[0]??'');
export const approvedGone=change=>change.tbl==='hr_dat_locks'&&change.op==='DELETE'
  ||statusBefore(change)==='APPROVED'&&(change.op==='DELETE'||cancelled(change)||['REJECTED'].includes(String(change.changes?.status?.[1]??'')));
export const removedOrCancelled=change=>change.op==='DELETE'||cancelled(change);
export const bankChange=change=>change.op==='UPDATE'&&Object.keys(change.changes||{}).some(k=>BANK_FIELD.test(k.split('.').filter(Boolean).pop()||''));
export const MASS_FROM=11;
export function lineFlags(line,changes=[],requestLines=1){
  const flags=[];
  if(CHANGE_CLASSES.includes(line.cls)&&afterHours(line.at))flags.push('After hours');
  if(Math.max(changes.filter(removedOrCancelled).length,line.cls==='Delete'||line.cls==='Cancel'?requestLines:0)>=MASS_FROM)flags.push('Mass action');
  if(APPROVED_GONE_ACTIONS.includes(line.action)||changes.some(approvedGone))flags.push('Approved data');
  if(changes.some(bankChange))flags.push('Bank details');
  return flags;
}
// The same tests in SQL, for "Flagged only" and the counts. a = hr_audit.
const FLAGGED_SQL=`(
  (hr_audit_class(a.action) IN ('Delete','Edit','Cancel') AND (extract(hour FROM a.created_at AT TIME ZONE '${IST}')<8 OR extract(hour FROM a.created_at AT TIME ZONE '${IST}')>=20))
  OR a.action IN (${APPROVED_GONE_ACTIONS.map(a=>`'${a}'`).join(',')})
  OR (a.client->>'rid' IS NOT NULL AND EXISTS (SELECT 1 FROM hr_audit_changes x WHERE x.client->>'rid'=a.client->>'rid'
       AND ((x.tbl='hr_dat_locks' AND x.op='DELETE') OR (x.op='UPDATE' AND EXISTS (SELECT 1 FROM jsonb_object_keys(x.changes) f WHERE f ~* 'bank|ifsc|account ?no|accountnumber'))
         OR (coalesce(x.before->>'status',x.changes->'status'->>0)='APPROVED' AND (x.op='DELETE' OR x.changes->'status'->>1 IN ('CANCELLED','WITHDRAWN','REJECTED'))))))
  OR (a.client->>'rid' IS NOT NULL AND hr_audit_class(a.action) IN ('Delete','Cancel') AND (SELECT count(*) FROM hr_audit x WHERE x.client->>'rid'=a.client->>'rid' AND hr_audit_class(x.action) IN ('Delete','Cancel'))>=${MASS_FROM})
  OR (a.client->>'rid' IS NOT NULL AND (SELECT count(*) FROM hr_audit_changes x WHERE x.client->>'rid'=a.client->>'rid' AND (x.op='DELETE' OR x.changes->'status'->>1 IN ('CANCELLED','WITHDRAWN')))>=${MASS_FROM})
)`;

/* ---- Reading --------------------------------------------------------------------------------------------------- */
const DAY=/^\d{4}-\d{2}-\d{2}$/;
const todayIst=()=>istDay(new Date());
function range(params){
  const today=todayIst();
  let from=String(params.get('from')||''),to=String(params.get('to')||'');
  if(!DAY.test(to))to=today;
  if(!DAY.test(from)){const d=new Date(to+'T00:00:00Z');d.setUTCDate(d.getUTCDate()-6);from=d.toISOString().slice(0,10);}
  if(from>to)[from,to]=[to,from];
  return {from,to};
}
const CLASSES=['Delete','Edit','Cancel','Approve','Other'];
function filters(params,{withClass=true}={}){
  const {from,to}=range(params),values=[from,to],where=[`a.created_at>=($1::date)::timestamp AT TIME ZONE '${IST}'`,`a.created_at<(($2::date)+1)::timestamp AT TIME ZONE '${IST}'`];
  const add=(sql,value)=>{values.push(value);where.push(sql.replaceAll('$?','$'+values.length));};
  const user=lower(params.get('user'));if(user)add('lower(a.actor)=$?',user);
  const kind=String(params.get('module')||'').trim();if(kind)add('a.kind=$?',kind.slice(0,80));
  const cls=String(params.get('cls')||'');if(withClass&&CLASSES.includes(cls))add('hr_audit_class(a.action)=$?',cls);
  const q=String(params.get('q')||'').trim().slice(0,100);
  // Smart Search: every word typed, in any order (a dash or a dot stays: record numbers and IP addresses hold them).
  for(const word of q.split(/\s+/).filter(Boolean).slice(0,8))add(`(a.actor ILIKE $? OR a.action ILIKE $? OR a.kind ILIKE $? OR a.detail::text ILIKE $? OR coalesce(a.client::text,'') ILIKE $? OR a.record_id::text ILIKE $?)`,'%'+word.replace(/[\\%_]/g,c=>'\\'+c)+'%');
  if(params.get('flag')==='1')where.push(FLAGGED_SQL);
  return {where:where.join(' AND '),values,from,to};
}
const LINE_COLUMNS=`a.id::text AS id,a.created_at AS at,a.actor,a.action,a.kind,a.record_id::text AS "recordId",a.detail,a.client,hr_audit_class(a.action) AS cls,a.seal_no AS "sealNo"`;
const smallDetail=detail=>{const text=JSON.stringify(detail??{});if(text.length<=3000)return detail;return Object.fromEntries(Object.entries(detail||{}).map(([k,v])=>[k,typeof v==='object'&&v!==null?(Array.isArray(v)?`(${v.length} items)`:'(details in the panel)'):String(v).slice(0,300)]));};

/* The safety-net lines of a request, matched to an audit line: its own record when it names one, else all. */
function changesFor(line,changes){
  if(!changes?.length)return [];
  if(line.recordId){const own=changes.filter(c=>c.rowKey===line.recordId);if(own.length)return own;}
  return changes;
}
const changeOut=(c,full)=>({id:c.id,table:c.tbl,module:moduleName(c.kind||c.tbl),rowKey:c.rowKey,op:c.op,
  changes:Object.entries(full?c.changes||{}:mask(c.changes||{})).map(([field,pair])=>({field:fieldName(field),path:field,before:Array.isArray(pair)?pair[0]:null,after:Array.isArray(pair)?pair[1]:null})),
  before:c.before?(full?c.before:mask(c.before)):null,at:c.at});

export function createAuditTrail(pool,{now=()=>new Date(),send=queueTelegram}={}){
  async function readChanges(rids,limit=4000){
    if(!rids.length)return new Map();
    const rows=(await pool.query(`SELECT id::text,tbl,row_key AS "rowKey",op,kind,changes,before,created_at AS at,client->>'rid' AS rid
      FROM hr_audit_changes WHERE client->>'rid'=ANY($1::text[]) ORDER BY id LIMIT $2`,[rids,limit])).rows;
    const map=new Map();for(const r of rows){if(!map.has(r.rid))map.set(r.rid,[]);map.get(r.rid).push(r);}
    return map;
  }
  async function requestCounts(rids){
    if(!rids.length)return new Map();
    const rows=(await pool.query(`SELECT client->>'rid' AS rid,count(*)::int AS n,count(*) FILTER (WHERE hr_audit_class(action) IN ('Delete','Cancel'))::int AS removed
      FROM hr_audit WHERE client->>'rid'=ANY($1::text[]) GROUP BY 1`,[rids])).rows;
    return new Map(rows.map(r=>[r.rid,r]));
  }
  function shape(row,changes,counts,{full=false,list=true}={}){
    const rid=row.client?.rid,mine=changesFor(row,changes.get(rid)||[]),count=counts.get(rid);
    const line={id:row.id,at:row.at instanceof Date?row.at.toISOString():row.at,when:istText(row.at),actor:row.actor,action:row.action,cls:row.cls,
      kind:row.kind,module:moduleName(row.kind),recordId:row.recordId,detail:full?row.detail:mask(list?smallDetail(row.detail):row.detail),
      client:row.client?{...row.client,ua:list?undefined:row.client.ua}:null,sealed:row.sealNo!=null,sealNo:row.sealNo==null?null:Number(row.sealNo)};
    line.flags=lineFlags(line,mine,count?.removed||1);
    line.changeCount=mine.length;
    line.changes=(list?mine.slice(0,3):mine.slice(0,500)).map(c=>changeOut(c,full));
    return line;
  }
  async function list(params){
    const f=filters(params),exporting=params.get('export')==='1';
    const limit=exporting?20000:100,offset=exporting?0:Math.max(0,Math.min(1_000_000,Number(params.get('offset'))||0));
    const rows=(await pool.query(`SELECT ${LINE_COLUMNS} FROM hr_audit a WHERE ${f.where} ORDER BY a.id DESC LIMIT ${limit} OFFSET ${offset}`,f.values)).rows;
    const rids=[...new Set(rows.map(r=>r.client?.rid).filter(Boolean))];
    const [changes,counts]=await Promise.all([readChanges(rids,exporting?20000:4000),requestCounts(rids)]);
    const lines=rows.map(r=>shape(r,changes,counts));
    if(exporting)return {lines,from:f.from,to:f.to};
    const all=filters(params,{withClass:false});
    const tabRows=(await pool.query(`SELECT hr_audit_class(a.action) AS cls,count(*)::int AS n FROM hr_audit a WHERE ${all.where} GROUP BY 1`,all.values)).rows;
    const tabs=Object.fromEntries(CLASSES.map(c=>[c,0]));for(const r of tabRows)tabs[r.cls]=r.n;
    const total=CLASSES.includes(String(params.get('cls')))?tabs[params.get('cls')]:Object.values(tabs).reduce((a,b)=>a+b,0);
    const today=todayIst();
    const todayRows=(await pool.query(`SELECT hr_audit_class(a.action) AS cls,count(*)::int AS n,count(*) FILTER (WHERE ${FLAGGED_SQL})::int AS flagged FROM hr_audit a
      WHERE a.created_at>=($1::date)::timestamp AT TIME ZONE '${IST}' GROUP BY 1`,[today])).rows;
    const todayCounts={all:0,Delete:0,Edit:0,Cancel:0,Approve:0,Other:0,flagged:0};
    for(const r of todayRows){todayCounts[r.cls]=r.n;todayCounts.all+=r.n;todayCounts.flagged+=r.flagged;}
    const people=(await pool.query(`SELECT a.actor,max(a.client->>'name') AS name,count(*)::int AS n FROM hr_audit a WHERE a.created_at>=($1::date)::timestamp AT TIME ZONE '${IST}' AND a.created_at<(($2::date)+1)::timestamp AT TIME ZONE '${IST}' GROUP BY 1 ORDER BY 3 DESC LIMIT 300`,[f.from,f.to])).rows;
    const kinds=(await pool.query(`SELECT a.kind,count(*)::int AS n FROM hr_audit a WHERE a.created_at>=($1::date)::timestamp AT TIME ZONE '${IST}' AND a.created_at<(($2::date)+1)::timestamp AT TIME ZONE '${IST}' GROUP BY 1 ORDER BY 2 DESC LIMIT 300`,[f.from,f.to])).rows;
    return {lines,total,offset,pageSize:limit,tabs,today:todayCounts,from:f.from,to:f.to,
      users:people.map(p=>({actor:p.actor,name:p.name||'',count:p.n})),modules:kinds.map(k=>({kind:k.kind,name:moduleName(k.kind),count:k.n}))};
  }
  async function line(profile,params){
    const id=String(params.get('id')||'');if(!/^\d{1,18}$/.test(id))fail('Choose a line.');
    const full=params.get('full')==='1'&&auditDirector(profile);
    const row=(await pool.query(`SELECT ${LINE_COLUMNS} FROM hr_audit a WHERE a.id=$1`,[id])).rows[0];
    if(!row)fail('This line was not found.',404);
    const rid=row.client?.rid?[row.client.rid]:[];
    const [changes,counts]=await Promise.all([readChanges(rid,5000),requestCounts(rid)]);
    const shaped=shape(row,changes,counts,{full,list:false});
    if(rid.length){
      const others=(await pool.query(`SELECT a.id::text AS id,a.action,a.kind,a.record_id::text AS "recordId",a.created_at AS at FROM hr_audit a WHERE a.client->>'rid'=$1 AND a.id<>$2 ORDER BY a.id LIMIT 200`,[rid[0],id])).rows;
      shaped.sameRequest=others.map(o=>({id:o.id,action:o.action,module:moduleName(o.kind),recordId:o.recordId,when:istText(o.at)}));
    }else shaped.sameRequest=[];
    if(row.client?.ip&&row.client?.browser&&row.actor){
      const seen=(await pool.query(`SELECT 1 FROM hr_audit a WHERE a.actor=$1 AND a.created_at<$2 AND a.created_at>$2::timestamptz-interval '90 days' AND a.client->>'ip'=$3 AND a.client->>'browser'=$4 LIMIT 1`,[row.actor,row.at,row.client.ip,row.client.browser])).rows.length>0;
      if(!seen&&CHANGE_CLASSES.includes(row.cls))shaped.flags.push('New device');
    }
    shaped.full=full;shaped.canShowFull=auditDirector(profile);
    return shaped;
  }
  async function users(params){
    const f=filters(params,{withClass:false});
    const rows=(await pool.query(`SELECT a.actor,max(a.client->>'name') AS name,max(a.client->>'role') AS role,max(a.client->>'sites') AS sites,
        count(*)::int AS actions,count(*) FILTER (WHERE hr_audit_class(a.action)='Delete')::int AS deleted,count(*) FILTER (WHERE hr_audit_class(a.action)='Edit')::int AS edited,
        count(*) FILTER (WHERE hr_audit_class(a.action)='Cancel')::int AS cancelled,count(*) FILTER (WHERE hr_audit_class(a.action)='Approve')::int AS approved,
        max(a.created_at) AS last,
        (SELECT jsonb_agg(d) FROM (SELECT DISTINCT concat_ws(' · ',nullif(b.client->>'ip',''),nullif(b.client->>'browser',''),nullif(b.client->>'os','')) AS d FROM hr_audit b
           WHERE b.actor=a.actor AND b.client IS NOT NULL AND b.created_at>=($1::date)::timestamp AT TIME ZONE '${IST}' AND b.created_at<(($2::date)+1)::timestamp AT TIME ZONE '${IST}' LIMIT 6) x) AS devices
      FROM hr_audit a WHERE ${f.where} GROUP BY a.actor ORDER BY 5 DESC LIMIT 200`,f.values)).rows;
    return {from:f.from,to:f.to,users:rows.map(r=>({actor:r.actor,name:r.name||'',role:r.role||'',sites:r.sites||'',actions:r.actions,deleted:r.deleted,edited:r.edited,cancelled:r.cancelled,approved:r.approved,last:istText(r.last),devices:(r.devices||[]).filter(Boolean)}))};
  }
  /* Everything done to one employee or record: the records of that number or code, then their lines (all time),
     then lines naming it in their details (the last 180 days). */
  async function record(params){
    const q=String(params.get('q')||'').trim().slice(0,80);
    if(q.length<3)return {q,lines:[]};
    const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(q);
    const digits=q.replace(/^(CMPL|CMLL)/i,'').replace(/^0+/,'');
    const ids=new Set(uuid?[q.toLowerCase()]:[]);
    if(!uuid){
      const like=q.replace(/[\\%_]/g,c=>'\\'+c);
      const found=await pool.query(`SELECT id::text FROM hr_records WHERE code ILIKE $1 OR data->>'employeeId' ILIKE $1 OR data->>'employeeCode' ILIKE $1
          OR (data->'officeData'->>'Employee Code') ILIKE $1 OR (data->'officeData'->>'Employee ID') ILIKE $1 LIMIT 200`,[like]).catch(()=>({rows:[]}));
      for(const r of found.rows)ids.add(r.id);
      if(/^\d+$/.test(digits)&&digits){
        const reg=await pool.query(`SELECT id::text FROM hr_employee_master_register WHERE regexp_replace(regexp_replace(upper(coalesce(data->>'employeeId','')),'^(CMPL|CMLL)',''),'^0+','')=$1 LIMIT 50`,[digits]).catch(()=>({rows:[]}));
        for(const r of reg.rows)ids.add(r.id);
      }
    }
    const list=[...ids];
    const byRecord=list.length?(await pool.query(`SELECT ${LINE_COLUMNS} FROM hr_audit a WHERE a.record_id::text=ANY($1::text[]) ORDER BY a.id LIMIT 500`,[list])).rows:[];
    const byChange=list.length?(await pool.query(`SELECT DISTINCT client->>'rid' AS rid FROM hr_audit_changes WHERE row_key=ANY($1::text[]) AND client IS NOT NULL LIMIT 500`,[list])).rows.map(r=>r.rid):[];
    const byRequest=byChange.length?(await pool.query(`SELECT ${LINE_COLUMNS} FROM hr_audit a WHERE a.client->>'rid'=ANY($1::text[]) ORDER BY a.id LIMIT 500`,[byChange])).rows:[];
    const like='%'+q.replace(/[\\%_]/g,c=>'\\'+c)+'%';
    const byText=await pool.query(`SELECT ${LINE_COLUMNS} FROM hr_audit a WHERE a.created_at>now()-interval '180 days' AND a.detail::text ILIKE $1 ORDER BY a.id DESC LIMIT 300`,[like]).then(r=>r.rows).catch(()=>[]);
    const seen=new Map();for(const r of [...byRecord,...byRequest,...byText])seen.set(r.id,r);
    const rows=[...seen.values()].sort((a,b)=>Number(a.id)-Number(b.id));
    const rids=[...new Set(rows.map(r=>r.client?.rid).filter(Boolean))];
    const [changes,counts]=await Promise.all([readChanges(rids),requestCounts(rids)]);
    return {q,records:list.length,lines:rows.map(r=>shape(r,changes,counts))};
  }
  async function settings(){
    const row=(await pool.query('SELECT rules,state,updated_by AS "updatedBy",updated_at AS "updatedAt" FROM hr_audit_settings WHERE id=1')).rows[0]||{rules:{}};
    const seals=(await pool.query(`SELECT count(*) FILTER (WHERE seal IS NULL)::int AS unsealed,max(seal_no)::bigint AS sealed FROM hr_audit`)).rows[0];
    return {rules:{...DEFAULT_RULES,...pickRules(row.rules)},updatedBy:row.updatedBy||'',updatedAt:row.updatedAt?istText(row.updatedAt):'',
      sealed:Number(seals?.sealed||0),unsealed:seals?.unsealed||0,lastCheck:row.state?.lastCheck||null,directors:AUDIT_DIRECTORS};
  }
  async function read(profile,params){
    need(profile);
    const view=String(params.get('view')||'list');
    if(view==='list')return list(params);
    if(view==='line')return line(profile,params);
    if(view==='users')return users(params);
    if(view==='record')return record(params);
    if(view==='settings')return settings();
    fail('Unknown view.');
  }
  async function act(profile,body){
    need(profile);
    if(body?.action==='settings'){
      const rules={...DEFAULT_RULES,...pickRules(body.rules)};
      const before=(await pool.query('SELECT rules FROM hr_audit_settings WHERE id=1')).rows[0]?.rules||{};
      await pool.query('UPDATE hr_audit_settings SET rules=$1,updated_by=$2,updated_at=now() WHERE id=1',[rules,profile.actor]);
      await pool.query("INSERT INTO hr_audit(actor,action,kind,record_id,detail) VALUES($1,'SET_AUDIT_ALERTS','auditTrail',NULL,$2)",[profile.actor,{before:{...DEFAULT_RULES,...pickRules(before)},after:rules}]);
      return settings();
    }
    if(body?.action==='check-seals'){
      const result=await checkSeals(pool);
      await pool.query(`UPDATE hr_audit_settings SET state=state||jsonb_build_object('lastCheck',$1::jsonb) WHERE id=1`,[JSON.stringify({...result,by:profile.actor,at:istText(now())})]);
      return result;
    }
    fail('Unknown action.');
  }
  async function job(){
    const out={};
    for(const [name,run] of [['sealed',()=>sealAudit(pool)],['promoted',()=>promoteChanges(pool)],['alerts',()=>auditAlerts(pool,{now:now(),send})]]){
      try{out[name]=await run();}catch(error){out[name]='failed';console.error(`Audit Trail ${name} failed:`,error instanceof Error?error.message:error);}
    }
    return out;
  }
  return {read,act,job};
}

/* ---- Seals ------------------------------------------------------------------------------------------------------ */
// A line as it is sealed: every column that says what happened, in a fixed form.
const CANON=`concat_ws('|',id,actor,action,kind,coalesce(record_id::text,''),(extract(epoch FROM created_at)*1000000)::bigint,detail::text,coalesce(client::text,''))`;
export const sealOf=(previous,body)=>createHash('sha256').update(String(previous||'')+'\n'+body).digest('hex');
/* Seals the lines not sealed yet, oldest first, each with the seal of the line before it. One sealer at a time. */
export async function sealAudit(pool,{batch=1000,rounds=30}={}){
  let total=0;
  for(let round=0;round<rounds;round++){
    const c=await pool.connect();
    try{
      await c.query('BEGIN');
      if(!(await c.query("SELECT pg_try_advisory_xact_lock(hashtext('hr_audit_seal')) AS ok")).rows[0]?.ok){await c.query('ROLLBACK');return total;}
      const last=(await c.query('SELECT seal,seal_no FROM hr_audit WHERE seal_no IS NOT NULL ORDER BY seal_no DESC LIMIT 1')).rows[0];
      const rows=(await c.query(`SELECT id::text AS id,${CANON} AS body FROM hr_audit WHERE seal IS NULL AND created_at<now()-interval '10 seconds' ORDER BY id LIMIT $1`,[batch])).rows;
      if(!rows.length){await c.query('COMMIT');return total;}
      let previous=last?.seal||'',no=Number(last?.seal_no||0);const ids=[],seals=[],nos=[];
      for(const row of rows){previous=sealOf(previous,row.body);no+=1;ids.push(row.id);seals.push(previous);nos.push(no);}
      await c.query('UPDATE hr_audit a SET seal=x.seal,seal_no=x.no FROM unnest($1::bigint[],$2::text[],$3::bigint[]) AS x(id,seal,no) WHERE a.id=x.id',[ids,seals,nos]);
      await c.query('COMMIT');total+=rows.length;
      if(rows.length<batch)return total;
    }catch(error){await c.query('ROLLBACK').catch(()=>{});throw error;}
    finally{c.release();}
  }
  return total;
}
/* Walks the seals from the first: a line changed, or a sealed line missing, is a break. */
export async function checkSeals(pool,{batch=5000,seconds=25}={}){
  const started=Date.now();let after=0,previous='',checked=0;
  for(;;){
    const rows=(await pool.query(`SELECT id::text AS id,seal,seal_no::text AS no,${CANON} AS body FROM hr_audit WHERE seal_no>$1 ORDER BY seal_no LIMIT $2`,[after,batch])).rows;
    for(const row of rows){
      const no=Number(row.no);
      if(no!==after+1)return {ok:false,checked,brokenAt:no,reason:`Sealed line no. ${after+1} is missing.`};
      if(sealOf(previous,row.body)!==row.seal)return {ok:false,checked,brokenAt:no,lineId:row.id,reason:`Line ${row.id} does not match its seal: it was changed in the database.`};
      previous=row.seal;after=no;checked++;
    }
    if(rows.length<batch)return {ok:true,checked,complete:true};
    if(Date.now()-started>seconds*1000)return {ok:true,checked,complete:false};
  }
}

/* ---- Safety-net lines no screen explained ---------------------------------------------------------------------- */
const stateOf=async pool=>(await pool.query('SELECT state FROM hr_audit_settings WHERE id=1')).rows[0]?.state||{};
const saveState=(pool,patch)=>pool.query('UPDATE hr_audit_settings SET state=state||$1::jsonb WHERE id=1',[JSON.stringify(patch)]);
const groupKey=c=>c.rid?'r:'+c.rid:`s:${c.actor}:${c.tbl}:${new Date(c.at).toISOString().slice(0,16)}`;
export function promotionLine(group){
  const first=group[0],tables={};for(const c of group)tables[c.tbl]=(tables[c.tbl]||0)+1;
  const op=group.some(c=>c.op==='DELETE')?'DB_DELETE':group.some(cancelled)?'DB_CANCEL':'DB_UPDATE';
  const kinds=[...new Set(group.map(c=>c.kind||c.tbl))];
  const rows=new Set(group.map(c=>c.tbl+':'+c.rowKey));
  const record=rows.size===1&&/^[0-9a-f-]{36}$/i.test(String(first.rowKey))?first.rowKey:null;
  return {actor:first.actor||'system',action:op,kind:kinds.length===1?kinds[0]:first.tbl,record,client:first.client,
    detail:{recordedBy:'Database safety net',note:'Recorded by the database: the screen that made this change wrote no audit line of its own.',rows:rows.size,tables}};
}
export async function promoteChanges(pool,{limit=5000}={}){
  const state=await stateOf(pool);
  const cursor=Number(state.promoted||0);
  const rows=(await pool.query(`SELECT id::text AS id,tbl,row_key AS "rowKey",op,kind,changes,before,actor,client,client->>'rid' AS rid,created_at AS at
    FROM hr_audit_changes WHERE id>$1 AND created_at<now()-interval '1 minute' ORDER BY id LIMIT $2`,[cursor,limit])).rows;
  if(!rows.length)return 0;
  const groups=new Map();for(const r of rows){const k=groupKey(r);if(!groups.has(k))groups.set(k,[]);groups.get(k).push(r);}
  const rids=[...new Set(rows.map(r=>r.rid).filter(Boolean))];
  const explained=new Set(rids.length?(await pool.query(`SELECT DISTINCT client->>'rid' AS rid FROM hr_audit WHERE client->>'rid'=ANY($1::text[])`,[rids])).rows.map(r=>r.rid):[]);
  let made=0;
  for(const [key,group] of groups){
    if(key.startsWith('r:')&&explained.has(group[0].rid))continue;
    const line=promotionLine(group);
    await pool.query('INSERT INTO hr_audit(actor,action,kind,record_id,detail,client) VALUES($1,$2,$3,$4,$5,$6)',[line.actor,line.action,line.kind,line.record,line.detail,line.client]);
    made++;
  }
  await saveState(pool,{promoted:Number(rows[rows.length-1].id)});
  return made;
}

/* ---- Telegram alerts to the Directors ------------------------------------------------------------------------- */
export const DEFAULT_RULES=Object.freeze({mass:true,approved:true,bank:true,hours:false,device:false,daily:true});
const pickRules=rules=>Object.fromEntries(Object.keys(DEFAULT_RULES).filter(k=>typeof rules?.[k]==='boolean').map(k=>[k,rules[k]]));
const OPEN={inline_keyboard:[[{text:'Open Audit Trail',url:'https://hrpulse.cmll.in/#Audit%20Logs'}]]};
const who=client=>[client?.name||client?.actor||'Someone',client?.actor&&client?.name?`(${client.actor}${client.role?', '+client.role:''})`:''].filter(Boolean).join(' ');
const where=client=>[client?.os,client?.device,client?.browser,client?.ip,client?.via].filter(Boolean).join(' · ');
export function alertMessage(type,group,now){
  const {client,lines,changes}=group,at=group.at||now;
  const heading={mass:'🔴 HR Pulse audit: mass delete / cancel',approved:'🟠 HR Pulse audit: approved data cancelled or deleted',bank:'🟠 HR Pulse audit: bank details changed',
    hours:'🌙 HR Pulse audit: change after office hours',device:'🆕 HR Pulse audit: change from a new device'}[type];
  const tables={};for(const c of changes){const name=moduleName(c.kind||c.tbl);tables[name]=(tables[name]||0)+1;}
  const actions={};for(const l of lines){const name=`${l.action} · ${moduleName(l.kind)}`;actions[name]=(actions[name]||0)+1;}
  const reason=lines.map(l=>l.detail?.reason||l.detail?.cancelReason).find(Boolean);
  const body=[heading,who(client||{actor:group.actor}),
    ...Object.entries(actions).slice(0,6).map(([k,n])=>`${n} × ${k}`),
    ...(Object.keys(tables).length?['Records changed: '+Object.entries(tables).slice(0,6).map(([k,n])=>`${k} ${n}`).join(', ')]:[]),
    ...(reason?[`Reason: ${String(reason).slice(0,200)}`]:[]),
    `${istText(at)} IST`,...(where(client)?[where(client)]:[])];
  return body.join('\n');
}
export function alertTypes(group,rules){
  const {lines,changes}=group,types=[];
  const classes=new Set(lines.map(l=>l.cls));if(changes.length)classes.add('Edit');
  const touched=[...classes].some(c=>CHANGE_CLASSES.includes(c));
  const removed=Math.max(changes.filter(removedOrCancelled).length,lines.filter(l=>l.cls==='Delete'||l.cls==='Cancel').length);
  if(rules.mass&&removed>=MASS_FROM)types.push('mass');
  if(rules.approved&&(lines.some(l=>APPROVED_GONE_ACTIONS.includes(l.action))||changes.some(approvedGone)))types.push('approved');
  if(rules.bank&&changes.some(bankChange))types.push('bank');
  if(rules.hours&&touched&&afterHours(group.at))types.push('hours');
  if(rules.device&&touched&&group.newDevice)types.push('device');
  return types;
}
export async function auditAlerts(pool,{now=new Date(),send=queueTelegram}={}){
  const row=(await pool.query('SELECT rules,state FROM hr_audit_settings WHERE id=1')).rows[0]||{};
  const rules={...DEFAULT_RULES,...pickRules(row.rules)},state=row.state||{};
  let sent=0;
  // The first run starts from now: nothing that happened before the Audit Trail is told.
  if(state.alertLines==null||state.alertChanges==null){
    const top=(await pool.query('SELECT (SELECT coalesce(max(id),0) FROM hr_audit)::bigint AS l,(SELECT coalesce(max(id),0) FROM hr_audit_changes)::bigint AS c')).rows[0];
    await saveState(pool,{alertLines:Number(top.l),alertChanges:Number(top.c)});
    return 0;
  }
  const lines=(await pool.query(`SELECT id::text AS id,actor,action,kind,detail,client,client->>'rid' AS rid,created_at AS at,hr_audit_class(action) AS cls
    FROM hr_audit WHERE id>$1 AND created_at<now()-interval '45 seconds' AND action NOT LIKE 'DB\\_%' ORDER BY id LIMIT 3000`,[state.alertLines])).rows;
  const changes=(await pool.query(`SELECT id::text AS id,tbl,row_key AS "rowKey",op,kind,changes,before,actor,client,client->>'rid' AS rid,created_at AS at
    FROM hr_audit_changes WHERE id>$1 AND created_at<now()-interval '45 seconds' ORDER BY id LIMIT 5000`,[state.alertChanges])).rows;
  const groups=new Map();
  const into=(key,item,kind)=>{if(!groups.has(key))groups.set(key,{key,lines:[],changes:[],client:item.client,actor:item.actor,at:item.at});const g=groups.get(key);g[kind].push(item);if(!g.client&&item.client)g.client=item.client;};
  for(const l of lines)into(l.rid?'r:'+l.rid:'l:'+l.id,l,'lines');
  for(const c of changes)into(c.rid?'r:'+c.rid:groupKey(c),c,'changes');
  for(const group of groups.values()){
    const actor=lower(group.client?.actor||group.actor);
    if(rules.device&&group.client?.ip&&actor&&actor!=='system'){
      group.newDevice=!(await pool.query(`SELECT 1 FROM hr_audit WHERE lower(actor)=$1 AND created_at<$2::timestamptz-interval '1 minute' AND created_at>$2::timestamptz-interval '90 days' AND client->>'ip'=$3 AND client->>'browser'=$4 LIMIT 1`,
        [actor,group.at,group.client.ip,group.client.browser||'']).catch(()=>({rows:[1]}))).rows.length;
    }
    const recipients=AUDIT_DIRECTORS.filter(d=>d!==actor);
    for(const type of alertTypes(group,rules)){
      const key=`audit:${type}:${group.key}`;
      const fresh=(await pool.query('INSERT INTO hr_audit_alerts(key) VALUES($1) ON CONFLICT DO NOTHING RETURNING key',[key])).rows.length;
      if(!fresh||!recipients.length)continue;
      await send(pool,key,recipients,alertMessage(type,group,now),'mt',OPEN);sent++;
    }
  }
  const patch={};
  if(lines.length)patch.alertLines=Number(lines[lines.length-1].id);
  if(changes.length)patch.alertChanges=Number(changes[changes.length-1].id);
  if(Object.keys(patch).length)await saveState(pool,patch);
  // The day's summary at 21:00 India time, once a day.
  const day=istDay(now),hour=Number(istParts(now).hour);
  if(rules.daily&&hour>=21){
    const key='audit:daily:'+day;
    if((await pool.query('INSERT INTO hr_audit_alerts(key) VALUES($1) ON CONFLICT DO NOTHING RETURNING key',[key])).rows.length){
      await send(pool,key,[...AUDIT_DIRECTORS],await dailyMessage(pool,day),'mt',OPEN);sent++;
    }
  }
  return sent;
}
export async function dailyMessage(pool,day){
  const from=`($1::date)::timestamp AT TIME ZONE '${IST}'`,to=`(($1::date)+1)::timestamp AT TIME ZONE '${IST}'`;
  const classes=(await pool.query(`SELECT hr_audit_class(action) AS cls,count(*)::int AS n FROM hr_audit a WHERE a.created_at>=${from} AND a.created_at<${to} GROUP BY 1`,[day])).rows;
  const people=(await pool.query(`SELECT actor,count(*)::int AS n FROM hr_audit a WHERE a.created_at>=${from} AND a.created_at<${to} AND hr_audit_class(action) IN ('Delete','Edit','Cancel') GROUP BY 1 ORDER BY 2 DESC LIMIT 5`,[day])).rows;
  const flagged=(await pool.query(`SELECT count(*)::int AS n FROM hr_audit a WHERE a.created_at>=${from} AND a.created_at<${to} AND ${FLAGGED_SQL}`,[day])).rows[0]?.n||0;
  const n=c=>classes.find(r=>r.cls===c)?.n||0;
  const [y,m,d]=day.split('-');
  return [`📋 HR Pulse audit, ${d}-${m}-${y}`,`Deleted ${n('Delete')} · Edited ${n('Edit')} · Cancelled ${n('Cancel')} · Approved ${n('Approve')}`,
    ...(people.length?['Most changes: '+people.map(p=>`${p.actor} ${p.n}`).join(', ')]:['No deletes, edits or cancellations today.']),
    `Flagged lines: ${flagged}`].join('\n');
}
