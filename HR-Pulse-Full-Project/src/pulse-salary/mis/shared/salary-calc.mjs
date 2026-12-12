// Salary calculation (owner, 28 Nov 2026; payroll steps 5 to 8, from his salary sheet prototype "Step - 8 Pay Roll.html").
// Two schemes, both on the month-days basis and on the payable days the locked Final Attendance Roster gives:
//   HPC      wage rate of the skill category (A to D) × payable days.
//   Non-HPC  fixed monthly salary ÷ month days (rounded) × payable days.
// A – Basic is always on the HPC rate of the person's category, on up to 26 days; the rest of the earning is
// B – Other allowance. His ruling for a salary above the HPC daily rate: "the diff between the salary should come in
// other allowance and formula will be same", so Basic days = payable days up to 26, as for HPC. A fixed salary below
// the HPC daily rate keeps the prototype's unit days (earning ÷ HPC rate, whole days, up to 26).
//   Gross = earning + other income.
//   EPF 12% of Basic, fixed at ₹3,000 once Basic is above ₹25,000; ESIC nil at sites; PT by the state's slab;
//   food (mess) per day or per month by the person's mess rule; TDS new regime, year to date; then salary advance,
//   loan advance and other deduction as entered.
//   Net = gross − deductions. Ex-gratia = (OT days + public holidays worked) × per-day rate. To pay = net + ex-gratia.
// PF and TDS reports are laid out as the statutory returns need them (his word: "as per the law"); the employer's
// PF split and the return's form numbers are to be confirmed by the PF consultant and the CA (see PF_SPLIT).
// This file holds the pure rules; server/routes/salary.mjs the tables and routes; src/salary-processing.jsx the screen.
import {idLabel} from './trial-id.mjs';
import {monthRange,daySpan} from './attendance-masters.mjs';
import {employeeNumber} from './hr-employee-master.mjs';
import {OT_PAID} from './ot-switch.mjs';

// SITE: Site Staff (owner, 4 Dec 2026, HR Pulse's SITE_STAFF: "as similar to NON-HPC salary ... the PH (public holiday)
// should not be calculated", then "I need the tab for salary scheme for Site_staff to generate the salary differently").
// A fixed salary as Non-HPC in every rule, with no public holiday: a PH not worked is not a payable day and a PH worked is
// paid as the day worked, with no ex-gratia. Its own tab, sheet, RHR review, Director approval and bank file.
export const SCHEMES=Object.freeze(['HPC','FIX','SITE']);
export const SCHEME_LABEL={HPC:'HPC Rate',FIX:'Non-HPC (Fixed salary)',SITE:'Site Staff (Fixed salary, no PH)'};
/** FIX and SITE are both a fixed monthly salary. */
export const fixedScheme=scheme=>scheme==='FIX'||scheme==='SITE';
// Salary is processed scheme by scheme (owner, 1 Dec 2026: "if i need to create the salary for HPC than user should select
// the hpc ... and the salary should process only for those users"): one saved calculation per site, month and scheme, each
// with its own RHR review, Director approval and bank file. 'ALL' is a calculation saved before the split, both schemes in
// one; it is still reviewed, approved, paid or deleted as it is, but no new one is saved.
export const RUN_SCHEMES=Object.freeze(['HPC','FIX','SITE','ALL']);
export const RUN_SCHEME_LABEL={HPC:'HPC',FIX:'Non-HPC (Fixed)',SITE:'Site Staff',ALL:'HPC + Non-HPC (saved before the split by scheme)'};
export const runScheme=value=>{const s=String(value??'').trim().toUpperCase();return RUN_SCHEMES.includes(s)?s:'';};
// The scheme a salary master line puts the person in: 'NONE' while the scheme is not chosen.
export const personScheme=master=>SCHEMES.includes(master?.scheme)?master.scheme:'NONE';
// Whether one scheme's salary can be processed now (owner, 1 Dec 2026: "if my HPC is all ok, it should process for salary,
// and same way for non-hpc also ... it should highlight and should not work for (scheme not set)").
// state: 'ready' (save it now), 'blocked' (reason says why), 'saved' (a calculation stands: run) or 'empty' (nobody to pay).
// Bank details missing do not block: such a salary is held by the system at the approval.
export function schemeReadiness({locked,combined=null,run=null,employees=0,toPay=0,missing=0}){
 const n=(count,one,many)=>`${count.toLocaleString('en-IN')} ${count===1?one:many}`;
 if(run)return {state:'saved',reason:`Saved as ${run.calcNo} · ${run.stage}`,run};
 if(combined)return {state:'blocked',reason:`${combined.calcNo} holds both schemes (saved before the split)`};
 if(!locked)return {state:'blocked',reason:'Final Attendance Roster not locked for salary'};
 if(missing)return {state:'blocked',reason:`${n(missing,'person','people')} with payable days and missing salary details`};
 if(!employees)return {state:'empty',reason:'Nobody with payable days'};
 return {state:'ready',reason:`Ready to process: ${n(employees,'employee','employees')} · to pay ₹${Math.round(toPay).toLocaleString('en-IN')}`};
}
export const SKILLS=Object.freeze(['A','B','C','D']);
export const PT_STATES=Object.freeze(['Madhya Pradesh','Maharashtra','None']);
export const MESS_UNITS=Object.freeze(['day','month','none']);
// HPC wage rate master: the newest entry on or before the month's first day applies.
export const HPC_RATES=Object.freeze([{from:'2026-10-01',rates:Object.freeze({A:1341,B:1375,C:1409,D:1443})}]);
export const PAY=Object.freeze({basicDays:26,pfRate:0.12,pfCeiling:25000,pfFixed:3000,stdDeduction:75000,rebateUpTo:1200000,cess:0.04});
// New regime slabs of the prototype: [from, to, rate].
export const TAX_SLABS=Object.freeze([[0,400000,0],[400000,800000,0.05],[800000,1200000,0.10],[1200000,1600000,0.15],[1600000,2000000,0.20],[2000000,2400000,0.25],[2400000,Infinity,0.30]]);
// The employer's side of the PF return. Statutory figures as generally applied; to be confirmed by the PF consultant.
export const PF_SPLIT=Object.freeze({epsWageCeiling:15000,epsRate:0.0833,edliRate:0.005,adminRate:0.005,adminMinimum:500});
export const REMARK_MIN=3;

const text=value=>String(value??'').trim();
const money=value=>Math.round(Number(value)||0);
const round2=n=>Math.round(n*100)/100;

