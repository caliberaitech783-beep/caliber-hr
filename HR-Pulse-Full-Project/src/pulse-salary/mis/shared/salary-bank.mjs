// Finance bank file, hold salary ledger and release bank file: payroll steps 11, 12 and 13 (owner, 29 Nov 2026, from
// his payroll deck). Phase 4 of payroll, after the Director's approval (shared/salary-approval.mjs).
//
// Step 11: "Finance gets only the bank file, matched to approval": Employee ID, Account No., Name, Amount, IFSC Code;
//   no salary breakup; held salaries excluded; "Bank file total must equal the Director-approved net, or it is blocked."
// Step 12: "RHR releases held salaries only with a Director OTP": after the Director's approval every held salary
//   moves to RHR's hold salary ledger. RHR presses Release, the Director gets an OTP on Telegram with the hold remark,
//   RHR enters it, and "the salary goes to Finance in the next bank file".
// Step 13: "Finance pays released hold salaries in a separate bank file": only salaries released with a Director's OTP;
//   "Bank file total must equal the released amount, or it is blocked."
//
// His rulings of 29 Nov 2026: the bank file pays **To pay** (net payment + ex-gratia), in both files; a passing salary
// with no bank account no. or IFSC is **put on hold automatically** at the Director's approval (NO_BANK_REMARK) and
// waits in the hold salary ledger.
//
// Pure rules; the tables and routes are server/routes/salary-bank.mjs, the screen src/salary-bank.jsx.
import {idLabel} from './trial-id.mjs';
import {monthLabel} from './final-roster.mjs';
import {SERIAL_COLUMN_KEY,SERIAL_COLUMN_LABEL} from './serial-column.mjs';
import {ALL_SITES,normalScope,scopeOptions} from './attendance-approval.mjs';
import {FINANCE_LEVEL,lineHasBank} from './salary-approval.mjs';

// The two bank files. A salary is in exactly one of them: the first when it passed at the approval, the second when
// it was held at the approval and released from the ledger afterwards.
export const BANK_KINDS=Object.freeze({
 main:{prefix:'BF',label:'Bank payment file',step:5,title:'Finance: bank payment file',expected:'Director approved',empty:'No salary is waiting for the bank file.'},
 release:{prefix:'RF',label:'Released hold salaries',step:7,title:'Finance: released hold salaries',expected:'Released by Director',empty:'No released hold salary is waiting for a bank file.'}});
export const validKind=kind=>Object.hasOwn(BANK_KINDS,String(kind))?String(kind):'';
export const fileNumber=(kind,sequence)=>`${BANK_KINDS[kind].prefix}-${String(sequence).padStart(4,'0')}`;
export const FILE_NO=/^(BF|RF)-\d{4,}$/;

const text=(value,max=120)=>String(value??'').replace(/[\u0000-\u001f\u007f]+/g,' ').replace(/\s+/g,' ').trim().slice(0,max);
const lower=value=>String(value||'').trim().toLowerCase();
export const rupees=value=>'₹'+Math.round(Number(value)||0).toLocaleString('en-IN');
const plural=(count,one,many)=>count===1?one:many;

// On the screen only the end of an account number and of an IFSC is shown, as in his deck (XXXXXX4521, XXXX0001234).
// The whole number is in the exported file only, and only a Finance login gets that.
export const maskAccount=value=>{const account=text(value,40);return account?'XXXXXX'+account.slice(-4):'';};
export const maskIfsc=value=>{const code=text(value,20).toUpperCase();return code?'XXXX'+code.slice(4):'';};

// What the bank pays one person: To pay = net payment + ex-gratia (his ruling), in whole rupees.
export const payAmount=line=>Math.round(Number(line?.toPay)||0);
// One line of a bank file. bank: where the account comes from (the saved sheet's line, or the salary master at a release).
export const paymentOf=(line,bank=line)=>({number:String(line.number),employeeId:line.employeeId||idLabel('CMPL',line.number),name:text(line.name,120),amount:payAmount(line),
 accountNo:text(bank?.accountNo,40),ifsc:text(bank?.ifsc,20).toUpperCase(),bankName:text(bank?.bankName,80)});
const sum=rows=>rows.reduce((total,row)=>total+(Number(row.amount)||0),0);

