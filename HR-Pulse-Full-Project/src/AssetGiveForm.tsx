import {useEffect,useMemo,useState,type FormEvent} from 'react';
import {Camera,Laptop,Monitor,Package,Smartphone,Tablet,X} from 'lucide-react';
import {api} from './api';
import {profileOf,valueError,PURPOSES,MAX_PHOTOS,type IdentField} from '../server/asset-identity.mjs';
import {shrinkPhoto} from './assetForm';
import type {HeldAsset} from './EmployeeMasterAssets';

/* Employee Master › Assets › Give an asset: the employee asset form (owner, 17 Dec 2026: "create a asset form for
   employee which will help me identify it in details"; the preview docs/Employee-Asset-Form-Preview.html, then "replace
   the asset tab in employee master with this"). A Employee, B Asset, C Identification, D Accessories, E Condition and
   photos, F Purchase and warranty, G Handover. The server checks everything again (server/assets.mjs, give). */
type Category={id:string;name:string;prefix:string;data:{serialMandatory:boolean;fields:{key:string;label:string;type:string;required?:boolean;options?:string[]}[]}};
type Boot={role:string;categories:Category[];lookups:{kind:string;name:string}[]};
type Holder={number:string;code:string;name:string;site:string;active:boolean;siteId?:string};
export type StockAsset={id:string;tag:string;version:number;category_id:string;serial:string|null;name:string;make_model:string|null;condition:string|null;
  ident?:Record<string,string>|null;purchase_date?:string|null;purchase_cost?:string|null;vendor?:string|null;invoice?:string|null;warranty?:string|null};
type Person={holder:Holder;assets:HeldAsset[];stock:StockAsset[];joining?:{tag:string;why?:string}[]};
type Photo={label:string;name:string;data:string;preview:string;size:number};
type Check={error?:string;on?:{tag:string;with:string}};

const indiaToday=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata'}).format(new Date());
const dmy=(v?:string|null)=>v&&/^\d{4}-\d{2}-\d{2}/.test(v)?`${v.slice(8,10)}-${v.slice(5,7)}-${v.slice(0,4)}`:'';
const MAIN_TYPES=['Laptop','Desktop','Mobile'];
const ICONS:Record<string,typeof Laptop>={Laptop,Desktop:Monitor,Mobile:Smartphone,Tablet,Monitor};
const NEW_ASSET={purchaseDate:'',purchaseCost:'',vendor:'',invoice:'',warrantyExpiry:''};

