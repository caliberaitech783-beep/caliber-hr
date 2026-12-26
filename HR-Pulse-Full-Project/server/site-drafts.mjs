import {siteDisplayName} from './site-names.mjs';
import {assignedSites,isAllSiteAdmin} from './scope.mjs';
import {trainerOnly} from './login-types.mjs';
import {isHrStaff} from './hr-staff-access.mjs';
import {grantedMenus} from './modules.mjs';
import {trialSite,assignedTrialSites} from './trial-access.mjs';
import {refusal,routeNeed} from './user-access-catalog.mjs';

const fail=(message,status=403)=>{throw Object.assign(new Error(message),{status});};
const conflict=()=>fail('Another user changed or submitted this draft. Reopen the latest version from Site drafts.',409);
const norm=s=>String(s||'').trim().toLowerCase();
const key=s=>norm(trialSite(s)?.code||siteDisplayName(s));
export const canShareTrial=profile=>!!permitted(profile,'trial','GET');
export const canShareJoining=profile=>!!permitted(profile,'joining','GET');
function permitted(profile,kind,method){
 return (!profile.permissions?.hrAccountStatus||profile.permissions.hrAccountStatus==='Active')&&['joining','trial'].includes(kind)&&profile.actor&&isHrStaff(profile)&&(profile.loginType?profile.loginType==='hr':!trainerOnly(profile))
  &&grantedMenus(profile).has('Employee Master')
  &&(!profile.userAccess||!refusal(profile.userAccess.cells,routeNeed(method,'/api/site-drafts/'+kind)));
}
async function locations(db,profile){
 const scope=assignedSites(profile);
 // Explicit login locations govern sharing. Approval roles still govern submission.
 const assignments=scope===null&&!isAllSiteAdmin(profile)&&!profile.permissions?.site?assignedTrialSites(profile):null;
 const trial=assignments?.length?assignments:null;
 const {rows}=await db.query("SELECT id::text,code,name FROM hr_records WHERE kind='sites' AND status='ACTIVE'");
 const find=s=>{
  if(!s)return null;
  const exact=rows.filter(row=>[row.id,row.code,row.name].some(v=>norm(v)===norm(s)));
  const canonical=rows.filter(row=>[row.code,row.name].some(v=>key(v)===key(s)));
  const found=exact.length?exact:canonical.length?canonical:rows.filter(row=>norm(siteDisplayName(row.name,row.code))===norm(siteDisplayName(s)));
  return found.length===1?found[0].id:null;
 };
 const scoped=scope?.map(find),assigned=trial?.map(t=>find(t.code));
 const ids=rows.map(r=>r.id).filter(id=>(!scoped||scoped.includes(id))&&(!assigned||assigned.includes(id)));
 return {ids,resolve:s=>{const id=find(s);return ids.includes(id)?id:null;}};
}
export async function sharedSiteIds(db,profile){return (await locations(db,profile)).ids;}
export async function trialSharing(db,profile,site){
 if(!permitted(profile,'trial','GET')||!(await locations(db,profile)).resolve(site))return null;
 return {edit:!!permitted(profile,'trial','POST')};
}
const columns='id,version,site_id AS "siteId",name,created_by AS "createdBy",updated_by AS "updatedBy",updated_at AS "updatedAt"';
export async function siteDrafts(db,profile,kind,query,input){
 if(!permitted(profile,kind,input?'POST':'GET'))fail('HR form permission required.');
 const {ids,resolve}=await locations(db,profile);
 const site=input?.site||query.get('site'),siteId=site&&resolve(site);
 if(site&&!siteId)fail('Select an active site assigned to your login.');
 const scope=siteId?[siteId]:ids;
 if(!input){
  const id=query.get('id');
  if(id){
   const {rows}=await db.query(`SELECT ${columns},payload FROM hr_site_drafts WHERE kind=$1 AND site_id=ANY($2::uuid[]) AND id::text=$3 AND submitted IS NULL`,[kind,scope,id]);
   return rows[0]||conflict();
  }
  const formNo=kind==='joining'&&query.get('trial');
  if(formNo){
   const {rows}=await db.query("SELECT id FROM hr_site_drafts WHERE kind='joining' AND site_id=ANY($1::uuid[]) AND submitted IS NULL AND payload->'trialHandoff'->>'formNo'=$2",[scope,formNo]);
   return {id:rows[0]?.id};
  }
  const drafts=(await db.query(`SELECT ${columns},(SELECT s.name FROM hr_records s WHERE s.id=d.site_id) AS location FROM hr_site_drafts d
    WHERE kind=$1 AND site_id=ANY($2::uuid[]) AND submitted IS NULL
    ORDER BY updated_at DESC`,[kind,scope])).rows;
  const submitted=kind==='joining'?(await db.query(`SELECT e.code,e.name,e.status,s.name AS location,coalesce(d.created_by,e.created_by) AS "createdBy",e.updated_by AS "updatedBy",e.updated_at AS "updatedAt"
    FROM hr_records e JOIN hr_records s ON s.id::text=e.data->>'siteId'
    LEFT JOIN hr_site_drafts d ON d.kind='joining' AND d.submitted=e.id::text
    WHERE e.kind='employees' AND s.id=ANY($1::uuid[]) AND (d.id IS NOT NULL OR e.data ? 'trialJoiningId' OR EXISTS(SELECT 1 FROM hr_approvals a WHERE a.record_id=e.id)) AND e.status<>'DRAFT'
    ORDER BY e.updated_at DESC`,[scope])).rows:[];
  return {drafts,submitted,edit:!!permitted(profile,kind,'POST')};
 }
 const {id,version,payload}=input;
 if(!siteId||!payload||typeof payload!=='object'||!Number.isInteger(version)||!/^([a-f0-9]{8}-)([a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id))fail('Invalid site draft.',400);
 if(kind==='joining'&&(!payload.fields||payload.id!==id||resolve(payload.defaults?.site||payload.defaults?.region)!==siteId||
   (payload.trialHandoff&&resolve(payload.trialHandoff.site)!==siteId)))fail('Joining draft site mismatch.');
 const name=String(kind==='joining'?payload.fields['Full Name']?.[0]?.value||payload.trialHandoff?.name||'':payload.name||'').slice(0,160);
 const args=[id,kind,siteId,name,payload,profile.actor];
 const result=version===0?await db.query(`INSERT INTO hr_site_drafts(id,kind,site_id,name,payload,created_by,updated_by)
  VALUES($1,$2,$3,$4,$5,$6,$6) ON CONFLICT DO NOTHING RETURNING ${columns}`,args):
 await db.query(`UPDATE hr_site_drafts SET name=$4,payload=$5,updated_by=$6,updated_at=now(),version=version+1
  WHERE id=$1 AND kind=$2 AND site_id=$3 AND version=$7 AND submitted IS NULL RETURNING ${columns}`,[...args,version]);
 return result.rows[0]||conflict();
}
// Run inside the submission transaction so a rejected form keeps its draft.
export async function finishDraft(db,profile,kind,ref,site,record){
 if(!ref)return;
 if(!permitted(profile,kind,'POST'))fail('HR form permission required.');
 const location=(await locations(db,profile)).resolve(site);
 if(!location)fail('Draft site mismatch.');
 const result=await db.query(`UPDATE hr_site_drafts SET submitted=$1,payload=NULL,updated_at=now(),updated_by=$2,version=version+1
  WHERE id=$3 AND kind=$4 AND site_id=$5 AND version=$6 AND submitted IS NULL RETURNING id`,[record,profile.actor,ref.id,kind,location,ref.version]);
 if(!result.rows.length)conflict();
}
