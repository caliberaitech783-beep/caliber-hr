import {ExternalLink} from 'lucide-react';
import {inPulseII} from './hr-paths';

/* Owner, 30 Nov 2026: "i need final attendence roaster and salary processing should move from MIS to HR".
   Both pages are HR's now: they are under Payroll Management here and no longer in Pulse-II's sidebar. They still run
   in Pulse-II (pulse-ll.cmll.in), because the roster is built from Pulse-II's trip cards and the Directors' day locks,
   and the salary sheet, its approvals, OTPs and bank files are kept there. Pulse-II opens a page by its address
   (?page=…) and keeps it through its Pulse sign-in; each page still checks who may open it.
   Owner, 1 Dec 2026: "it should be on the same page for process as it was earlier in MIS": the page is shown inside
   HR Pulse's workspace (a frame), not in a new tab. pulse.cmll.in and pulse-ll.cmll.in are one site (cmll.in), so
   Pulse-II's sign-in reaches the frame. "Open in a new tab" stays for a browser that will not show it. */
export const PULSE_II_ORIGIN = 'https://pulse-ll.cmll.in';
export const pulseIIPayrollPages = {
  /* Owner, 2 Dec 2026: "a dashboard serial number wise ... in serial number one ... the live status of what is the
     salary status". One Payroll Dashboard holds every payroll report by Sr No; it reads only. */
  'Payroll Dashboard': {
    slug: 'payroll-dashboard',
    about: 'Where the month\'s salary stands, Sr No wise. Sr 1: one line per site with the days locked and waiting, the roster, the salary sheets and the salary master\'s counts, read live.',
  },
  'Final Attendance Roster': {
    slug: 'final-attendance-roster',
    about: 'Roster 1 (drivers and operators, from trip cards of Director-locked days) and Roster 2 (other staff, from biometric punches), marked final by HR and locked for salary. Unlock only by a Director with an OTP.',
  },
  'Salary Processing': {
    slug: 'salary-processing',
    about: 'Salary master, the salary sheet from the locked roster, RHR review and Director approval with holds, the hold salary ledger and the Finance bank files.',
  },
  'Other Income & Deductions': {
    slug: 'salary-adjustments',
    about: 'Enter optional other income and deductions before calculating salary for the location and payroll month.',
  },
} as const;
export type PulseIIPayrollPage = keyof typeof pulseIIPayrollPages;
export const isPulseIIPayrollPage = (name: string): name is PulseIIPayrollPage => Object.hasOwn(pulseIIPayrollPages, name);

/* Inside Pulse-II (HR Pulse at /hr/) the page is in the same app and opens in the same window; from pulse.cmll.in it
   is shown in a frame on the page. */
export function pulseIIPageUrl(name: PulseIIPayrollPage, embedded = inPulseII) {
  const path = '/?page=' + pulseIIPayrollPages[name].slug;
  return embedded ? path : PULSE_II_ORIGIN + path;
}

/* Only inside Pulse-II does the menu click leave HR Pulse (to Pulse-II's own page, same window). */
export function openPulseIIPage(name: PulseIIPayrollPage, embedded = inPulseII) {
  if (!embedded) return;
  try { window.open(pulseIIPageUrl(name, embedded), '_top'); } catch { /* the card's link opens it */ }
}

export default function PulseIIPayrollPage({name}: {name: PulseIIPayrollPage}) {
  const url = pulseIIPageUrl(name);
  if (inPulseII) return <section className="data-card">
    <h2>{name}</h2>
    <p className="help-text">{pulseIIPayrollPages[name].about}</p>
    <a className="primary" href={url} target="_top"><ExternalLink/> Open {name}</a>
  </section>;
  return <section className="data-card pulse-ii-frame-card">
    <div className="pulse-ii-frame-head">
      <h2>{name}</h2>
      <a className="secondary" href={url} target="_blank" rel="noopener noreferrer"><ExternalLink/> Open in a new tab</a>
    </div>
    <iframe key={name} className="pulse-ii-frame" title={name} src={url} allow="clipboard-write; fullscreen"/>
  </section>;
}
