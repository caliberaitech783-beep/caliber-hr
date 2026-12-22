import SalaryProcessing from './mis/src/salary-processing.jsx';
import PulseReportSection from './PulseReportSection';
import {LoadWatch} from '../LoadTimer';
import './pulse-salary.css';

/* Payroll Management › Salary Processing (owner, 12 Dec 2026: "i want that fully fledged in HR only ... without
   changing any data and the database"). HR Pulse's own page, not Pulse-II's page in a frame. The screen is the very one
   Pulse-II has, copied by scripts/sync-pulse-salary.mjs (./mis); its requests go through HR Pulse's server to
   Pulse-II's salary routes, as the person's own Pulse-II sign-in. Nothing is kept in HR Pulse's database.
   The loading timer (owner, 22 Dec 2026) is put on from outside (LoadWatch): every waiting line of the screen
   ("Working out the HPC salary of …", "Reading the sheet of …") gets it, because the copy itself is never edited
   here. 110 seconds is the longest the server waits for Pulse-II (WAIT_MS in server/pulse-salary.mjs). */
export default function SalaryProcessingPage({grant}:{grant:string}){
 return <LoadWatch className="pps" data-smart-print="off" selector='.cr-progress[role="status"]' limit={110}><SalaryProcessing session={{token:grant}} ReportSection={PulseReportSection}/></LoadWatch>;
}
