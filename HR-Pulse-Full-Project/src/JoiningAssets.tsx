import {useEffect,useRef,useState,type RefObject} from 'react';
import {api,savedSession} from './api';
import {MAIN_TYPES} from './EmployeeMasterAssets';
import './employee-assets.css';

/* The joining form's Assets step (owner, 15 Dec 2026: "joining form me bhi asset dene ka step add karo"). HR chooses
   from the asset register's stock the laptop, desktop, mobile or other asset the new employee gets. The tags are saved
   with the form as "Asset 1" … "Asset 5" (with "Asset N Remarks"); they are kept for this form, and given to the
   employee when the Directors' approval makes them Active (server/assets.mjs, issueJoiningAssets). */
export const JOINING_ASSET_ROWS=5;
type Stock={tag:string;serial:string;category:string;name:string;makeModel:string;condition:string;site:string};
const describe=(a:Stock)=>[a.tag,a.category,a.makeModel||a.name,a.serial&&(a.category==='Mobile'?'IMEI / SN ':'SN ')+a.serial,a.condition,a.site].filter(Boolean).join(' · ');

export default function JoiningAssets({form,active}:{form:RefObject<HTMLFormElement|null>;active:boolean}){
  const [stock,setStock]=useState<Stock[]>();
  const [error,setError]=useState('');
  const [types,setTypes]=useState<string[]>(()=>Array(JOINING_ASSET_ROWS).fill(''));
  const [values,setValues]=useState<string[]>(()=>Array(JOINING_ASSET_ROWS).fill(''));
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
  // A tag not in stock (or chosen twice) stops Save & Continue with the reason, through the form's own validity check.
  useEffect(()=>{inputs.current.forEach((input,index)=>{if(!input)return;const tag=input.value.trim().toUpperCase();
    const twice=tag&&values.some((other,i)=>i<index&&other.trim().toUpperCase()===tag);
    input.setCustomValidity(!tag||!stock?'':twice?'This asset is already on another line.':known.has(tag)?'':'This asset is not in stock: choose one from the list.');});});
  const change=(index:number,value:string)=>setValues(list=>list.map((v,i)=>i===index?value:v));
  return <div className="ea-joining">
    <p className="help-text">Choose from stock the laptop, desktop, mobile or other asset this employee gets. They are kept for this form and given to the employee when the Directors approve the joining. This step is optional; an asset can also be given later from Employee Master › Assets.</p>
    {error&&<p className="error" role="alert">{error}</p>}
    {stock&&!stock.length&&!error&&<p className="help-text">No asset is in stock at your sites. Add assets in Asset Management › Asset Register first.</p>}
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
      </div>;})}</div>
  </div>;
}
