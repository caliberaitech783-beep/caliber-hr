import {useEffect,useState} from 'react';
import {api} from './api';

type Roster={
 configured:boolean;
 people:{actor:string;roles:string[];connected:boolean}[];
 deliveries:{id:number;actor:string;state:string;last_error?:string}[];
};
type Account={mtConfigured:boolean;mtConnected:boolean;mtName?:string};

export default function CmllBotConnections({grant}:{grant:string}){
 const [account,setAccount]=useState<Account>();
 const [roster,setRoster]=useState<Roster>();
 const [error,setError]=useState('');
 const [rosterError,setRosterError]=useState('');
 const [busy,setBusy]=useState(false);
 const [search,setSearch]=useState('');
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
 return <section className="data-card">
  <h2>CMLLHRBOT</h2>
  <p>Connect your Telegram account once for all assigned approval roles.</p>
  {account&&<p>Your connection: {account.mtName==='CMLL HR'&&account.mtConnected?'Connected':'Not connected'}</p>}
  <div className="toolbar-buttons">
   {account?.mtName==='CMLL HR'&&account.mtConfigured&&!account.mtConnected&&<button type="button" disabled={busy} onClick={()=>void link()}>Connect my account</button>}
   <button type="button" onClick={()=>void refresh()}>Refresh connections</button>
  </div>
  {error&&<p role="alert">{error}</p>}
  {invite&&(invite.actor
   ?<label>Personal invite for {invite.actor}<input readOnly value={invite.url} onFocus={event=>event.currentTarget.select()}/></label>
   :<p><a href={invite.url} target="_blank" rel="noopener noreferrer">Open CMLLHRBOT and tap Start</a></p>)}
  {rosterError&&<p>{rosterError}</p>}
  {roster&&<>
   {!roster.configured&&<p role="alert">CMLLHRBOT setup is pending.</p>}
   <h3>Approval connections</h3>
   <label>Find a username, role or location<input value={search} onChange={event=>setSearch(event.target.value)}/></label>
   <div className="table-scroll"><table>
    <thead><tr><th>Pulse username</th><th>Roles and locations</th><th>Connection</th><th>Invite</th></tr></thead>
    <tbody>{roster.people.filter(p=>[p.actor,...p.roles].some(value=>value.toLowerCase().includes(search.trim().toLowerCase()))).map(p=><tr key={p.actor}>
     <td>{p.actor}</td><td>{p.roles.join(' · ')}</td><td>{p.connected?'Connected':'Not connected'}</td>
     <td>{!p.connected&&<button type="button" disabled={busy||!roster.configured} onClick={()=>void link(p.actor)}>Generate invite</button>}</td>
    </tr>)}</tbody>
   </table></div>
   <h3>Recent deliveries</h3>
   {roster.deliveries.length?<div className="table-scroll"><table>
    <thead><tr><th>Recipient</th><th>Status</th><th>Details</th></tr></thead>
    <tbody>{roster.deliveries.map(d=><tr key={d.id}><td>{d.actor}</td><td>{d.state}</td><td>{d.last_error||'—'}</td></tr>)}</tbody>
   </table></div>:<p>No recent deliveries.</p>}
  </>}
 </section>;
}
