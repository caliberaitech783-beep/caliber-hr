import {excelApproval} from './excel-approval.mjs';
// Update Employee Master from Excel (owner, 1 Dec 2026: "I need to update the employee master according to this
// sheet", Majri OB's 336 contract employees; "Yes, build option 1"). Rows are matched by Employee ID
// (CMPL123 = CMLL123 = 123). An existing line takes the file's work details; a blank or unreadable cell never
// overwrites what is there ("24" in an email column is not an email). Status and site are never changed here: a site
// move is an Employee Transfer, a person who left is set LEFT on Edit.
// One file for all tabs (owner, 12 Dec 2026): Joining & Personal, Job & Posting, Salary and Bank Details. A column kept
// as the workbook wrote it is corrected in data.sourceOverrides, as Edit does; the imported value is not rewritten.
// Joining Date (owner, 4 Dec 2026: "since the employee master is in HR, we will upload there and then MIS will autofetch
// it from HR"): a date read without guessing, not after today, saved as DD-MM-YYYY in data.joiningDate. It replaces an
// earlier Edit of the joining date, and Pulse-II's leave-od feed sends it (mis-leave-od.mjs).
// Preview writes nothing; apply re-reads everything under a table lock and writes in one transaction, one audit line per
// changed line (before and after). The change-feed triggers send every line to Pulse-II as an Edit does.
import {randomUUID,createHash} from 'node:crypto';
import {employeeNumber,samePerson,heldNumbers,typedIdProblem} from './employee-number.mjs';
import {allowedText,loadWorkingHours,normalizeWorkingHours,workingHoursNumber} from './working-hours.mjs';
import {isEmployeeEntry,reportBankDetails,BANK_FIELDS,bankLockProblem,employeeSourceFields,joiningDateText,joiningDateIso,JOINING_DATE_KEY,JOINING_DATE_KEYS,
  JOINED_WRITES,joinedLocks,joinedMatches,mergedData} from './employee-master-register.mjs';
import {UPDATE_FIELDS,sectionFields,OTHER_TARGET,otherColumnKey,SECOND_BANK_FIELDS} from './employee-master-update-sheet.mjs';
import {cleanAccount,maskAccount} from './bank-accounts.mjs';
import {forgetEmployeeRegisterLabels} from './employee-register-page.mjs';
import {mergeSourceValues} from './employee-master-columns.mjs';
import {salaryAmount,salarySchemeCode,skillCode,isSiteStaffScheme,SITE_STAFF} from './salary-classification.mjs';
import {hrSiteCode,SITE_NAMES} from './mis-site-move.mjs';
import {accommodationValue,messPlanValue} from './mess-rule.mjs';
import {loadMessMaster} from './mess-master.mjs';
import {weeklyOffValue} from './weekly-off.mjs';
import {grantedMenus} from './modules.mjs';
import {siteIds} from './scope.mjs';
import {PERSON_FORM_FIELDS,MASTER_FIELDS as MANDATORY_FIELDS} from './person-form-fields.mjs';

/* Mandatory missing (26 Dec 2026, the Column Status file on the Excel import: "Excel lists only"): for each employee of the file, the
   mandatory boxes still blank after this upload. Listed only: no line is held for it. A box counts as filled by the file when one of
   its changes is the box's own field or one of its workbook columns. */
const filledBy=changes=>{const fields=new Set(changes.map(change=>change.field));
  return field=>{const spec=PERSON_FORM_FIELDS[field];return [spec.line,spec.lineAlso].some(name=>name&&fields.has(name))||[...(spec.source||[]),...(spec.also||[])].some(key=>fields.has('source:'+key));};};
const stillMissing=(now,changes)=>{const fills=filledBy(changes);return now.filter(field=>!fills(field)).map(field=>PERSON_FORM_FIELDS[field].label);};

/* A second bank account in the file (owner, 30 Dec 2026: "add the second bank account in Employee Master import also"): the
   columns Second Bank Name, Second Account No, Second IFSC Code, Second Branch Name. It is never written on the line (the bank
   on record, where salary reads it, is untouched): on Save it is added to the employee's Bank accounts as Inactive, origin
   IMPORT. For an employee already in Employee Master it is a change of the line ("Second bank account (Inactive)"), so it is
   ticked, shown and passed by the Director's OTP like any other change of the file. Not added, with a note: boxes missing or
   wrong, the bank on record itself, an account another employee holds, the same account on two lines. Already in the
   employee's list: nothing to do. No passbook comes with a file. */
