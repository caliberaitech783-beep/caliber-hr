import {createHmac,randomInt,timingSafeEqual} from 'node:crypto';
import {siteIds} from './scope.mjs';
import {payslipPdf} from './payslip-pdf.mjs';
import {payrollSites} from './payroll-sites.mjs';
import {zipFiles} from './zip.mjs';
import {monthName} from './payslip-text.mjs';
import {SITE_HR_LABEL} from './site-staff-routing.mjs';
import {queueTelegram} from './telegram.mjs';
import {readLoanRecovery,recordPayrollRecovery} from './loans.mjs';
import {readIncrementArrear,recordPayrollArrear} from './salary-increments.mjs';
import {readSettlementGratuity,settlementGratuity,recordSettlementGratuity} from './gratuity.mjs';
import {messFor} from './mess-rule.mjs';
import {loadMessMaster} from './mess-master.mjs';
import {loadHeads,loadActiveEntries,headsFor,personSkill} from './salary-heads.mjs';
import {isSiteStaffScheme} from './salary-classification.mjs';
import {reportBankDetails} from './employee-master-register.mjs';

const fail = (message,status=400) => Object.assign(new Error(message),{status});
// OT is not calculated for now (owner, 2 Dec 2026: "remove OT from HR Pulse payroll processing", after Pulse-II's
// final roster and salary went without OT). While OT_PAID is false the month has no Overtime line, hours saved before
// are not paid, the overtime action is refused and a new slip carries no OT hours. A slip finalized before keeps its OT.
// setOtPaid is for the tests.
export let OT_PAID=false;
export const setOtPaid=on=>{OT_PAID=Boolean(on);};
const groups = {
  structure:['basic','hra','fixedAllowance'],
  adjustments:['allowance','deduction'],
  overtime:['hours','hourlyRate'],
  bonus:['bonus','incentive'],
  statutory:['pf','esic','pt','tds'],
  settlement:['leaveEncashment','gratuity','otherDues','recovery','alreadyPaid']
};

function numbers(input,keys) {
  return Object.fromEntries(keys.map(key=>{
    const value=input[key];
    if(typeof value!=='number' || !Number.isFinite(value) || value<0 || value>100000000 ||
        Math.abs(value*100-Math.round(value*100))>0.00001) throw fail('Enter a valid amount for '+key);
    return [key,value];
  }));
}

const round = n => Math.round((n+Number.EPSILON)*100)/100;
/**
 * Paid Training Master (owner, 1 Dec 2026: "add the paid training amount to payroll"): the active paid trainings of the
 * employee number that touch the month. A training that runs into another month pays here only its days in this month,
 * at its rate. rows: [{id,type,from,to,rate}] (dates YYYY-MM-DD). Returns {amount,days,lines}.
 */
export function trainingForMonth(month,rows){
  const [year,m]=month.split('-').map(Number), first=month+'-01', last=month+'-'+String(new Date(Date.UTC(year,m,0)).getUTCDate()).padStart(2,'0');
  const lines=[];
  for(const r of rows||[]){
    const from=r.from>first?r.from:first, to=r.to<last?r.to:last, rate=Number(r.rate);
    if(to<from||!(rate>0)) continue;
    const days=Math.round((Date.parse(to)-Date.parse(from))/86_400_000)+1;
    lines.push({id:r.id,type:r.type,from,to,days,rate,amount:round(days*rate)});
  }
  return {amount:round(lines.reduce((a,l)=>a+l.amount,0)),days:lines.reduce((a,l)=>a+l.days,0),lines};
}
/** The paid trainings of an employee code in a month. Before the master's table exists (a server not restarted yet), none. */
export async function readPaidTraining(db,code,month){
  const number=employeeNumber(code);
  if(!number) return trainingForMonth(month,[]);
  const [year,m]=month.split('-').map(Number), last=month+'-'+String(new Date(Date.UTC(year,m,0)).getUTCDate()).padStart(2,'0');
  try{
    const {rows}=await db.query(`SELECT id,training_type AS type,to_char(from_date,'YYYY-MM-DD') AS "from",to_char(to_date,'YYYY-MM-DD') AS "to",rate::float8 AS rate
      FROM hr_paid_trainings WHERE employee_number=$1 AND cancelled_at IS NULL AND from_date<=$3::date AND to_date>=$2::date ORDER BY from_date`,[number,month+'-01',last]);
    return trainingForMonth(month,rows);
  }catch(error){
    if(error?.code==='42P01') return trainingForMonth(month,[]);
    throw error;
  }
}

/**
 * Mess Master in payroll (owner, 2 Dec 2026: "add mess deduction to HR Pulse payroll processing too"): the person's mess
 * rule (mess-rule.mjs messFor: {messUnit,messAmount}) for the month's paid days. Per day = rate × paid days to the paisa (₹102.50 stays ₹102.50)
 * (the joining form's messAmt), per month = the fixed amount when any day is paid, none or no rule = 0.
 */
// PH and mess (owner, 4 Dec 2026: "if any user works on PH day, his mess should be deducted"): the food is for the days
// worked, so a public holiday takes mess only when worked, and once. phOff = the paid days of the month that are PH credit
// with no food (attendanceDays messPhOff): a PH not worked but paid, and the extra day of a Non-HPC PH worked (paid 2).
export function messForMonth(mess,paidDays,phOff=0){
  const days=Math.max(0,(Number(paidDays)||0)-(Number(phOff)||0));
  if(!mess||!(days>0)||!(mess.messAmount>0)) return 0;
  if(mess.messUnit==='day') return round(mess.messAmount*days);
  return mess.messUnit==='month'?mess.messAmount:0;
}

/**
 * Salary Head Master in payroll (owner, 2 Dec 2026: "add salary heads to HR Pulse payroll processing"; asked, he chose:
 * GOVBASIC is reference only, the heads replace the salary structure, a per month head goes by paid days). For an HPC
 * person whose site has values for their skill category on the 1st of the month (their own entry over it), each head:
 * Earning per day = value × paid days, per month = value × paid days ÷ days of the month; Deduction per day = value ×
 * paid days, per month = the value when any day is paid; Reference = shown, never paid. BASIC is earnings.basic (PF,
 * gratuity); the others are head_<CODE>. An entry from later in the month applies from the next month.
 * heads: {lines:[{code,name,type,per,value}]}. Returns {earnings,deductions}, amounts to the paisa.
 */
