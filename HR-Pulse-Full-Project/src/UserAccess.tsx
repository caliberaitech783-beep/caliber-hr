import {useEffect,useMemo,useState} from 'react';
import SmartPrintToolbar from './smartPrint/SmartPrintToolbar';
import {listKey} from './smartPrint/smartPrintModel';
import {matchesSmartSearch} from '../server/smart-search.mjs';
import {api,type Profile} from './api';
import {CATALOG,FIXED,KEYS,LEVELS,cell,effective,keyOf,labelOf,sameCell,type AccessCell,type AccessCells} from '../server/user-access-catalog.mjs';
import {OFFERED_SITES,offeredSiteLabel} from './offeredSites';
import './user-access.css';
/* Administration & Settings › User Access (owner, 18 Dec 2026: "Yes, build it" after docs/User-Access-Preview.html).
   The Directors and an all-site Admin login give each HR login a role and change single lines: No access / View / Edit
   for every menu and sub menu, with Delete, Print / Export and Import. Server: server/user-access.mjs. Everything is
   plain <div>s: the app paints every <header>, <aside> and <nav>.
   Locations (owner, 18 Dec 2026: "add site/location option and can get one or more location for the user", "Yes,
   replace Pulse"): one or more of the ten offered locations per user; in HR Pulse they replace the sites Pulse gives.
   None ticked = as in Pulse. They can be set while the menus stay as before (ALL_MENUS in the Role list). */
type UserRow={actor:string;name:string;pulseRole:string;sites:string[];seenAt:string|null;kind:'director'|'fixed'|'hr';mode:'fixed'|'set'|'waiting'|'asBefore';role:string;own:AccessCells;version:number;locations?:string[]|null;updatedBy:string;updatedAt:string|null};
type RoleRow={name:string;description:string;access:AccessCells;version:number};
type HistoryRow={actor:string;action:string;at:string;detail:{user?:string;role?:string;reason?:string;changes?:string[];first?:boolean;newNeedRole?:boolean;telegram?:boolean;roleBefore?:string|null;menus?:boolean;sites?:string[]|null;sitesBefore?:string[]|null}};
type SiteRow={code:string;name:string};
type Data={canWrite:boolean;me?:string;sites?:SiteRow[];own:{role:string;cells:AccessCells;waiting:boolean}|null;roles?:RoleRow[];users?:UserRow[];settings?:{newNeedRole:boolean;newFrom:string|null;telegram:boolean};history?:HistoryRow[]};
type Editing={type:'user';actor:string}|{type:'role';name:string;fresh?:boolean};
const TABS=['Users','Role templates','Change history','Settings'] as const;
/* The Role list's first choice: the menus are not set here (every menu, as before), only the locations may be. */
const ALL_MENUS='#all';
/* The ten offered locations as Site Master holds them: one tick per location, every Site Master line of it together
   (Gauri Pauni has two). A saved site that is not one of the ten keeps a tick of its own. */
