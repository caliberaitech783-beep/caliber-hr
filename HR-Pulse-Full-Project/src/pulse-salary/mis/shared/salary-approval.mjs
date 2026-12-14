// Salary approval, payroll steps 4, 9 and 10 (owner, 28 Nov 2026, from his payroll deck). Phase 3 of payroll.
//
// Step 4: the saved salary sheet passes Office HR → RHR → Director before it is paid. One trail: each step is kept
//   with the time and the user's name. Any level can send the sheet back with a remark. Nothing changes after approval;
//   a change needs the approval again.
// Step 9: RHR reviews every employee and holds only the exceptions. Each hold needs a remark. "Only a Director can
//   release it, by OTP." RHR saves once: every salary not on hold passes to the Director.
// Step 10: the Director sees the same sheet with RHR's holds and remarks, may hold more salaries or release a hold
//   ("Each release needs an OTP"), and approves: every salary not on hold passes for payment.
//
// Pure rules; the tables and routes are server/routes/salary-approval.mjs, the screen src/salary-approval.jsx.
import {approversFor} from './attendance-approval.mjs';
import {monthLabel} from './final-roster.mjs';

// The status of a saved calculation (mis_salary_runs.status) and who has the sheet.
export const STAGE=Object.freeze({saved:'With RHR for review',returned:'Sent back to Office HR',rhr_passed:'With the Director for approval',approved:'Approved for payment'});
// Office HR may change the entries and save again only while the sheet has not passed RHR, or after it came back.
export const OFFICE_MAY_SAVE=Object.freeze(['saved','returned']);
export const HOLD_REMARK_MIN=5;
export const REASON_MIN=10;
export const HOLD_ROLES=Object.freeze(['RHR','Director']);
export const TRAIL=Object.freeze({saved:'Salary calculation saved for approval',held:'Salary put on hold','hold-removed':'Hold taken off by the one who placed it','release-asked':'Director OTP asked to release a hold',
 released:'Hold released with a Director\'s OTP','rhr-passed':'Reviewed by RHR and passed to the Director','sent-back':'Sheet sent back',approved:'Approved by the Director','reopen-asked':'Director OTP asked to open the approved sheet again',
 reopened:'Approved sheet opened again with a Director\'s OTP','auto-held':'Put on hold by the system at approval: no bank details','ledger-release-asked':'Director OTP asked to release a held salary from the hold salary ledger',
 'ledger-released':'Held salary released from the hold salary ledger with a Director\'s OTP','bank-exported':'Bank file exported by Finance','bank-downloaded':'Bank file downloaded again by Finance','re-run':'Replaced by the re-run of the month (OTP of Mohit / Manish Chadda)','re-run-kept':'Checked by the re-run of the month: no change (OTP of Mohit / Manish Chadda)',
 're-run-reopened':'Approved sheet taken back by the re-run of the month\'s salary (OTP of Mohit / Manish Chadda)'});
// Finance is not an attendance approver: its logins are kept in their own list (mis_salary_finance), as this level.
export const FINANCE_LEVEL=5;
// Owner, 29 Nov 2026: a passing salary with no bank account no. or IFSC is put on hold by the system when the Director
// approves ("Hold them automatically"), with this remark, and waits in the hold salary ledger.
export const NO_BANK_REMARK='No bank details';
// Owner, 12 Dec 2026: the salary of a trial candidate (HR Pulse, passed by the Driver Trainer, not yet approved by
// the Directors) is put on hold by the system when the Director approves the sheet, and waits in the same ledger.
export const TRIAL_REMARK='Trial - not approved yet';
export const trialLines=(lines,holds,numbers)=>{
 const held=new Set((holds||[]).map(hold=>String(hold.number)));
 return (lines||[]).filter(line=>numbers.has(String(line.number))&&!held.has(String(line.number)));
};
export const lineHasBank=line=>Boolean(String(line?.accountNo||'').trim()&&String(line?.ifsc||'').trim());

const lower=value=>String(value||'').trim().toLowerCase();
const text=(value,max=300)=>String(value??'').replace(/[\u0000-\u001f\u007f]+/g,' ').replace(/\s+/g,' ').trim().slice(0,max);
const rupees=value=>'₹'+Math.round(Number(value)||0).toLocaleString('en-IN');

