/* Smart sorting for every HR Pulse table (owner, 30 Nov 2026, sorting audit part 1; the same rules as Pulse-II's
 * src/sort-rows.mjs). One click on a heading sorts low to high, a second high to low, a third goes back to the order
 * the table opened in. A column is read for what it holds: ₹ amounts with Indian commas, percentages, dates written
 * 29-11-2026 / 29 Nov 2026 / 2026-11-29 (with a time after them), months, times of day, IDs with numbers. A blank,
 * "—", "-" or N/A stays at the bottom in both directions. */

export type SortDirection = 'asc' | 'desc';
export type SortLevel = {key: string; direction: SortDirection};
/** `then` (owner, 6 Dec 2026, custom sort): the second and third column, which order the lines the first leaves equal. */
export type SortState = SortLevel & {then?: SortLevel[]};
export const SORT_LEVEL_MAX = 3;
export const NO_SORT: SortState = {key: '', direction: 'asc'};

export const sortCollator = new Intl.Collator('en', {numeric: true, sensitivity: 'base'});

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MONTH_NAMES = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];

/** "Nov", "Nov.", "November", "Sept" → 0-11; anything else → -1. */
function monthIndex(word: string) {
  const text = String(word || '').toLowerCase().replace(/\.$/, '');
  if (text.length < 3) return -1;
  const short = MONTHS.indexOf(text.slice(0, 3));
  if (short < 0) return -1;
  return text.length === 3 || text === 'sept' || MONTH_NAMES[short] === text ? short : -1;
}

/** "14:05", "14:05:30", "2:05 pm", "02:05 PM" → seconds after midnight; anything else → null. */
function clockSeconds(value: string): number | null {
  const match = String(value || '').trim().match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([ap])\.?\s*m\.?$|^(\d{1,2}):(\d{2})(?::(\d{2}))?$/i);
  if (!match) return null;
  const twelve = Boolean(match[4]);
  let hour = Number(twelve ? match[1] : match[5]);
  const minute = Number(twelve ? match[2] : match[6]), second = Number((twelve ? match[3] : match[7]) || 0);
  if (minute > 59 || second > 59) return null;
  if (twelve) {
    if (hour < 1 || hour > 12) return null;
    hour = (hour % 12) + (match[4].toLowerCase() === 'p' ? 12 : 0);
  } else if (hour > 23) return null;
  return hour * 3600 + minute * 60 + second;
}

const fullYear = (year: string) => year.length === 2 ? 2000 + Number(year) : Number(year);

/** A date with an optional time after it, as a number that sorts in time order. */
function dateValue(year: number, month: number, day: number, time = ''): number | null {
  if (month < 0 || month > 11 || day < 1 || day > 31) return null;
  const seconds = time ? clockSeconds(time.replace(/^[,\sT]+/, '')) : 0;
  if (seconds === null) return null;
  const stamp = Date.UTC(year, month, day);
  return Number.isNaN(stamp) ? null : stamp + seconds * 1000;
}

const AMOUNT = /^([-−]?)\s*(?:₹|rs\.?|inr)?\s*([-−]?)\s*(\d[\d,]*(?:\.\d+)?|\.\d+)\s*(%|\/-)?$/i;
const COMMAS = /^\d{1,3}(?:,\d{2})*(?:,\d{3})?(?:\.\d+)?$|^\d{1,3}(?:,\d{3})+(?:\.\d+)?$/;

