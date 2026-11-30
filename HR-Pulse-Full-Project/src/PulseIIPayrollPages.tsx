import {ExternalLink} from 'lucide-react';
import {inPulseII} from './hr-paths';

/* Owner, 30 Nov 2026: "i need final attendence roaster and salary processing should move from MIS to HR".
   Both pages are HR's now: they are under Payroll Management here and no longer in Pulse-II's sidebar. They still run
   in Pulse-II (pulse-ll.cmll.in), because the roster is built from Pulse-II's trip cards and the Directors' day locks,
   and the salary sheet, its approvals, OTPs and bank files are kept there. Pulse-II opens a page by its address
   (?page=…) and keeps it through its Pulse sign-in; each page still checks who may open it. */
export const PULSE_II_ORIGIN = 'https://pulse-ll.cmll.in';
export const pulseIIPayrollPages = {
  'Final Attendance Roster': {
    slug: 'final-attendance-roster',
    about: 'Roster 1 (drivers and operators, from trip cards of Director-locked days) and Roster 2 (other staff, from biometric punches), marked final by HR and locked for salary. Unlock only by a Director with an OTP.',
  },
  'Salary Processing': {
    slug: 'salary-processing',
    about: 'Salary master, the salary sheet from the locked roster, RHR review and Director approval with holds, the hold salary ledger and the Finance bank files.',
  },
} as const;
export type PulseIIPayrollPage = keyof typeof pulseIIPayrollPages;
export const isPulseIIPayrollPage = (name: string): name is PulseIIPayrollPage => Object.hasOwn(pulseIIPayrollPages, name);

/* Inside Pulse-II (HR Pulse at /hr/) the page is in the same app; from hrpulse.cmll.in it opens in a new tab. */
export function pulseIIPageUrl(name: PulseIIPayrollPage, embedded = inPulseII) {
  const path = '/?page=' + pulseIIPayrollPages[name].slug;
  return embedded ? path : PULSE_II_ORIGIN + path;
}
export const pulseIIPageTarget = (embedded = inPulseII) => (embedded ? '_top' : '_blank');

/* Opened straight from the menu click (a click may open a tab); the card below stays as the way in when the browser
   blocks it. */
export function openPulseIIPage(name: PulseIIPayrollPage, embedded = inPulseII) {
  try { window.open(pulseIIPageUrl(name, embedded), pulseIIPageTarget(embedded), 'noopener'); } catch { /* the card's button opens it */ }
}

export default function PulseIIPayrollPage({name}: {name: PulseIIPayrollPage}) {
  return <section className="data-card">
    <h2>{name}</h2>
    <p className="help-text">{pulseIIPayrollPages[name].about}</p>
    <p className="help-text">This page runs in Pulse-II with the same Pulse sign-in. It shows only the sites your login handles.</p>
    <a className="primary" href={pulseIIPageUrl(name)} target={pulseIIPageTarget()} rel="noopener noreferrer"><ExternalLink/> Open {name}</a>
  </section>;
}
