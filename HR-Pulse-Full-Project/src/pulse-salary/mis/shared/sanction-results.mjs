// Who is told that a critical OTP was sanctioned (owner, 5 Dec 2026): "once sanctioned all the RHR and Rohit should get the
// result of the message like the attached ... they will be informed that the task is completed, information, and also the
// message should reach their respective HR head also as information the work is done, but OTP to Mohit and Manish only";
// HR head = both the Site HR and the Office HR of the site. Design: docs/superpowers/specs/2026-12-05-critical-otp-results-design.md.
// The critical OTPs: Absent → Present on the Final Attendance Roster (one person or many), HR Pulse's Absent → Present,
// PH Master, the Mess exemption list and the No-PH list.
// The result (a PDF on the MIS Telegram bot, one per person and sanction) goes to:
//   - the OTP people (Mohit Chadda, Manish Chadda) and Rohit Karade, always, even when one of them asked;
//   - for each site the sanction touches: its Site HR (Level 1) and Office HR (Level 2), only from Masters lines that name
//     the site (never an "All sites" or region line, so nobody gets another site's result), and its RHR (Level 3, the
//     region lines included, as RHRs are set by region) on Masters › Attendance Approval (Trip Cards).
// The person who asked is left out (the screen tells them), unless they are one of the three named people.
// Not Rahul Chadda, not Level 4. A result that cannot be sent never undoes the sanction.
import {REGION_DATA} from './region-scope.mjs';
import {ALL_SITES,approversFor,siteKey} from './attendance-approval.mjs';
import {CORRECTION_OTP_LOGINS,CORRECTION_OTP_NAME,otpPeopleNames} from './roster-correction.mjs';
import {holidayScopeLabel} from './ph-master.mjs';
import {formatDisplayDateTime} from './date-time-format.mjs';

export const SANCTION_RESULT_ALSO_LOGINS=Object.freeze(['rohitkarade']);
export const SANCTION_RESULT_NAMED_LOGINS=Object.freeze([...CORRECTION_OTP_LOGINS,...SANCTION_RESULT_ALSO_LOGINS]);
const lower=value=>String(value||'').trim().toLowerCase();
const ALL=REGION_DATA.flatMap(region=>region.sites);

// A PH Master scope ('*', a region code or a site) → the sites it covers.
export function sitesOfScope(scope){
 const raw=String(scope||'').trim();
 if(!raw)return [];
 if(raw===ALL_SITES)return [...ALL];
 const region=REGION_DATA.find(r=>r.code.toLowerCase()===raw.toLowerCase());
 if(region)return [...region.sites];
 return [ALL.find(site=>siteKey(site)===siteKey(raw))||raw];
}

// approvers: [{level,scope,login}] from Masters; sites: the sites the sanction touches; askedBy: the login that asked.
// siteHr false: not the Site HR (Level 1); the salary re-run's result goes to Office HR and RHR only (owner, 5 Dec 2026).
export function sanctionResultLogins(approvers,sites,{askedBy='',siteHr=true}={}){
 const list=Array.isArray(approvers)?approvers:[],out=new Set(SANCTION_RESULT_NAMED_LOGINS),levels=siteHr?[1,2]:[2];
 for(const site of [...new Set((sites||[]).filter(Boolean))]){
  for(const a of list)if(levels.includes(Number(a.level))&&a.scope!==ALL_SITES&&siteKey(a.scope)===siteKey(site))out.add(lower(a.login));
  for(const login of approversFor(list,site,3))out.add(login);
 }
 const asker=lower(askedBy);
 if(asker&&!SANCTION_RESULT_NAMED_LOGINS.includes(asker))out.delete(asker);
 out.delete('');
 return [...out];
}

const text=value=>String(value??'').trim();
const dmy=date=>{const d=text(date).slice(0,10);return /^\d{4}-\d{2}-\d{2}$/.test(d)?`${d.slice(8,10)}-${d.slice(5,7)}-${d.slice(0,4)}`:d;};
// Who sanctioned, from the logins the OTP went to: 'Mohit Chadda / Manish Chadda' (an older request: 'Mohit Chadda').
export const sanctionedByOf=sentTo=>otpPeopleNames(sentTo)||CORRECTION_OTP_NAME;
// 2026-12-05-0704: the India date and time of the sanction, for a file name.
export function sanctionStamp(at){
 const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date(at));
 const part=type=>parts.find(p=>p.type===type)?.value||'';
 return `${part('year')}-${part('month')}-${part('day')}-${part('hour')}${part('minute')}`;
}
const slug=value=>text(value).replace(/[^A-Za-z0-9]+/g,'-').replace(/^-|-$/g,'');

