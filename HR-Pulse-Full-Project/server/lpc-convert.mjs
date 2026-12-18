// Payroll Management › LPC Salary › Convert Non-HPC → LPC / Convert HPC → LPC.
// Owner, 7 Dec 2026: "the salary slip mentioned for LPC is ok....mujhe salary creation ke liye tab do / HPC & non_HPC ko
// LPC me convert karne ke liye tab do..taki click karne par sidhe lpc ka salary generate ho done HPC and non-hpc ke liye".
// His November salary was made in Pulse-II's Salary Processing (one saved sheet per site, month and scheme: HPC, and
// FIX = Non-HPC with Site Staff). One click reads that saved sheet from Pulse-II (key only, read only:
// /api/integrations/hr/salary-hold/lpc) and gives the LPC salary sheet and one conversion slip per employee.
// Nothing is changed: not the sheet, its approval, holds or bank file, and no attendance ("ye sab karte waqt kuch bhi
// alag mat karna ... mera salary ban gaya hai"; "no attendence should be changed or salary should be changed").
//
// Non-HPC (owner's handwritten note, 7 Dec 2026): earned salary ÷ wage rate (30000 ÷ 1409 = 21.29); the whole days, at
//   most 26, × rate = A-BASIC; the decimal and any days above 26 = B-OTHER ALLOWANCE; EPF on A-Basic (12%, ₹3,000 above
//   ₹25,000). That EPF is the LPC salary's EPF (owner, 7 Dec 2026: "over write EPF Amount ... employee wise"), so its total
//   deductions, net and to pay follow it; every other deduction, other income and arrear stay as on the sheet. Pulse-II's
//   sheet itself is not changed.
//   Wage rate: the site's GOVBASIC in Salary Head Master on the 1st of the month (the person's own entry over it), else
//   the HPC rate of the skill category. Skill: Pulse-II's line, else the joining record / the one Employee Master line.
// HPC (owner's note): basic days = paid days, at most 26; x = the days above 26. A-BASIC = rate × basic days, B-OTHER
//   ALLOWANCE = the earned wages − A-Basic (rate × x). Every other column stays in its place, as in the salary.
import {payrollSiteName} from './payroll-sites.mjs';
import {LPC_DAYS_MAX,LPC_PF,employeeNumber,lpcRate} from './lpc-rule.mjs';
import {siteIds} from './scope.mjs';
import {SITE_NAMES} from './mis-site-move.mjs';
import {loadActiveEntries,headsFor} from './salary-heads.mjs';
import {skillCode,categorySkill} from './salary-classification.mjs';

const MIS_ORIGIN='https://pulse-ll.cmll.in';
const fail=(message,status=400)=>Object.assign(new Error(message),{status});
const money=n=>Math.round(Number(n)||0);
const round2=n=>Math.round((Number(n)||0)*100)/100;
const num=n=>Number(n)||0;
const pfOn=basic=>basic>LPC_PF.ceiling?{pfFixed:true,epf:LPC_PF.fixed}:{pfFixed:false,epf:money(basic*LPC_PF.rate)};
export const CONVERT_SCHEMES=Object.freeze({HPC:'HPC',FIX:'Non-HPC'});

/** The columns of the sheet that stay as made: other earnings, deductions and the pay. */
const asMade=line=>({earnedOtherIncome:money(line.earnedOtherIncome),otherIncome:money(line.otherIncome),arrear:money(line.arrear),gross:money(line.gross),
  sheetEpf:money(line.epf),esic:money(line.esic),pt:money(line.pt),mess:round2(line.mess),tds:money(line.tds),salaryAdvance:money(line.salaryAdvance),
  loanAdvance:money(line.loanAdvance),otherDeduction:money(line.otherDeduction),deductions:round2(line.deductions),net:round2(line.net),
  // After net, as on the salary sheet (owner, 7 Dec 2026): OT days, PH worked (ex-gratia days), total days, ex-gratia, total pay.
  otDays:round2(line.otDays),phWorkedDays:round2(line.phWorkedDays),totalDays:round2(line.totalDays),exGratia:money(line.exGratia),toPay:round2(line.toPay),
  // A PH not worked but paid (PH-P) is ex-gratia, never salary (owner, 7 Dec 2026, Pulse-II PR 783: "agar PH-P (not worked)
  // hai to salary me nahi sirf egrashia me jana chhiye dono ke liye", then "apply the same for LPC salary for both"). Pulse-II's
  // sheet has it out of earning and gross and inside ex-gratia; phPaidDays is null on a line saved before (Re-run salary).
  phPaidDays:line.phPaidDays==null?null:round2(line.phPaidDays),
  sheetDeductions:round2(line.deductions),sheetNet:round2(line.net),sheetToPay:round2(line.toPay)});

