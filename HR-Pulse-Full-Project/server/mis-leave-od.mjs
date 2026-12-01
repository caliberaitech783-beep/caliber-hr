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
import {keyMatches} from './attendance.mjs';
import {readPunchRange} from './mis-biometric-punches.mjs';
import {isCompOff} from './attendance-register.mjs';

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
  concat_ws(' ',nullif(t.code,''),nullif(t.name,'')) AS leave_type,coalesce(t.data->>'isPaid','') AS is_paid,coalesce(s.name,'') AS site
 FROM hr_records r
 ${PERSON_SQL}
 LEFT JOIN hr_records p ON p.id::text=r.data->>'policyId' AND p.kind='leavePolicies'
 LEFT JOIN hr_records t ON t.id::text=coalesce(nullif(r.data->>'leaveTypeId',''),p.data->>'leaveTypeId') AND t.kind='leaveTypes'
 LEFT JOIN hr_records s ON s.id::text=${SITE_SQL} AND s.kind='sites'
 WHERE r.kind='leaveRequests' AND r.status='APPROVED' AND r.data->>'fromDate'<=$2 AND coalesce(nullif(r.data->>'toDate',''),r.data->>'fromDate')>=$1
 ORDER BY 4,2`;
const OD_SQL=`SELECT r.id::text AS id,${CODE_SQL} AS employee_code,hr_employee_number(${CODE_SQL}) AS number,
  r.data->>'outDutyDate' AS from_date,coalesce(nullif(r.data->>'toDate',''),r.data->>'outDutyDate') AS to_date,coalesce(s.name,'') AS site
 FROM hr_records r
 ${PERSON_SQL}
 LEFT JOIN hr_records s ON s.id::text=${SITE_SQL} AND s.kind='sites'
 WHERE r.kind='outDutyRequests' AND r.status='APPROVED' AND r.data->>'outDutyDate'<=$2 AND coalesce(nullif(r.data->>'toDate',''),r.data->>'outDutyDate')>=$1
 ORDER BY 4,2`;

const paidOf=value=>{const key=text(value).toLowerCase();return key==='yes'?'Yes':key==='no'?'No':'';};

/** The feed from the rows of the two queries: lines with a number and valid dates; the others counted in leftOut. */
export function leaveOdFeed(leaveRows=[],odRows=[]){
 const leftOut={leaves:0,ods:0},leaves=[],ods=[];
 const usable=row=>Boolean(text(row.number))&&validDay(row.from_date)&&validDay(row.to_date)&&text(row.to_date)>=text(row.from_date);
 for(const row of leaveRows){
  if(!usable(row)){leftOut.leaves++;continue;}
  const type=text(row.leave_type).slice(0,80);
  leaves.push({id:text(row.id),employeeCode:text(row.employee_code),number:text(row.number),from:text(row.from_date),to:text(row.to_date),
   halfDay:text(row.half_day).toLowerCase()==='yes',type,paid:paidOf(row.is_paid),compOff:isCompOff(type),site:text(row.site)});
 }
 for(const row of odRows){
  if(!usable(row)){leftOut.ods++;continue;}
  ods.push({id:text(row.id),employeeCode:text(row.employee_code),number:text(row.number),from:text(row.from_date),to:text(row.to_date),site:text(row.site)});
 }
 return {leaves,ods,leftOut};
}

export function createMisLeaveOd(pool,{syncKey=process.env.MIS_SYNC_KEY}={}){
 return {
  async misLeaveOd(key,query){
   if(typeof syncKey!=='string'||syncKey.length<32)fail('The Pulse-II sync is not configured in HR',503);
   if(!keyMatches(syncKey,key))fail('Invalid Pulse-II sync key',401);
   const {from,to}=readPunchRange(query);
   const [leaves,ods]=await Promise.all([pool.query(LEAVES_SQL,[from,to]),pool.query(OD_SQL,[from,to])]);
   return {generatedAt:new Date().toISOString(),from,to,...leaveOdFeed(leaves.rows,ods.rows)};
  },
 };
}
