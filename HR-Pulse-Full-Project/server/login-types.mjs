/* Login types (owner, 24 Dec 2026, shown docs/User-Access-Login-Types-Preview.html with eight points: "Yes, build it").
   Pulse's role decided whether a login is an employee (own leave forms), a PM (approvals only) or HR; User Access wrote
   one label on all that are not HR ("PM / employee: as it is") and could not open them. Now a manager gives any login
   a type in User Access, and inside HR Pulse that type wins over Pulse's role. Until one is set a login stays exactly
   as Pulse gives it.
   The type is applied to the profile right after sign-in (user-access.mjs apply), by rewriting the fields every rule
   already reads, so no page needs a rule of its own:
     employee → Pulse's leaveOnly mark and the Leave menu alone (selfOnly: its own line and its own requests only);
     pm       → approvals only (isProjectManager reads loginType first);
     trainer  → the Employee Master and Approval Management menus, with access fixed to the Trial Form, approvals and
                tasks (DRIVER_TRAINER_ACCESS) and the employee records refused by the gate;
     hr       → every menu on the server, narrowed by its role template as any governed HR login.
   Who approves a vehicle trial at a site stays in Approval Master: the type decides menus only. */
import {menus} from './modules.mjs';
import {isHrStaff} from './hr-staff-access.mjs';
import {isProjectManager} from './pm-access.mjs';

export const LOGIN_KINDS = Object.freeze(['employee', 'pm', 'trainer', 'hr']);
export const KIND_NAMES = Object.freeze({employee: 'Employee', pm: 'PM', trainer: 'Driver Trainer', hr: 'HR'});
const LEAVE_MENU = 'Leave / OD / Gatepass';
export const trainerOnly = profile => { const list = profile?.permissions?.hrTrialAssignments;
  return Array.isArray(list) && list.length > 0 && list.every(a => String(a?.role || '').trim().toLowerCase() === 'driver trainer'); };

/** What Pulse makes of this login, before any type set here. */
export function pulseKindOf(profile) {
  if (isProjectManager(profile)) return 'pm';
  if (isHrStaff(profile)) return 'hr';
  return trainerOnly(profile) ? 'trainer' : 'employee';
}
/** The profile as a login of this type. Pulse's own role stays readable as pulseRole. */
export function asKind(profile, kind) {
  if (!LOGIN_KINDS.includes(kind)) return profile;
  const p = profile.permissions || {};
  const permissions = kind === 'employee' ? {...p, leaveOnly: true, hrDesktopAccess: [LEAVE_MENU]}
    : kind === 'pm' ? {...p, leaveOnly: false, hrDesktopAccess: ['Approval Management']}
    // The trial form's own routes ask for the Employee Master menu; the gate keeps employee records shut (user-access.mjs).
    : kind === 'trainer' ? {...p, leaveOnly: false, hrDesktopAccess: ['Employee Master', 'Approval Management']}
    : {...p, leaveOnly: false, hrDesktopAccess: [...menus]};
  return {...profile, loginType: kind, permissions};
}
