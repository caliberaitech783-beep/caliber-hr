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
import {LPC_RATES,LPC_DAYS_MAX,employeeNumber,monthDaysOf,lpcRate,lpcLine,lpcHeads} from "./lpc-rule.mjs";
import {siteIds} from './scope.mjs';
import {attendanceDays} from './payroll.mjs';
import {salaryPeople} from './mis-salary-details.mjs';
import {loadActiveEntries,headsFor} from './salary-heads.mjs';

const fail=(message,status=400)=>Object.assign(new Error(message),{status});
export * from "./lpc-rule.mjs";

/** The GOVBASIC of the site and skill in the Salary Head Master on a date (the person's own entry over it), or 0. */
const govBasic=(entries,siteId,skill,number,date)=>{
  if(!skill) return 0;
  const found=headsFor(entries,{siteId,skill,number},date);
  const value=Number(found?.values?.GOVBASIC);
  return found&&!found.errors?.GOVBASIC&&value>0?value:0;
};

/**
 * GET /api/lpc-salary?site=&month=YYYY-MM (Payroll Management): the locked Final Report of the site and month, day by
 * day, and the LPC line of each Non-HPC / Site Staff person on it. Read only.
 */
export async function lpcSalary(db,profile,params){
  if(!(profile.permissions?.hrDesktopAccess||[]).includes('Payroll Management')) throw fail('Payroll Management is not assigned to your account.',403);
  const month=String(params.get('month')??'');
  if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw fail('Choose the month.');
  const scope=await siteIds(db,profile);
  const site=(await db.query(`SELECT id,code,name FROM hr_records WHERE kind='sites' AND id::text=$1 AND ($2::text[] IS NULL OR id::text=ANY($2))`,[String(params.get('site')??''),scope])).rows[0];
  if(!site) throw fail('Choose a site of your login.',403);
  const monthDays=monthDaysOf(month),first=month+'-01',last=month+'-'+String(monthDays).padStart(2,'0');
  // As payroll's readAttendance with the PH rule: 10 days before the month (a PH at its start looks back) and whether the
  // day is a public holiday of the site in the Holiday Master.
  const rows=(await db.query(`SELECT to_char(f.day,'YYYY-MM-DD') AS day,f.status,f.employee_code,f.name,f.designation,
      EXISTS(SELECT 1 FROM hr_records h WHERE h.kind='holidays' AND h.status IN ('ACTIVE','APPROVED') AND h.data->>'date'=to_char(f.day,'YYYY-MM-DD')
        AND coalesce(h.data->>'siteId','') IN ('',$1::text,$4::text,$5::text)) AS holiday
    FROM hr_dat_final f WHERE f.site_id::text=$1 AND f.day BETWEEN $2::date-10 AND $3::date ORDER BY f.day`,[String(site.id),first,last,site.code||'',site.name||''])).rows;
  const byNumber=new Map();
  for(const r of rows){
    const number=employeeNumber(r.employee_code);if(!number) continue;
    let one=byNumber.get(number);
    if(!one){one={number,code:r.employee_code,name:'',designation:'',rows:[]};byNumber.set(number,one);}
    one.rows.push({day:r.day,status:r.status,holiday:r.holiday===true});
    if(r.day>=first){one.code=r.employee_code;one.name=r.name||one.name;one.designation=r.designation||one.designation;}
  }
  const inMonth=[...byNumber.values()].filter(p=>p.rows.some(r=>r.day>=first));
  const numbers=inMonth.map(p=>p.number);
  const [pay,entries]=numbers.length?await Promise.all([salaryPeople(db,numbers),loadActiveEntries(db,{numbers,sites:[String(site.id)]})]):[new Map(),[]];
  const people=[],others={hpc:0,notSet:0};
  for(const p of inMonth){
    const salary=pay.get(p.number)||{};
    if(salary.scheme==='HPC'){others.hpc++;continue;}
    if(salary.scheme!=='FIX'){others.notSet++;continue;}
    const siteStaff=salary.salaryScheme==='SITE_STAFF';
    // Non-HPC: the PH rule (Pulse-II's creditHolidays); Site Staff: a PH is not paid.
    const attendance=attendanceDays(month,p.rows,siteStaff?{phPaid:false}:{phRule:true});
    const phWorked=attendance.phRule?.worked||0;
    const skill=salary.skill||'',master=govBasic(entries,String(site.id),skill,p.number,first);
    const rate=master||lpcRate(skill,month);
    const line=lpcLine({fixedSalary:salary.fixedSalary,rate,month,payableDays:attendance.paidDays-phWorked,phWorked});
    const problems=[!(salary.fixedSalary>0)&&'No fixed monthly salary in Employee Master or the joining form',
      !skill&&'No skill category (A–D): no LPC split',attendance.counts.notLocked>0&&`${attendance.counts.notLocked} day${attendance.counts.notLocked>1?'s':''} not locked in the Final Report`].filter(Boolean);
    people.push({number:p.number,code:p.code,name:p.name,designation:p.designation,scheme:siteStaff?'Site Staff':'Non-HPC',skill,
      rateFrom:master?'Salary Head Master GOVBASIC':skill?'HPC rate of the category':'',days:attendance.days.map(d=>d.code),counts:attendance.counts,
      paidDays:attendance.paidDays,...line,heads:lpcHeads(line,attendance.counts),problems});
  }
  people.sort((a,b)=>a.name.localeCompare(b.name)||a.code.localeCompare(b.code));
  return {site:site.name,month,monthDays,people,others,rates:LPC_RATES.at(-1),lpcDaysMax:LPC_DAYS_MAX};
}
