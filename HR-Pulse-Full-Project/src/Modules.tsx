import TransferPicker from './TransferPicker';
import EmployeeVerify,{type Rejection} from './EmployeeVerify';
import {siteDisplayName} from './siteNames';
import RequestEmployeePicker from './RequestEmployeePicker';
import {downloadExcel,excelAccept,readExcelImport} from './excelFiles';
import FormInput,{isBirthDateField,isAadhaarField} from './BirthDateInput';
import {companyDisplayName} from './companyNames';
import {siteIdChoices} from './offeredSites';
import LocalEmployeeReviewForm from './LocalEmployeeReviewForm';
import {departmentStructure, joiningDesignations} from './joiningDepartments';
import {EmployeeAssets} from './EmployeeAssets';
import {assetPrintHtml} from './assetPrint';
import DictatedReason from './DictatedReason';
import {readAllocationImport} from './leaveAllocationImport';
import ImportPreview from './smartPrint/ImportPreview';
import ApprovedLeaveCancel from './ApprovedLeaveCancel';
import {OD_EXPORT_HEADINGS,odExportRows} from './odExcel';
import type {SpColumn} from './smartPrint/smartPrintModel';
/** The columns an import preview shows: the master's fields (or the asset list's columns) that the file filled. */
function importColumns(records:Record<string,unknown>[],fields:{key:string;label:string;type?:string}[],listColumns?:{key:string;label:string}[]):SpColumn[]{
  const filled=new Set(records.flatMap(record=>Object.entries(record).filter(([,value])=>importText(value)).map(([key])=>key)));
  const known=[...(listColumns||[]),...fields.filter(field=>!['attachment','audio'].includes(field.type||''))];
  const columns=known.filter((column,index)=>filled.has(column.key)&&known.findIndex(other=>other.key===column.key)===index).map(({key,label})=>({key,label}));
  const extra=[...filled].filter(key=>!known.some(column=>column.key===key)).map(key=>({key,label:key}));
  return [...columns,...extra].length?[...columns,...extra]:[{key:'code',label:'Code'}];
}
const importText=(value:unknown)=>value===null||value===undefined?'':typeof value==='object'?JSON.stringify(value):String(value);
import {RequestCards,approvalActionLabel} from './RequestProgress';
import RequestFormSections,{requestFormKinds,missingFields,dateProblem} from './RequestFormSections';
import TransferField,{transferFieldKeys,resetTransferOptions} from './TransferFields';

import {HolidaySites} from './HolidaySites';
import {SortableHeader,useTableSort,type SortState} from './sorting/SortableHeader';

import {useEffect,useState,type FormEvent,type ReactNode} from 'react';

import {Ban,Download,Eye,MoreHorizontal,Plus,RefreshCw,Search,Trash2,Upload,X} from 'lucide-react';
import ApprovalList from './ApprovalList';
import {RejectKindChoice,type RejectKind} from './CandidateGate';
import LeaveRequestList,{LeaveCountTiles,requestNoun,type LeaveCounts,type ListKind} from './LeaveRequestList';
import EmployeeLetter,{type EmployeeLetterKind} from './EmployeeLetterDocuments';

import {api,prepareImport,savedSession,type Module,type RecordRow,type Lookup,type Field} from './api';

type Props={columns?:{key:string;label:string}[];filters?:{key:string;label:string;reference?:string;type?:string}[];actionLabel?:string;grant:string;kind:string;module:Module;readOnly?:boolean;allowDelete?:boolean;importFirst?:boolean;pulseIdentity?:boolean;notice:(s:string)=>void;
  /** Draws the page's lines in place of the plain table (Holiday & Leave Master, 12 Dec 2026). The toolbar, filters, import, editor and pages stay. */
  renderList?:(list:RecordListView)=>ReactNode};
export type RecordListView={rows:RecordRow[];byId:Map<string,Lookup>;actions:(row:RecordRow)=>ReactNode;sort:SortState;onSort:(key:string,add?:boolean)=>void};

type Listing={counts?:LeaveCounts;siteOptions?:string[];rows:RecordRow[];total:number;page:number;pageSize:number};

const statuses=['CANCELLED','DRAFT','PENDING','ACTIVE','APPROVED','REJECTED','INACTIVE'];
const leaveAllocationTemplateHeaders=['Employee ID','Employee','Leave type','Allocated','Period'];

function ErrorBox({message}:{message:string}){return message?<p className="error" role="alert">{message}</p>:null;}

function Status({value}:{value:string}){return <span className={'record-status status-'+value.toLowerCase()}>{value}</span>;}

/* One-click heading sorting (owner, 30 Nov 2026, sorting audit). Columns holding a player, a download link or the same
   words on every line stay plain headings. A list read in pages from the server sorts the page on screen. */
const plainRecordColumns=['reasonAudio','attachment','amount'];

