import {siteIds} from './scope.mjs';
import {employeeNumber} from './employee-number.mjs';
import {buildPdf} from './pdf.mjs';
import {readFileSync} from 'node:fs';
import {queueTelegram,notSender} from './telegram.mjs';
import {siteMusterApprovers} from './muster-approval.mjs';

const fail = (message,status=400) => Object.assign(new Error(message),{status});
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
export function calculatePayroll(structure,inputs,month) {
  const [year,m]=month.split('-').map(Number);
  const days=new Date(Date.UTC(year,m,0)).getUTCDate();
  const paidDays=inputs.paidDays??days;
  // A public holiday worked is paid twice (PH rule, owner 28 Nov 2026), so paid days may pass the month's days, never twice them.
  if(!Number.isFinite(paidDays)||paidDays<0||paidDays>days*2||!Number.isInteger(paidDays*2))
    throw fail('Paid days must be from 0 to twice the days of the month (a worked public holiday is paid twice), in whole or half days.');
  const earnings=Object.fromEntries(groups.structure.map(k=>[k,round(structure[k]*paidDays/days)]));
  Object.assign(earnings,{allowance:inputs.allowance??0,overtime:round((inputs.hours??0)*(inputs.hourlyRate??0)),bonus:inputs.bonus??0,incentive:inputs.incentive??0});
  const deductions=Object.fromEntries(['deduction',...groups.statutory].map(k=>[k,inputs[k]??0]));
  const sum=obj=>round(Object.values(obj).reduce((a,b)=>a+b,0));
  const gross=sum(earnings),withheld=sum(deductions);
  return {days,paidDays,earnings,deductions,gross,withheld,net:round(gross-withheld)};
}

const scoped="kind='employees' AND ($1::text[] IS NULL OR data->>'siteId'=ANY($1))";

/* Designation and bank details printed on the payslip (owner, 29 Nov 2026), read from the joining record the same way
   Employee Master reads them (employee-master-register.mjs, joinedData). They are kept in the slip when it is finalized,
   so a payslip shows the account it was paid to; a slip finalized before this is printed with the current record. */