/** One Non-HPC line of the saved sheet, converted. rate: the wage rate a day (0 = no category, no split). */
export function convertNonHpc(line,rate){
  const earning=money(line.earning),paidDays=num(line.payableDays),base={monthDays:num(line.monthDays),paidDays,fixedSalary:money(line.fixedSalary),earning,rate:rate||0,...asMade(line)};
  if(!(rate>0))return {...base,unitDays:null,lpcDays:null,basic:earning,otherAllowance:0,epf:base.sheetEpf,pfFixed:false,problems:['No skill category (A–D): no LPC split, EPF as on the sheet']};
  const unitDays=round2(earning/rate),lpcDays=Math.min(LPC_DAYS_MAX,Math.trunc(earning/rate));
  const basic=Math.min(earning,money(rate*lpcDays));
  return withEpf({...base,unitDays,lpcDays,basic,otherAllowance:earning-basic,problems:[]},pfOn(basic));
}
// Owner, 7 Dec 2026: "for Non HPC – LPC, make Calculation on EPF on A-Basic and over write EPF Amount in actual sheet
// employee wise". In the LPC salary the EPF is the EPF on A-Basic; total deductions, net and to pay follow it. The sheet's
// own EPF, deductions, net and to pay are kept beside (sheetEpf, sheetDeductions, sheetNet, sheetToPay).
const withEpf=(line,{epf,pfFixed})=>{
  const deductions=round2(line.sheetDeductions-line.sheetEpf+epf),net=round2(line.gross-deductions);
  return {...line,epf,pfFixed,deductions,net,toPay:round2(net+line.exGratia)};
};

/** One HPC line of the saved sheet, converted: the earned wages split at 26 days. */
export function convertHpc(line){
  const earning=money(line.earning),paidDays=num(line.payableDays),rate=num(line.rate);
  const basicDays=Math.min(paidDays,LPC_DAYS_MAX),extraDays=round2(paidDays-basicDays);
  const basic=rate>0?Math.min(earning,money(rate*basicDays)):paidDays>0?money(earning*basicDays/paidDays):earning;
  const made=asMade(line);
  return {monthDays:num(line.monthDays),paidDays,rate,earning,basicDays,extraDays,basic,otherAllowance:earning-basic,...made,epf:made.sheetEpf,
    problems:rate>0?[]:['No HPC wage rate on the sheet: split by days']};
}

/**
 * GET /api/lpc-salary?site=&month=&convert=HPC|FIX (Payroll Management, the login's sites): the LPC salary of the saved
 * Pulse-II sheet. db is read in short transactions; no connection is held while Pulse-II is asked.
 */
