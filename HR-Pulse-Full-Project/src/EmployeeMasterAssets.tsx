import {useCallback,useEffect,useMemo,useState,type FormEvent} from 'react';
import {Laptop,Monitor,Plus,RefreshCw,Search,Smartphone,Undo2,X} from 'lucide-react';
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
  issuedOn:string;issuedBy:string;expectedReturn:string;custom:Record<string,string>;lost:boolean;recoveryAmount:number|null;designation?:string};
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
const ASSET_COLUMNS:SpColumn[]=[['employeeId','Employee ID'],['name','Name'],['designation','Designation'],['site','Site / Office'],['type','Asset type'],['tag','Asset tag'],
  ['assetName','Asset name'],['makeModel','Make / model'],['serial','Serial / IMEI no.'],['condition','Condition'],['issuedOn','Issued on'],
  ['issuedBy','Issued by'],['expectedReturn','Expected return'],['status','Status']].map(([key,label])=>({key,label}));
export function assetRows(assets:HeldAsset[]):SpRow[]{
  return assets.map(a=>({employeeId:a.holder?.code||a.number,name:a.holder?.name||'',designation:a.designation||'',site:a.holder?.site||'',type:a.category,tag:a.tag,assetName:a.name,
    makeModel:a.makeModel,serial:a.serial,condition:a.condition,issuedOn:dmy(a.issuedOn),issuedBy:a.issuedBy,expectedReturn:dmy(a.expectedReturn),
    status:a.lost?`Lost (recovery ${rupees(a.recoveryAmount||0)})`:'With the employee'}));
}

/* Smart search and filters (owner, 17 Dec 2026, on this tab: "here i need the search option and filter option to smart
   serach and smart print"). The search reads every asset of the register (within the site and search above): each word
   must be found, in any order, in the employee ID (CMPL = CMLL = leading zeros), name, designation, site, tag, serial /
   IMEI, make / model, type, condition or who issued it. The filters are site, designation (owner, the same day: "I also
   need here the option for site wise and designation sise filter"), type, condition, with the employee / lost and the
   issue dates. Any of them lists the holders of the matching assets (as "Only those with assets"), each line shows only
   those assets, and Print/Export (PDF, Excel, Smart Print) prints exactly them. */
export type AssetFilters={search:string;site:string;designation:string;type:string;condition:string;state:''|'with'|'lost';from:string;to:string};
export const NO_FILTERS:AssetFilters={search:'',site:'',designation:'',type:'',condition:'',state:'',from:'',to:''};
export const OTHER_TYPE='__other';
export const filtersOn=(f:AssetFilters)=>Boolean(f.search.trim()||f.site||f.designation||f.type||f.condition||f.state||f.from||f.to);
export function matchesAsset(a:HeldAsset,f:AssetFilters){
  if(f.site&&(a.holder?.site||'')!==f.site)return false;
  if(f.designation&&(a.designation||'')!==f.designation)return false;
  if(f.type===OTHER_TYPE?(MAIN_TYPES as readonly string[]).includes(a.category):f.type&&a.category!==f.type)return false;
  if(f.condition&&(a.condition||'')!==f.condition)return false;
  if(f.state==='lost'&&!a.lost)return false;
  if(f.state==='with'&&a.lost)return false;
  const day=String(a.issuedOn||'').slice(0,10);
  if(f.from&&(!day||day<f.from))return false;
  if(f.to&&(!day||day>f.to))return false;
  const words=f.search.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if(!words.length)return true;
  const text=[a.holder?.code,a.number,a.holder?.name,a.designation,a.holder?.site,a.tag,a.serial,a.makeModel,a.name,a.category,a.condition,a.issuedBy,
    a.lost?'lost':'with the employee',dmy(a.issuedOn)].join(' ').toLowerCase();
  return words.every(word=>text.includes(word)||(/\d/.test(word)&&!!employeeNumber(word)&&employeeNumber(word)===a.number));
}
/** The filters in words, for the print's subtitle and the line above the table. */
export function filterWords(f:AssetFilters){
  return [f.search.trim()&&`Search “${f.search.trim()}”`,f.site,f.designation,f.type&&(f.type===OTHER_TYPE?'Other assets':f.type),f.condition&&`Condition ${f.condition}`,
    f.state==='lost'?'Lost':f.state==='with'?'With the employee':'',f.from&&f.to?`Issued ${dmy(f.from)} to ${dmy(f.to)}`:f.from?`Issued from ${dmy(f.from)}`:f.to?`Issued up to ${dmy(f.to)}`:''].filter(Boolean) as string[];
}

