// Pulse-II's Final Attendance Roster reads the leave and OD approved in HR Pulse (owner, 30 Nov 2026: VTC, leave and OD
// left Pulse-II's Masters menu and are kept in HR Pulse, Employee Master › Leave / OD / Gatepass / VTC; 1 Dec 2026,
// "Yes, do it" to the roster reading them). Read only, with Pulse-II's key (MIS_SYNC_KEY, header X-MIS-Sync-Key),
// for up to 31 dates.
//
// Every APPROVED leave request and OD request of a joined employee or an Employee Master line that touches the dates, one line each, by employee
// number (CMPL123 = CMLL123 = 123). Leave: its dates, half day, the leave type, whether the type is paid (Leave Types ›
// Paid: Yes / No, else '') and whether it is a comp off. OD: its dates. The written reason, the purpose, the audio and
// the attachment are never sent: Pulse-II needs only which days are leave or on duty.
// A request whose employee has no employee number, or whose dates are not valid, is left out and counted in `leftOut`.
//
// VTC and gate pass (owner, 1 Dec 2026: "Yes, build it", asked whether leave, OD, gate pass and VTC reach the roster and
// salary after final approval):
// - VTC: an OD request of duty type VTC training (vtc-duty.mjs), approved on the OD route. Sent in `vtc`, never in `ods`,
//   so a Pulse-II that does not read `vtc` yet cannot pay it as OD (Pulse-II's rule: a VTC day is shown and not paid).
//   The centre / course goes with it; the purpose does not.
// - Gate pass: every gate pass whose security recorded the return (status APPROVED, the last step), in `gatePasses`:
//   date, pass type, the actual out and back times security recorded (else the planned times) and the minutes. The
//   purpose is never sent. `cut` is true for a Personal pass only (owner, 1 Dec 2026: "only cut personal gate passes");
//   Official duty and Medical passes are sent to be shown, never cut. `gatePassRule` is HR Pulse's Attendance Policy rule: up to freeMinutes a day is free; above
//   it the FULL time is cut at a day's wage ÷ hoursPerDay per hour (attendance-policy.mjs gatePassDeduction).
import {keyMatches} from './attendance.mjs';
import {readPunchRange,MIS_DAT_EXCEPTIONS_SQL} from './mis-biometric-punches.mjs';
import {employeeNumber} from './employee-number.mjs';
import {isCompOff,gatePassTimes,readPolicy} from './attendance-register.mjs';
import {GATE_PASS_HOURS_PER_DAY} from './attendance-policy.mjs';
import {vtcSql} from './vtc-duty.mjs';
import {cutsPay} from './gate-pass.mjs';
import {registerJoiningDate,JOINING_DATE_KEYS} from './employee-master-register.mjs';

const fail=(message,status=400)=>{throw Object.assign(new Error(message),{status});};
const text=value=>String(value??'').trim();
const validDay=value=>/^\d{4}-\d{2}-\d{2}$/.test(text(value));

// The employee of a request: a joined employee (hr_records kind employees), or an Employee Master line picked in the
// form's smart search (hr_employee_master_register, by its own id; request-employees.mjs). Most drivers and operators
// are such lines. Owner, 1 Dec 2026: "i need the od master working for Driver/ Operator category also ... it should
// fetch the details in final attendence roaster". Before, only joined employees were sent, so their OD never arrived.
const PERSON_SQL=`LEFT JOIN hr_records e ON e.id::text=r.data->>'employeeId' AND e.kind='employees'
 LEFT JOIN hr_employee_master_register m ON e.id IS NULL AND m.id::text=r.data->>'employeeId'`;