const office=key=>`e.data->'officeData'->>'${key}'`;
export async function payslipEmployees(db,ids){
  if(!ids.length)return new Map();
  return new Map((await db.query(`SELECT e.id,
    COALESCE(NULLIF(e.data->>'designationTitle',''),des.name,${office('Designation *')},'') AS designation,
    COALESCE(${office('Bank Name')},'') AS bank_name,COALESCE(NULLIF(${office('New Account No')},''),${office('Bank Account No')},'') AS account_no,
    COALESCE(${office('IFSC Code')},'') AS ifsc,COALESCE(${office('Branch Name')},'') AS branch
    FROM hr_records e LEFT JOIN hr_records des ON des.kind='designations' AND des.id::text=e.data->>'designationId'
    WHERE e.kind='employees' AND e.id=ANY($1::uuid[])`,[ids])).rows
    .map(r=>[r.id,{designation:r.designation,bank:{name:r.bank_name,accountNo:r.account_no,ifsc:r.ifsc,branch:r.branch}}]));
}
export async function payroll(db,profile,method,params,input) {
  const menus=profile.permissions.hrDesktopAccess||[];
  if(!menus.includes('Payroll Management')) throw fail('Payroll Management is not assigned to your account.',403);
  const scope=await siteIds(db,profile);
  const employeeId=params.get('employee'), month=params.get('month');
  // Salary from the approved muster: before the employee list, which answers every other GET without an employee.
  if(method==='GET'&&params.get('musters')!==null) return approvedMusters(db,scope,month);
  if(method==='GET'&&params.get('finalize')!==null) return musterPayslips(db,scope,params.get('site'),month);
  if(method==='GET'&&params.get('payslips')!==null) return musterPayslipPdf(db,profile,scope,params.get('site'),month);
  if(method==='GET'&&params.get('payslipsExcel')!==null) return musterPayslipExcel(db,profile,scope,params.get('site'),month);
  if(method==='POST'&&input?.action==='muster') return generateFromMuster(db,profile,scope,input);
  if(method==='POST'&&input?.action==='finalize-muster') return finalizeMuster(db,profile,scope,input);
  if(method==='GET'&&!employeeId) {
    return (await db.query(`SELECT id,code,name FROM hr_records WHERE ${scoped}
      AND (status IN ('ACTIVE','APPROVED','INACTIVE') OR EXISTS
      (SELECT 1 FROM hr_payroll_period WHERE employee_id=hr_records.id)) ORDER BY name,code`,[scope])).rows;
  }
  if(!employeeId||!/^\d{4}-(0[1-9]|1[0-2])$/.test(month||'')||month<'1900-01') throw fail('Select an employee and payroll month.');
  const employee=(await db.query(`SELECT id,name,code,status FROM hr_records WHERE ${scoped} AND id=$2 ${method==='POST'?'FOR UPDATE':''}`,[scope,employeeId])).rows[0];
  if(!employee) throw fail('Employee unavailable.',404);
  const history=(await db.query('SELECT month,amounts,reason FROM hr_salary_structure WHERE employee_id=$1 ORDER BY month DESC',[employeeId])).rows;
  const structure=history.find(s=>s.month<=month);
  const period=(await db.query('SELECT * FROM hr_payroll_period WHERE employee_id=$1 AND month=$2',[employeeId,month])).rows[0];
  const exit=(await db.query('SELECT month FROM hr_payroll_period WHERE employee_id=$1 AND settlement IS NOT NULL',[employeeId])).rows[0];
  const inputs=period?.inputs??{};
  const preview=structure?calculatePayroll(structure.amounts,inputs,month):null;
  // One-employee payslip as Excel (owner, 29 Nov 2026): the same columns as the site export (payslipExcel), one row.
  if(method==='GET'&&params.get('excel')!==null){
    if(!period?.slip)throw fail('The payslip is available when monthly payroll is finalized.',409);
    const site=(await db.query(`SELECT s.name FROM hr_records e JOIN hr_records s ON s.kind='sites' AND s.id::text=e.data->>'siteId' WHERE e.id=$1`,[employee.id])).rows[0]?.name||'';
    const {columns,rows}=payslipExcel([await slipToShow(db,employee.id,period.slip)],site,month);
    await db.query("INSERT INTO hr_audit(actor,action,kind,record_id,detail) VALUES($1,'DOWNLOAD_PAYSLIP_EXCEL','payroll',$2,$3)",[profile.actor,employee.id,{month}]);
    return {fileName:`Payslip-${employee.code}-${month}.xlsx`,columns,rows:rows.slice(0,-1)};   /* one payslip: no Total row */
  }
  if(method==='GET') return {employee,history,inputs,preview,version:period?.version??0,slip:period?.slip?await slipToShow(db,employee.id,period.slip):null,settlement:period?.settlement??null,exitMonth:exit?.month??null};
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
    if(!structure) throw fail('Save an effective salary structure first.');
    let slip=null,settlement=null;
    if(action==='finalize'){
      if(!inputs.statutoryReviewed) throw fail('Review and save statutory deductions before finalizing.');
      if(preview.net<0) throw fail('Deductions exceed earnings.');
      slip={...preview,employee:{name:employee.name,code:employee.code,...(await payslipEmployees(db,[employee.id])).get(employee.id)},month,structureMonth:structure.month};
    } else if(action==='settlement'){
      if(!period?.slip) throw fail('Finalize the last monthly payroll first.');
      const later=await db.query('SELECT 1 FROM hr_payroll_period WHERE employee_id=$1 AND month>$2 AND slip IS NOT NULL LIMIT 1',[employeeId,month]);
      if(later.rowCount) throw fail('Use the last finalized payroll month.');
      const values=numbers(input,groups.settlement);
      settlement={...values,net:round(period.slip.net+values.leaveEncashment+values.gratuity+values.otherDues-values.recovery-values.alreadyPaid)};
    } else if(action==='days'){
      if(inputs.muster) throw fail(`Paid days come from the approved muster of ${inputs.muster.siteName} and cannot be typed.`,409);
      calculatePayroll(structure.amounts,{...inputs,paidDays:numbers(input,['paidDays']).paidDays},month);
      inputs.paidDays=input.paidDays;
    } else if(['adjustments','overtime','bonus','statutory'].includes(action)){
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
  // One payslip finalized by hand: only the employee is told (the HR summary is for a muster's bulk finalize).
  if(action==='finalize') return {ok:true,notice:await notifyPayslips(db,profile.actor,{site:null,month,slips:[{employeeId,slip:{...preview,month}}]})};
  return {ok:true};
}

/* Telegram when payslips are finalized (owner, 29 Nov 2026, chose "each employee + Site HR summary"): each employee whose
   payslip was finalized gets their own message (month, paid days, net pay; no bank or deduction detail) on their Pulse
   login; Site HR and Regional HR of the site get one summary of a bulk finalize. Never the person who finalized
   (notification rule of 20 Nov 2026). Queued on the HR bot outbox; an employee without a Pulse login cannot be told. */
const monthName=month=>new Date(month+'-01T00:00:00Z').toLocaleString('en-IN',{month:'long',year:'numeric',timeZone:'UTC'});
export function payslipMessage(slip,month){
  return ['🧾 PAYSLIP', `Month: ${monthName(month)}`, `Paid days: ${slip.paidDays} / ${slip.days}`, `Net pay: ${rupees(slip.net)}`, '', 'Your payslip is finalized. Ask your site HR for a copy.'].join('\n');
}
export async function notifyPayslips(db,actor,{site,month,slips}){
  const me=String(actor||'').toLowerCase(),ids=slips.map(s=>s.employeeId);
  if(!ids.length)return '';
  const logins=new Map((await db.query("SELECT id,lower(COALESCE(NULLIF(data->>'pulseUsername',''),data->>'username','')) AS login FROM hr_records WHERE kind='employees' AND id=ANY($1::uuid[])",[ids])).rows.map(r=>[r.id,r.login]));
  let told=0,noLogin=0;
  for(const {employeeId,slip} of slips){
    const login=logins.get(employeeId);
    if(!login){noLogin++;continue;}
    if(!notSender(me)(login))continue;   /* your own payslip: you finalized it */
    await queueTelegram(db,`payslip:${employeeId}:${month}`,[login],payslipMessage(slip,month));told++;
  }
  const parts=[`${told} of ${slips.length} employee${slips.length===1?'':'s'}`];
  if(site){
    const approvers=await siteMusterApprovers(db,site.id);
    const hr=[...new Set([...(approvers?.siteHr||[]),...(approvers?.rhr||[])])].filter(notSender(me));
    const total=slips.reduce((t,s)=>t+s.slip.net,0);
    if(hr.length){await queueTelegram(db,`payslips:${site.id}:${month}:${Date.now()}`,hr,['🧾 PAYSLIPS FINALIZED',`Site: ${site.name}`,`Month: ${monthName(month)}`,
      `Payslips: ${slips.length} · Total net pay: ${rupees(total)}`,`Finalized by: ${me}`].join('\n'));parts.push('Site HR and Regional HR');}
  }
  return `Sent on Telegram to ${parts.join(' and ')}.${noLogin?` ${noLogin} employee${noLogin===1?' has':'s have'} no Pulse login to tell.`:''}`;
}

/* Salary from the approved final muster (owner, 29 Nov 2026): once Site HR and RHR approve a site's month
   (muster-approval.mjs), Payroll sets every muster person's paid days from it, in one go. The muster is the only source
   of those paid days: "Monthly payroll processing" no longer takes a typed number for them. Nobody is paid without a
   salary structure: such a person is held with the reason, and generating again after HR sets one picks them up.
   Overtime, allowances, bonus and PF / ESIC / PT / TDS stay per employee, and so does finalizing the payslip. */
const MONTH=/^\d{4}-(0[1-9]|1[0-2])$/;
const monthLength=month=>{const [y,m]=month.split('-').map(Number);return new Date(Date.UTC(y,m,0)).getUTCDate();};

/** What generation does for each person of an approved muster. Pure, for the tests. */
export function planMusterSalary({people,employees,structures,periods,exits,site,month}){
  const byNumber=new Map();
  for(const e of employees){const n=employeeNumber(e.code);if(n)byNumber.set(n,[...(byNumber.get(n)||[]),e]);}
  const out={generate:[],unchanged:[],held:[],finalized:[]};
  const days=monthLength(month);
  for(const p of people){
    const line={code:p.code,name:p.name,paidDays:p.paidDays};
    const found=byNumber.get(employeeNumber(p.code))||[];
    if(!found.length){out.held.push({...line,reason:'Not in Payroll: no joined employee with this Employee ID.'});continue;}
    if(found.length>1){out.held.push({...line,reason:`Employee ID held by ${found.length} employees: ${found.map(e=>e.code).join(', ')}.`});continue;}
    const e=found[0],period=periods.get(e.id),exit=exits.get(e.id),employee={...line,employeeId:e.id,code:e.code,name:e.name};
    if(period?.slip){out.finalized.push(employee);continue;}
    if(exit&&month>=exit){out.held.push({...employee,reason:`Payroll closed by the ${exit} full and final settlement.`});continue;}
    if(!structures.has(e.id)){out.held.push({...employee,reason:`No salary structure effective in or before ${month}.`});continue;}
    if(!(p.paidDays>=0&&p.paidDays<=days*2&&Number.isInteger(p.paidDays*2))){out.held.push({...employee,reason:`Paid days ${p.paidDays} are not valid for ${month}.`});continue;}
    const from=period?.inputs?.muster;
    if(from&&from.siteId!==site.id){out.held.push({...employee,reason:`Paid days already set from the approved muster of ${from.siteName}.`});continue;}
    if(from&&period.inputs.paidDays===p.paidDays){out.unchanged.push(employee);continue;}
    out.generate.push(employee);
  }
  return out;
}

async function approvedMusters(db,scope,month){
  if(!MONTH.test(month||''))throw fail('Choose the payroll month.');
  return (await db.query(`SELECT s.id AS site_id,s.name AS site,a.month,a.status,a.submitted_by,a.site_hr_by,a.rhr_by,a.rhr_at,
    jsonb_array_length(a.people) AS people,a.generated_by,a.generated_at,a.generated
    FROM hr_muster_approvals a JOIN hr_records s ON s.id=a.site_id
    WHERE a.month=$1 AND ($2::text[] IS NULL OR s.id::text=ANY($2)) ORDER BY s.name`,[month,scope])).rows
    .map(r=>({siteId:r.site_id,site:r.site,month:r.month,status:r.status,submittedBy:r.submitted_by,siteHrBy:r.site_hr_by||'',rhrBy:r.rhr_by||'',approvedAt:r.rhr_at,
      people:Number(r.people)||0,generatedBy:r.generated_by||'',generatedAt:r.generated_at,generated:r.generated||null}));
}

async function generateFromMuster(db,profile,scope,input){
  const month=String(input?.month??''),siteId=String(input?.site??'');
  if(!MONTH.test(month)||!siteId)throw fail('Choose the site and the payroll month.');
  if(scope&&!scope.map(String).includes(siteId))throw fail('This site is outside your sites.',403);
  const row=(await db.query(`SELECT a.*,s.name AS site_name FROM hr_muster_approvals a JOIN hr_records s ON s.id=a.site_id
    WHERE a.site_id::text=$1 AND a.month=$2 FOR UPDATE OF a`,[siteId,month])).rows[0];
  if(!row)throw fail('This site has no muster for the month.',404);
  if(row.status!=='APPROVED')throw fail('Salary is generated only after Site HR and Regional HR approve the final muster.',409);
  const site={id:row.site_id,name:row.site_name};
  const employees=(await db.query(`SELECT id,code,name FROM hr_records WHERE ${scoped} AND status IN ('ACTIVE','APPROVED','INACTIVE')`,[scope])).rows;
  const ids=employees.map(e=>e.id);
  const structures=new Set((await db.query('SELECT DISTINCT employee_id FROM hr_salary_structure WHERE employee_id=ANY($1::uuid[]) AND month<=$2',[ids,month])).rows.map(r=>r.employee_id));
  const periods=new Map((await db.query('SELECT employee_id,inputs,slip FROM hr_payroll_period WHERE employee_id=ANY($1::uuid[]) AND month=$2',[ids,month])).rows.map(r=>[r.employee_id,r]));
  const exits=new Map((await db.query('SELECT employee_id,month FROM hr_payroll_period WHERE employee_id=ANY($1::uuid[]) AND settlement IS NOT NULL',[ids])).rows.map(r=>[r.employee_id,r.month]));
  const plan=planMusterSalary({people:row.people,employees,structures,periods,exits,site,month});
  const muster={siteId:site.id,siteName:site.name,approvedBy:row.rhr_by,approvedAt:row.rhr_at};
  for(const g of plan.generate){
    // New paid days: statutory deductions are reviewed again before the payslip is finalized.
    await db.query(`INSERT INTO hr_payroll_period(employee_id,month,inputs) VALUES($1,$2,$3)
      ON CONFLICT(employee_id,month) DO UPDATE SET inputs=(hr_payroll_period.inputs-'statutoryReviewed')||excluded.inputs,version=hr_payroll_period.version+1
      WHERE hr_payroll_period.slip IS NULL`,[g.employeeId,month,{paidDays:g.paidDays,muster}]);
  }
  const summary={generated:plan.generate.length,unchanged:plan.unchanged.length,held:plan.held.length,finalized:plan.finalized.length};
  await db.query('UPDATE hr_muster_approvals SET generated_by=$3,generated_at=now(),generated=$4 WHERE site_id=$1 AND month=$2',[site.id,month,profile.actor,summary]);
  await db.query("INSERT INTO hr_audit(actor,action,kind,record_id,detail) VALUES($1,'GENERATE_SALARY_FROM_MUSTER','payroll',NULL,$2)",[profile.actor,{site:site.name,month,...summary}]);
  return {site:site.name,month,...plan};
}

/* Bulk finalize after salary from the muster (owner, 29 Nov 2026, "Estimate, review, finalize"): one table lists every
   employee whose paid days came from the site's approved muster and whose payslip is not finalized. The browser fills
   estimated PF / ESIC / PT / TDS from the Salary Scheme master; HR checks or edits them, and one save stores the reviewed
   deductions and finalizes each payslip, exactly as Monthly payroll processing does one by one. Nothing is finalized on
   amounts HR did not send: every line carries its own deductions and the period version it was read at. */
async function musterSite(db,scope,siteId,month){
  if(!MONTH.test(month||'')||!siteId)throw fail('Choose the site and the payroll month.');
  if(scope&&!scope.map(String).includes(String(siteId)))throw fail('This site is outside your sites.',403);
  const row=(await db.query(`SELECT a.status,s.id,s.name FROM hr_muster_approvals a JOIN hr_records s ON s.id=a.site_id WHERE a.site_id::text=$1 AND a.month=$2`,[String(siteId),month])).rows[0];
  if(!row)throw fail('This site has no muster for the month.',404);
  if(row.status!=='APPROVED')throw fail('Payslips are finalized only after Site HR and Regional HR approve the final muster.',409);
  return {id:row.id,name:row.name};
}
const musterPeriods=(db,scope,site,month,ids=null)=>db.query(`SELECT p.employee_id,p.inputs,p.slip,p.version,e.code,e.name FROM hr_payroll_period p
  JOIN hr_records e ON e.id=p.employee_id WHERE e.kind='employees' AND ($1::text[] IS NULL OR e.data->>'siteId'=ANY($1))
  AND p.month=$2 AND p.inputs->'muster'->>'siteId'=$3 ${ids?'AND p.employee_id=ANY($4::uuid[])':''} ORDER BY e.name,e.code ${ids?'FOR UPDATE OF p':''}`,
  ids?[scope,month,String(site.id),ids]:[scope,month,String(site.id)]);
const effectiveStructures=async(db,ids,month)=>new Map((await db.query(`SELECT DISTINCT ON (employee_id) employee_id,month,amounts FROM hr_salary_structure
  WHERE employee_id=ANY($1::uuid[]) AND month<=$2 ORDER BY employee_id,month DESC`,[ids,month])).rows.map(r=>[r.employee_id,r]));

async function musterPayslips(db,scope,siteId,month){
  const site=await musterSite(db,scope,siteId,month);
  const periods=(await musterPeriods(db,scope,site,month)).rows;
  const structures=await effectiveStructures(db,periods.map(p=>p.employee_id),month);
  // Designation and bank (account masked) for the payslip preview of each open line.
  const details=await payslipEmployees(db,periods.filter(p=>!p.slip).map(p=>p.employee_id));
  const open=[],finalized=[];
  for(const p of periods){
    const line={employeeId:p.employee_id,code:p.code,name:p.name};
    if(p.slip){finalized.push({...line,net:p.slip.net});continue;}
    const s=structures.get(p.employee_id);if(!s)continue;
    const d=details.get(p.employee_id)||{designation:'',bank:{}};
    open.push({...line,designation:d.designation,bank:{...d.bank,accountNo:maskAccount(d.bank.accountNo)},
      version:p.version,structureMonth:s.month,structure:s.amounts,preview:calculatePayroll(s.amounts,p.inputs,month),
      statutory:Object.fromEntries(groups.statutory.map(k=>[k,p.inputs[k]??null])),reviewed:Boolean(p.inputs.statutoryReviewed)});
  }
  return {site:site.name,month,open,finalized};
}

async function finalizeMuster(db,profile,scope,input){
  const month=String(input?.month??''),site=await musterSite(db,scope,input?.site,month);
  const lines=Array.isArray(input?.lines)?input.lines:[];
  if(!lines.length)throw fail('Choose the payslips to finalize.');
  if(lines.length>3000)throw fail('Finalize up to 3000 payslips at a time.');
  const ids=[...new Set(lines.map(l=>String(l?.employeeId??'')))];
  if(ids.length!==lines.length||ids.some(id=>!/^[0-9a-f-]{36}$/i.test(id)))throw fail('Each employee once, please.');
  const periods=new Map((await musterPeriods(db,scope,site,month,ids)).rows.map(p=>[p.employee_id,p]));
  const structures=await effectiveStructures(db,ids,month);
  const exits=new Map((await db.query('SELECT employee_id,month FROM hr_payroll_period WHERE employee_id=ANY($1::uuid[]) AND settlement IS NOT NULL',[ids])).rows.map(r=>[r.employee_id,r.month]));
  const details=await payslipEmployees(db,[...periods.keys()]),finalizedSlips=[];
  const done=[],held=[];
  for(const line of lines){
    const p=periods.get(line.employeeId),s=structures.get(line.employeeId),who={employeeId:line.employeeId,code:p?.code||'',name:p?.name||''};
    if(!p){held.push({...who,reason:'Paid days of this employee are not from this muster.'});continue;}
    if(p.slip){held.push({...who,reason:'Already finalized.'});continue;}
    if(line.version!==p.version){held.push({...who,reason:'Payroll changed after the table was read. Show the table again.'});continue;}
    if(!s){held.push({...who,reason:'No salary structure effective in this month.'});continue;}
    const exit=exits.get(line.employeeId);if(exit&&month>=exit){held.push({...who,reason:`Payroll closed by the ${exit} settlement.`});continue;}
    let statutory;try{statutory=numbers(line,groups.statutory);}catch(e){held.push({...who,reason:e.message});continue;}
    const inputs={...p.inputs,...statutory,statutoryReviewed:true},preview=calculatePayroll(s.amounts,inputs,month);
    if(preview.net<0){held.push({...who,reason:'Deductions exceed earnings.'});continue;}
    const slip={...preview,employee:{name:p.name,code:p.code,...details.get(line.employeeId)},month,structureMonth:s.month};
    await db.query('UPDATE hr_payroll_period SET inputs=$3,slip=$4,version=version+1 WHERE employee_id=$1 AND month=$2 AND slip IS NULL',[line.employeeId,month,inputs,slip]);
    done.push({...who,net:preview.net});finalizedSlips.push({employeeId:line.employeeId,slip});
  }
  await db.query("INSERT INTO hr_audit(actor,action,kind,record_id,detail) VALUES($1,'FINALIZE_MUSTER_PAYSLIPS','payroll',NULL,$2)",[profile.actor,{site:site.name,month,finalized:done.length,held:held.length}]);
  const notice=await notifyPayslips(db,profile.actor,{site,month,slips:finalizedSlips});
  return {site:site.name,month,finalized:done,held,notice};
}

/* Payslips PDF of an approved muster (owner, 29 Nov 2026): one A4 page per finalized payslip whose paid days came from the
   muster, in name order, with the same lines as the one-employee payslip. Only finalized payslips are printed; each page
   shows the stored slip, never a fresh calculation. */
const SLIP_LABELS={basic:'Basic salary',hra:'House rent allowance',fixedAllowance:'Other fixed allowance',allowance:'Additional allowance',overtime:'Overtime pay',
  bonus:'Bonus',incentive:'Incentive',deduction:'Other deduction',pf:'Employee PF',esic:'Employee ESIC',pt:'Professional tax',tds:'TDS'};
/* The Caliber logo of the employee letters (mark and wordmark), kept in server/assets: the API deploy ships server/ only. */
let companyLogos=null;
export const payslipLogos=()=>companyLogos??=[{png:readFileSync(new URL('./assets/caliber-logo-mark.png',import.meta.url)),height:36},
  {png:readFileSync(new URL('./assets/caliber-logo-word.png',import.meta.url)),height:30}];
/* Company name and address under the logo: the letterhead footer of the employee letters (EmployeeLetterDocuments.tsx). */
export const PAYSLIP_LETTERHEAD=[{text:'Caliber Mining and Logistics Ltd',bold:true},
  {text:'Regd. Office: MIDC Chandrapur Industrial Area, Plot No B-38 B-46, Chichala Village,'},{text:'MIDC (P), Chandrapur, Maharashtra, India 442 406'},
  {text:'Corp. Office: 1101, Naniks Ashtavinayak Park Avenue, Near Nagpur Urban,'},{text:'Nagpur Municipal Corp., Nagpur, Maharashtra 440 001'},
  {text:'CIN No.: L74999MH2014PLC255811'}];
/* A bulk PDF goes round: only the last four digits of the account are printed. */
export const maskAccount=value=>{const digits=String(value||'').replace(/\s+/g,'');return digits.length>4?'X'.repeat(Math.min(8,digits.length-4))+digits.slice(-4):digits;};
const rupees=n=>'Rs. '+Number(n||0).toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2});
export function payslipSection(slip,site){
  const bank=slip.employee.bank||{};
  const lines=(amounts)=>Object.entries(amounts||{}).map(([k,v])=>[SLIP_LABELS[k]||k,rupees(v)]);
  return {title:'Caliber HR - Payslip',subtitle:[`${slip.employee.name} - ${slip.employee.code}`,`Month: ${slip.month} - Site: ${site} - Salary structure from ${slip.structureMonth}`],
    columns:[{label:'Item',width:300},{label:'Amount',width:200}],
    rows:[['Designation',slip.employee.designation||'-'],['Bank',[bank.name,bank.branch].filter(Boolean).join(' - ')||'-'],
      ['Account no',maskAccount(bank.accountNo)||'-'],['IFSC',bank.ifsc||'-'],['Paid days',`${slip.paidDays} / ${slip.days}`],['Earnings',''],...lines(slip.earnings),['Gross pay',rupees(slip.gross)],
      ['Deductions',''],...lines(slip.deductions),['Total deductions',rupees(slip.withheld)],['Net pay',rupees(slip.net)]]};
}
/** The finalized payslips of an approved muster, in name order, as stored (older slips get the current designation and
    bank). Shared by the PDF and the Excel export so both always hold the same payslips. */
