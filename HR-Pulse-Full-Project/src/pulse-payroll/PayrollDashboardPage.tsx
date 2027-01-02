import {useCallback,useState,type MouseEvent} from 'react';
import PayrollDashboard from './mis/src/payroll-dashboard.jsx';
import PulseReportSection from '../pulse-salary/PulseReportSection';
import {PULSE_II_ORIGIN} from '../PulseIIPayrollPages';
import {pulseFetch} from './bridge';
import '../pulse-salary/pulse-salary.css';
import './pulse-payroll.css';

/* Payroll Management › Payroll Dashboard (owner, 2 Jan 2027: "bring this payroll dashboard into HR Pulse as you have done
   for final attendence roster, salary processing"). HR Pulse's own page, not Pulse-II's page in a frame: Sr 1 Salary
   status, Sr 2 Salary Tracker, Sr 3 Exceptions, Sr 4 Trip card OT vs Final Roster. The screen is the very one Pulse-II
   has, copied by scripts/sync-pulse-payroll-dashboard.mjs (./mis); its reads go through HR Pulse's server to Pulse-II,
   as the person's own Pulse-II sign-in. It reads only. */

/* The tracker's "Open" goes to HR Pulse's own page where HR Pulse has it, and to Pulse-II for the rest. */
const HR_PAGES:Record<string,string>={'final-attendance-roster':'Final Attendance Roster','salary-processing':'Salary Processing'};

export default function PayrollDashboardPage({grant,canOpen,onOpenPage}:{grant:string;canOpen:(page:string)=>boolean;onOpenPage:(page:string)=>void}){
 const [signIn,setSignIn]=useState(false);
 // Pulse-II answers only for a login that is signed in there: say so once, with the way to do it.
 const read=useCallback(async(url:string,options?:RequestInit)=>{
  const response=await pulseFetch(url,options);
  if(response.ok)setSignIn(false);
  else if(response.status===403){const answer=await response.clone().json().catch(()=>null);if(/Open Pulse-II once/.test(answer?.error||''))setSignIn(true);}
  return response;
 },[]);
 function openStep(event:MouseEvent){
  const link=(event.target as Element).closest?.('a[data-pulse-page]'),page=HR_PAGES[link?.getAttribute('data-pulse-page')||''];
  if(!page||event.ctrlKey||event.metaKey||event.shiftKey||!canOpen(page))return;
  event.preventDefault();onOpenPage(page);
 }
 return <div className="pps ppd" data-smart-print="off" onClick={openStep}>
  {signIn&&<p className="pps-warn" role="note">Your login is not signed in to Pulse-II, where these figures are kept. <a href={PULSE_II_ORIGIN} target="_blank" rel="noopener noreferrer">Open Pulse-II</a>, sign in, then come back and press Refresh.</p>}
  <PayrollDashboard session={{token:grant}} fetcher={read} ReportSection={PulseReportSection}/>
 </div>;
}
