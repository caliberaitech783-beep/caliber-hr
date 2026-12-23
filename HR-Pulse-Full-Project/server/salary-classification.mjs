const text = value => String(value ?? '').trim();
const skillByRate = {1341:'A',1375:'B',1409:'C',1443:'D'};
const skillLabels = {A:'A – Unskilled',B:'B – Semi-Skilled',C:'C – Skilled',D:'D – Highly Skilled'};

export function categorySkill(value) {
  const key = text(value).toUpperCase().replace(/^HPC[\s-]*/,'').replace(/[^A-Z]/g,'');
  return {SKILLED:'C',SEMISKILLED:'B',UNSKILLED:'A',UNSKILED:'A',HIGHLYSKILLED:'D',HIGHSKILLED:'D'}[key] || '';
}

export function skillCode(value) {
  const raw = text(value);
  // "C – Skilled", as Employee Master shows and downloads it, is read back as C.
  const shown = raw.match(/^([A-D])\s*[–—-]/i);
  return /^[A-D]$/i.test(raw) ? raw.toUpperCase() : shown ? shown[1].toUpperCase() :
    categorySkill(raw) || skillByRate[Number(raw.replace(/[^0-9.]/g,''))] || '';
}

export function displaySalaryClassification(scheme, skill, category) {
  const categoryCode = categorySkill(category);
  const savedSkill = text(skill);
  const code = savedSkill ? skillCode(savedSkill) : categoryCode;
  const schemeCode = salarySchemeCode(scheme);
  return {
    salaryScheme:isSiteStaffScheme(scheme) ? 'Site Staff' : schemeCode === 'FIX' ? 'NON-HPC' : schemeCode === 'HPC' ? 'HPC' : text(scheme) || (categoryCode ? 'HPC' : ''),
    skill:skillLabels[code] || savedSkill,
  };
}

// SITE_STAFF (owner, 4 Dec 2026: "as similar to NON-HPC salary ... the PH (public holiday) should not be calculated"; asked,
// he chose "PH not paid at all"): a Non-HPC fixed salary in every way (Pulse-II scheme FIX), except that a public holiday
// is never paid: not as a paid day when not worked, and no ex-gratia when worked.
export const SITE_STAFF = 'SITE_STAFF';
export const isSiteStaffScheme = value => text(value).toUpperCase().replace(/[^A-Z]/g, '').startsWith('SITESTAFF');

export function salarySchemeCode(value) {
  const key = text(value).toUpperCase().replace(/[^A-Z]/g, '');
  // The joining form's and Salary Increment's own words for a type ("HPC Rate (Govt daily wage)", "HPC (Daily rate)",
  // "Non-HPC (Fixed monthly salary)") are that type (owner, 23 Dec 2026: a joined Non-HPC employee's row showed the
  // words and no Non-HPC Fixed Salary).
  if (['HPC','HPCRATE','HPCRATEGOVTDAILYWAGE','HPCDAILYRATE'].includes(key)) return 'HPC';
  if (key.startsWith('SITESTAFF')) return 'FIX';
  return ['NON','NONHPC','FIX','FIXED','FIXEDSALARY','NONHPCFIXEDSALARY','NONHPCFIXEDMONTHLYSALARY'].includes(key) ? 'FIX' : '';
}

export function salaryAmount(value) {
  const amount = Number(text(value).replace(/[,₹\s]/g, ''));
  return amount > 0 && amount <= 10000000 ? amount : 0;
}