const SECOND_KEYS = SECOND_BANK_FIELDS.map(([field])=>field), SECOND_CHANGE = 'secondBank';
export const EMPLOYEE_MASTER_UPDATE_LIMIT = 15000;
const LIST_LIMIT = 2000;
const fieldLabels = Object.fromEntries(UPDATE_FIELDS);
const LICENCE_KEYS = {'source:DLNUMBER':['DLNUMBER','DLNO','DRIVINGLICENCENO','LICENCENUMBER'],'source:DLVALIDUPTO':['DLVALIDUPTO','LICENCEVALIDITY','DLVALIDITY']};
const SECTIONS = new Set(['','salary','bank']);
const SOURCES = {'':'Update Employee Master from Excel',salary:'Import Salary Details from Excel',bank:'Import Bank Details from Excel'};
const digits = value => value.replace(/[\s-]/g,'');
const fail = (message, status = 400) => Object.assign(new Error(message), {status});
const text = value => value === null || value === undefined ? '' : String(value).trim();
const squash = value => text(value).replace(/\s+/g,' ');
const same = (a,b) => squash(a).toUpperCase()===squash(b).toUpperCase();
const mobile = value => { let digits=text(value).replace(/\D/g,''); if (digits.length===12&&digits.startsWith('91')) digits=digits.slice(2); if (digits.length===11&&digits.startsWith('0')) digits=digits.slice(1); return /^[6-9]\d{9}$/.test(digits)?digits:''; };
const isEmail = value => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
const todayIst = () => new Date(Date.now()+330*60000).toISOString().slice(0,10);

/* Headings kept as columns of their own (Other imported columns): [{key,label}] sent with the rows. The key must be
   the heading's own, and no column the update or a merged column already reads. */
function parseExtra(extra, section) {
  if (extra===undefined||extra===null) return {};
  if (section||!Array.isArray(extra)||extra.length>60) throw fail('Employee Master update: the columns to keep are not valid.');
  return Object.fromEntries(extra.map(item=>{
    const label = text(item?.label), key = otherColumnKey(label);
    if (!key||key!==item?.key||label.includes('\0')) throw fail(`Employee Master update: "${label.slice(0,80)}" cannot be kept as a column of its own.`);
    return ['source:'+key,label];
  }));
}

function parseRows(rows, section = '', extra = {}) {
  const known = new Set([...sectionFields(section).map(([field])=>field),...Object.keys(extra)]);
  if (!Array.isArray(rows) || !rows.length || rows.length > EMPLOYEE_MASTER_UPDATE_LIMIT) throw fail(`Send 1 to ${EMPLOYEE_MASTER_UPDATE_LIMIT.toLocaleString('en-IN')} Employee Master rows at a time.`);
  return rows.map((row,index)=>{
    const bad = () => fail(`Employee Master update row ${index+1}: invalid value.`);
    const clean = (value,max) => { if (value!==undefined&&value!==null&&typeof value!=='string'&&typeof value!=='number') throw bad(); const result=text(value); if (result.length>max||result.includes('\0')) throw bad(); return result; };
    const employeeId = clean(row?.employeeId,40), number = employeeNumber(employeeId);
    if (!number || typedIdProblem(employeeId)) throw fail(`Employee Master update row ${index+1}: enter a valid Employee ID.`);
    const input = row?.values && typeof row.values==='object' && !Array.isArray(row.values) ? row.values : {};
    if (Object.keys(input).some(key=>!known.has(key))) throw bad();
    const values = Object.fromEntries(Object.entries(input).map(([key,value])=>[key,clean(value,1000)]));
    return {employeeId,number,values,site:clean(row?.site,120),sheet:clean(row?.sheet,120),row:Number.isInteger(row?.row)?row.row:index+1};
  });
}

