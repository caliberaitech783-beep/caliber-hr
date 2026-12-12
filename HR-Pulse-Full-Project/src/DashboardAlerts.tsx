import {useEffect,useState} from 'react';
import {api} from './api';
import {StepSection} from './steps/StepSection';
import {SortableHeader,useTableSort} from './sorting/SortableHeader';
import ImportPreview from './smartPrint/ImportPreview';

/* Dashboard (owner, 12 Dec 2026): pending joining approvals and incomplete entries office by office, and alerts for
   employee, site and vehicle documents that are pending, expired or expiring this month. */

export type JoiningRow={id:string;code:string;name:string;designation:string;department:string;siteId:string;site:string;status:string;
  step:string;waitingOn:string[];submittedBy:string;since:string;attachments:string[];errors:string[]};
type Joinings={all:boolean;rows:JoiningRow[]};
export type DocumentAlert={category:'EMPLOYEE'|'SITE'|'VEHICLE';siteId:string;site:string;name:string;code:string;vehicleNo?:string;docType:string;expiry:string;status:string};
type Documents={today:string;documentTypes:{SITE:string[];VEHICLE:string[]};sites:{id:string;name:string}[];
  counts:{siteId:string;site:string;expired:number;expiring:number;pending:number}[];alerts:DocumentAlert[]};
type SavedDocument={id:string;category:string;docType:string;vehicleNo:string;reference:string;expiry:string;fileName:string|null};

export const showDate=(value:string)=>{const m=String(value||'').match(/^(\d{4})-(\d{2})-(\d{2})/);return m?`${m[3]}-${m[2]}-${m[1]}`:'';};
const many=(count:number,one:string,more=one+'s')=>`${count.toLocaleString('en-IN')} ${count===1?one:more}`;

export const joiningState=(row:JoiningRow)=>row.status==='PENDING'
  ?`Waiting: ${row.step}${row.waitingOn.length?` (${row.waitingOn.join(', ')})`:''}`
  :row.status==='DRAFT'?'Not submitted':row.status==='REJECTED'?'Rejected':'Joined';

export function officeCounts(rows:JoiningRow[]){
  const offices=new Map<string,{site:string;waiting:number;drafts:number;rejected:number;attachments:number;errors:number}>();
  for(const row of rows){
    const line=offices.get(row.site)||{site:row.site,waiting:0,drafts:0,rejected:0,attachments:0,errors:0};
    offices.set(row.site,line);
    if(row.status==='PENDING')line.waiting++;
    else if(row.status==='DRAFT')line.drafts++;
    else if(row.status==='REJECTED')line.rejected++;
    if(row.attachments.length)line.attachments++;
    if(row.errors.length)line.errors++;
  }
  return [...offices.values()].sort((a,b)=>a.site.localeCompare(b.site));
}

/** The line shown on every Dashboard view, so nothing waits unseen. It stays away when there is nothing to read. */
export function DashboardAlertStrip({grant,open}:{grant:string;open:(tab:'Pending Approvals'|'Alerts & Notifications')=>void}){
  const [joinings,setJoinings]=useState<JoiningRow[]|null>(null);
  const [documents,setDocuments]=useState<Documents['counts']|null>(null);
  useEffect(()=>{
    let active=true;
    api<Joinings>(grant,'dashboard/joinings').then(result=>{if(active&&Array.isArray(result?.rows))setJoinings(result.rows.filter(row=>Array.isArray(row?.attachments)));}).catch(()=>{});
    api<Documents>(grant,'dashboard/documents').then(result=>{if(active&&Array.isArray(result?.counts))setDocuments(result.counts);}).catch(()=>{});
    return()=>{active=false;};
  },[grant]);
  if(!joinings&&!documents)return null;
  const waiting=joinings?.filter(row=>row.status==='PENDING').length||0;
  const incomplete=joinings?.filter(row=>row.attachments.length||row.errors.length).length||0;
  const total=(key:'expired'|'expiring'|'pending')=>documents?.reduce((sum,row)=>sum+row[key],0)||0;
  return <div className="dashboard-alert-strip" role="status" aria-label="Dashboard alerts">
    {joinings&&<button type="button" onClick={()=>open('Pending Approvals')}>Joining approvals pending: <strong>{waiting}</strong> · incomplete entries: <strong>{incomplete}</strong></button>}
    {documents&&<button type="button" onClick={()=>open('Alerts & Notifications')}>Documents: <strong>{total('expired')}</strong> expired · <strong>{total('expiring')}</strong> expiring this month · <strong>{total('pending')}</strong> pending</button>}
  </div>;
}

