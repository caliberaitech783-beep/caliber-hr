import {Suspense,lazy,useCallback,useEffect,useMemo,useState,type FormEvent} from 'react';
import {CheckCircle2,FileText,Laptop,Monitor,Plus,RefreshCw,Smartphone,Undo2,UserPlus} from 'lucide-react';
import {api} from './api';
import SmartPrintToolbar from './smartPrint/SmartPrintToolbar';
import {SortableHeader,useTableSort} from './sorting/SortableHeader';
import {Pills,SidePanel,dmy} from './MasterParts';
import {employeeNumber} from '../server/employee-number.mjs';
// The form, the search and the sheet load when opened, so Employee Master opens as fast as before.
const AssetGiveForm=lazy(()=>import('./AssetGiveForm'));
const AssetIdentify=lazy(()=>import('./AssetIdentify'));
const AssetSheet=lazy(()=>import('./AssetSheet'));
import {ASSET_COLUMNS,assetRows,searchKey,type Handover} from './assetForm';
import './shift-master.css';
import './employee-assets.css';

/* Employee Master › Assets (owner, 15 Dec 2026: "mujhe user ko laptop, desktop ya mobile dena hai....ye sabhi asset
   details employee master me chahiye"). Rebuilt with the employee asset form (owner, 17 Dec 2026: "replace the asset tab
   in employee master with this and make smart search and smart print and all other options"): three views, the
   employees and their assets, Give an asset (the form, AssetGiveForm) and Identify an asset (smart search,
   AssetIdentify); each asset opens its identity sheet (AssetSheet). The assets are the Asset Management register's
   (server/assets.mjs): one register, never a second copy. */
export const ASSETS_SECTION='Assets';
/** The three kinds the owner named come first, in their own columns. */
export const MAIN_TYPES=['Laptop','Desktop','Mobile'] as const;
export {ASSET_COLUMNS,assetRows};

export type HeldAsset={id:string;tag:string;version:number;status:string;categoryId:string;category:string;serial:string;siteId:string;
  number:string;holder:{number?:string;code?:string;name?:string;siteCode?:string;site?:string}|null;name:string;makeModel:string;condition:string;
  issuedOn:string;issuedBy:string;expectedReturn:string;custom:Record<string,string>;lost:boolean;recoveryAmount:number|null;
  ident:Record<string,string>;handover:Handover|null};
type Person={employeeId:string;name:string;site:string;status?:string;source?:string};
type Holder={number:string;code:string;name:string;site:string;active:boolean};
type Boot={role:string;lookups:{kind:string;name:string}[]};
type View='list'|'give'|'find';
/** An asset in stock a joining form chose and keeps until the Directors approve (server: asset-management/joining-kept). */
export type KeptAsset={id:string;tag:string;status:string;category:string;name:string;makeModel:string;serial:string;site:string;
  code:string;employee:string;formStatus:string;details:boolean;photos:number;accessories:string[]};

const rupees=(n:number)=>new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',maximumFractionDigits:2}).format(n||0);
/** One asset in a line: tag · name / make · serial (IMEI for a mobile given with the form), and since when. */
export function assetText(a:HeldAsset){
  const serial=a.category==='Mobile'&&a.ident?.imei1?'IMEI '+a.ident.imei1:a.serial&&(a.category==='Mobile'?'IMEI / SN ':'SN ')+a.serial;
  return [a.tag,a.makeModel||a.name,serial].filter(Boolean).join(' · ')
    +(a.lost?` · lost, recovery ${rupees(a.recoveryAmount||0)}`:a.issuedOn?` · since ${dmy(a.issuedOn)}`:'');
}
/** Everything a search of the list may find an asset by: its numbers, the holder and the accessories' serials. */
const assetSearchText=(a:HeldAsset)=>searchKey([a.holder?.code,a.holder?.name,a.tag,a.serial,a.makeModel,a.name,a.category,...Object.values(a.ident||{}),
  ...(a.handover?.accessories||[]).map(x=>x.serial)].join(' '));

