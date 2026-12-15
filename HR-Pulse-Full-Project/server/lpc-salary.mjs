// Payroll Management › LPC Salary.
// 6 Dec 2026 (owner, with the old ERP's salary screen): LPC days = salary ÷ the category's wage rate, whole days, at most
// 26; EARNED BASIC = rate × LPC days; the rest is PERFORMANCE INCENTIVE; EPF on the EARNED BASIC.
// 7 Dec 2026 (owner): "ye sab karte waqt kuch bhi alag mat karna ... mera salary ban gaya hai ... HPC and NON-HPC salary
// jo bana hai us ke liye 2 alag LPC salary define karna hai". Asked, he chose: the salary made in HR Pulse's Payroll
// Processing. So this page reads the FINALIZED payslips of the site and month and shows the LPC split of each, in two
// lists, HPC and Non-HPC (Site Staff with Non-HPC). It changes nothing: the payslips, gross and net stay as issued, and
// Payroll Processing does not split the salary itself.
// Non-HPC (slipLpc; owner's note of 7 Dec 2026: "Divide salary earning by wage rate, Ex. 30000 / 1409 = 21.29. Here LPC
// days will be before decimal like 21 and after decimal it will go into B-Other allowance. If the days surpass 26 then it
// will consider 26 as A-Basic and remaining in B-Other allowance. Further, all the EPF calculation will be on A-Basic";
// "change Performance incentive name to B-Other Allowance"; "no attendance should be changed or salary should be changed"):
//   LPC days = gross ÷ wage rate, the whole days, at most 26
//   A-BASIC = rate × LPC days; B-OTHER ALLOWANCE = gross − A-BASIC; EPF 12% of A-BASIC, ₹3,000 above ₹25,000
//   shown beside the PF and net of the payslip, which stay as issued
//   Wage rate: the site's GOVBASIC of the category in the Salary Head Master on the 1st of the month, else the HPC rate
//   of the category (LPC_RATES).
// HPC (slipHpc; owner's note of 7 Dec 2026: "Basic days – max 26 or keep as it is. If days increase [beyond] 26 then
// split day by 26 + x = total days. On this basis Basic will be also split in two parts: A Basic, B other allowance.
// All the remaining column will stay in there place as in salary."):
//   basic days = paid days, at most 26; x = the paid days above 26
//   the payslip's basic is split by days: Basic = basic × basic days ÷ paid days, Other allowance = the rest
//   every other earning and deduction, gross and net stay as on the payslip
import {payrollSiteName} from './payroll-sites.mjs';
import {LPC_RATES,LPC_DAYS_MAX,employeeNumber,lpcRate,lpcSplit} from "./lpc-rule.mjs";
import {siteIds} from './scope.mjs';
import {loadActiveEntries,headsFor} from './salary-heads.mjs';
import {isSiteStaffScheme,salarySchemeCode,skillCode,categorySkill} from './salary-classification.mjs';

const fail=(message,status=400)=>Object.assign(new Error(message),{status});
const money=n=>Math.round(Number(n)||0);
export * from "./lpc-rule.mjs";

/** The LPC line of one finalized payslip. rate: the wage rate a day (0 = no category, no split). */
export function slipLpc(slip,rate){
  const gross=money(slip?.gross),paidDays=Math.max(0,Number(slip?.paidDays)||0);
  const base={monthDays:Number(slip?.days)||0,paidDays,gross,net:money(slip?.net),slipPf:money(slip?.deductions?.pf),rate:rate||0};
  if(!(rate>0)) return {...base,...lpcSplit({earning:gross,rate:0})};
  const unitDays=Math.round(gross/rate*100)/100,lpcDays=Math.min(LPC_DAYS_MAX,Math.trunc(gross/rate));
  const basic=Math.min(gross,money(rate*lpcDays)),epfOn=lpcSplit({earning:basic,rate:0});
  return {...base,unitDays,lpcDays,basic,incentive:gross-basic,pfWage:basic,pfFixed:epfOn.pfFixed,epf:epfOn.epf};
}

/** The HPC split of one finalized payslip: the basic up to 26 days, the days above them as Other allowance. */
export function slipHpc(slip){
  const gross=money(slip?.gross),paidDays=Math.max(0,Number(slip?.paidDays)||0),slipBasic=money(slip?.earnings?.basic);
  const basicDays=Math.min(paidDays,LPC_DAYS_MAX),extraDays=Math.round((paidDays-basicDays)*100)/100;
  const basic=paidDays>0?money(slipBasic*basicDays/paidDays):slipBasic;
  return {monthDays:Number(slip?.days)||0,paidDays,basicDays,extraDays,slipBasic,basic,otherAllowance:slipBasic-basic,
    otherEarnings:gross-slipBasic,gross,net:money(slip?.net)};
}
const hpcHeads=line=>[['TOTAL DAYS',line.monthDays],['PAID DAYS',line.paidDays],['BASIC DAYS (max 26)',line.basicDays],['DAYS ABOVE 26',line.extraDays],
  ['BASIC (payslip)',line.slipBasic],['BASIC',line.basic],['OTHER ALLOWANCE',line.otherAllowance],['OTHER EARNINGS (as on payslip)',line.otherEarnings],
  ['GROSS EARNING (payslip)',line.gross],['NET PAY (payslip)',line.net]].map(([head,value],i)=>({sn:i+1,head,value}));

