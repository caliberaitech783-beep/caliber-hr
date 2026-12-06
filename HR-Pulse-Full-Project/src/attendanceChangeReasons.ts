/* The owner's reasons for a change of attendance (4 Dec 2026), word for word, as Pulse-II's Final Attendance Roster holds
   them (caliber-mis shared/roster-correction.mjs CORRECTION_REASONS). absent: Present to Absent. present: Absent to Present.
   The chosen reason and the remark go to Pulse-II as one text, at most 500 letters there. */
export const CHANGE_REASONS: Record<'absent' | 'present', readonly string[]> = {
  absent: [
    'The employee was incorrectly marked Present but did not report for duty, as verified by the Shift In-charge.',
    'The employee left the workplace without permission before the end of the shift or before the scheduled OUT time. In such cases, the HOD must verify and approve the correction before proceeding.',
    'The employee reported for duty but left the workplace without permission and did not complete the scheduled working hours.',
    'The employee\'s attendance was recorded against the wrong shift or date.',
    'The employee had approved leave, but was incorrectly marked Present in the system.',
    'The employee did not report for duty, but was incorrectly marked Present due to a technical or manual error.'
  ],
  present: [
    'The employee was present on duty but missed the biometric punch. Attendance must be verified by the Shift In-charge.',
    'The employee was assigned official duties outside the site (training or office work), supported by an approved duty order.',
    'The employee\'s biometric punch was not recorded due to a technical issue with the biometric machine or server.',
    'The employee\'s shift or duty roster was changed, but the changes were not updated in the system.',
    'The employee punched in using the wrong biometric machine, resulting in the attendance record not being updated.',
    'The biometric punch record is unavailable, but the Shift In-charge has verified the employee\'s presence.'
  ]
};
export const CHANGE_REMARK_MAX = 280;
