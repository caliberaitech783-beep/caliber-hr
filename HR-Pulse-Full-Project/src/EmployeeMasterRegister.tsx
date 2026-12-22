import {useEffect, useRef, useState, type FormEvent} from 'react';
import {ChevronDown,ChevronLeft,ChevronRight,FileSpreadsheet,KeyRound,MapPin,Search,Trash2,Upload,X} from 'lucide-react';
import {api, downloadBlob} from './api';
import SmartPrintToolbar from './smartPrint/SmartPrintToolbar';
import ImportPreview,{type ImportProblem} from './smartPrint/ImportPreview';
import {activeFilters,describeFilter,matchesFilter,type SpColumn,type SpFilter,type SpRow} from './smartPrint/smartPrintModel';
import {COLUMN_FILTER_EVENT,setColumnSource} from './smartPrint/columnFilter';
import WorkingHoursImport from './WorkingHoursImport';
import EmployeeMasterUpdateImport from './EmployeeMasterUpdateImport';
import {workingHoursOptions} from '../server/working-hours.mjs';
import {DEFAULT_MESS_SITES,MESS_PLANS} from './salaryCalc';
import {messFor,messSiteMatch,messSiteName} from '../server/mess-rule.mjs';
import {categorySkill,salarySchemeCode} from '../server/salary-classification.mjs';
import {SortableHeader,useTableSort} from './sorting/SortableHeader';
import {employeeUpdateSections} from './employeeUpdateSections';
import {siteChoices} from './offeredSites';
import EmployeeMasterAssets,{ASSETS_SECTION} from './EmployeeMasterAssets';
import EmployeeDelete,{type DeleteBatch} from './EmployeeDelete';
import './employee-master.css';

/** Employee Master's purple, also on its PDF, print and Excel headings (owner, 16 Dec 2026). */
export const EMPLOYEE_MASTER_ACCENT = '#522E90';

const columns = [
  ['employeeId','Employee ID',18], ['name','Name',28], ['region','Region',12], ['site','Site / Office',27],
  ['department','Department',24], ['designation','Designation',29], ['category','Category',18],
  ['reportingTo','Reporting to',25], ['contact','Contact',19], ['email','Email',36], ['status','Status',16],
] as const;
const bankColumns = [
  ['bankName','Bank Name',28],['ifscCode','IFSC Code',18],['accountNo','Account No',22],['branch','Branch',28],
] as const;
const aFormColumn = ['aFormNo','A-Form No',18] as const;
/* Working Hours (owner, 28 Nov 2026) is shown and downloaded with the register. It is not one of `columns`, which is
   also the layout of the register's own Excel import. */
const workingHoursColumn = ['workingHours','Working Hours',16] as const;
/* Camp / Non-Camp (owner, 2 Dec 2026): the Mess Master's food deduction in salary is read by it (server/mess-rule.mjs). */
const accommodationColumn = ['accommodation','Camp / Non-Camp',16] as const;
/* Weekly Off (owner, 2 Dec 2026: "weekoff according to the user mentioned in his master. it can be any day"): the
   attendance marks it WO and a weekly off worked earns a C-off (server/comp-off.mjs). */
const weeklyOffColumn = ['weeklyOff','Weekly Off',14] as const;
export const WEEK_DAYS = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'] as const;
const messPlanColumn = ['messPlan','Mess Plan',24] as const;
const registerColumns = [columns[0],aFormColumn,...columns.slice(1),workingHoursColumn,weeklyOffColumn,accommodationColumn,messPlanColumn] as const;
const employeeTableColumns = [
  ...registerColumns,['salaryScheme','Salary Scheme',22],['skill','Skill',18],
  ['monthlyGrossSalary','Monthly Gross Salary',22],['fixedSalary','Non-HPC Fixed Salary',23],
  ['accountNo','Bank Account No',22],bankColumns[0],bankColumns[1],bankColumns[3],
] as const;
const bankReportColumns = [columns[0],aFormColumn,columns[1],columns[3],...bankColumns] as const;
// What the import preview shows of each line of the file.
const employeeImportColumns:SpColumn[] = [columns[0],aFormColumn,...columns.slice(1).filter(([key])=>key!=='region')].map(([key,label])=>({key,label}));
const bankImportColumns:SpColumn[] = [columns[0],aFormColumn,columns[1],...bankColumns].map(([key,label])=>({key,label}));
const leftOut=(filtered:number,problems:number)=>(filtered?` ${filtered.toLocaleString('en-IN')} left out by the filters.`:'')+(problems?` ${problems.toLocaleString('en-IN')} could not be read.`:'');
type PendingImport = {title:string;fileName:string;columns:SpColumn[];rows:SpRow[];problems:ImportProblem[];notes:string[];send:(indexes:number[])=>Promise<void>};
type Employee = Record<typeof columns[number][0] | typeof bankColumns[number][0] | 'aFormNo' | 'workingHours' | 'accommodation' | 'messPlan' | 'weeklyOff', string> & {id:string;source?:'joining'|'trial'};
type EmployeeRow = Employee & {salaryScheme?:string;skill?:string;monthlyGrossSalary?:number|null;fixedSalary?:number|null;sourceValues?:Record<string,string>};
type RegisterColumn = typeof columns[number];
type EditableColumn = Exclude<RegisterColumn,readonly ['region'|'site',string,number]>;
const editableColumns = columns.filter((column):column is EditableColumn=>column[0]!=='region'&&column[0]!=='site');
const employeeEditColumns = [editableColumns[0],aFormColumn,...editableColumns.slice(1),
  ['salaryScheme','Salary Scheme'],['skill','Skill'],['monthlyGrossSalary','Monthly Gross Salary'],['fixedSalary','Non-HPC Fixed Salary'],
  ['accountNo','Bank Account No'],['bankName','Bank Name'],['ifscCode','IFSC Code'],['branch','Branch']] as const;
