// Working at another site (owner, 8 Dec 2026, HR Pulse step C): "if any user id from dudhichua east ob ... goes to
// work in jayant ob ... i need that punches or trip card shifting to his location", then "dont change any thing
// else". HR Pulse keeps the entries (Attendance Management › Biometric Attendance › Working at another site, saved with
// a Director's OTP) and sends those in force at /api/integrations/mis/deputations (caliber-hr server/mis-deputations.mjs):
// {number, employeeCode, name, homeSite, workSite, from, to}.
//
// On the dates of an entry:
//  - a card at the work site may carry the person without the permanent site move (employeeAtLocation in
//    shared/log-book-access.mjs, so the Fetch OTP is not asked and the card saves);
//  - the Final Attendance Roster credits his duties on the work site's cards to his own site and leaves them out of
//    the work site's (server/routes/final-roster.mjs, dutySiteRule below).
// With no entry (or before HR Pulse has been read) the list is empty and nothing changes.
//
// Working here on this date only (owner, 9 Dec 2026: "working here on this date only, or transferred here permanently
// ... go ahead"): cards are entered by scanning, so the site of the card asks for it at the Fetch box and the Project
// Manager of the person's own site gives the OTP (server/routes/employee-site-move.mjs, mode 'day'). On the OTP one
// entry of one date is kept on the person (dayWorks, the same shape as an HR Pulse entry) and in the register
// mis_employee_day_works. deputedAt reads it from the person, so every server instance and the browser judge the card
// the same way at once; the roster reads the register beside HR Pulse's list. The person's site never changes, and the
// next day at the other site needs a new OTP.
import {employeeNumber,recordNumber} from './hr-employee-master.mjs';
import {canonicalSiteName} from './site-location.mjs';

const text=value=>String(value??'').trim();
const isDay=value=>/^\d{4}-\d{2}-\d{2}$/.test(String(value??''));

/** The entries as HR Pulse sent them, kept only when whole: a number, two different sites and a date range. */
export function cleanDeputations(list){
 return (Array.isArray(list)?list:[]).map(d=>({number:employeeNumber(d?.number)||employeeNumber(d?.employeeCode),employeeCode:text(d?.employeeCode),name:text(d?.name),
  homeSite:text(d?.homeSite),workSite:text(d?.workSite),homeKey:canonicalSiteName(d?.homeSite),workKey:canonicalSiteName(d?.workSite),from:text(d?.from),to:text(d?.to)}))
  .filter(d=>d.number&&d.homeKey&&d.workKey&&d.homeKey!==d.workKey&&isDay(d.from)&&isDay(d.to)&&d.from<=d.to);
}

// The list the server holds (server/services/hr-deputations.mjs refreshes it every minute). Empty in the browser.
let held=[];
export const setHrDeputations=list=>{held=cleanDeputations(list);return held;};
export const hrDeputations=()=>held;

// Who can give the one-date OTP (owner, 9 Dec 2026): "these one day OTPs should go to Mr. Nitesh Tiwari, MIS head, and
// the respective project manager. Both. Any of the one can give the OTP ... a person can be on leave or ... sleeping. It
// can be late night." One OTP goes to both; whichever of them answers gives it. The permanent transfer stays with the
// Project Manager alone. He is found among the logins by his login or by his name (server.mjs oneDayOtpHeadLogins).
// 9 Dec 2026, read from the live login list after the first release: his login is NITISH and the name on it is
// NITISH TIWARI (no login 'niteshtiwari' and no name 'Nitesh Tiwari' exists, so the first release reached the Project
// Manager alone). Both spellings of the name are taken.
export const ONE_DAY_OTP_HEAD=Object.freeze({name:'Nitish Tiwari',title:'MIS head',logins:Object.freeze(['nitish']),names:Object.freeze(['nitish tiwari','nitesh tiwari'])});
/** Is this login record (Users & employees) the MIS head's? By login, or by exactly his name (another Tiwari or another Nitesh is not him). */
export function isOneDayOtpHead(user){
 const login=text(user?.login).toLowerCase(),name=text(user?.name||user?.employee).toLowerCase().replace(/[^a-z]+/g,' ');
 if(!login)return false;
 return ONE_DAY_OTP_HEAD.logins.includes(login)||ONE_DAY_OTP_HEAD.names.includes(name.trim().replace(/^(mr|shri|sri) /,'').trim());
}

/** One date at another site, in the shape of an HR Pulse entry (from = to = the card's date). */
export const dayWorkEntry=({number,employeeCode='',name='',homeSite,workSite,date})=>({number:employeeNumber(number)||employeeNumber(employeeCode),employeeCode:text(employeeCode),name:text(name),homeSite:text(homeSite),workSite:text(workSite),from:text(date),to:text(date),oneDay:true});
/** The one-date entries kept on a person (dayWorks), whole ones only. */
export const dayWorksOf=employee=>Array.isArray(employee?.dayWorks)?cleanDeputations(employee.dayWorks.map(d=>({...d,number:d?.number||recordNumber(employee||{})}))):[];

/** The entry under which this person works at `location` on `date`, or null. */
export function deputedAt(employee,location,date,list=held){
 const own=[...(Array.isArray(employee?.deputations)?cleanDeputations(employee.deputations):[]),...dayWorksOf(employee)];
 if(!(list.length||own.length)||!isDay(date))return null;
 const number=recordNumber(employee||{})||employeeNumber(employee?.number),key=canonicalSiteName(location);
 if(!number||!key)return null;
 return [...list,...own].find(d=>d.number===number&&d.workKey===key&&d.from<=date&&date<=d.to)||null;
}

/**
 * The people of a list of choices who have entries: a Map line → the line with its entries (deputations), so the browser,
 * which holds no list of its own, judges them the same way (deputedAt reads employee.deputations).
 */
export function withDeputations(employees,list=held){
 const byNumber=new Map();
 for(const d of list)(byNumber.get(d.number)||byNumber.set(d.number,[]).get(d.number)).push(d);
 const out=new Map();
 if(byNumber.size)for(const e of Array.isArray(employees)?employees:[]){const own=byNumber.get(recordNumber(e||{}));if(own)out.set(e,{...e,deputations:own});}
 return out;
}

/**
 * Which trip card lines belong to the roster of `siteKey` (canonical). number(line) and date(line) read a line.
 * The site's own lines, less those of a person working at this site for another site on the dates of his entry;
 * plus the lines at another site of this site's people working there on the dates of their entry.
 * workSites: the sites whose cards must be read for this roster too.
 */
export function dutySiteRule(siteKey,list,{number,site,date}){
 const coming=list.filter(d=>d.homeKey===siteKey),away=list.filter(d=>d.workKey===siteKey);
 const inside=(d,n,day)=>d.number===n&&d.from<=day&&day<=d.to;
 const here=line=>{
  const lineSite=canonicalSiteName(site(line)),n=number(line),day=text(date(line));
  if(lineSite===siteKey)return !(n&&away.some(d=>inside(d,n,day)));
  return Boolean(n&&coming.some(d=>d.workKey===lineSite&&inside(d,n,day)));
 };
 return {here,workSites:[...new Set(coming.map(d=>d.workKey))]};
}
