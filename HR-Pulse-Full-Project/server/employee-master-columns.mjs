/* Employee Master: one column for one detail (owner, 23 Dec 2026, Employee-Master-Rebuild-Preview.html: "most of the
   columns are duplicate … most of the data after importing from excel also has been not fetched", "Yes, build it").

   Each site's workbook wrote the same detail under its own heading (AADHAR NO, AADHAR NUMBER, AADHAAR NO. *), and
   Employee Master kept every heading as a column of its own; a tab showed only the heading spelt as the joining form
   spells it, so a site's values sat in a column no tab showed. Here the headings of one detail are one column.

   Only what Employee Master shows, downloads and takes in Edit is merged. Nothing saved is rewritten: the workbook
   values stay under their own headings (View details shows them), and every other reader (the Dashboard, the person
   form, Update licence, the salary feeds) reads them as before. An Edit of a merged column is saved under the column's
   own key (`key`, the heading the joining form, the person form and the Dashboard already use), and from then on that
   value alone is shown. No Node or browser API is used: the page imports this file too. */

export const TABS = Object.freeze({
  personal:'Joining & Personal Details', job:'Job & Posting Details', salary:'Salary Details', bank:'Bank Details',
  statutory:'Statutory & Licence', family:'Family Details', other:'Other imported columns',
});
/** The tabs Employee Master has besides the sections of Update Existing Employee. */
export const STATUTORY_TAB = TABS.statutory, OTHER_TAB = TABS.other;

export const columnKey = label => String(label??'').toUpperCase().replace(/[^A-Z0-9]/g,'');