type EditField = typeof employeeEditColumns[number][0] | 'siteCode' | 'leavingDate' | 'workingHours' | 'accommodation' | 'messPlan' | 'weeklyOff';
type EditValues = Record<string,string> & Record<EditField,string>;
type EmployeeEditSnapshot = {
  name:string;
  version:number;
  siteCode:string;
  fields:Partial<EditValues>;
  sourceColumns?:{key:string;label:string}[];
  sourceValues?:Record<string,string>;
  sites:{code:string;label:string}[];
  /** The joined employee this line is listed with (owner, 17 Dec 2026, "Option 1"): the joining form's details are saved there. */
  joined?:{code:string;status:string;version:number};
  /** Fields only the joining form's own screens change: field → why. */
  locked?:Record<string,string>;
  /** A joined employee with no Excel line (owner, 18 Dec 2026): the joining form is the only record. */
  source?:'joining';
};
/* What Edit saves on the joining form of a line listed with a joined employee (JOINED_WRITES, server/employee-master-register.mjs). */
const joinedWrites = new Set(['name','department','designation','category','reportingTo','contact','email','workingHours','aFormNo','bankName','ifscCode','branch','accountNo']);
type EmployeeDetails = {
  name:string;
  fields?:Partial<Employee>;
  sources:{label:string;fields:[string,string][]}[];
  source?:'joining';
  joined?:{code:string;status:string};
};
type Register = {
  rows:EmployeeRow[];sourceColumns?:{key:string;label:string}[];
  total:number;pageSize:number;sites:{code:string;label:string}[];canImport:boolean;
  /** Delete permanently (owner, 21 Dec 2026): only for the RHR who may delete; the OTP goes to the owners (EmployeeDelete.tsx). */
  canDelete?:boolean;
  /** Each Status of the site and search with its count (the chips); '-' is a line with none. */
  statuses?:{key:string;label:string;count:number}[];
};
type RegisterView='employees'|'bank';
const headerKey=(value:string)=>value.toLowerCase().replace(/[^a-z0-9]/g,'');
const bankHeaders:Record<string,'employeeId'|'aFormNo'|'name'|'bankName'|'ifscCode'|'accountNo'|'branch'>={employeeid:'employeeId',employeecode:'employeeId',empid:'employeeId',aformno:'aFormNo',aformnumber:'aFormNo',formano:'aFormNo',formanumber:'aFormNo',name:'name',employeename:'name',bankname:'bankName',nameofthebank:'bankName',nameofbank:'bankName',ifsccode:'ifscCode',ifsc:'ifscCode',accountno:'accountNo',accountnumber:'accountNo',bankaccountno:'accountNo',bankaccountnumber:'accountNo',acno:'accountNo',branch:'branch',branchname:'branch',bankbranch:'branch'};
async function readBankWorkbook(file:File){
  const {read,utils}=await import('xlsx'),book=read(await file.arrayBuffer(),{type:'array'}),rows:{employeeId:string;aFormNo:string;name:string;bankName:string;ifscCode:string;accountNo:string;branch:string}[]=[],problems:ImportProblem[]=[];
  for(const sheetName of book.SheetNames){const grid=utils.sheet_to_json<string[]>(book.Sheets[sheetName],{header:1,raw:false,defval:'',blankrows:false});if(!grid.length)continue;
    const first=grid.findIndex(row=>row.some(value=>String(value).trim()));if(first<0)continue;const keys=grid[first].map(value=>bankHeaders[headerKey(String(value))]);
    if(!keys.includes('employeeId'))throw new Error(`${sheetName} needs an EMPLOYEE ID column.`);
    for(let i=first+1;i<grid.length;i++){if(!grid[i].some(value=>String(value).trim()))continue;const row={employeeId:'',aFormNo:'',name:'',bankName:'',ifscCode:'',accountNo:'',branch:''};keys.forEach((key,column)=>{if(key)row[key]=String(grid[i][column]??'').trim();});if(!row.employeeId){problems.push({where:`${sheetName} row ${i+1}`,name:row.name,message:'Employee ID is required.'});continue;}rows.push(row);}
  }
  if(!rows.length&&!problems.length)throw new Error('The Bank Details workbook contains no employee rows.');return {rows,problems};
}

function useRegisterDialog() {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(()=>{
    const element = dialog.current!;
    if (typeof element.showModal === 'function') element.showModal();
    else element.open = true;
    return ()=>{if (typeof element.close === 'function') element.close();};
  },[]);
  return dialog;
}

/* Mess in Edit employee details (owner, 4 Dec 2026, on a Majri line: "why it is showing mess plan (jayant, dudhichua) …
   i am not getting mess plan 102.5"). A Mess Plan is used only at a mess-plan site (Jayant, Dudhichua); every other site
   takes its rule by Camp / Non-Camp and the salary scheme (Majri Non-Camp HPC = ₹102.5 a day). The dialog offers the box
   the line's site uses and says what the salary-details feed will deduct, with the server's own rule (messFor). */
const rateText=(rate:number|null,per:string)=>rate?`₹${rate} per ${per==='month'?'month (fixed)':'day'}`:'no deduction';
/* The Mess Master site of the line's site, also under another name of the same mine ("DUDHICHUA OB"; server messSiteMatch). */
export function messSiteOf(siteLabel:string){const name=messSiteMatch(messSiteName(siteLabel),DEFAULT_MESS_SITES.map(site=>site.site));return DEFAULT_MESS_SITES.find(site=>site.site===name)||null;}
export function messHint(siteLabel:string,values:{salaryScheme?:string;category?:string;accommodation?:string;messPlan?:string}){
  const site=messSiteOf(siteLabel);
  if(!site)return `${siteLabel||'This site'} is not on the Mess Master: no mess deduction.`;
  const scheme=salarySchemeCode(values.salaryScheme)||(!values.salaryScheme?.trim()&&categorySkill(values.category)?'HPC':'');
  if(!scheme)return `Set Salary Scheme to HPC or NON-HPC: ${site.site} deducts mess only for those.`;
  if(site.plans&&!values.messPlan)return `Choose a Mess Plan: ${site.site} deducts mess by plan.`;
  const duty=scheme==='HPC'?'HPC':'Fixed';
  if(!site.plans&&!values.accommodation){
    const rates=(['Camp','NonCamp'] as const).map(category=>{const rule=site.rules.find(r=>r.duty===duty&&r.category===category)||(duty==='Fixed'?site.rules.find(r=>r.duty==='Fixed'):undefined);
      return `${category==='Camp'?'Camp':'Non-Camp'} ${rule?rateText(rule.rate,rule.per):'no deduction'}`;});
    return `Choose Camp / Non-Camp: at ${site.site} (${scheme==='HPC'?'HPC':'NON-HPC'}) ${rates.join(', ')}.`;
  }
  const mess=messFor({'Salary Type':scheme==='HPC'?'HPC':'NON','Site / Project':site.site,'Accommodation Category':values.accommodation,'Mess Plan':values.messPlan},{sites:DEFAULT_MESS_SITES,plans:MESS_PLANS});
  if(!mess)return `This Mess Plan is no longer on the Mess Master: no mess deduction.`;
  return mess.messUnit==='none'?`No mess deduction (${mess.messRule}).`:`Mess deduction: ${rateText(mess.messAmount,mess.messUnit)} (${mess.messRule}).`;
}

