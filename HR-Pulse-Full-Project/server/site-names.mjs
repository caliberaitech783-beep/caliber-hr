/* The final names of the mines (owner, 18 Dec 2026: "this are the final site names so rename this in whole HR software
   wherever it is there and remove the duplicates"): Dhoptala OB 2nd, Dudhichua OB East, Dudhichua OB West, Gauri Pauni
   OB 2nd, Jayant OB, Majri OB, Sasti OB. Names only: no saved record, Site Master line or site code is changed, because
   site rights from Pulse, old forms, holidays and imports find a site by the name it was saved under. Keep this list the
   same as src/siteNames.ts (the screen's names). */
const normalize = value => String(value || '').toLowerCase().replace(/[^a-z0-9]/g, '');
export const FINAL_SITE_NAMES = Object.freeze({
  'Jayant OB': ['Jayant OB East', 'Jayant OB West', 'Jayant OC', 'Jayant OC East', 'Jayant OC West', 'Jayant', 'NCL-JAYANT', 'NCL-JAYANT-W'],
  'Dhoptala OB 2nd': ['Dhoptala', 'Dhoptala OB', 'Dhoptala OC', 'Dhoptala OB2', 'Dhoptala OB 2', 'Dhoptala OC (2nd)', 'Dhoptala OC 2', 'Dhuptala OB', 'Dhuptala OC', 'Dhuptala', 'WCL-DHOPTALA'],
  'Gauri Pauni OB 2nd': ['Gauri Pauni', 'Gauri Pauni OB', 'Gauri Pauni OC', 'Gauri Pauni OB2', 'Gauri Pauni OB 2', 'Gauri Pauni OC (2nd)', 'Gauri Pauni OC 2', 'Gauri Pouni OB', 'Gouri Pauni OB', 'Gouri Pauni OB 2nd', 'Gouri Pauni OC', 'Gouri Pauni', 'WCL-GAURI', 'WCL-GAURI-PAUNI'],
  'Majri OB': ['Majri', 'Majri OC', 'WCL-MAJRI'],
  'Sasti OB': ['Sasti', 'Sasti OC', 'WCL-SASTI'],
  'Dudhichua OB East': ['Dhudhichua OB East', 'Dudichua OB East', 'Dudhichua East', 'Dudhichua OC East', 'Dudhichua East OB', 'Dudhichua East OC', 'DCH-E', 'NCL-DCH E', 'NCL-DUDE'],
  'Dudhichua OB West': ['Dhudhichua OB West', 'Dudichua OB West', 'Dudhichua West', 'Dudhichua OC West', 'Dudhichua West OB', 'Dudhichua West OC', 'Dudhichua OC', 'DCH W', 'NCL-DCH W', 'NCL-DUDW'],
});
const names = new Map(Object.entries(FINAL_SITE_NAMES).flatMap(([label, old]) => [label, ...old].map(value => [normalize(value), label])));

/** The final name of a site, by its Site Master code first, else by any name it is known by; any other site as it is. */
export const siteDisplayName = (name, code = '') => names.get(normalize(code)) || names.get(normalize(name)) || String(name || '');

/* In a written message (Telegram): a mine named the old way, with its OB / OC, is written the final way. A bare place
   name ("Majri"), a site code and anything else in the message are left as they are. Longest name first, and never
   inside a longer name ("Gauri Pauni OB" is not changed again inside "Gauri Pauni OB 2nd"). */
const phrases = Object.entries(FINAL_SITE_NAMES).flatMap(([label, old]) => old.filter(name => /\b(OB|OC)\b/i.test(name)).map(name => [name, label]))
  .sort((a, b) => b[0].length - a[0].length);
const escape = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
const written = new RegExp('(?<![A-Za-z0-9])(' + [...Object.keys(FINAL_SITE_NAMES), ...phrases.map(([name]) => name)].sort((a, b) => b.length - a.length).map(escape).join('|') + ')(?![A-Za-z0-9])(?!\\s*(?:2nd|\\(2nd\\)|East|West)(?![A-Za-z0-9]))', 'gi');
const finalOf = new Map([...Object.keys(FINAL_SITE_NAMES).map(label => [normalize(label), label]), ...phrases.map(([name, label]) => [normalize(name), label])]);
export const siteNamesInText = text => typeof text === 'string' ? text.replace(written, found => finalOf.get(normalize(found)) || found) : text;