export const headKey=code=>code==='BASIC'?'basic':'head_'+code;
export function headsForMonth(heads,paidDays,days){
  const earnings={},deductions={};
  for(const line of heads?.lines||[]){
    const value=Number(line.value)||0;
    if(line.type==='Earning') earnings[headKey(line.code)]=round(line.per==='day'?value*paidDays:value*paidDays/days);
    else if(line.type==='Deduction'){const amount=line.per==='day'?value*paidDays:paidDays>0?value:0;if(amount>0)deductions[headKey(line.code)]=round(amount);}
  }
  return {earnings,deductions};
}

export function calculatePayroll(structure,inputs,month,paidTraining=0,loanRecovery=0,mess=null,heads=null,messPhOff=0,incrementArrear=0) {
  const [year,m]=month.split('-').map(Number);
  const days=new Date(Date.UTC(year,m,0)).getUTCDate();
  const paidDays=inputs.paidDays??days;
  // A public holiday worked is paid twice (PH rule, owner 28 Nov 2026), so paid days may pass the month's days, never twice them.
  if(!Number.isFinite(paidDays)||paidDays<0||paidDays>days*2||!Number.isInteger(paidDays*2))
    throw fail('Paid days must be from 0 to twice the days of the month (a worked public holiday is paid twice), in whole or half days.');
  // The Salary Head Master's heads replace the structure for an HPC person who has them.
  const fromHeads=heads?.lines?.length?headsForMonth(heads,paidDays,days):null;
  const earnings=fromHeads?fromHeads.earnings:Object.fromEntries(groups.structure.map(k=>[k,round((structure?.[k]??0)*paidDays/days)]));
  Object.assign(earnings,{allowance:inputs.allowance??0,...(OT_PAID?{overtime:round((inputs.hours??0)*(inputs.hourlyRate??0))}:{}),bonus:inputs.bonus??0,incentive:inputs.incentive??0});
  // Paid training is added only when the month has some, so the slips without it look as before.
  if(paidTraining>0) earnings.paidTraining=round(paidTraining);
  // Salary Increment (owner, 9 Dec 2026): the approved arrears paid in this month, only when there are some.
  if(incrementArrear>0) earnings.incrementArrear=round(incrementArrear);
  const deductions=Object.fromEntries(['deduction',...groups.statutory].map(k=>[k,inputs[k]??0]));
  // Loan and Advances (owner, 1 Dec 2026): the month's instalments, only when there are some.
  if(loanRecovery>0) deductions.loanRecovery=round(loanRecovery);
  if(fromHeads) Object.assign(deductions,fromHeads.deductions);
  // Food (mess) from the Mess Master, only when there is some, so the other slips look as before.
  const food=messForMonth(mess,paidDays,messPhOff);
  if(food>0) deductions.mess=round(food);
  const sum=obj=>round(Object.values(obj).reduce((a,b)=>a+b,0));
  const gross=sum(earnings),withheld=sum(deductions);
  return {days,paidDays,earnings,deductions,gross,withheld,net:round(gross-withheld),...(food>0&&messPhOff>0?{messDays:Math.max(0,paidDays-messPhOff)}:{})};
}

/** Final Report codes (dat-rectification finalCode) and what each pays: a half day pays half, absent and unchecked days pay nothing. */
// PL: approved leave, paid; L: leave not approved or of an unpaid type, not paid (owner, 1 Dec 2026). Locked days that
// were L before that change were approved leave and are PL now (attendance-schema.sql, final-leave-pl).
// C / HC: a C-off taken (comp-off.mjs), paid as present; HC half a day.
const PAID={P:1,'P*':1,HD:0.5,PL:1,CO:1,C:1,HC:0.5,OD:1,PH:1,WO:1};
// VTC: a VTC training day (an approved OD request of duty type VTC training): counted, never paid (vtc-duty.mjs).
const GROUP={P:'present','P*':'present',C:'present',HC:'half',HD:'half',PL:'leave',L:'unpaidLeave',CO:'leave',OD:'od',VTC:'vtc',PH:'ph',WO:'wo',A:'absent',MP:'absent'};
const employeeNumber=code=>{
  const v=String(code??'').toUpperCase().replace(/[\s/-]/g,'');
  return /^(CMPL|CMLL)?\d{1,9}$/.test(v)?v.replace(/^(CMPL|CMLL)/,'').replace(/^0+/,''):'';
};
/**
 * The payslip's day-wise attendance from the locked Final Report (hr_dat_final), one code per day of the month.
 * A day not locked yet has code ''. rows: [{day:'YYYY-MM-DD',status}], the first row of a day counts.
 */
