import type {Profile} from './api';

/* Owner, 21 Nov 2026: a PM (Project Manager) login sees only approval menus in HRMS, never employee creation,
   Leave / OD / Gatepass forms, transfers to raise, masters or reports, whatever menus Pulse assigned. */
export const PM_APPROVALS_PAGE='Approval Management';
/* Requisition Approvals (15 Dec 2026): the recruitment openings waiting for the PM as PM / HOD (server/recruitment.mjs). */
/* Probation Approvals (23 Dec 2026): the probation evaluations waiting for the PM as HOD (server/probation.mjs). */
/* Separation Approvals (30 Dec 2026): the employee separations waiting for the PM (server/separation.mjs). */
export const pmApprovalMenus=['Trial Approvals','Employee Verify','Transfer Approvals','Requisition Approvals','Probation Approvals','Separation Approvals','All Approvals'] as const;
export type PmApprovalMenu=typeof pmApprovalMenus[number];

type Assignment={role?:unknown};
export function isProjectManager(profile:Profile){
 /* A login type set in User Access wins over Pulse's role (owner, 24 Dec 2026; server/login-types.mjs). */
 const type=(profile as {loginType?:string}).loginType;
 if(type)return type==='pm';
 const role=String(profile.assignedRole||'').toLowerCase().replace(/[^a-z]+/g,' ').trim();
 if(/\bproject manager\b|\bpm\b/.test(role))return true;
 const assignments=(profile.permissions as {hrTrialAssignments?:unknown}).hrTrialAssignments;
 return Array.isArray(assignments)&&assignments.length>0&&(assignments as Assignment[]).every(a=>String(a?.role||'').trim().toUpperCase()==='PM');
}
