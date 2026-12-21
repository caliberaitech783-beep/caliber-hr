import {useState,type ReactNode} from 'react';
import {matchesSmartSearch} from '../server/smart-search.mjs';
import './approvalMaster.css';
import {siteChoices} from './offeredSites';

/* Approval Master (owner, 12 December 2026, after a preview): counts on top, every site with its status on the left,
   the chosen site's approvers on the right. */
export type SiteItem={key:string;name:string;group:string;state:string;label:string;tone:'ok'|'warn'|'off'};

export default function SitePicker({label,items:allItems,filters,selected,onPick,disabled=false,children}:{label:string;items:SiteItem[];filters:{key:string;label:string}[];selected:string;onPick:(key:string)=>void;disabled?:boolean;children:ReactNode}){
 const[filter,setFilter]=useState('all'),[query,setQuery]=useState('');
 /* Owner, 15 Dec 2026: the offered sites only, by their names (src/offeredSites.ts); the site chosen stays listed. */
 const byKey=new Map(allItems.map(i=>[i.key,i]));
 const items=siteChoices(allItems,i=>({value:i.key,name:i.name,code:i.key}),byKey.has(selected)?selected:'').map(c=>({...byKey.get(c.value) as SiteItem,name:c.label}));
 const active=filters.some(f=>f.key===filter)?filter:'all';
 const shown=items.filter(i=>(active==='all'||i.state===active)&&matchesSmartSearch(query,i.name));
 const groups=[...new Set(shown.map(i=>i.group))];
 return <>
  <div className="am-counts" role="group" aria-label={`${label} by status`}>
   {[{key:'all',label:'All sites'},...filters].map(f=><button key={f.key} type="button" aria-pressed={active===f.key} onClick={()=>setFilter(f.key)}><span>{f.label}</span><b>{f.key==='all'?items.length:items.filter(i=>i.state===f.key).length}</b></button>)}
  </div>
  <div className="am-split">
   <aside className="data-card am-side">
    <input type="search" aria-label="Find a site" placeholder="Find a site…" value={query} onChange={e=>setQuery(e.target.value)}/>
    <nav className="am-list" aria-label={label}>
     {groups.map(group=><div key={group}><p className="am-group">{group}</p>{shown.filter(i=>i.group===group).map(i=><button key={i.key} type="button" disabled={disabled} aria-current={i.key===selected?'true':undefined} onClick={()=>onPick(i.key)}><span>{i.name}</span><span className={`am-pill ${i.tone}`}>{i.label}</span></button>)}</div>)}
     {!shown.length&&<p className="help-text">No site matches.</p>}
    </nav>
   </aside>
   <div className="am-main">{children}</div>
  </div>
 </>;
}
