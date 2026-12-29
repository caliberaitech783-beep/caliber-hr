import {useEffect,useState} from 'react';
import {matchesSmartSearch} from '../server/smart-search.mjs';
import {TRANSFER_STEPS,transferUsers,transferSteps,requesterTransferSteps,type TransferKey,type TransferRoute} from '../server/employee-transfer-rules.mjs';
import {api} from './api';
import {siteChoices} from './offeredSites';
import './approvalMaster.css';
/* Approval Master › Employee Transfer, site wise (owner, 28 Dec 2026: "there is no site wise allocation make this in a
   proper way with sitewise"; shown docs/Employee-Transfer-Sitewise-Preview.html, "Yes, build it"). Every location has its
   own five steps: Site HR → PM → Office HR → Regional HR → Director. A site nobody saved uses the suggested line as
   shown. Server: server/employee-transfer-flow.mjs; the rules both share: server/employee-transfer-rules.mjs. */
type SiteRow={id:string;code:string;name:string;region:string;offered:boolean;people:number;route:TransferRoute;from:Record<TransferKey,string>;source:'saved'|'suggested';ready:boolean;updatedBy:string;updatedAt:string|null};
type Data={canWrite:boolean;enabled:boolean;sites:SiteRow[]};
type Draft=Record<TransferKey,string>;
type Shown=SiteRow&{label:string;group:string};
const SUB:Record<TransferKey,string>={siteHr:'from location',pm:'from location',officeHr:'of this site',rhr:"of this site's region",directors:'final, any one'};
const joined=(list:string[])=>list.join(', ');
const lineOf=(s:SiteRow):Draft=>({siteHr:joined(s.route.siteHr),pm:joined(s.route.pm),officeHr:joined(s.route.officeHr),rhr:joined(s.route.rhr),directors:joined(s.route.directors)});
const filled=(d:Draft)=>TRANSFER_STEPS.every(step=>transferUsers(d[step.key]).length);
const stateOf=(s:SiteRow)=>!s.ready?'notset':s.source==='saved'?'ready':'suggested';
const PILL:Record<string,{label:string;tone:string}>={ready:{label:'Ready',tone:'ok'},suggested:{label:'Suggested',tone:'off'},notset:{label:'Not set',tone:'warn'}};
const FILTERS=[{key:'all',label:'All locations'},{key:'ready',label:'Ready'},{key:'suggested',label:'Suggested, not saved'},{key:'notset',label:'Not set'}];
export default function TransferFlowMaster({grant}:{grant:string}){
 const[data,setData]=useState<Data|null>(null),[drafts,setDrafts]=useState<Record<string,Draft>>({}),[picked,setPicked]=useState(''),[filter,setFilter]=useState('all'),[find,setFind]=useState(''),[view,setView]=useState<'site'|'all'>('site');
 const[who,setWho]=useState(''),[to,setTo]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState('');
 async function load(){try{setData(await api<Data>(grant,'transfer-flows'));setError('');}catch(e){setError((e as Error).message);}}
 useEffect(()=>{void load();},[grant]);
 /* Owner, 29 Dec 2026: transfers already waiting follow the line as saved now; the save says how many moved. */
 const movedNote=(n?:number)=>n?` ${n} waiting ${n===1?'transfer now follows':'transfers now follow'} the saved lines.`:'';
 async function action(fn:()=>Promise<string|void>,done:string){setBusy(true);setError('');setMessage('');try{const more=await fn();await load();setMessage(done+(more||''));}catch(e){setError((e as Error).message);}finally{setBusy(false);}}
 /* The ten locations of every dropdown, one line each; a Site Master line outside them only when it holds employees. */
 const all=data?.sites||[],byCode=new Map(all.map(s=>[s.code,s]));
 const main:Shown[]=siteChoices(all,s=>({value:s.code,name:s.name,code:s.code})).map(c=>{const s=byCode.get(c.value) as SiteRow;return {...s,label:c.label,group:s.offered?s.region||'Offices':'Other'};});
 const sites:Shown[]=[...main,...all.filter(s=>!s.offered&&s.people>0&&!main.some(m=>m.code===s.code)).map(s=>({...s,label:s.name,group:'Other'}))];
 const site=sites.find(s=>s.code===picked)||sites[0];
 /* A line keeps what was typed until that line is saved, so saving one site does not lose another. */
 const draftOf=(s:SiteRow):Draft=>drafts[s.code]||lineOf(s);
 const edit=(s:SiteRow,change:Partial<Draft>)=>setDrafts(old=>({...old,[s.code]:{...(old[s.code]||lineOf(s)),...change}}));
 const undo=(code:string)=>setDrafts(old=>{const next={...old};delete next[code];return next;});
 const save=(s:Shown)=>action(async()=>{const r=await api<{moved?:number}>(grant,'transfer-flows','POST',{scope:'site',code:s.code,...draftOf(s)});undo(s.code);return movedNote(r?.moved);},`${s.label}: approvers saved.`);
 const shown=sites.filter(s=>(filter==='all'||stateOf(s)===filter)&&matchesSmartSearch(find,s.label));
 const groups=[...new Set(shown.map(s=>s.group))];
 const pill=(s:SiteRow)=>{const p=PILL[stateOf(s)];return <span className={`am-pill ${p.tone}`}>{p.label}</span>;};
 function copyFrom(code:string){const other=sites.find(s=>s.code===code);if(!other||!site)return;setDrafts(old=>({...old,[site.code]:draftOf(other)}));setMessage(`Line of ${other.label} copied to ${site.label}. Check it and press Save this site.`);}
 function useForRegion(){
  if(!site)return;const mine=draftOf(site),others=sites.filter(s=>s.code!==site.code&&s.offered&&s.region===site.region);
  setDrafts(old=>({...old,...Object.fromEntries(others.map(s=>[s.code,{...(old[s.code]||lineOf(s)),officeHr:mine.officeHr,rhr:mine.rhr,directors:mine.directors}]))}));
  setMessage(`Office HR, Regional HR and Director put on ${others.length} other ${site.region} ${others.length===1?'site':'sites'}. Each still needs its Save.`);
 }
 /* "Try it": the route a transfer from this site takes for the login that raises it, by the server's own rules. */
 function tryRoute(s:Shown,d:Draft){
  if(!data?.enabled)return {refused:'Transfer routing is off: the transfer stays a draft.'};
  try{
   const steps=transferSteps(d,s.label),actor=transferUsers(who)[0]||'',own=!!actor&&steps[0].approvers.includes(actor);
   return {own:own?actor:'',steps:requesterTransferSteps(steps,actor)};
  }catch(e){return {refused:(e as Error).message};}
 }
 const d=site?draftOf(site):null,changed=Boolean(site&&drafts[site.code]),names=d?[...new Set(TRANSFER_STEPS.flatMap(step=>transferUsers(d[step.key])))]:[];
 const route=site&&d?tryRoute(site,d):null,others=sites.filter(s=>s.code!==site?.code),toName=others.find(s=>s.code===to)?.label||others[0]?.label||'';
 return <>
  <section className="data-card" aria-label="Employee transfer approval">
   <div className="am-bar"><h2>Employee Transfer – Approval flow, site wise</h2>
    {data&&<label className="am-switch"><input type="checkbox" checked={data.enabled} disabled={busy||!data.canWrite} onChange={e=>{const on=e.target.checked;void action(async()=>{const r=await api<{moved?:number}>(grant,'transfer-flows','POST',{scope:'switch',enabled:on});return movedNote(r?.moved);},on?'Transfer routing is on.':'Transfer routing is off: transfers stay as drafts.');}}/> Transfer routing is {data.enabled?'on':'off'}</label>}</div>
   <ol className="am-route" aria-label="Transfer approval route"><li>Site HR</li><li>PM</li><li>Office HR</li><li>Regional HR</li><li>Director – final, any one</li></ol>
   <p className="help-text">Each location has its own five steps. A transfer follows the line of the employee's <b>current (from)</b> location; the receiving location does not approve. Any one listed approver completes a step, and nobody approves a transfer they raised. A transfer already waiting follows the line as it is saved now, for the step it waits at and the steps after it; steps already approved stay as recorded.{data&&!data.canWrite&&' Editing needs a head office login (every site).'}</p>
   {error&&<p className="error" role="alert">{error}</p>}{message&&<p role="status">{message}</p>}
  </section>
  {data&&<>
   <div className="am-bar">
    <div className="am-counts am-counts-row" role="group" aria-label="Locations by status">{FILTERS.map(f=><button key={f.key} type="button" aria-pressed={filter===f.key} onClick={()=>setFilter(f.key)}><span>{f.label}</span><b>{f.key==='all'?sites.length:sites.filter(s=>stateOf(s)===f.key).length}</b></button>)}</div>
    <div className="data-card am-seg-card"><span className="am-seg" role="group" aria-label="View"><button type="button" aria-pressed={view==='site'} onClick={()=>setView('site')}>Site by site</button><button type="button" aria-pressed={view==='all'} onClick={()=>setView('all')}>All sites (table)</button></span></div>
   </div>
   {view==='site'&&<div className="am-split">
    {/* A plain div: the theme paints every aside of the app purple and every nav button as the side menu. */}
    <div className="data-card am-side">
     <input type="search" data-smart-search aria-label="Find a site" placeholder="Find a site…" value={find} onChange={e=>setFind(e.target.value)}/>
     <div className="am-list" role="navigation" aria-label="Locations">
      {groups.map(group=><div key={group}><p className="am-group">{group}</p>{shown.filter(s=>s.group===group).map(s=><button key={s.code} type="button" aria-current={s.code===site?.code?'true':undefined} onClick={()=>setPicked(s.code)}><span>{s.label}</span>{pill(s)}</button>)}</div>)}
      {!shown.length&&<p className="help-text">No site matches.</p>}
     </div>
    </div>
    {site&&d&&<div className="am-main">
     <section className="data-card" aria-label={`Transfer approvers of ${site.label}`}>
      <div className="am-bar"><h3>{site.label}</h3><div>{pill(site)}{changed&&<span className="am-pill warn">Changed, not saved</span>}</div></div>
      <p className="help-text">{changed?'Changed here, not saved yet. Press Save this site.':!site.ready?'A step has nobody. A transfer from this site cannot be submitted until every step has a username.':site.source==='saved'?`Saved line${site.updatedBy?`, by ${site.updatedBy}`:''}.`:'Nobody has saved all five steps of this site. The line below is what HR Pulse suggests; it is used as shown until you save.'}{site.group==='Other'&&` Not one of the ten locations; listed because ${site.people} ${site.people===1?'employee is':'employees are'} on it.`}</p>
      <div className="am-steps">{TRANSFER_STEPS.map((step,i)=>{const empty=!transferUsers(d[step.key]).length;return <div className="am-step" key={step.key}>
       <span className="am-num">{i+1}</span><div><b>{step.name}</b><small>{SUB[step.key]}</small></div>
       <div><input aria-label={`${step.name} of ${site.label}`} className={empty?'miss':''} placeholder="Pulse usernames, comma separated" disabled={!data.canWrite} value={d[step.key]} onChange={e=>edit(site,{[step.key]:e.target.value})}/>
        {empty?<small className="am-hint miss">Nobody set</small>:!changed&&site.source==='suggested'&&site.from[step.key]?<small className="am-hint">Suggested: {site.from[step.key]}</small>:null}</div>
      </div>;})}</div>
      <div className="am-foot am-foot-start">
       <button type="button" className="primary" disabled={busy||!data.canWrite||!filled(d)||(site.source==='saved'&&!changed)} onClick={()=>void save(site)}>Save this site</button>
       <button type="button" disabled={busy||!changed} onClick={()=>undo(site.code)}>Undo changes</button>
       <label>Copy the line from <select aria-label="Copy the line from another site" disabled={!data.canWrite} value="" onChange={e=>copyFrom(e.target.value)}><option value="">another site…</option>{others.map(s=><option key={s.code} value={s.code}>{s.label}</option>)}</select></label>
       {site.offered&&site.region&&<button type="button" disabled={!data.canWrite} onClick={useForRegion}>Use Office HR, Regional HR, Director for every {site.region} site</button>}
      </div>
     </section>
     <section className="data-card am-try" aria-label="Try a transfer from this site">
      <h3>Try it: who raises a transfer from {site.label}?</h3>
      <div className="am-grid">
       <label>Raised by<select value={names.includes(who)?who:''} onChange={e=>setWho(e.target.value)}><option value="">another HR login of the site</option>{names.map(n=><option key={n}>{n}</option>)}</select></label>
       <label>To location<select value={others.some(s=>s.code===to)?to:others[0]?.code||''} onChange={e=>setTo(e.target.value)}>{others.map(s=><option key={s.code} value={s.code}>{s.label}</option>)}</select></label>
      </div>
      <p className="help-text">This transfer will go to</p>
      {route?.refused?<p className="error" role="alert">{route.refused}</p>:<><ol className="am-route" aria-label="Route of this transfer">{route?.own&&<li className="done">Site HR ✓ {route.own} raised it</li>}{route?.steps?.map(s=><li key={s.label}><b>{s.label.split(' — ')[0].replace(' (from location)','').replace('Regional HR Head','Regional HR')}</b>: {s.approvers.join(', ')}</li>)}</ol>
       <p className="help-text">On the Director's approval the posting moves to {toName}.</p></>}
     </section>
    </div>}
   </div>}
   {view==='all'&&<section className="data-card" aria-label="Transfer approvers of every location">
    <div className="am-bar"><h3>Transfer approvers of every location</h3></div>
    <div className="am-table-wrap"><table className="am-table tf-all" aria-label="Transfer approvers by site">
     <thead><tr><th>Site</th><th>Region</th><th>Site HR</th><th>PM</th><th>Office HR</th><th>Regional HR</th><th>Director</th><th>Status</th><th>Saved by</th></tr></thead>
     <tbody>{shown.map(s=><tr key={s.code}>
      <td><button type="button" className="link-button" aria-label={`Open ${s.label}`} onClick={()=>{setPicked(s.code);setView('site');}}>{s.label}</button></td><td>{s.group}</td>
      {TRANSFER_STEPS.map(step=><td key={step.key}>{joined(s.route[step.key])||'—'}</td>)}
      <td>{PILL[stateOf(s)].label}</td><td>{s.updatedBy||'—'}</td>
     </tr>)}</tbody>
    </table>{!shown.length&&<p className="help-text">No site matches.</p>}</div>
    <p className="help-text">The lines as saved (a change typed and not saved is not in this table). <b>Suggested</b> lines are used as shown until saved: Site HR and PM from Approval Master › Trial Hierarchy, Office HR from Rectification OTP, Regional HR of the site's region, and the Directors.</p>
   </section>}
  </>}
 </>;
}
