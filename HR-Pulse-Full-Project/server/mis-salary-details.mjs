// Pulse-II's salary master builds itself from HR Pulse's masters (owner, 30 Nov 2026: "i need not need the excel file to
// generate and upload ... take the details of every employee from masters and build the salary generation form").
// The owner approved the same day sending each employee's bank, PAN, UAN and joining-form salary details to Pulse-II's
// salary master. That is an exception to the Employee Master copy (mis-employee-sync.mjs), which still carries work
// details only. Read only, with Pulse-II's key (MIS_SYNC_KEY, header X-MIS-Sync-Key).
//
// One line per employee number (CMPL123 = CMLL123 = 123):
//  - bank name, account no. and IFSC from the joined employee's joining record, else from the one Employee Master line of
//    the number (its Bank Details import);
//  - PAN and UAN from the joining record;
//  - Employee Master salary fields, with joining salary and master skill category as fallbacks;
//  - the mess (messUnit day / month / none, messAmount, messRule) from the Mess Master and the joining record
//    (mess-rule.mjs; owner, 2 Dec 2026). Only when the joining record names it, and only while the scheme sent is the
//    joining record's own: a person with no Camp / Non-Camp or mess plan saved gets no mess ("Send no mess").
//    A person with no joining record (most drivers) takes it from Employee Master's Camp / Non-Camp and Mess Plan columns
//    (owner, 2 Dec 2026), the line's site and the scheme sent; nothing when the number's lines differ in any of them.
//  - the salary heads (salaryHeads [{code,name,type,per,value}], salaryHeadsRule) of an HPC person with a skill category,
//    from the Salary Head Master (salary-heads.mjs; owner, 2 Dec 2026): their site's set for the category on today's date,
//    with their own entry over it. The site is the joined employee's, else the one site of the number's Employee Master
//    lines; nothing when the lines are at two sites, no entry applies, or a formula does not work.
// A number two Employee Master lines hold with different bank details is left out of the bank (counted in `ambiguous`):
// Pulse-II would otherwise pay one person into another's account. Values that are not valid are left blank.
import {keyMatches} from './attendance.mjs';
import {employeeNumber} from './employee-number.mjs';
import {isEmployeeEntry,employeeSourceFields,reportBankDetails} from './employee-master-register.mjs';
import {categorySkill,skillCode,salarySchemeCode,salaryAmount,isSiteStaffScheme} from './salary-classification.mjs';
import {messFor,accommodationValue,messSiteName,messPlanValue} from './mess-rule.mjs';
import {loadMessMaster} from './mess-master.mjs';
import {loadHeads,loadActiveEntries,headsFor} from './salary-heads.mjs';
export {categorySkill} from './salary-classification.mjs';

const fail=(message,status=400)=>{throw Object.assign(new Error(message),{status});};
const text=value=>String(value??'').trim();
const PT_STATES=Object.freeze(['Madhya Pradesh','Maharashtra']);

