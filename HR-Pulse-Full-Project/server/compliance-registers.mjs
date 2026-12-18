/* Compliance & Statutory › Registers (compliance.mjs): each register is read from what HR Pulse already holds for a
   site and a month. Nothing is typed again and nothing is guessed: a register whose data is not held says so. */
import {periodRange,daysBetween,isDay} from './compliance-rules.mjs';

export const REGISTERS=Object.freeze([
  {key:'workmen',label:'Register of workmen',from:'Employee Master (joining and leaving dates)',inFile:true},
  {key:'muster',label:'Muster roll (attendance)',from:'Rectification › Final Report (locked days)',inFile:true},
  {key:'wages',label:'Register of wages',from:'Pulse-II salary sheets and HR Pulse payslips',salary:true,inFile:true},
  {key:'deductions',label:'Deductions, fines and advances',from:'Mess, salary and loan advances, other deductions of the salary',salary:true,inFile:true},
  {key:'overtime',label:'Overtime register',from:'OT days of the Pulse-II salary sheet',salary:true,inFile:true},
  {key:'leave',label:'Leave register',from:'Approved leave',inFile:true},
  {key:'vtc',label:'Vocational training register (mines)',from:'VTC columns of Employee Master',inFile:true},
  {key:'medical',label:'Medical examination register (mines)',from:'Medical validity columns of Employee Master',inFile:true},
  {key:'slips',label:'Wage slips',from:'Payroll Management › Payslip generation',elsewhere:true},
  {key:'accident',label:'Accident register',from:'Not held in HR Pulse',notHeld:true},
]);
const col=(key,label)=>({key,label});
const dmy=day=>isDay(day)?`${day.slice(8,10)}-${day.slice(5,7)}-${day.slice(0,4)}`:'';
const n=v=>Math.round((Number(v)||0)*100)/100;
const amountColumns=[['earning','Earned'],['otherIncome','Other income'],['arrear','Arrear'],['gross','Gross'],['epf','EPF'],['esic','ESIC'],['pt','PT'],['tds','TDS'],
  ['mess','Mess'],['advances','Advances'],['otherDeduction','Other deductions'],['deductions','Total deductions'],['net','Net pay']];

