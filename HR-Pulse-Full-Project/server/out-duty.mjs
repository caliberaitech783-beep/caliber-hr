export const nclApprovalSite=(code,type)=>type==='site'&&['NCL-JAYANT','NCL-DUDW','NCL-DUDE'].includes(code);
export function odApprovalWorkflow(flow,department=''){
 // Existing sites switch only when HR saves the new assignments.
 if(nclApprovalSite(flow?.siteCode,flow?.type)&&flow.nclRoute)return {id:null,data:{steps:nclApprovalSteps(flow)}};
 return departmentWorkflow(flow,department);
}

export function nclApprovalSteps(flow){
  const steps=[['Project Manager',flow.pm],['Office HR',flow.officeHr],['Regional HR',flow.regionalHr]].map(([role,list],i)=>({
   stage:i+1,label:role+(i===2?' — final approval, any one':' — any one'),approvers:String(list||'').split(',').filter(Boolean)
  }));
  if(steps.some(step=>!step.approvers.length))throw Object.assign(new Error('Complete the NCL approval assignments before submitting.'),{status:409});
  return steps;
 }

export function departmentWorkflow(flow,department=''){
 if(!flow?.hods||!Object.keys(flow.hods).length)return {id:null,data:{steps:[{stage:1,label:'HOD',approvers:['apurvakopulwar']},{stage:2,label:'Regional HR',approvers:['mayuriumate']}]}};
 const key=Object.keys(flow.hods).find(k=>k.toLowerCase()===String(department||'').trim().toLowerCase()),hod=key?flow.hods[key]:flow.hods['*'];
 if(!hod)throw Object.assign(new Error(`Configure the HOD (concerned) for the ${department||"employee's"} department in Approval Master › OD before submitting an OD request.`),{status:409});
 const users=v=>String(v||'').split(',').map(x=>x.trim().toLowerCase()).filter(Boolean);
 return {id:null,data:{steps:[{stage:1,label:'HOD (concerned) — any one',approvers:users(hod)},{stage:2,label:'Regional HR — final approval, any one',approvers:users(flow.regionalHr)}]}};
}