// The Director approves: of the salaries not on hold, which go into the bank file. holds: the standing holds after the
// automatic ones were placed. A salary with nothing to pay (₹0 or less) is in no bank file; a passing salary still
// without bank details is reported, so the approval can refuse rather than lose it.
export function approvedPayments(lines,holds){
 const held=new Set((holds||[]).map(hold=>String(hold.number)));
 const passing=(lines||[]).filter(line=>!held.has(String(line.number)));
 const pay=passing.filter(line=>lineHasBank(line)&&payAmount(line)>0).map(line=>paymentOf(line));
 return {pay,employees:pay.length,total:sum(pay),nothingToPay:passing.filter(line=>payAmount(line)<=0).map(line=>({number:String(line.number),name:line.name,toPay:payAmount(line)})),
  noBank:passing.filter(line=>payAmount(line)>0&&!lineHasBank(line)).map(line=>({number:String(line.number),name:line.name}))};
}

// "Totals must match … or it is blocked." rows: the lines waiting for the file; expected: what was approved (first
// file) or released (second file), counted on its own from the approval trail and the ledger.
export function matchCheck({rows,expected,kind='main'}){
 const total=sum(rows||[]),employees=(rows||[]).length,wantTotal=Math.round(Number(expected?.total)||0),wantEmployees=Number(expected?.employees)||0,what=BANK_KINDS[kind].expected;
 const incomplete=(rows||[]).filter(row=>!row.accountNo||!row.ifsc||!(row.amount>0));
 const problem=!employees&&!wantEmployees?BANK_KINDS[kind].empty
  :incomplete.length?`${incomplete.length} ${plural(incomplete.length,'line has','lines have')} no account no., no IFSC or no amount. The export is blocked.`
  :total!==wantTotal||employees!==wantEmployees?`Bank file ${rupees(total)} for ${employees} ${plural(employees,'employee','employees')} is not the ${what.toLowerCase()} ${rupees(wantTotal)} for ${wantEmployees}. The export is blocked; tell the MIS team.`:'';
 return {ok:!problem,problem,total,employees,expectedTotal:wantTotal,expectedEmployees:wantEmployees,expectedLabel:what,
  line:problem?problem:`${what} ${rupees(wantTotal)} = Bank file ${rupees(total)} · Ready to export`};
}
// The file's lines as the screen shows them: masked.
export const screenRow=row=>({number:row.number,employeeId:row.employeeId,name:row.name,amount:row.amount,accountNo:maskAccount(row.accountNo),ifsc:maskIfsc(row.ifsc)});

// Who exports: only a Finance login of the location; an MIS administrator, Office HR, RHR and a Director may look.
export function exportRefusal({status,role,check}){
 if(!role?.finance)return 'A bank file is exported only by a Finance login of this location. An MIS administrator names it on Salary Processing › Bank file.';
 if(status!=='approved')return 'The bank file is made once the Director has approved the salary sheet.';
 return check?.ok?'':check?.problem||'The amounts could not be matched.';
}

// ---- The hold salary ledger (step 12) ----
// rows: one line per salary still on hold, with the deck's columns and who held it. released: the salaries released
// from the ledger since the approval ([{number,amount,fileNo}]).
export function ledgerSheet(lines,holds,released=[]){
 const lineOf=new Map((lines||[]).map(line=>[String(line.number),line]));
 const rows=(holds||[]).map(hold=>{
  const line=lineOf.get(String(hold.number))||{};
  return {number:String(hold.number),employeeId:line.employeeId||idLabel('CMPL',hold.number),name:line.name||hold.name||'',designation:line.designation||'',gross:Number(line.gross)||0,deductions:Number(line.deductions)||0,net:Number(line.net)||0,
   exGratia:Number(line.exGratia)||0,toPay:payAmount(line),hold};
 });
 const amount=list=>list.reduce((total,row)=>total+(Number(row.toPay??row.amount)||0),0);
 const by=role=>rows.filter(row=>row.hold.role===role).length;
 return {rows,summary:{onHold:rows.length,heldByRhr:by('RHR'),heldByDirector:by('Director'),holdAmount:amount(rows),released:released.length,releasedAmount:amount(released),
  held:rows.length+released.length,heldAmount:amount(rows)+amount(released)}};
}
// Release from the ledger: by the RHR or a Director of the location, on an approved sheet, with the bank account the
// salary master holds on that day (a salary held for "No bank details" gets its account there first).
export function ledgerReleaseRefusal({status,role,hold,line,bank}){
 if(status!=='approved')return 'The hold salary ledger opens once the Director has approved the sheet. Until then a hold is released on Review and approval.';
 if(!hold)return 'This salary is not on hold.';
 if(!role?.rhr&&!role?.director)return 'A held salary is released by the RHR or a Director of the location, with a Director\'s OTP.';
 if(!line)return 'This employee is not on the approved salary sheet.';
 if(payAmount(line)<=0)return 'There is nothing to pay on this salary (to pay is ₹0 or less).';
 if(!lineHasBank(bank))return `Bank account no. or IFSC of ${line.name} is missing in the salary master. Office HR enters it first (Salary master); then the salary is released.`;
 return '';
}
export function ledgerOtpText({site,month,calcNo,employeeId,name,toPay,remark,heldBy,accountNo,ifsc,bankName,requestedBy,otp,minutes}){
 return ['🔓 PULSE-II · RELEASE A HELD SALARY FOR PAYMENT',
  `${requestedBy} asks to release the held salary of ${name} (${employeeId}) at ${site} · ${monthLabel(month)} · ${calcNo}, approved sheet.`,
  `To pay: ${rupees(toPay)}`,
  `Hold remark: ${remark} (held by ${heldBy})`,
  `Paid to: ${bankName?bankName+' ':''}a/c ${maskAccount(accountNo)} · IFSC ${ifsc}`,'',
  `OTP: ${otp}`,
  `Valid for ${minutes} minutes, one use. Give it only if this salary should be paid: it then goes to Finance in the next bank file.`].join('\n');
}

