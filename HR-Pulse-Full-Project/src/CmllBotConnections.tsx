import {useEffect,useState} from 'react';
import {matchesSmartSearch} from '../server/smart-search.mjs';
import {api} from './api';
import './approvalMaster.css';

type Roster={
 configured:boolean;
 people:{actor:string;roles:string[];connected:boolean;maybe?:string[]}[];
 unlisted?:{actor:string;name:string;linkedAt:string}[];
 deliveries:{id:number;actor:string;state:string;last_error?:string}[];
};
type Account={mtConfigured:boolean;mtConnected:boolean;mtName?:string};

const when=(at:string)=>{const d=new Date(at);return Number.isNaN(d.getTime())?'—':d.toLocaleString('en-GB',{timeZone:'Asia/Kolkata',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}).replace(/\//g,'-');};

export default function CmllBotConnections({grant}:{grant:string}){
 const [account,setAccount]=useState<Account>();
 const [roster,setRoster]=useState<Roster>();
 const [error,setError]=useState('');
 const [rosterError,setRosterError]=useState('');
 const [busy,setBusy]=useState(false);
 const [search,setSearch]=useState('');
 const [only,setOnly]=useState<'all'|'yes'|'no'>('all');
 const [invite,setInvite]=useState<{actor:string;url:string}>();
 async function refresh(){
  await Promise.all([
   api<Account>(grant,'telegram/account').then(setAccount).catch(e=>setError(e.message)),
   api<Roster>(grant,'telegram/cmll-connections').then(data=>{setRoster(data);setRosterError('');}).catch(e=>setRosterError(e.message))
  ]);
 }
 useEffect(()=>{void refresh();},[grant]);
 async function link(actor=''){
  setBusy(true);setError('');setInvite(undefined);
  try{
   const {url}=await api<{url:string}>(grant,actor?'telegram/cmll-connections':'telegram/mt-connect','POST',actor?{actor}:{});
   setInvite({actor,url});
  }catch(e){setError((e as Error).message);}
  finally{setBusy(false);}
 }
 const mine=Boolean(account&&account.mtName==='CMLL HR'&&account.mtConnected);
 const people=roster?.people||[],joined=people.filter(p=>p.connected).length;
 const shown=people.filter(p=>(only==='all'||p.connected===(only==='yes'))&&matchesSmartSearch(search,p.actor,p.roles));
 return <>
  {roster&&<div className="am-counts" role="group" aria-label="Approvers by connection">
   {([['all','Approvers',people.length],['yes','Joined the bot',joined],['no','Yet to join',people.length-joined]] as const).map(([key,label,count])=><button key={key} type="button" aria-pressed={only===key} onClick={()=>setOnly(key)}><span>{label}</span><b>{count}</b></button>)}
  </div>}
  <section className="data-card">
   <div className="am-bar"><div><h2>CMLLHRBOT</h2>{account&&<span className={`am-pill ${mine?'ok':'warn'}`}>Your connection: {mine?'Connected':'Not connected'}</span>}</div>
    <div>{account?.mtName==='CMLL HR'&&account.mtConfigured&&!account.mtConnected&&<button type="button" disabled={busy} onClick={()=>void link()}>Connect my account</button>}<button type="button" onClick={()=>void refresh()}>Refresh connections</button></div></div>
   <p className="help-text">Connect your Telegram account once for all assigned approval roles. Pressing Start in the bot alone does not connect a new person: they open their connect link or invite. Refresh connections also checks who the bot can already reach.</p>
   {error&&<p className="error" role="alert">{error}</p>}
   {invite&&(invite.actor
    ?<label className="am-field">Personal invite for {invite.actor}<input readOnly value={invite.url} onFocus={event=>event.currentTarget.select()}/></label>
    :<><p><a href={invite.url} target="_blank" rel="noopener noreferrer">Open CMLLHRBOT and tap Start</a></p>
     <p className="help-text">The link works once and expires in 1 hour. Open it on the phone whose Telegram should get the messages; on a PC it opens the Telegram signed in on that PC. To use another device, copy it from here.</p>
     <label className="am-field">Your connect link<input readOnly value={invite.url} onFocus={event=>event.currentTarget.select()}/></label></>)}
   {rosterError&&<p>{rosterError}</p>}
   {roster&&<>
    {!roster.configured&&<p role="alert">CMLLHRBOT setup is pending.</p>}
    <div className="am-bar"><div><h3>Approval connections</h3></div><div><input type="search" className="am-search" data-smart-search aria-label="Find a username, role or location" placeholder="Find username, role or location…" value={search} onChange={event=>setSearch(event.target.value)}/></div></div>
    <div className="am-table-wrap"><table className="am-table" aria-label="Approval connections">
     <thead><tr><th>Pulse username</th><th>Roles and locations</th><th>Connection</th><th>Invite</th></tr></thead>
     <tbody>{shown.map(p=><tr key={p.actor}>
      <td><b>{p.actor}</b></td><td>{p.roles.join(' · ')}</td><td><span className={`am-pill ${p.connected?'ok':'warn'}`}>{p.connected?'Connected':'Not connected'}</span>{p.maybe?.length?<p className="help-text">May be connected as <b>{p.maybe.join(', ')}</b>: check the username on the approval route.</p>:null}</td>
      <td>{!p.connected&&<button type="button" disabled={busy||!roster.configured} onClick={()=>void link(p.actor)}>Generate invite</button>}</td>
     </tr>)}</tbody>
    </table></div>
    {roster.unlisted?.length?<details className="am-more" open={people.some(p=>p.maybe?.length)}><summary>Connected to CMLLHRBOT under a username that is on no approval route ({roster.unlisted.length})</summary>
     <p className="help-text">These people are on the bot, but no approval route names this username, so nothing is sent to them. If one of them is a person shown Not connected above, the route holds another username for them: put the username below on the route.</p>
     <div className="am-table-wrap"><table className="am-table" aria-label="Connected under another username">
      <thead><tr><th>Pulse username</th><th>Name</th><th>Connected on</th></tr></thead>
      <tbody>{roster.unlisted.map(u=><tr key={u.actor}><td><b>{u.actor}</b></td><td>{u.name||'—'}</td><td>{when(u.linkedAt)}</td></tr>)}</tbody>
     </table></div>
    </details>:null}
    <details className="am-more"><summary>Recent deliveries</summary>
     {roster.deliveries.length?<div className="am-table-wrap"><table className="am-table">
      <thead><tr><th>Recipient</th><th>Status</th><th>Details</th></tr></thead>
      <tbody>{roster.deliveries.map(d=><tr key={d.id}><td>{d.actor}</td><td>{d.state}</td><td>{d.last_error||'—'}</td></tr>)}</tbody>
     </table></div>:<p className="help-text">No recent deliveries.</p>}
    </details>
   </>}
  </section>
 </>;
}
