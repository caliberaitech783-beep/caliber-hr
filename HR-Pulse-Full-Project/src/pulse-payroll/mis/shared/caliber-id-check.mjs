// The Caliber ID read from a scanned card, judged against the employee lists.
//
// Owner, 22 Nov 2026: the Caliber ID decides a person's salary, so a number in doubt is never put on a card by
// the scan. The card waits for a person, with one plain line that says what the scan read, what Employee Master
// says about that number and what to do. The scan puts a driver or operator on a card only when the number
//   - was read, and the two readings of the card (where there are two) agree,
//   - belongs to exactly one employee at the card's site who is on HR's list (shared/log-book-access.mjs),
//   - that employee has not left, and
//   - that employee is a driver or operator, or a person has already confirmed once that he or she drives, and
//   - the FORM A box of a trip card does not name another working driver or operator of the site (see judgeCaliberId).
// Every other card is held for one of the reasons below. Nothing here reads the name written on the card or the
// vehicle's earlier drivers: the owner removed those checks on 22 Nov 2026.
import {trialKey,trialFormNo,trialWritten} from './trial-id.mjs';
import {employeeReferenceKeys,employeeReferenceVariants} from './employee-identity.mjs';
import {employeeAtLocation,employeeOnHrList} from './log-book-access.mjs';
import {isDummyEmployeeId,retiredEmployeeId,retiredEmployeeMessage} from './dummy-employee-ids.mjs';
import {displaySiteSelection} from './region-scope.mjs';
import {employeeSiteOn,siteMoves,isBookDate} from './employee-site-moves.mjs';
import {canonicalSiteName} from './site-location.mjs';
import {aFormLinks,aFormNumbersAt,aFormKeysOf,cardAFormKeys} from './a-form-master.mjs';

export const EMPLOYEE_LISTS=['Employee master','ERP Employee master','C-Dir Employee master'];
export const CALIBER_HOLD_REASONS=['unreadable','readings-differ','unknown','other-site','not-listed','left','not-driver','several','a-form-differs','a-form-mismatch'];
// How many look-alike IDs a held card names; the rest are counted ("and 3 more").
export const LOOK_ALIKE_LIMIT=8;

const text=value=>String(value??'').replace(/\s+/g,' ').trim();
// The number inside an Employee ID or Caliber ID: CMPL1726, CMLL1726 and 1726 are one number.
export function caliberNumber(value){
 if(trialKey(value))return trialKey(value);
 const match=String(value??'').toUpperCase().replace(/[\s/-]/g,'').match(/^(?:CMPL|CMLL)?0*(\d{1,10})$/);
 return match&&match[1]!=='0'?match[1]:'';
}