type Props={grant:string;rows:Person[];first:number;mode:'page'|'with';onMode:(mode:'page'|'with')=>void;siteCode:string;siteLabel:string;query:string};
export default function EmployeeMasterAssets({grant,rows,first,mode,onMode,siteCode,siteLabel,query}:Props){
  const [held,setHeld]=useState<HeldAsset[]>();
  const [error,setError]=useState('');
  const [message,setMessage]=useState('');
  const [open,setOpen]=useState<Person>();
  const [revision,setRevision]=useState(0);
  const [filters,setFilters]=useState<AssetFilters>(NO_FILTERS);
  const filtering=filtersOn(filters);
  // A filter lists the holders of the matching assets; "All employees" takes the filters away.
  const setFilter=<K extends keyof AssetFilters>(key:K,value:AssetFilters[K])=>{const next={...filters,[key]:value};setFilters(next);if(filtersOn(next)&&mode!=='with')onMode('with');};
  const pickMode=(next:'page'|'with')=>{if(next==='page')setFilters(NO_FILTERS);onMode(next);};
  useEffect(()=>{let alive=true;setError('');
    api<{assets:HeldAsset[]}>(grant,'asset-management/held').then(r=>{if(alive)setHeld(r.assets);}).catch(e=>{if(alive){setHeld([]);setError(e.message);}});
    return ()=>{alive=false;};},[grant,revision]);
  const byNumber=useMemo(()=>{const map=new Map<string,HeldAsset[]>();for(const a of held??[]){const list=map.get(a.number)||[];list.push(a);map.set(a.number,list);}return map;},[held]);
  // "Only those with assets" lists the holders of the site and search chosen, not only the page of Employee Master.
  const shownAssets=useMemo(()=>{const q=query.trim().toLowerCase();return (held??[]).filter(a=>(!siteCode||a.holder?.siteCode===siteCode)
    &&(!q||[a.holder?.code,a.holder?.name,a.tag,a.serial,a.makeModel,a.name,a.category].join(' ').toLowerCase().includes(q)));},[held,siteCode,query]);
  const matching=useMemo(()=>filtering?shownAssets.filter(a=>matchesAsset(a,filters)):shownAssets,[shownAssets,filters,filtering]);
  const typeChoices=useMemo(()=>{const counts=new Map<string,number>();for(const a of shownAssets)counts.set(a.category,(counts.get(a.category)||0)+1);
    const other=[...counts].filter(([name])=>!(MAIN_TYPES as readonly string[]).includes(name)).reduce((sum,[,n])=>sum+n,0);
    return [...MAIN_TYPES.map(name=>({value:name,label:`${name} (${counts.get(name)||0})`})),
      ...(other?[{value:OTHER_TYPE,label:`Other assets (${other})`}]:[]),
      ...[...counts].filter(([name])=>!(MAIN_TYPES as readonly string[]).includes(name)).sort(([a],[b])=>a.localeCompare(b)).map(([name,n])=>({value:name,label:`· ${name} (${n})`}))];},[shownAssets]);
  const conditionChoices=useMemo(()=>[...new Set(shownAssets.map(a=>a.condition).filter(Boolean))].sort(),[shownAssets]);
  // Each list counts the assets of the other filters chosen, so a choice never leads to an empty table by surprise.
  const counted=(key:'site'|'designation',value:(a:HeldAsset)=>string)=>{const counts=new Map<string,number>();
    for(const a of shownAssets)if(matchesAsset(a,{...filters,[key]:''})){const v=value(a);if(v)counts.set(v,(counts.get(v)||0)+1);}
    const chosen=filters[key];if(chosen&&!counts.has(chosen))counts.set(chosen,0);
    return [...counts].sort(([a],[b])=>a.localeCompare(b));};
  const siteChoicesShown=useMemo(()=>counted('site',a=>a.holder?.site||''),[shownAssets,filters]);
  const designationChoices=useMemo(()=>counted('designation',a=>a.designation||''),[shownAssets,filters]);
  const people:Person[]=mode==='page'?rows:[...new Map(matching.map(a=>[a.number,{employeeId:a.holder?.code||a.number,name:a.holder?.name||'',site:a.holder?.site||''}])).values()];
  const assetsOf=(person:Person)=>{const list=byNumber.get(employeeNumber(person.employeeId))||[];return filtering?list.filter(a=>matchesAsset(a,filters)&&(!siteCode||a.holder?.siteCode===siteCode)):list;};
  const cell=(person:Person,type?:string)=>assetsOf(person).filter(a=>type?a.category===type:!(MAIN_TYPES as readonly string[]).includes(a.category));
  const {sorted,sort,onSort}=useTableSort(people,(p,key)=>key==='total'?assetsOf(p).length:(p as Record<string,unknown>)[key]);
  const readAll=()=>({columns:ASSET_COLUMNS,rows:assetRows(mode==='page'?rows.flatMap(assetsOf):matching)});
  const words=filterWords(filters);
  const count=(held??[]).length;
  return <div className="ea-section">
    <div className="ea-bar">
      <Pills label="Which employees" value={mode} onChange={pickMode} options={[{value:'page',label:'All employees'},{value:'with',label:`Only those with assets (${count.toLocaleString('en-IN')})`}]}/>
      <span className="mp-grow"/>
      <button type="button" className="mp-ghost" onClick={()=>setRevision(v=>v+1)}><RefreshCw size={15}/> Refresh</button>
      <SmartPrintToolbar title="Employee Master – Assets" subtitle={[siteLabel||'All sites',query&&`Employee search “${query}”`,...words].filter(Boolean).join(' · ')}
        list="employee-master-assets" columns={ASSET_COLUMNS} read={readAll} disabled={!held}/>
    </div>
    <div className="ea-filters" role="search" aria-label="Search and filter assets">
      <label className="ea-search"><Search size={15} aria-hidden="true"/><span className="sr-only">Search assets</span>
        <input type="search" value={filters.search} placeholder="Smart search: asset tag, serial / IMEI, make / model, employee ID or name" onChange={e=>setFilter('search',e.target.value)}/></label>
      <label className="ea-pick"><span>Site</span><select value={filters.site} onChange={e=>setFilter('site',e.target.value)}>
        <option value="">All sites</option>{siteChoicesShown.map(([name,n])=><option key={name} value={name}>{`${name} (${n})`}</option>)}</select></label>
      <label className="ea-pick"><span>Designation</span><select value={filters.designation} onChange={e=>setFilter('designation',e.target.value)}>
        <option value="">All designations</option>{designationChoices.map(([name,n])=><option key={name} value={name}>{`${name} (${n})`}</option>)}</select></label>
      <label className="ea-pick"><span>Asset type</span>
<select value={filters.type} onChange={e=>setFilter('type',e.target.value)}>
        <option value="">All types</option>{typeChoices.map(c=><option key={c.value} value={c.value}>{c.label}</option>)}</select></label>
      <label className="ea-pick"><span>Condition</span><select value={filters.condition} onChange={e=>setFilter('condition',e.target.value)}>
        <option value="">Any condition</option>{conditionChoices.map(c=><option key={c}>{c}</option>)}</select></label>
      <label className="ea-pick"><span>Status</span><select value={filters.state} onChange={e=>setFilter('state',e.target.value as AssetFilters['state'])}>
        <option value="">Any status</option><option value="with">With the employee</option><option value="lost">Lost</option></select></label>
      <label className="ea-pick"><span>Issued from</span><input type="date" value={filters.from} max={filters.to||undefined} onChange={e=>setFilter('from',e.target.value)}/></label>
      <label className="ea-pick"><span>Issued up to</span><input type="date" value={filters.to} min={filters.from||undefined} onChange={e=>setFilter('to',e.target.value)}/></label>
      {filtering&&<button type="button" className="mp-ghost ea-clear" onClick={()=>setFilters(NO_FILTERS)}><X size={14}/> Clear filters</button>}
    </div>
    {filtering&&held&&<p className="ea-found" role="status"><b>{matching.length.toLocaleString('en-IN')}</b> {matching.length===1?'asset':'assets'} with <b>{people.length.toLocaleString('en-IN')}</b> {people.length===1?'employee':'employees'} · {words.join(' · ')} · Print/Export prints only these.</p>}
    <p className="mp-note">Laptop, desktop, mobile and every other asset given to an employee. Press <strong>Assets</strong> on a line to give one (at joining or later) or take one back. The assets come from Asset Management’s register.</p>
    {message&&<p role="status">{message}</p>}
    {error&&<p role="alert" className="error">{error}</p>}
    {!held?<p role="status">Loading assets…</p>:!people.length?<p className="mp-empty">{filtering?'No asset matches the search and filters.':mode==='with'?'No employee of this selection holds an asset.':'No employees match the current selection.'}</p>:
    <div className="em-table-wrap ea-wrap" role="region" aria-label="Employee assets" tabIndex={0}>
      <table className="em-table ea-table" data-smart-print="manual">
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
  const [lines,setLines]=useState<GiveDraft[]>([]);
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
  const conditions=(boot?.lookups??[]).filter(l=>l.kind==='condition').map(l=>l.name);
  const vendors=(boot?.lookups??[]).filter(l=>l.kind==='vendor').map(l=>l.name);
  const canMove=!!boot&&boot.role!=='Employee',canWrite=!!boot&&['Admin','HR'].includes(boot.role);
  const holderText=view?`${view.holder.name} (${view.holder.code}) · ${view.holder.site||person.site}`:`${person.name} (${person.employeeId})`;
  // From stock when the type has some, else a new asset (for a login that may enter one).
  const fromFor=(id:string):'stock'|'new'=>!(view?.stock??[]).some(s=>s.category_id===id)&&canWrite?'new':'stock';
  const blankLine=(id=categories[0]?.id||''):GiveDraft=>{const c=categories.find(x=>x.id===id);
    return {key:Math.random().toString(36).slice(2),type:id,from:fromFor(id),stockId:'',draft:{...NEW_ASSET,name:c?.name||'',purchaseDate:indiaToday()},custom:{}};};
  function startGive(){setGiving(true);setReturning(undefined);setError('');setLines([blankLine()]);setExpectedReturn('');setNotes('');}
  const change=(key:string,next:Partial<GiveDraft>)=>setLines(list=>list.map(l=>l.key===key?{...l,...next}:l));
  /** Assets in stock of a type, less those another line has chosen. */
  const stockFor=(line:GiveDraft)=>(view?.stock??[]).filter(s=>s.category_id===line.type&&!lines.some(l=>l.key!==line.key&&l.from==='stock'&&l.stockId===s.id));
  const typeName=(id:string)=>categories.find(c=>c.id===id)?.name||'Asset';
  const ready=lines.length>0&&lines.every(l=>l.type&&(l.from==='new'||l.stockId));
  async function give(event:FormEvent){event.preventDefault();if(!view)return;setBusy(true);setError('');
    try{const items=lines.map(l=>{const picked=(view.stock??[]).find(s=>s.id===l.stockId);
        return l.from==='stock'?{assetId:picked?.id,version:picked?.version}:{asset:{...l.draft,categoryId:l.type,custom:l.custom}};});
      // One asset keeps the single shape; several go together, all given or none.
      const body=items.length===1?{employeeId:view.holder.code,...items[0],expectedReturn,notes}:{employeeId:view.holder.code,items,expectedReturn,notes};
      const result=await api<{tag:string;given?:{tag:string}[]}>(grant,'asset-management/give','POST',body);
      const tags=(result.given??[{tag:result.tag}]).map(g=>g.tag);
      setGiving(false);
      onChanged(tags.length===1?`${typeName(lines[0].type)} ${tags[0]} given to ${view.holder.name} (${view.holder.code}).`
        :`${tags.length} assets (${tags.join(', ')}) given to ${view.holder.name} (${view.holder.code}).`);await load();}
    catch(e){setError((e as Error).message);}finally{setBusy(false);}}
  async function takeBack(event:FormEvent){event.preventDefault();if(!returning||!view)return;setBusy(true);setError('');
    try{await api(grant,'asset-management/move/'+returning.id,'POST',{action:'Return',version:returning.version,condition:back.condition||undefined,notes:back.notes,toRepair:back.toRepair});
      setReturning(undefined);onChanged(`${returning.category} ${returning.tag} taken back from ${view.holder.name} (${view.holder.code})${back.toRepair?' and sent for repair':''}.`);await load();}
    catch(e){setError((e as Error).message);}finally{setBusy(false);}}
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
        <h3 className="ea-panel-head">{lines.length>1?`Give ${lines.length} assets`:'Give an asset'}</h3>
        {lines.map((line,index)=><GiveLineFields key={line.key} line={line} index={index} count={lines.length} categories={categories} stock={stockFor(line)}
          canWrite={canWrite} fromFor={fromFor} conditions={conditions} vendors={vendors} onChange={next=>change(line.key,next)}
          onRemove={()=>setLines(list=>list.filter(l=>l.key!==line.key))}/>)}
        {lines.length<MAX_GIVE&&<button type="button" className="mp-ghost ea-add-line" disabled={busy} onClick={()=>setLines(list=>[...list,blankLine()])}><Plus size={15}/> Add another asset</button>}
        <div className="shift-fields">
          <label>Return by (optional)<input type="date" value={expectedReturn} min={indiaToday()} onChange={e=>setExpectedReturn(e.target.value)}/></label>
          <label className="mp-full">Notes<input value={notes} maxLength={500} placeholder="e.g. given at joining, charger and bag" onChange={e=>setNotes(e.target.value)}/></label>
        </div>
        <div className="mp-foot"><button className="primary shift-add" disabled={busy||!ready}>{busy?'Saving…':lines.length>1?`Give ${lines.length} assets`:`Give ${typeName(lines[0]?.type||'').toLowerCase()}`}</button>
          <button type="button" className="mp-ghost" disabled={busy} onClick={()=>setGiving(false)}>Cancel</button></div>
      </form>}
    </>}
  </SidePanel>;
}