async function finalizedMusterSlips(db,scope,siteId,month){
  const site=await musterSite(db,scope,siteId,month);
  const finalized=(await musterPeriods(db,scope,site,month)).rows.filter(p=>p.slip);
  const older=finalized.filter(p=>!('designation' in p.slip.employee)),current=await payslipEmployees(db,older.map(p=>p.employee_id));
  const slips=finalized.map(p=>'designation' in p.slip.employee?p.slip:{...p.slip,employee:{...p.slip.employee,...current.get(p.employee_id)}});
  if(!slips.length)throw fail('No payslip of this muster is finalized yet.',409);
  return {site,slips};
}

/* Excel of the finalized payslips (owner, 29 Nov 2026): one row per payslip, the same payslips and amounts as the PDF,
   one column per earning and deduction, with designation, bank (account masked) and IFSC. Built here so the columns
   follow the stored slips; the browser only writes the workbook (downloadExcel). */
export function payslipExcel(slips,site,month){
  const keys=(part)=>{const seen=[];for(const s of slips)for(const k of Object.keys(s[part]||{}))if(!seen.includes(k))seen.push(k);return seen;};
  const earnings=keys('earnings'),deductions=keys('deductions'),label=k=>SLIP_LABELS[k]||k;
  const columns=['Sr. No.','Employee ID','Name','Designation','Site','Month','Bank','Branch','Account no','IFSC','Paid days','Days in month',
    ...earnings.map(label),'Gross pay',...deductions.map(label),'Total deductions','Net pay'];
  const rows=slips.map((s,i)=>{const e=s.employee,bank=e.bank||{};
    return {'Sr. No.':i+1,'Employee ID':e.code,Name:e.name,Designation:e.designation||'',Site:site,Month:month,Bank:bank.name||'',Branch:bank.branch||'',
      'Account no':maskAccount(bank.accountNo),IFSC:bank.ifsc||'','Paid days':s.paidDays,'Days in month':s.days,
      ...Object.fromEntries(earnings.map(k=>[label(k),s.earnings?.[k]??0])),'Gross pay':s.gross,
      ...Object.fromEntries(deductions.map(k=>[label(k),s.deductions?.[k]??0])),'Total deductions':s.withheld,'Net pay':s.net};});
  const total=k=>Math.round(slips.reduce((t,r)=>t+(Number(r[k])||0),0)*100)/100;
  rows.push({'Sr. No.':'','Employee ID':'','Name':'Total',Designation:'',Site:'',Month:'',Bank:'',Branch:'','Account no':'',IFSC:'','Paid days':'','Days in month':'',
    ...Object.fromEntries(earnings.map(k=>[label(k),Math.round(slips.reduce((t,s)=>t+(s.earnings?.[k]||0),0)*100)/100])),'Gross pay':total('gross'),
    ...Object.fromEntries(deductions.map(k=>[label(k),Math.round(slips.reduce((t,s)=>t+(s.deductions?.[k]||0),0)*100)/100])),'Total deductions':total('withheld'),'Net pay':total('net')});
  return {columns,rows};
}
async function musterPayslipExcel(db,profile,scope,siteId,month){
  const {site,slips}=await finalizedMusterSlips(db,scope,siteId,month);
  await db.query("INSERT INTO hr_audit(actor,action,kind,record_id,detail) VALUES($1,'DOWNLOAD_MUSTER_PAYSLIPS_EXCEL','payroll',NULL,$2)",[profile.actor,{site:site.name,month,payslips:slips.length}]);
  return {fileName:`Payslips-${site.name.replace(/[^A-Za-z0-9]+/g,'-')}-${month}.xlsx`,payslips:slips.length,...payslipExcel(slips,site.name,month)};
}

