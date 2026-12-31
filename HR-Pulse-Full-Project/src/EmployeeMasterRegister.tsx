import {useEffect, useRef, useState, type FormEvent} from 'react';
import {ChevronLeft,ChevronRight,KeyRound,MapPin,Search,Trash2,X} from 'lucide-react';
import {api, downloadBlob} from './api';
import SmartPrintToolbar from './smartPrint/SmartPrintToolbar';
import {activeFilters,describeFilter,matchesFilter,type SpFilter} from './smartPrint/smartPrintModel';
import {COLUMN_FILTER_EVENT,setColumnSource} from './smartPrint/columnFilter';
import WorkingHoursImport from './WorkingHoursImport';
import EmployeeMasterImport from './EmployeeMasterImport';
import EmployeeMasterExport,{type ExportScope,type ExportTab} from './EmployeeMasterExport';
import {SortableHeader,useTableSort} from './sorting/SortableHeader';
import {employeeUpdateSections} from './employeeUpdateSections';
import {STATUTORY_TAB} from '../server/employee-master-columns.mjs';
import {SECOND_BANK_FIELDS} from '../server/employee-master-update-sheet.mjs';
import {siteChoices} from './offeredSites';
import EmployeeMasterAssets,{ASSETS_SECTION} from './EmployeeMasterAssets';
import EmployeeDelete,{type DeleteBatch} from './EmployeeDelete';
import EmployeeView,{type ViewBlock} from './EmployeeView';
import BankAccounts from './BankAccounts';
import BankUpdates,{type BankTab} from './BankUpdates';
import {ConsentCell,useConsents} from './LicenceConsent';
import './employee-master.css';

/** Employee Master's purple, also on its PDF, print and Excel headings (owner, 16 Dec 2026). */
export const EMPLOYEE_MASTER_ACCENT = '#522E90';

const columns = [
  ['employeeId','Employee ID',18], ['name','Name',28], ['region','Region',12], ['site','Site / Office',27],
  ['department','Department',24], ['designation','Designation',29], ['category','Category',18],
  ['reportingTo','Reporting to',25], ['contact','Contact',19], ['email','Email',36], ['status','Status',16],
] as const;
/* The automatic Employee Status (26 Dec 2026: "add employee status column in Employee Master also"): Working, Leave from the 31st day
   absent in a row, Inactive from 90, as Serial No. 1 and the employee form show it. Shown only: no file and no Edit changes it. */
const employeeStatusColumn = ['employeeStatus','Employee Status',20] as const;
const bankColumns = [
  ['bankName','Bank Name',28],['ifscCode','IFSC Code',18],['accountNo','Account No',22],['branch','Branch',28],
] as const;
const aFormColumn = ['aFormNo','A-Form No',18] as const;
/* The number of bank accounts on record for the person (owner, 30 Dec 2026): the Bank accounts list, and the bank on record when the
   list does not hold it yet. Shown only, on Bank Details; the Bank accounts button of the line opens them. */
const bankAccountsColumn = ['bankAccounts','Bank accounts',16] as const;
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
const registerColumns = [columns[0],aFormColumn,...columns.slice(1),employeeStatusColumn,workingHoursColumn,weeklyOffColumn,accommodationColumn,messPlanColumn] as const;
const employeeTableColumns = [
  ...registerColumns,['salaryScheme','Salary Scheme',22],['skill','Skill',18],
  ['monthlyGrossSalary','Monthly Gross Salary',22],['fixedSalary','Non-HPC Fixed Salary',23],
  ['accountNo','Bank Account No',22],bankColumns[0],bankColumns[1],bankColumns[3],bankAccountsColumn,
] as const;
type Employee = Record<typeof columns[number][0] | typeof bankColumns[number][0] | 'aFormNo' | 'workingHours' | 'accommodation' | 'messPlan' | 'weeklyOff' | 'employeeStatus' | 'bankAccounts', string> & {separation?:{no:string;status:string;exitDate:string;words:string};id:string;source?:'joining'|'trial'};
type EmployeeRow = Employee & {salaryScheme?:string;skill?:string;monthlyGrossSalary?:number|null;fixedSalary?:number|null;sourceValues?:Record<string,string>;
  /** How many different values the line holds for a merged column (two workbooks, two Aadhaar numbers): HR keeps one in Edit. */
  sourceMulti?:Record<string,number>};