export function createLpcConvert(pool,{request=fetch,key=()=>process.env.MIS_SYNC_KEY,origin=MIS_ORIGIN}={}){
  const read=async fn=>{const db=await pool.connect();try{return await fn(db);}finally{db.release();}};
  async function sheetOf(site,month,scheme){
    const secret=key();
    if(!secret)throw fail('LPC Salary is not connected to Pulse-II on this server (MIS_SYNC_KEY).',503);
    const url=new URL('/api/integrations/hr/salary-hold/lpc',origin);
    for(const [k,v] of Object.entries({site,month,scheme}))url.searchParams.set(k,v);
    let response;
    try{response=await request(url,{headers:{'X-HR-Pulse-Key':secret,Accept:'application/json'},redirect:'error',signal:AbortSignal.timeout(25000)});}
    catch{throw fail('Pulse-II could not be reached. Try again in a minute.',503);}
    const result=await response.json().catch(()=>null);
    if(!response.ok)throw fail(response.status===401?'LPC Salary is not connected to Pulse-II (the shared key does not match).':response.status===404?'Pulse-II does not give the salary sheet to HR Pulse yet.':result?.error||`Pulse-II answered ${response.status}.`,response.status===401||response.status===404?503:response.status>=500?502:response.status);
    return result||{};
  }
  async function lpcConvert(profile,params){
    if(!(profile.permissions?.hrDesktopAccess||[]).includes('Payroll Management'))throw fail('Payroll Management is not assigned to your account.',403);
    const month=String(params.get('month')??''),scheme=String(params.get('convert')??'').toUpperCase();
    if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))throw fail('Choose the month.');
    if(!CONVERT_SCHEMES[scheme])throw fail('Choose HPC or Non-HPC.');
    const site=await read(async db=>{
      const scope=await siteIds(db,profile);
      return (await db.query(`SELECT id,code,name FROM hr_records WHERE kind='sites' AND id::text=$1 AND ($2::text[] IS NULL OR id::text=ANY($2))`,[String(params.get('site')??''),scope])).rows[0];
    });
    if(!site)throw fail('Choose a site of your login.',403);
    const sheet=await sheetOf(SITE_NAMES[site.code]||site.name,month,scheme);
    const lines=Array.isArray(sheet.lines)?sheet.lines:[];
    // phRuleMissing: lines saved before Pulse-II paid PH-P as ex-gratia; their earning and gross still hold the PH-P days.
    const head={site:payrollSiteName(site),misSite:sheet.site||'',month,scheme,schemeLabel:CONVERT_SCHEMES[scheme],run:sheet.run||null,lpcDaysMax:LPC_DAYS_MAX,
      phRuleMissing:lines.filter(line=>line.phPaidDays==null).length};
    if(scheme==='HPC')return {...head,people:lines.map(line=>({...who(line),skill:String(line.skill||''),...convertHpc(line)}))};
    // Non-HPC: the wage rate of each person, read after Pulse-II answered.
    const numbers=lines.map(line=>employeeNumber(line.number||line.employeeId)).filter(Boolean);
    const {skills,entries}=await read(async db=>{
      const skills=new Map();
      if(!numbers.length)return {skills,entries:[]};
      for(const r of (await db.query(`SELECT hr_employee_number(code) AS number,data->'officeData'->>'Skill Category' AS skill FROM hr_records WHERE kind='employees' AND hr_employee_number(code)=ANY($1::text[])`,[numbers])).rows){
        const s=skillCode(String(r.skill??''));if(s&&!skills.has(r.number))skills.set(r.number,s);
      }
      const register=new Map();
      for(const r of (await db.query(`SELECT hr_employee_number(data->>'employeeId') AS number,data FROM hr_employee_master_register WHERE hr_employee_number(data->>'employeeId')=ANY($1::text[])`,[numbers])).rows){
        register.set(r.number,[...(register.get(r.number)||[]),r.data]);
      }
      for(const [number,list] of register)if(!skills.has(number)&&list.length===1){const s=skillCode(String(list[0]?.skill??''))||categorySkill(list[0]?.category);if(s)skills.set(number,s);}
      return {skills,entries:await loadActiveEntries(db,{numbers,sites:[String(site.id)]})};
    });
    return {...head,people:lines.map(line=>{
      const number=employeeNumber(line.number||line.employeeId),skill=skillCode(String(line.skill??''))||skills.get(number)||'';
      const found=skill?headsFor(entries,{siteId:String(site.id),skill,number},month+'-01'):null;
      const master=Number(found?.values?.GOVBASIC)>0&&!found.errors?.GOVBASIC?Number(found.values.GOVBASIC):0;
      // The sheet's own rate first: since 7 Dec 2026 Pulse-II works Non-HPC out by the LPC rule on it, so the LPC sheet
      // is the salary sheet line for line. A sheet saved before (rate 0) falls back to GOVBASIC, then the HPC rate.
      const sheetRate=num(line.rate),rate=sheetRate||master||lpcRate(skill,month);
      return {...who(line),skill,rateFrom:sheetRate?'Salary Processing (Pulse-II)':master?'Salary Head Master GOVBASIC':rate?'HPC rate of category '+skill:'',...convertNonHpc(line,rate)};
    })};
  }
  return {lpcConvert};
}
const who=line=>({number:employeeNumber(line.number||line.employeeId),code:String(line.employeeId||('CMPL'+(line.number||''))),name:String(line.name||''),
  designation:String(line.designation||''),schemeLabel:String(line.schemeLabel||'')});
