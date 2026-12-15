/* Compliance & Statutory: the salary a filing is made from (compliance.mjs). Read only.
   Two places hold a month's salary: Pulse-II's saved Salary Processing sheets (one per site, month and scheme, HPC
   and FIX = Non-HPC with Site Staff; read with the key LPC Salary uses, /api/integrations/hr/salary-hold/lpc), and
   HR Pulse's own finalized payslips (Payroll Processing). A person on a Pulse-II sheet is taken from it; an HR Pulse
   payslip of the same number is then not counted again (named in `twice`), so nobody is paid into a file twice.
   No database connection is held while Pulse-II is asked. */
import {SITE_NAMES} from './mis-site-move.mjs';
import {employeeNumber} from './lpc-rule.mjs';

const MIS_ORIGIN='https://pulse-ll.cmll.in';
const num=n=>Number(n)||0;
const money=n=>Math.round(num(n)*100)/100;
const SCHEMES=['HPC','FIX'];

/** A sheet line as the files read it. */
export function sheetLine(line,site,scheme){
  const number=employeeNumber(line.number||line.employeeId);
  return {number,code:String(line.employeeId||(number?'CMPL'+number:'')),name:String(line.name||''),designation:String(line.designation||''),site:site.name,siteId:String(site.id),
    from:scheme==='HPC'?'Pulse-II HPC sheet':'Pulse-II Non-HPC sheet',monthDays:num(line.monthDays),payableDays:num(line.payableDays),earning:money(line.earning),
    otherIncome:money(line.earnedOtherIncome??line.otherIncome),arrear:money(line.arrear),gross:money(line.gross),epf:money(line.epf),esic:money(line.esic),pt:money(line.pt),
    tds:money(line.tds),mess:money(line.mess),salaryAdvance:money(line.salaryAdvance),loanAdvance:money(line.loanAdvance),otherDeduction:money(line.otherDeduction),
    deductions:money(line.deductions),net:money(line.net),otDays:num(line.otDays),exGratia:money(line.exGratia)};
}
/** An HR Pulse finalized payslip as the files read it. */
export function slipLine(slip,site){
  const d=slip?.deductions||{},code=String(slip?.employee?.code||''),number=employeeNumber(code);
  return {number,code,name:String(slip?.employee?.name||''),designation:String(slip?.employee?.designation||''),site:site.name,siteId:String(site.id),from:'HR Pulse payslip',
    monthDays:num(slip?.days),payableDays:num(slip?.paidDays),earning:money(slip?.gross),otherIncome:0,arrear:money(slip?.earnings?.incrementArrear),gross:money(slip?.gross),
    epf:money(d.pf),esic:money(d.esic),pt:money(d.pt),tds:money(d.tds),mess:money(d.mess),salaryAdvance:0,loanAdvance:money(d.loanRecovery),otherDeduction:money(d.deduction),
    deductions:money(slip?.withheld),net:money(slip?.net),otDays:0,exGratia:0};
}
/** Lines of the sheets and payslips, one per person: the sheet first. */
export function mergeLines(sheetLines,slipLines){
  const seen=new Set(sheetLines.map(l=>l.number).filter(Boolean)),twice=[];
  const lines=[...sheetLines];
  for(const line of slipLines){if(line.number&&seen.has(line.number)){twice.push(line);continue;}lines.push(line);}
  return {lines,twice};
}

export function createComplianceSalary(pool,{request=fetch,key=()=>process.env.MIS_SYNC_KEY,origin=MIS_ORIGIN,now=Date.now}={}){
  const kept=new Map();
  async function sheet(site,month,scheme){
    const id=`${site.id}|${month}|${scheme}`,have=kept.get(id);
    if(have&&now()-have.at<5*60_000)return have.value;
    const secret=key();
    if(!secret)return {error:'Not connected to Pulse-II on this server (MIS_SYNC_KEY).'};
    const url=new URL('/api/integrations/hr/salary-hold/lpc',origin);
    for(const [k,v] of Object.entries({site:SITE_NAMES[site.code]||site.name,month,scheme}))url.searchParams.set(k,v);
    let value;
    try{
      const response=await request(url,{headers:{'X-HR-Pulse-Key':secret,Accept:'application/json'},redirect:'error',signal:AbortSignal.timeout(25000)});
      const result=await response.json().catch(()=>null);
      value=response.ok?{run:result?.run||null,lines:Array.isArray(result?.lines)?result.lines:[]}
        :{error:response.status===404?(result?.error||'No saved sheet'):response.status===401?'The shared key does not match.':result?.error||`Pulse-II answered ${response.status}.`,missing:response.status===404};
    }catch{value={error:'Pulse-II could not be reached.'};}
    if(!value.error||value.missing)kept.set(id,{value,at:now()});
    return value;
  }
  /**
   * The salary of these sites for a month: lines, and for each site what was read (each scheme's sheet and its stage,
   * the HR Pulse payslips, the days of the month locked in the Final Report).
   */
  async function salaryOf(sites,month){
    const sheetLines=[],slipLines=[],sources=[];
    for(const site of sites){
      const source={siteId:String(site.id),site:site.name,sheets:[],slips:0,lockedDays:0,monthDays:0};
      for(const scheme of SCHEMES){
        const read=await sheet(site,month,scheme);
        const stage=String(read.run?.stage||'');
        source.sheets.push({scheme:scheme==='HPC'?'HPC':'Non-HPC',calcNo:String(read.run?.calcNo||''),stage,lines:read.lines?.length||0,
          approved:/approv/i.test(stage)&&!/not approv|rejected|sent back/i.test(stage),error:read.error&&!read.missing?read.error:'',missing:Boolean(read.missing)});
        for(const line of read.lines||[])sheetLines.push(sheetLine(line,site,scheme));
      }
      const db=await pool.connect();
      try{
        const slips=(await db.query(`SELECT p.slip FROM hr_payroll_period p JOIN hr_records e ON e.id=p.employee_id
          WHERE e.kind='employees' AND e.data->>'siteId'=$1 AND p.month=$2 AND p.slip IS NOT NULL`,[String(site.id),month])).rows;
        for(const row of slips)slipLines.push(slipLine(row.slip,site));
        source.slips=slips.length;
        const [y,m]=month.split('-').map(Number);source.monthDays=new Date(Date.UTC(y,m,0)).getUTCDate();
        source.lockedDays=(await db.query(`SELECT count(*)::int AS n FROM hr_dat_locks WHERE site_id=$1 AND day>=$2::date AND day<($2::date+interval '1 month')`,[site.id,month+'-01'])).rows[0]?.n||0;
      }finally{db.release();}
      sources.push(source);
    }
    return {...mergeLines(sheetLines,slipLines),sources};
  }
  return {salaryOf};
}
