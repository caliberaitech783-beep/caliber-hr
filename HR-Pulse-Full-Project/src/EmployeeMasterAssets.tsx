import {useCallback,useEffect,useMemo,useState,type FormEvent} from 'react';
import {Laptop,Monitor,Plus,RefreshCw,Smartphone,Undo2} from 'lucide-react';
import {api} from './api';
import SmartPrintToolbar from './smartPrint/SmartPrintToolbar';
import type {SpColumn,SpRow} from './smartPrint/smartPrintModel';
import {SortableHeader,useTableSort} from './sorting/SortableHeader';
import {Pills,SidePanel,dmy} from './MasterParts';
import {employeeNumber} from '../server/employee-number.mjs';
import './shift-master.css';
import './employee-assets.css';

/* Employee Master › Assets (owner, 15 Dec 2026: "mujhe user ko laptop, desktop ya mobile dena hai....ye sabhi asset
   details employee master me chahiye"). Every employee of Employee Master, joined through HR Pulse or imported, can be
   given an asset by Employee ID, at joining or later (an extra asset), and every asset a person holds is shown on their
   line. The assets are the Asset Management register's (server/assets.mjs): one register, never a second copy. */
export const ASSETS_SECTION='Assets';
/** The three kinds the owner named come first, in their own columns. */
export const MAIN_TYPES=['Laptop','Desktop','Mobile'] as const;

export type HeldAsset={id:string;tag:string;version:number;status:string;categoryId:string;category:string;serial:string;siteId:string;
  number:string;holder:{number?:string;code?:string;name?:string;siteCode?:string;site?:string}|null;name:string;makeModel:string;condition:string;
  issuedOn:string;issuedBy:string;expectedReturn:string;custom:Record<string,string>;lost:boolean;recoveryAmount:number|null};
type Person={employeeId:string;name:string;site:string;status?:string;source?:string};
type Field={key:string;label:string;type:string;required?:boolean;options?:string[]};
type Category={id:string;name:string;prefix:string;data:{serialMandatory:boolean;fields:Field[]}};
type Boot={role:string;categories:Category[];lookups:{kind:string;name:string}[]};
type Holder={number:string;code:string;name:string;site:string;active:boolean};
type Stock={id:string;tag:string;version:number;category_id:string;serial:string|null;name:string;make_model:string|null;condition:string|null};

const rupees=(n:number)=>new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',maximumFractionDigits:2}).format(n||0);
const indiaToday=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata'}).format(new Date());
const serialLabel=(category:string)=>category==='Mobile'?'Serial / IMEI no.':'Serial no.';
/** One asset in a line: tag · name / make · serial, and since when. */
export function assetText(a:HeldAsset){
  return [a.tag,a.makeModel||a.name,a.serial&&(a.category==='Mobile'?'IMEI / SN ':'SN ')+a.serial].filter(Boolean).join(' · ')
    +(a.lost?` · lost, recovery ${rupees(a.recoveryAmount||0)}`:a.issuedOn?` · since ${dmy(a.issuedOn)}`:'');
}
const ASSET_COLUMNS:SpColumn[]=[['employeeId','Employee ID'],['name','Name'],['site','Site / Office'],['type','Asset type'],['tag','Asset tag'],
  ['assetName','Asset name'],['makeModel','Make / model'],['serial','Serial / IMEI no.'],['condition','Condition'],['issuedOn','Issued on'],
  ['issuedBy','Issued by'],['expectedReturn','Expected return'],['status','Status']].map(([key,label])=>({key,label}));
export function assetRows(assets:HeldAsset[]):SpRow[]{
  return assets.map(a=>({employeeId:a.holder?.code||a.number,name:a.holder?.name||'',site:a.holder?.site||'',type:a.category,tag:a.tag,assetName:a.name,
    makeModel:a.makeModel,serial:a.serial,condition:a.condition,issuedOn:dmy(a.issuedOn),issuedBy:a.issuedBy,expectedReturn:dmy(a.expectedReturn),
    status:a.lost?`Lost (recovery ${rupees(a.recoveryAmount||0)})`:'With the employee'}));
}