// ---- Finance logins ----
// An MIS administrator names the Finance logins: for a site, a region (WCL / NCL) or All sites, as approvers are named.
export const financeScopes=scopeOptions;
// list: [{scope,login}] → {entries:[{level,scope,login}]} or {error}. known: the MIS logins (empty = not checked).
export function checkFinanceList(list,known=new Set()){
 if(!Array.isArray(list)||list.length>200)return {error:'Send the Finance logins.'};
 const entries=[],seen=new Set();
 for(const item of list){
  const scope=normalScope(item?.scope),login=lower(item?.login);
  if(!scope)return {error:`"${text(item?.scope,40)}" is not a site, a region or All sites.`};
  if(!/^[a-z0-9._@-]{2,80}$/.test(login))return {error:`"${text(item?.login,80)}" is not a login.`};
  if(known.size&&!known.has(login))return {error:`No MIS login "${login}" in Login Details.`};
  if(seen.has(scope+'|'+login))continue;
  seen.add(scope+'|'+login);
  entries.push({level:FINANCE_LEVEL,scope,login});
 }
 return {entries};
}
export const scopeLabel=scope=>scope===ALL_SITES?'All sites':scopeOptions().find(option=>option.value===scope)?.label||scope;

// ---- The Excel file Finance takes to the banking software ----
// file: {fileNo,kind,site,month,calcNo,rows:[{employeeId,accountNo,name,amount,ifsc}],total,employees,expectedTotal,exportedBy,exportedAt}
// → the sheets for buildXlsxSheetsWorkbook: his five columns and a Total line. Account No. is kept as text, so a
// leading zero stays and Excel does not turn a long number into 9.2E+14.
export function bankFileSheets(file,{stamp=value=>String(value||'')}={}){
 const kind=BANK_KINDS[file.kind]||BANK_KINDS.main,rows=file.rows||[];
 const total=rows.reduce((value,row)=>value+(Number(row.amount)||0),0);
 const body=[...rows.map((row,index)=>[String(index+1),row.employeeId,row.accountNo,row.name,String(row.amount),row.ifsc]),['','','','Total',String(total),'']];
 return [{name:file.fileNo,title:`${kind.label} ${file.fileNo}`,
  columns:[{key:SERIAL_COLUMN_KEY,label:SERIAL_COLUMN_LABEL},{label:'Employee ID'},{label:'Account No.',text:true},{label:'Name'},{label:'Amount'},{label:'IFSC Code'}],
  rows:body,highlightedRows:new Set([body.length-1]),
  headerRows:[[`${kind.label} ${file.fileNo} · ${file.site} · ${monthLabel(file.month)}`],
   [`Salary calculation ${file.calcNo} · ${rows.length} ${plural(rows.length,'employee','employees')} · Bank file ${rupees(total)} · ${kind.expected} ${rupees(file.expectedTotal??total)} · Amounts match`],
   [`Exported by ${file.exportedBy||''} on ${stamp(file.exportedAt)} · To pay = net payment + ex-gratia`]]}];
}
export const bankFileName=file=>`${file.fileNo}-${String(file.site||'').replace(/[^A-Za-z0-9]+/g,'-').replace(/^-|-$/g,'')}-${file.month}.xlsx`;
