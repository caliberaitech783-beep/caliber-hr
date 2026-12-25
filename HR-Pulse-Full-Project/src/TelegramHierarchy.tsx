import {usesProjectManagerRoute} from '../server/out-duty.mjs';
import {useEffect,useState,type ReactNode} from 'react';
import {api} from './api';
import {departmentStructure} from './joiningDepartments';
import {SortableHeader,useTableSort} from './sorting/SortableHeader';
import SitePicker,{type SiteItem} from './SitePicker';
import CmllBotConnections from './CmllBotConnections';
import RectificationOtpMaster from './RectificationOtpMaster';
import {TrialRecipients} from './TrialForm';
import {siteIdChoices} from './offeredSites';
type Flow={nclRoute?:boolean;officeHr?:string;type?:'office'|'site';hods?:Record<string,string>;hrManager?:string;pm?:string;gateSecurity?:string;siteHr:string;regionalHr:string;directors:string[];enabled:boolean;od?:OdFlow};
type OdFlow={pm?:string;officeHr?:string;nclRoute?:boolean;gateRoute?:OdFlow;type?:'office'|'site';hods?:Record<string,string>;hrManager?:string;regionalHr:string;gateSecurity?:string;enabled:boolean};
const OFFICE_CODES=['CMLL-CO','CMLL-HO','KSR'];
type Site={id:string;name:string;code:string;data?:Flow;version?:number};
const GROUPS=['NCL','WCL','Offices','Other sites'];
const groupOf=(code='')=>OFFICE_CODES.includes(code)?'Offices':code.startsWith('NCL')?'NCL':code.startsWith('WCL')?'WCL':'Other sites';
const statusOf=(missing:number,enabled:boolean):Pick<SiteItem,'state'|'label'|'tone'>=>missing?{state:'miss',label:`${missing} missing`,tone:'warn'}:enabled?{state:'on',label:'Enabled',tone:'ok'}:{state:'off',label:'Not enabled',tone:'off'};
const notSet={state:'miss',label:'Not set up',tone:'warn'} as const;
/** The saved status of one site's route, for the site list. */
function siteStatus(site:Site,kind:'leave'|'od'|'gate'):Pick<SiteItem,'state'|'label'|'tone'>{
 const d=site.data,o=kind==='gate'?d?.od?.gateRoute??d?.od:d?.od;
 if(kind==='gate')return !o?.enabled?{state:'odoff',label:'OD off',tone:'warn'}:o.gateSecurity?{state:'on',label:'Assigned',tone:'ok'}:{state:'regional',label:'Regional HR',tone:'off'};
 if(!d)return notSet;
 if(kind==='od'){if(!o)return notSet;const type=o.type||(OFFICE_CODES.includes(site.code)?'office':'site');const pmRoute=usesProjectManagerRoute(site.code,type);return statusOf([!o.regionalHr,type==='site'&&!o.hrManager,pmRoute&&!o.pm,pmRoute&&!o.officeHr].filter(Boolean).length,o.enabled);}
 if(usesProjectManagerRoute(site.code,'site'))return statusOf([d.hrManager,d.pm,d.officeHr,d.regionalHr].filter(x=>!x).length,d.enabled);
 const directors=(d?.directors||[]).filter(Boolean);
 if(!d?.regionalHr&&!directors.length)return notSet;
 return statusOf([!d.regionalHr,!directors.length].filter(Boolean).length,d.enabled);
}
type Data={sites:Site[];departments?:string[];accounts:{actor:string}[];employees:{id:string;code:string;name:string;actor?:string}[];deliveries:{id:number;actor:string;state:string;last_error?:string}[]};
/** Recent notification deliveries, sorted on one click of a heading (owner, 30 Nov 2026, sorting audit). */
function Deliveries({deliveries}:{deliveries:Data['deliveries']}){
 const{sorted,sort,onSort}=useTableSort(deliveries,(d,key)=>key==='actor'?d.actor:key==='state'?d.state:d.last_error||'');
 return <div className="table-scroll"><table><thead><tr><SortableHeader label="Recipient" sortKey="actor" sort={sort} onSort={onSort}/><SortableHeader label="Status" sortKey="state" sort={sort} onSort={onSort}/><SortableHeader label="Details" sortKey="details" sort={sort} onSort={onSort}/></tr></thead><tbody>{sorted.map(d=><tr key={d.id}><td>{d.actor}</td><td>{d.state}</td><td>{d.last_error||'—'}</td></tr>)}</tbody></table></div>;
}
function Fold({closed,children}:{closed:boolean;children:ReactNode}){
 return closed?<details className="data-card am-tools"><summary>Telegram accounts and recent deliveries</summary>{children}</details>:<>{children}</>;
}
type TelegramHierarchyProps={grant:string;leaveOnly?:boolean;accountOnly?:boolean;kind?:'leave'|'od'|'gate'};
function TelegramHierarchyContent({grant,leaveOnly=false,accountOnly=false,kind='leave'}:TelegramHierarchyProps){
 const gate=kind==='gate',od=kind==='od'||gate;
 const[data,setData]=useState<Data|null>(null),[account,setAccount]=useState<{connected:boolean;configured:boolean;botUsername:string;mtConfigured?:boolean;mtConnected?:boolean;mtName?:string}|null>(null),[site,setSite]=useState(''),[flow,setFlow]=useState<Flow>({siteHr:'',regionalHr:'',directors:[],enabled:false}),[newDept,setNewDept]=useState(''),[error,setError]=useState(''),[message,setMessage]=useState(''),[busy,setBusy]=useState(false),[url,setUrl]=useState(''),[employee,setEmployee]=useState(''),[unlink,setUnlink]=useState(''),[employeeActor,setEmployeeActor]=useState(''),[adminMessage,setAdminMessage]=useState('');
 async function load(){setAccount(await api(grant,'telegram/account'));if(accountOnly)return;try{const result=await api<Data>(grant,'telegram/hierarchies');setData(result);setAdminMessage('');}catch(e){setAdminMessage((e as Error).message);}}
 useEffect(()=>{void load().catch(e=>setError(e.message));},[grant,accountOnly]);
 function select(id:string){setSite(id);const found=data?.sites.find(s=>s.id===id);const code=found?.code||'',defaultType=OFFICE_CODES.includes(code)?'office':'site';if(od){const saved=found?.data?.od,o=gate?saved?.gateRoute??saved:saved;setFlow({pm:o?.pm||'',officeHr:o?.officeHr||'',siteHr:'',directors:[],regionalHr:o?.regionalHr||'',hrManager:o?.hrManager||'',gateSecurity:o?.gateSecurity||'',enabled:o?.enabled||false,type:o?.type||defaultType,hods:o?.hods||{}});}else setFlow({...(found?.data||{siteHr:'',regionalHr:'',directors:[],enabled:false}),type:found?.data?.type||defaultType,hods:found?.data?.hods||{}});setMessage('');}
 async function action(fn:()=>Promise<void>){setBusy(true);setError('');setMessage('');try{await fn();}catch(e){setError((e as Error).message);}finally{setBusy(false);}}
 const office=flow.type==='office',legacyRole=['CMLL-CO','CMLL-HO'].includes(data?.sites.find(x=>x.id===site)?.code||'')?'HOD':'Site HR';
 const selected=data?.sites.find(s=>s.id===site),pmRoute=leaveOnly&&!gate&&usesProjectManagerRoute(selected?.code,od&&office?'office':'site');
 const savedRoute=od?selected?.data?.od:selected?.data;
 const hods=flow.hods||{},setHod=(dept:string,user:string)=>setFlow({...flow,hods:{...hods,[dept]:user}}),departments=[...new Set([...(data?.departments||[]),...Object.keys(departmentStructure),...Object.keys(hods)])].sort((a,b)=>a.localeCompare(b));
 const connected=(actor:string)=>data?.accounts.some(a=>a.actor===actor.trim().toLowerCase());
 const items:SiteItem[]=(data?.sites||[]).map(x=>({key:x.id,name:x.name,group:groupOf(x.code),...siteStatus(x,kind)})).sort((a,b)=>GROUPS.indexOf(a.group)-GROUPS.indexOf(b.group));
 const current=items.find(x=>x.key===site);
 /* The Approval Master tabs open on the first site of the list. */
 useEffect(()=>{if(leaveOnly&&!site&&items.length)select(items[0].key);},[data]); // eslint-disable-line react-hooks/exhaustive-deps
 const heading=<div>{current?<><h3>{current.name}</h3><span className={`am-pill ${current.tone}`}>{current.label}</span></>:<h3>Choose a site</h3>}</div>;
 if(gate)return <SitePicker label="Gate Pass sites" items={items} selected={site} onPick={select} filters={[{key:'on',label:'Security assigned'},{key:'regional',label:'Regional HR handles it'},{key:'odoff',label:'OD route off'}]}>
  <section className="data-card">
   <div className="am-bar"><div><h2>Gate Pass settings</h2></div>{heading}</div>
   <ol className="am-route" aria-label="Gate Pass route"><li>HOD approves the pass</li><li>Gate Security records exit and return</li></ol>
   <p className="help-text">{selected?.data?.od?.gateRoute?'Gate Pass keeps its previous HOD and Regional HR settings independently of OD.':'The location’s OD setup supplies the HOD and the Regional HR fallback.'}</p>
   <form onSubmit={e=>{e.preventDefault();void action(async()=>{
    await api(grant,'telegram/gate-security','POST',{siteId:site,version:data?.sites.find(s=>s.id===site)?.version||0,gateSecurity:flow.gateSecurity||''});
    await load();setMessage('Gate Security saved.');
   });}}>
    <label className="am-field">Gate Security — Pulse usernames<input value={flow.gateSecurity||''} onChange={e=>setFlow({...flow,gateSecurity:e.target.value})}/></label>
    <p className="help-text">Use commas between usernames. Leave blank to use Regional HR.</p>
    {site&&!flow.enabled&&!selected?.data?.od?.gateRoute&&<p className="help-text">Enable the OD route for this location to assign Gate Security.</p>}
    <div className="am-foot"><button className="primary" disabled={busy||!site||!flow.enabled}>Save Gate Security</button></div>
   </form>
   {(error||adminMessage)&&<p className="error" role="alert">{error||adminMessage}</p>}
   {message&&<p role="status">{message}</p>}
  </section>
 </SitePicker>;
 return <>{!leaveOnly&&<>{account?.mtName!=='CMLL HR'&&<section className="data-card"><h2>Nagpur Employee Addition</h2><p>Receive Nagpur employee joining and approval notifications through the Nagpur Employee Addition bot.</p><div className="toolbar-buttons"><a className="button" href="https://t.me/NagpurEmployeeAdditionBot" target="_blank" rel="noopener noreferrer">Open Nagpur Employee Addition bot</a></div><p>Open the bot and press Start. Employee-addition notifications use the configured Nagpur joining hierarchy and recipient accounts. The leave-bot connection below applies only to leave notifications.</p></section>}<section className="data-card"><h2>Telegram connection</h2><p>Connect your own Telegram account to receive leave notifications. Approval decisions are made securely in HRMS.</p>{error&&<p className="error" role="alert">{error}</p>}{message&&<p role="status">{message}</p>}<p>{account?.connected?'Your Telegram account is connected.':'Your Telegram account is not connected.'}</p>{account?.mtConfigured&&<p>{account.mtConnected?(account.mtName||'MT HR')+' is connected.':'Connect '+(account.mtName||'MT HR')+' to receive HR notifications in one chat.'}</p>}<div className="toolbar-buttons">{account?.mtConfigured&&<button disabled={busy||account.mtConnected} onClick={()=>void action(async()=>{const r=await api<{url:string}>(grant,'telegram/mt-connect','POST',{});setUrl(r.url);})}>Connect {account.mtName||'MT HR'}</button>}{account?.mtName!=='CMLL HR'&&<button disabled={busy||!account?.configured} onClick={()=>void action(async()=>{const r=await api<{url:string}>(grant,'telegram/connect','POST',{});setUrl(r.url);})}>Connect Telegram</button>}{(account?.connected||account?.mtConnected)&&<button disabled={busy} onClick={()=>void action(async()=>{await api(grant,'telegram/disconnect','POST',{});setUrl('');await load();})}>Disconnect my account</button>}<button disabled={busy} onClick={()=>void action(load)}>Refresh connection</button></div>{url&&<p><a href={url} target="_blank" rel="noreferrer">Open Telegram and press Start</a> — the link works once and expires in {account?.mtName==='CMLL HR'?'1 hour':'10 minutes'}. Open it on the phone whose Telegram should get the messages, then return here and refresh.</p>}{account&&!account.configured&&!account.mtConfigured&&<p>Bot setup is pending.</p>}</section></>}

 {accountOnly?null:data?<>{leaveOnly?<SitePicker label={od?'OD sites':'Leave sites'} items={items} selected={site} onPick={select} filters={[{key:'on',label:'Enabled'},{key:'miss',label:'Names missing'},{key:'off',label:'Complete, not enabled'}]}>
 <section className="data-card">
 <div className="am-bar">{heading}<div>{od&&<div className="am-seg" role="group" aria-label="OD flow type"><button type="button" aria-pressed={office} onClick={()=>setFlow({...flow,type:'office'})}>Office flow (Corporate / HO)</button><button type="button" aria-pressed={!office} onClick={()=>setFlow({...flow,type:'site'})}>Site flow (OB / COAL)</button></div>}<button type="button" disabled={busy} onClick={()=>void action(load)}>Refresh</button></div></div>
 {pmRoute?<ol className="am-route" aria-label={od?'OD approval route':'Leave approval route'}><li>Site HR initiates</li><li>Project Manager</li><li>Office HR</li><li>Regional HR</li></ol>
 :od?<ol className="am-route" aria-label="OD approval route"><li>{office?'Employee initiates':'HR Manager (site) initiates'}</li><li>HOD (concerned)</li><li>Regional HR</li></ol>
 :<ol className="am-route" aria-label="Leave approval route"><li>Employee raises leave</li><li>HOD (concerned)</li><li>Directors – OTP</li><li>Regional HR – final</li></ol>}
 <p className="help-text">{pmRoute?'Use different usernames for Project Manager and Office HR.':"HOD (concerned) = the HOD of the employee's own department."} Any one assigned approver at a stage is sufficient. Changes apply to new submissions; pending requests keep their route.{pmRoute&&!od?' Only Site HR submits leave for employees. Regional HR gives final approval without a Directors’ OTP.':od?` Telegram sends Approve / Reject buttons only to the current approver.${!office?' At sites only the HR Manager raises OD requests on the employee\'s behalf; employees can still see the status.':''}`:' Every employee raises their own leave. Regional HR requests the Directors\' OTP and enters it, then gives final approval.'}</p>
 <form onSubmit={e=>{e.preventDefault();void action(async()=>{await api(grant,od?'telegram/od-hierarchies':'telegram/hierarchies','POST',{siteId:site,version:data.sites.find(s=>s.id===site)?.version||0,...flow,hods});await load();setMessage(od?'OD approval flow saved.':'Leave approval flow saved.');});}}>
  {pmRoute&&savedRoute?.enabled&&!savedRoute.nclRoute&&<p role="status">The existing HOD route is active until you save the new assignments.</p>}
  <div className="am-grid">
   {(pmRoute||od&&!office)&&<label>{od?'HR Manager — initiates OD requests (one Pulse username)':'Site HR — initiates leave requests (one Pulse username)'}<input required value={flow.hrManager||''} onChange={e=>setFlow({...flow,hrManager:e.target.value})}/></label>}
   {pmRoute&&<>
    <label>Project Manager — Pulse usernames (any one)<input required placeholder="username, username" value={flow.pm||''} onChange={e=>setFlow({...flow,pm:e.target.value})}/></label>
    <label>Office HR — Pulse usernames (any one)<input required placeholder="username, username" value={flow.officeHr||''} onChange={e=>setFlow({...flow,officeHr:e.target.value})}/></label>
   </>}
   <label>Regional HR — comma-separated Pulse usernames{' (final – any one)'}<input required value={flow.regionalHr} onChange={e=>setFlow({...flow,regionalHr:e.target.value})}/></label>
   {!od&&!pmRoute&&<label>Directors — comma-separated Pulse usernames{' (approve by OTP – any one)'}<input required value={flow.directors.join(',')} onChange={e=>setFlow({...flow,directors:e.target.value.split(',')})}/></label>}
  </div>
  {!pmRoute&&<details className="am-more" open><summary>HOD (concerned) by department</summary>
   <div className="am-grid three">{departments.map(dept=><label key={dept}>{dept}<input aria-label={`HOD for ${dept}`} value={hods[dept]||''} onChange={e=>setHod(dept,e.target.value)} placeholder="username"/></label>)}</div>
   <div className="am-add"><input aria-label="New department" placeholder="Type a department not listed above…" value={newDept} onChange={e=>setNewDept(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();if(newDept.trim()){setHod(newDept.trim(),'');setNewDept('');}}}}/><button type="button" onClick={()=>{const d=newDept.trim();if(!d){setError('Type the department name first, then click Add department.');return;}setHod(d,'');setNewDept('');setError('');}}>Add department</button></div>
   <p className="help-text">Leave a department blank if it has no HOD here; a request from that department will ask you to add one. Use department name <b>*</b> for a default HOD.{od&&' Tip: if OD approvers are the same as leave, enter the same usernames here.'}</p>
  </details>}
  <p className="help-text">Approvers must retain Approval Management permission and access to the employee's site in Pulse.</p>
  <div className="am-foot"><label><input type="checkbox" checked={flow.enabled} onChange={e=>setFlow({...flow,enabled:e.target.checked})}/>{od?'Enable this OD route':'Enable this leave route'}</label><button className="primary" disabled={busy||!site}>{od?'Save OD flow':'Save leave flow'}</button></div>
 </form>
 {(error||message)&&<p role={error?'alert':'status'}>{error||message}</p>}
 </section>
 </SitePicker>:<><section className="data-card"><h2>Telegram Hierarchy</h2><p>Employee → Concerned HOD → Director (any one assigned) → Regional HR (final approval). Any one assigned approver at each stage is sufficient. Changes apply to new submissions; pending requests retain their approval route.</p><form onSubmit={e=>{e.preventDefault();void action(async()=>{await api(grant,'telegram/hierarchies','POST',{siteId:site,version:data.sites.find(s=>s.id===site)?.version||0,siteHr:flow.siteHr,regionalHr:flow.regionalHr,directors:flow.directors,enabled:flow.enabled});await load();setMessage('Telegram hierarchy saved.');});}}><div className="record-form"><label>Site<select required value={site} onChange={e=>select(e.target.value)}><option value="">Select site</option>{siteIdChoices(data.sites,site).map(s=><option key={s.value} value={s.value}>{s.label}</option>)}</select></label><label>{legacyRole} — comma-separated Pulse usernames<input required value={flow.siteHr} onChange={e=>setFlow({...flow,siteHr:e.target.value})}/></label><label>Regional HR — comma-separated Pulse usernames<input required value={flow.regionalHr} onChange={e=>setFlow({...flow,regionalHr:e.target.value})}/></label><label>Directors — comma-separated Pulse usernames<input required value={flow.directors.join(',')} onChange={e=>setFlow({...flow,directors:e.target.value.split(',')})}/></label><label>Enable this leave route<select value={String(flow.enabled)} onChange={e=>setFlow({...flow,enabled:e.target.value==='true'})}><option value="false">No — use existing leave hierarchy</option><option value="true">Yes</option></select></label></div><p>Approvers must retain Approval Management permission and access to the employee’s site in Pulse.</p><button className="primary" disabled={busy||!site}>Save hierarchy</button></form>{site&&<><h3>Recipient connections</h3>{[...new Set([flow.siteHr,flow.regionalHr,...flow.directors].flatMap(value=>value.split(',')).map(value=>value.trim()).filter(Boolean))].map((actor,i)=><p key={i}>{actor.toUpperCase()} — {connected(actor)?'Connected':'Not connected — ask this user to open Telegram Hierarchy and connect their account'}</p>)}</>}</section></>}
 <Fold closed={leaveOnly}>
 <section className="data-card"><h2>Employee account mapping</h2><p>Link the existing employee to their exact Pulse username so leave and charge-handover notifications reach the right person.</p><form onSubmit={e=>{e.preventDefault();void action(async()=>{await api(grant,'telegram/employee-link','POST',{employeeId:employee,actor:employeeActor});await load();setMessage('Employee account linked.');});}}><div className="record-form"><label>Employee<select required value={employee} onChange={e=>{setEmployee(e.target.value);setEmployeeActor(data.employees.find(x=>x.id===e.target.value)?.actor||'');}}><option value="">Select employee</option>{data.employees.map(x=><option key={x.id} value={x.id}>{x.code} · {x.name}</option>)}</select></label><label>Pulse username<input required value={employeeActor} onChange={e=>setEmployeeActor(e.target.value)}/></label></div><button disabled={busy||!employee}>Save employee mapping</button></form></section>
 {/* Security audit, 8 Dec 2026, finding 1: a connect link never replaces a Telegram that is already connected. A person with a new Telegram disconnects first; this is for those who cannot do it themselves. */}
 <section className="data-card"><h2>Disconnect a login's Telegram</h2><p>A connect link cannot replace a Telegram that is already connected. When a person moves to a new Telegram account, disconnect the old one here (or they use Disconnect my account), then send a new link. Every disconnect is written to the Audit Logs.</p><form onSubmit={e=>{e.preventDefault();void action(async()=>{await api(grant,'telegram/disconnect-login','POST',{actor:unlink});const done=unlink;setUnlink('');await load();setMessage(`Telegram of ${done} disconnected.`);});}}><div className="record-form"><label>Connected login<select required value={unlink} onChange={e=>setUnlink(e.target.value)}><option value="">Select login</option>{data.accounts.map(a=><option key={a.actor} value={a.actor}>{a.actor}</option>)}</select></label></div><button disabled={busy||!unlink}>Disconnect this login</button></form></section>
 <section className="data-card"><h2>Recent notification deliveries</h2><Deliveries deliveries={data.deliveries}/>{!data.deliveries.length&&<p>No notifications queued yet.</p>}</section>
 </Fold></>:adminMessage&&<p className="help-text">Hierarchy editing is available to users with unrestricted Master Configuration access. You can still connect your own Telegram account above.</p>}</>;
}