function EmployeeEditDialog({employee,grant,onClose,onSaved}:{
  employee:Employee;grant:string;onClose:()=>void;onSaved:()=>void;
}) {
  const dialog = useRegisterDialog();
  const [snapshot,setSnapshot] = useState<EmployeeEditSnapshot>();
  const [values,setValues] = useState<EditValues>();
  const [original,setOriginal] = useState<EditValues>();
  const [error,setError] = useState('');
  const [saving,setSaving] = useState(false);
  const path = `employee-master-register/${employee.id}`;

  useEffect(()=>{
    let active = true;
    api<EmployeeEditSnapshot>(grant,`${path}?edit=1`).then(result=>{
      if (!active) return;
      if (!Number.isInteger(result.version) || !Array.isArray(result.sites) || !result.fields) {
        throw new Error('Editing is temporarily unavailable. Try again shortly.');
      }
      const initial = Object.fromEntries(employeeEditColumns.map(([key])=>[key,String(result.fields[key] ?? '')])) as EditValues;
      initial.name = result.name;
      initial.siteCode = result.siteCode;
      initial.leavingDate = result.fields.leavingDate ?? '';
      initial.workingHours = result.fields.workingHours ?? '';
      initial.accommodation = result.fields.accommodation ?? '';
      initial.messPlan = result.fields.messPlan ?? '';
      initial.weeklyOff = result.fields.weeklyOff ?? '';
      for(const {key} of result.sourceColumns??[])initial[`source:${key}`]=result.sourceValues?.[key]??'';
      setOriginal(initial);
      setValues(initial);
      setSnapshot(result);
    }).catch(error=>{if (active) setError(error.message);});
    return ()=>{active=false;};
  },[grant,path]);

  const changed=Object.entries(values??{}).filter(([key,value])=>value!==original?.[key]).map(([key,value])=>[key,value.trim()]);
  const changes=Object.fromEntries(changed.filter(([key])=>!key.startsWith('source:')));
  const sourceChanges=Object.fromEntries(changed.filter(([key])=>key.startsWith('source:')).map(([key,value])=>[key.slice(7),value]));
  const changeCount=Object.keys(changes).length+Object.keys(sourceChanges).length;
  const siteLabel=snapshot?.sites.find(site=>site.code===values?.siteCode)?.label??employee.site;
  const planSite=!!messSiteOf(siteLabel)?.plans;
  async function save(event:FormEvent) {
    event.preventDefault();
    if (!snapshot || saving || !changeCount) return;
    setSaving(true);
    setError('');
    try {
      await api(grant,path,'PATCH',{version:snapshot.version,...(snapshot.joined?{joinedVersion:snapshot.joined.version}:{}),changes,...(Object.keys(sourceChanges).length?{sourceChanges}:{})});
      onSaved();
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Unable to save employee details.');
      setSaving(false);
    }
  }

  return <dialog ref={dialog} className="modal hr-register-details" aria-labelledby="hr-register-edit-title"
    onCancel={event=>{event.preventDefault();if (!saving) onClose();}}>
    <div className="modal-heading">
      <h2 id="hr-register-edit-title">Edit employee details</h2>
      <button type="button" disabled={saving} onClick={onClose}>Cancel</button>
    </div>
    <p>{employee.name}</p>
    {snapshot?.joined && <p className="hint" role="note" aria-label="Joined through HR Pulse">
      Joined through HR Pulse (joining form {snapshot.joined.code}, {snapshot.joined.status}). What you change here is saved on the joining
      form, as Update Existing Employee saves it. A new Site / Office moves the employee at once and is kept as an approved
      Employee Transfer; Status is ACTIVE or LEFT. Only the Employee ID cannot be changed.
      {snapshot.source==='joining'&&' This employee has no Excel line, so there are no workbook columns here.'}
    </p>}
    {error && <p role="alert" className="error">{error}</p>}
    {!snapshot && !error && <p role="status">Loading employee details…</p>}
    {snapshot && values && <form onSubmit={save} aria-label="Employee details form">
      <div className="record-form">
        {employeeEditColumns.map(([key,label])=><label key={key} title={snapshot.locked?.[key]}>{label}{snapshot.joined&&joinedWrites.has(key)?' (joining form)':''}
          <input value={values[key]} maxLength={1000} required={key==='name'} disabled={saving||!!snapshot.locked?.[key]}
            onChange={event=>setValues({...values,[key]:event.target.value})}/>
          {snapshot.locked?.[key]&&<small className="hint">{snapshot.locked[key]}</small>}
        </label>)}
        <label>Working Hours{snapshot.joined?' (joining form)':''}
          <select value={values.workingHours} disabled={saving} onChange={event=>setValues({...values,workingHours:event.target.value})}>
            <option value="">Not set</option>
            {!workingHoursOptions().includes(values.workingHours) && values.workingHours && <option value={values.workingHours}>{values.workingHours}</option>}
            {workingHoursOptions().map(option=><option key={option} value={option}>{option}</option>)}
          </select>
        </label>
        <label>Weekly Off (C-off is earned for working it)
          <select value={values.weeklyOff} disabled={saving||!!snapshot.locked?.weeklyOff} title={snapshot.locked?.weeklyOff} onChange={event=>setValues({...values,weeklyOff:event.target.value})}>
            <option value="">Not set (offices: Sunday)</option>
            {WEEK_DAYS.map(day=><option key={day} value={day}>{day}</option>)}
          </select>
        </label>
        {(!planSite||values.accommodation)&&<label>Camp / Non-Camp (mess deduction){planSite&&' – not used at this site'}
          <select value={values.accommodation} disabled={saving||!!snapshot.locked?.accommodation} title={snapshot.locked?.accommodation} onChange={event=>setValues({...values,accommodation:event.target.value})}>
            <option value="">Not set (no mess)</option>
            <option value="Camp">Camp (Non-local)</option>
            <option value="NonCamp">Non-Camp (Local)</option>
          </select>
        </label>}
        {(planSite||values.messPlan)&&<label>Mess Plan{!planSite&&' – not used at this site'}
          <select value={values.messPlan} disabled={saving||!!snapshot.locked?.messPlan} title={snapshot.locked?.messPlan} onChange={event=>setValues({...values,messPlan:event.target.value})}>
            <option value="">Not set (no mess)</option>
            {values.messPlan && !MESS_PLANS.some(plan=>plan.id===values.messPlan) && <option value={values.messPlan}>{values.messPlan}</option>}
            {MESS_PLANS.map(plan=><option key={plan.id} value={plan.id}>{plan.id} · {plan.label}</option>)}
          </select>
        </label>}
        <p className="hint" role="status" aria-label="Mess deduction">{messHint(siteLabel,values)}</p>
        <label>Leaving date (when Status is LEFT)
          <input type="date" value={values.leavingDate} disabled={saving||!!snapshot.locked?.leavingDate} title={snapshot.locked?.leavingDate} onChange={event=>setValues({...values,leavingDate:event.target.value})}/>
        </label>
        <label>Site / Office
          <select value={values.siteCode} disabled={saving||!!snapshot.locked?.siteCode} title={snapshot.locked?.siteCode} onChange={event=>setValues({...values,siteCode:event.target.value})}>
            {!snapshot.sites.some(site=>site.code===snapshot.siteCode) &&
              <option value={snapshot.siteCode}>{employee.site||'Not set'}</option>}
            {siteChoices(snapshot.sites,site=>({value:site.code,name:site.label,code:site.code}),values.siteCode).filter(choice=>choice.value!==snapshot.siteCode||snapshot.sites.some(site=>site.code===snapshot.siteCode)).map(choice=><option key={choice.value} value={choice.value}>{choice.label}</option>)}
          </select>
        </label>
      </div>
      {!!snapshot.sourceColumns?.length&&<details open className="hr-register-source-edit">
        <summary>All additional Employee Master columns ({snapshot.sourceColumns.length})</summary>
        <p>The imported value is preserved for audit. Saving here makes the corrected value current in Employee Master and its Excel download.</p>
        <div className="record-form">{snapshot.sourceColumns.map(({key,label})=><label key={key}>{label}
          <input value={values[`source:${key}`]??''} maxLength={6000} disabled={saving}
            onChange={event=>setValues({...values,[`source:${key}`]:event.target.value})}/>
        </label>)}</div>
      </details>}
      <div className="form-actions">
        <button type="submit" className="primary" disabled={saving||!values.name.trim()||!changeCount}>
          {saving?'Saving…':'Save changes'}
        </button>
      </div>
    </form>}
  </dialog>;
}