// phPaid false: the SITE_STAFF salary scheme (owner, 4 Dec 2026, "PH not paid at all"): a public holiday (PH) is counted, never paid.
// phRule true: the Non-HPC salary scheme (Salary Type NON; owner, 4 Dec 2026: "I need the PH should be applied for non-hpc
// category"; asked, he chose Pulse-II's rule, caliber-mis shared/final-roster.mjs creditHolidays):
//   worked on the PH (P, P* or HD on a day of the Holiday Master, row.holiday) → the day worked and the PH: 2 paid days;
//   PH not worked, present on the day before OR the day after → the PH is paid (1 day);
//   PH not worked and not present on either side → not paid.
// Holidays and weekly offs next to it are passed over to the nearest other day; a PH at the start of the month looks into
// the month before (rows before the month, readAttendance reads 10 days back). Present for this rule: P, P*, HD, HC, C,
// CO, PL, OD and a PH worked; A, MP, L, VTC and a day not locked are not. Every other scheme keeps a PH paid once.
const AROUND_PRESENT=new Set(['P','P*','HD','HC','C','CO','PL','OD']);
const WORKED=new Set(['P','P*','HD']);
export function attendanceDays(month,rows,{phPaid=true,phRule=false}={}){
  const [year,m]=month.split('-').map(Number), count=new Date(Date.UTC(year,m,0)).getUTCDate();
  const first=month+'-01';
  const byDay=new Map();
  for(const r of rows) if(!byDay.has(r.day)) byDay.set(r.day,{code:String(r.status||''),holiday:r.holiday===true});
  const days=Array.from({length:count},(_,i)=>{const date=month+'-'+String(i+1).padStart(2,'0');return {date,code:byDay.get(date)?.code||''};});
  const counts={present:0,half:0,leave:0,unpaidLeave:0,od:0,vtc:0,ph:0,wo:0,absent:0,check:0,notLocked:0};
  const rule=phRule&&phPaid?{worked:0,paid:0,notPaid:0}:null;
  // The days to look at around a PH: the month before (as read), then the month; a date missing from the read is not locked.
  const before=[];
  if(rule){
    const earliest=[...byDay.keys()].filter(day=>day<first).sort()[0];
    for(let at=earliest?new Date(earliest+'T00:00:00Z'):null;at&&at.toISOString().slice(0,10)<first;at.setUTCDate(at.getUTCDate()+1)){
      const date=at.toISOString().slice(0,10);before.push({date,code:byDay.get(date)?.code||''});
    }
  }
  const line=[...before,...days];
  const workedPh=d=>WORKED.has(d.code)&&byDay.get(d.date)?.holiday===true;
  const present=d=>AROUND_PRESENT.has(d.code)||workedPh(d);
  // The nearest day on that side that is not a PH not worked or a weekly off; a day not locked is not present.
  const neighbour=(index,step)=>{
    for(let i=index+step;i>=0&&i<line.length;i+=step){
      const d=line[i];
      if(d.code==='PH'||d.code==='WO') continue;
      return d;
    }
    return null;
  };
  let paidDays=0,messPhOff=0;
  days.forEach((d,i)=>{
    if(!d.code){counts.notLocked++;return;}
    counts[GROUP[d.code]||'check']++;
    if(rule&&workedPh(d)){rule.worked++;d.ph='worked';paidDays+=2;messPhOff+=1;return;}
    if(rule&&d.code==='PH'){
      const at=before.length+i,side=[neighbour(at,-1),neighbour(at,1)].find(n=>n&&present(n));
      if(side){rule.paid++;d.ph='paid';d.phBy=side.date;paidDays+=1;messPhOff+=1;}else{rule.notPaid++;d.ph='notPaid';}
      return;
    }
    if(d.code==='PH'&&phPaid) messPhOff+=1;
    paidDays+=d.code==='PH'&&!phPaid?0:PAID[d.code]||0;
  });
  return {days,counts,paidDays,messPhOff,locked:count-counts.notLocked,...(phPaid?{}:{phPaid:false}),...(rule?{phRule:rule}:{})};
}
export async function readAttendance(db,code,month,options={}){
  const number=employeeNumber(code);
  if(!number) return null;
  const [year,m]=month.split('-').map(Number);
  const last=month+'-'+String(new Date(Date.UTC(year,m,0)).getUTCDate()).padStart(2,'0');
  if(!options.phRule){
    const rows=(await db.query(`SELECT to_char(day,'YYYY-MM-DD') AS day,status FROM hr_dat_final
      WHERE day BETWEEN $2::date AND $3::date AND hr_employee_number(employee_code)=$1 ORDER BY day,site_id`,[number,month+'-01',last])).rows;
    return attendanceDays(month,rows,options);
  }
  // Non-HPC PH rule: 10 days before the month too (a PH at its start looks back), and whether the day is a public
  // holiday of the Final Report line's site in the Holiday Master (site id, code or name; a blank site is every site),
  // so a PH worked (locked as P) is known.
  const rows=(await db.query(`SELECT to_char(f.day,'YYYY-MM-DD') AS day,f.status,
      EXISTS(SELECT 1 FROM hr_records h WHERE h.kind='holidays' AND h.status IN ('ACTIVE','APPROVED') AND h.data->>'date'=to_char(f.day,'YYYY-MM-DD')
        AND coalesce(h.data->>'siteId','') IN ('',f.site_id::text,coalesce(s.code,''),coalesce(s.name,''))) AS holiday
    FROM hr_dat_final f LEFT JOIN hr_records s ON s.kind='sites' AND s.id=f.site_id
    WHERE f.day BETWEEN $2::date-10 AND $3::date AND hr_employee_number(f.employee_code)=$1 ORDER BY f.day,f.site_id`,[number,month+'-01',last])).rows;
  return attendanceDays(month,rows,options);
}
/** Salary Type NON (Non-HPC), not SITE_STAFF: the PH rule of attendanceDays applies. */
const NON_HPC=new Set(['NON','NONHPC']);
export const nonHpcPhRule=type=>NON_HPC.has(String(type??'').toUpperCase().replace(/[^A-Z]/g,''));
const attendanceOptions=office=>({phPaid:!isSiteStaffScheme(office?.['Salary Type']),phRule:nonHpcPhRule(office?.['Salary Type'])});

/** PAN ABCPX1234K → ABCPX****K; an account number keeps its last four digits. The full values never leave the server. */
export const maskPan=value=>{const v=String(value??'').trim().toUpperCase();return /^[A-Z]{5}\d{4}[A-Z]$/.test(v)?v.slice(0,5)+'****'+v.slice(9):v?'Not valid':'';};
export const maskAccount=value=>{const v=String(value??'').replace(/\s/g,'');return v.length>4?'XXXX'+v.slice(-4):v;};
/** UAN, PF / ESIC numbers, PAN, bank and joining date for the payslip, from the joining record, else bank from the Employee Master line. */
export function statutoryDetails(office={},data={},register={}){
  const text=key=>String(office?.[key]??'').trim();
  const joining=text('Joining Date *')||text('Joining Date')||String(data?.joiningDate??'').trim();
  const account=text('New Account No')||text('Bank Account No')||String(register?.accountNo??'').trim();
  return {uan:text('UAN')||text('UAN No.'),pfNo:text('PF Account No'),esicNo:text('ESIC Account No'),pan:maskPan(text('PAN No.')),
    bank:text('Bank Name')||String(register?.bankName??'').trim(),account:maskAccount(account),ifsc:(text('IFSC Code')||String(register?.ifscCode??'').trim()).toUpperCase(),
    joiningDate:/^\d{4}-\d{2}-\d{2}/.test(joining)?joining.slice(0,10):joining};
}
/**
 * What the company pays on top of gross: employer PF matching the employee's PF, employer ESIC 3.25% of gross when the
 * employee pays ESIC, gratuity 4.81% of earned basic (15/26 of a month's basic a year). Monthly CTC is gross plus these.
 */
