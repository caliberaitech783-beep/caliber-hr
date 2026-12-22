/* Who may delete an employee, and what the closed old ways say (owner, 21 Dec 2026; employee-delete.mjs holds the rest).
   Apart from employee-delete.mjs so that employee-master-register.mjs, service.mjs and deletion.mjs can read it. */
import {grantedMenus} from './modules.mjs';

export const EMPLOYEE_DELETE_RHR = Object.freeze(['viratsingh', 'vinodpinjarkar']);
export const EMPLOYEE_DELETE_OWNERS = Object.freeze([
  {name: 'Manish Chadda', username: 'manishchadda'},
  {name: 'Mohit Chadda', username: 'mohitchadda'},
  {name: 'Rohit Karade', username: 'rohitkarade'},
]);
/** Told by the three old ways (Edit › Remove this line, Bank Details › Delete all, Completed Form › permanent delete). */
export const DELETE_ONLY_HERE = 'An employee is deleted only with Delete on the Employee Master list: by the RHR (Virat Singh, Vinod Pinjarkar), with the OTP of Manish Chadda, Mohit Chadda or Rohit Karade.';
/** May this login delete an employee? Only the two named RHR, with the Employee Master menu. */
export const mayDeleteEmployee = profile => EMPLOYEE_DELETE_RHR.includes(String(profile?.actor ?? '').trim().toLowerCase()) && grantedMenus(profile).has('Employee Master');
/** The closed old ways answer this. */
export const deleteOnlyHere = () => Object.assign(new Error(DELETE_ONLY_HERE), {status: 410});