async function musterPayslipPdf(db,profile,scope,siteId,month){
  const {site,slips}=await finalizedMusterSlips(db,scope,siteId,month);
  const pdf=buildPdf({sections:slips.map(s=>payslipSection(s,site.name)),logos:payslipLogos(),letterhead:PAYSLIP_LETTERHEAD,footer:`Generated by HR Pulse - ${site.name} - ${month}`});
  await db.query("INSERT INTO hr_audit(actor,action,kind,record_id,detail) VALUES($1,'DOWNLOAD_MUSTER_PAYSLIPS','payroll',NULL,$2)",[profile.actor,{site:site.name,month,payslips:slips.length}]);
  return {fileName:`Payslips-${site.name.replace(/[^A-Za-z0-9]+/g,'-')}-${month}.pdf`,payslips:slips.length,pdfBase64:pdf.toString('base64')};
}

/* The one-employee payslip (Payslip generation tab, .txt and print) shows the same designation and bank details as the
   PDF: kept in the slip, or the current record for a slip finalized before they were kept. The account goes to the
   browser masked (maskAccount), as it is printed. */
export async function slipToShow(db,employeeId,slip){
  const employee='designation' in (slip.employee||{})?slip.employee:{...slip.employee,...(await payslipEmployees(db,[employeeId])).get(employeeId)};
  const bank=employee.bank||{};
  return {...slip,employee:{...employee,bank:{...bank,accountNo:maskAccount(bank.accountNo)}}};
}