type Props={grant:string;rows:Person[];first:number;mode:'page'|'with';onMode:(mode:'page'|'with')=>void;siteCode:string;siteLabel:string;query:string};
export default function EmployeeMasterAssets({grant,rows,first,mode,onMode,siteCode,siteLabel,query}:Props){
  const [held,setHeld]=useState<HeldAsset[]>();
  const [error,setError]=useState('');
  const [message,setMessage]=useState('');
  const [open,setOpen]=useState<Person>();
  const [revision,setRevision]=useState(0);
  useEffect(()=>{let alive=true;setError('');
    api<{assets:HeldAsset[]}>(grant,'asset-management/held').then(r=>{if(alive)setHeld(r.assets);}).catch(e=>{if(alive){setHeld([]);setError(e.message);}});
    return ()=>{alive=false;};},[grant,revision]);
  const byNumber=useMemo(()=>{const map=new Map<string,HeldAsset[]>();for(const a of held??[]){const list=map.get(a.number)||[];list.push(a);map.set(a.number,list);}return map;},[held]);
  // "Only those with assets" lists the holders of the site and search chosen, not only the page of Employee Master.
  const shownAssets=useMemo(()=>{const q=query.trim().toLowerCase();return (held??[]).filter(a=>(!siteCode||a.holder?.siteCode===siteCode)
    &&(!q||[a.holder?.code,a.holder?.name,a.tag,a.serial,a.makeModel,a.name,a.category].join(' ').toLowerCase().includes(q)));},[held,siteCode,query]);
  const people:Person[]=mode==='page'?rows:[...new Map(shownAssets.map(a=>[a.number,{employeeId:a.holder?.code||a.number,name:a.holder?.name||'',site:a.holder?.site||''}])).values()];
  const assetsOf=(person:Person)=>byNumber.get(employeeNumber(person.employeeId))||[];
  const cell=(person:Person,type?:string)=>assetsOf(person).filter(a=>type?a.category===type:!(MAIN_TYPES as readonly string[]).includes(a.category));
  const {sorted,sort,onSort}=useTableSort(people,(p,key)=>key==='total'?assetsOf(p).length:(p as Record<string,unknown>)[key]);
  const readAll=()=>({columns:ASSET_COLUMNS,rows:assetRows(mode==='page'?rows.flatMap(assetsOf):shownAssets)});
  const count=(held??[]).length;
  return <div className="ea-section">
    <div className="ea-bar">
      <Pills label="Which employees" value={mode} onChange={onMode} options={[{value:'page',label:'All employees'},{value:'with',label:`Only those with assets (${count.toLocaleString('en-IN')})`}]}/>
      <span className="mp-grow"/>
      <button type="button" className="mp-ghost" onClick={()=>setRevision(v=>v+1)}><RefreshCw size={15}/> Refresh</button>
      <SmartPrintToolbar title="Employee Master – Assets" subtitle={[siteLabel||'All sites',query&&`Search “${query}”`].filter(Boolean).join(' · ')}
        list="employee-master-assets" columns={ASSET_COLUMNS} read={readAll} disabled={!held}/>
    </div>
    <p className="mp-note">Laptop, desktop, mobile and every other asset given to an employee. Press <strong>Assets</strong> on a line to give one (at joining or later) or take one back. The assets come from Asset Management’s register.</p>
    {message&&<p role="status">{message}</p>}
    {error&&<p role="alert" className="error">{error}</p>}
    {!held?<p role="status">Loading assets…</p>:!people.length?<p className="mp-empty">{mode==='with'?'No employee of this selection holds an asset.':'No employees match the current selection.'}</p>:
    <div className="table-scroll" role="region" aria-label="Employee assets" tabIndex={0}>
      <table className="employee-report-table ea-table" data-smart-print="manual">
        <thead><tr><th scope="col">Serial No</th>
          {[['employeeId','EMPLOYEE ID'],['name','NAME'],['site','SITE / OFFICE']].map(([key,label])=><SortableHeader key={key} scope="col" label={label} sortKey={key} sort={sort} onSort={onSort}/>)}
          <th scope="col"><span className="ea-head"><Laptop size={14}/> LAPTOP</span></th><th scope="col"><span className="ea-head"><Monitor size={14}/> DESKTOP</span></th>
          <th scope="col"><span className="ea-head"><Smartphone size={14}/> MOBILE</span></th><th scope="col">OTHER ASSETS</th>
          <SortableHeader scope="col" label="TOTAL" sortKey="total" sort={sort} onSort={onSort}/><th scope="col">ASSETS</th></tr></thead>
        <tbody>{sorted.map((person,index)=><tr key={person.employeeId+index}>
          <td>{(mode==='page'?first:0)+index+1}</td><td>{person.employeeId}</td><td>{person.name}</td><td>{person.site}</td>
          {[...MAIN_TYPES,undefined].map(type=><td key={type||'other'}>{cell(person,type).map(a=><div key={a.id} className={a.lost?'ea-item ea-lost':'ea-item'}>{type?'':<strong>{a.category}: </strong>}{assetText(a)}</div>)}</td>)}
          <td className="ea-num">{assetsOf(person).length||''}</td>
          <td className="row-actions">{person.source==='trial'?<span className="employee-table-empty-value">Trial form</span>
            :<button type="button" aria-label={`Assets of ${person.name}`} onClick={()=>{setMessage('');setOpen(person);}}>Assets</button>}</td>
        </tr>)}</tbody>
      </table>
    </div>}
    {open&&<AssetPanel grant={grant} person={open} onClose={()=>setOpen(undefined)} onChanged={text=>{setMessage(text);setRevision(v=>v+1);}}/>}
  </div>;
}