/** What a cell holds, as a number where it is an amount, a date, a month or a time; otherwise its text. */
export function comparableValue(value: unknown): number | string {
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (typeof value === 'number') return value;
  const text = String(value ?? '').trim();
  if (!text) return text;
  const amount = text.match(AMOUNT);
  if (amount && (!amount[3].includes(',') || COMMAS.test(amount[3]))) {
    const number = Number(amount[3].replaceAll(',', ''));
    if (Number.isFinite(number)) return amount[1] || amount[2] ? -number : number;
  }
  const indianDate = text.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})(?:[,\s]+(.*))?$/);
  if (indianDate) {
    const stamp = dateValue(fullYear(indianDate[3]), Number(indianDate[2]) - 1, Number(indianDate[1]), indianDate[4]);
    if (stamp !== null) return stamp;
  }
  const isoDate = text.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T\s](\d{1,2}:\d{2}(?::\d{2})?)(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?)?$/);
  if (isoDate) {
    const stamp = dateValue(Number(isoDate[1]), Number(isoDate[2]) - 1, Number(isoDate[3]), isoDate[4]);
    if (stamp !== null) return stamp;
  }
  const wordDate = text.match(/^(\d{1,2})(?:st|nd|rd|th)?[\s\-/]+([A-Za-z]{3,9}\.?)[\s\-/,]+(\d{4}|\d{2})(?:[,\s]+(.*))?$/);
  if (wordDate) {
    const stamp = dateValue(fullYear(wordDate[3]), monthIndex(wordDate[2]), Number(wordDate[1]), wordDate[4]);
    if (stamp !== null) return stamp;
  }
  const monthLabel = text.match(/^([A-Za-z]{3,9}\.?)[\s\-/,']+(\d{4}|\d{2})$/);
  if (monthLabel && monthIndex(monthLabel[1]) >= 0) return Date.UTC(fullYear(monthLabel[2]), monthIndex(monthLabel[1]), 1);
  const seconds = clockSeconds(text);
  if (seconds !== null) return seconds;
  return text;
}

/** A cell with nothing in it: blank, or a dash standing for nothing. */
export const emptySortValue = (value: unknown) => value === null || value === undefined || (typeof value === 'string' && /^(?:|—|–|-|--|n\/a)$/i.test(value.trim()));

/** One click on a heading: low to high, then high to low, then the order the table opened in. A table that opened
 * sorted by this column keeps going round between its two directions, so every click changes something. An empty
 * key (the third click of SortableHeader) also goes back to the opening order. */
export function nextSort(current: SortState = NO_SORT, key: string, initial: SortState = NO_SORT): SortState {
  const opening: SortState = {key: initial.key || '', direction: initial.direction === 'desc' ? 'desc' : 'asc'};
  if (!key) return opening;
  if (current.key !== key) return {key, direction: 'asc'};
  if (current.direction !== 'desc') return {key, direction: 'desc'};
  return opening.key === key ? {key, direction: 'asc'} : opening;
}

/** The columns of a sort in order: the first, then its `then`; a column once, three at most. */
export function sortLevels(sort: SortState | null | undefined): SortLevel[] {
  if (!sort?.key) return [];
  const seen = new Set<string>(), levels: SortLevel[] = [];
  for (const level of [sort, ...(Array.isArray(sort.then) ? sort.then : [])]) {
    const key = String(level?.key || '');
    if (!key || seen.has(key)) continue;
    seen.add(key);
    levels.push({key, direction: level.direction === 'desc' ? 'desc' : 'asc'});
    if (levels.length === SORT_LEVEL_MAX) break;
  }
  return levels;
}
const fromLevels = (levels: SortLevel[]): SortState => !levels.length ? NO_SORT : levels.length === 1 ? levels[0] : {...levels[0], then: levels.slice(1)};

/** "Then sort by this column" (the + on a heading, or Shift + click): a column not in the sort is added after the
 * others; one already in it turns round, and a second or third column turned round twice leaves the sort. */
export function addSortLevel(current: SortState = NO_SORT, key: string): SortState {
  const levels = sortLevels(current);
  if (!key) return fromLevels(levels);
  const at = levels.findIndex(level => level.key === key);
  if (at < 0) return fromLevels(levels.length < SORT_LEVEL_MAX ? [...levels, {key, direction: 'asc'}] : [...levels.slice(0, -1), {key, direction: 'asc'}]);
  if (levels[at].direction === 'asc') return fromLevels(levels.map((level, index) => index === at ? {key, direction: 'desc' as const} : level));
  return fromLevels(at === 0 ? levels.map((level, index) => index === 0 ? {key, direction: 'asc' as const} : level) : levels.filter((_, index) => index !== at));
}

/** Rows in the order of a sort; the rows themselves are never changed. Equal values keep the order they came in. */
export function sortRows<T>(rows: readonly T[], sort: SortState, valueOf: (row: T, key: string) => unknown): T[] {
  if (!sort.key) return [...rows];
  const levels = sortLevels(sort);
  if (levels.length > 1) return rows.map((row, index) => ({row, index, cells: levels.map(level => { const raw = valueOf(row, level.key); return {empty: emptySortValue(raw), value: comparableValue(raw)}; })}))
    .sort((left, right) => {
      for (let at = 0; at < levels.length; at++) {
        const a = left.cells[at], b = right.cells[at];
        let result: number;
        if (a.empty || b.empty) result = a.empty === b.empty ? 0 : a.empty ? 1 : -1;
        else {
          result = typeof a.value === 'number' && typeof b.value === 'number' ? a.value - b.value : sortCollator.compare(String(a.value), String(b.value));
          if (levels[at].direction === 'desc') result = -result;
        }
        if (result) return result;
      }
      return left.index - right.index;
    }).map(({row}) => row);
  return rows.map((row, index) => {
    const raw = valueOf(row, sort.key);
    return {row, index, empty: emptySortValue(raw), value: comparableValue(raw)};
  }).sort((left, right) => {
    if (left.empty || right.empty) return left.empty === right.empty ? left.index - right.index : left.empty ? 1 : -1;
    const a = left.value, b = right.value;
    const result = typeof a === 'number' && typeof b === 'number' ? a - b : sortCollator.compare(String(a), String(b));
    if (!result) return left.index - right.index;
    return sort.direction === 'asc' ? result : -result;
  }).map(({row}) => row);
}
