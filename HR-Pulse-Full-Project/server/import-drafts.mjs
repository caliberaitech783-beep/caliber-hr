import {randomUUID} from 'node:crypto';
import {modules} from './modules.mjs';
import {employeeNumber} from './employee-number.mjs';
import {requestEmployeeLookups,registerEmployeeKinds} from './request-employees.mjs';
const assetSites={'nagpur office':'CMLL-CO','chandrapur office':'CMLL-HO','jayant ob':'NCL-JAYANT','dudhichua west':'NCL-DUDW','dudhichua east':'NCL-DUDE','sasti ob':'WCL-SASTI','majri ob':'WCL-MAJRI','dhoptala':'WCL-DHOPTALA','gauri pouni ob':'WCL-GAURI-PAUNI'};
const uuid=v=>/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v||'');
const registerKinds=new Set(registerEmployeeKinds);
const siteReferenceValues=value=>{const exact=String(value).trim().replace(/\s+/g,' '),oc=exact.replace(/\bOB\b/gi,'OC');return [...new Set([exact,oc].map(item=>item.toLowerCase()))];};

/** Leave / OD / Leave Allocation imports use the complete Employee Master: joined employees first, then current imported
 * register lines. Employee numbers are normalized exactly as elsewhere (CMPL6667 = CMLL06667 = 6667).
 * `cache`: one upload reads the Employee Master once, not once for every row (500 rows against 11,000 lines). */
async function requestEmployeeReference(db,raw,cache){
 let people=cache?.people;
 if(!people){
  const joined=(await db.query("SELECT id::text AS id,code,name,data->>'siteId' AS site_id FROM hr_records WHERE kind='employees' AND status IN ('ACTIVE','APPROVED')")).rows;
  people=await requestEmployeeLookups(db,null,joined);
  if(cache)cache.people=people;
 }
 const number=employeeNumber(raw),folded=String(raw).trim().toLowerCase();
 return people.filter(person=>number?employeeNumber(person.code)===number:[person.id,person.code,person.name].some(value=>String(value||'').trim().toLowerCase()===folded));
}

async function requestEmployeeSite(db,kind,input,cache){
 if(!registerKinds.has(kind)||!input.employeeId)return null;
 const rawEmployee=input.employeeId,matches=await requestEmployeeReference(db,rawEmployee,cache);
 if(matches.length>1)throw Object.assign(new Error('Employee ID: multiple records match '+rawEmployee+'; use the unique code'),{status:400});
 if(!matches.length)throw Object.assign(new Error('Employee ID: no active record matches '+rawEmployee),{status:400});
 const employee=matches[0];input.employeeId=employee.id;
 if(kind!=='leaveRequests'||!employee.site_id)return employee;
 const rawSite=String(input.siteId||'').trim();
 if(rawSite&&rawSite!==String(employee.site_id)){
  const values=siteReferenceValues(rawSite);
  const sites=await db.query("SELECT id FROM hr_records WHERE kind='sites' AND (lower(code)=ANY($1) OR lower(name)=ANY($1)) AND status IN ('ACTIVE','APPROVED')",[values]);
  if(sites.rows.length>1)throw Object.assign(new Error('Location: multiple active records match '+rawSite+'; use the unique code'),{status:400});
  if(sites.rows.length===1&&String(sites.rows[0].id)!==String(employee.site_id))throw Object.assign(new Error("Location: "+rawSite+" does not match the employee's Site / Office"),{status:400});
 }
 input.siteId=employee.site_id;
 return employee;
}

