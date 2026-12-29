import {useEffect,useState} from 'react';
import {Users} from 'lucide-react';
import {api} from './api';

/* Owner, 3 Dec 2026, on the Dashboard: "also show how many users are working on which site". Asked what to count, he
   chose the logins signed in right now, in both softwares (HR Pulse and Pulse-II). One line under the Dashboard's
   views: the total, then one button a site with its count; a click lists that site's logins and the software each
   is in. The server (server/working-now.mjs) decides who is counted and which sites this login may see; this only
   draws it, reads it again every minute, and never stands in the way of the Dashboard when it cannot be read. */
type Line={name:string;login:string;software:string[];seenAt:string|null;sites?:string[]};
type Group={key:string;site:string;kind:'site'|'several'|'all'|'none';count:number;logins:Line[]};
type Answer={asOf:string;withinMinutes:number;pulseII:boolean;total:number;groups:Group[];everySite:boolean};

const isAnswer=(value:unknown):value is Answer=>Boolean(value)&&Array.isArray((value as Answer).groups)&&typeof (value as Answer).total==='number';
const clock=(value:string|null)=>{
  if(!value)return '';
  const time=new Date(value);
  return Number.isNaN(time.getTime())?'':time.toLocaleTimeString('en-IN',{hour:'2-digit',minute:'2-digit',hour12:false,timeZone:'Asia/Kolkata'});
};

export default function WorkingNow({grant}:{grant:string}){
  const[data,setData]=useState<Answer|null>(null),[failed,setFailed]=useState(false),[open,setOpen]=useState('');
  useEffect(()=>{
    let active=true;
    const load=()=>api<unknown>(grant,'working-now').then(value=>{if(!active)return;if(isAnswer(value)){setData(value);setFailed(false);}else setFailed(true);}).catch(()=>{if(active)setFailed(true);});
    void load();
    const timer=window.setInterval(()=>{if(document.visibilityState!=='hidden')void load();},60000);
    return()=>{active=false;window.clearInterval(timer);};
  },[grant]);

  if(!data)return failed?<p className="working-now-note" role="status">Working now: the count could not be read. It is tried again every minute.</p>:null;
  const shown=data.groups.find(group=>group.key===open);
  const several=shown?.kind==='several';
  return <section className="working-now" aria-label="Working now">
    <div className="working-now-row">
      <span className="working-now-title"><Users aria-hidden="true"/>Working now</span>
      <span className="working-now-total"><strong>{data.total}</strong> {data.total===1?'login':'logins'} signed in</span>
      {data.groups.map(group=><button key={group.key} type="button" className={'working-now-site'+(open===group.key?' selected':'')+(group.kind==='site'?'':' other')} aria-expanded={open===group.key} onClick={()=>setOpen(open===group.key?'':group.key)}>{group.site}<strong>{group.count}</strong></button>)}
    </div>
    <p className="working-now-about">Logins with HR Pulse or Pulse-II open in the last {data.withinMinutes} minutes, each under the site given to it in Pulse. Click a site for the names.{data.pulseII?'':' Pulse-II\'s logins are not counted just now: HR Pulse only.'}{data.everySite?'':' You see your own sites.'}{failed?' The last reading failed; this is the one before it.':''}</p>
    {shown&&<div className="working-now-list table-scroll"><table>
      <thead><tr><th>{shown.site} ({shown.count})</th><th>Login</th><th>Software</th>{several&&<th>Sites</th>}<th>Last seen</th></tr></thead>
      <tbody>{shown.logins.map(line=><tr key={line.login}><td>{line.name}</td><td>{line.login}</td><td>{line.software.join(' + ')}</td>{several&&<td>{(line.sites||[]).join(', ')}</td>}<td>{clock(line.seenAt)}</td></tr>)}</tbody>
    </table></div>}
  </section>;
}
