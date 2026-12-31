// Payroll Management › Payroll Processing › Payslip generation › Payslips from Salary Processing.
// Owner, 12 December 2026: payslips for imported Employee Master employees too ("Yes, add them"); asked which figures,
// "Salary Processing sheet", and asked when, "As soon as sheet is saved". So every line of a site's saved Pulse-II
// sheets (HPC and Non-HPC) is a payslip: drivers, operators and people with no joining record included. The figures are
// the sheet's own; nothing is worked out again here and nothing is stored, so a sheet saved again gives the new figures.
// A sheet the Directors have not approved marks its payslips Provisional. These slips have no verification code, QR or
// signature (those belong to the payslips HR Pulse finalizes), and nothing in Pulse-II or HR Pulse is changed.
// The day-wise attendance strip is the locked Final Report (owner, 12 December 2026: "Yes, add it"), as on the finalized
// payslips; a person with no locked day of the month has none. It never changes the sheet's paid days or pay.
import {siteIds} from './scope.mjs';
import {SITE_NAMES} from './mis-site-move.mjs';
import {employeeNumber} from './lpc-rule.mjs';
import {employeeSourceFields,reportBankDetails} from './employee-master-register.mjs';
import {statutoryDetails,attendanceDays} from './payroll.mjs';
import {payslipPdf} from './payslip-pdf.mjs';
import {zipFiles} from './zip.mjs';

const MIS_ORIGIN='https://pulse-ll.cmll.in';
const SCHEMES=['HPC','FIX'];
const fail=(message,status=400)=>Object.assign(new Error(message),{status});
const num=n=>Number(n)||0;
const round2=n=>Math.round(num(n)*100)/100;
const text=v=>String(v??'').trim();
const validPan=value=>{const v=text(value).toUpperCase().replace(/\s+/g,'');return /^[A-Z]{5}\d{4}[A-Z]$/.test(v)?v:'';};
// One value among the names a column goes by; two different ones are no value, so nobody gets another person's detail.
const only=values=>{const set=[...new Set(values.map(text).filter(Boolean))];return set.length===1?set[0]:'';};

/** The identity details of a number: the joining record first, else its Employee Master lines. pan stays on the server. */
export function personDetails(joined,lines){
  const sources=lines.map(data=>employeeSourceFields(data).sourceValues);
  const column=(...keys)=>only(sources.flatMap(values=>keys.map(key=>values[key])));
  const office=joined?.office||{};
  const banks=lines.map(data=>reportBankDetails(data)).filter(b=>b.accountNo);
  const bank=new Set(banks.map(b=>b.accountNo)).size===1?banks[0]:{};
  const pan=validPan(office['PAN No.'])||only([...new Set(sources.flatMap(v=>[v.PANNO,v.PANCARDNUMBER,v.PANCRD].map(validPan)))]);
  const merged={...office,
    'PAN No.':pan,
    UAN:text(office.UAN)||text(office['UAN No.'])||column('UANNO','UANNUMBER','UAN'),
    'PF Account No':text(office['PF Account No'])||column('PFACCOUNTNO'),
    'ESIC Account No':text(office['ESIC Account No'])||column('ESICACCOUNTNO','ESICNO'),
    'Joining Date *':text(office['Joining Date *'])||text(office['Joining Date'])||column('JOININGDATE')};
  return {pan,statutory:statutoryDetails(merged,{},bank),
    department:only(lines.map(d=>d.department)),designation:only(lines.map(d=>d.designation))};
}

/** One saved sheet line as a payslip: the sheet's own earnings, deductions and pay. Ex-gratia is inside gross and net. */
export function sheetSlip(line,{month,scheme,site,run},details={}){
  const number=employeeNumber(line.number||line.employeeId);
  const code=text(line.employeeId)||'CMPL'+number;
  const split=num(line.otherAllowance)>0&&num(line.basic)>0;
  const earnings={basic:split?num(line.basic):num(line.earning)};
  const put=(into,key,value)=>{if(num(value))into[key]=round2(value);};
  if(split)put(earnings,'otherAllowance',line.otherAllowance);
  put(earnings,'otherIncome',num(line.earnedOtherIncome)+num(line.otherIncome));
  put(earnings,'arrear',line.arrear);
  put(earnings,'exGratia',line.exGratia);
  const deductions={pf:round2(line.epf),esic:round2(line.esic),pt:round2(line.pt),tds:round2(line.tds)};
  put(deductions,'mess',line.mess);
  put(deductions,'salaryAdvance',line.salaryAdvance);
  put(deductions,'loanRecovery',line.loanAdvance);
  put(deductions,'deduction',line.otherDeduction);
  const approved=run?.status==='approved';
  return {month,days:num(line.monthDays),paidDays:num(line.payableDays),
    earnings,deductions,
    gross:round2(num(line.gross)+num(line.exGratia)),withheld:round2(line.deductions),net:round2(line.toPay??line.net),
    rates:num(line.rate)?{basic:num(line.rate)}:num(line.fixedSalary)?{basic:num(line.fixedSalary)}:{},
    employee:{name:text(line.name),code,site,designation:text(line.designation)||details.designation||'',department:details.department||''},
    statutory:details.statutory,attendance:details.attendance||null,
    ref:'PSL/'+month+'/'+code,
    sheet:{calcNo:text(run?.calcNo),scheme,stage:text(run?.stage),approved}};
}

