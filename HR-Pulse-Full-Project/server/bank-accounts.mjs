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
     GET  bank-accounts?changes=1[&from=&to=]         → every change of the salary bank, across the employees of the login's sites
     POST bank-accounts {action:'add',person,bankName,accountNo,ifsc,branch,file} → asks the OTP; added as Inactive after both
     POST bank-accounts {action:'activate',person,account,reason}                 → asks the OTP; Active after both
     POST bank-accounts {action:'verify',request,otp} | {action:'resend',request} | {action:'cancel',request}
     POST bank-accounts {action:'remove',person,account,reason}                   → an account never used for salary
     joiningBankAccounts()  (every minute, index.mjs) → the second account of a joining form, Inactive, once the employee is Active

   The rules:
   1. One Active only. The Active account is the bank on the Employee Master itself (where Bank Details, payroll and the
      feed to Pulse-II read it); this list never keeps a second copy of "which is Active". Every other account is Inactive.
   2. Add and Make Active each wait for the Site HR's OTP, then the RHR's (straight to the RHR when the Site HR or an RHR
      asks, or the site has no Site HR of its own: firstStage of person-form.mjs). Make Active tells the Directors.
   3. An account that was ever Active is never removed and never edited. One never used can be removed, with a reason.
   4. An account another employee holds is refused.
   5. The bank on record before this list, or changed by a route outside it, is taken into the list by itself when the
      list is opened (sync), so the history can never miss the bank the salary goes to.
   6. From which month: Pulse-II takes the bank when a salary sheet is saved, so the new account gets every sheet saved after
      the OTPs. The month said is the one after the last month the person is on a saved sheet (read from Pulse-II); when
      Pulse-II cannot be read it is not said. HR does not choose it (the build's choice, told to the owner).
   Who: a login that may edit Employee Master, for a person at a site of the login (as the employee form). Never in a purge. */
import {createHash, randomInt, randomUUID} from 'node:crypto';
import {siteIds} from './scope.mjs';
import {siteDisplayName} from './site-names.mjs';
import {loadPeople, employeeNumber} from './dashboard-data.mjs';
import {shotOf} from './licence-verify.mjs';
import {mayEditPerson, firstStage, personFormRhr, STAGE_SITE, STAGE_RHR} from './person-form.mjs';
import {personFormSiteHr} from './person-form-approvers.mjs';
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
/* The list of changes across employees reads this many at most, newest first. */
export const BANK_CHANGES_MAX = 2000;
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

/** deps: now(), people() → loadPeople's answer, form {writeBank, bankOf} (person-form.mjs), saved() after the Employee Master
    changed, sheet(site, month, scheme) → Pulse-II's saved sheet (sheet-payslips.mjs sheetOf), notify(db,key,usernames,message). */
export function createBankAccounts(pool, {now = () => Date.now(), people = () => loadPeople(pool), form, saved = () => {}, sheet = null, siteHr: siteHrOf = personFormSiteHr, log = console.error,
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
  async function personOf(profile, id) {
    if (!mayEditPerson(profile)) fail('Edit on Employee Master is needed to open the bank accounts.', 403);
    const base = await people(), person = base.byId.get(String(id || ''));
    if (!person) fail('This employee is not on the Employee Master any more.', 404);
    const ids = await siteIds(pool, profile);
    if (ids !== null && !ids.map(String).includes(String(person.siteId))) fail('This employee is not at a site assigned to your login.', 403);
    const site = base.sites.find(one => one.id === person.siteId);
    return {person, site, siteName: siteDisplayName(site?.name || person.site || 'Unassigned', site?.code || '')};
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
  function sheetKept(site, month, scheme) {
    const key = site + '|' + month + '|' + scheme, at = now(), hit = kept.get(key);
    if (hit && at - hit.at < 300_000) return hit.value;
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
  async function paidMonths(person, site) {
    const name = SITE_NAMES[site?.code] || site?.name, number = employeeNumber(person.number || person.code), months = [];
    if (!sheet || !name || !number) return {read: false, months};
    let read = true;
    for (const month of window()) for (const scheme of SCHEMES) {
      try {
        const got = await sheetKept(name, month, scheme);
        if (!got?.run) continue;
        const line = (Array.isArray(got.lines) ? got.lines : []).find(one => employeeNumber(one.number || one.employeeId) === number);
        if (line) months.push({month, scheme, net: Math.round((Number(line.toPay ?? line.net) || 0) * 100) / 100, approved: got.run.status === 'approved', accountNo: digits(line.accountNo)});
      } catch (error) { read = false; if (!error.status) log('Bank accounts: salary sheet ' + name + ' ' + month + ': ' + error.message); }
    }
    return {read, months};
  }

  const approversOf = (profile, site) => {
    const stage = firstStage(actorOf(profile), site?.code || '', siteHrOf);
    return {stage, siteHr: stage === STAGE_SITE ? siteHrOf(site?.code).name : null, rhr: personFormRhr(site?.code || '').map(r => r.name)};
  };
  const pendingView = (row, profile) => row ? {id: row.id, kind: row.kind, stage: row.stage, sentTo: (row.sent_to || []).map(r => r.name), expires: new Date(row.expires_at).toISOString(),
    live: new Date(row.expires_at).getTime() > now(), triesLeft: Math.max(0, BANK_OTP_TRIES - row.wrong), requestedBy: row.requested_name || row.requested_by, at: showTime(row.requested_at), detail: row.detail,
    mine: actorOf(profile) === norm(row.requested_by) || (row.sent_to || []).some(r => norm(r.username) === actorOf(profile))} : null;
  const waitingOf = async (db, key, forUpdate = '') => (await db.query(`SELECT * FROM hr_bank_account_requests WHERE person_key=$1 AND status='WAITING' ORDER BY requested_at DESC LIMIT 1 ${forUpdate}`, [key])).rows[0] || null;

  function view(profile, {person, site, siteName}, state, waiting) {
    const used = new Map();
    state.periods.forEach((period, index) => {
      const next = state.periods[index + 1];
      used.set(period.account_id, [...(used.get(period.account_id) || []), {from: period.from_month ? monthLabel(period.from_month) : index === 0 ? '' : monthLabel(period.effective),
        to: next ? (next.from_month ? monthLabel(prevMonth(next.from_month)) : monthLabel(next.effective)) : '', known: Boolean(period.from_month), reason: period.reason,
        by: period.set_by === 'system' ? '' : period.set_name || period.set_by, at: showTime(period.set_at)}]);
    });
    return {person: {id: person.id, code: person.code, name: person.name, site: siteName, gone: Boolean(person.gone)}, minutes: BANK_OTP_MINUTES,
      ...approversOf(profile, site), payroll: (profile.permissions?.hrDesktopAccess || []).includes('Payroll Management'),
      accounts: state.rows.map(row => ({id: row.id, bankName: row.bank_name, accountNo: row.account_no, ifsc: row.ifsc, branch: row.branch, active: row.id === state.active?.id,
        used: used.get(row.id) || [], file: Boolean(row.has_file), fileName: row.file_name || '', origin: row.origin,
        addedBy: row.origin === 'RECORD' ? 'On record' : row.origin === 'JOINING' ? `Joining form (${row.added_by})` : row.origin === 'IMPORT' ? `Excel import (${row.added_name || row.added_by})` : row.added_name || row.added_by, at: showTime(row.added_at),
        approvedBy: [row.approval?.siteHr?.name, row.approval?.rhr?.name].filter(Boolean)})),
      pending: pendingView(waiting, profile)};
  }

  /* Every change of the bank the salary goes to, across employees (owner, 30 Dec 2026: "add a list of all changes of bank across
     employees"). A change is a period after the person's first: another account became the bank on record, by Make Active (with
     its OTPs) or by another road (found when the window was opened). The first bank set through Make Active counts too; the bank
     that was on record before the list does not. Read from the periods themselves, nothing is kept apart. The site is the
     person's site now; a person no longer on the Employee Master is listed only to a login of every site. */
  async function changes(profile, params) {
    if (!mayEditPerson(profile)) fail('Edit on Employee Master is needed to see the changes of bank.', 403);
    const from = String(params.get('from') || ''), to = String(params.get('to') || '');
    if ((from && !DAY.test(from)) || (to && !DAY.test(to)) || (from && to && from > to)) fail('Choose the dates again: From is on or before To.');
    const [base, ids] = [await people(), await siteIds(pool, profile)];
    const byKey = new Map();
    for (const person of base.people || []) { const key = keyOf(person), held = byKey.get(key); if (!held || (held.gone && !person.gone)) byKey.set(key, person); }
    const mine = ids === null ? null : new Set(ids.map(String));
    // India days: a change at 00:10 India time belongs to that India day.
    const {rows} = await pool.query(`SELECT c.*, n.employee_code, n.employee_name, n.bank_name, n.account_no, n.ifsc, n.branch,
        o.bank_name AS old_bank, o.account_no AS old_account, o.ifsc AS old_ifsc, o.branch AS old_branch
      FROM (SELECT id::text AS id, seq, person_key, account_id, from_month, reason, set_by, set_name, set_at, approval,
          lag(account_id) OVER (PARTITION BY person_key ORDER BY seq) AS old_id FROM hr_bank_account_periods) c
        JOIN hr_bank_accounts n ON n.id=c.account_id LEFT JOIN hr_bank_accounts o ON o.id=c.old_id
      WHERE (c.old_id IS NOT NULL OR c.set_by<>'system')
        AND ($1='' OR c.set_at>=($1||' 00:00:00+05:30')::timestamptz) AND ($2='' OR c.set_at<(($2||' 00:00:00+05:30')::timestamptz+interval '1 day'))
      ORDER BY c.set_at DESC, c.seq DESC LIMIT $3`, [from, to, BANK_CHANGES_MAX + 1]);
    const list = [];
    for (const row of rows.slice(0, BANK_CHANGES_MAX)) {
      const person = byKey.get(row.person_key);
      if (mine && !(person && mine.has(String(person.siteId)))) continue;
      const site = person ? base.sites.find(one => one.id === person.siteId) : null, outside = row.set_by === 'system';
      list.push({id: row.id, at: showTime(row.set_at), day: india(row.set_at).slice(0, 10), person: person?.id || '', code: person?.code || row.employee_code, name: person?.name || row.employee_name,
        site: person ? siteDisplayName(site?.name || person.site || 'Unassigned', site?.code || '') : 'Not on the Employee Master', gone: Boolean(person?.gone),
        oldBank: row.old_bank || '', oldAccount: row.old_account || '', oldIfsc: row.old_ifsc || '', newBank: row.bank_name, newAccount: row.account_no, newIfsc: row.ifsc, newBranch: row.branch,
        from: row.from_month ? monthLabel(row.from_month) + ' salary' : outside ? 'Found on ' + showTime(row.set_at).slice(0, 10) : 'The next salary sheet saved',
        how: outside ? 'Outside Bank accounts' : 'Make Active (OTP)', reason: row.reason, by: outside ? '' : row.set_name || row.set_by,
        approvedBy: [row.approval?.siteHr?.name, row.approval?.rhr?.name].filter(Boolean)});
    }
    return {changes: list, from, to, more: rows.length > BANK_CHANGES_MAX, max: BANK_CHANGES_MAX, allSites: ids === null};
  }

  async function list(profile, params) {
    if (params.get('changes')) return changes(profile, params);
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
    const {state, waiting} = await tx(async db => { await lock(db, key); return {state: await sync(db, found.person), waiting: await waitingOf(db, key)}; });
    if (!params.get('salary')) return view(profile, found, state, waiting);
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
    const last = months[months.length - 1]?.month || '';
    return {...view(profile, found, state, waiting), salary: {read: paid.read, amounts, months, from: BANK_SHEETS_FROM,
      next: paid.read ? {month: last ? nextMonth(last) : '', label: last ? monthLabel(nextMonth(last)) : '', account: state.active?.id || null} : null}};
  }

  /** The OTP of the request's stage: made, kept as a hash, told on Telegram to the Site HR or the RHR. */
  async function issue(db, profile, row, {person, site, siteName}, state) {
    const siteStep = row.stage === STAGE_SITE, one = siteStep ? siteHrOf(site?.code) : null;
    const to = siteStep ? [{name: one.name, username: one.username}] : personFormRhr(site?.code || '');
    const otp = String(randomInt(100000, 1000000)), at = new Date(now()), expires = new Date(now() + BANK_OTP_MINUTES * 60_000), round = (row.round || 0) + 1;
    await db.query(`UPDATE hr_bank_account_requests SET otp_hash=$2,wrong=0,expires_at=$3,sent_to=$4,otp_at=$5,round=$6 WHERE id=$1`, [row.id, otpHash(row.id, otp), expires, JSON.stringify(to), at, round]);
    const d = row.detail, lines = [`🏦 Bank account: ${siteStep ? 'your OTP as Site HR is needed (1st OTP)' : 'your OTP is needed'}`, `${person.code} · ${person.name} · ${siteName}`, `Asked by ${row.requested_name || row.requested_by}`, ''];
    if (row.kind === 'ADD') lines.push('Request: ADD a bank account to the list (Inactive: no salary moves)', `${d.bankName} · a/c ${maskAccount(d.accountNo)} · IFSC ••••${d.ifsc.slice(-4)} · ${d.branch}`);
    else {
      const target = state.rows.find(r => r.id === d.account), from = state.active;
      lines.push('⚠ Request: MAKE ACTIVE for salary', `Salary from: ${from ? `${from.bank_name} · a/c ${maskAccount(from.account_no)}` : 'no bank on record'}`,
        `Salary to: ${target.bank_name} · a/c ${maskAccount(target.account_no)} · IFSC ••••${target.ifsc.slice(-4)}`, `From: ${d.fromMonth ? monthLabel(d.fromMonth) + ' salary' : 'the next salary sheet saved'}`, `Reason: ${d.reason}`);
    }
    lines.push('', `OTP: ${otp}`, `Valid for ${BANK_OTP_MINUTES / 60} hour. Tell the OTP only if this is right. ` + (siteStep ? 'After your OTP it goes to the RHR for his OTP; nothing changes before that.' : 'Nothing changes until it is entered in HR Pulse.'));
    await notify(db, `bank-account-otp:${row.id}:${round}`, to.map(r => r.username), lines.join('\n'));
    await audit(db, profile.actor, 'BANK_ACCOUNT_OTP_REQUEST', row.id, {code: person.code, name: person.name, site: siteName, kind: row.kind, step: row.stage, sentTo: to.map(r => r.username)});
    return {...row, sent_to: to, expires_at: expires, wrong: 0, round};
  }

  /** A new request: one waits per employee; a new one takes the place of the one that waited. */
  async function open(db, profile, found, state, kind, detail, file = null) {
    const {person, site, siteName} = found, key = keyOf(person), id = randomUUID(), stage = firstStage(actorOf(profile), site?.code || '', siteHrOf);
    const last = (await db.query('SELECT otp_at FROM hr_bank_account_requests WHERE requested_by=$1 AND otp_at IS NOT NULL ORDER BY otp_at DESC LIMIT 1', [actorOf(profile)])).rows[0];
    if (last && now() - new Date(last.otp_at).getTime() < BANK_OTP_RESEND_SECONDS * 1000) fail('You asked for an OTP less than a minute ago. Wait a minute and send it again.', 429);
    await db.query(`UPDATE hr_bank_account_requests SET status='REPLACED',otp_hash=NULL WHERE person_key=$1 AND status='WAITING'`, [key]);
    await db.query(`INSERT INTO hr_bank_account_requests(id,person_key,person_id,employee_code,employee_name,site_id,site_code,site_name,kind,detail,mime,file_name,file_data,stage,requested_by,requested_name,requested_at,expires_at)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$17)`, [id, key, person.id, person.code || '', person.name || '', String(person.siteId || ''), site?.code || '', siteName, kind, JSON.stringify(detail),
      file?.mime || null, file?.name || null, file?.data || null, stage, actorOf(profile), nameOf(profile), new Date(now())]);
    const row = await issue(db, profile, {id, kind, detail, stage, round: 0, requested_by: actorOf(profile), requested_name: nameOf(profile), requested_at: new Date(now()), wrong: 0}, found, state);
    return {waiting: true, pending: pendingView(row, profile)};
  }

  async function add(profile, input) {
    const found = await personOf(profile, input?.person), {person} = found;
    if (person.gone) fail('This employee has left. A bank account is not added for a person who has left.', 409);
    const account = cleanAccount(input), file = shotOf(input?.file, PASSBOOK), key = keyOf(person);
    // Rule 4: nobody else may hold this account, on the Employee Master, in another employee's list or in a request that waits.
    const other = ((await people()).people || []).find(one => one.id !== person.id && !one.gone && keyOf(one) !== key && digits(one.accountNo) === account.accountNo);
    if (other) fail(`Account no. ${account.accountNo} is already the bank account of ${other.code} ${other.name}${other.site ? ` (${other.site})` : ''}. One account cannot be on two employees.`, 409);
    return tx(async db => {
      await lock(db, key);
      const state = await sync(db, person);
      if (state.rows.some(row => digits(row.account_no) === account.accountNo && word(row.ifsc) === account.ifsc && word(row.bank_name) === word(account.bankName) && word(row.branch) === word(account.branch)))
        fail('This account is already in the list of this employee. Use Make Active on it.', 409);
      const listed = (await db.query(`SELECT employee_code,employee_name FROM hr_bank_accounts WHERE status='LISTED' AND account_no=$1 AND person_key<>$2 LIMIT 1`, [account.accountNo, key])).rows[0]
        || (await db.query(`SELECT employee_code,employee_name FROM hr_bank_account_requests WHERE status='WAITING' AND kind='ADD' AND detail->>'accountNo'=$1 AND person_key<>$2 LIMIT 1`, [account.accountNo, key])).rows[0];
      if (listed) fail(`Account no. ${account.accountNo} is already in the bank accounts of ${listed.employee_code} ${listed.employee_name}. One account cannot be on two employees.`, 409);
      return open(db, profile, found, state, 'ADD', account, file);
    });
  }

  async function activate(profile, input) {
    const found = await personOf(profile, input?.person), {person, site} = found, key = keyOf(person);
    if (person.gone) fail('This employee has left. The bank for salary is not changed for a person who has left.', 409);
    if (!UUID.test(String(input?.account || ''))) fail('Choose the account to make Active.');
    const reason = text(input?.reason);
    if (reason.length < REASONS_MIN) fail('Give the reason (5 letters at least).');
    if (reason.length > REASONS_MAX) fail(`The reason is too long (${REASONS_MAX} letters at most).`);
    // Rule 6, read before the transaction: no database connection is held while Pulse-II is asked.
    const paid = await paidMonths(person, site), lastPaid = paid.months.map(one => one.month).sort().pop() || '';
    const fromMonth = paid.read && lastPaid ? nextMonth(lastPaid) : '';
    return tx(async db => {
      await lock(db, key);
      const state = await sync(db, person), target = state.rows.find(row => row.id === input.account);
      if (!target) fail('This account is not in the list any more. Read the list again.', 409);
      if (state.active?.id === target.id) fail('This account is the Active one already.', 409);
      return open(db, profile, found, state, 'ACTIVATE', {account: target.id, reason, fromMonth, sheetsRead: paid.read});
    });
  }

  async function requestOf(db, profile, id) {
    if (!UUID.test(String(id || ''))) fail('This OTP request is not known.', 404);
    // The person's lock first, then the row: the order every other action takes them in.
    const key = (await db.query('SELECT person_key FROM hr_bank_account_requests WHERE id=$1', [id])).rows[0]?.person_key;
    if (!key) fail('This OTP request is not known.', 404);
    await lock(db, key);
    const row = (await db.query('SELECT * FROM hr_bank_account_requests WHERE id=$1 FOR UPDATE', [id])).rows[0];
    if (!row) fail('This OTP request is not known.', 404);
    const actor = actorOf(profile);
    if (actor !== norm(row.requested_by) && !(row.sent_to || []).some(r => norm(r.username) === actor)) fail('Only the person who asked, or the person the OTP was sent to, can do this.', 403);
    return row;
  }
  /** The person and site of a request as they are now (no site check of the login: the RHR enters his own OTP). */
  async function foundOf(row) {
    const base = await people(), person = base.byId.get(String(row.person_id));
    if (!person || keyOf(person) !== row.person_key) fail('This employee is not on the Employee Master any more. Cancel this request.', 409);
    const site = base.sites.find(one => one.id === person.siteId);
    return {person, site, siteName: siteDisplayName(site?.name || person.site || 'Unassigned', site?.code || '')};
  }

  async function verify(profile, input) {
    if (!mayEditPerson(profile)) fail('Edit on Employee Master is needed to enter this OTP.', 403);
    const otp = String(input?.otp ?? '').trim();
    if (!/^\d{6}$/.test(otp)) fail('Enter the 6-digit OTP.');
    // A wrong try must stay counted, so it is saved before the refusal is thrown.
    const out = await tx(async db => {
      const row = await requestOf(db, profile, input?.request);
      if (row.status !== 'WAITING') return {refuse: [row.status === 'DONE' ? 'This OTP was already used.' : 'This request is closed. Ask again.', 409]};
      if (!row.otp_hash || new Date(row.expires_at).getTime() <= now()) return {refuse: ['This OTP has expired. Send the OTP again.', 410]};
      if (otpHash(row.id, otp) !== row.otp_hash) {
        const wrong = row.wrong + 1, closed = wrong >= BANK_OTP_TRIES;
        await db.query('UPDATE hr_bank_account_requests SET wrong=$2,otp_hash=CASE WHEN $3 THEN NULL ELSE otp_hash END WHERE id=$1', [row.id, wrong, closed]);
        return {refuse: [closed ? 'Too many wrong attempts. Send the OTP again.' : `Wrong OTP. ${BANK_OTP_TRIES - wrong} attempt${BANK_OTP_TRIES - wrong === 1 ? '' : 's'} left.`, closed ? 423 : 400]};
      }
      const found = await foundOf(row), {person, siteName} = found;
      await lock(db, row.person_key);
      const state = await sync(db, person), ok = {by: (row.sent_to || []).map(r => r.username), name: (row.sent_to || []).map(r => r.name).join(' / '), at: new Date(now()).toISOString(), enteredBy: actorOf(profile)};
      if (row.stage === STAGE_SITE) {
        // The Site HR's OTP changes nothing: the request goes on to the RHR, whose OTP is sent at once.
        await db.query(`UPDATE hr_bank_account_requests SET stage=$2,site_hr_ok=$3 WHERE id=$1`, [row.id, STAGE_RHR, JSON.stringify(ok)]);
        await audit(db, profile.actor, 'BANK_ACCOUNT_SITE_HR_OTP_ACCEPTED', row.id, {code: person.code, name: person.name, kind: row.kind, siteHr: ok.by});
        const next = await issue(db, profile, {...row, stage: STAGE_RHR, site_hr_ok: ok}, found, state);
        return {forwarded: true, pending: pendingView(next, profile)};
      }
      const approval = {siteHr: row.site_hr_ok || null, rhr: ok}, d = row.detail, at = new Date(now());
      if (row.kind === 'ADD') {
        const id = randomUUID();
        await db.query(`INSERT INTO hr_bank_accounts(id,person_key,person_id,employee_code,employee_name,bank_name,account_no,ifsc,branch,origin,mime,file_name,file_size,file_data,added_by,added_name,added_at,approval)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,'ADDED',$10,$11,$12,$13,$14,$15,$16,$17)`, [id, row.person_key, person.id, person.code || '', person.name || '', d.bankName, d.accountNo, d.ifsc, d.branch,
          row.mime, row.file_name, row.file_data ? row.file_data.length : null, row.file_data, row.requested_by, row.requested_name, at, JSON.stringify(approval)]);
        await audit(db, profile.actor, 'BANK_ACCOUNT_ADDED', id, {code: person.code, name: person.name, site: siteName, bank: d.bankName, account: maskAccount(d.accountNo), branch: d.branch, file: row.file_name, requestedBy: row.requested_by, ...approvalNames(approval)});
      } else {
        const target = state.rows.find(one => one.id === d.account), from = state.active;
        if (!target) return {refuse: ['This account is not in the list any more. Cancel this request.', 409]};
        if (from?.id === target.id) return {refuse: ['This account is the Active one already. Cancel this request.', 409]};
        await form.writeBank(db, profile, person, siteName, {bankName: target.bank_name, ifscCode: target.ifsc, branch: target.branch, accountNo: target.account_no}, {requestedBy: row.requested_by, otpRequest: row.id, ...approvalNames(approval)});
        await db.query(`INSERT INTO hr_bank_account_periods(id,person_key,account_id,from_month,reason,set_by,set_name,set_at,approval) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
          [randomUUID(), row.person_key, target.id, d.fromMonth || '', d.reason, row.requested_by, row.requested_name, at, JSON.stringify(approval)]);
        await audit(db, profile.actor, 'BANK_ACCOUNT_ACTIVATED', target.id, {code: person.code, name: person.name, site: siteName, from: from ? {bank: from.bank_name, account: maskAccount(from.account_no)} : null,
          to: {bank: target.bank_name, account: maskAccount(target.account_no)}, fromMonth: d.fromMonth || '', reason: d.reason, requestedBy: row.requested_by, ...approvalNames(approval)});
        // The Directors are told of every change of the bank the salary goes to, never the one who did it.
        const tell = SITE_STAFF_DIRECTORS.map(one => one.username).filter(name => norm(name) !== actorOf(profile));
        if (tell.length) await notify(db, `bank-account-active:${row.id}`, tell, [`🏦 Bank for salary changed`, `${person.code} · ${person.name} · ${siteName}`,
          `From: ${from ? `${from.bank_name} · a/c ${maskAccount(from.account_no)} (kept as Inactive)` : 'no bank on record'}`, `To: ${target.bank_name} · a/c ${maskAccount(target.account_no)} · ${target.branch}`,
          `From: ${d.fromMonth ? monthLabel(d.fromMonth) + ' salary' : 'the next salary sheet saved'}`, `Reason: ${d.reason}`, `Asked by ${row.requested_name || row.requested_by}`,
          `OTP: ${[approval.siteHr?.name && 'Site HR ' + approval.siteHr.name, 'RHR ' + ok.name].filter(Boolean).join(' · ')}`].join('\n'));
      }
      await db.query(`UPDATE hr_bank_account_requests SET status='DONE',otp_hash=NULL,file_data=NULL,done_at=$2,rhr_ok=$3 WHERE id=$1`, [row.id, at, JSON.stringify(ok)]);
      return {done: row.kind, changed: row.kind === 'ACTIVATE', fromMonth: row.kind === 'ACTIVATE' ? d.fromMonth || '' : undefined};
    });
    if (out.refuse) fail(...out.refuse);
    if (out.changed) try { await saved(); } catch { /* the lists read again by themselves */ }
    return out;
  }
  const approvalNames = approval => ({...(approval.siteHr ? {siteHr: approval.siteHr.by} : {}), rhr: approval.rhr.by});

  async function resend(profile, input) {
    return tx(async db => {
      const row = await requestOf(db, profile, input?.request);
      if (row.status !== 'WAITING') fail('This request is closed. Ask again.', 409);
      if (row.otp_at && now() - new Date(row.otp_at).getTime() < BANK_OTP_RESEND_SECONDS * 1000) fail('An OTP was sent less than a minute ago. Wait a minute.', 429);
      const found = await foundOf(row);
      await lock(db, row.person_key);
      const next = await issue(db, profile, row, found, await sync(db, found.person));
      return {sent: true, pending: pendingView(next, profile)};
    });
  }

  async function cancel(profile, input) {
    return tx(async db => {
      const row = await requestOf(db, profile, input?.request);
      if (row.status !== 'WAITING') return {cancelled: false};
      await db.query(`UPDATE hr_bank_account_requests SET status='CANCELLED',otp_hash=NULL,file_data=NULL WHERE id=$1`, [row.id]);
      await audit(db, profile.actor, 'BANK_ACCOUNT_CANCELLED', row.id, {code: row.employee_code, name: row.employee_name, kind: row.kind, step: row.stage});
      return {cancelled: true};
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
      const waiting = await waitingOf(db, key, 'FOR UPDATE');
      if (waiting?.kind === 'ACTIVATE' && waiting.detail?.account === target.id) fail('A request to make this account Active waits for its OTP. Cancel that request first.', 409);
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
              `a/c ${maskAccount(office[SECOND_BANK.accountNo])}`, `Why: ${reason}`, 'Add it under Bank accounts (Employee Master › Bank Details) with the Site HR\'s and the RHR\'s OTP.'].join('\n'));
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
    if (what === 'verify') return verify(profile, input);
    if (what === 'resend') return resend(profile, input);
    if (what === 'cancel') return cancel(profile, input);
    if (what === 'remove') return remove(profile, input);
    return fail('This action is not known.');
  }
  return {bankAccounts: list, bankAccountsAction: action, joiningBankAccounts};
}
