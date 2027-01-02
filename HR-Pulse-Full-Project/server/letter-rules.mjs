// Official Correspondence: the rules of a letter that need no database (owner, 2 Jan 2027: bulk letters, employee history and
// register; docs/Official-Correspondence-Bulk-And-History-Preview.html, all 12 suggested answers). Shared by letters.mjs and the screen.
export const LETTER_TYPES = Object.freeze({
  ABS: 'Absence notice', WRN: 'Warning letter', SCN: 'Show cause notice', CHS: 'Charge sheet', ENQ: 'Enquiry notice', SSC: 'Second show cause',
  SUS: 'Suspension order', REV: 'Revocation of suspension', CLO: 'Closure letter', TER: 'Termination letter', CNF: 'Confirmation letter', EXT: 'Extension letter'});
export const NEEDS_REPLY = Object.freeze(['ABS', 'SCN', 'CHS', 'SSC']);
/** Prepared as drafts by the bulk page; each is approved and issued from the single form. */
export const NEEDS_APPROVAL = Object.freeze(['SUS', 'TER']);
export const REPLIES = Object.freeze(['Reply received – satisfactory', 'Reply received – not satisfactory', 'No reply received']);
export const BULK_MAX = 200, BACKDATE_DAYS = 7;
// As the letter form: a reply date on a Sunday or one of these moves to the next working day.
const HOLIDAYS = new Set(['2026-01-26', '2026-08-15', '2026-10-02', '2027-01-26']);

export const isDay = value => /^\d{4}-\d{2}-\d{2}$/.test(String(value || '')) && !Number.isNaN(Date.parse(value + 'T00:00:00Z'))
  && new Date(value + 'T00:00:00Z').toISOString().slice(0, 10) === value;
export const addDays = (day, n) => new Date(Date.parse(day + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
export function yearBefore(day) {
  const back = `${Number(day.slice(0, 4)) - 1}${day.slice(4)}`;
  return isDay(back) ? back : addDays(`${back.slice(0, 7)}-01`, 27);
}
/** The day the reply is due, or '' when the letter asks for none. */
export function replyDue(letter) {
  const days = Number(letter?.replyWithin) || 0;
  if (!NEEDS_REPLY.includes(letter?.type) || !days || !isDay(letter.date)) return '';
  let day = addDays(letter.date, days);
  while (new Date(day + 'T00:00:00Z').getUTCDay() === 0 || HOLIDAYS.has(day)) day = addDays(day, 1);
  return day;
}
export const counted = letter => letter.status === 'ISSUED';
export const awaiting = letter => counted(letter) && NEEDS_REPLY.includes(letter.type) && !letter.replyStatus;
export const overdue = (letter, today) => { const due = replyDue(letter); return awaiting(letter) && !!due && due < today; };
export const inYear = (letter, today) => counted(letter) && letter.date >= yearBefore(today);
/** {WRN: 2, SCN: 1}: how many of each, withdrawn letters left out. */
export const tally = letters => letters.filter(counted).reduce((all, l) => ({...all, [l.type]: (all[l.type] || 0) + 1}), {});

/* A letter is kept as it was printed, and another login opens it: only the plain tags and attributes a letter is made of. */
const TAGS = new Set(['div', 'span', 'p', 'b', 'strong', 'i', 'em', 'u', 'br', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'td', 'th', 'ol', 'ul', 'li', 'img', 'small', 'font', 'h1', 'h2', 'h3', 'sup', 'sub']);
const ATTRS = new Set(['class', 'style', 'src', 'alt', 'colspan', 'rowspan', 'spellcheck', 'color', 'face', 'size', 'align', 'title', 'lang', 'type', 'start', 'value']);
const IMAGE = /^data:image\/(?:png|jpeg);base64,[A-Za-z0-9+/=\s]+$/;
export const isImage = value => value === '' || IMAGE.test(String(value));
export function safeHtml(html) {
  const text = String(html ?? '');
  if (text.includes('\0')) return false;
  const bare = text.replace(/<!--[a-z/ -]*-->/gi, '');
  const left = bare.replace(/<\/?([a-z][a-z0-9]*)((?:\s+[a-z-]+(?:\s*=\s*(?:"[^"<>]*"|'[^'<>]*'))?)*)\s*\/?>/gi, (whole, tag, attrs) => {
    if (!TAGS.has(tag.toLowerCase())) return '<';
    for (const [, name, double, single] of attrs.matchAll(/\s+([a-z-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'))?/gi)) {
      const key = name.toLowerCase(), value = double ?? single ?? '';
      if (!ATTRS.has(key)) return '<';
      if (key === 'src' && !IMAGE.test(value)) return '<';
      if (key === 'style' && /url|expression|import|@|\\|&/i.test(value.replace(/&quot;/g, ''))) return '<';
    }
    return '';
  });
  return !left.includes('<');
}