// Designations as HR and the old ERP write them: "VOLVO DRIVER", "PC- OPRATOR", "EXCAVATOR/OP", "DUMPER OPT",
// "DOZER OPRETOR", "SERVICE VEN", "SHIFT BUS", "ALL ROUNDER". On 79,926 card days of 1 to 21 Nov 2026 this rule
// left 146 (0.18%) to 80 people of other designations (helpers, mechanics, supervisors), most of them one card
// day each, which is what a misread number looks like.
const DRIVES=/DRIV|\bDRV\b|\bDVR\b|OP[AE]?R[AEI]?T|\bOPRT?\b|\bOPT\b|\bOP\b|ALL\s*ROUNDER|\b(?:SERVICE|SHIFT)\s+(?:VAN|VEN|BUS)\b/;
// "Operator" of something that is not a vehicle or a machine in the log books.
const NOT_A_MACHINE=/DAT[AE]\s*ENTRY|COMPUTER|\bEDP\b|WEIGH|\bCCTV\b|LATHE|LEATH|\bLETH\b|TRAINER/;
export const employeeDesignation=record=>text(record?.currentDesignationName||record?.designationName||record?.designation);
export const employeeDepartment=record=>text(record?.currentDepartmentName||record?.departmentName||record?.department);
// Owner, 28 Nov 2026: "driver trainer and Lathe operator as other staff (not trip card) ... it should not show in trip card
// attendance ... it should have the category of normal staff". A trainer (Driver Trainer, Volvo Driver Trainer; a trainee
// is not one) and a lathe operator are normal staff: never a driver or an operator, and a duty of theirs on a card or a
// Present entry is not trip card attendance (server/rules/manpower-report.mjs). The designation decides; with none, the department.
const OTHER_STAFF=/TRAINER|LATHE|LEATH|\bLETH\b/;
export const OTHER_STAFF_CATEGORY='Normal staff';
export function isOtherStaff(record){
 const value=typeof record==='string'?record:employeeDesignation(record)||employeeDepartment(record);
 return OTHER_STAFF.test(text(value).toUpperCase());
}
// Departments that hold drivers under a name with no "driver" or "operator" in it (HR's file, 23 Nov 2026:
// 1,012 of the 1,018 people of VEHICLE and 34 of the 36 of LMV are drivers).
const DRIVER_DEPARTMENT=/^(?:VEHICLE|LMV)$/;
// Owner, 23 Nov 2026: the department and the designation must be a driver's or an operator's.
// The designation decides, because HR's departments mix people (585 drivers and operators sit in MINING, 492 in
// PRODUCTION, beside their helpers). A person with no designation is judged by the department. When Employee
// Master gives neither, there is nothing to judge, so that stops no card.
export function drivesOrOperates(record){
 const designation=employeeDesignation(record).toUpperCase();
 if(designation)return DRIVES.test(designation)&&!NOT_A_MACHINE.test(designation);
 const department=employeeDepartment(record).toUpperCase();
 return !department||DRIVER_DEPARTMENT.test(department)||DRIVES.test(department)&&!NOT_A_MACHINE.test(department);
}
// Set once, by a person, on the Fetch box of a held card (server/routes/erp-employee-source.mjs).
export const confirmedToDrive=record=>Boolean(record?.driverConfirmedAt);
export const needsDriverConfirm=record=>!isDummyEmployeeId(employeeIdOf(record))&&!drivesOrOperates(record)&&!confirmedToDrive(record);

// HR's own mark, or the status the old master still carries for a person HR's import has not placed.
const LEFT_STATUS=/RESIGN|TERMINAT|ABSCOND|^LEFT$/i;
export const employeeLeft=record=>record?.hrLeft===true?'hr':LEFT_STATUS.test(text(record?.status))?'status':'';

const employeeIdOf=record=>text(record?.caliberId||record?.employeeId).toUpperCase();
const nameOf=record=>text(record?.name||record?.employee);
// The worker's site on the card's date: a worker moved by an approved move keeps the old site for earlier cards.
const siteOf=(record,date)=>displaySiteSelection(employeeSiteOn(record,date)).join(' / ');

// Master rows are copied for every caller, but each record object stays the same until the lists are read
// again, so what is worked out from a record is kept with it.
const recordKeys=new WeakMap(),indexes=new WeakMap();
const keysOf=record=>{let keys=recordKeys.get(record);if(!keys){keys=[...new Set(employeeReferenceKeys(record))];recordKeys.set(record,keys);}return keys;};
function employeeIndex(masters){
 let index=indexes.get(masters);
 if(!index){
  index=new Map();
  for(const row of masters){
   if(!EMPLOYEE_LISTS.includes(row.master_name)||!row.record_data)continue;
   for(const key of keysOf(row.record_data)){const rows=index.get(key);if(rows)rows.push(row);else index.set(key,[row]);}
  }
  indexes.set(masters,index);
 }
 return index;
}
// Everyone, at any site, whose Employee ID or Caliber ID is this number.
function ownersOf(index,value){
 const found=new Set();
 for(const variant of employeeReferenceVariants(value))for(const row of index.get(variant)||[])found.add(row);
 return [...found];
}
// TF-14 on a card is read as the whole trial form number: the first of its years that somebody has, else the card's.
function wholeTrialNo(index,value,date){
 const written=trialWritten(value,date);
 return written.find(no=>ownersOf(index,no).length)||written[0]||value;
}
// One employee at the site: Employee Master first, the other lists only when it has nobody.
function atSite(owners,location,date){
 const here=owners.filter(row=>employeeAtLocation(row.record_data,location,date));
 const imported=here.filter(row=>row.master_name==='Employee master');
 const pool=imported.length?imported:here;
 return pool.length===1?pool[0]:pool.length?'several':null;
}