function EmployeeDetailsDialog({employee,grant,onClose}:{employee:Employee;grant:string;onClose:()=>void}) {
  const dialog = useRegisterDialog();
  const [details,setDetails] = useState<EmployeeDetails>();
  const [error,setError] = useState('');
  const [retry,setRetry] = useState(0);

  useEffect(()=>{
    let active = true;
    setError('');
    api<EmployeeDetails>(grant,`employee-master-register/${employee.id}`).then(result=>{
      if (active) setDetails(result);
    }).catch(error=>{
      if (active) setError(error.message);
    });
    return ()=>{active=false;};
  },[grant,employee.id,retry]);

  return <dialog
    ref={dialog}
    className="modal hr-register-details"
    aria-labelledby="hr-register-details-title"
    onCancel={event=>{event.preventDefault();onClose();}}
  >
    <div className="modal-heading">
      <h2 id="hr-register-details-title">{employee.name}</h2>
      <button type="button" onClick={onClose}>Close details</button>
    </div>
    <p>{[employee.employeeId,employee.site].filter(Boolean).join(' · ')}</p>
    {error && <>
      <p role="alert" className="error">{error}</p>
      <button type="button" onClick={()=>setRetry(attempt=>attempt+1)}>Retry</button>
    </>}
    {!details && !error && <p role="status">Loading employee details…</p>}
    {details?.joined && <p className="hint" role="note">Joined through HR Pulse (joining form {details.joined.code}, {details.joined.status}): the current details are the joining form's, with this line's where the form has none. The workbook rows below are as imported.</p>}
    {details?.fields && <details open>
      <summary>Current employee details</summary>
      <dl>{editableColumns.map(([key,label])=><div key={key}><dt>{label}</dt>
        <dd>{details.fields?.[key] || '—'}</dd></div>)}</dl>
    </details>}
    {details?.sources.length===0 && <p>{details.source==='joining'?'Joined through HR Pulse. The full record is under Corporate / HO or OB / COAL › Update Existing Employee.':'No workbook details are available for this entry.'}</p>}
    {details?.sources.map((source,index)=><details key={index} open={!details.fields&&index===0}>
      <summary>{source.label}</summary>
      <dl>{source.fields.map(([label,value],index)=><div key={index}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
    </details>)}
  </dialog>;
}

/* The register's look (owner, 16 Dec 2026: "rebuild this employee master nicely"; shown the clickable preview, "Yes,
   build it"): one header with Import ▾ · Actions ▾ · Print/Export ▾, status chips with their counts, slim section
   tabs, one filter row, a table whose Employee ID stays put while every other column scrolls,
   and numbered pages. Every import, edit, view and export works as before. The three Excel imports stay mounted (their
   file inputs and dialogs) and Import ▾ opens their file pickers. */
type ImportChoice = {label:string;input:string;note:string};
const pageNumbers=(page:number,pages:number)=>{
  const shown=new Set([1,pages,page-1,page,page+1].filter(value=>value>=1&&value<=pages));
  const list=[...shown].sort((a,b)=>a-b),out:(number|'…')[]=[];
  list.forEach((value,index)=>{if(index&&value-list[index-1]>1)out.push('…');out.push(value);});
  return out;
};
const initials=(name:string)=>name.trim().split(/\s+/).filter(Boolean).slice(0,2).map(word=>word[0]).join('').toUpperCase();
/** The chip tone of a Status: working, waiting, gone or other. */
export function statusTone(status:string){
  const value=status.trim().toUpperCase();
  if(!value)return 'none';
  if(/^(ACTIVE|WORKING|CONFIRMED|APPROVED)$/.test(value))return 'ok';
  if(/AUTHORI[SZ]ED/.test(value))return 'info';
  if(/^(LEFT|EXITED|TERMINATED|ABSCONDED|INACTIVE|RESIGNED|REMOVED)/.test(value))return 'off';
  if(/PENDING|TRIAL|PROBATION|HOLD|UNDER/.test(value))return 'warn';
  return 'other';
}

export default function EmployeeMasterRegister({grant}:{grant:string}) {
  const [view,setView]=useState<RegisterView>('employees');
  const [employeeSection,setEmployeeSection]=useState(employeeUpdateSections[0].name);
  const [assetMode,setAssetMode]=useState<'page'|'with'>('page');
  const assetsOpen=view==='employees'&&employeeSection===ASSETS_SECTION;
  const [data,setData] = useState<Register>();
  const [site,setSite] = useState('');
  const [search,setSearch] = useState('');
  const [query,setQuery] = useState('');
  const [status,setStatus] = useState('');
  const [page,setPage] = useState(1);
  /* Column filters (owner, 22 Dec 2026: "make the column filter work on all pages of employee master"): kept by the
     column's own key. While one is on, every line of the site, search and status is read and filtered here. */
  const [colFilters,setColFilters] = useState<SpFilter[]>([]);
  const [everyRows,setEveryRows] = useState<EmployeeRow[]>();
  const everyCache = useRef<{key:string;at:number;promise:Promise<EmployeeRow[]>}>(undefined);
  const filtering = activeFilters(colFilters).length>0;
  // With a column filter on, the pages are cut here: the server's page is not asked again.
  const serverPage = useRef(page);
  if(!filtering)serverPage.current=page;
  const askPage = serverPage.current;
  const [revision,setRevision] = useState(0);
  const [selected,setSelected] = useState<{employee:Employee;mode:'view'|'edit'}>();
  const dialogButton = useRef<HTMLButtonElement>(null);
  const [loading,setLoading] = useState(true);
  const [importing,setImporting] = useState(false);
  const [preview,setPreview] = useState<PendingImport>();
  /* Delete permanently: the ticked lines (kept from page to page, emptied when the site, search or status changes), the
     box that is open, and the OTP requests of this login that still wait. */
  const [ticked,setTicked] = useState<Map<string,Employee>>(new Map());
  const [deleting,setDeleting] = useState<{ids:string[];batch?:DeleteBatch}>();
  const [waitingDeletes,setWaitingDeletes] = useState<DeleteBatch[]>([]);
  const [exporting,setExporting] = useState(false);
  const [error,setError] = useState('');
  const [message,setMessage] = useState('');
  const [importOpen,setImportOpen] = useState(false);
  const importInputs = useRef<HTMLDivElement>(null);
  const importMenu = useRef<HTMLDivElement>(null);

  useEffect(()=>{
    let active = true;
    setLoading(true);
    setError('');
    setSelected(undefined);
    const params = new URLSearchParams({site,search:query,page:String(askPage)});
    if (status) params.set('status',status);
    api<Register>(grant,`employee-master-register?${params}`).then(result=>{
      if (active) setData(result);
    }).catch(error=>{
      if (active) {
        setData(undefined);
        setError(error.message);
      }
    }).finally(()=>{
      if (active) setLoading(false);
    });
    return ()=>{active=false;};
  },[grant,site,query,status,askPage,revision]);

  // Nobody hidden by a filter is deleted: the ticks go when the site, search, status or view changes.
  useEffect(()=>{setTicked(new Map());},[site,query,status,view,colFilters]);
  const canDelete=Boolean(data?.canDelete);
  useEffect(()=>{
    if(!canDelete)return;
    let active=true;
    api<{batches:DeleteBatch[]}>(grant,'employee-delete').then(out=>{if(active)setWaitingDeletes(out.batches||[]);}).catch(()=>{if(active)setWaitingDeletes([]);});
    return ()=>{active=false;};
  },[grant,canDelete,revision]);

  useEffect(()=>{
    if(!importOpen)return;
    const close=(event:Event)=>{if(event instanceof KeyboardEvent?event.key==='Escape':!importMenu.current?.contains(event.target as Node))setImportOpen(false);};
    document.addEventListener('mousedown',close);document.addEventListener('keydown',close);
    return ()=>{document.removeEventListener('mousedown',close);document.removeEventListener('keydown',close);};
  },[importOpen]);

  /* Import with filter (owner, 1 Dec 2026): the file is read, then shown in ImportPreview; nothing is saved until HR
     chooses Import there, and only the lines shown and ticked are sent. */
  async function importData(file:File) {
    setImporting(true);
    setError('');
    setMessage('');
    try {
      if(view==='bank'){
        if(!/\.xlsx?$/i.test(file.name))throw new Error('Choose a Bank Details Excel file.');
        const {rows,problems}=await readBankWorkbook(file);
        setPreview({title:'Bank Details',fileName:file.name,columns:bankImportColumns,rows,problems,notes:[],
          async send(indexes){
            const result=await api<{updated:number}>(grant,'employee-master-bank-details','POST',{rows:indexes.map(index=>rows[index])});
            setMessage(`${result.updated.toLocaleString('en-IN')} employee bank detail${result.updated===1?'':'s'} updated.`+leftOut(rows.length-indexes.length,problems.length));
            setRevision(value=>value+1);
          }});
        return;
      }
      let skipped = 0;
      let lines:Record<string,unknown>[] = [];
      let problems:ImportProblem[] = [];
      if (/\.xlsx?$/i.test(file.name)) {
        const {employeeWorkbook} = await import('./employeeWorkbook');
        // identity=1: only the fields a line is told apart by. Every field of every line ran past the server's time
        // limit and showed "Unable to complete the request" (owner, 12 Dec 2026).
        const existing = await api<{complete:boolean;rows:Employee[]}>(grant,'employee-master-register?export=1&joined=0&identity=1');
        if (!existing.complete || !data) throw new Error('Could not verify the current register. Please retry.');
        const parsed = await employeeWorkbook(await file.arrayBuffer(),data.sites,columns,existing.rows);
        skipped = parsed.skipped;
        problems = parsed.problems;
        lines = parsed.rows;
        if (!lines.length && !problems.length) {
          setMessage(`0 entries added. ${skipped.toLocaleString('en-IN')} already imported.`);
          return;
        }
      } else {
        const payload = JSON.parse(await file.text());
        if (payload.format !== 'hr-employee-master-v1' || !Array.isArray(payload.rows) || !payload.rows.length) {
          throw new Error('Choose a prepared HR employee import file.');
        }
        lines = payload.rows;
      }
      const siteLabel=(line:Record<string,unknown>)=>data?.sites.find(entry=>entry.code===line.siteCode)?.label||String(line.site??'');
      setPreview({title:'Employee Master',fileName:file.name,columns:employeeImportColumns,problems,
        rows:lines.map(line=>Object.fromEntries(employeeImportColumns.map(({key})=>[key,key==='site'?siteLabel(line):String(line[key]??'')]))),
        notes:[skipped?`${skipped.toLocaleString('en-IN')} line${skipped===1?' is':'s are'} already in Employee Master and left out.`:''],
        async send(indexes){
          const result = await api<{inserted:number;alreadyImported:number;numberOnAnotherLine?:number}>(grant,'employee-master-register','POST',{format:'hr-employee-master-v1',rows:indexes.map(index=>lines[index])});
          // One number on one line: a line whose Employee ID another line already holds is not added (server/employee-number.mjs).
          const held = result.numberOnAnotherLine || 0;
          setMessage(`${result.inserted.toLocaleString('en-IN')} entries added. ${(result.alreadyImported+skipped).toLocaleString('en-IN')} already imported.`+(held?` ${held.toLocaleString('en-IN')} not added: the Employee ID is already on another line.`:'')+leftOut(lines.length-indexes.length,problems.length));
          setPage(1);
          setRevision(value=>value+1);
        }});
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Unable to import employee data.');
    } finally {
      setImporting(false);
    }
  }

  const listParams=(extra:Record<string,string>)=>{const params=new URLSearchParams({site,search:query,...extra});if(status)params.set('status',status);return params;};
  const cellValue=(row:EmployeeRow,key:string)=>key.startsWith('source:')?row.sourceValues?.[key.slice(7)]??'':String((row as Record<string,unknown>)[key]??'');
  const passes=(row:EmployeeRow)=>colFilters.every(filter=>matchesFilter({[filter.key]:cellValue(row,filter.key)},filter));
  /** Every line of the site, search and status, for the column filters; kept two minutes, read again after a save. */
  function readEvery() {
    const key=`${listParams({})}|${revision}`,kept=everyCache.current;
    if(kept&&kept.key===key&&Date.now()-kept.at<120000)return kept.promise;
    const promise=api<{complete:boolean;rows:EmployeeRow[]}>(grant,`employee-master-register?${listParams({export:'1'})}`).then(({complete,rows})=>{
      if(!complete)throw new Error('The full employee list is temporarily unavailable. Try again shortly.');
      return rows;
    });
    everyCache.current={key,at:Date.now(),promise};
    promise.catch(()=>{if(everyCache.current?.promise===promise)everyCache.current=undefined;});
    return promise;
  }
  // The column filters go when what they were chosen from changes: the site, search, status, view or section.
  useEffect(()=>{setColFilters(current=>current.length?[]:current);},[site,query,status,view,employeeSection]);
  useEffect(()=>{
    setEveryRows(undefined);
    if(!filtering)return;
    let active=true;
    readEvery().then(rows=>{if(active)setEveryRows(rows);}).catch(error=>{if(active){setError(error instanceof Error?error.message:'The full employee list could not be read.');setColFilters([]);}});
    return ()=>{active=false;};
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[filtering,grant,site,query,status,revision]);
  /** Every line matching the site, search, status and column filters (the export read), for Print/Export and Smart Print. */
  async function readAllEmployees() {
    const read = await api<{complete:boolean;rows:EmployeeRow[]}>(grant,`employee-master-register?${listParams({export:'1'})}`);
    if (!read.complete) throw new Error('The full employee list is temporarily unavailable. Try again shortly.');
    const rows=read.rows.filter(passes);
    if (!rows.length) throw new Error('No employees match the current selection.');
    return {columns:printColumns,rows:rows.map(row=>Object.fromEntries(printColumns.map(({key})=>[key,cellValue(row,key)])))};
  }

  /** The open section's columns (owner, 3 Dec 2026: Salary Details downloads Salary Details, not every section), or with
      all=true the register's own layout of every column (Import Excel reads it back). */
  async function exportEmployees(all=false) {
    setError('');
    setExporting(true);
    try {
      const {complete,rows:every,sourceColumns=[]} = await api<{complete:boolean;rows:EmployeeRow[];sourceColumns?:{key:string;label:string}[]}>(grant,`employee-master-register?${listParams({export:'1'})}`);
      if (!complete) throw new Error('The full employee export is temporarily unavailable. Try again shortly.');
      const rows=every.filter(passes);
      if (!rows.length) throw new Error('No employees match the current selection.');
      const sourceWidth=(label:string)=>Math.min(Math.max(label.length+2,14),38);
      const activeColumns=view==='bank'
        ? bankReportColumns.map(([key,header,width])=>({key,header,width}))
        : !all ? sectionExportColumns(sourceColumns.filter(column=>sectionForSource(column.label)===employeeSection)).map(({key,label,width})=>({key,header:label,width:width??sourceWidth(label)}))
        : [
          ...employeeTableColumns.map(([key,header,width])=>({key,header,width})),
          ...sourceColumns.map(({key,label})=>({key:`source:${key}`,header:label,width:sourceWidth(label)})),
        ];
      const {regionEmployeeExcel} = await import('./regionEmployeeExcel');
      const workbook = await regionEmployeeExcel(
        activeColumns.map(({header,width})=>({header,width})),
        rows.map(row=>activeColumns.map(({key})=>cellValue(row,key))),
        view==='bank'?'Bank Details':all?'Employee Master Report':employeeSection,
      );
      downloadBlob(view==='bank'?'bank-details.xlsx':all?'hr-employee-master.xlsx':`hr-employee-master-${sectionSlug}.xlsx`,workbook);
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Unable to download employee data.');
    } finally {
      setExporting(false);
    }
  }

  function searchEmployees(event:FormEvent) {
    event.preventDefault();
    setPage(1);
    setQuery(search.trim());
  }

  function clearFilters() {
    setSearch('');setQuery('');setSite('');setStatus('');setPage(1);setColFilters([]);
  }

  function closeDetails() {
    setSelected(undefined);
    requestAnimationFrame(()=>dialogButton.current?.focus({preventScroll:true}));
  }

  function chooseImport(input:string) {
    setImportOpen(false);
    importInputs.current?.querySelector<HTMLInputElement>(`input[type="file"][aria-label="${input}"]`)?.click();
  }

  const pageSize = data?.pageSize ?? 50;
  const first = (page-1)*pageSize;
  const found = filtering&&everyRows ? everyRows.filter(passes) : undefined;
  const total = found ? found.length : data?.total ?? 0;
  const pages = Math.max(1,Math.ceil(total/pageSize));
  const sectionFixedKeys:Record<string,Set<string>>={
    'Joining & Personal Details':new Set(['employeeId','aFormNo','name','contact','email','status']),
    'Job & Posting Details':new Set(['region','site','department','designation','category','reportingTo','workingHours','weeklyOff']),
    'Salary Details':new Set(['salaryScheme','skill','monthlyGrossSalary','fixedSalary','accommodation','messPlan']),
    'Bank Details':new Set(['accountNo','bankName','ifscCode','branch']),
  };
  const identityKeys=new Set(['employeeId','name']);
  const activeColumns=view==='bank'?bankReportColumns:employeeTableColumns.filter(([key])=>identityKeys.has(key)||sectionFixedKeys[employeeSection]?.has(key));
  const sectionForSource=(label:string)=>employeeUpdateSections.find(section=>section.columns.some(header=>headerKey(header)===headerKey(label)))?.name;
  // Only the fields explicitly present in the matching Update Existing Employee section belong on screen. Legacy and
  // workbook-only columns remain available in Edit and the complete Excel export, but no longer crowd Personal Details.
  const sourceColumns=view==='employees'?data?.sourceColumns?.filter(column=>sectionForSource(column.label)===employeeSection):undefined;
  const canDownload = !loading && !importing && !exporting && Boolean(data?.total);
  const sectionSlug = employeeSection.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
  const reportTitle = view==='bank'?'Bank Details':`Employee Master – ${employeeSection}`;
  const siteName = data?.sites.find(entry=>entry.code===site)?.label||'All sites';
  const statusChosen = data?.statuses?.find(entry=>entry.key===status);
  /* Print/Export follows the open section (owner, 3 Dec 2026): Employee ID, Name and Site / Office, then that section's
     columns as the tab shows them, then its workbook columns. "Download all sections (Excel)" keeps the whole register. */
  function sectionExportColumns(sectionSources:{key:string;label:string}[]=[]) {
    const keys=new Set(['employeeId','name','site',...(sectionFixedKeys[employeeSection]??[])]);
    return [...employeeTableColumns.filter(([key])=>keys.has(key)).map(([key,label,width])=>({key:key as string,label:label as string,width:width as number|undefined})),
      ...sectionSources.map(({key,label})=>({key:'source:'+key,label,width:undefined as number|undefined}))];
  }
  // Bank details print only from the Bank Details view, as the register's PDF always did.
  const printColumns = view==='bank'?bankReportColumns.map(([key,label])=>({key,label})):sectionExportColumns(sourceColumns).map(({key,label})=>({key,label}));
  /* One-click heading sorting (owner, 30 Nov 2026, sorting audit): the lines of the page on screen only. Download, Smart
     Print and Import keep the register's own order and layout; Serial No counts the lines as shown. */
  const {sorted,sort,onSort} = useTableSort(found ?? data?.rows ?? [],(row,key)=>key.startsWith('source:')?row.sourceValues?.[key.slice(7)]:(row as Record<string,unknown>)[key]);
  // With a column filter on, the sort runs over every line found and the page is cut from it.
  const shownRows = found ? sorted.slice(first,first+pageSize) : sorted;
  const filterColumns = [...activeColumns.map(([key,label])=>({key:key as string,label:label as string})),...(sourceColumns??[]).map(({key,label})=>({key:'source:'+key,label}))];
  const importChoices:ImportChoice[] = view==='bank'
    ? [{label:'Bank Details from Excel',input:'Import Bank Details Excel',note:'Matched by Employee ID. Check the lines before they are saved.'}]
    : [
      {label:'Add employees from Excel',input:'Import HR employee data',note:'New lines only. Filter and tick the lines before they are saved.'},
      {label:'Update working hours',input:'Update Working Hours from Excel',note:'Working Hours of each Employee ID, checked before applying.'},
      {label:'Update details from Excel',input:'Update Employee Master from Excel',note:'Personal, Job, Salary and Bank columns, matched by Employee ID.'},
      ...(employeeSection==='Salary Details'?[{label:'Import Salary Details',input:'Import Salary Details from Excel',note:'This tab’s Excel read back: only the salary columns change.'}]:[]),
      ...(employeeSection==='Bank Details'?[{label:'Import Bank Details',input:'Import Bank Details from Excel',note:'This tab’s Excel read back: only the bank columns change.'}]:[]),
    ];
  const importBusy = importing||loading;
  const done = (text:string)=>{setError('');setMessage(text);setRevision(value=>value+1);};
  const columnKind = (key:string)=>/^(employeeId|aFormNo|contact|accountNo|ifscCode|monthlyGrossSalary|fixedSalary)$/.test(key)?' em-num':'';
  // The tick boxes of Delete permanently: on Employee Master's own lines, never on a trial line or the Assets section.
  const tickable=canDelete&&view==='employees'&&!assetsOpen;
  const pageTickable=tickable?shownRows.filter(row=>row.source!=='trial'):[];
  // The table's own column keys (c0, c1 …) for the column filter panel: after the tick box and Serial No.
  const domKeys=filterColumns.map(column=>column.key),domFirst=(tickable?1:0)+1;
  const domOf=(key:string)=>{const at=domKeys.indexOf(key);return at<0?'':`c${domFirst+at}`;};
  useEffect(()=>{
    setColumnSource('employee-master',{
      filters:colFilters.flatMap(filter=>domOf(filter.key)?[{...filter,key:domOf(filter.key)}]:[]),
      rows:()=>readEvery().then(rows=>rows.map(row=>Object.fromEntries(domKeys.map(key=>[domOf(key),cellValue(row,key)])))),
      put:next=>{setPage(1);setColFilters(next.flatMap(filter=>{const key=domKeys[Number(filter.key.slice(1))-domFirst];return key?[{...filter,key}]:[];}));},
    });
  });
  useEffect(()=>{window.dispatchEvent(new Event(COLUMN_FILTER_EVENT));},[colFilters,everyRows]);
  useEffect(()=>()=>setColumnSource('employee-master',null),[]);
  const allTicked=pageTickable.length>0&&pageTickable.every(row=>ticked.has(row.id));
  const tick=(rows:Employee[],on:boolean)=>setTicked(old=>{const next=new Map(old);for(const row of rows)on?next.set(row.id,row):next.delete(row.id);return next;});
  const shownValue = (value:unknown)=>value===null||value===undefined||String(value).trim()===''?<span className="em-empty">—</span>:String(value);

  return <section className="data-card employee-report em-page" aria-labelledby="employee-master-register-title">
    {/* Not a <header>: caliber-theme.css paints every header in .main as the 72 px top bar (owner, 16 Dec 2026). */}
    <div className="em-head">
      <div className="em-title">
        <p className="em-crumb">HRMS <span aria-hidden="true">›</span> <b>{view==='bank'?'Bank Details':'Employee Master'}</b></p>
        <h2 id="employee-master-register-title">{view==='bank'?'Bank Details':'Employee Master'}</h2>
        {data && <p className="em-sub">{total.toLocaleString('en-IN')} employee entries · {siteName}{query&&` · “${query}”`}{statusChosen&&` · ${statusChosen.label}`}</p>}
      </div>
      <div className="em-tools">
        {data?.canImport && <div className="em-import" ref={importMenu}>
          <button type="button" className="em-btn" aria-haspopup="menu" aria-expanded={importOpen} disabled={importBusy} onClick={()=>setImportOpen(open=>!open)}>
            <Upload aria-hidden="true"/><span>{importing?'Importing…':'Import'}</span><ChevronDown aria-hidden="true" className="em-chev"/>
          </button>
          {importOpen && <div className="em-menu" role="menu" aria-label="Import from Excel">
            {importChoices.map(choice=><button key={choice.input} type="button" role="menuitem" onClick={()=>chooseImport(choice.input)}>
              <FileSpreadsheet aria-hidden="true"/><span><b>{choice.label}</b><small>{choice.note}</small></span>
            </button>)}
          </div>}
        </div>}
        {/* Pulse's action buttons (owner, 1 Dec 2026): Actions ▾ and Print/Export ▾ over every line that matches the site,
            search and status, not only the page on screen. Download as Excel keeps the register's own layout, which
            Import Excel reads. The Assets section has its own Print/Export: one line per asset (EmployeeMasterAssets). */}
        {!assetsOpen&&<SmartPrintToolbar key={view==='bank'?view:sectionSlug} title={reportTitle} subtitle={[siteName,query&&`Search “${query}”`,statusChosen&&`Status ${statusChosen.label}`,...activeFilters(colFilters).map(filter=>describeFilter(filter,filterColumns))].filter(Boolean).join(' · ')}
          list={view==='bank'?'employee-master-bank':`employee-master-${sectionSlug}`} columns={printColumns} read={readAllEmployees} disabled={!canDownload} excel={()=>exportEmployees()}
          accent={EMPLOYEE_MASTER_ACCENT}
          moreExcel={view==='employees'?{label:'Download all sections (Excel)',run:()=>exportEmployees(true)}:undefined}/>}
      </div>
    </div>

    {/* The imports' own file inputs and dialogs: hidden here, opened from Import ▾. Their messages show in this place. */}
    {data?.canImport && <div className="em-import-inputs" ref={importInputs}>
      <label className="file-label">Import Excel
        <input aria-label={view==='bank'?'Import Bank Details Excel':'Import HR employee data'} type="file" accept={view==='bank'?'.xlsx,.xls':'.xlsx,.xls,.json'} disabled={importBusy} onChange={event=>{
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file) void importData(file);
        }}/>
      </label>
      {view==='employees'&&<WorkingHoursImport grant={grant} siteCode={site} sites={data.sites} disabled={importBusy} onDone={done}/>}
      {view==='employees'&&<EmployeeMasterUpdateImport grant={grant} siteCode={site} sites={data.sites} disabled={importBusy} onDone={done}/>}
      {/* Import Salary Details (owner, 3 Dec 2026): on the Salary Details tab, reads back that tab's Excel. */}
      {view==='employees'&&employeeSection==='Salary Details'&&<EmployeeMasterUpdateImport section="salary" grant={grant} siteCode={site} sites={data.sites} disabled={importBusy} onDone={done}/>}
      {view==='employees'&&employeeSection==='Bank Details'&&<EmployeeMasterUpdateImport section="bank" grant={grant} siteCode={site} sites={data.sites} disabled={importBusy} onDone={done}/>}
    </div>}

    {!!data?.statuses?.length && <div className="em-chips" role="group" aria-label="Filter by status">
      <button type="button" className={`em-chip${status?'':' on'}`} aria-pressed={!status} onClick={()=>{setStatus('');setPage(1);}}>All</button>
      {data.statuses.map(entry=><button type="button" key={entry.key} className={`em-chip tone-${statusTone(entry.key==='-'?'':entry.label)}${status===entry.key?' on':''}`}
        aria-pressed={status===entry.key} onClick={()=>{setStatus(status===entry.key?'':entry.key);setPage(1);}}>
        <i aria-hidden="true"/>{entry.label}<b>{entry.count.toLocaleString('en-IN')}</b>
      </button>)}
    </div>}

    <div className="em-nav">
      <div className="em-seg" aria-label="Employee Master reports">
        <button type="button" className={view==='employees'?'selected':''} aria-pressed={view==='employees'} onClick={()=>{setView('employees');setMessage('');setError('');}}>Employee Master</button>
        <button type="button" className={view==='bank'?'selected':''} aria-pressed={view==='bank'} onClick={()=>{setView('bank');setMessage('');setError('');}}>Bank Details</button>
      </div>
      {view==='employees'&&<div className="em-tabs" aria-label="Employee Master detail sections">
        {employeeUpdateSections.map((section,index)=><button type="button" key={section.name} className={employeeSection===section.name?'active':''}
          aria-pressed={employeeSection===section.name} onClick={()=>setEmployeeSection(section.name)}><i>{index+1}</i><span>{section.name}</span></button>)}
        {/* Assets (owner, 15 Dec 2026): laptop, desktop, mobile and the rest given to the employee. Employee Master only,
            not a section of Update Existing Employee. */}
        <button type="button" className={assetsOpen?'active':''} aria-pressed={assetsOpen} onClick={()=>setEmployeeSection(ASSETS_SECTION)}><i>{employeeUpdateSections.length+1}</i><span>{ASSETS_SECTION}</span></button>
      </div>}
    </div>

    {data && <form className="em-filters" onSubmit={searchEmployees}>
      <label className="em-field em-site"><MapPin aria-hidden="true"/><span className="sr-only">Site</span>
        <select value={site} onChange={event=>{setPage(1);setSite(event.target.value);}}>
          <option value="">All sites</option>{siteChoices(data.sites,entry=>({value:entry.code,name:entry.label,code:entry.code}),site).map(choice=><option key={choice.value} value={choice.value}>{choice.label}</option>)}
        </select>
      </label>
      <label className="em-field em-search"><Search aria-hidden="true"/><span className="sr-only">{view==='bank'?'Employee ID or name':'Name, employee ID, department or designation'}</span>
        <input data-smart-search type="search" value={search} placeholder={view==='bank'?'Search employee ID or name':'Search name, employee ID, department or designation'} onChange={event=>setSearch(event.target.value)}/>
      </label>
      <button type="submit" className="em-btn primary">Search</button>
      {(site||query||search||status)&&<button type="button" className="em-link" onClick={clearFilters}>Clear</button>}
      {!assetsOpen&&!!total&&<span className="em-count">Showing <b>{(first+1).toLocaleString('en-IN')}–{Math.min(first+pageSize,total).toLocaleString('en-IN')}</b> of <b>{total.toLocaleString('en-IN')}</b></span>}
    </form>}
    {canDelete&&view==='employees'&&waitingDeletes.map(batch=><p key={batch.id} role="status" className="em-note warn"><span><KeyRound aria-hidden="true"/> A delete OTP is waiting: {batch.rows.length} {batch.rows.length===1?'employee':'employees'} ({batch.rows.slice(0,3).map(row=>row.code||row.name).join(', ')}{batch.rows.length>3?'…':''}), sent to {batch.sentTo.join(' / ')}.</span>
      <button type="button" className="em-link" onClick={()=>setDeleting({ids:[],batch})}>Enter OTP</button></p>)}
    {tickable&&ticked.size>0&&<p role="status" className="em-note warn" aria-label="Ticked to delete"><span><b>{ticked.size}</b> ticked{[...ticked.values()].some(row=>!shownRows.some(shown=>shown.id===row.id))?' (some on other pages)':''}</span>
      <span className="em-note-actions"><button type="button" className="em-btn danger-solid" onClick={()=>setDeleting({ids:[...ticked.keys()]})}><Trash2 aria-hidden="true"/>Delete {ticked.size} permanently</button>
      <button type="button" className="em-link" onClick={()=>setTicked(new Map())}>Clear ticks</button></span></p>}
    {filtering&&!assetsOpen&&<p role="status" className="em-note ok" aria-label="Column filters"><span>Column filter over every page: {activeFilters(colFilters).map(filter=>describeFilter(filter,filterColumns)).join(' · ')}{found?` · ${found.length.toLocaleString('en-IN')} found`:' · reading every employee…'}</span>
      <button type="button" className="em-link" onClick={()=>{setColFilters([]);setPage(1);}}>Clear column filters</button></p>}
    {message && <p role="status" className="em-note ok">{message}<button type="button" aria-label="Dismiss" onClick={()=>setMessage('')}><X aria-hidden="true"/></button></p>}
    {error && <p role="alert" className="error em-note bad">{error}</p>}
    <div className="em-body">
    {loading || importing ? <p role="status" className="em-loading">{importing?'Importing employee data…':'Loading employees…'}</p>
      : data && (shownRows.length||(assetsOpen&&assetMode==='with') ? <>
      {assetsOpen ? <EmployeeMasterAssets grant={grant} rows={data.rows} first={first} mode={assetMode} onMode={setAssetMode} siteCode={site}
        siteLabel={data.sites.find(entry=>entry.code===site)?.label||''} query={query}/>
      : <div className="em-table-wrap" role="region" aria-label="HR employee list" tabIndex={0}>
        <table className="em-table" data-smart-print="manual" data-column-source="employee-master">
          <thead><tr>
            {tickable&&<th scope="col" className="em-tick"><input type="checkbox" aria-label="Tick every employee on this page" checked={allTicked} disabled={!pageTickable.length} onChange={event=>tick(pageTickable,event.target.checked)}/></th>}
            <th scope="col">Serial No</th>
            {activeColumns.map(([key,label])=><SortableHeader key={key} scope="col" className={key==='employeeId'?'em-pin em-pin-id':undefined} label={label.toUpperCase()} sortKey={key} sort={sort} onSort={onSort}/>)}
            {sourceColumns?.map(({key,label})=><SortableHeader key={key} scope="col" label={label.toUpperCase()} sortKey={'source:'+key} sort={sort} onSort={onSort}/>)}
            {view==='employees'&&<th scope="col">ACTIONS</th>}
          </tr></thead>
          <tbody>{shownRows.map((row,index)=><tr key={row.id} className={ticked.has(row.id)?'em-ticked':undefined}>
            {tickable&&<td className="em-tick">{row.source!=='trial'&&<input type="checkbox" aria-label={`Tick ${row.name} to delete`} checked={ticked.has(row.id)} onChange={event=>tick([row],event.target.checked)}/>}</td>}
            <td className="em-serial">{first+index+1}</td>
            {activeColumns.map(([key])=>key==='name'
              ? <td key={key}><span className="em-who"><span className="em-avatar" aria-hidden="true">{initials(row.name)}</span>
                <span><b>{row.name}</b>{view==='employees'&&employeeSection!=='Job & Posting Details'&&[row.designation,row.site].some(Boolean)&&<small>{[row.designation,row.site].filter(Boolean).join(' · ')}</small>}</span></span></td>
              : key==='status'&&row.status
              ? <td key={key}><span className={`em-status tone-${statusTone(row.status)}`}><i aria-hidden="true"/>{row.status}</span></td>
              : <td key={key} className={(key==='employeeId'?'em-pin em-pin-id em-id':'')+columnKind(key)}>{shownValue(row[key])}</td>)}
            {sourceColumns?.map(({key})=><td key={key}>{shownValue(row.sourceValues?.[key])}</td>)}
            {view==='employees'&&<td className="row-actions">
              {row.source!=='trial'&&<button type="button" aria-label={`View details for ${row.name}`} onClick={event=>{
                dialogButton.current = event.currentTarget;
                setSelected({employee:row,mode:'view'});
              }}>View</button>}
              <button type="button" className="em-edit" aria-label={`Edit details for ${row.name}`} onClick={event=>{
                dialogButton.current = event.currentTarget;
                setSelected({employee:row,mode:'edit'});
              }}>Edit</button>
              {tickable&&row.source!=='trial'&&<button type="button" className="em-delete" aria-label={`Delete ${row.name} permanently`} onClick={event=>{
                dialogButton.current = event.currentTarget;
                setDeleting({ids:[row.id]});
              }}>Delete</button>}
            </td>}
          </tr>)}</tbody>
        </table>
      </div>}
      {!(assetsOpen&&assetMode==='with')&&<div className="em-pager" aria-label="Employee pages">
        <span>{pageSize} per page · page {page.toLocaleString('en-IN')} of {pages.toLocaleString('en-IN')}</span>
        <span className="em-pages">
          <button type="button" aria-label="Previous" disabled={page===1} onClick={()=>setPage(page-1)}><ChevronLeft aria-hidden="true"/></button>
          {pageNumbers(page,pages).map((value,index)=>value==='…'?<span key={`gap-${index}`} aria-hidden="true">…</span>
            :<button type="button" key={value} className={value===page?'on':''} aria-current={value===page?'page':undefined} aria-label={`Page ${value}`} onClick={()=>setPage(value)}>{value.toLocaleString('en-IN')}</button>)}
          <button type="button" aria-label="Next" disabled={first+pageSize>=total} onClick={()=>setPage(page+1)}><ChevronRight aria-hidden="true"/></button>
        </span>
      </div>}
    </> : <div className="em-nothing"><p>No employees match the current selection.</p>{(site||query||status||filtering)&&<button type="button" className="em-link" onClick={clearFilters}>Clear the filters</button>}</div>)}
    </div>
    {preview && <ImportPreview title={preview.title} fileName={preview.fileName} columns={preview.columns} rows={preview.rows} problems={preview.problems} notes={preview.notes}
      onImport={async indexes=>{await preview.send(indexes);setPreview(undefined);}} onClose={()=>setPreview(undefined)}/>}
    {selected?.mode==='view' && <EmployeeDetailsDialog key={selected.employee.id} employee={selected.employee} grant={grant} onClose={closeDetails}/>}
    {selected?.mode==='edit' && <EmployeeEditDialog key={selected.employee.id} employee={selected.employee} grant={grant} onClose={closeDetails}
      onSaved={()=>{
        closeDetails();
        setMessage('Employee details saved.');
        setRevision(value=>value+1);
      }}/>}
    {deleting && <EmployeeDelete key={deleting.batch?.id||deleting.ids.join(',')} grant={grant} ids={deleting.ids} batch={deleting.batch}
      onClose={()=>{setDeleting(undefined);setRevision(value=>value+1);}}
      onDone={(text,deleted)=>{
        setDeleting(undefined);
        if(deleted)setTicked(new Map());
        setError('');setMessage(text);
        setRevision(value=>value+1);
      }}/>}
  </section>;
}