const CODE_SQL=`coalesce(e.code,m.data->>'employeeId')`;
const SITE_SQL=`coalesce(nullif(r.data->>'siteId',''),e.data->>'siteId',m.site_id::text)`;
const LEAVES_SQL=`SELECT r.id::text AS id,${CODE_SQL} AS employee_code,hr_employee_number(${CODE_SQL}) AS number,
  r.data->>'fromDate' AS from_date,coalesce(nullif(r.data->>'toDate',''),r.data->>'fromDate') AS to_date,coalesce(r.data->>'halfDay','') AS half_day,
  concat_ws(' ',nullif(t.code,''),nullif(t.name,'')) AS leave_type,coalesce(t.data->>'isPaid','') AS is_paid,coalesce(s.name,'') AS site,
  coalesce(r.data->>'paidAsWorking','')='Yes' AS as_working,r.status='APPROVED' AS approved
 FROM hr_records r
 ${PERSON_SQL}
 LEFT JOIN hr_records p ON p.id::text=r.data->>'policyId' AND p.kind='leavePolicies'
 LEFT JOIN hr_records t ON t.id::text=coalesce(nullif(r.data->>'leaveTypeId',''),p.data->>'leaveTypeId') AND t.kind='leaveTypes'
 LEFT JOIN hr_records s ON s.id::text=${SITE_SQL} AND s.kind='sites'
 WHERE r.kind='leaveRequests' AND r.status IN ('APPROVED','PENDING') AND r.data->>'fromDate'<=$2 AND coalesce(nullif(r.data->>'toDate',''),r.data->>'fromDate')>=$1
 ORDER BY 4,2`;
const OD_SQL=`SELECT r.id::text AS id,${CODE_SQL} AS employee_code,hr_employee_number(${CODE_SQL}) AS number,
  r.data->>'outDutyDate' AS from_date,coalesce(nullif(r.data->>'toDate',''),r.data->>'outDutyDate') AS to_date,coalesce(s.name,'') AS site,
  ${vtcSql('r')} AS vtc,coalesce(r.data->>'vtcCentre','') AS vtc_centre
 FROM hr_records r
 ${PERSON_SQL}
 LEFT JOIN hr_records s ON s.id::text=${SITE_SQL} AND s.kind='sites'
 WHERE r.kind='outDutyRequests' AND r.status='APPROVED' AND r.data->>'outDutyDate'<=$2 AND coalesce(nullif(r.data->>'toDate',''),r.data->>'outDutyDate')>=$1
 ORDER BY 4,2`;

const GATE_SQL=`SELECT r.id::text AS id,${CODE_SQL} AS employee_code,hr_employee_number(${CODE_SQL}) AS number,
  r.data->>'passDate' AS date,coalesce(r.data->>'passType','') AS pass_type,r.data->>'outTime' AS out_time,r.data->>'returnTime' AS return_time,
  a.history,coalesce(s.name,'') AS site
 FROM hr_records r
 ${PERSON_SQL}
 LEFT JOIN LATERAL (SELECT history FROM hr_approvals WHERE record_id=r.id ORDER BY created_at DESC LIMIT 1) a ON true
 LEFT JOIN hr_records s ON s.id::text=${SITE_SQL} AND s.kind='sites'
 WHERE r.kind='gatePasses' AND r.status='APPROVED' AND r.data->>'passDate' BETWEEN $1 AND $2
 ORDER BY 4,2`;

// Owner, 3 Dec 2026: Final Attendance Roster receives only these Holiday Master Paid (PH) exceptions. The saved
// legacy records use the WCL holiday group, so each date is deliberately assigned to the requested roster sites
// instead of being treated as a holiday for every WCL location.
const PH_TARGETS=new Map([
 ['2026-11-08',['Majri OC']],
 ['2026-11-09',['Gauri Pauni OB 2nd','Sasti OB','Dhoptala OB 2nd']],
]);
const TARGETED_PH_SQL=`WITH targets(day,site) AS (VALUES
  ('2026-11-08','Majri OC'),
  ('2026-11-09','Gauri Pauni OB 2nd'),('2026-11-09','Sasti OB'),('2026-11-09','Dhoptala OB 2nd')
 )
 SELECT concat(h.id::text,'|',t.site) AS id,h.name,t.day AS date,h.data->>'holidayType' AS holiday_type,t.site
 FROM targets t
 JOIN LATERAL (SELECT h.id,h.name,h.data,h.updated_at FROM hr_records h
   WHERE h.kind='holidays' AND h.status IN ('ACTIVE','APPROVED') AND h.data->>'date'=t.day
     AND lower(trim(coalesce(h.data->>'holidayType','')))='paid (ph)'
   ORDER BY h.updated_at DESC LIMIT 1) h ON true
 WHERE t.day BETWEEN $1 AND $2 ORDER BY t.day,t.site`;

