/* Employee Master › View details, block wise (owner, 23 Dec 2026, with View of CMLL22921 showing nine lines: "why only
   a few details are showing, it should show the block wise data"; shown docs/Employee-View-Blocks-Preview.html with nine
   points, "Yes, build it").

   The blocks are the tabs of Employee Master, and every detail is the list's own value of that line (the page hands
   them over as `blocks`), so View can never say something the list does not. Nothing more is asked of the server for
   them: only the Excel rows as imported (the old View's read) and, when the Assets block is opened, what the person
   holds. A plain <div>, never a <dialog>: the Print/Export menu and Smart Print are drawn on the page's own layer. */
import {useEffect,useRef,useState} from 'react';
import {api} from './api';
import SmartPrintToolbar from './smartPrint/SmartPrintToolbar';
import type {HeldAsset} from './EmployeeMasterAssets';
import './employee-view.css';

export type ViewItem={key:string;label:string;value:string;/** how many different values the line holds for it */multi?:number};
/** assets: read from the asset register when opened. other: workbook columns with no place of their own; only the filled ones are shown. */
export type ViewBlock={name:string;items:ViewItem[];assets?:boolean;other?:boolean};
type Person={id:string;name:string;employeeId:string;site:string;designation?:string;status?:string;source?:'joining'|'trial'};
type Details={name:string;sources:{label:string;fields:[string,string][]}[];source?:'joining';joined?:{code:string;status:string}};
type Show='all'|'filled'|'blank';
type Props={employee:Person;blocks:ViewBlock[];tone:string;accent?:string;grant:string;onClose:()=>void;onEdit:()=>void;onAssets:()=>void};

const COLUMNS=[{key:'block',label:'Block'},{key:'detail',label:'Detail'},{key:'entry',label:'Entry'}];
const initials=(name:string)=>name.trim().split(/\s+/).filter(Boolean).slice(0,2).map(word=>word[0]).join('').toUpperCase();
const shownItems=(block:ViewBlock)=>block.other?block.items.filter(item=>item.value):block.items;
const assetLine=(asset:HeldAsset)=>[asset.makeModel||asset.name,asset.serial,asset.issuedOn&&`since ${asset.issuedOn}`].filter(Boolean).join(' · ');