// The salary roles of a login at a site, from Masters › Attendance Approval (Trip Cards): Office HR (Level 2) prepares, RHR (Level 3)
// reviews, a Director (Level 4) approves. An MIS administrator prepares and reads, and never reviews or approves:
// "It is only up to the director" (owner, 28 Nov 2026, on unlocking a salary roster).
// Finance (step 4: "Finance Dept receives bank sheet only") is a login an MIS administrator names for the site on
// Salary Processing › Bank file. It gives no view of the salary: only the bank files (shared/salary-bank.mjs).
// Owner, 1 Dec 2026 (HR Pulse › Payroll Management › Salary Hold): these Pulse logins are the RHR and the Directors of
// the salary sheet at every location, on top of Levels 3 and 4 of Masters › Attendance Approval (Trip Cards).
export const NAMED_RHR=Object.freeze(['vinodpinjarkar','viratsingh','rohitkarade']);
export const NAMED_DIRECTORS=Object.freeze(['mohitchadda','manishchadda','rahulchadda']);
export const SALARY_HOLD_LOGINS=Object.freeze([...NAMED_RHR,...NAMED_DIRECTORS]);
// The Directors of a location: Level 4 there, and the named Directors.
export const salaryDirectors=(list,site)=>[...new Set([...approversFor(list,site,4),...NAMED_DIRECTORS])];
export function salaryRole(list,login,site,administrator=false,financeList=[]){
 const who=lower(login),has=level=>Boolean(who)&&approversFor(list,site,level).includes(who);
 const officeHr=has(2),rhr=has(3)||NAMED_RHR.includes(who),director=has(4)||NAMED_DIRECTORS.includes(who),admin=Boolean(administrator);
 const finance=Boolean(who)&&approversFor(financeList,site,FINANCE_LEVEL).includes(who);
 return {officeHr,rhr,director,administrator:admin,finance,view:admin||officeHr||rhr||director,prepare:admin||officeHr};
}
// The passing salaries (not on hold) the bank file could not pay: no account no. or IFSC on the saved sheet.
export const noBankLines=(lines,holds)=>{
 const held=new Set((holds||[]).map(hold=>String(hold.number)));
 return (lines||[]).filter(line=>!held.has(String(line.number))&&!lineHasBank(line));
};

// What the reviewer sees of one salary line: the deck's columns, no salary breakup.
export const reviewLine=line=>({employeeId:line.employeeId,number:String(line.number),name:line.name,designation:line.designation||'',schemeLabel:line.schemeLabel||'',payableDays:line.payableDays,
 gross:Number(line.gross)||0,deductions:Number(line.deductions)||0,net:Number(line.net)||0,exGratia:Number(line.exGratia)||0,toPay:Number(line.toPay)||0,bankProblem:line.bankProblem||''});
const sum=(rows,key)=>rows.reduce((total,row)=>total+(Number(row[key])||0),0);
export const subTotal=rows=>({gross:sum(rows,'gross'),deductions:sum(rows,'deductions'),net:sum(rows,'net'),exGratia:sum(rows,'exGratia'),toPay:sum(rows,'toPay')});
// lines: the saved calculation's lines; holds: the standing holds [{number,remark,role,by,at,fixed}].
// → the sheet with each person's hold, and the deck's summary: reviewed, on hold with its amount, passing with its amount.
export function reviewSheet(lines,holds){
 const holdOf=new Map((holds||[]).map(hold=>[String(hold.number),hold]));
 const rows=(lines||[]).map(line=>{const row=reviewLine(line);return {...row,hold:holdOf.get(row.number)||null};});
 const held=rows.filter(row=>row.hold),passing=rows.filter(row=>!row.hold);
 return {rows,summary:{employees:rows.length,onHold:held.length,holdAmount:sum(held,'toPay'),passing:passing.length,passAmount:sum(passing,'toPay'),passNet:sum(passing,'net'),
  heldByRhr:held.filter(row=>row.hold.role==='RHR').length,heldByDirector:held.filter(row=>row.hold.role==='Director').length,noBank:passing.filter(row=>row.bankProblem).length}};
}

// Whose turn it is: RHR while the sheet is saved, the Director once RHR has passed it.
export const turnOf=status=>status==='saved'?'RHR':status==='rhr_passed'?'Director':'';
export const hasTurn=(status,role)=>(status==='saved'&&Boolean(role?.rhr))||(status==='rhr_passed'&&Boolean(role?.director));
const notYourTurn=status=>status==='saved'?'This sheet is with RHR for review. Only the RHR of the location (Level 3 on Masters › Attendance Approval (Trip Cards)) acts on it now.'
 :status==='rhr_passed'?'This sheet is with the Director for approval. Only a Director of the location (Level 4 on Masters › Attendance Approval (Trip Cards)) acts on it now.'
 :status==='returned'?'This sheet was sent back to Office HR. It comes for review again once Office HR saves the calculation.'
 :status==='approved'?'This sheet is approved for payment. Nothing changes after approval; a Director opens it again with an OTP.':'This salary calculation cannot be reviewed.';

