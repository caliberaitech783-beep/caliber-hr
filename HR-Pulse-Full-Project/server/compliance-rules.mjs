/* Compliance & Statutory (owner, 15 Dec 2026: "build me the compliance for my HR with details step by step", then,
   after the clickable preview docs/Compliance-Preview.html, "Yes, build it").
   The rules only: periods and due dates, the tasks the page starts with, and the files made from a salary line
   (PF ECR, ESIC contribution sheet, PT and TDS statements). Nothing here reads or writes the database. */

export const FREQUENCIES=Object.freeze(['monthly','quarterly','half-yearly','yearly']);
/* What a task is filed under. NONE: once for the company. */
export const REGISTRATION_KINDS=Object.freeze({PF:'PF establishment code',ESIC:'ESIC employer code',PT_MP:'Professional Tax (Madhya Pradesh)',
  PT_MH:'Professional Tax (Maharashtra, PTRC)',LWF_MH:'Labour Welfare Fund (Maharashtra)',TAN:'TAN (income tax)',CLRA:'Contractor licence',
  SHOPS:'Shops and Establishment',OTHER:'Other licence / registration'});
export const MAKES=Object.freeze(['ECR','ESIC','PT','TDS','LWF','NONE']);
export const PF_WAGE_CAP=15000, EPS_RATE=0.0833, ESIC_LIMIT=21000, ESIC_EMPLOYER=0.0325, LATE_INTEREST=0.12, EPS_AGE=58;

/* The tasks the page starts with (Compliance Master). A head office login changes them; the seed never puts back a
   line HR changed. "confirm": a starting value Office HR must check against the current notification (owner, 15 Dec 2026: "Office HR files in-house"). */
export const STARTING_TASKS=Object.freeze([
  {code:'TDS_DEPOSIT',name:'TDS on salary: deposit',law:'Income-tax Act, 2025',frequency:'monthly',dueDay:7,marchDue:'04-30',dues:[],registration:'TAN',makes:'TDS',rateNote:'As worked out in the salary',confirm:false,prepares:'Office HR',checks:'Regional HR',appliesTo:'All sites',sort:10},
  {code:'PF_ECR',name:'PF: ECR and challan',law:'EPF Act / Code on Social Security, 2020',frequency:'monthly',dueDay:15,marchDue:'',dues:[],registration:'PF',makes:'ECR',rateNote:'Employee 12%, employer 12% (EPS 8.33% on PF wage up to ₹15,000)',confirm:false,prepares:'Office HR',checks:'Regional HR',appliesTo:'By PF code',sort:20},
  {code:'ESIC',name:'ESIC: monthly contribution',law:'ESI Act / Code on Social Security, 2020',frequency:'monthly',dueDay:15,marchDue:'',dues:[],registration:'ESIC',makes:'ESIC',rateNote:'Employee 0.75%, employer 3.25%; gross up to ₹21,000',confirm:false,prepares:'Office HR',checks:'Regional HR',appliesTo:'By ESIC code',sort:30},
  {code:'PT_MP',name:'Professional Tax: Madhya Pradesh',law:'MP Professional Tax',frequency:'monthly',dueDay:10,marchDue:'',dues:[],registration:'PT_MP',makes:'PT',rateNote:'Slabs as in the salary',confirm:true,prepares:'Office HR',checks:'Regional HR',appliesTo:'NCL sites',sort:40},
  {code:'PT_MH',name:'Professional Tax: Maharashtra',law:'Maharashtra Professional Tax',frequency:'monthly',dueDay:31,marchDue:'',dues:[],registration:'PT_MH',makes:'PT',rateNote:'₹200 a month, ₹300 in February, as in the salary',confirm:true,prepares:'Office HR',checks:'Regional HR',appliesTo:'WCL sites, offices',sort:50},
  {code:'LWF_MH',name:'Labour Welfare Fund: Maharashtra',law:'Maharashtra Labour Welfare Fund Act',frequency:'half-yearly',dueDay:null,marchDue:'',dues:['07-15','01-15'],registration:'LWF_MH',makes:'LWF',rateNote:'Employee and employer share as set here',confirm:true,prepares:'Office HR',checks:'Regional HR',appliesTo:'WCL sites, offices',sort:60},
  {code:'CLRA_HY',name:'Contractor half-yearly return',law:'Contract Labour Act / OSH Code, 2020',frequency:'half-yearly',dueDay:null,marchDue:'',dues:['07-30','01-30'],registration:'CLRA',makes:'NONE',rateNote:'',confirm:true,prepares:'Office HR',checks:'Regional HR',appliesTo:'Coal sites',sort:70},
  {code:'TDS_RETURN',name:'TDS quarterly statement (salary)',law:'Income-tax Act, 2025',frequency:'quarterly',dueDay:null,marchDue:'',dues:['07-31','10-31','01-31','05-31'],registration:'TAN',makes:'NONE',rateNote:'',confirm:false,prepares:'Office HR',checks:'Regional HR',appliesTo:'All sites',sort:80},
  {code:'TDS_CERT',name:'Salary TDS certificates to employees',law:'Income-tax Act, 2025',frequency:'yearly',dueDay:null,marchDue:'',dues:['06-15'],registration:'TAN',makes:'NONE',rateNote:'',confirm:false,prepares:'Office HR',checks:'Regional HR',appliesTo:'All sites',sort:90},
  {code:'BONUS',name:'Bonus: pay and register',law:'Payment of Bonus Act / Code on Wages, 2019',frequency:'yearly',dueDay:null,marchDue:'',dues:['11-30'],registration:'NONE',makes:'NONE',rateNote:'8.33% to 20%; wage limit',confirm:true,prepares:'Office HR',checks:'Directors',appliesTo:'All sites',sort:100},
  {code:'ANNUAL_RETURN',name:'Annual return under the Labour Codes',law:'Labour Codes',frequency:'yearly',dueDay:null,marchDue:'',dues:['02-01'],registration:'NONE',makes:'NONE',rateNote:'',confirm:true,prepares:'Office HR',checks:'Regional HR',appliesTo:'All sites',sort:110},
  {code:'POSH',name:'POSH: internal committee yearly report',law:'Sexual Harassment of Women at Workplace Act, 2013',frequency:'yearly',dueDay:null,marchDue:'',dues:['01-31'],registration:'NONE',makes:'NONE',rateNote:'',confirm:true,prepares:'Office HR',checks:'Regional HR',appliesTo:'Offices',sort:120},
]);

