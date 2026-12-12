import SalaryProcessing from './mis/src/salary-processing.jsx';
import PulseReportSection from './PulseReportSection';
import './pulse-salary.css';

/* Payroll Management › Salary Processing (owner, 12 Dec 2026: "i want that fully fledged in HR only ... without
   changing any data and the database"). HR Pulse's own page, not Pulse-II's page in a frame. The screen is the very one
   Pulse-II has, copied by scripts/sync-pulse-salary.mjs (./mis); its requests go through HR Pulse's server to
   Pulse-II's salary routes, as the person's own Pulse-II sign-in. Nothing is kept in HR Pulse's database. */
export default function SalaryProcessingPage({grant}:{grant:string}){
 return <div className="pps" data-smart-print="off"><SalaryProcessing session={{token:grant}} ReportSection={PulseReportSection}/></div>;
}