// Approved C-offs (comp-off.mjs, owner 2 Dec 2026): sent as paid leave of type C-Off, paid as working, so Pulse-II pays the day.
const COMP_OFF_SQL=`SELECT c.id::text AS id,c.employee_code,c.employee_number AS number,to_char(c.off_day,'YYYY-MM-DD') AS from_date,to_char(c.off_day,'YYYY-MM-DD') AS to_date,
  CASE WHEN c.part=0.5 THEN 'yes' ELSE '' END AS half_day,'C-Off (compensatory off)' AS leave_type,'Yes' AS is_paid,c.site,true AS as_working,true AS approved
 FROM hr_comp_offs c WHERE c.status='APPROVED' AND c.off_day BETWEEN $1::date AND $2::date ORDER BY 4,2`;
const compOffRows=async(pool,from,to)=>{try{return (await pool.query(COMP_OFF_SQL,[from,to])).rows;}catch(error){if(error?.code==='42P01')return [];throw error;}};

// Joining dates (owner, 4 Dec 2026, to Pulse-II: "IF A PERSON JOINS ON 9TH NOV THEN ALSO THE SYSTEM IS CONSIDERING PH, WHICH
// IT SHOULD NOT, SINCE HIS FIRST DAY OF WORKING IS 9TH NOT 8TH. PLZ MAKE A HARD RULE FOR THIS"): every joined employee whose
// Joining Date is after the first date asked, by employee number, with the employee's site, in `joinings`. Pulse-II's
// Final Attendance Roster does not pay a public holiday before the person's first working day.
// Owner, later the same day: "since the employee master is in HR, we will upload there and then MIS will autofetch it
// from HR". So the joining date of every Employee Master line is sent too (REGISTER_JOININGS_SQL): the date Employee
// Master shows (an Edit, else the Excel update's Joining Date, else the workbooks' DATE OF JOINING / DOJ), when it is one
// date read without guessing (registerJoiningDate). The joining form's date wins for a number that has both. A line whose
// date is on or before the first date asked goes in `joinedEarlier` (numbers only), so Pulse-II knows HR holds an earlier
// date and does not fall back to its own older ERP copy. The lines are read at most once in REGISTER_JOININGS_MS.
const JOININGS_SQL=`SELECT e.code AS employee_code,hr_employee_number(e.code) AS number,left(j.day,10) AS joining_date,coalesce(s.name,'') AS site
 FROM hr_records e
 CROSS JOIN LATERAL (SELECT coalesce(nullif(e.data->>'joiningDate',''),nullif(e.data->'officeData'->>'Joining Date *',''),e.data->'officeData'->>'Joining Date','') AS day) j
 LEFT JOIN hr_records s ON s.id::text=e.data->>'siteId' AND s.kind='sites'
 WHERE e.kind='employees' AND e.status IN ('ACTIVE','APPROVED','INACTIVE') AND j.day ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}'
 ORDER BY 3,2`;

export const REGISTER_JOININGS_MS=5*60*1000;
const REGISTER_JOININGS_SQL=`SELECT m.data->>'employeeId' AS employee_code,hr_employee_number(m.data->>'employeeId') AS number,coalesce(s.name,m.site_name,'') AS site,
  coalesce(m.data->>'joiningDate','') AS uploaded,coalesce(m.data->'officeData'->>'Joining Date *','') AS office,m.data->'sourceOverrides' AS overrides,
  (SELECT jsonb_agg(DISTINCT f->>1) FROM jsonb_array_elements(CASE WHEN jsonb_typeof(m.data->'sources')='array' THEN m.data->'sources' ELSE '[]'::jsonb END) src
    CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(src->'fields')='array' THEN src->'fields' ELSE '[]'::jsonb END) f
    WHERE upper(regexp_replace(coalesce(f->>0,''),'[^A-Za-z0-9]','','g'))=ANY($1::text[]) AND btrim(coalesce(f->>1,''))<>'') AS written
 FROM hr_employee_master_register m LEFT JOIN hr_records s ON s.id=m.site_id AND s.kind='sites'
 WHERE hr_employee_register_visible(m.site_code,m.name,m.data)`;