export const EMPLOYER_ESIC=0.0325, GRATUITY=0.0481;
export function employerCost(s){
  const pf=round(s.deductions.pf??0), esic=(s.deductions.esic??0)>0?Math.ceil(s.gross*EMPLOYER_ESIC):0, gratuity=round((s.earnings.basic??0)*GRATUITY);
  return {pf,esic,gratuity,ctc:round(s.gross+pf+esic+gratuity)};
}
/** Financial year (April to March) of a month: '2026-11' → '2026-04'; '2027-02' → '2026-04'. */
export const yearStart=month=>{const [y,m]=month.split('-').map(Number);return (m>=4?y:y-1)+'-04';};
/** Year to date: the finalized slips of the financial year before this month, plus this month. */
export function yearToDate(month,earlier,current){
  const keys=['gross','net','pf','esic','pt','tds'], ytd=Object.fromEntries(keys.map(k=>[k,0]));
  const add=s=>{ytd.gross+=s.gross;ytd.net+=s.net;for(const k of ['pf','esic','pt','tds'])ytd[k]+=s.deductions?.[k]??0;};
  for(const s of earlier) add(s);
  add(current);
  for(const k of keys) ytd[k]=round(ytd[k]);
  return {from:yearStart(month),to:month,months:earlier.length+1,...ytd};
}
async function readYearToDate(db,employeeId,month,current){
  const earlier=(await db.query(`SELECT slip FROM hr_payroll_period WHERE employee_id=$1 AND month>=$2 AND month<$3 AND slip IS NOT NULL ORDER BY month`,
    [employeeId,yearStart(month),month])).rows.map(r=>r.slip);
  return yearToDate(month,earlier,current);
}
async function readStatutory(db,employee){
  const number=employeeNumber(employee.code);
  const register=number?(await db.query(`SELECT data->>'bankName' AS "bankName",data->>'accountNo' AS "accountNo",data->>'ifscCode' AS "ifscCode"
    FROM hr_employee_master_register WHERE hr_employee_number(data->>'employeeId')=$1 LIMIT 2`,[number])).rows:[];
  return statutoryDetails(employee.office,{joiningDate:employee.joining_date},register.length===1?register[0]:{});
}

/**
 * The payslip's reference and verification code, printed in its QR. The code is random (10 characters, about 50 bits)
 * and kept only in the slip, so a slip made or edited outside HR Pulse cannot carry a code Payroll accepts.
 */
const CODE_LETTERS='ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const slipRef=(month,code)=>'PSL/'+month+'/'+code;
export const verificationCode=()=>Array.from({length:10},()=>CODE_LETTERS[randomInt(CODE_LETTERS.length)]).join('');
const cleanCode=value=>String(value??'').toUpperCase().replace(/[^A-Z0-9]/g,'');
/**
 * HR Pulse's digital signature of a payslip: HMAC-SHA256 with the server's PAYSLIP_SIGNING_KEY over what the slip pays
 * and to whom. A slip changed after it was issued (in the database or on paper) no longer matches. Not a Class 3 DSC.
 */
const SIGNED=['ref','verifyCode','month','paidDays','days','gross','withheld','net','issuedAt'];
export function signedText(slip){
  const sorted=o=>Object.fromEntries(Object.keys(o||{}).sort().map(k=>[k,o[k]]));
  return JSON.stringify({...Object.fromEntries(SIGNED.map(k=>[k,slip[k]??null])),employee:{code:slip.employee?.code,name:slip.employee?.name},
    earnings:sorted(slip.earnings),deductions:sorted(slip.deductions)});
}
const signingKey=()=>String(process.env.PAYSLIP_SIGNING_KEY||'');
export const signSlip=(slip,key=signingKey())=>key.length>=32?createHmac('sha256',key).update(signedText(slip)).digest('hex'):null;
/** valid | changed | unsigned (issued without a signature) | unchecked (this server has no signing key). */
export function checkSignature(slip,key=signingKey()){
  if(!slip.signature) return 'unsigned';
  const expected=signSlip(slip,key);
  if(!expected) return 'unchecked';
  const a=Buffer.from(expected,'hex'),b=Buffer.from(String(slip.signature),'hex');
  return a.length===b.length&&timingSafeEqual(a,b)?'valid':'changed';
}
const validPan=value=>{const v=String(value??'').trim().toUpperCase();return /^[A-Z]{5}\d{4}[A-Z]$/.test(v)?v:'';};
const pdfName=slip=>`Payslip-${slip.employee.code}-${slip.month}.pdf`;

/**
 * Payroll › Payslip generation › Send to Site HR (owner, 29 Nov 2026): every finalized payslip of a site and month as
 * a PDF locked by the employee's PAN, to the site's HR Manager (Approval Master › Hierarchy) on the CALIBER HR bot,
 * to forward to each employee. A payslip whose employee has no valid PAN is not sent and is named in the answer.
 */