// key: the column's own key (an Edit is saved under it). keys: every heading read into it, the own key first.
// kind: how two values are told apart ('id' letters and digits only, 'date', else words). join: the parts make one
// value (an address). field: the line's own detail it stands for; it fills that detail where it is blank and has no
// column of its own. Never give `field` a detail that attendance or salary reads (category, working hours, status).
const column = (key,label,tab,keys=[],extra={}) => Object.freeze({key,label,tab,keys:Object.freeze([key,...keys]),...extra});
export const MERGED_COLUMNS = Object.freeze([
  column('JOININGCATEGORY','Joining Category',TABS.personal,['JOININGCATEGORYOBSITEHOCOP']),
  column('FULLNAMEASPERAADHAR','Name as per Aadhaar',TABS.personal,['EMPLOYEEAADHARNAME']),
  column('FATHERSPOUSENAME','Father / Spouse Name',TABS.personal,['FATHERSNAME','FATHERNAME']),
  column('DATEOFBIRTH','Date of Birth',TABS.personal,['DOB'],{kind:'date'}),
  column('MARITALSTATUS','Marital Status',TABS.personal,['MARRIEDUNMARRIED']),
  column('MOBILE','Mobile',TABS.personal,['MOBILENUMBER','PERSONALMOBILENO'],{kind:'id',field:'contact'}),
  column('CANDIDATEEMAIL','E-mail',TABS.personal,[],{field:'email'}),
  column('AADHAARNO','Aadhaar No.',TABS.personal,['AADHARNO','AADHARNUMBER','AADHAARNUMBER','AADHARCARDNO'],{kind:'id'}),
  column('PANNO','PAN No.',TABS.personal,['PANCARDNUMBER','PANCRD','PAN','PANNUMBER','PANCARDNO'],{kind:'id'}),
  column('PERMANENTADDRESS','Permanent Address',TABS.personal,['VILLAGEADDRES','VILL','CITY','PS','POLICESTATION'],{join:true}),
  column('DIST','District',TABS.personal),
  column('STATE','State',TABS.personal),
  column('PINCODE','Pincode',TABS.personal,[],{kind:'id'}),
  // 26 Dec 2026: the boxes of the employee form ("Employee Master Data: Column Status") that had no column here, so that what the form saves is shown.
  column('EMERGENCYCONTACTNUMBER','Emergency Contact Number',TABS.personal,['EMERGENCYCONTACTNO','EMERGENCYNO','EMERGENCYCONTACT'],{kind:'id'}),
  column('IDENTIFICATIONMARK','Identification Mark',TABS.personal,['IDENTIFICATIONMARKS','IDMARK']),
  column('CASTECATEGORY','Caste Category',TABS.personal,['CASTE']),
  column('BLOODGROUP','Blood Group',TABS.personal),
  column('POLICEVERIFICATION','Police Verification',TABS.personal),
  column('WUIN','WUIN',TABS.personal,['WUINNO','WUINNUMBER'],{kind:'id'}),
  column('EMPLOYMENTTYPE','Employment Type',TABS.job,['EMPLOYEETYPEPERMANENTCONTRACTUAL']),
  column('EMPLOYEECATEGORY','Employee Category',TABS.job,['CATEGORYOFEMPLOYEE','STAFFCATEGORYMANAGEMENTSTAFFSUPERVISORWORKERDRIVEROPERATORCONTRACTUAL']),
  column('SHIFT','Shift',TABS.job,['SHIFTCODE','RELAY']),
  column('RESIDENT','Resident',TABS.job,['CAMPLOCAL','LOCALNONLOCAL','ACCOMMONDATIONTYPE','RESIDENTTYPE','RESIDENTCATEGORY']),
  column('ACCOMMODATIONTYPE','Accommodation Type (Self / Camp)',TABS.job),
  column('DUTYHRS','Duty hours (site Excel)',TABS.job),
  column('REPORTSTOEMPLOYEECODE','Reports to (employee code)',TABS.job),
  column('EMPLOYMENTSTATUS','Status (site Excel)',TABS.job,['EMPSTATUS','AUTHORISEDUNAUTHORISED','NOCORLEFT']),
  column('LASTWORKINGDATE','Last working date (site Excel)',TABS.job,['RESIGNATIONDATE'],{kind:'date'}),
  column('ACCOUNT','Account (site Excel)',TABS.bank,[],{kind:'id'}),
  column('CSPRUNDONE','CSP Run Done',TABS.bank,['CSPRUN']),
  column('CSPACCOUNTELIGIBLE','CSP Account Eligible',TABS.bank),
  column('UAN','UAN',TABS.statutory,['UANNO','UANNUMBER'],{kind:'id'}),
  column('PFACCOUNTNO','PF Account No.',TABS.statutory,[],{kind:'id'}),
  column('PFDEDUCTION','PF Deduction',TABS.statutory),
  column('ESICACCOUNTNO','ESIC No.',TABS.statutory,['ESICNO','ESINO','ESICNUMBER'],{kind:'id'}),
  column('ESICESTABLISHMENTCODE','ESIC Establishment Code',TABS.statutory),
  column('ESICAPPLICABLE','ESIC Applicable',TABS.statutory),
  column('DLNUMBER','DL Number',TABS.statutory,['DLNO','DRIVINGLICENCENO','LICENCENUMBER'],{kind:'id'}),
  column('DLVALIDUPTO','DL Valid Upto',TABS.statutory,['LICENCEVALIDITY','DLVALIDITY'],{kind:'date'}),
  column('DLCLASSDATE','DL Class Date',TABS.statutory),
  column('VTCERTIFICATENO','VT Certificate No.',TABS.statutory,['VTCNO','VTCNUMBER'],{kind:'id'}),
  column('VTCDATEFROM','VTC Date From',TABS.statutory,[],{kind:'date'}),
  column('VTCVALIDUPTO','VTC Valid Upto',TABS.statutory,['VTCDATETO','VTCEXPREDDATE','VTCEXPIREDDATE'],{kind:'date'}),
  column('IMENUMBER','Medical (IME) No.',TABS.statutory),
  column('IMEDATE','Medical (IME) Date',TABS.statutory,['MEDICALEXAMINATIONDATE'],{kind:'date'}),
  column('IMEEXPIREDDATE','Medical Valid Upto',TABS.statutory,['IMEEXPREDDATE','MEDICALFITNESSVALIDUPTO'],{kind:'date'}),
  column('MEDICALBOOK','Medical Book',TABS.statutory),
  column('MEDICALBATCH','Medical Batch',TABS.statutory),
  column('NOMINEENAME','Nominee Name',TABS.family,['NOMINEE']),
  column('NOMINEERELATION','Nominee Relation',TABS.family,['NOMINEERELATIONSHIP','RELATIONWITHNOMINEE']),
  column('NOMINEEAADHAARNUMBER','Nominee Aadhaar Number',TABS.family,['NOMINEEAADHARNUMBER','NOMINEEAADHAARNO','NOMINEEAADHARNO'],{kind:'id'}),
  column('NOMINEEDOB','Nominee DOB',TABS.family,['NOMINEEDATEOFBIRTH'],{kind:'date'}),
]);
const byKey = new Map(MERGED_COLUMNS.flatMap(entry=>entry.keys.map(key=>[key,entry])));
/** The merged column a heading (or its key) is read into, if any. */
export const mergedColumnOf = label => byKey.get(columnKey(label));

