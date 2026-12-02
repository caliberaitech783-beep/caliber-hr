// Salary Head Master rules (owner, 2 Dec 2026, with the old ERP's "Employee Salary" form: "create this master where user
// needs to fill the salary heads like mess", then "i need it site wise and need to add other heads also...provision for
// adding new heads"). Shared by the server (salary-heads.mjs, mis-salary-details.mjs) and the screen (SalaryHeadMaster.tsx).
//
//  - A head has a code ("Word for Formula": BASIC, GOVBASIC, FOODALLOWANCE…), a name, Earning / Deduction and per day /
//    per month. HR adds new heads; a head is never deleted, only switched off, because saved entries name it.
//  - A value is a rupee amount (1409, 150.50) or a formula of other heads' words: GOVBASIC = BASIC, HRA = BASIC * 5 / 100,
//    ROUND(BASIC * 0.0833). Words, numbers, + - * / ( ) and ROUND / MIN / MAX only; nothing else is ever evaluated.
//  - Site-wise: each site has one set of values per HPC skill category (A–D) from an effective date. A person's own entry
//    (an exception) changes only the heads it names, over their site's set.
// Reference (owner, 2 Dec 2026: GOVBASIC is "reference only"): shown and usable in formulas, never paid or deducted.
export const HEAD_TYPES = Object.freeze(['Earning', 'Deduction', 'Reference']);
export const HEAD_PER = Object.freeze(['day', 'month']);
export const SKILLS = Object.freeze([
  {code: 'A', label: 'A – Unskilled'}, {code: 'B', label: 'B – Semi-Skilled'},
  {code: 'C', label: 'C – Skilled'}, {code: 'D', label: 'D – Highly Skilled'},
]);
export const FUNCTIONS = Object.freeze(['ROUND', 'MIN', 'MAX']);
export const MAX_HEADS = 60, MAX_VALUE = 10_000_000, MAX_FORMULA = 200;
/** The heads of the old ERP's form, put in once (schema.sql); HR adds the rest. */
export const STARTING_HEADS = Object.freeze([
  {code: 'BASIC', name: 'Basic', type: 'Earning', per: 'day', order: 1},
  {code: 'GOVBASIC', name: 'Govt Basic', type: 'Reference', per: 'day', order: 2},
  {code: 'FOODALLOWANCE', name: 'Food Allowance', type: 'Earning', per: 'day', order: 3},
]);

const fail = message => Object.assign(new Error(message), {status: 400});
const text = value => value === null || value === undefined ? '' : String(value).trim();
const round2 = n => Math.round((n + Number.EPSILON) * 100) / 100;

/** A head code as typed ("Food allowance" → FOODALLOWANCE); '' when it cannot be one. */
export function headCode(value) {
  const code = text(value).toUpperCase().replace(/[\s.-]+/g, '');
  return /^[A-Z][A-Z0-9_]{1,19}$/.test(code) && !FUNCTIONS.includes(code) ? code : '';
}

/** A head as typed, checked. */
export function cleanHead(input) {
  const code = headCode(input?.code), name = text(input?.name).replace(/\s+/g, ' ');
  if (!code) throw fail('Word for Formula: 2 to 20 capital letters, numbers or _ , starting with a letter (not ROUND, MIN or MAX).');
  if (name.length < 2 || name.length > 60) throw fail('Head name: 2 to 60 letters.');
  if (!HEAD_TYPES.includes(input?.type)) throw fail('Choose Earning, Deduction or Reference.');
  if (!HEAD_PER.includes(input?.per)) throw fail('Choose per day or per month.');
  const remark = text(input?.remark);
  if (remark.length > 200) throw fail('Remark: at most 200 letters.');
  return {code, name, type: input.type, per: input.per, remark};
}

function tokens(source) {
  const out = [], re = /\s*(?:(\d+(?:\.\d+)?)|([A-Za-z][A-Za-z0-9_]*)|([-+*/(),]))/y;
  let at = 0;
  const body = source.replace(/\s+$/, '');
  while (at < body.length) {
    re.lastIndex = at;
    const m = re.exec(body);
    if (!m) throw fail(`"${body.slice(at).trim().slice(0, 10)}" cannot be read in a formula.`);
    out.push(m[1] ? {n: Number(m[1])} : m[2] ? {w: m[2].toUpperCase()} : {op: m[3]});
    at = re.lastIndex;
  }
  return out;
}

