/* Rectification and Final Report (owner, 29 Nov 2026): Attendance Management › Biometric Attendance, beside Other Staff.
   HR uploads the site's manual attendance Excel; it is compared day by day with Other Staff (the DAT attendance without
   drivers and operators). A day that is MP, HD, DO or HM in biometric and P in the Excel can be changed to P, with a
   remark (shown P*) (owner, 29 Nov 2026; the Excel has only P and A). A manual A, a day without a punch, short hours: no edit. "Lock attendance" keeps the
   final status of every person and day; a locked day is never calculated, edited or uploaded again.

   GET  attendance/dat/rectification?site=&from=&to=                     → the comparison, person by person, day by day
   POST attendance/dat/rectification/manual {site,from,to,fileName,people} → keeps the Excel marks of those dates (replaces them)
   POST attendance/dat/rectification/edit {site,key,date,from,to,set:'P'|'undo',remark} (from/to: the dates on screen)
   POST attendance/dat/rectification/lock {site,from,to}
   GET  attendance/dat/final?site=&from=&to=                             → the final report: locked days as locked, others as they stand */
import {isDriverOrOperator} from './attendance-policy.mjs';
import {employeeNumber} from './employee-number.mjs';

export const MAX_MANUAL_PEOPLE = 3000;
const fail = (message, status = 400) => { throw Object.assign(new Error(message), {status}); };
const clean = (value, max = 80) => String(value ?? '').replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const plain = value => String(value ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const dmy = day => day.split('-').reverse().join('-');
const dayAfter = (day, n) => new Date(Date.parse(day + 'T00:00:00Z') + n * 86_400_000).toISOString().slice(0, 10);
const datesOf = (from, to) => { const out = []; for (let d = from; d <= to; d = dayAfter(d, 1)) out.push(d); return out; };

/** What a mark of the manual Excel says. */
const LEAVE = new Set(['PL', 'CL', 'SL', 'EL', 'ML', 'L', 'LWP', 'WO', 'W/O', 'WOF', 'OFF', 'H', 'PH', 'HO', 'CO', 'C/O', 'OD', 'VTC']);
export function manualKind(mark) {
  const m = String(mark ?? '').toUpperCase().replace(/\s+/g, '');
  if (!m || /^[-–—]+$/.test(m) || m === 'NA' || m === 'N/A') return 'blank';
  if (['HD', 'HP', 'P/2', '½P'].includes(m)) return 'half';
  if (m === 'P' || m === 'PP') return 'present';
  if (['A', 'AB', 'ABS'].includes(m)) return 'absent';
  return LEAVE.has(m) ? 'leave' : 'other';
}

/** Biometric statuses that a manual P can change to P*, with the remark of the day before it is changed. */
export const EDITABLE = {MP: 'Missing punch', HD: 'Half day in bio', DO: 'Device outage', HM: 'Working hours missing'};

/** One day: biometric status against the Excel mark. MP, HD, DO or HM with a manual P is editable.
    kind: ok | editable (MP/HD/DO/HM + manual P) | corrected (P*) | none (no punch, red) | mismatch (other difference, no edit). */
export function compareDay({status, punches = 0, mark = '', edit = null}) {
  const manual = manualKind(mark), came = manual === 'present' || manual === 'half';
  const says = String(mark || '').toUpperCase();
  if (EDITABLE[status] && manual === 'present') return edit ? {kind: 'corrected', remark: edit.remark, final: 'P*'} : {kind: 'editable', remark: EDITABLE[status], final: status};
  if (manual === 'blank') return ['P', 'HD', 'MP', 'HM'].includes(status) ? {kind: 'mismatch', remark: 'Not in manual attendance, no edit', final: status} : {kind: 'ok', remark: '', final: status};
  if (status === 'MP') return {kind: 'mismatch', remark: `Missing punch, manual ${says}, no edit`, final: 'MP'};
  if (status === 'P') return manual === 'present' ? {kind: 'ok', remark: '', final: 'P'} : {kind: 'mismatch', remark: `Present in bio, manual ${says}, no edit`, final: 'P'};
  if (status === 'HD') return manual === 'half' ? {kind: 'ok', remark: '', final: 'HD'} : {kind: 'mismatch', remark: `Half day in bio, manual ${says}, no edit`, final: 'HD'};
  if (status === 'HM') return {kind: 'mismatch', remark: 'Working hours missing in Employee Master, no edit', final: 'HM'};
  if (!came) return {kind: 'ok', remark: '', final: status};
  if (status === 'DO') return {kind: 'none', remark: 'Device outage, no edit', final: 'DO'};
  return punches ? {kind: 'mismatch', remark: 'Short hours in bio, no edit', final: 'A'} : {kind: 'none', remark: 'Marked red, no edit', final: 'A'};
}

/** HR records (leave, comp off, OD, public holiday, office weekly off) fill a day that biometric does not show as worked. */
const CALENDAR = {L: 'L', CO: 'CO', OD: 'OD', H: 'PH', WO: 'WO'};
export const finalCode = (code, calendar) => ['P', 'P*', 'HD'].includes(code) ? code : CALENDAR[calendar] || code;

export function finalTotals(codes) {
  const t = {present: 0, leave: 0, od: 0, ph: 0, wo: 0, absent: 0, check: 0};
  for (const c of codes) {
    if (c === 'P' || c === 'P*') t.present++;
    else if (c === 'HD') { t.present += 0.5; t.absent += 0.5; }
    else if (c === 'L' || c === 'CO') t.leave++;
    else if (c === 'OD') t.od++; else if (c === 'PH') t.ph++; else if (c === 'WO') t.wo++;
    else if (c === 'A' || c === 'MP') t.absent++;
    else if (c === 'DO' || c === 'HM') t.check++;
  }
  return t;
}

/**
 * Other Staff (register, from datRegister) against the Excel marks.
 * manual: [{empId,aForm,name,designation,day,mark}]; edits: [{biometricId,day,remark,by,at}] (biometricId: editId, or the
 * biometric ID of an edit saved before editId); locked: Set of days;
 * master: Map employee number → {code,name,designation,department} for Excel lines with no punch;
 * calendar: Map employee number → Map day → H / L / CO / OD / WO. aForm: the site's machines use A-Form numbers (NCL).
 */
export function buildRectification({register, manual, edits, locked, master = new Map(), calendar = new Map(), aForm = false}) {
  const lines = new Map();
  for (const m of manual) {
    const line = lines.get(m.empId) || {empId: m.empId, aForm: m.aForm || '', name: m.name || '', designation: m.designation || '', marks: new Map()};
    line.marks.set(m.day, m.mark); lines.set(m.empId, line);
  }
  const byNumber = new Map(), byAForm = new Map();
  for (const line of lines.values()) {
    const n = employeeNumber(line.empId); if (n) byNumber.set(n, [...(byNumber.get(n) || []), line]);
    if (line.aForm) byAForm.set(plain(line.aForm), [...(byAForm.get(plain(line.aForm)) || []), line]);
  }
  const only = list => list?.length === 1 ? list[0] : undefined;
  const editOf = new Map(edits.map(e => [e.biometricId + '|' + e.day, e]));
  const siteDays = new Set(register.machines.flatMap(m => m.days));
  const used = new Set(), people = [];
  const editFor = (biometricId, line, date) => (biometricId && editOf.get(biometricId + '|' + date)) || (line && editOf.get(editId(line) + '|' + date)) || null;
  const dayRow = (date, bio, line, number, edit) => {
    const mark = line?.marks.get(date) || '', isLocked = locked.has(date), held = calendar.get(number)?.get(date) || '';
    // Biometric Exception Master: the day is Present with no punch asked, so it is never a mismatch and never edited.
    // The holiday, leave, comp off, OD or weekly off of the day still shows in the final status.
    if (bio.exception) return {date, bio: 'P', tone: bio.tone || '', minutes: bio.minutes || 0, calc: bio.calc || [], punches: bio.punches.map(p => `${p.time} ${p.kind}`.trim()), manual: mark,
      kind: 'ok', remark: 'Biometric exception: present, no punch needed', editable: false, locked: isLocked, correctedBy: '', exception: true, final: CALENDAR[held] || 'P'};
    const result = compareDay({status: bio.status, punches: bio.punches.length, mark, edit});
    return {date, bio: bio.status, tone: bio.tone || '', minutes: bio.minutes || 0, calc: bio.calc || [], punches: bio.punches.map(p => `${p.time} ${p.kind}`.trim()), manual: mark,
      kind: result.kind, remark: result.remark, editable: !isLocked && (result.kind === 'editable' || result.kind === 'corrected'), locked: isLocked,
      correctedBy: result.kind === 'corrected' ? edit.by || '' : '', final: finalCode(result.final, held)};
  };
  for (const p of register.people) {
    const number = employeeNumber(p.code);
    const line = (number && only(byNumber.get(number))) || (aForm ? only(byAForm.get(plain(p.biometricId))) || only([...lines.values()].filter(l => plain(l.empId) === plain(p.biometricId) && !employeeNumberCode(l.empId))) : undefined);
    // A driver's or operator's Excel line is used up here too, so that it is not listed as "no punch".
    if (line) used.add(line.empId);
    if (isDriverOrOperator(p.designation, p.department)) continue;
    people.push({key: p.biometricId, biometricId: p.biometricId, editId: line ? editId(line) : '', code: p.code, name: p.name, designation: p.designation, department: p.department, inExcel: Boolean(line),
      days: p.days.map(d => dayRow(d.date, d, line, number, editFor(p.biometricId, line, d.date)))});
  }
  // In the Excel with no punch in these dates: listed with biometric missing (device outage when no machine of the site has a punch).
  for (const line of lines.values()) {
    if (used.has(line.empId)) continue;
    const number = employeeNumber(line.empId), found = number ? master.get(number) : undefined;
    const designation = found?.designation || line.designation, department = found?.department || '';
    if (isDriverOrOperator(designation, department) || isDriverOrOperator(line.designation)) continue;
    people.push({key: 'X:' + line.empId, biometricId: '', editId: editId(line), code: found?.code || line.empId, name: found?.name || line.name, designation, department, inExcel: true,
      days: register.dates.map(date => dayRow(date, {status: siteDays.has(date) ? 'A' : 'DO', punches: [], calc: ['No punch of this person in these dates']}, line, number, editFor('', line, date)))});
  }
  people.sort((a, b) => a.name.localeCompare(b.name) || a.code.localeCompare(b.code));
  return people;
}
/** An edit is kept by the Excel line's employee number: the same whatever dates are shown, and also for a person with no
    punch in those dates (a device outage), who has no biometric ID there. */
export const editId = line => 'E:' + (employeeNumber(line.empId) || plain(line.empId));
/** "CMPL123" names an Employee ID for certain; a bare "123" at an NCL site may be the A-Form No. */
const employeeNumberCode = id => /^(CMPL|CMLL)/i.test(String(id).trim());

/** The manual Excel as the browser sends it, checked again. One line per Employee ID: the first is kept, the rest named. */
export function cleanManual(people, from, to) {
  if (!Array.isArray(people) || !people.length) fail('The Excel file has no employee line.');
  if (people.length > MAX_MANUAL_PEOPLE) fail(`Upload up to ${MAX_MANUAL_PEOPLE} employees at a time.`);
  const rows = [], seen = new Set(), duplicates = [];
  for (const p of people) {
    const empId = clean(p?.id, 40).toUpperCase();
    if (!empId) continue;
    const same = employeeNumber(empId) || empId;
    if (seen.has(same)) { duplicates.push(empId); continue; }
    seen.add(same);
    for (const [day, value] of Object.entries(p.marks && typeof p.marks === 'object' ? p.marks : {})) {
      const mark = clean(value, 8).toUpperCase();
      if (/^\d{4}-\d{2}-\d{2}$/.test(day) && day >= from && day <= to && mark) rows.push({empId, aForm: clean(p.aForm, 40), name: clean(p.name, 120), designation: clean(p.designation, 120), day, mark});
    }
  }
  if (!rows.length) fail(`The Excel file has no attendance between ${dmy(from)} and ${dmy(to)}.`);
  return {rows, duplicates};
}

/** deps: findSite, validDay, datRegister, matchIds, usesAForm, tx, audit (dat-import.mjs); loadHrCalendar (attendance-register.mjs). */
export function createRectification(pool, {findSite, validDay, datRegister, matchIds, usesAForm, tx, audit, loadHrCalendar, today, maxDays}) {
  const range = (from, to) => {
    if (!validDay(from) || !validDay(to) || to < from) fail('Choose a valid date range.');
    if ((Date.parse(to) - Date.parse(from)) / 86_400_000 + 1 > maxDays) fail(`Choose up to ${maxDays} days.`);
  };
  const holdSite = (db, site) => db.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['hr_dat_rectification:' + site.id]);
  const readManual = async (db, site, from, to) => (await db.query(`SELECT emp_id,a_form,name,designation,to_char(day,'YYYY-MM-DD') AS day,mark,file_name,uploaded_by,uploaded_at
    FROM hr_dat_manual WHERE site_id=$1 AND day BETWEEN $2::date AND $3::date ORDER BY emp_id,day`, [site.id, from, to])).rows;
  const readEdits = async (db, site, from, to) => (await db.query(`SELECT biometric_id,to_char(day,'YYYY-MM-DD') AS day,remark,edited_by
    FROM hr_dat_corrections WHERE site_id=$1 AND day BETWEEN $2::date AND $3::date`, [site.id, from, to])).rows
    .map(r => ({biometricId: r.biometric_id, day: r.day, remark: r.remark, by: r.edited_by}));
  const readLocks = async (db, site, from, to) => (await db.query(`SELECT to_char(day,'YYYY-MM-DD') AS day,locked_by,locked_at
    FROM hr_dat_locks WHERE site_id=$1 AND day BETWEEN $2::date AND $3::date ORDER BY day`, [site.id, from, to])).rows.map(r => ({day: r.day, by: r.locked_by, at: r.locked_at}));
  const manualRows = rows => rows.map(r => ({empId: r.emp_id, aForm: r.a_form, name: r.name, designation: r.designation, day: r.day, mark: r.mark}));

  /** What does not change with an upload or an edit: the punches, Employee Master and the HR calendar. */
  async function readSources(site, from, to, manual) {
    const register = await datRegister(pool, site, from, to);
    const punched = new Set(register.people.map(p => employeeNumber(p.code)).filter(Boolean));
    const others = [...new Set(manual.map(m => employeeNumber(m.empId)).filter(n => n && !punched.has(n)))];
    // By Employee ID at every site ({name:''} is never an A-Form site).
    const found = await matchIds(pool, {id: site.id, name: ''}, others);
    const master = new Map([...found].filter(([, m]) => m.matches === 1).map(([n, m]) => [n, {code: m.employeeCode, name: m.name, designation: m.designation, department: m.department}]));
    const staff = register.people.filter(p => !isDriverOrOperator(p.designation, p.department)).map(p => p.code);
    const marks = await loadHrCalendar(pool, [...staff, ...others], from, to, today());
    const calendar = new Map(marks.rows.map(r => [employeeNumber(r.code), new Map(r.days.filter(d => d.calendar).map(d => [d.date, d.calendar]))]));
    return {register, master, calendar, aForm: usesAForm(site.name)};
  }
  const build = (sources, manual, edits, locks) => buildRectification({...sources, manual: manualRows(manual), edits, locked: new Set(locks.map(l => l.day))});

  return async function rectification(profile, route, method, input, params) {
    if (route === 'dat/rectification' && method === 'GET') {
      const from = params.get('from'), to = params.get('to'); range(from, to);
      const site = await findSite(pool, params.get('site'));
      const [manual, edits, locks] = [await readManual(pool, site, from, to), await readEdits(pool, site, from, to), await readLocks(pool, site, from, to)];
      const last = manual.reduce((a, b) => !a || new Date(b.uploaded_at) > new Date(a.uploaded_at) ? b : a, null);
      const dates = datesOf(from, to), filled = new Set(manual.map(m => m.day));
      return {site: site.name, from, to, dates, locks, manualMissing: dates.filter(d => !filled.has(d)),
        manual: last ? {fileName: last.file_name, uploadedBy: last.uploaded_by, uploadedAt: last.uploaded_at} : null,
        people: last ? build(await readSources(site, from, to, manual), manual, edits, locks) : []};
    }
    if (route === 'dat/rectification/manual' && method === 'POST') {
      const from = input?.from, to = input?.to; range(from, to);
      const fileName = clean(input?.fileName, 200) || 'manual attendance.xlsx', {rows, duplicates} = cleanManual(input?.people, from, to);
      return tx(async db => {
        const site = await findSite(db, input?.site); await holdSite(db, site);
        const locks = await readLocks(db, site, from, to);
        if (locks.length) fail(`Attendance of ${dmy(locks[0].day)}${locks.length > 1 ? ` and ${locks.length - 1} more day${locks.length > 2 ? 's' : ''}` : ''} is locked. Choose dates that are not locked.`, 409);
        await db.query('DELETE FROM hr_dat_manual WHERE site_id=$1 AND day BETWEEN $2::date AND $3::date', [site.id, from, to]);
        await db.query(`INSERT INTO hr_dat_manual(site_id,emp_id,a_form,name,designation,day,mark,file_name,uploaded_by)
          SELECT $1,x.e,x.f,x.n,x.g,x.d::date,x.m,$8,$9 FROM unnest($2::text[],$3::text[],$4::text[],$5::text[],$6::text[],$7::text[]) AS x(e,f,n,g,d,m)`,
          [site.id, rows.map(r => r.empId), rows.map(r => r.aForm), rows.map(r => r.name), rows.map(r => r.designation), rows.map(r => r.day), rows.map(r => r.mark), fileName, profile.actor]);
        const employees = new Set(rows.map(r => r.empId)).size;
        await audit(db, profile.actor, 'UPLOAD_MANUAL_ATTENDANCE', {site: site.name, from, to, fileName, employees, days: rows.length});
        return {employees, days: rows.length, duplicates};
      });
    }
    if (route === 'dat/rectification/edit' && method === 'POST') {
      const date = input?.date, key = clean(input?.key, 80), target = input?.set, remark = clean(input?.remark, 200);
      // The dates on screen: a person's line (and a device outage day) depends on them, so the day is checked as it was shown.
      const from = validDay(input?.from) ? input.from : date, to = validDay(input?.to) ? input.to : date;
      if (!validDay(date) || !key) fail('Choose the employee and the date.');
      if (!['P', 'undo'].includes(target)) fail('The day can be changed to P only.');
      if (target === 'P' && remark.length < 3) fail('Write a remark for the correction.');
      range(from, to);
      if (date < from || date > to) fail('Choose a date inside the dates shown.');
      const site = await findSite(pool, input?.site);
      const register = await datRegister(pool, site, from, to);
      return tx(async db => {
        await holdSite(db, site);
        if ((await readLocks(db, site, date, date)).length) fail(`Attendance of ${dmy(date)} is locked.`, 409);
        const people = build({register, aForm: usesAForm(site.name)}, await readManual(db, site, from, to), [], []);
        const person = people.find(p => p.key === key), day = person?.days.find(d => d.date === date);
        if (day?.kind !== 'editable' || !person.editId) fail('Only a day that is MP, HD, DO or HM in biometric and P in the manual attendance can be edited.', 409);
        // An edit saved before editId is kept by biometric ID: replaced or undone together with the new one.
        await db.query('DELETE FROM hr_dat_corrections WHERE site_id=$1 AND day=$2::date AND biometric_id = ANY($3::text[])', [site.id, date, [person.editId, person.biometricId].filter(Boolean)]);
        if (target === 'P') await db.query('INSERT INTO hr_dat_corrections(site_id,biometric_id,day,remark,edited_by) VALUES($1,$2,$3::date,$4,$5)',
          [site.id, person.editId, date, remark, profile.actor]);
        await audit(db, profile.actor, target === 'P' ? 'CORRECT_BIO_ATTENDANCE' : 'UNDO_BIO_ATTENDANCE_CORRECTION', {site: site.name, key, code: person.code, date, bio: day.bio, remark});
        return {key, date, set: target, bio: day.bio, remark: target === 'P' ? remark : ''};
      });
    }
    if (route === 'dat/rectification/lock' && method === 'POST') {
      const from = input?.from, to = input?.to; range(from, to);
      if (to > today()) fail('A day that has not come yet cannot be locked.');
      const site = await findSite(pool, input?.site), before = await readManual(pool, site, from, to);
      const filled = new Set(before.map(m => m.day)), missing = datesOf(from, to).filter(d => !filled.has(d));
      if (missing.length) fail(`Upload the manual attendance of ${missing.map(dmy).slice(0, 5).join(', ')}${missing.length > 5 ? ' …' : ''} first.`, 409);
      const sources = await readSources(site, from, to, before);
      return tx(async db => {
        await holdSite(db, site);
        const manual = await readManual(db, site, from, to);
        if (JSON.stringify(manual) !== JSON.stringify(before)) fail('The manual attendance was just changed by someone else. Show it again, then lock.', 409);
        const locks = await readLocks(db, site, from, to), had = new Set(locks.map(l => l.day)), days = datesOf(from, to).filter(d => !had.has(d));
        if (!days.length) fail('These dates are already locked.', 409);
        const people = build(sources, manual, await readEdits(db, site, from, to), locks);
        const rows = people.flatMap(p => p.days.filter(d => !had.has(d.date)).map(d => ({p, d})));
        await db.query('INSERT INTO hr_dat_locks(site_id,day,locked_by) SELECT $1,x::date,$3 FROM unnest($2::text[]) AS x', [site.id, days, profile.actor]);
        if (rows.length) await db.query(`INSERT INTO hr_dat_final(site_id,day,person_key,employee_code,name,designation,department,status,bio_status,manual_mark,minutes,remark)
          SELECT $1,x.d::date,x.k,x.c,x.n,x.g,x.t,x.s,x.b,x.m,x.i,x.r
          FROM unnest($2::text[],$3::text[],$4::text[],$5::text[],$6::text[],$7::text[],$8::text[],$9::text[],$10::text[],$11::int[],$12::text[]) AS x(d,k,c,n,g,t,s,b,m,i,r)`,
          [site.id, rows.map(r => r.d.date), rows.map(r => r.p.key), rows.map(r => r.p.code), rows.map(r => r.p.name), rows.map(r => r.p.designation), rows.map(r => r.p.department),
            rows.map(r => r.d.final), rows.map(r => r.d.bio), rows.map(r => r.d.manual), rows.map(r => r.d.minutes), rows.map(r => r.d.remark)]);
        await audit(db, profile.actor, 'LOCK_ATTENDANCE', {site: site.name, from, to, days: days.length, employees: people.length});
        return {locked: days, employees: people.length};
      });
    }
    if (route === 'dat/final' && method === 'GET') {
      const from = params.get('from'), to = params.get('to'); range(from, to);
      const site = await findSite(pool, params.get('site')), dates = datesOf(from, to);
      const locks = await readLocks(pool, site, from, to), locked = new Set(locks.map(l => l.day));
      const byKey = new Map();
      const person = p => { let row = byKey.get(p.key); if (!row) { row = {key: p.key, code: p.code, name: p.name, designation: p.designation, department: p.department, cells: new Map()}; byKey.set(p.key, row); } return row; };
      if (locked.size < dates.length) {
        const manual = await readManual(pool, site, from, to);
        for (const p of build(await readSources(site, from, to, manual), manual, await readEdits(pool, site, from, to), locks))
          for (const d of p.days) if (!locked.has(d.date)) person(p).cells.set(d.date, {code: d.final, bio: d.bio, manual: d.manual, minutes: d.minutes, remark: d.remark});
      }
      if (locked.size) for (const r of (await pool.query(`SELECT to_char(day,'YYYY-MM-DD') AS day,person_key,employee_code,name,designation,department,status,bio_status,manual_mark,minutes,remark
        FROM hr_dat_final WHERE site_id=$1 AND day BETWEEN $2::date AND $3::date`, [site.id, from, to])).rows)
        person({key: r.person_key, code: r.employee_code, name: r.name, designation: r.designation, department: r.department})
          .cells.set(r.day, {code: r.status, bio: r.bio_status, manual: r.manual_mark, minutes: r.minutes, remark: r.remark});
      const people = [...byKey.values()].map(({cells, ...p}) => {
        const days = dates.map(date => ({date, ...(cells.get(date) || {code: '', bio: '', manual: '', minutes: 0, remark: ''})}));
        return {...p, days, totals: finalTotals(days.map(d => d.code))};
      }).sort((a, b) => a.name.localeCompare(b.name) || a.code.localeCompare(b.code));
      return {site: site.name, from, to, dates, locks, people};
    }
    fail('Not found', 404);
  };
}
