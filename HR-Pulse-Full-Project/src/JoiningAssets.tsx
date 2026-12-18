import {useEffect,useRef,useState,type RefObject} from 'react';
import {ClipboardList,Plus} from 'lucide-react';
import {api,savedSession} from './api';
import {MAIN_TYPES} from './EmployeeMasterAssets';
import JoiningAssetDetails,{type JoiningStock} from './JoiningAssetDetails';
import './employee-assets.css';

/* The joining form's Assets step (owner, 15 Dec 2026: "joining form me bhi asset dene ka step add karo"). HR chooses
   from the asset register's stock the laptop, desktop, mobile or other asset the new employee gets. The tags are saved
   with the form as "Asset 1" … "Asset 5" (with "Asset N Remarks"); they are kept for this form, and given to the
   employee when the Directors' approval makes them Active (server/assets.mjs, issueJoiningAssets).
   Each chosen asset has its full asset form (owner, 17 Dec 2026: "Yes, build it"): Asset details, JoiningAssetDetails.tsx.
   Save & Continue waits until the details of every chosen asset are saved. */
export const JOINING_ASSET_ROWS=5;
type Stock=JoiningStock;
type Boot={role:string;categories:{id:string;name:string;data:{serialMandatory?:boolean}}[];locations:{id:string;code:string;name:string}[];lookups:{kind:string;name:string}[]};
type Draft={categoryId:string;makeModel:string;serial:string;condition:string;purchaseDate:string;purchaseCost:string;siteId:string};
const describe=(a:Stock)=>[a.tag,a.category,a.makeModel||a.name,a.serial&&(a.category==='Mobile'?'IMEI / SN ':'SN ')+a.serial,a.condition,a.site].filter(Boolean).join(' · ');
const indiaToday=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata'}).format(new Date());
const plain=(v:string)=>v.toLowerCase().replace(/[^a-z0-9]/g,'');
/* The joining form's site among the login's asset locations, by name or code: a new asset entered here goes into
   stock at the site of the form. */
function formSite(form:HTMLFormElement|null,locations:Boot['locations']){
  const typed=plain(String((form?.elements.namedItem('Site') as HTMLInputElement|null)?.value||''));
  const hit=typed?locations.find(l=>plain(l.name)===typed||plain(l.code)===typed):undefined;
  return hit?.id||(locations.length===1?locations[0].id:'');
}

