/* Smart Search, as in Pulse-II (caliber-mis shared/smart-search.mjs): every word typed must be found, in any order and
 * in any column; capitals, accents, dashes, brackets and spaces do not count, so "jayant ex17" finds "EX-17" at Jayant
 * OB and "vijaykumar" finds "VIJAY KUMAR". One thing is stricter than Pulse-II: letters are joined inside one value
 * only, never across two columns, so the end of a phone number and the start of an Aadhaar never make a match.
 * Every search box of HR uses this file: the pages (src), and the two lists the server searches (smartSearchSql). */

const values = value => Array.isArray(value) ? value.flatMap(values)
  : value && typeof value === 'object' ? Object.values(value).flatMap(values) : [String(value ?? '')];

const normalize = text => text.normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase()
  .replace(/[^\p{L}\p{N}\p{M}]+/gu,' ').trim();

export const normalizeSearchText = value => normalize(values(value).join(' '));

/** A test for one search, to use on many lines: the words are read once. */
export function smartMatcher(query) {
  const text = normalizeSearchText(query), words = text ? text.split(' ') : [];
  if (!words.length) return () => true;
  return (...parts) => {
    const cells = values(parts).map(normalize).filter(Boolean);
    const plain = cells.join(' '), joined = cells.map(cell => cell.replaceAll(' ','')).join(' ');
    return words.every(word => plain.includes(word) || joined.includes(word));
  };
}
let last = {query: '', matches: smartMatcher('')};
/** One line against one search; the same search on the next line does not read its words again. */
export function matchesSmartSearch(query, ...parts) {
  const text = String(query ?? '');
  if (text !== last.query) last = {query: text, matches: smartMatcher(text)};
  return last.matches(...parts);
}

/** The same test in PostgreSQL. `parameter` holds normalizeSearchText(what was typed); '' finds every line. */
export function smartSearchSql(expressions, parameter) {
  const text = `lower(concat_ws('|',${expressions.join(',')}))`;
  return `(${parameter}='' OR (SELECT bool_and(strpos(t.plain,w.word)>0 OR strpos(t.joined,w.word)>0)
    FROM (SELECT ${text} AS plain, regexp_replace(${text},'[^[:alnum:]|]+','','g') AS joined OFFSET 0) t,
      unnest(string_to_array(${parameter},' ')) AS w(word)))`;
}