/** Employee Master lines as joining dates: {list:[{employeeCode,number,date,site}], unclear}. One date per number; a number
    on two lines with two different dates is left out (unclear). */
export function registerJoinings(rows=[]){
 const byNumber=new Map();let unclear=0;
 for(const row of rows){
  const number=text(row.number);if(!number)continue;
  const {date,unclear:odd}=registerJoiningDate({uploaded:row.uploaded,office:row.office,overrides:row.overrides,written:row.written});
  if(odd)unclear++;
  if(!date)continue;
  const held=byNumber.get(number);
  if(held&&held.date!==date){held.clash=true;continue;}
  if(!held)byNumber.set(number,{employeeCode:text(row.employee_code),number,date,site:text(row.site)});
 }
 const list=[];
 for(const line of byNumber.values()){if(line.clash){unclear++;continue;}list.push(line);}
 return {list,unclear};
}

// PL balance (owner, 5 Dec 2026, to Pulse-II: "if he has 15 paid leaves, he is allowed to take complete 15. And if he goes
// to 17 leaves, then his payment will go for 2 absent"; asked, he chose the balance HR keeps here, in Leave Allocation).
// Every ACTIVE allocation (not an upload draft) of a paid leave type PL or EL, of the leave period that holds the first
// date asked, by employee number, in `plBalances`: {employeeCode, number, allocated, type, period}. `allocated` is the
// balance as HR entered it; Pulse-II counts the days paid from it month by month (its PL balance rule, off until HR has
// loaded the balances). An allocation whose person has no employee number is counted in leftOut.plBalances.
export const PL_BALANCE_TYPES=Object.freeze(['PL','EL']);
const PL_BALANCE_SQL=`SELECT a.id::text AS id,coalesce(e.code,m.data->>'employeeId') AS employee_code,hr_employee_number(coalesce(e.code,m.data->>'employeeId')) AS number,
  a.data->>'allocated' AS allocated,concat_ws(' ',nullif(coalesce(nullif(t.code,''),t.data->>'code'),''),nullif(t.name,'')) AS leave_type,coalesce(nullif(p.name,''),p.data->>'name','') AS period
 FROM hr_records a
 LEFT JOIN hr_records e ON e.id::text=a.data->>'employeeId' AND e.kind='employees'
 LEFT JOIN hr_employee_master_register m ON e.id IS NULL AND m.id::text=a.data->>'employeeId'
 JOIN hr_records t ON t.id::text=a.data->>'leaveTypeId' AND t.kind='leaveTypes'
 JOIN hr_records p ON p.id::text=a.data->>'periodId' AND p.kind='leavePeriods'
 WHERE a.kind='leaveAllocations' AND a.status='ACTIVE' AND coalesce(a.data->>'__importDraft','')<>'true'
  AND upper(coalesce(nullif(t.code,''),t.data->>'code',''))=ANY($2::text[])
  AND p.data->>'fromDate'<=$1 AND p.data->>'toDate'>=$1
 ORDER BY 3`;
/** Leave Allocation rows → {list:[{employeeCode,number,allocated,type,period}], leftOut}. */
export function plBalanceLines(rows=[]){
 const list=[];let leftOut=0;
 for(const row of rows){
  const allocated=Number(row.allocated);
  if(!text(row.number)||!Number.isFinite(allocated)||allocated<0){leftOut++;continue;}
  list.push({employeeCode:text(row.employee_code),number:text(row.number),allocated,type:text(row.leave_type).slice(0,60),period:text(row.period).slice(0,60)});
 }
 return {list,leftOut};
}

