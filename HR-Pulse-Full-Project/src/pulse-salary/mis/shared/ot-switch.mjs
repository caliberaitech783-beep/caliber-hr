// OT of a second shift is paid, always: a HARD RULE (owner, 5 Dec 2026): "in a day there are three shifts. If a user does
// A and B shift together, it becomes red. If he does A and C shift, it becomes orange ... he has to be paid for both the
// shifts. For example, his daily salary is 1,000 rupees ... he'll be paid 1,000 rupees for the A shift and 1,000 for the
// B in the red category ... 1,000 for both A and C ... please make a hard rule."
//   - Final Attendance Roster: a driver's or operator's date with two separate working shifts is P plus 1 OT day; with
//     three, P plus 2 OT days (shared/final-roster.mjs otDaysOf). A + B, B + C (red) and A + C (orange) alike.
//   - Salary Processing: each OT day is paid as ex-gratia at the person's own per-day rate (shared/salary-calc.mjs), so
//     A + B pays 2 days, A + C pays 2 days, A + B + C pays 3 days.
//   - What stays as it was ruled before: a VLB shift with 0 trips, or an ELB / LMV shift with 0 hours, gives no OT (28 Nov
//     2026, "very mandate"); a 12-hour Day / Night card over a Shift A / B / C card is the same work, no OT (2 Dec 2026);
//     Shift C then the next day's Shift A are two dates, each a present day, so both are paid without any OT day.
// This replaces the switch of 2 Dec 2026 ("PROCESS THE FINAL MUSTER AND SALARY WITHOUT OT"), which had set it off.
// Do not make it a setting again: test/ot-pay-hard-rule.test.mjs checks that this is a constant true.
export const OT_PAID=true;

// OT days that HR enters by hand for other staff (a punch carries no shifts): still off, as set on 2 Dec 2026. The
// owner's 5 Dec 2026 rule is about the shifts of trip cards only. While off, saved entries are kept but not used, the
// entry form is hidden and the route refuses. setStaffOtPaid is for the tests.
export let STAFF_OT_PAID=false;
export const setStaffOtPaid=on=>{STAFF_OT_PAID=Boolean(on);};
