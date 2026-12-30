import {grantedMenus} from './modules.mjs';
import {assignedSites} from './scope.mjs';
import {PAYROLL_SITES} from './payroll-sites.mjs';
import {SITE_HR_LABEL,PM_LABEL} from './site-staff-routing.mjs';
import {TRANSFER_STEPS,transferUsers,validateTransferLine,transferLine,transferSteps,transferRegion,requesterTransferSteps,followCurrentLine} from './employee-transfer-rules.mjs';
export {TRANSFER_STEPS,transferUsers,validateTransferLine,transferLine,transferSteps,transferRegion,requesterTransferSteps,followCurrentLine};
/* Employee transfer approval flow, site wise (owner, 28 Dec 2026: "there is no site wise allocation make this in a proper
   way with sitewise"; shown docs/Employee-Transfer-Sitewise-Preview.html with ten points, "Yes, build it"):
   Site HR → PM → Office HR → Regional HR → Director (any one), every step from the line of the employee's current
   (from) location. Rules in employee-transfer-rules.mjs. Stored as hr_records kind='transferFlows':
   code '<site code>' → {siteHr,pm,officeHr,rhr,directors} (lists; a line saved before this held siteHr and pm as text);
   code 'COMMON' → {enabled} is the one on / off switch (its officeHr of before is the Office HR a site saved before
   starts with; its regionalHrHead and directors are no longer read for a route). */
const fail=(message,status=400)=>{throw Object.assign(new Error(message),{status});};
/* Two Site Master lines of one location share one line: Gauri Pauni's two, Jayant OB East and West. */
const GROUPS=[...PAYROLL_SITES.map(site=>site.codes),['NCL-JAYANT','NCL-JAYANT-W']];
const upper=code=>String(code||'').toUpperCase();
const codesOf=code=>{const own=upper(code);return [...new Set([own,...GROUPS.filter(group=>group.includes(own)).flat()])];};
const offered=code=>GROUPS.some(group=>group.includes(upper(code)));
const missingTable=error=>error?.code==='42P01';
/* What HR Pulse holds for the sites: their saved transfer lines, Trial Hierarchy's Site HR and PM, Rectification OTP's
   Office HR, and the common line of before. One read for any number of sites. */
export async function readKnown(db,sites){
 const codes=[...new Set(sites.flatMap(site=>codesOf(site.code)))];
 const flows=(await db.query("SELECT upper(code) AS code,data,updated_by AS \"updatedBy\",updated_at AS \"updatedAt\" FROM hr_records WHERE kind='transferFlows' AND upper(code)=ANY($1::text[])",[['COMMON',...codes]])).rows;
 const hierarchies=(await db.query("SELECT upper(code) AS code,data FROM hr_records WHERE kind='joiningHierarchies' AND upper(code)=ANY($1::text[])",[codes])).rows;
 let office=[];
 try{office=(await db.query('SELECT site_id::text AS site,office_hr FROM hr_dat_otp_routes WHERE site_id::text=ANY($1::text[])',[sites.map(site=>String(site.id))])).rows;}catch(error){if(!missingTable(error))throw error;}
 const common=flows.find(row=>row.code==='COMMON')?.data||null;
 const lineOf=site=>{
  const mine=codesOf(site.code).map(code=>flows.find(row=>row.code===code)).find(Boolean);
  const steps=codesOf(site.code).map(code=>hierarchies.find(row=>row.code===code)?.data?.steps).find(Array.isArray)||[];
  const step=label=>steps.find(s=>s?.label===label)?.approvers||[];
  const line=transferLine(site.code,mine?.data,{siteHr:step(SITE_HR_LABEL),pm:step(PM_LABEL),officeHr:office.find(row=>row.site===String(site.id))?.office_hr,commonOfficeHr:common?.officeHr});
  return {...line,updatedBy:line.source==='saved'?mine?.updatedBy||'':'',updatedAt:line.source==='saved'?mine?.updatedAt||null:null,savedCode:mine?.code||''};
 };
 return {common,lineOf};
}
export async function transferWorkflow(db,fromSiteId,requester){
 const site=(await db.query("SELECT id::text AS id,code,name FROM hr_records WHERE id::text=$1 AND kind='sites'",[String(fromSiteId||'')])).rows[0];
 const {common,lineOf}=await readKnown(db,site?[site]:[]);
 if(!common?.enabled)return null;
 const route=site?lineOf(site).route:{};
 return {id:null,data:{steps:requesterTransferSteps(transferSteps(route,site?.name),requester)}};
}
/* Owner, 29 Dec 2026 ("Yes, replace rule 9"): a transfer still waiting follows its from location's line as it stands
   now, for the step it waits at and the steps after it (followCurrentLine); approved steps stay as recorded. This
   rewrites the steps kept on the waiting approvals that differ, one audit line each (REROUTE_TRANSFER, before and
   after), and returns how many it moved. approvalId: only that approval. Routing switched off moves nothing.
   Called when a line or the switch is saved, before the approval inbox is read, and before a decision is taken. */