// Numbers one digit away from the number read: one digit read wrongly (163 of 296 wrong numbers measured on
// 22 Nov 2026), one digit dropped by the scan (73, of which 61 a thin "1", so a five-digit number is read as four digits) or one added (9).
export function lookAlikeNumbers(number){
 const n=caliberNumber(number),found=new Set();
 if(!n)return [];
 for(let i=0;i<n.length;i++){
  for(let digit=0;digit<=9;digit++)found.add(n.slice(0,i)+digit+n.slice(i+1));
  found.add(n.slice(0,i)+n.slice(i+1));
 }
 for(let i=0;i<=n.length;i++)for(let digit=0;digit<=9;digit++)found.add(n.slice(0,i)+digit+n.slice(i));
 found.delete(n);
 return [...found].filter(value=>/^[1-9]\d*$/.test(value));
}
// The people at this site whose number is one digit away: drivers and operators first, then by number.
function lookAlikes(index,number,location,date){
 const people=new Map();
 for(const candidate of lookAlikeNumbers(number)){
  const row=atSite(ownersOf(index,candidate),location,date);
  if(!row||row==='several'||employeeLeft(row.record_data)||isDummyEmployeeId(employeeIdOf(row.record_data)))continue;
  people.set(candidate,{id:candidate,name:nameOf(row.record_data),drives:drivesOrOperates(row.record_data)});
 }
 const sorted=[...people.values()].sort((a,b)=>Number(b.drives)-Number(a.drives)||Number(a.id)-Number(b.id));
 return {lookAlikes:sorted.slice(0,LOOK_ALIKE_LIMIT).map(({id,name})=>({id,name})),...(sorted.length>LOOK_ALIKE_LIMIT?{more:sorted.length-LOOK_ALIKE_LIMIT}:{})};
}
// A person with no designation is described by the department he was judged on.
const about=(row,date)=>({name:nameOf(row.record_data),designation:employeeDesignation(row.record_data)||(employeeDepartment(row.record_data)?employeeDepartment(row.record_data)+' department':''),site:siteOf(row.record_data,date)});

// The FORM A box of a trip card (owner, 23 Nov 2026). A Form Master links an A Form no., a CMLL id and a site
// (shared/a-form-master.mjs), so the box is a second proof of who drove, written by the driver in another box of
// the same card. Returns the one working driver or operator of this site the box names, or null: an A Form no.
// written against two people of the site, or against someone who is not at this site, names nobody.
// Measured on live cards before this was built: the box is filled on 76% to 100% of saved trip cards and agrees
// with HR's A Form no. of the saved driver on 97% of 461 cards.
function namedByAForm(masters,index,aForm,location,date){
 const keys=cardAFormKeys(aForm);
 if(!keys.length)return null;
 const numbers=aFormNumbersAt(aFormLinks(masters),location,keys);
 if(numbers.length!==1)return null;
 const row=atSite(ownersOf(index,numbers[0]),location,date);
 if(!row||row==='several')return null;
 const record=row.record_data;
 if(isDummyEmployeeId(employeeIdOf(record))||employeeLeft(record)||needsDriverConfirm(record))return null;
 return {row,number:numbers[0],name:nameOf(record),no:text(aForm).slice(0,20)};
}

