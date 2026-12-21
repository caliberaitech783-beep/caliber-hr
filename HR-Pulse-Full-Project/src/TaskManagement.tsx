import {downloadExcel} from './excelFiles';
import {createContext,useCallback,useContext,useEffect,useMemo,useRef,useState,type DragEvent} from 'react';
import {Download,MapPin,Plus,RefreshCw,Send,Users,X} from 'lucide-react';
import {api} from './api';
import './task-management.css';
import {offeredSiteLabel,siteIdChoices} from './offeredSites';

/* Task Management (owner, 15 Dec 2026: "Yes, build it", after docs/Task-Management-Preview.html): work given to one
   person and that person's status. Four tabs: Team status, All tasks, Board, Repeating. Location-wise (owner, 17 Dec
   2026): the Location row narrows every tab to one location, and a task is given for one location, only to people
   who work there (a login of every site works at all of them). HOD teams (owner, 17 Dec 2026, "Yes, build it" after
   docs/Task-Management-HOD-Teams-Preview.html): an HOD (anyone a Reports to of Pulse C-Directory names) gives tasks to
   the whole chain below them, at any location, also to people without a login (the giver does their steps); the My
   team tab shows the tree and C-Dir check the Reports to that matches nobody. Location-wise people (owner, 18 Dec
   2026, "Yes, build it" after docs/Task-Management-Final-Preview.html): a login that leads a location (Site HR, Office
   HR, PM, Regional HR, Directors) sees People at the location, every active person of Employee Master there by
   department, and gives tasks to any of them; Give to lists them, not only the logins that signed in. The server
   (server/tasks.mjs) decides every rule; this page only shows and asks. Panels are <div>s, never <aside>: the app
   paints every aside purple. */
type Status='TODO'|'DOING'|'WAITING'|'REVIEW'|'DONE'|'CANCELLED';
type Update={at:string;by:string;kind:string;text:string};
type TaskFile={id:string;name:string;type:string;size:number;by:string;at:string};
export type Task={id:string;number:string;title:string;details:string;category:string;siteId:string|null;site:string;siteCode:string;assignee:string;givenBy:string;
 due:string;firstDue:string;priority:'High'|'Medium'|'Low';status:Status;waitingOn:string;steps:{text:string;done:boolean}[];employees:string[];
 proofNeeded:boolean;checkNeeded:boolean;repeat:''|'MONTH'|'QUARTER'|'YEAR';series:string|null;source:string;submittedOn:string|null;doneOn:string|null;doneBy:string;
 updates:Update[];lastUpdateAt:string;createdAt:string;version:number;files:TaskFile[]};
/** A person tasks can go to. From C-Directory (fromDir): their line's designation, department, place, their Reports
 * to (managers: C-Directory keys), depth below the HOD, and login false when they have no HR Pulse login ('emp:…'). */
type Person={actor:string;name:string;role:string;scope:string;sites:string[];seenAt:string|null;keys?:string[];dirKey?:string;fromDir?:boolean;login?:boolean;
 depth?:number;designation?:string;department?:string;category?:string;place?:string;managers?:string[];managerNames?:string[];
 employeeId?:string;reportsTo?:string;atSite?:boolean;fromMaster?:boolean};
/** The people of one location from Employee Master, asked when the location is opened (tasks?people=<site>). */
type Crowd={state:'loading'}|{state:'ok';people:Person[];error:string}|{state:'failed';error:string};
type Unmatched={key:string;name:string;employeeId:string;designation:string;department:string;site:string;reportsTo:string;reason:string};
type Directory={ok:boolean;error:string;count:number;canCheck:boolean;unmatched:Unmatched[];unlinked:{actor:string;name:string;role:string}[]};
type Site={id:string;code:string;name:string;keys?:string[]};
export type TasksAnswer={me:Person&{canGiveOthers:boolean;hr?:boolean;hod?:boolean;lead?:boolean;line?:{designation:string;department:string;category:string;site:string;managerNames:string[]}|null};
 team:Person[];tasks:Task[];names:Record<string,string>;sites:Site[];today:string;directory?:Directory;employeeMaster?:{ok:boolean;error:string;count:number};
 categories:string[];priorities:string[];status:Record<Status,string>;repeats:Record<string,string>;fileMax:number};
type Tab='org'|'people'|'team'|'list'|'board'|'repeat'|'check';
/** At most this many people at once (the server's ASSIGNEES_MAX). */
const GIVE_MAX=200;
type Panel={kind:'person'|'task';id:string}|null;
const ORDER:Status[]=['TODO','DOING','WAITING','REVIEW','DONE'];
const TONE:Record<Status,string>={TODO:'plain',DOING:'info',WAITING:'warn',REVIEW:'violet',DONE:'good',CANCELLED:'plain'};
const COLORS=['#6a4ce2','#00a884','#f47230','#257de0','#c2418f','#8a6d00','#3d2496','#0f8fa8','#b0442a'];
const open=(t:Task)=>!['DONE','CANCELLED'].includes(t.status);
const days=(from:string,to:string)=>Math.round((Date.parse(to)-Date.parse(from))/864e5);
const indiaDay=(iso:string)=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(iso));
const dShort=(day:string)=>new Date(day+'T00:00:00').toLocaleDateString('en-GB',{day:'2-digit',month:'short'});
const dLong=(day:string)=>new Date(day+'T00:00:00').toLocaleDateString('en-GB',{day:'2-digit',month:'short',year:'numeric'});
const when=(iso:string)=>new Date(iso).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit'});
const ago=(iso:string|null,today:string)=>{if(!iso)return 'never';const d=days(indiaDay(iso),today);return d<=0?'today':d===1?'yesterday':`${d} days ago`;};
const onTime=(t:Task)=>!!t.doneOn&&(t.submittedOn||t.doneOn)<=t.firstDue;
const initials=(name:string)=>name.split(/\s+/).filter(Boolean).map(w=>w[0]).join('').slice(0,2).toUpperCase()||'?';
const colorOf=(actor:string)=>COLORS[[...actor].reduce((s,c)=>s+c.charCodeAt(0),0)%COLORS.length];
/** Works at the location: a login of every site works at all of them (the server's worksAt). */
const worksAt=(p:Person,site:Site|undefined)=>!!site&&(p.scope==='all'||p.sites.some(k=>(site.keys||[site.code.toUpperCase()]).includes(k)));
/** Works at the location by its own sites, not only as a login of every site. */
const localAt=(p:Person,site:Site|undefined)=>!!site&&p.scope!=='all'&&worksAt(p,site);
const NO_LOCATION='-';
const keysOf=(p:Person|undefined)=>p?(p.keys&&p.keys.length?p.keys:[p.actor]):[];
/** Reports to as the page names it: the people directly under the HOD, or under one of their team. */
const groupOf=(p:Person,myName:string)=>!p.depth?(p.department||'Team'):p.depth===1?'Reports to you':`Reports to ${p.managerNames?.[0]||myName}`;
const noLogin=(p:Person|undefined)=>!!p&&p.login===false;
/** People grouped by department, the groups by size (biggest first). */
const byDepartment=(list:Person[],fallback='HR Pulse logins')=>[...list.reduce((m,p)=>{const d=p.department||fallback;return m.set(d,[...(m.get(d)||[]),p]);},new Map<string,Person[]>())]
 .sort((a,b)=>b[1].length-a[1].length||a[0].localeCompare(b[0]));
const matches=(p:Person,query:string)=>!query||`${p.name} ${p.employeeId||''} ${p.designation||''} ${p.department||''} ${p.role}`.toLowerCase().includes(query.toLowerCase());
const toBase64=(file:File)=>new Promise<string>((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(String(r.result).replace(/^data:[^,]*,/,''));r.onerror=()=>reject(new Error('The file could not be read.'));r.readAsDataURL(file);});

function Avatar({actor,name,small}:{actor:string;name:string;small?:boolean}){return <span className={'tm-av'+(small?' s':'')} style={{background:colorOf(actor)}} title={name}>{initials(name)}</span>;}
function Chip({tone,children,dot}:{tone:string;children:React.ReactNode;dot?:boolean}){return <span className={`tm-chip ${tone}${dot?' dot':''}`}>{children}</span>;}