export const monthDaysOf=month=>{const range=monthRange(month);return range?daySpan(range.from,range.to):0;};
export function hpcRate(skill,month){
 const day=text(month)+'-01',entry=[...HPC_RATES].reverse().find(r=>r.from<=day)||HPC_RATES[0];
 return entry.rates[text(skill).toUpperCase()]||0;
}
// The financial year of a month (April to March): its first month, how many months lie before this one and after it.
export function financialYear(month){
 const year=Number(text(month).slice(0,4)),m=Number(text(month).slice(5,7)),start=m>=4?year:year-1,before=m>=4?m-4:m+8;
 return {from:`${start}-04`,to:`${start+1}-03`,label:`${start}-${String(start+1).slice(2)}`,before,after:11-before};
}
export function newRegimeTax(income){
 let tax=0;
 for(const [from,to,rate] of TAX_SLABS)if(income>from)tax+=(Math.min(income,to)-from)*rate;
 if(income<=PAY.rebateUpTo)tax=0;else tax=Math.min(tax,income-PAY.rebateUpTo);
 return Math.round(tax*(1+PAY.cess));
}
// gender: the Employee Master's gender of the person. Maharashtra has its own slab for women (owner, 30 Nov 2026): up to
// ₹25,000 a month nil; above it ₹200 a month and ₹300 in February, ₹2,500 a year at most (11 × 200 + 300 = 2,500, so the
// slab itself keeps to the cap). A blank gender takes the general slab until HR fills it in (the sheet lists them).
export const PT_WOMEN_EXEMPT_UPTO=25000;
export const isWoman=gender=>/^\s*f/i.test(String(gender||''));
export function professionalTax(state,gross,month,gender=''){
 if(state==='Madhya Pradesh'){const annual=gross*12;return annual<=225000?0:annual<=300000?125:annual<=400000?167:208;}
 const february=text(month).slice(5,7)==='02';
 if(state==='Maharashtra'&&isWoman(gender))return gross<=PT_WOMEN_EXEMPT_UPTO?0:february?300:200;
 if(state==='Maharashtra')return gross<=7500?0:gross<=10000?175:february?300:200;
 return 0;
}