/** The formula read into a tree. Throws a 400 naming what is wrong. */
export function parseFormula(source) {
  const list = tokens(text(source).replace(/^=/, ''));
  if (!list.length) throw fail('The formula is empty.');
  let i = 0;
  const peek = () => list[i], isOp = op => list[i]?.op === op;
  const expr = () => {
    let node = term();
    while (isOp('+') || isOp('-')) { const op = list[i++].op; node = {op, a: node, b: term()}; }
    return node;
  };
  const term = () => {
    let node = factor();
    while (isOp('*') || isOp('/')) { const op = list[i++].op; node = {op, a: node, b: factor()}; }
    return node;
  };
  const factor = () => {
    const t = peek();
    if (!t) throw fail('The formula ends too early.');
    if (t.op === '-' || t.op === '+') { i++; const inner = factor(); return t.op === '-' ? {neg: inner} : inner; }
    if (t.n !== undefined) { i++; return {n: t.n}; }
    if (t.op === '(') { i++; const inner = expr(); if (!isOp(')')) throw fail('A bracket is not closed.'); i++; return inner; }
    if (t.w) {
      i++;
      if (!isOp('(')) return {w: t.w};
      if (!FUNCTIONS.includes(t.w)) throw fail(`${t.w}( ) is not a formula function. Use ROUND, MIN or MAX.`);
      i++;
      const args = [expr()];
      while (isOp(',')) { i++; args.push(expr()); }
      if (!isOp(')')) throw fail(`${t.w}( is not closed.`);
      i++;
      if (t.w === 'ROUND' && args.length > 2) throw fail('ROUND takes a value and, if wanted, the number of decimals.');
      return {fn: t.w, args};
    }
    throw fail(`"${t.op}" is out of place in the formula.`);
  };
  const tree = expr();
  if (i < list.length) throw fail(`"${list[i].op ?? list[i].w ?? list[i].n}" is out of place in the formula.`);
  return tree;
}

/** The head words a formula uses. */
export function formulaWords(tree, out = new Set()) {
  if (tree.w) out.add(tree.w);
  for (const part of [tree.a, tree.b, tree.neg, ...(tree.args || [])]) if (part) formulaWords(part, out);
  return out;
}

const AMOUNT = /^\d+(\.\d{1,2})?$/;
/** A value as typed: {amount} for a rupee amount, {formula, words} for a formula. Throws a 400. */
export function readValue(value, where = 'Value') {
  const typed = text(value), raw = /^[\d,]+(\.\d+)?$/.test(typed) ? typed.replace(/,/g, '') : typed;
  if (!raw) return null;
  if (AMOUNT.test(raw)) {
    const amount = Number(raw);
    if (amount > MAX_VALUE) throw fail(`${where}: at most ₹${MAX_VALUE.toLocaleString('en-IN')}.`);
    return {amount};
  }
  if (raw.length > MAX_FORMULA) throw fail(`${where}: a formula is at most ${MAX_FORMULA} letters.`);
  try {
    const tree = parseFormula(raw);
    return {formula: raw.replace(/^=/, '').replace(/\s+/g, ' ').toUpperCase(), words: [...formulaWords(tree)], tree};
  } catch (error) {
    throw fail(`${where}: ${error.message}`);
  }
}

function run(tree, get) {
  if (tree.n !== undefined) return tree.n;
  if (tree.w) return get(tree.w);
  if (tree.neg) return -run(tree.neg, get);
  if (tree.fn) {
    const args = tree.args.map(a => run(a, get));
    if (tree.fn === 'ROUND') { const p = 10 ** Math.max(0, Math.min(4, Math.trunc(args[1] ?? 0))); return Math.round((args[0] + Number.EPSILON) * p) / p; }
    return tree.fn === 'MIN' ? Math.min(...args) : Math.max(...args);
  }
  const a = run(tree.a, get), b = run(tree.b, get);
  if (tree.op === '/') { if (b === 0) throw fail('A formula divides by zero.'); return a / b; }
  return tree.op === '+' ? a + b : tree.op === '-' ? a - b : a * b;
}