export default function TaskManagement({grant,notice}:{grant:string;notice:(message:string)=>void}){
 const[data,setData]=useState<TasksAnswer|null>(null),[error,setError]=useState(''),[loading,setLoading]=useState(false);
 const[tab,setTab]=useState<Tab|''>(''),[panel,setPanel]=useState<Panel>(null),[history,setHistory]=useState<Panel[]>([]);
 const[giving,setGiving]=useState<string[]|null>(null);
 const[listFilter,setListFilter]=useState('open'),[search,setSearch]=useState(''),[category,setCategory]=useState('');
 const[teamMode,setTeamMode]=useState<'cards'|'table'>('cards'),[teamSort,setTeamSort]=useState('late'),[teamSearch,setTeamSearch]=useState('');
 const[location,setLocation]=useState('');
 const[deep,setDeep]=useState(true),[orgSearch,setOrgSearch]=useState(''),[folded,setFolded]=useState<Record<string,boolean>>({}),[quietShown,setQuietShown]=useState(false);
 const crowdAsked=useRef(new Set<string>());
 const[crowds,setCrowds]=useState<Record<string,Crowd>>({}),[crowdSearch,setCrowdSearch]=useState(''),[openDepts,setOpenDepts]=useState<Record<string,boolean>>({});
 const load=useCallback(async()=>{setLoading(true);try{setData(await api<TasksAnswer>(grant,'tasks'));setError('');}catch(e){setError((e as Error).message);}finally{setLoading(false);}},[grant]);
 /** The people of a location, read once a visit (the server keeps Employee Master 5 minutes). */
 const loadCrowd=useCallback(async(siteId:string,again=false)=>{
  if(!siteId||(!again&&crowdAsked.current.has(siteId)))return;
  crowdAsked.current.add(siteId);setCrowds(c=>({...c,[siteId]:{state:'loading'}}));
  try{const r=await api<{people:Person[];error:string}>(grant,`tasks?people=${encodeURIComponent(siteId)}`);setCrowds(c=>({...c,[siteId]:{state:'ok',people:r.people||[],error:r.error||''}}));}
  catch(e){crowdAsked.current.delete(siteId);setCrowds(c=>({...c,[siteId]:{state:'failed',error:(e as Error).message}}));}
 },[grant]);
 const crowdPeople=useMemo(()=>Object.values(crowds).flatMap(c=>c.state==='ok'?c.people:[]),[crowds]);
 useEffect(()=>{void load();},[load]);
 useEffect(()=>{const timer=setInterval(()=>void load(),120000);return()=>clearInterval(timer);},[load]);
 useEffect(()=>{const key=(e:KeyboardEvent)=>{if(e.key==='Escape'){setPanel(null);setHistory([]);setGiving(null);}};window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key);},[]);
 const act=useCallback(async(input:Record<string,unknown>,done?:string)=>{
  try{const result=await api<Record<string,unknown>>(grant,'tasks','POST',input,60000);if(done)notice(done);await load();return result;}
  catch(e){notice((e as Error).message);await load();return null;}
 },[grant,load,notice]);

 const me=data?.me,today=data?.today||'';
 const name=(actor:string)=>data?.names[actor]||crowdPeople.find(p=>p.actor===actor)?.name||actor;
 /** Every key a person's tasks may carry (a login and its C-Directory line). */
 const keysFor=useCallback((actor:string)=>{if(actor===data?.me.actor)return data.me.keys||[actor];const p=data?.team.find(x=>x.actor===actor)||crowdPeople.find(x=>x.actor===actor);return p?keysOf(p):[actor];},[data,crowdPeople]);
 // The location People at the location shows: the one chosen above, else the only one there is.
 const ledSites=useMemo(()=>!data?.me.lead?[]:data.sites.filter(x=>worksAt(data.me,x)),[data]);
 const crowdSite=location&&location!==NO_LOCATION?(ledSites.some(x=>x.id===location)?location:''):ledSites.length===1?ledSites[0].id:'';
 const peopleTab=tab==='people'||(!tab&&!!data?.me.lead&&!data.me.hod&&ledSites.length===1);
 useEffect(()=>{if(peopleTab&&crowdSite)void loadCrowd(crowdSite);},[peopleTab,crowdSite,loadCrowd]);
 const site=data?.sites.find(x=>x.id===location);
 /** A person's sites by their location names ("NCL-DUDW" → Dudhichua OB West). */
 const placesOf=(keys:string[])=>[...new Set(keys.map(k=>{const x=data?.sites.find(y=>(y.keys||[]).includes(k));return x?offeredSiteLabel(x.name,x.code)||x.name:k;}))].join(', ')||'No site';
 const here=useCallback((t:Task)=>!location||(location===NO_LOCATION?!t.siteId:t.siteId===location),[location]);
 const scoped=useMemo(()=>(data?.tasks||[]).filter(here),[data,here]);
 const people=useMemo(()=>{
  const all=!data?[]:data.me.canGiveOthers?data.team:[data.me];
  if(!location)return all;
  // At one location: the people who work there, and anyone who has a task there.
  const holders=new Set(scoped.map(t=>t.assignee));
  return all.filter(p=>holders.has(p.actor)||(!!site&&localAt(p,site)));
 },[data,location,scoped,site]);
 // A login sees every task of a location it leads, and acts on them as the giver's senior (the server checks it too).
 const managerOf=(t:Task)=>!!me&&(t.givenBy===me.actor||(me.scope==='all'&&me.hr!==false)||!!data?.team.some(p=>keysOf(p).includes(t.assignee))||(!!t.siteId&&ledSites.some(x=>x.id===t.siteId)));
 const stats=useCallback((actor:string)=>{
  const keys=keysFor(actor);
  const mine=scoped.filter(t=>keys.includes(t.assignee)),o=mine.filter(open),month=today.slice(0,7);
  const done=mine.filter(t=>t.status==='DONE'&&(t.doneOn||'').startsWith(month));
  const late=o.filter(t=>t.status!=='REVIEW'&&t.due<today),soon=o.filter(t=>t.status!=='REVIEW'&&t.due>=today&&days(today,t.due)<=2);
  const waiting=o.filter(t=>t.status==='WAITING'||t.status==='REVIEW');
  const last=mine.map(t=>t.lastUpdateAt).sort().at(-1)||null;
  return {mine,open:o,done,late,soon,waiting,last,ot:done.length?Math.round(done.filter(onTime).length/done.length*100):null,
   quiet:o.length>0&&!!last&&days(indiaDay(last),today)>=3};
 },[scoped,today,keysFor]);
 const health=(s:ReturnType<typeof stats>):[string,string]=>s.late.length>=2||s.quiet?['Behind','bad']:s.late.length?['Needs attention','warn']:['On track','good'];
 const dueText=(t:Task)=>{if(t.status==='DONE')return `Done ${dShort(t.doneOn||today)}${onTime(t)?'':' · late'}`;if(t.status==='CANCELLED')return 'Cancelled';
  if(t.status==='REVIEW')return 'Being checked';const d=days(today,t.due);return d<0?`${-d} day${d<-1?'s':''} late`:d===0?'Due today':d===1?'Due tomorrow':`Due ${dShort(t.due)}`;};
 const dueTone=(t:Task)=>t.status==='DONE'?(onTime(t)?'good':'warn'):t.status==='CANCELLED'||t.status==='REVIEW'?'plain':t.due<today?'bad':days(today,t.due)<=1?'warn':'plain';
 const late=(t:Task)=>open(t)&&t.status!=='REVIEW'&&t.due<today;
 const mineOf=(t:Task)=>!!me&&(me.keys||[me.actor]).includes(t.assignee);
 /** A team member without a login: the giver, or anyone above, does the steps for them (the server checks it too). */
 const proxyOf=(t:Task)=>!mineOf(t)&&t.assignee.startsWith('emp:')&&!data?.team.some(p=>keysOf(p).includes(t.assignee)&&p.login!==false)&&managerOf(t);
 const doerOf=(t:Task)=>mineOf(t)||proxyOf(t);
 const show=(next:Panel)=>{setHistory(h=>panel?[...h,panel]:h);setPanel(next);};
 const back=()=>{setHistory(h=>{const copy=[...h];setPanel(copy.pop()||null);return copy;});};
 const close=()=>{setPanel(null);setHistory([]);};

 if(!data)return <section className="tm"><div className="tm-card">{error?<div className="tm-note bad" role="alert">{error} <button className="tm-btn sm" onClick={()=>void load()}>Try again</button></div>:<p className="tm-muted">Loading tasks…</p>}</div></section>;
 const visible=scoped,openTasks=visible.filter(open),monthDone=visible.filter(t=>t.status==='DONE'&&(t.doneOn||'').startsWith(today.slice(0,7)));
 const checks=openTasks.filter(t=>t.status==='REVIEW'&&t.givenBy===data.me.actor);
 const otAll=monthDone.length?Math.round(monthDone.filter(onTime).length/monthDone.length*100):0;
 const FILTERS:Record<string,[string,(t:Task)=>boolean]>={open:['Open',open],late:['Late',late],soon:['Due today / tomorrow',t=>open(t)&&t.status!=='REVIEW'&&t.due>=today&&days(today,t.due)<=1],
  waiting:['Waiting on someone',t=>t.status==='WAITING'],check:['For my check',t=>t.status==='REVIEW'&&t.givenBy===data.me.actor],
  mine:['Given to me',t=>open(t)&&t.assignee===data.me.actor],byme:['Given by me',t=>open(t)&&t.givenBy===data.me.actor],
  done:['Done',t=>t.status==='DONE'],cancelled:['Cancelled',t=>t.status==='CANCELLED'],all:['All',()=>true]};
 const locations=siteIdChoices(data.sites,location===NO_LOCATION?'':location);
 const unplaced=data.tasks.filter(t=>!t.siteId);
 const openAt=(test:(t:Task)=>boolean)=>data.tasks.filter(t=>open(t)&&test(t)).length;
 const locationName=location===NO_LOCATION?'No location':location?locations.find(l=>l.value===location)?.label||site?.name||'':'';
 const hero:[string,string,number,string,boolean?][]=[['open','Open tasks',openTasks.length,`${openTasks.filter(t=>t.status==='WAITING').length} waiting on someone`],
  ['late','Late',openTasks.filter(late).length,'past their finish date',openTasks.some(late)],
  ['soon','Due today or tomorrow',visible.filter(FILTERS.soon[1]).length,'needs to finish soon'],
  ['check','Waiting for your check',checks.length,'sent to you to close'],
  ['done','Done this month',monthDone.length,`${otAll}% finished on time`]];

 /* ---------- Team status ---------- */
 const teamView=()=>{
  let ps=people.filter(p=>!teamSearch||p.name.toLowerCase().includes(teamSearch.toLowerCase()));
  const S=Object.fromEntries(ps.map(p=>[p.actor,stats(p.actor)]));
  // A long C-Directory list (a Director sees everyone): the people with no task wait behind a button.
  const idle=ps.length>60&&!teamSearch?ps.filter(p=>p.fromDir&&!S[p.actor].mine.length):[];
  if(idle.length&&!quietShown){const hide=new Set(idle.map(p=>p.actor));ps=ps.filter(p=>!hide.has(p.actor));}
  ps=[...ps].sort((a,b)=>teamSort==='name'?a.name.localeCompare(b.name):teamSort==='open'?S[b.actor].open.length-S[a.actor].open.length
   :(S[b.actor].late.length-S[a.actor].late.length)||(S[b.actor].open.length-S[a.actor].open.length));
  const max=Math.max(4,...ps.map(p=>S[p.actor].open.length));
  return <>
   <div className="tm-bar"><input type="search" placeholder="Find a person" aria-label="Find a person" value={teamSearch} onChange={e=>setTeamSearch(e.target.value)}/>
    <select aria-label="Sort people" value={teamSort} onChange={e=>setTeamSort(e.target.value)}><option value="late">Most late first</option><option value="open">Most open first</option><option value="name">By name</option></select>
    <div className="tm-seg"><button className={teamMode==='cards'?'on':''} onClick={()=>setTeamMode('cards')}>Cards</button><button className={teamMode==='table'?'on':''} onClick={()=>setTeamMode('table')}>Table</button></div>
    <div className="tm-legend"><span><i style={{background:'var(--tm-bad)'}}/>Late</span><span><i style={{background:'#f0a030'}}/>Due in 2 days</span><span><i style={{background:'#b9a8e8'}}/>Waiting / for checking</span><span><i style={{background:'var(--tm-brand2)'}}/>On track</span></div></div>
   {location&&<p className="tm-small tm-muted tm-hint">At <b>{locationName}</b>: the people who work there and anyone with a task there. The figures count only the tasks of this location.</p>}
   {idle.length>0&&<p className="tm-small tm-muted tm-hint">{quietShown?'Showing everyone. ':`${idle.length} people of C-Directory have no task and are not shown. `}<button className="tm-link tm-small" onClick={()=>setQuietShown(x=>!x)}>{quietShown?'Hide those with no task':`Show them too`}</button></p>}
   {!ps.length?<div className="tm-card tm-muted">{location?`Nobody at ${locationName} yet. Give a task here with Assign task.`:people.length?'Nobody matches.':'Nobody to show yet. A person appears here once they sign in to HR Pulse.'}</div>
   :teamMode==='cards'?<div className="tm-pgrid">{ps.map(p=>{const s=S[p.actor],[hl,hc]=health(s);
     const lt=s.late.length,so=s.soon.length,wa=s.waiting.length,rest=Math.max(0,s.open.length-lt-so-wa),w=(n:number)=>`${n/max*100}%`;
     const top=[...s.open].sort((a,b)=>a.due.localeCompare(b.due)).slice(0,2);
     return <button key={p.actor} className="tm-pcard" onClick={()=>show({kind:'person',id:p.actor})}>
      <div className="ph"><Avatar actor={p.actor} name={p.name}/><div><b>{p.name}</b><small>{p.designation||p.role} · {p.scope==='all'?'All sites':p.place||placesOf(p.sites)}</small></div><Chip tone={hc} dot>{hl}</Chip></div>
      <div className="tm-load" title={`${s.open.length} open`}><i style={{width:w(lt),background:'var(--tm-bad)'}}/><i style={{width:w(so),background:'#f0a030'}}/><i style={{width:w(wa),background:'#b9a8e8'}}/><i style={{width:w(rest),background:'var(--tm-brand2)'}}/></div>
      <div className="tm-nums"><div><b>{s.open.length}</b><span>Open</span></div><div className={lt?'r':''}><b>{lt}</b><span>Late</span></div><div><b>{s.done.length}</b><span>Done (month)</span></div><div><b>{s.ot==null?'–':s.ot+'%'}</b><span>On time</span></div></div>
      <div className="tm-next">{top.length?top.map(t=><div key={t.id}><span>{t.title}</span><DueChip t={t}/></div>):<div className="tm-muted">Nothing open</div>}</div>
      {p.fromDir&&<div className="tm-small tm-muted">Reports to <b>{p.managerNames?.join(', ')||'—'}</b>{noLogin(p)&&<> · <Chip tone="warn">No login</Chip></>}</div>}
      <div className="tm-pfoot"><span className={s.quiet?'stale':''}>{s.quiet?'⚠ No update for ':'Last update '}{ago(s.last,today)}</span><span>View all ›</span></div></button>;})}</div>
   :<div className="tm-scroll"><table className="tm-tbl"><thead><tr><th>Person</th><th>Status</th><th>Open</th><th>Late</th><th>Due in 2 days</th><th>Waiting</th><th>Done (month)</th><th>On time</th><th>Last update</th></tr></thead><tbody>
     {ps.map(p=>{const s=S[p.actor],[hl,hc]=health(s);return <tr key={p.actor} className="rw" onClick={()=>show({kind:'person',id:p.actor})}>
      <td><div className="tm-who"><Avatar actor={p.actor} name={p.name} small/><div><b>{p.name}</b><div className="tm-small tm-muted">{p.role}</div></div></div></td><td><Chip tone={hc} dot>{hl}</Chip></td>
      <td>{s.open.length}</td><td className={s.late.length?'tm-red':''}>{s.late.length}</td><td>{s.soon.length}</td><td>{s.waiting.length}</td><td>{s.done.length}</td><td>{s.ot==null?'–':s.ot+'%'}</td><td className={s.quiet?'tm-red':'tm-muted'}>{ago(s.last,today)}</td></tr>;})}</tbody></table></div>}
  </>;
 };

 /* ---------- All tasks ---------- */
 const listRows=visible.filter(FILTERS[listFilter][1]).filter(t=>(!category||t.category===category)&&(!search||`${t.title} ${t.number} ${name(t.assignee)} ${t.site}`.toLowerCase().includes(search.toLowerCase())))
  .sort((a,b)=>Number(!open(a))-Number(!open(b))||a.due.localeCompare(b.due));
 async function download(){
  const lines=listRows.map(t=>({Task:t.number,'What':t.title,Type:t.category,Location:t.site,'Given to':name(t.assignee),'Given by':name(t.givenBy),
   'First date':t.firstDue,'Finish by':t.due,Status:data!.status[t.status],Priority:t.priority,Steps:t.steps.length?`${t.steps.filter(s=>s.done).length}/${t.steps.length}`:'',
   'Sent for checking':t.submittedOn||'',Done:t.doneOn||'','On time':t.status==='DONE'?(onTime(t)?'Yes':'No'):''}));
  await downloadExcel(`Tasks-${locationName?locationName.replace(/[^A-Za-z0-9]+/g,'-')+'-':''}${today}.xlsx`,Object.keys(lines[0]),lines,{title:'Tasks',lines:[[locationName||'All locations',FILTERS[listFilter][0]].join(' · ')]});
 }
 const listView=()=><>
  <div className="tm-bar"><div className="tm-seg wrap">{Object.entries(FILTERS).map(([k,f])=><button key={k} className={listFilter===k?'on':''} onClick={()=>setListFilter(k)}>{f[0]} <span className="tm-muted tm-small">{visible.filter(f[1]).length}</span></button>)}</div></div>
  <div className="tm-bar"><input type="search" aria-label="Search tasks" placeholder="Search task, person, location, T-number" value={search} onChange={e=>setSearch(e.target.value)}/>
   <select aria-label="Type of work" value={category} onChange={e=>setCategory(e.target.value)}><option value="">All types of work</option>{data.categories.map(c=><option key={c}>{c}</option>)}</select>
   <button className="tm-btn" style={{marginLeft:'auto'}} onClick={()=>void download()} disabled={!listRows.length}><Download size={15}/> Download Excel</button></div>
  <div className="tm-scroll"><table className="tm-tbl"><thead><tr><th>Task</th><th>Given to</th><th>Location</th><th>Finish by</th><th>Status</th><th>Steps</th><th>Priority</th></tr></thead><tbody>
   {listRows.length?listRows.map(t=><tr key={t.id} className={'rw'+(late(t)?' over':'')} onClick={()=>show({kind:'task',id:t.id})}>
    <td><b>{t.title}</b><div className="tm-small tm-muted">{t.number} · {t.category}{t.repeat?` · ↻ ${data.repeats[t.repeat]}`:''}</div></td>
    <td><div className="tm-who"><Avatar actor={t.assignee} name={name(t.assignee)} small/><span>{name(t.assignee)}</span></div></td><td className="tm-small">{t.site}</td>
    <td><DueChip t={t}/></td><td><StatusChip t={t}/></td><td><Progress t={t}/></td><td><Chip tone={t.priority==='High'?'bad':t.priority==='Medium'?'warn':'plain'}>{t.priority}</Chip></td></tr>)
   :<tr><td colSpan={7} className="tm-empty">No tasks here.</td></tr>}</tbody></table></div></>;

 /* ---------- Board ---------- */
 async function drop(t:Task,to:Status){
  if(t.status===to)return;
  const doer=doerOf(t),base={id:t.id,version:t.version};
  if(to==='DOING'&&doer&&['TODO','WAITING'].includes(t.status))return void act({action:'start',...base},`${t.number} is in progress.`);
  if(to==='REVIEW'&&doer&&['TODO','DOING','WAITING'].includes(t.status))return void act({action:'submit',...base},`${t.number} sent on.`);
  if(to==='DONE'&&doer&&['TODO','DOING','WAITING'].includes(t.status))return void act({action:'submit',...base},t.checkNeeded&&t.givenBy!==t.assignee?`Sent for checking — ${name(t.givenBy)} will close it.`:`${t.number} closed.`);
  if(to==='DONE'&&t.status==='REVIEW'&&managerOf(t)&&!mineOf(t))return void act({action:'close',...base},`${t.number} checked and closed.`);
  show({kind:'task',id:t.id});
  notice(to==='WAITING'&&doer?'Write whom it waits on, under the task.':'Open the task to do this.');
 }
 const boardView=()=><><p className="tm-small tm-muted tm-hint">Drag your own card to change its status. A card you drag to <b>Done</b> goes to <b>Sent for checking</b> first; the person who gave it closes it.</p>
  <div className="tm-board">{ORDER.map(s=>{const cards=visible.filter(t=>t.status===s).sort((a,b)=>a.due.localeCompare(b.due));
   return <div key={s} className="tm-col" onDragOver={(e:DragEvent)=>{e.preventDefault();e.currentTarget.classList.add('drop');}} onDragLeave={e=>e.currentTarget.classList.remove('drop')}
    onDrop={e=>{e.preventDefault();e.currentTarget.classList.remove('drop');const t=visible.find(x=>x.id===e.dataTransfer.getData('text/plain'));if(t)void drop(t,s);}}>
    <h3><Chip tone={TONE[s]} dot>{data.status[s]}</Chip><Chip tone="plain">{cards.length}</Chip></h3>
    {cards.map(t=><div key={t.id} className={'tm-kc'+(late(t)?' over':'')} draggable onDragStart={e=>e.dataTransfer.setData('text/plain',t.id)} onClick={()=>show({kind:'task',id:t.id})} role="button" tabIndex={0} onKeyDown={e=>{if(e.key==='Enter')show({kind:'task',id:t.id});}}>
     <div className="row">{t.number}{t.repeat?' · ↻':''}<DueChip t={t}/></div><b>{t.title}</b>
     <div className="row"><Avatar actor={t.assignee} name={name(t.assignee)} small/>{name(t.assignee)}{t.steps.length>0&&<span style={{marginLeft:'auto'}}><Progress t={t}/></span>}</div>
     {t.status==='WAITING'&&t.waitingOn&&<div className="tm-small tm-waiting">⏳ {t.waitingOn}</div>}</div>)}</div>;})}</div></>;

 /* ---------- Repeating ---------- */
 const repeatView=()=>{
  const series=new Map<string,Task[]>();
  for(const t of visible.filter(t=>t.repeat)){const key=t.series||t.id;series.set(key,[...(series.get(key)||[]),t]);}
  const lines=[...series.values()].map(list=>[...list].sort((a,b)=>a.firstDue.localeCompare(b.firstDue)));
  return <div className="tm-two"><div className="tm-card"><h2>Repeating work</h2><p className="tm-lead">Ticked "Repeat" when it was given. When one is closed, the next is made by itself for the same person.</p>
   {lines.length?<div className="tm-scroll"><table className="tm-tbl flat"><thead><tr><th>Work</th><th>How often</th><th>Done by</th><th>Last ones</th><th>Next</th></tr></thead><tbody>
    {lines.map(list=>{const now=list.find(open)||list.at(-1)!;const last=list.filter(t=>t.status==='DONE').slice(-3);
     return <tr key={now.id} className="rw" onClick={()=>show({kind:'task',id:now.id})}><td><b>{now.title}</b><div className="tm-small tm-muted">{now.site}</div></td><td className="tm-small">{data.repeats[now.repeat]}</td>
      <td className="tm-small">{name(now.assignee)}</td><td><div className="tm-dots">{last.length?last.map(t=><i key={t.id} className={onTime(t)?'good':'warn'} title={`${dLong(t.firstDue)}: ${onTime(t)?'on time':'late'}`}>{onTime(t)?'✓':'L'}</i>):<span className="tm-muted tm-small">none yet</span>}</div></td>
      <td>{open(now)?<DueChip t={now}/>:<span className="tm-muted tm-small">—</span>}</td></tr>;})}</tbody></table></div>
   :<p className="tm-muted">No repeating work yet. Choose "Repeat: every month" when you give a task.</p>}
   <div className="tm-note">Statutory filings (PF, ESIC, PT, LWF, TDS, CLRA returns) have their own steps and reminders on <a href="#Compliance%20%26%20Statutory">Compliance &amp; Statutory</a>.</div></div>
   <div className="tm-card"><h2>Reminders on Telegram</h2><p className="tm-lead">Sent by the CALIBER HR bot to whoever has linked it. Each step goes one level up, once.</p><div className="tm-esc">
    <span className="when">From 9:00 daily</span><span>Each person's list: late, due today, due tomorrow, and tasks waiting for their check</span>
    <span className="when">Given a task</span><span>The person it is given to</span>
    <span className="when">1 day late</span><span>The person and whoever gave the task</span>
    <span className="when">3 days late</span><span>The Regional HR of the site</span>
    <span className="when">7 days late</span><span>The Directors</span>
    <span className="when">3 days, no update</span><span>Asks the person for an update</span>
    <span className="when">Sent for checking</span><span>Whoever gave the task</span>
    <span className="when">Sent back, closed, new date, moved</span><span>The person doing it</span></div></div></div>;
 };

 /* ---------- My team: the C-Directory tree below this login (a Director: everyone) ---------- */
 const dirTeam=data.team.filter(p=>p.fromDir);
 const orgView=()=>{
  const byKey=new Map(dirTeam.map(p=>[p.dirKey||p.actor,p]));
  const top=data.me.dirKey||'';
  const parentOf=(p:Person)=>(p.managers||[]).find(k=>byKey.has(k)&&k!==(p.dirKey||p.actor))||'';
  const kids=new Map<string,Person[]>();
  for(const p of dirTeam){const parent=parentOf(p)||top;kids.set(parent,[...(kids.get(parent)||[]),p]);}
  for(const list of kids.values())list.sort((a,b)=>a.name.localeCompare(b.name));
  const director=dirTeam.length>0&&dirTeam.every(p=>!p.depth);
  const query=orgSearch.trim().toLowerCase();
  const found=query?dirTeam.filter(p=>`${p.name} ${p.designation} ${p.department} ${p.place}`.toLowerCase().includes(query)):[];
  const dim=(p:Person)=>!!location&&location!==NO_LOCATION&&!!site&&!localAt(p,site);
  const node=(p:Person,level:number):React.ReactElement=>{
   const key=p.dirKey||p.actor,children=deep?kids.get(key)||[]:[],isOpen=folded[key]===undefined?level<(director?1:2):!folded[key];
   const st=stats(p.actor);
   return <li key={p.actor}><div className={'tm-node'+(dim(p)?' dim':'')}>
    {children.length?<button className="tm-fold" aria-label={isOpen?`Fold ${p.name}`:`Open ${p.name}`} onClick={()=>setFolded(f=>({...f,[key]:isOpen}))}>{isOpen?'−':'+'}</button>:<span className="tm-fold-sp"/>}
    <Avatar actor={p.actor} name={p.name}/>
    <button className="tm-nm" onClick={()=>show({kind:'person',id:p.actor})}><b>{p.name}{p.category&&<span className="tm-cat">{p.category}</span>}</b>
     <small>{[p.designation,p.department,p.place].filter(Boolean).join(' · ')}{children.length?` · ${children.length} below`:''}</small></button>
    <span className="tm-nstats">{st.late.length>0&&<Chip tone="bad">{st.late.length} late</Chip>}<Chip tone="plain">{st.open.length} open</Chip>
     {st.waiting.length>0&&<Chip tone="violet">{st.waiting.length} waiting</Chip>}{noLogin(p)&&<Chip tone="warn">No login</Chip>}
     <button className="tm-btn sm pri" onClick={()=>setGiving([p.actor])}>Give task</button></span></div>
    {children.length>0&&isOpen&&<ul>{children.map(c=>node(c,level+1))}</ul>}</li>;
  };
  const roots=kids.get(top)||[];
  const departments=[...dirTeam.reduce((m,p)=>m.set(p.department||'—',(m.get(p.department||'—')||0)+1),new Map<string,number>())].sort((a,b)=>b[1]-a[1]);
  const lateOnes=scoped.filter(t=>late(t)&&dirTeam.some(p=>keysOf(p).includes(t.assignee))).sort((a,b)=>a.due.localeCompare(b.due)).slice(0,8);
  return <div className="tm-two"><div className="tm-card">
   <div className="tm-bar"><div className="grow"><h2>{director?'Every team, from C-Directory':'Your team, from C-Directory'}</h2>
    <p className="tm-lead" style={{margin:0}}>Read from the <b>Reports to</b> of Pulse C-Directory (changed in Pulse's Users &amp; Employees Masters).{location&&location!==NO_LOCATION&&<> People not at {locationName} are greyed; you can still give them a task.</>}</p></div>
    {!director&&<div className="tm-seg"><button className={deep?'on':''} onClick={()=>setDeep(true)}>Whole team</button><button className={deep?'':'on'} onClick={()=>setDeep(false)}>Direct reports</button></div>}</div>
   <div className="tm-bar"><input type="search" aria-label="Find in my team" placeholder="Find a name, designation, department or location" value={orgSearch} onChange={e=>setOrgSearch(e.target.value)}/></div>
   {query?<ul className="tm-tree flat">{found.slice(0,200).map(p=>node(p,9))}{!found.length&&<li className="tm-muted">Nobody matches.</li>}</ul>
   :<ul className="tm-tree">{roots.map(p=>node(p,0))}</ul>}</div>
   <div className="tm-card"><h2>Team at a glance</h2><p className="tm-lead">{dirTeam.length} people{director?' in C-Directory':deep?' below you, down the whole chain':''}</p>
    <div className="tm-scroll"><table className="tm-tbl flat"><thead><tr><th>Department</th><th>People</th></tr></thead><tbody>{departments.slice(0,15).map(([d,n])=><tr key={d}><td>{d}</td><td>{n}</td></tr>)}</tbody></table></div>
    {dirTeam.some(noLogin)&&<p className="tm-small tm-muted">{dirTeam.filter(noLogin).length} of them have no HR Pulse login: you can still give them tasks, and you (or anyone above them) do the steps and write the updates for them.</p>}
    <h2 style={{marginTop:14}}>Late now</h2>{lateOnes.length?lateOnes.map(t=><TaskRow key={t.id} t={t}/>):<p className="tm-muted tm-small">Nothing late.</p>}</div></div>;
 };

 /* ---------- People at the location: everyone of Employee Master there, by department (18 Dec 2026) ---------- */
 const peopleView=()=>{
  if(!crowdSite)return <div className="tm-card"><h2>People at the location</h2><p className="tm-lead">Choose a location above: its people of Employee Master are listed by department, each with their tasks.</p>
   <div className="tm-picks">{ledSites.map(x=><button key={x.id} className="tm-btn" onClick={()=>setLocation(x.id)}><MapPin size={14}/> {offeredSiteLabel(x.name,x.code)||x.name}</button>)}</div></div>;
  const where=data.sites.find(x=>x.id===crowdSite),whereName=where?offeredSiteLabel(where.name,where.code)||where.name:'';
  const c=crowds[crowdSite];
  if(!c||c.state==='loading')return <div className="tm-card tm-muted">Reading the people of {whereName} from Employee Master…</div>;
  if(c.state==='failed')return <div className="tm-card"><div className="tm-note bad" role="alert">{c.error} <button className="tm-btn sm" onClick={()=>void loadCrowd(crowdSite,true)}>Try again</button></div></div>;
  // HR Pulse logins of the location that Employee Master does not hold (an office login, a Site HR) are listed too.
  const held=new Set(c.people.flatMap(keysOf));
  const logins=data.team.filter(x=>!x.fromDir&&localAt(x,where)&&!keysOf(x).some(k=>held.has(k)));
  const all=[...c.people,...logins],shown=all.filter(x=>matches(x,crowdSearch));
  const tasksOf=(x:Person)=>{const keys=keysOf(x);return scoped.filter(t=>keys.includes(t.assignee)&&open(t));};
  const groups=byDepartment(shown);
  const openCount=all.reduce((n,x)=>n+tasksOf(x).length,0),without=all.filter(noLogin).length;
  return <div className="tm-card">
   <div className="tm-bar"><div className="grow"><h2>People at {whereName}</h2>
    <p className="tm-lead" style={{margin:0}}>{all.length} people of Employee Master and HR Pulse · {openCount} open tasks · {without} with no HR Pulse login (you write the updates for them). Open a department to see its people.</p></div>
    <button className="tm-btn" onClick={()=>void loadCrowd(crowdSite,true)}><RefreshCw size={14}/> Read again</button></div>
   {c.error&&<div className="tm-note bad">{c.error}</div>}
   <div className="tm-bar"><input type="search" aria-label="Find a person at the location" placeholder="Find a name, Employee ID, designation or department" value={crowdSearch} onChange={e=>setCrowdSearch(e.target.value)}/></div>
   {!groups.length&&<p className="tm-muted">{all.length?'Nobody matches.':`Employee Master has nobody active at ${whereName}.`}</p>}
   {groups.map(([d,list])=>{const isOpen=!!crowdSearch||!!openDepts[d];const tl=list.flatMap(tasksOf);const lateN=tl.filter(late).length;
    return <div key={d} className="tm-dept">
     <button className="tm-dh" aria-expanded={isOpen} onClick={()=>setOpenDepts(o=>({...o,[d]:!isOpen}))}><span className="arr">{isOpen?'▾':'▸'}</span><b>{d}</b>
      <Chip tone="plain">{list.length} people</Chip><Chip tone={tl.length?'violet':'plain'}>{tl.length} open tasks</Chip>{lateN>0&&<Chip tone="bad">{lateN} late</Chip>}
      {list.some(noLogin)&&<Chip tone="plain">{list.filter(noLogin).length} no login</Chip>}</button>
     {isOpen&&<div className="tm-drows">{list.slice(0,80).map(x=>{const mine=tasksOf(x);return <div key={x.actor} className="tm-drow">
      <Avatar actor={x.actor} name={x.name} small/>
      <button className="tm-nm" onClick={()=>show({kind:'person',id:x.actor})}><b>{x.name}{x.employeeId&&<span className="tm-muted tm-small"> · {x.employeeId}</span>}</b>
       <small>{x.designation||x.role}{x.reportsTo?` · Reports to ${x.reportsTo}`:''}</small></button>
      <span className="tm-nstats">{mine.filter(late).length>0&&<Chip tone="bad">{mine.filter(late).length} late</Chip>}{mine.length>0&&<Chip tone="plain">{mine.length} open</Chip>}
       {noLogin(x)&&<Chip tone="warn">No login</Chip>}<button className="tm-btn sm pri" onClick={()=>setGiving([x.actor])}>Give task</button></span></div>;})}
      {list.length>80&&<p className="tm-small tm-muted">and {list.length-80} more: search to find them.</p>}</div>}</div>;})}
  </div>;
 };

 /* ---------- C-Dir check (HR logins and Directors) ---------- */
 const checkView=()=>{const d=data.directory!;return <div className="tm-card"><h2>C-Dir check</h2>
  <p className="tm-lead">These people have no HOD in Task Management until their <b>Reports to</b> is corrected in Pulse (Users &amp; Employees Masters). Nothing is guessed. Reports to is read as names: "Rahul Chadda I Mohit Chadda" is two managers, "DIRECTORS" the three Directors; capitals, dots and spaces do not matter.</p>
  {!d.ok&&<div className="tm-note bad">{d.error}</div>}
  <div className="tm-scroll"><table className="tm-tbl flat" data-smart-print="manual"><thead><tr><th>Name</th><th>Employee ID</th><th>Designation</th><th>Department</th><th>Location</th><th>Reports to (as in C-Directory)</th><th>Why</th></tr></thead><tbody>
   {d.unmatched.length?d.unmatched.map(p=><tr key={p.key}><td><b>{p.name}</b></td><td>{p.employeeId}</td><td>{p.designation}</td><td>{p.department}</td><td>{p.site}</td><td><code>{p.reportsTo||'(blank)'}</code></td><td><Chip tone={/blank/i.test(p.reason)?'warn':'bad'}>{p.reason}</Chip></td></tr>)
   :<tr><td colSpan={7} className="tm-empty">Every Reports to matches one person.</td></tr>}</tbody></table></div>
  <h2 style={{marginTop:18}}>HR logins not found in C-Directory</h2>
  <p className="tm-lead">Found by the email of the Pulse login first, then by the exact name. These logins keep HR's site-wise giving, but nobody's Reports to can reach them.</p>
  {d.unlinked.length?<div className="tm-picks">{d.unlinked.map(p=><span key={p.actor} className="tm-chip plain">{p.name} · {p.role}</span>)}</div>:<p className="tm-muted tm-small">Every HR login that opened HR Pulse is in C-Directory.</p>}</div>;};

 const tabs:[Tab,string,number|null][]=[...(dirTeam.length?[['org','My team',dirTeam.length] as [Tab,string,number]]:[]),
  ...(data.me.lead?[['people','People at the location',null] as [Tab,string,null]]:[]),
  ['team',data.me.canGiveOthers?'Team status':'My status',data.me.canGiveOthers?people.length:null],['list','All tasks',openTasks.length],['board','Board',null],['repeat','Repeating',visible.filter(t=>t.repeat&&open(t)).length],
  ...(data.directory?.canCheck?[['check','C-Dir check',data.directory.unmatched.length] as [Tab,string,number]]:[])];
 const current:Tab=tabs.some(([k])=>k===tab)?tab as Tab:data.me.hod&&dirTeam.length?'org':peopleTab?'people':'team';
 const ctx:Ctx={data,today,grant,history,name,managerOf,mineOf,proxyOf,late,act,notice,show,back,close,setGiving,setPanel,setHistory,dueText,dueTone,location:location===NO_LOCATION?'':location||crowdSite,crowds,loadCrowd};
 return <TaskCtx.Provider value={ctx}><section className="tm">
  <div className="tm-hero"><div className="tm-hero-top"><div><div className="sub">HR Pulse › Work</div><h1>Task Management</h1>
   <div className="sub">{data.me.name} · {data.me.line?.designation||data.me.role} · {data.me.scope==='all'?'All sites':placesOf(data.me.sites)} · {dLong(today)}{locationName&&<> · <b>Showing {locationName}</b></>}</div>
   {data.me.line&&<div className="sub">{data.me.hod?`HOD of ${dirTeam.length} in C-Directory`:'In C-Directory'}{data.me.line.managerNames.length>0&&<> · reports to {data.me.line.managerNames.join(', ')}</>}</div>}</div>
   <div className="tools"><button className="tm-hbtn ghost" onClick={()=>void load()} disabled={loading} aria-label="Refresh"><RefreshCw size={15}/> {loading?'Loading…':'Refresh'}</button>
    <button className="tm-hbtn" onClick={()=>setGiving([])}><Plus size={16}/> {location&&location!==NO_LOCATION?`Assign task at ${locationName}`:'Assign task'}</button></div></div>
   <div className="tm-hstats">{hero.map(([k,l,v,s,alert])=><button key={k} className={'tm-hstat'+(alert?' alert':'')} onClick={()=>{setListFilter(k);setTab('list');}}><div className="l">{l}</div><div className="v">{v}</div><div className="s">{s}</div></button>)}</div></div>
  {error&&<div className="tm-note bad" role="alert">{error}</div>}
  {data.directory&&!data.directory.ok&&<div className="tm-note bad" role="alert">{data.directory.error}</div>}
  {(locations.length>1||unplaced.length>0)&&<div className="tm-locs" role="group" aria-label="Location">
   <span className="tm-locs-l"><MapPin size={15}/> Location</span>
   <button className={!location?'on':''} aria-pressed={!location} onClick={()=>setLocation('')}>All locations <span className="n">{openAt(()=>true)}</span></button>
   {locations.map(l=>{const n=openAt(t=>t.siteId===l.value);return <button key={l.value} className={location===l.value?'on':''} aria-pressed={location===l.value} onClick={()=>setLocation(l.value)}>{l.label} <span className={'n'+(n?'':' z')}>{n}</span></button>;})}
   {unplaced.length>0&&<button className={location===NO_LOCATION?'on':''} aria-pressed={location===NO_LOCATION} title="Tasks given before tasks had a location" onClick={()=>setLocation(NO_LOCATION)}>No location <span className="n">{openAt(t=>!t.siteId)}</span></button>}
  </div>}
  <div className="tm-tabs" role="tablist">{tabs.map(([k,l,n])=><button key={k} role="tab" aria-selected={current===k} className={current===k?'on':''} onClick={()=>setTab(k)}>{k==='org'&&<Users size={15}/>}{l}{n!==null&&<span className="n">{n}</span>}</button>)}</div>
  {data.employeeMaster&&!data.employeeMaster.ok&&data.me.lead&&<div className="tm-note bad" role="alert">{data.employeeMaster.error}</div>}
  {current==='org'?orgView():current==='people'?peopleView():current==='check'?checkView():current==='team'?teamView():current==='list'?listView():current==='board'?boardView():repeatView()}
  <div className={'tm-shade'+(panel?' on':'')} onClick={close}/>
  <div className={'tm-drawer'+(panel?' on':'')} role="dialog" aria-modal="true" aria-label="Details">
   {panel?.kind==='person'&&<PersonPanel key={panel.id} actor={panel.id}/>}
   {panel?.kind==='task'&&(()=>{const t=visible.find(x=>x.id===panel.id);return t?<TaskPanel key={t.id+':'+t.version} t={t}/>:<div className="tm-dbody"><button className="tm-x" onClick={close}><X size={18}/></button><p>This task is no longer in your list.</p></div>;})()}
  </div>
  {giving&&<GiveForm key={giving.join(',')} preset={giving}/>}
 </section></TaskCtx.Provider>;

 function Progress({t}:{t:Task}){if(!t.steps.length)return <span className="tm-small tm-muted">—</span>;const d=t.steps.filter(s=>s.done).length;
  return <span className="tm-prog"><span className="pb"><i style={{width:`${d/t.steps.length*100}%`}}/></span>{d}/{t.steps.length}</span>;}
 function TaskRow({t}:{t:Task}){return <div className={'tm-trow'+(late(t)?' over':'')} onClick={()=>show({kind:'task',id:t.id})} role="button" tabIndex={0} onKeyDown={e=>{if(e.key==='Enter')show({kind:'task',id:t.id});}}>
  <div className="tt"><b>{t.title}</b><span>{t.number} · {t.category} · {t.site}</span></div><StatusChip t={t}/><DueChip t={t}/></div>;}

 function PersonPanel({actor}:{actor:string}){
  const p:Person=[data!.me,...data!.team,...crowdPeople].find(x=>x.actor===actor)||{actor,name:name(actor),role:'',scope:'none',sites:[],seenAt:null};
  const s=stats(actor),[hl,hc]=health(s);
  const recent=s.mine.flatMap(t=>t.updates.map(u=>({...u,t}))).sort((a,b)=>b.at.localeCompare(a.at)).slice(0,10);
  const canGive=actor===data!.me.actor||data!.team.some(x=>x.actor===actor)||crowdPeople.some(x=>x.actor===actor);
  return <><Head><Avatar actor={p.actor} name={p.name}/><div className="grow">{history.length>0&&<button className="tm-back" onClick={back}>‹ Back</button>}<h2>{p.name}</h2>
   <div className="tm-small tm-muted">{p.designation||p.role} · {p.department?`${p.department} · `:''}{p.scope==='all'?'All sites':p.place||placesOf(p.sites)}</div>
   {p.fromDir?<div className="tm-small tm-muted">Reports to {p.managerNames?.join(', ')||p.reportsTo||'—'}</div>:p.atSite&&<div className="tm-small tm-muted">{p.employeeId} · Reports to {p.reportsTo||'—'}</div>}
   <div style={{marginTop:6}}><Chip tone={hc} dot>{hl}</Chip>{noLogin(p)&&<> <Chip tone="warn">No HR Pulse login</Chip></>}</div></div></Head>
   <div className="tm-dbody"><div className="tm-pst"><div><b>{s.open.length}</b><span>Open</span></div><div><b className={s.late.length?'tm-red':''}>{s.late.length}</b><span>Late</span></div><div><b>{s.done.length}</b><span>Done this month</span></div><div><b>{s.ot==null?'–':s.ot+'%'}</b><span>On time</span></div></div>
    {s.quiet&&<div className="tm-note bad">No update on any open task since {ago(s.last,today)}. HR Pulse asks {noLogin(p)?'the giver':'them'} for one on Telegram after 3 days.</div>}
    {noLogin(p)&&<div className="tm-note">{p.name} has no HR Pulse login: the person who gives a task (or anyone above them, or the HR of the location) starts it, ticks its steps and finishes it for them. Once they sign in, the tasks are theirs.</div>}
    {canGive&&<div className="tm-acts"><button className="tm-btn pri" onClick={()=>setGiving([actor])}><Plus size={15}/> Assign task to {p.name.split(' ')[0]}</button></div>}
    <div className="tm-sec"><h4>Open ({s.open.length})</h4>{[...s.open].sort((a,b)=>a.due.localeCompare(b.due)).map(t=><TaskRow key={t.id} t={t}/>)}{!s.open.length&&<div className="tm-muted tm-small">Nothing open.</div>}</div>
    <div className="tm-sec"><h4>Done this month ({s.done.length})</h4>{s.done.map(t=><TaskRow key={t.id} t={t}/>)}{!s.done.length&&<div className="tm-muted tm-small">None yet.</div>}</div>
    <div className="tm-sec"><h4>Latest updates</h4><div className="tm-tl">{recent.map((u,i)=><div key={i}><b>{u.t.title}</b><br/>{u.text}<small>{name(u.by)} · {when(u.at)}</small></div>)}{!recent.length&&<div className="tm-muted tm-small">No updates.</div>}</div></div></div></>;
 }
}