/** A workbook column; tab: the tab of a merged column (server/employee-master-columns.mjs). */
type SourceColumn = {key:string;label:string;tab?:string};
type Register = {
  rows:EmployeeRow[];sourceColumns?:SourceColumn[];
  total:number;pageSize:number;sites:{code:string;label:string}[];canImport:boolean;
  /** Delete permanently (owner, 21 Dec 2026): only for the RHR who may delete; the OTP goes to the owners (EmployeeDelete.tsx). */
  canDelete?:boolean;
  /** False when the automatic Employee Status was not read in time: the column then says "Not read". */
  employeeStatusRead?:boolean;
  bankAccountsRead?:boolean;
  /** Each Status of the site and search with its count (the chips); '-' is a line with none. */
  statuses?:{key:string;label:string;count:number}[];
  /** The two Employee Status chips, Leave and Inactive, with their counts; absent when the status was not read. */
  employeeStatuses?:{key:string;label:string;count:number}[];
};
const headerKey=(value:string)=>value.toLowerCase().replace(/[^a-z0-9]/g,'');
/* The tabs (owner, 23 Dec 2026, Employee-Master-Rebuild-Preview.html): the sections of Update Existing Employee, with
   Statutory & Licence after Bank Details, then Assets, then every imported column that has no place of its own. */
const BANK_TAB='Bank Details';
const DOCUMENTS_TAB='Document Checklist';
export const employeeMasterTabs=[...employeeUpdateSections.flatMap(section=>section.name===BANK_TAB?[section.name,STATUTORY_TAB]:[section.name]),ASSETS_SECTION];


/* The register's look (owner, 16 Dec 2026: "rebuild this employee master nicely"; shown the clickable preview, "Yes,
   build it"): one header with Import ▾ · Actions ▾ · Print/Export ▾, status chips with their counts, slim section
   tabs, one filter row, a table whose Employee ID stays put while every other column scrolls,
   and numbered pages. Every import, edit, view and export works as before. The three Excel imports stay mounted (their
   file inputs and dialogs) and Import ▾ opens their file pickers. */