export default function JoiningAssets({form,active}:{form:RefObject<HTMLFormElement|null>;active:boolean}){
  const [stock,setStock]=useState<Stock[]>();
  const [error,setError]=useState('');
  const [types,setTypes]=useState<string[]>(()=>Array(JOINING_ASSET_ROWS).fill(''));
  const [values,setValues]=useState<string[]>(()=>Array(JOINING_ASSET_ROWS).fill(''));
  const [boot,setBoot]=useState<Boot>();
  const [adding,setAdding]=useState<number|null>(null);
  const [draft,setDraft]=useState<Draft>();
  const [busy,setBusy]=useState(false);
  const [addError,setAddError]=useState('');
  const [added,setAdded]=useState('');
  const [detailsFor,setDetailsFor]=useState<number|null>(null);
  const [detailsError,setDetailsError]=useState('');
  const asked=useRef(false);
  const inputs=useRef<(HTMLInputElement|null)[]>([]);
  useEffect(()=>{if(!active||asked.current)return;asked.current=true;
    const grant=savedSession()?.grant;if(!grant){setStock([]);setError('Sign in again to see the assets in stock.');return;}
    const code=(form.current?.elements.namedItem('Employee Code') as HTMLInputElement|null)?.value||'';
    api<{stock:Stock[]}>(grant,'asset-management/stock'+(code?'?'+new URLSearchParams({employee:code}):'')).then(r=>setStock(r.stock)).catch(e=>{setStock([]);setError((e as Error).message);});
  },[active,form]);
  // A draft restored into the form fills the inputs by name: read them back so each line shows its asset.
  useEffect(()=>{if(active)setValues(inputs.current.map(input=>input?.value||''));},[active]);
  const known=new Map((stock??[]).map(a=>[a.tag.toUpperCase(),a]));
  const categories=[...new Set((stock??[]).map(a=>a.category))].sort((a,b)=>{const rank=(c:string)=>{const i=(MAIN_TYPES as readonly string[]).indexOf(c);return i<0?9:i;};return rank(a)-rank(b)||a.localeCompare(b);});
  // A tag not in stock (or chosen twice), or one whose details are not saved, stops Save & Continue with the reason,
  // through the form's own validity check.
  useEffect(()=>{inputs.current.forEach((input,index)=>{if(!input)return;const tag=input.value.trim().toUpperCase();
    const twice=tag&&values.some((other,i)=>i<index&&other.trim().toUpperCase()===tag);const hit=known.get(tag);
    input.setCustomValidity(!tag||!stock?'':twice?'This asset is already on another line.':!hit?'This asset is not in stock: choose one from the list.'
      :hit.details?'':`Fill and save the details of ${hit.tag}: press Asset details on line ${index+1}.`);});});
  const formValue=(name:string)=>String((form.current?.elements.namedItem(name) as HTMLInputElement|null)?.value||'').trim();
  async function loadBoot(){if(boot)return boot;const grant=savedSession()?.grant;if(!grant)throw new Error('Sign in again to enter the asset details.');
    const b=await api<Boot>(grant,'asset-management/bootstrap');setBoot(b);return b;}
  async function openDetails(index:number){setDetailsError('');setAdding(null);try{await loadBoot();setDetailsFor(index);}catch(e){setDetailsError((e as Error).message);}}
  const change=(index:number,value:string)=>setValues(list=>list.map((v,i)=>i===index?value:v));

  /* New asset (owner, 17 Dec 2026, on this step showing "No asset is in stock": "i need the asset for new user should
     be added"). An Admin or HR asset login enters it here: it is saved in the asset register (Available, at the form's
     site, through asset-management/register as Asset Management enters one) and chosen on the line, so it is kept for
     this form and given at the Directors' approval like any asset chosen from stock. The inputs have no name: they
     are not saved with the joining form, and the form's own checks never wait on them. */
  async function openNew(index:number){setAdding(index);setAddError('');setAdded('');
    const grant=savedSession()?.grant;if(!grant){setAddError('Sign in again to add an asset.');return;}
    let b:Boot;try{b=await loadBoot();}catch(e){setAddError((e as Error).message);return;}setDetailsFor(null);
    const type=b.categories.find(c=>c.name===types[index])||b.categories.find(c=>(MAIN_TYPES as readonly string[]).includes(c.name))||b.categories[0];
    const conditions=b.lookups.filter(l=>l.kind==='condition').map(l=>l.name);
    setDraft({categoryId:type?.id||'',makeModel:'',serial:'',condition:conditions.includes('New')?'New':conditions[0]||'',purchaseDate:indiaToday(),purchaseCost:'',siteId:formSite(form.current,b.locations)});}
  async function addNew(index:number){if(!boot||!draft)return;
    const grant=savedSession()?.grant;if(!grant){setAddError('Sign in again to add an asset.');return;}
    const category=boot.categories.find(c=>c.id===draft.categoryId);
    const missing=[!category&&'the type',!draft.siteId&&'the site',category?.data.serialMandatory&&!draft.serial.trim()&&'the serial number',!draft.condition&&'the condition',!draft.purchaseDate&&'the purchase date',draft.purchaseCost===''&&'the cost'].filter(Boolean);
    if(missing.length||!category){setAddError('Enter '+missing.join(', ')+'.');return;}
    setBusy(true);setAddError('');
    try{
      const makeModel=draft.makeModel.trim(),serial=draft.serial.trim();
      const made=await api<{id:string;tag:string}>(grant,'asset-management/register','POST',{categoryId:category.id,siteId:draft.siteId,name:makeModel||category.name,makeModel,serial,condition:draft.condition,purchaseDate:draft.purchaseDate,purchaseCost:draft.purchaseCost});
      const site=boot.locations.find(l=>l.id===draft.siteId)?.name||'';
      setStock(list=>[...(list??[]),{id:made.id,version:1,tag:made.tag,serial,category:category.name,name:makeModel||category.name,makeModel,condition:draft.condition,site,
        ident:{},purchase:{date:draft.purchaseDate,cost:draft.purchaseCost,vendor:'',invoice:'',warranty:''},details:null}]);
      const input=inputs.current[index];if(input){input.value=made.tag;input.dispatchEvent(new Event('input',{bubbles:true}));}
      change(index,made.tag);setTypes(list=>list.map((v,i)=>i===index?category.name:v));
      setAdding(null);setDraft(undefined);setDetailsFor(index);
      setAdded(`${made.tag} (${category.name}${makeModel?' · '+makeModel:''}) is in stock at ${site} and chosen on line ${index+1}. Now fill its details below, then save the form to keep it for this employee.`);
    }catch(e){setAddError((e as Error).message);}finally{setBusy(false);}
  }
  const canAdd=!boot||['Admin','HR'].includes(boot.role);
  const chosenType=boot?.categories.find(c=>c.id===draft?.categoryId);

  return <div className="ea-joining">
    <p className="help-text">Choose from stock the laptop, desktop, mobile or other asset this employee gets, or press <b>New asset</b> to enter one, then fill its <b>Asset details</b> (numbers, accessories, condition, photos) as on Employee Master › Assets. They are kept for this form and given to the employee when the Directors approve the joining. This step is optional; an asset can also be given later from Employee Master › Assets.</p>
    {detailsError&&<p className="error" role="alert">{detailsError}</p>}
    {error&&<p className="error" role="alert">{error}</p>}
    {stock&&!stock.length&&!error&&<p className="help-text">No asset is in stock at your sites. Press <b>New asset</b> on a line to enter the laptop, desktop or mobile this employee gets.</p>}
    {added&&<p className="ea-joining-added" role="status">{added}</p>}
    <datalist id="joining-asset-stock">{(stock??[]).map(a=><option key={a.tag} value={a.tag}>{describe(a)}</option>)}</datalist>
    {categories.map(category=><datalist key={category} id={'joining-asset-stock-'+category}>{(stock??[]).filter(a=>a.category===category).map(a=><option key={a.tag} value={a.tag}>{describe(a)}</option>)}</datalist>)}
    <div className="ea-joining-rows">{Array.from({length:JOINING_ASSET_ROWS},(_,index)=>{const n=index+1;const chosen=known.get(values[index].trim().toUpperCase());
      return <div className="ea-joining-row" key={n}>
        <label>Asset type {n}<select aria-label={`Asset type ${n}`} value={types[index]} onChange={event=>setTypes(list=>list.map((v,i)=>i===index?event.target.value:v))}>
          <option value="">Any type</option>{categories.map(c=><option key={c}>{c}</option>)}</select></label>
        <label>Asset {n} (tag)<input ref={element=>{inputs.current[index]=element;}} name={`Asset ${n}`} list={types[index]?'joining-asset-stock-'+types[index]:'joining-asset-stock'}
          placeholder={stock?.length?'e.g. '+stock[0].tag:'No asset in stock'} autoComplete="off" onInput={event=>change(index,event.currentTarget.value)} onChange={event=>change(index,event.currentTarget.value)}/></label>
        <label>Remarks {n}<input name={`Asset ${n} Remarks`} maxLength={500} placeholder="e.g. with charger and bag"/></label>
        <p className="ea-joining-chosen" aria-live="polite">{chosen?describe(chosen):values[index].trim()&&stock?'Not in stock':''}</p>
        {chosen&&<p className={chosen.details?'ea-joining-state ok':'ea-joining-state'}>{chosen.details?`Details saved: ${chosen.details.accessories.length} accessor${chosen.details.accessories.length===1?'y':'ies'}, ${chosen.details.photos.length} photo${chosen.details.photos.length===1?'':'s'}, ${chosen.details.condition}`:'Details not filled yet: needed before Save & Continue.'}</p>}
        <div className="ea-joining-buttons">
          {chosen&&detailsFor!==index&&<button type="button" className="ea-joining-add" onClick={()=>void openDetails(index)}><ClipboardList size={15} aria-hidden="true"/>{chosen.details?'Edit asset details':'Asset details'}</button>}
          {canAdd&&adding!==index&&<button type="button" className="ea-joining-add" onClick={()=>void openNew(index)}><Plus size={15} aria-hidden="true"/>New asset</button>}
        </div>
        {chosen&&detailsFor===index&&boot&&<JoiningAssetDetails key={chosen.id+':'+chosen.version} grant={savedSession()?.grant||''} asset={chosen}
          employee={{code:formValue('Employee Code'),name:formValue('Full Name *')}} conditions={boot.lookups.filter(l=>l.kind==='condition').map(l=>l.name)}
          serialRequired={!!boot.categories.find(c=>c.name===chosen.category)?.data.serialMandatory} onClose={()=>setDetailsFor(null)}
          onSaved={saved=>{setStock(list=>(list??[]).map(a=>a.id===chosen.id?{...a,version:saved.version,details:saved.details,serial:saved.serial||a.serial,ident:saved.ident}:a));
            setDetailsFor(null);setAdded(`The details of ${chosen.tag} are saved. Save the form to keep it for this employee.`);}}/>}
        {adding===index&&<div className="ea-joining-new" role="group" aria-label={`New asset for line ${n}`}>
          <p className="ea-joining-new-head">New asset: it goes into the asset register at the site, is chosen on this line, and is given to the employee when the Directors approve the joining.</p>
          {boot&&!canAdd&&<p className="error" role="alert">Your asset role gives from stock only: an Admin or HR asset login enters a new asset.</p>}
          {boot&&canAdd&&!boot.categories.length&&<p className="error" role="alert">No asset type is set up yet: add one in Asset Management first.</p>}
          {boot&&canAdd&&draft&&boot.categories.length>0&&<div className="ea-joining-new-grid">
            <label>Type<select value={draft.categoryId} onChange={e=>setDraft({...draft,categoryId:e.target.value})}>{boot.categories.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
            <label>Make / model<input value={draft.makeModel} maxLength={200} placeholder="e.g. Dell Latitude 5420" onChange={e=>setDraft({...draft,makeModel:e.target.value})}/></label>
            <label>{chosenType?.name==='Mobile'?'IMEI / serial':'Serial number'}{chosenType?.data.serialMandatory?' *':''}<input value={draft.serial} maxLength={200} autoComplete="off" onChange={e=>setDraft({...draft,serial:e.target.value})}/></label>
            <label>Condition<select value={draft.condition} onChange={e=>setDraft({...draft,condition:e.target.value})}>{boot.lookups.filter(l=>l.kind==='condition').map(l=><option key={l.name}>{l.name}</option>)}</select></label>
            <label>Purchase date *<input type="date" value={draft.purchaseDate} max={indiaToday()} onChange={e=>setDraft({...draft,purchaseDate:e.target.value})}/></label>
            <label>Cost (₹) *<input type="number" min={0} step="any" value={draft.purchaseCost} onChange={e=>setDraft({...draft,purchaseCost:e.target.value})}/></label>
            <label>Site *<select value={draft.siteId} onChange={e=>setDraft({...draft,siteId:e.target.value})}><option value="">Choose the site</option>{boot.locations.map(l=><option key={l.id} value={l.id}>{l.name}</option>)}</select></label>
          </div>}
          {addError&&<p className="error" role="alert">{addError}</p>}
          <div className="ea-joining-new-actions">
            {boot&&canAdd&&draft&&boot.categories.length>0&&<button type="button" className="ea-joining-save" disabled={busy} onClick={()=>void addNew(index)}>{busy?'Adding…':'Add to stock and choose'}</button>}
            <button type="button" className="ea-joining-cancel" disabled={busy} onClick={()=>{setAdding(null);setAddError('');}}>Cancel</button>
          </div>
        </div>}
      </div>;})}</div>
  </div>;
}