// A hold: by the level whose turn it is, on a person of the sheet, with a remark, once per person.
export function holdRefusal({status,role,remark,onSheet,held}){
 if(!hasTurn(status,role))return notYourTurn(status);
 if(!onSheet)return 'This employee is not on the salary sheet.';
 if(held)return 'This salary is already on hold.';
 if(text(remark).length<HOLD_REMARK_MIN)return `Write the hold remark (at least ${HOLD_REMARK_MIN} letters), e.g. Attendance query, Docs pending.`;
 return '';
}
// Taking a hold off without an OTP: only the login that placed it, and only until that level has saved (RHR passed the
// sheet, or the Director approved it). After that "only a Director can release it, by OTP".
export function removeRefusal({status,role,hold,login}){
 if(!hold)return 'This salary is not on hold.';
 if(!hasTurn(status,role))return notYourTurn(status);
 if(hold.fixed||lower(hold.byLogin)!==lower(login))return 'This hold was saved. Only a Director can release it, with an OTP.';
 return '';
}
// Releasing a hold with the OTP: the Director's step, while the sheet is with the Director.
export function releaseRefusal({status,role,hold}){
 if(!hold)return 'This salary is not on hold.';
 if(status!=='rhr_passed')return status==='approved'?'This sheet is approved. Salaries held after approval are released from the hold salary ledger.':'A hold is released by the Director, once RHR has passed the sheet.';
 if(!role?.director)return notYourTurn(status);
 return '';
}
export const passRefusal=({status,role})=>status==='saved'&&role?.rhr?'':status==='saved'?notYourTurn(status):status==='rhr_passed'||status==='approved'?'RHR has already passed this sheet.':notYourTurn(status);
export const approveRefusal=({status,role})=>status==='rhr_passed'&&role?.director?'':status==='approved'?'This sheet is already approved.':status==='rhr_passed'?notYourTurn(status):'The Director approves once RHR has reviewed and passed the sheet.';
// Sending back, with a remark: RHR to Office HR; the Director to RHR or to Office HR. → {error} or {to,status}.
export const RETURN_TO=Object.freeze({office:'Office HR',rhr:'RHR'});
export const returnTargets=(status,role)=>status==='saved'&&role?.rhr?['office']:status==='rhr_passed'&&role?.director?['rhr','office']:[];
export function checkReturn({status,role,to,remark}){
 if(!hasTurn(status,role))return {error:notYourTurn(status)};
 const targets=returnTargets(status,role),target=targets.includes(to)?to:targets.length===1?targets[0]:'';
 if(!target)return {error:'Choose whom the sheet goes back to: RHR or Office HR.'};
 const why=text(remark,500);
 if(why.length<REASON_MIN)return {error:`Write why the sheet is sent back (at least ${REASON_MIN} letters).`};
 return {to:target,toLabel:RETURN_TO[target],status:target==='office'?'returned':'saved',remark:why};
}
// The approved sheet is opened again only with a Director's OTP; it comes back to the Director's review.
// exported: the bank file of this sheet that Finance has already exported ('' when none). Money that went to the bank
// cannot be taken back by opening the sheet, so such a sheet is not opened again.
export function checkReopen({status,role,reason,exported=''}){
 if(status!=='approved')return {error:'Only an approved sheet is opened again with an OTP.'};
 if(!role?.view)return {error:'Salary of this location is not given to your login.'};
 if(exported)return {error:`The bank file ${exported} of this sheet was exported by Finance. A sheet whose bank file has gone for payment is not opened again.`};
 const why=text(reason,500);
 if(why.length<REASON_MIN)return {error:`Write why the approved sheet has to be opened again (at least ${REASON_MIN} letters).`};
 return {reason:why};
}
// The sheet was worked out from the roster as locked at one moment. A roster unlocked (and locked again) since then
// makes the sheet out of date: it cannot pass or be approved until Office HR saves it again.
export function staleRefusal({calcNo,site,month,savedLock,liveLock}){
 const same=(a,b)=>Boolean(a)&&Boolean(b)&&new Date(a).getTime()===new Date(b).getTime();
 if(!liveLock)return `The Final Attendance Roster of ${site} for ${monthLabel(month)} was unlocked after ${calcNo} was saved. Once it is locked again Office HR saves the salary again; send this sheet back to Office HR.`;
 if(savedLock&&!same(savedLock,liveLock))return `The Final Attendance Roster of ${site} for ${monthLabel(month)} was unlocked and locked again after ${calcNo} was saved. Office HR has to save the salary again; send this sheet back to Office HR.`;
 return '';
}

export function releaseOtpText({site,month,calcNo,employeeId,name,toPay,remark,heldBy,requestedBy,otp,minutes}){
 return ['🔓 PULSE-II · RELEASE A HELD SALARY',
  `${requestedBy} asks to release the salary of ${name} (${employeeId}) at ${site} · ${monthLabel(month)} · ${calcNo}.`,
  `To pay: ${rupees(toPay)}`,
  `Hold remark: ${remark} (held by ${heldBy})`,'',
  `OTP: ${otp}`,
  `Valid for ${minutes} minutes, one use. Give it only if this salary should be paid.`].join('\n');
}
export function reopenOtpText({site,month,calcNo,requestedBy,reason,otp,minutes}){
 return ['🔓 PULSE-II · OPEN AN APPROVED SALARY SHEET',
  `${requestedBy} asks to open the approved salary sheet ${calcNo} of ${site} · ${monthLabel(month)} again.`,
  `Reason: ${reason}`,'',
  `OTP: ${otp}`,
  `Valid for ${minutes} minutes, one use. Give it only if this sheet should change; it then has to be approved again.`].join('\n');
}