export function cleanBank({bankName,accountNo,ifsc}={}){
 const account=text(accountNo).replace(/[\s']/g,''),code=text(ifsc).toUpperCase().replace(/\s+/g,'');
 if(!/^[0-9A-Z]{6,20}$/i.test(account)||!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(code))return null;
 return {bankName:text(bankName).slice(0,80),accountNo:account,ifsc:code};
}
/** The salary fields of a joining record's officeData, as Pulse-II's salary master names them; blank when not usable. */
export function joiningSalary(office={}){
 const get=key=>text(office?.[key]);
 const scheme=salarySchemeCode(get('Salary Type')),siteStaff=isSiteStaffScheme(get('Salary Type'));
 const skill=skillCode(get('Skill Category'));
 const gross=Number(get('Monthly Gross Salary').replace(/[^0-9.]/g,''))||0;
 const pan=get('PAN No.').toUpperCase().replace(/\s+/g,''),uan=(get('UAN')||get('UAN No.')).replace(/\D/g,'');
 return {scheme,...(siteStaff?{siteStaff}:{}),skill,fixedSalary:scheme==='FIX'&&gross>0?Math.round(gross):0,ptState:PT_STATES.includes(get('PT State'))?get('PT State'):'',
  pan:/^[A-Z]{5}\d{4}[A-Z]$/.test(pan)?pan:'',uan:uan.length===12?uan:''};
}
// The workbook columns as text pairs, the way Employee Master reads them.
const sourceFields=sources=>(Array.isArray(sources)?sources:[]).map(source=>({fields:(Array.isArray(source?.fields)?source.fields:[])
 .filter(Array.isArray).map(([label,value])=>[text(label),text(value)])}));
// joiningGross: the Monthly Gross Salary of the one joining record of the line's number at the line's site, as the
// Employee Master screen takes it (employee-register-page.mjs).
function registerSalary(row,joiningGross=''){
 const values=new Map();
 for(const source of Array.isArray(row.sources)?row.sources:[]){
  for(const pair of Array.isArray(source?.fields)?source.fields:[]){
   if(!Array.isArray(pair)||!text(pair[1]))continue;
   const key=text(pair[0]).toUpperCase().replace(/[^A-Z0-9]/g,'');
   if(!values.has(key))values.set(key,new Set());
   values.get(key).add(text(pair[1]));
  }
 }
 const read=(...keys)=>{
  const candidates=new Set(keys.flatMap(key=>[...(values.get(key)||[])]));
  return candidates.size===1?[...candidates][0]:'';
 };
 const schemeText=row.salary_scheme||read('SALARYSCHEME','SALARYSCHEMENAME','SALARYTYPE'),scheme=salarySchemeCode(schemeText),siteStaff=scheme?(isSiteStaffScheme(schemeText)?'yes':'no'):'';
 const skill=skillCode(row.salary_skill||read('SKILL','SKILLLEVEL','SKILLTYPE','SKILLCATEGORY','SKILLS'));
 // The amounts exactly as the Employee Master screen shows them (owner, 7 Dec 2026: CMPL16498 showed Non-HPC Fixed
 // Salary 18000 there while Pulse-II was sent none): the saved field, else the one imported amount (18000 and 18,000
 // are one), else the Monthly Gross Salary, which falls back to the joining record's.
 const shown=employeeSourceFields({fixedSalary:row.fixed_salary,monthlyGrossSalary:row.monthly_gross,sources:sourceFields(row.sources)},{monthlyGrossSalary:joiningGross});
 const monthlyGross=Number(shown.monthlyGrossSalary)||0,fixed=Number(shown.fixedSalary)||0;
 return {scheme,siteStaff,skill,monthlyGross,fixedSalary:scheme==='FIX'?Math.round(fixed||monthlyGross):0};
}
/** registerRows: [{employee_id,bank_name,account_no,ifsc,accommodation,mess_plan,site_name}]; joinedRows: [{code,office}]; messMaster: the saved Mess Master or null.
 *  marks: a Set that takes the numbers left out because two lines hold different accounts.
 *  Returns {people,ambiguous,twoSkills,withMess}. */
export function salaryDetails(registerRows,joinedRows,messMaster=null,marks=null){
 const people=new Map(),bankByNumber=new Map(),ambiguous=new Set();
 const line=number=>{let one=people.get(number);if(!one){one={number,bankName:'',accountNo:'',ifsc:'',pan:'',uan:'',scheme:'',skill:'',fixedSalary:0,ptState:''};people.set(number,one);}return one;};
 const skillByNumber=new Map(),twoSkills=new Set(),registerPay=new Map(),conflictingPay=new Set(),messByNumber=new Map(),campByNumber=new Map(),joinedNumbers=new Set();
 const joinedAtSite=new Map();
 for(const row of joinedRows){
  const number=employeeNumber(row.code);if(!number||!row.site_id)continue;
  const key=`${row.site_id}|${number}`;joinedAtSite.set(key,[...(joinedAtSite.get(key)||[]),row]);
 }
 const joiningGross=(siteId,number)=>{const rows=joinedAtSite.get(`${siteId}|${number}`)||[];return rows.length===1?text(rows[0].office?.['Monthly Gross Salary']):'';};
 for(const row of registerRows){
  const number=employeeNumber(row.employee_id);if(!number)continue;
  if(text(row.designation))line(number).designation=text(row.designation);
  const pay=registerSalary(row,joiningGross(row.site_id,number));
  if(pay.scheme||pay.skill||pay.fixedSalary||pay.monthlyGross){
   const previous=registerPay.get(number)||{};
   if(Object.keys(pay).some(key=>previous[key]&&pay[key]&&previous[key]!==pay[key]))conflictingPay.add(number);
   registerPay.set(number,{...previous,...Object.fromEntries(Object.entries(pay).filter(([,value])=>value))});
  }
  const camp=accommodationValue(row.accommodation)||'',plan=messPlanValue(row.mess_plan,messMaster)||'';
  if(camp||plan){const where=JSON.stringify([text(row.site_name),camp,plan]),held=campByNumber.get(number);campByNumber.set(number,held===undefined||held===where?where:null);}
  const skill=categorySkill(row.category);
  if(skill){const held=skillByNumber.get(number);if(held&&held!==skill)twoSkills.add(number);else skillByNumber.set(number,skill);}
  // The bank as Employee Master › Bank Details shows it: the line's own fields, else its imported workbook columns
  // (Bank Name, IFSC Code, Account No…). Dhoptala OB 2nd, 8 Dec 2026: Bank Details showed every account, yet Pulse-II's
  // salary sheet had no IFSC, account or bank, because this feed read only the line's own fields.
  const shownBank=reportBankDetails({bankName:row.bank_name,accountNo:row.account_no,ifscCode:row.ifsc,sources:sourceFields(row.sources)});
  const bank=cleanBank({bankName:shownBank.bankName,accountNo:shownBank.accountNo,ifsc:shownBank.ifscCode});
  if(!bank)continue;
  const seen=bankByNumber.get(number);
  if(seen&&(seen.accountNo!==bank.accountNo||seen.ifsc!==bank.ifsc))ambiguous.add(number);
  else bankByNumber.set(number,bank);
 }
 for(const [number,bank] of bankByNumber)if(!ambiguous.has(number))Object.assign(line(number),bank);
 // The Employee Master Category as the HPC skill category (owner, 30 Nov 2026: "Yes, use HR category"): HPC Rate with it.
 for(const [number,skill] of skillByNumber)if(!twoSkills.has(number))Object.assign(line(number),{scheme:'HPC',skill,skillFrom:'category'});
 for(const row of joinedRows){
  const number=employeeNumber(row.code);if(!number)continue;
  const office=row.office||{},bank=cleanBank({bankName:office['Bank Name'],accountNo:text(office['New Account No'])||office['Bank Account No'],ifsc:office['IFSC Code']});
  const salary=joiningSalary(office),one=line(number);
  joinedNumbers.add(number);
  if(bank){Object.assign(one,bank);ambiguous.delete(number);}
  // The joining record's own salary comes before the Employee Master category.
  if(salary.scheme&&salary.skill){one.fixedSalary=salary.fixedSalary;delete one.skillFrom;}
  if(salary.scheme)one.siteStaff=Boolean(salary.siteStaff);
  for(const [key,value] of Object.entries(salary))if(value)one[key]=value;
  const mess=salary.scheme?messFor(office,messMaster):null;
  if(mess)messByNumber.set(number,{scheme:salary.scheme,mess});else messByNumber.delete(number);
 }
 for(const [number,pay] of registerPay){
  if(conflictingPay.has(number))continue;
  const one=line(number);
  if(pay.scheme&&pay.scheme!==one.scheme)one.fixedSalary=0;
  // siteStaff 'yes' / 'no': two lines of the number with SITE_STAFF and NON-HPC are a conflict like any other.
  const {siteStaff,...given}=pay;
  Object.assign(one,given);
  if(siteStaff)one.siteStaff=siteStaff==='yes';
  if(pay.skill)delete one.skillFrom;
 }
 for(const person of people.values()){
  if(person.scheme!=='FIX')person.fixedSalary=0;
  // SITE_STAFF: Pulse-II pays it as Non-HPC (FIX) with no public holiday (caliber-mis salaryLine phPaid).
  if(person.siteStaff&&person.scheme==='FIX')Object.assign(person,{salaryScheme:'SITE_STAFF',phPaid:false});
  delete person.siteStaff;
 }
 // The mess follows the joining record's scheme: when an Employee Master line sends another scheme, no mess is sent.
 // Employee Master's Camp / Non-Camp and Mess Plan, for a number with no joining record, on the scheme sent.
 for(const [number,where] of campByNumber){
  const one=people.get(number);
  if(!where||joinedNumbers.has(number)||!one||(one.scheme!=='HPC'&&one.scheme!=='FIX'))continue;
  const [site,camp,plan]=JSON.parse(where);
  const mess=messFor({'Salary Type':one.scheme==='HPC'?'HPC':'NON','Site / Project':messSiteName(site),'Accommodation Category':camp,'Mess Plan':plan,'Designation *':one.designation||''},messMaster);
  if(mess)Object.assign(one,mess,{messRule:mess.messRule+' · Employee Master'});
 }
 for(const [number,{scheme,mess}] of messByNumber){const one=people.get(number);if(one&&one.scheme===scheme)Object.assign(one,mess);}
 const out=[...people.values()].filter(p=>p.accountNo||p.pan||p.uan||p.scheme||p.skill||p.fixedSalary||p.monthlyGross);
 if(marks)for(const number of ambiguous)marks.add(number);
 return {people:out.sort((a,b)=>Number(a.number)-Number(b.number)),ambiguous:ambiguous.size,twoSkills:twoSkills.size,withMess:out.filter(p=>p.messUnit).length};
}

const REGISTER_SQL=`SELECT data->>'employeeId' AS employee_id,site_id::text AS site_id,data->>'bankName' AS bank_name,data->>'accountNo' AS account_no,data->>'ifscCode' AS ifsc,data->>'category' AS category,
 data->>'salaryScheme' AS salary_scheme,data->>'skill' AS salary_skill,
 data->>'fixedSalary' AS fixed_salary,data->>'monthlyGrossSalary' AS monthly_gross,data->>'designation' AS designation,data->>'accommodation' AS accommodation,data->>'messPlan' AS mess_plan,site_name,data->'sources' AS sources
 FROM hr_employee_master_register WHERE ${isEmployeeEntry}`;
const JOINED_SQL=`SELECT code,data->>'siteId' AS site_id,coalesce(data->'officeData','{}'::jsonb) AS office FROM hr_records
 WHERE kind='employees' AND status IN ('ACTIVE','APPROVED','INACTIVE')`;

/** Salary Head Master: each HPC person's heads on the date (see the top of this file). Changes people in place; returns how many got heads. */
export function attachSalaryHeads(people,registerRows,joinedRows,heads,entries,date){
 if(!entries.length)return 0;
 const site=new Map(),joined=new Map();
 for(const row of joinedRows){const n=employeeNumber(row.code);if(n&&row.site_id)joined.set(n,String(row.site_id));}
 for(const row of registerRows){const n=employeeNumber(row.employee_id);if(!n||!row.site_id)continue;const held=site.get(n);site.set(n,held===undefined||held===String(row.site_id)?String(row.site_id):null);}
 const byCode=new Map(heads.map(h=>[h.code,h]));
 let count=0;
 for(const person of people){
  if(person.scheme!=='HPC'||!person.skill)continue;
  const siteId=joined.get(person.number)||site.get(person.number);
  if(!siteId)continue;
  const found=headsFor(entries,{siteId,skill:person.skill,number:person.number},date);
  if(!found||Object.keys(found.errors).length)continue;
  person.salaryHeads=Object.entries(found.values).map(([code,value])=>{const h=byCode.get(code)||{};return {code,name:h.name||code,type:h.type||'Earning',per:h.per||'day',value};})
   .sort((a,b)=>(byCode.get(a.code)?.order??999)-(byCode.get(b.code)?.order??999));
  person.salaryHeadsRule=[found.siteEntry&&`${found.siteEntry.site} · category ${person.skill} from ${found.siteEntry.effectiveFrom} (${found.siteEntry.entryNo})`,
   found.personEntry&&`own entry from ${found.personEntry.effectiveFrom} (${found.personEntry.entryNo})`].filter(Boolean).join(' + ');
  count++;
 }
 return count;
}
/** The bank Pulse-II is given of each number, by the feed's own reading: {banks:Map(number → {bankName,accountNo,ifsc}), ambiguous:Set}.
 *  numbers: only these; else everybody (bank-accounts.mjs Salary check). */
export async function banksSent(pool,numbers=null){
 const only=numbers?[numbers]:[],[register,joined]=[await pool.query(REGISTER_SQL+(numbers?" AND hr_employee_number(data->>'employeeId')=ANY($1::text[])":''),only),
  await pool.query(JOINED_SQL+(numbers?' AND hr_employee_number(code)=ANY($1::text[])':''),only)],ambiguous=new Set();
 const {people}=salaryDetails(register.rows,joined.rows,null,ambiguous);
 return {banks:new Map(people.filter(p=>p.accountNo&&p.ifsc).map(p=>[p.number,{bankName:p.bankName,accountNo:p.accountNo,ifsc:p.ifsc}])),ambiguous};
}
/** The accounts approved by the RHR's OTP under Bank accounts that are still the bank on record (owner, 31 Dec 2026: such an account
 *  replaces a bank imported or typed inside Salary Processing): [{number,bankName,accountNo,ifsc,approvedAt}]. */
export async function approvedBanks(pool){
 const {rows}=await pool.query(`SELECT substr(p.person_key,3) AS number,p.set_at,a.account_no,a.ifsc FROM (SELECT DISTINCT ON (person_key) person_key,account_id,set_at,approval FROM hr_bank_account_periods WHERE person_key LIKE 'n:%' ORDER BY person_key,seq DESC) p
  JOIN hr_bank_accounts a ON a.id=p.account_id WHERE coalesce(p.approval->'rhr','null'::jsonb)<>'null'::jsonb`);
 if(!rows.length)return [];
 const {banks}=await banksSent(pool,rows.map(row=>row.number)),same=value=>text(value).toUpperCase().replace(/[\s-]/g,'');
 // An account changed by another road since is no longer the approved one: it goes in the ordinary feed only.
 return rows.flatMap(row=>{const bank=banks.get(row.number);return bank&&same(bank.accountNo)===same(row.account_no)&&same(bank.ifsc)===same(row.ifsc)?[{number:row.number,...bank,approvedAt:new Date(row.set_at).toISOString()}]:[];});
}
const indiaDay=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());

export function createMisSalaryDetails(pool,{syncKey=process.env.MIS_SYNC_KEY}={}){
 return {
  async misSalaryDetails(key){
   if(typeof syncKey!=='string'||syncKey.length<32)fail('The Pulse-II sync is not configured in HR',503);
   if(!keyMatches(syncKey,key))fail('Invalid Pulse-II sync key',401);
   const [register,joined,messMaster,heads,entries]=await Promise.all([pool.query(REGISTER_SQL),pool.query(JOINED_SQL),loadMessMaster(pool),loadHeads(pool),loadActiveEntries(pool)]);
   const details=salaryDetails(register.rows,joined.rows,messMaster);
   const withHeads=attachSalaryHeads(details.people,register.rows,joined.rows,heads,entries,indiaDay());
   return {generatedAt:new Date().toISOString(),...details,withHeads};
  },
  /** GET /api/integrations/mis/approved-banks, the same key: small, so Pulse-II can ask it right before a Director approves a sheet. */
  async misApprovedBanks(key){
   if(typeof syncKey!=='string'||syncKey.length<32)fail('The Pulse-II sync is not configured in HR',503);
   if(!keyMatches(syncKey,key))fail('Invalid Pulse-II sync key',401);
   return {generatedAt:new Date().toISOString(),banks:await approvedBanks(pool)};
  },
 };
}
