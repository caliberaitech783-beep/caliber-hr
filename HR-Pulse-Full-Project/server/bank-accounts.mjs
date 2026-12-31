/* Bank accounts of an employee: several accounts, one Active for salary, salary shown bank wise.

   Owner, 30 December 2026: "if user has abc bank in his master and his salary was credited for 4 months on the given bank,
   than if bank is changed it should have the option to make changes of new bank and the old bank also should be there, but
   it should be inactive and new bank should be active ... all salry made in old bank and new bank should reflect it as per
   the bank"; then "can u give me the multiple bank accounts of single user and in that which is active and inactive to make
   the salary?". Shown docs/Bank-Accounts-Preview.html (sample people) with the points and a suggested answer each: "Yes,
   build it. Build the accounts list with all suggested answers as shown".

     GET  bank-accounts?person=<id>                   → the accounts, which is Active, the request waiting for an OTP
     GET  bank-accounts?person=<id>&file=<account id> → the passbook kept with an account
     GET  bank-accounts?person=<id>&salary=1          → Salary by bank: each month under the account it was credited to
     GET  bank-accounts?waiting=1                     → the waiting list of the login's sites, and the OTPs that are out
     GET  bank-accounts?request=<id>                  → the passbook of a change in the waiting list
     GET  bank-accounts?figures=1                     → {none, saved}: no bank for salary (as Salary check), saved with an OTP this India month
     GET  bank-accounts?check=1                       → Salary check: whose bank is ready, waits, or is missing, site by site
     GET  bank-accounts?employees=1&site=             → the employees behind the report's Employees figure (no site: every site)
     GET  bank-accounts?report=1[&from=&to=]          → Bank update report: every change entered, waiting, sent back and saved
     POST bank-accounts {action:'add',person,bankName,accountNo,ifsc,branch,file,use:'salary'|'record',reason[,send:true]}
     POST bank-accounts {action:'activate',person,account,reason[,send:true]}     → both are kept in the waiting list
     POST bank-accounts {action:'send',ids} | {action:'resend',batch} | {action:'verify',batch,otp} | {action:'cancel',batch}
     POST bank-accounts {action:'back',ids,reason} (the RHR) | {action:'drop',id}
     POST bank-accounts {action:'remove',person,account,reason}                   → an account never used for salary
     joiningBankAccounts()  (every minute, index.mjs) → the second account of a joining form, Inactive, once the employee is Active

   Owner, 31 December 2026, with the Bank accounts window on the screen: "a single bulk OTP should be gone to the all updated
   bank account peoples. So make a separate waiting list for those also", then "the otp should be directly go to RHR ... also i
   want the detailed report for this bank updation". Shown docs/Bank-Accounts-Bulk-OTP-Preview.html with 16 points and a
   suggested answer each: "Yes, build it. Build it in both, with all 16 suggested answers". The Site HR's OTP is gone.

   The rules:
   1. One Active only. The Active account is the bank on the Employee Master itself (where Bank Details, payroll and the
      feed to Pulse-II read it); this list never keeps a second copy of "which is Active". Every other account is Inactive.
   2. Every change waits in the bank accounts' own waiting list (one a person; a newer one takes its place) and is saved only by
      the RHR's OTP: one OTP for each RHR (personFormRhr), any number of ticked employees. Nobody else gives an OTP. "Use this
      account for salary" adds the account and makes it Active in one step. At the OTP each employee is checked again on a
      savepoint: one that cannot be saved is named and stays in the list with the reason, the rest are saved. The Directors get
      one message for a list.
   3. An account that was ever Active is never removed and never edited. One never used can be removed, with a reason.
   4. An account another employee holds is refused.
   5. The bank on record before this list, or changed by a route outside it, is taken into the list by itself when the
      list is opened (sync), so the history can never miss the bank the salary goes to.
   6. From which month: the new account is used until the Director approves the sheet, so the month said is the first one not
      approved for the person (read from Pulse-II at the OTP); when Pulse-II cannot be read it is not said. HR does not choose it.
   Who: a login that may edit Employee Master, for a person at a site of the login (as the employee form). Never in a purge. */
import {createHash, randomInt, randomUUID} from 'node:crypto';
import {siteIds} from './scope.mjs';
import {siteDisplayName} from './site-names.mjs';
import {loadPeople, employeeNumber} from './dashboard-data.mjs';
import {shotOf} from './licence-verify.mjs';
import {mayEditPerson, personFormRhr, STAGE_RHR, STAGE_BACK} from './person-form.mjs';
import {SITE_STAFF_DIRECTORS} from './site-staff-routing.mjs';
import {SITE_NAMES} from './mis-site-move.mjs';
import {queueTelegram} from './telegram.mjs';
import {SECOND_BANK, SECOND_BANK_PROOF} from './joining-required.mjs';

const fail = (message, status = 400) => { throw Object.assign(new Error(message), {status}); };
const text = value => String(value ?? '').replace(/\s+/g, ' ').trim();
const norm = value => String(value ?? '').trim().toLowerCase();
const word = value => text(value).toUpperCase();
const digits = value => String(value ?? '').replace(/[\s-]/g, '').toUpperCase();
const UUID = /^[0-9a-f-]{36}$/i;
export const BANK_OTP_MINUTES = 60, BANK_OTP_TRIES = 5, BANK_OTP_RESEND_SECONDS = 60;
/* Pulse-II's saved sheets are read from here on (the first month it has), six months back at most. */
export const BANK_SHEETS_FROM = '2026-11', BANK_SHEET_MONTHS = 6;
const SCHEMES = ['HPC', 'FIX'];
/* The report reads this many saved changes and this many requests at most, newest first. */
export const BANK_REPORT_MAX = 5000;
/* The Directors' summary names this many employees; the rest are counted. */
const DIRECTORS_NAMES = 20;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const monthLabel = month => /^\d{4}-\d{2}$/.test(month || '') ? `${MONTHS[Number(month.slice(5)) - 1]} ${month.slice(0, 4)}` : '';
export const nextMonth = month => { const [y, m] = month.split('-').map(Number); return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`; };
const prevMonth = month => { const [y, m] = month.split('-').map(Number); return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`; };
export const maskAccount = value => { const v = digits(value); return v ? '••••' + v.slice(-4) : '(blank)'; };
const otpHash = (id, otp) => createHash('sha256').update('bank-accounts:' + id + ':' + otp).digest('hex');
const PASSBOOK = {missing: 'Upload the first page of the passbook, or a cancelled cheque, of this account.', big: 'The passbook file is larger than 2 MB. Take the photo again at a lower size.', kind: 'The passbook', fallback: 'bank-passbook'};
const REASONS_MIN = 5, REASONS_MAX = 200;

/** A typed account, cleaned as the employee form cleans its bank boxes; refuses what cannot be kept. */
export function cleanAccount(input) {
  const bankName = text(input?.bankName), accountNo = digits(input?.accountNo), ifsc = digits(input?.ifsc), branch = text(input?.branch);
  if (bankName.length < 3 || bankName.length > 120) fail('Enter the bank name.');
  if (!/^\d{9,18}$/.test(accountNo)) fail('Account no. is 9 to 18 digits.');
  if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc)) fail('IFSC is 11 characters and its 5th is a zero, e.g. SBIN0001234.');
  if (branch.length < 2 || branch.length > 120) fail('Enter the branch.');
  return {bankName, accountNo, ifsc, branch};
}
/** Is this kept account the bank given ({bankName, ifscCode, branch, accountNo})? */
const sameBank = (row, bank) => digits(row.account_no) === digits(bank.accountNo) && word(row.ifsc) === word(bank.ifscCode) && word(row.bank_name) === word(bank.bankName) && word(row.branch) === word(bank.branch);
/** The same account with boxes the list holds blank (a branch filled later on the form): the row to complete, not a new account. */
const fillsBank = (row, bank) => digits(row.account_no) === digits(bank.accountNo)
  && [[row.ifsc, bank.ifscCode], [row.bank_name, bank.bankName], [row.branch, bank.branch]].every(([kept, now]) => !word(kept) || word(kept) === word(now));

/** The month a period counts from: its own, else (a bank found on record) the month it was found; the first is from the start. */
export function periodsWithMonths(periods, monthOf) {
  return periods.map((period, index) => ({...period, effective: period.from_month || (index === 0 ? '0000-00' : monthOf(period.set_at))}));
}
/** The account a month's salary went to by the list: the last period that counts from that month or before. */
export function accountAt(periods, month) {
  let id = null;
  for (const period of periods) if (period.effective <= month) id = period.account_id;
  return id;
}

/** The first month whose salary goes to a newly approved account: the earliest saved sheet of the person the Director has not
    approved, else the month after the last approved one. months: [{month, approved}]; '' when the person is on no saved sheet. */
