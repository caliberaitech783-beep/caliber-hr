import {useEffect,useMemo,useState} from 'react';
import {Camera,X} from 'lucide-react';
import {api} from './api';
import {profileOf,valueError,PURPOSES,MAX_PHOTOS,type IdentField} from '../server/asset-identity.mjs';
import {shrinkPhoto} from './assetForm';

/* The joining form's Assets step, the full asset form (owner, 17 Dec 2026, asked whether this step had the asset form
   of Employee Master › Assets: "Yes, build it"). For an asset in stock chosen for the new employee: C Identification,
   D Accessories, E Condition and photos, F Purchase and warranty (from the register), G Purpose. Saved on the asset
   (asset-management/joining-details), checked as Give an asset checks them; they become its handover when the
   Directors' approval makes the employee Active. The employee's own check and the signed sheet come after that, in
   Employee Master › Assets. No input here has a name: nothing of it is saved with the joining form. */
export type JoiningDetails={code:string;name:string;savedOn:string;savedBy:string;purpose:string;condition:string;marks:string;
  accessories:{name:string;serial:string}[];photos:{id:string;label:string;name:string;size:number}[]};
export type JoiningStock={id:string;version:number;tag:string;serial:string;category:string;name:string;makeModel:string;condition:string;site:string;
  ident?:Record<string,string>;purchase?:{date:string;cost:string|number|null;vendor:string;invoice:string;warranty:string};details?:JoiningDetails|null};
type Check={error?:string;on?:{tag:string;with:string}};
type Photo={label:string;name?:string;data?:string;preview:string;keep?:string};
const dmy=(v?:string|null)=>v&&/^\d{4}-\d{2}-\d{2}/.test(v)?`${v.slice(8,10)}-${v.slice(5,7)}-${v.slice(0,4)}`:'';