const two=n=>String(n).padStart(2,'0');
const lastDay=(year,month)=>new Date(Date.UTC(year,month,0)).getUTCDate();
export const isMonth=value=>/^\d{4}-(0[1-9]|1[0-2])$/.test(String(value??''));
export const isDay=value=>/^\d{4}-\d{2}-\d{2}$/.test(String(value??''))&&!Number.isNaN(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value;
export const isMonthDay=value=>{const m=String(value??'').match(/^(0[1-9]|1[0-2])-(\d{2})$/);return Boolean(m)&&Number(m[2])>=1&&Number(m[2])<=lastDay(2024,Number(m[1]));};
export const daysBetween=(from,to)=>Math.round((Date.parse(to)-Date.parse(from))/86_400_000);
export const addDays=(day,count)=>new Date(Date.parse(day+'T00:00:00Z')+count*86_400_000).toISOString().slice(0,10);

/** The period a wage month falls in, for a frequency: 2026-11 · 2026-Q3 (financial year 2026-27, Oct–Dec) · 2026-H2 ·
    2026-FY (April 2026 to March 2027). */
export function periodOf(frequency,month){
  const [year,index]=month.split('-').map(Number),fy=index>=4?year:year-1;
  if(frequency==='monthly')return month;
  if(frequency==='quarterly')return `${fy}-Q${index>=4?Math.ceil((index-3)/3):4}`;
  if(frequency==='half-yearly')return `${year}-H${index<=6?1:2}`;
  return `${fy}-FY`;
}
/** First and last day of a period. */
export function periodRange(period){
  let m=String(period).match(/^(\d{4})-(\d{2})$/);
  if(m)return {from:`${period}-01`,to:`${period}-${two(lastDay(+m[1],+m[2]))}`};
  m=String(period).match(/^(\d{4})-Q([1-4])$/);
  if(m){const q=+m[2],y=q===4?+m[1]+1:+m[1],start=q===4?1:q*3+1;return {from:`${y}-${two(start)}-01`,to:`${y}-${two(start+2)}-${two(lastDay(y,start+2))}`};}
  m=String(period).match(/^(\d{4})-H([12])$/);
  if(m)return m[2]==='1'?{from:`${m[1]}-01-01`,to:`${m[1]}-06-30`}:{from:`${m[1]}-07-01`,to:`${m[1]}-12-31`};
  m=String(period).match(/^(\d{4})-FY$/);
  if(m)return {from:`${m[1]}-04-01`,to:`${+m[1]+1}-03-31`};
  return null;
}
/** The period before (monthly: the month before; others: the period ending just before this one starts). */
export function previousPeriod(frequency,period){
  const range=periodRange(period);if(!range)return '';
  return periodOf(frequency,addDays(range.from,-1).slice(0,7));
}
const monthNames=['January','February','March','April','May','June','July','August','September','October','November','December'];
export function periodLabel(period){
  const range=periodRange(period);if(!range)return String(period);
  const [y,m]=range.from.split('-').map(Number),[ty,tm]=range.to.split('-').map(Number);
  if(/^\d{4}-\d{2}$/.test(period))return `${monthNames[m-1]} ${y}`;
  if(/-FY$/.test(period))return `April ${y} to March ${ty}`;
  return `${monthNames[m-1].slice(0,3)}–${monthNames[tm-1].slice(0,3)} ${ty}`;
}
/** Due date of a task for a period: monthly, its day in the month after (31 = the last day; March may have its own
    date); otherwise the first of its dates (MM-DD) after the period ends. */
export function dueDate(task,period){
  const range=periodRange(period);if(!range)return '';
  if(task.frequency==='monthly'){
    const [y,m]=period.split('-').map(Number);
    if(m===3&&isMonthDay(task.marchDue)){const [mm,dd]=task.marchDue.split('-');return `${y}-${mm}-${dd}`;}
    const ny=m===12?y+1:y,nm=m===12?1:m+1,day=Math.min(Number(task.dueDay)||15,lastDay(ny,nm));
    return `${ny}-${two(nm)}-${two(day)}`;
  }
  const end=range.to,year=+end.slice(0,4);
  const dates=(task.dues||[]).filter(isMonthDay).flatMap(md=>[`${year}-${md}`,`${year+1}-${md}`]).filter(day=>day>end).sort();
  return dates[0]||'';
}
/** done · with RHR · overdue · due (within 15 days) · not started. */
export function filingStatus(filing,due,today){
  if(filing?.status==='DONE')return 'done';
  if(filing?.status==='WITH_RHR')return 'wait';
  if(due&&today>due)return 'over';
  if(due&&daysBetween(today,due)<=15)return 'due';
  return filing?.fileMadeAt||filing?.peopleCheckedAt?'due':'na';
}
/** How many of the six steps are done (four for a task that makes no file). */
export function stepsDone(filing,makes){
  if(filing?.status==='DONE')return makes==='NONE'?4:6;
  if(filing?.status==='WITH_RHR')return makes==='NONE'?3:5;
  if(makes==='NONE')return 0;
  return filing?.fileMadeAt?3:filing?.peopleCheckedAt?2:filing?.salaryReady?1:0;
}
/** Interest for paying late (12% a year, by days). The damages EPFO adds are not worked out here. */
export const lateInterest=(amount,due,paidOn)=>due&&paidOn&&paidOn>due?Math.round(amount*LATE_INTEREST*daysBetween(due,paidOn)/365):0;

const money=n=>Math.round(Number(n)||0);
const age=(dob,on)=>{if(!isDay(dob))return null;let years=+on.slice(0,4)-+dob.slice(0,4);if(on.slice(5)<dob.slice(5))years--;return years;};
const ecrName=name=>String(name||'').toUpperCase().replace(/[^A-Z .]/g,' ').replace(/\s+/g,' ').trim().slice(0,85);
/** NCP days: days of the month not paid. */
export const ncpDays=line=>Math.max(0,Math.round((Number(line.monthDays)||0)-(Number(line.payableDays)||0)));

/**
 * One line of the PF ECR (EPFO ECR 2.0: fields joined by #~#): UAN, name, gross wages, EPF wages, EPS wages, EDLI
 * wages, EE share, EPS contribution, ER share (EE − EPS), NCP days, refund of advances. The EE share is the PF the
 * salary deducted; the EPF wage is worked back from it (12%). A member of 58 or more on the 1st of the month is not
 * in the pension scheme: EPS wages and contribution 0, the whole employer share to EPF.
 */
export function ecrLine(line,person,month){
  const ee=money(line.epf),epfWage=line.pfWage>0?money(line.pfWage):money(ee/0.12);
  const old=(age(person?.dob,month+'-01')??0)>=EPS_AGE;
  const epsWage=old?0:Math.min(epfWage,PF_WAGE_CAP),eps=old?0:Math.min(money(epsWage*EPS_RATE),money(ee));
  return {uan:String(person?.uan||'').replace(/\D/g,''),name:ecrName(person?.name||line.name),gross:money(line.gross),epfWage,epsWage,edliWage:Math.min(epfWage,PF_WAGE_CAP),
    ee,eps,er:money(ee)-eps,ncp:ncpDays(line),refund:0,old};
}
export const ecrText=lines=>lines.map(l=>[l.uan,l.name,l.gross,l.epfWage,l.epsWage,l.edliWage,l.ee,l.eps,l.er,l.ncp,l.refund].join('#~#')).join('\r\n');

/**
 * The file of a monthly task from the salary lines of its sites. lines: {number, code, name, site, gross, epf, esic,
 * pt, tds, payableDays, monthDays}; people: Map number → {uan, esic, pan, name, dob}. Who cannot go in the file is
 * named in leftOut with the reason, never guessed.
 */
export function buildFile(makes,lines,people,month){
  const leftOut=[],rows=[];let amount=0,employee=0,employer=0;
  const who=line=>({number:line.number,code:line.code,name:line.name,site:line.site});
  for(const line of lines){
    const person=people.get(line.number)||null;
    if(makes==='ECR'){
      if(!(money(line.epf)>0))continue;
      const row=ecrLine(line,person,month);
      if(!/^\d{12}$/.test(row.uan)){leftOut.push({...who(line),reason:person?'No UAN on Employee Master':'Not on Employee Master',amount:money(line.epf)});continue;}
      rows.push({...who(line),...row});employee+=row.ee;employer+=row.eps+row.er;
    }else if(makes==='ESIC'){
      if(!(money(line.esic)>0))continue;
      const ip=String(person?.esic||'').replace(/\D/g,'');
      if(ip.length!==10){leftOut.push({...who(line),reason:person?'No ESIC IP number on Employee Master':'Not on Employee Master',amount:money(line.esic)});continue;}
      const gross=money(line.gross),days=Math.round(Number(line.payableDays)||0),er=Math.ceil(gross*ESIC_EMPLOYER);
      rows.push({...who(line),ip,ipName:ecrName(person?.name||line.name),days,wages:gross,ee:money(line.esic),er,zeroReason:days?'':'1',lastDay:''});
      employee+=money(line.esic);employer+=er;
    }else if(makes==='PT'){
      if(!(money(line.pt)>0))continue;
      rows.push({...who(line),gross:money(line.gross),pt:money(line.pt)});employee+=money(line.pt);
    }else if(makes==='TDS'){
      if(!(money(line.tds)>0))continue;
      const pan=String(person?.pan||'').toUpperCase();
      if(!/^[A-Z]{5}\d{4}[A-Z]$/.test(pan))leftOut.push({...who(line),reason:'No PAN on Employee Master: tax at the higher rate',amount:money(line.tds),kept:true});
      rows.push({...who(line),pan:/^[A-Z]{5}\d{4}[A-Z]$/.test(pan)?pan:'',gross:money(line.gross),tds:money(line.tds)});employee+=money(line.tds);
    }
  }
  amount=employee+employer;
  return {makes,rows,leftOut,people:rows.length,employee,employer,amount};
}

/** Labour Welfare Fund: everybody on the roll on the last day of June / December, at the rates set in the master. */
export function lwfFigures(people,{employee,employer}){
  const e=Number(employee)||0,r=Number(employer)||0;
  return {people:people.length,employee:people.length*e,employer:people.length*r,amount:people.length*(e+r),ratesSet:e>0||r>0};
}

/** The PDF / picture of a challan or a licence: at most 3 MB, PDF, JPEG or PNG, read by its first bytes. */
export const PROOF_MAX=3*1024*1024;
export function proofFile(input){
  if(!input)return null;
  const name=String(input.name||'').replace(/[^\w .()-]/g,'_').slice(0,120),data=String(input.data||'').replace(/^data:[^,]*,/,'');
  if(!name||!data)return null;
  if(!/^[A-Za-z0-9+/=\r\n]+$/.test(data))throw Object.assign(new Error('The file could not be read.'),{status:400});
  const bytes=Buffer.from(data,'base64');
  if(!bytes.length||bytes.length>PROOF_MAX)throw Object.assign(new Error('The file must be a PDF, JPEG or PNG of at most 3 MB.'),{status:400});
  const type=bytes.subarray(0,4).toString('latin1')==='%PDF'?'application/pdf':bytes[0]===0xff&&bytes[1]===0xd8?'image/jpeg':bytes.subarray(1,4).toString('latin1')==='PNG'?'image/png':'';
  if(!type)throw Object.assign(new Error('The file must be a PDF, JPEG or PNG of at most 3 MB.'),{status:400});
  return {name,type,bytes};
}