/**
 * Every head's rupee value from values {CODE: '1409' | 'BASIC * 5 / 100'}. Returns {values: {CODE: number}, errors:
 * {CODE: message}}: a formula naming a head with no value, or heads that name each other in a circle, is an error for
 * that head only.
 */
export function evaluateHeads(values) {
  const read = {}, out = {}, errors = {}, busy = new Set();
  for (const [code, value] of Object.entries(values || {})) {
    try { const v = readValue(value, code); if (v) read[code] = v; } catch (error) { errors[code] = error.message; }
  }
  const get = code => {
    if (code in out) return out[code];
    if (errors[code]) throw fail(`${code} has an error`);
    const v = read[code];
    if (!v) throw fail(`${code} has no value`);
    if (busy.has(code)) throw fail(`${code} uses itself through other heads`);
    busy.add(code);
    try {
      const result = v.amount !== undefined ? v.amount : run(v.tree, get);
      if (!Number.isFinite(result)) throw fail(`${code} is not a number`);
      return (out[code] = round2(result));
    } finally { busy.delete(code); }
  };
  for (const code of Object.keys(read)) {
    try { get(code); } catch (error) { if (!errors[code]) errors[code] = error.message; }
  }
  return {values: out, errors};
}

/**
 * The values of an entry as typed, checked against the heads: only heads on the master (switched on, unless the head
 * was already in the entry being replaced), at least one value, every formula working. Returns {CODE: text}.
 */
export function cleanHeadValues(input, heads, {allowOff = []} = {}) {
  const known = new Map((heads || []).map(h => [h.code, h]));
  const values = {};
  for (const [key, value] of Object.entries(input && typeof input === 'object' ? input : {})) {
    const raw = text(value);
    if (!raw) continue;
    const code = headCode(key), head = known.get(code);
    if (!head) throw fail(`${text(key) || 'A head'} is not on the Salary Head Master. Add the head first.`);
    if (!head.active && !allowOff.includes(code)) throw fail(`${head.name} (${code}) is switched off.`);
    const v = readValue(raw, `${head.name} (${code})`);
    values[code] = v.amount !== undefined ? String(v.amount) : v.formula;
  }
  if (!Object.keys(values).length) throw fail('Enter the value of at least one head.');
  if (Object.keys(values).length > MAX_HEADS) throw fail(`At most ${MAX_HEADS} heads.`);
  return values;
}

/** An entry's values checked on their own (a site set): every formula must give a number. */
export function checkComplete(values) {
  const {errors} = evaluateHeads(values);
  const first = Object.entries(errors)[0];
  if (first) throw fail(first[1].startsWith(first[0] + ':') ? first[1] : `${first[0]}: ${first[1]}.`);
}

/** The latest entry from on or before the date (entries: [{effectiveFrom, ...}], not cancelled). */
export function entryOn(entries, date) {
  let best = null;
  for (const e of entries || []) if (e.effectiveFrom <= date && (!best || e.effectiveFrom > best.effectiveFrom)) best = e;
  return best;
}

/**
 * A person's heads on a date: the site's set for their skill category, with their own entry's heads over it.
 * siteEntries: the site's entries of that category; personEntries: the person's own. Returns null when neither has one,
 * else {values, errors, from: {CODE: 'site' | 'employee'}, siteEntry, personEntry}.
 */
export function personHeads(siteEntries, personEntries, date) {
  const site = entryOn(siteEntries, date), own = entryOn(personEntries, date);
  if (!site && !own) return null;
  const typed = {...(site?.heads || {}), ...(own?.heads || {})};
  const from = Object.fromEntries(Object.keys(typed).map(code => [code, own?.heads && code in own.heads ? 'employee' : 'site']));
  return {...evaluateHeads(typed), from, siteEntry: site, personEntry: own};
}

/** Financial year of a date: 2026-11-04 → 26-27. */
export const financialYear = date => {
  const [y, m] = text(date).slice(0, 7).split('-').map(Number);
  const start = m >= 4 ? y : y - 1;
  return `${String(start).slice(2)}-${String(start + 1).slice(2)}`;
};
/** The entry number shown, as the old ERP numbered its forms: SHM/26-27/000017. */
export const entryNo = (number, addedAt) => `SHM/${financialYear(addedAt)}/${String(number).padStart(6, '0')}`;
