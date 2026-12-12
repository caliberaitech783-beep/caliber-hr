// Shared dummy IDs, one per site, used on cards of temporary drivers and operators
// (owner, 15 November 2026). Many different people work under one of these IDs, in
// several shifts of one day, so no per-person check applies to them: no driver HMR
// limit across vehicles, no "same driver" duplicate card, no relief-operator refusal,
// and no OT / multiple-duty flags. Checks on the machine itself (asset HMR, KMR) stay.
export const DUMMY_EMPLOYEE_IDS=Object.freeze([
 {id:'CMLL12893',name:'DCH OB',site:'DCH WEST OC'},
 {id:'CMLL8856',name:'ABC',site:'JAYANT OC'},
 {id:'CMLL12238',name:'ABC',site:'SASTI OC'},
 {id:'CMLL17805',name:'ABC',site:'DHOPTALA OC'},
 {id:'CMLL12227',name:'ABC',site:'MAJRI OC'},
]);

// Shared IDs taken out of use (owner, 5 Dec 2026). CMLL15602 "TEASTING" was Gauri Pauni's shared ID; real
// November trip cards were saved under it and no salary sheet pays it, so the real drivers lost those shifts.
// A retired ID is not a person and is no longer a shared ID: it is never fetched, offered or saved on a card
// (shared/log-book-access.mjs, employeeOnHrList), and its saved cards stand in the Caliber re-check list until
// the site names the real driver or operator (server/routes/caliber-recheck.mjs).
export const RETIRED_EMPLOYEE_IDS=Object.freeze([
 {id:'CMLL15602',name:'TEASTING',site:'GAURI POUNI OC',retiredOn:'2026-12-05'},
 // Owner, 6 Dec 2026 ("Retire CMLL18152"): DCH East's shared ID stood on about 100 November cards with no driver named.
 {id:'CMLL18152',name:'DCH EAST',site:'DCH EAST OC',retiredOn:'2026-12-06'},
]);

import {newRulesApplyOn} from './duty-date-rules.mjs';

const RETIRED=new Map(RETIRED_EMPLOYEE_IDS.map(row=>[row.id.replace(/\D/g,''),row]));
// The retired shared ID an employee record carries (by its Employee ID, CMPL or CMLL with the number), or null.
// The custom Caliber ID (caliberCode) is not read: it may reuse the number for a real person.
export function retiredEmployeeId(record={}){
 for(const value of [record?.caliberId,record?.employeeId]){
  const match=String(value??'').toUpperCase().replace(/[\s/-]/g,'').match(/^(?:CMLL|CMPL)?(\d+)$/);
  const row=match&&RETIRED.get(String(Number(match[1])));
  if(row)return row;
 }
 return null;
}
export const retiredEmployeeMessage=row=>`${row.id} (${row.name}) was the shared ID at ${row.site}. It is not used from ${row.retiredOn.split('-').reverse().join('.')}. Put the real driver or operator on the card.`;

const DUMMY=new Set(DUMMY_EMPLOYEE_IDS.map(row=>row.id));

// The configured dummy ID ("CMLL8856") a written value names, or '' when it names none.
// An Employee ID (CMPL…) and its Caliber ID (CMLL…) share the number, so either spelling, with or without spaces or
// dashes ("CMLL 12238", "CMLL-12227"), names the dummy ID. Owner, 1 Dec 2026 (R4): a card may carry only the bare number
// ("8856"), and CMPL, CMLL and the bare number are one person everywhere else (shared/employee-identity.mjs, personKey),
// so the bare number of a dummy ID is the dummy ID too. Before this, "8856" was taken for one real person and the Trip
// Timing report joined different temporary drivers into one driver.
// Owner, 1 Dec 2026 (cutoff): the bare number counts as the dummy ID only for a duty dated 1 December 2026, Shift A
// onward (options.date, a card's book date or a duty date). An earlier duty, or a value with no date, keeps the earlier
// reading: only CMLL / CMPL with the number is the dummy ID, so November figures stay as they were.
// options may also be an array index when this is passed straight to Array.some; it is then ignored.
export function dummyEmployeeId(value,options){
 const compact=String(value??'').toUpperCase().replace(/[\s/-]/g,'');
 const prefixed=compact.match(/^(?:CMLL|CMPL)(\d+)$/);
 if(prefixed)return DUMMY.has('CMLL'+prefixed[1])?'CMLL'+prefixed[1]:'';
 const bare=compact.match(/^(\d+)$/),date=options&&typeof options==='object'?options.date:undefined;
 return bare&&newRulesApplyOn(date)&&DUMMY.has('CMLL'+bare[1])?'CMLL'+bare[1]:'';
}
export function isDummyEmployeeId(value,options){
 return Boolean(dummyEmployeeId(value,options));
}

// DCH OB is an MIS-only shared driver identity; it has no HR employee row (CMLL12893 or CMPL12893, as before).
export function isMisOnlyDriver(record={}){
 return [record.caliberId,record.employeeId,record.caliberCode].some(value=>dummyEmployeeId(value)==='CMLL12893');
}

// The card's main driver / operator is one of the dummy IDs.
export function cardHasDummyEmployee(data={}){
 return [data.caliberId,data.caliberCode,data.employeeCode].some(value=>isDummyEmployeeId(value,{date:data.bookDate}));
}
