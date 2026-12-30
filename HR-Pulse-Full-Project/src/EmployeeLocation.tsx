import {JOINING_REFERENCE_TYPES} from '../server/person-form-fields.mjs';
import {gridBuffer,saveExcel,sheetsBuffer} from './excelFiles';
import WorkDuration from './WorkDuration';
import ImportPreview from './smartPrint/ImportPreview';
import FormInput,{AgeDisplay,isBirthDateField} from './BirthDateInput';
import {MINIMUM_EMPLOYEE_AGE} from './age';
import {siteDisplayName,siteFieldValue} from './siteNames';
import {companyNames,companyDisplayName} from './companyNames';
import {assetPrintHtml} from './assetPrint';
import {departmentStructureFor} from './joiningDepartments';
import {readPaddlePasses} from './paddleOcr';
import AadhaarUploader from './AadhaarUploader';
import RejoinStep,{tooEarlyMessage} from './RejoinStep';
import {BANK_PROOF,BANK_PROOF_LABEL,EMPLOYMENT_CATEGORIES,requiredEmployeeDetail,SECOND_BANK,SECOND_BANK_PROOF,secondBankProblem} from '../server/joining-required.mjs';
import {WORKING_HOURS_FIELD,workingHoursOptions,normalizeWorkingHours} from '../server/working-hours.mjs';
import type {AadhaarDetails} from './geminiOcr';
import PulseDirectoryReport from './PulseDirectoryReport';
import SalaryFields from './SalaryFields';
import {makeEmployeeUpdateSections} from './employeeUpdateSections';
import {clearTrialHandoff,loadTrialHandoff,trialHandoffPhotos,type TrialClearance,type TrialHandoff} from './trialHandoff';
import {approvalStage} from './trial-workflow-preview/records';
import {Approvals} from './Modules';
import {sortBulkDocument} from './bulkDocuments';
import {documentRegion,regionalDocumentRule,regionalDocumentStatus,regionalDocuments} from './regionalDocuments';
import {discardJoiningDraft,captureJoiningFiles,restoreJoiningFiles,captureJoiningFields,restoreJoiningFields,saveJoiningDraft,listJoiningDrafts,removeJoiningDraft,saveEmployeeDocuments,getEmployeeDocument,bulkDocumentsInput,documentEntries,type JoiningDraft} from './joiningDrafts';
import {useEffect,useLayoutEffect,useRef,useState,type ChangeEvent,type FormEvent,type ReactNode,type RefObject} from 'react';
import {Camera,ChevronDown,Download,Eye,Pencil,Printer,Trash2,Upload,X} from 'lucide-react';
import {api,savedSession,type Lookup,type Module,type RecordRow} from './api';
import JoiningAssets from './JoiningAssets';
import BankAccounts from './BankAccounts';
import LicenceWarning from './LicenceWarning';
import CandidateGate from './CandidateGate';
import RejectedCandidates from './RejectedCandidates';
import {qualifications} from './qualifications';
import {companyRegions,pulseTrialSites,type SiteRight} from './siteRights';

const companyOptions=Object.keys(companyNames);
const obCoalCompanyOptions=['Caliber Mining And Logistics Ltd','Caliber Mining And Logistics Ltd SCR JV'];
const companiesWithoutSites=new Set(['CHADDA TRADING COMPANY','KSR FREIGHT CARRIERS']);
// Display the updated WCL names while preserving saved site values.
const locations={Site:['NCL','WCL'],Office:['Nagpur CO','Chandrapur HO']};
/* Rejected Candidates (owner, 30 Dec 2026): who is blocked for 3 months and who needs the Directors' OTP. */
const tabs=['Add Temp. Employee','Rejoining Form','Update Existing Employee','Employee Verify','Completed Form','Rejected Candidates','Reports'];
const enforceJoiningMandatoryFields=true;
const corporateOfficeHeaders=['Sr. No.','Joining Category *','Employee Code','Full Name *','Full Name as per Aadhar','Father / Spouse Name *','Date of Birth','Gender','Caste/category','Identification mark','BLOOD GROUP','Mobile *','Alternate Mobile','Candidate E-mail *','Aadhaar No. *','PAN No.','Present Address','Reference Type','Reference Name','Permanent Address','Emergency Contact Name','Emergency Contact Number','Site *','Department *','Sub-department *','Designation *','Grade','Employee Category','Reporting To','Joining Date *','Shift *','Working Hours *','Resident','Employment Type','Probation Period','Confirmation Status','Salary Structure /Scheme','Monthly Gross Salary','Mess Deduction','Cost Centre / Project Code','Father Name','Spouse Name','Payment Mode','Bank Name','IFSC Code','Bank Account No','UAN','PF Account No','PF Deduction','ESIC Account No','ESIC Establishment Code','ESIC Applicable','Status'];
/* Excel shows Candidate E-mail without the star (it is optional); the saved field name keeps it. */
const sheetHeading=(header:string)=>header==='Candidate E-mail *'?'Candidate E-mail':header;
const storedHeading=(header:string)=>header==='Candidate E-mail'?'Candidate E-mail *':header;
const storedRow=(item:Record<string,unknown>)=>Object.fromEntries(Object.entries(item).map(([key,value])=>[storedHeading(key),value]));
const corporateOfficeUploadHeaders=[corporateOfficeHeaders[0],corporateOfficeHeaders[2],corporateOfficeHeaders[1],...corporateOfficeHeaders.slice(3)];
/* Workbooks made before Working Hours was added (28 Nov 2026) are still taken; their people keep it blank. */
/* Hours saved before their line was switched off in Working Hour Master are still shown, so they are not taken for blank. */
const savedHours=(value:unknown)=>normalizeWorkingHours(value)||String(value??'').trim();
const hourChoices=(value:string)=>{const options=workingHoursOptions();return value&&!options.includes(value)?[value,...options]:options;};
const withoutWorkingHours=(headers:string[])=>headers.filter(header=>header!==WORKING_HOURS_FIELD);
const corporateOfficeFormats=[corporateOfficeHeaders,corporateOfficeUploadHeaders,withoutWorkingHours(corporateOfficeHeaders),withoutWorkingHours(corporateOfficeUploadHeaders)];
const corporateDateHeaders=new Set(['Date of Birth','Joining Date *']);
const fileBase64=(file:File)=>new Promise<string>((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(',')[1]||'');reader.onerror=()=>reject(Error('Unable to read document'));reader.readAsDataURL(file);});
async function uploadEmployeeDocuments(grant:string,employeeCode:string,files:Record<string,File[]>){for(const [documentType,file] of documentEntries(files))await api(grant,'employee-documents','POST',{employeeCode,documentType,name:file.name,content:await fileBase64(file)});}
async function downloadEmployeeDocument(grant:string,employeeCode:string,documentType:string){const data=await api<{name:string;mime:string;content:string}>(grant,`employee-documents?employeeCode=${encodeURIComponent(employeeCode)}&documentType=${encodeURIComponent(documentType)}`),binary=atob(data.content),bytes=new Uint8Array(binary.length);for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i);return new File([bytes],data.name,{type:data.mime});}
export function validCorporateOfficeHeaders(values:unknown[]){
 const headers=values.map(value=>String(value??'').trim());while(headers.at(-1)==='')headers.pop();
 return corporateOfficeFormats.some(format=>headers.length===format.length&&headers.every((header,index)=>storedHeading(header)===format[index]));
}
function importDate(value:unknown){if(typeof value==='number'){const date=new Date(Date.UTC(1899,11,30)+value*86400000);return date.toISOString().slice(0,10)}return String(value??'').trim()}
const employmentCategories=new Map(EMPLOYMENT_CATEGORIES.map(category=>[category.toLowerCase(),category] as const));
for(const alias of ['temporary','fixed-term','fixed term'])employmentCategories.set(alias,'Contract');
export function normalizeEmploymentCategory(value:unknown){return employmentCategories.get(String(value??'').trim().toLowerCase())||String(value??'').trim()}
/** What the import preview shows of each employee line (corporateImportRow's fields). */
const EMPLOYEE_IMPORT_COLUMNS=[['code','Employee Code'],['name','Full Name'],['siteId','Site'],['departmentId','Department'],['designationId','Designation'],['category','Employment Type'],['mobile','Mobile'],['joiningDate','Joining Date']].map(([key,label])=>({key,label}));
function corporateImportRow(row:Record<string,unknown>){
 const officeData={...row,...Object.fromEntries(corporateOfficeHeaders.map(header=>[header,corporateDateHeaders.has(header)?importDate(row[header]):row[header]??'']))};
 /* "12", "12 hrs" or 12 from Excel is saved as "12 hours"; a value Working Hour Master does not hold is kept so the server names it. */
 officeData[WORKING_HOURS_FIELD]=normalizeWorkingHours(officeData[WORKING_HOURS_FIELD])??String(officeData[WORKING_HOURS_FIELD]??'').trim();
 return {code:String(row['Employee Code']??'').trim(),name:String(row['Full Name *']||row['Full Name as per Aadhar']||'').trim(),email:String(row['Candidate E-mail *']??'').trim(),mobile:String(row['Mobile *']??'').trim(),dateOfBirth:importDate(row['Date of Birth']),joiningDate:importDate(row['Joining Date *']),category:normalizeEmploymentCategory(row['Employment Type']),siteId:String(row['Site *']??'').trim(),departmentId:String(row['Department *']??'').trim(),designationId:String(row['Designation *']??'').trim(),gradeId:String(row.Grade??'').trim(),shiftId:String(row['Shift *']??'').trim(),__officeData:officeData};
}
const joiningAliases:Record<string,string>={'Joining Category':'Joining Category *','Full Name':'Full Name *','Full Name as per Aadhaar':'Full Name as per Aadhar','Father / Spouse Name':'Father / Spouse Name *','Caste / Category':'Caste/category','Identification Mark':'Identification mark','Blood Group':'BLOOD GROUP','Mobile':'Mobile *','Candidate E-mail':'Candidate E-mail *','Aadhaar No.':'Aadhaar No. *','UAN No.':'UAN','ESIC':'ESIC Applicable','Site':'Site *','Department':'Department *','Sub-department':'Sub-department *','Designation':'Designation *','Joining Date':'Joining Date *','Shift':'Shift *','Working Hours':WORKING_HOURS_FIELD,'Salary Structure / Scheme':'Salary Structure /Scheme','Account No':'Bank Account No'};
const repeatedAliases:Record<string,string>={'Date of Birth':'Family Date of Birth','Designation':'Previous Designation'};
export function joiningOfficeData(values:Record<string,string>){
 const officeData:Record<string,unknown>={},repeated=new Map<string,string[]>();
 for(const [key,rawValue] of Object.entries(values)){
  const value=String(rawValue??'').trim();
  if(key.startsWith('Upload ')){if(value)officeData[key.slice(7)]=value;continue;}
  const match=key.match(/^(.*) (\d+)$/);
  if(match){if(!value)continue;const target=repeatedAliases[match[1]]||match[1],items=repeated.get(target)||[];if(['Family Member Name','Relationship','Aadhaar Number','Family Date of Birth','Contact No.','Occupation','Dependent? (Y/N)'].includes(target)){while(items.length<Number(match[2]))items.push('');items[Number(match[2])-1]=value;}else items.push(value);repeated.set(target,items);continue;}
  officeData[joiningAliases[key]||key]=rawValue;
 }
 for(const [key,items] of repeated)officeData[key]=items.join(' | ');
 return officeData;
}
const corporateReferences={siteId:'sites',departmentId:'departments',designationId:'designations',gradeId:'grades',shiftId:'shifts'} as const;
export function resolveCorporateReferences(rows:Record<string,unknown>[],lookups:Lookup[],selectedCompany?:string){
 const companyKey=(name:string,code='')=>companyDisplayName(name.trim(),code.trim()).toLowerCase().replace(/&/g,'and').replace(/\bltd\b/g,'limited').replace(/[^a-z0-9]/g,'');
 const companies=lookups.filter(item=>item.kind==='companies'),cmll=companies.filter(item=>companyKey(item.name,item.code)===companyKey('CMLL'));
 const selected=selectedCompany?companyKey(selectedCompany):'';
 const matches=selected?companies.filter(item=>companyKey(item.name,item.code)===selected||companyKey(item.code)===selected):[];
 const company=selectedCompany?matches.length===1?matches[0]:null:cmll.length===1?cmll[0]:companies.length===1?companies[0]:null;
 if(!company)throw new Error(selectedCompany?'Select a company with an active Company master record.':'Configure the Caliber Mining And Logistics Ltd Company master before importing the Corporate / HO workbook');
 return rows.map(row=>{const resolved:Record<string,unknown>={...row,companyId:company.id};for(const [field,kind] of Object.entries(corporateReferences)){const value=String(row[field]??'').trim().toLowerCase();if(!value){resolved[field]='';continue;}const siteAliases:Record<string,string>={'sasti ob':'wcl-sasti','dudichua ob east':'ncl-dude','dudhichua ob east':'ncl-dude','dudichua ob west':'ncl-dudw','dudhichua ob west':'ncl-dudw','jayant ob':'ncl-jayant','jayant ob east':'ncl-jayant','jayant ob west':'ncl-jayant'};const matches=lookups.filter(item=>item.kind===kind&&[item.code,item.name].some(candidate=>candidate.trim().toLowerCase()===value||field==='siteId'&&(siteDisplayName(candidate).toLowerCase()===siteDisplayName(value).toLowerCase()||candidate.trim().toLowerCase()===siteAliases[value])));resolved[field]=matches.length===1?matches[0].id:'';}return resolved;});
}
export function resolveJoiningFormRecords(officeData:Record<string,unknown>,lookups:Lookup[],selectedCompany:string){
 return resolveCorporateReferences([corporateImportRow(officeData)],lookups,selectedCompany||undefined);
}
const employeeExportColumns=[
 'Joining Category','Employee Code','Full Name','Father / Spouse Name','Date of Birth','Gender','Caste / Category','Identification Mark','Blood Group','Mobile','Alternate Mobile','Candidate E-mail','Aadhaar No.','PAN No.','Present Address','Reference Type','Reference Name','Permanent Address','Emergency Contact Name','Emergency Contact Number',
 'Qualification','Board / University','Institute / College','Year of Passing','Percentage / CGPA','Marital Status','Family Member Name','Relationship','Aadhaar Number','Date of Birth','Occupation','Dependent? (Y/N)',
 'Site','Department','Sub-department','Designation','Grade','Employee Category','Reporting To','Joining Date','Shift','Working Hours','Resident','VT Certificate No.','VTC Centre Name','VTC Valid Upto','WUIN No.','A-Form No.','Medical Examination Date','Medical Fitness Valid Upto','Medical Fitness Status','Safety Induction Date','Driving Licence No.','DL Class','DL Issue Date','DL Valid Upto','Operator Competency Certificate','Other Mine Permit / Training',
 'Employer Name','Designation','From Date','To Date','Last Drawn Salary','Reason for Leaving','Employment Type','Probation Period','Confirmation Status','Salary Structure / Scheme','Monthly Gross Salary','Mess Deduction','Cost Centre / Project Code','Bank Name','Bank Account No','New Account No','IFSC Code','Branch Name','Payment Mode','Candidate Declaration','Candidate Signature / Date','Prepared By (HR) / Date','Site HR Verification / Date','Final Approval Reference / Date','Employee Code (after approval)',
 'Asset Type','Asset / Tag No.','Serial No.','Issue Date','Return Date','Remarks','Candidate photo','Aadhaar (masked display)','Police verification','Self declaration form','PAN','Education certificates','Previous employment / experience proof','Bank proof / cancelled cheque','UAN / PF details','ESIC details','VTC certificate','Medical fitness certificate','Driving licence','Driving licence check consent','Operator competency certificate','Address proof','Verified By','Remarks'
];

const legacyEmployeeFields:Record<string,string>={'Mobile *':'mobile','Candidate E-mail *':'email','Date of Birth':'dateOfBirth','Joining Date *':'joiningDate','Employment Type':'category'};
function corporateOfficeValue(row:RecordRow,header:string){const data=(row.data.officeData&&typeof row.data.officeData==='object'?row.data.officeData:{}) as Record<string,unknown>;return siteFieldValue(header,data[header]??(header==='Employee Code'?row.code:header==='Full Name *'?row.name:header==='Status'?row.status:row.data[legacyEmployeeFields[header]]??''))}
/* Only the cells that differ from what was exported go to the server, as Edit sends them: the employee stays active and
   the locked fields are refused only when the sheet really changes them. */
function importChanges(row:RecordRow,cells:Record<string,unknown>){
 return Object.fromEntries(Object.entries(cells).filter(([header])=>header!=='Employee Code').map(([header,cell])=>[header,(corporateDateHeaders.has(header)?importDate(cell):String(cell??'')).trim()]).filter(([header,value])=>value!==String(corporateOfficeValue(row,header)).trim()));
}
export function corporateOfficeExportGrid(rows:RecordRow[]){return [corporateOfficeHeaders.map(sheetHeading),...rows.map(row=>corporateOfficeHeaders.map(header=>corporateOfficeValue(row,header)))]}
async function downloadEmployeeExcel(tab:string,rows:RecordRow[],employeeGroup:'Corporate / HO'|'OB / COAL',detailType:string){
 const existing=tab==='Update Existing Employee';

 if(existing){
  const group=employeeSheetsFor(employeeGroup,rows).find(item=>item.name===detailType)||employeeSheets[0];
  saveExcel(group.name.toLowerCase().replaceAll(/[^a-z0-9]+/g,'-'),await gridBuffer(group.columns.map(sheetHeading),rows.map(row=>group.columns.map(header=>corporateOfficeValue(row,header))),{sheetName:group.name}));
  return;
 }
 saveExcel('employee-master-form',await gridBuffer(employeeExportColumns,[],{sheetName:'Employee Form'}));
}
/* Excel of the joining form as currently filled: one sheet in the employee-form column order, one sheet listing every field. */
async function downloadJoiningFormExcel(){
 const form=document.querySelector<HTMLFormElement>('form.joining-form');if(!form)throw new Error('Open the joining form first');
 const fields:[string,string][]=[];for(const control of Array.from(form.elements)){if(!(control instanceof HTMLInputElement||control instanceof HTMLSelectElement||control instanceof HTMLTextAreaElement)||!control.name||control.type==='file'||control.type==='hidden'&&!control.value)continue;if(control instanceof HTMLInputElement&&['checkbox','radio'].includes(control.type)){if(control.checked)fields.push([control.name,control.value||'Yes']);else if(control.name==='Leave Available')fields.push([control.name,'No']);continue;}fields.push([control.name,control.value]);}
 const lookup=new Map(fields.filter(([,value])=>value!=='').map(([name,value])=>[name.replace(/\s*\*$/,'').toLowerCase(),value]));
 const value=(column:string)=>lookup.get(column.replace(/\s*\*$/,'').toLowerCase())||lookup.get((joiningAliases[column]||column).replace(/\s*\*$/,'').toLowerCase())||'';
 const code=(lookup.get('employee code')||lookup.get('full name')||'employee').replace(/[^A-Za-z0-9-]+/g,'-').toLowerCase();
 saveExcel(`${code}-joining-form`,await sheetsBuffer('Joining form',[{name:'Employee Form',columns:employeeExportColumns,rows:[employeeExportColumns.map(value)]},{name:'All Fields',columns:['Field','Value'],rows:fields}]));
}
function downloadEmployeePdf(){
 const popup=openEmployeePrintWindow();
 const rows=employeeExportColumns.reduce((html,column,index)=>html+(index%2===0?'<tr>':'')+`<td><strong>${column}</strong><br><br></td>`+(index%2===1?'</tr>':''),'')+(employeeExportColumns.length%2?'<td></td></tr>':'');
 popup.document.write(`<!doctype html><html><head><title>Employee Master Form</title><style>body{font:12px Arial;padding:24px}h1{font-size:22px}table{width:100%;border-collapse:collapse}td{border:1px solid #bbb;padding:7px;width:50%}@page{size:A4;margin:12mm}</style></head><body><h1>Employee Master Form</h1><table>${rows}</table></body></html>`);popup.document.close();
}
function openEmployeePrintWindow(){
 const popup=window.open('','_blank');
 if(!popup)throw new Error('The print window was blocked. Allow pop-ups for this site, then try Print/Export again.');
 popup.opener=null;
 popup.onload=()=>{popup.focus();popup.print();};
 return popup;
}
function printEmployeeSection(detailType:string,rows:RecordRow[]){
 const extra=detailType==='Additional Joining Fields'?employeeSheetsFor('Corporate / HO',rows).find(item=>item.name===detailType):undefined;
 const group=employeeSheets.find(item=>item.name===detailType)||extra||mineComplianceSheet;
 const columns=group.columns.map((label,index)=>({key:String(index),label}));
 const data=rows.map(row=>Object.fromEntries(group.columns.map((header,index)=>[String(index),corporateOfficeValue(row,header)])));
 const popup=openEmployeePrintWindow();
 popup.document.write(assetPrintHtml(detailType,columns,data));
 popup.document.close();
}