export function JoiningDashboard({grant}:{grant:string}){
  const [data,setData]=useState<Joinings|null>(null);
  const [error,setError]=useState('');
  const [site,setSite]=useState('');
  const [refresh,setRefresh]=useState(0);
  useEffect(()=>{
    let active=true;
    api<Joinings>(grant,'dashboard/joinings').then(result=>{if(active){setData(result);setError('');}}).catch(e=>{if(active)setError((e as Error).message);});
    return()=>{active=false;};
  },[grant,refresh]);
  const rows=Array.isArray(data?.rows)?data.rows.filter(row=>Array.isArray(row?.attachments)):[];
  const offices=officeCounts(rows);
  const officeSort=useTableSort(offices,(line,key)=>line[key as keyof typeof line]);
  const people=rows.filter(row=>!site||row.site===site);
  const peopleSort=useTableSort(people,(row,key)=>key==='status'?joiningState(row):key==='attachments'?row.attachments.join(', '):key==='errors'?row.errors.join(', '):String(row[key as keyof JoiningRow]??''));
  const officeHead=[['site','Office'],['waiting','Waiting for approval'],['drafts','Not submitted'],['rejected','Rejected'],['attachments','Attachments missing'],['errors','Data to correct']];
  const peopleHead=[['code','Employee ID'],['name','Employee'],['designation','Designation'],['site','Office'],['status','Status'],['since','Since'],['attachments','Attachments missing'],['errors','Data to correct']];
  const total=(key:'waiting'|'drafts'|'rejected'|'attachments'|'errors')=>offices.reduce((sum,line)=>sum+line[key],0);
  return <section className="data-card">
    <div className="data-heading"><div><h2>Pending joinings and employee entries</h2>
      <p>{data?.all?'Every site and office together.':'Your own site or office.'}</p></div>
      <button type="button" onClick={()=>setRefresh(value=>value+1)}>Refresh</button>
    </div>
    {error?<p role="alert" className="error">{error}</p>:!data?<p role="status">Loading pending entries…</p>:!rows.length?<p>Nothing is pending.</p>:<>
      <StepSection step={1} title="Offices" list="Pending joinings · offices" note="Press an office for its employees.">
        <div className="table-scroll"><table>
          <thead><tr>{officeHead.map(([key,label])=><SortableHeader key={key} label={label} sortKey={key} sort={officeSort.sort} onSort={officeSort.onSort}/>)}</tr></thead>
          <tbody>{officeSort.sorted.map(line=><tr key={line.site} className={'step-line'+(line.site===site?' step-picked':'')}>
            <td><button type="button" className="step-open" aria-pressed={line.site===site} onClick={()=>setSite(line.site)}>{line.site}</button></td>
            <td>{line.waiting}</td><td>{line.drafts}</td><td>{line.rejected}</td><td>{line.attachments}</td><td>{line.errors}</td></tr>)}
            <tr><td><button type="button" className="step-open" aria-pressed={!site} onClick={()=>setSite('')}>All offices</button></td>
              <td>{total('waiting')}</td><td>{total('drafts')}</td><td>{total('rejected')}</td><td>{total('attachments')}</td><td>{total('errors')}</td></tr>
          </tbody></table></div>
      </StepSection>
      <StepSection step={2} key={site} title={`${site||'All offices'} · Employees`} list="Pending joinings · employees" note={many(people.length,'employee')}>
        <div className="table-scroll"><table>
          <thead><tr>{peopleHead.map(([key,label])=><SortableHeader key={key} label={label} sortKey={key} sort={peopleSort.sort} onSort={peopleSort.onSort}/>)}</tr></thead>
          <tbody>{peopleSort.sorted.map(row=><tr key={row.id}><td>{row.code}</td><td>{row.name}</td><td>{row.designation}</td><td>{row.site}</td>
            <td>{joiningState(row)}</td><td>{showDate(row.since)}</td><td>{row.attachments.join(', ')||'—'}</td><td>{row.errors.join(', ')||'—'}</td></tr>)}</tbody>
        </table></div>
      </StepSection>
    </>}
  </section>;
}