const paidOf=value=>{const key=text(value).toLowerCase();return key==='yes'?'Yes':key==='no'?'No':'';};

/** The feed from the rows of the queries: lines with a number and valid dates; the others counted in leftOut. */
export function leaveOdFeed(leaveRows=[],odRows=[],gateRows=[],holidayRows=[],joiningRows=[],register={list:[],unclear:0},from=''){
 const leftOut={leaves:0,ods:0,vtc:0,gatePasses:0,joinings:0},leaves=[],pendingLeaves=[],ods=[],vtc=[],gatePasses=[],joinings=[],joinedEarlier=[],joinedEarlierDates=[];
 const usable=row=>Boolean(text(row.number))&&validDay(row.from_date)&&validDay(row.to_date)&&text(row.to_date)>=text(row.from_date);
 for(const row of leaveRows){
  if(!usable(row)){leftOut.leaves++;continue;}
  const type=text(row.leave_type).slice(0,80),asWorking=row.as_working===true;
  const line={id:text(row.id),employeeCode:text(row.employee_code),number:text(row.number),from:text(row.from_date),to:text(row.to_date),
   halfDay:text(row.half_day).toLowerCase()==='yes',type,paid:paidOf(row.is_paid),compOff:isCompOff(type),site:text(row.site)};
  // Waiting for approval (owner, 1 Dec 2026: leave not approved is L, not paid): sent apart in pendingLeaves, never in
  // leaves, so a Pulse-II that reads only leaves cannot pay it.
  if(row.approved===false){pendingLeaves.push({...line,type:type||'Leave (waiting for approval)',paid:'No'});continue;}
  // Every approved leave is paid (owner, 1 Dec 2026: "jo bhi leave approve hota hai, wo days as PL"), whatever the earned
  // balance, except a type Leave Types marks Paid: No. Pulse-II pays an asWorking leave as L without its leave balance;
  // the import's leave (approved-leave-import.mjs, "this are paid leave") is always paid.
  if(line.paid==='No'&&!asWorking){leaves.push(line);continue;}
  leaves.push({...line,type:type||'Approved leave (paid as working)',paid:'Yes',asWorking:true});
 }
 for(const row of odRows){
  const training=row.vtc===true;
  if(!usable(row)){leftOut[training?'vtc':'ods']++;continue;}
  const line={id:text(row.id),employeeCode:text(row.employee_code),number:text(row.number),from:text(row.from_date),to:text(row.to_date),site:text(row.site)};
  if(training)vtc.push({...line,centre:text(row.vtc_centre).slice(0,120)});else ods.push(line);
 }
 for(const row of gateRows){
  const times=gatePassTimes({history:row.history,outTime:row.out_time,returnTime:row.return_time});
  if(!text(row.number)||!validDay(row.date)||!times.minutes){leftOut.gatePasses++;continue;}
  gatePasses.push({id:text(row.id),employeeCode:text(row.employee_code),number:text(row.number),date:text(row.date),type:text(row.pass_type).slice(0,40),
   out:times.out,back:times.back,minutes:times.minutes,actual:times.actual,cut:cutsPay(row.pass_type),site:text(row.site)});
 }
 const holidays=holidayRows.filter(row=>text(row.holiday_type).toLowerCase()==='paid (ph)'&&PH_TARGETS.get(text(row.date))?.includes(text(row.site)))
  .map(row=>({id:text(row.id),date:text(row.date),name:text(row.name).slice(0,120),site:text(row.site)}));
 // Owner, 5 Dec 2026 (hard rule): "Joining date will only be taken from HR Pulse". Every joining date HR Pulse holds is
 // sent with its real date: after the first date asked in `joinings`, on or before it in `joinedEarlierDates`
 // ({number,date,site}); `joinedEarlier` (numbers only) stays for a Pulse-II that does not read the dates yet.
 const formNumbers=new Set();
 const earlier=line=>{joinedEarlier.push(line.number);joinedEarlierDates.push({number:line.number,date:line.date,site:line.site});};
 for(const row of joiningRows){
  if(!text(row.number)||!validDay(row.joining_date)){leftOut.joinings++;continue;}
  const line={employeeCode:text(row.employee_code),number:text(row.number),date:text(row.joining_date),site:text(row.site)};
  formNumbers.add(line.number);
  if(!from||line.date>from)joinings.push(line);else earlier(line);
 }
 // Employee Master lines: after the first date asked in joinings, on or before it in joinedEarlier. The joining form wins.
 leftOut.joinings+=register.unclear||0;
 for(const line of register.list||[]){
  if(formNumbers.has(line.number))continue;
  if(!from||line.date>from)joinings.push({...line,source:'Employee Master'});else earlier(line);
 }
 joinings.sort((a,b)=>a.date.localeCompare(b.date)||a.number.localeCompare(b.number,undefined,{numeric:true}));
 return {leaves,pendingLeaves,ods,vtc,gatePasses,holidays,joinings,joinedEarlier,joinedEarlierDates,leftOut};
}