type FieldProps={label:string;required?:boolean;placeholder?:string;type?:string;options?:string[];wide?:boolean;value?:string;disabled?:boolean;onChange?:(value:string)=>void;pattern?:string;minLength?:number;maxLength?:number;inputMode?:'numeric';suggestions?:string[];locked?:boolean;
 /** Mandatory in the Column Status file but never a stop: a red star, and listed under "Mandatory boxes still blank" (26 Dec 2026). */
 listed?:boolean};
/* The Column Status file on the joining form (26 Dec 2026: "List only, PAN optional, six boxes added"): these boxes
   are mandatory in the file, get the star and are listed while blank; they never stop Save & Continue or Submit. What stopped before still stops. */
export const LISTED_MANDATORY=['Date of Birth','Caste / Category','UAN No.','District','State','Pincode','Accommodation Type','Local / Non-local'] as const;
const LISTED_STAR=<b className="listed-star" title="Mandatory in the Employee Master column status file. Listed while blank; it does not stop Submit."> *</b>;
function StillMissing({form,step}:{form:RefObject<HTMLFormElement|null>;step:number}){
 const[blank,setBlank]=useState<string[]>([]);
 useEffect(()=>{const el=form.current;if(!el)return;
  const read=()=>setBlank(LISTED_MANDATORY.filter(name=>{const control=el.elements.namedItem(name) as HTMLInputElement|HTMLSelectElement|null;return Boolean(control)&&!String((control as HTMLInputElement).value||'').trim();}));
  read();const later=window.setTimeout(read,0);el.addEventListener('input',read);el.addEventListener('change',read);
  return()=>{window.clearTimeout(later);el.removeEventListener('input',read);el.removeEventListener('change',read);};
 },[form,step]);
 if(!blank.length)return null;
 return <p className="joining-still-missing" role="status" aria-label="Mandatory boxes still blank"><b>Mandatory boxes still blank ({blank.length}):</b> {blank.join(', ')}. They do not stop Submit; fill them here, or later on the employee form.</p>;
}
/* Indian banks for the Bank Name suggestions (public, private, small finance, payments, regional rural and major co-operative banks). */
const INDIAN_BANKS=['State Bank of India','Bank of Baroda','Bank of India','Bank of Maharashtra','Canara Bank','Central Bank of India','Indian Bank','Indian Overseas Bank','Punjab National Bank','Punjab & Sind Bank','UCO Bank','Union Bank of India','HDFC Bank','ICICI Bank','Axis Bank','Kotak Mahindra Bank','IndusInd Bank','Yes Bank','IDFC First Bank','IDBI Bank','Federal Bank','South Indian Bank','Karnataka Bank','Karur Vysya Bank','City Union Bank','RBL Bank','Bandhan Bank','DCB Bank','Dhanlaxmi Bank','Jammu & Kashmir Bank','CSB Bank','Tamilnad Mercantile Bank','Nainital Bank','AU Small Finance Bank','Equitas Small Finance Bank','Ujjivan Small Finance Bank','Jana Small Finance Bank','ESAF Small Finance Bank','Suryoday Small Finance Bank','Utkarsh Small Finance Bank','Fincare Small Finance Bank','Capital Small Finance Bank','North East Small Finance Bank','Shivalik Small Finance Bank','Unity Small Finance Bank','India Post Payments Bank','Airtel Payments Bank','Paytm Payments Bank','Fino Payments Bank','Jio Payments Bank','NSDL Payments Bank','Saraswat Co-operative Bank','Cosmos Co-operative Bank','Abhyudaya Co-operative Bank','Bharat Co-operative Bank','Maharashtra State Co-operative Bank','Maharashtra Gramin Bank','Madhya Pradesh Gramin Bank','Madhyanchal Gramin Bank','Chhattisgarh Rajya Gramin Bank','Odisha Gramya Bank','Utkal Grameen Bank','Baroda UP Bank','Aryavart Bank','Prathama UP Gramin Bank','Rajasthan Marudhara Gramin Bank','Baroda Rajasthan Kshetriya Gramin Bank','Sarva Haryana Gramin Bank','Uttarakhand Gramin Bank','Himachal Pradesh Gramin Bank','Andhra Pradesh Grameena Vikas Bank','Telangana Grameena Bank','Karnataka Gramin Bank','Kerala Gramin Bank','Tamil Nadu Grama Bank'];
const BANK_SHORT:Record<string,string>={'State Bank of India':'SBI','Punjab National Bank':'PNB','Bank of Baroda':'BOB','Bank of India':'BOI','Bank of Maharashtra':'BOM','Central Bank of India':'CBI','Indian Overseas Bank':'IOB','Union Bank of India':'UBI','Punjab & Sind Bank':'PSB','HDFC Bank':'HDFC','ICICI Bank':'ICICI','Axis Bank':'Axis','Kotak Mahindra Bank':'Kotak','IndusInd Bank':'IndusInd','IDFC First Bank':'IDFC','IDBI Bank':'IDBI','Federal Bank':'Federal','South Indian Bank':'SIB','Karur Vysya Bank':'KVB','City Union Bank':'CUB','RBL Bank':'RBL','Jammu & Kashmir Bank':'J&K Bank','Tamilnad Mercantile Bank':'TMB','AU Small Finance Bank':'AU SFB','India Post Payments Bank':'IPPB','Airtel Payments Bank':'APB'};
/* IFSC → bank and branch (public IFSC directory). Fills Branch Name, and Bank Name when it is empty. */
const ifscCache=new Map<string,{BANK?:string;BRANCH?:string;CITY?:string}|null>();
async function fillBranchFromIfsc(input:HTMLInputElement){const code=input.value.trim().toUpperCase();const form=input.form;if(!form)return;
 const second=input.name===SECOND_BANK.ifsc,branch=form.elements.namedItem(second?SECOND_BANK.branch:'Branch Name') as HTMLInputElement|null,bank=form.elements.namedItem(second?SECOND_BANK.bankName:'Bank Name') as HTMLInputElement|null;
 if(!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(code)){if(branch?.dataset.auto){branch.value='';delete branch.dataset.auto;}return;}
 let info=ifscCache.get(code);
 if(info===undefined){let fetched:{BANK?:string;BRANCH?:string;CITY?:string}|null=null;try{const res=await fetch(`https://ifsc.razorpay.com/${code}`);fetched=res.ok?await res.json():null;}catch{fetched=null;}info=fetched;ifscCache.set(code,info);}
 if(input.value.trim().toUpperCase()!==code)return;   /* user kept typing */
 if(!info){if(branch&&!branch.value)branch.placeholder='IFSC not found – enter branch manually';return;}
 if(branch&&(!branch.value||branch.dataset.auto)){branch.value=[info.BRANCH,info.CITY].filter(Boolean).join(', ');branch.dataset.auto='1';branch.dispatchEvent(new Event('change',{bubbles:true}));}
 if(bank&&(!bank.value||bank.dataset.auto)&&info.BANK){bank.value=info.BANK;bank.dataset.auto='1';bank.dispatchEvent(new Event('change',{bubbles:true}));}}
