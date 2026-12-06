// Paid Training Master (owner, 1 Dec 2026): "create a new master name Paid Training form for drivers and operators".
//
// Master Configuration › Paid Training Master keeps one form per paid training of a driver or an operator: who (taken
// from Employee Master by Employee ID, inside the login's sites), what training, on which vehicle / equipment, by which
// trainer, the dates, and the rate per day. The server counts the days (both dates included) and the amount
// (days × rate), so the screen can never send its own total.
//
// Only a driver or an operator is taken (`isDriverOrOperator`, the same rule as the attendance register: "Driver
// Trainer", "Data Entry OP" and the like are staff). A person who has LEFT, an Employee ID on two lines of Employee
// Master, and a training whose dates overlap another training of the same person (CMPL123 = CMLL123 = 123) are refused.
// A form is never deleted: Cancel (with a reason) keeps it under "Show cancelled". Every add and cancel is audited.
import {randomUUID} from 'node:crypto';
import {grantedMenus} from './modules.mjs';
import {siteIds} from './scope.mjs';
import {employeeNumber} from './employee-number.mjs';
import {registerLines} from './employee-master-register.mjs';
import {isDriverOrOperator} from './attendance-policy.mjs';

const fail = (message, status = 400) => Object.assign(new Error(message), {status});
const text = value => value === null || value === undefined ? '' : String(value).trim();
const isDate = value => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
const indiaDay = () => new Intl.DateTimeFormat('en-CA', {timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit'}).format(new Date());
const addDays = (date, days) => new Date(Date.parse(date + 'T00:00:00Z') + days * 86_400_000).toISOString().slice(0, 10);
const plain = (value, max) => !value.includes('\0') && value.length <= max;

export const TRAINING_TYPES = ['Induction', 'New vehicle / equipment', 'Refresher', 'Safety', 'Other'];
export const TRAINING_BACK_DAYS = 92, TRAINING_AHEAD_DAYS = 31, TRAINING_MAX_DAYS = 90, RATE_MAX = 10_000, FIND_LIMIT = 20;

/** Days of a training, both dates included (0 when the dates are not a valid range). */
export const trainingDays = (from, to) => isDate(from) && isDate(to) && to >= from ? Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1 : 0;
/** Days × rate, to the paisa. */
export const trainingAmount = (days, rate) => Math.round(days * rate * 100) / 100;

async function access(db, profile) {
  if (!grantedMenus(profile).has('Master Configuration')) throw fail('Master Configuration access is required.', 403);
  return siteIds(db, profile);
}

const formColumns = `t.id,t.employee_id AS "employeeId",t.name,t.site,t.department,t.designation,t.training_type AS "trainingType",
  t.vehicle,t.trainer,to_char(t.from_date,'YYYY-MM-DD') AS "fromDate",to_char(t.to_date,'YYYY-MM-DD') AS "toDate",t.days,
  t.rate::float8 AS rate,t.amount::float8 AS amount,t.remarks,t.added_by AS "addedBy",t.added_at AS "addedAt",
  coalesce(t.cancelled_by,'') AS "cancelledBy",t.cancelled_at AS "cancelledAt",coalesce(t.cancel_reason,'') AS "cancelReason"`;
const person = row => ({employeeId: text(row.data?.employeeId), name: text(row.name || row.data?.name), site: text(row.site_name), siteId: row.site_id || null,
  department: text(row.data?.department), designation: text(row.data?.designation), status: text(row.data?.status).toUpperCase()});

/** The checked form, or an error naming the first thing to correct. */
export function checkTrainingForm(input, today) {
  const trainingType = text(input?.trainingType), vehicle = text(input?.vehicle), trainer = text(input?.trainer), remarks = text(input?.remarks);
  const fromDate = text(input?.fromDate), toDate = text(input?.toDate), rate = Number(input?.rate);
  if (!TRAINING_TYPES.includes(trainingType)) throw fail('Choose the training type.');
  if (!plain(vehicle, 100)) throw fail('Vehicle / equipment: at most 100 letters.');
  if (trainer.length < 2 || !plain(trainer, 100)) throw fail('Write the trainer\'s name (2 to 100 letters).');
  if (!plain(remarks, 500)) throw fail('Remarks: at most 500 letters.');
  if (!isDate(fromDate)) throw fail('Choose the date the training starts.');
  if (!isDate(toDate)) throw fail('Choose the date the training ends.');
  if (toDate < fromDate) throw fail('The training cannot end before it starts.');
  if (fromDate < addDays(today, -TRAINING_BACK_DAYS)) throw fail(`The training can start at most ${TRAINING_BACK_DAYS} days back.`);
  if (fromDate > addDays(today, TRAINING_AHEAD_DAYS)) throw fail(`The training can start at most ${TRAINING_AHEAD_DAYS} days ahead.`);
  const days = trainingDays(fromDate, toDate);
  if (days > TRAINING_MAX_DAYS) throw fail(`A training is at most ${TRAINING_MAX_DAYS} days.`);
  if (!Number.isFinite(rate) || rate <= 0 || rate > RATE_MAX || Math.round(rate * 100) !== rate * 100) throw fail(`Enter the rate per day in rupees (more than 0, at most ${RATE_MAX.toLocaleString('en-IN')}, up to two decimals).`);
  return {trainingType, vehicle, trainer, remarks, fromDate, toDate, days, rate, amount: trainingAmount(days, rate)};
}

export function createPaidTraining(pool, {today = indiaDay} = {}) {
  const lookup = async (db, scope, number) => (await db.query(`${registerLines(true)} SELECT id,site_id,site_name,name,data FROM lines
    WHERE ($1::uuid[] IS NULL OR site_id=ANY($1)) AND hr_employee_number(data->>'employeeId')=$2`, [scope, number])).rows;
  return {
    /**
     * ?find=text: up to 20 employees of Employee Master (Employee ID or name), each marked whether it can be taken.
     * Otherwise the forms: active ones, and with ?cancelled=1 the cancelled ones too.
     */
    async paidTrainings(profile, params) {
      const scope = await access(pool, profile);
      const find = text(params?.get?.('find')).slice(0, 100);
      if (find) {
        if (find.length < 2) return {employees: []};
        const number = employeeNumber(find);
        const {rows} = await pool.query(`${registerLines(true)} SELECT id,site_id,site_name,name,data FROM lines
          WHERE ($1::uuid[] IS NULL OR site_id=ANY($1))
            AND (($2<>'' AND hr_employee_number(data->>'employeeId')=$2) OR strpos(lower(concat_ws(' ',name,data->>'employeeId')),lower($3))>0)
          ORDER BY (hr_employee_number(data->>'employeeId')=$2) DESC,lower(name),id LIMIT ${FIND_LIMIT}`, [scope, number, find]);
        return {employees: rows.map(row => {
          const found = person(row);
          return {...found, siteId: undefined, driverOrOperator: isDriverOrOperator(found.designation, found.department)};
        })};
      }
      const cancelled = params?.get?.('cancelled') === '1';
      const {rows} = await pool.query(`SELECT ${formColumns} FROM hr_paid_trainings t
        WHERE ($1::uuid[] IS NULL OR t.site_id=ANY($1)) AND ($2 OR t.cancelled_at IS NULL)
        ORDER BY (t.cancelled_at IS NOT NULL),t.from_date DESC,lower(t.name),t.added_at`, [scope, cancelled]);
      return {forms: rows, today: today(), types: TRAINING_TYPES, maxDays: TRAINING_MAX_DAYS};
    },
    async addPaidTraining(profile, input) {
      const scope = await access(pool, profile);
      const number = employeeNumber(input?.employeeId);
      if (!number) throw fail('Enter a valid Employee ID.');
      const form = checkTrainingForm(input, today());
      const db = await pool.connect();
      try {
        await db.query('BEGIN');
        await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['paid-training:' + number]);
        const found = await lookup(db, scope, number);
        if (!found.length) throw fail(`Employee ID ${text(input.employeeId)} is not in Employee Master, or is outside your sites.`, 404);
        if (found.length > 1) throw fail(`Employee ID ${text(input.employeeId)} is on more than one line of Employee Master. Correct that first.`, 409);
        const employee = person(found[0]);
        if (employee.status === 'LEFT') throw fail(`${employee.name} has left. A paid training is not recorded for a person who has left.`, 409);
        if (!isDriverOrOperator(employee.designation, employee.department)) {
          throw fail(`${employee.name} is not a driver or an operator (${employee.designation || 'no designation'}). The Paid Training form is for drivers and operators only.`, 409);
        }
        const clash = (await db.query(`SELECT to_char(from_date,'DD-MM-YYYY') AS from_date,to_char(to_date,'DD-MM-YYYY') AS to_date FROM hr_paid_trainings
          WHERE employee_number=$1 AND cancelled_at IS NULL AND from_date<=$3::date AND to_date>=$2::date LIMIT 1`, [number, form.fromDate, form.toDate])).rows[0];
        if (clash) throw fail(`${employee.name} (${employee.employeeId}) already has a paid training from ${clash.from_date} to ${clash.to_date}. The dates cannot overlap.`, 409);
        const id = randomUUID();
        await db.query(`INSERT INTO hr_paid_trainings(id,employee_number,employee_id,name,site_id,site,department,designation,training_type,vehicle,trainer,
          from_date,to_date,days,rate,amount,remarks,added_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::date,$13::date,$14,$15,$16,$17,$18)`,
        [id, number, employee.employeeId, employee.name, employee.siteId, employee.site, employee.department, employee.designation, form.trainingType, form.vehicle,
          form.trainer, form.fromDate, form.toDate, form.days, form.rate, form.amount, form.remarks, profile.actor]);
        await db.query("INSERT INTO hr_audit(actor,action,kind,record_id,detail) VALUES($1,'ADD','paidTrainings',$2,$3)",
          [profile.actor, id, {employeeId: employee.employeeId, name: employee.name, site: employee.site, ...form}]);
        await db.query('COMMIT');
        return {added: true, id, employeeId: employee.employeeId, name: employee.name, fromDate: form.fromDate, toDate: form.toDate, days: form.days, amount: form.amount};
      } catch (error) {
        await db.query('ROLLBACK').catch(() => {});
        throw error;
      } finally { db.release(); }
    },
    async cancelPaidTraining(profile, id, input) {
      const scope = await access(pool, profile);
      const reason = text(input?.reason);
      if (reason.length < 5 || !plain(reason, 500)) throw fail('Write why this training is cancelled (5 to 500 letters).');
      const db = await pool.connect();
      try {
        await db.query('BEGIN');
        const form = (await db.query(`SELECT id,employee_id,name,site,to_char(from_date,'YYYY-MM-DD') AS from_date,to_char(to_date,'YYYY-MM-DD') AS to_date,amount::float8 AS amount
          FROM hr_paid_trainings WHERE id=$1 AND cancelled_at IS NULL AND ($2::uuid[] IS NULL OR site_id=ANY($2)) FOR UPDATE`, [id, scope])).rows[0];
        if (!form) throw fail('This training form is not active any more.', 404);
        await db.query('UPDATE hr_paid_trainings SET cancelled_by=$2,cancelled_at=now(),cancel_reason=$3 WHERE id=$1', [id, profile.actor, reason]);
        await db.query("INSERT INTO hr_audit(actor,action,kind,record_id,detail) VALUES($1,'CANCEL','paidTrainings',$2,$3)",
          [profile.actor, id, {employeeId: form.employee_id, name: form.name, site: form.site, fromDate: form.from_date, toDate: form.to_date, amount: form.amount, reason}]);
        await db.query('COMMIT');
        return {cancelled: true};
      } catch (error) {
        await db.query('ROLLBACK').catch(() => {});
        throw error;
      } finally { db.release(); }
    },
  };
}