export async function followTransferLines(db,{approvalId=null,actor='system'}={}){
 const waiting=(await db.query("SELECT a.id,a.record_id AS \"recordId\",a.stage,a.requested_by AS \"requestedBy\",a.approval_steps AS steps,a.record_snapshot->>'code' AS code,r.data->>'fromSiteId' AS site FROM hr_approvals a JOIN hr_records r ON r.id=a.record_id WHERE a.state='PENDING' AND r.kind='employeeTransfers' AND ($1::text IS NULL OR a.id::text=$1)",[approvalId?String(approvalId):null])).rows.filter(a=>Array.isArray(a.steps)&&a.steps.length&&a.site);
 if(!waiting.length)return 0;
 const sites=(await db.query("SELECT id::text AS id,code,name FROM hr_records WHERE kind='sites' AND id::text=ANY($1::text[])",[[...new Set(waiting.map(a=>String(a.site)))]])).rows;
 const {common,lineOf}=await readKnown(db,sites);
 if(!common?.enabled)return 0;
 let moved=0;
 for(const a of waiting){
  const site=sites.find(s=>s.id===String(a.site));if(!site)continue;
  const next=followCurrentLine(a.steps,a.stage,lineOf(site).route,a.requestedBy);
  if(!next.changed)continue;
  /* Only while it still waits at the same step with the same steps: a decision taken meanwhile wins. */
  const done=await db.query("UPDATE hr_approvals SET approval_steps=$1::jsonb,approvers=$2::jsonb,updated_at=now() WHERE id=$3 AND state='PENDING' AND stage=$4 AND approval_steps=$5::jsonb",[JSON.stringify(next.steps),JSON.stringify([...new Set(next.steps.flatMap(s=>s.approvers))]),a.id,a.stage,JSON.stringify(a.steps)]);
  if(!done.rowCount)continue;
  moved++;
  const differ=next.steps.map((s,i)=>({step:String(s.label).split(' — ')[0],before:a.steps[i].approvers,after:s.approvers})).filter((s,i)=>next.steps[i]!==a.steps[i]);
  await db.query("INSERT INTO hr_audit(actor,action,kind,record_id,detail) VALUES($1,'REROUTE_TRANSFER','employeeTransfers',$2,$3)",[actor,a.recordId,{code:a.code,site:site.name,waitingAt:String(a.steps[a.stage]?.label||'').split(' — ')[0],steps:differ}]);
 }
 return moved;
}
/* Pulse-II's own site move tells, and asks nobody: the Site HR and Regional HR of the sites' lines (flows: the saved
   rows of both sites and COMMON). A line saved before 28 Dec 2026 holds no Regional HR: the common one of before. */
