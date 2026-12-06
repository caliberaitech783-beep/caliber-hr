// Salary Head Master (owner, 2 Dec 2026): Other Masters › Salary Head Master. The rules are in salary-head-rules.mjs.
//
// Three parts, so HR does not type the heads of every HPC person:
//  - Heads: the list of salary heads (BASIC, GOVBASIC, FOODALLOWANCE… and any HR adds). A head office login (Master
//    Configuration and every HR site) adds a head, changes its name / type / per, or switches it off. Never deleted.
//  - Site-wise HPC values: per site and skill category (A–D), the value or formula of each head from an effective date,
//    with the arrear date (kept for the record; nothing pays arrears yet). A revision is a new entry with a later date;
//    the earlier one stays as history. Any login with Master Configuration, for the sites of the login.
//  - Employee entry: a person's own value of some heads (the old ERP's Employee Salary form), over their site's set. For
//    the exceptions only.
// An entry is never edited or deleted: Cancel (with a reason) keeps it under Show cancelled. Every change is audited
// (kind salaryHeads). Pulse-II's salary-details feed sends each HPC person's heads (mis-salary-details.mjs).
//
//   GET  /api/salary-heads                       → {heads, sites, skills, today, canManageHeads}
//   GET  /api/salary-heads?entries=site|employee&site=<id>[&cancelled=1] → {entries}
//   GET  /api/salary-heads?find=<ID or name>     → {employees} with their skill, scheme and current heads
//   POST /api/salary-heads {action: head | headActive | site | employee | cancel | importCheck | importApply, …}
import {randomUUID} from 'node:crypto';
import {grantedMenus} from './modules.mjs';
import {assignedSites, siteIds} from './scope.mjs';
import {employeeNumber} from './employee-number.mjs';
import {registerLines} from './employee-master-register.mjs';
import {categorySkill, skillCode, salarySchemeCode} from './salary-classification.mjs';
import {SKILLS, cleanHead, cleanHeadValues, checkComplete, entryNo, entryOn, personHeads} from './salary-head-rules.mjs';

