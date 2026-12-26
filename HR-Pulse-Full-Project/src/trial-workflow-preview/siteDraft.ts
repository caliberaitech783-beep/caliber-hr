import type {TrialChecklistDocuments} from '../trialHandoff';
import type {DrivingLicenceClass} from './records';
import {siteDisplayName} from '../siteNames';
import type {TrialDraft} from '../TrialForm';

export type TrialEntry={
 name:string;values:Record<string,string>;checks:string[];locks:Record<string,string>;
 photo:string;classes:DrivingLicenceClass[];tr:string;nt:string;documents:TrialChecklistDocuments;
 legacy?:TrialDraft;
};
export function browserEntries(site:string):TrialEntry[]{
 // The retired form did not store the login. Only offer matching site drafts for explicit review.
 try{
  const drafts:TrialDraft[]=JSON.parse(localStorage.getItem('hrPulse.trialForm.drafts')||'[]');
  return drafts.filter(d=>d.site&&siteDisplayName(d.site)===siteDisplayName(site)).map(legacy=>{
   const v=legacy.values;
   const values={f_name:v['Name of candidate']||legacy.name,f_father:v["Father's name"],f_mobile:v['Mobile no.'],
    f_address:v.Address,f_aadhaar:v['Aadhaar no.'],f_dl:v['Driving licence no.'],f_exp:v['Total experience (years)'],
    f_prev:v['Previous employer'],f_ref:v['Referred by'],f_trial:v['Trial date & time'],f_conducted:v['Trial conducted by'],
    f_dob:(v['Date of birth / Age']||'').replace(/^(\d\d)\/(\d\d)\/(\d{4}).*$/,'$3-$2-$1')};
   const checks=Object.keys(legacy.checks||{}).filter(k=>legacy.checks[k]).map(k=>k.replace('Post applied for|','f_post|').replace('Vehicle / equipment for trial|','f_vehicle|'));
   return {legacy,name:values.f_name,values,checks,locks:{},photo:legacy.photo,classes:[],tr:'',nt:'',documents:{}};
  });
 }catch{return [];}
}