const NEW_ASSET={name:'',makeModel:'',serial:'',condition:'New',purchaseDate:'',purchaseCost:'',vendor:'',invoice:'',warrantyExpiry:''};
/** One person's assets: what they hold, take one back, give one from stock or a new one. */
export function AssetPanel({grant,person,onClose,onChanged}:{grant:string;person:Person;onClose:()=>void;onChanged:(text:string)=>void}){
  const [boot,setBoot]=useState<Boot>();
  const [view,setView]=useState<{holder:Holder;assets:HeldAsset[];stock:Stock[];joining?:{tag:string;why?:string}[]}>();
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const [giving,setGiving]=useState(false);
  const [type,setType]=useState('');
  const [from,setFrom]=useState<'stock'|'new'>('stock');
  const [stockId,setStockId]=useState('');
  const [draft,setDraft]=useState<Record<string,string>>(NEW_ASSET);
  const [custom,setCustom]=useState<Record<string,string>>({});
  const [expectedReturn,setExpectedReturn]=useState('');
  const [notes,setNotes]=useState('');
  const [returning,setReturning]=useState<HeldAsset>();
  const [back,setBack]=useState({condition:'',notes:'',toRepair:false});
  const load=useCallback(async()=>{setError('');try{const [b,v]=await Promise.all([api<Boot>(grant,'asset-management/bootstrap'),
    api<{holder:Holder;assets:HeldAsset[];stock:Stock[];joining?:{tag:string;why?:string}[]}>(grant,'asset-management/person?'+new URLSearchParams({number:person.employeeId}))]);setBoot(b);setView(v);}
    catch(e){setError((e as Error).message);}},[grant,person.employeeId]);
  useEffect(()=>{void load();},[load]);
  const categories=useMemo(()=>{const list=boot?.categories??[];const rank=(c:Category)=>{const i=(MAIN_TYPES as readonly string[]).indexOf(c.name);return i<0?9:i;};
    return [...list].sort((a,b)=>rank(a)-rank(b)||a.name.localeCompare(b.name));},[boot]);
  const category=categories.find(c=>c.id===type);
  const conditions=(boot?.lookups??[]).filter(l=>l.kind==='condition').map(l=>l.name);
  const vendors=(boot?.lookups??[]).filter(l=>l.kind==='vendor').map(l=>l.name);
  const canMove=!!boot&&boot.role!=='Employee',canWrite=!!boot&&['Admin','HR'].includes(boot.role);
  const stock=(view?.stock??[]).filter(s=>s.category_id===type);
  const holderText=view?`${view.holder.name} (${view.holder.code}) · ${view.holder.site||person.site}`:`${person.name} (${person.employeeId})`;
  function startGive(){setGiving(true);setReturning(undefined);setError('');const first=categories[0];setType(first?.id||'');setFrom('stock');setStockId('');
    setDraft({...NEW_ASSET,name:first?.name||'',purchaseDate:indiaToday()});setCustom({});setExpectedReturn('');setNotes('');}
  function pickType(id:string){setType(id);setStockId('');const c=categories.find(x=>x.id===id);setDraft(d=>({...d,name:c?.name||''}));setCustom({});
    if(!(view?.stock??[]).some(s=>s.category_id===id)&&canWrite)setFrom('new');}
  async function give(event:FormEvent){event.preventDefault();if(!view)return;setBusy(true);setError('');
    try{const picked=stock.find(s=>s.id===stockId);
      const body=from==='stock'?{employeeId:view.holder.code,assetId:picked?.id,version:picked?.version,expectedReturn,notes}
        :{employeeId:view.holder.code,asset:{...draft,categoryId:type,custom},expectedReturn,notes};
      const result=await api<{tag:string}>(grant,'asset-management/give','POST',body);
      setGiving(false);onChanged(`${category?.name||'Asset'} ${result.tag} given to ${view.holder.name} (${view.holder.code}).`);await load();}
    catch(e){setError((e as Error).message);}finally{setBusy(false);}}
  async function takeBack(event:FormEvent){event.preventDefault();if(!returning||!view)return;setBusy(true);setError('');
    try{await api(grant,'asset-management/move/'+returning.id,'POST',{action:'Return',version:returning.version,condition:back.condition||undefined,notes:back.notes,toRepair:back.toRepair});
      setReturning(undefined);onChanged(`${returning.category} ${returning.tag} taken back from ${view.holder.name} (${view.holder.code})${back.toRepair?' and sent for repair':''}.`);await load();}
    catch(e){setError((e as Error).message);}finally{setBusy(false);}}
  const set=(key:string)=>(e:{target:{value:string}})=>setDraft(d=>({...d,[key]:e.target.value}));
  return <SidePanel title="Assets" sub={holderText} busy={busy} onClose={onClose}>
    {error&&<p role="alert" className="error">{error}</p>}
    {!view?!error&&<p role="status">Loading…</p>:<>
      {(view.joining??[]).map(item=><p key={item.tag} className="mp-calc bad">Chosen on the joining form but not given: {item.why||item.tag}. Give another asset below.</p>)}
      {!view.holder.active&&<p className="mp-calc bad">This employee has left: no asset can be given. Take back what they still hold.</p>}
      <h3 className="ea-panel-head">With this employee · {view.assets.length}</h3>
      {view.assets.length?<div className="mp-table-wrap"><table className="mp-table ea-panel-table" aria-label="Assets with this employee">
        <thead><tr><th>Type</th><th>Asset</th><th>Serial / IMEI</th><th>Condition</th><th>Issued on</th><th>Return by</th><th></th></tr></thead>
        <tbody>{view.assets.map(a=><tr key={a.id}><td>{a.category}</td><td><strong>{a.tag}</strong><br/>{a.makeModel||a.name}</td><td>{a.serial||'—'}</td>
          <td>{a.condition||'—'}</td><td>{a.lost?`Lost · recovery ${rupees(a.recoveryAmount||0)}`:dmy(a.issuedOn)||'—'}{a.issuedBy&&!a.lost?<><br/><small>by {a.issuedBy}</small></>:null}</td>
          <td>{dmy(a.expectedReturn)||'—'}</td>
          <td>{canMove&&!a.lost&&<button type="button" className="mp-ghost mp-small" disabled={busy} aria-label={`Take back ${a.tag}`} onClick={()=>{setGiving(false);setError('');setBack({condition:a.condition||'',notes:'',toRepair:false});setReturning(a);}}><Undo2 size={14}/> Take back</button>}</td></tr>)}</tbody>
      </table></div>:<p className="mp-note">No asset with this employee.</p>}
      {returning&&<form className="ea-form" onSubmit={takeBack} aria-label={`Take back ${returning.tag}`}>
        <h3 className="ea-panel-head">Take back {returning.category} {returning.tag}</h3>
        <div className="shift-fields">
          <label>Condition now<select value={back.condition} onChange={e=>setBack({...back,condition:e.target.value})}><option value="">As it was</option>{conditions.map(c=><option key={c}>{c}</option>)}</select></label>
          <label className="mp-full">Notes<input value={back.notes} maxLength={500} onChange={e=>setBack({...back,notes:e.target.value})}/></label>
          <label className="mp-full ea-check"><input type="checkbox" checked={back.toRepair} onChange={e=>setBack({...back,toRepair:e.target.checked})}/> Send for repair</label>
        </div>
        <div className="mp-foot"><button className="primary shift-add" disabled={busy}>{busy?'Saving…':'Confirm take back'}</button><button type="button" className="mp-ghost" disabled={busy} onClick={()=>setReturning(undefined)}>Cancel</button></div>
      </form>}
      {canMove&&view.holder.active&&!giving&&!returning&&<div className="mp-foot"><button type="button" className="primary shift-add" onClick={startGive}><Plus size={16}/> Give an asset</button></div>}
      {giving&&<form className="ea-form" onSubmit={give} aria-label="Give an asset">
        <h3 className="ea-panel-head">Give an asset</h3>
        <div className="shift-fields">
          <label>Asset type<select value={type} required onChange={e=>pickType(e.target.value)}>{categories.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
          {canWrite&&<div className="mp-full"><Pills label="From" value={from} onChange={setFrom} options={[{value:'stock',label:`From stock (${stock.length})`},{value:'new',label:'New asset'}]}/></div>}
          {from==='stock'?<label className="mp-full">Asset in stock<select value={stockId} required onChange={e=>setStockId(e.target.value)}><option value="">{stock.length?'Choose…':`No ${category?.name.toLowerCase()||'asset'} in stock`}</option>
            {stock.map(s=><option key={s.id} value={s.id}>{[s.tag,s.make_model||s.name,s.serial&&'SN '+s.serial,s.condition].filter(Boolean).join(' · ')}</option>)}</select></label>
          :<>
            <label>Asset name<input value={draft.name} required maxLength={200} onChange={set('name')}/></label>
            <label>Make / model<input value={draft.makeModel} maxLength={200} placeholder={category?.name==='Mobile'?'Samsung Galaxy A15':'Dell Latitude 5420'} onChange={set('makeModel')}/></label>
            <label>{serialLabel(category?.name||'')}{category?.data.serialMandatory?' *':''}<input value={draft.serial} required={!!category?.data.serialMandatory} maxLength={200} onChange={set('serial')}/></label>
            <label>Condition<select value={draft.condition} required onChange={set('condition')}>{conditions.map(c=><option key={c}>{c}</option>)}</select></label>
            <label>Purchase date<input type="date" value={draft.purchaseDate} required max={indiaToday()} onChange={set('purchaseDate')}/></label>
            <label>Purchase cost (₹)<input type="number" min={0} step="any" value={draft.purchaseCost} required onChange={set('purchaseCost')}/></label>
            {vendors.length>0&&<label>Vendor<select value={draft.vendor} onChange={set('vendor')}><option value="">—</option>{vendors.map(v=><option key={v}>{v}</option>)}</select></label>}
            <label>Invoice reference<input value={draft.invoice} maxLength={300} onChange={set('invoice')}/></label>
            <label>Warranty up to<input type="date" value={draft.warrantyExpiry} onChange={set('warrantyExpiry')}/></label>
            {(category?.data.fields??[]).map(f=><label key={f.key}>{f.label}{f.required?' *':''}{f.type==='dropdown'
              ?<select value={custom[f.key]||''} required={f.required} onChange={e=>setCustom({...custom,[f.key]:e.target.value})}><option value="">—</option>{f.options?.map(o=><option key={o}>{o}</option>)}</select>
              :<input type={f.type==='number'?'number':f.type==='date'?'date':'text'} value={custom[f.key]||''} required={f.required} onChange={e=>setCustom({...custom,[f.key]:e.target.value})}/>}</label>)}
          </>}
          <label>Return by (optional)<input type="date" value={expectedReturn} min={indiaToday()} onChange={e=>setExpectedReturn(e.target.value)}/></label>
          <label className="mp-full">Notes<input value={notes} maxLength={500} placeholder="e.g. given at joining, charger and bag" onChange={e=>setNotes(e.target.value)}/></label>
        </div>
        <div className="mp-foot"><button className="primary shift-add" disabled={busy||!type||(from==='stock'&&!stockId)}>{busy?'Saving…':`Give ${category?.name.toLowerCase()||'asset'}`}</button>
          <button type="button" className="mp-ghost" disabled={busy} onClick={()=>setGiving(false)}>Cancel</button></div>
      </form>}
    </>}
  </SidePanel>;
}