// ---- Salary master: one line per employee ----
const HEADINGS={
 employeeId:['emp id','employee id','emp. id','caliber id','employee code'],scheme:['scheme','salary scheme','salary type'],skill:['skill','skill category','category','hpc category'],
 fixedSalary:['fixed salary','fixed monthly salary','monthly salary','salary'],ptState:['pt state','professional tax state','pt'],messUnit:['mess unit','mess','food unit'],
 messAmount:['mess amount','mess rate','food amount'],pfApplicable:['pf','pf applicable','epf'],pan:['pan','pan no','pan no.'],uan:['uan','uan no','uan no.'],
 monthlyOtherIncome:['other income','monthly other income','other income monthly','fixed other income'],bankName:['bank','bank name'],accountNo:['account no','account no.','account number','bank account no','a/c no'],ifsc:['ifsc','ifsc code'],aadhaar:['aadhaar','aadhaar no','aadhaar no.','aadhar','adhar no'],
};
const heading=value=>text(value).toLowerCase().replace(/[^a-z0-9/.]+/g,' ').trim();
const yes=value=>!/^(n|no|0|false|not applicable|na)$/i.test(text(value));
// One master line as entered or imported: {error} or the clean line. Sensitive numbers are kept as text, never rounded.
export function checkMasterLine(row={}){
 const number=employeeNumber(row.employeeId??row.number),scheme=text(row.scheme).toUpperCase().replace(/^SITE[ _-]?STAFF.*$/,'SITE').replace(/^NON[- ]?HPC.*$|^FIXED.*$/,'FIX').replace(/^HPC.*$/,'HPC');
 const skill=text(row.skill).toUpperCase(),fixedSalary=Number(String(row.fixedSalary??'').replace(/[,₹\s]/g,''))||0;
 const state=PT_STATES.find(s=>s.toLowerCase()===text(row.ptState).toLowerCase())||(/^mp$/i.test(text(row.ptState))?'Madhya Pradesh':/^mh$/i.test(text(row.ptState))?'Maharashtra':text(row.ptState)?'':'None');
 const messUnit=MESS_UNITS.find(u=>u===text(row.messUnit).toLowerCase())||(text(row.messUnit)?'':'none'),messAmount=Number(String(row.messAmount??'').replace(/[,₹\s]/g,''))||0;
 const monthlyOtherIncome=Number(String(row.monthlyOtherIncome??'').replace(/[,₹\s]/g,''))||0;
 const pan=text(row.pan).toUpperCase().replace(/\s+/g,''),uan=text(row.uan).replace(/\D/g,''),ifsc=text(row.ifsc).toUpperCase().replace(/\s+/g,''),accountNo=text(row.accountNo).replace(/[\s']/g,''),aadhaar=text(row.aadhaar).replace(/\D/g,'');
 if(!number)return {error:'No usable Employee ID. Write the CMPL number.'};
 if(!SCHEMES.includes(scheme))return {error:'Scheme must be HPC or FIX (Non-HPC, fixed salary), or SITE (Site Staff, fixed salary, no PH).'};
 if(scheme==='HPC'&&!SKILLS.includes(skill))return {error:'Skill category must be A, B, C or D: it decides the HPC rate Basic is worked on.'};
 if(fixedScheme(scheme)&&!(fixedSalary>0))return {error:'A fixed-salary employee needs the fixed monthly salary.'};
 if(fixedSalary<0||fixedSalary>10000000)return {error:'The fixed monthly salary is not a sensible amount.'};
 if(monthlyOtherIncome<0||monthlyOtherIncome>1000000)return {error:'The monthly other income is not a sensible amount.'};
 if(state==='')return {error:'PT state must be Madhya Pradesh, Maharashtra or None.'};
 if(messUnit==='')return {error:'Mess unit must be day, month or none.'};
 if(messUnit!=='none'&&!(messAmount>0))return {error:'Write the mess amount, or set the mess unit to none.'};
 if(messAmount<0||messAmount>100000)return {error:'The mess amount is not a sensible amount.'};
 if(pan&&!/^[A-Z]{5}\d{4}[A-Z]$/.test(pan))return {error:'PAN must be 10 characters, like ABCDE1234F.'};
 if(uan&&uan.length!==12)return {error:'UAN must be 12 digits.'};
 if(ifsc&&!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc))return {error:'IFSC must be 11 characters, like SBIN0010455.'};
 if(accountNo&&!/^[0-9A-Z]{6,20}$/i.test(accountNo))return {error:'Account no. must be 6 to 20 letters or digits.'};
 if(aadhaar&&aadhaar.length!==12&&aadhaar.length!==4)return {error:'Aadhaar must be 12 digits (only the last 4 are kept).'};
 return {number,scheme,skill:scheme==='HPC'?skill:'',fixedSalary:fixedScheme(scheme)?fixedSalary:0,monthlyOtherIncome:Math.round(monthlyOtherIncome),ptState:state,messUnit,messAmount:messUnit==='none'?0:messAmount,pfApplicable:yes(row.pfApplicable??'yes'),
  pan,uan,bankName:text(row.bankName).slice(0,80),accountNo,ifsc,aadhaarLast4:aadhaar.slice(-4)};
}
// The rows of an Excel sheet (the first rows may be titles). Every line is a master line or a problem; a file with a
// problem line gives no lines, so nothing is saved from it.
export function readMasterSheet(rows){
 const sheet=Array.isArray(rows)?rows:[];
 const columnsOf=row=>{const cells=(Array.isArray(row)?row:[]).map(heading),at={};for(const [field,names] of Object.entries(HEADINGS)){const index=cells.findIndex(cell=>names.includes(cell));if(index>=0)at[field]=index;}return at;};
 const headerAt=sheet.slice(0,15).findIndex(row=>{const at=columnsOf(row);return at.employeeId!==undefined&&at.scheme!==undefined&&at.skill!==undefined;});
 if(headerAt<0)throw Object.assign(new Error('Choose the salary master Excel. It needs at least the columns EMP ID, SCHEME and SKILL.'),{status:400});
 const at=columnsOf(sheet[headerAt]),lines=[],problems=[],seen=new Map();
 sheet.slice(headerAt+1).forEach((row,index)=>{
  if(!Array.isArray(row)||row.every(value=>text(value)===''))return;
  const line=headerAt+index+2,raw=Object.fromEntries(Object.entries(at).map(([field,i])=>[field,row[i]])),checked=checkMasterLine(raw);
  if(checked.error){problems.push({line,employeeId:text(raw.employeeId)||'(blank)',problem:checked.error});return;}
  if(seen.has(checked.number)){problems.push({line,employeeId:idLabel('CMPL',checked.number),problem:`${idLabel('CMPL',checked.number)} is also on line ${seen.get(checked.number)}. Keep it on one line.`});return;}
  seen.set(checked.number,line);lines.push({...checked,line});
 });
 // goodLines: the lines that are right even when others are not, for the import preview where the user ticks what to save.
 return {lines:problems.length?[]:lines,goodLines:lines,problems,count:lines.length+problems.length};
}

// A bank-only workbook updates no salary rule or amount. A normal file has EMP ID, BANK, ACCOUNT NO and IFSC
// headings. The older bank workbook used by HR has no headings and two layouts; in that form the prefixed employee
// ID and IFSC identify the row, and the account number is the closest usable value to the IFSC.
export function checkBankLine(row={}){
 const number=employeeNumber(row.employeeId??row.number),bankName=text(row.bankName).replace(/\s+/g,' ').slice(0,80);
 const accountNo=text(row.accountNo).replace(/[\s']/g,''),ifsc=text(row.ifsc).toUpperCase().replace(/\s+/g,'');
 if(!number)return {error:'No usable Employee ID. Write the CMPL number.'};
 if(!bankName)return {error:'Bank name is empty.'};
 if(!/^[0-9A-Z]{6,20}$/i.test(accountNo))return {error:'Account no. must be 6 to 20 letters or digits.'};
 if(!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc))return {error:'IFSC must be 11 characters, like SBIN0010455.'};
 return {number,bankName,accountNo,ifsc};
}
export function readBankSheet(rows){
 const sheet=Array.isArray(rows)?rows:[],columnsOf=row=>{const cells=(Array.isArray(row)?row:[]).map(heading),at={};for(const field of ['employeeId','bankName','accountNo','ifsc']){const index=cells.findIndex(cell=>HEADINGS[field].includes(cell));if(index>=0)at[field]=index;}return at;};
 const headerAt=sheet.slice(0,15).findIndex(row=>{const at=columnsOf(row);return at.employeeId!==undefined&&at.accountNo!==undefined&&at.ifsc!==undefined;});
 const candidates=[];
 if(headerAt>=0){
  const at=columnsOf(sheet[headerAt]);
  sheet.slice(headerAt+1).forEach((row,index)=>{if(!Array.isArray(row)||row.every(value=>text(value)===''))return;candidates.push({line:headerAt+index+2,employeeId:row[at.employeeId],bankName:at.bankName===undefined?'':row[at.bankName],accountNo:row[at.accountNo],ifsc:row[at.ifsc]});});
 }else sheet.forEach((row,index)=>{
  if(!Array.isArray(row))return;
  const idAt=row.findIndex(value=>/^CM(?:PL|LL)0*\d+$/i.test(text(value).replace(/[- ]/g,''))),ifscAt=row.findIndex(value=>/^[A-Z]{4}0[A-Z0-9]{6}$/i.test(text(value).replace(/\s+/g,'')));
  if(idAt<0&&ifscAt<0)return;
  const accountAt=row.map((value,at)=>({at,value:text(value).replace(/[\s']/g,'')})).filter(x=>x.at!==idAt&&x.at!==ifscAt&&/^[0-9A-Z]{6,20}$/i.test(x.value)&&/\d/.test(x.value)).sort((a,b)=>Math.abs(a.at-ifscAt)-Math.abs(b.at-ifscAt)||a.at-b.at)[0]?.at??-1;
  const bankAt=row.map((value,at)=>({at,value:text(value)})).filter(x=>x.at!==idAt&&x.at!==ifscAt&&x.at!==accountAt&&/(bank|sbi|union|hdfc|icici|axis|canara|baroda|uco|indian|pnb)/i.test(x.value)).sort((a,b)=>Math.abs(a.at-accountAt)-Math.abs(b.at-accountAt))[0]?.at??-1;
  candidates.push({line:index+1,employeeId:idAt<0?'':row[idAt],bankName:bankAt<0?'':row[bankAt],accountNo:accountAt<0?'':row[accountAt],ifsc:ifscAt<0?'':row[ifscAt]});
 });
 const goodLines=[],problems=[],seen=new Map();
 for(const raw of candidates){
  const checked=checkBankLine(raw),employeeId=text(raw.employeeId)||'(blank)';
  if(checked.error){problems.push({line:raw.line,employeeId,problem:checked.error});continue;}
  const old=seen.get(checked.number);
  if(old){
   if(old.bankName.toUpperCase()!==checked.bankName.toUpperCase()||old.accountNo.toUpperCase()!==checked.accountNo.toUpperCase()||old.ifsc!==checked.ifsc)problems.push({line:raw.line,employeeId:idLabel('CMPL',checked.number),problem:`Conflicts with line ${old.line}. Keep one bank record for the employee.`});
   continue;
  }
  const line={...checked,line:raw.line,employeeId:idLabel('CMPL',checked.number)};seen.set(checked.number,line);goodLines.push(line);
 }
 return {lines:problems.length?[]:goodLines,goodLines,problems,count:goodLines.length+problems.length};
}

// ---- One employee's salary for a month ----
// master: the person's salary master line; roster: {payableDays, otDays, phWorkedDays} from the locked roster;
// adjust: {otherIncome, otherDeduction, salaryAdvance, loanAdvance} entered for the month;
// prior: what was already paid in this financial year in saved salary calculations: {months, paid, tds}. A month of the
// year with no saved calculation is taken at the expected salary, as the prototype does.
// gender: the person's gender in Employee Master, for Maharashtra's slab for women (professionalTax).
// otPaid: whether OT days are paid (shared/ot-switch.mjs). Off, the roster's OT days are not paid, also from a roster
// locked before OT was switched off; an arrear revises a month as it was paid.
// Site Staff (scheme SITE; owner, 4 Dec 2026, "PH not paid at all"): a public holiday not worked that the roster pays (PH-P)
// is taken out of the payable days, and a public holiday worked is paid as the day worked, with no ex-gratia.
// The PH days (owner, 4 Dec 2026: "if user works 26 days and ph was in 8, so ph will be reflected in the working days and
// if user works in ph it should show in other column as 1 days ... 26 days including ph and 1 days worked on ph = 27 days
// (ph working will be in ex-gratia)"): phDays = the public holidays inside the payable days (PH-P and PH-W), phWorkedDays =
// the PH worked paid again as ex-gratia, totalDays = payable days + PH worked (+ OT days while OT is paid).
// From 7 Dec 2026 a PH not worked but paid (PH-P) is out of the payable days and paid as ex-gratia (phPaidDays), so
// payableDays = the days of the salary (gross), totalDays = payable days + PH-W + PH-P ex-gratia days (+ OT days).
// noPh: the person is on the site's No-PH list (owner, 4 Dec 2026; shared/pay-lists.mjs): no PH ex-gratia; a PH not worked
// but paid (PH-P) is a normal salary day (8 Dec 2026), a PH worked is the day worked.
// messExempt: the person is on the site's Mess exemption list: no mess is deducted.
// TDS fixed by the owner (6 Dec 2026: "make this user hard code for TDS THIS MONTH 1820 RS FOR CMPL7855", November 2026
// salary; 7 Dec 2026, with his sheet of five people for Nov-26: "I need the TDS for this users to be hard coded to be
// deducted monthly"; 8 Dec 2026: "cmpl5028 tds deduction as - 3900 make it fix", every month from Nov 2026). Employee number (CMPL = CMLL = leading zeros) → rupees, deducted every month from FIXED_TDS_FROM on,
// whatever the year-to-date rule gives. Everyone else keeps the rule.
export const FIXED_TDS_FROM='2026-11';
export const FIXED_TDS=Object.freeze({
 '18114':3120,  // VIRAT SINGH, HR HEAD, Chandrapur Office Staff
 '7855':1820,   // GRIJESH KUMAR JHA, MINE MANAGER, Majri OB
 '19310':3900,  // JAINENDRA SINGH, MANAGER, Gouri Pouni
 '14119':23907, // ASHISH KUMAR THAKUR, GENERAL MANAGER (Maintenance), CMPL Nagpur
 '8445':39650,  // NIKHIL KAMALKISHOR KARWA, CHIEF FINANCIAL OFFICER, CMPL Nagpur
 '5028':3900,   // CMPL5028 (owner, 8 Dec 2026)
 '19935':0      // LALIT PRAJAPATI, new joining: no TDS up to March 2027 (owner, 10 Dec 2026; FIXED_TDS_UNTIL)
});
// The last month of a fixed TDS that ends (owner, 10 Dec 2026, on CMPL19935 Lalit Prajapati: "his tds should not be deduct
// till march 2027 because he is a new joining"). After it the year-to-date rule applies again. A number not here has no end.
export const FIXED_TDS_UNTIL=Object.freeze({'19935':'2027-03'});
export const fixedTds=(month,number)=>{
 if(!(String(month||'')>=FIXED_TDS_FROM)) return null;
 const key=employeeNumber(number),amount=FIXED_TDS[key];
 if(amount===undefined||(FIXED_TDS_UNTIL[key]&&String(month)>FIXED_TDS_UNTIL[key])) return null;
 return amount;
};
// number: the employee number, only to find a fixed TDS (FIXED_TDS).
// wageSkill: for Non-HPC and Site Staff, the skill category HR Pulse holds for the person (its salary-details feed), used
// only for the LPC wage rate; the salary master keeps no skill for them.
export function salaryLine({master,roster={},month,adjust={},prior={},gender='',otPaid=OT_PAID,noPh=false,messExempt=false,phPaid=master?.scheme!=='SITE'&&!noPh,number='',wageSkill=''}){
 const monthDays=monthDaysOf(month),hpc=master.scheme==='HPC',skill=hpc?master.skill:(master.skill||(SKILLS.includes(text(wageSkill).toUpperCase())?text(wageSkill).toUpperCase():'')),rate=hpcRate(skill,month);
 // A public holiday not worked but paid (PH-P) is never in the salary (owner, 7 Dec 2026, HPC and Non-HPC: "agar PH-P (not
 // worked) hai to salary me nahi sirf egrashia me jana chhiye dono ke liye"): it leaves the payable days, so it is not in
 // gross, Basic / A-Basic, PF or PT, and is paid as ex-gratia at the day's salary (phPaidDays). Site Staff and the No-PH
 // Site Staff (phPaid false) is not paid it at all (phNotPaid), as before.
 // The No-PH list (owner, 8 Dec 2026, on CMPL12587 of Dudhichua East OC: "in staff category ph is already defined in
 // salary"; asked, he chose "Normal salary day"): the PH-P stays in the payable days and is paid in the salary (gross, PF,
 // PT), with no ex-gratia. A holiday absent on both sides is A on the roster, so it is not in the payable days anyway.
 const phPDays=Math.max(0,Number(roster.phPaid)||0),phInSalary=noPh?phPDays:0;
 const phNotPaid=phPaid||noPh?0:phPDays,phPaidDays=phPaid?phPDays:0;
 const paid=Math.max(0,Math.min((Number(roster.payableDays)||0)-phPDays+phInSalary,monthDays));
 // Owner, 30 Nov 2026: "roundup should not be ... keep the actual. I need the round up only for final month, not for per day".
 // The per-day salary of a fixed salary is kept exact; only the month's amounts are rounded to the rupee
 // (33,000 × 25 ÷ 31 = 26,612.90 → 26,613, as the ERP). Before this the per-day salary was rounded first (1,065 × 25 = 26,625).
 const exactDay=hpc?rate:master.fixedSalary/monthDays,perDay=hpc?rate:round2(exactDay);
 const earning=money(exactDay*paid);
 // HPC: basic days = payable days up to 26 (owner's note, 7 Dec 2026: "Basic days – max 26 ... 26 + x").
 // Non-HPC and Site Staff, the LPC rule (owner's note, 7 Dec 2026: "Divide salary earning by wage rate, Ex. 30000 / 1409 =
 // 21.29 ... LPC days will be before decimal ... after decimal it will go into B-Other allowance. If the days surpass 26
 // then it will consider 26 as A-Basic ... all the EPF calculation will be on A-Basic"; then "change only PF Amount in
 // Salary Processing as per LPC sheet", Yes to "change Pulse-II"): LPC days = the whole days of earned ÷ wage rate, at most
 // 26, whatever the salary a day; Basic (A-Basic) = rate × LPC days; Other allowance (B) = the rest; EPF on A-Basic.
 // With no skill category there is no rate: the earned salary is the Basic, as before.
 const unitDays=!hpc&&rate>0?round2(earning/rate):null;
 const basicDays=hpc||!rate?Math.min(paid,PAY.basicDays):Math.min(PAY.basicDays,Math.trunc(earning/rate));
 const basic=!hpc&&!rate?earning:hpc?money(rate*basicDays):Math.min(earning,money(rate*basicDays)),otherAllowance=earning-basic;
 // Other income of the master (owner, 30 Nov 2026): a fixed monthly amount per employee, paid pro rata on the paid days; not PF wages.
 const monthlyOtherIncome=money(master.monthlyOtherIncome),earnedOtherIncome=money(monthlyOtherIncome*paid/monthDays);
 // Arrear of a salary revision paid with this month (arrearsFor): it is earned and taxed in this month; its EPF is the
 // EPF the revised months should have had.
 const arrear=money(adjust.arrear),arrearEpf=money(adjust.arrearEpf);
 const otherIncome=money(adjust.otherIncome),gross=earning+earnedOtherIncome+otherIncome+arrear;
 const pfWage=master.pfApplicable===false?0:basic,pfFixed=pfWage>PAY.pfCeiling;
 const epf=(pfFixed?PAY.pfFixed:money(pfWage*PAY.pfRate))+(master.pfApplicable===false?0:arrearEpf),esic=0;
 const pt=professionalTax(master.ptState,gross,month,gender);
 // Mess to the paisa (owner, 4 Dec 2026: "my mess amount is 102.50 ... dont make it roundup to 103"); caliber-hr payroll does the same.
 // Mess on a public holiday (owner, 4 Dec 2026: "if any user works on PH day, his mess should be deducted"; caliber-hr payroll
 // messForMonth): only when worked, and once. A PH worked (PH-W) is one payable day (its second day is ex-gratia), so it
 // takes mess once; a PH not worked but paid (PH-P) takes none: it is already out of the payable days (ex-gratia).
 // On the No-PH list the PH-P is in the salary days (8 Dec 2026) but was not worked: it takes no mess, as before.
 const messDays=Math.max(0,paid-phInSalary);
 const mess=messExempt||!messDays?0:master.messUnit==='day'?round2(master.messAmount*messDays):master.messUnit==='month'?round2(master.messAmount):0;
 const otDays=otPaid?Number(roster.otDays)||0:0,phWorkedDays=phPaid?Number(roster.phWorkedDays)||0:0,exGratia=money((otDays+phWorkedDays+phPaidDays)*exactDay);
 const phDays=phPaid?phPDays+(Number(roster.phWorkedDays)||0):0,totalDays=round2(paid+phWorkedDays+phPaidDays+otDays);
 // TDS, new regime, year to date: actual months saved so far + the other months at the expected salary.
 const fy=financialYear(month),expected=(hpc?rate*PAY.basicDays:master.fixedSalary)+monthlyOtherIncome;
 const known=Math.min(Number(prior.months)||0,fy.before),missing=fy.before-known;
 const annual=money(prior.paid)+expected*missing+gross+exGratia+expected*fy.after;
 const yearTax=newRegimeTax(Math.max(0,annual-PAY.stdDeduction));
 const deducted=money(prior.tds)+Math.round(newRegimeTax(Math.max(0,expected*12-PAY.stdDeduction))/12*missing);
 const fixed=fixedTds(month,number),tds=fixed??Math.max(0,Math.round((yearTax-deducted)/(fy.after+1)));
 const salaryAdvance=money(adjust.salaryAdvance),loanAdvance=money(adjust.loanAdvance),otherDeduction=money(adjust.otherDeduction);
 const deductions=round2(epf+esic+pt+mess+tds+salaryAdvance+loanAdvance+otherDeduction),net=round2(gross-deductions);
 return {scheme:master.scheme,skill,rate,monthDays,payableDays:paid,perDay,fixedSalary:hpc?0:master.fixedSalary,earning,unitDays,basicDays,basic,otherAllowance,monthlyOtherIncome,earnedOtherIncome,otherIncome,arrear,arrearEpf,gross,
  ptWomen:master.ptState==='Maharashtra'&&isWoman(gender),
  pfWage,pfFixed,epf,esic,pt,mess,tds,salaryAdvance,loanAdvance,otherDeduction,deductions,net,otDays,phDays,phWorkedDays,phPaidDays,totalDays,exGratia,toPay:round2(net+exGratia),
  ...(phPaid?{}:{phNotPaid}),...(noPh?{noPh:true}:{}),...(messExempt?{messExempt:true}:{}),...(fixed===null?{}:{tdsFixed:true}),
  tax:{annualIncome:annual,yearTax,deductedBefore:deducted,deductedToDate:deducted+tds,balance:Math.max(0,yearTax-deducted-tds),monthsLeft:fy.after}};
}
// ---- Arrears (the ERP salary screen's Prepare Arrear, owner 30 Nov 2026) ----
// A salary revised after some months were paid: for each paid month, the salary the revised master gives on the same
// paid, OT and PH days, less what that month's saved line paid. Only the earning heads are revised (earning, earned
// other income, ex-gratia) and the EPF on the revised basic; entered other income and deductions of those months stay
// as they were. paid: a line of a saved salary calculation; master: the salary master now. → {month, paid…, revised…, diff}
export function arrearMonth({master,paid,month}){
 // A line saved since PH-P went to ex-gratia (phPaidDays) has those days out of its payableDays: give them back as PH-P.
 const phP=Number(paid.phPaidDays)||0;
 const now=salaryLine({master,roster:{payableDays:(Number(paid.payableDays)||0)+phP,phPaid:phP,otDays:paid.otDays,phWorkedDays:paid.phWorkedDays},month,otPaid:true});
 const earnedThen=money(paid.earning)+money(paid.earnedOtherIncome)+money(paid.exGratia),earnedNow=now.earning+now.earnedOtherIncome+now.exGratia;
 const epfThen=money(paid.epf)-money(paid.arrearEpf),epfDiff=master.pfApplicable===false?0:now.epf-epfThen;
 return {month,payableDays:Number(paid.payableDays)||0,paidScheme:paid.scheme,paidSalary:paid.scheme==='HPC'?money(paid.rate):money(paid.fixedSalary),
  revisedScheme:now.scheme,revisedSalary:now.scheme==='HPC'?now.rate:now.fixedSalary,earnedThen,earnedNow,amount:earnedNow-earnedThen,epfThen,epfNow:now.epf,epf:epfDiff};
}
// months: [{month, lines}] of the saved calculations from…to; masters: Map(number → master now).
// → one arrear line per employee whose salary changed: {number, employeeId, name, designation, months:[arrearMonth], amount, epf}.
export function arrearsFor(months,masters){
 const people=new Map();
 for(const {month,lines} of months)for(const paid of lines||[]){
  const master=masters.get(String(paid.number));
  if(!master||masterProblem(master))continue;
  const one=arrearMonth({master,paid,month});
  if(!one.amount&&!one.epf)continue;
  const person=people.get(String(paid.number))||people.set(String(paid.number),{number:String(paid.number),employeeId:paid.employeeId,name:paid.name,designation:paid.designation,months:[],amount:0,epf:0}).get(String(paid.number));
  person.months.push(one);person.amount+=one.amount;person.epf+=one.epf;
 }
 return [...people.values()].sort((a,b)=>a.name.localeCompare(b.name));
}
export const monthsBetween=(from,to)=>{const out=[];let [y,m]=String(from).split('-').map(Number);const [ty,tm]=String(to).split('-').map(Number);
 while(y<ty||(y===ty&&m<=tm)){out.push(`${y}-${String(m).padStart(2,'0')}`);if(++m>12){m=1;y++;}if(out.length>24)break;}return out;};

// One employee's salary head by head, in the order of the ERP salary screen the owner showed on 30 Nov 2026
// (TOTAL DAYS … GROSS EARNING, then the deductions and the pay). line: a salary sheet line (salaryLine plus the roster's
// day counts). kind 'days' or 'money'. Heads that do not apply to the person are left out.
export function salaryHeads(line={}){
 const n=value=>Number(value)||0,heads=[];
 const add=(head,value,kind='money',note='')=>heads.push({head,value:n(value),kind,note});
 const hpc=line.scheme==='HPC';
 add('TOTAL DAYS',line.monthDays,'days');
 add('PRESENT DAYS',line.present,'days');
 if(n(line.holidays))add('HOLIDAYS (PH)',line.holidays,'days');
 if(n(line.paidLeave))add('PAID LEAVE',line.paidLeave,'days');
 if(n(line.od))add('ON DUTY',line.od,'days');
 if(OT_PAID||n(line.otDays))add('OVER TIME',line.otDays,'days');
 add('ACTUAL PAID DAYS',line.payableDays,'days');
 if(hpc)add('WAGE RATE (PER DAY)',line.rate,'money',`HPC rate of category ${line.skill||''}`);
 else add('BASIC',line.fixedSalary,'money','Fixed monthly salary');
 add('PAID DAYS',line.payableDays,'days');
 add(hpc?'EARNED WAGES':'EARNEDBASICACT',line.earning,'money',hpc?'Wage rate × paid days':'Basic ÷ month days × paid days');
 add('CTC',line.earning,'money','As the ERP: the earned salary');
 add('GOVBASIC',line.rate,'money',`HPC rate of category ${line.skill||''}`);
 const units=line.unitDays!==null&&line.unitDays!==undefined;
 add('CALCULATEPAIDDAYS',units?Math.trunc(n(line.unitDays)):line.payableDays,'days',units?`Earned ÷ GOVBASIC = ${line.unitDays}, whole days`:'');
 add('LPC DAYS',line.basicDays,'days',`Paid days up to ${PAY.basicDays}`);
 add(hpc?'EARNED BASIC':'A-BASIC',line.basic,'money','GOVBASIC × LPC days');
 // Owner, 7 Dec 2026: "change Performance incentive name to B-Other Allowance".
 add(hpc?'OTHER ALLOWANCE':'B-OTHER ALLOWANCE',line.otherAllowance,'money','Earned − basic');
 add('EARNED OTHER INCOME',line.earnedOtherIncome,'money',n(line.monthlyOtherIncome)?`${n(line.monthlyOtherIncome)} a month × paid days ÷ month days`:'');
 if(n(line.otherIncome))add('OTHER INCOME (THIS MONTH)',line.otherIncome);
 if(n(line.arrear))add('ARREAR AMOUNT',line.arrear,'money',line.arrearMonths?`Salary revision: ${line.arrearMonths}`:'Salary revision of earlier months');
 add('GROSS EARNING',line.gross);
 add('EPF',line.epf,'money',(line.pfFixed?'Fixed above the ceiling':'12% of earned basic')+(n(line.arrearEpf)?` + ${n(line.arrearEpf)} on the arrear`:''));
 if(n(line.esic))add('ESIC',line.esic);
 add('PROFESSIONAL TAX',line.pt);
 if(n(line.mess))add('MESS',line.mess);
 if(n(line.tds))add('TDS',line.tds);
 if(n(line.salaryAdvance))add('SALARY ADVANCE',line.salaryAdvance);
 if(n(line.loanAdvance))add('LOAN ADVANCE',line.loanAdvance);
 if(n(line.otherDeduction))add('OTHER DEDUCTION',line.otherDeduction);
 add('TOTAL DEDUCTION',line.deductions);
 add('NET PAY',line.net);
 if(n(line.phPaidDays))add('PH NOT WORKED (EX-GRATIA DAYS)',line.phPaidDays,'days','Public holiday paid, not in the salary');
 if(n(line.exGratia))add(OT_PAID||n(line.otDays)?'EX-GRATIA (OT + PH)':'EX-GRATIA (PH)',line.exGratia);
 add('TO PAY',line.toPay);
 return heads.map((h,i)=>({sn:i+1,...h}));
}
export const SUM_FIELDS=Object.freeze(['earning','basic','otherAllowance','earnedOtherIncome','otherIncome','arrear','gross','epf','esic','pt','mess','tds','salaryAdvance','loanAdvance','otherDeduction','deductions','net','exGratia','toPay']);
export function salaryTotals(lines){
 const totals=Object.fromEntries(SUM_FIELDS.map(field=>[field,0]));
 for(const line of lines)for(const field of SUM_FIELDS)totals[field]+=Number(line[field])||0;
 return {...totals,employees:lines.length,hpc:lines.filter(l=>l.scheme==='HPC').length,fixed:lines.filter(l=>l.scheme==='FIX').length,siteStaff:lines.filter(l=>l.scheme==='SITE').length};
}
// Salary master by dropdown (owner, 30 Nov 2026: "For salary scheme it should have option to drop down to select it"):
// Office HR picks scheme, skill category, PT state and the fixed salary on each line of the salary master and saves the
// changed lines together. pick: what was chosen on the line; person: the line of masterList (its master, if any, keeps
// its mess, PF, PAN, UAN and bank details unchanged); ptState: the site's default for a person with no master yet.
// The result goes through checkMasterLine like an Excel line.
export function quickMasterLine(person,pick={},ptState='None'){
 const old=person?.master||{},value=(key,fallback='')=>pick[key]!==undefined?pick[key]:old[key]??fallback;
 const scheme=value('scheme');
 return {employeeId:person?.employeeId||'',scheme,skill:fixedScheme(scheme)?'':value('skill'),fixedSalary:value('fixedSalary'),monthlyOtherIncome:value('monthlyOtherIncome'),ptState:value('ptState',ptState),
  messUnit:old.messUnit||'none',messAmount:old.messAmount||'',pfApplicable:old.pfApplicable===false?'No':'Yes',
  pan:old.pan||'',uan:old.uan||'',bankName:old.bankName||'',accountNo:old.accountNo||'',ifsc:old.ifsc||'',aadhaar:''};
}
// Whether a pick changes the person's master line (a person with no master and nothing picked is not a change).
export function pickChanges(person,pick={}){
 const old=person?.master||{};
 return Object.entries(pick).some(([key,value])=>String(value??'')!==String(old[key]??''));
}
// PT state a site's people start on: the region's state (Maharashtra for WCL); any other state starts on None for HR to set.
// NCL is Madhya Pradesh for PT (owner, 6 Dec 2026: "MP default for NCL"): its sites here, Jayant and Dudhichua, are in
// Singrauli (MP), although the region list marks NCL as UP. regionCode: the region's code (REGION_DATA code).
export function sitePtState(regionState,regionCode=''){return regionState==='MH'?'Maharashtra':regionState==='MP'||regionCode==='NCL'?'Madhya Pradesh':'None';}

// ---- The salary master builds itself (owner, 30 Nov 2026: "i need not need the excel file to generate and upload ...
// take the details of every employee from masters and build the salary generation form") ----
// Scheme and category come from the person's own joining record in HR Pulse when it has them, else from the Designation
// Salary Rule; bank, PAN and UAN from HR Pulse (caliber-hr server/mis-salary-details.mjs). A line Office HR entered or
// imported (origin 'manual') is never changed by this, except that its blank bank, PAN or UAN is filled from HR Pulse.
export const ORIGINS=Object.freeze(['manual','rule','hr']);
export const ORIGIN_LABEL={manual:'Entered by HR',rule:'Designation rule',hr:'HR Pulse (Employee Master category or joining form)'};
// "ASST. MECHANIC TIPPER" and "ASST MECHANIC TIPPER" are one designation.
// A trial candidate's designation carries " (TRIAL)" (shared/hr-employee-master.mjs): it is the same designation.
export const designationKey=value=>text(value).replace(/\s*\(TRIAL\)\s*$/i,'').toUpperCase().replace(/[^A-Z0-9]+/g,'');
// A Designation Salary Rule line: {designation, key, scheme, skill, fixedSalary} or {error}. Scheme '' removes the rule.
export function checkRule(row={}){
 const designation=text(row.designation).replace(/\s+/g,' ').slice(0,120),key=designationKey(designation);
 if(!key)return {error:'Write the designation.'};
 const scheme=text(row.scheme).toUpperCase();
 if(!scheme)return {designation,key,remove:true};
 if(!SCHEMES.includes(scheme))return {error:`${designation}: scheme must be HPC, FIX (Non-HPC, fixed salary) or SITE (Site Staff).`};
 const skill=text(row.skill).toUpperCase();
 if(scheme==='HPC'&&!SKILLS.includes(skill))return {error:`${designation}: choose the skill category A, B, C or D.`};
 const fixedSalary=Number(String(row.fixedSalary??'').replace(/[,₹\s]/g,''))||0;
 if(fixedScheme(scheme)&&!(fixedSalary>0&&fixedSalary<=10000000))return {error:`${designation}: a fixed-salary rule needs the fixed monthly salary.`};
 return {designation,key,scheme,skill:scheme==='HPC'?skill:'',fixedSalary:fixedScheme(scheme)?Math.round(fixedSalary):0};
}
const BUILT_FIELDS=['scheme','skill','fixedSalary','monthlyOtherIncome','ptState','messUnit','messAmount','pfApplicable','pan','uan','bankName','accountNo','ifsc','origin'];
export const sameMaster=(a,b)=>Boolean(a&&b)&&BUILT_FIELDS.every(key=>String(a[key]??'')===String(b[key]??''));
// person: {number, designation}; rule: the designation's rule or null; hr: the person's HR Pulse details or null;
// existing: the saved master line or null; ptState: the site's default. Returns the line to keep, or null (nothing to build).
// The mess HR Pulse works out from its Mess Master and the person's joining record (owner, 2 Dec 2026: the Mess Master in
// salary; caliber-hr server/mess-rule.mjs), or null when HR Pulse sends none (no Camp / Non-Camp or mess plan saved there).
export function hrMess(h){
 const unit=text(h?.messUnit).toLowerCase(),amount=Number(h?.messAmount);
 if(!MESS_UNITS.includes(unit))return null;
 if(unit==='none')return {messUnit:'none',messAmount:0};
 return amount>0&&amount<=100000?{messUnit:unit,messAmount:amount}:null;
}
// Bank details imported from Excel (existing.bankImported) are never replaced by HR Pulse's.
export function builtMaster({rule=null,hr=null,existing=null,ptState='None'}={}){
 const h=hr||{},bank=h.accountNo&&h.ifsc?{bankName:text(h.bankName),accountNo:text(h.accountNo),ifsc:text(h.ifsc)}:null,mess=hrMess(h);
 if(existing&&(existing.origin||'manual')==='manual'){
  // HR's own line: only what it leaves blank is filled, except the mess: HR Pulse's Mess Master decides it when it sends one.
  const fill={...existing};
  if(!existing.accountNo&&!existing.ifsc&&bank)Object.assign(fill,bank);
  if(!existing.pan&&h.pan)fill.pan=h.pan;
  if(!existing.uan&&h.uan)fill.uan=h.uan;
  if(mess)Object.assign(fill,mess);
  // Non-HPC or Site Staff on a fixed salary: HR Pulse's Salary Type decides which (SITE_STAFF sends phPaid false).
  if(hr&&h.scheme==='FIX'&&fixedScheme(existing.scheme))fill.scheme=h.phPaid===false?'SITE':'FIX';
  return fill;
 }
 // HR Pulse sends its SITE_STAFF as FIX with phPaid false (caliber-hr mis-salary-details.mjs): Site Staff here.
 const hrScheme=h.scheme==='FIX'&&h.phPaid===false?'SITE':SCHEMES.includes(h.scheme)?h.scheme:'';
 const hrSkill=SKILLS.includes(h.skill)?h.skill:'';
 const scheme=hrScheme||rule?.scheme||'';
 const matchingRule=rule?.scheme===scheme?rule:null;
 const skill=scheme==='HPC'?(hrSkill||matchingRule?.skill||''):'';
 const hrFixed=Number(h.fixedSalary);
 const fixedSalary=fixedScheme(scheme)?(hrScheme!=='HPC'&&hrFixed>0&&hrFixed<=10000000?hrFixed:Number(fixedScheme(rule?.scheme)?rule.fixedSalary:matchingRule?.fixedSalary)||0):0;
 if(!scheme&&!skill)return null;
 const pay={scheme,skill,fixedSalary,origin:hrScheme||hrSkill?'hr':'rule'};
 const old=existing||{};
 return {...pay,monthlyOtherIncome:Number(old.monthlyOtherIncome)||0,ptState:PT_STATES.includes(h.ptState)&&h.ptState!=='None'?h.ptState:old.ptState&&old.ptState!=='None'?old.ptState:ptState,...(mess||{messUnit:old.messUnit||'none',messAmount:Number(old.messAmount)||0}),
  pfApplicable:old.pfApplicable!==false,pan:h.pan||old.pan||'',uan:h.uan||old.uan||'',...((!old.bankImported&&bank)||{bankName:old.bankName||'',accountNo:old.accountNo||'',ifsc:old.ifsc||''}),
  aadhaarLast4:old.aadhaarLast4||''};
}
// What stops a person's salary from being worked out, or '' when the master line is complete enough to pay.
export function masterProblem(master){
 const missing=[];
 if(!SCHEMES.includes(master?.scheme))missing.push('Scheme');
 if(master?.scheme==='HPC'&&!SKILLS.includes(master?.skill))missing.push('Skill');
 if(fixedScheme(master?.scheme)&&!(master.fixedSalary>0))missing.push(master.scheme==='SITE'?'Fixed Salary (Site Staff)':'Fixed Salary (Non-HPC)');
 return missing.length?'Missing: '+missing.join(', '):'';
}
// Bank details are not needed to calculate, but the bank file cannot pay without them.
export const bankProblem=master=>!master?.accountNo||!master?.ifsc?'Bank account no. or IFSC is missing in the salary master.':'';

// ---- Other income and deductions of a month, as entered ----
export function checkAdjustment(body={}){
 const amount=key=>{const value=Number(String(body[key]??0).replace(/[,₹\s]/g,''));return Number.isFinite(value)?Math.round(value):NaN;};
 const out={otherIncome:amount('otherIncome'),otherDeduction:amount('otherDeduction'),salaryAdvance:amount('salaryAdvance'),loanAdvance:amount('loanAdvance')},remark=text(body.remark).replace(/\s+/g,' ').slice(0,300);
 if(Object.values(out).some(v=>Number.isNaN(v)||v<0||v>10000000))return {error:'Amounts are whole rupees from 0 upwards.'};
 if(Object.values(out).some(v=>v>0)&&remark.length<REMARK_MIN)return {error:'Write the remark, for example arrears or canteen dues.'};
 return {...out,remark};
}

// ---- Statutory reports ----
// PF: one line per member in the layout of the EPFO monthly return (ECR). EPF wages are Basic up to the ceiling the
// contribution is worked on; the employer's share is split between pension (EPS) and PF as PF_SPLIT says.
export function pfLine(line,person={}){
 const epfWages=Math.min(line.pfWage,PAY.pfCeiling),epsWages=Math.min(epfWages,PF_SPLIT.epsWageCeiling),edliWages=epsWages;
 const employee=line.epf,eps=line.pfWage?Math.round(epsWages*PF_SPLIT.epsRate):0,employerDiff=Math.max(0,employee-eps);
 return {uan:text(person.uan),name:text(person.name),grossWages:line.gross,epfWages,epsWages,edliWages,employee,eps,employerDiff,ncpDays:Math.max(0,Math.round(line.monthDays-line.payableDays)),refund:0};
}
export function pfSummary(lines){
 const sum=key=>lines.reduce((total,l)=>total+(Number(l[key])||0),0),epfWages=sum('epfWages'),edliWages=sum('edliWages');
 const admin=lines.length?Math.max(PF_SPLIT.adminMinimum,Math.round(epfWages*PF_SPLIT.adminRate)):0,edli=Math.round(edliWages*PF_SPLIT.edliRate);
 const account1=sum('employee')+sum('employerDiff'),account10=sum('eps');
 return {members:lines.length,grossWages:sum('grossWages'),epfWages,epsWages:sum('epsWages'),edliWages,employee:sum('employee'),eps:account10,employerDiff:sum('employerDiff'),
  account1,account2:admin,account10,account21:edli,account22:0,total:account1+admin+account10+edli};
}
// The text file the EPFO portal takes: one member per line, fields joined by #~#.
export const ecrText=lines=>lines.map(l=>[l.uan,l.name.toUpperCase(),l.grossWages,l.epfWages,l.epsWages,l.edliWages,l.employee,l.eps,l.employerDiff,l.ncpDays,l.refund].join('#~#')).join('\r\n');
// TDS on salary: one line per employee for the month, as the quarterly salary statement and the annual certificate need.
export function tdsLine(line,person={}){
 return {pan:text(person.pan),name:text(person.name),paid:line.gross+line.exGratia,tds:line.tds,annualIncome:line.tax.annualIncome,standardDeduction:PAY.stdDeduction,
  taxableIncome:Math.max(0,line.tax.annualIncome-PAY.stdDeduction),yearTax:line.tax.yearTax,deductedToDate:line.tax.deductedToDate,balance:line.tax.balance,monthsLeft:line.tax.monthsLeft};
}
export const calcNumber=id=>'SC-'+String(id).padStart(4,'0');