/** The sheet of one person, in the ERP's words. */
export function slipHeads(line){
  return [['TOTAL DAYS',line.monthDays],['PAID DAYS',line.paidDays],['GROSS EARNING (payslip)',line.gross],['GOVBASIC',line.rate],
    ['GROSS ÷ WAGE RATE',line.unitDays??''],['LPC DAYS',line.lpcDays??''],
    ['A-BASIC',line.basic],['B-OTHER ALLOWANCE',line.incentive],['EPF (on A-Basic)',line.epf],['PF (payslip)',line.slipPf],['NET PAY (payslip)',line.net]]
    .map(([head,value],i)=>({sn:i+1,head,value}));
}


/**
 * GET /api/lpc-salary?site=&month=YYYY-MM (Payroll Management): the LPC split of every payslip of the site and month
 * finalized in Payroll Processing, HPC and Non-HPC apart. Read only.
 */
export async function lpcSalary(db,profile,params){
  if(!(profile.permissions?.hrDesktopAccess||[]).includes('Payroll Management')) throw fail('Payroll Management is not assigned to your account.',403);
  const month=String(params.get('month')??'');
  if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw fail('Choose the month.');
  const scope=await siteIds(db,profile);
  const site=(await db.query(`SELECT id,code,name FROM hr_records WHERE kind='sites' AND id::text=$1 AND ($2::text[] IS NULL OR id::text=ANY($2))`,[String(params.get('site')??''),scope])).rows[0];
  if(!site) throw fail('Choose a site of your login.',403);
  const rows=(await db.query(`SELECT p.slip,e.code,e.name,e.data->'officeData' AS office FROM hr_payroll_period p JOIN hr_records e ON e.id=p.employee_id
    WHERE e.kind='employees' AND e.data->>'siteId'=$1 AND p.month=$2 AND p.slip IS NOT NULL ORDER BY e.name,e.code`,[String(site.id),month])).rows;
  const open=Number((await db.query(`SELECT count(*)::int AS n FROM hr_payroll_period p JOIN hr_records e ON e.id=p.employee_id
    WHERE e.kind='employees' AND e.data->>'siteId'=$1 AND p.month=$2 AND p.slip IS NULL`,[String(site.id),month])).rows[0]?.n)||0;
  const numbers=rows.map(r=>employeeNumber(r.code)).filter(Boolean);
  // The skill of a person with none on the joining record: their one Employee Master line.
  const register=new Map();
  if(numbers.length) for(const r of (await db.query(`SELECT hr_employee_number(data->>'employeeId') AS number,data FROM hr_employee_master_register
      WHERE hr_employee_number(data->>'employeeId')=ANY($1::text[])`,[numbers])).rows){const list=register.get(r.number)||[];list.push(r.data);register.set(r.number,list);}
  const entries=numbers.length?await loadActiveEntries(db,{numbers,sites:[String(site.id)]}):[];
  const hpc=[],nonHpc=[],others={notSet:0,open};
  for(const r of rows){
    const office=r.office||{},scheme=salarySchemeCode(office['Salary Type']);
    if(scheme!=='HPC'&&scheme!=='FIX'){others.notSet++;continue;}
    const number=employeeNumber(r.code),lines=register.get(number)||[];
    const skill=skillCode(String(office['Skill Category']??''))||(lines.length===1?skillCode(String(lines[0]?.skill??''))||categorySkill(lines[0]?.category):'');
    const who={number,code:r.slip?.employee?.code||r.code,name:r.slip?.employee?.name||r.name,designation:r.slip?.employee?.designation||'',skill};
    if(scheme==='HPC'){
      const line=slipHpc(r.slip);
      hpc.push({...who,scheme:'HPC',...line,heads:hpcHeads(line),problems:line.slipBasic>0?[]:['No basic on the payslip']});
      continue;
    }
    const found=skill?headsFor(entries,{siteId:String(site.id),skill,number},month+'-01'):null;
    const master=Number(found?.values?.GOVBASIC)>0&&!found.errors?.GOVBASIC?Number(found.values.GOVBASIC):0;
    const rate=master||lpcRate(skill,month);
    const line=slipLpc(r.slip,rate);
    nonHpc.push({...who,scheme:isSiteStaffScheme(office['Salary Type'])?'Site Staff':'Non-HPC',
      rateFrom:master?'Salary Head Master GOVBASIC':skill?'HPC rate of category '+skill:'',
      ...line,heads:slipHeads(line),problems:rate>0?[]:['No skill category (A–D): no LPC split']});
  }
  return {site:payrollSiteName(site),month,hpc,nonHpc,others,rates:LPC_RATES.at(-1),lpcDaysMax:LPC_DAYS_MAX};
}
