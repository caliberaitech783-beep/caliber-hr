/* Employee Master › View details, block wise (owner, 23 Dec 2026, with View of CMLL22921 showing nine lines: "why only
   a few details are showing, it should show the block wise data"; shown docs/Employee-View-Blocks-Preview.html with nine
   points, "Yes, build it").

   The blocks are the tabs of Employee Master, and every detail is the list's own value of that line (the page hands
   them over as `blocks`), so View can never say something the list does not. Nothing more is asked of the server for
   them: only the record origin and, when the Assets block is opened, what the person
   holds. A plain <div>, never a <dialog>: the Print/Export menu and Smart Print are drawn on the page's own layer. */
import {useEffect,useRef,useState} from 'react';
import {api} from './api';
import SmartPrintToolbar from './smartPrint/SmartPrintToolbar';
import type {HeldAsset} from './EmployeeMasterAssets';
import EmployeeDocumentViewer,{DOCUMENTS_BLOCK,documentStore,documentType,releaseDocuments,type ViewDocument} from './EmployeeDocumentViewer';
import DocumentIntake from './DocumentIntake';
import {EMPLOYEE_DOCUMENT_NAMES} from './employeeUpdateSections';
import './employee-view.css';

export type ViewItem={key:string;label:string;value:string;/** how many different values the line holds for it */multi?:number};
/** assets: read from the asset register when opened. */
export type ViewBlock={name:string;items:ViewItem[];assets?:boolean};
type Person={id:string;name:string;employeeId:string;site:string;designation?:string;status?:string;source?:'joining'|'trial'};
type Details={name:string;sources:{label:string;fields:[string,string][]}[];source?:'joining';joined?:{code:string;status:string}};
type Show='all'|'filled'|'blank';
/** A scan of the employee form, as the server lists it (person-scans.mjs). joiningNewer: the joining form holds a newer file of that line. */
type Scan={kind:string;documentType:string;title:string;name:string;by:string;at:string;joiningNewer:boolean};
const same=(a:string,b:string)=>a.toLowerCase().replace(/[^a-z0-9]/g,'')===b.toLowerCase().replace(/[^a-z0-9]/g,'');
const day=(iso:string)=>{const at=new Date(iso);return Number.isNaN(at.getTime())?'':at.toLocaleString('en-IN',{timeZone:'Asia/Kolkata',day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'});};
type Props={employee:Person;blocks:ViewBlock[];tone:string;accent?:string;grant:string;onClose:()=>void;onAssets:()=>void;/** something of the record was saved from here (a first licence entry) */onRecord?:()=>void};
/* No document is taken for a person who has left (server/person-scans.mjs refuses it too). */
const LEFT=/^(left|exited|terminated|absconded|inactive|resigned)$/i;

const COLUMNS=[{key:'block',label:'Block'},{key:'detail',label:'Detail'},{key:'entry',label:'Entry'}];
const initials=(name:string)=>name.trim().split(/\s+/).filter(Boolean).slice(0,2).map(word=>word[0]).join('').toUpperCase();
const assetLine=(asset:HeldAsset)=>[asset.makeModel||asset.name,asset.serial,asset.issuedOn&&`since ${asset.issuedOn}`].filter(Boolean).join(' · ');

export default function EmployeeView({employee,blocks:given,tone,accent,grant,onClose:leaveView,onAssets,onRecord}:Props){
  const [open,setOpen]=useState(0);
  const [show,setShow]=useState<Show>('all');
  const [details,setDetails]=useState<Details>();
  const [error,setError]=useState('');
  const [assets,setAssets]=useState<HeldAsset[]>();
  const [assetsError,setAssetsError]=useState('');
  /* Document Checklist (owner, 29 Dec 2026): a filled document opens with the details to check it against. */
  const [viewing,setViewing]=useState<number>();
  /* The files opened stay while this View is open, so a document opened again is on screen at once. */
  const opened=useRef(documentStore());
  useEffect(()=>{const store=opened.current;return ()=>releaseDocuments(store);},[]);
  const closeButton=useRef<HTMLButtonElement>(null);
  /* Asked 29 Dec 2026 ("all three things should be saved in a document checklist which is there in employee master";
     "Yes, build it"): the Aadhaar card, driving licence and bank passbook scans of the employee form stand on the
     checklist's own lines. One copy: they are read from where the form keeps them, so "Scan again" there is what shows
     here. Where the joining form holds a newer file of the line, the form's shows (the newer one shows). */
  const [scans,setScans]=useState<Scan[]>([]);
  const [scansError,setScansError]=useState('');
  /* Upload documents (31 Dec 2026, DocumentIntake.tsx): only for a login that may edit the employee form (mayAdd). Pages not
     saved yet are never dropped by a press beside the window: leaving asks once. */
  const [mayAdd,setMayAdd]=useState(false),[adding,setAdding]=useState(false),[said,setSaid]=useState(''),[again,setAgain]=useState(0),[leaving,setLeaving]=useState<{go:()=>void}>();
  const unsaved=useRef(false);
  const guarded=(go:()=>void)=>{if(unsaved.current)setLeaving({go});else go();};
  const onClose=()=>guarded(leaveView);
  useEffect(()=>{
    let active=true;
    setScansError('');
    api<{documents:Scan[];mayAdd?:boolean}>(grant,`employee-master-register/${employee.id}/scans`).then(result=>{if(active){setScans(result?.documents??[]);setMayAdd(result?.mayAdd===true);}})
      .catch(problem=>{if(active)setScansError((problem as Error)?.message||'not read');});
    return ()=>{active=false;};
  },[grant,employee.id,again]);
  const scansOf=(label:string,value:string)=>scans.filter(scan=>same(scan.documentType,documentType(label))&&!(value&&scan.joiningNewer));
  const blocks:ViewBlock[]=given.map(entry=>{
    if(entry.name!==DOCUMENTS_BLOCK)return entry;
    const items=entry.items.map(item=>{const own=scansOf(item.label,item.value);return own.length?{...item,value:own.map(scan=>scan.name).join(' · ')}:item;});
    // A checklist line the list does not carry is added, so a scan is never left out.
    const more:ViewItem[]=[...new Set(scans.map(scan=>scan.documentType))].filter(type=>!entry.items.some(item=>same(type,documentType(item.label))))
      .map(type=>({key:'scan:'+type,label:type,value:scansOf(type,'').map(scan=>scan.name).join(' · ')}));
    // Every document of the checklist has its line, also the ones no workbook or form of the list names (31 Dec 2026).
    const all=[...items,...more],blank:ViewItem[]=EMPLOYEE_DOCUMENT_NAMES.filter(type=>!all.some(item=>same(type,documentType(item.label)))).map(type=>({key:'document:'+type,label:type,value:''}));
    return {...entry,items:[...all,...blank]};
  });
  const block=blocks[open]??blocks[0];

  useEffect(()=>{
    let active=true;
    setError('');
    api<Details>(grant,`employee-master-register/${employee.id}`).then(result=>{if(active)setDetails(result);})
      .catch(problem=>{if(active)setError(problem.message);});
    return ()=>{active=false;};
  },[grant,employee.id]);

  const readAssets=()=>api<{assets:HeldAsset[]}>(grant,'asset-management/person?'+new URLSearchParams({number:employee.employeeId})).then(result=>result.assets??[]);
  useEffect(()=>{
    if(!block?.assets||assets)return;
    let active=true;
    setAssetsError('');
    readAssets().then(list=>{if(active)setAssets(list);}).catch(problem=>{if(active)setAssetsError(problem.message);});
    return ()=>{active=false;};
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[block?.assets,assets,grant,employee.employeeId]);

  const close=useRef(onClose);
  close.current=onClose;
  useEffect(()=>{
    closeButton.current?.focus({preventScroll:true});
    // Escape closes the window, unless Smart Print or a menu of its own is open on top of it.
    const key=(event:KeyboardEvent)=>{if(event.key==='Escape'&&!document.querySelector('.smart-print-backdrop,.sp-menu-popover,.edv-veil'))close.current();};
    document.addEventListener('keydown',key);
    return ()=>document.removeEventListener('keydown',key);
  },[]);

  /** Print/Export: every block one under the other, Block · Detail · Entry. */
  async function printRows(){
    let held=assets;
    if(!held&&blocks.some(entry=>entry.assets))held=await readAssets().catch(()=>[]);
    return {columns:COLUMNS,rows:blocks.flatMap(entry=>entry.assets
      ?(held??[]).map(asset=>({block:entry.name,detail:[asset.category,asset.tag].filter(Boolean).join(' '),entry:assetLine(asset)}))
      :entry.items.map(item=>({block:entry.name,detail:item.label,entry:item.value})))};
  }

  const count=(entry:ViewBlock)=>{
    if(entry.assets)return assets?(assets.length?`${assets.length} held`:'none'):'';
    const items=entry.items,filled=items.filter(item=>item.value).length;
    return items.length?`${filled} / ${items.length}`:'nothing';
  };
  const items=block?.items??[];
  const filled=items.filter(item=>item.value).length;
  const listed=items.filter(item=>show==='all'||(show==='filled')===Boolean(item.value));
  const documents:ViewDocument[]=(blocks.find(entry=>entry.name===DOCUMENTS_BLOCK)?.items??[]).filter(item=>item.value).flatMap(item=>{
    const own=scansOf(item.label,given.find(entry=>entry.name===DOCUMENTS_BLOCK)?.items.find(one=>one.key===item.key)?.value??'');
    return own.length?own.map(scan=>({label:item.label,file:scan.name,scan:scan.kind,title:own.length>1?scan.title:undefined,
      note:`Uploaded in HR Pulse${scan.by?` · uploaded by ${scan.by}`:''}${day(scan.at)?` on ${day(scan.at)}`:''}`})):[{label:item.label,file:item.value}];
  });
  const codes=[...new Set([employee.employeeId,details?.joined?.code].filter((code):code is string=>!!code))];
  const origin=employee.source==='joining'||details?.source==='joining'
    ?'Joined through HR Pulse: these are the joining form’s details.'
    :details?.joined?`Joined through HR Pulse (joining form ${details.joined.code}, ${details.joined.status}), listed with its Excel line: the joining form’s details, the Excel line’s where the form has none.`
    :details?`Imported from Excel${details.sources.length?` · ${details.sources.length} workbook row${details.sources.length>1?'s':''}`:''}.`:'';

  return <div className="ev-shade" onMouseDown={event=>{if(event.target===event.currentTarget)onClose();}}>
    <div className="ev-box" role="dialog" aria-modal="true" aria-labelledby="ev-title">
      <div className="ev-head">
        <span className="ev-avatar" aria-hidden="true">{initials(employee.name)}</span>
        <div className="ev-who">
          <h2 id="ev-title">{employee.name}</h2>
          <p>{[employee.employeeId,employee.designation,employee.site].filter(Boolean).join(' · ')}
            {employee.status&&<span className={`em-status tone-${tone}`}><i aria-hidden="true"/>{employee.status}</span>}</p>
        </div>
        <div className="ev-actions">
          <button type="button" disabled title="Use HR Analytics with RHR OTP">Edit</button>
          <button type="button" className="ev-close" ref={closeButton} onClick={onClose}>Close details</button>
        </div>
      </div>
      <div className="ev-bar">
        <span>{error ? 'Record origin unavailable.' : origin} Use HR Analytics with RHR OTP for individual corrections.</span>
        <SmartPrintToolbar title={`Employee details – ${employee.name}`} subtitle={[employee.employeeId,employee.site].filter(Boolean).join(' · ')}
          list="employee-master-view" columns={COLUMNS} read={printRows} accent={accent}/>
      </div>
      {leaving&&<div className="ev-leave" role="alert"><span>The pages or details on this screen are not saved yet.</span>
        <button type="button" autoFocus onClick={()=>setLeaving(undefined)}>Stay here</button>
        <button type="button" onClick={()=>{const {go}=leaving;unsaved.current=false;setLeaving(undefined);setAdding(false);go();}}>Leave without saving</button></div>}
      <div className="ev-body">
        <div className="ev-side" role="group" aria-label="Blocks">
          {blocks.map((entry,index)=><button type="button" key={entry.name} className={index===open?'on':''} aria-pressed={index===open} onClick={()=>{if(index!==open)guarded(()=>{setAdding(false);setSaid('');setOpen(index);});}}>
            <i>{index+1}</i><span>{entry.name}</span><small className={/^(nothing|none)$/.test(count(entry))?'none':''}>{count(entry)}</small>
          </button>)}
        </div>
        {block&&<div className="ev-main" role="region" aria-label={block.name}>
          {adding&&block.name===DOCUMENTS_BLOCK?<DocumentIntake grant={grant} person={employee} held={items.filter(item=>item.value).map(item=>documentType(item.label))} onClose={()=>guarded(()=>setAdding(false))}
            onDirty={dirty=>{unsaved.current=dirty;}} onRecord={onRecord} onDone={message=>{unsaved.current=false;setAdding(false);setSaid(message);}}
            onSaved={()=>{/* A document replaced is not shown from the files kept by this View. */releaseDocuments(opened.current);setAgain(value=>value+1);}}/>:<>
          {said&&block.name===DOCUMENTS_BLOCK&&<p className="di-ok" role="status">{said}</p>}
          <div className="ev-top">
            <h3>{block.name}</h3>
            {!block.assets&&items.length>0&&<>
              <span className="ev-meter" aria-hidden="true"><i style={{width:`${Math.round(filled/items.length*100)}%`}}/></span>
              <span className="ev-count">{filled} of {items.length} filled</span>
              <span className="ev-switch" role="group" aria-label="Show">
                {([['all','All details'],['filled','Only filled'],['blank','Only missing']] as const).map(([value,label])=>
                  <button type="button" key={value} className={show===value?'on':''} aria-pressed={show===value} onClick={()=>setShow(value)}>{label}</button>)}
              </span>
            </>}
            {block.assets&&<button type="button" className="ev-link" onClick={onAssets}>Open Assets</button>}
            {block.name===DOCUMENTS_BLOCK&&mayAdd&&!LEFT.test((employee.status||'').trim())&&<button type="button" className="ev-add" onClick={()=>{setSaid('');setAdding(true);}}>Scan or upload documents</button>}
          </div>
          {block.assets ? <>
            {assetsError&&<p role="alert" className="error">{assetsError}</p>}
            {!assets&&!assetsError&&<p role="status">Reading the assets…</p>}
            {assets&&(assets.length?<table data-smart-print="off" className="ev-table">
              <thead><tr><th>Tag</th><th>Type</th><th>Make / model</th><th>Serial / IMEI</th><th>Since</th></tr></thead>
              <tbody>{assets.map(asset=><tr key={asset.id}><td>{asset.tag}</td><td>{asset.category}</td><td>{asset.makeModel||asset.name}</td><td>{asset.serial||'—'}</td><td>{asset.issuedOn||'—'}</td></tr>)}</tbody>
            </table>:<p className="ev-none">No company asset is with this employee.</p>)}
          </> : <>
            {block.name===DOCUMENTS_BLOCK&&scansError&&<p role="alert" className="error">The uploaded documents could not be read ({scansError}). The lines below are the joining form's only.</p>}
            {listed.length ? <dl>{listed.map(item=><div key={item.key}><dt>{item.label}</dt>
              <dd className={item.value?'':'blank'}>{item.value&&block.name===DOCUMENTS_BLOCK
                ?documents.filter(entry=>entry.label===item.label).map(entry=><button type="button" className="ev-doc" key={entry.scan||'form'} title={entry.note}
                    aria-label={`View ${entry.title||item.label}`} onClick={()=>setViewing(documents.indexOf(entry))}>{entry.scan&&entry.title?<i>{entry.title.replace(/^.*\((.*)\)$/,'$1')}</i>:null}{entry.file}{entry.scan&&<em>Scan</em>}<b>View</b></button>)
                :item.value||'— not filled'}
                {item.multi&&<span className="ev-multi" title="This line holds more than one value for this detail. Review the values before requesting a correction.">{item.multi} values</span>}</dd></div>)}</dl>
              : <p className="ev-none">{!items.length?'Nothing on record in this block.':show==='blank'?'Nothing is missing in this block.':'Nothing is filled in this block.'}</p>}
          </>}
          </>}
        </div>}
      </div>
    </div>
    {viewing!==undefined&&viewing>=0&&documents.length>0&&<EmployeeDocumentViewer codes={codes} line={employee.id} name={employee.name} grant={grant} documents={documents} start={viewing} blocks={blocks} store={opened.current} onClose={()=>setViewing(undefined)}/>}
  </div>;
}
