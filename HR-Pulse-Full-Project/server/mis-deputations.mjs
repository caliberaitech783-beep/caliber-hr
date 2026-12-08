/**
 * Working at another site, for Pulse-II (owner, 8 Dec 2026, step C): "if any user id from dudhichua east ob ... goes to
 * work in jayant ob ... i need that punches or trip card shifting to his location".
 *
 * GET /api/integrations/mis/deputations, Pulse-II's key (MIS_SYNC_KEY, header X-MIS-Sync-Key), read only: every entry
 * of Attendance Management › Biometric Attendance › Working at another site that is in force from 92 days back to 92
 * days ahead (dat-deputation.mjs readDeputations: an entry whose Employee Master line is gone or no longer at the home
 * site is not sent). Pulse-II then credits the person's trip card duties at the work site on those dates to the home
 * site's Final Attendance Roster, leaves them out of the work site's, and takes his card at the work site on those dates
 * without a permanent site move. Sites are named as the Employee Master copy names them for Pulse-II (SITE_NAMES).
 * With no entry the list is empty and Pulse-II does what it did before.
 */
import {keyMatches} from './attendance.mjs';
import {readDeputations, DEPUTATION_BACK_DAYS, DEPUTATION_AHEAD_DAYS} from './dat-deputation.mjs';
import {employeeNumber} from './employee-number.mjs';
import {SITE_NAMES} from './mis-site-move.mjs';

const text = value => String(value ?? '').trim();
const fail = (message, status) => { throw Object.assign(new Error(message), {status}); };
const shift = (day, n) => new Date(Date.parse(day + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const todayIndia = () => new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);

export const misDeputationLines = list => list.map(d => ({id: d.id, number: employeeNumber(d.code), employeeCode: d.code, name: d.name,
  homeSite: SITE_NAMES[text(d.homeCode)] || d.homeSite, workSite: SITE_NAMES[text(d.workCode)] || d.workSite, from: d.from, to: d.to}))
  .filter(d => d.number && d.homeSite && d.workSite);

export function createMisDeputations(pool, {syncKey = process.env.MIS_SYNC_KEY, today = todayIndia} = {}) {
  return {
    async misDeputations(key) {
      if (typeof syncKey !== 'string' || syncKey.length < 32) fail('The Pulse-II sync is not configured in HR', 503);
      if (!keyMatches(syncKey, key)) fail('Invalid Pulse-II sync key', 401);
      const day = today(), from = shift(day, -DEPUTATION_BACK_DAYS), to = shift(day, DEPUTATION_AHEAD_DAYS);
      return {generatedAt: new Date().toISOString(), from, to, deputations: misDeputationLines(await readDeputations(pool, from, to))};
    },
  };
}