type Props={grant:string;rows:Person[];first:number;mode:'page'|'with';onMode:(mode:'page'|'with')=>void;siteCode:string;siteLabel:string;query:string};
export default function EmployeeMasterAssets({grant,rows,first,mode,onMode,siteCode,siteLabel,query}:Props){
  const [view,setView]=useState<View>('list');
  const [giveFor,setGiveFor]=useState('');
  const [giveKey,setGiveKey]=useState(0);
  const [sheetId,setSheetId]=useState('');
  const [held,setHeld]=useState<HeldAsset[]>();
  const [error,setError]=useState('');
  const [message,setMessage]=useState('');
  const [open,setOpen]=useState<Person>();
  const [revision,setRevision]=useState(0);
  const [kept,setKept]=useState<KeptAsset[]>([]);
  const [showKept,setShowKept]=useState(false);
  useEffect(()=>{let alive=true;setError('');
    api<{assets:HeldAsset[]}>(grant,'asset-management/held').then(r=>{if(alive)setHeld(r.assets);}).catch(e=>{if(alive){setHeld([]);setError(e.message);}});
    // Assets chosen on joining forms (owner, 17 Dec 2026: "whoever's asset is added in add new employee should reflect
    // in Asset"): listed here until the employee is Active, then they are on the employee's line.
    api<{kept:KeptAsset[]}>(grant,'asset-management/joining-kept').then(r=>{if(alive)setKept(r.kept);}).catch(()=>{if(alive)setKept([]);});
    return ()=>{alive=false;};},[grant,revision]);
  const byNumber=useMemo(()=>{const map=new Map<string,HeldAsset[]>();for(const a of held??[]){const list=map.get(a.number)||[];list.push(a);map.set(a.number,list);}return map;},[held]);
  // "Only those with assets" lists the holders of the site and search chosen; the search finds any number of the asset.
  const shownAssets=useMemo(()=>{const q=searchKey(query);return (held??[]).filter(a=>(!siteCode||a.holder?.siteCode===siteCode)&&(!q||assetSearchText(a).includes(q)));},[held,siteCode,query]);
  const people:Person[]=mode==='page'?rows:[...new Map(shownAssets.map(a=>[a.number,{employeeId:a.holder?.code||a.number,name:a.holder?.name||'',site:a.holder?.site||''}])).values()];
  const assetsOf=(person:Person)=>byNumber.get(employeeNumber(person.employeeId))||[];
  const cell=(person:Person,type?:string)=>assetsOf(person).filter(a=>type?a.category===type:!(MAIN_TYPES as readonly string[]).includes(a.category));
  const {sorted,sort,onSort}=useTableSort(people,(p,key)=>key==='total'?assetsOf(p).length:(p as Record<string,unknown>)[key]);
  const readAll=()=>({columns:ASSET_COLUMNS,rows:assetRows(mode==='page'?rows.flatMap(assetsOf):shownAssets)});
  const count=(held??[]).length,unsigned=(held??[]).filter(a=>a.handover&&!a.handover.signed&&!a.lost).length;
  const q=searchKey(query);
  const keptShown=kept.filter(k=>!q||searchKey([k.tag,k.serial,k.makeModel,k.name,k.category,k.code,k.employee].join(' ')).includes(q));
  function show(next:View,employeeId=''){setView(next);setMessage('');if(next==='give'){setGiveFor(employeeId);setGiveKey(k=>k+1);}}
  return <div className="ea-section">
    <div className="ea-views"><Pills label="Assets view" value={view} onChange={v=>show(v)} options={[{value:'list',label:'Employees and assets'},{value:'give',label:'Give an asset'},{value:'find',label:'Identify an asset'}]}/></div>
    {message&&<p role="status" className="ea-msg ok">{message}</p>}
    <Suspense fallback={<p className="ea-msg">Opening…</p>}>
    {view==='give'&&<AssetGiveForm key={giveKey} grant={grant} start={giveFor} onGiven={g=>{setMessage(g.name+' Print its identity sheet for the employee to sign.');setRevision(v=>v+1);setView('list');setSheetId(g.id);}}/>}
    {view==='find'&&<AssetIdentify grant={grant} onSheet={setSheetId}/>}
    </Suspense>
    {view==='list'&&<>
    <div className="ea-bar">
      <Pills label="Which employees" value={mode} onChange={onMode} options={[{value:'page',label:'All employees'},{value:'with',label:`Only those with assets (${count.toLocaleString('en-IN')})`}]}/>
      <span className="mp-grow"/>
      <button type="button" className="mp-ghost" onClick={()=>setRevision(v=>v+1)}><RefreshCw size={15}/> Refresh</button>
      <SmartPrintToolbar title="Employee Master – Assets" subtitle={[siteLabel||'All sites',query&&`Search “${query}”`].filter(Boolean).join(' · ')}
        list="employee-master-assets" columns={ASSET_COLUMNS} read={readAll} disabled={!held}/>
    </div>
    <p className="mp-note">Press <strong>Assets</strong> on a line to see what a person holds, open an identity sheet, give an asset or take one back. The search above finds any number of an asset (serial, IMEI, MAC…) with “Only those with assets”.{unsigned?<> <strong>{unsigned}</strong> handover sheet{unsigned===1?' is':'s are'} not signed and uploaded yet.</>:null}</p>
    {error&&<p role="alert" className="error">{error}</p>}
    {kept.length>0&&<div className="ea-kept">
      <button type="button" className="ea-kept-head" aria-expanded={showKept} onClick={()=>setShowKept(v=>!v)}><UserPlus size={16} aria-hidden="true"/>
        <b>Kept for new employees · {kept.length}</b><span>Chosen on joining forms; given when the Directors approve the joining{kept.some(k=>!k.details)?` · ${kept.filter(k=>!k.details).length} without details`:''}</span></button>
      {showKept&&(keptShown.length?<div className="table-scroll" role="region" aria-label="Assets kept for joining forms" tabIndex={0}><table className="employee-report-table ea-table" data-smart-print="off">
        <thead><tr><th scope="col">Asset</th><th scope="col">Type</th><th scope="col">Serial</th><th scope="col">Site</th><th scope="col">New employee</th><th scope="col">Joining form</th><th scope="col">Details</th><th scope="col"></th></tr></thead>
        <tbody>{keptShown.map(k=><tr key={k.id}><td><strong>{k.tag}</strong><br/>{k.makeModel||k.name}</td><td>{k.category}</td><td>{k.serial||'—'}</td><td>{k.site||'—'}</td>
          <td>{k.employee||'—'}<br/><small>{k.code}</small></td><td>{k.formStatus||'—'}</td>
          <td>{k.details?<span className="ea-badge ok">Saved · {k.photos} photo{k.photos===1?'':'s'}</span>:<span className="ea-badge wait">Not filled</span>}{k.accessories.length?<><br/><small>{k.accessories.join(', ')}</small></>:null}</td>
          <td><button type="button" className="mp-ghost mp-small" aria-label={`Identity sheet of ${k.tag}`} onClick={()=>setSheetId(k.id)}><FileText size={14}/> Sheet</button></td></tr>)}</tbody>
      </table></div>:<p className="mp-note">No kept asset matches the search.</p>)}
    </div>}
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
          {[...MAIN_TYPES,undefined].map(type=><td key={type||'other'}>{cell(person,type).map(a=><div key={a.id} className={a.lost?'ea-item ea-lost':'ea-item'}>
            <button type="button" className="ea-link" aria-label={`Identity sheet of ${a.tag}`} onClick={()=>setSheetId(a.id)}>{type?'':<strong>{a.category}: </strong>}{assetText(a)}</button>
            {a.handover&&!a.handover.checked&&!a.lost&&<span className="ea-badge wait">handover not confirmed</span>}
            {a.handover&&!a.handover.signed&&!a.lost&&<span className="ea-badge wait">sheet not signed</span>}</div>)}</td>)}
          <td className="ea-num">{assetsOf(person).length||''}</td>
          <td className="row-actions">{person.source==='trial'?<span className="employee-table-empty-value">Trial form</span>
            :<button type="button" aria-label={`Assets of ${person.name}`} onClick={()=>{setMessage('');setOpen(person);}}>Assets</button>}</td>
        </tr>)}</tbody>
      </table>
    </div>}
    </>}
    {open&&<AssetPanel grant={grant} person={open} onClose={()=>setOpen(undefined)} onChanged={text=>{setMessage(text);setRevision(v=>v+1);}}
      onGive={code=>{setOpen(undefined);show('give',code);}} onSheet={setSheetId}/>}
    {sheetId&&<Suspense fallback={null}><AssetSheet grant={grant} id={sheetId} onClose={()=>setSheetId('')} onChanged={()=>setRevision(v=>v+1)}/></Suspense>}
  </div>;
}

