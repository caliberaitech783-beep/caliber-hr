import {useEffect,type ReactNode} from 'react';
import {X} from 'lucide-react';
import './master-page.css';
import './side-panels.css';

/* Shared pieces of the Master Configuration pages rebuilt on 12 Dec 2026 (owner: "rebuild all this 4 tabs", built as in
   docs/Master-Configuration-Tabs-Preview.html): a side panel that opens only when needed, and a row of filter pills. */
export function SidePanel({title,sub,busy=false,onClose,children}:{title:string;sub?:ReactNode;busy?:boolean;onClose:()=>void;children:ReactNode}){
 useEffect(()=>{const close=(e:KeyboardEvent)=>{if(e.key==='Escape'&&!busy)onClose();};window.addEventListener('keydown',close);return()=>window.removeEventListener('keydown',close);},[busy,onClose]);
 return <div className="mp-shade" onMouseDown={e=>{if(e.target===e.currentTarget&&!busy)onClose();}}><aside className="mp-drawer" role="dialog" aria-modal="true" aria-label={title}>
  <div className="mp-drawer-head"><div><h2>{title}</h2>{sub&&<p className="mp-sub">{sub}</p>}</div><button type="button" className="mp-close" aria-label="Close" disabled={busy} onClick={onClose}><X size={18}/></button></div>
  {children}</aside></div>;
}
export function Pills<T extends string>({label,options,value,onChange}:{label:string;options:readonly {value:T;label:ReactNode}[];value:T;onChange:(value:T)=>void}){
 return <div className="mp-pills" role="group" aria-label={label}>{options.map(o=><button type="button" key={o.value} className={o.value===value?'on':''} aria-pressed={o.value===value} onClick={()=>onChange(o.value)}>{o.label}</button>)}</div>;
}
export const dmy=(value:unknown)=>/^\d{4}-\d{2}-\d{2}/.test(String(value||''))?`${String(value).slice(8,10)}-${String(value).slice(5,7)}-${String(value).slice(0,4)}`:'';
export const dayGap=(from:string,to:string)=>Math.round((Date.parse(to)-Date.parse(from))/86_400_000);
