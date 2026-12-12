// Whose offices a login sees on the Dashboard (owner, 12 Dec 2026): Office HR and Site HR their own office alone;
// Regional HR and the Directors every site and office together. Every other HR login keeps its Pulse sites.
import {canRead,selfOnly} from './modules.mjs';
import {siteIds} from './scope.mjs';
import {isProjectManager} from './pm-access.mjs';
import {SITE_STAFF_DIRECTORS,SITE_STAFF_REGIONAL_HR,REGIONAL_HR_LABEL,SITE_HR_LABEL} from './site-staff-routing.mjs';
import {OFFICE_SITES} from './office-staff-routing.mjs';

const fail=(message,status=400)=>{throw Object.assign(new Error(message),{status});};
const lower=value=>String(value||'').trim().toLowerCase();
const OWN_OFFICE_LABELS=new Set([SITE_HR_LABEL,'Office HR — either one','HR Executive']);

export const seesEveryOffice=actor=>[...SITE_STAFF_DIRECTORS,...SITE_STAFF_REGIONAL_HR].some(item=>item.username===lower(actor));

/** The site codes where this login is the Site HR or Office HR, from Approval Master › Hierarchy. */
export function ownOfficeCodes(actor,hierarchies){
  const me=lower(actor),codes=new Set();
  for(const [code,office] of Object.entries(OFFICE_SITES)){
    const saved=hierarchies.find(row=>row.code===code);
    const executive=(saved?.data?.steps||[]).find(step=>step.label==='HR Executive');
    const officeHr=executive?.approvers?.length?executive.approvers:office.defaultOfficeHr;
    if(officeHr.some(name=>lower(name)===me))codes.add(code);
  }
  for(const row of hierarchies){
    // At the two offices "HR Manager" is the Regional HR, not the office's own HR.
    const steps=[...(row.data?.steps||[]),...(row.data?.officeSteps||[])];
    for(const step of steps){
      if(!OWN_OFFICE_LABELS.has(step.label)||step.label===REGIONAL_HR_LABEL)continue;
      if(OFFICE_SITES[row.code]&&step.label===SITE_HR_LABEL)continue;
      if((step.approvers||[]).some(name=>lower(name)===me))codes.add(row.code);
    }
  }
  return [...codes];
}

/** {all, ids}: ids is null when every office is shown. */
export async function dashboardScope(db,profile){
  if(!canRead(profile,'employees'))fail('Employee Master access is required',403);
  if(selfOnly(profile)||isProjectManager(profile))fail('This dashboard is for HR logins',403);
  if(seesEveryOffice(profile.actor))return {all:true,ids:null};
  const allowed=await siteIds(db,profile);
  const hierarchies=(await db.query("SELECT code,data FROM hr_records WHERE kind='joiningHierarchies' AND status='ACTIVE'")).rows;
  const codes=ownOfficeCodes(profile.actor,hierarchies);
  if(!codes.length)return {all:allowed===null,ids:allowed};
  const own=(await db.query("SELECT id::text AS id FROM hr_records WHERE kind='sites' AND code=ANY($1)",[codes])).rows.map(row=>row.id);
  return {all:false,ids:allowed===null?own:own.filter(id=>allowed.map(String).includes(id))};
}