export const SLIPS_PER_MESSAGE=10;
async function sendSlips(db,profile,scope,input){
  const siteId=String(input.site??''), month=String(input.month??'');
  if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw fail('Choose the payroll month.');
  const site=(await db.query(`SELECT id,code,name FROM hr_records WHERE kind='sites' AND id::text=$1 AND ($2::text[] IS NULL OR id::text=ANY($2))`,[siteId,scope])).rows[0];
  if(!site) throw fail('Choose a site of your login.',403);
  const steps=(await db.query(`SELECT data FROM hr_records WHERE kind='joiningHierarchies' AND code=$1`,[site.code])).rows[0]?.data?.steps||[];
  const siteHr=[...new Set((steps.find(s=>s.label===SITE_HR_LABEL)?.approvers||[]).map(a=>String(a).trim().toLowerCase()).filter(Boolean))];
  if(!siteHr.length) throw fail(`Set the HR Manager (Site HR) for ${site.name} in Approval Master › Hierarchy first.`,409);
  const rows=(await db.query(`SELECT p.slip,e.data->'officeData'->>'PAN No.' AS pan FROM hr_payroll_period p JOIN hr_records e ON e.id=p.employee_id
    WHERE e.kind='employees' AND e.data->>'siteId'=$1 AND p.month=$2 AND p.slip IS NOT NULL ORDER BY e.name,e.code`,[String(site.id),month])).rows;
  if(!rows.length) throw fail(`No payslip of ${site.name} is finalized for ${monthName(month)}.`,409);
  const files=[],noPan=[];
  for(const r of rows){
    const pan=validPan(r.pan);
    if(!pan){noPan.push(r.slip.employee.code+' '+r.slip.employee.name);continue;}
    files.push({name:pdfName(r.slip),mime:'application/pdf',data:payslipPdf(r.slip,{password:pan})});
  }
  const parts=Math.ceil(files.length/SLIPS_PER_MESSAGE), batch=Date.now();
  for(let i=0;i<parts;i++){
    const chunk=files.slice(i*SLIPS_PER_MESSAGE,(i+1)*SLIPS_PER_MESSAGE);
    const message=[`🧾 Payslips · ${site.name} · ${monthName(month)}${parts>1?` (part ${i+1} of ${parts})`:''}`,'',
      `${chunk.length} payslip PDF${chunk.length>1?'s':''} attached. Each opens with that employee's PAN number in capital letters (for example ABCPX1234K).`,
      'Please forward each PDF to its employee. Do not share the PAN in the same message.',
      ...(i===0&&noPan.length?['',`Not sent, no valid PAN in the joining record (${noPan.length}): ${noPan.slice(0,20).join(', ')}${noPan.length>20?' …':''}`]:[]),
      '',`Sent by ${profile.name||profile.actor} from HR Pulse › Payroll.`].join('\n');
    await queueTelegram(db,`payslips:${site.id}:${month}:${batch}:${i}`,siteHr,message,'mt',null,chunk);
  }
  await db.query("INSERT INTO hr_audit(actor,action,kind,record_id,detail) VALUES($1,'SEND_PAYSLIPS','payroll',$2,$3)",[profile.actor,String(site.id),{month,site:site.name,sent:files.length,noPan:noPan.length,to:siteHr}]);
  return {site:site.name,month,sent:files.length,parts,to:siteHr,noPan};
}

/** Payroll › Verify a payslip: the reference and code from the QR; answers the slip's name, month and amounts when they match. */
async function verifySlip(db,scope,ref,code){
  const match=/^PSL\/(\d{4}-(0[1-9]|1[0-2]))\/(.{1,40})$/.exec(String(ref??'').trim().toUpperCase()), wanted=cleanCode(code);
  if(!match||wanted.length!==10) throw fail('Enter the payslip reference (PSL/YYYY-MM/Employee ID) and its 10-character code.');
  const rows=(await db.query(`SELECT p.slip FROM hr_payroll_period p JOIN hr_records e ON e.id=p.employee_id
    WHERE e.kind='employees' AND ($1::text[] IS NULL OR e.data->>'siteId'=ANY($1)) AND p.month=$2 AND p.slip->>'verifyCode'=$3`,[scope,match[1],wanted])).rows;
  // The Employee ID part as the slip prints it, or the same number typed another way (CMPL = CMLL = leading zeros).
  const typed=employeeNumber(match[3]);
  const slip=rows.map(r=>r.slip).find(s=>slipRef(s.month,s.employee.code).toUpperCase()===match[0]
    ||(!!typed&&s.month===match[1]&&employeeNumber(s.employee.code)===typed));
  if(!slip) return {valid:false};
  return {valid:true,ref:slipRef(slip.month,slip.employee.code),name:slip.employee.name,code:slip.employee.code,month:slip.month,
    paidDays:slip.paidDays,gross:slip.gross,net:slip.net,issuedAt:slip.issuedAt??null,signature:checkSignature(slip)};
}

/**
 * The Salary Head Master's heads of a joined employee for a month (on its 1st): only an HPC person with a skill category
 * (joining record, else their one Employee Master line). null when none apply; {error} when a formula fails, so the
 * screen says why and the structure is used. Before the tables exist, null.
 */
export async function readSalaryHeads(db,employee,month){
  const number=employeeNumber(employee.code),siteId=String(employee.site_id||'');
  if(!number||!siteId) return null;
  const lines=(await db.query(`SELECT data FROM hr_employee_master_register WHERE hr_employee_number(data->>'employeeId')=$1 LIMIT 2`,[number])).rows;
  const {skill,scheme}=personSkill(lines.length===1?lines[0].data:{},employee.office);
  if(scheme!=='HPC'||!skill) return null;
  const [master,entries]=await Promise.all([loadHeads(db),loadActiveEntries(db,{numbers:[number],sites:[siteId]})]);
  const found=headsFor(entries,{siteId,skill,number},month+'-01');
  if(!found) return null;
  const first=Object.entries(found.errors)[0];
  if(first) return {error:`${first[0]}: ${first[1]}`};
  const byCode=new Map(master.map(h=>[h.code,h]));
  const out=Object.entries(found.values).map(([code,value])=>{const h=byCode.get(code)||{};return {code,name:h.name||code,type:h.type||'Earning',per:h.per||'day',value,order:h.order??999};})
    .sort((a,b)=>a.order-b.order).map(({order,...line})=>line);
  if(!out.some(line=>line.type==='Earning')) return null;
  const rule=[found.siteEntry&&`${found.siteEntry.site} · category ${skill} from ${found.siteEntry.effectiveFrom} (${found.siteEntry.entryNo})`,
    found.personEntry&&`own entry from ${found.personEntry.effectiveFrom} (${found.personEntry.entryNo})`].filter(Boolean).join(' + ');
  return {skill,rule,lines:out};
}

/**
 * Bulk payslips (owner, 3 Dec 2026: "i need the bulk pay slip to be generated"): Payslip generation › Bulk payslips.
 * For a site and month every joined employee goes through the same GET and finalize as one employee does, each in its
 * own savepoint, so one error is listed and the rest go on. Paid days: what HR saved, else the locked Final Report.
 * Deductions reviewed on a full month are kept only when the Final Report also gives the full month; otherwise the
 * Final Report's paid days are saved (which clears the review, as a saved paid days always does) and the employee is
 * listed to review PF / ESIC / PT / TDS and generate again. Not reviewed: skipped and listed.
 */