const pageNumbers=(page:number,pages:number)=>{
  const shown=new Set([1,pages,page-1,page,page+1].filter(value=>value>=1&&value<=pages));
  const list=[...shown].sort((a,b)=>a-b),out:(number|'…')[]=[];
  list.forEach((value,index)=>{if(index&&value-list[index-1]>1)out.push('…');out.push(value);});
  return out;
};
const initials=(name:string)=>name.trim().split(/\s+/).filter(Boolean).slice(0,2).map(word=>word[0]).join('').toUpperCase();
/** The chip tone of a Status: working, waiting, gone or other. */
/** The colour of the automatic Employee Status: the badge colours of the Status column. */
const employeeStatusTone=(words:string)=>statusTone(words.startsWith('Inactive')?'LEFT':words.startsWith('Leave')?'TRIAL':words==='Working'?'ACTIVE':'');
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
  const [employeeSection,setEmployeeSection]=useState(employeeUpdateSections[0].name);
  const [assetMode,setAssetMode]=useState<'page'|'with'>('page');
  const assetsOpen=employeeSection===ASSETS_SECTION;
  /* Filled counts (preview point 7): how many of the lines found have each column of the tab filled; asked for, since
     it reads every line. A click on a column lists the employees where it is blank. */
  const [filled,setFilled]=useState<{counts:Record<string,number>;total:number}>();
  const [counting,setCounting]=useState(false);
  const [hideEmpty,setHideEmpty]=useState(false);
  const [data,setData] = useState<Register>();
  const [site,setSite] = useState('');
  const [search,setSearch] = useState('');
  const [query,setQuery] = useState('');
  const [status,setStatus] = useState('');
  /* The Employee Status chip pressed (26 Dec 2026: "add Leave / Inactive chip in Employee Master also"): Leave or Inactive, beside the Status chips. */
  const [away,setAway] = useState('');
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
  const [selected,setSelected] = useState<Employee>();
  const dialogButton = useRef<HTMLButtonElement>(null);
  const [loading,setLoading] = useState(true);
  /* The one Import and the one Export (owner, 23 Dec 2026, Import-Export preview): a file the Import read as the sites'
     hour-wise sheet is handed to its own reader; the Export window is open or not. */
  const [hourFile,setHourFile] = useState<File>();
  const [exportOpen,setExportOpen] = useState(false);
  /* Delete permanently: the ticked lines (kept from page to page, emptied when the site, search or status changes), the
     box that is open, and the OTP requests of this login that still wait. */
  const [ticked,setTicked] = useState<Map<string,Employee>>(new Map());
  const [deleting,setDeleting] = useState<{ids:string[];batch?:DeleteBatch}>();
  const [banking,setBanking] = useState<Pick<Employee,'id'|'name'>>();
  const [updatesOpen,setUpdatesOpen] = useState<BankTab|''>('');
  const [waitingDeletes,setWaitingDeletes] = useState<DeleteBatch[]>([]);
  const [exporting,setExporting] = useState(false);
  const [error,setError] = useState('');
  const [message,setMessage] = useState('');

  useEffect(()=>{
    let active = true;
    setLoading(true);
    setError('');
    setSelected(undefined);
    const params = new URLSearchParams({site,search:query,page:String(askPage)});
    if (status) params.set('status',status);
    if (away) params.set('employeeStatus',away);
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
  },[grant,site,query,status,away,askPage,revision]);

  // Nobody hidden by a filter is deleted: the ticks go when the site, search, status or view changes.
  useEffect(()=>{setTicked(new Map());},[site,query,status,away,colFilters]);
  const canDelete=Boolean(data?.canDelete);
  useEffect(()=>{
    if(!canDelete)return;
    let active=true;
    api<{batches:DeleteBatch[]}>(grant,'employee-delete').then(out=>{if(active)setWaitingDeletes(out.batches||[]);}).catch(()=>{if(active)setWaitingDeletes([]);});
    return ()=>{active=false;};
  },[grant,canDelete,revision]);

  const listParams=(extra:Record<string,string>)=>{const params=new URLSearchParams({site,search:query,...extra});if(status)params.set('status',status);if(away)params.set('employeeStatus',away);return params;};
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
  useEffect(()=>{setColFilters(current=>current.length?[]:current);},[site,query,status,away,employeeSection]);
  useEffect(()=>{setFilled(undefined);},[site,query,status,away,employeeSection,colFilters,revision]);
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

  /** Employee Master's one Excel layout (employeeMasterSheet.ts): every column, tab by tab in the page's order. blank:
      the headings only, to fill in; else the lines as filtered, to correct and
      upload again. The Document Checklist holds uploaded documents, not typed values, and is in neither. */
  async function downloadSheet(blank:boolean) {
    setError('');
    setExporting(true);
    try {
      const rows=blank?[]:(await readEvery()).filter(passes);
      if (!blank&&!rows.length) throw new Error('No employees match the current selection.');
      const {employeeMasterSheet} = await import('./employeeMasterSheet');
      /* The file Import reads also carries the second bank account's four columns (30 Dec 2026), after the bank's own: blank here, since
         the accounts are kept under Bank accounts; filled in, the account is added there as Inactive. */
      const tabs=exportTabs.filter(tab=>tab.name!==DOCUMENTS_TAB).map(tab=>tab.name==='Bank Details'?{...tab,columns:[...tab.columns,...SECOND_BANK_FIELDS.map(([key,label])=>({key,label}))]}:tab);
      downloadBlob(blank?'Employee-Master-blank-format.xlsx':'hr-employee-master.xlsx',
        await employeeMasterSheet(blank?'Employee Master blank format':'Employee Master Report',exportIdentity,tabs,rows,(row,key)=>cellValue(row as EmployeeRow,key)));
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

  const pageSize = data?.pageSize ?? 50;
  const first = (page-1)*pageSize;
  const found = filtering&&everyRows ? everyRows.filter(passes) : undefined;
  const total = found ? found.length : data?.total ?? 0;
  const pages = Math.max(1,Math.ceil(total/pageSize));
  const sectionFixedKeys:Record<string,Set<string>>={
    'Joining & Personal Details':new Set(['employeeId','aFormNo','name','contact','email','status','employeeStatus']),
    'Job & Posting Details':new Set(['region','site','department','designation','category','reportingTo','workingHours','weeklyOff']),
    'Salary Details':new Set(['salaryScheme','skill','monthlyGrossSalary','fixedSalary','accommodation','messPlan']),
    'Bank Details':new Set(['aFormNo','accountNo','bankName','ifscCode','branch','bankAccounts']),
  };
  const identityKeys=new Set(['employeeId','name']);
  const activeColumns=employeeTableColumns.filter(([key])=>identityKeys.has(key)||sectionFixedKeys[employeeSection]?.has(key));
  const sectionForSource=(label:string)=>employeeUpdateSections.find(section=>section.columns.some(header=>headerKey(header)===headerKey(label)))?.name;
  /* The tab of a workbook column: a merged column's own tab, else the section of Update Existing Employee that names
     it. Unassigned headings stay out of the list, View and downloads. */
  const tabOf=(column:SourceColumn)=>column.tab??sectionForSource(column.label);
  const tabSourceColumns=data?.sourceColumns?.filter(column=>tabOf(column)===employeeSection);
  const emptyColumns=filled?(tabSourceColumns??[]).filter(column=>!filled.counts['source:'+column.key]):[];
  /* Statutory & Licence: the signed licence check consent of each driver and operator (owner, 23 Dec 2026). */
  const consentOpen=employeeSection==='Statutory & Licence';
  const {marks:consentMarks,set:setConsent}=useConsents(grant,consentOpen,revision);
  const consentShown=Boolean(consentOpen&&consentMarks);
  const sourceColumns=hideEmpty&&filled?tabSourceColumns?.filter(column=>filled.counts['source:'+column.key]):tabSourceColumns;
  const canDownload = !loading && !exporting && Boolean(data?.total);
  const sectionSlug = employeeSection.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
  const reportTitle = `Employee Master – ${employeeSection}`;
  const siteName = data?.sites.find(entry=>entry.code===site)?.label||'All sites';
  const picked = data?.statuses?.find(entry=>entry.key===status);
  // The chips pressed, as the count line and the print name them: the Status chip, then the Employee Status chip.
  const statusChosen = picked||away ? {label:[picked?.label,away&&`Employee Status ${away}`].filter(Boolean).join(' · '),print:[picked&&`Status ${picked.label}`,away&&`Employee Status ${away}`].filter(Boolean).join(' · ')} : undefined;
  /* Print/Export follows the open section (owner, 3 Dec 2026): Employee ID, Name and Site / Office, then that section's
     columns as the tab shows them, then its workbook columns. "Download all sections (Excel)" keeps the whole register. */
  function sectionExportColumns(sectionSources:{key:string;label:string}[]=[]) {
    const keys=new Set(['employeeId','name','site',...(sectionFixedKeys[employeeSection]??[])]);
    return [...employeeTableColumns.filter(([key])=>keys.has(key)).map(([key,label,width])=>({key:key as string,label:label as string,width:width as number|undefined})),
      ...sectionSources.map(({key,label})=>({key:'source:'+key,label,width:undefined as number|undefined}))];
  }
  const printColumns = sectionExportColumns(sourceColumns).map(({key,label})=>({key,label}));
  /* One-click heading sorting (owner, 30 Nov 2026, sorting audit): the lines of the page on screen only. Download, Smart
     Print and Import keep the register's own order and layout; Serial No counts the lines as shown. */
  const {sorted,sort,onSort} = useTableSort(found ?? data?.rows ?? [],(row,key)=>key.startsWith('source:')?row.sourceValues?.[key.slice(7)]:(row as Record<string,unknown>)[key]);
  // With a column filter on, the sort runs over every line found and the page is cut from it.
  const shownRows = found ? sorted.slice(first,first+pageSize) : sorted;
  const filterColumns = [...activeColumns.map(([key,label])=>({key:key as string,label:label as string})),...(sourceColumns??[]).map(({key,label})=>({key:'source:'+key,label}))];
  /** How many of the lines found have each column of the open tab filled. */
  async function countFilled() {
    setCounting(true);setError('');
    try {
      const rows=(await readEvery()).filter(passes),keys=[...activeColumns.map(([key])=>key as string),...(tabSourceColumns??[]).map(column=>'source:'+column.key)];
      setFilled({total:rows.length,counts:Object.fromEntries(keys.map(key=>[key,rows.filter(row=>cellValue(row,key).trim()).length]))});
    } catch (error) { setError(error instanceof Error?error.message:'The full employee list could not be read.'); }
    finally { setCounting(false); }
  }
  const importBusy = loading;
  /* The Export window: Employee ID, Name and Site on every file; each tab with its own columns (the fixed ones as the
     tab shows them, then its workbook columns); the employees as filtered now, all of my sites, or the ticked lines. */
  const exportColumn=([key,label,width]:readonly [string,string,number])=>({key,label,width});
  const exportIdentity=employeeTableColumns.filter(([key])=>['employeeId','name','site'].includes(key)).map(exportColumn);
  const exportTabs:ExportTab[]=employeeMasterTabs.filter(name=>name!==ASSETS_SECTION).map(name=>({name,columns:[
    ...employeeTableColumns.filter(([key])=>sectionFixedKeys[name]?.has(key)).map(exportColumn),
    ...(data?.sourceColumns??[]).filter(column=>tabOf(column)===name).map(({key,label})=>({key:'source:'+key,label}))]}));
  const narrowed=Boolean(site||query||status||away||colFilters.length);
  const readSites=()=>api<{complete:boolean;rows:EmployeeRow[]}>(grant,'employee-master-register?export=1').then(({complete,rows})=>{
    if(!complete)throw new Error('The full employee list is temporarily unavailable. Try again shortly.');
    return rows;
  });
  const exportScopes:ExportScope[]=[
    {key:'filtered',label:narrowed?`As filtered now: ${total.toLocaleString('en-IN')} employees`:`Every employee of my sites: ${total.toLocaleString('en-IN')}`,
      note:narrowed?[siteName,query&&`Search “${query}”`,statusChosen?.print,...activeFilters(colFilters).map(filter=>describeFilter(filter,filterColumns))].filter(Boolean).join(' · '):undefined,
      read:()=>readEvery().then(rows=>rows.filter(passes))},
    ...(narrowed?[{key:'all',label:'Every employee of my sites',read:readSites}]:[]),
    ...(ticked.size?[{key:'ticked',label:`Only the ticked lines: ${ticked.size.toLocaleString('en-IN')}`,read:()=>(narrowed?readSites():readEvery()).then(rows=>rows.filter(row=>ticked.has(row.id)))}]:[]),
  ];
  const done = (text:string)=>{setError('');setMessage(text);setRevision(value=>value+1);};
  const columnKind = (key:string)=>/^(employeeId|aFormNo|contact|accountNo|ifscCode|monthlyGrossSalary|fixedSalary|bankAccounts)$/.test(key)?' em-num':'';
  // The tick boxes of Delete permanently: on Employee Master's own lines, never on a trial line or the Assets section.
  const tickable=canDelete&&!assetsOpen;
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
  /* View details, block wise (owner, 23 Dec 2026): the blocks are the tabs, and each detail is this line's own value
     in the list, so View and the list cannot differ. */
  const viewBlocks=(row:EmployeeRow):ViewBlock[]=>employeeMasterTabs.map(name=>name===ASSETS_SECTION?{name,items:[],assets:true}:{name,items:[
    ...employeeTableColumns.filter(([key])=>sectionFixedKeys[name]?.has(key)).map(([key,label])=>({key:key as string,label:label as string,value:cellValue(row,key).trim()})),
    ...(data?.sourceColumns??[]).filter(column=>tabOf(column)===name).map(({key,label})=>({key:'source:'+key,label,value:cellValue(row,'source:'+key).trim(),multi:row.sourceMulti?.[key]})),
  ]});
  const shownValue = (value:unknown)=>value===null||value===undefined||String(value).trim()===''?<span className="em-empty">—</span>:String(value);

  return <section className="data-card employee-report em-page" aria-labelledby="employee-master-register-title">
    {/* Not a <header>: caliber-theme.css paints every header in .main as the 72 px top bar (owner, 16 Dec 2026). */}
    <div className="em-head">
      <div className="em-title">
        <p className="em-crumb">HRMS <span aria-hidden="true">›</span> <b>Employee Master</b></p>
        <h2 id="employee-master-register-title">Employee Master</h2>
        {data && <p className="em-sub">{total.toLocaleString('en-IN')} employee entries · {siteName}{query&&` · “${query}”`}{statusChosen&&` · ${statusChosen.label}`}</p>}
      </div>
      <div className="em-tools">
        {data?.canImport && <EmployeeMasterImport grant={grant} siteCode={site} sites={data.sites} disabled={importBusy} onDone={done}
          onHourWise={file=>{setError('');setMessage('Read as an hour-wise sheet: only the Working Hours of each Employee ID are read.');setHourFile(file);}}
          onCurrent={canDownload?()=>void downloadSheet(false):undefined} onBlank={data.sourceColumns?()=>void downloadSheet(true):undefined}/>}
        {/* Pulse's action buttons (owner, 1 Dec 2026): Actions ▾ and Print/Export ▾ over every line that matches the site,
            search and status, not only the page on screen. Download as Excel keeps the register's own layout, which
            Import Excel reads. The Assets section has its own Print/Export: one line per asset (EmployeeMasterAssets). */}
        {!assetsOpen&&<SmartPrintToolbar key={sectionSlug} title={reportTitle} subtitle={[siteName,query&&`Search “${query}”`,statusChosen?.print,...activeFilters(colFilters).map(filter=>describeFilter(filter,filterColumns))].filter(Boolean).join(' · ')}
          list={`employee-master-${sectionSlug}`} columns={printColumns} read={readAllEmployees} disabled={!canDownload}
          accent={EMPLOYEE_MASTER_ACCENT} onExport={()=>setExportOpen(true)}/>}
      </div>
    </div>

    {/* The hour-wise reader's own dialog and messages: opened by the Import when the file is the sites' hour-wise sheet. */}
    {data?.canImport && <div className="em-import-inputs">
      <WorkingHoursImport grant={grant} siteCode={site} sites={data.sites} disabled={importBusy} onDone={done} pick={hourFile}/>
    </div>}

    {!!data?.statuses?.length && <div className="em-chips" role="group" aria-label="Filter by status">
      <button type="button" className={`em-chip${status||away?'':' on'}`} aria-pressed={!status&&!away} onClick={()=>{setStatus('');setAway('');setPage(1);}}>All</button>
      {data.statuses.map(entry=><button type="button" key={entry.key} className={`em-chip tone-${statusTone(entry.key==='-'?'':entry.label)}${status===entry.key?' on':''}`}
        aria-pressed={status===entry.key} onClick={()=>{setStatus(status===entry.key?'':entry.key);setPage(1);}}>
        <i aria-hidden="true"/>{entry.label}<b>{entry.count.toLocaleString('en-IN')}</b>
      </button>)}
      {data.employeeStatuses?.map(entry=><button type="button" key={'away:'+entry.key} className={`em-chip tone-${entry.key==='Inactive'?'off':'warn'}${away===entry.key?' on':''}`}
        title={entry.key==='Inactive'?'Automatic: absent 90 days or more in a row':'Automatic: absent 31 days or more in a row'}
        aria-pressed={away===entry.key} onClick={()=>{setAway(away===entry.key?'':entry.key);setPage(1);}}>
        <i aria-hidden="true"/>{entry.label}<b>{entry.count.toLocaleString('en-IN')}</b>
      </button>)}
    </div>}

    <div className="em-nav">
      {/* One Bank Details (preview point 3): the Employee Master / Bank Details switch is gone; Bank Details is a tab. */}
      <div className="em-tabs" aria-label="Employee Master detail sections">
        {employeeMasterTabs.map((name,index)=><button type="button" key={name} className={employeeSection===name?'active':''}
          aria-pressed={employeeSection===name} onClick={()=>setEmployeeSection(name)}><i>{index+1}</i><span>{name}</span></button>)}
      </div>
    </div>

    {data && <form className="em-filters" onSubmit={searchEmployees}>
      <label className="em-field em-site"><MapPin aria-hidden="true"/><span className="sr-only">Site</span>
        <select value={site} onChange={event=>{setPage(1);setSite(event.target.value);}}>
          <option value="">All sites</option>{siteChoices(data.sites,entry=>({value:entry.code,name:entry.label,code:entry.code}),site).map(choice=><option key={choice.value} value={choice.value}>{choice.label}</option>)}
        </select>
      </label>
      <label className="em-field em-search"><Search aria-hidden="true"/><span className="sr-only">Name, employee ID, department or designation</span>
        <input data-smart-search type="search" value={search} placeholder="Search name, employee ID, department or designation" onChange={event=>setSearch(event.target.value)}/>
      </label>
      <button type="submit" className="em-btn primary">Search</button>
      {(site||query||search||status)&&<button type="button" className="em-link" onClick={clearFilters}>Clear</button>}
      {employeeSection===BANK_TAB&&<button type="button" className="em-link" onClick={()=>setUpdatesOpen('waiting')}>Bank waiting list</button>}
      {employeeSection===BANK_TAB&&<button type="button" className="em-link" onClick={()=>setUpdatesOpen('check')}>Salary check</button>}
      {employeeSection===BANK_TAB&&<button type="button" className="em-link" onClick={()=>setUpdatesOpen('report')}>Bank update report</button>}
      {!assetsOpen&&!!total&&!filled&&<button type="button" className="em-link" disabled={counting} onClick={()=>void countFilled()}>{counting?'Counting…':'Count filled'}</button>}
      {!assetsOpen&&!!total&&<span className="em-count">Showing <b>{(first+1).toLocaleString('en-IN')}–{Math.min(first+pageSize,total).toLocaleString('en-IN')}</b> of <b>{total.toLocaleString('en-IN')}</b></span>}
    </form>}
    {data?.bankAccountsRead===false&&employeeSection===BANK_TAB&&<p role="status" aria-label="Bank accounts count" className="em-note warn"><span>The number of bank accounts could not be read just now, so its column says "Not read". Open the page again in a minute.</span></p>}
    {data?.employeeStatusRead===false&&employeeSection==='Joining & Personal Details'&&<p role="status" aria-label="Employee Status" className="em-note warn"><span>The Employee Status was not read in time, so its column says "Not read". It is being read now: open the page again in a minute.</span></p>}
    {canDelete&&waitingDeletes.map(batch=><p key={batch.id} role="status" className="em-note warn"><span><KeyRound aria-hidden="true"/> A delete OTP is waiting: {batch.rows.length} {batch.rows.length===1?'employee':'employees'} ({batch.rows.slice(0,3).map(row=>row.code||row.name).join(', ')}{batch.rows.length>3?'…':''}), sent to {batch.sentTo.join(' / ')}.</span>
      <button type="button" className="em-link" onClick={()=>setDeleting({ids:[],batch})}>Enter OTP</button></p>)}
    {tickable&&ticked.size>0&&<p role="status" className="em-note warn" aria-label="Ticked to delete"><span><b>{ticked.size}</b> ticked{[...ticked.values()].some(row=>!shownRows.some(shown=>shown.id===row.id))?' (some on other pages)':''}</span>
      <span className="em-note-actions"><button type="button" className="em-btn danger-solid" onClick={()=>setDeleting({ids:[...ticked.keys()]})}><Trash2 aria-hidden="true"/>Delete {ticked.size} permanently</button>
      <button type="button" className="em-link" onClick={()=>setTicked(new Map())}>Clear ticks</button></span></p>}
    {filtering&&!assetsOpen&&<p role="status" className="em-note ok" aria-label="Column filters"><span>Column filter over every page: {activeFilters(colFilters).map(filter=>describeFilter(filter,filterColumns)).join(' · ')}{found?` · ${found.length.toLocaleString('en-IN')} found`:' · reading every employee…'}</span>
      <button type="button" className="em-link" onClick={()=>{setColFilters([]);setPage(1);}}>Clear column filters</button></p>}
    {filled&&!assetsOpen&&<div className="em-filled" role="group" aria-label="Filled of the lines found">
      <span>Filled, of <b>{filled.total.toLocaleString('en-IN')}</b> {filled.total===1?'line':'lines'}:</span>
      {filterColumns.filter(column=>!identityKeys.has(column.key)).map(column=>{const count=filled.counts[column.key]??0,blank=filled.total-count;
        return <button type="button" key={column.key} className={blank?count?'part':'none':'full'} disabled={!blank} title={blank?`List the ${blank.toLocaleString('en-IN')} where ${column.label} is blank`:'Filled on every line'}
          onClick={()=>{setPage(1);setColFilters(current=>[...current.filter(filter=>filter.key!==column.key),{key:column.key,op:'empty'}]);}}>{column.label} <b>{count.toLocaleString('en-IN')}</b></button>;})}
      {emptyColumns.length>0&&<label><input type="checkbox" checked={hideEmpty} onChange={event=>setHideEmpty(event.target.checked)}/> Hide {emptyColumns.length} empty {emptyColumns.length===1?'column':'columns'}</label>}
      <button type="button" className="em-link" onClick={()=>setFilled(undefined)}>Close</button>
    </div>}
    {message && <p role="status" className="em-note ok">{message}<button type="button" aria-label="Dismiss" onClick={()=>setMessage('')}><X aria-hidden="true"/></button></p>}
    {error && <p role="alert" className="error em-note bad">{error}</p>}
    <div className="em-body">
    {loading ? <p role="status" className="em-loading">Loading employees…</p>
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
            {consentShown&&<th scope="col" data-smart-print-skip>DL CHECK CONSENT</th>}
            <th scope="col" className="em-pin em-pin-end">ACTIONS</th>
          </tr></thead>
          <tbody>{shownRows.map((row,index)=><tr key={row.id} className={[ticked.has(row.id)?'em-ticked':'',row.separation?`em-sep sep-${row.separation.status}`:''].filter(Boolean).join(' ')||undefined}>
            {tickable&&<td className="em-tick">{row.source!=='trial'&&<input type="checkbox" aria-label={`Tick ${row.name} to delete`} checked={ticked.has(row.id)} onChange={event=>tick([row],event.target.checked)}/>}</td>}
            <td className="em-serial">{first+index+1}</td>
            {activeColumns.map(([key])=>key==='name'
              ? <td key={key}><span className="em-who"><span className="em-avatar" aria-hidden="true">{initials(row.name)}</span>
                <span><b>{row.name}</b>{employeeSection!=='Job & Posting Details'&&[row.designation,row.site].some(Boolean)&&<small>{[row.designation,row.site].filter(Boolean).join(' · ')}</small>}{row.separation&&<em className="em-sepmark" title={`Employee Separation ${row.separation.no}`}>{row.separation.words}</em>}</span></span></td>
              : key==='status'&&row.status
              ? <td key={key}><span className={`em-status tone-${statusTone(row.status)}`}><i aria-hidden="true"/>{row.status}</span></td>
              : key==='employeeStatus'&&row.employeeStatus
              ? <td key={key}><span className={`em-status tone-${employeeStatusTone(row.employeeStatus)}`} title="Automatic: absent 31 days or more in a row is Leave, 90 days or more is Inactive. Shown only."><i aria-hidden="true"/>{row.employeeStatus}</span></td>
              : <td key={key} className={(key==='employeeId'?'em-pin em-pin-id em-id':'')+columnKind(key)}>{shownValue(row[key])}</td>)}
            {sourceColumns?.map(({key})=><td key={key}>{shownValue(row.sourceValues?.[key])}{row.sourceMulti?.[key]&&<span className="em-multi" title="This line holds more than one value for this detail. Review the values before requesting a correction.">{row.sourceMulti[key]} values</span>}</td>)}
            {consentShown&&(consentMarks?.drivers.has(row.id)?<ConsentCell grant={grant} person={row.id} name={row.name} consent={consentMarks.consents[row.id]} onSaved={consent=>setConsent(row.id,consent)}/>:<td className="lc-cell"><span className="lc-none">Not a driver or operator</span></td>)}
            <td className="row-actions em-pin em-pin-end">
              {row.source!=='trial'&&<button type="button" aria-label={`View details for ${row.name}`} onClick={event=>{
                dialogButton.current = event.currentTarget;
                setSelected(row);
              }}>View</button>}
              {/* Bank accounts (30 Dec 2026): several accounts, one Active for salary; opened on the Bank Details tab. */}
              {employeeSection===BANK_TAB&&row.source!=='trial'&&<button type="button" className="em-bank" aria-label={`Bank accounts of ${row.name}`} onClick={event=>{
                dialogButton.current = event.currentTarget;
                setBanking(row);
              }}>Bank accounts</button>}
              <button type="button" className="em-edit" aria-label={`Edit details for ${row.name}`} disabled title="Use HR Analytics with RHR OTP">Edit</button>
              {tickable&&row.source!=='trial'&&<button type="button" className="em-delete" aria-label={`Delete ${row.name} permanently`} onClick={event=>{
                dialogButton.current = event.currentTarget;
                setDeleting({ids:[row.id]});
              }}>Delete</button>}
            </td>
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
    {exportOpen && data && <EmployeeMasterExport title="Employee Master" accent={EMPLOYEE_MASTER_ACCENT} identity={exportIdentity} tabs={exportTabs} openTab={employeeSection} scopes={exportScopes}
      value={(row,key)=>cellValue(row as EmployeeRow,key)} onClose={()=>setExportOpen(false)}/>}
    {selected && <EmployeeView key={selected.id} employee={selected} blocks={viewBlocks(selected)}
      tone={statusTone(selected.status||'')} accent={EMPLOYEE_MASTER_ACCENT} grant={grant} onClose={closeDetails}
      onAssets={()=>{closeDetails();setEmployeeSection(ASSETS_SECTION);}} onRecord={()=>setRevision(value=>value+1)}/>}
    {/* The bank waiting list with the RHR's one OTP, the salary check and the report (31 Dec 2026). */}
    {updatesOpen && <BankUpdates grant={grant} start={updatesOpen} onClose={changed=>{setUpdatesOpen('');if(changed)setRevision(value=>value+1);}}/>}
    {banking && <BankAccounts key={banking.id} grant={grant} person={banking.id} onClose={changed=>{
      setBanking(undefined);
      dialogButton.current?.focus?.();
      if(changed)setRevision(value=>value+1);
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
