// Audit Trail on a real database (owner, 15 Dec 2026): who and from where on every audit line, the safety net's
// before / after, lines that can never be changed or removed, the seals, a line for a change no screen recorded,
// the reading and the Directors' alerts. The people below are made up.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {randomUUID} from 'node:crypto';
import {installAuditContext,auditRun,requestContext,withLogin} from './audit-context.mjs';
import {createAuditTrail,setupAuditTrail,buildAuditIndexes,sealAudit,checkSeals,promoteChanges,auditAlerts} from './audit-trail.mjs';

const director={actor:'mohitchadda',name:'MOHIT CHADDA',permissions:{application:'HR'}};
const admin={actor:'itadmin',name:'IT ADMIN',role:'super',permissions:{application:'HR',adminLevel:'Admin'}};
const siteHr={actor:'majrihr',name:'MAJRI HR',assignedRole:'Site HR',permissions:{application:'HR',site:'WCL-MAJRI'}};
const request=(profile,ua='Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36',ip='10.1.2.3')=>{
  const context=requestContext({headers:{'user-agent':ua,'x-forwarded-for':ip,'x-hr-screen':'1920x1080'},socket:{}},'/api/records/leaveRequests');
  withLogin(context,profile);return context;
};
const params=values=>new URLSearchParams(values);

