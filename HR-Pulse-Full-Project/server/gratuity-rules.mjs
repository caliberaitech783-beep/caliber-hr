// Gratuity: the rules (pure), shared by the server (gratuity.mjs) and the screen (src/Gratuity.tsx).
// Owner, 23 Dec 2026: "have we created any form for GRATUITY", "Prepare the preview"; shown
// docs/Gratuity-Form-Preview.html (sample people) with ten points and a suggested answer each, he said "Yes, build it".
//
// - Eligible after 5 years of continuous service; no minimum on death or disablement.
// - 4 years and 240 days or more in the 5th year: "To check", paid only on the Director's word (courts have differed).
// - Gratuity = last drawn Basic × 15 ÷ 26 × completed years; a part of a year above 6 months is one more year;
//   never above ₹20,00,000.
// - Termination for misconduct or Absconded: ₹0 (forfeited) until a Director releases a part or all with a reason.
export const GRATUITY_CEILING = 2_000_000, MIN_YEARS = 5, CHECK_DAYS = 240, BASIC_MAX = 1_000_000, BREAK_MAX = 3650, NOMINEES_MAX = 6;
export const REASONS = Object.freeze(['Resignation', 'Retirement / superannuation', 'Death', 'Disablement (accident or disease)', 'Termination',
  'Termination for misconduct', 'Absconded']);
export const NO_MINIMUM = Object.freeze(['Death', 'Disablement (accident or disease)']);
export const FORFEIT = Object.freeze(['Termination for misconduct', 'Absconded']);
export const PAYEES = Object.freeze(['The employee', 'The nominee (Form F)', 'Legal heir (no nomination)']);
export const RELATIONS = Object.freeze(['Wife', 'Husband', 'Son', 'Daughter', 'Mother', 'Father', 'Brother', 'Sister', 'Other']);
export const STATUS_TEXT = Object.freeze({DRAFT: 'Draft', OFFICE_HR: 'Waiting for Office HR', RHR: 'Waiting for RHR', DIRECTOR: 'Waiting for Director',
  APPROVED: 'Approved, to be paid', PAID: 'Paid', FORFEITED: 'Forfeited', REJECTED: 'Rejected', CANCELLED: 'Cancelled'});

export const isDay = value => /^\d{4}-\d{2}-\d{2}$/.test(String(value ?? '')) && !Number.isNaN(Date.parse(value + 'T00:00:00Z'))
  && new Date(value + 'T00:00:00Z').toISOString().slice(0, 10) === value;
const round = n => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const utc = day => new Date(day + 'T00:00:00Z');

/**
 * Service from the date of joining to the last working day (both counted), less the days HR leaves out.
 * {years, months, days, extraDays (days into the running year), completedYears (a part above 6 months is one more)}.
 */
export function serviceOf(joiningDate, lastDay, breakDays = 0) {
  const none = {years: 0, months: 0, days: 0, extraDays: 0, completedYears: 0};
  if (!isDay(joiningDate) || !isDay(lastDay)) return none;
  const from = utc(joiningDate), to = utc(lastDay);
  to.setUTCDate(to.getUTCDate() + 1 - Math.max(0, Math.trunc(Number(breakDays) || 0)));
  if (!(to > from)) return none;
  let years = to.getUTCFullYear() - from.getUTCFullYear(), months = to.getUTCMonth() - from.getUTCMonth(), days = to.getUTCDate() - from.getUTCDate();
  if (days < 0) { months--; days += new Date(Date.UTC(to.getUTCFullYear(), to.getUTCMonth(), 0)).getUTCDate(); }
  if (months < 0) { years--; months += 12; }
  const anniversary = new Date(from); anniversary.setUTCFullYear(from.getUTCFullYear() + years);
  const extraDays = Math.round((to - anniversary) / 864e5);
  return {years, months, days, extraDays, completedYears: years + (months > 6 || (months === 6 && days > 0) ? 1 : 0)};
}
export const serviceText = s => `${s.years} y ${s.months} m ${s.days} d`;
/** The day the person completes 5 years. */
export const eligibleFrom = joiningDate => isDay(joiningDate) ? `${Number(joiningDate.slice(0, 4)) + MIN_YEARS}${joiningDate.slice(4)}` : '';

/**
 * The gratuity of one person. position: ELIGIBLE, CHECK (4 years and 240 days or more) or NOT_YET.
 * worked = Basic × 15 ÷ 26 × completed years, at most the ceiling; amount = what is payable now (0 while NOT_YET or
 * forfeited).
 */
export function gratuityOf({joiningDate, lastDay, reason = 'Resignation', basic = 0, breakDays = 0}) {
  const service = serviceOf(joiningDate, lastDay, breakDays);
  const noMinimum = NO_MINIMUM.includes(reason), forfeit = FORFEIT.includes(reason);
  const position = noMinimum || service.years >= MIN_YEARS ? 'ELIGIBLE' : service.years === MIN_YEARS - 1 && service.extraDays >= CHECK_DAYS ? 'CHECK' : 'NOT_YET';
  const uncapped = round(Math.round((Number(basic) || 0) * 15 / 26 * service.completedYears));
  const worked = Math.min(uncapped, GRATUITY_CEILING);
  return {service, text: serviceText(service), years: service.completedYears, position, noMinimum, forfeit, uncapped, worked,
    capped: uncapped > GRATUITY_CEILING, amount: position === 'NOT_YET' || forfeit ? 0 : worked, eligibleFrom: eligibleFrom(joiningDate)};
}

/** The checked nominees of Form F, or an error message naming the first thing to correct. */
export function checkNominees(list) {
  const rows = Array.isArray(list) ? list : [];
  if (!rows.length) return {error: 'Enter at least one nominee.'};
  if (rows.length > NOMINEES_MAX) return {error: `At most ${NOMINEES_MAX} nominees.`};
  const out = [];
  for (const [i, row] of rows.entries()) {
    const name = String(row?.name ?? '').trim(), relation = String(row?.relation ?? '').trim(), dob = String(row?.dob ?? '').trim();
    const address = String(row?.address ?? '').trim(), share = Number(row?.share);
    const at = `Nominee ${i + 1}`;
    if (name.length < 2 || name.length > 100 || name.includes('\0')) return {error: `${at}: enter the name (2 to 100 letters).`};
    if (!RELATIONS.includes(relation)) return {error: `${at}: choose the relationship.`};
    if (dob && !isDay(dob)) return {error: `${at}: the date of birth is not a date.`};
    if (address.length > 200 || address.includes('\0')) return {error: `${at}: address of at most 200 letters.`};
    if (!Number.isFinite(share) || share <= 0 || share > 100 || Math.abs(share * 100 - Math.round(share * 100)) > 1e-6) return {error: `${at}: enter the share (more than 0, at most 100).`};
    out.push({name, relation, dob, address, share: round(share)});
  }
  const total = round(out.reduce((sum, n) => sum + n.share, 0));
  if (total !== 100) return {error: `The shares add up to ${total}%. They must add up to 100%.`};
  return {nominees: out};
}

/** 2026-12-23 → 26-27, and the claim number shown. */
export const financialYear = date => {
  const [y, m] = String(date).slice(0, 7).split('-').map(Number), start = m >= 4 ? y : y - 1;
  return `${String(start).slice(2)}-${String(start + 1).slice(2)}`;
};
export const claimNo = (number, addedAt) => `GRT/${financialYear(addedAt)}/${String(number).padStart(4, '0')}`;