/* The task panel and the assign form keep what is being typed: they live outside the page (a component made inside
   it would start again at every refresh) and read the page's helpers from this context. */
type Ctx={data:TasksAnswer;today:string;grant:string;history:Panel[];name:(actor:string)=>string;managerOf:(t:Task)=>boolean;mineOf:(t:Task)=>boolean;proxyOf:(t:Task)=>boolean;late:(t:Task)=>boolean;
 act:(input:Record<string,unknown>,done?:string)=>Promise<Record<string,unknown>|null>;notice:(message:string)=>void;show:(next:Panel)=>void;back:()=>void;close:()=>void;
 setGiving:(value:string[]|null)=>void;setPanel:(value:Panel)=>void;setHistory:(value:Panel[])=>void;dueText:(t:Task)=>string;dueTone:(t:Task)=>string;location:string;
 crowds:Record<string,Crowd>;loadCrowd:(siteId:string,again?:boolean)=>Promise<void>};
const TaskCtx=createContext<Ctx|null>(null);
const useTasks=()=>useContext(TaskCtx)!;
function DueChip({t}:{t:Task}){const c=useTasks();return <Chip tone={c.dueTone(t)}>{c.dueText(t)}</Chip>;}
function StatusChip({t}:{t:Task}){const c=useTasks();return <Chip tone={TONE[t.status]} dot>{c.data.status[t.status]||t.status}</Chip>;}
function Head({children}:{children:React.ReactNode}){const c=useTasks();return <div className="tm-dhead">{children}<button className="tm-x" onClick={c.close} aria-label="Close"><X size={18}/></button></div>;}

 function TaskPanel({t}:{t:Task}){
  const {data,today,grant,history,name,managerOf,mineOf,proxyOf,late,act,notice,show,back}=useTasks();
  const own=mineOf(t),proxy=proxyOf(t),mine=own||proxy,giver=t.givenBy===data!.me.actor,manager=managerOf(t);
  const[form,setForm]=useState<''|'wait'|'back'|'move'|'date'|'ask'|'cancel'|'reopen'>('');
  const[note,setNote]=useState(''),[reason,setReason]=useState(''),[to,setTo]=useState(''),[date,setDate]=useState(t.due),[busy,setBusy]=useState(false);
  const base={id:t.id,version:t.version};
  const run=async(input:Record<string,unknown>,done:string)=>{setBusy(true);await act(input,done);setBusy(false);};
  const selfCheck=!t.checkNeeded||t.givenBy===t.assignee;
  const buttons:[string,string,()=>void][]=[];
  if(mine&&['TODO','WAITING'].includes(t.status))buttons.push([t.status==='WAITING'?'Back to in progress':'Start work','pri',()=>void run({action:'start',...base},'Started.')]);
  const closesNow=selfCheck||(proxy&&giver);
  if(mine&&['TODO','DOING','WAITING'].includes(t.status))buttons.push([closesNow?'Finish and close':'Send for checking','pri',()=>void run({action:'submit',...base},closesNow?'Closed.':`Sent to ${name(t.givenBy)} for checking.`)]);
  if(mine&&['TODO','DOING'].includes(t.status))buttons.push(['Waiting on someone','',()=>setForm('wait')]);
  if(manager&&!own&&t.status==='REVIEW'){buttons.push(['Check and close','okb',()=>void run({action:'close',...base},'Checked and closed.')]);buttons.push(['Send back','badb',()=>setForm('back')]);}
  if(giver&&!own&&!proxy&&['TODO','DOING','WAITING'].includes(t.status))buttons.push(['Close now','',()=>void run({action:'close',...base},'Closed.')]);
  if(manager&&open(t)&&(!own||giver)){buttons.push(['Give to someone else','',()=>setForm('move')]);buttons.push(['Change date','',()=>setForm('date')]);}
  if(own&&!giver&&open(t))buttons.push(['Ask for more time','',()=>setForm('ask')]);
  if(manager&&open(t)&&(!own||giver))buttons.push(['Cancel task','badb',()=>setForm('cancel')]);
  if(manager&&!open(t)&&(!own||giver))buttons.push(['Open again','',()=>setForm('reopen')]);
  // A task moves only to someone of its location (the server checks it too).
  const taskSite=data!.sites.find(x=>x.id===t.siteId);
  const targets=[data!.me,...data!.team].filter(p=>!keysOf(p).includes(t.assignee)&&p.actor!==t.assignee&&(!t.siteId||!taskSite||p.actor===data!.me.actor||p.fromDir||worksAt(p,taskSite)));
  async function attach(file:File|undefined){
   if(!file)return;if(file.size>data!.fileMax)return notice('The file is larger than 3 MB.');
   setBusy(true);try{await act({action:'attach',id:t.id,name:file.name,data:await toBase64(file)},`Attached ${file.name}.`);}catch(e){notice((e as Error).message);}finally{setBusy(false);}
  }
  async function openFile(f:TaskFile){
   try{const r=await api<{name:string;type:string;data:string}>(grant,`tasks?file=${encodeURIComponent(f.id)}`);
    const bytes=Uint8Array.from(atob(r.data),c=>c.charCodeAt(0)),url=URL.createObjectURL(new Blob([bytes],{type:r.type}));
    const a=document.createElement('a');a.href=url;a.download=r.name;a.click();setTimeout(()=>URL.revokeObjectURL(url),10000);}
   catch(e){notice((e as Error).message);}
  }
  const need=form==='wait'?'Waiting on whom or what?':form==='back'?'What is still missing?':form==='move'||form==='date'||form==='cancel'||form==='reopen'||form==='ask'?'Reason (needed)':'';
  const submitForm=()=>{
   if(form==='wait')void run({action:'wait',...base,waitingOn:reason},'Marked as waiting.');
   if(form==='back')void run({action:'sendBack',...base,reason},'Sent back.');
   if(form==='move')void run({action:'reassign',...base,to,reason},`Given to ${name(to)}.`);
   if(form==='date')void run({action:'redate',...base,due:date,reason},'Date changed.');
   if(form==='ask')void run({action:'askTime',id:t.id,due:date,reason},`${name(t.givenBy)} will be asked on Telegram.`);
   if(form==='cancel')void run({action:'cancel',...base,reason},'Cancelled.');
   if(form==='reopen')void run({action:'reopen',...base,reason},'Opened again.');
  };
  return <><Head><div className="grow">{history.length>0&&<button className="tm-back" onClick={back}>‹ Back</button>}<div className="tm-small tm-muted">{t.number} · {t.category}</div><h2>{t.title}</h2>
   <div className="tm-chips"><StatusChip t={t}/><DueChip t={t}/><Chip tone={t.priority==='High'?'bad':t.priority==='Medium'?'warn':'plain'}>{t.priority} priority</Chip>{t.repeat&&<Chip tone="violet">↻ {data!.repeats[t.repeat]}</Chip>}</div></div></Head>
   <div className="tm-dbody">
    <div className="tm-meta"><div><small>Given to</small><button className="tm-link" onClick={()=>show({kind:'person',id:t.assignee})}><Avatar actor={t.assignee} name={name(t.assignee)} small/> {name(t.assignee)}</button></div>
     <div><small>Given by</small>{name(t.givenBy)}</div><div><small>Location</small>{t.site}</div>
     <div><small>Finish by</small>{dLong(t.due)}{t.due!==t.firstDue&&<span className="tm-small tm-muted"> (first date {dLong(t.firstDue)})</span>}{late(t)&&<b className="tm-red"> · {days(t.due,today)} days late</b>}</div></div>
    {proxy&&<div className="tm-note">{name(t.assignee)} has no HR Pulse login: you do the steps and write the updates for them.</div>}
    {t.status==='WAITING'&&t.waitingOn&&<div className="tm-note warn">⏳ Waiting on: <b>{t.waitingOn}</b></div>}
    {t.details&&<p className="tm-details">{t.details}</p>}
    <div className="tm-acts">{buttons.length?buttons.map(([l,c,f])=><button key={l} className={`tm-btn ${c}`} onClick={f} disabled={busy}>{l}</button>):<span className="tm-small tm-muted">You can read this task and write an update.</span>}</div>
    {form&&<div className="tm-inl">{form==='move'&&<select aria-label="Give to" value={to} onChange={e=>setTo(e.target.value)}><option value="">Choose a person…</option>{targets.map(p=><option key={p.actor} value={p.actor}>{p.name} · {p.designation||p.role}</option>)}</select>}
     {(form==='date'||form==='ask')&&<input type="date" aria-label="New date" value={date} min={today} onChange={e=>setDate(e.target.value)}/>}
     <input aria-label={need} placeholder={need} value={reason} onChange={e=>setReason(e.target.value)} maxLength={500}/>
     <button className="tm-btn pri sm" disabled={busy||reason.trim().length<3||(form==='move'&&!to)} onClick={submitForm}>Save</button><button className="tm-btn sm" onClick={()=>{setForm('');setReason('');}}>Cancel</button>
     {(form==='date'||form==='ask')&&<div className="tm-small tm-muted full">The first date stays on record: "on time" is judged by it.</div>}</div>}
    {t.steps.length>0&&<div className="tm-sec"><h4>Steps · {t.steps.filter(s=>s.done).length} of {t.steps.length}</h4>{t.steps.map((s,i)=><label key={i} className={'tm-ck'+(s.done?' done':'')}>
     <input type="checkbox" checked={s.done} disabled={!mine||!open(t)||busy} onChange={e=>void run({action:'step',id:t.id,index:i,done:e.target.checked},'')}/><span>{s.text}</span></label>)}</div>}
    {t.employees.length>0&&<div className="tm-sec"><h4>Employees in this task ({t.employees.length})</h4><div className="tm-empl">{t.employees.slice(0,40).map(e=><span key={e}>{e}</span>)}{t.employees.length>40&&<span>+{t.employees.length-40} more</span>}</div></div>}
    <div className="tm-sec"><h4>Proof{t.proofNeeded?' (needed to finish)':''}</h4>
     {t.files.map(f=><button key={f.id} className="tm-file" onClick={()=>void openFile(f)}>📎 {f.name} <span className="tm-muted tm-small">{Math.ceil(f.size/1024)} KB · {name(f.by)} · {when(f.at)}</span></button>)}
     {(mine||giver)&&open(t)?<label className="tm-proof"><input type="file" accept="application/pdf,image/jpeg,image/png" onChange={e=>{void attach(e.target.files?.[0]);e.target.value='';}} disabled={busy}/>Add a photo or PDF (up to 3 MB)</label>
      :!t.files.length&&<div className="tm-muted tm-small">No file.</div>}</div>
    <div className="tm-sec"><h4>Updates</h4><textarea className="tm-cm" aria-label="Write an update" value={note} onChange={e=>setNote(e.target.value)} maxLength={1000} placeholder={own?'What is done, what is left (the person who gave it sees this)':proxy?`What ${name(t.assignee)} has done, what is left`:'Write an update (the person doing it is told on Telegram)'}/>
     <div className="tm-right"><button className="tm-btn sm pri" disabled={busy||note.trim().length<2} onClick={()=>void run({action:'comment',id:t.id,text:note.trim()},'Update added.').then(()=>setNote(''))}><Send size={14}/> Add update</button></div>
     <div className="tm-tl">{t.updates.map((u,i)=><div key={i}>{u.text}<small>{name(u.by)} · {when(u.at)}</small></div>)}</div></div></div></>;
 }

 function GiveForm({preset}:{preset:string[]}){
  const {data,today,name,act,setGiving,setPanel,setHistory,location,crowds,loadCrowd}=useTasks();
  const me=data!.me,team=data!.team;
  const offered=siteIdChoices(data!.sites,location);
  // The location to start with: the one the page shows, the only one there is, or the one site of the person picked.
  const presetPerson=()=>preset.length===1?[...team,...Object.values(crowds).flatMap(c=>c.state==='ok'?c.people:[])].find(p=>p.actor===preset[0]):undefined;
  const first=()=>{
   if(location)return location;
   if(offered.length===1)return offered[0].value;
   const person=presetPerson();
   return person&&person.scope!=='all'?offered.find(o=>localAt(person,data!.sites.find(x=>x.id===o.value)))?.value||'':'';
  };
  const[f,setF]=useState({title:'',category:data!.categories[0],siteId:first(),priority:'Medium',due:'',details:'',steps:'',repeat:'',employees:'',proofNeeded:false,checkNeeded:true});
  const[picked,setPicked]=useState<string[]>(preset.length?preset:me.canGiveOthers?[]:[me.actor]),[msg,setMsg]=useState(''),[busy,setBusy]=useState(false),[everySite,setEverySite]=useState(false);
  const[awayShown,setAwayShown]=useState(false),[find,setFind]=useState(''),[openGroups,setOpenGroups]=useState<Record<string,boolean>>({});
  const set=(k:keyof typeof f,v:string|boolean)=>setF(x=>({...x,[k]:v}));
  const site=data!.sites.find(x=>x.id===f.siteId);
  const placeName=offered.find(o=>o.value===f.siteId)?.label||site?.name||'';
  // Everyone of the location in Employee Master (18 Dec 2026, question 1), for a login that leads it.
  const leads=!!me.lead&&!!site&&worksAt(me,site);
  useEffect(()=>{if(leads)void loadCrowd(f.siteId);},[leads,f.siteId,loadCrowd]);
  const crowd=leads?crowds[f.siteId]:undefined,crowdList=crowd?.state==='ok'?crowd.people:[];
  const held=new Set(crowdList.flatMap(keysOf));
  // HR's site-wise logins of the location that Employee Master does not hold, beside the location's people.
  const hrPeople=team.filter(p=>!p.fromDir);
  const loginsHere=hrPeople.filter(p=>p.actor!==me.actor&&localAt(p,site)&&!keysOf(p).some(k=>held.has(k)));
  const local=[...crowdList,...loginsHere];
  const allSite=hrPeople.filter(p=>p.actor!==me.actor&&p.scope==='all');
  // The C-Directory team (HOD teams, 17 Dec 2026): those at the location first, the rest on asking (question 6).
  const localKeys=new Set(local.flatMap(keysOf));
  const crew=team.filter(p=>p.fromDir&&!keysOf(p).some(k=>localKeys.has(k))&&matches({...p,department:`${p.department||''} ${p.place||''}`},find));
  const crewHere=crew.filter(p=>localAt(p,site)),crewAway=crew.filter(p=>!localAt(p,site));
  const crewShown=[...crewHere,...(awayShown||crewAway.some(p=>picked.includes(p.actor))?crewAway:[])].sort((a,b)=>(a.depth||0)-(b.depth||0)||a.name.localeCompare(b.name));
  const crewGroups=[...crewShown.reduce((m,p)=>{const g=groupOf(p,me.name);return m.set(g,[...(m.get(g)||[]),p]);},new Map<string,Person[]>())];
  const hasCrew=team.some(p=>p.fromDir);
  const localGroups=byDepartment(local.filter(p=>matches(p,find)));
  const choices=[me,...team,...crowdList];
  function chooseSite(id:string){
   const next=data!.sites.find(x=>x.id===id);
   setF(x=>({...x,siteId:id}));
   setPicked(list=>list.filter(a=>{const p=choices.find(x=>x.actor===a);return a===me.actor||(!!p&&(p.fromDir||worksAt(p,next)));}));
  }
  async function save(){
   if(!f.siteId)return setMsg('Choose the location first.');
   if(f.title.trim().length<4)return setMsg('Write what needs to be done.');if(!picked.length)return setMsg('Pick at least one person.');if(!f.due)return setMsg('Choose the finish date.');
   if(picked.length>GIVE_MAX)return setMsg(`At most ${GIVE_MAX} people at once: ${picked.length} are ticked.`);
   setBusy(true);
   const r=await act({action:'create',...f,assignees:picked,steps:f.steps.split('\n').map(s=>s.trim()).filter(Boolean)},picked.length>1?`${picked.length} tasks made at ${placeName}, one for each person.`:`Task given to ${nameOf(picked[0])} at ${placeName}.`) as {made?:{id:string}[]}|null;
   setBusy(false);
   if(r?.made?.length){setGiving(null);setPanel({kind:'task',id:r.made[0].id});setHistory([]);}
  }
  const nameOf=(actor:string)=>choices.find(p=>p.actor===actor)?.name||name(actor);
  const toggle=(list:Person[],on:boolean)=>setPicked(x=>on?[...new Set([...x,...list.map(p=>p.actor)])]:x.filter(a=>!list.some(p=>p.actor===a)));
  const pick=(p:Person)=><label key={p.actor} className={'tm-pick'+(picked.includes(p.actor)?' on':'')}><input type="checkbox" checked={picked.includes(p.actor)} onChange={e=>setPicked(x=>e.target.checked?[...x,p.actor]:x.filter(a=>a!==p.actor))}/>
   <Avatar actor={p.actor} name={p.name} small/>{p.actor===me.actor?'Me':p.name} <em>{p.employeeId?`${p.employeeId} · `:''}{p.designation||p.role}{p.fromDir&&p.place&&!localAt(p,site)?` · ${p.place}`:''}</em>{noLogin(p)&&<span className="tm-chip warn" title="No HR Pulse login: you do the steps for them">No login</span>}</label>;
  return <div className="tm-modal" role="dialog" aria-modal="true" aria-label="Assign a task" onClick={e=>{if(e.target===e.currentTarget)setGiving(null);}}><div className="tm-mbox">
   <div className="tm-dhead"><div className="grow"><h2>Assign a task</h2><div className="tm-small tm-muted">Each person ticked gets their own copy, so each one's status is seen separately.</div></div><button className="tm-x" onClick={()=>setGiving(null)} aria-label="Close"><X size={18}/></button></div>
   <div className="tm-dbody"><div className="tm-form">
    <label className="full tm-where">Location (the task is for this location only)<select aria-label="Location" value={f.siteId} onChange={e=>chooseSite(e.target.value)} autoFocus={!f.siteId}>{offered.length!==1&&<option value="">Choose the location…</option>}{offered.map(s=><option key={s.value} value={s.value}>{s.label}</option>)}</select></label>
    <label className="full">What needs to be done<input value={f.title} onChange={e=>set('title',e.target.value)} maxLength={160} placeholder="e.g. Collect PF nomination forms of new joiners" autoFocus={!!f.siteId}/></label>
    <label>Type of work<select value={f.category} onChange={e=>set('category',e.target.value)}>{data!.categories.map(c=><option key={c}>{c}</option>)}</select></label>
    <div className="full tm-lbl"><span>Give to{site&&<span className="tm-muted"> · {leads?`everyone of ${placeName} in Employee Master${hasCrew?', and your team':''}`:hasCrew?'your team from C-Directory':`only people of ${placeName}`}</span>}</span>
     {picked.length>0&&<div className="tm-pickbar"><span className="tm-small"><b>{picked.length}</b> ticked{picked.length>GIVE_MAX?` · at most ${GIVE_MAX} at once`:''}</span><button type="button" className="tm-btn sm" onClick={()=>setPicked([])}>Clear</button></div>}
     {!site?<div className="tm-note">Choose the location first: only the people who work there are shown.</div>:<>
      <div className="tm-picks" style={{marginBottom:8}}>{pick(me)}</div>
      {(leads||team.filter(p=>p.fromDir).length>15)&&<input className="tm-find" type="search" aria-label="Find a person" placeholder="Find a name, Employee ID, designation or department" value={find} onChange={e=>setFind(e.target.value)}/>}
      {leads&&<div className="tm-crew">
       {crowd?.state==='loading'||!crowd?<div className="tm-small tm-muted">Reading the people of {placeName} from Employee Master…</div>
       :crowd.state==='failed'?<div className="tm-note bad">{crowd.error} <button type="button" className="tm-btn sm" onClick={()=>void loadCrowd(f.siteId,true)}>Try again</button></div>
       :<>{crowd.error&&<div className="tm-note bad">{crowd.error}</div>}
        <div className="tm-small tm-muted">{local.length} people of {placeName}. Open a department, or search; "Tick all" ticks the whole department.</div>
        {localGroups.map(([g,list])=>{const isOpen=!!find||!!openGroups[g];const all=list.every(p=>picked.includes(p.actor));const n=list.filter(p=>picked.includes(p.actor)).length;
         return <div key={g} className="tm-grp"><div className="gh"><button type="button" className="tm-link" aria-expanded={isOpen} onClick={()=>setOpenGroups(o=>({...o,[g]:!isOpen}))}>{isOpen?'▾':'▸'} {g}</button> <span className="tm-chip plain">{list.length}</span>{n>0&&<span className="tm-chip violet">{n} ticked</span>}
           <button type="button" className="tm-btn sm" onClick={()=>toggle(list,!all)}>{all?'Untick all':`Tick all ${list.length}`}</button></div>
          {isOpen&&<div className="tm-picks">{list.slice(0,120).map(pick)}{list.length>120&&<span className="tm-small tm-muted">and {list.length-120} more: search to find them</span>}</div>}</div>;})}
        {!localGroups.length&&<div className="tm-small tm-muted">{local.length?'Nobody matches.':`Employee Master has nobody active at ${placeName}.`}</div>}</>}
      </div>}
      {hasCrew&&<div className="tm-crew">
       {crewGroups.map(([g,list])=><div key={g} className="tm-grp"><div className="gh">{g} <span className="tm-chip plain">{list.length}</span>
         {list.length>1&&<button type="button" className="tm-btn sm" onClick={()=>toggle(list,true)}>Tick all {list.length}</button>}</div>
        <div className="tm-picks">{list.map(pick)}</div></div>)}
       {!crewShown.length&&!leads&&<div className="tm-small tm-muted">Nobody of your team works at {placeName}{find?' with that name':''}.</div>}
       {crewAway.length>0&&!crewAway.some(p=>picked.includes(p.actor))&&<button type="button" className="tm-link tm-small" onClick={()=>setAwayShown(x=>!x)}>{awayShown?`Hide the ${crewAway.length} of your team based at other locations`:`Also show the ${crewAway.length} of your team based at other locations`}</button>}
      </div>}
      {!leads&&!hasCrew&&<div className="tm-picks">{loginsHere.map(pick)}</div>}
      {me.canGiveOthers&&allSite.length>0&&<>{(everySite||allSite.some(p=>picked.includes(p.actor)))&&<div className="tm-picks">{allSite.map(pick)}</div>}
       {!everySite&&!allSite.some(p=>picked.includes(p.actor))&&<button type="button" className="tm-link tm-small" onClick={()=>setEverySite(true)}>Also show the {allSite.length} logins of every site (they work at {placeName} too)</button>}</>}
     </>}
     {!me.canGiveOthers&&<div className="tm-small tm-muted">Your login gives tasks to itself. Site HR, Office HR, PM, Regional HR, the Directors and HODs give tasks to others.</div>}</div>
    <label>Priority<select value={f.priority} onChange={e=>set('priority',e.target.value)}>{data!.priorities.map(p=><option key={p}>{p}</option>)}</select></label>
    <label>Finish by<input type="date" value={f.due} min={today} onChange={e=>set('due',e.target.value)}/></label>
    <label className="full">Details<textarea rows={2} value={f.details} onChange={e=>set('details',e.target.value)} maxLength={2000} placeholder="Anything the person should know"/></label>
    <label className="full">Steps (one per line, optional)<textarea rows={3} value={f.steps} onChange={e=>set('steps',e.target.value)} placeholder={'Get list from Employee Master\nCollect forms\nUpload scanned copy'}/></label>
    <label>Repeat<select value={f.repeat} onChange={e=>set('repeat',e.target.value)}>{Object.entries(data!.repeats).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
    <label>Link employees (codes)<input value={f.employees} onChange={e=>set('employees',e.target.value)} placeholder="CMPL6219, CMPL6220"/></label>
    <div className="full tm-checks"><label><input type="checkbox" checked={f.proofNeeded} onChange={e=>set('proofNeeded',e.target.checked)}/> Proof needed to finish (photo / PDF)</label>
     <label><input type="checkbox" checked={f.checkNeeded} onChange={e=>set('checkNeeded',e.target.checked)}/> I check it before it closes</label></div>
   </div></div>
   <div className="tm-mfoot"><span className="tm-small tm-red grow">{msg}</span><button className="tm-btn" onClick={()=>setGiving(null)}>Cancel</button><button className="tm-btn pri" disabled={busy} onClick={()=>void save()}>{busy?'Saving…':'Assign'}</button></div>
  </div></div>;
 }