const SPLIT = ' · ';
const told = (value,kind,dateText) => kind==='date' ? columnKey(dateText(value)) : columnKey(value);

/** The source values of a line as Employee Master shows them: {values, multi, fallback}.
    values: the merged columns by their own key, and every other column as given. multi: {key: how many different
    values the line holds for it}. fallback: {contact, email} for a `field` column.
    sourceValues is employeeSourceFields' (a workbook value, with an Edit of that heading over it); overrides is the
    line's data.sourceOverrides; dateText writes a date DD-MM-YYYY when it reads without guessing. */
export function mergeSourceValues(sourceValues={}, overrides={}, dateText=value=>value) {
  const values={}, multi={}, fallback={}, merged=new Set();
  const edits = overrides&&typeof overrides==='object' ? overrides : {};
  for (const entry of MERGED_COLUMNS) {
    for (const key of entry.keys) merged.add(key);
    let list=[];
    // An Edit of the merged column itself is the value from then on, a cleared one too.
    if (typeof edits[entry.key]==='string') list=[edits[entry.key].trim()].filter(Boolean);
    else {
      const seen=new Set();
      for (const key of entry.keys) for (const piece of String(sourceValues[key]??'').split(SPLIT)) {
        const value=piece.trim(), id=told(value,entry.kind,dateText);
        if (!value||!id||seen.has(id)) continue;
        seen.add(id);
        const shown=entry.kind==='date' ? dateText(value) : value;
        list.push(entry.join&&(key==='PS'||key==='POLICESTATION')&&!/^p\.?\s*s\.?\b|police/i.test(shown) ? 'PS '+shown : shown);
      }
    }
    if (!list.length) continue;
    if (entry.field) { fallback[entry.field]=list[0]; continue; }
    values[entry.key]=list.join(entry.join?', ':SPLIT);
    if (!entry.join&&list.length>1) multi[entry.key]=list.length;
  }
  for (const [key,value] of Object.entries(sourceValues)) if (!merged.has(key)) values[key]=value;
  return {values,multi,fallback};
}

/** The columns as Employee Master lists them: the merged ones first, in their order, each with its tab; then every
    other column as given. A `field` column is not listed (the line's own detail shows it). */
export function mergeSourceColumns(columns=[]) {
  const rest=columns.filter(({key})=>!byKey.has(key));
  return [...MERGED_COLUMNS.filter(entry=>!entry.field).map(({key,label,tab})=>({key,label,tab})),...rest];
}

/* The status chips (preview point 6): four groups; a Status that is in none keeps a chip of its own. Shown this way
   only: the word saved on the line is not changed, and the line's badge still says it. AUTHORISED, APPROVAL and
   PREPARED were read as guessed in the preview (the owner said "Yes, build it" without naming them). */
export const STATUS_GROUPS = Object.freeze({
  WORKING:{label:'Working',words:['ACTIVE','ACTIV','PRESENT','AUTHORISED','AUTHORIZED','LEAVE','WORKING','CONFIRMED','APPROVED']},
  LEFT:{label:'Left',words:['LEFT','EXITED','TERMINATED','ABSCONDED','INACTIVE','RESIGNED']},
  TRIAL:{label:'Trial',words:[]},
  NOTSET:{label:'Status not set',words:['','-','APPROVAL','PREPARED']},
});
/** The chip a Status falls under: a group's key, or the Status itself in capitals. */
export function statusGroup(status) {
  const word=String(status??'').trim().toUpperCase();
  if (word.startsWith('TRIAL')) return 'TRIAL';
  for (const [key,group] of Object.entries(STATUS_GROUPS)) if (group.words.includes(word)) return key;
  return word;
}
const quoted = words => words.map(word=>`'${word}'`).join(',');
/** statusGroup in SQL, of a jsonb `data`. */
export const statusGroupSql = data => { const word=`upper(btrim(COALESCE(${data}->>'status','')))`; return `(CASE
  WHEN ${word} LIKE 'TRIAL%' THEN 'TRIAL'
  WHEN ${word} IN (${quoted(STATUS_GROUPS.WORKING.words)}) THEN 'WORKING'
  WHEN ${word} IN (${quoted(STATUS_GROUPS.LEFT.words)}) THEN 'LEFT'
  WHEN ${word} IN (${quoted(STATUS_GROUPS.NOTSET.words)}) THEN 'NOTSET'
  ELSE ${word} END)`; };
export const statusGroupLabel = (key,word='') => STATUS_GROUPS[key]?.label || String(word||key);