export const BULK_PAGE=40;
async function siteInScope(db,scope,siteId){
  const site=(await db.query(`SELECT id,code,name FROM hr_records WHERE kind='sites' AND id::text=$1 AND ($2::text[] IS NULL OR id::text=ANY($2))`,[String(siteId??''),scope])).rows[0];
  if(!site) throw fail('Choose a site of your login.',403);
  return site;
}
const validMonth=month=>{if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(String(month??'')))throw fail('Choose the payroll month.');return String(month);};
/* No bank details, no payslip (owner, 21 Dec 2026: "if the bank details are not showing … it should get an error while
   salary processing as no bank details"; of the choices, "Yes, build it": Bulk payslips lists such people and does
   not generate their payslip until it is entered). Read as the Employee Master's Bank Details shows it: the joining
   form first, then the one Employee Master line of the number with its workbook columns. */
export const NO_BANK_REASON='No bank details. Enter the bank name, IFSC code and account no. in Employee Master (or from HR Analytics), then generate again.';
export async function bankOnRecord(db,employee){
  const form=(await db.query("SELECT data->'officeData' AS office FROM hr_records WHERE id=$1 AND kind='employees'",[employee.id])).rows[0]?.office??{};
  const own=key=>String(form?.[key]??'').trim();
  if((own('New Account No')||own('Bank Account No'))&&own('IFSC Code'))return true;
  const number=employeeNumber(employee.code);
  const lines=number?(await db.query("SELECT data FROM hr_employee_master_register WHERE hr_employee_number(data->>'employeeId')=$1 LIMIT 2",[number])).rows:[];
  if(lines.length!==1)return false;
  const bank=reportBankDetails(lines[0].data??{});
  return Boolean((own('New Account No')||own('Bank Account No')||bank.accountNo.trim())&&(own('IFSC Code')||bank.ifscCode.trim()));
}
export async function bulkOne(db,profile,employee,month,run=payroll,bank=async()=>true){
  const row={code:employee.code,name:employee.name},params=new URLSearchParams({employee:employee.id,month});
  const skip=reason=>({...row,status:'skipped',reason});
  const data=await run(db,profile,'GET',params,{});
  if(data.slip) return {...row,status:'already'};
  if(data.exitMonth&&month>=data.exitMonth) return skip('Payroll is closed by the full and final settlement.');
  if(!(await bank(db,employee))) return skip(NO_BANK_REASON);
  if(!data.preview) return skip(data.salaryHeads?.error?`Salary Head Master: ${data.salaryHeads.error}`:'No salary structure for this month.');
  const structureMonth=data.history.find(s=>s.month<=month)?.month??null;
  if(data.inputs.paidDays===undefined||data.inputs.paidDays===null){
    const a=data.attendance;
    if(!a) return skip('No Final Report attendance for this employee number.');
    if(a.counts.notLocked) return skip(`Final Report: ${a.counts.notLocked} day${a.counts.notLocked>1?'s':''} not locked yet.`);
    if(a.paidDays!==data.preview.days){
      await run(db,profile,'POST',params,{action:'days',paidDays:a.paidDays,version:data.version,structureMonth});
      return {...row,status:'review',reason:`Paid days set to ${a.paidDays} from the Final Report. Review PF / ESIC / PT / TDS, then generate again.`};
    }
  }
  if(!data.inputs.statutoryReviewed) return skip('PF / ESIC / PT / TDS not reviewed and saved.');
  if(data.preview.net<0) return skip('Deductions exceed earnings.');
  await run(db,profile,'POST',params,{action:'finalize',version:data.version,structureMonth});
  return {...row,status:'issued',paidDays:data.preview.paidDays,net:data.preview.net};
}
export async function bulkFinalize(db,profile,scope,input,run=payroll){
  const month=validMonth(input.month),site=await siteInScope(db,scope,input.site),offset=Math.max(0,Math.floor(Number(input.offset)||0));
  const people=(await db.query(`SELECT id,code,name FROM hr_records WHERE kind='employees' AND data->>'siteId'=$1 AND status IN ('ACTIVE','APPROVED','INACTIVE') ORDER BY name,code,id`,[String(site.id)])).rows;
  const page=people.slice(offset,offset+BULK_PAGE),results=[];
  for(const person of page){
    await db.query('SAVEPOINT payroll_bulk_one');
    try{results.push(await bulkOne(db,profile,person,month,run,bankOnRecord));await db.query('RELEASE SAVEPOINT payroll_bulk_one');}
    catch(e){await db.query('ROLLBACK TO SAVEPOINT payroll_bulk_one');results.push({code:person.code,name:person.name,status:'skipped',reason:e.status?e.message:'Could not be generated: '+(e.message||'error')});}
  }
  const count=s=>results.filter(r=>r.status===s).length;
  await db.query("INSERT INTO hr_audit(actor,action,kind,record_id,detail) VALUES($1,'BULK_PAYSLIPS','payroll',$2,$3)",
    [profile.actor,String(site.id),{month,site:site.name,offset,issued:count('issued'),review:count('review'),skipped:count('skipped'),already:count('already')}]);
  const done=offset+page.length;
  return {site:site.name,month,total:people.length,done,next:done<people.length?done:null,results};
}
/** The finalized payslips of a site and month, with the PAN of each joining record (only for locking the PDFs). */
async function siteSlipRows(db,scope,input){
  const month=validMonth(input.month),site=await siteInScope(db,scope,input.site);
  const rows=(await db.query(`SELECT p.slip,e.data->'officeData'->>'PAN No.' AS pan FROM hr_payroll_period p JOIN hr_records e ON e.id=p.employee_id
    WHERE e.kind='employees' AND e.data->>'siteId'=$1 AND p.month=$2 AND p.slip IS NOT NULL ORDER BY e.name,e.code`,[String(site.id),month])).rows;
  if(!rows.length) throw fail(`No payslip of ${site.name} is finalized for ${monthName(month)}.`,409);
  return {site,month,rows};
}
/** Every finalized payslip of the site and month as PAN-locked PDFs in one ZIP; no valid PAN: left out and named. */
async function bulkZip(db,scope,input){
  const {site,month,rows}=await siteSlipRows(db,scope,input);
  const files=[],noPan=[];
  for(const r of rows){const pan=validPan(r.pan);if(pan)files.push({name:pdfName(r.slip),data:payslipPdf(r.slip,{password:pan})});else noPan.push(r.slip.employee.code+' '+r.slip.employee.name);}
  if(!files.length) throw fail(`No employee of ${site.name} with a finalized payslip has a valid PAN, so no PDF can be locked.`,409);
  return {name:`Payslips-${String(site.name).replace(/[^A-Za-z0-9]+/g,'-')}-${month}.zip`,data:zipFiles(files).toString('base64'),count:files.length,noPan};
}