export function createSheetPayslips(pool,{request=fetch,key=()=>process.env.MIS_SYNC_KEY,origin=MIS_ORIGIN}={}){
  const read=async fn=>{const db=await pool.connect();try{return await fn(db);}finally{db.release();}};
  async function sheetOf(site,month,scheme){
    const secret=key();
    if(!secret)throw fail('Payslips from Salary Processing are not connected to Pulse-II on this server (MIS_SYNC_KEY).',503);
    const url=new URL('/api/integrations/hr/salary-hold/lpc',origin);
    for(const [k,v] of Object.entries({site,month,scheme}))url.searchParams.set(k,v);
    let response;
    try{response=await request(url,{headers:{'X-HR-Pulse-Key':secret,Accept:'application/json'},redirect:'error',signal:AbortSignal.timeout(25000)});}
    catch{throw fail('Pulse-II could not be reached. Try again in a minute.',503);}
    const result=await response.json().catch(()=>null);
    if(!response.ok)throw fail(response.status===401?'Payslips are not connected to Pulse-II (the shared key does not match).':response.status===404?'Pulse-II does not give the salary sheet to HR Pulse yet.':result?.error||`Pulse-II answered ${response.status}.`,response.status===401||response.status===404?503:response.status>=500?502:response.status);
    return result||{};
  }
  /** What Pulse-II's salary master took of the banks approved here: Map(number → {last4, receivedAt}). Asking makes it take them now. */
  async function approvedReceived(){
    const secret=key();
    if(!secret)throw fail('Not connected to Pulse-II on this server (MIS_SYNC_KEY).',503);
    const response=await request(new URL('/api/integrations/hr/salary-hold/approved-banks',origin),{headers:{'X-HR-Pulse-Key':secret,Accept:'application/json'},redirect:'error',signal:AbortSignal.timeout(20000)});
    if(!response.ok)throw fail(`Pulse-II answered ${response.status}.`,502);
    const result=await response.json();
    if(!Array.isArray(result?.banks))throw fail('Pulse-II did not send the list.',502);
    return new Map(result.banks.map(one=>[String(one.number),{last4:String(one.last4||''),receivedAt:one.receivedAt||''}]));
  }
  /** The details of the numbers, read after Pulse-II answered. */
  async function detailsOf(numbers,month){
    const joined=new Map(),register=new Map(),locked=new Map();
    const [year,m]=month.split('-').map(Number),last=month+'-'+new Date(Date.UTC(year,m,0)).getUTCDate();
    if(numbers.length)await read(async db=>{
      for(const r of (await db.query(`SELECT hr_employee_number(code) AS number,data->'officeData' AS office FROM hr_records
        WHERE kind='employees' AND status IN ('ACTIVE','APPROVED','INACTIVE') AND hr_employee_number(code)=ANY($1::text[])`,[numbers])).rows)
        joined.set(r.number,[...(joined.get(r.number)||[]),r]);
      for(const r of (await db.query(`SELECT hr_employee_number(data->>'employeeId') AS number,data FROM hr_employee_master_register
        WHERE hr_employee_number(data->>'employeeId')=ANY($1::text[])`,[numbers])).rows)
        register.set(r.number,[...(register.get(r.number)||[]),r.data]);
      for(const r of (await db.query(`SELECT hr_employee_number(employee_code) AS number,to_char(day,'YYYY-MM-DD') AS day,status FROM hr_dat_final
        WHERE day BETWEEN $2::date AND $3::date AND hr_employee_number(employee_code)=ANY($1::text[]) ORDER BY day,site_id`,[numbers,month+'-01',last])).rows)
        locked.set(r.number,[...(locked.get(r.number)||[]),r]);
    });
    // Two joining records on one number are not guessed between.
    return new Map(numbers.map(n=>[n,{...personDetails(joined.get(n)?.length===1?joined.get(n)[0]:null,register.get(n)||[]),
      attendance:locked.has(n)?attendanceDays(month,locked.get(n)):null}]));
  }

  /**
   * GET /api/payroll?sheet=slips|pdf|zip&site=&month=[&number=] (Payroll Management, the login's sites).
   * slips: every payslip of the site's saved sheets; pdf: one, locked by PAN; zip: all of them, each locked by its PAN.
   */
  async function sheetPayslips(profile,params){
    if(!(profile.permissions?.hrDesktopAccess||[]).includes('Payroll Management'))throw fail('Payroll Management is not assigned to your account.',403);
    const form=String(params.get('sheet')),month=String(params.get('month')??'');
    if(!['slips','pdf','zip'].includes(form))throw fail('Choose the payslips to show.');
    if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))throw fail('Choose the month.');
    const site=await read(async db=>{
      const scope=await siteIds(db,profile);
      return (await db.query(`SELECT id,code,name FROM hr_records WHERE kind='sites' AND id::text=$1 AND ($2::text[] IS NULL OR id::text=ANY($2))`,[String(params.get('site')??''),scope])).rows[0];
    });
    if(!site)throw fail('Choose a site of your login.',403);
    const misSite=SITE_NAMES[site.code]||site.name;
    // One after the other: a site has at most these two sheets.
    const sheets=[];
    for(const scheme of SCHEMES)sheets.push({scheme,...await sheetOf(misSite,month,scheme)});
    const saved=sheets.filter(s=>s.run);
    let lines=saved.flatMap(s=>(Array.isArray(s.lines)?s.lines:[]).map(line=>({line,scheme:s.scheme,run:s.run})));
    if(form==='pdf'){
      const wanted=employeeNumber(params.get('number'));
      lines=lines.filter(x=>employeeNumber(x.line.number||x.line.employeeId)===wanted);
      if(!wanted||!lines.length)throw fail('This employee is not on the saved salary sheet of the site and month.',404);
    }
    const details=await detailsOf([...new Set(lines.map(x=>employeeNumber(x.line.number||x.line.employeeId)).filter(Boolean))],month);
    const made=lines.map(x=>{const number=employeeNumber(x.line.number||x.line.employeeId),d=details.get(number)||{};
      return {number,pan:d.pan||'',slip:sheetSlip(x.line,{month,scheme:x.scheme,site:site.name,run:x.run},d)};})
      .sort((a,b)=>a.slip.employee.name.localeCompare(b.slip.employee.name)||a.slip.employee.code.localeCompare(b.slip.employee.code));
    const fileName=slip=>`Payslip-${slip.employee.code.replace(/[^A-Za-z0-9]+/g,'-')}-${month}.pdf`;
    if(form==='pdf'){
      const one=made[0];
      if(!one.pan)throw fail(`${one.slip.employee.name} has no valid PAN in Employee Master, so the payslip PDF cannot be locked. Add the PAN, or use Print.`,409);
      return {name:fileName(one.slip),data:payslipPdf(one.slip,{password:one.pan}).toString('base64')};
    }
    if(form==='zip'){
      if(!made.length)throw fail(`No salary sheet is saved in Salary Processing for ${site.name} for this month.`,409);
      const files=[],noPan=[];
      for(const one of made){
        if(one.pan)files.push({name:fileName(one.slip),data:payslipPdf(one.slip,{password:one.pan})});
        else noPan.push(one.slip.employee.code+' '+one.slip.employee.name);
      }
      if(!files.length)throw fail(`No employee on the ${site.name} sheet has a valid PAN in Employee Master, so no PDF can be locked.`,409);
      return {name:`Payslips-${String(site.name).replace(/[^A-Za-z0-9]+/g,'-')}-${month}.zip`,data:zipFiles(files).toString('base64'),count:files.length,noPan};
    }
    return {site:site.name,month,sheets:saved.map(s=>({scheme:s.scheme,calcNo:text(s.run.calcNo),stage:text(s.run.stage),approved:s.run.status==='approved'})),
      people:made.map(one=>({number:one.number,hasPan:!!one.pan,slip:one.slip}))};
  }
  // sheetOf: also read by driver-master.mjs (who was paid at a site for a month).
  return {sheetPayslips,sheetOf,approvedReceived};
}