/** The Biometric Exception Master entries touching the dates (owner, 7 Dec 2026: "make PH not applicable for exception
    users ... no extra for worked or not worked ... it should show PH in roster"; Site Staff: "Pay nothing"). Pulse-II's
    roster shows such a person's public holiday as PH and pays it as a PH-P (1 day, never the PH-W 2; Site Staff none).
    [{number, employeeCode, from, to ('' = until removed), site}]. */
export function exceptionLines(rows){
 return (rows||[]).map(row=>({number:text(row.number)||employeeNumber(row.employee_id),employeeCode:text(row.employee_id),from:text(row.from_date),to:text(row.to_date),site:text(row.site)}))
  .filter(line=>line.number&&validDay(line.from)&&(!line.to||validDay(line.to)));
}

export function createMisLeaveOd(pool,{syncKey=process.env.MIS_SYNC_KEY,now=()=>Date.now()}={}){
 let kept=null;
 // Employee Master's joining dates, read at most once in REGISTER_JOININGS_MS: every line's workbook columns are searched.
 const registerLines=async()=>{
  if(kept&&now()-kept.at<REGISTER_JOININGS_MS)return kept.value;
  const value=registerJoinings((await pool.query(REGISTER_JOININGS_SQL,[JOINING_DATE_KEYS])).rows);
  kept={at:now(),value};return value;
 };
 return {
  async misLeaveOd(key,query){
   if(typeof syncKey!=='string'||syncKey.length<32)fail('The Pulse-II sync is not configured in HR',503);
   if(!keyMatches(syncKey,key))fail('Invalid Pulse-II sync key',401);
   const {from,to}=readPunchRange(query);
   const [leaves,ods,gates,holidays,{policy},compOffs,joined,balances]=await Promise.all([pool.query(LEAVES_SQL,[from,to]),pool.query(OD_SQL,[from,to]),pool.query(GATE_SQL,[from,to]),pool.query(TARGETED_PH_SQL,[from,to]),readPolicy(pool),compOffRows(pool,from,to),pool.query(JOININGS_SQL),pool.query(PL_BALANCE_SQL,[from,[...PL_BALANCE_TYPES]])]);
   const register=await registerLines();
   // A database started before the exception list existed sends none.
   const exceptions=await pool.query(MIS_DAT_EXCEPTIONS_SQL,[from,to]).then(result=>result.rows||[],error=>{if(error?.code==='42P01')return [];throw error;});
   const feed=leaveOdFeed([...leaves.rows,...compOffs],ods.rows,gates.rows,holidays.rows,joined.rows,register,from),pl=plBalanceLines(balances.rows);
   return {generatedAt:new Date().toISOString(),from,to,...feed,plBalances:pl.list,biometricExceptions:exceptionLines(exceptions),leftOut:{...feed.leftOut,plBalances:pl.leftOut},
    gatePassRule:{freeMinutes:policy.gatePassFreeMinutes,hoursPerDay:GATE_PASS_HOURS_PER_DAY}};
  },
 };
}