/** Up to this many assets are given in one go (server/assets.mjs MAX_GIVE). */
const MAX_GIVE=10;
type GiveDraft={key:string;type:string;from:'stock'|'new';stockId:string;draft:Record<string,string>;custom:Record<string,string>};
/** One asset of the Give form: its type, from stock or entered new. */
function GiveLineFields({line,index,count,categories,stock,canWrite,fromFor,conditions,vendors,onChange,onRemove}:{line:GiveDraft;index:number;count:number;categories:Category[];
  stock:Stock[];canWrite:boolean;fromFor:(type:string)=>'stock'|'new';conditions:string[];vendors:string[];onChange:(next:Partial<GiveDraft>)=>void;onRemove:()=>void}){
  const category=categories.find(c=>c.id===line.type);
  const {draft,custom}=line;
  const set=(key:string)=>(e:{target:{value:string}})=>onChange({draft:{...draft,[key]:e.target.value}});
  const pickType=(id:string)=>{const c=categories.find(x=>x.id===id);onChange({type:id,from:fromFor(id),stockId:'',draft:{...draft,name:c?.name||''},custom:{}});};

  return <fieldset className="ea-line" aria-label={`Asset ${index+1}`}>
    {count>1&&<div className="ea-line-head"><strong>Asset {index+1}</strong>
      <button type="button" className="mp-ghost mp-small" aria-label={`Remove asset ${index+1}`} onClick={onRemove}><X size={14}/> Remove</button></div>}
    <div className="shift-fields">
      <label>Asset type<select value={line.type} required onChange={e=>pickType(e.target.value)}>{categories.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
      {canWrite&&<div className="mp-full"><Pills label="From" value={line.from} onChange={from=>onChange({from})} options={[{value:'stock',label:`From stock (${stock.length})`},{value:'new',label:'New asset'}]}/></div>}
      {line.from==='stock'?<label className="mp-full">Asset in stock<select value={line.stockId} required onChange={e=>onChange({stockId:e.target.value})}><option value="">{stock.length?'Choose…':`No ${category?.name.toLowerCase()||'asset'} in stock`}</option>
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
          ?<select value={custom[f.key]||''} required={f.required} onChange={e=>onChange({custom:{...custom,[f.key]:e.target.value}})}><option value="">—</option>{f.options?.map(o=><option key={o}>{o}</option>)}</select>
          :<input type={f.type==='number'?'number':f.type==='date'?'date':'text'} value={custom[f.key]||''} required={f.required} onChange={e=>onChange({custom:{...custom,[f.key]:e.target.value}})}/>}</label>)}
      </>}
    </div>
  </fieldset>;
}