// Whether the FORM A box of a trip card is the A Form no. of this person at this site (owner, 30 Nov 2026: "if there
// is mismatch in c.id and aform then also it should popup manually"). Returns null when the box is his, is blank or
// holds no number, or when A Form Master has no A Form no. for him at this site and the box names no other working
// driver (there is nothing to compare). Otherwise {no, own, id?, name?}: what the box says, his own A Form numbers,
// and the other working driver or operator of the site the box names, when it names one.
// Measured on 25,682 scanned trip cards of 20 to 29 Nov 2026 at the seven sites: the box is his on 18,207, names
// another working driver on 235 (0.9%) and is otherwise not his on 337 (1.3%); 1,769 are blank and 5,134 belong to a
// person A Form Master has no A Form no. for (all of Gauri Pauni, 322 of 767 lines at Dhoptala).
export function aFormMismatch(masters,{record,aForm='',location='',date=''}={}){
 const keys=cardAFormKeys(aForm);
 if(!record||!keys.length||!canonicalSiteName(location))return null;
 const number=caliberNumber(employeeIdOf(record)),own=aFormKeysOf(aFormLinks(masters),location,number);
 if(keys.some(key=>own.includes(key)))return null;
 const named=namedByAForm(masters,employeeIndex(masters),aForm,location,date),other=named&&named.number!==number?named:null;
 if(!own.length&&!other)return null;
 return {no:text(aForm).slice(0,20),own:[...own],...(other?{id:other.number,name:other.name}:{})};
}
// What the Fetch box asks before it puts on a trip card a person whose A Form no. is not in the FORM A box.
export function aFormConfirmQuestion(record,mismatch,location){
 const who=nameOf(record)||'this person';
 return mismatch?.id
  ?'The FORM A box on this card says '+mismatch.no+': at '+text(location)+' that is '+mismatch.id+(mismatch.name?' ('+mismatch.name+')':'')+', not '+who+'. Check the paper card.'
  :'The FORM A box on this card says '+mismatch.no+', but the A Form no. of '+who+' at '+text(location)+' is '+mismatch.own.join(' or ')+'. Check the paper card.';
}

