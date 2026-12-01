// VTC training is kept as an OD request of duty type "VTC training" (owner, 1 Dec 2026: leave, OD, gate pass and VTC
// must reach the roster and salary after final approval). It takes the OD approval route (Approval Master › OD) and
// becomes final the same way (status APPROVED). An OD request saved before this had no duty type: it is "On duty".
// Pulse-II's rule (owner, 28 Nov 2026, caliber-mis shared/final-roster.mjs): "vtc not to be counted" — a VTC day shows
// as VTC and is not paid. So a VTC day is never an OD day anywhere: not in the roster, the Final Report or the feed.
export const OD_DUTY = 'On duty', VTC_DUTY = 'VTC training';
export const OD_DUTY_TYPES = [OD_DUTY, VTC_DUTY];

export const isVtc = data => String(data?.dutyType ?? '').trim() === VTC_DUTY;
/** SQL: the OD request row `alias` is VTC training. */
export const vtcSql = (alias = '') => `coalesce(${alias ? alias + '.' : ''}data->>'dutyType','')='${VTC_DUTY}'`;

export function validateDutyType(data) {
  const type = String(data.dutyType ?? '').trim();
  if (type && !OD_DUTY_TYPES.includes(type)) throw Object.assign(new Error('Duty type must be On duty or VTC training'), {status: 400});
  if (type === VTC_DUTY && !String(data.vtcCentre ?? '').trim()) throw Object.assign(new Error('Write the VTC centre / course for VTC training'), {status: 400});
}
