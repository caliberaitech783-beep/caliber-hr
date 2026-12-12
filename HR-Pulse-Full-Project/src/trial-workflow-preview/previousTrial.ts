import {api} from '../api';
import type {TrialMatch} from '../TrialAadhaarHistory';
import {equipment,type Trial} from './records';

export type ExistingEmployee = {code:string;name:string;site:string;status:string};
export type PreviousTrial = {match?:TrialMatch;last?:TrialMatch;employees:ExistingEmployee[];unavailable:boolean};

function fromBrowser(row:Trial,aadhaar:string):TrialMatch[] {
  if (row.aadhaar?.replace(/\D/g,'')!==aadhaar || row.stage==='rejected' || (row.result!=='PASS'&&row.result!=='FAIL')) return [];
  return [{
    formNo:row.formNo,result:row.result,site:row.site,trialDate:row.trialDate,savedAt:row.outcome?.at||row.createdAt,
    equipment:row.outcome?.machine||equipment(row),failureReason:row.outcome?.reason,
    remarks:row.outcome?.remarks,conductedBy:row.outcome?.trainer||row.trialConductedBy,
  }];
}

function dateValue(match:TrialMatch) {
  return Date.parse(match.trialDate)||Date.parse(match.savedAt)||0;
}

export async function findPreviousTrial(aadhaar:string,rows:Trial[],grant:string):Promise<PreviousTrial> {
  const matches=rows.flatMap(row=>fromBrowser(row,aadhaar));
  let unavailable=false,employees:ExistingEmployee[]=[];
  try {
    const result=await api<{matches:TrialMatch[];employees?:ExistingEmployee[]}>(grant,'telegram/trial-history','POST',{aadhaar});
    employees=result.employees||[];
    matches.push(...result.matches.filter(match=>match.result==='PASS'||match.result==='FAIL'));
  } catch {
    unavailable=true;
  }
  const last=[...matches].sort((left,right)=>dateValue(right)-dateValue(left))[0];
  // A recorded pass takes priority, as in the existing duplicate-trial check.
  matches.sort((left,right)=>Number(right.result==='PASS')-Number(left.result==='PASS')||dateValue(right)-dateValue(left));
  return {match:matches[0],last,employees,unavailable};
}