/** The whole check, on a pool whose search_path is an empty schema (CI: PostgreSQL 17). Exported for a local database. */
export async function auditTrailScenario(pool,pg){
  installAuditContext(pg);
  await pool.query(`CREATE TABLE IF NOT EXISTS hr_records(id uuid PRIMARY KEY,kind text NOT NULL,code text,name text,data jsonb NOT NULL DEFAULT '{}',
    status text NOT NULL DEFAULT 'ACTIVE',version integer NOT NULL DEFAULT 1,updated_at timestamptz NOT NULL DEFAULT now())`);
  await pool.query("CREATE TABLE IF NOT EXISTS hr_audit(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,actor text NOT NULL,action text NOT NULL,kind text NOT NULL,record_id uuid,detail jsonb NOT NULL DEFAULT '{}',created_at timestamptz NOT NULL DEFAULT now())");
  // A line written before the Audit Trail: it keeps no client and is sealed like the rest.
  await pool.query("INSERT INTO hr_audit(actor,action,kind,detail,created_at) VALUES('olduser','CREATE','leaveRequests','{}',now()-interval '2 days')");
  const connect=()=>pool.connect();
  assert.deepEqual(await setupAuditTrail(connect),{status:'ok'});
  assert.deepEqual(await setupAuditTrail(connect),{status:'ok'},'the server runs it at every start');
  assert.deepEqual(await buildAuditIndexes(connect),{status:'ok'});

  // A record edited, then cancelled, then deleted by Site HR from a browser.
  const leave=randomUUID();
  await pool.query("INSERT INTO hr_records(id,kind,code,data,status) VALUES($1,'leaveRequests','LR-1',$2,'APPROVED')",[leave,{employeeId:'CMLL6667',days:3,officeData:{'Bank Account No':'123456789012','IFSC Code':'SBIN0001234'}}]);
  const hrCall=request(siteHr);
  await auditRun(hrCall,async()=>{
    await pool.query("UPDATE hr_records SET data=jsonb_set(data,'{days}','4'),version=version+1 WHERE id=$1",[leave]);
    await pool.query("INSERT INTO hr_audit(actor,action,kind,record_id,detail) VALUES('majrihr','UPDATE','leaveRequests',$1,'{}')",[leave]);
  });
  const edited=(await pool.query("SELECT client FROM hr_audit WHERE record_id=$1",[leave])).rows[0].client;
  assert.equal(edited.actor,'majrihr');assert.equal(edited.ip,'10.1.2.3');assert.equal(edited.browser,'Chrome 131');
  assert.equal(edited.os,'Windows 10 / 11');assert.equal(edited.screen,'1920x1080');assert.equal(edited.sites,'WCL-MAJRI');assert.equal(edited.rid,hrCall.rid);
  const change=(await pool.query("SELECT * FROM hr_audit_changes WHERE row_key=$1",[leave.toString()])).rows[0];
  assert.deepEqual(change.changes,{'data.days':[3,4]},'only what changed, version left out');
  assert.equal(change.actor,'majrihr');assert.equal(change.client.rid,hrCall.rid);

  // Bank details changed and the approved leave cancelled in one request: the safety net shows both.
  const cancelCall=request(siteHr);
  await auditRun(cancelCall,async()=>{
    const c=await pool.connect();
    try{
      await c.query('BEGIN');
      await c.query("UPDATE hr_records SET data=jsonb_set(data,'{officeData,IFSC Code}','\"HDFC0000001\"'),status='CANCELLED' WHERE id=$1",[leave]);
      await c.query("INSERT INTO hr_audit(actor,action,kind,record_id,detail) VALUES('majrihr','CANCEL_APPROVED','leaveRequests',$1,'{\"reason\":\"Wrong dates\"}')",[leave]);
      await c.query('COMMIT');
    }finally{c.release();}
  });
  // A rolled-back write leaves nothing, and the next request on the same connection is not given the old login.
  await auditRun(request(admin),async()=>{
    const c=await pool.connect();
    try{await c.query('BEGIN');await c.query("UPDATE hr_records SET name='x' WHERE id=$1",[leave]);await c.query('ROLLBACK');}finally{c.release();}
  });
  assert.equal((await pool.query("SELECT count(*)::int AS n FROM hr_audit_changes WHERE actor='itadmin'")).rows[0].n,0);
  await pool.query("UPDATE hr_records SET name='by a timer' WHERE id=$1",[leave]);
  assert.equal((await pool.query("SELECT actor,client FROM hr_audit_changes ORDER BY id DESC LIMIT 1")).rows[0].actor,'system','a timer is the system, never the last login');

  // Deleted: the whole row as it was is kept, a large value named by its size.
  await auditRun(request(siteHr),()=>pool.query("UPDATE hr_records SET data=data||jsonb_build_object('photo',repeat('x',5000)) WHERE id=$1",[leave]));
  await auditRun(request(siteHr),()=>pool.query('DELETE FROM hr_records WHERE id=$1',[leave]));
  const gone=(await pool.query("SELECT before FROM hr_audit_changes WHERE op='DELETE' AND row_key=$1",[leave])).rows[0].before;
  assert.equal(gone.code,'LR-1');assert.equal(gone.data.employeeId,'CMLL6667');assert.match(gone.data.photo,/^\(large value, \d+ KB/);

  // Audit lines are never changed or removed, not even by the database's owner; a seal is written once.
  await assert.rejects(pool.query("UPDATE hr_audit SET actor='nobody'"),/cannot be changed or deleted/);
  await assert.rejects(pool.query('DELETE FROM hr_audit'),/cannot be changed or deleted/);
  await assert.rejects(pool.query('TRUNCATE hr_audit'),/cannot be deleted/);
  await assert.rejects(pool.query('DELETE FROM hr_audit_changes'),/cannot be changed or deleted/);
  await assert.rejects(pool.query("UPDATE hr_audit SET seal='x',detail='{\"a\":1}' WHERE id=(SELECT min(id) FROM hr_audit)"),/cannot be changed/,'a seal cannot carry another change');

  // Seals: lines older than 10 seconds; a line changed straight in the database breaks the chain.
  await pool.query("INSERT INTO hr_audit(actor,action,kind,detail,created_at) SELECT 'majrihr','DELETE','leaveRequests',jsonb_build_object('n',g),now()-interval '1 minute' FROM generate_series(1,5) g");
  const sealed=await sealAudit(pool,{batch:3});
  assert.ok(sealed>=6,'sealed in batches: '+sealed);
  assert.equal(await sealAudit(pool),0,'nothing left');
  const check=await checkSeals(pool,{batch:2});
  assert.equal(check.ok,true);assert.equal(check.checked,sealed);
  await pool.query('ALTER TABLE hr_audit DISABLE TRIGGER hr_audit_locked');
  await pool.query("UPDATE hr_audit SET detail='{\"n\":99}' WHERE detail->>'n'='3'");
  await pool.query('ALTER TABLE hr_audit ENABLE TRIGGER hr_audit_locked');
  const broken=await checkSeals(pool);
  assert.equal(broken.ok,false);assert.match(broken.reason,/does not match its seal/);
  await pool.query('ALTER TABLE hr_audit DISABLE TRIGGER hr_audit_locked');
  await pool.query("UPDATE hr_audit SET detail='{\"n\":3}' WHERE detail->>'n'='99'");
  await pool.query('ALTER TABLE hr_audit ENABLE TRIGGER hr_audit_locked');
  assert.equal((await checkSeals(pool)).ok,true);

  // A change no screen wrote a line for gets one; one with its own line does not.
  const quiet=randomUUID();
  await pool.query(`INSERT INTO hr_audit_changes(tbl,row_key,op,kind,changes,actor,client,created_at)
    VALUES('hr_records',$1,'UPDATE','loans','{"data.amount":[1000,2000]}','majrihr',$2,now()-interval '2 minutes')`,[quiet,{rid:'rid-quiet',actor:'majrihr',ip:'10.9.9.9'}]);
  assert.equal(await promoteChanges(pool),1+0,'the quiet change, and none for the requests that wrote their own line');
  const made=(await pool.query("SELECT actor,action,kind,record_id::text AS r,detail,client FROM hr_audit WHERE action LIKE 'DB\\_%' AND record_id=$1",[quiet])).rows[0];
  assert.equal(made.actor,'majrihr');assert.equal(made.action,'DB_UPDATE');assert.equal(made.kind,'loans');assert.equal(made.client.ip,'10.9.9.9');
  assert.equal(await promoteChanges(pool),0,'each change once');

  // Reading: refused to Site HR, open to a Director and to Admin.
  const trail=createAuditTrail(pool);
  await assert.rejects(trail.read(siteHr,params({view:'list'})),{status:403});
  const today=new Date(Date.now()+5.5*3600_000).toISOString().slice(0,10);
  const all=await trail.read(admin,params({view:'list',from:'2026-01-01',to:today}));
  assert.ok(all.lines.length>=8);assert.ok(all.tabs.Delete>=5);assert.ok(all.users.some(u=>u.actor==='majrihr'));
  const cancel=all.lines.find(l=>l.action==='CANCEL_APPROVED');
  assert.equal(cancel.cls,'Cancel');
  assert.ok(cancel.flags.includes('Approved data'));assert.ok(cancel.flags.includes('Bank details'));
  const deletes=await trail.read(admin,params({view:'list',from:'2026-01-01',to:today,cls:'Delete'}));
  assert.ok(deletes.lines.every(l=>l.cls==='Delete'));
  const flagged=await trail.read(admin,params({view:'list',from:'2026-01-01',to:today,flag:'1'}));
  assert.ok(flagged.lines.some(l=>l.action==='CANCEL_APPROVED'));
  const found=await trail.read(admin,params({view:'list',from:'2026-01-01',to:today,q:'Wrong dates'}));
  assert.deepEqual(found.lines.map(l=>l.action),['CANCEL_APPROVED']);
  // The panel: the changes field by field; an account number masked unless a Director asks.
  const panel=await trail.read(admin,params({view:'line',id:cancel.id}));
  assert.deepEqual(panel.changes[0].changes.map(c=>c.field).sort(),['IFSC Code','status']);
  assert.equal(panel.client.ua.includes('Chrome'),true);
  assert.equal(panel.canShowFull,false);
  const firstEdit=all.lines.find(l=>l.action==='UPDATE'&&l.kind==='leaveRequests');
  const record=await trail.read(director,params({view:'record',q:leave}));
  assert.ok(record.lines.some(l=>l.id===firstEdit.id)&&record.lines.some(l=>l.id===cancel.id),'the history of one record');
  const users=await trail.read(director,params({view:'users',from:'2026-01-01',to:today}));
  assert.ok(users.users.find(u=>u.actor==='majrihr').devices.some(d=>d.includes('10.1.2.3')));

  // Alert settings: saved and audited.
  const saved=await trail.act(admin,{action:'settings',rules:{hours:true,mass:false,junk:true}});
  assert.equal(saved.rules.hours,true);assert.equal(saved.rules.mass,false);assert.equal('junk' in saved.rules,false);
  assert.equal((await pool.query("SELECT count(*)::int AS n FROM hr_audit WHERE action='SET_AUDIT_ALERTS'")).rows[0].n,1);
  await trail.act(admin,{action:'settings',rules:{hours:false,mass:true}});

  // Alerts: the first run only takes its place; a mass delete then goes to the Directors, never to the one who did it.
  const sent=[];const send=async(db,key,actors,message)=>{sent.push({key,actors,message});};
  await auditAlerts(pool,{now:new Date('2026-12-15T06:00:00Z'),send});
  assert.equal(sent.length,0,'nothing from before is told');
  const massRid='rid-mass';
  await pool.query(`INSERT INTO hr_audit(actor,action,kind,detail,client,created_at) SELECT 'manishchadda','DELETE','leaveRequests','{}',$1,now()-interval '1 minute' FROM generate_series(1,12)`,
    [{rid:massRid,actor:'manishchadda',name:'MANISH CHADDA',ip:'10.0.0.8',browser:'Edge 131',os:'Windows 10/11'}]);
  await auditAlerts(pool,{now:new Date('2026-12-15T06:00:00Z'),send});
  assert.equal(sent.length,1);
  assert.deepEqual(sent[0].actors,['mohitchadda','rahulchadda']);
  assert.match(sent[0].message,/mass delete[\s\S]*12 × DELETE · Leave Request/);
  await auditAlerts(pool,{now:new Date('2026-12-15T06:00:00Z'),send});
  assert.equal(sent.length,1,'each alert once');
  await auditAlerts(pool,{now:new Date('2026-12-15T16:00:00Z'),send});
  assert.equal(sent.at(-1).key,'audit:daily:2026-12-15');assert.match(sent.at(-1).message,/Deleted \d+/);

  // The minute job runs all three, whatever one of them says.
  const job=await createAuditTrail(pool,{send}).job();
  assert.deepEqual(Object.keys(job).sort(),['alerts','promoted','sealed']);
}

// CI runs this only against its disposable PostgreSQL service, never production.
test('audit trail from the request to the seal',{skip:process.env.HR_QUERY_TEST_DATABASE!=='true',timeout:120000},async()=>{
  assert.equal(process.env.PGDATABASE,'hr_query_test');
  const {default:pg}=await import('pg');
  const setup=new pg.Pool({max:1});
  await setup.query('DROP SCHEMA IF EXISTS audit_trail_test CASCADE; CREATE SCHEMA audit_trail_test');await setup.end();
  const pool=new pg.Pool({max:5,statement_timeout:5000,query_timeout:6000,options:'-c search_path=audit_trail_test'});
  try{await auditTrailScenario(pool,pg);}finally{await pool.end();}
});
