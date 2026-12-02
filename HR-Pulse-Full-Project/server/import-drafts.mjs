import {randomUUID} from 'node:crypto';
import {modules} from './modules.mjs';
import {employeeNumber} from './employee-number.mjs';
import {requestEmployeeLookups} from './request-employees.mjs';
const assetSites={'nagpur office':'CMLL-CO','chandrapur office':'CMLL-HO','jayant ob':'NCL-JAYANT','dudhichua west':'NCL-DUDW','dudhichua east':'NCL-DUDE','sasti ob':'WCL-SASTI','majri ob':'WCL-MAJRI','dhoptala':'WCL-DHOPTALA','gauri pouni ob':'WCL-GAURI-PAUNI'};
const uuid=v=>/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v||'');
const registerRequestKinds=new Set(['leaveRequests','outDutyRequests']);
const siteReferenceValues=value=>{const exact=String(value).trim().replace(/\s+/g,' '),oc=exact.replace(/\bOB\b/gi,'OC');return [...new Set([exact,oc].map(item=>item.toLowerCase()))];};

/** Leave / OD imports use the complete Employee Master: joined employees first, then current imported register lines.
 * Employee numbers are normalized exactly as elsewhere (CMPL6667 = CMLL06667 = 6667). */
async function requestEmployeeReference(db,raw){
 const joined=(await db.query("SELECT id::text AS id,code,name,data->>'siteId' AS site_id FROM hr_records WHERE kind='employees' AND status IN ('ACTIVE','APPROVED')")).rows;
 const people=await requestEmployeeLookups(db,null,joined),number=employeeNumber(raw),folded=String(raw).trim().toLowerCase();
 return people.filter(person=>number?employeeNumber(person.code)===number:[person.code,person.name].some(value=>String(value||'').trim().toLowerCase()===folded));
}

export async function resolveImportReferences(db,kind,record){const input={...record};
 // Excel leave sheets are allowed to omit the write-up. Supply a neutral system value so the normal request validator
 // can continue, while manually entered leave requests still require the user-facing Reason field.
 if(kind==='leaveRequests'&&!String(input.name||'').trim())input.name='Imported leave';
 for(const f of modules[kind].fields.filter(f=>f.type==='reference'))if(input[f.key]&&!uuid(input[f.key])){const raw=String(input[f.key]).trim(),employee=f.key==='employeeId'&&f.reference==='employees'&&registerRequestKinds.has(kind);const value=kind==='assets'&&f.reference==='sites'?(assetSites[raw.toLowerCase().replace(/\s+/g,' ')]||raw):raw;const site=f.reference==='sites',values=site?siteReferenceValues(value):[];const ref=employee?{rows:await requestEmployeeReference(db,raw)}:site?await db.query("SELECT id FROM hr_records WHERE kind=$1 AND (lower(code)=ANY($2) OR lower(name)=ANY($2)) AND status IN ('ACTIVE','APPROVED')",[f.reference,values]):await db.query("SELECT id FROM hr_records WHERE kind=$1 AND (lower(code)=lower($2) OR lower(name)=lower($2)) AND status IN ('ACTIVE','APPROVED')",[f.reference,value]);ref.rowCount=ref.rows.length;if(ref.rowCount>1)throw Object.assign(new Error(f.label+': multiple records match '+input[f.key]+'; use the unique code'),{status:400});if(!ref.rowCount)throw Object.assign(new Error(f.label+': no active record matches '+input[f.key]),{status:400});input[f.key]=ref.rows[0].id;}return input;}

/** Old import drafts are retried when their list is opened. Successfully validated rows become ordinary drafts;
 * rows that still need attention keep their original issue and remain editable. */
export async function repairImportDraftRows(rows,repair){for(const row of rows)if(row.data?.__importDraft==='true')try{Object.assign(row,await repair(row));}catch{}return rows;}
export async function importWithDrafts(db,profile,kind,records,save){let drafts=0;for(const [index,record] of records.entries()){
 if(!record||typeof record!=='object'||Array.isArray(record))throw Object.assign(new Error('Invalid CSV row '+(index+2)),{status:400});
 const raw={};for(const f of modules[kind].fields){if(record[f.key]!==undefined){if(!['string','number','boolean'].includes(typeof record[f.key])||String(record[f.key]).length>2000||f.type==='attachment'&&record[f.key])throw Object.assign(new Error('Invalid import value for '+f.label),{status:400});raw[f.key]=record[f.key];}}
 if(kind==='assets'&&!raw.name)raw.name=[raw.assetGroup||'Asset',raw.siteId].filter(Boolean).join(' - ');
 const code=String(raw.code||'IMPORT-'+randomUUID()).trim();if(code.length>300)throw Object.assign(new Error('Import code is too long'),{status:400});raw.code=code;
 await db.query('SAVEPOINT import_row');try{await save(await resolveImportReferences(db,kind,raw));await db.query('RELEASE SAVEPOINT import_row');}
 catch(e){await db.query('ROLLBACK TO SAVEPOINT import_row');await db.query('RELEASE SAVEPOINT import_row');if(![400,403,409].includes(e.status))throw e;
 const id=randomUUID();const name=String(raw.name||code);const data={...raw,__importDraft:'true',__importIssue:e.message};
 await db.query("INSERT INTO hr_records(id,kind,code,name,data,status,created_by,updated_by) VALUES($1,$2,$3,$4,$5,$7,$6,$6)",[id,kind,code,name,data,profile.actor,kind==='leaveAllocations'?'ACTIVE':'DRAFT']);
 await db.query("INSERT INTO hr_audit(actor,action,kind,record_id,detail) VALUES($1,'IMPORT_DRAFT',$2,$3,$4)",[profile.actor,kind,id,{code,row:index+2,reason:e.message}]);drafts++;}
 }return {imported:records.length,drafts,ready:records.length-drafts};}