/** What the file would write on a line: {changes, ignored}. Blank cells are skipped, unreadable ones ignored with a note. */
export function lineChanges(current, values, allowed, messMaster = null, extra = {}) {
  const labels = {...fieldLabels,...extra};
  const changes = [], ignored = [];
  for (const [field,raw] of Object.entries(values)) {
    const value = squash(raw);
    if (!value) continue;
    let next = value;
    // What the file repeats as saved is no change, however it is written (a downloaded file sent back unchanged).
    if (same(current[field],value)) continue;
    if (field==='accountNo'||field==='source:NEWACCOUNTNO') { next = digits(value); if (!/^\d{1,30}$/.test(next)) { ignored.push(`${labels[field]} "${value}" is not an account number (digits only)`); continue; } }
    else if (field==='ifscCode') { next = value.toUpperCase().replace(/\s/g,''); if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(next)) { ignored.push(`${labels[field]} "${value}" is not an 11-character IFSC code`); continue; } }
    else if (field==='source:AADHAARNO') { next = digits(value); if (!/^\d{12}$/.test(next)) { ignored.push(`${labels[field]} "${value}" is not a 12-digit Aadhaar number`); continue; } }
    else if (field==='source:PANNO') { next = value.toUpperCase().replace(/\s/g,''); if (!/^[A-Z]{5}\d{4}[A-Z]$/.test(next)) { ignored.push(`${labels[field]} "${value}" is not a PAN`); continue; } }
    else if (field==='source:DATEOFBIRTH') { const iso = joiningDateIso(value); if (!iso||iso>todayIst()) { ignored.push(`${labels[field]} "${value}" is not a past date (write it DD-MM-YYYY)`); continue; } next = joiningDateText(value); }
    // The driving licence: only a blank is filled; what is on record changes through Update licence, with the RHR's OTP.
    else if (field==='source:DLNUMBER'||field==='source:DLVALIDUPTO') {
      if (field==='source:DLNUMBER') { next = value.toUpperCase(); if (!/^[A-Z0-9][A-Z0-9 /-]{4,24}$/.test(next)||!/\d/.test(next)) { ignored.push(`${labels[field]} "${value}" is not a DL number (5 to 25 letters and digits)`); continue; } }
      else { const iso = joiningDateIso(value); if (!iso||iso>String(Number(todayIst().slice(0,4))+25)+todayIst().slice(4)) { ignored.push(`${labels[field]} "${value}" is not a date read without guessing (write it DD-MM-YYYY)`); continue; } next = joiningDateText(value); }
      const was = text(current[field]), kept = field==='source:DLNUMBER' ? was.toUpperCase().replace(/[^A-Z0-9]/g,'')===next.replace(/[^A-Z0-9]/g,'') : joiningDateIso(was)===joiningDateIso(next);
      if (was) { if (!kept) ignored.push(`${labels[field]} "${value}" not changed: ${was} is on record. Change it with Update licence (RHR's OTP)`); continue; }
    }
    else if (field==='email') { if (!isEmail(value)) { ignored.push(`${labels[field]} "${value}" is not an email address`); continue; } }
    else if (field==='contact') { next = mobile(value); if (!next) { ignored.push(`${labels[field]} "${value}" is not a 10-digit mobile number`); continue; } }
    else if (field==='workingHours') { next = normalizeWorkingHours(value,allowed); if (!next) { ignored.push(`${labels[field]} "${value}" is not ${allowedText(allowed)} (Working Hour Master)`); continue; } }
    else if (field==='accommodation') { next = accommodationValue(value); if (!next) { ignored.push(`${labels[field]} "${value}" is not Camp (Non-local) or Non-Camp (Local)`); continue; } }
    else if (field==='messPlan') { next = messPlanValue(value,messMaster); if (!next) { ignored.push(`${labels[field]} "${value}" is not a plan of the Mess Master`); continue; } }
    else if (field==='weeklyOff') { next = weeklyOffValue(value); if (!next) { ignored.push(`${labels[field]} "${value}" is not a day of the week`); continue; } }
    else if (field==='joiningDate') {
      const iso = joiningDateIso(value);
      if (!iso) { ignored.push(`${labels[field]} "${value}" is not a date read without guessing (write it DD-MM-YYYY, such as 09-11-2026)`); continue; }
      if (iso > todayIst()) { ignored.push(`${labels[field]} "${value}" is after today`); continue; }
      next = joiningDateText(value);
    }
    // Import Salary Details (owner, 3 Dec 2026). Saved as Edit saves them; compared with what Employee Master shows.
    else if (field==='salaryScheme') { const code = salarySchemeCode(value.replace(/\s+salary$/i,'')); if (!code) { ignored.push(`${labels[field]} "${value}" is not HPC, NON-HPC or SITE_STAFF`); continue; } next = isSiteStaffScheme(value)?SITE_STAFF:code==='FIX'?'NON-HPC':'HPC'; }
    else if (field==='skill') { next = skillCode(value); if (!next) { ignored.push(`${labels[field]} "${value}" is not a skill category A, B, C or D`); continue; } }
    else if (field==='monthlyGrossSalary'||field==='fixedSalary') { const amount = salaryAmount(value); if (!amount) { ignored.push(`${labels[field]} "${value}" is not an amount in rupees`); continue; } next = String(amount); }
    const was = field==='accommodation' ? text(accommodationValue(current[field])) : text(current[field]);
    const unchanged = field==='workingHours' ? workingHoursNumber(was)===workingHoursNumber(next)
      : field==='contact' ? (mobile(was)||was)===next
      : field==='salaryScheme' ? salarySchemeCode(was)===salarySchemeCode(next)&&isSiteStaffScheme(was)===isSiteStaffScheme(next)
      : field==='skill' ? skillCode(was)===next
      : field==='monthlyGrossSalary'||field==='fixedSalary' ? Math.round(salaryAmount(was))===Math.round(Number(next))
      : field==='joiningDate' ? joiningDateText(was)===next
      : same(was,next);
    if (!unchanged) changes.push({field,label:labels[field],from:was,to:next});
  }
  return {changes,ignored};
}

async function access(db, profile) {
  const menus = grantedMenus(profile);
  if (!menus.has('Master Configuration') || !menus.has('Employee Master')) throw fail('Master Configuration and Employee Master access are required.', 403);
  return siteIds(db, profile);
}

/* writeJoined (service.mjs writeJoinedFromMaster): a line listed with a joined employee takes the file's JOINED_WRITES on its
   joining form, as Edit does (owner, 17 Dec 2026, "Option 1"); the joining form's salary, joining date and status cells
   are left with a note. It runs in the preview too (rolled back), so the preview says what Apply will refuse. */
/* Headings pointed by hand (owner, 23 Dec 2026, Import-Export preview point 4): one list for every login, so a site's
   heading is taught once. Read by every login that imports; changed only by a head office login (every site).
   headings: 'read', or [{heading,target}] with target an update field, 'other' (a column of its own under Other
   imported columns) or 'skip' (forget it). */