// read: the Caliber ID on the card as the scan gives it now. readings: {first, second} when the card was read
// twice (server/services/scan-first-field-recovery.mjs). aForm: what is written in the FORM A box of a trip card
// ('' for a job card, which has none). Returns the employee row to put on the card, or the reason the card waits
// for a person ({employee:null, check}). A card with no site yet is not judged.
//
// What the FORM A box changes:
//  - The number read belongs to nobody the scan may take at this site (another site, nobody, left, a helper, two
//    readings that differ), and the box names one working driver or operator here whose number is one digit away
//    from the number read (or is one of the two readings): he is taken. Two boxes of the card agree on him.
//    The verdict then carries aForm:{read, no, id}, kept on the card as raw.caliberAForm.
//  - The number read is a working driver of this site, but the box names another working driver or operator of
//    this site: the card waits ('a-form-differs'). One digit away, it is the misread that lands on a colleague
//    (4400 for 4401). Further apart, it is a card on which the driver wrote a colleague's Caliber ID beside his own
//    A Form no. (owner, 30 Nov 2026: such cards were saved under the colleague, who was counted for two shifts a day).
//    The check carries farApart:true then, and the line does not say "one digit away".
//  - The number read is a working driver of this site who has an A Form no. here, and the box holds another number
//    that names no working driver (nobody, a helper, a person who left, two people): the card waits too
//    ('a-form-mismatch', owner, 30 Nov 2026). A driver A Form Master has no A Form no. for cannot be compared.
//  - A held card says whom the box names, so the person checking has it in front of him.
// date: the card's book date, so that a worker moved to another site by an approved move is judged by the site of
// that date (shared/employee-site-moves.mjs).
export function judgeCaliberId(masters,{read='',readings=null,location='',aForm='',date=''}={}){
 if(!canonicalSiteName(location))return {employee:null,check:null};
 const index=employeeIndex(masters),named=namedByAForm(masters,index,aForm,location,date);
 const says=()=>named?{aForm:{no:named.no,id:named.number,name:named.name}}:{};
 const held=(reason,details={})=>({employee:null,check:{version:1,reason,at:text(location),...details,...says()}});
 const taken=readAs=>({employee:named.row,check:null,aForm:{read:readAs,no:named.no,id:named.number}});
 const numberRead=value=>caliberNumber(wholeTrialNo(index,value,date));
 const first=numberRead(readings?.first),second=numberRead(readings?.second);
 if(first&&second&&first!==second)return named&&(named.number===first||named.number===second)?taken((trialFormNo(first)||first)+' and '+(trialFormNo(second)||second)):held('readings-differ',{read:trialFormNo(first)||first,second:trialFormNo(second)||second});
 const code=text(wholeTrialNo(index,read||readings?.first||readings?.second,date)).toUpperCase();
 if(!code)return held('unreadable');
 const number=caliberNumber(code),shown=trialFormNo(number)||number||code.slice(0,40),owners=ownersOf(index,code),chosen=atSite(owners,location,date);
 if(chosen==='several')return held('several',{read:shown});
 const alike=()=>number?lookAlikes(index,code,location,date):{};
 // The box names a driver here one digit away from the number read.
 const oneDigitAway=Boolean(named&&number&&named.number!==number&&lookAlikeNumbers(number).includes(named.number));
 const stop=(reason,details)=>oneDigitAway?taken(shown):held(reason,details);
 if(chosen){
  const record=chosen.record_data;
  if(isDummyEmployeeId(employeeIdOf(record)))return {employee:chosen,check:null};
  if(employeeLeft(record))return stop('left',{read:shown,...about(chosen,date),left:employeeLeft(record),...alike()});
  if(needsDriverConfirm(record))return stop('not-driver',{read:shown,...about(chosen,date),...alike()});
  if(oneDigitAway)return held('a-form-differs',{read:shown,...about(chosen,date)});
  // The box is not his A Form no.: it names another working driver or operator of the site, whose number is nothing
  // like the one read ('a-form-differs'), or it is simply not his ('a-form-mismatch').
  const mismatch=aFormMismatch(masters,{record,aForm,location,date});
  if(mismatch?.id)return held('a-form-differs',{read:shown,...about(chosen,date),farApart:true});
  if(mismatch)return held('a-form-mismatch',{read:shown,...about(chosen,date),own:mismatch.own,boxNo:mismatch.no});
  return {employee:chosen,check:null};
 }
 if(!owners.length)return stop('unknown',{read:shown,...alike()});
 const prefer=rows=>rows.find(row=>row.master_name==='Employee master')||rows[0];
 const elsewhere=owners.filter(row=>employeeOnHrList(row.record_data)&&!employeeLeft(row.record_data)&&siteOf(row.record_data,date));
 if(elsewhere.length)return stop('other-site',{read:shown,...about(prefer(elsewhere),date),...alike()});
 const owner=prefer(owners),left=employeeLeft(owner.record_data);
 return stop(left?'left':'not-listed',{read:shown,...about(owner,date),...(left?{left}:{}),...alike()});
}