export function transferTold(flows){
 const common=flows.find(flow=>flow.code==='COMMON')?.data;
 return [...new Set(flows.filter(flow=>flow.code!=='COMMON').flatMap(flow=>[...transferUsers(flow.data?.siteHr),...transferUsers(flow.data?.rhr?.length?flow.data.rhr:common?.regionalHrHead)]))];
}
/* On final approval the employee's posting moves to the destination. */
export async function applyTransfer(db,record,actor){
 const d=record.data;
 if(!d.employeeId&&d.registerId){
  /* Owner, 23 Nov 2026: an Employee Master register line moves to the new site, designation and manager. */
  const site=(await db.query("SELECT code,name FROM hr_records WHERE id::text=$1 AND kind='sites'",[String(d.toSiteId||'')])).rows[0];
  if(!site)return;
  const changes={...(d.toDesignation?{designation:d.toDesignation}:{}),...(d.toManager?{reportingTo:d.toManager}:{})};
  await db.query('UPDATE hr_employee_master_register SET site_id=$1,site_code=$2,site_name=$3,data=data||$4::jsonb,version=version+1 WHERE id=$5',[d.toSiteId,site.code,site.name,JSON.stringify(changes),d.registerId]);
  return;
 }
 const employee=(await db.query("SELECT data FROM hr_records WHERE id=$1 AND kind='employees'",[d.employeeId])).rows[0];
 if(!employee)return;
 const next={...employee.data,siteId:d.toSiteId||employee.data.siteId,companyId:d.toCompanyId||employee.data.companyId,transferredFromSiteId:d.fromSiteId,lastTransferId:record.id,lastTransferDate:d.transferDate};
 if(d.toDesignation)next.designationTitle=d.toDesignation;
 if(d.toManager)next.reportingManagerName=d.toManager;
 await db.query('UPDATE hr_records SET data=$1,version=version+1,updated_by=$2,updated_at=now() WHERE id=$3',[next,actor,d.employeeId]);
}
export function createTransferFlows(pool){
 function access(profile,write=false){if(!grantedMenus(profile).has('Master Configuration')&&!grantedMenus(profile).has('Approval Management'))fail('Approval Master permission required',403);if(write&&assignedSites(profile)!==null)fail('Only a head office login (every site) changes the transfer approvers.',403);}
 /* How many people a Site Master line holds; only asked for the lines outside the ten locations. */
 async function peopleAt(ids){
  const count=new Map();if(!ids.length)return count;
  const add=rows=>rows.forEach(row=>count.set(row.site,(count.get(row.site)||0)+Number(row.n||0)));
  try{add((await pool.query('SELECT site_id::text AS site,count(*)::int AS n FROM hr_employee_master_register WHERE site_id::text=ANY($1::text[]) GROUP BY 1',[ids])).rows);}catch(error){if(!missingTable(error))throw error;}
  add((await pool.query("SELECT data->>'siteId' AS site,count(*)::int AS n FROM hr_records WHERE kind='employees' AND data->>'siteId'=ANY($1::text[]) GROUP BY 1",[ids])).rows);
  return count;
 }
 return {
  async transferFlows(profile){
   access(profile);
   const sites=(await pool.query("SELECT id::text AS id,code,name FROM hr_records WHERE kind='sites' AND status='ACTIVE' ORDER BY name")).rows;
   const {common,lineOf}=await readKnown(pool,sites);
   const people=await peopleAt(sites.filter(site=>!offered(site.code)).map(site=>site.id));
   return {canWrite:assignedSites(profile)===null,enabled:common?.enabled===true,
    sites:sites.map(site=>{const line=lineOf(site);return {id:site.id,code:site.code,name:site.name,region:transferRegion(site.code),offered:offered(site.code),people:people.get(site.id)||0,
     route:line.route,from:line.from,source:line.source,ready:line.ready,updatedBy:line.updatedBy,updatedAt:line.updatedAt};})};
  },
  async saveTransferFlow(profile,input){
   access(profile,true);
   const scope=String(input?.scope||'');
   if(scope!=='site'&&scope!=='switch')fail('This page has changed. Reload it, then save again.',409);
   const code=scope==='site'?String(input.code||'').trim():'COMMON';if(!code)fail('Choose a site.');
   const line=scope==='site'?validateTransferLine(input):null;
   const db=await pool.connect();
   try{
    await db.query('BEGIN');
    const site=scope==='site'?(await db.query("SELECT code,name FROM hr_records WHERE kind='sites' AND code=$1",[code])).rows[0]:null;
    if(scope==='site'&&!site)fail('No such site.',404);
    await db.query('SELECT pg_advisory_xact_lock(hashtext($1))',['transfer-flow:'+code]);
    const old=(await db.query("SELECT id,data FROM hr_records WHERE kind='transferFlows' AND code=$1 FOR UPDATE",[code])).rows[0];
    const data=line||{...(old?.data||{}),enabled:input.enabled===true};
    if(old)await db.query("UPDATE hr_records SET data=$1,status='ACTIVE',version=version+1,updated_by=$2,updated_at=now() WHERE id=$3",[data,profile.actor,old.id]);
    else await db.query("INSERT INTO hr_records(id,kind,code,name,data,status,created_by,updated_by) VALUES(gen_random_uuid(),'transferFlows',$1,$2,$3,'ACTIVE',$4,$4)",[code,site?'Transfer approvers – '+site.name:'Transfer approval flow',data,profile.actor]);
    await db.query("INSERT INTO hr_audit(actor,action,kind,record_id,detail) VALUES($1,'CONFIGURE_TRANSFER_FLOW','transferFlows',NULL,$2)",[profile.actor,{code,...(site?{site:site.name}:{}),...data,before:old?.data||null}]);
    /* Transfers already waiting follow the line just saved (owner, 29 Dec 2026). */
    const moved=await followTransferLines(db,{actor:profile.actor});
    await db.query('COMMIT');
    return {saved:true,code,moved,...(line?{site:site.name,route:line}:{enabled:data.enabled})};
   }catch(error){await db.query('ROLLBACK').catch(()=>{});throw error;}
   finally{db.release();}
  }
 };
}