/* Hard input limits: digits only / length caps that paste and keyboard cannot bypass. */
const digits=(value:string)=>value.replace(/\D/g,'');
/* Owner, 21 Nov 2026: name boxes take letters, spaces and . ' - only; numbers such as an Aadhaar number cannot be typed or pasted there. */
const nameOnly=(value:string)=>value.replace(/[^\p{L}\p{M} .'-]/gu,'');
const inputLimits:Record<string,{max:number;clean:(value:string)=>string}>={'Full Name':{max:100,clean:nameOnly},'Full Name as per Aadhaar':{max:100,clean:nameOnly},'Mobile':{max:10,clean:digits},'Alternate Mobile':{max:10,clean:digits},'Emergency Contact Number':{max:10,clean:digits},'Aadhaar No.':{max:12,clean:digits},'PAN No.':{max:10,clean:value=>value.toUpperCase().replace(/[^A-Z0-9]/g,'')},'IFSC Code':{max:11,clean:value=>value.toUpperCase().replace(/[^A-Z0-9]/g,'')},'Account No':{max:18,clean:digits},'New Account No':{max:18,clean:digits},'Second Account No':{max:18,clean:digits},'Second IFSC Code':{max:11,clean:value=>value.toUpperCase().replace(/[^A-Z0-9]/g,'')},'UAN No.':{max:12,clean:digits},'Pincode':{max:6,clean:digits},'ESIC':{max:10,clean:digits}};
const INDIAN_STATES=['Andhra Pradesh','Arunachal Pradesh','Assam','Bihar','Chhattisgarh','Goa','Gujarat','Haryana','Himachal Pradesh','Jharkhand','Karnataka','Kerala','Madhya Pradesh','Maharashtra','Manipur','Meghalaya','Mizoram','Nagaland','Odisha','Punjab','Rajasthan','Sikkim','Tamil Nadu','Telangana','Tripura','Uttar Pradesh','Uttarakhand','West Bengal','Delhi','Jammu and Kashmir','Ladakh','Chandigarh','Puducherry'];
function Field({label,required,placeholder='',type='text',options,wide,value,disabled,onChange,pattern,minLength,maxLength,inputMode,suggestions,locked,listed}:FieldProps):ReactNode{
 const id=label.toLowerCase().replace(/[^a-z0-9]+/g,'-');
 const mandatory=enforceJoiningMandatoryFields&&required;
 const star=mandatory?<b> *</b>:listed?LISTED_STAR:null;
 /* Filled from the company / region / site / department selection at the top: shown as text, not a dropdown. */
 if(locked&&value)return <label className={'joining-field auto-filled '+(wide?'wide':'')} htmlFor={id}><span>{label}{mandatory&&<b> *</b>}</span><input id={id} readOnly value={label==='Joining Category'?(companyNames[value]||value):label==='Site'?siteDisplayName(value):value} title="Filled from the selection at the top of the page"/><input type="hidden" name={label} value={value}/></label>;
 const field=<label className={'joining-field '+(wide?'wide':'')} htmlFor={id}><span>{label}{star}</span>{options?<select id={id} name={label} required={mandatory} disabled={disabled} value={value} onChange={onChange?event=>onChange(event.target.value):value!==undefined?()=>{}:undefined}><option value="">Select</option>{options.map(option=><option key={option} value={option}>{label==='Joining Category'?(companyNames[option]||option):label==='Site'?siteDisplayName(option):option}</option>)}</select>:type==='textarea'?<textarea id={id} name={label} required={mandatory} disabled={disabled} placeholder={placeholder}/>:<><FormInput id={id} name={label} minAge={label==='Date of Birth'?MINIMUM_EMPLOYEE_AGE:undefined} list={suggestions?id+'-list':undefined} autoComplete="off" required={mandatory} disabled={disabled} type={type} min={label==='Joining Date'?'1000-01-01':undefined} max={label==='Joining Date'?'9999-12-31':undefined} onInput={label==='Joining Date'?event=>{const input=event.currentTarget;input.value=input.value.replace(/^(\d{4})\d+(?=-)/,'$1');}:inputLimits[label]?event=>{const input=event.currentTarget,rule=inputLimits[label],cleaned=rule.clean(input.value).slice(0,rule.max);if(cleaned!==input.value)input.value=cleaned;if(label==='IFSC Code'||label===SECOND_BANK.ifsc)void fillBranchFromIfsc(input);}:undefined} placeholder={placeholder} pattern={pattern} minLength={minLength} maxLength={maxLength} inputMode={inputMode}/>{suggestions&&<datalist id={id+'-list'}>{suggestions.map(option=><option key={option} value={option} label={BANK_SHORT[option]}/>)}</datalist>}</>}</label>;
 return label==='Employee Code'?<>{field}<Field label="Marital Status" required options={['Married','Unmarried','Divorced']}/></>:field;
}
function Section({title,children}:{title:string;children:ReactNode}){return <section className="joining-section"><h3>{title}{title==='Family Details'&&<b className="mandatory-star"> *</b>}</h3>{children}</section>}
function EmployeeCategoryField({value,onChange}:{value:string;onChange:(value:string)=>void}){
 const[open,setOpen]=useState(false),options=['Staff','Worker','Driver','Operator','Security','Contract'];
 return <label className="joining-field employee-category-field"><span>Employee Category{enforceJoiningMandatoryFields&&<b> *</b>}</span><input type="hidden" name="Employee Category" value={value}/><button type="button" className="employee-category-trigger" aria-label="Employee Category" aria-haspopup="listbox" aria-expanded={open} aria-required={enforceJoiningMandatoryFields} onClick={()=>setOpen(current=>!current)}>{value||'Select'}<ChevronDown/></button>{open&&<div className="employee-category-options" role="listbox" aria-label="Employee Category options">{options.map(option=><button type="button" role="option" aria-selected={value===option} key={option} onClick={()=>{onChange(option);setOpen(false);}}>{option}</button>)}</div>}</label>;
}
/* Owner, 21 Nov 2026: Reporting To is a dropdown of the Manager-and-above people (Employee Master) in the department chosen on the form; owner, 22 Nov 2026: only the form's site's managers once a site is chosen. "Other" writes a name that is not in the list. */
type ReportingManager={label:string;value:string};
const REPORTING_OTHER='__other__';
export function ReportingToField({department,site}:{department:string;site:string}){
 const[managers,setManagers]=useState<ReportingManager[]|null>(null),[chosen,setChosen]=useState(''),[other,setOther]=useState(false),hidden=useRef<HTMLInputElement>(null),box=useRef<HTMLSelectElement>(null),mandatory=enforceJoiningMandatoryFields;
 /* The box shows the chosen manager whenever the choice changes in code (a restored draft, the list loading). */
 const boxValue=other?REPORTING_OTHER:chosen;
 useEffect(()=>{if(box.current&&box.current.value!==boxValue)box.current.value=boxValue;},[boxValue,managers]);
 useEffect(()=>{const grant=savedSession()?.grant;setManagers(null);if(!grant||!department)return;let active=true;
  void api<{managers:ReportingManager[]}>(grant,`reporting-managers?department=${encodeURIComponent(department)}&site=${encodeURIComponent(site?siteDisplayName(site):'')}`).then(result=>{if(!active)return;const list=result.managers||[],typed=document.querySelector<HTMLInputElement>('input#reporting-to')?.value.trim()||'';if(typed&&list.length){setChosen(typed);setOther(!list.some(manager=>manager.value===typed));}setManagers(list);}).catch(()=>{if(active)setManagers([]);});
  return()=>{active=false;};
 },[department,site]);
 /* A saved draft fills the hidden field by name; show it as chosen. */
 useEffect(()=>{const input=hidden.current;if(!input)return;const restore=()=>{setChosen(input.value);setOther(Boolean(input.value)&&!managers?.some(manager=>manager.value===input.value));};input.addEventListener('change',restore);return()=>input.removeEventListener('change',restore);},[managers]);
 if(!managers?.length)return <Field label="Reporting To" required placeholder={department&&managers?(site?'No manager found for this site and department – type name / designation':'No manager found for this department – type name / designation'):'Name / designation'}/>;
 const options=chosen&&!other&&!managers.some(manager=>manager.value===chosen)?[{label:chosen,value:chosen},...managers]:managers;
 const pickManager=(value:string)=>{if(value===REPORTING_OTHER){setOther(true);setChosen('');}else{setOther(false);setChosen(value);}};
 return <label className="joining-field reporting-to-field" htmlFor="reporting-to"><span>Reporting To{mandatory&&<b> *</b>}</span>
  <input ref={hidden} type="hidden" name="Reporting To" value={chosen} data-restore-change="1"/>
  {/* Owner, 22 Nov 2026: the box holds the pick itself (not redrawn from state), so a redraw from the draft autosave can never put it back to "Select manager". */}
  <select ref={box} id="reporting-to" aria-label="Reporting To" required={mandatory} defaultValue="" onChange={event=>pickManager(event.target.value)}>
   <option value="">Select manager</option>{options.map(manager=><option key={manager.value} value={manager.value}>{manager.label}</option>)}<option value={REPORTING_OTHER}>Other (write the name)</option>
  </select>
  {other&&<input aria-label="Write the reporting manager's name" required={mandatory} autoComplete="off" maxLength={120} placeholder="Name / designation" value={chosen} onChange={event=>setChosen(event.target.value)}/>}
 </label>;
}
/* Owner, 21 Nov 2026: choosing "Others" opens a box in the same Reference Type field to write the reference type; the written text is saved as the Reference Type. */
export const REFERENCE_OTHER_FIELD='Reference Type (Others)';
function ReferenceFields(){
 const[other,setOther]=useState(false),otherInput=useRef<HTMLInputElement>(null),mandatory=enforceJoiningMandatoryFields;
 return <><label className="joining-field reference-type-field" htmlFor="reference-type"><span>Reference Type{mandatory&&<b> *</b>}</span><select required={mandatory} id="reference-type" name="Reference Type" data-restore-change="1" onChange={event=>{const isOther=event.target.value==='Others';setOther(isOther);if(isOther&&event.isTrusted!==false)requestAnimationFrame(()=>otherInput.current?.focus());}}><option value="">Select</option>{[...JOINING_REFERENCE_TYPES,'Others'].map(option=><option key={option} value={option}>{option}</option>)}</select><input ref={otherInput} name={REFERENCE_OTHER_FIELD} aria-label="Write the other reference type" hidden={!other} required={mandatory&&other} autoComplete="off" maxLength={80} placeholder="Write the reference type"/></label><Field label="Reference Name" required/></>;
}

/* Owner, 21 Nov 2026: the five education rows are fixed — 1 10th / Matriculation, 2 12th / Diploma, 3 Graduation, 4 Post Graduation, 5 Other — each with its certificate upload. Nothing here is mandatory (drivers, operators and labourers may have none). */
export const educationLevels=[{level:'10th / Matriculation',options:['10th Pass']},{level:'12th / Diploma',options:['12th Pass','Diploma','ITI']},{level:'Graduation',options:qualifications.filter(option=>/^B|^LLB|^MBBS/.test(option))},{level:'Post Graduation',options:qualifications.filter(option=>/^M|^LLM|^PhD|^PGDM/.test(option)&&!option.startsWith('MBBS'))},{level:'Other',options:[]}];
function QualificationCell({row}:{row:number}){const options=educationLevels[row-1]?.options??qualifications.filter(option=>option!=='Other');const[choice,setChoice]=useState(options.length?'':'Other');return <>{choice==='Other'?<input name={`Qualification ${row}`} aria-label={`Qualification ${row}`} placeholder={options.length?'Enter qualification':'Other qualification (optional)'}/>:<select name={`Qualification ${row}`} aria-label={`Qualification ${row}`} defaultValue="" onChange={event=>setChoice(event.target.value)}><option value="">Select</option>{[...options,'Other'].map(option=><option key={option}>{option}</option>)}</select>}{choice==='Other'&&options.length>0&&<button type="button" className="qualification-back" onClick={()=>setChoice('')}>Choose from list</button>}</>}
function syncFamilyAadhaarRequirements(container:HTMLElement){for(const input of container.querySelectorAll<HTMLInputElement>('input[name^="Aadhaar Number "]')){const row=input.closest('tr');input.required=Boolean(row&&Array.from(row.querySelectorAll<HTMLInputElement|HTMLSelectElement>('input,select')).some(control=>control!==input&&!(control instanceof HTMLInputElement&&control.readOnly)&&control.value.trim())||input.value);}}
// Family Details row 1 is the nominee: Father / Mother, or Husband / Wife when Marital Status is Married.
export const nomineeRelationships=(married:boolean)=>married?['Father/Mother','Husband/Wife']:['Father/Mother'];
export function syncUniqueFamilyRelationships(container:HTMLElement){const married=(container.closest('form')?.elements.namedItem('Marital Status') as HTMLSelectElement|null)?.value==='Married',selects=Array.from(container.querySelectorAll<HTMLSelectElement>('select[name^="Relationship "]')),selected=new Set(selects.map(select=>select.value).filter(Boolean));for(const select of selects)for(const option of Array.from(select.options)){const unavailable=Boolean(option.value&&(option.value!==select.value&&selected.has(option.value)||select.name==='Relationship 1'&&!nomineeRelationships(married).includes(option.value)));option.hidden=unavailable;option.disabled=unavailable;}}
function NomineeRelationship(){
 const ref=useRef<HTMLSelectElement>(null);
 useEffect(()=>{const select=ref.current,form=select?.form,table=select?.closest<HTMLElement>('.family-details-wrap');if(!form||!table)return;const sync=()=>syncUniqueFamilyRelationships(table);sync();form.addEventListener('change',sync);return()=>form.removeEventListener('change',sync);},[]);
 return <select ref={ref} name="Relationship 1" aria-label="Relationship 1" title="Nominee: Father / Mother, or Husband / Wife when married" required defaultValue=""><option value="">Select nominee</option>{['Father/Mother','Husband/Wife'].map(relationship=><option key={relationship} value={relationship}>{relationship.replace('/',' / ')}</option>)}</select>;
}

function EntryTable({columns,rows=5}:{columns:string[];rows?:number}){const[birthDates,setBirthDates]=useState<Record<number,string>>({});const[workDates,setWorkDates]=useState<Record<number,{from?:string;to?:string}>>({});function updateWorkDates(event:FormEvent<HTMLDivElement>){const input=event.target;if(!(input instanceof HTMLInputElement))return;const match=input.name.match(/^(From|To) Date (\d+)$/);if(!match)return;const index=Number(match[2])-1,key=match[1]==='From'?'from':'to',value=input.value;setWorkDates(current=>current[index]?.[key]===value?current:{...current,[index]:{...current[index],[key]:value}});}const family=columns.includes('Date of Birth');if(columns.includes('From Date'))columns=columns.flatMap(column=>column==='To Date'?[column,'Work Duration']:column);const education=columns.includes('Qualification');if(education)columns=['Level',...columns,'Certificate'];if(family)columns=columns.flatMap(column=>column==='Relationship'?[column,'Aadhaar Number']:column==='Date of Birth'?[column,'Age']:column);return <div className={'joining-table-wrap '+(family?'family-details-wrap':'')} onInput={updateWorkDates} onChange={event=>{updateWorkDates(event);if(family)syncUniqueFamilyRelationships(event.currentTarget);}}><table className={'joining-table '+(columns.includes('Qualification')?'education-table':family?'family-details-table':columns.includes('From Date')?'experience-table':'')}><thead><tr><th>S.No.</th>{columns.map(column=><th key={column}>{column}</th>)}</tr></thead><tbody>{Array.from({length:rows},(_,index)=><tr key={index} className={family&&index===0?'nominee-row':undefined}><td>{index+1}{family&&index===0&&<span className="nominee-tag">Nominee<span className="required-mark">*</span></span>}</td>{columns.map(column=><td key={column}>{column==='Level'?<strong className="education-level">{educationLevels[index]?.level}</strong>:column==='Certificate'?<input className="education-upload" type="file" name={`Upload Education Certificate ${index+1}`} aria-label={`Upload ${educationLevels[index]?.level||'Education'} certificate`} title={`${educationLevels[index]?.level||'Education'} certificate (optional)`} accept=".jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf"/>:column==='Aadhaar Card *'?<input className="family-aadhaar-upload" type="file" name={`Upload Family Aadhaar ${index+1}`} aria-label={`Upload Family Aadhaar ${index+1}`} required={index===0} accept=".jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf"/>:column==='Work Duration'?<WorkDuration from={workDates[index]?.from||''} to={workDates[index]?.to||''} label={`Work Duration ${index+1}`}/>:column==='Age'?<AgeDisplay value={birthDates[index]||''} label={`Age ${index+1}`}/>:column==='Qualification'?<QualificationCell row={index+1}/>:column==='Relationship'&&family&&index===0?<NomineeRelationship/>:column==='Relationship'?<select name={`${column} ${index+1}`} aria-label={`${column} ${index+1}`} required={family&&index===0} defaultValue=""><option value="">Select relationship</option>{['Mother','Father','Husband/Wife','Son','Daughter'].map(relationship=><option key={relationship} value={relationship}>{relationship}</option>)}</select>:<FormInput name={`${column} ${index+1}`} aria-label={`${column} ${index+1}`} required={family&&index===0&&['Family Member Name','Aadhaar Number','Date of Birth','Contact No.','Occupation'].includes(column)} showAge={false} onBirthDateValue={isBirthDateField(column)?value=>setBirthDates(current=>current[index]===value?current:{...current,[index]:value}):undefined} type={column.includes('Date')?'date':'text'} min={column.includes('Date')?'1000-01-01':undefined} max={column.includes('Date')?'9999-12-31':undefined} onInput={column.includes('Date')?event=>{const input=event.currentTarget;input.value=input.value.replace(/^(\d{4})\d+(?=-)/,'$1');}:undefined} {...(column==='Aadhaar Number'?{inputMode:'numeric' as const,maxLength:12,pattern:'[0-9]{12}',placeholder:'12 digits',onInput:(event:FormEvent<HTMLInputElement>)=>{const input=event.currentTarget,cleaned=input.value.replace(/\D/g,'').slice(0,12);if(cleaned!==input.value)input.value=cleaned;}}:column==='Contact No.'?{inputMode:'numeric' as const,maxLength:10,placeholder:'10 digits',onInput:(event:FormEvent<HTMLInputElement>)=>{const input=event.currentTarget,cleaned=input.value.replace(/\D/g,'').slice(0,10);if(cleaned!==input.value)input.value=cleaned;}}:{})}/>}</td>)}</tr>)}</tbody></table></div>}
export function aadhaarDetails(text:string){
 const attribute=(name:string)=>text.match(new RegExp(`(?:${name})=["']([^"']+)["']`,'i'))?.[1]?.trim()||'',lines=text.split(/\r?\n/).map(line=>line.trim().replace(/\s+/g,' ')).filter(Boolean);
 const uid=attribute('uid')||text.match(/\b\d{4}\s*[- ]\s*\d{4}\s*[- ]\s*\d{4}\b/)?.[0]?.replace(/\D/g,'')||'',rawDob=attribute('dob')||text.match(/\b\d{2}\s*[\/-]\s*\d{2}\s*[\/-]\s*\d{4}\b/)?.[0]?.replace(/\s/g,'')||'',parts=rawDob.split(/[\/-]/),dob=parts.length===3?`${parts[2]}-${parts[1]}-${parts[0]}`:'';
 const rawGender=attribute('gender')||text.match(/\b(MALE|FEMALE|TRANSGENDER)\b/i)?.[0]||'',gender=/^m(ale)?$/i.test(rawGender)?'Male':/^f(emale)?$/i.test(rawGender)?'Female':rawGender?'Other':'';
 const banned=/GOVERNMENT|INDIA|AUTHORITY|ENROL|DOWNLOAD|ISSUE|SIGNATURE|VALID|AADHAAR|MALE|FEMALE|DOB|BIRTH|FATHER|MOTHER|ADDRESS|VID|NUMBER/i,personName=(value:string)=>{const cleaned=value.replace(/^(?:S\s*[\/.]?\s*O|D\s*[\/.]?\s*O|W\s*[\/.]?\s*O|C\s*[\/.]?\s*O|Father|Husband)\s*[:.-]?\s*/i,'').replace(/[^A-Za-z.' -]+/g,' ').replace(/\s+/g,' ').trim(),words=cleaned.split(' '),substantial=words.filter(word=>word.replace(/[^A-Za-z]/g,'').length>=3);return words.length>=2&&words.length<=5&&substantial.length>=2&&cleaned.replace(/[^A-Za-z]/g,'').length>=5&&words.every(word=>/^(?:[A-Z][a-z]{1,}|[A-Z]{1,})$/.test(word))&&!banned.test(cleaned)?cleaned:'';};
 const relationPattern=/^(?:Address\s*:\s*)?(?:S\s*[\/.]?\s*O|D\s*[\/.]?\s*O|W\s*[\/.]?\s*O|C\s*[\/.]?\s*O|Father|Husband)\s*[:.-]?\s*(.+)/i,relationLines=lines.map((line,index)=>({index,value:personName((line.match(relationPattern)?.[1]||'').split(/[,;]/)[0])})).filter(item=>item.value),qrRelation=personName(attribute('co'));
 const choose=(candidates:{value:string;weight:number}[])=>{const scores=new Map<string,{value:string;score:number}>();for(const candidate of candidates){if(!candidate.value)continue;const key=candidate.value.toLowerCase(),current=scores.get(key);scores.set(key,{value:candidate.value,score:(current?.score||0)+candidate.weight});}return [...scores.values()].sort((a,b)=>b.score-a.score||b.value.length-a.value.length)[0]?.value||'';};
 const relationName=qrRelation||choose(relationLines.map(item=>({value:item.value,weight:5}))),relationLine=relationLines[0]?.index??-1,nameCandidates:{value:string;weight:number}[]=[];
 lines.forEach((line,index)=>{if(/DOB|DATE OF BIRTH|YEAR OF BIRTH|\d{2}\s*[\/-]\s*\d{2}\s*[\/-]\s*\d{4}/i.test(line)){const sameLine=personName(line.split(/(?:DATE OF BIRTH|YEAR OF BIRTH|DOB|\d{2}\s*[\/-]\s*\d{2}\s*[\/-]\s*\d{4})/i)[0]);if(sameLine)nameCandidates.push({value:sameLine,weight:8});for(const candidate of lines.slice(Math.max(0,index-7),index).map(personName))nameCandidates.push({value:candidate,weight:5});}if(relationPattern.test(line))for(const candidate of lines.slice(Math.max(0,index-3),index).map(personName))nameCandidates.push({value:candidate,weight:6});if(/^To\s*[:.-]?$/i.test(line))for(const candidate of lines.slice(index+1,index+6).map(personName))nameCandidates.push({value:candidate,weight:4});});
 // The holder name belongs directly above the labelled DOB, not in the address.
 const dobNames:{value:string;weight:number}[]=[];
 lines.forEach((line,index)=>{
  if(!/\bDOB\b|DATE OF BIRTH/i.test(line))return;
  const sameLine=personName(line.split(/DOB|DATE OF BIRTH/i)[0]);
  if(sameLine&&!relationPattern.test(line))dobNames.push({value:sameLine,weight:10});
  for(let offset=1;offset<=2&&index-offset>=0;offset++){
   const previous=lines[index-offset];
   if(relationPattern.test(previous)||/\d{6}|^Address/i.test(previous))break;
   const candidate=personName(previous);
   if(candidate){dobNames.push({value:candidate,weight:10-offset});break;}
  }
 });
 const qrName=personName(attribute('name')),name=choose(dobNames)||qrName||choose(nameCandidates.filter(candidate=>candidate.value.toLowerCase()!==relationName.toLowerCase()));
 const addressFromQr=['house','street','lm','loc','vtc','po','dist','subdist','state','pc'].map(attribute).filter(Boolean).join(', '),addressIndex=lines.findIndex(line=>/^address\s*:/i.test(line)),pinIndex=addressIndex>=0?lines.findIndex((line,index)=>index>=addressIndex&&/\b\d{6}\b/.test(line)):-1;
 const addressLines=relationLine>=0?lines.slice(relationLine,relationLine+12):[],letterPinIndex=addressLines.findIndex(line=>/\b\d{6}\b/.test(line));
 const letterAddress=addressLines.slice(0,letterPinIndex>=0?letterPinIndex+1:8).filter(line=>!/\b\d{10}\b|SIGNATURE|VALID|AADHAAR|VID\s*:|DOWNLOAD|ISSUE DATE/i.test(line)).join(', ');
 const address=addressFromQr||(addressIndex>=0?lines.slice(addressIndex,Math.min(lines.length,pinIndex>=0?pinIndex+1:addressIndex+8)).join(', ').replace(/^address\s*:/i,'').trim():letterAddress);
 return {name,dob,gender,uid,address,relationName};
}
type AadhaarRead={text:string;quality:string};
function enhancedAadhaar(bitmap:ImageBitmap){const max=2200,scale=Math.min(2,max/Math.max(bitmap.width,bitmap.height)),canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));const context=canvas.getContext('2d',{willReadFrequently:true});if(!context)return {canvas,quality:''};context.imageSmoothingEnabled=true;context.imageSmoothingQuality='high';context.drawImage(bitmap,0,0,canvas.width,canvas.height);const image=context.getImageData(0,0,canvas.width,canvas.height),data=image.data;let brightness=0,edges=0,samples=0,previous=0;for(let y=0;y<canvas.height;y+=4)for(let x=0;x<canvas.width;x+=4){const i=(y*canvas.width+x)*4,gray=.299*data[i]+.587*data[i+1]+.114*data[i+2];brightness+=gray;if(samples&&x>0)edges+=Math.abs(gray-previous);previous=gray;samples++;}const average=brightness/Math.max(1,samples),sharpness=edges/Math.max(1,samples);for(let i=0;i<data.length;i+=4){const gray=.299*data[i]+.587*data[i+1]+.114*data[i+2],adjusted=Math.max(0,Math.min(255,(gray-average)*1.65+145));data[i]=data[i+1]=data[i+2]=adjusted;}context.putImageData(image,0,0);const quality=sharpness<7?'The image appears blurred. Enhanced reading was applied; please verify every detected field.':average<65?'The image is dark. Enhanced reading was applied; please verify every detected field.':average>225?'The image has strong glare. Enhanced reading was applied; please verify every detected field.':'';return {canvas,quality};}
async function canvasBlob(canvas:HTMLCanvasElement){return await new Promise<Blob>((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(new Error('Unable to enhance image')),'image/png'));}
async function focusedAadhaarBlobs(canvas:HTMLCanvasElement){const portrait=canvas.height>=canvas.width,span=.66,starts=[0,1-span],blobs:Blob[]=[];for(const start of starts){const sx=portrait?0:Math.round(canvas.width*start),sy=portrait?Math.round(canvas.height*start):0,sw=portrait?canvas.width:Math.round(canvas.width*span),sh=portrait?Math.round(canvas.height*span):canvas.height,scale=Math.min(2,2200/Math.max(sw,sh)),target=document.createElement('canvas');target.width=Math.round(sw*scale);target.height=Math.round(sh*scale);const context=target.getContext('2d');if(!context)continue;context.imageSmoothingEnabled=true;context.imageSmoothingQuality='high';context.drawImage(canvas,sx,sy,sw,sh,0,0,target.width,target.height);blobs.push(await canvasBlob(target));}return blobs;}
export async function readAadhaarText(file:File):Promise<AadhaarRead>{const texts:string[]=[],focused:Blob[]=[];let primary:Blob=file,quality='';try{if('createImageBitmap'in window){const bitmap=await createImageBitmap(file);try{if(Math.max(bitmap.width,bitmap.height)>2200){const scale=2200/Math.max(bitmap.width,bitmap.height),canvas=document.createElement('canvas');canvas.width=Math.round(bitmap.width*scale);canvas.height=Math.round(bitmap.height*scale);const context=canvas.getContext('2d');if(context){context.drawImage(bitmap,0,0,canvas.width,canvas.height);primary=await canvasBlob(canvas);}}const prepared=enhancedAadhaar(bitmap);quality=prepared.quality;focused.push(...await focusedAadhaarBlobs(prepared.canvas));const BarcodeDetector=(window as unknown as {BarcodeDetector?:new(options:{formats:string[]})=>{detect:(source:ImageBitmap)=>Promise<{rawValue?:string}[]>}}).BarcodeDetector;if(BarcodeDetector){const codes=await new BarcodeDetector({formats:['qr_code']}).detect(bitmap);texts.push(...codes.map(code=>code.rawValue||''));}const TextDetector=(window as unknown as {TextDetector?:new()=>{detect:(source:ImageBitmap)=>Promise<{rawValue?:string}[]>}}).TextDetector;if(TextDetector){const blocks=await new TextDetector().detect(bitmap);texts.push(...blocks.map(block=>block.rawValue||''));}}finally{bitmap.close();}}}catch{/* Continue with OCR when native detection or preprocessing is unavailable. */}const reading=await readPaddlePasses([primary,...focused],texts);return {text:reading.text,quality:[quality,reading.warning].filter(Boolean).join(' ')};}

const documents=[
 ['Candidate photo','Mandatory'],['Aadhaar (masked display)','Mandatory / secure handling'],['Police verification','As per policy'],['Self declaration form','As per policy'],['PAN','As applicable'],['Education certificates','As per role'],['Previous employment / experience proof','If experienced'],[BANK_PROOF,'Mandatory'],['UAN / PF details','If applicable'],['ESIC details','If applicable'],['VTC certificate','Optional'],['Medical fitness certificate','Optional'],['Driving licence','Drivers/operators'],
 /* Owner, 23 Dec 2026 ("add the consent upload to the joining form", then "make the consent required for drivers and
    operators"): the driver's or operator's signed consent for the licence check on Parivahan (docs/DL-Check-Consent-Form.docx).
    Shown only for a Driver or Operator. Optional since 24 Dec 2026 (owner: "make the consent optional not mandatory"): neither the screen nor the server (joining-required.mjs) asks for it. */
 ['Driving licence check consent','Optional – signed consent for the Parivahan check'],['Operator competency certificate','Operators where applicable'],['Address proof','As per policy'],
 /* Owner, 30 Dec 2026 ("allow a second bank account in the joining form"): the passbook of the second account, asked only when one is entered. */
 [SECOND_BANK_PROOF,'Only with a second bank account']
];
const documentKeywords:Record<string,string[]>={'Driving licence check consent':['consent'],'VTC certificate':['vtc'],'Medical fitness certificate':['medical','fitness'],'Driving licence':['driving','licence','license','dl'],'Operator competency certificate':['operator','competency'],'Aadhaar (masked display)':['aadhaar','aadhar','adhaar','adhar','uid'],'PAN':['pan'],'UAN / PF details':['uan','pf','epf'],'ESIC details':['esic','esi'],'Bank proof / cancelled cheque':['bank','cheque','check','passbook','statement'],'Previous employment / experience proof':['experience','relieving','employment','payslip','salary'],'Education certificates':['education','degree','diploma','marksheet','ssc','hsc','10th','12th','graduation','iti'],'Address proof':['address','electricity','ration','voter','rent'],'Candidate photo':['photo','photograph','passport','pic','selfie'],'Police verification':['police','pcc','pvc'],'Self declaration form':['declaration','undertaking']};
// File names arrive as "Rahul_PAN.pdf", "AadharCard.jpg", "PANCARD front.pdf" or "aadhar1.jpg": a word
// matches when it is the keyword, the keyword with digits, the keyword with a card/copy/front/back style
// ending, or (for keywords of six letters or more) contains it. Short keywords never match inside other
// words, so "company.pdf" is not PAN.
const keywordEndings=/^(?:card|copy|no|num|number|front|back|side|doc|docs|proof|details?|scan|img|image|pic|page)?$/;
export function matchChecklistDocument(fileName:string,names:string[]){
 const tokens=fileName.replace(/\.[a-z0-9]+$/i,'').replace(/([a-z])([A-Z])/g,'$1 $2').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean),words=` ${tokens.join(' ')} `;
 const hit=(word:string)=>words.includes(` ${word} `)||tokens.some(token=>{const letters=token.replace(/\d+/g,'');return letters===word||word.length>=6&&token.includes(word)||token.startsWith(word)&&keywordEndings.test(letters.slice(word.length));});
 return Object.keys(documentKeywords).find(name=>names.includes(name)&&documentKeywords[name].some(hit));
}
const employeeSheets=makeEmployeeUpdateSections(documents.map(([name])=>name));
const mineComplianceSheet={name:'Mine Compliance (OB / COAL where applicable)',columns:['Employee Code','VT Certificate No.','VTC Centre Name','VTC Valid Upto','WUIN No.','A-Form No.','Medical Examination Date','Medical Fitness Valid Upto','Medical Fitness Status','Safety Induction Date','Driving Licence No.','DL Class','DL Issue Date','DL Valid Upto','Operator Competency Certificate','Other Mine Permit / Training']};
type EmployeeSheet={name:string;columns:readonly string[]};
function employeeSheetsFor(employeeGroup:'Corporate / HO'|'OB / COAL',rows:RecordRow[]=[]):EmployeeSheet[]{
 const sheets:EmployeeSheet[]=employeeGroup==='OB / COAL'?[...employeeSheets.slice(0,3),mineComplianceSheet,...employeeSheets.slice(3)]:employeeSheets;
 const known=new Set(sheets.flatMap(sheet=>sheet.columns));
 const additional=Array.from(new Set(rows.flatMap(row=>Object.keys(row.data.officeData&&typeof row.data.officeData==='object'?row.data.officeData:{}))))
  .filter(header=>header&&!known.has(header)).sort((a,b)=>a.localeCompare(b));
 return additional.length?[...sheets,{name:'Additional Joining Fields',columns:['Employee Code',...additional]}]:sheets;
}
const conditionalDocuments=new Set(['Driving licence','Driving licence check consent','Operator competency certificate']);
function companySiteOptions(company:string,region:string){
 if(companiesWithoutSites.has(company)||company==='Caliber Mining And Logistics Ltd SCR JV'&&region==='NCL')return [];
 const sites=regionSites[region];
 if(region!=='WCL')return sites;
 if(company==='Caliber Mining And Logistics Ltd')return sites.filter(site=>site!=='Sasti OB');
 if(company==='Caliber Mining And Logistics Ltd SCR JV')return sites.filter(site=>site==='Sasti OB');
 return sites;
}
const corporateSubtypes=['Nagpur CO','Chandrapur HO'];
const regionSites:Record<string,string[]>=new Proxy({WCL:['Sasti OB','Dhoptala OB','Majri OB','Gauri Pauni OB','Hindustan Lalpeth OC'],NCL:['Jayant OB East','Dudhichua OB East','Dudhichua OB West']},{get:(target,key:string)=>target[key as keyof typeof target]||[]});
/* The department list depends on the employee group (departmentStructureFor): see where it is read. */
type FormDefaults={company?:string;region?:string;joiningCategory:string;site:string;siteOptions?:string[];permittedSites?:string[]|null;department:string;subdepartment:string;designation:string};


/* The bank of a joined employee (owner, 30 Dec 2026: "add the bank accounts in the joining form"): once an account no. is on
   record the server changes a bank box that holds a value only under Bank accounts (bankLockProblem), so those boxes are read
   only here and Bank accounts opens the employee's accounts. A blank box is still filled here, as before. */
const SECOND_BANK_BOXES:string[]=Object.values(SECOND_BANK);
const BANK_BOXES=['Bank Name','IFSC Code','Branch Name','New Account No'];
const bankOnRecord=(row:RecordRow)=>Boolean(String(corporateOfficeValue(row,'New Account No')).trim()||String(corporateOfficeValue(row,'Bank Account No')).trim());
const bankBoxLocked=(row:RecordRow,header:string)=>BANK_BOXES.includes(header)&&bankOnRecord(row)&&(header==='New Account No'||Boolean(String(corporateOfficeValue(row,header)).trim()));
function EmployeeDetailsEditor({row,sheets,initialSection,save,close,onBank}:{row:RecordRow;sheets:EmployeeSheet[];initialSection:string;save:(row:RecordRow,changes:Record<string,string>)=>Promise<void>;close:()=>void;onBank?:(start?:'add')=>void}){
 const editableSheets=sheets.filter(sheet=>sheet.name!=='Document Checklist');
 const [section,setSection]=useState(initialSection),[changes,setChanges]=useState<Record<string,string>>({}),[saving,setSaving]=useState(false),[error,setError]=useState('');
 const dialog=useRef<HTMLDialogElement>(null);
 const group=editableSheets.find(sheet=>sheet.name===section)||editableSheets[0];
 const patch=Object.fromEntries(Object.entries(changes).filter(([header,value])=>value.trim()!==String(corporateOfficeValue(row,header)).trim()).map(([header,value])=>[header,value.trim()]));
 useEffect(()=>{
  const element=dialog.current!;
  if(typeof element.showModal==='function')element.showModal();
  else element.open=true;
  return ()=>{if(typeof element.close==='function')element.close();};
 },[]);
 function dismiss(){dialog.current?.close?.();close();}
 return <dialog ref={dialog} className="modal employee-edit-dialog" aria-labelledby="employee-edit-title" onCancel={event=>{event.preventDefault();if(!saving)dismiss();}}>
  <div className="modal-heading"><h2 id="employee-edit-title">Edit employee details</h2><button type="button" aria-label="Close employee editor" disabled={saving} onClick={dismiss}><X/></button></div>
  <p>{row.code} · {row.name}</p>
  <div className="module-tabs" aria-label="Edit employee sections">{editableSheets.map(sheet=><button type="button" key={sheet.name} className={group.name===sheet.name?'selected':''} aria-pressed={group.name===sheet.name} disabled={saving} onClick={()=>setSection(sheet.name)}>{sheet.name}</button>)}</div>
  {group.name==='Job & Posting Details'&&<p>Use the master record name or code for department, designation, grade, and shift. Use Employee Transfer to change the site.</p>}
  {group.name==='Bank Details'&&<p role="note" aria-label="Bank accounts">{bankOnRecord(row)?'The bank on record is changed under Bank accounts, with the Site HR\'s and the RHR\'s OTP: more accounts are added there and one is made Active for salary. A blank bank box can still be filled here.'
    :'No bank account is on record yet: fill the bank here. More accounts are kept under Bank accounts.'}
    {onBank&&<> <button type="button" className="employee-import" disabled={saving} onClick={()=>{dismiss();onBank();}}>Bank accounts</button>{/* A second account (30 Dec 2026), once a bank is on record: the same Add, with its passbook and both OTPs. */}
    {bankOnRecord(row)&&<> <button type="button" className="employee-import" disabled={saving} title="Added as Inactive, with its passbook and the Site HR's and the RHR's OTP" onClick={()=>{dismiss();onBank('add');}}>Add second bank account</button></>}</>}</p>}
  <form onSubmit={async event=>{
   event.preventDefault();
   if(saving||!Object.keys(patch).length)return;
   const missing=Object.keys(patch).find(header=>requiredEmployeeDetail(header)&&!patch[header]);
   if(missing){
    setSection(editableSheets.find(sheet=>sheet.columns.includes(missing))?.name??section);
    setError(missing.replace(/\s*\*$/,'')+' is required.');
    return;
   }
   setSaving(true);setError('');
   try{await save(row,patch);dismiss();}catch(error){setError((error as Error).message);setSaving(false);}
  }}>
   <div className="record-form">{group.columns.filter(header=>header!=='Employee Code').map(header=><label key={header}>{header.replace(/\s*\*$/,'')}
    {header===WORKING_HOURS_FIELD?<select value={changes[header]??savedHours(corporateOfficeValue(row,header))} disabled={saving} onChange={event=>setChanges(current=>({...current,[header]:event.target.value}))}><option value="">Select hours</option>{hourChoices(changes[header]??savedHours(corporateOfficeValue(row,header))).map(option=><option key={option} value={option}>{option}</option>)}</select>:<input value={changes[header]??String(corporateOfficeValue(row,header))} readOnly={header.startsWith('Family Aadhaar ')||header==='Site *'||header==='Designation *'||header==='Bank Account No'&&Boolean(String(corporateOfficeValue(row,header)).trim())||bankBoxLocked(row,header)||SECOND_BANK_BOXES.includes(header)} disabled={saving} inputMode={header==='New Account No'?'numeric':undefined} pattern={header==='New Account No'?'[0-9]{1,18}':undefined} maxLength={header==='New Account No'?18:4000} onChange={event=>setChanges(current=>({...current,[header]:event.target.value}))}/>}
    {header==='Designation *'&&<small>Locked. Changed on the employee's form in HR Analytics (Change designation), with the RHR's OTP.</small>}
   </label>)}</div>
   {error&&<p className="error" role="alert">{error}</p>}
   <div className="form-actions"><button type="button" disabled={saving} onClick={dismiss}>Cancel</button><button className="primary" disabled={saving||!Object.keys(patch).length}>{saving?'Saving…':'Save changes'}</button></div>
  </form>
 </dialog>;
}

function ExistingEmployees({grant,rows,loading,error,employeeGroup,type,setType,actions,save,page,pageCount,setPage}:{grant?:string;rows:RecordRow[];loading:boolean;error:string;employeeGroup:'Corporate / HO'|'OB / COAL';type:string;setType:(value:string)=>void;actions:ReactNode;save?: (row:RecordRow,changes:Record<string,string>)=>Promise<void>;page:number;pageCount:number;setPage:(page:number)=>void}){
 const sheets=employeeSheetsFor(employeeGroup,rows),group=sheets.find(item=>item.name===type)||sheets[0];
 const corporate=employeeGroup==='Corporate / HO';
 const [editing,setEditing]=useState<RecordRow|null>(null);
 const [banking,setBanking]=useState<RecordRow|null>(null),[bankStart,setBankStart]=useState<'add'>(),bankGrant=grant||savedSession()?.grant;
 const[preview,setPreview]=useState<{name:string;url:string;pdf:boolean;missing?:boolean;code?:string}|null>(null),documentColumns=new Set([...documents.map(([name])=>name),...Array.from({length:5},(_,i)=>`Family Aadhaar ${i+1}`),...Array.from({length:5},(_,i)=>`Education Certificate ${i+1}`)]),legacyUpload=useRef<HTMLInputElement>(null);
 function closePreview(){if(preview?.url)URL.revokeObjectURL(preview.url);setPreview(null);}
 const[uploading,setUploading]=useState(''),[uploadError,setUploadError]=useState('');
 async function uploadRegionalDocument(row:RecordRow,name:string,event:ChangeEvent<HTMLInputElement>){const file=event.target.files?.[0];event.target.value='';const grant=savedSession()?.grant;if(!file||!save)return;if(!grant){setUploadError('Sign in again before uploading the document');return;}setUploading(`${row.id}|${name}`);setUploadError('');try{const files={[`Upload ${name}`]:[file]};await uploadEmployeeDocuments(grant,row.code,files);await saveEmployeeDocuments(row.code,files);await save(row,{[name]:file.name});}catch(error){setUploadError(`${name} for ${row.code}: ${(error as Error).message}`);}finally{setUploading('');}}
 async function showDocument(row:RecordRow,name:string){closePreview();let file:File|undefined;const grant=savedSession()?.grant;if(grant)try{file=await downloadEmployeeDocument(grant,row.code,name);}catch{/* Try the legacy browser store and migrate it below. */}if(!file){file=await getEmployeeDocument(row.code,name);if(file&&grant)try{await uploadEmployeeDocuments(grant,row.code,{[`Upload ${name}`]:[file]});}catch{/* The local preview remains available if migration is temporarily unavailable. */}}setPreview(file?{name,url:URL.createObjectURL(file),pdf:file.type==='application/pdf'||/\.pdf$/i.test(file.name)}:{name,url:'',pdf:false,missing:true,code:row.code});}
 async function restoreLegacyDocument(event:ChangeEvent<HTMLInputElement>){const file=event.target.files?.[0],current=preview;event.target.value='';if(!file||!current?.missing||!current.code)return;const files={[`Upload ${current.name}`]:[file]},grant=savedSession()?.grant;if(grant)await uploadEmployeeDocuments(grant,current.code,files);await saveEmployeeDocuments(current.code,files);setPreview({name:current.name,url:URL.createObjectURL(file),pdf:file.type==='application/pdf'||/\.pdf$/i.test(file.name)});}
 useEffect(()=>{closePreview();},[type]);
 useEffect(()=>()=>{if(preview)URL.revokeObjectURL(preview.url);},[preview]);
 return <div className="employee-tab-panel">
  <div className="joining-steps" aria-label="Employee detail types" style={{gridTemplateColumns:`repeat(${sheets.length},minmax(0,1fr))`}}>
   {sheets.map((item,index)=><button type="button" key={item.name} className={type===item.name?'active':''} onClick={()=>setType(item.name)}><i>{index+1}</i><span>{item.name}</span></button>)}
  </div>
  <div className="joining-card">
   <div className="joining-heading">
    <div><h2>{type}</h2><p>{corporate?'Corporate / HO':'OB / COAL'} employee details. Each type has a matching Excel format.</p></div>
    <div className="joining-heading-tools">{actions}</div>
   </div>
   {error&&<p className="employee-import-error" role="alert">{error}</p>}
   {uploadError&&<p className="employee-import-error" role="alert">{uploadError}</p>}
   {loading?<p role="status">Loading employees…</p>:<>
    <div className="joining-table-wrap" role="region" aria-label={`${type} table`} tabIndex={0}>
     <table className="joining-table existing-employees">
      <thead><tr>{group.columns.map(header=><th key={header} scope="col">{header}</th>)}{save&&<th scope="col" className="employee-table-actions">Actions</th>}</tr></thead>
      <tbody>{rows.map(row=><tr key={row.id}>
       {group.columns.map(header=>{
        const value=String(corporateOfficeValue(row,header));
        if(regionalDocuments.includes(header)&&!value){const status=regionalDocumentStatus({region:documentRegion(corporateOfficeValue(row,'Joining Category *'),corporateOfficeValue(row,'Site *'),row.data.siteId),joiningDate:corporateOfficeValue(row,'Joining Date *')||row.data.joiningDate,uploaded:value,name:header,resident:corporateOfficeValue(row,'Resident')});return <td key={header}><span className={`regional-document-status ${status.state}`}>{status.label||'—'}</span>{save&&<label className="regional-document-upload">{uploading===`${row.id}|${header}`?'Uploading…':'Upload'}<input type="file" aria-label={`Upload ${header} for ${row.code}`} disabled={Boolean(uploading)} accept=".jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf" onChange={event=>void uploadRegionalDocument(row,header,event)}/></label>}</td>;}
        return <td key={header}>{documentColumns.has(header)&&value?<button type="button" className="existing-document-link" onClick={()=>void showDocument(row,header)}>{value}</button>:value||<span className="employee-table-empty-value">—</span>}</td>;
       })}
       {save&&<td className="employee-table-actions"><button type="button" className="employee-import employee-edit-button" aria-label={`Edit ${row.name} (${row.code})`} onClick={()=>{closePreview();setEditing(row);}}><Pencil/>Edit</button></td>}
      </tr>)}</tbody>
     </table>
     {!rows.length&&<p className="employee-empty">No employee records found.</p>}
    </div>
    {pageCount>1&&<nav className="pagination" aria-label="Employee pages">
     <span>Page {page} of {pageCount}</span>
     <button className="employee-import" type="button" disabled={page<=1} onClick={()=>setPage(page-1)}>Previous</button>
     <button className="employee-import" type="button" disabled={page>=pageCount} onClick={()=>setPage(page+1)}>Next</button>
    </nav>}
    {preview&&<div className="document-preview" role="dialog" aria-label={`Preview ${preview.name}`}>
     <div className="document-preview-heading"><strong>{preview.name}</strong><button type="button" aria-label="Close document preview" onClick={closePreview}><X/></button></div>
     {preview.missing?<div className="document-preview-missing">
      <p>This older employee record saved only the filename. Upload the original document once to restore its preview.</p>
      <button type="button" className="employee-import" onClick={()=>legacyUpload.current?.click()}><Upload/>Upload original document</button>
      <input ref={legacyUpload} className="employee-import-input" aria-label={`Upload original ${preview.name}`} type="file" accept=".jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf" onChange={event=>void restoreLegacyDocument(event)}/>
     </div>:preview.pdf?<object data={preview.url} type="application/pdf" aria-label={`${preview.name} PDF preview`}/>:<img src={preview.url} alt={`${preview.name} preview`}/>}
    </div>}
   </>}
   {editing&&save&&<EmployeeDetailsEditor row={editing} sheets={sheets} initialSection={type} save={save} close={()=>setEditing(null)} onBank={bankGrant?start=>{setBankStart(start);setBanking(editing);}:undefined}/>}
   {banking&&bankGrant&&<BankAccounts key={banking.id+(bankStart||'')} grant={bankGrant} person={banking.id} start={bankStart} onClose={()=>setBanking(null)}/>}
  </div>
 </div>;
}

/* Fields read from the Aadhaar card are locked: they cannot be retyped, only a new scan replaces them.
   The lock is remembered in the hidden "Aadhaar Locked" field so it survives draft reloads. */
export const AADHAAR_LOCK_FIELD='Aadhaar Locked';
export function lockAadhaarField(form:HTMLFormElement,name:string){let control=form.elements.namedItem(name) as HTMLInputElement|HTMLSelectElement|HTMLTextAreaElement|null;if(!control)return;
 if(name==='Full Name'){
  if(!(control instanceof HTMLSelectElement))control.readOnly=false;
  delete control.dataset.aadhaarLocked;control.removeAttribute('aria-readonly');control.removeAttribute('title');control.tabIndex=0;
  const flag=form.elements.namedItem(AADHAAR_LOCK_FIELD) as HTMLInputElement|null;if(flag)flag.value=flag.value.split('|').filter(value=>value&&value!==name).join('|');
  return;
 }
 /* Date of Birth is a visible DD/MM/YYYY box followed by a hidden canonical input carrying the name: lock the visible box. */
 if(control instanceof HTMLInputElement&&control.type==='hidden'){
  const visible=control.previousElementSibling;
  if(!(visible instanceof HTMLInputElement))return;
  control.dataset.aadhaarLocked='1';
  control=visible;
 }
 if(control instanceof HTMLSelectElement){control.dataset.aadhaarLocked='1';control.setAttribute('aria-readonly','true');control.tabIndex=-1;}else{control.readOnly=true;control.dataset.aadhaarLocked='1';}
 control.title='Filled from the Aadhaar card – cannot be edited';
 const flag=form.elements.namedItem(AADHAAR_LOCK_FIELD) as HTMLInputElement|null;if(flag){const set=new Set(flag.value.split('|').filter(Boolean));set.add(name);flag.value=[...set].join('|');}}
export function applyAadhaarLocks(form:HTMLFormElement){const flag=form.elements.namedItem(AADHAAR_LOCK_FIELD) as HTMLInputElement|null;for(const name of (flag?.value||'').split('|').filter(Boolean))lockAadhaarField(form,name);}
export function lockTrialHandoffField(form:HTMLFormElement,name:string){if(name==='Full Name'||name==='DL Valid Upto')return;let control=form.elements.namedItem(name) as HTMLInputElement|HTMLSelectElement|HTMLTextAreaElement|null;if(!control)return;
 if(control instanceof HTMLInputElement&&control.type==='hidden'){
  const visible=control.previousElementSibling;
  if(!(visible instanceof HTMLInputElement))return;
  control=visible;
 }
 if(control instanceof HTMLSelectElement)control.disabled=true;
 else control.readOnly=true;
 control.dataset.trialHandoffLocked='1';control.classList.add('trial-handoff-locked');control.setAttribute('aria-readonly','true');control.tabIndex=-1;control.title='Filled from the passed Trial Form – cannot be edited';
}
export function AadhaarUpload({form,photo,photo2,onPhoto,onPhoto2}:{form:RefObject<HTMLFormElement|null>;photo?:File;photo2?:File;onPhoto?:(file?:File)=>void;onPhoto2?:(file?:File)=>void}){
 function fillDetails(details:AadhaarDetails,slot:1|2){
  const fields={'Full Name':details.name,'Full Name as per Aadhaar':details.name,'Father / Spouse Name':details.relationName,'Date of Birth':details.dob,'Gender':details.gender,'Aadhaar No.':details.uid,'Permanent Address':details.address};
  const missing:string[]=[];
  for(const [name,value] of Object.entries(fields)){
   if(!value){if(name!=='Full Name as per Aadhaar')missing.push(name);continue;}
   const control=form.current?.elements.namedItem(name) as HTMLInputElement|HTMLSelectElement|HTMLTextAreaElement|null;
   if(control&&(!control.value||control.dataset.aadhaarLocked)){control.value=value;control.dispatchEvent(new Event('change',{bubbles:true}));if(form.current&&control.value)lockAadhaarField(form.current,name);}
  }
  if(!Object.values(details).some(Boolean))return 'Automatic reading was unavailable; please enter the details manually.';
  return missing.length
   ? `Image ${slot} details were filled. Please verify them; not confidently read: ${missing.join(', ')}.`
   : `All detected details from image ${slot} were filled and locked (they come from the card and cannot be edited).`;
 }
 return <AadhaarUploader allowCompleteCard combineSides primaryButtonLabel="Upload Aadhaar Card" photo={photo} photo2={photo2} onPhoto={onPhoto} onPhoto2={onPhoto2} fillDetails={fillDetails}/>;
}

function JobPostingSections({employeeGroup,employeeCategory,setEmployeeCategory,defaults,subdepartments,designations}:{employeeGroup:'Corporate / HO'|'OB / COAL';employeeCategory:string;setEmployeeCategory:(value:string)=>void;defaults:FormDefaults;subdepartments:string[];designations:string[]}){const mineCompliance=employeeGroup==='OB / COAL'&&['Driver','Staff','Operator'].includes(employeeCategory),staffOnly=employeeCategory==='Staff';
 /* Left empty in the top bar: chosen here instead, and Sub-department / Designation follow the Department picked in the form. */
 const[formSite,setFormSite]=useState(''),[formDepartment,setFormDepartment]=useState(''),[formSubdepartment,setFormSubdepartment]=useState(''),[formDesignation,setFormDesignation]=useState('');
 const department=defaults.department||formDepartment,subdepartment=defaults.subdepartment||formSubdepartment,structure=departmentStructureFor(employeeGroup)[department];
 const subdepartmentChoices=defaults.department?subdepartments:structure?.subdepartments||[],designationChoices=defaults.subdepartment?designations:subdepartment?structure?.designations||[]:[];
 return <><Section title="Job & Posting Details"><div className="joining-grid"><Field label="Site" locked={Boolean(defaults.site)} required={Boolean(defaults.siteOptions?.length)} options={defaults.siteOptions||[]} value={defaults.site||formSite} onChange={setFormSite}/><Field label="Department" locked={Boolean(defaults.department)} required options={Object.keys(departmentStructureFor(employeeGroup))} value={department} onChange={value=>{setFormDepartment(value);setFormSubdepartment('');setFormDesignation('');}}/><Field label="Sub-department" locked={Boolean(defaults.subdepartment)} required options={subdepartmentChoices} value={subdepartment} disabled={!department} onChange={value=>{setFormSubdepartment(value);setFormDesignation('');}}/><Field label="Designation" locked={Boolean(defaults.designation)} required options={designationChoices} value={defaults.designation||formDesignation} disabled={!subdepartment} onChange={setFormDesignation}/><Field label="Grade" placeholder="Auto from designation master"/><EmployeeCategoryField value={employeeCategory} onChange={setEmployeeCategory}/><ReportingToField department={department} site={defaults.site||formSite}/><Field label="Joining Date" required type="date"/><Field label="Shift" required options={['General','Rotational']}/><Field label="Working Hours" required options={workingHoursOptions()}/><Field label="Resident" options={['CAMP','LOCAL','Non-local']}/><Field label="Accommodation Type" listed options={['Self','Camp']}/><Field label="Local / Non-local" listed options={['Local','Non-local']}/><Field label="Employment Type" required options={['Permanent','Fixed-term','Contract','Trainee','Temporary','Probation']}/><Field label="Probation Period" placeholder="As per company policy"/><Field label="Confirmation Status" options={['Probation','Pending','Confirmed','Extended','Not Confirmed']}/><Field label="Trial Form No." placeholder="From trial form (drivers / operators)"/><Field label="Trial Result" placeholder="From trial form"/></div></Section>
 <Section title="Salary Details">
  <div className="joining-grid">
   <SalaryFields enforce={enforceJoiningMandatoryFields} defaults={{employeeGroup,company:defaults.company,region:defaults.region,site:defaults.site,permittedSites:defaults.permittedSites}}/>
  </div>
 </Section>
 <Section title="Bank Details"><div className="joining-grid"><Field label="Bank Name" required suggestions={INDIAN_BANKS} placeholder="Start typing, e.g. S for SBI"/><Field label="Account No" required/><Field label="New Account No" inputMode="numeric" pattern="[0-9]{1,18}" maxLength={18} placeholder="Enter a new account number if needed"/><Field label="IFSC Code" required placeholder="11-character IFSC, e.g. SBIN0001234" maxLength={11}/><Field label="Branch Name" required placeholder="Auto from IFSC"/><Field label="Payment Mode" required options={['BANK']}/></div><p className="joining-bank-note" role="note" aria-label="Bank accounts">This bank is the employee's first bank account, Active for salary once the joining is approved. More accounts are added later, and the salary bank changed, under Bank accounts (Employee Master › Bank Details) with the Site HR's and the RHR's OTP.</p><div role="group" aria-label="Second bank account" className="joining-second-bank"><h4>Second bank account <small>(optional)</small></h4><div className="joining-grid"><Field label={SECOND_BANK.bankName} suggestions={INDIAN_BANKS} placeholder="Leave blank if there is none"/><Field label={SECOND_BANK.accountNo} inputMode="numeric" pattern="[0-9]{9,18}" maxLength={18} placeholder="9 to 18 digits"/><Field label={SECOND_BANK.ifsc} placeholder="11-character IFSC" maxLength={11}/><Field label={SECOND_BANK.branch} placeholder="Auto from IFSC"/></div><p className="joining-bank-note" role="note" aria-label="Second bank account rule">Kept as Inactive: no salary goes to it. It is added to the employee's Bank accounts once the joining is approved, and is made Active there only with the Site HR's and the RHR's OTP. Upload its passbook or a cancelled cheque in the Document Checklist.</p></div></Section>{mineCompliance&&<Section title="Mine Compliance (OB / COAL where applicable)"><div className="joining-grid"><Field label="VT Certificate No." placeholder="Required as applicable"/><Field label="VTC Centre Name" placeholder="Training centre"/><Field label="VTC Valid Upto" type="date"/><Field label="WUIN No." placeholder="If applicable"/><Field label="Medical Examination Date" type="date"/><Field label="Medical Fitness Valid Upto" type="date"/><Field label="Medical Fitness Status" options={['Fit','Pending','Unfit']}/><Field label="Safety Induction Date" type="date"/>{!staffOnly&&<><Field label="Driving Licence No." required placeholder="For drivers/operators where applicable"/><Field label="DL Class" options={['LMV','HMV','Transport','Other']}/><Field label="DL Issue Date" required type="date"/><Field label="DL Valid Upto" required type="date"/><Field label="Operator Competency Certificate" placeholder="No. / type / validity"/><Field label="Other Mine Permit / Training" type="textarea" wide placeholder="Details"/></>}</div></Section>}</>}

type ChecklistSourceFiles={candidatePhoto?:File;aadhaar?:File;drivingLicence?:File};
function setChecklistInputFile(input:HTMLInputElement,file?:File){if(!file){input.value='';return;}if(typeof DataTransfer!=='undefined'){const data=new DataTransfer();data.items.add(file);input.files=data.files;}else Object.defineProperty(input,'files',{configurable:true,value:[file]});}
function DocumentChecklist({visibleDocuments,sourceFiles,onCandidatePhotoChange,onPhotoRemoveReady}:{visibleDocuments:string[][];sourceFiles:ChecklistSourceFiles;onCandidatePhotoChange?:(file?:File)=>void;onPhotoRemoveReady?:(remove:()=>void)=>void}){
 const inputs=useRef<Record<string,HTMLInputElement|null>>({}),[files,setFiles]=useState<Record<string,File>>({}),[preview,setPreview]=useState<{name:string;url:string;pdf:boolean}|null>(null);
 const previousSources=useRef<Record<string,File|undefined>>({});
 useEffect(()=>{const sources:Record<string,File|undefined>={'Candidate photo':sourceFiles.candidatePhoto,'Aadhaar (masked display)':sourceFiles.aadhaar,'Driving licence':sourceFiles.drivingLicence};setFiles(current=>{const next={...current};for(const [name,file] of Object.entries(sources)){const previous=previousSources.current[name],input=inputs.current[name];if(file&&(!current[name]||current[name]===previous)){next[name]=file;if(input)setChecklistInputFile(input,file);}else if(!file&&previous&&current[name]===previous){delete next[name];if(input)setChecklistInputFile(input);}previousSources.current[name]=file;}return next;});},[sourceFiles.candidatePhoto,sourceFiles.aadhaar,sourceFiles.drivingLicence]);
 function selected(name:string,file?:File){if(name==='Candidate photo')onCandidatePhotoChange?.(file);setFiles(current=>{const next={...current};if(file)next[name]=file;else delete next[name];return next;});}
 function remove(name:string){const input=inputs.current[name];if(input)input.value='';selected(name);if(preview?.name===name){URL.revokeObjectURL(preview.url);setPreview(null);}}
 useEffect(()=>{onPhotoRemoveReady?.(()=>remove('Candidate photo'));},[onPhotoRemoveReady,files,preview]);
 function show(name:string){const file=files[name];if(!file)return;if(preview)URL.revokeObjectURL(preview.url);setPreview({name,url:URL.createObjectURL(file),pdf:file.type==='application/pdf'||/\.pdf$/i.test(file.name)});}
 function closePreview(){if(preview)URL.revokeObjectURL(preview.url);setPreview(null);}
 useEffect(()=>()=>{if(preview)URL.revokeObjectURL(preview.url);},[preview]);
 const bulkInput=useRef<HTMLInputElement>(null),bulkFiles=useRef<File[]>([]),[bulk,setBulk]=useState<File[]>([]),[bulkNote,setBulkNote]=useState('');
 /* Import with filter (owner, 1 Dec 2026: "add import with filter to document uploads too"): two or more files chosen in Bulk Upload open
    ImportPreview first (file name, type, size, the checklist document its name matches); only the files shown and ticked are added. */
 const [bulkChoice,setBulkChoice]=useState<File[]>();
 function place(name:string,file:File){const input=inputs.current[name];if(!input||input.files?.length||typeof DataTransfer==='undefined')return false;const data=new DataTransfer();data.items.add(file);input.files=data.files;selected(name,file);return true;}
 async function addBulk(added:File[]){const names=visibleDocuments.map(([name])=>name),placed:string[]=[],left:File[]=[];for(const file of added){const name=matchChecklistDocument(file.name,names);if(name&&place(name,file))placed.push(name);else left.push(file);}setBulkFiles([...bulkFiles.current,...left]);const summary=placed.length?`Added to checklist: ${placed.join(', ')}.`:'';if(!left.length){setBulkNote(summary);return;}setBulkNote(`${summary} Reading ${left.length} file(s) to find the documents inside…`.trim());let failed=0;for(const file of left){try{const sorted=await sortBulkDocument(file,names);if(!sorted.found.length)continue;const rest=[...sorted.rest];let wholeFiled=false;for(const [name,document] of sorted.found){if(place(name,document)){placed.push(name);if(document===file)wholeFiled=true;}else if(document!==file)rest.push(document);}setBulkFiles(bulkFiles.current.flatMap(item=>item===file?[...(wholeFiled?[]:[item]),...rest]:[item]));}catch{failed++;}}const kept=bulkFiles.current.length;setBulkNote([placed.length?`Added to checklist: ${placed.join(', ')}.`:'No matching checklist documents were found.',kept?`${kept} file(s) kept in bulk documents. Use "Move to checklist" to place them.`:'',failed?`${failed} file(s) could not be read.`:''].filter(Boolean).join(' '));}
 function moveBulk(index:number,name:string){const file=bulkFiles.current[index];if(!file||!name||!place(name,file))return;if(preview?.name===file.name)closePreview();setBulkFiles(bulkFiles.current.filter((_,i)=>i!==index));setBulkNote(`Added to checklist: ${name}.`);}
 function setBulkFiles(next:File[]){bulkFiles.current=next;const input=bulkInput.current;if(input&&typeof DataTransfer!=='undefined'){const data=new DataTransfer();for(const file of next)data.items.add(file);input.files=data.files;}setBulk(next);}
 function removeBulk(index:number){if(preview?.name===bulk[index]?.name)closePreview();setBulkFiles(bulkFiles.current.filter((_,i)=>i!==index));}
 function showBulk(file:File){if(preview)URL.revokeObjectURL(preview.url);setPreview({name:file.name,url:URL.createObjectURL(file),pdf:file.type==='application/pdf'||/.pdf$/i.test(file.name)});}
 return <Section title="Document Checklist"><div className="joining-table-wrap"><table className="joining-table documents-table"><thead><tr><th>S.No.</th><th>Document Name</th><th>Upload</th><th>Preview</th><th>Remove</th><th>Verified By</th><th>Remarks</th></tr></thead><tbody>{visibleDocuments.map(([name,rule],index)=>{const required=enforceJoiningMandatoryFields&&rule.startsWith('Mandatory');return <tr key={name}><td>{index+1}</td><td>{name===BANK_PROOF?BANK_PROOF_LABEL:name}{required&&<b className="document-required"> *</b>}{regionalDocuments.includes(name)&&rule!=='As per policy'&&<small className="document-rule">{rule}</small>}</td><td><input ref={element=>{inputs.current[name]=element;}} name={`Upload ${name}`} aria-label={`Upload ${name}`} required={required} type="file" accept={name==='Candidate photo'?'.jpg,.jpeg,.png,image/jpeg,image/png':'.jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf'} onChange={event=>selected(name,event.target.files?.[0])}/></td><td><button type="button" className="document-action preview" disabled={!files[name]} onClick={()=>show(name)}><Eye/>Preview</button></td><td><button type="button" className="document-action remove" disabled={!files[name]} onClick={()=>remove(name)}><Trash2/>Remove</button></td><td><input name={`Verified by ${name}`} aria-label={`Verified by ${name}`}/></td><td><input name={`Remarks for ${name}`} aria-label={`Remarks for ${name}`}/></td></tr>})}</tbody></table></div><input ref={bulkInput} id="bulk-documents" name={bulkDocumentsInput} aria-label="Bulk upload documents" type="file" multiple hidden accept=".jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf" onChange={event=>{const chosen=Array.from(event.target.files||[]);setBulkFiles(bulkFiles.current);if(chosen.length>1)setBulkChoice(chosen);else void addBulk(chosen);}}/>{bulkChoice&&<ImportPreview title="Bulk upload documents" fileName={`${bulkChoice.length} files`} unit={['file','files']} columns={BULK_COLUMNS}
  rows={bulkChoice.map(file=>({name:file.name,type:/.pdf$/i.test(file.name)||file.type==='application/pdf'?'PDF':'Image',size:`${Math.max(1,Math.round(file.size/1024)).toLocaleString('en-IN')} KB`,document:matchChecklistDocument(file.name,visibleDocuments.map(([name])=>name))||'Read to find the documents inside'}))}
  notes={['Files whose name matches a checklist document go to that line; the others are read to find the documents inside, or kept under Bulk uploaded documents.']}
  onImport={async indexes=>{const chosen=indexes.map(i=>bulkChoice[i]);setBulkChoice(undefined);await addBulk(chosen);}} onClose={()=>setBulkChoice(undefined)}/>}{bulkNote&&<p className="help-text" role="status">{bulkNote}</p>}{bulk.length>0&&<div className="bulk-documents"><h4>Bulk uploaded documents ({bulk.length})</h4><div className="joining-table-wrap"><table className="joining-table documents-table"><thead><tr><th>S.No.</th><th>File Name</th><th>Move to checklist</th><th>Preview</th><th>Remove</th></tr></thead><tbody>{bulk.map((file,index)=><tr key={index+file.name}><td>{index+1}</td><td>{file.name}</td><td><select aria-label={`Move ${file.name} to checklist`} value="" onChange={event=>moveBulk(index,event.target.value)}><option value="">Choose document…</option>{visibleDocuments.filter(([name])=>!files[name]).map(([name])=><option key={name} value={name}>{name}</option>)}</select></td><td><button type="button" className="document-action preview" onClick={()=>showBulk(file)}><Eye/>Preview</button></td><td><button type="button" className="document-action remove" onClick={()=>removeBulk(index)}><Trash2/>Remove</button></td></tr>)}</tbody></table></div></div>}{preview&&<div className="document-preview" role="dialog" aria-label={`Preview ${preview.name}`}><div className="document-preview-heading"><strong>{preview.name}</strong><button type="button" aria-label="Close document preview" onClick={closePreview}><X/></button></div>{preview.pdf?<object data={preview.url} type="application/pdf" aria-label={`${preview.name} PDF preview`}/>:<img src={preview.url} alt={`${preview.name} preview`}/>}</div>}</Section>;
}

const BULK_COLUMNS=[['name','File name'],['type','Type'],['size','Size'],['document','Checklist document']].map(([key,label])=>({key,label}));

function AddressFields(){
 const container=useRef<HTMLDivElement>(null);
 const [sameAddress,setSameAddress]=useState(false);
 useEffect(()=>{
  const permanent=container.current?.querySelector<HTMLTextAreaElement>('textarea[name="Permanent Address"]');
  const present=container.current?.querySelector<HTMLTextAreaElement>('textarea[name="Present Address"]');
  if(!permanent||!present)return;
  present.readOnly=sameAddress;
  if(!sameAddress)return;
  const sync=()=>{present.value=permanent.value;present.dispatchEvent(new Event('input',{bubbles:true}));};
  sync();
  permanent.addEventListener('input',sync);
  permanent.addEventListener('change',sync);
  return()=>{permanent.removeEventListener('input',sync);permanent.removeEventListener('change',sync);};
 },[sameAddress]);
 return <div ref={container} className="address-fields"><Field label="Permanent Address" type="textarea" wide placeholder="House, street, village / city"/><Field label="District" listed placeholder="District"/><Field label="State" listed suggestions={INDIAN_STATES} placeholder="State"/><Field label="Pincode" listed inputMode="numeric" pattern="[0-9]{6}" maxLength={6} placeholder="6-digit PIN code"/><label className="same-address-option"><input type="checkbox" checked={sameAddress} onChange={event=>setSameAddress(event.target.checked)}/>Use permanent address as present address</label><Field label="Present Address" type="textarea" wide required placeholder="House, street, city, state, PIN"/></div>;
}

function JoiningStep({activeStep,employeeGroup,employeeCategory,setEmployeeCategory,visibleDocuments,defaults,subdepartments,designations,sourceFiles,onCandidatePhotoChange,onPhotoRemoveReady}:{sourceFiles:ChecklistSourceFiles;onPhotoRemoveReady?:(remove:()=>void)=>void;onCandidatePhotoChange?:(file?:File)=>void;activeStep:string;employeeGroup:'Corporate / HO'|'OB / COAL';employeeCategory:string;setEmployeeCategory:(value:string)=>void;visibleDocuments:string[][];defaults:FormDefaults;subdepartments:string[];designations:string[]}){
 if(activeStep==='Joining & Personal Details')return <><Section title="Joining & Personal Details"><div className="joining-grid"><Field label="Joining Category" locked required options={employeeGroup==='Corporate / HO'?[...companyOptions.filter(option=>option!=='CHADDA TRADING COMPANY'),'CORPORATE','HO','CHADDA TRADING CO.']:companyRegions(defaults.company||'',['WCL','NCL'])} value={defaults.joiningCategory}/><Field label="A-Form No." placeholder="Optional – if applicable"/><label className="joining-field leave-available-option" htmlFor="leave-available"><span>Leave Available</span><span className="leave-available-box"><input id="leave-available" type="checkbox" name="Leave Available" value="Yes"/>Tick if leave is available to this employee</span></label><Field label="Full Name as per Aadhaar" required pattern="[^0-9]+" placeholder="Exactly as printed on Aadhaar"/><Field label="Full Name" required pattern="[^0-9]+" placeholder="Enter full name"/><Field label="Employee Code" required placeholder="Auto (e.g. CMLL001)"/><Field label="Father / Spouse Name" required placeholder="Enter full name"/><Field label="Date of Birth" type="date" listed/><Field label="Gender" options={['Male','Female','Other']}/><Field label="Caste / Category" listed options={['SC','ST','OBC','General']}/><Field label="Identification Mark" required={employeeGroup==='OB / COAL'}/><Field label="Blood Group" options={['A+','A-','B+','B-','AB+','AB-','O+','O-']}/><Field label="Mobile" required type="tel" inputMode="numeric" pattern="[0-9]{10}" minLength={10} maxLength={10} placeholder="10-digit mobile number"/><Field label="Alternate Mobile" type="tel" inputMode="numeric" pattern="[0-9]{10}" maxLength={10} placeholder="Optional – 10 digits"/><Field label="Candidate E-mail" type="email" placeholder="Optional – name@example.com"/><Field label="Aadhaar No." required inputMode="numeric" pattern="[0-9]{12}" minLength={12} maxLength={12} placeholder="12-digit Aadhaar number"/><Field label="PAN No." pattern="[A-Z]{5}[0-9]{4}[A-Z]" minLength={10} maxLength={10} placeholder="Optional – 10-character PAN in CAPITALS (e.g. ABCDE1234F)"/><Field label="UAN No." listed inputMode="numeric" maxLength={12} placeholder="12-digit UAN"/><Field label="ESIC" inputMode="numeric" maxLength={10} placeholder="10-digit ESIC number"/><AddressFields/><ReferenceFields/><Field label="Emergency Contact Name" required placeholder="Name"/><Field label="Emergency Contact Number" required type="tel" inputMode="numeric" pattern="[0-9]{10}" minLength={10} maxLength={10} placeholder="10-digit number"/></div></Section><JobPostingSections employeeGroup={employeeGroup} employeeCategory={employeeCategory} setEmployeeCategory={setEmployeeCategory} defaults={defaults} subdepartments={subdepartments} designations={designations}/></>;
 if(activeStep==='Mine Compliance (OB / COAL where applicable)')return <Section title="Mine Compliance (OB / COAL where applicable)"><div className="joining-grid"><Field label="VT Certificate No." placeholder="Required as applicable"/><Field label="VTC Centre Name" placeholder="Training centre"/><Field label="VTC Valid Upto" type="date"/><Field label="WUIN No." placeholder="If applicable"/><Field label="Medical Examination Date" type="date"/><Field label="Medical Fitness Valid Upto" type="date"/><Field label="Medical Fitness Status" options={['Fit','Pending','Unfit']}/><Field label="Safety Induction Date" type="date"/><Field label="Driving Licence No." required placeholder="For drivers/operators where applicable"/><Field label="DL Class" options={['LMV','HMV','Transport','Other']}/><Field label="DL Issue Date" required type="date"/><Field label="DL Valid Upto" required type="date"/><Field label="Operator Competency Certificate" placeholder="No. / type / validity"/><Field label="Other Mine Permit / Training" type="textarea" wide placeholder="Details"/></div></Section>;
 if(activeStep==='Educational Details')return <Section title="Educational Details"><EntryTable columns={['Qualification','Board / University','Institute / College','Year of Passing','Percentage / CGPA']}/></Section>;
 if(activeStep==='Family Details')return <Section title="Family Details"><p className="nominee-note">Row 1 is the nominee and is mandatory: Father / Mother, or Husband / Wife when Marital Status is Married.</p><div onChange={event=>syncFamilyAadhaarRequirements(event.currentTarget)}><EntryTable columns={['Family Member Name','Relationship','Date of Birth','Contact No.','Occupation']}/></div></Section>;
 if(activeStep==='Previous Work Experience')return <Section title="Previous Work Experience"><EntryTable columns={['Employer Name','Designation','From Date','To Date','Last Drawn Salary','Reason for Leaving']}/></Section>;
 return <DocumentChecklist visibleDocuments={visibleDocuments} sourceFiles={sourceFiles} onCandidatePhotoChange={onCandidatePhotoChange} onPhotoRemoveReady={onPhotoRemoveReady}/>;
}

function CandidatePhotoHeader({photo,upload,remove}:{photo?:File;upload:()=>void;remove:()=>void}){
 const[url,setUrl]=useState('');
 useEffect(()=>{if(!photo){setUrl('');return;}const url=URL.createObjectURL(photo);setUrl(url);return()=>URL.revokeObjectURL(url);},[photo]);
 return <div className="candidate-photo-header">{url&&<div className="candidate-photo-preview"><img src={url} alt="Candidate photo preview"/><button type="button" className="candidate-photo-remove" aria-label="Remove candidate photo" title="Remove photo" onClick={remove}><X/></button></div>}<div><button type="button" className="bulk-upload-button" onClick={upload}><Camera/>{photo?'Change Photo':'Upload Photo'}</button>{photo&&<small>{photo.name}</small>}</div></div>;
}
function JoiningForm({rejoin=false,employeeGroup,onSave,onTrialSaved,defaults,subdepartments,designations,draft,owner,onDraftSaved,handoff}:{rejoin?:boolean;draft?:JoiningDraft;owner:string;onDraftSaved?:()=>void;onTrialSaved?:()=>void;handoff?:TrialHandoff|null;employeeGroup:'Corporate / HO'|'OB / COAL';onSave?:(values:Record<string,string>,trial?:TrialClearance)=>Promise<void|(()=>void)>;defaults:FormDefaults;subdepartments:string[];designations:string[]}){
 const formDefaults={...defaults,siteOptions:companiesWithoutSites.has(defaults.company||'')?[]:['NCL','WCL'].includes(defaults.region||defaults.joiningCategory)?companySiteOptions(defaults.company||'',defaults.region||defaults.joiningCategory):corporateSubtypes};
 const trial=draft?.trialHandoff?.clearance;
 const firstStep=handoff?1:0;
 const savedStep=draft?.step??firstStep;
 const[step,setStep]=useState(trial?Math.max(1,savedStep):savedStep);
 const[employeeCategory,setEmployeeCategory]=useState(draft?.category||(handoff&&['Driver','Operator'].includes(handoff.post)?handoff.post:''));
 const directTrial=trial&&employeeCategory===trial.post&&defaults.department===trial.post?trial:undefined;
 const[draftStatus,setDraftStatus]=useState('Progress is saved as a draft on this browser until you submit.'),[photo,setPhoto]=useState<File|undefined>(draft?.photo||(handoff?trialHandoffPhotos().photo:undefined)),[photo2,setPhoto2]=useState<File|undefined>(draft?.photo2||(handoff?trialHandoffPhotos().photo2:undefined));
 const candidatePhotoRemover=useRef<()=>void>(()=>{});
 const[candidatePhoto,setCandidatePhoto]=useState<File|undefined>(draft?.files?.['Upload Candidate photo']?.[0]);
 const draftId=useRef(draft?.id||crypto.randomUUID()),dirty=useRef(!!draft),finished=useRef(false),queue=useRef<Promise<unknown>>(Promise.resolve()),saveVersion=useRef(0);
 function persist(){if(!formRef.current||!dirty.current||finished.current)return;if(!owner){setDraftStatus('Sign in to enable automatic draft saving.');return;}const record:JoiningDraft={id:draftId.current,owner,group:employeeGroup,updatedAt:new Date().toISOString(),step,category:employeeCategory,defaults:formDefaults,fields:captureJoiningFields(formRef.current),files:captureJoiningFiles(formRef.current),photo,photo2,trialHandoff:draft?.trialHandoff,...(rejoin?{rejoin:true}:{})};const version=++saveVersion.current;setDraftStatus('Saving draft…');queue.current=queue.current.catch(()=>{}).then(()=>saveJoiningDraft(record)).then(()=>{if(version===saveVersion.current)setDraftStatus('Draft saved on this browser · '+new Date().toLocaleTimeString());onDraftSaved?.();}).catch((e:Error)=>setDraftStatus(e.message));}
 const latestPersist=useRef(persist);latestPersist.current=persist;
 const[saving,setSaving]=useState(false),[saveError,setSaveError]=useState(''),[recordSaved,setRecordSaved]=useState(false);
 const pendingSubmission=useRef<{values:Record<string,string>;files:Record<string,File[]>;complete?:()=>void}|null>(null);
 const formRef=useRef<HTMLFormElement>(null);
 const joiningSteps=['Upload Aadhaar Card',...(rejoin?['Previous Service']:[]),'Joining & Personal Details','Educational Details','Family Details','Previous Work Experience',
  // Assets (owner, 15 Dec 2026): what the employee gets from stock, given when the Directors approve (JoiningAssets.tsx).
  'Assets','Document Checklist'];
 useEffect(()=>{if(draft&&formRef.current){restoreJoiningFields(formRef.current,draft.fields);restoreJoiningFiles(formRef.current,draft.files||{});applyAadhaarLocks(formRef.current);}if(handoff&&!draft&&formRef.current){for(const [name,value] of Object.entries(handoff.fields)){if(!value)continue;const control=formRef.current.elements.namedItem(name) as HTMLInputElement|HTMLSelectElement|HTMLTextAreaElement|null;if(control&&!control.value){control.value=value;control.dispatchEvent(new Event('change',{bubbles:true}));if(['Full Name','Full Name as per Aadhaar','Father / Spouse Name','Date of Birth','Gender','Aadhaar No.','Permanent Address'].includes(name))lockAadhaarField(formRef.current,name);}}dirty.current=true;}const form=formRef.current,trialFields=draft?.trialHandoff?.fields||handoff?.fields;if(form&&trialFields)for(const [name,value] of Object.entries(trialFields))if(value)lockTrialHandoffField(form,name);/* Owner, 22 Nov 2026: save after React has read the new value, while still beating navigation that can unmount this form. */const changed=()=>{dirty.current=true;queueMicrotask(()=>latestPersist.current());};form?.addEventListener('input',changed);form?.addEventListener('change',changed);const flush=()=>latestPersist.current();const flushWhenHidden=()=>{if(document.visibilityState==='hidden')flush();};window.addEventListener('pagehide',flush);window.addEventListener('beforeunload',flush);document.addEventListener('visibilitychange',flushWhenHidden);return()=>{form?.removeEventListener('input',changed);form?.removeEventListener('change',changed);window.removeEventListener('pagehide',flush);window.removeEventListener('beforeunload',flush);document.removeEventListener('visibilitychange',flushWhenHidden);};},[]);
 useLayoutEffect(()=>()=>latestPersist.current(),[]);
 useEffect(()=>{const form=formRef.current;if(!form)return;const nextDay=(value:string)=>{if(!/^\d{4}-\d{2}-\d{2}$/.test(value))return '1000-01-01';const date=new Date(`${value}T00:00:00Z`);date.setUTCDate(date.getUTCDate()+1);return date.toISOString().slice(0,10);};const sync=()=>{for(let row=1;row<=5;row++){const from=form.elements.namedItem(`From Date ${row}`) as HTMLInputElement|null,to=form.elements.namedItem(`To Date ${row}`) as HTMLInputElement|null,nextFrom=form.elements.namedItem(`From Date ${row+1}`) as HTMLInputElement|null;if(!from||!to)continue;to.min=from.value||'1000-01-01';to.setCustomValidity(from.value&&to.value&&to.value<from.value?'To Date must be on or after From Date.':'');if(nextFrom){nextFrom.min=to.value?nextDay(to.value):'1000-01-01';nextFrom.setCustomValidity(to.value&&nextFrom.value&&nextFrom.value<=to.value?'The next From Date must be after the previous To Date.':'');}}};sync();form.addEventListener('input',sync);form.addEventListener('change',sync);return()=>{form.removeEventListener('input',sync);form.removeEventListener('change',sync);};},[]);
 useEffect(()=>{if(defaults.site||defaults.department||defaults.joiningCategory)dirty.current=true;latestPersist.current();},[step,employeeCategory,defaults.joiningCategory,defaults.company,defaults.region,defaults.site,defaults.department,defaults.subdepartment,defaults.designation,photo,photo2]);
 useEffect(()=>{const source=`${defaults.department} ${defaults.designation}`.toLowerCase();const automatic=source.includes('driver')?'Driver':source.includes('operator')?'Operator':'';if(automatic&&automatic!==employeeCategory)setEmployeeCategory(automatic);},[defaults.department,defaults.designation]);
 const showMineCompliance=employeeGroup==='OB / COAL'&&['Driver','Staff','Operator'].includes(employeeCategory);
 const activeSteps=joiningSteps,activeStep=activeSteps[step];
 const requiresDrivingLicence=employeeCategory==='Driver'||employeeCategory==='Operator';
 const region=documentRegion(defaults.region,defaults.joiningCategory,defaults.site);
 /* Self declaration form follows the Resident chosen in Joining & Personal Details (owner, 21 Nov 2026). */
 const[resident,setResident]=useState('');
 useEffect(()=>{const form=formRef.current;if(!form)return;const sync=()=>{const control=form.elements.namedItem('Resident') as HTMLSelectElement|null;setResident(control?.value||'');};sync();form.addEventListener('input',sync);form.addEventListener('change',sync);return()=>{form.removeEventListener('input',sync);form.removeEventListener('change',sync);};},[]);
 const visibleDocuments=documents
  .filter(([name])=>name==='Driving licence check consent'?requiresDrivingLicence:!conditionalDocuments.has(name)||showMineCompliance||(name==='Driving licence'&&requiresDrivingLicence))
  .map(([name,rule])=>[name,name==='Driving licence'&&requiresDrivingLicence?'Mandatory':regionalDocuments.includes(name)?regionalDocumentRule(region,name,resident):rule]);
 function stepIssue(index:number):{message:string;control?:HTMLElement}|undefined{
  if(index===0&&!photo?.size&&!photo2?.size&&!handoff&&!directTrial){
   return {message:'Please upload the Aadhaar document before continuing.',control:formRef.current?.querySelector<HTMLButtonElement>('.aadhaar-upload-actions button')??undefined};
  }
  const panel=formRef.current?.querySelector<HTMLElement>(`[data-joining-step="${index}"]`);
  if(!panel)return;
  const secondBox=panel.querySelector<HTMLInputElement>(`input[name="${SECOND_BANK.accountNo}"]`),secondPaper=panel.querySelector<HTMLInputElement>(`input[name="Upload ${SECOND_BANK_PROOF}"]`);
  if(secondBox||secondPaper){
   const problem=secondBankProblem({...Object.fromEntries(Object.values(SECOND_BANK).map(key=>[key,fieldValue(key)])),'Bank Account No':fieldValue('Account No'),'New Account No':fieldValue('New Account No'),[SECOND_BANK_PROOF]:!secondPaper||secondPaper.files?.[0]?.size?'file':''});
   if(problem)return {message:problem,control:(secondPaper||secondBox)??undefined};
  }
  if(activeSteps[index]==='Previous Service'){
   const early=tooEarlyMessage(fieldValue('Rejoin - previousExitDate'),fieldValue('Joining Date')||fieldValue('Rejoin - newJoiningDate'));
   if(early)return {message:early,control:panel.querySelector<HTMLInputElement>('input[name="Rejoin - newJoiningDate"]')??undefined};
  }
  if(activeSteps[index]==='Family Details'){
   const marital=formRef.current?.elements.namedItem('Marital Status') as HTMLSelectElement|null;
   const nominee=panel.querySelector<HTMLSelectElement>('select[name="Relationship 1"]');
   if(nominee?.value&&!nomineeRelationships(marital?.value==='Married').includes(nominee.value))return {message:'Row 1 is the nominee: select Father / Mother. Husband / Wife can be the nominee only when Marital Status is Married.',control:nominee};
   if(marital?.value==='Married'){
    const relationships=Array.from(panel.querySelectorAll<HTMLSelectElement>('select[name^="Relationship "]'));
    const partner=relationships.find(control=>control.value==='Husband/Wife');
    const row=partner?.name.match(/(\d+)$/)?.[1];
    const partnerName=row?panel.querySelector<HTMLInputElement>(`input[name="Family Member Name ${row}"]`):null;
    if(!partner||!partnerName?.value.trim())return {message:'Please enter the mandatory Husband/Wife Name in Family Details and select Relationship as Husband/Wife.',control:partnerName||relationships[0]};
   }
  }
  const controls=panel.querySelectorAll<HTMLInputElement|HTMLSelectElement|HTMLTextAreaElement|HTMLButtonElement>('input, select, textarea, .employee-category-trigger');
  for(const control of controls){
   const hidden=control.closest('[hidden]');
   if(hidden&&hidden!==panel&&panel.contains(hidden))continue;
   if(control instanceof HTMLButtonElement){
    if(!employeeCategory)return {message:'Please select Employee Category before continuing.',control};
    continue;
   }
   if(!control.willValidate)continue;
   const label=control.name||control.getAttribute('aria-label')||control.closest('label')?.textContent?.trim()||'field';
   if(control instanceof HTMLInputElement&&control.type==='file'){
    if(control.required&&!control.files?.[0]?.size)return {message:`Please upload the mandatory document: ${label.replace(/^Upload /,'').replace(BANK_PROOF,BANK_PROOF_LABEL)}.`,control};
    continue;
   }
   if(control.required&&!control.value.trim())return {message:`Please fill the mandatory field: ${label}.`,control};
   if(control.name==='Employment Type'&&!EMPLOYMENT_CATEGORIES.includes(normalizeEmploymentCategory(control.value)))return {message:'Please select a valid Employment Type before continuing.',control};
   if(!control.validity.valid)return {message:`Please enter a valid value for ${label}. ${control.validationMessage}`,control};
  }
 }
 const allStepIndices=activeSteps.map((_,index)=>index);
 function validateSteps(indices:number[]){
  for(const index of indices){
   const issue=stepIssue(index);
   if(!issue)continue;
   setSaveError(issue.message);
   setStep(index);
   requestAnimationFrame(()=>issue.control?.focus());
   return false;
  }
  setSaveError('');
  return true;
 }
 const fieldValue=(name:string)=>{const el=formRef.current?.elements.namedItem(name) as HTMLInputElement|HTMLSelectElement|null;return el&&'value' in el?el.value:'';};
 /* A rejected candidate waits 3 months, then needs the Directors' OTP (owner, 30 Dec 2026): the gate above the steps follows
    the Aadhaar box, typed or filled from the card or a draft. The server refuses the save whatever the gate shows. */
 const[gateAadhaar,setGateAadhaar]=useState('');
 useEffect(()=>{const read=()=>setGateAadhaar(fieldValue('Aadhaar No.'));read();const timer=setTimeout(read,500);return()=>clearTimeout(timer);},[step,draft?.id]);
 /* Auto employee code (CMLL001, CMLL002 …): fetched when Joining & Personal Details opens with a scanned Aadhaar and an empty code. */
 const codeAsked=useRef('');
 useEffect(()=>{if(activeStep!=='Joining & Personal Details')return;const f=formRef.current;if(!f)return;const codeEl=f.elements.namedItem('Employee Code') as HTMLInputElement|null;if(!codeEl||codeEl.value.trim())return;
  const aadhaar=fieldValue('Aadhaar No.').replace(/\D/g,'');const key=aadhaar+'|'+(defaults.company||'');if(codeAsked.current===key)return;codeAsked.current=key;
  const grant=savedSession()?.grant;if(!grant)return;
  void api<{code:string}>(grant,'employee-code/next','POST',{aadhaar,company:defaults.company||'',...(rejoin?{rejoin:true}:{})}).then(r=>{if(!codeEl.value.trim()){codeEl.value=r.code;codeEl.dispatchEvent(new Event('input',{bubbles:true}));codeEl.dispatchEvent(new Event('change',{bubbles:true}));}}).catch(()=>{codeAsked.current='';});
 },[activeStep,defaults.company]);
 async function submitEmployee(formEl:HTMLFormElement){
  if(!onSave||saving||(!pendingSubmission.current&&!validateSteps(allStepIndices)))return;
  const values:Record<string,string>={};
  for(const [key,value] of new FormData(formEl).entries())values[key]=typeof value==='string'?value:value.size?value.name:'';
  for(const control of Array.from(formEl.querySelectorAll<HTMLInputElement|HTMLSelectElement|HTMLTextAreaElement>('[name]:disabled')))values[control.name]=control.value;
  if(formEl.elements.namedItem('Leave Available'))values['Leave Available']=values['Leave Available']==='Yes'?'Yes':'No';
  const otherReference=(values[REFERENCE_OTHER_FIELD]||'').trim();delete values[REFERENCE_OTHER_FIELD];
  if(values['Reference Type']==='Others')values['Reference Type']=otherReference;
  const submittedFiles=captureJoiningFiles(formEl);
  setSaving(true);setSaveError('');dirty.current=true;persist();
  try{
   await saveEmployeeDocuments(values['Employee Code'],submittedFiles);
   if(!pendingSubmission.current){
    const complete=await onSave(values,directTrial);
    pendingSubmission.current={values,files:submittedFiles,complete:typeof complete==='function'?complete:undefined};
    setRecordSaved(true);
   }
   const saved=pendingSubmission.current;
   const grant=savedSession()?.grant;
   if(grant)await uploadEmployeeDocuments(grant,saved.values['Employee Code'],saved.files);
   finished.current=true;
   await queue.current;
   await removeJoiningDraft(draftId.current);
   onDraftSaved?.();
   if(directTrial)onTrialSaved?.();
   else saved.complete?.();
  }catch(error){setSaveError((pendingSubmission.current?'Employee details are saved, but the documents are not fully uploaded. Click Retry document upload. ':'')+(error as Error).message);}
  finally{setSaving(false);}
 }
 function moveToStep(target:number){setSaveError('');setStep(Math.max(firstStep,Math.min(target,activeSteps.length-1)));}
 function continueJoining(){if(!saving&&validateSteps([step]))setStep(step+1);}
 const clearance=trial||handoff?.clearance;
 if(clearance&&(clearance.result!=='PASS'||clearance.stage!=='done'||approvalStage(clearance.history)!=='done'))return <p role="alert">Joining details are locked until PM, Office HR, Regional HR and Director approvals are complete. Open Trial Form to continue the pending approval process. Your saved draft is preserved.</p>;
 return <form ref={formRef} className="joining-form" noValidate autoComplete="off" onInput={event=>{const box=event.target as HTMLInputElement;if(box?.name==='Aadhaar No.')setGateAadhaar(box.value);}} onKeyDown={event=>{if(event.key!=='Enter'||event.shiftKey)return;const target=event.target as HTMLInputElement|HTMLSelectElement|HTMLTextAreaElement;if(target.tagName==='TEXTAREA'||target.tagName==='BUTTON'||target.type==='file'||target.tagName==='SELECT'&&!target.value)return;const controls=Array.from(event.currentTarget.querySelectorAll<HTMLElement>('input:not([type="hidden"]):not([disabled]),select:not([disabled]),textarea:not([disabled]),button:not([disabled])')).filter(control=>control.tabIndex>=0&&!control.closest('[hidden]')&&!control.classList.contains('employee-import-input'));const index=controls.indexOf(target);if(index<0||index===controls.length-1)return;event.preventDefault();controls[index+1].focus();}} onSubmit={event=>{event.preventDefault();if(step!==activeSteps.length-1||saving||!onSave)return;const formEl=event.currentTarget;void submitEmployee(formEl);   /* owner, 21 Nov 2026: no joining OTP – the employee follows the saved hierarchy route */}}>
  <p className="joining-draft-status" role="status">{draftStatus}</p>
  {employeeGroup==='OB / COAL'&&defaults.site&&<LicenceWarning site={defaults.site}/>}
  <CandidateGate grant={savedSession()?.grant||''} aadhaar={gateAadhaar} name={fieldValue('Full Name')} site={defaults.site} formKind={rejoin?'rejoining':'joining'}/>
  <div className="joining-steps" aria-label="Employee joining steps" style={{gridTemplateColumns:`repeat(${activeSteps.length-(handoff?1:0)},minmax(0,1fr))`}}>{activeSteps.map((label,index)=><button type="button" key={label} hidden={Boolean(handoff)&&index===0} className={step===index?'active':''} disabled={saving||recordSaved} onClick={()=>moveToStep(index)}><i>{index+1}</i><span>{label}</span></button>)}</div>
  <StillMissing form={formRef} step={step}/>
  <div className="joining-card">
  <div className="joining-heading"><div><h2>{activeSteps[step]}{activeStep==='Family Details'&&<b className="mandatory-star"> *</b>}</h2><p>Complete all applicable details from the Caliber Mining And Logistics Ltd employee joining form.</p></div>{activeStep==='Joining & Personal Details'&&<CandidatePhotoHeader photo={candidatePhoto} remove={()=>{dirty.current=true;candidatePhotoRemover.current();latestPersist.current();}} upload={()=>formRef.current?.querySelector<HTMLInputElement>('input[name="Upload Candidate photo"]')?.click()}/>}{activeStep==='Previous Work Experience'&&<button type="button" className="fresher-shortcut" onClick={()=>moveToStep(activeSteps.indexOf('Document Checklist'))}><strong>Fresher</strong><span>No previous experience</span></button>}{activeSteps[step]==='Document Checklist'&&<button type="button" className="bulk-upload-button" onClick={()=>document.getElementById('bulk-documents')?.click()}><Upload/>Bulk Upload</button>}</div>
   {saveError&&<p className="employee-import-error" role="alert">{saveError}</p>}
   <fieldset disabled={saving||recordSaved} style={{border:0,padding:0,margin:0,minWidth:0}}>
   <div data-joining-step="0" hidden={activeStep!=='Upload Aadhaar Card'}><AadhaarUpload form={formRef} photo={photo} photo2={photo2} onPhoto={file=>{dirty.current=true;setPhoto(file);}} onPhoto2={file=>{dirty.current=true;setPhoto2(file);}}/></div>
   {activeSteps.filter(section=>section!=='Upload Aadhaar Card').map(section=>{const index=activeSteps.indexOf(section);return <div key={section} data-joining-step={index} hidden={section!==activeStep}>{section==='Previous Service'?<RejoinStep grant={savedSession()?.grant||''} form={formRef} active={activeStep===section}/>:section==='Assets'?<JoiningAssets form={formRef} active={activeStep===section}/>:<JoiningStep activeStep={section} employeeGroup={employeeGroup} employeeCategory={employeeCategory} setEmployeeCategory={setEmployeeCategory} visibleDocuments={visibleDocuments} defaults={formDefaults} subdepartments={subdepartments} designations={designations} sourceFiles={{candidatePhoto,aadhaar:photo||draft?.files?.['Upload Aadhaar (masked display)']?.[0],drivingLicence:draft?.files?.['Upload Driving licence']?.[0]}} onCandidatePhotoChange={setCandidatePhoto} onPhotoRemoveReady={remove=>{candidatePhotoRemover.current=remove;}}/>}</div>})}
   <input type="hidden" name={AADHAAR_LOCK_FIELD} defaultValue=""/>
   </fieldset>
   <div className="joining-actions"><button type="button" disabled={step===firstStep||saving||recordSaved} onClick={()=>moveToStep(step-1)}>Previous</button>{step<activeSteps.length-1?<button type="button" className="next" onClick={continueJoining}>Save & Continue</button>:<button type="submit" className="next" disabled={saving}>{saving?'Saving…':recordSaved?'Retry document upload':directTrial?'Save Employee':'Submit Employee'}</button>}</div>
  </div>
 </form>;
}

export default function EmployeeLocation({title='Employee Master',grant,module,notice,employeeGroup='Corporate / HO',onEmployeeGroupChange,onSelectionChange,draftOwner='',canApprove=false,initialTrialDraft,onTrialDraftOpened,verifyId,onVerifyOpened}:{verifyId?:string;onVerifyOpened?:()=>void;initialTrialDraft?:JoiningDraft;onTrialDraftOpened?:()=>void;canApprove?:boolean;draftOwner?:string;title?:string;grant?:string;module?:Module;notice?:(message:string)=>void;employeeGroup?:'Corporate / HO'|'OB / COAL';onEmployeeGroupChange?:(value:'Corporate / HO'|'OB / COAL')=>void;onSelectionChange?:(selection:{employeeGroup:'Corporate / HO'|'OB / COAL';company:string;region:string;site:string;department:string;subdepartment:string;designation:string})=>void}){
 const[chosenTab,setTab]=useState(verifyId?'Employee Verify':'Add Temp. Employee');
 /* The approvals pop-up's Open full form (owner, 28 Dec 2026): Employee Verify, with that employee's review form. */
 useEffect(()=>{if(verifyId)setTab('Employee Verify');},[verifyId]);
 /* Owner, 22 Nov 2026: site HR sees only Add Temp. Employee under OB / COAL. */
 const tab=chosenTab,shownTabs=tabs;
 const[draftMode,setDraftMode]=useState<'Create'|'Draft'>('Create'),[drafts,setDrafts]=useState<JoiningDraft[]>([]),[activeDraft,setActiveDraft]=useState(initialTrialDraft),[createKey,setCreateKey]=useState(0),[draftError,setDraftError]=useState(''),[trialHandoff,setTrialHandoff]=useState<TrialHandoff|null>(()=>{const handoff=initialTrialDraft?.trialHandoff??loadTrialHandoff();return !handoff?.owner||handoff.owner===draftOwner?handoff:null;}),[selectedDrafts,setSelectedDrafts]=useState<Set<string>>(new Set());
 const[openingTrialDraft,setOpeningTrialDraft]=useState(!initialTrialDraft&&Boolean(trialHandoff?.clearance));
 const[savedLater,setSavedLater]=useState(false);
 useEffect(()=>{if(activeDraft)setSavedLater(false);},[activeDraft?.id]);
 useEffect(()=>{if(initialTrialDraft)onTrialDraftOpened?.();},[initialTrialDraft,onTrialDraftOpened]);
 async function refreshDrafts(){if(!draftOwner)return;try{setDrafts(await listJoiningDrafts(draftOwner));setDraftError('');}catch(e){setDraftError((e as Error).message);}}
 useEffect(()=>{void refreshDrafts();},[draftOwner,draftMode]);
 function resumeDraft(draft:JoiningDraft){setActiveDraft(draft);onEmployeeGroupChange?.(draft.group);setDraftMode('Create');setTab(draft.rejoin?'Rejoining Form':'Add Temp. Employee');}
 useEffect(()=>{
  if(!trialHandoff?.clearance||!openingTrialDraft)return;
  let live=true;
  void listJoiningDrafts(draftOwner).then(rows=>{
   if(!live)return;
   const draft=rows.find(row=>row.trialHandoff?.id===trialHandoff.id);
   if(draft)resumeDraft(draft);
   else {clearTrialHandoff();setTrialHandoff(null);}
  }).catch(error=>{if(live)setDraftError((error as Error).message);})
   .finally(()=>{if(live)setOpeningTrialDraft(false);});
  return()=>{live=false;};
 },[draftOwner,trialHandoff,openingTrialDraft]);
 async function deleteManyDrafts(list:JoiningDraft[]){for(const d of list){if(d.owner!==draftOwner)continue;await discardJoiningDraft(d.id,draftOwner);if(activeDraft?.id===d.id)setActiveDraft(undefined);}setSelectedDrafts(new Set());setCreateKey(k=>k+1);await refreshDrafts();}
 async function deleteSelectedDrafts(){const list=drafts.filter(d=>selectedDrafts.has(d.id));if(!list.length||!window.confirm(`Delete ${list.length} selected draft${list.length>1?'s':''}? Their saved fields and attachments will be removed from this browser.`))return;try{await deleteManyDrafts(list);}catch(e){setDraftError((e as Error).message);}}
 async function deleteAllDrafts(){if(!drafts.length||!window.confirm(`Delete all ${drafts.length} saved drafts? Their saved fields and attachments will be removed from this browser.`))return;try{await deleteManyDrafts(drafts);}catch(e){setDraftError((e as Error).message);}}
 async function deleteDraft(draft:JoiningDraft){if(draft.owner!==draftOwner||!window.confirm('Delete this joining draft? Its saved fields and attachments will be removed from this browser.'))return;try{await discardJoiningDraft(draft.id,draftOwner);if(activeDraft?.id===draft.id)setActiveDraft(undefined);setCreateKey(k=>k+1);await refreshDrafts();}catch(e){setDraftError((e as Error).message);}}
 const[exportOpen,setExportOpen]=useState(false);
 const[existingType,setExistingType]=useState(employeeSheets[0].name);
 const[employeeRegion,setEmployeeRegion]=useState('');
 /* Sites this login may add employees for (Pulse site rights). null = every site. */
 const[resolvedSiteRights,setResolvedSiteRights]=useState<SiteRight[]|null|undefined>();
 useEffect(()=>{if(!grant||employeeGroup!=='OB / COAL')return;let active=true;void api<{admin:boolean;sites:SiteRight[]}>(grant,'telegram/trial-scope/joining').then(result=>{if(active)setResolvedSiteRights(result.admin?null:result.sites);}).catch(()=>{if(active)setResolvedSiteRights(undefined);});return()=>{active=false;};},[grant,employeeGroup]);
 const sessionProfile=savedSession()?.profile;
 const siteRights=resolvedSiteRights===undefined?pulseTrialSites(sessionProfile?.permissions?.site,sessionProfile?.permissions?.adminLevel):resolvedSiteRights;
 const permittedSites=(company:string,region:string)=>{const sites=companySiteOptions(company,region);return siteRights===null?sites:sites.filter(site=>siteRights.some(item=>item.region===region&&item.site===site));};
 const permittedRegions=(regions:string[])=>companyRegions(employeeSubtype,regions).filter(region=>siteRights===null||siteRights.some(item=>item.region===region));
 const siteRightsKey=siteRights===null?'*':siteRights.map(item=>item.region+'/'+item.site).join('|');
 const[employeeSubtype,setEmployeeSubtype]=useState(''),[employeeSite,setEmployeeSite]=useState('');
 const[employeeDepartment,setEmployeeDepartment]=useState(''),[employeeSubdepartment,setEmployeeSubdepartment]=useState(''),[employeeDesignation,setEmployeeDesignation]=useState('');
 /* Owner, 4 Dec 2026: OB / COAL has departments and designations Corporate / HO does not. A top-bar choice the other
    group does not offer is cleared when the group changes, so it is never filled into that group's joining form. */
 useEffect(()=>{const chosen=departmentStructureFor(employeeGroup)[employeeDepartment];if(employeeDepartment&&!chosen){setEmployeeDepartment('');setEmployeeSubdepartment('');setEmployeeDesignation('');return;}if(chosen&&employeeSubdepartment&&!chosen.subdepartments.includes(employeeSubdepartment)){setEmployeeSubdepartment('');setEmployeeDesignation('');return;}if(chosen&&employeeDesignation&&!chosen.designations.includes(employeeDesignation))setEmployeeDesignation('');},[employeeGroup]);
 useEffect(()=>{onSelectionChange?.({employeeGroup,company:employeeSubtype,region:employeeRegion,site:employeeSite,department:employeeDepartment,subdepartment:employeeSubdepartment,designation:employeeDesignation});},[employeeGroup,employeeSubtype,employeeRegion,employeeSite,employeeDepartment,employeeSubdepartment,employeeDesignation]);
 const[type,setType]=useState<keyof typeof locations|''>(''),[location,setLocation]=useState('');
 const importInput=useRef<HTMLInputElement>(null),[importStatus,setImportStatus]=useState(''),[importError,setImportError]=useState(''),[importRows,setImportRows]=useState<Record<string,unknown>[]>([]),[importBusy,setImportBusy]=useState(false),[importFile,setImportFile]=useState('');
 const[employees,setEmployees]=useState<RecordRow[]>([]),[employeesLoading,setEmployeesLoading]=useState(false),[employeesError,setEmployeesError]=useState(''),[employeesVersion,setEmployeesVersion]=useState(0),[deleteBusy,setDeleteBusy]=useState(false);
 const[employeesPage,setEmployeesPage]=useState(1),[employeesPageCount,setEmployeesPageCount]=useState(1);
 const visibleEmployees=employees.filter(row=>row.status!=='INACTIVE');
 useEffect(()=>{setExistingType(employeeSheets[0].name);if(activeDraft&&activeDraft.group===employeeGroup){const d=activeDraft.defaults;setEmployeeSubtype((d as FormDefaults).company||(['WCL','NCL','CORPORATE','HO'].includes(d.joiningCategory)?'Caliber Mining And Logistics Ltd':d.joiningCategory));setEmployeeRegion((d as FormDefaults).region||(['WCL','NCL'].includes(d.joiningCategory)?d.joiningCategory:d.site==='Nagpur CO'?'Nagpur Corporate Office':d.site==='Chandrapur HO'?'Chandrapur Head Office':''));setEmployeeSite(d.site);setEmployeeDepartment(d.department);setEmployeeSubdepartment(d.subdepartment);setEmployeeDesignation(d.designation);}else{setEmployeeSubtype('');setEmployeeRegion('');setEmployeeSite('');}},[employeeGroup,activeDraft?.id]);
 useEffect(()=>{if(employeeSite&&(companiesWithoutSites.has(employeeSubtype)||['NCL','WCL'].includes(employeeRegion)&&!permittedSites(employeeSubtype,employeeRegion).includes(employeeSite)))setEmployeeSite('');},[employeeSubtype,employeeRegion,employeeSite,siteRightsKey]);
 useEffect(()=>{if(employeeGroup==='OB / COAL'&&employeeRegion&&!companyRegions(employeeSubtype,[employeeRegion]).length){setEmployeeRegion('');setEmployeeSite('');}},[employeeGroup,employeeSubtype,employeeRegion]);
 /* OB / COAL: only the regions and sites in the login's site rights; a single one is filled in by itself. */
 useEffect(()=>{if(employeeGroup!=='OB / COAL'||!siteRights)return;const regions=permittedRegions(['WCL','NCL']);if(employeeRegion&&!regions.includes(employeeRegion)){setEmployeeRegion('');setEmployeeSite('');return;}if(!employeeRegion&&regions.length===1){setEmployeeRegion(regions[0]);return;}if(employeeRegion&&!employeeSite){const sites=permittedSites(employeeSubtype,employeeRegion);if(sites.length===1)setEmployeeSite(sites[0]);}},[employeeGroup,employeeSubtype,employeeRegion,employeeSite,siteRightsKey]);
 useEffect(()=>{
  if(tab!=='Update Existing Employee'||!grant)return;
  let canceled=false;
  setEmployeesLoading(true);setEmployeesError('');
  api<{rows:RecordRow[];total?:number;pageSize?:number}>(grant,`records/employees?page=${employeesPage}&search=&status=ACTIVE`).then(result=>{
   if(canceled)return;
   const pageCount=Math.max(1,Math.ceil((result.total??result.rows.length)/(result.pageSize||50)));
   setEmployeesPageCount(pageCount);
   if(employeesPage>pageCount)setEmployeesPage(pageCount);
   else setEmployees(result.rows);
  }).catch(error=>{if(!canceled){setEmployees([]);setEmployeesError((error as Error).message);}}).finally(()=>{if(!canceled)setEmployeesLoading(false);});
  return()=>{canceled=true;};
 },[tab,grant,employeesVersion,employeesPage]);
 async function saveEmployeeDetails(row:RecordRow,officeData:Record<string,string>){
  if(!grant)throw new Error('Sign in again before saving the employee');
  const saved=await api<RecordRow>(grant,`records/employees/${row.id}`,'PATCH',{version:row.version,officeData});
  setEmployees(current=>current.map(employee=>employee.id===saved.id?saved:employee));
  notice?.(`Employee ${saved.code} updated`);
 }
 async function importEmployees(event:ChangeEvent<HTMLInputElement>){
  const file=event.target.files?.[0];if(!file)return;
  setImportStatus('');setImportError('');
  try{
   const extension=file.name.split('.').pop()?.toLowerCase();let rows:Record<string,unknown>[];
   if(!['xlsx','xls'].includes(extension||''))throw new Error('Choose an Excel file (.xlsx or .xls)');
   const selectedGroup=employeeSheetsFor(employeeGroup,visibleEmployees).find(group=>group.name===existingType)||employeeSheets[0];
   {const {read,utils}=await import('xlsx');const workbook=read(await file.arrayBuffer(),{type:'array'}),sheet=workbook.Sheets[workbook.SheetNames[0]];if(!sheet)throw new Error('The workbook does not contain a worksheet');const selectedSheet=workbook.Sheets[existingType]||sheet;if(tab==='Update Existing Employee'){const grid=utils.sheet_to_json<unknown[]>(selectedSheet,{header:1,defval:''}),headers=(grid[0]||[]).map(value=>String(value).trim());if(headers.length!==selectedGroup.columns.length||headers.some((header,index)=>storedHeading(header)!==selectedGroup.columns[index]))throw new Error(`${existingType}: use the exact exported columns`);rows=utils.sheet_to_json<Record<string,unknown>>(selectedSheet,{defval:''}).map(storedRow).filter(item=>String(item['Employee Code']??'').trim()).map(item=>({...corporateImportRow(item),__section:existingType,__sectionData:item}));}else{const hasSectionSheets=employeeSheets.every(group=>workbook.SheetNames.includes(group.name));if(hasSectionSheets){const merged=new Map<string,Record<string,unknown>>();for(const group of employeeSheets){const section=workbook.Sheets[group.name],grid=utils.sheet_to_json<unknown[]>(section,{header:1,defval:''}),headers=(grid[0]||[]).map(value=>String(value).trim());if(headers.length!==group.columns.length||headers.some((header,index)=>storedHeading(header)!==group.columns[index]))throw new Error(`${group.name}: use the exact exported columns`);for(const item of utils.sheet_to_json<Record<string,unknown>>(section,{defval:''}).map(storedRow)){const code=String(item['Employee Code']??'').trim();if(!code)continue;merged.set(code,{...(merged.get(code)||{}),...item});}}rows=Array.from(merged.values()).map(corporateImportRow);}else{const grid=utils.sheet_to_json<unknown[]>(sheet,{header:1,defval:''});if(!validCorporateOfficeHeaders(grid[0]||[]))throw new Error('Use the six-sheet Corporate / HO employee workbook');rows=utils.sheet_to_json<Record<string,unknown>>(sheet,{defval:''}).map(storedRow).map(corporateImportRow);}}}
   if(!rows.length||rows.length>500)throw new Error('Choose a file with 1–500 employee rows');
   const invalidIndex=rows.findIndex(row=>!row.code||(tab!=='Update Existing Employee'&&!row.name));if(invalidIndex>=0){const row=rows[invalidIndex];throw new Error(`Row ${invalidIndex+2}${row.name?` (${row.name})`:''}: ${!row.code?'Employee Code':'Full Name *'} is required`);}
   // Import with filter (owner, 1 Dec 2026): the lines open in ImportPreview; only the lines shown and ticked are saved.
   setImportRows(rows);setImportFile(file.name);
  }catch(error){setImportRows([]);setImportFile('');setImportError((error as Error).message);}finally{event.target.value='';}
 }
 async function saveImport(chosen:Record<string,unknown>[]){if(!grant)throw new Error('Sign in again before importing employees');if(!chosen.length)return;setImportBusy(true);setImportError('');try{const left=importRows.length-chosen.length,leftText=left?` · ${left} left out by the filters`:'';if(chosen[0].__section){let updated=0;for(const imported of chosen){const row=visibleEmployees.find(employee=>employee.code===imported.code);if(!row)throw new Error(`Employee Code ${imported.code} was not found`);const officeData=importChanges(row,imported.__sectionData as Record<string,unknown>);if(!Object.keys(officeData).length)continue;try{await api(grant,`records/employees/${row.id}`,'PATCH',{version:row.version,officeData});}catch(error){if(updated)setEmployeesVersion(version=>version+1);throw new Error(`${row.code}: ${(error as Error).message}${updated?` (${updated} before it were saved)`:''}`);}updated++;}const same=chosen.length-updated;notice?.(`${updated} employee ${existingType} records updated${same?` · ${same} unchanged`:''}${leftText}`);}else{const lookups=await api<Lookup[]>(grant,'lookups'),records=resolveCorporateReferences(chosen,lookups),result=await api<{imported:number}>(grant,'import/employees','POST',{records});notice?.(`${result.imported} employee drafts saved${leftText}`);}setImportRows([]);setImportFile('');setImportStatus('');setEmployeesVersion(version=>version+1);setTab('Update Existing Employee');}catch(error){setImportError((error as Error).message);throw error;}finally{setImportBusy(false);}}
 async function saveNewEmployee(values:Record<string,string>,trial?:TrialClearance){
  if(!grant)throw new Error('Sign in again before saving the employee');
  const officeData=joiningOfficeData(values),code=String(officeData['Employee Code']||'').trim(),name=String(officeData['Full Name *']||'').trim();
  if(!code||!name)throw new Error('Employee Code and Full Name are required');
  const lookups=await api<Lookup[]>(grant,'lookups');
  const records=resolveJoiningFormRecords(officeData,lookups,employeeSubtype);
  if(trial){
   await api(grant,'import/trial-employee','POST',{employee:records[0],trial});
   return;
  }
  const result=await api<{imported:number;submitted:number}>(grant,'import/employees','POST',{records,submitForApproval:true});
  if(result.imported!==records.length||result.submitted!==records.length)throw new Error('Employee joining was not submitted for approval. Refresh the page and submit again; if it repeats, check the selected site’s Office Staff hierarchy in Approval Master.');
  return ()=>{
  setActiveDraft(undefined);setCreateKey(key=>key+1);
  setEmployeesVersion(version=>version+1);setTab('Employee Verify');
  notice?.('Employee submitted for joining approval. Editing is locked.');
  };
 }
 function finishTrialJoining(){
  if(trialHandoff?.id===activeDraft?.trialHandoff?.id){clearTrialHandoff();setTrialHandoff(null);}
  setActiveDraft(undefined);setCreateKey(key=>key+1);
  setEmployeesVersion(version=>version+1);setTab('Update Existing Employee');
  notice?.('Employee saved as active.');
 }
 async function deleteAllEmployees(){if(!grant||!visibleEmployees.length||!window.confirm(`Delete all ${visibleEmployees.length} listed employee records? They will be removed from active employee lists.`))return;setDeleteBusy(true);setImportError('');try{for(const row of visibleEmployees)await api(grant,`records/employees/${row.id}/deactivate`,'POST',{version:row.version});setEmployees([]);setEmployeesVersion(version=>version+1);notice?.(`${visibleEmployees.length} employee records deleted`);}catch(error){setEmployeesVersion(version=>version+1);setImportError((error as Error).message);}finally{setDeleteBusy(false);}}
 const importControl=<><input ref={importInput} className="employee-import-input" aria-label="Import employee file" type="file" accept=".xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel" onChange={event=>void importEmployees(event)}/><button className="employee-import" type="button" onClick={()=>importInput.current?.click()}><Upload/>Import</button></>;
 function printOrExport(){setImportError('');try{tab==='Update Existing Employee'?printEmployeeSection(existingType,visibleEmployees):downloadEmployeePdf();}catch(error){setImportError((error as Error).message);}finally{setExportOpen(false);}}
 async function exportEmployeeData(){setImportError('');try{await downloadEmployeeExcel(tab,visibleEmployees,employeeGroup,existingType);}catch(error){setImportError((error as Error).message);}finally{setExportOpen(false);}}
 const exportControl=<div className="employee-export"><button className="employee-import" type="button" aria-haspopup="menu" aria-expanded={exportOpen} onClick={()=>setExportOpen(open=>!open)}><Download/>Print/Export<ChevronDown/></button>{exportOpen&&<div className="employee-export-menu" role="menu">{tab==='Update Existing Employee'&&<><button type="button" role="menuitem" onClick={()=>exportEmployeeData()}><Download/>Download as Excel</button></>}<button type="button" role="menuitem" onClick={printOrExport}><Download/>Download as PDF</button><button type="button" role="menuitem" onClick={()=>{if(tab==='Update Existing Employee')printOrExport();else{window.print();setExportOpen(false);}}}><Printer/>Smart Print</button>{tab!=='Update Existing Employee'&&<button type="button" role="menuitem" onClick={async()=>{setImportError('');try{await downloadJoiningFormExcel();}catch(error){setImportError((error as Error).message);}finally{setExportOpen(false);}}}><Download/>Download as Excel</button>}</div>}</div>;
 const deleteControl=employeeGroup==='Corporate / HO'&&<button className="employee-import employee-delete-all" type="button" disabled={employeesLoading||deleteBusy||!grant||!visibleEmployees.length} onClick={()=>void deleteAllEmployees()}><Trash2/>{deleteBusy?'Deleting…':'Delete All'}</button>;
 if(title==='Employee Master'){const groupDepartments=departmentStructureFor(employeeGroup),departmentOptions=Object.keys(groupDepartments),selectedDepartment=groupDepartments[employeeDepartment],subdepartmentOptions=selectedDepartment?.subdepartments||[],designationOptions=employeeSubdepartment?selectedDepartment?.designations||[]:[],companyChoices=employeeGroup==='OB / COAL'?obCoalCompanyOptions:companyOptions,defaults:FormDefaults={company:employeeSubtype,region:employeeRegion,joiningCategory:employeeRegion==='Nagpur Corporate Office'?'CORPORATE':employeeRegion==='Chandrapur Head Office'?'HO':employeeRegion,site:employeeSite,permittedSites:siteRights===null?null:siteRights.map(item=>item.site),department:employeeDepartment,subdepartment:employeeSubdepartment,designation:employeeDesignation};return <section className="employee-master" aria-label="Employee Master"><div className="employee-group-selector" aria-label="Employee group"><button type="button" className={employeeGroup==='Corporate / HO'?'selected':''} onClick={()=>onEmployeeGroupChange?.('Corporate / HO')}>Corporate / HO</button><button type="button" className={employeeGroup==='OB / COAL'?'selected':''} onClick={()=>{if(!obCoalCompanyOptions.includes(employeeSubtype))setEmployeeSubtype('');onEmployeeGroupChange?.('OB / COAL');}}>OB / COAL</button><select aria-label="Select company" value={companyChoices.includes(employeeSubtype)?employeeSubtype:''} onChange={event=>setEmployeeSubtype(event.target.value)}><option value="">Select company</option>{companyChoices.map(value=><option key={value} value={value}>{companyNames[value]}</option>)}</select><select aria-label="Select region" value={employeeRegion} onChange={event=>{const region=event.target.value;setEmployeeRegion(region);setEmployeeSite(region==='Nagpur Corporate Office'?'Nagpur CO':region==='Chandrapur Head Office'?'Chandrapur HO':'');}}><option value="">Select region</option>{(employeeGroup==='Corporate / HO'?['Nagpur Corporate Office','Chandrapur Head Office']:permittedRegions(['WCL','NCL'])).map(value=><option key={value}>{value}</option>)}</select>{(companiesWithoutSites.has(employeeSubtype)||['NCL','WCL'].includes(employeeRegion))&&<select aria-label="Select site" value={employeeSite} onChange={event=>setEmployeeSite(event.target.value)}><option value="">Select site</option>{permittedSites(employeeSubtype,employeeRegion).map(value=><option key={value} value={value}>{siteDisplayName(value)}</option>)}</select>}<select aria-label="Department" value={employeeDepartment} onChange={event=>{setEmployeeDepartment(event.target.value);setEmployeeSubdepartment('');setEmployeeDesignation('');}}><option value="">Department</option>{departmentOptions.map(value=><option key={value}>{value}</option>)}</select><select aria-label="Sub-department" value={employeeSubdepartment} disabled={!employeeDepartment} onChange={event=>{setEmployeeSubdepartment(event.target.value);setEmployeeDesignation('');}}><option value="">Sub-department</option>{subdepartmentOptions.map(value=><option key={value}>{value}</option>)}</select><select aria-label="Designation" value={employeeDesignation} disabled={!employeeSubdepartment} onChange={event=>setEmployeeDesignation(event.target.value)}><option value="">Designation</option>{designationOptions.map(value=><option key={value}>{value}</option>)}</select></div><div className="employee-tabs-row"><div className="employee-tabs">{shownTabs.map(value=><button key={value} className={tab===value?'selected':''} onClick={()=>setTab(value)}>{value}</button>)}</div>{tab!=='Update Existing Employee'&&<>{importControl}{exportControl}</>}</div>{importStatus&&<div className="employee-import-status" role="status"><span>{importStatus}</span>{grant&&importRows.length>0&&<button type="button" disabled={importBusy} onClick={()=>void saveImport(importRows).catch(()=>undefined)}>{importBusy?'Importing…':`Import ${importRows.length} drafts`}</button>}</div>}{importError&&<p className="employee-import-error" role="alert">{importError}</p>}{importFile&&importRows.length>0&&<ImportPreview title={importRows[0].__section?`${existingType} update`:`${employeeGroup} employees`} fileName={importFile} columns={EMPLOYEE_IMPORT_COLUMNS}
   rows={importRows.map(row=>Object.fromEntries(EMPLOYEE_IMPORT_COLUMNS.map(({key})=>[key,String(row[key]??'')])))}
   onImport={indexes=>saveImport(indexes.map(index=>importRows[index]))} onClose={()=>{setImportRows([]);setImportFile('');}}/>}{tab==='Rejoining Form'&&<JoiningForm rejoin key={'rejoin'+(activeDraft?.id||String(createKey))+employeeGroup} employeeGroup={employeeGroup} owner={draftOwner} draft={activeDraft?.group===employeeGroup&&activeDraft.rejoin?activeDraft:undefined} onDraftSaved={()=>void refreshDrafts()} onSave={saveNewEmployee} defaults={defaults} subdepartments={subdepartmentOptions} designations={designationOptions}/>}{tab==='Add Temp. Employee'&&<><div className="module-tabs" aria-label="Temporary employee options"><button className={draftMode==='Create'?'selected':''} onClick={()=>setDraftMode('Create')}>Create</button><button className={draftMode==='Draft'?'selected':''} onClick={()=>setDraftMode('Draft')}>Draft</button></div>{draftError&&<p role="alert">{draftError}</p>}{draftMode==='Create'&&(openingTrialDraft?<p role="status">Opening the trial joining draft…</p>:<div>{activeDraft?.trialHandoff&&<div className="trial-handoff" role="status"><span><b>{activeDraft.trialHandoff.name}</b> passed trial {activeDraft.trialHandoff.formNo}. Candidate details are prefilled.</span><button type="button" className="trial-handoff-later" onClick={()=>{void refreshDrafts().then(()=>{setActiveDraft(undefined);clearTrialHandoff();setTrialHandoff(null);setCreateKey(k=>k+1);setSavedLater(true);});}}>Save for later</button></div>}{savedLater&&draftMode==='Create'&&<div className="trial-handoff" role="status"><span>✔ Saved in Draft – open it from the <b>Draft</b> tab whenever you want to continue. The form below is ready for a new joining.</span><button type="button" onClick={()=>setSavedLater(false)}>OK</button></div>}{trialHandoff&&!trialHandoff.clearance&&!activeDraft&&<div className="trial-handoff" role="status"><span>✔ <b>{trialHandoff.name}</b> passed the trial ({trialHandoff.formNo}{trialHandoff.site?', '+trialHandoff.site:''}). Details from the trial form are filled in below – the Upload Aadhaar step is skipped.</span><button type="button" onClick={()=>{clearTrialHandoff();setTrialHandoff(null);setCreateKey(k=>k+1);}}>Start a different employee</button></div>}<JoiningForm key={(activeDraft?.id||String(createKey))+employeeGroup+(trialHandoff?.id||'')} handoff={activeDraft||trialHandoff?.clearance?null:trialHandoff} employeeGroup={employeeGroup} owner={draftOwner} draft={activeDraft?.group===employeeGroup&&!activeDraft.rejoin?activeDraft:undefined} onDraftSaved={()=>void refreshDrafts()} onSave={saveNewEmployee} onTrialSaved={finishTrialJoining} defaults={defaults} subdepartments={subdepartmentOptions} designations={designationOptions}/></div>)}{draftMode==='Draft'&&<section className="data-card"><div className="drafts-head"><h2>Saved joining drafts</h2>{drafts.length>0&&<div className="drafts-bulk"><label><input type="checkbox" checked={selectedDrafts.size===drafts.length} onChange={e=>setSelectedDrafts(e.target.checked?new Set(drafts.map(d=>d.id)):new Set())}/> Select all</label><button type="button" disabled={!selectedDrafts.size} onClick={()=>void deleteSelectedDrafts()}>Delete selected{selectedDrafts.size?` (${selectedDrafts.size})`:''}</button><button type="button" onClick={()=>void deleteAllDrafts()}>Delete all</button></div>}</div><p>Drafts are saved for your account on this browser. Resume here after a network interruption or refresh.</p>{!drafts.length&&<p>No saved drafts yet.</p>}{drafts.map(d=><div className="holiday-document-row draft-row" key={d.id}><div className="draft-main"><label className="draft-pick"><input type="checkbox" aria-label={`Select draft ${d.fields['Full Name']?.[0]?.value||d.id}`} checked={selectedDrafts.has(d.id)} onChange={e=>{const next=new Set(selectedDrafts);if(e.target.checked)next.add(d.id);else next.delete(d.id);setSelectedDrafts(next);}}/></label><div><strong>{d.fields['Full Name']?.[0]?.value||d.fields['Employee Code']?.[0]?.value||'Untitled employee'}</strong><p>{d.group} · {siteDisplayName(d.defaults.site||'Site not selected')} · {new Date(d.updatedAt).toLocaleString()}</p></div></div><div className="row-actions"><button onClick={()=>resumeDraft(d)}>Resume</button><button onClick={()=>void deleteDraft(d)}>Delete</button></div></div>)}<button onClick={()=>{setActiveDraft(undefined);setCreateKey(k=>k+1);setDraftMode('Create');}}>Create another employee</button></section>}</>} {(tab==='Employee Verify'||tab==='Completed Form')&&(grant&&(canApprove||draftOwner)?<Approvals key={tab} completed={tab==='Completed Form'} grant={grant} actor={draftOwner} kind="employees" notice={message=>notice?.(message)} openId={tab==='Employee Verify'?verifyId:undefined} onOpened={onVerifyOpened}/>:<p>Approval Management access is required to review employee submissions.</p>)} {tab==='Update Existing Employee'&&<ExistingEmployees grant={grant} rows={visibleEmployees} loading={employeesLoading} error={employeesError} employeeGroup={employeeGroup} type={existingType} setType={setExistingType} save={grant&&module?.canWrite!==false?saveEmployeeDetails:undefined} page={employeesPage} pageCount={employeesPageCount} setPage={setEmployeesPage} actions={<>{importControl}{exportControl}{deleteControl}</>}/>} {tab==='Rejected Candidates'&&(grant?<RejectedCandidates grant={grant} notice={message=>notice?.(message)}/>:<p>Sign in to see the rejected candidates.</p>)}{tab==='Reports'&&<><div className="module-tabs" aria-label="Employee reports"><button className="selected">Region Employee Details</button></div><PulseDirectoryReport grant={grant} employeeGroup={employeeGroup}/></>}</section>}
 return <section className="employee-master" aria-labelledby="employee-master-title"><div className="page-title"><h1 id="employee-master-title">{title}</h1></div><div className="employee-location-panel"><fieldset><legend>Site / Office</legend><div className="employee-location-types">{Object.keys(locations).map(value=><label key={value}><input type="radio" name="employee-location-type" value={value} checked={type===value} onChange={()=>{setType(value as keyof typeof locations);setLocation('')}}/>{value}</label>)}</div></fieldset>{type&&<div className="employee-location-select"><label htmlFor="employee-location">{type}</label><select id="employee-location" value={location} onChange={event=>setLocation(event.target.value)}><option value="">Select {type.toLowerCase()}</option>{locations[type].map(value=><option key={value} value={value}>{value}</option>)}</select></div>}</div></section>;
}
