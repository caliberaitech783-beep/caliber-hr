import {isHrStaff} from './hr-staff-access.mjs';
import {trainerOnly} from './login-types.mjs';
import {grantedMenus} from './modules.mjs';
import {assignedSites,isAllSiteAdmin} from './scope.mjs';
import {assignedTrialSites,trialSite} from './trial-access.mjs';
import {siteDisplayName} from './site-names.mjs';
import {keyOf,meets} from './user-access-catalog.mjs';

// A site-wide reader gets no role on the trial or joining approval route.
export function formHr(profile,form,need='view'){
 const p=profile.permissions;
 if(!profile.actor||!isHrStaff(profile)||!grantedMenus(profile).has('Employee Master')
    ||(profile.loginType?profile.loginType!=='hr':trainerOnly(profile))
    ||(p.hrAccountStatus&&p.hrAccountStatus!=='Active'))return false;
 return !profile.userAccess||meets(profile.userAccess.cells?.[keyOf('Employee Master',form)],need);
}
export const trialReader=p=>formHr(p,'Trial Form');
export const joiningReader=p=>formHr(p,'Employee Management');
export const joiningEditor=p=>trialReader(p)&&formHr(p,'Employee Management','edit');

const key=value=>siteDisplayName(trialSite(value)?.code||value).trim().toLowerCase();
export function formScope(profile){
 const scope=assignedSites(profile);
 if(scope!==null||profile.permissions.site||isAllSiteAdmin(profile))return scope;
 // Keep assignment-only logins scoped even without an explicit Pulse location.
 if(profile.permissions.hrTrialAssignments?.length)return assignedTrialSites(profile)?.map(s=>s.code.toLowerCase())??null;
 return null;
}
export async function formLocations(db,profile){
 const scope=formScope(profile);
 if(scope===null)return {ids:null,includes:site=>!!trialSite(site)};
 const keys=new Set(scope.map(key));
 const {rows}=await db.query("SELECT id::text,code,name FROM hr_records WHERE kind='sites'");
 const sites=rows.filter(r=>[r.id,r.code,r.name].some(v=>keys.has(key(v))));
 for(const row of sites)keys.add(key(row.code));
 return {ids:sites.map(r=>r.id),includes:site=>!!trialSite(site)&&keys.has(key(site))};
}
export async function mayReadTrial(db,profile,site){
 if(!trialReader(profile)||!trialSite(site))return false;
 return (await formLocations(db,profile)).includes(site);
}