const categoryName={EMPLOYEE:'Employee',SITE:'Site',VEHICLE:'Vehicle'} as const;
const readBase64=(file:File)=>new Promise<string>((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(',')[1]||'');reader.onerror=()=>reject(new Error('Unable to read the file'));reader.readAsDataURL(file);});

const IMPORT_COLUMNS=[['category','Site / Vehicle'],['site','Site'],['vehicleNo','Vehicle Number'],['docType','Document'],['expiry','Expiry Date'],['reference','Reference']] as const;
type ImportLine={category:string;siteId:string;site:string;vehicleNo:string;docType:string;expiry:string;reference:string};

/** Lines of the workbook, by heading. A line with a vehicle number is a vehicle document. */
export async function readDocumentSheet(file:File,sites:{id:string;name:string}[]){
  const XLSX=await import('xlsx');
  const book=XLSX.read(await file.arrayBuffer(),{cellDates:true});
  const raw=XLSX.utils.sheet_to_json<Record<string,unknown>>(book.Sheets[book.SheetNames[0]],{defval:''});
  const key=(value:string)=>value.toUpperCase().replace(/[^A-Z]/g,'');
  const lines:ImportLine[]=[],problems:{where:string;message:string}[]=[];
  raw.forEach((row,index)=>{
    const cells=new Map(Object.entries(row).map(([heading,value])=>[key(heading),value]));
    const pick=(...names:string[])=>{for(const name of names){const value=cells.get(name);if(value!==undefined&&value!=='')return value;}return '';};
    const day=pick('EXPIRYDATE','EXPIRY','VALIDUPTO');
    const expiry=day instanceof Date?new Date(day.getTime()+12*3600000).toISOString().slice(0,10):String(day).trim();
    const siteName=String(pick('SITE','SITENAME')).trim(),vehicleNo=String(pick('VEHICLENUMBER','VEHICLENO','REGISTRATIONNO')).trim();
    const site=sites.find(item=>item.name.toLowerCase()===siteName.toLowerCase());
    const docType=String(pick('DOCUMENT','DOCUMENTTYPE')).trim();
    if(!site){problems.push({where:`Row ${index+2}`,message:siteName?`Site "${siteName}" is not one of your sites`:'Site is missing'});return;}
    if(!docType||!expiry){problems.push({where:`Row ${index+2}`,message:'Document and Expiry Date are needed'});return;}
    lines.push({category:vehicleNo?'VEHICLE':'SITE',siteId:site.id,site:site.name,vehicleNo,docType,expiry,reference:String(pick('REFERENCE','POLICYNUMBER','NUMBER')).trim()});
  });
  return {lines,problems};
}