const fail = (message, status = 400) => Object.assign(new Error(message), {status});
const text = value => value === null || value === undefined ? '' : String(value).trim();
const isDate = value => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
const indiaDay = () => new Intl.DateTimeFormat('en-CA', {timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit'}).format(new Date());
const addDays = (date, days) => new Date(Date.parse(date + 'T00:00:00Z') + days * 86_400_000).toISOString().slice(0, 10);
export const BACK_DAYS = 400, AHEAD_DAYS = 180, FIND_LIMIT = 20, IMPORT_LIMIT = 500;
const SKILL_CODES = SKILLS.map(s => s.code);

/** Head office: Master Configuration and every HR site (adds and changes heads). */
export const canManageHeads = profile => {
  if (!grantedMenus(profile).has('Master Configuration')) return false;
  try { return assignedSites(profile) === null; } catch { return false; }
};
async function access(db, profile) {
  if (!grantedMenus(profile).has('Master Configuration')) throw fail('Master Configuration access is required.', 403);
  return siteIds(db, profile);
}

/** The dates of an entry, checked. Effective from at most 400 days back and 180 ahead; arrear from (blank, or from the
 *  effective date up to today) is kept for the record. */
export function checkDates(input, today) {
  const effectiveFrom = text(input?.effectiveFrom), arrearFrom = text(input?.arrearFrom);
  if (!isDate(effectiveFrom)) throw fail('Choose the salary effective date.');
  if (effectiveFrom < addDays(today, -BACK_DAYS)) throw fail(`The effective date can be at most ${BACK_DAYS} days back.`);
  if (effectiveFrom > addDays(today, AHEAD_DAYS)) throw fail(`The effective date can be at most ${AHEAD_DAYS} days ahead.`);
  if (arrearFrom) {
    if (!isDate(arrearFrom)) throw fail('The arrear effective date is not a date.');
    if (arrearFrom < effectiveFrom) throw fail('The arrear effective date cannot be before the salary effective date.');
    if (arrearFrom > today) throw fail('The arrear effective date cannot be after today.');
  }
  const remark = text(input?.remark);
  if (remark.length > 500) throw fail('Remark: at most 500 letters.');
  return {effectiveFrom, arrearFrom: arrearFrom || null, remark};
}

const HEAD_COLUMNS = `code,name,head_type AS type,per,sort AS "order",active,remark,created_by AS "createdBy",coalesce(updated_by,'') AS "updatedBy"`;
const ENTRY_COLUMNS = `e.id,e.entry_no AS "number",e.scope,e.site_id AS "siteId",e.site,e.category,e.employee_number AS "employeeNumber",e.employee_id AS "employeeId",
  e.name,e.scheme,to_char(e.effective_from,'YYYY-MM-DD') AS "effectiveFrom",coalesce(to_char(e.arrear_from,'YYYY-MM-DD'),'') AS "arrearFrom",e.heads,e.remark,
  e.added_by AS "addedBy",e.added_at AS "addedAt",coalesce(e.cancelled_by,'') AS "cancelledBy",e.cancelled_at AS "cancelledAt",coalesce(e.cancel_reason,'') AS "cancelReason"`;
const shapeEntry = row => ({...row, number: Number(row.number), entryNo: entryNo(row.number, row.addedAt instanceof Date ? row.addedAt.toISOString() : text(row.addedAt))});

export async function loadHeads(db) {
  try {
    return (await db.query(`SELECT ${HEAD_COLUMNS} FROM hr_salary_heads ORDER BY sort,code`)).rows;
  } catch (error) {
    if (error?.code === '42P01') return [];
    throw error;
  }
}
/** Every active entry (site and employee), for the feed and the person look-up. Before the table exists, none. */
export async function loadActiveEntries(db, {numbers = null, sites = null} = {}) {
  try {
    return (await db.query(`SELECT ${ENTRY_COLUMNS} FROM hr_salary_head_entries e WHERE e.cancelled_at IS NULL
      AND ($1::text[] IS NULL OR e.scope='site' OR e.employee_number=ANY($1)) AND ($2::uuid[] IS NULL OR e.scope='employee' OR e.site_id=ANY($2))`,
    [numbers, sites])).rows.map(shapeEntry);
  } catch (error) {
    if (error?.code === '42P01') return [];
    throw error;
  }
}
/** A person's heads on a date from the active entries ({siteId, skill, number}); null when no entry applies. */
export function headsFor(entries, {siteId, skill, number}, date) {
  const site = skill ? entries.filter(e => e.scope === 'site' && e.siteId === siteId && e.category === skill) : [];
  const own = number ? entries.filter(e => e.scope === 'employee' && e.employeeNumber === number) : [];
  return personHeads(site, own, date);
}
/** The skill category and scheme of a found person: the joining record first, else the Employee Master line. */
export const personSkill = (data, office) => {
  const officeSkill = skillCode(text(office?.['Skill Category'])), officeScheme = salarySchemeCode(text(office?.['Salary Type']));
  if (officeScheme && (officeSkill || officeScheme === 'FIX')) return {skill: officeScheme === 'HPC' ? officeSkill : '', scheme: officeScheme};
  const skill = skillCode(text(data?.skill)) || categorySkill(data?.category);
  const scheme = salarySchemeCode(text(data?.salaryScheme)) || (skill ? 'HPC' : '');
  return {skill: scheme === 'HPC' ? skill : '', scheme};
};

export function createSalaryHeads(pool, {today = indiaDay} = {}) {
  const site = async (db, scope, id) => {
    const row = (await db.query(`SELECT id,name FROM hr_records WHERE kind='sites' AND id::text=$1 AND ($2::uuid[] IS NULL OR id=ANY($2))`, [text(id), scope])).rows[0];
    if (!row) throw fail('Choose a site of your login.', 403);
    return row;
  };
  const audit = (db, profile, action, id, detail) => db.query("INSERT INTO hr_audit(actor,action,kind,record_id,detail) VALUES($1,$2,'salaryHeads',$3,$4)",
    [String(profile.actor || ''), action, id, JSON.stringify(detail)]);
  const transaction = async work => {
    const db = await pool.connect();
    try {
      await db.query('BEGIN');
      const result = await work(db);
      await db.query('COMMIT');
      return result;
    } catch (error) {
      await db.query('ROLLBACK').catch(() => {});
      throw error;
    } finally { db.release(); }
  };
  /** One site entry checked and placed, inside a transaction (also used by the import). */
  const placeSite = async (db, scope, heads, input, now) => {
    const where = await site(db, scope, input?.siteId);
    const category = text(input?.category).toUpperCase();
    if (!SKILL_CODES.includes(category)) throw fail('Choose the skill category (A, B, C or D).');
    const dates = checkDates(input, now), values = cleanHeadValues(input?.heads, heads);
    checkComplete(values);
    const same = (await db.query(`SELECT entry_no FROM hr_salary_head_entries WHERE scope='site' AND site_id=$1 AND category=$2 AND effective_from=$3::date AND cancelled_at IS NULL`,
      [where.id, category, dates.effectiveFrom])).rows[0];
    if (same) throw fail(`${where.name}, category ${category} already has an entry from ${dates.effectiveFrom}. Cancel it first, or choose another date.`, 409);
    return {site: where, category, ...dates, values};
  };
  const insertSite = async (db, profile, placed, extra = {}) => {
    const id = randomUUID();
    const number = (await db.query(`INSERT INTO hr_salary_head_entries(id,scope,site_id,site,category,scheme,effective_from,arrear_from,heads,remark,added_by)
      VALUES($1,'site',$2,$3,$4,'HPC',$5::date,$6::date,$7,$8,$9) RETURNING entry_no`,
    [id, placed.site.id, placed.site.name, placed.category, placed.effectiveFrom, placed.arrearFrom, JSON.stringify(placed.values), placed.remark, profile.actor])).rows[0]?.entry_no;
    await audit(db, profile, extra.file ? 'IMPORT' : 'ADD_SITE', id, {site: placed.site.name, category: placed.category, effectiveFrom: placed.effectiveFrom,
      arrearFrom: placed.arrearFrom, heads: placed.values, remark: placed.remark, ...extra});
    return {id, entryNo: entryNo(number ?? 0, new Date().toISOString())};
  };
  const lookup = async (db, scope, number) => (await db.query(`${registerLines(true)} SELECT id,site_id,site_name,name,data FROM lines
    WHERE ($1::uuid[] IS NULL OR site_id=ANY($1)) AND hr_employee_number(data->>'employeeId')=$2`, [scope, number])).rows;
  const offices = async (db, numbers) => numbers.length ? new Map((await db.query(`SELECT hr_employee_number(code) AS number,coalesce(data->'officeData','{}'::jsonb) AS office
    FROM hr_records WHERE kind='employees' AND status IN ('ACTIVE','APPROVED','INACTIVE') AND hr_employee_number(code)=ANY($1)`, [numbers])).rows.map(r => [r.number, r.office])) : new Map();

  return {
    async salaryHeads(profile, params) {
      const scope = await access(pool, profile);
      const now = today();
      const find = text(params?.get?.('find')).slice(0, 100);
      if (find) {
        if (find.length < 2) return {employees: []};
        const number = employeeNumber(find);
        const {rows} = await pool.query(`${registerLines(true)} SELECT id,site_id,site_name,name,data FROM lines
          WHERE ($1::uuid[] IS NULL OR site_id=ANY($1))
            AND (($2<>'' AND hr_employee_number(data->>'employeeId')=$2) OR strpos(lower(concat_ws(' ',name,data->>'employeeId')),lower($3))>0)
          ORDER BY (hr_employee_number(data->>'employeeId')=$2) DESC,lower(name),id LIMIT ${FIND_LIMIT}`, [scope, number, find]);
        const numbers = [...new Set(rows.map(r => employeeNumber(r.data?.employeeId)).filter(Boolean))];
        const [office, entries] = await Promise.all([offices(pool, numbers), loadActiveEntries(pool, {numbers, sites: [...new Set(rows.map(r => r.site_id))]})]);
        return {employees: rows.map(row => {
          const n = employeeNumber(row.data?.employeeId), {skill, scheme} = personSkill(row.data, office.get(n));
          const current = headsFor(entries, {siteId: row.site_id, skill, number: n}, now);
          return {employeeId: text(row.data?.employeeId), name: text(row.name || row.data?.name), site: text(row.site_name), siteId: row.site_id,
            designation: text(row.data?.designation), status: text(row.data?.status).toUpperCase(), skill, scheme,
            current: current ? {values: current.values, errors: current.errors, from: current.from} : null};
        })};
      }
      const kind = text(params?.get?.('entries'));
      if (kind) {
        if (!['site', 'employee'].includes(kind)) throw fail('Choose site or employee entries.');
        const siteId = text(params.get('site')), cancelled = params.get('cancelled') === '1';
        const {rows} = await pool.query(`SELECT ${ENTRY_COLUMNS} FROM hr_salary_head_entries e WHERE e.scope=$1
          AND ($2::uuid[] IS NULL OR e.site_id=ANY($2)) AND ($3='' OR e.site_id::text=$3) AND ($4 OR e.cancelled_at IS NULL)
          ORDER BY (e.cancelled_at IS NOT NULL),lower(e.site),e.category,lower(e.name),e.effective_from DESC,e.entry_no DESC`, [kind, scope, siteId, cancelled]);
        const entries = rows.map(shapeEntry);
        // Which entry is in force today for its site + category (or person).
        const groups = new Map();
        for (const e of entries) if (!e.cancelledAt) {
          const key = kind === 'site' ? `${e.siteId}|${e.category}` : e.employeeNumber;
          groups.set(key, [...(groups.get(key) || []), e]);
        }
        const live = new Set([...groups.values()].map(list => entryOn(list, now)?.id).filter(Boolean));
        return {entries: entries.map(e => ({...e, inForce: live.has(e.id), upcoming: !e.cancelledAt && e.effectiveFrom > now}))};
      }
      const [heads, sites] = await Promise.all([loadHeads(pool),
        pool.query(`SELECT id,name FROM hr_records WHERE kind='sites' AND ($1::uuid[] IS NULL OR id=ANY($1)) ORDER BY name`, [scope])]);
      return {heads, sites: sites.rows, skills: SKILLS, today: now, canManageHeads: canManageHeads(profile), backDays: BACK_DAYS, aheadDays: AHEAD_DAYS};
    },

    async saveSalaryHeads(profile, input) {
      const scope = await access(pool, profile);
      const action = text(input?.action), now = today();
      if (action === 'head') {
        if (!canManageHeads(profile)) throw fail('Only a head office login (every site) with Master Configuration adds or changes salary heads.', 403);
        const head = cleanHead(input);
        return transaction(async db => {
          await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['salary-heads']);
          const before = (await db.query(`SELECT ${HEAD_COLUMNS} FROM hr_salary_heads WHERE code=$1 FOR UPDATE`, [head.code])).rows[0];
          if (input?.isNew && before) throw fail(`${head.code} is already a head (${before.name}). Choose another Word for Formula.`, 409);
          if (!input?.isNew && !before) throw fail(`${head.code} is not a head any more. Open the master again.`, 404);
          if (before) {
            await db.query('UPDATE hr_salary_heads SET name=$2,head_type=$3,per=$4,remark=$5,updated_by=$6,updated_at=now() WHERE code=$1',
              [head.code, head.name, head.type, head.per, head.remark, profile.actor]);
          } else {
            const count = Number((await db.query('SELECT count(*) AS n FROM hr_salary_heads')).rows[0]?.n || 0);
            if (count >= 60) throw fail('Up to 60 salary heads.');
            await db.query(`INSERT INTO hr_salary_heads(code,name,head_type,per,sort,remark,created_by) VALUES($1,$2,$3,$4,(SELECT coalesce(max(sort),0)+1 FROM hr_salary_heads),$5,$6)`,
              [head.code, head.name, head.type, head.per, head.remark, profile.actor]);
          }
          await audit(db, profile, before ? 'EDIT_HEAD' : 'ADD_HEAD', null, {code: head.code, before: before || null, after: head});
          return {saved: true, heads: await loadHeads(db)};
        });
      }
      if (action === 'headActive') {
        if (!canManageHeads(profile)) throw fail('Only a head office login (every site) with Master Configuration switches salary heads on or off.', 403);
        const code = text(input?.code).toUpperCase(), active = input?.active === true;
        return transaction(async db => {
          const before = (await db.query('SELECT code,active FROM hr_salary_heads WHERE code=$1 FOR UPDATE', [code])).rows[0];
          if (!before) throw fail(`${code} is not a head.`, 404);
          if (!active) {
            // A head that an entry in force (or to come) uses in a formula of another head cannot be switched off.
            const users = (await db.query(`SELECT site,category,name FROM hr_salary_head_entries WHERE cancelled_at IS NULL AND EXISTS
              (SELECT 1 FROM jsonb_each_text(heads) h WHERE h.key<>$1 AND h.value ~ ('(^|[^A-Z0-9_])'||$1||'([^A-Z0-9_]|$)')) LIMIT 3`, [code])).rows;
            if (users.length) throw fail(`${code} is used in a formula (${users.map(u => u.name || `${u.site} ${u.category}`).join(', ')}). Change those formulas first.`, 409);
          }
          await db.query('UPDATE hr_salary_heads SET active=$2,updated_by=$3,updated_at=now() WHERE code=$1', [code, active, profile.actor]);
          await audit(db, profile, active ? 'HEAD_ON' : 'HEAD_OFF', null, {code});
          return {saved: true, heads: await loadHeads(db)};
        });
      }
      if (action === 'site') {
        return transaction(async db => {
          await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['salary-head-site:' + text(input?.siteId)]);
          const placed = await placeSite(db, scope, await loadHeads(db), input, now);
          return {saved: true, ...await insertSite(db, profile, placed)};
        });
      }
      if (action === 'employee') {
        const number = employeeNumber(input?.employeeId);
        if (!number) throw fail('Enter a valid Employee ID.');
        const dates = checkDates(input, now);
        return transaction(async db => {
          await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['salary-head-employee:' + number]);
          const found = await lookup(db, scope, number);
          if (!found.length) throw fail(`Employee ID ${text(input.employeeId)} is not in Employee Master, or is outside your sites.`, 404);
          if (found.length > 1) throw fail(`Employee ID ${text(input.employeeId)} is on more than one line of Employee Master. Correct that first.`, 409);
          const row = found[0], status = text(row.data?.status).toUpperCase();
          if (status === 'LEFT') throw fail(`${row.name} has left. No salary entry is made for a person who has left.`, 409);
          const heads = await loadHeads(db), values = cleanHeadValues(input?.heads, heads);
          const {skill} = personSkill(row.data, (await offices(db, [number])).get(number));
          // The person's heads with the site's set under them must all work (a formula may use the site's BASIC).
          const entries = await loadActiveEntries(db, {numbers: [number], sites: [row.site_id]});
          const siteSet = skill ? entryOn(entries.filter(e => e.scope === 'site' && e.siteId === row.site_id && e.category === skill), dates.effectiveFrom) : null;
          checkComplete({...(siteSet?.heads || {}), ...values});
          const same = (await db.query(`SELECT entry_no FROM hr_salary_head_entries WHERE scope='employee' AND employee_number=$1 AND effective_from=$2::date AND cancelled_at IS NULL`,
            [number, dates.effectiveFrom])).rows[0];
          if (same) throw fail(`${row.name} already has an entry from ${dates.effectiveFrom}. Cancel it first, or choose another date.`, 409);
          const id = randomUUID(), employeeId = text(row.data?.employeeId);
          const saved = (await db.query(`INSERT INTO hr_salary_head_entries(id,scope,site_id,site,category,employee_number,employee_id,name,scheme,effective_from,arrear_from,heads,remark,added_by)
            VALUES($1,'employee',$2,$3,$4,$5,$6,$7,'HPC',$8::date,$9::date,$10,$11,$12) RETURNING entry_no`,
          [id, row.site_id, text(row.site_name), skill, number, employeeId, text(row.name), dates.effectiveFrom, dates.arrearFrom, JSON.stringify(values), dates.remark, profile.actor])).rows[0];
          await audit(db, profile, 'ADD_EMPLOYEE', id, {employeeId, name: text(row.name), site: text(row.site_name), skill, ...dates, heads: values,
            siteSet: siteSet ? siteSet.entryNo : null});
          return {saved: true, id, entryNo: entryNo(saved?.entry_no ?? 0, new Date().toISOString()), name: text(row.name), employeeId};
        });
      }
      if (action === 'cancel') {
        const reason = text(input?.reason), id = text(input?.id);
        if (reason.length < 5 || reason.length > 500) throw fail('Write why this entry is cancelled (5 to 500 letters).');
        return transaction(async db => {
          const entry = (await db.query(`SELECT ${ENTRY_COLUMNS} FROM hr_salary_head_entries e WHERE e.id::text=$1 AND e.cancelled_at IS NULL
            AND ($2::uuid[] IS NULL OR e.site_id=ANY($2)) FOR UPDATE`, [id, scope])).rows[0];
          if (!entry) throw fail('This entry is not active any more.', 404);
          await db.query('UPDATE hr_salary_head_entries SET cancelled_by=$2,cancelled_at=now(),cancel_reason=$3 WHERE id=$1', [entry.id, profile.actor, reason]);
          await audit(db, profile, 'CANCEL', entry.id, {entryNo: shapeEntry(entry).entryNo, site: entry.site, category: entry.category, employeeId: entry.employeeId,
            effectiveFrom: entry.effectiveFrom, heads: entry.heads, reason});
          return {cancelled: true};
        });
      }
      if (action === 'importCheck' || action === 'importApply') {
        const lines = Array.isArray(input?.lines) ? input.lines : null, file = text(input?.file).slice(0, 200);
        if (!lines?.length) throw fail('The file has no lines to import.');
        if (lines.length > IMPORT_LIMIT) throw fail(`Up to ${IMPORT_LIMIT} lines in one import.`);
        const sites = (await pool.query(`SELECT id,name FROM hr_records WHERE kind='sites' AND ($1::uuid[] IS NULL OR id=ANY($1))`, [scope])).rows;
        const siteByName = new Map(sites.map(s => [text(s.name).toLowerCase().replace(/\s+/g, ' '), s.id]));
        const withSite = lines.map(line => ({...line, siteId: line?.siteId || siteByName.get(text(line?.site).toLowerCase().replace(/\s+/g, ' ')) || ''}));
        return transaction(async db => {
          await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['salary-head-import']);
          const heads = await loadHeads(db), seen = new Set(), placed = [], held = [];
          for (const [i, line] of withSite.entries()) {
            const row = Number(line?.row) || i + 2;
            try {
              if (!line.siteId) throw fail(`Site "${text(line?.site)}" is not a site of your login.`);
              const one = await placeSite(db, scope, heads, line, now), key = `${one.site.id}|${one.category}|${one.effectiveFrom}`;
              if (seen.has(key)) throw fail(`${one.site.name}, category ${one.category} from ${one.effectiveFrom} is in the file twice.`);
              seen.add(key);
              placed.push({row, ...one});
            } catch (error) {
              if (!error?.status || error.status >= 500) throw error;
              held.push({row, site: text(line?.site), category: text(line?.category), reason: error.message});
            }
          }
          if (action === 'importCheck') {
            await db.query('ROLLBACK');
            await db.query('BEGIN');
            return {lines: placed.map(p => ({row: p.row, siteId: p.site.id, site: p.site.name, category: p.category, effectiveFrom: p.effectiveFrom, arrearFrom: p.arrearFrom || '',
              remark: p.remark, heads: p.values})), held};
          }
          if (held.length) throw fail(`${held.length} line${held.length > 1 ? 's' : ''} cannot be imported (row ${held[0].row}: ${held[0].reason}). Check the file again.`, 409);
          const saved = [];
          for (const p of placed) saved.push(await insertSite(db, profile, p, {file, row: p.row}));
          await audit(db, profile, 'IMPORT_FILE', null, {file, lines: saved.length});
          return {imported: saved.length};
        });
      }
      throw fail('Unknown Salary Head Master action.');
    },
  };
}
