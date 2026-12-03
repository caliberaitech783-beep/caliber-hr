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
    salaryScheme:schemeCode === 'FIX' ? 'NON-HPC' : schemeCode === 'HPC' ? 'HPC' : text(scheme) || (categoryCode ? 'HPC' : ''),
    skill:skillLabels[code] || savedSkill,
  };
}

export function salarySchemeCode(value) {
  const key = text(value).toUpperCase().replace(/[^A-Z]/g, '');
  if (key === 'HPC' || key === 'HPCRATE') return 'HPC';
  return ['NON','NONHPC','FIX','FIXED','FIXEDSALARY','NONHPCFIXEDSALARY'].includes(key) ? 'FIX' : '';
}

export function salaryAmount(value) {
  const amount = Number(text(value).replace(/[,₹\s]/g, ''));
  return amount > 0 && amount <= 10000000 ? amount : 0;
}