export default function TelegramHierarchy(props:TelegramHierarchyProps){
 const[tab,setTab]=useState<'Telegram Hierarchy'|'Trial Form'|'Rectification OTP'|'CMLLHRBOT'>('Telegram Hierarchy');
 const[trialStage,setTrialStage]=useState<'result'|'part1'>('result');
 if(props.leaveOnly||props.accountOnly||props.kind==='od'||props.kind==='gate')return <TelegramHierarchyContent {...props}/>;
 return <>
  <div className="module-tabs am-tabs" aria-label="Telegram Hierarchy setup">
   {(['Telegram Hierarchy','Trial Form','Rectification OTP','CMLLHRBOT'] as const).map(name=><button key={name} type="button" className={tab===name?'selected':''} aria-pressed={tab===name} onClick={()=>setTab(name)}>{name}</button>)}
  </div>
  {tab==='Telegram Hierarchy'&&<TelegramHierarchyContent {...props}/>}
  {tab==='Rectification OTP'&&<RectificationOtpMaster grant={props.grant}/>}
  {tab==='CMLLHRBOT'&&<CmllBotConnections grant={props.grant}/>}
  {tab==='Trial Form'&&<section className="data-card" aria-label="Trial form Telegram recipients">
   <div className="am-bar"><div><h2>Trial Form – Telegram recipients</h2></div><div><div className="am-seg" role="group" aria-label="Recipient list"><button type="button" aria-pressed={trialStage==='result'} onClick={()=>setTrialStage('result')}>Cleared to join</button><button type="button" aria-pressed={trialStage==='part1'} onClick={()=>setTrialStage('part1')}>Part 1</button></div></div></div>
   <p className="help-text">CMLLHRBOT delivers each approval to the next person assigned in Trial Hierarchy. The extra recipients here receive the final “Cleared to join” message.</p>
   <TrialRecipients key={trialStage} stage={trialStage}/>
  </section>}
 </>;
}