export function Records({columns,filters,actionLabel,grant,kind,module,readOnly=false,allowDelete=false,importFirst=false,pulseIdentity=savedSession()?.profile.permissions.leaveOnly===true,notice,renderList}:Props){

  if(kind==='outDutyRequests'&&!filters)filters=[{key:'siteId',label:'Site / Office',reference:'sites'}];

  const[list,setList]=useState<Listing>({rows:[],total:0,page:1,pageSize:50}),[lookups,setLookups]=useState<Lookup[]>([]),[page,setPage]=useState(1),[query,setQuery]=useState(''),[search,setSearch]=useState(''),[status,setStatus]=useState(''),[loading,setLoading]=useState(true),[error,setError]=useState(''),[busy,setBusy]=useState(false),[editor,setEditor]=useState<RecordRow|null|undefined>(undefined),[importing,setImporting]=useState(importFirst),[records,setRecords]=useState<Record<string,string>[]>([]),[filename,setFilename]=useState(''),[confirm,setConfirm]=useState<{row:RecordRow;action:string}|null>(null);

  const[filterValues,setFilterValues]=useState<Record<string,string>>({});

  const[deletion,setDeletion]=useState<{records:{id:string;version:number}[];label:string;siteId?:string;allLeave?:boolean;allOd?:boolean;allAllocations?:boolean;allDrafts?:boolean;selected?:boolean}|null>(null);

  const[moreOpen,setMoreOpen]=useState(false);

  const[deleteText,setDeleteText]=useState('');

  const deletable=writableDelete();

  function writableDelete(){return module.canWrite&&(!readOnly||allowDelete)&&['employees','holidays','leaveTypes','leavePolicies','leavePeriods','leaveAllocations','leaveRequests','leaveEncashments','leaveBlocks','outDutyRequests'].includes(kind);}

  async function prepareDelete(){const siteId=filterValues.siteId||'';setBusy(true);setError('');try{const result=await api<{records:{id:string;version:number}[]}>(grant,`deletion/${kind}/preview`,'POST',kind==='leaveRequests'&&siteId?{siteId}:{});setDeleteText('');if(kind==='leaveRequests'&&!result.records.length){notice(siteId?'No draft leave requests to delete at the selected site.':'No draft leave requests to delete in your accessible sites.');return;}const siteName=lookups.find(item=>item.id===siteId)?.name||'selected site';setDeletion({...result,siteId:siteId||undefined,allDrafts:kind==='leaveRequests'&&!siteId,label:kind==='leaveRequests'?(siteId?`all draft leave requests at ${siteName}`:'all draft leave requests across your accessible sites'):'all records in '+module.title});}catch(e){setError((e as Error).message);}finally{setBusy(false);}}

  async function prepareDeleteAllLeave(){const siteId=filterValues.siteId||'';if(!siteId){setError('Select Site / Office before deleting leave records.');return;}setBusy(true);setError('');try{const result=await api<{records:{id:string;version:number}[]}>(grant,'deletion/leaveRequests/all-preview','POST',{siteId});setDeleteText('');if(!result.records.length){notice('No leave records to delete at the selected site.');return;}const siteName=lookups.find(item=>item.id===siteId)?.name||'selected site';setDeletion({...result,siteId,label:`all leave records at ${siteName}`,allLeave:true});}catch(e){setError((e as Error).message);}finally{setBusy(false);}}

  async function prepareDeleteAllOd(){const siteId=filterValues.siteId||'';if(!siteId){setError('Select Site / Office before deleting OD records.');return;}setBusy(true);setError('');try{const result=await api<{records:{id:string;version:number}[]}>(grant,'deletion/outDutyRequests/all-preview','POST',{siteId});setDeleteText('');if(!result.records.length){notice('No OD records to delete at the selected site.');return;}const siteName=lookups.find(item=>item.id===siteId)?.name||'selected site';setDeletion({...result,siteId,label:`all OD records at ${siteName}`,allOd:true});}catch(e){setError((e as Error).message);}finally{setBusy(false);}}

  async function prepareDeleteAllAllocations(){const siteId=filterValues.siteId||'';if(!siteId){setError('Select Site / Office before deleting leave allocations.');return;}setBusy(true);setError('');try{const result=await api<{records:{id:string;version:number}[]}>(grant,'deletion/leaveAllocations/all-preview','POST',{siteId});setDeleteText('');if(!result.records.length){notice('No leave allocations to delete at the selected site.');return;}const siteName=lookups.find(item=>item.id===siteId)?.name||'selected site';setDeletion({...result,siteId,label:`all leave allocations at ${siteName}`,allAllocations:true});}catch(e){setError((e as Error).message);}finally{setBusy(false);}}

  async function removeRecords(){if(!deletion)return;setBusy(true);try{const allKind=deletion.allLeave?'leaveRequests':deletion.allOd?'outDutyRequests':deletion.allAllocations?'leaveAllocations':'';const siteId=deletion.siteId||kind==='leaveRequests'&&filterValues.siteId||'';const result=await api<{deleted:number}>(grant,allKind?`deletion/${allKind}/all-confirm`:`deletion/${kind}/confirm`,'POST',{records:deletion.records,...siteId&&{siteId},...allKind&&{confirmation:deleteText}});setDeletion(null);notice(`${result.deleted} records deleted`);await load();}catch(e){setError((e as Error).message);setDeletion(null);}finally{setBusy(false);}}

  const extraQuery=new URLSearchParams(filterValues).toString();

  const assetKind=['assets','assetCategories','assetEmployees','assetAllocationLog','assetExitClearances'].includes(kind);
  const requestKind=['leaveRequests','leaveEncashments','outDutyRequests','gatePasses'].includes(kind);
  const lockFinal=requestKind||kind==='employeeTransfers';
  const progressKind=['leaveRequests','outDutyRequests','gatePasses','employeeTransfers'].includes(kind);

  const writable=module.canWrite&&!readOnly;
  /* Leave, OD and Gate Pass are drawn as one line per request. OD and Gate Pass always filter by site and dates. */
  const lineKind:ListKind|''=kind==='leaveRequests'||kind==='outDutyRequests'||kind==='gatePasses'?kind:'';
  const shownFilters=kind==='outDutyRequests'||kind==='gatePasses'?[{key:'siteId',label:'Site / Office',reference:'sites'},{key:'fromDate',label:'From',type:'date'},{key:'toDate',label:'To',type:'date'}]:filters;
  const today=new Date(),month=`${today.getFullYear()}-${String(today.getMonth()+1).padStart(2,'0')}`;
  const monthStart=`${month}-01`,monthEnd=`${month}-${new Date(today.getFullYear(),today.getMonth()+1,0).getDate()}`,thisMonth=filterValues.fromDate===monthStart&&filterValues.toDate===monthEnd;

  const byId=new Map(lookups.map(x=>[x.id,x]));
  const selectedSite=byId.get(filterValues.siteId||'');

  /** What a line shows in a column, raw where the cell is formatted (the time of Last updated, the weekday of Day). */
  const recordValue=(row:RecordRow,key:string):unknown=>{
    if(key==='__status')return row.status;
    if(key==='__updated')return row.updated_at;
    if(!columns)return key==='code'?row.code:row.name;
    if(kind==='holidays'&&(key==='siteCode'||key==='siteId'))return byId.get(String(row.data.siteId))?.code||String(row.data.siteId||'');
    if(kind==='holidays'&&key==='day'){const date=new Date(String(row.data.date||'')+'T00:00:00Z');return row.data.date&&!Number.isNaN(date.getTime())?(date.getUTCDay()+6)%7:'';}
    if(kind==='leaveAllocations'&&key==='employeeId')return byId.get(String(row.data.employeeId))?.code||String(row.data.employeeId||'');
    if(kind==='leaveAllocations'&&key==='name')return byId.get(String(row.data.employeeId))?.name||row.data.name||'';
    if(kind==='leaveRequests'&&key==='employeeId')return byId.get(String(row.data.employeeId))?.code||String(row.data.employeeId||'');
    if(kind==='leaveRequests'&&key==='employeeName')return row.data.employeeName||byId.get(String(row.data.employeeId))?.name||'';
    return byId.get(String(row.data[key]))?.name??row.data[key];
  };
  const{sorted:sortedRows,sort,onSort}=useTableSort(list.rows,recordValue);

  const recordPath=`records/${kind}?page=${page}&search=${encodeURIComponent(search)}&status=${status}&${extraQuery}`;
  const displayLookups=(refs:Lookup[])=>refs.map(item=>item.kind==='companies'?{...item,name:companyDisplayName(item.name,item.code)}:item);
  async function load(){setLoading(true);try{
    if(kind==='leaveRequests')setList(await api<Listing>(grant,recordPath));
    else{const[result,refs]=await Promise.all([api<Listing>(grant,recordPath),api<Lookup[]>(grant,'lookups')]);setList(result);setLookups(displayLookups(refs));}
    setError('');
  }catch(e){setError((e as Error).message);}finally{setLoading(false);}}

  useEffect(()=>{let canceled=false;setLoading(true);const request=kind==='leaveRequests'?api<Listing>(grant,recordPath).then(result=>[result,null] as const):Promise.all([api<Listing>(grant,recordPath),api<Lookup[]>(grant,'lookups')]);request.then(([result,refs])=>{if(!canceled){setList(result);if(refs)setLookups(displayLookups(refs));setError('');}}).catch(e=>{if(!canceled){setError(e.message);setList(current=>({...current,rows:[],total:0}));}}).finally(()=>{if(!canceled)setLoading(false);});return()=>{canceled=true;};},[grant,kind,page,search,status,extraQuery]);
  // (catch above) This load runs when the site, type, dates, search or page change. If it fails, the rows on screen
  // belong to the previous choice, so they are cleared: the error never sits above another site's records.
  // Leave records are the primary result. A transient optional lookup refresh must not replace a successful list with
  // the generic request banner; keep the already loaded site/type options and retry when this workspace is reopened.
  useEffect(()=>{if(kind!=='leaveRequests')return;let canceled=false;api<Lookup[]>(grant,'lookups').then(refs=>{if(!canceled)setLookups(displayLookups(refs));}).catch(()=>{});return()=>{canceled=true;};},[grant,kind]);

  async function exportAll(){if(kind==='outDutyRequests')return exportOd();setBusy(true);setError('');try{let current=1;const all:Record<string,unknown>[]=[];while(true){const result=await api<Listing>(grant,`records/${kind}?page=${current}&search=${encodeURIComponent(search)}&status=${status}&${extraQuery}`);all.push(...result.rows.map(row=>({...row.data,status:row.status,updatedAt:row.updated_at})));if(all.length>=result.total||!result.rows.length)break;if(current++>=200)throw new Error('Export is limited to 10,000 records. Narrow your search.');}const out=all.map(row=>Object.fromEntries(Object.entries(row).map(([key,value])=>[key,module.fields.find(f=>f.key===key)?.type==='reference'?byId.get(String(value))?.code||value:value])));const exportColumns=(assetKind||kind==='leaveAllocations')&&columns?[...columns,{key:'status',label:'Status'},{key:'updatedAt',label:'Last updated'}]:null;const exportRows=exportColumns?all.map(row=>Object.fromEntries(exportColumns.map(c=>[c.label,c.key==='updatedAt'?(row.updatedAt?new Date(String(row.updatedAt)).toLocaleString('en-IN'):''):kind==='leaveAllocations'&&c.key==='employeeId'?byId.get(String(row.employeeId))?.code??row.employeeId??'—':kind==='leaveAllocations'&&c.key==='name'?byId.get(String(row.employeeId))?.name??row.name??'—':byId.get(String(row[c.key]))?.name??row[c.key]??'—']))):out;await downloadExcel(`${kind}-${new Date().toISOString().slice(0,10)}.xlsx`,exportColumns?exportColumns.map(c=>c.label):[...module.fields.filter(f=>!['attachment','audio'].includes(f.type)).map(f=>f.key),'status','updatedAt'],exportRows);notice(`Exported ${all.length} records`);}catch(e){setError((e as Error).message);}finally{setBusy(false);}}

  /* OD requests › Export Excel (owner, 1 Dec 2026): every OD the page's search and status show, in the login's sites,
     with readable columns and the approval steps (odExcel.ts). */
  async function exportOd(){setBusy(true);setError('');try{const all:RecordRow[]=[];for(let current=1;;current++){const result=await api<Listing>(grant,`records/${kind}?page=${current}&search=${encodeURIComponent(search)}&status=${status}&${extraQuery}`);all.push(...result.rows);if(all.length>=result.total||!result.rows.length)break;if(current>=200)throw new Error('Export is limited to 10,000 records. Narrow your search.');}await downloadExcel(`od-requests-${new Date().toISOString().slice(0,10)}.xlsx`,OD_EXPORT_HEADINGS,odExportRows(all,byId),{title:'OD requests'});notice(`Exported ${all.length} OD requests`);}catch(e){setError((e as Error).message);}finally{setBusy(false);}}

  async function smartPrint(){
    const preview=window.open('','_blank');if(!preview){setError('Allow pop-ups to open the print preview.');return;}
    preview.document.body.textContent='Preparing print preview…';setBusy(true);setError('');
    try{const rows:Record<string,unknown>[]=[];for(let current=1;current<=200;current++){
      const result=await api<Listing>(grant,`records/${kind}?page=${current}&search=${encodeURIComponent(search)}&status=${status}&${extraQuery}`);
      rows.push(...result.rows.map(row=>({...row.data,code:row.code,name:row.name,status:row.status})));
      if(rows.length>=result.total||!result.rows.length)break;if(current===200)throw new Error('Print is limited to 10,000 records. Narrow your search.');
    }
    const resolved=rows.map(row=>Object.fromEntries(Object.entries(row).map(([key,value])=>{const ref=byId.get(String(value));return [key,ref?`${ref.code} · ${ref.name}`:value];})));
    preview.document.open();preview.document.write(assetPrintHtml(module.title,[...(columns||[{key:'code',label:'Code'},{key:'name',label:'Name'}]),{key:'status',label:'Status'}],resolved));preview.document.close();preview.focus();
    }catch(e){preview.close();setError((e as Error).message);}finally{setBusy(false);}
  }

  async function action(){if(!confirm)return;setBusy(true);try{await api(grant,`records/${kind}/${confirm.row.id}/${confirm.action}`,'POST',{version:confirm.row.version});setConfirm(null);notice(confirm.action==='submit'?'Submitted for approval':confirm.action==='cancel'?'Request cancelled':'Record disabled');await load();}catch(e){setError((e as Error).message);setConfirm(null);}finally{setBusy(false);}}

  const iconName=(name:string)=>lineKind?{'aria-label':name,title:name}:{};
  const rowActions=(row:RecordRow)=>{const canEdit=writable&&row.status!=='PENDING'&&!(kind==='employees'&&['ACTIVE','APPROVED'].includes(row.status))&&!(lockFinal&&['APPROVED','CANCELLED','INACTIVE'].includes(row.status));return <>{deletable&&(kind!=='leaveRequests'||row.status==='DRAFT')&&<button disabled={busy} onClick={()=>{setDeleteText('');setDeletion({records:[{id:row.id,version:row.version}],label:row.code+' · '+row.name});}} {...iconName('Delete')}>{lineKind?<Trash2/>:'Delete'}</button>}<button onClick={()=>setEditor(row)} {...iconName(canEdit?'View / edit':'View')}>{lineKind?<Eye/>:canEdit?'View / edit':'View'}</button>{writable&&['employees','leaveRequests','leaveEncashments','outDutyRequests','gatePasses','employeeTransfers'].includes(kind)&&['DRAFT','REJECTED'].includes(row.status)&&row.data.__importDraft!=='true'&&<button onClick={()=>setConfirm({row,action:'submit'})}>Submit</button>}{writable&&row.data.__importDraft!=='true'&&requestKind&&['DRAFT','PENDING','REJECTED'].includes(row.status)&&<button onClick={()=>setConfirm({row,action:'cancel'})} {...iconName('Cancel request')}>{lineKind?<Ban/>:'Cancel request'}</button>}{writable&&row.data.__importDraft!=='true'&&!requestKind&&(kind!=='employeeTransfers'||row.status!=='APPROVED')&&!['PENDING','INACTIVE'].includes(row.status)&&<button onClick={()=>setConfirm({row,action:'deactivate'})}>{kind==='leavePeriods'?'Close period':'Disable'}</button>}</>};

  return <section className="data-card"><div className="data-heading"><div><h2>{kind==='leaveRequests'?'Leave Request':kind==='outDutyRequests'?'OD Request':kind==='gatePasses'?'Gate Pass':module.title}</h2><p>{kind==='employees'?'Create drafts, review details, then submit for approval. Approved employees are edited in Update Existing Employee.':kind==='leaveRequests'?'NCL and WCL site route: Site HR → Project Manager → Office HR → Regional HR. Other routes: Employee → Concerned HOD → Directors → Regional HR.':kind==='outDutyRequests'?'NCL and WCL site route: Site HR → Project Manager → Office HR → Regional HR. Other routes: Employee / Site HR → HOD (concerned) → Regional HR.':kind==='gatePasses'?'Employee / Site HR applies → HOD (concerned) → Gate out (security records the time) → Back in.':kind==='holidays'?'New and updated holidays are sent to HR Manager VinodPinjarkar for approval before becoming active.':kind==='workflows'?'Approvers must have Approval Management access in Pulse. Use their exact approval username from HR Administration.':kind==='approvalRules'?'Site rules take precedence over company rules, then global rules. Overlapping rules must be resolved.':'Changes are saved with an audit entry.'}</p></div><div className="toolbar-buttons">{deletable&&!['outDutyRequests','leaveAllocations','leaveRequests'].includes(kind)&&<button disabled={busy||loading} onClick={()=>void prepareDelete()}>Delete all</button>}{deletable&&kind==='leaveAllocations'&&<button disabled={busy||loading||!filterValues.siteId} onClick={()=>void prepareDeleteAllAllocations()}>Delete site allocations</button>}<button disabled={busy||loading} onClick={()=>void exportAll()}><Download/>Export Excel</button>{assetKind&&<button disabled={busy||loading} onClick={()=>void smartPrint()}>Smart Print</button>}{kind==='leaveAllocations'&&writable&&<button disabled={busy||loading} onClick={()=>void downloadExcel('leaveAllocations-template.xlsx',leaveAllocationTemplateHeaders,[])}><Download/>Download Template</button>}{(assetKind||['employees','holidays','leaveTypes','leavePolicies','leavePeriods','leaveAllocations','leaveEncashments','leaveBlocks'].includes(kind))&&writable&&<button onClick={()=>setImporting(!importing)}><Upload/>Import Excel</button>}{(kind==='leaveRequests'&&(deletable||writable&&!pulseIdentity)||kind==='outDutyRequests'&&deletable)&&<button type="button" aria-expanded={moreOpen} onClick={()=>setMoreOpen(!moreOpen)}><MoreHorizontal/>More</button>}{writable&&<button className="primary" disabled={kind==='leaveAllocations'&&!filterValues.siteId} onClick={()=>setEditor(null)}><Plus/>{actionLabel||'Add record'}</button>}</div>{kind==='leaveRequests'&&<div className="leave-more" hidden={!moreOpen}>{writable&&!pulseIdentity&&<ApprovedLeaveCancel grant={grant} notice={notice} done={load}/>}{deletable&&<button className="danger" disabled={busy||loading} onClick={()=>void prepareDelete()}>Delete all drafts</button>}{deletable&&<button className="danger" disabled={busy||loading} onClick={()=>void prepareDeleteAllLeave()}>Delete all leave records</button>}</div>}{kind==='outDutyRequests'&&deletable&&<div className="leave-more" hidden={!moreOpen}><button className="danger" disabled={busy||loading||!filterValues.siteId} title={filterValues.siteId?undefined:'Select Site / Office first'} onClick={()=>void prepareDeleteAllOd()}>Delete site OD records</button></div>}</div>

    {kind==='holidays'&&<HolidaySites grant={grant} writable={writable} group={filterValues.holidayGroup||''} site={filterValues.holidaySite||''} select={(holidayGroup,holidaySite)=>{setPage(1);setFilterValues({...filterValues,siteId:'',holidayGroup,holidaySite});}}/>}

    <ErrorBox message={error}/>

    {!loading&&kind==='employees'&&writable&&!lookups.some(x=>x.kind==='companies')&&<div className="import-box"><h3>Set up your organization first</h3><p>An HR administrator with access to all sites must configure your company, sites and approval rules in Master Configuration. Employee forms and imports use those records.</p></div>}



    {importing&&writable&&<div className="import-box"><h3>Bulk import</h3><p>Upload up to 500 rows. Use master codes for references. Unmatched or invalid values are preserved for review. Imported allocations show Active but do not affect balances until validated; other unresolved records remain drafts. Duplicate codes cancel the batch. Existing codes are not overwritten. Exported status and updatedAt columns are ignored; the app sets these values.</p>{kind==='leaveAllocations'&&<p>Excel files are accepted. Import uses Employee ID, Employee, Leave type, Allocated and Period. Used, Pending, Balance, Status and Last updated are ignored; balances are calculated from saved leave requests. The template and export use the same column headings. Fill Employee ID, Leave type, Allocated and Period; leave the calculated and system columns blank. Employee (the name) may be left blank. Employee ID is the ID alone, without the name, of anyone in Employee Master (CMLL12345, CMPL12345 and 12345 are one person). A file made before with the headings Employee (the ID) and Name is still read. Pulse-II pays leave from the PL balance: use leave type PL and the leave period of the year (for example LP-2026), with the balance as on the first day Pulse-II counts from (1 November 2026 for 2026).</p>}{kind==='holidays'&&<p>Valid holidays are sent automatically to VinodPinjarkar for approval. Invalid rows remain drafts until corrected.</p>}{requestKind&&<p>Imported requests are saved as drafts. Review and submit them for approval after importing. Add attachments through the record form.</p>}<button onClick={()=>void downloadExcel(kind+'-template.xlsx',kind==='leaveAllocations'&&columns?[...columns.map(column=>column.label),'Status','Last updated']:module.fields.filter(f=>!['attachment','audio'].includes(f.type)).map(f=>f.key),[])}><Download/>Download template</button><label className="file-label">{'Choose Excel'}<input type="file" accept={excelAccept} onChange={async e=>{const file=e.target.files?.[0];if(!file)return;setRecords([]);setFilename('');try{if(file.size>1_500_000)throw new Error(kind==='leaveAllocations'?'Choose an Excel file smaller than 1.5 MB':'Choose an Excel file smaller than 1.5 MB');const rows=kind==='leaveAllocations'?await readAllocationImport(file,module.fields):await readExcelImport(file,module.fields,assetKind?columns:undefined);if(!rows.length||rows.length>500)throw new Error('Choose an Excel file with 1–500 rows');setRecords(rows);setFilename(file.name);setError('');}catch(err){setError((err as Error).message);}}}/></label>{/* Import with filter (owner, 1 Dec 2026): the file's lines are shown first; only the lines shown and ticked are saved. */}{records.length>0&&<ImportPreview title={module.title} fileName={filename} columns={importColumns(records,module.fields,assetKind?columns:undefined)} rows={records.map(record=>Object.fromEntries(Object.entries(record).map(([key,value])=>[key,importText(value)])))}
      onImport={async indexes=>{const chosen=indexes.map(index=>records[index]);const result=await api<{imported:number;drafts?:number}>(grant,'import/'+kind,'POST',{records:chosen},180000);const left=records.length-chosen.length;const revealHoliday=kind==='holidays'&&(page!==1||!!search||!!status||Object.values(filterValues).some(Boolean));setRecords([]);setFilename('');notice(`${result.imported} records saved${result.drafts?`; ${result.drafts} records need review`:''}${left?`; ${left} left out by the filters`:''}`);if(revealHoliday){setPage(1);setQuery('');setSearch('');setStatus('');setFilterValues({});}else await load();}}
      onClose={()=>{setRecords([]);setFilename('');}}/>}</div>}

    {lineKind&&list.counts&&<LeaveCountTiles kind={lineKind} counts={list.counts}/>}

    <div className="filter-bar"><form onSubmit={e=>{e.preventDefault();setPage(1);setSearch(query);}}><Search/><input data-smart-search aria-label="Search records" placeholder="Search code or name" value={query} onChange={e=>setQuery(e.target.value)}/><button>Search</button></form><select aria-label="Filter by status" value={status} onChange={e=>{setPage(1);setStatus(e.target.value);}}><option value="">All statuses</option>{statuses.map(s=><option key={s}>{s}</option>)}</select><button aria-label="Refresh records" onClick={()=>void load()} disabled={loading}><RefreshCw/></button></div>

    {shownFilters&&<div className="filter-bar">{shownFilters.map(f=><label key={f.key}>{f.label}{f.reference?<select aria-label={f.label} value={filterValues[f.key]||''} onChange={e=>{setPage(1);setFilterValues({...filterValues,[f.key]:e.target.value});}}><option value="">All</option>{f.reference==='sites'?siteIdChoices(lookups.filter(x=>x.kind==='sites'),filterValues[f.key]||'').map(x=><option key={x.value} value={x.value}>{x.label}</option>):lookups.filter(x=>x.kind===f.reference).map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select>:<input aria-label={f.label} type={f.type||'text'} value={filterValues[f.key]||''} onChange={e=>{setPage(1);setFilterValues({...filterValues,[f.key]:e.target.value});}}/>}</label>)}{lineKind&&<button type="button" className="leave-month" aria-pressed={thisMonth} onClick={()=>{setPage(1);setFilterValues({...filterValues,fromDate:thisMonth?'':monthStart,toDate:thisMonth?'':monthEnd});}}>This month</button>}</div>}

    {lineKind&&<LeaveRequestList kind={lineKind} rows={list.rows} byId={byId} loading={loading} grant={grant} notice={notice} done={load} actions={rowActions} canSubmit={row=>writable&&['DRAFT','REJECTED'].includes(row.status)&&row.data.__importDraft!=='true'} canDelete={row=>deletable&&row.status==='DRAFT'} onDelete={rows=>{setDeleteText('');setDeletion({records:rows.map(row=>({id:row.id,version:row.version})),label:`${rows.length} selected draft ${requestNoun(lineKind,rows.length)}`,selected:true});}}/>}

    {lineKind?null:loading?<p role="status" className="empty">Loading records…</p>:<>{progressKind?<RequestCards kind={kind} rows={list.rows} byId={byId} actions={rowActions}/>:renderList?renderList({rows:sortedRows,byId,actions:rowActions,sort,onSort}):<div className="table-scroll"><table><thead><tr>{columns?columns.map(c=>plainRecordColumns.includes(c.key)?<th key={c.key}>{c.label}</th>:<SortableHeader key={c.key} label={c.label} sortKey={c.key} sort={sort} onSort={onSort}/>):<><SortableHeader label="Code" sortKey="code" sort={sort} onSort={onSort}/><SortableHeader label="Name" sortKey="name" sort={sort} onSort={onSort}/></>}<SortableHeader label={kind==='holidays'?'status':'Status'} sortKey="__status" sort={sort} onSort={onSort}/><SortableHeader label={kind==='holidays'?'updatedAt':'Last updated'} sortKey="__updated" sort={sort} onSort={onSort}/><th scope="col" className="row-action-heading">Actions</th></tr></thead><tbody>{sortedRows.map(row=><tr key={row.id}>{columns?columns.map(c=><td key={c.key}>{kind==='holidays'&&c.key==='siteCode'?(byId.get(String(row.data.siteId))?.code||String(row.data.siteId||'—')):kind==='holidays'&&c.key==='day'?(row.data.date?new Date(String(row.data.date)+'T00:00:00Z').toLocaleDateString('en-IN',{weekday:'long',timeZone:'UTC'}):'—'):kind==='holidays'&&c.key==='siteId'?(byId.get(String(row.data.siteId))?.code||String(row.data.siteId||'—')):kind==='leaveRequests'&&c.key==='employeeId'?(byId.get(String(row.data.employeeId))?.code||String(row.data.employeeId||'—')):kind==='leaveRequests'&&c.key==='employeeName'?(row.data.employeeName||byId.get(String(row.data.employeeId))?.name||'—'):c.key==='reasonAudio'?(row.data.reasonAudio?<audio controls preload="none" src={String(row.data.reasonAudio)}/>: '—'):c.key==='attachment'?(row.data.attachment?<a href={String(row.data.attachment)} download="leave-attachment">Download</a>:'—'):c.key==='amount'?'Awaiting payroll rules':byId.get(String(row.data[c.key]))?.name??String(row.data[c.key]??'—')}</td>):<><td>{row.code}</td><td>{row.name}</td></>}<td><Status value={row.status}/>{kind!=='leaveAllocations'&&row.data.__importDraft==='true'&&<small>Needs review: {String(row.data.__importIssue)}</small>}</td><td>{new Date(row.updated_at).toLocaleString('en-IN')}</td><td className="row-actions">{rowActions(row)}</td></tr>)}</tbody></table></div>}{!list.rows.length&&<div className="empty"><h3>No records found</h3><p>{search||status?'Try another search or status.':writable?'Add your first record to start using this module.':'Saved records will appear here.'}</p></div>}<div className="pagination"><span>{list.total} records · Page {page}</span><button disabled={page===1} onClick={()=>setPage(page-1)}>Previous</button><button disabled={page*list.pageSize>=list.total} onClick={()=>setPage(page+1)}>Next</button></div></>}

    {deletion&&<div className="modal-backdrop"><section className="modal small-modal" role="dialog" aria-modal="true" aria-labelledby="delete-title"><h2 id="delete-title">Delete {deletion.records.length} records?</h2><p>{deletion.label}</p><p>{deletion.allLeave||deletion.allOd||deletion.allAllocations?'This permanently removes only records belonging to the selected Site / Office.':'This permanently removes the selected records.'} Audit history is retained. {deletion.allLeave?'This includes draft, pending, approved, rejected and cancelled leave records at that site. Their approval history is also removed.':deletion.allOd?'This includes every OD status at that site and removes its approval history. Other sites are not changed.':deletion.allAllocations?'This includes every leave allocation at that site. Other sites and their allocations are not changed.':kind==='outDutyRequests'?deletion.selected?'Only the ticked drafts are permanently deleted, with their approval history.':'This permanently deletes only this OD record and removes its approval history. Other OD records are not changed.':kind==='leaveRequests'?(deletion.selected?'Only the ticked drafts are deleted.':'Delete all drafts includes every draft at that site.'):'Delete all includes every page in this tab within your site access.'} {!deletion.allLeave&&!deletion.allOd&&!deletion.allAllocations&&kind!=='outDutyRequests'&&'Records in use or with approval history cannot be deleted; if any record is blocked, nothing is deleted.'}</p>{(()=>{const phrase=deletion.allLeave?'DELETE ALL LEAVE RECORDS':deletion.allOd?'DELETE ALL OD RECORDS':deletion.allAllocations?'DELETE ALL SITE ALLOCATIONS':'DELETE';return <><label>Type {phrase} to confirm<input aria-label={`Type ${phrase} to confirm`} value={deleteText} onChange={e=>setDeleteText(e.target.value)}/></label><div className="form-actions"><button disabled={busy} onClick={()=>setDeletion(null)}>Cancel</button><button disabled={busy||deleteText!==phrase||!deletion.records.length} onClick={()=>void removeRecords()}>{busy?'Deleting…':'Delete permanently'}</button></div></>;})()}</section></div>}

    {editor!==undefined&&<RecordEditor grant={grant} kind={kind} module={module} row={editor} keepDraft={draft=>{setEditor(draft);void load();}} lookups={lookups} selectedSiteId={filterValues.siteId||''} pulseIdentity={pulseIdentity} writable={writable&&editor?.status!=='PENDING'&&!(kind==='employees'&&['ACTIVE','APPROVED'].includes(editor?.status||''))&&!(lockFinal&&['APPROVED','CANCELLED','INACTIVE'].includes(editor?.status||''))} close={()=>setEditor(undefined)} saved={()=>{setEditor(undefined);notice('Record saved');void load();}}/>}

    {confirm&&<div className="modal-backdrop"><section className="modal small-modal" role="dialog" aria-modal="true" aria-labelledby="confirm-title"><h2 id="confirm-title">{confirm.action==='submit'?'Submit for approval?':confirm.action==='cancel'?'Cancel request?':'Disable record?'}</h2><p>{confirm.row.code} · {confirm.row.name}</p><p>{confirm.action==='cancel'?'This will cancel the request and release any reserved days.':confirm.action==='submit'?'The assigned workflow will review this record. Editing is locked while approval is pending.':'The record will remain in the database and audit history, but will no longer be available for new assignments.'}</p><div className="form-actions"><button disabled={busy} onClick={()=>setConfirm(null)}>Cancel</button><button className="primary" disabled={busy} onClick={()=>void action()}>{busy?'Saving…':'Confirm'}</button></div></section></div>}

  </section>;

}

function RecordEditor({grant,kind,module,row,keepDraft,lookups,selectedSiteId,pulseIdentity,writable,close,saved}:{grant:string;kind:string;module:Module;row:RecordRow|null;keepDraft:(draft:RecordRow)=>void;lookups:Lookup[];selectedSiteId:string;pulseIdentity:boolean;writable:boolean;close:()=>void;saved:()=>void}){

  const[profileTab,setProfileTab]=useState('Details');
  const pulseName=pulseIdentity?savedSession()?.profile.name||'':'';
  const pulseRequest=pulseIdentity&&['leaveRequests','outDutyRequests','gatePasses'].includes(kind);
  const identityDefaults=()=>pulseRequest&&!row?Object.fromEntries([['employeeId','employees'],['companyId','companies'],['siteId','sites']].map(([key,lookupKind])=>[key,lookups.filter(item=>item.kind===lookupKind).length===1?lookups.find(item=>item.kind===lookupKind)?.id||'':''])):{};
  const[data,setData]=useState<Record<string,string|number>>(()=>row?.data&&kind==='employeeTransfers'&&!row.data.employeeId&&row.data.registerId?{...row.data,employeeId:'reg:'+row.data.registerId}:row?.data||(kind==='employeeTransfers'?{transferDate:new Date().toLocaleDateString('en-CA')}:identityDefaults())),[busy,setBusy]=useState(false),[error,setError]=useState('');

  useEffect(()=>{const handle=(e:KeyboardEvent)=>{if(e.key==='Escape'&&!busy)close();};document.addEventListener('keydown',handle);return()=>document.removeEventListener('keydown',handle);},[busy,close]);

  useState(()=>{if(kind==='employeeTransfers')resetTransferOptions();return true;});
  const requestForm=requestFormKinds.includes(kind);
  const[showMissing,setShowMissing]=useState(false);
  const formFields:Field[]=module.fields.filter(field=>!(module.autoCode&&field.key==='code')&&!(kind==='employeeTransfers'&&['registerId','empCode','employeeName'].includes(field.key))&&!(kind==='leaveRequests'&&['reasonAudio','policyId'].includes(field.key))).sort((a,b)=>{if(kind==='leaveAllocations'){const order=['employeeId','name','leaveTypeId','periodId','allocated'];return order.indexOf(a.key)-order.indexOf(b.key);}if(kind!=='leaveRequests')return 0;const order=['fromDate','toDate','days','employeeId','employeeName','companyId','siteId','name','chargeHandedOverTo','approver','attachment','leaveTypeId','policyId','periodId','halfDay'];return order.indexOf(a.key)-order.indexOf(b.key);}).map(field=>kind==='leaveRequests'&&!row&&['leaveTypeId','periodId'].includes(field.key)||kind==='employeeTransfers'&&field.key==='employeeId'?{...field,required:true}:field);
  const importedExcelFields=row?.data.importedExcelFields&&typeof row.data.importedExcelFields==='object'?row.data.importedExcelFields as Record<string,unknown>:null;
  const renderField=(field:Field)=><label key={field.key}>{field.label}{field.required&&<span className="required"> *</span>}{kind==='employeeTransfers'&&transferFieldKeys.includes(field.key)?<TransferField grant={grant} field={field} data={data} setData={setData} lookups={lookups} disabled={!writable||busy}/>:kind==='employeeTransfers'&&field.key==='name'?<textarea className="transfer-reason" disabled={!writable||busy} required rows={3} maxLength={300} placeholder="Why is the employee being moved? e.g. new project at the To location" value={data.name??''} onChange={e=>setData({...data,name:e.target.value})}/>:kind==='leaveRequests'&&field.key==='name'?<DictatedReason value={String(data.name||'')} disabled={!writable||busy} change={value=>setData(current=>({...current,name:value}))}/>:kind==='outDutyRequests'&&['department','designation','visitLocation'].includes(field.key)?<select disabled={!writable||busy} required={field.required} value={data[field.key]??''} onChange={e=>setData({...data,[field.key]:e.target.value,...(field.key==='department'?{designation:''}:{})})}><option value="">Select…</option>{data[field.key]&&!(field.key==='department'?Object.keys(departmentStructure):field.key==='designation'?joiningDesignations(String(data.department||'')):lookups.filter(x=>x.kind==='sites').map(x=>x.name)).includes(String(data[field.key]))&&<option value={data[field.key]}>{String(data[field.key])} (existing)</option>}{(field.key==='department'?Object.keys(departmentStructure):field.key==='designation'?joiningDesignations(String(data.department||'')):lookups.filter(x=>x.kind==='sites').map(x=>x.name)).map(value=><option key={value} value={value}>{value}</option>)}</select>:field.type==='audio'?<AudioReason value={String(data[field.key]||'')} disabled={!writable||busy} change={value=>setData(current=>({...current,[field.key]:value}))} error={setError}/>:field.type==='attachment'?<><input type="file" accept="application/pdf,image/png,image/jpeg" disabled={!writable||busy} onChange={async e=>{const file=e.target.files?.[0];if(!file)return;if(file.size>500*1024||!['application/pdf','image/png','image/jpeg'].includes(file.type)){setError('Choose a PDF, PNG or JPEG up to 500 KB');return;}const reader=new FileReader();reader.onload=()=>setData({...data,[field.key]:String(reader.result)});reader.readAsDataURL(file);}}/>{data[field.key]&&<><a href={String(data[field.key])} download="leave-attachment">Download attachment</a>{writable&&<button type="button" onClick={()=>setData({...data,[field.key]:''})}>Remove attachment</button>}</>}</>:field.type==='reference'&&row?.data.__importDraft==='true'?<input disabled={!writable||busy} required={field.required} value={data[field.key]??''} onChange={e=>setData({...data,[field.key]:e.target.value})}/>:field.type==='reference'&&['leaveRequests','outDutyRequests','leaveAllocations'].includes(kind)&&field.key==='employeeId'?<RequestEmployeePicker label={field.label} reference={field.reference} value={String(data.employeeId||'')} siteId={kind==='leaveAllocations'?selectedSiteId:String(data.siteId||'')} codeOnly={kind==='leaveAllocations'} lookups={lookups} required={field.required} disabled={!writable||busy||pulseRequest} savedName={String(kind==='leaveAllocations'?data.name:data.employeeName||(kind==='outDutyRequests'?data.name:'')||'')} onChange={employee=>setData(current=>current.employeeId===(employee?.id||'')?current:kind==='leaveAllocations'?{...current,employeeId:employee?.id||'',name:employee?.name||''}:{...current,employeeId:employee?.id||'',employeeName:'',companyId:'',...(employee?.site_id?{siteId:employee.site_id}:{}),...(kind==='outDutyRequests'?{name:'',department:'',designation:''}:{})})}/>:field.type==='reference'?<select disabled={!writable||busy||pulseRequest&&['employeeId','companyId'].includes(field.key)} required={field.required} value={data[field.key]??''} onChange={e=>{const value=e.target.value;setData(current=>{const employee=lookups.find(item=>item.id===current.employeeId);return {...current,[field.key]:value,...(['leaveRequests','outDutyRequests'].includes(kind)&&field.key==='siteId'&&employee?.site_id&&employee.site_id!==value?{employeeId:'',employeeName:'',companyId:'',...(kind==='outDutyRequests'?{name:'',department:'',designation:''}:{})}:{})};});}}><option value="">Select…</option>{data[field.key]&&!lookups.some(x=>x.id===data[field.key])&&<option value={data[field.key]}>Existing inactive reference ({String(data[field.key]).slice(0,8)})</option>}{field.reference==='sites'&&kind!=='sites'?siteIdChoices(lookups.filter(x=>x.kind==='sites'),String(data[field.key]??'')).map(x=><option key={x.value} value={x.value}>{x.label}</option>):lookups.filter(x=>x.kind===field.reference&&x.id!==row?.id).map(x=><option key={x.id} value={x.id}>{kind==='leaveRequests'&&field.key==='companyId'?x.name:`${x.code} · ${x.name}`}</option>)}</select>:field.type==='select'?<select disabled={!writable||busy} required={field.required} value={data[field.key]??''} onChange={e=>setData({...data,[field.key]:e.target.value})}><option value="">Select…</option>{field.options?.map(x=><option key={x}>{x}</option>)}</select>:<FormInput aadhaar={isAadhaarField(field.label)||isAadhaarField(field.key)} birthDate={isBirthDateField(field.label)||isBirthDateField(field.key)} disabled={!writable||busy} readOnly={kind==='leaveAllocations'&&field.key==='name'||kind==='leaveRequests'&&['employeeName','days'].includes(field.key)||pulseRequest&&['outDutyRequests','gatePasses'].includes(kind)&&field.key==='name'} required={field.required&&!(kind==='leaveRequests'&&field.key==='name'&&data.reasonAudio)} type={field.key==='email'?'email':field.type} min={field.min} step={field.type==='number'?'any':undefined} maxLength={field.key==='address'||field.key==='approvers'?2000:300} value={kind==='leaveAllocations'&&field.key==='name'?(lookups.find(x=>x.id===data.employeeId)?.name||data.name||''):kind==='leaveRequests'&&field.key==='employeeName'?(lookups.find(x=>x.id===data.employeeId)?.name||pulseName||data.employeeName||''):kind==='leaveRequests'&&field.key==='days'?(data.fromDate&&data.toDate?(data.halfDay==='Yes'?0.5:Math.max(0,(Date.parse(String(data.toDate))-Date.parse(String(data.fromDate)))/86400000+1)):''):pulseRequest&&['outDutyRequests','gatePasses'].includes(kind)&&field.key==='name'?(pulseName||data.name||''):data[field.key]??''} onChange={e=>setData({...data,[field.key]:e.target.value})}/>}</label>;

  return <div className="modal-backdrop"><section className="modal" role="dialog" aria-modal="true" aria-labelledby="editor-title"><div className="modal-heading"><h2 id="editor-title">{row?'Record details':kind==='leaveRequests'?'Apply leave':kind==='outDutyRequests'?'Apply OD':kind==='gatePasses'?'Apply gate pass':kind==='employeeTransfers'?'Request employee transfer':'Add '+module.title.toLowerCase()}</h2><button disabled={busy} aria-label="Close form" onClick={close}><X/></button></div>{kind==='employees'&&row&&<><div className="module-tabs" aria-label="Employee profile tabs">{['Details','Assets'].map(tab=><button key={tab} className={profileTab===tab?'selected':''} onClick={()=>setProfileTab(tab)}>{tab}</button>)}</div>{profileTab==='Assets'&&<EmployeeAssets grant={grant} employeeId={row.id}/>}</>} {row&&<p>{row.code} · <Status value={row.status}/> · Version {row.version}</p>}{row?.data.lockedImport==='Yes'&&<p className="help-text">Locked approved Excel import. Only fields supplied by the sheet were retained; this record does not require completion or approval.</p>}{row?.data.__importDraft==='true'&&<p className="help-text">Imported record needs review: {String(row.data.__importIssue)}. Correct the values and references, then save to validate this record.</p>}{importedExcelFields&&<section className="data-card"><h3>Imported Excel fields (locked)</h3><div className="record-form">{Object.entries(importedExcelFields).map(([label,value])=><label key={label}>{label}<input readOnly value={String(value??'')}/></label>)}</div></section>}{row?.data.lockedImport!=='Yes'&&<form hidden={profileTab==='Assets'} noValidate={requestForm} onSubmit={async e=>{e.preventDefault();const andSubmit=requestForm&&(e.nativeEvent as SubmitEvent).submitter?.getAttribute('data-submit')==='1';if(requestForm&&(missingFields(kind,formFields,data).length||dateProblem(kind,data))){setShowMissing(true);return;}setBusy(true);setError('');try{const stored=await api<RecordRow>(grant,`records/${kind}`+(row?'/'+row.id:''),row?'PUT':'POST',{...data,version:row?.version});if(andSubmit&&stored?.id){
    try{await api(grant,`records/${kind}/${stored.id}/submit`,'POST',{version:stored.version});}
    catch(err){
      if(kind!=='employeeTransfers')throw err;
      keepDraft(stored);
      setError(`Draft ${stored.code} saved. Submission was not confirmed. ${(err as Error).message}`);
      return;
    }
  }
  saved();}catch(err){setError((err as Error).message);}finally{setBusy(false);}}}>{requestForm?<RequestFormSections grant={grant} kind={kind} fields={formFields} data={data} setData={setData} render={renderField} showMissing={showMissing} writable={writable}/>:<div className="record-form">{formFields.map(renderField)}</div>}{kind==='leaveRequests'&&data.fromDate&&data.toDate&&<p>Calculated days: {data.halfDay==='Yes'?0.5:Math.max(0,(Date.parse(String(data.toDate))-Date.parse(String(data.fromDate)))/86400000+1)}</p>}{kind==='employees'&&writable&&<p className="help-text">Saving stores a draft. Submit it for approval from the list to activate the employee.</p>}<ErrorBox message={error}/><div className="form-actions"><button type="button" disabled={busy} onClick={close}>Close</button>{writable&&requestForm&&<button disabled={busy}>{busy?'Saving…':'Save draft'}</button>}{writable&&<button className="primary" disabled={busy} data-submit={requestForm?'1':undefined}>{busy?'Saving…':requestForm?'Submit for approval':kind==='holidays'?'Send for approval':'Save'}</button>}</div></form>}</section></div>;

}

type ApprovalStep={stage:number;label:string;approvers:string[];otp?:boolean;otpBy?:string[]};

const stepsFor=(a:Approval):ApprovalStep[]=>a.approval_steps?.length?a.approval_steps:a.approvers.map(actor=>({stage:1,label:'Approval',approvers:[actor]}));

export type Approval={rejections?:Rejection[];updated_at?:string;created_at?:string;trial_number?:string;telegram_flow?:boolean;approval_steps?:ApprovalStep[];designation?:string;id:string;code:string;name:string;kind:string;data:Record<string,unknown>;state:string;stage:number;approvers:string[];requested_by:string;version:number;history:{actor:string;stage:number;decision:string;comments:string;at:string}[]};

const approvalModule=(kind:string)=>kind==='employees'?'Employee':kind==='employeeTransfers'?'Employee transfer':kind==='leaveEncashments'?'Encashment':kind==='outDutyRequests'?'Out duty':kind==='gatePasses'?'Gate pass':'Leave';
const submissionDate=(timestamp?:string)=>timestamp?new Date(timestamp).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'}):'—';
const approvalStage=(row:Approval)=>{if(row.state==='REJECTED')return 'Rejected';if(row.trial_number)return 'Joined after trial '+row.trial_number;const step=stepsFor(row)[row.stage];return row.state==='PENDING'?`Stage ${step?.stage} · ${step?.label}: ${step?.approvers.join(' / ')}`:'Completed';};
function approvalSite(row:Approval){
  const site=String(row.data?.siteId||'').trim();
  const office=row.data?.officeData as Record<string,string>|undefined;
  const label=site.includes('·')?site.replace(/^[^·]*·/,'').trim():office?.['Site *']||office?.Site||(/^[a-f0-9-]{36}$/i.test(site)?'':site);
  return siteDisplayName(label||'—');
}
// A transfer's record name is its reason. Older approval snapshots can hold the name only in the employee reference.
function transferEmployeeName(row:Approval){
  const saved=String(row.data?.employeeName??'').trim();
  const reference=String(row.data?.employeeId??'');
  return saved||reference.split('·').slice(1).join('·').trim()||'Name unavailable';
}
const approvalDesignation=(row:Approval,transfer:boolean)=>transfer?String(row.data?.toDesignation||'—'):row.designation||(row.data?.officeData as Record<string,string>|undefined)?.['Designation *']||(row.data?.designationTitle as string|undefined)||'—';

function ReviewFields({data}:{data:Record<string,unknown>}){

 const label=(key:string)=>key==='officeData'?'Employee joining details':key.replace(/([a-z])([A-Z])/g,'$1 $2').replace(/\s*\*$/,'').replace(/^./,c=>c.toUpperCase());

 return <dl className="detail-grid">{Object.entries(data).filter(([,value])=>value!==''&&value!=null).map(([key,value])=><div key={key} className={typeof value==='object'?'review-field-group':undefined}><dt>{label(key)}</dt><dd>{key==='reasonAudio'?<audio controls preload="none" src={String(value)}/>:key==='attachment'?<a href={String(value)} download="leave-attachment">Download attachment</a>:typeof value==='object'?<ReviewFields data={value as Record<string,unknown>}/>:typeof value==='boolean'?(value?'Yes':'No'):String(value)}</dd></div>)}</dl>;

}

export function Approvals({grant,actor,notice,kind,completed,openId,onOpened}:{grant:string;actor:string;notice:(s:string)=>void;kind?:string;completed?:boolean;
  /** the approval whose review form opens by itself once the list is read (the approvals pop-up's Open full form) */
  openId?:string;onOpened?:()=>void}){

  const verify=kind==='employees'&&!completed;
  const [verifyTab,setVerifyTab]=useState<'PENDING'|'REJECTED'>('PENDING');
  const[localReviewChanged,setLocalReviewChanged]=useState(false);
  const[chargeEmployeeId,setChargeEmployeeId]=useState(''),[chargeEmployees,setChargeEmployees]=useState<{label:string;value:string;employeeCode:string}[]>([]);
  const[rows,setRows]=useState<Approval[]>([]),[error,setError]=useState(''),[loading,setLoading]=useState(true),[selected,setSelected]=useState<Approval|null>(null),[letter,setLetter]=useState<{employee:Approval;kind:EmployeeLetterKind;serial:number}|null>(null),[comments,setComments]=useState(''),[busy,setBusy]=useState(false);

  async function load(){setLoading(true);try{const result=await api<Approval[]>(grant,kind==='employees'?(completed?'approvals/completed-employees':'approvals/employees'):'approvals');const list=result.filter(row=>(!kind||row.kind===kind)&&(completed===undefined||(completed?row.state==='APPROVED':row.state!=='APPROVED')));setRows(list);setError('');return list;}catch(e){setError((e as Error).message);return null;}finally{setLoading(false);}}

  useEffect(()=>{setSelected(null);if(!openId)void load();},[grant,kind,completed]);
  /* Open full form of the approvals pop-up (owner, 28 Dec 2026): the list is read afresh and that employee's review form opens by itself. */
  useEffect(()=>{if(!openId)return;let live=true;
    void load().then(list=>{if(!live)return;const row=list?.find(item=>item.id===openId);
      if(row){setVerifyTab(row.state==='REJECTED'?'REJECTED':'PENDING');setLocalReviewChanged(false);setSelected(row);setComments('');setError('');}
      else if(list)notice('That form is no longer waiting here. It may have been approved, rejected or resubmitted meanwhile.');
      onOpened?.();});
    return()=>{live=false;};},[openId]);
  const canDecide=!!selected&&!(selected.kind==='employees'&&localReviewChanged)&&stepsFor(selected)[selected.stage]?.approvers.includes(actor)&&selected.requested_by!==actor;
  const [chargeSite,setChargeSite]=useState('');
  const [chargeLoading,setChargeLoading]=useState(false);
  const needsHandover=(a:Approval|null)=>!!a?.telegram_flow&&a.stage===stepsFor(a).length-1&&
    !(a.kind==='leaveRequests'&&typeof a.data?.chargeHandedOverTo==='string'&&a.data.chargeHandedOverTo.trim());
  const[otp,setOtp]=useState(''),[otpNote,setOtpNote]=useState('');
  useEffect(()=>{
    setOtp('');setOtpNote('');setChargeEmployeeId('');setChargeEmployees([]);
    setChargeSite('');setChargeLoading(false);
    if(!selected||!canDecide||!needsHandover(selected))return;
    let active=true;
    setChargeLoading(true);
    const roster=selected.kind==='leaveRequests'
      ?api<{site:string;rows:Pick<Lookup,'id'|'name'|'code'>[]}>(grant,'approvals/'+selected.id+'/handover')
      :api<Lookup[]>(grant,'lookups').then(rows=>({site:'',rows:rows.filter(r=>r.kind==='employees')}));
    void roster.then(({site,rows})=>{
      if(!active)return;
      setChargeSite(site);
      setChargeEmployees(rows.map(r=>({value:r.id,employeeCode:r.code,label:r.code+' · '+r.name})));
    }).catch(e=>{if(active)setError(e.message);}).finally(()=>{if(active)setChargeLoading(false);});
    return ()=>{active=false;};
  },[selected?.id,selected?.stage,grant,canDecide]);

  /* Leave at the Directors' step: Regional HR requests the OTP and enters it once a Director tells it (owner, 20 Nov 2026). */
  const otpStep=!!selected&&selected.state==='PENDING'&&!!stepsFor(selected)[selected.stage]?.otp;
  /* New employees (owner, 21 Nov 2026): Site HR → Site PM → Office HR (OB / COAL) → Regional HR → Directors (OTP). Regional HR's approval sends the OTP;
     Regional HR enters it here and the employee becomes Active. */
  const newEmployeeOtp=selected?.kind==='employees';
  const otpEnterer=otpStep&&!!selected&&!!(stepsFor(selected)[selected.stage]?.otpBy||stepsFor(selected)[selected.stage+1]?.approvers||[]).includes(actor);
  async function requestOtp(){if(!selected)return;setBusy(true);setError('');try{const r=await api<{sentTo:string[];expires?:string}>(grant,`approvals/${selected.id}/otp`,'POST',{});setOtp('');setOtpNote(r.sentTo.length?`OTP sent to the Directors on Telegram (${r.sentTo.join(' / ')}). Ask any one Director for it; it is valid for 15 minutes${r.expires?`, till ${new Date(r.expires).toLocaleTimeString('en-IN',{timeZone:'Asia/Kolkata',hour:'2-digit',minute:'2-digit',hour12:false})} IST`:''}.`:`No Director could be sent the OTP. Check the ${newEmployeeOtp?'Employee Track bot':'leave flow'} in Approval Master.`);}catch(e){setError((e as Error).message);}finally{setBusy(false);}}
  async function verifyOtp(){if(!selected)return;setBusy(true);setError('');try{await api(grant,`approvals/${selected.id}/otp-verify`,'POST',{otp});setSelected(null);setOtp('');notice(newEmployeeOtp?"Directors' approval recorded. The employee is now Active.":"Directors' approval recorded. The leave now waits for your final approval.");await load();}catch(e){setOtp('');setError((e as Error).message);}finally{setBusy(false);}}

  /* Owner, 30 Dec 2026: Reject on a joining form is "Send back for correction" or "Reject the candidate" (blocked 3 months, then the Directors' OTP). */
  const[rejectKind,setRejectKind]=useState<RejectKind>('correction');
  useEffect(()=>{setRejectKind('correction');},[selected?.id]);
  async function decide(decision:string){if(!selected)return;setBusy(true);try{const candidate=decision==='REJECTED'&&selected.kind==='employees';const r=await api<{otpSentTo?:string[];blockedTill?:string}>(grant,`approvals/${selected.id}/decision`,'POST',{version:selected.version,decision,comments,...(needsHandover(selected)?{chargeEmployeeId}:{}),...(candidate?{rejectKind}:{})});setSelected(null);setComments('');notice(r?.blockedTill?`Candidate rejected: taken again only with the Directors' or Regional HR's OTP (3 months end on ${r.blockedTill.split('-').reverse().join('-')}).`:candidate?'Sent back to Site HR for correction. The candidate is not blocked.':r?.otpSentTo?`Approved. The Directors got the OTP on Telegram (${r.otpSentTo.join(' / ')||'none linked'}). Open this form again and enter the OTP a Director tells you.`:'Approval decision saved');await load();}catch(e){setError((e as Error).message);}finally{setBusy(false);}}


  /* Only the submitter may correct pending or rejected joining forms. */
  const canResubmit=!!selected&&selected.kind==='employees'&&selected.requested_by===actor&&['PENDING','REJECTED'].includes(selected.state);
  async function resubmitEmployee(changes:Record<string,string>){if(!selected)return;setBusy(true);setError('');try{const r=await api<{changed:string[]}>(grant,`approvals/${selected.id}/resubmit`,'POST',{version:selected.version,officeData:changes});const name=`${selected.code} · ${selected.name}`;setSelected(null);notice(`${name} resubmitted${r?.changed?.length?` with ${r.changed.length} changed detail${r.changed.length>1?'s':''}`:''}. It is back with the first approver.`);setVerifyTab('PENDING');await load();}finally{setBusy(false);}}

  const employeeApprovals=kind==='employees';
  const transferApprovals=kind==='employeeTransfers';
  const{sorted:sortedApprovals,sort,onSort}=useTableSort(rows,(row,key)=>key==='record'?row.code:key==='site'?approvalSite(row):key==='submitter'?row.requested_by:key==='submitted'?row.created_at||'':key==='employeeName'?transferEmployeeName(row):key==='module'?approvalModule(row.kind):key==='status'?row.state:key==='stage'?approvalStage(row):approvalDesignation(row,transferApprovals));
  const lineKind:ListKind|''=kind==='leaveRequests'||kind==='outDutyRequests'||kind==='gatePasses'?kind:'';
  return <section className={employeeApprovals?'data-card employee-approvals':'data-card'}>
    <div className="data-heading">
      <div><h2>{completed?'Completed employee forms':employeeApprovals?'Employee Verify':transferApprovals?'Transfer approvals':lineKind==='leaveRequests'?'Leave approvals':lineKind==='outDutyRequests'?'OD approvals':lineKind==='gatePasses'?'Gate pass approvals':'Your approval inbox'}</h2><p>{completed&&kind==='employees'?'Every fully approved employee in your sites, whoever submitted or approved the form.':verify?'Employee forms you can access, grouped by current status.':'Requests assigned to you or submitted by you. Latest 200 requests.'}</p></div>
      <button onClick={()=>void load()} disabled={loading}><RefreshCw/>Refresh</button>
    </div>
    <ErrorBox message={error}/>
    {verify?<EmployeeVerify rows={rows} actor={actor} loading={loading} tab={verifyTab} changeTab={setVerifyTab}
      site={approvalSite} date={submissionDate} stage={approvalStage} designation={row=>approvalDesignation(row,false)}
      review={row=>{setLocalReviewChanged(false);setSelected(row);setComments('');setError('');}}/>:
    loading?<p role="status">Loading approvals…</p>:rows.length&&lineKind?<ApprovalList kind={lineKind} rows={rows} actor={actor} grant={grant} notice={notice} done={async()=>{await load();}} onReview={row=>{setLocalReviewChanged(false);setSelected(row);setComments('');setError('');}}/>:rows.length?(
      <div className="table-scroll" role="region" aria-label={completed?'Completed employee forms':'Approval requests'} tabIndex={0}>
        <table className={completed?'approval-table completed-approval-table':transferApprovals?'approval-table transfer-approval-table':'approval-table'}>
          <thead><tr>
            <SortableHeader scope="col" label="Record" sortKey="record" sort={sort} onSort={onSort}/>
            {employeeApprovals&&<SortableHeader scope="col" label="Site Name" sortKey="site" sort={sort} onSort={onSort}/>}
            {employeeApprovals&&<><SortableHeader scope="col" label="Submitted By" sortKey="submitter" sort={sort} onSort={onSort}/><SortableHeader scope="col" label="Submission Date and Time (IST)" sortKey="submitted" sort={sort} onSort={onSort}/></>}
            {transferApprovals?<SortableHeader scope="col" label="Employee Name" sortKey="employeeName" sort={sort} onSort={onSort}/>:<SortableHeader scope="col" label="Module" sortKey="module" sort={sort} onSort={onSort}/>}
            <SortableHeader scope="col" label="Status" sortKey="status" sort={sort} onSort={onSort}/><SortableHeader scope="col" label="Stage / approver" sortKey="stage" sort={sort} onSort={onSort}/><SortableHeader scope="col" label={transferApprovals?'To designation':'Designation'} sortKey="designation" sort={sort} onSort={onSort}/><th scope="col">Action</th>
            {completed&&<><th scope="col">Appointment Letter</th><th scope="col">Confirmation Letter</th></>}
          </tr></thead>
          <tbody>{sortedApprovals.map(row=>{
            const index=rows.indexOf(row);
            const steps=stepsFor(row);
            return <tr key={row.id}>
              <td className="approval-record"><strong>{row.code}</strong><span>{row.name}</span></td>
              {employeeApprovals&&<td>{approvalSite(row)}</td>}
              {employeeApprovals&&<><td>{row.requested_by}</td><td>{submissionDate(row.created_at)}</td></>}
              <td>{transferApprovals?<strong>{transferEmployeeName(row)}</strong>:approvalModule(row.kind)}</td>
              <td><Status value={row.state}/></td>
              <td>{!row.trial_number&&<><strong className="approval-stage-count">{Math.min(row.stage+1,steps.length)} / {steps.length}</strong><br/></>}{approvalStage(row)}</td>
              <td className="approval-designation">{approvalDesignation(row,transferApprovals)}</td>
              <td><button onClick={()=>{setLocalReviewChanged(false);setSelected(row);setComments('');setError('');}}>Review</button></td>
              {completed&&<>
                <td><button onClick={()=>setLetter({employee:row,kind:'appointment',serial:rows.length-index})}>View Appointment Letter</button></td>
                <td></td>
                
              </>}
            </tr>;
          })}</tbody>
        </table>
      </div>
    ):<div className="empty">{completed?'No completed employee forms yet.':'No approval requests assigned or submitted yet.'}</div>}
    {selected&&<div className="modal-backdrop"><section className={selected.kind==='employees'?'modal approval-review employee-approval-review':'modal approval-review'} role="dialog" aria-modal="true" aria-labelledby="approval-title">
      <div className="modal-heading">
        <div><h2 id="approval-title">{selected.kind==='employeeTransfers' ? transferEmployeeName(selected)+' · ' : ''}{selected.code} · {selected.name}</h2><p className="approval-requester">Requested by {selected.requested_by}</p></div>
        <button aria-label="Close review" disabled={busy} onClick={()=>setSelected(null)}><X/></button>
      </div>
      <div className="approval-review-body">
        {verify&&!!selected.rejections?.length&&<details className="verify-history" open={selected.state==='REJECTED'}>
          <summary>Rejection history ({selected.rejections.length})</summary>
          {selected.rejections.map((h,i)=><div key={i}><strong>{h.comments||'Reason not recorded'}</strong>
            <div>{h.name||h.actor} · {h.designation||h.step||'Stage '+h.stage} · {submissionDate(h.at)} IST</div></div>)}
        </details>}
        {selected.kind==='employees'?<LocalEmployeeReviewForm key={selected.id+selected.state} readOnly={!canResubmit} submitted={selected.state!=='APPROVED'} owner={actor} record={{id:selected.id,code:selected.code,name:selected.name,data:selected.data}} onChange={setLocalReviewChanged} resubmit={canResubmit?resubmitEmployee:undefined}/>:<ReviewFields data={selected.data}/>}
        <div className="approval-history">
          <h3>Decision history</h3>
          {selected.trial_number&&<p>Final trial approval · {selected.trial_number}</p>}
          {selected.history.length?selected.history.map((h,i)=><p key={i}>Stage {h.stage}: {h.decision} by {h.actor} · {submissionDate(h.at)}<br/>{h.comments}</p>):!selected.trial_number&&<p>No decisions yet.</p>}
        </div>
      </div>
      <ErrorBox message={error}/>
      {selected.state==='PENDING'&&<div className="approval-decision">
        <p>{canDecide?'Review the employee details, then approve this stage or reject with a reason.':selected.kind==='employees'&&localReviewChanged?'Local changes are saved only on this browser. Reset to the submitted form before making an approval decision.':`Awaiting approval from ${stepsFor(selected)[selected.stage]?.approvers.join(' / ')||'the assigned approver'}. Only the assigned approver can approve this stage.`}</p>
        {otpStep&&<div className="leave-otp" aria-label="Directors' OTP">
          <p><b>Directors approve directly; the OTP is the backup when they are out of station.</b> {otpEnterer?(newEmployeeOtp?'The Directors got Approve / Reject and an OTP on the Employee Track bot when you approved. If no Director can approve, ask one for the OTP and enter it here: the employee becomes Active. Press Resend OTP if it expired.':'The Directors can approve in HRMS. If no Director can (out of station), press Request OTP: they get it on the Leave Request bot. Ask any one Director for the OTP and enter it here.'):canDecide?'Approve or reject below. Out of station? Tell Regional HR the OTP from the bot instead.':'Waiting for a Director to approve, or for Regional HR to enter the OTP from a Director.'}</p>
          {otpEnterer&&<div className="form-actions"><button disabled={busy} onClick={()=>void requestOtp()}>{otpNote||newEmployeeOtp?'Resend OTP':'Request OTP from Directors'}</button>
            <label>OTP from a Director<input inputMode="numeric" autoComplete="off" name={`director-otp-${selected?.id||''}`} maxLength={6} value={otp} onChange={e=>setOtp(e.target.value.replace(/\D/g,''))}/></label>
            <button className="primary" disabled={busy||otp.length!==6} onClick={()=>void verifyOtp()}>{busy?'Checking…':'Enter OTP'}</button></div>}
          {otpNote&&<p role="status">{otpNote}</p>}
        </div>}
        {canDecide&&needsHandover(selected)&&<div className="leave-handover">
          <span>Charge handed over to (required for approval)</span>
          {selected.kind==='leaveRequests'&&<small role="status">{chargeLoading?'Loading site employees…':chargeSite&&
            (chargeSite+' · '+chargeEmployees.length+' eligible employees')}</small>}
          <TransferPicker key={selected.id} label="Charge handed over to (required for approval)"
            placeholder="Search by name or employee ID" options={chargeEmployees}
            value={chargeEmployeeId} onChange={setChargeEmployeeId} disabled={busy||chargeLoading}
            clearable clearOnType resultLimit={selected.kind==='leaveRequests'?undefined:50}/>
        </div>}
        {canDecide&&<label className="comments-label">Comments (required for rejection)<textarea maxLength={2000} value={comments} onChange={e=>setComments(e.target.value)}/></label>}
        {canDecide&&selected.kind==='employees'&&<RejectKindChoice name={`reject-kind-${selected.id}`} value={rejectKind} onChange={setRejectKind}/>}
        <div className="form-actions">{canDecide&&<button disabled={busy||!comments.trim()} onClick={()=>void decide('REJECTED')}>{selected.kind!=='employees'?'Reject':rejectKind==='candidate'?'Reject and block the candidate':'Send back for correction'}</button>}{(!otpStep||canDecide)&&<button className="primary" disabled={busy||!canDecide||(needsHandover(selected)&&!chargeEmployeeId)} onClick={()=>void decide('APPROVED')}>{busy?'Saving…':approvalActionLabel(selected)}</button>}</div>
      </div>}
    </section></div>}

    {letter&&<EmployeeLetter employee={letter.employee} kind={letter.kind} serial={letter.serial} close={()=>setLetter(null)}/>}
  </section>;

}

type Summary={counts:{kind:string;status:string;count:number}[];sites:{site:string;count:number}[]};

export function Overview({grant,report,onEmployees,showEmployees}:{grant:string;report:boolean;onEmployees:()=>void;showEmployees:boolean}){

  const[data,setData]=useState<Summary|null>(null),[error,setError]=useState('');

  async function load(){try{setData(await api<Summary>(grant,'summary'));setError('');}catch(e){setError((e as Error).message);}}

  useEffect(()=>{void load();},[grant]);

  const count=(kind:string,status?:string)=>data?.counts.filter(r=>r.kind===kind&&(!status||r.status===status)).reduce((sum,r)=>sum+r.count,0)||0;
  const bySite=useTableSort(data?.sites??[],(row,key)=>key==='count'?row.count:row.site);
  const byModule=useTableSort(data?.counts??[],(row,key)=>key==='count'?row.count:key==='status'?row.status:row.kind);

  return <section className="dashboard-overview"><div className="overview-actions"><button onClick={()=>void load()}><RefreshCw/>Refresh</button>{report&&data&&<button onClick={()=>void downloadExcel('hr-summary.xlsx',['kind','status','count'],data.counts)}><Download/>Export summary</button>}</div><ErrorBox message={error}/>{!data?<p role="status">Loading workforce overview…</p>:<><div className="kpis">{[['Total employees',count('employees')],['Active employees',count('employees','ACTIVE')],['Employee approvals',count('employees','PENDING')],['Leave approvals',count('leaveRequests','PENDING')]].map(([label,value])=><article key={label}><span>{label}</span><strong>{value}</strong><small>Live database count</small></article>)}</div><div className="dashboard-grid"><section className="data-card"><h2>Active employees by site</h2>{data.sites.length?<table><thead><tr><SortableHeader label="Site" sortKey="site" sort={bySite.sort} onSort={bySite.onSort}/><SortableHeader label="Employees" sortKey="count" sort={bySite.sort} onSort={bySite.onSort}/></tr></thead><tbody>{bySite.sorted.map(row=><tr key={row.site}><td>{row.site}</td><td>{row.count}</td></tr>)}</tbody></table>:<p className="empty">Approved employees will appear here.</p>}{showEmployees&&<button onClick={onEmployees}>Open employee directory</button>}</section><section className="data-card"><h2>Module totals</h2>{data.counts.length?<table><thead><tr><SortableHeader label="Module" sortKey="kind" sort={byModule.sort} onSort={byModule.onSort}/><SortableHeader label="Status" sortKey="status" sort={byModule.sort} onSort={byModule.onSort}/><SortableHeader label="Records" sortKey="count" sort={byModule.sort} onSort={byModule.onSort}/></tr></thead><tbody>{byModule.sorted.map(row=><tr key={row.kind+row.status}><td>{row.kind}</td><td><Status value={row.status}/></td><td>{row.count}</td></tr>)}</tbody></table>:<p className="empty">Configure company and location masters, then add employees.</p>}</section></div></>}</section>;

}

export function Audit({grant}:{grant:string}){

  const[rows,setRows]=useState<{id:string;created_at:string;actor:string;action:string;kind:string;record_id:string;detail:Record<string,unknown>}[]>([]),[error,setError]=useState(''),[loading,setLoading]=useState(true);

  async function load(){setLoading(true);try{setRows(await api(grant,'audit'));setError('');}catch(e){setError((e as Error).message);}finally{setLoading(false);}}

  useEffect(()=>{void load();},[grant]);

  const details=(detail:Record<string,unknown>)=>Object.entries(detail).map(([k,v])=>`${k}: ${Array.isArray(v)?v.join(', '):String(v)}`).join(' ');
  const{sorted,sort,onSort}=useTableSort(rows,(row,key)=>key==='when'?row.created_at:key==='who'?row.actor:key==='action'?row.action:key==='record'?`${row.kind} ${String(row.detail.code||row.record_id||'')}`:details(row.detail));

  return <section className="data-card"><div className="data-heading"><div><h2>Audit history</h2><p>Latest 200 database changes. Entries cannot be edited from the app.</p></div><button disabled={loading} onClick={()=>void load()}><RefreshCw/>Refresh</button></div><ErrorBox message={error}/>{loading?<p role="status">Loading audit history…</p>:<div className="table-scroll"><table><thead><tr><SortableHeader label="When" sortKey="when" sort={sort} onSort={onSort}/><SortableHeader label="Who" sortKey="who" sort={sort} onSort={onSort}/><SortableHeader label="Action" sortKey="action" sort={sort} onSort={onSort}/><SortableHeader label="Module / record" sortKey="record" sort={sort} onSort={onSort}/><SortableHeader label="Details" sortKey="details" sort={sort} onSort={onSort}/></tr></thead><tbody>{sorted.map(row=><tr key={row.id}><td>{new Date(row.created_at).toLocaleString()}</td><td>{row.actor}</td><td>{row.action}</td><td>{row.kind}<br/>{String(row.detail.code||row.record_id||'')}</td><td>{Object.entries(row.detail).map(([k,v])=><div key={k}>{k}: {Array.isArray(v)?v.join(', '):String(v)}</div>)}</td></tr>)}</tbody></table>{!rows.length&&<p className="empty">No changes recorded yet.</p>}</div>}</section>;

}



type AdminProfile={name:string;actor?:string;username?:string;email?:string;assignedRole?:string;permissions:{site?:unknown;adminLevel?:unknown}};

export function AccessAdministration({grant,profile,modules,notice}:{grant:string;profile:AdminProfile;modules:Record<string,Module>;notice:(value:string)=>void}){

  const[lookups,setLookups]=useState<Lookup[]>([]),[workflows,setWorkflows]=useState<RecordRow[]>([]),[rules,setRules]=useState<RecordRow[]>([]),[error,setError]=useState(''),[busy,setBusy]=useState(false);

  const[workflow,setWorkflow]=useState({code:'EMP-ONBOARDING',name:'Employee onboarding approval',pm:'',regionHr:'',finalApprover:''});

  const[route,setRoute]=useState({code:'',name:'',siteId:'',workflowId:''});

  const scoped=profile.permissions.site;

  async function load(){try{const[l,w,r]=await Promise.all([api<Lookup[]>(grant,'lookups'),api<{rows:RecordRow[]}>(grant,'records/workflows?page=1&search=&status='),api<{rows:RecordRow[]}>(grant,'records/approvalRules?page=1&search=&status=')]);setLookups(Array.isArray(l)?l:[]);setWorkflows(Array.isArray(w?.rows)?w.rows:[]);setRules(Array.isArray(r?.rows)?r.rows:[]);setError('');}catch(e){setError((e as Error).message);}}

  useEffect(()=>{void load();},[grant]);

  const sites=lookups.filter(item=>item.kind==='sites');
  const workflowSort=useTableSort(workflows,(row,key)=>key==='workflow'?row.code:key==='order'?String(row.data.approvers):row.status);
  const ruleSort=useTableSort(rules,(row,key)=>key==='rule'?row.code:key==='site'?sites.find(site=>site.id===row.data.siteId)?.name||'All sites':key==='workflow'?workflows.find(item=>item.id===row.data.workflowId)?.name||String(row.data.workflowId):row.status);

  async function saveWorkflow(event:FormEvent){event.preventDefault();setBusy(true);setError('');try{await api(grant,'records/workflows','POST',{code:workflow.code,name:workflow.name,approvers:[workflow.pm,workflow.regionHr,workflow.finalApprover].join(',')});notice('Employee approval workflow saved');await load();}catch(e){setError((e as Error).message);}finally{setBusy(false);}}

  async function saveRoute(event:FormEvent){event.preventDefault();setBusy(true);setError('');try{await api(grant,'records/approvalRules','POST',{code:route.code,name:route.name,target:'employees',workflowId:route.workflowId,companyId:'',siteId:route.siteId});notice('Site approval route saved');setRoute({...route,code:'',name:'',siteId:''});await load();}catch(e){setError((e as Error).message);}finally{setBusy(false);}}

  return <div className="administration-grid"><section className="data-card"><h2>Access source</h2><p>User sign-in, HR role, menus, and assigned site or sites are controlled in Caliber Pulse. The API applies that site scope to every employee read, edit, submission, approval, and audit request.</p><dl className="detail-grid"><div><dt>User</dt><dd>{profile.name}</dd></div><div><dt>Role</dt><dd>{profile.assignedRole||'Assigned in Pulse'}</dd></div><div><dt>Approval username</dt><dd>{profile.actor||profile.username||profile.email}</dd></div><div><dt>Site scope</dt><dd>{typeof scoped==='string'?scoped:JSON.stringify(scoped??'All sites')}</dd></div><div><dt>Administration level</dt><dd>{String(profile.permissions.adminLevel||'Not specified')}</dd></div></dl><a href="https://pulse.cmll.in" target="_blank" rel="noreferrer">Manage user access in Caliber Pulse ↗</a></section><section className="data-card"><h2>Employee approval workflow</h2><p>Enter the Pulse usernames in approval order. The joining form remains unchanged; Site HR is the submitting user.</p><ErrorBox message={error}/>{modules.workflows?.canWrite?<form className="admin-workflow-form" onSubmit={saveWorkflow}><label>Workflow code<input required value={workflow.code} onChange={e=>setWorkflow({...workflow,code:e.target.value})}/></label><label>Workflow name<input required value={workflow.name} onChange={e=>setWorkflow({...workflow,name:e.target.value})}/></label><label>1 · Site PM username<input required value={workflow.pm} onChange={e=>setWorkflow({...workflow,pm:e.target.value})}/></label><label>2 · Region HR username<input required value={workflow.regionHr} onChange={e=>setWorkflow({...workflow,regionHr:e.target.value})}/></label><label>3 · CMD / Director / VP username<input required value={workflow.finalApprover} onChange={e=>setWorkflow({...workflow,finalApprover:e.target.value})}/></label><button className="primary" disabled={busy}>Save workflow</button></form>:<p>You have read-only Administration access.</p>}{workflows.length>0&&<div className="table-scroll"><table><thead><tr><SortableHeader label="Workflow" sortKey="workflow" sort={workflowSort.sort} onSort={workflowSort.onSort}/><SortableHeader label="Approval order" sortKey="order" sort={workflowSort.sort} onSort={workflowSort.onSort}/><SortableHeader label="Status" sortKey="status" sort={workflowSort.sort} onSort={workflowSort.onSort}/></tr></thead><tbody>{workflowSort.sorted.map(row=><tr key={row.id}><td>{row.code}<br/>{row.name}</td><td>{String(row.data.approvers).split(',').map((name,index)=><div key={name}>{index+1}. {name}</div>)}</td><td><Status value={row.status}/></td></tr>)}</tbody></table></div>}</section><section className="data-card"><h2>Site approval routing</h2><p>Connect each office or mine site to one employee workflow. A site-specific rule takes priority and prevents records from being sent to another site's PM.</p>{modules.approvalRules?.canWrite&&<form className="admin-workflow-form" onSubmit={saveRoute}><label>Rule code<input required value={route.code} onChange={e=>setRoute({...route,code:e.target.value})}/></label><label>Rule name<input required value={route.name} onChange={e=>setRoute({...route,name:e.target.value})}/></label><label>Site<select required value={route.siteId} onChange={e=>setRoute({...route,siteId:e.target.value})}><option value="">Select site</option>{siteIdChoices(sites,route.siteId).map(site=><option key={site.value} value={site.value}>{site.label}</option>)}</select></label><label>Workflow<select required value={route.workflowId} onChange={e=>setRoute({...route,workflowId:e.target.value})}><option value="">Select workflow</option>{workflows.filter(row=>row.status==='ACTIVE').map(row=><option key={row.id} value={row.id}>{row.code} · {row.name}</option>)}</select></label><button className="primary" disabled={busy}>Save site route</button></form>}{rules.length>0&&<div className="table-scroll"><table><thead><tr><SortableHeader label="Rule" sortKey="rule" sort={ruleSort.sort} onSort={ruleSort.onSort}/><SortableHeader label="Site" sortKey="site" sort={ruleSort.sort} onSort={ruleSort.onSort}/><SortableHeader label="Workflow" sortKey="workflow" sort={ruleSort.sort} onSort={ruleSort.onSort}/><SortableHeader label="Status" sortKey="status" sort={ruleSort.sort} onSort={ruleSort.onSort}/></tr></thead><tbody>{ruleSort.sorted.map(row=><tr key={row.id}><td>{row.code}<br/>{row.name}</td><td>{sites.find(site=>site.id===row.data.siteId)?.name||'All sites'}</td><td>{workflows.find(item=>item.id===row.data.workflowId)?.name||String(row.data.workflowId)}</td><td><Status value={row.status}/></td></tr>)}</tbody></table></div>}</section><section className="data-card"><h2>How access is enforced</h2><ol><li>Site HR creates and submits only employees belonging to their assigned Pulse site.</li><li>The site rule routes the request to that site's PM.</li><li>After PM approval, the same request moves to Region HR, then CMD / Director / VP.</li><li>Employee Verify receives the fully approved employee; Completed Form stores the verified result.</li><li>Every creation, edit, submission, and decision remains in Audit Logs.</li></ol></section></div>;

}



function AudioReason({value,disabled,change,error}:{value:string;disabled:boolean;change:(value:string)=>void;error:(value:string)=>void}){

 return <><input aria-label="Upload audio reason" type="file" accept="audio/mpeg,audio/mp3,audio/mp4,audio/wav,audio/x-wav,audio/webm,audio/ogg" disabled={disabled} onChange={e=>{const file=e.target.files?.[0];if(!file)return;if(file.size>500*1024||!/^audio\/(mpeg|mp3|mp4|wav|x-wav|webm|ogg)$/.test(file.type)){error('Choose an MP3, M4A, WAV, WebM or OGG file up to 500 KB');e.target.value='';return;}const reader=new FileReader();reader.onerror=()=>error('Unable to read audio file');reader.onload=()=>{change(String(reader.result));error('');};reader.readAsDataURL(file);}}/>{value&&<><audio controls preload="none" src={value}/>{!disabled&&<button type="button" onClick={()=>change('')}>Remove audio</button>}</>}</>;

}