export async function registerRows(db,key,{site,month,people,lines}){
  const {from,to}=periodRange(month),days=daysBetween(from,to)+1;
  const sitePeople=async()=>(await people()).people.filter(p=>p.siteId===String(site.id));
  if(key==='workmen'){
    const list=(await sitePeople()).filter(p=>(!p.joined||p.joined<=to)&&(p.left?p.left>=from:!p.gone)).sort((a,b)=>(a.joined||'').localeCompare(b.joined||'')||a.name.localeCompare(b.name));
    return {columns:[col('sr','Sr. No.'),col('code','Employee ID'),col('name','Name'),col('designation','Designation'),col('department','Department'),col('dob','Date of birth'),
      col('joined','Date of joining'),col('left','Date of leaving'),col('uan','UAN'),col('esic','ESIC IP no.')],
      rows:list.map((p,i)=>({sr:i+1,code:p.code,name:p.name,designation:p.designation,department:p.department,dob:dmy(p.dob),joined:dmy(p.joined),left:dmy(p.left),uan:p.uan,esic:p.esic}))};
  }
  if(key==='muster'){
    const rows=(await db.query(`SELECT employee_code,max(name) AS name,max(designation) AS designation,jsonb_object_agg(extract(day FROM day)::int::text,status) AS marks
      FROM hr_dat_final WHERE site_id=$1 AND day BETWEEN $2::date AND $3::date GROUP BY employee_code ORDER BY max(name)`,[site.id,from,to])).rows;
    if(!rows.length)return {columns:[],rows:[],note:'No day of this month is locked in the Final Report.'};
    const dayCols=Array.from({length:days},(_,i)=>col('d'+(i+1),String(i+1)));
    return {columns:[col('code','Employee ID'),col('name','Name'),col('designation','Designation'),...dayCols,col('present','Present'),col('half','Half days'),col('leave','Leave'),col('absent','Absent')],
      rows:rows.map(r=>{const marks=r.marks||{},values=Object.values(marks);
        return {code:r.employee_code,name:r.name,designation:r.designation,...Object.fromEntries(dayCols.map((c,i)=>[c.key,marks[i+1]||''])),
          present:values.filter(v=>v==='P'||v==='P*').length,half:values.filter(v=>v==='HD').length,leave:values.filter(v=>['PL','L','CO','C','HC'].includes(v)).length,absent:values.filter(v=>v==='A').length};})};
  }
  if(['wages','deductions','overtime'].includes(key)){
    if(!lines.length)return {columns:[],rows:[],note:'No salary of this month is saved for the site (Pulse-II sheet or HR Pulse payslip).'};
    const base=[col('code','Employee ID'),col('name','Name'),col('designation','Designation')];
    const row=l=>({code:l.code,name:l.name,designation:l.designation,days:n(l.payableDays),...Object.fromEntries(amountColumns.map(([k])=>[k,k==='advances'?n(l.salaryAdvance+l.loanAdvance):n(l[k])])),from:l.from,otDays:n(l.otDays),exGratia:n(l.exGratia)});
    if(key==='wages')return {columns:[...base,col('days','Days paid'),...amountColumns.map(([k,label])=>col(k,label)),col('from','From')],rows:lines.map(row)};
    if(key==='deductions'){
      const list=lines.filter(l=>l.mess>0||l.salaryAdvance>0||l.loanAdvance>0||l.otherDeduction>0);
      return {columns:[...base,col('mess','Mess'),col('salaryAdvance','Salary advance'),col('loanAdvance','Loan advance'),col('otherDeduction','Other deductions'),col('from','From')],
        rows:list.map(l=>({code:l.code,name:l.name,designation:l.designation,mess:n(l.mess),salaryAdvance:n(l.salaryAdvance),loanAdvance:n(l.loanAdvance),otherDeduction:n(l.otherDeduction),from:l.from})),
        note:list.length?'':'No deduction or advance this month.'};
    }
    const list=lines.filter(l=>l.otDays>0);
    return {columns:[...base,col('otDays','OT days'),col('from','From')],rows:list.map(row),note:list.length?'':'No OT day on the salary this month.'};
  }
  if(key==='leave'){
    const read=await people(),here=new Set((await sitePeople()).flatMap(p=>[p.id,p.joinedId].filter(Boolean)));
    const types=new Map((await db.query("SELECT id::text AS id,code,name FROM hr_records WHERE kind='leaveTypes'")).rows.map(t=>[t.id,t.code||t.name]));
    const leave=(await db.query(`SELECT code,data->>'employeeId' AS employee,data->>'fromDate' AS from_date,COALESCE(NULLIF(data->>'toDate',''),data->>'fromDate') AS to_date,data->>'leaveTypeId' AS type
      FROM hr_records WHERE kind='leaveRequests' AND status='APPROVED' AND data->>'fromDate'<=$2 AND COALESCE(NULLIF(data->>'toDate',''),data->>'fromDate')>=$1`,[from,to])).rows.filter(l=>here.has(l.employee));
    return {columns:[col('code','Employee ID'),col('name','Name'),col('request','Request'),col('type','Leave type'),col('from','From'),col('to','To'),col('days','Days in the month')],
      rows:leave.map(l=>{const p=read.byId.get(l.employee),a=l.from_date>from?l.from_date:from,b=l.to_date<to?l.to_date:to;
        return {code:p?.code||'',name:p?.name||'',request:l.code,type:types.get(l.type)||'Approved leave',from:dmy(l.from_date),to:dmy(l.to_date),days:isDay(a)&&isDay(b)?daysBetween(a,b)+1:''};}),
      note:leave.length?'':'No approved leave this month.'};
  }
  if(key==='vtc'||key==='medical'){
    const list=(await sitePeople()).filter(p=>!p.gone);
    return {columns:[col('code','Employee ID'),col('name','Name'),col('designation','Designation'),...(key==='vtc'?[col('certificate','VTC certificate')]:[]),col('till','Valid up to'),col('state','Status')],
      rows:list.map(p=>{const till=key==='vtc'?p.vtcTill:p.medTill;return {code:p.code,name:p.name,designation:p.designation,certificate:p.vtcNo,till:dmy(till),state:!till?'Not recorded':till<to?'Ended':'In force'};})};
  }
  const register=REGISTERS.find(r=>r.key===key);
  return {columns:[],rows:[],note:register?.elsewhere?`Made in ${register.from}.`:'This register is not held in HR Pulse.'};
}