export default function JoiningAssetDetails({grant,asset,employee,conditions,serialRequired,onSaved,onClose}:{grant:string;asset:JoiningStock;employee:{code:string;name:string};
  conditions:string[];serialRequired:boolean;onSaved:(saved:{version:number;details:JoiningDetails;serial:string;ident:Record<string,string>})=>void;onClose:()=>void}){
  const profile=useMemo(()=>profileOf(asset.category),[asset.category]);
  const saved=asset.details;
  const [ident,setIdent]=useState<Record<string,string>>(()=>Object.fromEntries(Object.entries(asset.ident||{}).map(([k,v])=>[k,String(v)])));
  const [serial,setSerial]=useState(asset.serial||'');
  const [checks,setChecks]=useState<Record<string,Check>>({});
  const [accessories,setAccessories]=useState<Record<string,{on:boolean;serial:string}>>(()=>{
    const base=Object.fromEntries(profile.accessories.map(a=>[a.name,{on:saved?false:a.on,serial:''}]));
    for(const a of saved?.accessories??[])base[a.name]={on:true,serial:a.serial||''};
    return base;});
  const [extra,setExtra]=useState('');
  const [condition,setCondition]=useState(saved?.condition||asset.condition||'Good');
  const [marks,setMarks]=useState(saved?.marks||'');
  const [purpose,setPurpose]=useState(saved?.purpose||PURPOSES[0]);
  const [photos,setPhotos]=useState<(Photo|undefined)[]>(()=>(saved?.photos??[]).map(p=>({label:p.label||p.name,keep:p.id,preview:''})));
  const [photoError,setPhotoError]=useState('');
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  // The photos saved before are shown from the register.
  useEffect(()=>{let alive=true;
    for(const p of saved?.photos??[])api<{type:string;data:string}>(grant,'asset-management/file/'+p.id).then(f=>{if(alive)setPhotos(list=>list.map(x=>x?.keep===p.id?{...x,preview:`data:${f.type};base64,${f.data}`}:x));}).catch(()=>{});
    return ()=>{alive=false;};},[grant,saved]);

  async function checkOn(key:string,value:string){
    if(!value.trim()){setChecks(c=>({...c,[key]:{}}));return;}
    try{const r=await api<Check>(grant,'asset-management/ident-check?'+new URLSearchParams({category:asset.category,key,value,except:asset.id}));setChecks(c=>({...c,[key]:r}));}catch{/* the save checks again */}
  }
  const fieldError=(f:IdentField)=>valueError(f.kind,ident[f.key]||'')||checks[f.key]?.error||(checks[f.key]?.on?`Already on ${checks[f.key]!.on!.tag} (${checks[f.key]!.on!.with})`:'');
  const serialLocked=!!asset.serial;
  const serialError=checks.serial?.on?`Already on ${checks.serial.on.tag} (${checks.serial.on.with})`:'';
  async function addPhoto(index:number,file?:File){if(!file)return;setPhotoError('');
    try{const shrunk=await shrinkPhoto(file);setPhotos(list=>{const next=[...list];next[index]={label:profile.photoLabels[index]||'Photo '+(index+1),...shrunk};return next;});}
    catch(e){setPhotoError((e as Error).message);}}
  const photoCount=photos.filter(Boolean).length;
  const missing=[...(!serial.trim()&&serialRequired?['Serial number']:[]),...profile.fields.filter(f=>f.req&&!String(ident[f.key]||'').trim()).map(f=>f.label)];
  const wrong=[...profile.fields.filter(f=>fieldError(f)).map(f=>f.label),...(serialError?['Serial number']:[])];
  const list:[boolean,string,boolean?][]=[[!missing.length,missing.length?'Fill '+missing.join(', '):'Every required number filled'],
    [!wrong.length,wrong.length?'Fix '+wrong.join(', '):'No number is wrong or on another asset',!!wrong.length],
    [photoCount>=profile.photos,profile.photos?`Photos ${Math.min(photoCount,profile.photos)} of ${profile.photos} needed`:'Photos (optional)']];
  const ready=list.every(x=>x[0]);

  async function save(){if(!ready)return;setBusy(true);setError('');
    try{
      const accList=Object.entries(accessories).filter(([,a])=>a.on).map(([name,a])=>({name,serial:a.serial.trim()}));
      const r=await api<{version:number;details:JoiningDetails}>(grant,'asset-management/joining-details/'+asset.id,'POST',{version:asset.version,employee:employee.code,name:employee.name,
        ident,serial:serial.trim(),accessories:accList,condition,marks,purpose,
        photos:photos.filter((p):p is Photo=>!!p).map(p=>p.keep?{keep:p.keep}:{label:p.label,name:p.name,data:p.data})},60000);
      onSaved({version:r.version,details:r.details,serial:serial.trim(),ident});
    }catch(e){setError((e as Error).message);}finally{setBusy(false);}
  }

  const field=(f:IdentField)=>{const v=ident[f.key]||'',bad=fieldError(f),ok=!bad&&!!v.trim()&&(f.kind!=='text'||f.unique);
    return <label key={f.key} className="ea-field"><span>{f.label}{f.req&&<b className="ea-req"> *</b>}</span>
      {f.kind==='yesno'?<select value={v} onChange={e=>setIdent({...ident,[f.key]:e.target.value})}><option value="">—</option><option>Yes</option><option>No</option></select>
        :<input value={v} placeholder={f.ph} maxLength={200} autoComplete="off" className={bad?'ea-bad':ok?'ea-ok':''} aria-invalid={!!bad}
          onChange={e=>{setIdent({...ident,[f.key]:e.target.value});setChecks(c=>({...c,[f.key]:{}}));}} onBlur={e=>{if(f.unique&&!valueError(f.kind,e.target.value))void checkOn(f.key,e.target.value);}}/>}
      <small className={bad?'ea-msg bad':ok?'ea-msg ok':'ea-msg'}>{bad||(ok?(f.unique?'Not on any other asset':'Checks out'):f.where)}</small></label>;};

  // Enter in a box would send the joining form: it does nothing here.
  return <div className="ea-joining-details" role="group" aria-label={`Details of ${asset.tag}`} onKeyDown={e=>{if(e.key==='Enter'&&(e.target as HTMLElement).tagName==='INPUT')e.preventDefault();}}>
    <p className="ea-joining-new-head"><b>{asset.tag}</b> · {asset.category}{asset.makeModel?' · '+asset.makeModel:''}: its numbers, accessories, condition and photos. They are kept on the asset and become its handover when the Directors approve the joining; the employee's check and the signed sheet follow in Employee Master › Assets.</p>

    <section className="ea-card" aria-labelledby={`jd-c-${asset.id}`}><h3 id={`jd-c-${asset.id}`}><i>C</i>Identification</h3>
      <p className="ea-help">The numbers printed on the asset or shown by it, checked against every asset of the register.</p>
      <div className="ea-grid">
        <label className="ea-field"><span>Serial number{serialRequired&&<b className="ea-req"> *</b>}</span>
          <input value={serial} readOnly={serialLocked} maxLength={200} autoComplete="off" className={serialError?'ea-bad':''} aria-invalid={!!serialError}
            onChange={e=>{setSerial(e.target.value);setChecks(c=>({...c,serial:{}}));}} onBlur={e=>{if(!serialLocked)void checkOn('serial',e.target.value);}}/>
          <small className={serialError?'ea-msg bad':'ea-msg'}>{serialError||(serialLocked?'As in the register':'Sticker on the asset, or its box')}</small></label>
        {profile.fields.map(field)}
      </div>
    </section>

    <section className="ea-card" aria-labelledby={`jd-d-${asset.id}`}><h3 id={`jd-d-${asset.id}`}><i>D</i>Accessories given</h3>
      <div className="ea-acc">{Object.entries(accessories).map(([name,a])=>{const hasSerial=profile.accessories.find(x=>x.name===name)?.serial;
        return <div key={name} className={a.on?'ea-acc-item on':'ea-acc-item'}><label><input type="checkbox" checked={a.on} onChange={e=>setAccessories({...accessories,[name]:{...a,on:e.target.checked}})}/> {name}</label>
          {hasSerial&&<input aria-label={`${name} serial`} placeholder="Serial" value={a.serial} disabled={!a.on} maxLength={120} onChange={e=>setAccessories({...accessories,[name]:{...a,serial:e.target.value}})}/>}</div>;})}
        <div className="ea-acc-item"><input aria-label="Another accessory" placeholder="Another accessory" value={extra} maxLength={80} onChange={e=>setExtra(e.target.value)}/>
          <button type="button" className="mp-ghost mp-small" disabled={!extra.trim()||Object.keys(accessories).length>=15} onClick={()=>{setAccessories({...accessories,[extra.trim()]:{on:true,serial:''}});setExtra('');}}>Add</button></div>
      </div>
    </section>

    <section className="ea-card" aria-labelledby={`jd-e-${asset.id}`}><h3 id={`jd-e-${asset.id}`}><i>E</i>Condition and photos</h3>
      <div className="ea-grid two">
        <label className="ea-field"><span>Condition<b className="ea-req"> *</b></span><select value={condition} onChange={e=>setCondition(e.target.value)}>{(conditions.length?conditions:['New','Good','Fair','Poor','Damaged']).map(c=><option key={c}>{c}</option>)}</select></label>
        <label className="ea-field"><span>Marks already on it</span><input value={marks} maxLength={300} placeholder="e.g. small scratch on lid, top left" onChange={e=>setMarks(e.target.value)}/></label>
      </div>
      <p className="ea-sub">Photos {profile.photos?`(at least ${profile.photos}; up to ${MAX_PHOTOS}, JPEG or PNG)`:`(optional, up to ${MAX_PHOTOS})`}</p>
      <div className="ea-photos">{Array.from({length:MAX_PHOTOS},(_,i)=>{const p=photos[i],label=profile.photoLabels[i]||'Photo '+(i+1);
        return <div key={i} className={p?'ea-photo done':'ea-photo'}>{p?<>{p.preview?<img src={p.preview} alt={p.label}/>:<span className="ea-msg">Saved photo</span>}<span>{p.label}</span>
            <button type="button" className="ea-photo-x" aria-label={`Remove ${p.label}`} onClick={()=>setPhotos(list=>{const next=[...list];next[i]=undefined;return next;})}><X size={14}/></button></>
          :<label><Camera size={20} aria-hidden="true"/><b>{label}</b><small>{i<profile.photos?'Needed · ':''}Take or choose</small>
            <input type="file" accept="image/jpeg,image/png" capture="environment" aria-label={`Photo: ${label}`} onChange={e=>{void addPhoto(i,e.target.files?.[0]);e.target.value='';}}/></label>}</div>;})}</div>
      {photoError&&<p role="alert" className="ea-msg bad">{photoError}</p>}
    </section>

    <section className="ea-card" aria-labelledby={`jd-f-${asset.id}`}><h3 id={`jd-f-${asset.id}`}><i>F</i>Purchase and warranty</h3>
      <p className="ea-help">From the asset register, as entered when it was bought.</p>
      <dl className="ea-dl"><dt>Bought on</dt><dd>{dmy(asset.purchase?.date)||'—'}</dd><dt>Cost</dt><dd>{asset.purchase?.cost!=null&&asset.purchase.cost!==''?'₹'+Number(asset.purchase.cost).toLocaleString('en-IN'):'—'}</dd>
        <dt>Vendor</dt><dd>{asset.purchase?.vendor||'—'}</dd><dt>Invoice</dt><dd>{asset.purchase?.invoice||'—'}</dd><dt>Warranty ends</dt><dd>{dmy(asset.purchase?.warranty)||'—'}</dd></dl>
    </section>

    <section className="ea-card" aria-labelledby={`jd-g-${asset.id}`}><h3 id={`jd-g-${asset.id}`}><i>G</i>Handover</h3>
      <div className="ea-grid two">
        <label className="ea-field"><span>Purpose</span><select value={purpose} onChange={e=>setPurpose(e.target.value)}>{PURPOSES.map(p=><option key={p}>{p}</option>)}</select></label>
        <p className="ea-msg">Given on the day the Directors approve the joining. Then, in Employee Master › Assets, tick that the employee checked it with you and print the identity sheet for them to sign.</p>
      </div>
    </section>

    <ul className="ea-checks" aria-label={`Before saving the details of ${asset.tag}`}>{list.map(([ok,text,bad])=><li key={text} className={ok?'ok':bad?'bad':''}>{text}</li>)}</ul>
    {error&&<p role="alert" className="error">{error}</p>}
    <div className="ea-joining-new-actions">
      <button type="button" className="ea-joining-save" disabled={!ready||busy} onClick={()=>void save()}>{busy?'Saving…':'Save the asset’s details'}</button>
      <button type="button" className="ea-joining-cancel" disabled={busy} onClick={onClose}>Close</button>
    </div>
  </div>;
}