export function salaryStart(months) {
  const open = months.filter(one => !one.approved).map(one => one.month).sort()[0];
  if (open) return open;
  const last = months.map(one => one.month).sort().pop();
  return last ? nextMonth(last) : '';
}
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const oldWords = old => old?.accountNo ? `${old.bankName} ${maskAccount(old.accountNo)}` : 'No bank on record';
/** The OTP message of a list, in parts when long, the OTP in the last. Account numbers by their last 4 digits only. */
export function bankOtpMessages({rows, otp, requestedBy, max = 3800}) {
  const blocks = [`🏦 Bank accounts: your OTP is needed\n${plural(rows.length, 'employee')} · asked by ${requestedBy}\n`,
    ...rows.map((row, i) => [`${i + 1}. ${row.employee_code} · ${row.employee_name}`, `   ${row.site_name}`, `   ${oldWords(row.detail.old)} → ${row.detail.bankName} ${maskAccount(row.detail.accountNo)} · ${row.detail.branch}`,
      `   ${row.detail.salary ? `⚠ For salary · ${row.detail.reason}` : 'Only kept as Inactive: no salary moves'} · entered by ${row.requested_name || row.requested_by}`].join('\n')),
    `\nOTP: ${otp}\nValid for ${BANK_OTP_MINUTES / 60} hour. Tell the OTP only if the list is right. Nothing changes in the Employee Master until it is entered in HR Pulse.`];
  const parts = []; let part = '';
  for (const block of blocks) { if (part && (part + '\n' + block).length > max) { parts.push(part); part = block; } else part = part ? part + '\n' + block : block; }
  parts.push(part);
  return parts.length > 1 ? parts.map((one, i) => `${one}\n\n(part ${i + 1} of ${parts.length})`) : parts;
}

/** deps: now(), people() → loadPeople's answer, form {writeBank, bankOf} (person-form.mjs), saved() after the Employee Master
    changed, sheet(site, month, scheme) → Pulse-II's saved sheet (sheet-payslips.mjs sheetOf), banks() → the bank Pulse-II is given of every
    number (mis-salary-details.mjs banksSent), received() → what Pulse-II's salary master took of the approved ones, notify(db,key,usernames,message). */