export function DocumentAlerts({grant}:{grant:string}){
  const [data,setData]=useState<Documents|null>(null);
  const [site,setSite]=useState('');
  const [saved,setSaved]=useState<SavedDocument[]>([]);
  const [error,setError]=useState('');
  const [message,setMessage]=useState('');
  const [busy,setBusy]=useState(false);
  const [refresh,setRefresh]=useState(0);
  const [category,setCategory]=useState<'SITE'|'VEHICLE'>('SITE');
  const [sheet,setSheet]=useState<{name:string;lines:ImportLine[];problems:{where:string;message:string}[]}|null>(null);
  useEffect(()=>{
    let active=true;
    api<Documents>(grant,'dashboard/documents'+(site?`?site=${site}`:'')).then(result=>{if(active){setData(result);setError('');}}).catch(e=>{if(active)setError((e as Error).message);});
    if(site)api<SavedDocument[]>(grant,'site-documents?site='+site).then(result=>{if(active)setSaved(Array.isArray(result)?result:[]);}).catch(e=>{if(active)setError((e as Error).message);});
    else setSaved([]);
    return()=>{active=false;};
  },[grant,site,refresh]);

  const counts=data?.counts||[],siteName=data?.sites.find(item=>item.id===site)?.name||'';
  const alerts=data?.alerts||[];
  const countSort=useTableSort(counts,(row,key)=>row[key as keyof typeof row]);
  const alertSort=useTableSort(alerts,(row,key)=>key==='category'?categoryName[row.category]:String(row[key as keyof DocumentAlert]??''));

  async function change(body:object,done:string){
    setBusy(true);setError('');setMessage('');
    try{await api(grant,'site-documents','POST',body);setMessage(done);setRefresh(value=>value+1);return true;}
    catch(e){setError((e as Error).message);return false;}
    finally{setBusy(false);}
  }
  async function add(form:HTMLFormElement){
    const fields=new FormData(form),file=fields.get('file') as File;
    const done=await change({action:'save',siteId:site,category,docType:fields.get('docType'),vehicleNo:fields.get('vehicleNo')||'',
      reference:fields.get('reference'),expiry:fields.get('expiry'),...(file?.size?{name:file.name,content:await readBase64(file)}:{})},'Document saved.');
    if(done)form.reset();
  }
  async function view(row:SavedDocument){
    try{
      const file=await api<{name:string;mime:string;content:string}>(grant,'site-documents?id='+row.id);
      const bytes=Uint8Array.from(atob(file.content),char=>char.charCodeAt(0));
      const url=URL.createObjectURL(new Blob([bytes],{type:file.mime})),link=document.createElement('a');
      link.href=url;link.download=file.name;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
    }catch(e){setError((e as Error).message);}
  }

  return <section className="data-card">
    <div className="data-heading"><div><h2>Document alerts</h2>
      <p>Employee (VTC, IME / PME, driving licence), site and vehicle documents that are pending, expired or expiring this month.</p></div>
      <button type="button" onClick={()=>setRefresh(value=>value+1)}>Refresh</button>
    </div>
    {error&&<p role="alert" className="error">{error}</p>}
    {message&&<p role="status">{message}</p>}
    {!data?!error&&<p role="status">Loading document alerts…</p>:<>
      <StepSection step={1} title="Sites" list="Document alerts · sites" note="Press a site for the names, vehicle numbers and dates, and to add its documents.">
        {counts.length?<div className="table-scroll"><table>
          <thead><tr>{[['site','Site'],['expired','Expired'],['expiring','Expiring this month'],['pending','Pending']].map(([key,label])=><SortableHeader key={key} label={label} sortKey={key} sort={countSort.sort} onSort={countSort.onSort}/>)}</tr></thead>
          <tbody>{countSort.sorted.map(row=><tr key={row.siteId} className={'step-line'+(row.siteId===site?' step-picked':'')}>
            <td><button type="button" className="step-open" aria-pressed={row.siteId===site} onClick={()=>setSite(row.siteId)}>{row.site}</button></td>
            <td>{row.expired}</td><td>{row.expiring}</td><td>{row.pending}</td></tr>)}</tbody>
        </table></div>:<p>No document alerts.</p>}
        <label className="file-label">Site <select aria-label="Site for documents" value={site} onChange={event=>setSite(event.target.value)}><option value="">Choose a site</option>{data.sites.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
      </StepSection>
      {site&&<StepSection key={site} step={2} title={`${siteName} · Alerts`} list="Document alerts · lines" note={many(alerts.length,'alert')}>
        {alerts.length?<div className="table-scroll"><table>
          <thead><tr>{[['category','Type'],['name','Employee / Site / Vehicle Number'],['code','Employee ID'],['docType','Document'],['expiry','Expiry date'],['status','Status']].map(([key,label])=><SortableHeader key={key} label={label} sortKey={key} sort={alertSort.sort} onSort={alertSort.onSort}/>)}</tr></thead>
          <tbody>{alertSort.sorted.map(row=><tr key={[row.category,row.code,row.name,row.docType].join('|')}><td>{categoryName[row.category]}</td><td>{row.name}</td><td>{row.code||'—'}</td>
            <td>{row.docType}</td><td>{showDate(row.expiry)||'—'}</td><td>{row.status}</td></tr>)}</tbody>
        </table></div>:<p>No alerts for this site.</p>}
        <h4>Site and vehicle documents of {siteName}</h4>
        <form className="document-register-form" onSubmit={event=>{event.preventDefault();void add(event.currentTarget);}}>
          <label>For<select value={category} onChange={event=>setCategory(event.target.value as 'SITE'|'VEHICLE')}><option value="SITE">Site</option><option value="VEHICLE">Vehicle</option></select></label>
          {category==='VEHICLE'&&<label>Vehicle number<input name="vehicleNo" required maxLength={20}/></label>}
          <label>Document<select name="docType" key={category}>{data.documentTypes[category].map(type=><option key={type}>{type}</option>)}</select></label>
          <label>Policy / licence no.<input name="reference" maxLength={200}/></label>
          <label>Expiry date<input name="expiry" type="date" required/></label>
          <label>Copy (up to 1 MB)<input name="file" type="file" accept=".pdf,.doc,.docx,.png,.jpg,.jpeg"/></label>
          <button type="submit" disabled={busy}>Save document</button>
        </form>
        <label className="file-label" title="Headings: Site, Vehicle Number, Document, Expiry Date, Reference">Import Excel
          <input aria-label="Import site and vehicle documents" type="file" accept=".xlsx,.xls" disabled={busy} onChange={async event=>{
            const file=event.target.files?.[0];event.target.value='';
            if(!file)return;
            try{setSheet({name:file.name,...await readDocumentSheet(file,data.sites)});}catch(e){setError((e as Error).message);}
          }}/>
        </label>
        {saved.length>0&&<div className="table-scroll" data-smart-print-list="Site and vehicle documents"><table>
          <thead><tr><th>Vehicle number</th><th>Document</th><th>Reference</th><th>Expiry date</th><th>Copy</th><th></th></tr></thead>
          <tbody>{saved.map(row=><tr key={row.id}><td>{row.vehicleNo||'—'}</td><td>{row.docType}</td><td>{row.reference}</td><td>{showDate(row.expiry)}</td>
            <td>{row.fileName?<button type="button" onClick={()=>void view(row)}>Download</button>:'Not uploaded'}</td>
            <td><button type="button" disabled={busy} onClick={()=>{if(window.confirm(`Delete ${row.docType}${row.vehicleNo?' of '+row.vehicleNo:''}?`))void change({action:'delete',id:row.id},'Document deleted.');}}>Delete</button></td></tr>)}</tbody>
        </table></div>}
      </StepSection>}
    </>}
    {sheet&&<ImportPreview title="Import site and vehicle documents" fileName={sheet.name} columns={IMPORT_COLUMNS.map(([key,label])=>({key,label}))}
      rows={sheet.lines.map(line=>({...line,category:line.category==='SITE'?'Site':'Vehicle'}))} problems={sheet.problems} unit={['document','documents']}
      onImport={async indexes=>{
        await api(grant,'site-documents','POST',{action:'import',lines:indexes.map(index=>sheet.lines[index])});
        setSheet(null);setMessage(`${many(indexes.length,'document')} imported.`);setRefresh(value=>value+1);
      }} onClose={()=>setSheet(null)}/>}
  </section>;
}