export async function resolveImportReferences(db,kind,record,cache){const input={...record};
 // Excel leave sheets are allowed to omit the write-up. Supply a neutral system value so the normal request validator
 // can continue, while manually entered leave requests still require the user-facing Reason field.
 if(kind==='leaveRequests'&&!String(input.name||'').trim())input.name='Imported leave';
 const person=await requestEmployeeSite(db,kind,input,cache);
 // A balance sheet may leave Name (the description) blank: the employee's own ID and name describe the row.
 if(kind==='leaveAllocations'&&person&&!String(input.name||'').trim())input.name=`${person.code} · ${person.name}`.slice(0,300);
 for(const f of modules[kind].fields.filter(f=>f.type==='reference'))if(input[f.key]&&!uuid(input[f.key])){const raw=String(input[f.key]).trim(),employee=f.key==='employeeId'&&f.reference==='employees'&&registerKinds.has(kind);const value=kind==='assets'&&f.reference==='sites'?(assetSites[raw.toLowerCase().replace(/\s+/g,' ')]||raw):raw;const site=f.reference==='sites',values=site?siteReferenceValues(value):[];const ref=employee?{rows:await requestEmployeeReference(db,raw,cache)}:site?await db.query("SELECT id FROM hr_records WHERE kind=$1 AND (lower(code)=ANY($2) OR lower(name)=ANY($2)) AND status IN ('ACTIVE','APPROVED')",[f.reference,values]):await db.query("SELECT id FROM hr_records WHERE kind=$1 AND (lower(code)=lower($2) OR lower(name)=lower($2)) AND status IN ('ACTIVE','APPROVED')",[f.reference,value]);ref.rowCount=ref.rows.length;if(ref.rowCount>1)throw Object.assign(new Error(f.label+': multiple records match '+input[f.key]+'; use the unique code'),{status:400});if(!ref.rowCount)throw Object.assign(new Error(f.label+': no active record matches '+input[f.key]),{status:400});input[f.key]=ref.rows[0].id;}return input;}

/** Old import drafts are retried when their list is opened. Successfully validated rows become ordinary drafts;
 * rows that still need attention keep their original issue and remain editable. */
export async function repairImportDraftRows(rows,repair){for(const row of rows)if(row.data?.__importDraft==='true')try{Object.assign(row,await repair(row));}catch{}return rows;}
/** Keep list reads fast: retry imported drafts after the HTTP response path has finished. Copies prevent a successful
 * background repair from changing the rows currently being serialized for the browser. */
export function scheduleImportDraftRepair(rows,repair,schedule=setTimeout){
 const drafts=rows.filter(row=>row.data?.__importDraft==='true').map(row=>({...row,data:{...row.data}}));
 if(drafts.length)schedule(()=>{void repairImportDraftRows(drafts,repair).catch(()=>{});},0);
}
export async function importWithDrafts(db,profile,kind,records,save){let drafts=0;const cache={};for(const [index,record] of records.entries()){
 if(!record||typeof record!=='object'||Array.isArray(record))throw Object.assign(new Error('Invalid CSV row '+(index+2)),{status:400});
 const raw={};for(const f of modules[kind].fields){if(record[f.key]!==undefined){if(!['string','number','boolean'].includes(typeof record[f.key])||String(record[f.key]).length>2000||f.type==='attachment'&&record[f.key])throw Object.assign(new Error('Invalid import value for '+f.label),{status:400});raw[f.key]=record[f.key];}}
 if(kind==='assets'&&!raw.name)raw.name=[raw.assetGroup||'Asset',raw.siteId].filter(Boolean).join(' - ');
 const code=String(raw.code||'IMPORT-'+randomUUID()).trim();if(code.length>300)throw Object.assign(new Error('Import code is too long'),{status:400});raw.code=code;
 await db.query('SAVEPOINT import_row');try{await save(await resolveImportReferences(db,kind,raw,cache));await db.query('RELEASE SAVEPOINT import_row');}
 catch(e){await db.query('ROLLBACK TO SAVEPOINT import_row');await db.query('RELEASE SAVEPOINT import_row');if(![400,403,409].includes(e.status))throw e;
 const id=randomUUID();const name=String(raw.name||code);const data={...raw,__importDraft:'true',__importIssue:e.message};
 await db.query("INSERT INTO hr_records(id,kind,code,name,data,status,created_by,updated_by) VALUES($1,$2,$3,$4,$5,$7,$6,$6)",[id,kind,code,name,data,profile.actor,kind==='leaveAllocations'?'ACTIVE':'DRAFT']);
 await db.query("INSERT INTO hr_audit(actor,action,kind,record_id,detail) VALUES($1,'IMPORT_DRAFT',$2,$3,$4)",[profile.actor,kind,id,{code,row:index+2,reason:e.message}]);drafts++;}
 }return {imported:records.length,drafts,ready:records.length-drafts};}