export function createBankAccounts(pool, {now = () => Date.now(), people = () => loadPeople(pool), form, saved = () => {}, sheet = null, banks = null, received = null, log = console.error,
  notify = (db, key, usernames, message) => queueTelegram(db, key, usernames, message, 'mt')} = {}) {
  const india = at => new Date(new Date(at).getTime() + 19_800_000).toISOString();
  const showTime = at => { const t = india(at); return `${t.slice(8, 10)}-${t.slice(5, 7)}-${t.slice(0, 4)}, ${t.slice(11, 16)}`; };
  const monthOf = at => india(at).slice(0, 7);
  const actorOf = profile => norm(profile.actor);
  const nameOf = profile => String(profile.name || profile.actor || '').trim().slice(0, 80);
  const keyOf = person => person.number ? 'n:' + person.number : 'id:' + person.id;
  const audit = (db, actor, action, id, detail) => db.query('INSERT INTO hr_audit(actor,action,kind,record_id,detail) VALUES($1,$2,$3,$4,$5)', [actor, action, 'bankAccounts', id, detail]);
  async function tx(fn) {
    const db = await pool.connect();
    try { await db.query('BEGIN'); const out = await fn(db); await db.query('COMMIT'); return out; }
    catch (error) { await db.query('ROLLBACK').catch(() => {}); throw error; }
    finally { db.release(); }
  }
  const lock = (db, key) => db.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['bank-accounts:' + key]);
  // Many persons are locked in one order, before any row of the list, so that two actions never wait for each other.
  const lockAll = async (db, keys) => { for (const key of [...new Set(keys)].sort()) await lock(db, key); };
  const editor = profile => { if (!mayEditPerson(profile)) fail('Edit on Employee Master is needed for the bank accounts.', 403); };
  const placeOf = (base, person) => { const site = base.sites.find(one => one.id === person.siteId); return {site, siteName: siteDisplayName(site?.name || person.site || 'Unassigned', site?.code || '')}; };
  const isRhrOf = (profile, siteCode) => personFormRhr(siteCode || '').some(r => norm(r.username) === actorOf(profile));
  /** Another current employee whose bank on the Employee Master is this account, or null. */
  const holderOf = (base, person, accountNo) => (base.people || []).find(one => one.id !== person.id && !one.gone && keyOf(one) !== keyOf(person) && digits(one.accountNo) === accountNo) || null;
  async function personOf(profile, id) {
    if (!mayEditPerson(profile)) fail('Edit on Employee Master is needed to open the bank accounts.', 403);
    const base = await people(), person = base.byId.get(String(id || ''));
    if (!person) fail('This employee is not on the Employee Master any more.', 404);
    const ids = await siteIds(pool, profile);
    if (ids !== null && !ids.map(String).includes(String(person.siteId))) fail('This employee is not at a site assigned to your login.', 403);
    return {person, ...placeOf(base, person), base};
  }
  const COLS = `id::text AS id,person_key,bank_name,account_no,ifsc,branch,origin,(file_data IS NOT NULL) AS has_file,file_name,added_by,added_name,added_at,approval`;

  /* Rule 5: the bank on the Employee Master is in the list, and the list's last period is that account. Inside a
     transaction that holds the person's lock. → {bank, rows, periods, active} */
  async function sync(db, person) {
    const key = keyOf(person), bank = await form.bankOf(db, person);
    const rows = (await db.query(`SELECT ${COLS} FROM hr_bank_accounts WHERE person_key=$1 AND status='LISTED' ORDER BY added_at,seq`, [key])).rows;
    let active = null;
    if (digits(bank.accountNo)) {
      active = rows.find(row => sameBank(row, bank)) || null;
      const fill = active ? null : rows.find(row => fillsBank(row, bank));
      if (fill) {
        await db.query('UPDATE hr_bank_accounts SET bank_name=$2,ifsc=$3,branch=$4 WHERE id=$1', [fill.id, text(bank.bankName), digits(bank.ifscCode), text(bank.branch)]);
        Object.assign(fill, {bank_name: text(bank.bankName), ifsc: digits(bank.ifscCode), branch: text(bank.branch)});
        active = fill;
      }
      if (!active) {
        const id = randomUUID(), at = new Date(now());
        await db.query(`INSERT INTO hr_bank_accounts(id,person_key,person_id,employee_code,employee_name,bank_name,account_no,ifsc,branch,origin,added_by,added_name,added_at)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,'RECORD','system','',$10)`, [id, key, person.id, person.code || '', person.name || '', text(bank.bankName), digits(bank.accountNo), digits(bank.ifscCode), text(bank.branch), at]);
        active = {id, person_key: key, bank_name: text(bank.bankName), account_no: digits(bank.accountNo), ifsc: digits(bank.ifscCode), branch: text(bank.branch), origin: 'RECORD', has_file: false, file_name: null, added_by: 'system', added_name: '', added_at: at, approval: {}};
        rows.push(active);
      }
      const last = (await db.query('SELECT account_id::text AS account_id FROM hr_bank_account_periods WHERE person_key=$1 ORDER BY seq DESC LIMIT 1', [key])).rows[0];
      if (!last || last.account_id !== active.id)
        await db.query(`INSERT INTO hr_bank_account_periods(id,person_key,account_id,from_month,reason,set_by,set_name,set_at) VALUES($1,$2,$3,'',$4,'system','',$5)`,
          [randomUUID(), key, active.id, last ? 'Found on the Employee Master (changed outside Bank accounts)' : 'On record before Bank accounts', new Date(now())]);
    }
    const periods = (await db.query('SELECT account_id::text AS account_id,from_month,reason,set_by,set_name,set_at,approval FROM hr_bank_account_periods WHERE person_key=$1 ORDER BY seq', [key])).rows;
    return {bank, rows, periods: periodsWithMonths(periods, monthOf), active};
  }

  /* Pulse-II's saved sheets, kept 5 minutes: a site's sheet is one read for everybody of the site. */
  const kept = new Map();
  function sheetKept(site, month, scheme, keepMs) {
    const key = site + '|' + month + '|' + scheme, at = now(), hit = kept.get(key);
    if (hit && at - hit.at < keepMs) return hit.value;
    const value = Promise.resolve().then(() => sheet(site, month, scheme));
    kept.set(key, {at, value});
    value.catch(() => kept.delete(key));
    return value;
  }
  const window = () => {
    const out = []; let month = monthOf(now());
    for (let i = 0; i < BANK_SHEET_MONTHS && month >= BANK_SHEETS_FROM; i++, month = prevMonth(month)) out.unshift(month);
    return out;
  };
  /** The months the person is on a saved sheet of the site: {read, months:[{month, scheme, net, approved, accountNo}]}. No database connection is held. */
  async function paidMonths(person, site, keepMs = 300_000) {
    const name = SITE_NAMES[site?.code] || site?.name, number = employeeNumber(person.number || person.code), months = [];
    if (!sheet || !name || !number) return {read: false, months};
    let read = true;
    for (const month of window()) for (const scheme of SCHEMES) {
      try {
        const got = await sheetKept(name, month, scheme, keepMs);
        if (!got?.run) continue;
        const line = (Array.isArray(got.lines) ? got.lines : []).find(one => employeeNumber(one.number || one.employeeId) === number);
        if (line) months.push({month, scheme, net: Math.round((Number(line.toPay ?? line.net) || 0) * 100) / 100, approved: got.run.status === 'approved', accountNo: digits(line.accountNo)});
      } catch (error) { read = false; if (!error.status) log('Bank accounts: salary sheet ' + name + ' ' + month + ': ' + error.message); }
    }
    return {read, months};
  }

  /* The change of a person that waits, with the OTP list it is in, or null. */
  const waitingOf = async (db, key) => (await db.query(`SELECT ${WAIT_COLS} FROM hr_bank_account_requests r LEFT JOIN hr_bank_account_batches b ON b.id=r.batch_id WHERE r.person_key=$1 AND r.status='WAITING' ORDER BY r.requested_at DESC LIMIT 1`, [key])).rows[0] || null;
  const WAIT_COLS = `r.id::text AS id,r.person_key,r.person_id,r.employee_code,r.employee_name,r.site_id,r.site_code,r.site_name,r.kind,r.detail,r.file_name,(r.file_data IS NOT NULL) AS has_file,r.stage,r.note,r.requested_by,r.requested_name,r.requested_at,
    b.id::text AS batch_id,b.status AS batch_status,b.expires_at AS batch_expires,b.requested_at AS batch_at,b.wrong AS batch_wrong,b.rhr AS batch_rhr,b.requested_by AS batch_by,b.requested_name AS batch_name,
    (SELECT count(*)::int FROM hr_bank_account_requests o WHERE o.batch_id=r.batch_id AND o.status='WAITING') AS batch_people`;
  const liveBatch = row => Boolean(row.batch_id) && row.batch_status === 'PENDING' && new Date(row.batch_expires).getTime() > now();
  /** RHR: waits for its OTP to be sent; SENT: in a list whose OTP is out; BACK: sent back by the RHR. */
  const stateOf = row => row.stage === STAGE_BACK ? 'BACK' : liveBatch(row) ? 'SENT' : 'RHR';
  const batchView = (row, profile) => liveBatch(row) ? {id: row.batch_id, sentTo: (row.batch_rhr || []).map(r => r.name), count: row.batch_people, expires: new Date(row.batch_expires).toISOString(), at: showTime(row.batch_at),
    triesLeft: Math.max(0, BANK_OTP_TRIES - row.batch_wrong), requestedBy: row.batch_name || row.batch_by, mine: actorOf(profile) === norm(row.batch_by) || (row.batch_rhr || []).some(r => norm(r.username) === actorOf(profile))} : null;
  const changeView = (row, profile) => ({id: row.id, kind: row.kind, state: stateOf(row), note: row.note || '', salary: row.kind === 'ACTIVATE' || Boolean(row.detail.salary), reason: row.detail.reason || '', bankName: row.detail.bankName || '', accountNo: row.detail.accountNo || '',
    ifsc: row.detail.ifsc || '', branch: row.detail.branch || '', file: Boolean(row.has_file || row.detail.fileOf), by: row.requested_name || row.requested_by, at: showTime(row.requested_at), batch: batchView(row, profile)});

  function view(profile, {person, site, siteName}, state, waiting) {
    const used = new Map();
    state.periods.forEach((period, index) => {
      const next = state.periods[index + 1];
      used.set(period.account_id, [...(used.get(period.account_id) || []), {from: period.from_month ? monthLabel(period.from_month) : index === 0 ? '' : monthLabel(period.effective),
        to: next ? (next.from_month ? monthLabel(prevMonth(next.from_month)) : monthLabel(next.effective)) : '', known: Boolean(period.from_month), reason: period.reason,
        by: period.set_by === 'system' ? '' : period.set_name || period.set_by, at: showTime(period.set_at)}]);
    });
    return {person: {id: person.id, code: person.code, name: person.name, site: siteName, gone: Boolean(person.gone)}, minutes: BANK_OTP_MINUTES,
      rhr: personFormRhr(site?.code || '').map(r => r.name), payroll: (profile.permissions?.hrDesktopAccess || []).includes('Payroll Management'),
      accounts: state.rows.map(row => ({id: row.id, bankName: row.bank_name, accountNo: row.account_no, ifsc: row.ifsc, branch: row.branch, active: row.id === state.active?.id,
        used: used.get(row.id) || [], file: Boolean(row.has_file), fileName: row.file_name || '', origin: row.origin,
        addedBy: row.origin === 'RECORD' ? 'On record' : row.origin === 'JOINING' ? `Joining form (${row.added_by})` : row.origin === 'IMPORT' ? `Excel import (${row.added_name || row.added_by})` : row.added_name || row.added_by, at: showTime(row.added_at),
        approvedBy: [row.approval?.siteHr?.name, row.approval?.rhr?.name].filter(Boolean)})),
      pending: waiting ? changeView(waiting, profile) : null};
  }

  /* The waiting list (owner, 31 Dec 2026: "make a separate waiting list for those also"): the changes of the login's sites, and
     for an RHR those of the sites whose OTP is theirs, with the OTP lists that are out. */
  const seesSite = async profile => { const ids = await siteIds(pool, profile), mine = ids === null ? null : new Set(ids.map(String)); return row => mine === null || mine.has(String(row.site_id)) || isRhrOf(profile, row.site_code); };
  async function waiting(profile) {
    editor(profile);
    const sees = await seesSite(profile), rows = (await pool.query(`SELECT ${WAIT_COLS} FROM hr_bank_account_requests r LEFT JOIN hr_bank_account_batches b ON b.id=r.batch_id WHERE r.status='WAITING' ORDER BY r.requested_at,r.employee_name,r.id`)).rows.filter(sees);
    const batches = new Map();
    for (const row of rows) { const one = batchView(row, profile); if (one) batches.set(one.id, one); }
    return {rows: rows.map(row => ({...changeView(row, profile), person: row.person_id, code: row.employee_code, name: row.employee_name, site: row.site_name, rhr: personFormRhr(row.site_code).map(r => r.name),
      old: row.detail.old || null, mayReturn: isRhrOf(profile, row.site_code)})), batches: [...batches.values()], minutes: BANK_OTP_MINUTES};
  }
  /** The passbook of a change that waits: its own, or the one kept with the account to be made Active. */
  async function requestFile(profile, id) {
    editor(profile);
    if (!UUID.test(String(id))) fail('This change is not known.', 404);
    const row = (await pool.query('SELECT site_id,site_code,detail,mime,file_name,file_data FROM hr_bank_account_requests WHERE id=$1', [id])).rows[0];
    if (!row) fail('This change is not known.', 404);
    if (!(await seesSite(profile))(row)) fail('This employee is not at a site assigned to your login.', 403);
    const file = row.file_data ? row : UUID.test(String(row.detail?.account || '')) ? (await pool.query('SELECT mime,file_name,file_data FROM hr_bank_accounts WHERE id=$1', [row.detail.account])).rows[0] : null;
    if (!file?.file_data) fail('No passbook was uploaded with this account.', 404);
    return {mime: file.mime, name: file.file_name, data: Buffer.from(file.file_data).toString('base64')};
  }

  /* Salary check: whose salary has a bank, before the sheet is generated. "Ready" is the bank Pulse-II is really given
     (mis-salary-details.mjs), so an account without a right IFSC, or two accounts on one number, is named here too. */
  async function salaryCheck(profile) {
    editor(profile);
    const [base, ids] = [await people(), await siteIds(pool, profile)], sent = await banks();
    const mine = ids === null ? null : new Set(ids.map(String));
    const held = new Map((await pool.query(`SELECT ${WAIT_COLS} FROM hr_bank_account_requests r LEFT JOIN hr_bank_account_batches b ON b.id=r.batch_id WHERE r.status='WAITING'`)).rows.map(row => [row.person_key, row]));
    const sites = new Map(), list = [];
    for (const person of base.people || []) {
      if (person.gone || (mine && !mine.has(String(person.siteId)))) continue;
      const {site, siteName} = placeOf(base, person);
      if (!sites.has(siteName)) sites.set(siteName, {site: siteName, rhr: personFormRhr(site?.code || '').map(r => r.name).join(' / '), employees: 0, ready: 0, waiting: 0, none: 0});
      const at = sites.get(siteName), row = held.get(keyOf(person)), salary = row && (row.kind === 'ACTIVATE' || row.detail.salary), ready = Boolean(person.number && sent.banks.has(person.number));
      at.employees++;
      if (ready && !salary) { at.ready++; continue; }
      at[salary ? 'waiting' : 'none']++;
      const state = salary ? stateOf(row) : '';
      const wrong = salary ? (ready ? 'New bank not approved yet. Salary would go to the old account.' : 'First bank not approved yet. The salary would go on hold.')
        : !person.number ? 'The Employee ID is not a number, so no bank reaches Salary Processing.'
        : sent.ambiguous.has(person.number) ? 'Two Employee Master lines of this number hold different accounts, so no bank reaches Salary Processing.'
        : digits(person.accountNo) ? 'The account no. or the IFSC on record is missing or not valid. The salary would go on hold.' : 'No bank on record. The salary would go on hold.';
      const todo = salary ? (state === 'BACK' ? 'Correct it and send it again: ' + row.note : state === 'SENT' ? 'Enter the RHR\'s OTP' : row.note ? 'Not saved: ' + row.note : 'Send the OTP from the waiting list')
        : !person.number ? 'Correct the Employee ID in Employee Master' : sent.ambiguous.has(person.number) ? 'Correct the extra line in Employee Master' : digits(person.accountNo) ? 'Add the right account under Bank accounts' : 'Add the bank account';
      list.push({person: person.id, code: person.code, name: person.name, site: siteName, designation: person.designation || '', kind: salary ? 'waiting' : 'none', wrong, todo});
    }
    const byName = (a, b) => a.site.localeCompare(b.site) || a.name.localeCompare(b.name);
    return {sites: [...sites.values()].sort((a, b) => a.site.localeCompare(b.site)), people: list.sort(byName), at: showTime(now())};
  }

  /* The people behind the Employees figure of the Bank update report: the same people the report counts, by the site's shown name. */
  async function employees(profile, params) {
    editor(profile);
    const [base, ids] = [await people(), await siteIds(pool, profile)], mine = ids === null ? null : new Set(ids.map(String)), only = String(params.get('site') || '');
    const list = (base.people || []).filter(person => !person.gone && (!mine || mine.has(String(person.siteId))))
      .map(person => ({person: person.id, code: person.code, name: person.name, site: placeOf(base, person).siteName, designation: person.designation || '', accountNo: person.accountNo || ''}))
      .filter(one => !only || one.site === only);
    return {people: list.sort((a, b) => a.site.localeCompare(b.site) || a.name.localeCompare(b.name))};
  }

  /* The two figures of the frozen bank box that the waiting list does not hold (owner, 31 Dec 2026; OtpPin.tsx). */
  async function figures(profile) {
    const none = (await salaryCheck(profile)).sites.reduce((sum, one) => sum + one.none, 0), ids = await siteIds(pool, profile), mine = ids === null ? null : new Set(ids.map(String));
    const done = (await pool.query(`SELECT DISTINCT person_key,site_id FROM hr_bank_account_requests WHERE status='DONE' AND done_at>=$1`, [india(now()).slice(0, 7) + '-01 00:00:00+05:30'])).rows;
    return {none, saved: new Set(done.filter(row => mine === null || mine.has(String(row.site_id))).map(row => row.person_key)).size};
  }

  /* Bank update report: one line for every change entered, whatever became of it, and every employee with no bank. Saved
     salary changes are read from the periods, so a bank changed by another road (found when the window was opened) is there too;
     the bank that was on record before the list is no change. The dates are the India day a change was entered. */
  async function report(profile, params) {
    editor(profile);
    const from = String(params.get('from') || ''), to = String(params.get('to') || '');
    if ((from && !DAY.test(from)) || (to && !DAY.test(to)) || (from && to && from > to)) fail('Choose the dates again: From is on or before To.');
    const [base, ids] = [await people(), await siteIds(pool, profile)], mine = ids === null ? null : new Set(ids.map(String));
    const took = received ? await received().then(rows => ({rows}), error => { log('Bank update report: Salary Processing: ' + error.message); return {rows: null}; }) : {rows: null};
    const byKey = new Map();
    for (const person of base.people || []) { const key = keyOf(person), had = byKey.get(key); if (!had || (had.gone && !person.gone)) byKey.set(key, person); }
    const since = from ? from + ' 00:00:00+05:30' : null, day = at => india(at).slice(0, 10), inDates = at => (!from || day(at) >= from) && (!to || day(at) <= to);
    // A change is entered before it is saved, so "saved on or after From" never leaves one out; the day itself is compared below.
    const saved = (await pool.query(`SELECT c.*, n.bank_name, n.account_no, n.ifsc, n.branch, (n.file_data IS NOT NULL) AS has_file, n.employee_code, n.employee_name,
        o.bank_name AS old_bank, o.account_no AS old_account, o.ifsc AS old_ifsc, o.branch AS old_branch, q.requested_at, q.otp_at
      FROM (SELECT id::text AS id, seq, person_key, account_id, from_month, reason, set_by, set_name, set_at, approval, request_id,
          lag(account_id) OVER (PARTITION BY person_key ORDER BY seq) AS old_id, lead(seq) OVER (PARTITION BY person_key ORDER BY seq) AS next_seq FROM hr_bank_account_periods) c
        JOIN hr_bank_accounts n ON n.id=c.account_id LEFT JOIN hr_bank_accounts o ON o.id=c.old_id LEFT JOIN hr_bank_account_requests q ON q.id=c.request_id
      WHERE (c.old_id IS NOT NULL OR c.set_by<>'system') AND ($1::timestamptz IS NULL OR c.set_at>=$1) ORDER BY c.set_at DESC, c.seq DESC LIMIT $2`, [since, BANK_REPORT_MAX + 1])).rows;
    const other = (await pool.query(`SELECT ${WAIT_COLS},r.status,r.done_at,r.otp_at,r.rhr_ok,r.site_hr_ok FROM hr_bank_account_requests r LEFT JOIN hr_bank_account_batches b ON b.id=r.batch_id
      WHERE (r.status='WAITING' OR (r.status='DONE' AND r.kind='ADD' AND coalesce(r.detail->>'salary','')<>'true')) AND ($1::timestamptz IS NULL OR r.requested_at>=$1) ORDER BY r.requested_at DESC LIMIT $2`, [since, BANK_REPORT_MAX + 1])).rows;
    const rows = [], waitingKeys = new Set();
    const lineOf = (key, fallback) => {
      const person = byKey.get(key);
      if (mine && !(person && mine.has(String(person.siteId)))) return null;
      return {person: person?.id || '', code: person?.code || fallback.employee_code, name: person?.name || fallback.employee_name, site: person ? placeOf(base, person).siteName : 'Not on the Employee Master', gone: Boolean(person?.gone), number: person?.number || ''};
    };
    for (const row of saved.slice(0, BANK_REPORT_MAX)) {
      const who = lineOf(row.person_key, row), entered = row.requested_at || row.set_at, outside = row.set_by === 'system';
      if (!who || !inDates(entered)) continue;
      const {number, ...line} = who, got = took.rows?.get(number), current = row.next_seq === null;
      rows.push({id: row.id, ...line, oldBank: row.old_bank || '', oldAccount: row.old_account || '', oldIfsc: row.old_ifsc || '', oldBranch: row.old_branch || '', newBank: row.bank_name, newAccount: row.account_no, newIfsc: row.ifsc, newBranch: row.branch,
        use: 'For salary', reason: row.reason, passbook: row.has_file ? 'Uploaded' : 'Not uploaded here', file: row.has_file && line.person ? {person: line.person, account: row.account_id} : null, by: outside ? '' : row.set_name || row.set_by, at: showTime(entered), day: day(entered),
        otpAt: row.otp_at ? showTime(row.otp_at) : '', approvedBy: [row.approval?.siteHr?.name, row.approval?.rhr?.name].filter(Boolean).join(', '), approvedAt: outside ? '' : showTime(row.set_at), status: outside ? 'Changed outside' : 'Updated', note: '',
        from: row.from_month ? monthLabel(row.from_month) : outside ? 'Found on ' + showTime(row.set_at).slice(0, 10) : 'The next salary sheet',
        pulse: outside ? 'Not known' : !current ? 'Changed again later' : took.rows === null ? 'Not known: Pulse-II could not be read' : got && got.last4 === digits(row.account_no).slice(-4) ? 'New bank received' : 'Not received yet'});
    }
    for (const row of other.slice(0, BANK_REPORT_MAX)) {
      const who = lineOf(row.person_key, row);
      if (row.status === 'WAITING') waitingKeys.add(row.person_key);
      if (!who || !inDates(row.requested_at)) continue;
      const {number, ...line} = who, c = changeView(row, profile), old = row.detail.old || {}, done = row.status === 'DONE', state = done ? '' : c.state;
      rows.push({id: row.id, ...line, oldBank: old.bankName || '', oldAccount: old.accountNo || '', oldIfsc: old.ifsc || '', oldBranch: old.branch || '', newBank: c.bankName, newAccount: c.accountNo, newIfsc: c.ifsc, newBranch: c.branch,
        use: c.salary ? 'For salary' : 'Kept as Inactive', reason: c.reason, passbook: c.file || done ? 'Uploaded' : 'Not uploaded here', file: c.file ? {request: row.id} : null, by: c.by, at: c.at, day: day(row.requested_at),
        otpAt: row.otp_at ? showTime(row.otp_at) : '', approvedBy: done ? [row.site_hr_ok?.name, row.rhr_ok?.name].filter(Boolean).join(', ') : '', approvedAt: done && row.done_at ? showTime(row.done_at) : '',
        status: done ? 'Updated' : state === 'BACK' || c.note ? 'Sent back or not saved' : state === 'SENT' ? 'OTP sent' : 'Waiting for RHR\'s OTP', note: c.note, from: '', pulse: done ? 'Not needed' : ''});
    }
    if (from) for (const row of (await pool.query(`SELECT person_key FROM hr_bank_account_requests WHERE status='WAITING'`)).rows) waitingKeys.add(row.person_key);
    const sites = new Map();
    for (const person of base.people || []) {
      if (person.gone || (mine && !mine.has(String(person.siteId)))) continue;
      const {site, siteName} = placeOf(base, person);
      if (!sites.has(siteName)) sites.set(siteName, {site: siteName, rhr: personFormRhr(site?.code || '').map(r => r.name).join(' / '), employees: 0});
      sites.get(siteName).employees++;
      if (!digits(person.accountNo) && !waitingKeys.has(keyOf(person))) rows.push({id: 'none:' + person.id, person: person.id, code: person.code, name: person.name, site: siteName, gone: false, oldBank: '', oldAccount: '', oldIfsc: '', oldBranch: '', newBank: '', newAccount: '', newIfsc: '', newBranch: '',
        use: '', reason: '', passbook: '', file: null, by: '', at: '', day: '', otpAt: '', approvedBy: '', approvedAt: '', status: 'No bank on record', note: '', from: '', pulse: ''});
    }
    return {rows, sites: [...sites.values()].sort((a, b) => a.site.localeCompare(b.site)), from, to, more: saved.length > BANK_REPORT_MAX || other.length > BANK_REPORT_MAX, max: BANK_REPORT_MAX, pulseRead: took.rows !== null, at: showTime(now())};
  }

  async function list(profile, params) {
    if (params.get('waiting')) return waiting(profile);
    if (params.get('request')) return requestFile(profile, params.get('request'));
    if (params.get('figures')) return figures(profile);
    if (params.get('check')) return salaryCheck(profile);
    if (params.get('report')) return report(profile, params);
    if (params.get('employees')) return employees(profile, params);
    const found = await personOf(profile, params.get('person'));
    const fileId = String(params.get('file') || '');
    if (fileId) {
      if (!UUID.test(fileId)) fail('This account is not known.', 404);
      const row = (await pool.query(`SELECT mime,file_name,file_data FROM hr_bank_accounts WHERE id=$1 AND person_key=$2 AND status='LISTED'`, [fileId, keyOf(found.person)])).rows[0];
      if (!row) fail('This account is not known.', 404);
      if (!row.file_data) fail('No passbook was uploaded with this account. The bank passbook scan of the employee form is under Scan documents.', 404);
      return {mime: row.mime, name: row.file_name, data: Buffer.from(row.file_data).toString('base64')};
    }
    const key = keyOf(found.person);
    const {state, held} = await tx(async db => { await lock(db, key); return {state: await sync(db, found.person), held: await waitingOf(db, key)}; });
    if (!params.get('salary')) return view(profile, found, state, held);
    /* Salary by bank: the months of the saved sheets, each under the account it went to. The sheet's own account no. decides
       when Pulse-II sends one; else the list's periods do. Amounts only for a login with Payroll Management. */
    const paid = await paidMonths(found.person, found.site), amounts = (profile.permissions?.hrDesktopAccess || []).includes('Payroll Management');
    const byMonth = new Map();
    for (const one of paid.months) {
      const own = one.accountNo ? state.rows.find(row => digits(row.account_no) === one.accountNo) : null;
      const id = own?.id || accountAt(state.periods, one.month), at = byMonth.get(one.month) || {month: one.month, label: monthLabel(one.month), account: id, net: 0, approved: true, by: own ? 'sheet' : 'list'};
      at.net = Math.round((at.net + one.net) * 100) / 100; at.approved = at.approved && one.approved;
      byMonth.set(one.month, at);
    }
    const months = [...byMonth.values()].sort((a, b) => a.month.localeCompare(b.month)).map(one => ({...one, net: amounts ? one.net : null, status: one.approved ? 'Approved' : 'Sheet saved'}));
    const start = salaryStart([...byMonth.values()]);
    return {...view(profile, found, state, held), salary: {read: paid.read, amounts, months, from: BANK_SHEETS_FROM,
      next: paid.read ? {month: start, label: monthLabel(start), account: state.active?.id || null} : null}};
  }

  /** Keeps a change in the waiting list: one waits for each person, a newer one takes its place. */
  async function keep(db, profile, found, state, kind, detail, file = null) {
    const {person, site, siteName} = found, key = keyOf(person), id = randomUUID(), a = state.active;
    detail = {...detail, old: a ? {bankName: a.bank_name, accountNo: a.account_no, ifsc: a.ifsc, branch: a.branch} : null};
    await db.query(`UPDATE hr_bank_account_requests SET status='REPLACED',batch_id=NULL,file_data=NULL WHERE person_key=$1 AND status='WAITING'`, [key]);
    await db.query(`INSERT INTO hr_bank_account_requests(id,person_key,person_id,employee_code,employee_name,site_id,site_code,site_name,kind,detail,mime,file_name,file_data,stage,requested_by,requested_name,requested_at,expires_at)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$17)`, [id, key, person.id, person.code || '', person.name || '', String(person.siteId || ''), site?.code || '', siteName, kind, JSON.stringify(detail),
      file?.mime || null, file?.name || null, file?.data || null, STAGE_RHR, actorOf(profile), nameOf(profile), new Date(now())]);
    await audit(db, profile.actor, 'BANK_ACCOUNT_KEPT', id, {code: person.code, name: person.name, site: siteName, kind, salary: Boolean(detail.salary), to: {bank: detail.bankName, account: maskAccount(detail.accountNo)}, reason: detail.reason || ''});
    return id;
  }
  /** After it is kept: its OTP asked at once when wanted. An OTP refused (one a minute) never loses the change. */
  async function keptAnswer(profile, input, id) {
    let sent = false, notSent = '';
    if (input?.send) try { await send(profile, {ids: [id]}); sent = true; } catch (error) { if (!error.status) throw error; notSent = error.message; }
    const row = (await pool.query(`SELECT ${WAIT_COLS} FROM hr_bank_account_requests r LEFT JOIN hr_bank_account_batches b ON b.id=r.batch_id WHERE r.id=$1`, [id])).rows[0];
    return {kept: true, sent, ...(notSent ? {notSent} : {}), pending: changeView(row, profile)};
  }
  const reasonOf = input => {
    const reason = text(input?.reason);
    if (reason.length < REASONS_MIN) fail('Give the reason (5 letters at least).');
    if (reason.length > REASONS_MAX) fail(`The reason is too long (${REASONS_MAX} letters at most).`);
    return reason;
  };
  const takenBy = (accountNo, who) => `Account no. ${accountNo} is already in the bank accounts of ${who.employee_code} ${who.employee_name}. One account cannot be on two employees.`;

  async function add(profile, input) {
    const found = await personOf(profile, input?.person), {person} = found;
    if (person.gone) fail('This employee has left. A bank account is not added for a person who has left.', 409);
    const use = String(input?.use || '');
    if (use !== 'salary' && use !== 'record') fail('Choose whether this account is used for salary or only kept on record. If you do not see the choice, reload the page.');
    const account = cleanAccount(input), file = shotOf(input?.file, PASSBOOK), key = keyOf(person), salary = use === 'salary', reason = salary ? reasonOf(input) : '';
    // Rule 4: nobody else may hold this account, on the Employee Master, in another employee's list or in a change that waits.
    const other = holderOf(found.base, person, account.accountNo);
    if (other) fail(`Account no. ${account.accountNo} is already the bank account of ${other.code} ${other.name}${other.site ? ` (${other.site})` : ''}. One account cannot be on two employees.`, 409);
    const id = await tx(async db => {
      await lock(db, key);
      const state = await sync(db, person);
      if (state.rows.some(row => digits(row.account_no) === account.accountNo && word(row.ifsc) === account.ifsc && word(row.bank_name) === word(account.bankName) && word(row.branch) === word(account.branch)))
        fail('This account is already in the list of this employee. Use Make Active on it.', 409);
      const listed = (await db.query(`SELECT employee_code,employee_name FROM hr_bank_accounts WHERE status='LISTED' AND account_no=$1 AND person_key<>$2 LIMIT 1`, [account.accountNo, key])).rows[0]
        || (await db.query(`SELECT employee_code,employee_name FROM hr_bank_account_requests WHERE status='WAITING' AND detail->>'accountNo'=$1 AND person_key<>$2 LIMIT 1`, [account.accountNo, key])).rows[0];
      if (listed) fail(takenBy(account.accountNo, listed), 409);
      return keep(db, profile, found, state, 'ADD', {...account, salary, reason}, file);
    });
    return keptAnswer(profile, input, id);
  }

  async function activate(profile, input) {
    const found = await personOf(profile, input?.person), {person} = found, key = keyOf(person);
    if (person.gone) fail('This employee has left. The bank for salary is not changed for a person who has left.', 409);
    if (!UUID.test(String(input?.account || ''))) fail('Choose the account to make Active.');
    const reason = reasonOf(input);
    const id = await tx(async db => {
      await lock(db, key);
      const state = await sync(db, person), target = state.rows.find(row => row.id === input.account);
      if (!target) fail('This account is not in the list any more. Read the list again.', 409);
      if (state.active?.id === target.id) fail('This account is the Active one already.', 409);
      return keep(db, profile, found, state, 'ACTIVATE', {account: target.id, bankName: target.bank_name, accountNo: target.account_no, ifsc: target.ifsc, branch: target.branch, salary: true, reason, ...(target.has_file ? {fileOf: target.id} : {})});
    });
    return keptAnswer(profile, input, id);
  }

  const idsOf = value => {
    const ids = [...new Set((Array.isArray(value) ? value : []).map(String))];
    if (!ids.length || ids.length > 5000 || ids.some(id => !UUID.test(id))) fail('Tick the employees first.');
    return ids;
  };
  /** The waiting changes of the ids, their persons locked first. */
  async function lockedRows(db, ids) {
    await lockAll(db, (await db.query('SELECT DISTINCT person_key FROM hr_bank_account_requests WHERE id=ANY($1::uuid[])', [ids])).rows.map(row => row.person_key));
    return (await db.query(`SELECT id::text AS id,person_key,person_id,employee_code,employee_name,site_id,site_code,site_name,kind,detail,stage,batch_id::text AS batch_id,requested_by,requested_name,requested_at,site_hr_ok
      FROM hr_bank_account_requests WHERE id=ANY($1::uuid[]) AND status='WAITING' ORDER BY requested_at,employee_name,id FOR UPDATE`, [ids])).rows;
  }
  /** An OTP list nobody waits in any more is closed. */
  const closeEmpty = (db, ids, status) => ids.length ? db.query(`UPDATE hr_bank_account_batches b SET status=$2,otp_hash=NULL WHERE b.id=ANY($1::uuid[]) AND b.status='PENDING' AND NOT EXISTS (SELECT 1 FROM hr_bank_account_requests r WHERE r.batch_id=b.id AND r.status='WAITING')`, [ids, status]) : null;

  /** One OTP for the ticked changes: a list, and an OTP, for each RHR. Any number of employees, of any site. */
  async function send(profile, input) {
    editor(profile);
    const ids = idsOf(input?.ids), sees = await seesSite(profile), actor = actorOf(profile);
    return tx(async db => {
      await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['bank-accounts-otp:' + actor]);
      const rows = await lockedRows(db, ids);
      if (!rows.length) fail('These changes are not waiting any more. Read the list again.', 409);
      if (!rows.every(sees)) fail('An employee ticked is not at a site assigned to your login.', 403);
      const returned = rows.find(row => row.stage === STAGE_BACK);
      if (returned) fail(`${returned.employee_code} ${returned.employee_name} was sent back. Open the bank accounts of this employee, correct it and send it again.`, 409);
      const last = (await db.query('SELECT requested_at FROM hr_bank_account_batches WHERE requested_by=$1 ORDER BY requested_at DESC LIMIT 1', [actor])).rows[0];
      if (last && now() - new Date(last.requested_at).getTime() < BANK_OTP_RESEND_SECONDS * 1000) fail('You asked for an OTP less than a minute ago. Wait a minute; the changes stay in the waiting list.', 429);
      const groups = new Map();
      for (const row of rows) { const rhr = personFormRhr(row.site_code), key = rhr.map(r => r.username).sort().join(','); if (!groups.has(key)) groups.set(key, {rhr, rows: []}); groups.get(key).rows.push(row); }
      const old = [...new Set(rows.map(row => row.batch_id).filter(Boolean))], batches = [], at = new Date(now()), expires = new Date(now() + BANK_OTP_MINUTES * 60_000), requestedBy = nameOf(profile);
      for (const {rhr, rows: mine} of groups.values()) {
        const id = randomUUID(), otp = String(randomInt(100000, 1000000));
        await db.query(`INSERT INTO hr_bank_account_batches(id,rhr,otp_hash,people,expires_at,requested_by,requested_name,requested_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8)`, [id, JSON.stringify(rhr), otpHash(id, otp), mine.length, expires, actor, requestedBy, at]);
        await db.query(`UPDATE hr_bank_account_requests SET batch_id=$1,note='',otp_at=$3 WHERE id=ANY($2::uuid[])`, [id, mine.map(row => row.id), at]);
        const parts = bankOtpMessages({rows: mine, otp, requestedBy});
        for (const [index, part] of parts.entries()) await notify(db, `bank-account-otp:${id}:${index}`, rhr.map(r => r.username), part);
        await audit(db, profile.actor, 'BANK_ACCOUNT_OTP_REQUEST', id, {sentTo: rhr.map(r => r.username), employees: mine.map(row => ({code: row.employee_code, name: row.employee_name, site: row.site_name, salary: Boolean(row.detail.salary), account: maskAccount(row.detail.accountNo)}))});
        batches.push({id, sentTo: rhr.map(r => r.name), count: mine.length, expires: expires.toISOString(), at: showTime(at), triesLeft: BANK_OTP_TRIES, requestedBy, mine: true});
      }
      // A change sent again leaves the list it was in; the others of that list keep their OTP.
      await closeEmpty(db, old, 'REPLACED');
      return {batches};
    });
  }

  async function batchOf(db, profile, id, forUpdate = '') {
    if (!UUID.test(String(id || ''))) fail('This OTP request is not known. Reload the page.', 404);
    const row = (await db.query(`SELECT * FROM hr_bank_account_batches WHERE id=$1 ${forUpdate}`, [id])).rows[0];
    if (!row) fail('This OTP request is not known.', 404);
    const actor = actorOf(profile);
    if (actor !== norm(row.requested_by) && !row.rhr.some(r => norm(r.username) === actor)) fail('Only the person who asked, or the RHR the OTP was sent to, can do this.', 403);
    return row;
  }
  const waitingIn = async (db, batch) => (await db.query(`SELECT id::text AS id,person_key,person_id,detail FROM hr_bank_account_requests WHERE batch_id=$1 AND status='WAITING'`, [batch])).rows;

  /** One change of an accepted list, saved. Refusals are said about the employee ("has left"). */
  async function applyOne(db, profile, row, {base, start, ok}) {
    const person = base.byId.get(String(row.person_id));
    if (!person || keyOf(person) !== row.person_key) fail('is not on the Employee Master any more.', 409);
    if (person.gone) fail('has left.', 409);
    const {siteName} = placeOf(base, person), state = await sync(db, person), d = row.detail, at = new Date(now()), approval = {siteHr: row.site_hr_ok || null, rhr: ok}, from = state.active;
    // Rule 4 again: somebody else may have taken this account since the change was entered.
    const other = holderOf(base, person, digits(d.accountNo)), listed = other ? {employee_code: other.code, employee_name: other.name}
      : (await db.query(`SELECT employee_code,employee_name FROM hr_bank_accounts WHERE status='LISTED' AND account_no=$1 AND person_key<>$2 LIMIT 1`, [digits(d.accountNo), row.person_key])).rows[0];
    if (listed) fail(`This account now belongs to ${listed.employee_code} ${listed.employee_name}.`, 409);
    let target;
    if (row.kind === 'ADD') {
      const same = {accountNo: d.accountNo, ifscCode: d.ifsc, bankName: d.bankName, branch: d.branch};
      target = state.rows.find(one => sameBank(one, same));
      if (target && !d.salary) fail('This account is already in the list of this employee.', 409);
      if (!target) {
        const id = randomUUID();
        await db.query(`INSERT INTO hr_bank_accounts(id,person_key,person_id,employee_code,employee_name,bank_name,account_no,ifsc,branch,origin,mime,file_name,file_size,file_data,added_by,added_name,added_at,approval)
          SELECT $1,$2,$3,$4,$5,$6,$7,$8,$9,'ADDED',mime,file_name,octet_length(file_data),file_data,$10,$11,$12,$13 FROM hr_bank_account_requests WHERE id=$14`,
          [id, row.person_key, person.id, person.code || '', person.name || '', d.bankName, d.accountNo, d.ifsc, d.branch, row.requested_by, row.requested_name, at, JSON.stringify(approval), row.id]);
        await audit(db, profile.actor, 'BANK_ACCOUNT_ADDED', id, {code: person.code, name: person.name, site: siteName, bank: d.bankName, account: maskAccount(d.accountNo), branch: d.branch, requestedBy: row.requested_by, ...approvalNames(approval)});
        target = {id, bank_name: d.bankName, account_no: d.accountNo, ifsc: d.ifsc, branch: d.branch};
      }
    } else {
      target = state.rows.find(one => one.id === d.account);
      if (!target) fail('This account is not in the list any more.', 409);
    }
    const old = from ? {bankName: from.bank_name, accountNo: from.account_no, ifsc: from.ifsc, branch: from.branch} : null;
    if (d.salary || row.kind === 'ACTIVATE') {
      if (from?.id === target.id) fail('This account is the Active one already.', 409);
      await form.writeBank(db, profile, person, siteName, {bankName: target.bank_name, ifscCode: target.ifsc, branch: target.branch, accountNo: target.account_no}, {requestedBy: row.requested_by, otpRequest: row.id, ...approvalNames(approval)});
      await db.query(`INSERT INTO hr_bank_account_periods(id,person_key,account_id,from_month,reason,set_by,set_name,set_at,approval,request_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [randomUUID(), row.person_key, target.id, start || '', d.reason || '', row.requested_by, row.requested_name, at, JSON.stringify(approval), row.id]);
      await audit(db, profile.actor, 'BANK_ACCOUNT_ACTIVATED', target.id, {code: person.code, name: person.name, site: siteName, from: from ? {bank: from.bank_name, account: maskAccount(from.account_no)} : null,
        to: {bank: target.bank_name, account: maskAccount(target.account_no)}, fromMonth: start || '', reason: d.reason || '', requestedBy: row.requested_by, ...approvalNames(approval)});
    }
    await db.query(`UPDATE hr_bank_account_requests SET status='DONE',note='',file_data=NULL,done_at=$2,rhr_ok=$3,detail=$4 WHERE id=$1`, [row.id, at, JSON.stringify(ok), JSON.stringify({...d, old, ...(start ? {fromMonth: start} : {})})]);
    return {person: person.id, code: person.code, name: person.name, site: siteName, salary: Boolean(d.salary || row.kind === 'ACTIVATE'), from: start ? monthLabel(start) : '', old, now: {bankName: target.bank_name, accountNo: target.account_no}};
  }

  async function verify(profile, input) {
    editor(profile);
    const otp = String(input?.otp ?? '').trim();
    if (!/^\d{6}$/.test(otp)) fail('Enter the 6-digit OTP.');
    const asked = await batchOf(pool, profile, input?.batch), before = await waitingIn(pool, asked.id), base = await people();
    // Rule 6, read before the transaction (no database connection is held while Pulse-II is asked), and only for a right OTP.
    const starts = new Map();
    if (asked.status === 'PENDING' && otpHash(asked.id, otp) === asked.otp_hash) for (const row of before) {
      const person = base.byId.get(String(row.person_id));
      if (person && row.detail.salary) { const paid = await paidMonths(person, placeOf(base, person).site, 60_000); starts.set(row.id, paid.read ? salaryStart(paid.months) : ''); }
    }
    // A wrong try must stay counted, so it is saved before the refusal is thrown.
    const out = await tx(async db => {
      await lockAll(db, before.map(row => row.person_key));
      const batch = await batchOf(db, profile, asked.id, 'FOR UPDATE');
      if (batch.status !== 'PENDING') return {refuse: [batch.status === 'APPROVED' ? 'This OTP was already used.' : 'This OTP request is closed. Ask for a new OTP.', 409]};
      if (new Date(batch.expires_at).getTime() <= now()) return {refuse: ['This OTP has expired. Send the OTP again.', 410]};
      if (otpHash(batch.id, otp) !== batch.otp_hash) {
        const wrong = batch.wrong + 1, closed = wrong >= BANK_OTP_TRIES;
        await db.query(`UPDATE hr_bank_account_batches SET wrong=$2,status=$3,otp_hash=CASE WHEN $4 THEN NULL ELSE otp_hash END WHERE id=$1`, [batch.id, wrong, closed ? 'LOCKED' : 'PENDING', closed]);
        return {refuse: [closed ? 'Too many wrong attempts. Send the OTP again.' : `Wrong OTP. ${plural(BANK_OTP_TRIES - wrong, 'attempt')} left.`, closed ? 423 : 400]};
      }
      const rows = (await lockedRows(db, before.map(row => row.id))).filter(row => row.batch_id === batch.id), at = new Date(now()), saved = [], refused = [];
      const ok = {by: batch.rhr.map(r => r.username), name: batch.rhr.map(r => r.name).join(' / '), at: at.toISOString(), enteredBy: actorOf(profile), otpList: batch.id};
      // Each employee on a savepoint: one that cannot be saved is named and stays in the list, the rest go on.
      for (const row of rows) {
        await db.query('SAVEPOINT bank_one');
        try { saved.push(await applyOne(db, profile, row, {base, start: starts.get(row.id) || '', ok})); await db.query('RELEASE SAVEPOINT bank_one'); }
        catch (error) {
          await db.query('ROLLBACK TO SAVEPOINT bank_one');
          if (!error.status) log('Bank account of ' + row.employee_code + ' could not be saved:', error.message);
          const reason = error.status ? error.message : 'Could not be saved just now.';
          await db.query('UPDATE hr_bank_account_requests SET batch_id=NULL,note=$2 WHERE id=$1', [row.id, reason.slice(0, 300)]);
          refused.push({code: row.employee_code, name: row.employee_name, site: row.site_name, reason});
        }
      }
      await db.query(`UPDATE hr_bank_account_batches SET status='APPROVED',otp_hash=NULL,approved_by=$2,approved_name=$3,approved_at=$4 WHERE id=$1`, [batch.id, actorOf(profile), nameOf(profile), at]);
      await audit(db, profile.actor, 'BANK_ACCOUNT_OTP_ACCEPTED', batch.id, {requestedBy: batch.requested_by, rhr: ok.by, saved: saved.map(one => one.code), refused: refused.map(({code, reason}) => ({code, reason}))});
      // The Directors get one summary for the list, never the one who entered the OTP.
      const moved = saved.filter(one => one.salary), tell = SITE_STAFF_DIRECTORS.map(one => one.username).filter(name => norm(name) !== actorOf(profile));
      if (moved.length && tell.length) await notify(db, `bank-account-active:${batch.id}`, tell, [`🏦 Bank for salary changed: ${plural(moved.length, 'employee')}`, `Approved by the OTP of RHR ${ok.name} · asked by ${batch.requested_name || batch.requested_by}`, '',
        ...moved.slice(0, DIRECTORS_NAMES).map((one, i) => `${i + 1}. ${one.code} · ${one.name} · ${one.site}\n   ${oldWords(one.old)} → ${one.now.bankName} ${maskAccount(one.now.accountNo)}`),
        ...(moved.length > DIRECTORS_NAMES ? [`… and ${moved.length - DIRECTORS_NAMES} more`] : []), '', 'All of them: Employee Master › Bank Details › Bank update report. The old accounts are kept as Inactive.'].join('\n'));
      return {saved: saved.map(({old, now: _now, ...one}) => one), refused};
    });
    if (out.refuse) fail(...out.refuse);
    if (out.saved.length) try { await saved(); } catch { /* the lists read again by themselves */ }
    return out;
  }
  const approvalNames = approval => ({...(approval.siteHr ? {siteHr: approval.siteHr.by} : {}), rhr: approval.rhr.by});

  /** A new OTP for the same list; the earlier one stops working. */
  async function resend(profile, input) {
    editor(profile);
    const batch = await batchOf(pool, profile, input?.batch), rows = await waitingIn(pool, batch.id);
    if (!rows.length) fail('Nobody waits in this list any more. Read the list again.', 409);
    return send(profile, {ids: rows.map(row => row.id)});
  }

  async function cancel(profile, input) {
    editor(profile);
    return tx(async db => {
      const batch = await batchOf(db, profile, input?.batch, 'FOR UPDATE');
      if (batch.status !== 'PENDING') return {cancelled: false};
      await db.query(`UPDATE hr_bank_account_batches SET status='CANCELLED',otp_hash=NULL WHERE id=$1`, [batch.id]);
      await audit(db, profile.actor, 'BANK_ACCOUNT_OTP_CANCELLED', batch.id, {sentTo: batch.rhr.map(r => r.username)});
      return {cancelled: true};
    });
  }

  /** The RHR sends changes back with a reason; the others of the OTP list keep their OTP. */
  async function back(profile, input) {
    editor(profile);
    const ids = idsOf(input?.ids), reason = reasonOf(input), at = new Date(now());
    return tx(async db => {
      const rows = await lockedRows(db, ids);
      if (!rows.length) fail('These changes are not waiting any more. Read the list again.', 409);
      if (rows.some(row => !isRhrOf(profile, row.site_code))) fail('Only the RHR of the site can send a bank account back.', 403);
      const askers = new Map();
      for (const row of rows) {
        await db.query(`UPDATE hr_bank_account_requests SET stage=$2,batch_id=NULL,note=$3,rejected=$4 WHERE id=$1`, [row.id, STAGE_BACK, `${reason} (sent back by ${nameOf(profile)}, ${showTime(at)})`, JSON.stringify({by: actorOf(profile), name: nameOf(profile), at: at.toISOString(), reason})]);
        await audit(db, profile.actor, 'BANK_ACCOUNT_SENT_BACK', row.id, {code: row.employee_code, name: row.employee_name, site: row.site_name, reason});
        askers.set(row.requested_by, [...(askers.get(row.requested_by) || []), row]);
      }
      await closeEmpty(db, [...new Set(rows.map(row => row.batch_id).filter(Boolean))], 'CANCELLED');
      for (const [asker, mine] of askers) if (norm(asker) !== actorOf(profile)) await notify(db, `bank-account-back:${mine[0].id}:${at.getTime()}`, [asker], [`↩️ Bank account sent back by ${nameOf(profile)}`, `Reason: ${reason}`, '',
        ...mine.slice(0, DIRECTORS_NAMES).map((row, i) => `${i + 1}. ${row.employee_code} · ${row.employee_name} · ${row.site_name}`), ...(mine.length > DIRECTORS_NAMES ? [`… and ${mine.length - DIRECTORS_NAMES} more`] : []), '', 'Open Bank accounts of the employee, enter it again correctly and send it.'].join('\n'));
      return {sentBack: rows.map(row => ({code: row.employee_code, name: row.employee_name}))};
    });
  }

  /** Takes one change out of the waiting list. Nothing was changed by it. */
  async function drop(profile, input) {
    editor(profile);
    const ids = idsOf([input?.id]), sees = await seesSite(profile);
    return tx(async db => {
      const [row] = await lockedRows(db, ids);
      if (!row) return {removed: false};
      if (!sees(row)) fail('This employee is not at a site assigned to your login.', 403);
      await db.query(`UPDATE hr_bank_account_requests SET status='CANCELLED',batch_id=NULL,file_data=NULL WHERE id=$1`, [row.id]);
      if (row.batch_id) await closeEmpty(db, [row.batch_id], 'CANCELLED');
      await audit(db, profile.actor, 'BANK_ACCOUNT_CANCELLED', row.id, {code: row.employee_code, name: row.employee_name, kind: row.kind});
      return {removed: true};
    });
  }

  async function remove(profile, input) {
    const found = await personOf(profile, input?.person), {person, siteName} = found, key = keyOf(person);
    if (!UUID.test(String(input?.account || ''))) fail('Choose the account to remove.');
    const reason = text(input?.reason);
    if (reason.length < REASONS_MIN) fail('Give the reason (5 letters at least).');
    if (reason.length > REASONS_MAX) fail(`The reason is too long (${REASONS_MAX} letters at most).`);
    return tx(async db => {
      await lock(db, key);
      const state = await sync(db, person), target = state.rows.find(row => row.id === input.account);
      if (!target) fail('This account is not in the list any more. Read the list again.', 409);
      // Rule 3: an account the salary ever went to stays for ever.
      if (state.active?.id === target.id || state.periods.some(period => period.account_id === target.id)) fail('This account was used for salary, so it stays in the list as Inactive. Only an account never used for salary can be removed.', 409);
      const waiting = await waitingOf(db, key);
      if (waiting?.kind === 'ACTIVATE' && waiting.detail?.account === target.id) fail('A change to make this account Active is in the waiting list. Remove it from there first.', 409);
      await db.query(`UPDATE hr_bank_accounts SET status='REMOVED',removed=$2 WHERE id=$1`, [target.id, JSON.stringify({by: actorOf(profile), name: nameOf(profile), at: new Date(now()).toISOString(), reason})]);
      await audit(db, profile.actor, 'BANK_ACCOUNT_REMOVED', target.id, {code: person.code, name: person.name, site: siteName, bank: target.bank_name, account: maskAccount(target.account_no), reason});
      return {removed: true};
    });
  }

  /* The second bank account of a joining form (owner, 30 Dec 2026: "allow a second bank account in the joining form"). The form
     keeps it with its passbook; once the employee is Active (the joining's own approvals, the Site HR and the RHR among them, are
     the approval: no separate OTP) it is taken into the list as Inactive, origin JOINING, once (hr_bank_account_joining). No
     salary moves: the first account of the form stays the bank on record. An account that cannot be taken (another employee
     holds it, a wrong number) is noted with the reason and whoever made the form is told. */
  async function joiningBankAccounts() {
    const rows = (await pool.query(`SELECT e.id::text AS id,e.code,e.name,e.created_by,e.data->'officeData' AS office FROM hr_records e
      WHERE e.kind='employees' AND e.status='ACTIVE' AND btrim(coalesce(e.data->'officeData'->>$1,''))<>''
      AND NOT EXISTS (SELECT 1 FROM hr_bank_account_joining j WHERE j.employee_id=e.id) ORDER BY e.updated_at LIMIT 50`, [SECOND_BANK.accountNo])).rows;
    if (!rows.length) return {employees: 0, added: 0};
    const base = await people();
    let added = 0, seen = 0;
    for (const e of rows) {
      const person = base.byId.get(e.id);
      if (!person) continue; // not in the kept reading of the people yet: the next minute
      seen++;
      try {
        const out = await tx(async db => {
          const key = keyOf(person);
          await lock(db, key);
          if (!(await db.query('INSERT INTO hr_bank_account_joining(employee_id,data) VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING employee_id', [e.id, {}])).rowCount) return null;
          const office = e.office || {}, site = base.sites.find(one => one.id === person.siteId), siteName = siteDisplayName(site?.name || person.site || 'Unassigned', site?.code || '');
          let account = null, reason = '';
          try { account = cleanAccount({bankName: office[SECOND_BANK.bankName], accountNo: office[SECOND_BANK.accountNo], ifsc: office[SECOND_BANK.ifsc], branch: office[SECOND_BANK.branch]}); }
          catch (error) { reason = error.message; }
          const state = account ? await sync(db, person) : null;
          if (account && state.rows.some(row => digits(row.account_no) === account.accountNo)) reason = 'This account is already in the bank accounts of this employee.';
          if (account && !reason) {
            const other = (base.people || []).find(one => one.id !== person.id && !one.gone && keyOf(one) !== key && digits(one.accountNo) === account.accountNo);
            const listed = other ? {employee_code: other.code, employee_name: other.name}
              : (await db.query(`SELECT employee_code,employee_name FROM hr_bank_accounts WHERE status='LISTED' AND account_no=$1 AND person_key<>$2 LIMIT 1`, [account.accountNo, key])).rows[0]
              || (await db.query(`SELECT employee_code,employee_name FROM hr_bank_account_requests WHERE status='WAITING' AND kind='ADD' AND detail->>'accountNo'=$1 AND person_key<>$2 LIMIT 1`, [account.accountNo, key])).rows[0];
            if (listed) reason = `This account is already the bank account of ${listed.employee_code} ${listed.employee_name}. One account cannot be on two employees.`;
          }
          if (reason) {
            await db.query('UPDATE hr_bank_account_joining SET data=$2 WHERE employee_id=$1', [e.id, {added: false, reason}]);
            await audit(db, 'system', 'BANK_ACCOUNT_JOINING_NOT_ADDED', e.id, {code: person.code, name: person.name, site: siteName, account: maskAccount(office[SECOND_BANK.accountNo]), reason});
            if (e.created_by) await notify(db, `bank-account-joining:${e.id}`, [e.created_by], ['🏦 Second bank account of the joining form was NOT added', `${person.code} · ${person.name} · ${siteName}`,
              `a/c ${maskAccount(office[SECOND_BANK.accountNo])}`, `Why: ${reason}`, 'Add it under Bank accounts (Employee Master › Bank Details) with the RHR\'s OTP.'].join('\n'));
            return {added: false};
          }
          // The passbook uploaded with the form (the Document Checklist's own line), kept with the account as Add keeps it.
          const paper = (await db.query(`SELECT data FROM hr_records WHERE kind='employeeDocuments' AND data->>'employeeId'=$1 AND data->>'documentType'=$2 AND status='ACTIVE' ORDER BY updated_at DESC LIMIT 1`, [e.id, SECOND_BANK_PROOF])).rows[0]?.data;
          const file = paper && typeof paper.content === 'string' ? Buffer.from(paper.content, 'base64') : null, id = randomUUID(), at = new Date(now());
          await db.query(`INSERT INTO hr_bank_accounts(id,person_key,person_id,employee_code,employee_name,bank_name,account_no,ifsc,branch,origin,mime,file_name,file_size,file_data,added_by,added_name,added_at,approval)
            VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,'JOINING',$10,$11,$12,$13,$14,'',$15,$16)`, [id, key, person.id, person.code || '', person.name || '', account.bankName, account.accountNo, account.ifsc, account.branch,
            file ? paper.mime || null : null, file ? paper.name || null : null, file ? file.length : null, file, e.created_by || 'system', at, JSON.stringify({joining: {form: e.code || '', at: at.toISOString()}})]);
          await db.query('UPDATE hr_bank_account_joining SET data=$2 WHERE employee_id=$1', [e.id, {added: true, account: id}]);
          await audit(db, 'system', 'BANK_ACCOUNT_ADDED', id, {code: person.code, name: person.name, site: siteName, bank: account.bankName, account: maskAccount(account.accountNo), branch: account.branch, file: file ? paper.name || '' : null, requestedBy: e.created_by || '', source: 'Joining form'});
          return {added: true};
        });
        if (out?.added) added++;
      } catch (error) { log('Second bank account of a joining form failed:', error instanceof Error ? error.message : error); }
    }
    return {employees: seen, added};
  }

  async function action(profile, input) {
    const what = String(input?.action || '');
    if (what === 'add') return add(profile, input);
    if (what === 'activate') return activate(profile, input);
    if (what === 'send') return send(profile, input);
    if (what === 'resend') return resend(profile, input);
    if (what === 'verify') return verify(profile, input);
    if (what === 'cancel') return cancel(profile, input);
    if (what === 'back') return back(profile, input);
    if (what === 'drop') return drop(profile, input);
    if (what === 'remove') return remove(profile, input);
    return fail('This action is not known.');
  }
  return {bankAccounts: list, bankAccountsAction: action, joiningBankAccounts};
}