export default function AssetGiveForm({grant,start='',onGiven}:{grant:string;start?:string;onGiven:(given:{id:string;tag:string;name:string})=>void}){
  const [boot,setBoot]=useState<Boot>();
  const [typed,setTyped]=useState(start);
  const [person,setPerson]=useState<Person>();
  const [finding,setFinding]=useState(false);
  const [findError,setFindError]=useState('');
  const [typeId,setTypeId]=useState('');
  const [from,setFrom]=useState<'stock'|'new'>('stock');
  const [stockId,setStockId]=useState('');
  const [ident,setIdent]=useState<Record<string,string>>({});
  const [serial,setSerial]=useState('');
  const [checks,setChecks]=useState<Record<string,Check>>({});
  const [accessories,setAccessories]=useState<Record<string,{on:boolean;serial:string}>>({});
  const [extra,setExtra]=useState('');
  const [condition,setCondition]=useState('Good');
  const [marks,setMarks]=useState('');
  const [photos,setPhotos]=useState<(Photo|undefined)[]>([]);
  const [photoError,setPhotoError]=useState('');
  const [draft,setDraft]=useState<Record<string,string>>(NEW_ASSET);
  const [custom,setCustom]=useState<Record<string,string>>({});
  const [purpose,setPurpose]=useState(PURPOSES[0]);
  const [expectedReturn,setExpectedReturn]=useState('');
  const [checked,setChecked]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');

  useEffect(()=>{api<Boot>(grant,'asset-management/bootstrap').then(setBoot).catch(e=>setError((e as Error).message));},[grant]);
  const categories=useMemo(()=>{const rank=(c:Category)=>{const i=([...MAIN_TYPES,'SIM','Tablet','Monitor'] as string[]).indexOf(c.name);return i<0?9:i;};
    return [...boot?.categories??[]].sort((a,b)=>rank(a)-rank(b)||a.name.localeCompare(b.name));},[boot]);
  const category=categories.find(c=>c.id===typeId);
  const profile=useMemo(()=>profileOf(category?.name||''),[category?.name]);
  const conditions=(boot?.lookups??[]).filter(l=>l.kind==='condition').map(l=>l.name);
  const vendors=(boot?.lookups??[]).filter(l=>l.kind==='vendor').map(l=>l.name);
  const canWrite=!!boot&&['Admin','HR'].includes(boot.role),canMove=!!boot&&boot.role!=='Employee';
  const stock=(person?.stock??[]).filter(s=>s.category_id===typeId);
  const picked=from==='stock'?stock.find(s=>s.id===stockId):undefined;

  async function find(event?:FormEvent){event?.preventDefault();const id=typed.trim();if(!id)return;setFinding(true);setFindError('');setPerson(undefined);
    try{setPerson(await api<Person>(grant,'asset-management/person?'+new URLSearchParams({number:id})));}catch(e){setFindError((e as Error).message);}finally{setFinding(false);}}
  useEffect(()=>{if(start)void find();/* eslint-disable-next-line react-hooks/exhaustive-deps */},[]);

  function reset(nextType:string,nextFrom:'stock'|'new',asset?:StockAsset){
    const c=categories.find(x=>x.id===nextType),p=profileOf(c?.name||'');
    setTypeId(nextType);setFrom(nextFrom);setStockId(asset?.id||'');setChecks({});setPhotos([]);setPhotoError('');setDraft({...NEW_ASSET,purchaseDate:indiaToday()});setCustom({});
    setIdent(Object.fromEntries(Object.entries(asset?.ident||{}).map(([k,v])=>[k,String(v)])));setSerial(asset?.serial||'');setCondition(asset?.condition||'Good');
    setAccessories(Object.fromEntries(p.accessories.map(a=>[a.name,{on:a.on,serial:''}])));
  }
  // The first type with something in stock, once the person and the categories are known.
  useEffect(()=>{if(!person||!categories.length||typeId)return;const first=categories.find(c=>person.stock.some(s=>s.category_id===c.id))||categories[0];
    const s=person.stock.find(x=>x.category_id===first.id);reset(first.id,s||!canWrite?'stock':'new',s);/* eslint-disable-next-line react-hooks/exhaustive-deps */},[person,categories]);
  function pickType(id:string){const s=(person?.stock??[]).find(x=>x.category_id===id);reset(id,s||!canWrite?'stock':'new',s);}

  async function checkOn(key:string,value:string){
    if(!value.trim()){setChecks(c=>({...c,[key]:{}}));return;}
    try{const r=await api<Check>(grant,'asset-management/ident-check?'+new URLSearchParams({category:category?.name||'',key,value,except:picked?.id||''}));setChecks(c=>({...c,[key]:r}));}catch{/* the save checks again */}
  }
  const fieldError=(f:IdentField)=>valueError(f.kind,ident[f.key]||'')||checks[f.key]?.error||(checks[f.key]?.on?`Already on ${checks[f.key]!.on!.tag} (${checks[f.key]!.on!.with})`:'');
  const serialLocked=!!picked?.serial;
  const serialError=checks.serial?.on?`Already on ${checks.serial.on.tag} (${checks.serial.on.with})`:'';

  async function addPhoto(index:number,file?:File){if(!file)return;setPhotoError('');
    try{const shrunk=await shrinkPhoto(file);setPhotos(list=>{const next=[...list];next[index]={label:profile.photoLabels[index]||'Photo '+(index+1),...shrunk};return next;});}
    catch(e){setPhotoError((e as Error).message);}}
  const accList=Object.entries(accessories).filter(([,a])=>a.on).map(([name,a])=>({name,serial:a.serial.trim()}));
  const photoCount=photos.filter(Boolean).length;

  // What is left before the save (the side panel); the server refuses the same.
  const list:[boolean,string,boolean?][]=[];
  list.push([!!person?.holder.active,person?person.holder.active?'Employee found and working':'This person has left':'Find the employee',!!person&&!person.holder.active]);
  const assetReady=from==='stock'?!!picked:!!(draft.purchaseDate&&draft.purchaseCost!==''&&(!category?.data.serialMandatory||serial.trim()));
  list.push([assetReady,from==='stock'?picked?`${picked.tag} chosen from stock`:'Choose the asset from stock':'Enter the purchase date and cost']);
  const missing=[...(category?.data.serialMandatory&&!serial.trim()?['Serial number']:[]),...profile.fields.filter(f=>f.req&&!String(ident[f.key]||'').trim()).map(f=>f.label)];
  list.push([!missing.length,missing.length?'Fill '+missing.join(', '):'Every required number filled']);
  const wrong=[...profile.fields.filter(f=>fieldError(f)).map(f=>f.label),...(serialError?['Serial number']:[])];
  list.push([!wrong.length,wrong.length?'Fix '+wrong.join(', '):'No number is wrong or on another asset',!!wrong.length]);
  list.push([photoCount>=profile.photos,profile.photos?`Photos ${Math.min(photoCount,profile.photos)} of ${profile.photos} needed`:'Photos (optional)']);
  list.push([checked,'Employee checked it with you']);
  const done=list.filter(x=>x[0]).length,ready=done===list.length&&canMove&&!!category;

  async function save(event:FormEvent){event.preventDefault();if(!ready||!person||!category)return;setBusy(true);setError('');
    try{
      const common={employeeId:person.holder.code,ident,serial:serial.trim(),accessories:accList,condition,marks,purpose,expectedReturn,checked:true,
        photos:photos.filter((p):p is Photo=>!!p).map(p=>({label:p.label,name:p.name,data:p.data})),notes:''};
      const makeModel=[ident.make,ident.model].filter(Boolean).join(' ');
      const body=from==='stock'?{...common,assetId:picked!.id,version:picked!.version}
        :{...common,asset:{categoryId:category.id,name:makeModel||category.name,makeModel,serial:serial.trim(),condition,...draft,custom}};
      const result=await api<{id:string;tag:string}>(grant,'asset-management/give','POST',body,60000);
      onGiven({id:result.id,tag:result.tag,name:`${category.name} ${result.tag} given to ${person.holder.name} (${person.holder.code}).`});
    }catch(e){setError((e as Error).message);}finally{setBusy(false);}
  }

  const field=(f:IdentField)=>{const v=ident[f.key]||'',bad=fieldError(f),ok=!bad&&!!v.trim()&&(f.kind!=='text'||f.unique);
    return <label key={f.key} className="ea-field"><span>{f.label}{f.req&&<b className="ea-req"> *</b>}</span>
      {f.kind==='yesno'?<select value={v} onChange={e=>setIdent({...ident,[f.key]:e.target.value})}><option value="">—</option><option>Yes</option><option>No</option></select>
        :<input value={v} placeholder={f.ph} maxLength={200} className={bad?'ea-bad':ok?'ea-ok':''} aria-invalid={!!bad}
          onChange={e=>{setIdent({...ident,[f.key]:e.target.value});setChecks(c=>({...c,[f.key]:{}}));}} onBlur={e=>{if(f.unique&&!valueError(f.kind,e.target.value))void checkOn(f.key,e.target.value);}}/>}
      <small className={bad?'ea-msg bad':ok?'ea-msg ok':'ea-msg'}>{bad||(ok?(f.unique?'Not on any other asset':'Checks out'):f.where)}</small></label>;};

  if(!canMove&&boot)return <p className="mp-note">Your Pulse role does not give assets.</p>;
  return <form className="ea-give" onSubmit={save} aria-label="Employee asset form">
    <div className="ea-give-main">
      <section className="ea-card" aria-labelledby="ea-a"><h3 id="ea-a"><i>A</i>Employee</h3>
        <p className="ea-help">Find the person by Employee ID (CMPL and CMLL read the same). Name, site and what they hold come from Employee Master.</p>
        <div className="ea-find"><input aria-label="Employee ID" value={typed} placeholder="e.g. CMLL22518" onChange={e=>setTyped(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();void find();}}}/>
          <button type="button" className="primary" disabled={finding||!typed.trim()} onClick={()=>void find()}>{finding?'Finding…':'Find'}</button></div>
        {findError&&<p role="alert" className="error">{findError}</p>}
        {person&&<div className="ea-person"><span className="ea-av" aria-hidden="true">{person.holder.name.split(/\s+/).map(w=>w[0]).slice(0,2).join('')}</span><div>
          <b>{person.holder.name}</b> <span className={person.holder.active?'ea-badge ok':'ea-badge bad'}>{person.holder.active?'Working':'Left'}</span>
          <div className="ea-kv"><span>Employee ID <b>{person.holder.code}</b></span><span>Site <b>{person.holder.site||'—'}</b></span></div>
          <div className="ea-kv">{person.assets.length?<>Already holds: {person.assets.map(a=><span key={a.id} className="ea-chip">{a.tag} · {a.makeModel||a.name}</span>)}</>:'Holds no asset now.'}</div>
          {(person.joining??[]).map(j=><p key={j.tag} className="ea-msg bad">Chosen on the joining form but not given: {j.why||j.tag}</p>)}
        </div></div>}
      </section>

      {person?.holder.active&&<>
      <section className="ea-card" aria-labelledby="ea-b"><h3 id="ea-b"><i>B</i>Asset</h3>
        <p className="ea-help">Choose what is given, then take it from stock or enter a new asset bought for this person.</p>
        <div className="ea-types" role="group" aria-label="Asset type">{categories.map(c=>{const Icon=ICONS[profileOf(c.name).key]||Package;const n=(person.stock??[]).filter(s=>s.category_id===c.id).length;
          return <button type="button" key={c.id} aria-pressed={c.id===typeId} onClick={()=>pickType(c.id)}><Icon size={17} aria-hidden="true"/>{c.name}{n?<small> {n}</small>:null}</button>;})}</div>
        {canWrite&&<div className="ea-seg" role="group" aria-label="From"><button type="button" aria-pressed={from==='stock'} onClick={()=>reset(typeId,'stock',stock[0])}>From stock ({stock.length})</button>
          <button type="button" aria-pressed={from==='new'} onClick={()=>reset(typeId,'new')}>New asset</button></div>}
        {from==='stock'?(stock.length?<label className="ea-field ea-wide"><span>Asset in stock<b className="ea-req"> *</b></span>
            <select value={stockId} onChange={e=>reset(typeId,'stock',stock.find(s=>s.id===e.target.value))}><option value="">Choose…</option>
              {stock.map(s=><option key={s.id} value={s.id}>{[s.tag,s.make_model||s.name,s.serial&&'SN '+s.serial,s.condition].filter(Boolean).join(' · ')}</option>)}</select>
            <small className="ea-msg">Available at the login's sites, not kept for a joining form. Numbers already in the register are filled in: check them against the asset in hand.</small></label>
          :<p className="ea-msg bad">No {category?.name.toLowerCase()||'asset'} in stock.{canWrite?' Choose “New asset” to enter one.':''}</p>)
          :<p className="ea-msg">The asset tag is given on saving ({category?.prefix}-…), at {person.holder.site||'the person’s site'}.</p>}
      </section>

      <section className="ea-card" aria-labelledby="ea-c"><h3 id="ea-c"><i>C</i>Identification</h3>
        <p className="ea-help">The numbers printed on the asset or shown by it. Each is checked as it is typed, and against every asset of the register, so no number is on two assets.</p>
        <div className="ea-grid">
          <label className="ea-field"><span>Serial number{category?.data.serialMandatory&&<b className="ea-req"> *</b>}</span>
            <input value={serial} readOnly={serialLocked} maxLength={200} className={serialError?'ea-bad':''} aria-invalid={!!serialError}
              onChange={e=>{setSerial(e.target.value);setChecks(c=>({...c,serial:{}}));}} onBlur={e=>{if(!serialLocked)void checkOn('serial',e.target.value);}}/>
            <small className={serialError?'ea-msg bad':'ea-msg'}>{serialError||(serialLocked?'As in the register':'Sticker on the asset, or its box')}</small></label>
          {profile.fields.map(field)}
        </div>
      </section>

      <section className="ea-card" aria-labelledby="ea-d"><h3 id="ea-d"><i>D</i>Accessories given</h3>
        <p className="ea-help">Tick what goes with it. One with its own serial number keeps it, so it can be matched at return.</p>
        <div className="ea-acc">{Object.entries(accessories).map(([name,a])=>{const hasSerial=profile.accessories.find(x=>x.name===name)?.serial;
          return <div key={name} className={a.on?'ea-acc-item on':'ea-acc-item'}><label><input type="checkbox" checked={a.on} onChange={e=>setAccessories({...accessories,[name]:{...a,on:e.target.checked}})}/> {name}</label>
            {hasSerial&&<input aria-label={`${name} serial`} placeholder="Serial" value={a.serial} disabled={!a.on} maxLength={120} onChange={e=>setAccessories({...accessories,[name]:{...a,serial:e.target.value}})}/>}</div>;})}
          <div className="ea-acc-item"><input aria-label="Another accessory" placeholder="Another accessory" value={extra} maxLength={80} onChange={e=>setExtra(e.target.value)}/>
            <button type="button" className="mp-ghost mp-small" disabled={!extra.trim()||Object.keys(accessories).length>=15} onClick={()=>{setAccessories({...accessories,[extra.trim()]:{on:true,serial:''}});setExtra('');}}>Add</button></div>
        </div>
      </section>

      <section className="ea-card" aria-labelledby="ea-e"><h3 id="ea-e"><i>E</i>Condition at handover</h3>
        <p className="ea-help">How the asset looks today, so a scratch or crack at return can be told from one already there.</p>
        <div className="ea-grid two">
          <label className="ea-field"><span>Condition<b className="ea-req"> *</b></span><select value={condition} onChange={e=>setCondition(e.target.value)}>{(conditions.length?conditions:['New','Good','Fair','Poor','Damaged']).map(c=><option key={c}>{c}</option>)}</select></label>
          <label className="ea-field"><span>Marks already on it</span><input value={marks} maxLength={300} placeholder="e.g. small scratch on lid, top left" onChange={e=>setMarks(e.target.value)}/></label>
        </div>
        <p className="ea-sub">Photos {profile.photos?`(at least ${profile.photos}; up to ${MAX_PHOTOS}, JPEG or PNG)`:`(optional, up to ${MAX_PHOTOS})`}</p>
        <div className="ea-photos">{Array.from({length:MAX_PHOTOS},(_,i)=>{const p=photos[i],label=profile.photoLabels[i]||'Photo '+(i+1);
          return <div key={i} className={p?'ea-photo done':'ea-photo'}>{p?<><img src={p.preview} alt={label}/><span>{label}</span>
              <button type="button" className="ea-photo-x" aria-label={`Remove ${label}`} onClick={()=>setPhotos(list=>{const next=[...list];next[i]=undefined;return next;})}><X size={14}/></button></>
            :<label><Camera size={20} aria-hidden="true"/><b>{label}</b><small>{i<profile.photos?'Needed · ':''}Take or choose</small>
              <input type="file" accept="image/jpeg,image/png" capture="environment" aria-label={`Photo: ${label}`} onChange={e=>{void addPhoto(i,e.target.files?.[0]);e.target.value='';}}/></label>}</div>;})}</div>
        {photoError&&<p role="alert" className="ea-msg bad">{photoError}</p>}
      </section>

      <section className="ea-card" aria-labelledby="ea-f"><h3 id="ea-f"><i>F</i>Purchase and warranty</h3>
        {from==='stock'?picked?<><p className="ea-help">From the asset register, as entered when it was bought.</p><dl className="ea-dl">
            <dt>Bought on</dt><dd>{dmy(picked.purchase_date)||'—'}</dd><dt>Cost</dt><dd>{picked.purchase_cost?'₹'+Number(picked.purchase_cost).toLocaleString('en-IN'):'—'}</dd>
            <dt>Vendor</dt><dd>{picked.vendor||'—'}</dd><dt>Invoice</dt><dd>{picked.invoice||'—'}</dd><dt>Warranty ends</dt><dd>{dmy(picked.warranty)||'—'}</dd></dl></>
          :<p className="ea-help">Choose the asset in stock.</p>
        :<><p className="ea-help">The new asset is entered in the register with these, then given in the same save.</p><div className="ea-grid">
          <label className="ea-field"><span>Purchase date<b className="ea-req"> *</b></span><input type="date" value={draft.purchaseDate} max={indiaToday()} onChange={e=>setDraft({...draft,purchaseDate:e.target.value})}/></label>
          <label className="ea-field"><span>Cost (₹)<b className="ea-req"> *</b></span><input type="number" min={0} step="any" value={draft.purchaseCost} onChange={e=>setDraft({...draft,purchaseCost:e.target.value})}/></label>
          {vendors.length>0&&<label className="ea-field"><span>Vendor</span><select value={draft.vendor} onChange={e=>setDraft({...draft,vendor:e.target.value})}><option value="">—</option>{vendors.map(v=><option key={v}>{v}</option>)}</select></label>}
          <label className="ea-field"><span>Invoice no.</span><input value={draft.invoice} maxLength={300} onChange={e=>setDraft({...draft,invoice:e.target.value})}/></label>
          <label className="ea-field"><span>Warranty ends</span><input type="date" value={draft.warrantyExpiry} onChange={e=>setDraft({...draft,warrantyExpiry:e.target.value})}/></label>
          {(category?.data.fields??[]).map(f=><label key={f.key} className="ea-field"><span>{f.label}{f.required&&<b className="ea-req"> *</b>}</span>{f.type==='dropdown'
            ?<select value={custom[f.key]||''} onChange={e=>setCustom({...custom,[f.key]:e.target.value})}><option value="">—</option>{f.options?.map(o=><option key={o}>{o}</option>)}</select>
            :<input type={f.type==='number'?'number':f.type==='date'?'date':'text'} value={custom[f.key]||''} onChange={e=>setCustom({...custom,[f.key]:e.target.value})}/>}</label>)}
        </div></>}
      </section>

      <section className="ea-card" aria-labelledby="ea-g"><h3 id="ea-g"><i>G</i>Handover</h3>
        <div className="ea-grid">
          <label className="ea-field"><span>Given on</span><input value={dmy(indiaToday())} readOnly/></label>
          <label className="ea-field"><span>Return by</span><input type="date" value={expectedReturn} min={indiaToday()} onChange={e=>setExpectedReturn(e.target.value)}/><small className="ea-msg">Blank: kept while in service</small></label>
          <label className="ea-field"><span>Purpose</span><select value={purpose} onChange={e=>setPurpose(e.target.value)}>{PURPOSES.map(p=><option key={p}>{p}</option>)}</select></label>
        </div>
        <label className="ea-ack"><input type="checkbox" checked={checked} onChange={e=>setChecked(e.target.checked)}/><span><b>The employee checked the asset, its numbers and the accessories with me.</b> After saving, print the identity sheet for the employee to sign and upload the signed copy.</span></label>
      </section>
      </>}
    </div>

    <div className="ea-give-side"><div className="ea-card">
      <h3>Before saving</h3>
      <div className="ea-meter" aria-hidden="true"><div style={{width:Math.round(done/list.length*100)+'%'}}/></div>
      <ul className="ea-checks" aria-label="Before saving">{list.map(([ok,text,bad])=><li key={text} className={ok?'ok':bad?'bad':''}>{text}</li>)}</ul>
      {error&&<p role="alert" className="error">{error}</p>}
      <button type="submit" className="primary ea-save" disabled={!ready||busy}>{busy?'Saving…':'Save and give the asset'}</button>
      <p className="ea-msg">The asset goes on the person's line in Employee Master › Assets, and its identity sheet opens. Every change is in the Audit Trail.</p>
    </div></div>
  </form>;
}