// A number HR's employee list does not carry as working (owner, 23 Nov 2026): "If a Caliber ID is not found in HR
// employee list ... it should say ID not found. Please contact your HR team. And there one refresh button should be
// there. If [it] is added and then the refresh button is done and it is showing from HR Pulse, then it should allow
// to move further." An employee is created, corrected and removed only in HR Pulse, so the line sends the person at
// the card to HR, and Refresh asks HR Pulse for that number at once (server/services/hr-employee-minute-copy.mjs).
export const ID_NOT_FOUND='ID not found. Please contact your HR team.';
export const CONTACT_HR=' Please contact your HR team.';
// The reasons of a held or listed card that HR settles, so a Refresh from HR Pulse can clear them.
export const HR_REFRESH_REASONS=['unknown','not-listed','left'];
export const REFRESH_HINT='Check the number on the card first. Press Refresh after HR has added or corrected this ID in HR Pulse.';
const person=check=>[check.name,check.designation].filter(Boolean).join(', ')||'an employee';
function lookAlikeLine(check){
 if(!Array.isArray(check.lookAlikes))return '';
 if(!check.lookAlikes.length)return ' No look-alike ID at '+check.at+'.';
 return ' Look-alike IDs at '+check.at+': '+check.lookAlikes.map(row=>row.id+(row.name?' ('+row.name+')':'')).join(', ')+(check.more?' and '+check.more+' more':'')+'.';
}
// Whom the FORM A box of the card names at this site (A Form Master), added to the line of a held card.
function aFormLine(check){
 const box=check.aForm;
 return box?.no&&box?.id?' The FORM A box says '+box.no+': at '+check.at+' that is '+box.id+(box.name?' ('+box.name+')':'')+'.':'';
}
// The line shown on a held card. kind: 'vehicle' (driver) or 'equipment' (operator).
export function caliberCheckMessage(check,kind='vehicle'){
 if(!check||!CALIBER_HOLD_REASONS.includes(check.reason))return '';
 const read='Scan read '+check.read+'. ',did=kind==='vehicle'?'drove this vehicle':'operated this machine',box=aFormLine(check);
 switch(check.reason){
  case 'unreadable':return 'Caliber ID could not be read. Type the number from the card.'+box;
  case 'readings-differ':return 'The number was read as '+check.read+' and '+check.second+'. Type the number from the card.'+box;
  case 'unknown':return read+ID_NOT_FOUND+box+lookAlikeLine(check);
  case 'other-site':return read+'This is '+[person(check),check.site].filter(Boolean).join(', ')+'. The number may be misread.'+box+lookAlikeLine(check)+' If the number is right, press Fetch to move this person here with OTP.';
  case 'not-listed':return read+ID_NOT_FOUND+box+lookAlikeLine(check);
  case 'left':return read+'This is '+person(check)+'. '+(check.left==='hr'?"HR's list says this person has left.":'Employee Master says this person has resigned.')+CONTACT_HR+box+lookAlikeLine(check);
  case 'not-driver':return read+'This is '+person(check)+'. Confirm '+(check.name||'this person')+' '+did+', or correct the number.'+box+lookAlikeLine(check);
  // The two boxes of the card name two working people of this site, one digit apart: only the card can say which.
  case 'a-form-differs':return read+'This is '+person(check)+'. But the FORM A box says '+(check.aForm?.no||'another number')+': at '+check.at+' that is '+(check.aForm?.id||'another person')+(check.aForm?.name?' ('+check.aForm.name+')':'')+(check.farApart?', a different person':', one digit away')+'. Check the card and choose the '+(kind==='vehicle'?'driver':'operator')+' from the list.';
  // The FORM A box is not the A Form no. of the person the number belongs to (owner, 30 Nov 2026).
  case 'a-form-mismatch':return read+'This is '+person(check)+'. The A Form no. of '+(check.name||'this person')+' at '+check.at+' is '+(check.own||[]).join(' or ')+', but the FORM A box says '+(check.boxNo||'another number')+'. Check the card and choose the '+(kind==='vehicle'?'driver':'operator')+' from the list.';
  default:return read+'More than one employee at '+check.at+' has this number. Choose the '+(kind==='vehicle'?'driver':'operator')+' from the list.';
 }
}
// What the Fetch box says about a number a person typed.
export function fetchRefusal(record,location,date){
 const who=[nameOf(record),employeeDesignation(record)].filter(Boolean).join(', ')||'an employee',site=siteOf(record,date);
 const retired=retiredEmployeeId(record);if(retired)return retiredEmployeeMessage(retired);
 if(!employeeOnHrList(record))return record?.hrLeft===true?'This is '+who+". HR's list says this person has left."+CONTACT_HR:ID_NOT_FOUND;
 if(!site&&location){
  const first=siteMoves(record)[0];
  if(first&&isBookDate(date)&&date<first.fromDate)return 'This is '+who+'. No site is recorded for '+date+'. The first assignment starts on '+first.fromDate+'.'+CONTACT_HR;
  return 'This is '+who+'. No site is assigned in MIS. Check the site in HR Pulse, then press Refresh.';
 }
 return 'This is '+who+(site?', '+site:'')+(text(location)?'. This number is not at '+text(location)+'.':'.')+' Check the number on the card.';
}
export const driverConfirmQuestion=(record,kind='vehicle')=>'This is '+([nameOf(record),employeeDesignation(record)].filter(Boolean).join(', ')||'an employee')+'. Confirm '+(nameOf(record)||'this person')+' '+(kind==='vehicle'?'drove this vehicle':'operated this machine')+', or correct the number.';
