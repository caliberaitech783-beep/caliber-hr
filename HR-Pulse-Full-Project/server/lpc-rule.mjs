// The LPC rule (pure). lpc-salary.mjs holds the page route; payroll.mjs uses it in Payroll Processing.
// Payroll Management › LPC Salary (owner, 6 December 2026, with the old ERP's salary screen of a Majri OB Non-HPC
// employee: BASIC 18,500, GOVBASIC 1,354, CALCULATEPAIDDAYS / LPC DAYS 13, EARNED BASIC 17,602, PERFOMANCE INCENTIVE
// 898). "gross salary 30000 ... As per LPC 30000 / wage rate (1409) category wise = 21.29 ... 21 days ka salary banta
// hai aur .29 exgratia me jata hai". After a clickable preview he chose: Non-HPC and Site Staff only; LPC days never
// more than 26; PF on the EARNED BASIC as Pulse-II already takes it; a page of its own in HR Pulse, and the split in
// HR Pulse's Payroll Processing too.
//
// The rule is Pulse-II's (caliber-mis shared/salary-calc.mjs salaryLine, owner 28 Nov 2026), so both show one figure:
//   earned salary  = fixed monthly salary ÷ month days × paid days (to the rupee)
//   below the rate (salary a day < wage rate): LPC days = earned ÷ wage rate, whole days, at most 26
//   at or above it: LPC days = paid days, at most 26
//   EARNED BASIC (LPC wage) = wage rate × LPC days; PERFORMANCE INCENTIVE (ex-gratia) = earned − EARNED BASIC
//   EPF 12% of EARNED BASIC, ₹3,000 once it is above ₹25,000. Gross and net do not change: the same money is split.
// The wage rate is the site's GOVBASIC of the person's skill category in the Salary Head Master on the 1st of the
// month, else the HPC rate of the category (LPC_RATES, the same table as Pulse-II's HPC_RATES). No skill category: no
// LPC (the whole earned salary is basic) and the line says so.
export const LPC_RATES=Object.freeze([{from:'2026-10-01',rates:Object.freeze({A:1341,B:1375,C:1409,D:1443})}]);
export const LPC_DAYS_MAX=26;
export const LPC_PF=Object.freeze({rate:0.12,ceiling:25000,fixed:3000});
const money=n=>Math.round(Number(n)||0);
const round2=n=>Math.round((Number(n)||0)*100)/100;
export const employeeNumber=code=>{const v=String(code??'').toUpperCase().replace(/[\s/-]/g,'');return /^(CMPL|CMLL)?\d{1,9}$/.test(v)?v.replace(/^(CMPL|CMLL)/,'').replace(/^0+/,''):'';};
export const monthDaysOf=month=>{const [y,m]=String(month).split('-').map(Number);return new Date(Date.UTC(y,m,0)).getUTCDate();};

/** The HPC wage rate of a skill category on the 1st of the month; 0 for no category. */
export function lpcRate(skill,month){
  const day=String(month)+'-01',entry=[...LPC_RATES].reverse().find(r=>r.from<=day)||LPC_RATES[0];
  return entry.rates[String(skill??'').trim().toUpperCase()]||0;
}

/**
 * The LPC split of an earned salary. perDay: the salary of one day (fixed ÷ month days); paidDays: the paid days the
 * earned salary is for. Returns {unitDays,lpcDays,basic,incentive,epf,pfFixed}; with no rate, basic = earned, no LPC.
 */
export function lpcSplit({earning,perDay,rate,paidDays}){
  earning=money(earning);
  if(!(rate>0)) return {unitDays:null,lpcDays:null,basic:earning,incentive:0,...pfOn(earning),noRate:true};
  const unitDays=perDay<rate?round2(earning/rate):null;
  const lpcDays=unitDays===null?Math.min(Math.max(0,Number(paidDays)||0),LPC_DAYS_MAX):Math.min(LPC_DAYS_MAX,Math.trunc(unitDays));
  const basic=Math.min(earning,money(rate*lpcDays));
  return {unitDays,lpcDays,basic,incentive:earning-basic,...pfOn(basic)};
}
const pfOn=basic=>{const pfFixed=basic>LPC_PF.ceiling;return {pfWage:basic,pfFixed,epf:pfFixed?LPC_PF.fixed:money(basic*LPC_PF.rate)};};

/**
 * One person's LPC line for a month. payableDays: the paid days without the extra day of a PH worked (it is ex-gratia,
 * as in Pulse-II), never more than the month's days; phWorked: those extra days.
 */
export function lpcLine({fixedSalary,rate,month,payableDays,phWorked=0}){
  const monthDays=monthDaysOf(month),paid=Math.max(0,Math.min(Number(payableDays)||0,monthDays));
  const exactDay=(Number(fixedSalary)||0)/monthDays,earning=money(exactDay*paid);
  const split=lpcSplit({earning,perDay:exactDay,rate,paidDays:paid});
  return {monthDays,payableDays:paid,perDay:round2(exactDay),fixedSalary:money(fixedSalary),rate:rate||0,earning,...split,
    phWorked:Number(phWorked)||0,phExGratia:money((Number(phWorked)||0)*exactDay)};
}

/** The slip lines, as the ERP screen and Pulse-II's salaryHeads name them. */
export function lpcHeads(line,counts={}){
  const out=[['TOTAL DAYS',line.monthDays],['PRESENT DAYS',(counts.present||0)+(counts.half||0)/2],['WEEKLY OFF DAYS',counts.wo||0],['PUBLIC HOLIDAY',counts.ph||0],
    ['PAID LEAVE / OD / C-OFF',(counts.leave||0)+(counts.od||0)],['ABSENT',(counts.absent||0)+(counts.unpaidLeave||0)],['PAID DAYS',line.payableDays],
    ['BASIC (monthly salary)',line.fixedSalary],['EARNEDBASICACT',line.earning],['GOVBASIC',line.rate],
    ['CALCULATEPAIDDAYS',line.unitDays===null?line.lpcDays??'':Math.trunc(line.unitDays)],['LPC DAYS',line.lpcDays??''],
    ['EARNED BASIC',line.basic],['PERFORMANCE INCENTIVE',line.incentive],['GROSS EARNING',line.earning],['EPF',line.epf]];
  if(line.phWorked)out.push(['EX-GRATIA (PH worked)',line.phExGratia]);
  return out.map(([head,value],i)=>({sn:i+1,head,value}));
}