async function importHeadings(pool, profile, headings) {
  const canPoint = (await access(pool,profile))===null;
  if (Array.isArray(headings)) {
    if (!canPoint) throw fail('Only a head office login (every site) points a heading to a column.',403);
    if (!headings.length||headings.length>200) throw fail('Send 1 to 200 headings at a time.');
    const targets = new Set([OTHER_TARGET,'skip',...UPDATE_FIELDS.map(([field])=>field)]);
    const lines = headings.map(item=>{
      const heading = squash(item?.heading), key = heading.toUpperCase().replace(/[^A-Z0-9]/g,''), target = text(item?.target);
      if (!key||key.length>60||heading.length>80||heading.includes('\0')||!targets.has(target)) throw fail('Choose a column of Employee Master for each heading.');
      if (target===OTHER_TARGET&&!otherColumnKey(heading)) throw fail(`"${heading}" cannot be kept as a column of its own.`);
      return {key,heading,target};
    });
    const db = await pool.connect();
    try {
      await db.query('BEGIN');
      for (const line of lines) {
        if (line.target==='skip') await db.query('DELETE FROM hr_employee_master_headings WHERE heading_key=$1',[line.key]);
        else await db.query(`INSERT INTO hr_employee_master_headings(heading_key,heading,target,set_by) VALUES ($1,$2,$3,$4)
          ON CONFLICT (heading_key) DO UPDATE SET heading=EXCLUDED.heading,target=EXCLUDED.target,set_by=EXCLUDED.set_by,set_at=now()`,[line.key,line.heading,line.target,profile.actor]);
      }
      await db.query("INSERT INTO hr_audit (actor,action,kind,detail) VALUES ($1,'SET_IMPORT_HEADINGS','employeeMasterRegister',$2)",[profile.actor,{headings:lines}]);
      await db.query('COMMIT');
    } catch (error) { await db.query('ROLLBACK').catch(()=>{}); throw error; }
    finally { db.release(); }
  } else if (headings!=='read') throw fail('Choose the headings to remember.');
  const saved = (await pool.query('SELECT heading_key AS key,heading,target,set_by AS by FROM hr_employee_master_headings ORDER BY heading')).rows;
  return {canPoint,headings:saved};
}