export function placesOf(sites:SiteRow[],keep:string[]=[]){
  const low=(v:string)=>v.toLowerCase();
  const places=OFFERED_SITES.map(o=>({label:o.label,codes:sites.filter(s=>offeredSiteLabel(s.name,s.code)===o.label).map(s=>s.code)})).filter(p=>p.codes.length);
  const offered=new Set(places.flatMap(p=>p.codes.map(low)));
  keep.filter(code=>!offered.has(low(code))).forEach(code=>places.push({label:sites.find(s=>low(s.code)===low(code))?.name||code,codes:[code]}));
  return places;
}
const sameSites=(a:string[],b:string[])=>a.length===b.length&&[...a].sort().join('|').toLowerCase()===[...b].sort().join('|').toLowerCase();
const when=(at:string|null)=>at?new Date(at).toLocaleString('en-GB',{timeZone:'Asia/Kolkata',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',hour12:true}).replace(/\//g,'-'):'—';
const initials=(name:string)=>name.split(/\s+/).map(w=>w[0]||'').join('').slice(0,2).toUpperCase()||'?';
const openMenus=(cells:AccessCells)=>CATALOG.filter(m=>(m.subs.length?m.subs.map(s=>s.key):[m.menu]).some(key=>cells[key]?.lv>0)).length;
const words=(c:AccessCell)=>!c.lv?LEVELS[0]:[LEVELS[c.lv],c.del&&'Delete',c.imp&&'Import',!c.exp&&'no Print / Export'].filter(Boolean).join(' + ');
const linesChanged=(before:AccessCells,after:AccessCells)=>KEYS.filter(key=>!FIXED[key]&&!sameCell(before[key],after[key]));
const MODE:Record<UserRow['mode'],[string,string]>={fixed:['Fixed','ua-mute'],set:['Set','ua-good'],waiting:['No role yet','ua-bad'],asBefore:['As before: every menu','ua-warn']};

/* Print / Export of the access rights (owner, 21 Dec 2026): every menu and every sub menu, open on the screen or not,
   as ticked now. Shared with the role templates. */
const MATRIX_COLUMNS=[{key:'menu',label:'Menu'},{key:'sub',label:'Sub menu'},{key:'access',label:'Access'},{key:'del',label:'Delete'},{key:'exp',label:'Print / Export'},{key:'imp',label:'Import'},{key:'changed',label:'Different from the role'}];
export function matrixRows(work:AccessCells,base?:AccessCells){
  return CATALOG.flatMap(m=>(m.subs.length?m.subs.map(s=>({key:s.key,sub:s.label})):[{key:m.menu,sub:''}]).map(({key,sub})=>{
    const c=work[key],yes=(on:boolean)=>on?'Yes':'No';
    return FIXED[key]?{menu:m.label,sub,access:FIXED[key]+' · not set here',del:'',exp:'',imp:'',changed:''}
      :{menu:m.label,sub,access:LEVELS[c.lv],del:yes(c.del),exp:yes(c.exp),imp:yes(c.imp),changed:base&&!sameCell(c,base[key])?'Yes':''};}));
}
export function AccessMatrix({work,base,set,readOnly=false,title='Access rights'}:{title?:string;work:AccessCells;base?:AccessCells;set:(next:AccessCells)=>void;readOnly?:boolean}){
  const[open,setOpen]=useState<Record<string,boolean>>({});
  const put=(keys:string[],lv:number)=>{const next={...work};keys.forEach(key=>{if(!FIXED[key])next[key]=cell({...work[key],lv,exp:lv>0?(work[key]?.lv>0?work[key].exp:true):false});});set(next);};
  const tick=(key:string,field:'del'|'exp'|'imp',value:boolean)=>set({...work,[key]:cell({...work[key],[field]:value})});
  const seg=(name:string,keys:string[],lv:number)=><span className={'ua-seg'+(lv<0?' ua-mixed':'')} role="group" aria-label={'Access to '+name} title={lv<0?'Sub menus differ':undefined}>
    {LEVELS.map((label,i)=><button type="button" key={label} className={lv===i?'ua-on ua-l'+i:''} aria-pressed={lv===i} disabled={readOnly} onClick={()=>put(keys,i)}>{label}</button>)}</span>;
  const box=(key:string,name:string,field:'del'|'exp'|'imp',label:string)=>{const c=work[key];
    return <input type="checkbox" aria-label={label+': '+name} checked={c[field]} disabled={readOnly||c.lv===0||(field!=='exp'&&c.lv<2)} onChange={e=>tick(key,field,e.target.checked)}/>;};
  const row=(key:string,name:string,sub:boolean)=>FIXED[key]
    ?<tr key={key} className={sub?'ua-sub':'ua-menu'}><td>🔒 {name}</td><td colSpan={4} className="ua-quiet">{FIXED[key]} · not set here</td></tr>
    :<tr key={key} className={sub?'ua-sub':'ua-menu'}><td>{name}{base&&!sameCell(work[key],base[key])&&<span className="ua-changed" title="Different from the role"> ● changed</span>}</td>
      <td>{seg(name,[key],work[key].lv)}</td><td>{box(key,name,'del','Delete')}</td><td>{box(key,name,'exp','Print / Export')}</td><td>{box(key,name,'imp','Import')}</td></tr>;
  let group:string|null=null;
  return <><SmartPrintToolbar title={title} subtitle="User Access" list={listKey('Access rights',MATRIX_COLUMNS)} columns={MATRIX_COLUMNS} read={()=>({columns:MATRIX_COLUMNS,rows:matrixRows(work,base)})}/>
  <div className="ua-tablewrap ua-matrix"><table data-smart-print="manual"><thead><tr><th>Menu</th><th>Access</th><th>Delete</th><th>Print / Export</th><th>Import</th></tr></thead><tbody>
    {CATALOG.flatMap(m=>{const out=[];
      if(m.group!==group){group=m.group;out.push(<tr key={'g'+m.menu} className="ua-group"><td colSpan={5}>{m.group||'Top'}</td></tr>);}
      if(!m.subs.length){out.push(row(m.menu,m.label,false));return out;}
      const keys=m.subs.map(s=>s.key).filter(key=>!FIXED[key]),levels=new Set(keys.map(key=>work[key].lv)),lv=levels.size===1?[...levels][0]:-1;
      const changed=!!base&&keys.some(key=>!sameCell(work[key],base[key]));
      out.push(<tr key={m.menu} className="ua-menu"><td><button type="button" className="ua-toggle" aria-expanded={!!open[m.menu]} aria-label={(open[m.menu]?'Hide':'Show')+' sub menus of '+m.label} onClick={()=>setOpen(o=>({...o,[m.menu]:!o[m.menu]}))}>{open[m.menu]?'▾':'▸'}</button>{m.label} <span className="ua-quiet">({m.subs.length})</span>{changed&&<span className="ua-changed"> ● changed</span>}</td>
        <td>{seg(m.label,keys,lv)}</td><td colSpan={3} className="ua-quiet">{lv<0?'Sub menus differ: open to see':'Sets every sub menu'}</td></tr>);
      if(open[m.menu])m.subs.forEach(s=>out.push(row(s.key,s.label,true)));
      return out;})}
  </tbody></table></div></>;
}
export function ViewAs({cells,title}:{cells:AccessCells;title:string}){
  let group:string|null=null;
  const lines=CATALOG.flatMap(m=>{const subs=(m.subs.length?m.subs.map(s=>({key:s.key,label:s.label})):[{key:m.menu,label:''}]).filter(s=>!FIXED[s.key]&&cells[s.key]?.lv>0);
    if(!subs.length)return [];const out=[];
    if(m.group!==group){group=m.group;if(m.group)out.push(<div key={'g'+m.menu} className="ua-sb-group">{m.group}</div>);}
    out.push(<div key={m.menu} className="ua-sb-menu"><span>{m.label}</span>{!m.subs.length&&<em>{LEVELS[cells[m.menu].lv]}</em>}</div>);
    if(m.subs.length)subs.forEach(s=>out.push(<div key={s.key} className="ua-sb-sub"><span>{s.label}</span><em>{LEVELS[cells[s.key].lv]}</em></div>));
    return out;});
  return <div className="ua-card ua-side"><h3>{title}</h3><p className="ua-quiet">The side menu this login will see after Save.</p>
    <div className="ua-sidebar" aria-label="Side menu preview">{lines.length?lines:<div>Nothing: this login would see no menu.</div>}</div></div>;
}

export default function UserAccess({grant,profile,notice}:{grant:string;profile:Profile;notice:(message:string)=>void}){
  const[data,setData]=useState<Data|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const[tab,setTab]=useState<typeof TABS[number]>('Users'),[editing,setEditing]=useState<Editing|null>(null);
  const[work,setWork]=useState<AccessCells>({}),[role,setRole]=useState(''),[roleName,setRoleName]=useState(''),[roleAbout,setRoleAbout]=useState('');
  const[find,setFind]=useState(''),[show,setShow]=useState(''),[asking,setAsking]=useState<''|'save'|'clear'|'copy'>(''),[reason,setReason]=useState(''),[copyFrom,setCopyFrom]=useState(''),[locs,setLocs]=useState<string[]>([]);
  const[newNeedRole,setNewNeedRole]=useState(false),[telegram,setTelegram]=useState(true);
  const take=(value:Data)=>{setData(value);if(value.settings){setNewNeedRole(value.settings.newNeedRole);setTelegram(value.settings.telegram);}};
  useEffect(()=>{let live=true;api<Data>(grant,'user-access').then(value=>{if(live)take(value);},e=>{if(live)setError((e as Error).message);});return()=>{live=false;};},[grant]);
  const roles=data?.roles||[],users=data?.users||[];
  const roleCells=(name:string)=>effective(roles.find(r=>r.name===name)?.access,{});
  const cellsOfUser=(u:UserRow)=>effective(roles.find(r=>r.name===u.role)?.access,u.own);
  const user=editing?.type==='user'?users.find(u=>u.actor===editing.actor):undefined;
  const roleRow=editing?.type==='role'?roles.find(r=>r.name===editing.name):undefined;
  const base=useMemo(()=>editing?.type==='user'?roleCells(role):undefined,[editing,role,data]);
  const saved:AccessCells|null=user?(user.mode==='set'?cellsOfUser(user):null):roleRow?effective(roleRow.access,{}):null;
  const menusOn=role!==ALL_MENUS,changed=saved&&menusOn?linesChanged(saved,work):[];
  const places=useMemo(()=>placesOf(data?.sites||[],user?.locations||[]),[data,user]);
  const placeNames=(codes:string[]|null|undefined)=>{const low=(codes||[]).map(c=>c.toLowerCase());return places.filter(p=>p.codes.some(c=>low.includes(c.toLowerCase()))).map(p=>p.label).join(', ');};
  const locsChanged=!!user&&!sameSites(locs,user.locations||[]);
  const canSave=!busy&&(editing?.type==='user'?!!user&&(menusOn?user.mode!=='set'||changed.length>0||role!==user.role||locsChanged:user.mode==='set'||locsChanged):editing?.type==='role'?(editing.fresh?roleName.trim().length>1:changed.length>0||roleAbout!==(roleRow?.description||'')):false);
  function openUser(u:UserRow){if(u.kind!=='hr'||u.actor===data?.me)return;setEditing({type:'user',actor:u.actor});setRole(u.mode==='set'?u.role:ALL_MENUS);setWork(cellsOfUser(u));setLocs(u.locations||[]);setError('');window.scrollTo?.(0,0);}
  function openRole(r:RoleRow|null){setEditing({type:'role',name:r?.name||'',fresh:!r});setRoleName(r?.name||'');setRoleAbout(r?.description||'');setWork(effective(r?.access,{}));setError('');}
  function close(){setEditing(null);setAsking('');setReason('');}
  async function send(body:object,done:string){
    setBusy(true);setError('');
    try{take(await api<Data>(grant,'user-access','POST',body));notice(done);close();}
    catch(e){setError((e as Error).message);setAsking('');}finally{setBusy(false);}
  }
  function save(){
    if(user)void send({action:'user',actor:user.actor,role:menusOn?role:'',menus:menusOn,access:work,sites:locs,version:user.version,reason},`${user.name}: access saved.`);
    else if(editing?.type==='role')void send({action:'role',name:editing.fresh?roleName.trim():editing.name,description:roleAbout,access:work,version:roleRow?.version||0,reason},`Role ${editing.fresh?roleName.trim():editing.name} saved.`);
  }
  if(error&&!data)return <section className="data-card"><h2>User Access</h2><p className="error" role="alert">{error}</p></section>;
  if(!data)return <section className="data-card"><h2>User Access</h2><p role="status">Reading user access…</p></section>;
  if(!data.canWrite){const own=data.own;
    return <section className="data-card ua-page" aria-label="User Access"><h2>Your access</h2>
      <dl><dt>User</dt><dd>{profile.name}</dd><dt>Role in Pulse</dt><dd>{profile.assignedRole||'Assigned in Pulse'}</dd><dt>HR Pulse role</dt><dd>{own?own.role||'No role yet':'Not set: every menu, as before'}</dd></dl>
      {own&&<div className="ua-tablewrap"><table><thead><tr><th>Menu</th><th>Access</th></tr></thead><tbody>{KEYS.filter(key=>!FIXED[key]&&own.cells[key]?.lv>0).map(key=><tr key={key}><td>{labelOf(key)}</td><td>{words(own.cells[key])}</td></tr>)}</tbody></table></div>}
      <p className="ua-quiet">Menus, levels and locations are given by a Director or an all-site Admin login. With no location given here, your sites are those of Caliber Pulse.</p></section>;}
  const counts={logins:users.length,set:users.filter(u=>u.mode==='set').length,asBefore:users.filter(u=>u.mode==='asBefore').length,waiting:users.filter(u=>u.mode==='waiting').length};
  const needle=find.trim().toLowerCase(),shown=users.filter(u=>(!show||(show==='#'+u.mode)||u.role===show)&&matchesSmartSearch(needle,u.actor,u.name,u.sites,placesOf(data.sites||[],u.locations||[]).filter(p=>p.codes.some(c=>(u.locations||[]).includes(c))).map(p=>p.label)));
  const dialog=asking&&<div className="ua-overlay"><div className="ua-dialog" role="dialog" aria-modal="true" aria-label={asking==='copy'?'Copy access':asking==='clear'?'Back to as before':'Save access'}>
    {asking==='copy'?<><h3>Copy access from another user</h3>
      <select aria-label="Copy from" value={copyFrom} onChange={e=>setCopyFrom(e.target.value)}><option value="">Choose a user</option>{users.filter(u=>u.mode==='set'&&u.actor!==user?.actor).map(u=><option key={u.actor} value={u.actor}>{u.name} ({u.actor}) · {u.role||'No role'}</option>)}</select>
      <p className="ua-quiet">Only menu rights are copied, never locations.</p>
      <div className="ua-actions"><button type="button" className="secondary" onClick={()=>setAsking('')}>Cancel</button><button type="button" disabled={!copyFrom} onClick={()=>{const from=users.find(u=>u.actor===copyFrom);if(from){setRole(from.role);setWork(cellsOfUser(from));}setAsking('');}}>Copy</button></div></>
    :<><h3>{asking==='clear'?`Put ${user?.name} back as before?`:user?`Save access of ${user.name} (${user.actor})?`:`Save role ${editing?.type==='role'&&editing.fresh?roleName.trim():roleRow?.name}?`}</h3>
      {asking==='clear'?<p>The saved role, lines and locations are removed. This login then sees every menu and has the sites Pulse gives it, as before User Access.</p>
       :user&&!menusOn?<p>Menus: every menu, as before{user.mode==='set'?' (the saved role and lines are removed)':''}.</p>
       :user&&user.mode!=='set'?<p>First time for this user: role <b>{role||'none'}</b>, {KEYS.filter(key=>work[key]?.lv>0).length} lines open. From now this login sees only these.</p>
       :<>{roleRow&&<p className="ua-note">This changes every user on this role ({users.filter(u=>u.role===roleRow.name).length}), except lines changed for a user.</p>}
         {user&&role!==user.role&&<p>Role: {user.role||'none'} → <b>{role||'none'}</b></p>}
         <ul>{changed.map(key=><li key={key}>{labelOf(key)}: {words(saved![key])} → {words(work[key])}</li>)}</ul></>}
      {user&&asking==='save'&&locsChanged&&<p>Locations: {placeNames(user.locations)||'as set in Pulse'} → <b>{placeNames(locs)||'as set in Pulse'}</b>{locs.length?'. In HR Pulse this login works on only these.':''}</p>}
      <label>Reason (needed)<textarea rows={2} value={reason} onChange={e=>setReason(e.target.value)}/></label>
      <div className="ua-actions"><button type="button" className="secondary" onClick={()=>setAsking('')}>Cancel</button>
        <button type="button" disabled={busy||reason.trim().length<5} onClick={()=>asking==='clear'?void send({action:'clear',actor:user!.actor,version:user!.version,reason},`${user!.name}: back as before.`):save()}>{asking==='clear'?'Yes, put back':'Save'}</button></div></>}
  </div></div>;
  return <section className="ua-page" aria-label="User Access">
    <div className="ua-hero"><h2>User Access</h2><p>Who sees which menu, who can only view or also edit, and at which locations.</p>
      <div className="ua-stats">{([['Logins',counts.logins,'seen in HR Pulse',''],['Access set',counts.set,'role given here','#set'],['As before',counts.asBefore,'still see every menu','#asBefore'],['No role yet',counts.waiting,'see nothing until given one','#waiting']] as const).map(([label,value,note,filter])=>
        <button type="button" key={label} onClick={()=>{setTab('Users');setEditing(null);setShow(filter);}}><span>{label}</span><b>{value}</b><small>{note}</small></button>)}</div></div>
    <div className="ua-tabs" role="tablist">{TABS.map(name=><button type="button" role="tab" key={name} aria-selected={tab===name&&!editing} className={tab===name?'ua-on':''} onClick={()=>{setTab(name);setEditing(null);}}>{name}</button>)}</div>
    {error&&<p className="error" role="alert">{error}</p>}
    {editing?<>
      <p><button type="button" className="secondary" onClick={close}>← Back to {editing.type==='user'?'users':'role templates'}</button></p>
      <div className="ua-edit"><div className="ua-card">
        <div className="ua-head">{user?<>
          <div className="ua-who"><span className="ua-avatar">{initials(user.name)}</span><div><h3>{user.name}</h3><p className="ua-quiet">{user.actor} · {user.pulseRole||'HR'} · Sites now: {user.sites.join(', ')||'none'}</p></div></div>
          <label>Role <select value={role} onChange={e=>{setRole(e.target.value);setWork(roleCells(e.target.value));}}><option value={ALL_MENUS}>{user.mode==='waiting'?'Not set (no role yet)':'Every menu, as before'}</option><option value="">No role</option>{roles.map(r=><option key={r.name}>{r.name}</option>)}</select></label>
          {menusOn&&<button type="button" className="secondary" onClick={()=>setWork(roleCells(role))}>Reset to role</button>}
          <button type="button" className="secondary" onClick={()=>{setCopyFrom('');setAsking('copy');}}>Copy from another user</button>
          {(user.mode==='set'||!!user.locations)&&<button type="button" className="secondary" onClick={()=>{setReason('');setAsking('clear');}}>Back to as before</button>}</>
         :<div className="ua-rolehead">{editing.type==='role'&&editing.fresh?<label>Role name <input value={roleName} onChange={e=>setRoleName(e.target.value)} maxLength={60}/></label>:<h3>Role: {roleRow?.name}</h3>}
            <label>About <input value={roleAbout} onChange={e=>setRoleAbout(e.target.value)} maxLength={200}/></label>
            {roleRow&&<span className="ua-quiet">{users.filter(u=>u.role===roleRow.name).length} users on this role</span>}</div>}
          <button type="button" className="ua-save" disabled={!canSave} onClick={()=>{setReason('');setAsking('save');}}>Save changes{saved&&changed.length?` (${changed.length})`:''}</button></div>
        {user&&<div className="ua-locs" role="group" aria-label="Locations"><b>Locations</b>
          {places.map(p=>{const on=p.codes.every(c=>locs.some(l=>l.toLowerCase()===c.toLowerCase()));
            return <label key={p.label} className={on?'ua-on':''}><input type="checkbox" checked={on} onChange={e=>setLocs(now=>{const rest=now.filter(l=>!p.codes.some(c=>c.toLowerCase()===l.toLowerCase()));return e.target.checked?[...rest,...p.codes]:rest;})}/> {p.label}</label>;})}
          {!places.length&&<span className="ua-quiet">Site Master has none of the offered locations.</span>}
          <span className="ua-quiet">{locs.length?`In HR Pulse this login works on only the ${places.filter(p=>p.codes.some(c=>locs.includes(c))).length} ticked, whatever Pulse gives it.`:'None ticked: the sites Pulse gives this login.'} Pages read from Pulse-II (Salary Processing, Final Attendance Roster) keep Pulse's sites.</span></div>}
        {user&&!menusOn&&<p className="ua-note">{user.mode==='waiting'?'This login has no role yet and sees nothing.':'Menus are not set here: this login sees every menu, as before.'} To limit its menus choose a role above, change lines if needed, and Save. Locations can be saved without a role.</p>}
        {user&&menusOn&&user.mode!=='set'&&<p className="ua-note">First time for this user: after Save this login sees only the lines open below.</p>}
        {(!user||menusOn)&&<AccessMatrix work={work} base={base} set={setWork} title={'Access rights: '+(user?user.name:roleName||roleRow?.name||'new role')}/>}
        {(!user||menusOn)&&<p className="ua-quiet">▸ opens the sub menus. Delete and Import need Edit. Approving on a page (a loan, an increment) needs Edit on that page. The server refuses a page the login has no right to, even by its address.</p>}</div>
        {(!user||menusOn)&&<ViewAs cells={work} title={'View as '+(user?user.name:'this role')}/>}</div></>
    :tab==='Users'?<div className="ua-card">
      <div className="ua-bar"><input aria-label="Search a login, name or site" data-smart-search placeholder="Search a login, name or site" value={find} onChange={e=>setFind(e.target.value)}/>
        <select aria-label="Show" value={show} onChange={e=>setShow(e.target.value)}><option value="">All users</option><option value="#set">Access set</option><option value="#asBefore">As before: every menu</option><option value="#waiting">No role yet</option><option value="#fixed">Fixed (Director, PM, employee)</option>{roles.map(r=><option key={r.name} value={r.name}>Role: {r.name}</option>)}</select>
        <span className="ua-quiet">Showing {shown.length} of {users.length}</span></div>
      <div className="ua-tablewrap"><table><thead><tr><th>User</th><th>Status</th><th>Role</th><th>Locations</th><th>Menus open</th><th>Own changes</th><th>Last changed</th><th data-smart-print="off"></th></tr></thead><tbody>
        {shown.map(u=>{const cells=u.mode==='set'?cellsOfUser(u):null,mine=u.actor===data.me;
          return <tr key={u.actor}><td><div className="ua-who"><span className="ua-avatar">{initials(u.name)}</span><div><b>{u.name}</b><div className="ua-quiet">{u.actor}{u.pulseRole?' · '+u.pulseRole:''}</div></div></div></td>
            <td><span className={'ua-chip '+MODE[u.mode][1]}>{u.kind==='director'?'Director: everything':u.kind==='fixed'?'PM / employee: as it is':MODE[u.mode][0]}</span></td>
            <td>{u.role||'—'}</td><td className="ua-quiet">{u.locations?.length?<><span className="ua-chip ua-good">Set here</span> {placesOf(data.sites||[],u.locations).filter(p=>p.codes.some(c=>u.locations!.includes(c))).map(p=>p.label).join(', ')}</>:<>{u.sites.join(', ')||'—'}{u.kind==='hr'&&u.sites.length?' (Pulse)':''}</>}</td>
            <td>{cells?`${openMenus(cells)} of ${CATALOG.length}`:u.mode==='waiting'?'0':'—'}</td><td>{Object.keys(u.own).length||'—'}</td>
            <td className="ua-quiet">{u.updatedAt?`${when(u.updatedAt)} · ${u.updatedBy}`:'—'}</td>
            <td>{u.kind==='hr'&&(mine?<span className="ua-quiet">Your own login</span>:<button type="button" className="secondary" aria-label={'Open '+u.name} onClick={()=>openUser(u)}>Open</button>)}</td></tr>;})}
        {!shown.length&&<tr><td colSpan={8} className="ua-quiet">Nobody matches.</td></tr>}</tbody></table></div>
      <p className="ua-quiet">A login is listed once it has signed in to HR Pulse. Directors always have every menu; PM and employee logins stay as they are.</p></div>
    :tab==='Role templates'?<>
      <p className="ua-note">A role is a ready set of rights. Give a user a role, then change single lines for that user. Changing a role changes every user on it, except lines changed for a user.</p>
      <div className="ua-roles">{roles.map(r=><button type="button" key={r.name} onClick={()=>openRole(r)}><b>{r.name}</b><span>{r.description}</span><em>{users.filter(u=>u.role===r.name).length} users · {openMenus(effective(r.access,{}))} menus open</em></button>)}
        <button type="button" className="ua-newrole" onClick={()=>openRole(null)}><b>+ New role</b><span>Start with nothing open.</span></button></div></>
    :tab==='Change history'?<div className="ua-card"><div className="ua-tablewrap"><table><thead><tr><th>Date and time</th><th>Changed by</th><th>For</th><th>Change</th><th>Reason</th></tr></thead><tbody>
        {(data.history||[]).map((h,i)=><tr key={i}><td>{when(h.at)}</td><td>{h.actor}</td><td>{h.detail.user||(h.detail.role!==undefined&&h.action==='SET_ACCESS_ROLE'?'Role: '+h.detail.role:'Settings')}</td>
          <td>{h.action==='CLEAR_USER_ACCESS'?'Back as before: every menu, sites from Pulse':h.action==='SET_USER_ACCESS_SETTINGS'?`New logins need a role: ${h.detail.newNeedRole?'on':'off'} · Telegram note: ${h.detail.telegram?'on':'off'}`
            :<>{h.detail.first&&<div>First set{h.action==='SET_USER_ACCESS'?`: role ${h.detail.role||'none'}`:''}</div>}{h.action==='SET_USER_ACCESS'&&h.detail.menus!==false&&!h.detail.first&&(h.detail.roleBefore||'')!==(h.detail.role||'')&&<div>Role: {h.detail.roleBefore||'none'} → {h.detail.role||'none'}</div>}{h.action==='SET_USER_ACCESS'&&h.detail.menus===false&&h.detail.roleBefore!=null&&<div>Menus: back to every menu</div>}{h.detail.sites!==undefined&&<div>Locations: {placeNames(h.detail.sitesBefore)||(h.detail.sitesBefore||[]).join(', ')||'as in Pulse'} → {placeNames(h.detail.sites)||(h.detail.sites||[]).join(', ')||'as in Pulse'}</div>}{(h.detail.changes||[]).map(line=><div key={line}>{line}</div>)}</>}</td>
          <td>{h.detail.reason||'—'}</td></tr>)}
        {!(data.history||[]).length&&<tr><td colSpan={5} className="ua-quiet">No change yet.</td></tr>}</tbody></table></div>
      <p className="ua-quiet">Every line is also in the Audit Trail, kept for ever.</p></div>
    :<div className="ua-card ua-settings">
      <label><input type="checkbox" checked={newNeedRole} onChange={e=>setNewNeedRole(e.target.checked)}/> <span><b>New logins need a role</b><br/><span className="ua-quiet">Off: a login nobody has set sees every menu, as before. On: a login that signs in to HR Pulse for the first time after you switch this on sees nothing until it is given a role. Logins already seen keep what they have.{data.settings?.newFrom?` On since ${when(data.settings.newFrom)}.`:''}</span></span></label>
      <label><input type="checkbox" checked={telegram} onChange={e=>setTelegram(e.target.checked)}/> <span><b>Tell the user on Telegram</b><br/><span className="ua-quiet">One CALIBER HR bot message to the user whose access changed, never to the person who changed it.</span></span></label>
      <div className="ua-actions"><button type="button" disabled={busy||(newNeedRole===data.settings?.newNeedRole&&telegram===data.settings?.telegram)} onClick={()=>void send({action:'settings',newNeedRole,telegram},'User Access settings saved.')}>Save settings</button></div></div>}
    {dialog}
  </section>;
}
export {keyOf};