export default function EmployeeView({employee,blocks,tone,accent,grant,onClose,onEdit,onAssets}:Props){
  const [open,setOpen]=useState(0);
  const [show,setShow]=useState<Show>('all');
  const [details,setDetails]=useState<Details>();
  const [error,setError]=useState('');
  const [retry,setRetry]=useState(0);
  const [assets,setAssets]=useState<HeldAsset[]>();
  const [assetsError,setAssetsError]=useState('');
  const closeButton=useRef<HTMLButtonElement>(null);
  const block=blocks[open]??blocks[0];

  useEffect(()=>{
    let active=true;
    setError('');
    api<Details>(grant,`employee-master-register/${employee.id}`).then(result=>{if(active)setDetails(result);})
      .catch(problem=>{if(active)setError(problem.message);});
    return ()=>{active=false;};
  },[grant,employee.id,retry]);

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
    const key=(event:KeyboardEvent)=>{if(event.key==='Escape'&&!document.querySelector('.smart-print-backdrop,.sp-menu-popover'))close.current();};
    document.addEventListener('keydown',key);
    return ()=>document.removeEventListener('keydown',key);
  },[]);

  /** Print/Export: every block one under the other, Block · Detail · Entry. */
  async function printRows(){
    let held=assets;
    if(!held&&blocks.some(entry=>entry.assets))held=await readAssets().catch(()=>[]);
    return {columns:COLUMNS,rows:blocks.flatMap(entry=>entry.assets
      ?(held??[]).map(asset=>({block:entry.name,detail:[asset.category,asset.tag].filter(Boolean).join(' '),entry:assetLine(asset)}))
      :shownItems(entry).map(item=>({block:entry.name,detail:item.label,entry:item.value})))};
  }

  const count=(entry:ViewBlock)=>{
    if(entry.assets)return assets?(assets.length?`${assets.length} held`:'none'):'';
    const items=shownItems(entry),filled=items.filter(item=>item.value).length;
    if(entry.other)return filled?`${filled} filled`:'nothing';
    return items.length?`${filled} / ${items.length}`:'nothing';
  };
  const items=block?shownItems(block):[];
  const filled=items.filter(item=>item.value).length;
  const listed=block?.other?items:items.filter(item=>show==='all'||(show==='filled')===Boolean(item.value));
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
          <button type="button" onClick={onEdit}>Edit</button>
          <button type="button" className="ev-close" ref={closeButton} onClick={onClose}>Close details</button>
        </div>
      </div>
      <div className="ev-bar">
        <span>{origin} View is read only; press Edit to change a detail.</span>
        <SmartPrintToolbar title={`Employee details – ${employee.name}`} subtitle={[employee.employeeId,employee.site].filter(Boolean).join(' · ')}
          list="employee-master-view" columns={COLUMNS} read={printRows} accent={accent}/>
      </div>
      <div className="ev-body">
        <div className="ev-side" role="group" aria-label="Blocks">
          {blocks.map((entry,index)=><button type="button" key={entry.name} className={index===open?'on':''} aria-pressed={index===open} onClick={()=>setOpen(index)}>
            <i>{index+1}</i><span>{entry.name}</span><small className={/^(nothing|none)$/.test(count(entry))?'none':''}>{count(entry)}</small>
          </button>)}
        </div>
        {block&&<div className="ev-main" role="region" aria-label={block.name}>
          <div className="ev-top">
            <h3>{block.name}</h3>
            {!block.assets&&!block.other&&items.length>0&&<>
              <span className="ev-meter" aria-hidden="true"><i style={{width:`${Math.round(filled/items.length*100)}%`}}/></span>
              <span className="ev-count">{filled} of {items.length} filled</span>
              <span className="ev-switch" role="group" aria-label="Show">
                {([['all','All details'],['filled','Only filled'],['blank','Only missing']] as const).map(([value,label])=>
                  <button type="button" key={value} className={show===value?'on':''} aria-pressed={show===value} onClick={()=>setShow(value)}>{label}</button>)}
              </span>
            </>}
            {block.assets&&<button type="button" className="ev-link" onClick={onAssets}>Open Assets</button>}
          </div>
          {block.assets ? <>
            {assetsError&&<p role="alert" className="error">{assetsError}</p>}
            {!assets&&!assetsError&&<p role="status">Reading the assets…</p>}
            {assets&&(assets.length?<table data-smart-print="off" className="ev-table">
              <thead><tr><th>Tag</th><th>Type</th><th>Make / model</th><th>Serial / IMEI</th><th>Since</th></tr></thead>
              <tbody>{assets.map(asset=><tr key={asset.id}><td>{asset.tag}</td><td>{asset.category}</td><td>{asset.makeModel||asset.name}</td><td>{asset.serial||'—'}</td><td>{asset.issuedOn||'—'}</td></tr>)}</tbody>
            </table>:<p className="ev-none">No company asset is with this employee.</p>)}
          </> : <>
            {listed.length ? <dl>{listed.map(item=><div key={item.key}><dt>{item.label}</dt>
              <dd className={item.value?'':'blank'}>{item.value||'— not filled'}
                {item.multi&&<span className="ev-multi" title="This line holds more than one value for this detail. Open Edit and keep the right one.">{item.multi} values</span>}</dd></div>)}</dl>
              : <p className="ev-none">{block.other||!items.length?'Nothing on record in this block.':show==='blank'?'Nothing is missing in this block.':'Nothing is filled in this block.'}</p>}
            {block.other&&<>
              {error&&<><p role="alert" className="error">{error}</p><button type="button" onClick={()=>setRetry(attempt=>attempt+1)}>Retry</button></>}
              {!details&&!error&&<p role="status">Loading the Excel rows…</p>}
              {details?.sources.map((source,index)=><details key={index} className="ev-raw" open={!items.length&&index===0}>
                <summary>As imported from Excel · {source.label}</summary>
                <dl>{source.fields.map(([label,value],at)=><div key={at}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
              </details>)}
            </>}
          </>}
        </div>}
      </div>
    </div>
  </div>;
}