export function createEmployeeMasterUpdate(pool,{writeJoined=null,mandatory=null,approve=excelApproval}={}) {
  return {
    async updateEmployeeMasterFromExcel(profile, input) {
      if (input?.headings!==undefined) return importHeadings(pool,profile,input.headings);
      const section = input?.section ?? '';
      if (!SECTIONS.has(section)) throw fail('Choose Update from Excel, Import Salary Details or Import Bank Details.');
      const extra = parseExtra(input?.extra,section), limit = input?.full===true ? Infinity : LIST_LIMIT;
      // Salary and bank files only change people already in Employee Master.
      const single = section!=='';
      // Read before the lock is taken; null (not read) leaves the list out, never a guess.
      const missingNow = mandatory ? await Promise.resolve().then(mandatory).catch(()=>null) : null, lacking = [];
      const lacks = (employeeId,name,now,changes) => {if(!missingNow||!now)return;const missing=stillMissing(now,changes);if(missing.length)lacking.push({employeeId,name,missing});};
      const scope = await access(pool, profile), apply = input?.apply === true, rows = parseRows(input?.rows, section, extra);
      const allowed = await loadWorkingHours(pool), messMaster = await loadMessMaster(pool), file = text(input?.file).slice(0,200);
      // The second bank account is taken off the row: it is no detail of the line.
      for (const row of rows) { row.second = Object.fromEntries(SECOND_KEYS.map(field=>[field,squash(row.values[field])])); for (const field of SECOND_KEYS) delete row.values[field]; }
      const db = await pool.connect();
      try {
        await db.query('BEGIN');
        if (apply) {
          await db.query("SET LOCAL lock_timeout='3s'");
          await db.query('LOCK TABLE hr_records,hr_employee_master_register IN SHARE ROW EXCLUSIVE MODE');
        }
        const siteOptions = (await db.query("SELECT id,code,name FROM hr_records WHERE kind='sites' AND status='ACTIVE' AND code=ANY($2) AND ($1::uuid[] IS NULL OR id=ANY($1)) ORDER BY name",[scope,Object.keys(SITE_NAMES)])).rows;
        const siteCode = text(input?.siteCode), site = siteOptions.find(item=>item.code===siteCode);
        if (siteCode && !site) throw fail('Select an active site within your assigned locations.',403);
        const siteName = code => SITE_NAMES[code] || code;
        const lock = apply ? ' FOR UPDATE' : '';
        const register = (await db.query(`SELECT id,name,site_code,data-'sources' AS data,data->'sources' AS sources,data->>'employeeId' AS employee_id
          FROM hr_employee_master_register WHERE ($1::uuid[] IS NULL OR site_id=ANY($1)) AND ${isEmployeeEntry}${lock}`,[scope])).rows;
        const joined = (await db.query(`SELECT e.id,e.name,e.code AS employee_id FROM hr_records e WHERE e.kind='employees' AND e.status IN ('ACTIVE','APPROVED','INACTIVE')
          AND ($1::text[] IS NULL OR e.data->>'siteId'=ANY($1::text[]))`,[scope?scope.map(String):null])).rows;
        const index = list => { const map = new Map(); for (const line of list) { const number = employeeNumber(line.employee_id); if (number) (map.get(number) || map.set(number,[]).get(number)).push(line); } return map; };
        const registerBy = index(register), joinedBy = index(joined);
        const listedWith = await joinedMatches(db,rows.flatMap(row=>(registerBy.get(row.number)||[]).length===1?[registerBy.get(row.number)[0].id]:[]));

        // Second bank accounts of the file: who holds each already (the lists, and the bank on record of the lines read).
        const secondNos = [...new Set(rows.map(row=>digits(row.second.secondAccountNo)).filter(Boolean))], secondSeen = new Set();
        const secondListed = secondNos.length ? (await db.query("SELECT person_key,account_no,employee_code,employee_name FROM hr_bank_accounts WHERE status='LISTED' AND account_no=ANY($1)",[secondNos])).rows : [];
        let holders = null;
        const holderOf = accountNo => {
          if (!holders) { holders = new Map(); for (const item of register) { const no = digits(text(reportBankDetails({...item.data,sources:item.sources}).accountNo)); if (no&&!holders.has(no)) holders.set(no,item); } }
          return holders.get(accountNo);
        };
        /** The second account of a row: null (none, or already in the employee's list), {note} (not added, why) or {account,key}. */
        const secondOf = (row,number,onRecord) => {
          if (!SECOND_KEYS.some(field=>row.second[field])) return null;
          const no = why => ({note:'Second bank account not added: '+why});
          let account;
          try { account = cleanAccount({bankName:row.second.secondBankName,accountNo:row.second.secondAccountNo,ifsc:row.second.secondIfsc,branch:row.second.secondBranch}); }
          catch (error) { return no(String(error.message).replace(/\.$/,'').replace(/^Enter the/,'enter the Second')); }
          const key = 'n:'+number;
          if (account.accountNo===digits(text(onRecord))) return no('it is the bank on record of this employee');
          if (secondListed.some(item=>item.account_no===account.accountNo&&item.person_key===key)) return null;
          const other = secondListed.find(item=>item.account_no===account.accountNo);
          if (other) return no(`this account is in the bank accounts of ${other.employee_code} ${other.employee_name}`);
          const holder = holderOf(account.accountNo);
          if (holder&&employeeNumber(holder.employee_id)!==number) return no(`this account is the bank on record of ${holder.employee_id||''} ${holder.name}`);
          if (secondSeen.has(account.accountNo)) return no('the same account is on another line of this file');
          secondSeen.add(account.accountNo);
          return {account,key};
        };
        const secondText = account => `${account.bankName} · a/c ${account.accountNo} · ${account.ifsc} · ${account.branch}`;
        const byNumber = new Map();
        for (const row of rows) (byNumber.get(row.number) || byNumber.set(row.number,[]).get(row.number)).push(row);
        const held = {twoValues:[],twoLines:[],otherSite:[],otherName:[],joined:[],notFound:[]};
        const updates = [], additions = [], ignored = [];
        const taken = site ? (await heldNumbers(db,isEmployeeEntry)).held : null;
        let unchanged = 0;
        const line = (row,detail) => ({employeeId:row.employeeId,name:row.values.name||'',sheet:row.sheet,row:row.row,detail});
        for (const [number,list] of byNumber) {
          const row = list[0], key = item => JSON.stringify(Object.entries({...item.values,...item.second}).filter(([,value])=>squash(value)).map(([field,value])=>[field,squash(value).toUpperCase()]).sort());
          if (new Set(list.map(key)).size > 1) { held.twoValues.push(line(row,list.map(item=>`${item.sheet||'row'} ${item.row}`).join(' / '))); continue; }
          const sheetSite = hrSiteCode(row.site);
          if (sheetSite && site && sheetSite!==site.code) { held.otherSite.push(line(row,`The sheet says ${row.site}; the chosen site is ${siteName(site.code)}.`)); continue; }
          const lines = registerBy.get(number) || [];
          if (!lines.length) {
            if ((joinedBy.get(number)||[]).length) { held.joined.push(line(row,'Joined through HR Pulse: edit under Corporate / HO or OB / COAL › Update Existing Employee.')); continue; }
            // Salary Details change people already in Employee Master; nobody is added from a salary file.
            if (single) { held.notFound.push(line(row,'Not in Employee Master. Add the person first (Import Excel or Update from Excel).')); continue; }
            const name = squash(row.values.name);
            if (!site || !name || taken.has(Number(number))) { held.notFound.push(line(row,!site?'Choose the site to add new employees.':!name?'A name is needed to add a new employee.':'This number is held outside your sites or reserved by a joining form.')); continue; }
            const {changes,ignored:notes} = lineChanges({}, row.values, allowed, messMaster, extra);
            const second = secondOf(row,number,changes.find(change=>change.field==='accountNo')?.to);
            if (second?.note) notes.push(second.note);
            if (notes.length) ignored.push(line(row,notes.join('; ')));
            const values = Object.fromEntries(changes.filter(change=>!change.field.startsWith('source:')).map(change=>[change.field,change.to]));
            const employeeId = 'CMLL'+number;
            additions.push({id:randomUUID(),import_key:createHash('sha256').update('employee-master-update:'+randomUUID()).digest('hex'),
              site_id:site.id,site_code:site.code,site_name:siteName(site.code),name:values.name,
              data:{department:'',designation:'',category:'',reportingTo:'',contact:'',email:'',...values,employeeId,status:'ACTIVE',
                sources:[{label:`${row.sheet||'Excel'} / Employee Master update / row ${row.row}`,fields:[['Employee ID',employeeId],...changes.map(change=>[change.label,change.to])]}]}});
            if (second?.account) Object.assign(additions[additions.length-1],{second});
            lacks(employeeId,values.name,MANDATORY_FIELDS,changes);
            taken.add(Number(number));
            continue;
          }
          if (lines.length > 1) { held.twoLines.push(line(row,lines.map(item=>`${item.name}, ${siteName(item.site_code)}`).join(' / '))); continue; }
          const target = lines[0];
          if (site && target.site_code!==site.code) { held.otherSite.push(line(row,`In Employee Master at ${siteName(target.site_code)}. A site move is an Employee Transfer.`)); continue; }
          if (sheetSite && target.site_code!==sheetSite) { held.otherSite.push(line(row,`The sheet says ${row.site}; Employee Master has ${siteName(target.site_code)}.`)); continue; }
          // A line listed with a joined employee shows the joining form's details: the file is compared with those.
          const listed = listedWith.get(String(target.id)), data = mergedData(target.data,listed);
          const shownName = listed?.data?.name || target.name;
          if (row.values.name && !samePerson(shownName,row.values.name) && !samePerson(target.name,row.values.name)) { held.otherName.push(line(row,`Employee Master: ${shownName}`)); continue; }
          // Compared with what Employee Master shows.
          const saved = {...data,sources:target.sources}, shown = employeeSourceFields(saved);
          // A merged column (employee-master-columns.mjs) is compared as the tab shows it, whichever heading holds the value.
          const mergedShown = mergeSourceValues(shown.sourceValues,saved.sourceOverrides,joiningDateText).values;
          const current = {...data,name:shownName,...reportBankDetails(saved),salaryScheme:shown.salaryScheme,skill:shown.skill,
            monthlyGrossSalary:shown.monthlyGrossSalary,fixedSalary:shown.fixedSalary,joiningDate:shown.sourceValues[JOINING_DATE_KEY]||'',
            ...Object.fromEntries(Object.keys(row.values).filter(field=>field.startsWith('source:')).map(field=>[field,mergedShown[field.slice(7)]??shown.sourceValues[field.slice(7)]??''])),
            // The licence on record, under whichever column the workbook or the joining form holds it (as dashboard-data.mjs reads it).
            ...Object.fromEntries(Object.entries(LICENCE_KEYS).filter(([field])=>field in row.values).map(([field,keys])=>[field,keys.map(key=>shown.sourceValues[key]).find(Boolean)||'']))};
          // A salary or bank file's Name only checks the person (above); it is never written.
          const {name:_name,...sectionValues} = row.values;
          const {changes,ignored:notes} = lineChanges(current,single?sectionValues:row.values,allowed,messMaster,extra);
          const locks = listed ? joinedLocks(listed.data) : {}, kept = [], joinedOffice = {};
          for (const change of changes) {
            // A bank on record is changed only under Bank accounts (30 Dec 2026): the cell is left, with a note.
            if (BANK_FIELDS.includes(change.field) && bankLockProblem(current,{[change.field]:change.to})) { notes.push(`${change.label} "${change.to}" not changed: a bank on record is changed under Bank accounts (OTP)`); continue; }
            if (locks[change.field]) { notes.push(`${change.label} "${change.to}" not changed: joined through HR Pulse. ${locks[change.field]}`); continue; }
            if (listed && JOINED_WRITES[change.field]) joinedOffice[JOINED_WRITES[change.field]]=change.to;
            kept.push(change);
          }
          const second = secondOf(row,number,kept.find(change=>change.field==='accountNo')?.to||current.accountNo);
          if (second?.note) notes.push(second.note);
          if (second?.account) kept.push({field:SECOND_CHANGE,label:'Second bank account (Inactive)',from:'',to:secondText(second.account)});
          if (notes.length) ignored.push(line(row,notes.join('; ')));
          lacks(target.employee_id,shownName,missingNow?.(target.id),kept);
          if (!kept.length) { unchanged++; continue; }
          // A heading kept as a column of its own: the column is listed from the workbooks' headings, so the line's
          // first value of it is also written as a workbook value; from then on the override alone is shown.
          const has = new Set((target.sources??[]).flatMap(source=>(source?.fields??[]).map(field=>text(field?.[0]).toUpperCase().replace(/[^A-Z0-9]/g,''))));
          const fresh = kept.filter(change=>extra[change.field]&&!has.has(change.field.slice(7))).map(change=>[change.label,change.to]);
          updates.push({id:target.id,...(fresh.length?{fresh}:{}),overrides:target.data.sourceOverrides,employeeId:target.employee_id,name:shownName,site:siteName(target.site_code),sheet:row.sheet,row:row.row,changes:kept,...(second?.account?{second}:{}),
            ...(Object.keys(joinedOffice).length?{joined:{id:listed.id,version:listed.version,office:joinedOffice}}:{})});
        }

        // The joining forms first, one savepoint each: a form that refuses a value (a department not in the Department
        // Master, a required detail emptied, a form that is not active) keeps the rest of the file going, with its reason.
        for (const update of updates.filter(item=>item.joined)) {
          await db.query('SAVEPOINT joined_form');
          try {
            if (!writeJoined) throw fail('Saving the joining form from Employee Master is not available here.',503);
            await writeJoined(db,profile,update.joined.id,update.joined.version,update.joined.office);
            await db.query('RELEASE SAVEPOINT joined_form');
          } catch (error) {
            await db.query('ROLLBACK TO SAVEPOINT joined_form');
            await db.query('RELEASE SAVEPOINT joined_form');
            if (![400,403,404,409,503].includes(error.status)) throw error;
            const refused = update.changes.filter(change=>JOINED_WRITES[change.field]);
            ignored.push({employeeId:update.employeeId,name:update.name,sheet:update.sheet,row:update.row,
              detail:`${refused.map(change=>change.label).join(', ')} not changed on the joining form: ${error.message}`});
            update.changes = update.changes.filter(change=>!JOINED_WRITES[change.field]);
            delete update.joined;
          }
        }
        for (let at = updates.length-1; at >= 0; at--) if (!updates[at].changes.length) { updates.splice(at,1); unchanged++; }

        // Lines of the chosen site the rows sent do not name: kept exactly as they are, listed so HR can check them.
        const sent = new Set(byNumber.keys());
        const notInFile = site ? register.filter(item=>item.site_code===site.code&&!sent.has(employeeNumber(item.employee_id)))
          .map(item=>({employeeId:item.employee_id||'',name:item.name,status:text(item.data?.status)})) : [];

        const approval=await approve(db,profile,input,{kind:'employee-master:'+section,updates:updates.length,added:additions,
          sites:updates.map(u=>u.site),columns:updates.flatMap(u=>u.changes.map(c=>c.label)),
          changes:updates.map(({id,employeeId,site,changes,joined})=>({id,employeeId,site,changes,joined}))});
        if (input.requestOtp) return approval;
        if (apply) {
          // The Excel line takes what the joining form did not (JOINED_WRITES went to the form above).
          const own = update => update.changes.filter(change=>change.field!==SECOND_CHANGE&&!(update.joined&&JOINED_WRITES[change.field]));
          const patchOf = update => {
            const source = own(update).filter(change=>change.field.startsWith('source:'));
            return {...Object.fromEntries(own(update).filter(change=>!change.field.startsWith('source:')).map(change=>[change.field,change.to])),
              ...(source.length?{sourceOverrides:{...update.overrides,...Object.fromEntries(source.map(change=>[change.field.slice(7),change.to]))}}:{})};
          };
          const patches = updates.filter(update=>own(update).length).map(update=>({id:update.id,patch:patchOf(update),
            ...(update.fresh?{fresh:[{label:`${file||'Excel'} / Employee Master update`,fields:update.fresh}]}:{}),
            detail:{fields:own(update).map(change=>change.field),before:Object.fromEntries(own(update).map(change=>[change.field,change.from])),
              after:Object.fromEntries(own(update).map(change=>[change.field,change.to])),source:SOURCES[section],file,sheet:update.sheet,row:update.row}}));
          for (let offset = 0; offset < patches.length; offset += 500) {
            const batch = JSON.stringify(patches.slice(offset,offset+500));
            await db.query(`UPDATE hr_employee_master_register r SET data=r.data||e.patch,name=COALESCE(e.patch->>'name',r.name),version=r.version+1
              FROM jsonb_to_recordset($1::jsonb) AS e(id uuid,patch jsonb) WHERE r.id=e.id`,[batch]);
            // The file's Joining Date replaces an Edit of the joining date saved earlier (sourceOverrides), which would otherwise still show.
            if (patches.slice(offset,offset+500).some(item=>item.patch.joiningDate)) await db.query(`UPDATE hr_employee_master_register r SET data=jsonb_set(r.data,'{sourceOverrides}',(r.data->'sourceOverrides')-$2::text[])
              FROM jsonb_to_recordset($1::jsonb) AS e(id uuid,patch jsonb) WHERE r.id=e.id AND e.patch ? 'joiningDate' AND jsonb_typeof(r.data->'sourceOverrides')='object'`,[batch,JOINING_DATE_KEYS]);
            if (patches.slice(offset,offset+500).some(item=>item.fresh)) await db.query(`UPDATE hr_employee_master_register r SET data=jsonb_set(r.data,'{sources}',COALESCE(r.data->'sources','[]'::jsonb)||e.fresh)
              FROM jsonb_to_recordset($1::jsonb) AS e(id uuid,fresh jsonb) WHERE r.id=e.id AND e.fresh IS NOT NULL`,[batch]);
            await db.query(`INSERT INTO hr_audit (actor,action,kind,record_id,detail) SELECT $2,'UPDATE','employeeMasterRegister',e.id,e.detail
              FROM jsonb_to_recordset($1::jsonb) AS e(id uuid,detail jsonb)`,[batch,profile.actor]);
          }
          for (let offset = 0; offset < additions.length; offset += 500) {
            await db.query(`INSERT INTO hr_employee_master_register(id,import_key,site_id,site_code,site_name,name,data,created_by)
              SELECT e.id,e.import_key,e.site_id,e.site_code,e.site_name,e.name,e.data,$2
              FROM jsonb_to_recordset($1::jsonb) AS e(id uuid,import_key text,site_id uuid,site_code text,site_name text,name text,data jsonb)`,
              [JSON.stringify(additions.slice(offset,offset+500)),profile.actor]);
          }
          // The second bank accounts: into Bank accounts as Inactive. The account no. is never in the audit.
          const seconds = [...updates.filter(update=>update.second&&update.changes.some(change=>change.field===SECOND_CHANGE)).map(update=>({...update.second,person:update.id,code:update.employeeId||'',name:update.name,site:update.site})),
            ...additions.filter(item=>item.second).map(item=>({...item.second,person:item.id,code:item.data.employeeId,name:item.name,site:item.site_name}))];
          for (const one of seconds) {
            const id = randomUUID();
            await db.query(`INSERT INTO hr_bank_accounts(id,person_key,person_id,employee_code,employee_name,bank_name,account_no,ifsc,branch,origin,added_by,added_name,approval)
              VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,'IMPORT',$10,$11,$12)`,[id,one.key,one.person,one.code,one.name,one.account.bankName,one.account.accountNo,one.account.ifsc,one.account.branch,
              profile.actor,text(profile.name).slice(0,80),JSON.stringify({import:{file}})]);
            await db.query("INSERT INTO hr_audit (actor,action,kind,record_id,detail) VALUES ($1,'BANK_ACCOUNT_ADDED','bankAccounts',$2,$3)",
              [profile.actor,id,{code:one.code,name:one.name,site:one.site,bank:one.account.bankName,account:maskAccount(one.account.accountNo),branch:one.account.branch,source:SOURCES[section],file}]);
          }
          if (updates.length || additions.length) {
            await db.query("INSERT INTO hr_audit (actor,action,kind,detail) VALUES ($1,'EXCEL_UPDATE','employeeMasterRegister',$2)",
              [profile.actor,{file,section:{'':'',salary:'Salary Details',bank:'Bank Details'}[section],siteCode:site?.code||'',updated:updates.length,added:additions.length,same:unchanged,secondAccounts:seconds.length,
                held:Object.fromEntries(Object.entries(held).map(([key,list])=>[key,list.length])),ignoredValues:ignored.length,notInFile:notInFile.length}]);
          }
          await db.query('COMMIT');
          // A new column shows at once, not after the ten minutes the column names are kept.
          if (Object.keys(extra).length) forgetEmployeeRegisterLabels(pool);
        } else await db.query('ROLLBACK');

        const fieldCounts = {};
        for (const update of updates) for (const change of update.changes) fieldCounts[change.field]=(fieldCounts[change.field]||0)+1;
        return {...approval,applied:apply,rows:rows.length,people:byNumber.size,duplicates:rows.length-byNumber.size,updated:updates.length,added:additions.length,same:unchanged,
          fieldCounts,secondAccounts:updates.filter(update=>update.changes.some(change=>change.field===SECOND_CHANGE)).length+additions.filter(item=>item.second).length,
          updatedList:updates.slice(0,limit).map(({id:_,overrides:__,fresh:___,second:____,joined,...update})=>({...update,...(joined?{joiningForm:true}:{})})),
          addedList:additions.slice(0,limit).map(item=>({employeeId:item.data.employeeId,name:item.name,site:item.site_name,department:item.data.department,designation:item.data.designation})),
          held:Object.fromEntries(Object.entries(held).map(([key,list])=>[key,list.length])),lists:Object.fromEntries(Object.entries(held).map(([key,list])=>[key,list.slice(0,limit)])),
          ignored:ignored.length,ignoredList:ignored.slice(0,limit),notInFile:notInFile.length,notInFileList:notInFile.slice(0,LIST_LIMIT),
          siteOptions:siteOptions.map(item=>({code:item.code,label:siteName(item.code)})),listLimit:LIST_LIMIT,
          newIds:additions.map(item=>item.data.employeeId),
          // Listed only; absent when the people could not be read.
          ...(missingNow?{mandatory:lacking.length,mandatoryList:lacking.slice(0,limit)}:{})};
      } catch (error) {
        await db.query('ROLLBACK').catch(()=>{});
        if (error.code==='55P03') throw fail('Employee Master is being updated. Please preview the file again and retry.',409);
        throw error;
      } finally {
        db.release();
      }
    },
  };
}