const scoped="kind='employees' AND ($1::text[] IS NULL OR data->>'siteId'=ANY($1))";
export async function payroll(db,profile,method,params,input) {
  const menus=profile.permissions.hrDesktopAccess||[];
  if(!menus.includes('Payroll Management')) throw fail('Payroll Management is not assigned to your account.',403);
  const scope=await siteIds(db,profile);
  const employeeId=params.get('employee'), month=params.get('month');
  if(method==='GET'&&params.has('verify')) return verifySlip(db,scope,params.get('verify'),params.get('code'));
  if(method==='POST'&&input?.action==='sendSlips') return sendSlips(db,profile,scope,input);
  if(method==='POST'&&input?.action==='bulkFinalize') return bulkFinalize(db,profile,scope,input);
  if(method==='GET'&&params.get('bulk')==='zip') return bulkZip(db,scope,{site:params.get('site'),month:params.get('month')});
  if(method==='GET'&&params.get('bulk')==='slips'){const {site,month,rows}=await siteSlipRows(db,scope,{site:params.get('site'),month:params.get('month')});return {site:site.name,month,slips:rows.map(r=>r.slip)};}
  if(method==='GET'&&params.has('sites')) return payrollSites(db,scope);
  if(method==='GET'&&!employeeId) {
    return (await db.query(`SELECT id,code,name FROM hr_records WHERE ${scoped}
      AND (status IN ('ACTIVE','APPROVED','INACTIVE') OR EXISTS
      (SELECT 1 FROM hr_payroll_period WHERE employee_id=hr_records.id)) ORDER BY name,code`,[scope])).rows;
  }
  if(!employeeId||!/^\d{4}-(0[1-9]|1[0-2])$/.test(month||'')||month<'1900-01') throw fail('Select an employee and payroll month.');
  const employee=(await db.query(`SELECT e.id,e.name,e.code,e.status,coalesce(site.name,'') AS site,
    coalesce(nullif(des.name,''),e.data->>'designation',e.data#>>'{fields,Designation}',e.data#>>'{officeData,Designation}','') AS designation,
    coalesce(nullif(dep.name,''),e.data->>'department',e.data#>>'{fields,Department}',e.data#>>'{officeData,Department}','') AS department,
    coalesce(e.data->'officeData','{}'::jsonb) AS office,e.data->>'joiningDate' AS joining_date,e.data->>'siteId' AS site_id
    FROM hr_records e
    LEFT JOIN hr_records site ON site.id::text=e.data->>'siteId' AND site.kind='sites'
    LEFT JOIN hr_records dep ON dep.id::text=e.data->>'departmentId' AND dep.kind='departments'
    LEFT JOIN hr_records des ON des.id::text=e.data->>'designationId' AND des.kind='designations'
    WHERE e.kind='employees' AND ($1::text[] IS NULL OR e.data->>'siteId'=ANY($1)) AND e.id=$2 ${method==='POST'?'FOR UPDATE OF e':''}`,[scope,employeeId])).rows[0];
  if(!employee) throw fail('Employee unavailable.',404);
  const history=(await db.query('SELECT month,amounts,reason FROM hr_salary_structure WHERE employee_id=$1 ORDER BY month DESC',[employeeId])).rows;
  const structure=history.find(s=>s.month<=month);
  const period=(await db.query('SELECT * FROM hr_payroll_period WHERE employee_id=$1 AND month=$2',[employeeId,month])).rows[0];
  const exit=(await db.query('SELECT month FROM hr_payroll_period WHERE employee_id=$1 AND settlement IS NOT NULL',[employeeId])).rows[0];
  const inputs=period?.inputs??{};
  // A finalized slip keeps the training it was issued with; only an open month reads the master.
  const training=period?.slip?null:await readPaidTraining(db,employee.code,month);
  // Loan and Advances: the month's due of each loan; finalize locks the loans so the amount cannot change under it.
  const loans=period?.slip?null:await readLoanRecovery(db,employee.code,month,{lock:method==='POST'&&input?.action==='finalize'});
  // Salary Increment: the approved arrears of the month; a finalized slip keeps what it was issued with.
  const arrears=period?.slip?null:await readIncrementArrear(db,employee.code,month,{lock:method==='POST'&&input?.action==='finalize'});
  // Mess Master: the joining record's mess rule on the saved master; a finalized slip keeps what it was issued with.
  const mess=period?.slip?null:messFor(employee.office,await loadMessMaster(db));
  // Salary Head Master: an HPC person's heads replace the structure; a finalized slip keeps what it was issued with.
  const headsRead=period?.slip?null:await readSalaryHeads(db,employee,month);
  const heads=headsRead?.lines?headsRead:null;
  // The Final Report of an open month (a finalized slip keeps the attendance it was issued with): the paid days hint, the
  // payslip strip and the PH days that take no mess.
  const attendance=period?.slip||params.has('pdf')?null:await readAttendance(db,employee.code,month,attendanceOptions(employee.office));
  const messPhOff=attendance?.messPhOff??0;
  const preview=structure||heads?calculatePayroll(structure?.amounts??null,inputs,month,training?.amount??0,loans?.amount??0,mess,heads,messPhOff,arrears?.amount??0):null;
  if(method==='GET'&&params.has('pdf')){
    if(!period?.slip) throw fail('Finalize this payroll first.',409);
    const pan=validPan(employee.office?.['PAN No.']);
    if(!pan) throw fail(`${employee.name} has no valid PAN in the joining record, so the payslip PDF cannot be locked. Add the PAN under Update Existing Employee.`,409);
    return {name:pdfName(period.slip),data:payslipPdf(period.slip,{password:pan}).toString('base64')};
  }
  if(method==='GET'){
    const {office,joining_date,site_id,...shown}=employee;
    return {employee:shown,history,inputs,preview,attendance,paidTraining:training,loanRecovery:loans,incrementArrear:arrears,mess,salaryHeads:headsRead,version:period?.version??0,slip:period?.slip??null,settlement:period?.settlement??null,exitMonth:exit?.month??null,
      // Gratuity (gratuity.mjs): the claim that decides the Gratuity box of Full & final settlement; it is never typed.
      gratuityClaim:await readSettlementGratuity(db,employee.code)};
  }
  if(exit && (month>=exit.month || !period?.slip)) throw fail('Full and final settlement has closed this employee’s payroll.',409);
  const {action}=input;
  if(input.version!==(period?.version??0)||input.structureMonth!==(structure?.month??null))
    throw fail('Payroll changed. Reload the period before saving.',409);
  if(period?.slip && action!=='settlement') throw fail('This payroll is finalized.',409);
  if(['structure','revision'].includes(action)){
    if(!['ACTIVE','APPROVED'].includes(employee.status)) throw fail('Salary structures require an active employee.');
    if(action==='structure'?history.length>0:!structure||month<=history[0].month)
      throw fail('Use the initial structure once, then revise from a later month.',409);
    const later=await db.query('SELECT 1 FROM hr_payroll_period WHERE employee_id=$1 AND month >= $2 AND slip IS NOT NULL LIMIT 1',[employeeId,month]);
    if(later.rowCount) throw fail('A finalized payroll already covers this effective period.',409);
    const amounts=numbers(input,groups.structure);
    if(!amounts.basic) throw fail('Basic salary must be positive.');
    const reason=typeof input.reason==='string'?input.reason.trim():'';
    if(reason.length>500 || (action==='revision'&&!reason)) throw fail('Enter a revision reason of up to 500 characters.');
    await db.query('INSERT INTO hr_salary_structure(employee_id,month,amounts,reason,actor) VALUES($1,$2,$3,$4,$5)',[employeeId,month,amounts,reason,profile.actor]);
    await db.query("UPDATE hr_payroll_period SET inputs=inputs-'statutoryReviewed',version=version+1 WHERE employee_id=$1 AND month >= $2 AND slip IS NULL",[employeeId,month]);
  } else {
    if(!structure&&!heads) throw fail(headsRead?.error?`Salary Head Master: ${headsRead.error}. Correct the site's values or save a salary structure.`:'Save an effective salary structure first.');
    let slip=null,settlement=null;
    if(action==='finalize'){
      if(!inputs.statutoryReviewed) throw fail('Review and save statutory deductions before finalizing.');
      if(preview.net<0) throw fail('Deductions exceed earnings.');
      slip={...preview,employee:{name:employee.name,code:employee.code,site:employee.site,designation:employee.designation,department:employee.department},
        month,structureMonth:structure?.month??null,rates:heads?Object.fromEntries(heads.lines.filter(l=>l.type!=='Reference').map(l=>[headKey(l.code),l.value])):{...structure.amounts},...(OT_PAID?{hours:inputs.hours??0}:{}),
        ...(heads?{salaryHeads:heads}:{}),
        attendance,...(training?.amount>0?{paidTraining:training}:{}),...(loans?.amount>0?{loanRecovery:loans}:{}),...(arrears?.amount>0?{incrementArrear:arrears}:{}),...(preview.deductions.mess>0?{mess}:{}),issuedAt:new Date().toISOString(),
        statutory:await readStatutory(db,employee),employer:employerCost(preview),ytd:await readYearToDate(db,employeeId,month,preview),
        ref:slipRef(month,employee.code),verifyCode:verificationCode()};
      const signature=signSlip(slip);
      if(signature) slip.signature=signature;
      await recordPayrollRecovery(db,loans,month,slip.ref,profile.actor);
      // The increment arrears on this payslip are paid here: Pulse-II's salary sheet no longer gets them.
      await recordPayrollArrear(db,arrears,slip.ref);
    } else if(action==='settlement'){
      if(!period?.slip) throw fail('Finalize the last monthly payroll first.');
      const later=await db.query('SELECT 1 FROM hr_payroll_period WHERE employee_id=$1 AND month>$2 AND slip IS NOT NULL LIMIT 1',[employeeId,month]);
      if(later.rowCount) throw fail('Use the last finalized payroll month.');
      const values=numbers(input,groups.settlement);
      // Gratuity is the approved claim's amount (Payroll Management › Gratuity), never a typed figure; the claim is then paid.
      const gratuityClaim=await readSettlementGratuity(db,employee.code,{lock:true});
      values.gratuity=settlementGratuity(gratuityClaim,values.gratuity);
      await recordSettlementGratuity(db,gratuityClaim,month,profile.actor);
      settlement={...values,net:round(period.slip.net+values.leaveEncashment+values.gratuity+values.otherDues-values.recovery-values.alreadyPaid)};
    } else if(action==='days'){
      calculatePayroll(structure?.amounts??null,{...inputs,paidDays:numbers(input,['paidDays']).paidDays},month,training?.amount??0,loans?.amount??0,mess,heads,messPhOff,arrears?.amount??0);
      inputs.paidDays=input.paidDays;
    } else if(['adjustments','overtime','bonus','statutory'].includes(action)){
      if(action==='overtime'&&!OT_PAID) throw fail('OT is not calculated for now.');
      const values=numbers(input,groups[action]);
      if(action==='overtime'&&(values.hours>744 || (values.hours>0 && !values.hourlyRate))) throw fail('Check overtime hours and hourly rate.');
      Object.assign(inputs,values);
    } else throw fail('Unknown payroll operation.');
    if(!slip&&!settlement) inputs.statutoryReviewed=action==='statutory';
    await db.query(`INSERT INTO hr_payroll_period(employee_id,month,inputs,slip,settlement) VALUES($1,$2,$3,$4,$5)
      ON CONFLICT(employee_id,month) DO UPDATE SET inputs=excluded.inputs,version=hr_payroll_period.version+1,
      slip=COALESCE(hr_payroll_period.slip,excluded.slip),settlement=COALESCE(hr_payroll_period.settlement,excluded.settlement)`,[employeeId,month,inputs,slip,settlement]);
  }
  await db.query("INSERT INTO hr_audit(actor,action,kind,record_id,detail) VALUES($1,$2,'payroll',$3,$4)",[profile.actor,action,employeeId,{month}]);
  return {ok:true};
}
