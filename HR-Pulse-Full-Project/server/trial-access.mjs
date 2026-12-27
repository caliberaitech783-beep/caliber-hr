import {hierarchyTemplates,currentHierarchy,withDriverTrainer,withOfficeHr} from './joining-hierarchy.mjs';
import {siteDisplayName} from './site-names.mjs';
import {assignedSites} from './scope.mjs';
import {withTrialRouting} from './trial-routing.mjs';
import {grantedMenus} from './modules.mjs';
const norm=value=>String(value||'').trim().toLowerCase();
const pulseRoles={'HR Manager':'hr','Driver Trainer':'trainer','PM':'pm','Office HR':'ohr','Regional HR':'rhr','Director':'director'};
export const jayantTrialNames=['Jayant OB','Jayant OC','Jayant OC East','Jayant'];
const aliases={
 'NCL-DUDE':['Dudichua OB East','Dhudhichua OB East','Dudhichua East OC'],'NCL-DUDW':['Dudichua OB West','Dhudhichua OB West','Dudhichua OC'],
 'NCL-JAYANT':jayantTrialNames,'WCL-SASTI':['Sasti OC'],'WCL-MAJRI':['Majri OC'],
 'WCL-DHOPTALA':['Dhoptala OB 2nd','Dhoptala OC (2nd)'],'WCL-GAURI':['Gauri Pauni OB 2nd','Gauri Pauni OC (2nd)'],'WCL-LALPETH':['Lalpeth OB','Lalpeth OC'],
 'CMLL-CO':['Nagpur CO','Nagpur Corporate Office'],'CMLL-HO':['Chandrapur Head Office'],
};
export const trialRoleLabels={hr:'HR Manager',trainer:'Driver Trainer',pm:'Project Manager',ohr:'Office HR — either one',rhr:'HR Manager — either one',director:'Final approval — any one'};
export const trialSiteKeys=t=>[t.code,t.name,...(aliases[t.code]||[])].map(norm);
export function trialSite(site){return hierarchyTemplates.find(t=>trialSiteKeys(t).includes(norm(site)));}
export function assignedTrialSites(profile){
 const assignments=profile.permissions?.hrTrialAssignments;
 if(!Array.isArray(assignments))return undefined;
 if(profile.permissions?.hrAccountStatus&&profile.permissions.hrAccountStatus!=='Active')return [];
 if(assignments.some(assignment=>assignment?.allSites===true))return null;
 const codes=new Set(assignments.flatMap(assignment=>Array.isArray(assignment?.sites)?assignment.sites:[]).map(site=>trialSite(site?.code)||trialSite(site?.name)).filter(Boolean).map(site=>site.code));
 return hierarchyTemplates.filter(site=>codes.has(site.code));
}
export async function trialAccess(db,profile,target){
 const assignments=profile.permissions?.hrTrialAssignments;
 const template=trialSite(target?.site);
 if(Array.isArray(assignments)){
  if(profile.permissions?.hrAccountStatus&&profile.permissions.hrAccountStatus!=='Active'||!template)return {roles:[],overview:false};
  const siteKeys=[template.code,template.name,...(aliases[template.code]||[])].map(norm);
  const scoped=assignments.filter(assignment=>assignment?.allSites===true||Array.isArray(assignment?.sites)&&assignment.sites.some(site=>[site?.code,site?.name].some(value=>siteKeys.includes(norm(value)))));
  return {roles:[...new Set(scoped.map(assignment=>pulseRoles[assignment?.role]).filter(Boolean))],overview:scoped.some(assignment=>assignment?.role==='Trial Admin')};
 }
 const scope=assignedSites(profile),overview=scope===null&&(grantedMenus(profile).has('Master Configuration')||/\badmin(?:istrator)?\b|super/i.test(String(profile.permissions?.adminLevel||profile.assignedRole||'')));
 if(!template)return {roles:[],overview};
 if(scope!==null){
  const keys=[template.code,template.name,...(aliases[template.code]||[])].map(norm);
  if(!scope.some(value=>keys.includes(value)||(template.code==='NCL-JAYANT'&&siteDisplayName(value)==='Jayant OB'))){
   const site=(await db.query("SELECT id::text FROM hr_records WHERE kind='sites' AND code=$1 AND status='ACTIVE'",[template.code])).rows[0];
   if(!site||!scope.includes(site.id))return {roles:[],overview:false};
  }
 }
 const rows=(await db.query("SELECT code,data FROM hr_records WHERE kind='joiningHierarchies' AND status='ACTIVE'")).rows;
 const saved=rows.find(row=>row.code===template.code);
 const data=withTrialRouting(withOfficeHr(withDriverTrainer(currentHierarchy(saved?.data))));
 const actor=norm(profile.actor);
 const roles=actor?Object.entries(trialRoleLabels).filter(([,label])=>data?.steps?.some(step=>step.label===label&&step.approvers?.some(user=>norm(user)===actor))).map(([role])=>role):[];
 return {roles,overview};
}
export async function requireTrialRole(db,profile,role,target){
 const access=await trialAccess(db,profile,target);
 if(!access.roles.includes(role))throw Object.assign(new Error('Only the assigned '+(trialRoleLabels[role]||role)+' for this site may submit or approve.'),{status:403});
 return access;
}
export const trialStageOf=data=>data?.stage==='PART1'?'trainer':data?.pendingRole||'';
/* Everyone on the site's trial route keeps reading a form once it has reached their step, so a later decision
   (a Director's reject, Regional HR's approval) reaches their screen too, not only Site HR's (owner, 21 Nov 2026).
   Office HR therefore also sees forms waiting for the Directors' OTP, because Office HR enters it. */
const trialRouteOrder=['hr','trainer','pm','ohr','rhr','director'];
export const canReadTrial=(access,data)=>{
 if(access.overview||access.roles.includes('hr'))return true;
 if(!access.roles.length)return false;
 if(data?.stage==='CLEARED')return true;
 // A rejected form reached everyone up to the approver who rejected it.
 const reachedRole=data?.stage==='REJECTED'?data?.lastDecision?.reviewer||[...(data?.history||[])].reverse().find(h=>h?.action==='Rejected')?.role||'director':trialStageOf(data);
 const at=trialRouteOrder.indexOf(reachedRole);
 return at>=0&&access.roles.some(role=>{const mine=trialRouteOrder.indexOf(role);return mine>=0&&mine<=at;});
};
