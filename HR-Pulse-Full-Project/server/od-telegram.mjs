/* OD approval messages on the Caliber Leave Request bot.
   Only the approvers of the current stage receive actionable buttons. */
const showDate=value=>value?new Intl.DateTimeFormat('en-GB',{day:'2-digit',month:'short',year:'numeric',timeZone:'Asia/Kolkata'}).format(new Date(value)):'Not available';
const shortRole=step=>String(step?.label||'Approver').replace(/ — .*/, '');

/* OD alone moves to the unified CMLLHRBOT. Other workflows keep selecting their existing bots. */
export const odDeliveryBot=(cmllHrBotActive,fallback='leave-request')=>cmllHrBotActive?'mt':fallback;

export const odMarkup=(approvalId,stage)=>({inline_keyboard:[[
 {text:'✅ Approve',callback_data:`od:${approvalId}:${stage}:approve`},
 {text:'❌ Reject',callback_data:`od:${approvalId}:${stage}:reject`}
]]});

export function parseOdCallback(value){
 const match=String(value||'').match(/^od:([a-fA-F0-9-]{36}):(\d+):(approve|reject)$/);
 return match?{id:match[1],stage:Number(match[2]),approve:match[3]==='approve'}:null;
}

export function odMessage(record,status,details={}){
 const data=record?.data||{};
 const heading={SUBMITTED:'📍 OD REQUEST — APPROVAL NEEDED',PENDING:'📍 OD REQUEST — APPROVAL NEEDED',APPROVED:'✅ OD REQUEST APPROVED',REJECTED:'❌ OD REQUEST REJECTED'}[status]||'📍 OD REQUEST UPDATE';
 const lines=[heading,'',`🏢 Site: ${details.siteName||'Not available'}`,`🆔 Request ID: ${record?.code||'-'}`,`👤 Employee: ${data.employeeName||record?.name||'-'}`,`📅 OD Dates: ${showDate(data.outDutyDate)} to ${showDate(data.toDate||data.outDutyDate)}`,`📌 Purpose: ${data.purpose||'-'}`,`📍 Place: ${data.visitLocation||'-'}`];
 if(details.actor)lines.push('',`${status==='REJECTED'?'❌ Rejected':'✅ Approved'} by: ${details.name||details.actor}`);
 if(status==='SUBMITTED'||status==='PENDING')lines.push('',`⏳ Your approval is required as ${details.nextRole||'approver'}.`);
 if(status==='REJECTED'&&details.comments)lines.push(`📝 Reason: ${details.comments}`);
 lines.push('',`📊 Status: ${status}`);
 return lines.join('\n');
}

export async function queueOdStep(db,queue,{key,approvalId,record,steps,stage,siteName,sender,bot,decision={}}){
 const step=steps[stage];if(!step)return [];
 const recipients=[...new Set((step.approvers||[]).map(x=>String(x).trim().toLowerCase()).filter(x=>x&&x!==String(sender||'').trim().toLowerCase()))];
 await queue(db,key,recipients,odMessage(record,stage?'PENDING':'SUBMITTED',{siteName,nextRole:shortRole(step),...decision}),bot,odMarkup(approvalId,stage));
 return recipients;
}
