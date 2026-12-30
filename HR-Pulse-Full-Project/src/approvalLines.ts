import {siteDisplayName} from './siteNames';
import {DOCS} from './trial-workflow-preview/records';

/* The lines of the approvals pop-up (AdditionApprovalPopup.tsx): an employee addition or a vehicle trial form, read into one shape. */
export type Step={stage:number;label:string;approvers:string[];otp?:boolean;otpBy?:string[]};
export type AdditionApproval={id:string;code:string;name:string;kind:string;state:string;stage:number;version:number;approvers:string[];requested_by:string;approval_steps?:Step[];designation?:string;data:Record<string,unknown>;history?:{at?:string}[];created_at?:string};
export type TrialRole='trainer'|'pm'|'ohr'|'rhr'|'director';
export type WaitingTrial={formNo:string;role:TrialRole;site:string;department:string;batchId:string;fields:Record<string,string>;docs:Record<string,unknown>;since:string;sentBy?:string;trainers?:string[]};
/** e = new employee, o = waiting for the Directors' OTP, r = trial result to give, t = trial form to approve. */
export type Tab='e'|'o'|'r'|'t';
export type Line={key:string;tab:Tab;id:string;code:string;name:string;department:string;designation:string;vehicle:string;experience:string;reference:string;referenceType:string;site:string;sentBy:string;since:string;days:number;
 /** the route, and the place in it that waits now */
 steps:string[];at:number;
 /** what the login is for this line, and what an approval leads to */
 me:string;next:string;
 version:number;role?:TrialRole;trainers:string[];job:[string,string][];personal:[string,string][];papers:string[]};

export const roleTitle=(label='')=>label==='HR Manager'?'Site HR':label==='Project Manager'?'PM / HOD':/^Office HR/.test(label)?'Office HR':label==='HR Manager — either one'?'Regional HR':label==='Final approval — any one'?'Directors (final)':/^Directors — approve by OTP/.test(label)?'Directors (OTP)':label.replace(/ — .*/,'');
const stepsOf=(row:AdditionApproval):Step[]=>row.approval_steps?.length?row.approval_steps:row.approvers.map(actor=>({stage:1,label:'Approval',approvers:[actor]}));
/* At the Directors' OTP step it is Regional HR's turn (they enter the OTP); a Director approves or rejects there directly. */
export const otpTurn=(row:AdditionApproval,actor:string)=>row.kind==='employees'&&row.state==='PENDING'&&!!stepsOf(row)[row.stage]?.otp&&!!stepsOf(row)[row.stage]?.otpBy?.includes(actor);
const approverTurn=(row:AdditionApproval,actor:string)=>row.kind==='employees'&&row.state==='PENDING'&&row.requested_by!==actor&&!!stepsOf(row)[row.stage]?.approvers.includes(actor);
export const myTurn=(row:AdditionApproval,actor:string)=>otpTurn(row,actor)||approverTurn(row,actor);

const TRIAL_STEPS=['Site HR','Driver Trainer','PM / HOD','Office HR','Regional HR','Directors'];
const TRIAL_AT:Record<TrialRole,number>={trainer:1,pm:2,ohr:3,rhr:4,director:5};
/* The documents of the joining form (EmployeeLocation.tsx); the form keeps the file name of each one uploaded. */
const PAPERS=['Candidate photo','Aadhaar (masked display)','Police verification','Self declaration form','PAN','Education certificates','Previous employment / experience proof','Bank proof / cancelled cheque','Second bank passbook / cancelled cheque','UAN / PF details','ESIC details','VTC certificate','Medical fitness certificate','Driving licence','Driving licence check consent','Operator competency certificate','Address proof'];
const text=(value:unknown)=>typeof value==='string'||typeof value==='number'?String(value).trim():'';
const indianDate=(value:string)=>/^\d{4}-\d{2}-\d{2}/.test(value)?value.slice(0,10).split('-').reverse().join('-'):value;
const istDay=(time:number)=>Math.floor((time+5.5*3600_000)/86400_000);
const daysSince=(at:string)=>{const time=new Date(at).getTime();return Number.isFinite(time)?Math.max(0,istDay(Date.now())-istDay(time)):0;};

export function employeeLine(row:AdditionApproval,actor:string):Line{
 const office=(row.data?.officeData||{}) as Record<string,unknown>,f=(key:string)=>text(office[key]),steps=stepsOf(row),titles=steps.map(step=>roleTitle(step.label));
 const before=titles[0]==='Site HR'?0:1;   /* Site HR sent it: shown as the first, finished step */
 const since=row.history?.at(-1)?.at||row.created_at||'',direct=approverTurn(row,actor),next=steps[row.stage+1];
 return {key:`${row.id}:${row.stage}`,tab:direct?'e':'o',id:row.id,code:row.code,name:row.name,department:f('Department *')||f('Department'),designation:row.designation||f('Designation *'),vehicle:'',experience:'',
  reference:f('Reference Name'),referenceType:f('Reference Type'),site:siteDisplayName(text(row.data?.siteId).replace(/^[^·]*·\s*/,'')),sentBy:row.requested_by,since,days:daysSince(since),
  steps:before?['Site HR',...titles]:titles,at:row.stage+before,me:direct?titles[row.stage]||'':'Regional HR',next:next?`goes to ${roleTitle(next.label)}`:'the employee becomes Active',version:row.version,trainers:[],
  job:[['Joining date',indianDate(f('Joining Date *'))],['Reporting to',f('Reporting To')],['Employment type',f('Employment Type')]],
  personal:[['Father / spouse name',f('Father / Spouse Name *')],['Date of birth',indianDate(f('Date of Birth'))],['Mobile',f('Mobile *')],['Address',f('Present Address')]],
  papers:PAPERS.filter(name=>f(name))};
}

export function trialLine(row:WaitingTrial):Line{
 const f=(key:string)=>text(row.fields?.[key]),at=TRIAL_AT[row.role],since=row.since||'';
 return {key:`t:${row.formNo}:${row.role}`,tab:row.role==='trainer'?'r':'t',id:row.formNo,code:row.formNo,name:f('Name of candidate')||row.formNo,department:row.department,designation:f('If PASS – recommended for')||f('Post applied for'),
  vehicle:f('Machine')||f('Vehicle / equipment for trial'),experience:f('Total experience (years)'),reference:f('Referred by'),referenceType:'',site:siteDisplayName(row.site),sentBy:row.sentBy||'',since,days:daysSince(since),
  steps:TRIAL_STEPS,at,me:TRIAL_STEPS[at],next:row.role==='director'?'the candidate is cleared and Site HR fills the joining form':`goes to ${TRIAL_STEPS[at+1]}`,version:0,role:row.role,trainers:row.trainers||[],
  job:[['Trial date',indianDate(f('Trial date & time'))],['Trial result',f('Result')],['Trial by',f('Trial conducted by')||f('Examiner name')],['Trainers said',f('Trainer votes')],['Previous employer',f('Previous employer')],['Batch',row.batchId]],
  personal:[["Father's name",f("Father's name")],['Date of birth / age',indianDate(f('Date of birth / Age'))],['Mobile',f('Mobile no.')],['Address',f('Address')]],
  papers:DOCS.filter(([key])=>row.docs?.[key]==='Yes').map(([,label])=>label)};
}