/** One person's assets: what they hold, the identity sheet, take one back (with the accessories that came back), and
    Give an asset, which opens the form for this person. */
export function AssetPanel({grant,person,onClose,onChanged,onGive,onSheet}:{grant:string;person:Person;onClose:()=>void;onChanged:(text:string)=>void;
  onGive:(employeeId:string)=>void;onSheet:(id:string)=>void}){
  const [boot,setBoot]=useState<Boot>();
  const [view,setView]=useState<{holder:Holder;assets:HeldAsset[];joining?:{tag:string;why?:string}[]}>();
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const [returning,setReturning]=useState<HeldAsset>();
  const [back,setBack]=useState({condition:'',notes:'',toRepair:false,recovery:''});
  const [came,setCame]=useState<Record<string,boolean>>({});
  const [confirming,setConfirming]=useState<HeldAsset>();
  const [confirmTick,setConfirmTick]=useState(false);
  const load=useCallback(async()=>{setError('');try{const [b,v]=await Promise.all([api<Boot>(grant,'asset-management/bootstrap'),
    api<{holder:Holder;assets:HeldAsset[];joining?:{tag:string;why?:string}[]}>(grant,'asset-management/person?'+new URLSearchParams({number:person.employeeId}))]);setBoot(b);setView(v);}
    catch(e){setError((e as Error).message);}},[grant,person.employeeId]);
  useEffect(()=>{void load();},[load]);
  const conditions=(boot?.lookups??[]).filter(l=>l.kind==='condition').map(l=>l.name);
  const canMove=!!boot&&boot.role!=='Employee';
  const holderText=view?`${view.holder.name} (${view.holder.code}) · ${view.holder.site||person.site}`:`${person.name} (${person.employeeId})`;
  const given=returning?.handover?.accessories||[];
  const missing=given.filter(x=>!came[x.name]).map(x=>x.name);
  function startBack(a:HeldAsset){setError('');setBack({condition:a.condition||'',notes:'',toRepair:false,recovery:''});setCame(Object.fromEntries((a.handover?.accessories||[]).map(x=>[x.name,true])));setReturning(a);}
  async function takeBack(event:FormEvent){event.preventDefault();if(!returning||!view)return;setBusy(true);setError('');
    try{await api(grant,'asset-management/move/'+returning.id,'POST',{action:'Return',version:returning.version,condition:back.condition||undefined,notes:back.notes,toRepair:back.toRepair,
        ...(returning.handover?{accessoriesBack:given.filter(x=>came[x.name]).map(x=>x.name),recovery:missing.length&&back.recovery!==''?back.recovery:undefined}:{})});
      setReturning(undefined);onChanged(`${returning.category} ${returning.tag} taken back from ${view.holder.name} (${view.holder.code})${back.toRepair?' and sent for repair':''}${missing.length?`; missing: ${missing.join(', ')}`:''}.`);await load();}
    catch(e){setError((e as Error).message);}finally{setBusy(false);}}
  /* An asset given at joining reaches the employee with the joining form's details but without their own check:
     HR ticks it here once the employee has checked it (asset-management/handover-check). */
  async function confirmHandover(event:FormEvent){event.preventDefault();if(!confirming||!view)return;setBusy(true);setError('');
    try{await api(grant,'asset-management/handover-check/'+confirming.id,'POST',{version:confirming.version,checked:true});
      setConfirming(undefined);setConfirmTick(false);onChanged(`The handover of ${confirming.tag} to ${view.holder.name} (${view.holder.code}) is confirmed. Print its identity sheet for the employee to sign.`);await load();}
    catch(e){setError((e as Error).message);}finally{setBusy(false);}}
  return <SidePanel title="Assets" sub={holderText} busy={busy} onClose={onClose}>
    {error&&<p role="alert" className="error">{error}</p>}
    {!view?!error&&<p role="status">Loading…</p>:<>
      {(view.joining??[]).map(item=><p key={item.tag} className="mp-calc bad">Chosen on the joining form but not given: {item.why||item.tag}. Give another asset.</p>)}
      {!view.holder.active&&<p className="mp-calc bad">This employee has left: no asset can be given. Take back what they still hold.</p>}
      <h3 className="ea-panel-head">With this employee · {view.assets.length}</h3>
      {view.assets.length?<div className="mp-table-wrap"><table className="mp-table ea-panel-table" aria-label="Assets with this employee">
        <thead><tr><th>Type</th><th>Asset</th><th>Serial / IMEI</th><th>Condition</th><th>Issued on</th><th>Return by</th><th></th></tr></thead>
        <tbody>{view.assets.map(a=><tr key={a.id}><td>{a.category}</td><td><strong>{a.tag}</strong><br/>{a.makeModel||a.name}</td><td>{a.ident?.imei1||a.serial||'—'}</td>
          <td>{a.handover?.condition||a.condition||'—'}</td><td>{a.lost?`Lost · recovery ${rupees(a.recoveryAmount||0)}`:dmy(a.issuedOn)||'—'}{a.issuedBy&&!a.lost?<><br/><small>by {a.issuedBy}</small></>:null}</td>
          <td>{dmy(a.expectedReturn)||'—'}</td>
          <td><button type="button" className="mp-ghost mp-small" aria-label={`Identity sheet of ${a.tag}`} onClick={()=>onSheet(a.id)}><FileText size={14}/> Sheet</button>
            {canMove&&!a.lost&&a.handover&&!a.handover.checked&&<button type="button" className="mp-ghost mp-small" disabled={busy} aria-label={`Confirm handover of ${a.tag}`} onClick={()=>{setReturning(undefined);setConfirmTick(false);setConfirming(a);}}><CheckCircle2 size={14}/> Confirm handover</button>}
            {canMove&&!a.lost&&<button type="button" className="mp-ghost mp-small" disabled={busy} aria-label={`Take back ${a.tag}`} onClick={()=>{setConfirming(undefined);startBack(a);}}><Undo2 size={14}/> Take back</button>}</td></tr>)}</tbody>
      </table></div>:<p className="mp-note">No asset with this employee.</p>}
      {confirming&&<form className="ea-form" onSubmit={confirmHandover} aria-label={`Confirm handover of ${confirming.tag}`}>
        <h3 className="ea-panel-head">Confirm handover of {confirming.category} {confirming.tag}</h3>
        {confirming.handover&&<p className="mp-note">Given at joining on {dmy(confirming.handover.on)}: {confirming.handover.condition}{confirming.handover.marks?` (${confirming.handover.marks})`:''}; accessories {confirming.handover.accessories.map(x=>x.name).join(', ')||'none'}; {confirming.handover.photos.length} photo{confirming.handover.photos.length===1?'':'s'}.</p>}
        <label className="ea-check"><input type="checkbox" checked={confirmTick} onChange={e=>setConfirmTick(e.target.checked)}/> The employee checked the asset, its numbers and the accessories with me.</label>
        <div className="mp-foot"><button className="primary shift-add" disabled={busy||!confirmTick}>{busy?'Saving…':'Confirm handover'}</button><button type="button" className="mp-ghost" disabled={busy} onClick={()=>setConfirming(undefined)}>Cancel</button></div>
      </form>}
      {returning&&<form className="ea-form" onSubmit={takeBack} aria-label={`Take back ${returning.tag}`}>
        <h3 className="ea-panel-head">Take back {returning.category} {returning.tag}</h3>
        {returning.handover&&<p className="mp-note">At handover on {dmy(returning.handover.on)}: {returning.handover.condition}{returning.handover.marks?` (${returning.handover.marks})`:''}, {returning.handover.photos.length} photo{returning.handover.photos.length===1?'':'s'} on the identity sheet. Compare the numbers and photos with the asset in hand.</p>}
        <div className="shift-fields">
          {!!given.length&&<fieldset className="mp-full ea-came"><legend>Came back with it</legend>{given.map(x=><label key={x.name} className="ea-check"><input type="checkbox" checked={!!came[x.name]} onChange={e=>setCame({...came,[x.name]:e.target.checked})}/> {x.name}{x.serial?` (SN ${x.serial})`:''}</label>)}</fieldset>}
          <label>Condition now<select value={back.condition} onChange={e=>setBack({...back,condition:e.target.value})}><option value="">As it was</option>{conditions.map(c=><option key={c}>{c}</option>)}</select></label>
          {missing.length>0&&<label>Amount to recover (₹)<input type="number" min={0} step="any" value={back.recovery} onChange={e=>setBack({...back,recovery:e.target.value})}/></label>}
          {missing.length>0&&<p className="mp-full mp-calc bad">Missing: {missing.join(', ')}. Noted on the asset's history{back.recovery?' with the amount to recover':''}.</p>}
          <label className="mp-full">Notes<input value={back.notes} maxLength={500} onChange={e=>setBack({...back,notes:e.target.value})}/></label>
          <label className="mp-full ea-check"><input type="checkbox" checked={back.toRepair} onChange={e=>setBack({...back,toRepair:e.target.checked})}/> Send for repair</label>
        </div>
        <div className="mp-foot"><button className="primary shift-add" disabled={busy}>{busy?'Saving…':'Confirm take back'}</button><button type="button" className="mp-ghost" disabled={busy} onClick={()=>setReturning(undefined)}>Cancel</button></div>
      </form>}
      {canMove&&view.holder.active&&!returning&&<div className="mp-foot"><button type="button" className="primary shift-add" onClick={()=>onGive(view.holder.code)}><Plus size={16}/> Give an asset</button></div>}
    </>}
  </SidePanel>;
}