// row: a used request of mis_ph_master_requests; holidays: what the OTP put in (or took out of) the calendar [{date,scope}].
export function holidayResultRecord(row,holidays=[]){
 const lines=(holidays.length?holidays:row.items||[]).map(h=>({date:dmy(h.date),scope:h.scope,scopeLabel:holidayScopeLabel(h.scope),sites:sitesOfScope(h.scope)}));
 return {kind:'ph-master',requestId:row.id,action:row.action,name:text(row.name),reason:text(row.reason),holidays:lines,sites:[...new Set(lines.flatMap(h=>h.sites))],
  askedBy:row.requested_name||row.requested_by,askedLogin:row.requested_by,askedAt:row.requested_at,sentTo:[...(row.sent_to||[])],enteredBy:text(row.used_by),
  sanctionedAt:row.used_at,sanctionedBy:sanctionedByOf(row.sent_to)};
}
// Absent → Present: rows of mis_roster_day_corrections made live by one OTP (source 'Final Attendance Roster'), or the
// used mis_hr_attendance_changes row (source 'HR Pulse attendance change', with its shift and duty times).
export function correctionResultRecord({requestId,source,site,items,askedBy,askedLogin,askedAt,sentTo,enteredBy,sanctionedAt}){
 const list=(items||[]).map(item=>({date:dmy(item.date),shift:text(item.shift),employeeId:text(item.employeeId),name:text(item.name),times:text(item.times),reason:text(item.reason),remark:text(item.remark)}))
  .sort((a,b)=>a.date.split('-').reverse().join('').localeCompare(b.date.split('-').reverse().join(''))||a.employeeId.localeCompare(b.employeeId,undefined,{numeric:true}));
 return {kind:'absent-to-present',requestId,source,site:text(site),items:list,reasons:[...new Set(list.map(i=>i.reason).filter(Boolean))],remarks:[...new Set(list.map(i=>i.remark).filter(Boolean))],
  askedBy:askedBy||askedLogin,askedLogin,askedAt,sentTo:[...(sentTo||[])],enteredBy:text(enteredBy),sanctionedAt,sanctionedBy:sanctionedByOf(sentTo)};
}
export const holidayResultFileName=record=>`PH-Master-${slug(record.name)}-${record.action==='remove'?'removed':'added'}-${sanctionStamp(record.sanctionedAt)}.pdf`;
export const correctionResultFileName=record=>`Absent-to-Present-${slug(record.site)}-${sanctionStamp(record.sanctionedAt)}.pdf`;
// The Telegram caption of the result PDF (at most 1024 letters).
export function holidayResultCaption(record){
 const shown=record.holidays.slice(0,6).map(h=>`${h.date} · ${h.scopeLabel}`),more=record.holidays.length-shown.length;
 return [`Pulse-II PH Master · holiday ${record.action==='remove'?'removed':'added'}`,`${record.name}`,...shown,...(more>0?[`… and ${more} more`]:[]),
  `Sanctioned by the OTP of ${record.sanctionedBy} on ${formatDisplayDateTime(record.sanctionedAt)}`,`Asked by ${record.askedBy}`,'For information: the work is done.'].join('\n').slice(0,1024);
}
export function correctionResultCaption(record){
 const n=record.items.length,shown=record.items.slice(0,5).map(i=>`${i.date} · ${i.employeeId} ${i.name}`.trim()),more=n-shown.length;
 return [`Pulse-II Absent → Present · ${record.site}`,`${n} day${n===1?'':'s'} made Present (${record.source})`,...shown,...(more>0?[`… and ${more} more`]:[]),
  `Sanctioned by the OTP of ${record.sanctionedBy} on ${formatDisplayDateTime(record.sanctionedAt)}`,`Asked by ${record.askedBy}`,'For information: the work is done.'].join('\n').slice(0,1024);
}
