import {Fragment,useEffect,useRef,useState,type FormEvent} from 'react';
import {ChevronDown,ChevronLeft,ChevronUp,RefreshCw} from 'lucide-react';
import {api} from './api';
import './driver-master.css';
import './biometric-live.css';

/* Serial No. 3, "Biometric Live", on top of HR Analytics under Serial No. 1 (owner, 21 Dec 2026: "biometric hourly
   site-wise update ... whenever it is red, we will come to know that it is not live connected, and we will debug the
   reason"; "upon clicking the red, orange, or green, it should show why"; then the responsibility of each failure, the
   site's reason within 12 hours, and Virat, Vinod or Rohit confirming it). Closed until it is clicked; nothing is read
   before that. The top table is the sites now; under it the hour by hour grid; a click on a box or a status says why;
   then the outages of the day with the site's reason and the confirmation, and the month's scorecard.
   From the eSSL server (owner, 21 Dec 2026: "it should auto update in hr pulse all devices as per the essl app"; "after
   clicking ... sasti it should drill down for all bio-matric machines installed in that location ... red and green
   colour. if any device is red it should show the reason and the timing, from when it is down"; preview
   docs/Biometric-Live-eSSL-Preview.html, "Yes, build it"). The machines call the eSSL server; a small program on that
   PC sends eSSL's device list to HR Pulse every minute. A site of table A opens the machines of the site under it.
   "Live" is eSSL hearing from the machine in the last 5 minutes; attendance still comes from the .DAT import.
   The server (server/biometric-live.mjs) decides everything; this file draws it and reads again every 5 minutes. */
type Cell={state:'green'|'amber'|'red'|'grey';minutes:number;counted:number;silent?:string[]};
type Machine={key:string;name:string;location:string;serial:string;state:'live'|'silent'|'awaiting'|'no-serial';firstContact:string|null;lastContact:string|null;cells:Cell[];
  esslName?:string;downSince?:string|null;downMinutes?:number;reason?:string;answeredBy?:string;outage?:number|null};
type Site={id:string;name:string;status:'live'|'partly'|'down'|'awaiting'|'none';statusLabel:string;total:number;connected:number;live:number;awaiting:number;noSerial:number;lastContact:string|null;
  silentMinutes:number;reason:string;outage:number|null;lastImport:string|null;siteHr:string[];cells:Cell[];machines:Machine[];offline?:number};
type Outage={id:number;siteId:string;site:string;machineKey?:string;machine?:string;startedAt:string;endedAt:string|null;alerts:number;machines:string[];systemHeadLabel:string;systemProof:string;systemReason:string;ackBy:string;ackAt:string|null;
  siteHead:string;siteHeadLabel:string;siteReason:string;siteBy:string;siteAt:string|null;decision:string;finalHead:string;finalHeadLabel:string;delayHeadLabel:string;decidedBy:string;decidedAt:string|null;decisionRemark:string;
  state:string;stateLabel:string;counted:{key:string;label:string;firm:boolean};minutes:number;log:{at:string;what:string;detail:string}[]};
type Head={key:string;name:string;about?:string};
type Board={asOf:string;now:string;date:string;today:string;nowHour:number;countingSince:string|null;lastCount:string|null;rules:{liveWithinMinutes:number;alertHours:number;answerHours:number};heads:Head[];
  feed?:{at:string|null;stale:boolean;devices:number;staleMinutes:number};punchFeed?:PunchFeed|null;canConfirm:boolean;everySite:boolean;told:{linked:string[];missing:string[]};sites:Site[];outages:Outage[];
  unknown:{serial:string;name?:string;lastPing?:string|null;online?:boolean;listed?:boolean;firstSeen:string;lastSeen:string;hits:number}[]};
type Line={site:string;outages:number;minutes:number;heads:Record<string,number>;notAnswered:number;open:number;time:string;average:string;ack:string};
type Month={asOf:string;month:string;heads:Head[];lines:Line[]};
type Picked={site:string;hour:number|null;machine?:string};
/** Punches fetched from eSSL by themselves (server/essl-punches.mjs): when they last came and how many wait. */
type PunchFeed={at:string|null;stale:boolean;staleMinutes:number;from:string;added:number;lastPunch:string|null;waiting:{machine:number;locked:number;serials:{serial:string;punches:number}[]}};
export type Shown={tone:Cell['state'];back:boolean;mark:string;text:string;word:string;/** Partly live: the online share, 0 to 1, drawn green; the rest red. */share?:number};

export const REFRESH_MS=5*60_000;
const isBoard=(value:unknown):value is Board=>Boolean(value)&&Array.isArray((value as Board).sites)&&Array.isArray((value as Board).outages);
const isMonth=(value:unknown):value is Month=>Boolean(value)&&Array.isArray((value as Month).lines);
export const hourLabel=(hour:number)=>`${hour%12||12} ${hour<12?'AM':'PM'}`;
/** The hour as from and to (owner, 21 Dec 2026: "timing as 11am - 12 pm, 12pm - 1pm etc"). */
export const hourRange=(hour:number)=>`${hourLabel(hour)} – ${hourLabel((hour+1)%24)}`;
export const when=(value:string|null|undefined,withDay=true)=>{
  if(!value)return '';
  const time=new Date(value);if(Number.isNaN(time.getTime()))return '';
  return time.toLocaleString('en-IN',{timeZone:'Asia/Kolkata',...(withDay?{day:'2-digit',month:'short'}:{}),hour:'numeric',minute:'2-digit',hour12:true});
};
export const span=(minutes:number)=>{
  const value=Math.max(0,Math.round(minutes)),days=Math.floor(value/1440),hours=Math.floor(value%1440/60),rest=value%60;
  return [days?`${days} d`:'',hours?`${hours} h`:'',(!days&&rest)||(!days&&!hours)?`${rest} m`:''].filter(Boolean).join(' ');
};
const indiaDate=(value:string)=>new Date(Date.parse(value)+5.5*3600000).toISOString().slice(0,10);
const hoursOf=(minutes:number)=>minutes?(minutes/60).toFixed(1):'';
const MACHINE_LABEL={live:'Online','silent':'Offline',awaiting:'Not in the eSSL list','no-serial':'No serial no. in Machine Master'} as const;
const MACHINE_TONE={live:'live',silent:'down',awaiting:'awaiting','no-serial':'awaiting'} as const;
const CELL_WORD={green:'Live the whole hour',amber:'Live for part of the hour',red:'Not live in this hour',grey:'Nothing counted'} as const;

const hourStart=(date:string,hour:number)=>Date.parse(`${date}T${String(hour).padStart(2,'0')}:00:00+05:30`);
const clock=(value:string)=>when(value,false).replace(/\s*[ap]\.?m\.?$/i,'');
/** Since when a machine, or a whole site, has been offline by eSSL's last ping; null while it is online. */
export const downFrom=(site:Site,machine?:Machine)=>machine?(machine.state==='silent'?machine.downSince||machine.lastContact:null):site.status==='down'?site.lastContact:null;
/** An hour HR Pulse did not count, but eSSL's last ping says the machine was already offline: red, filled back (owner,
    21 Dec 2026). Never an hour still to come, nor one that began after the eSSL list stopped coming. */
export function filledBack(board:Board,site:Site,hour:number,machine?:Machine){
  const cell=(machine?machine.cells:site.cells)[hour],since=downFrom(site,machine);
  if(!since||cell&&cell.state!=='grey')return false;
  const from=hourStart(board.date,hour),until=Date.parse(board.feed?.stale&&board.feed.at?board.feed.at:board.now);
  return from<=until&&Date.parse(since)<from+3600000;
}
/** What a box shows (owner, 21 Dec 2026, "what is 3/3 and 12/12 ?"): a tick, the minutes off, a cross, or nothing. The
    minutes counted are said only on a click. `text` is read by the print, whose letters have no tick or cross. */
export function shownOf(board:Board,site:Site,hour:number,machine?:Machine):Shown{
  const cell:Cell=(machine?machine.cells:site.cells)[hour]||{state:'grey',minutes:0,counted:0};
  if(cell.state==='green')return {tone:'green',back:false,mark:'✓',text:'On',word:CELL_WORD.green};
  if(cell.state==='red')return {tone:'red',back:false,mark:'✕',text:'Off',word:CELL_WORD.red};
  if(cell.state==='amber'){
    const off=cell.silent?.length||0,text=!machine&&site.connected>1&&off&&off<site.connected?`${site.connected-off} of ${site.connected}`:`${Math.max(1,cell.counted-cell.minutes)} min off`;
    const some=!machine&&site.connected>1&&off&&off<site.connected,share=some?(site.connected-off)/site.connected:cell.counted?cell.minutes/cell.counted:0;
    return {tone:'amber',back:false,mark:text,text,word:CELL_WORD.amber,share};
  }
  if(!filledBack(board,site,hour,machine))return {tone:'grey',back:false,mark:'',text:'',word:CELL_WORD.grey};
  const since=downFrom(site,machine) as string,began=Date.parse(since)>=hourStart(board.date,hour);
  return {tone:'red',back:true,mark:began?clock(since):'✕',text:began?`Off from ${clock(since)}`:'Off',word:`Offline since ${when(since)}, by eSSL's last ping`};
}

/** A partly live box in two colours (owner, 22 Dec 2026: "can we make it dual colour"): green for the online share, red for
    the rest. Neither colour is drawn thinner than 15%, so both are always seen. */
export const splitStyle=(shown:Shown)=>{
  if(shown.tone!=='amber'||shown.share===undefined)return undefined;
  const at=Math.round(Math.min(85,Math.max(15,shown.share*100)));
  return {background:`linear-gradient(90deg,#0b7a43 0 ${at}%,#c9302c ${at}% 100%)`};
};
/** The message in two colours: what was online in green, what was offline in red. */
export function toneParts(line:string):{text:string;tone:''|'good'|'bad'}[]{
  const both=line.match(/^(Online for .+ checked), (offline for \d+\.)$/);
  if(both)return [{text:both[1],tone:'good'},{text:', ',tone:''},{text:both[2],tone:'bad'}];
  return [{text:line,tone:/^(Online\b|\d+ of the \d+ machines were online)/.test(line)?'good':/^Offline\b/.test(line)?'bad':''}];
}

/** Why a box or a status is what it is: the words under the grid. */
export function whyOf(board:Board,picked:Picked):{title:string;tone:string;lines:string[];outages:Outage[]}{
  const site=board.sites.find(one=>one.id===picked.site);
  if(!site)return {title:'',tone:'grey',lines:[],outages:[]};
  const machine=picked.machine?site.machines.find(one=>one.key===picked.machine):undefined,name=machine?`${site.name} · ${machine.name}`:site.name;
  if(picked.hour===null){
    const lines=[`${site.live} of ${site.connected} connected ${site.connected===1?'machine is':'machines are'} in touch now${site.awaiting?`; ${site.awaiting} still to make first contact`:''}${site.noSerial?`; ${site.noSerial} with no serial no. in the Machine Master`:''}.`];
    if(site.lastContact)lines.push(`Last contact: ${when(site.lastContact)}.`);
    if(site.status==='down')lines.push(`Not live for ${span(site.silentMinutes)}.`);
    if(site.reason)lines.push(site.reason);
    if(site.status==='live')lines.push('eSSL heard from every connected machine in the last few minutes.');
    for(const one of site.machines)lines.push(`${one.name}${one.serial?` (${one.serial})`:''}: ${MACHINE_LABEL[one.state]}${one.lastContact?`, last contact ${when(one.lastContact)}`:''}.`);
    return {title:`${name} · now · ${site.statusLabel}`,tone:site.status==='live'?'green':site.status==='partly'?'amber':site.status==='down'?'red':'grey',lines,outages:board.outages.filter(one=>one.siteId===site.id&&!one.endedAt)};
  }
  const cell=(machine?machine.cells:site.cells)[picked.hour]||{state:'grey',minutes:0,counted:0},from=Date.parse(`${board.date}T${String(picked.hour).padStart(2,'0')}:00:00+05:30`),to=from+3600000;
  const inHour=board.outages.filter(one=>one.siteId===site.id&&Date.parse(one.startedAt)<to&&(!one.endedAt||Date.parse(one.endedAt)>=from));
  const lines:string[]=[],back=filledBack(board,site,picked.hour,machine);
  if(back)lines.push(`Offline since ${when(downFrom(site,machine))}, by eSSL's last ping.`,'HR Pulse was not counting in this hour, so it is not in the month\'s scorecard.');
  else if(cell.state==='grey')lines.push(board.date===board.today&&picked.hour>board.nowHour?'This hour is still to come.':
    !site.connected?'No machine of this site is in the eSSL list yet, so nothing is counted.':'Nothing was counted in this hour: it is before the machine\'s first contact, before counting began, or the eSSL list was not coming to HR Pulse.');
  else{
    // Plain words (owner, 22 Dec 2026: "make this message easy to understand"): machines for a site, minutes for a machine.
    const off=cell.state==='amber'&&cell.silent?.length||0,some=!machine&&off>0&&off<site.connected;
    if(some)lines.push(`${site.connected-off} of the ${site.connected} machines were online for the whole hour.`);
    else lines.push(cell.state==='green'?`Online in all ${cell.counted} minutes checked.`:cell.state==='red'?`Offline in all ${cell.counted} minutes checked.`:`Online for ${cell.minutes} of the ${cell.counted} minutes checked, offline for ${Math.max(1,cell.counted-cell.minutes)}.`);
    if(off)lines.push(`Offline for ${some?'all or ':''}part of the hour: ${cell.silent!.join(', ')}.`);
    if(cell.counted<55&&!(board.date===board.today&&picked.hour===board.nowHour))lines.push(`HR Pulse could check only ${cell.counted} of the 60 minutes. In the other ${60-cell.counted} the machine list did not come from eSSL, or the machine was not in it yet; those minutes are counted neither as online nor as offline.`);
    if(cell.state==='amber'&&!inHour.length)lines.push(machine?'Check its power, its cable and the site\'s internet.':'The other machines were online, so the site\'s internet was working. Check the power and cable of the machine named above.');
    if(cell.state==='red'&&!inHour.length)lines.push('Check the machine\'s power, its cable and the site\'s internet.');
  }
  return {title:`${name} · ${hourRange(picked.hour)} · ${back?'Offline':CELL_WORD[cell.state]}`,tone:back?'red':cell.state,lines,outages:inHour};
}

function useLoad<T>(grant:string,path:string,refresh:number,check:(value:unknown)=>value is T){
  const [data,setData]=useState<T|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(true);
  useEffect(()=>{
    let active=true;setBusy(true);
    api<unknown>(grant,path).then(answer=>{if(!active)return;if(check(answer)){setData(answer);setError('');}else setError('Biometric Live could not be read. Press Refresh in a minute.');})
      .catch(problem=>{if(active)setError((problem as Error).message);}).finally(()=>{if(active)setBusy(false);});
    return()=>{active=false;};
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[grant,path,refresh]);
  return {data,error,busy};
}

/** One outage, opened: what was sent, the site's reason, and the confirmation. */
function OutageDetail({grant,board,outage,saved}:{grant:string;board:Board;outage:Outage;saved:()=>void}){
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  const send=async(route:string,body:Record<string,unknown>)=>{
    setBusy(true);setError('');
    try{await api(grant,'biometric-live/'+route,'POST',{id:outage.id,...body});saved();}catch(problem){setError((problem as Error).message);}finally{setBusy(false);}
  };
  const field=(event:FormEvent<HTMLFormElement>)=>{event.preventDefault();return Object.fromEntries(new FormData(event.currentTarget).entries());};
  const heads=board.heads.filter(head=>head.key!=='unknown');
  return <div className="bl-detail">
    {error&&<p role="alert" className="error">{error}</p>}
    <div className="bl-cols">
      <div><h4>What happened</h4>
        <p><b>System:</b> {outage.systemHeadLabel} <i className="bl-proof">{outage.systemProof}</i>. {outage.systemReason}</p>
        {outage.machines.length>0&&<p><b>Machines silent:</b> {outage.machines.join(', ')}</p>}
        <ul className="bl-log">{outage.log.map((row,index)=><li key={index}><time>{when(row.at)}</time><b>{row.what}</b>{row.detail}</li>)}</ul>
        {!outage.ackAt&&!outage.endedAt&&<button type="button" disabled={busy} onClick={()=>void send('on-it',{})}>👍 I am on it</button>}
      </div>
      <div><h4>The site's reason</h4>
        {outage.siteAt?<p><b>{outage.siteHeadLabel}</b>: {outage.siteReason}<br/><small>{outage.siteBy}, {when(outage.siteAt)}</small></p>:<p className="dash-empty">{outage.state==='not-answered'?`Not answered in ${board.rules.answerHours} hours.`:'Not written yet.'}</p>}
        {!outage.decidedAt&&<form className="bl-form" onSubmit={event=>void send('reason',field(event))}>
          <label>What caused it<select name="head" required defaultValue={outage.siteHead||''}><option value="">Choose…</option>{heads.map(head=><option key={head.key} value={head.key} title={head.about}>{head.name}</option>)}</select></label>
          <label>What happened<textarea name="reason" required minLength={5} maxLength={500} rows={2} defaultValue={outage.siteReason} placeholder="Power cut from 6 to 9, feeder fault"/></label>
          <button type="submit" disabled={busy}>{outage.siteAt?'Change the reason':'Save the reason'}</button>
        </form>}
      </div>
      <div><h4>Responsibility</h4>
        {outage.decidedAt?<p><b>{outage.finalHeadLabel}</b> · {outage.decision==='passed'?'the site\'s answer passed':'set'} by {outage.decidedBy}, {when(outage.decidedAt)}{outage.delayHeadLabel?<><br/>Delay in restoring: <b>{outage.delayHeadLabel}</b></>:null}{outage.decisionRemark?<><br/>{outage.decisionRemark}</>:null}</p>
          :<p className="dash-empty">Counts as: {outage.counted.label}. Confirmed by Virat Singh, Vinod Pinjarkar or Rohit Karade.</p>}
        {board.canConfirm&&<form className="bl-form" onSubmit={event=>{const values=field(event),choice=(event.nativeEvent as SubmitEvent).submitter?.getAttribute('value')||'reject';void send('decide',{...values,decision:choice});}}>
          <label>Responsibility (for a rejection)<select name="head" defaultValue={outage.finalHead||''}><option value="">Choose…</option>{board.heads.map(head=><option key={head.key} value={head.key} title={head.about}>{head.name}</option>)}</select></label>
          <label>Delay in restoring (if someone was slow)<select name="delayHead" defaultValue=""><option value="">No delay</option>{heads.map(head=><option key={head.key} value={head.key}>{head.name}</option>)}</select></label>
          <label>Remark<textarea name="remark" maxLength={500} rows={2} defaultValue={outage.decisionRemark}/></label>
          <div className="bl-buttons"><button type="submit" value="pass" disabled={busy||!outage.siteAt} title={outage.siteAt?'Accept the site\'s answer':'The site has not answered yet'}>Pass the site's answer</button><button type="submit" value="reject" className="bl-reject" disabled={busy}>Reject and set it</button></div>
        </form>}
      </div>
    </div>
  </div>;
}

function Scorecard({grant,refresh}:{grant:string;refresh:number}){
  const [month,setMonth]=useState('');
  const {data,error,busy}=useLoad<Month>(grant,'biometric-live?view=month'+(month?'&month='+month:''),refresh,isMonth);
  const used=data?data.heads.filter(head=>data.lines.some(line=>line.heads[head.key])):[];
  return <section className="dm-report" aria-label="The month, site-wise">
    <h3><b data-smart-print-skip="">D</b>The month, site-wise<small role="status">{busy?'Reading…':data?`as of ${data.asOf}`:''}</small>
      <label>Month<input type="month" value={month||data?.month||''} max={data?.month} onChange={event=>setMonth(event.target.value)}/></label></h3>
    {error&&<p role="alert" className="error">{error}</p>}
    {data&&(!data.lines.length?<p className="dash-empty">No site went not live in this month.</p>:<div className="dash-scroll"><table className="dash-table dm-table">
      <thead><tr><th className="num">Sr.</th><th>Site</th><th className="num">Times not live</th><th className="num">Hours not live</th>{used.map(head=><th key={head.key} className="num">{head.name} (h)</th>)}<th className="num">Average</th><th className="num">Alert to "on it"</th><th className="num">Not answered</th><th className="num">Not live now</th></tr></thead>
      <tbody>{data.lines.map((line,index)=><tr key={line.site}><td className="num">{index+1}</td><td>{line.site}</td><td className="num">{line.outages}</td><td className="num">{hoursOf(line.minutes)}</td>
        {used.map(head=><td key={head.key} className="num">{hoursOf(line.heads[head.key]||0)}</td>)}<td className="num">{line.average}</td><td className="num">{line.ack}</td><td className="num">{line.notAnswered||''}</td><td className="num">{line.open||''}</td></tr>)}</tbody>
    </table></div>)}
    <p className="dash-note">Each time a site's every connected machine was silent for 15 minutes or more; one machine down while the others of its site were online is not counted here. Hours HR Pulse was not counting in (striped in the grid) are left out. Hours are under the confirmed responsibility; until it is confirmed, under what the site says or the system finds, and "Not answered by site" once the site's time is over.</p>
  </section>;
}

function Report({grant,refresh,reload}:{grant:string;refresh:number;reload:()=>void}){
  const [date,setDate]=useState(''),[place,setPlace]=useState(''),[picked,setPicked]=useState<Picked|null>(null),[open,setOpen]=useState<number|null>(null);
  const {data,error,busy}=useLoad<Board>(grant,'biometric-live'+(date?'?date='+date:''),refresh,isBoard);
  const machinesRef=useRef<HTMLElement>(null);
  if(!data)return <div className="dm-report">{error?<p role="alert" className="error">{error}</p>:<p className="dash-empty">Reading…</p>}</div>;
  const openSite=(id:string)=>{setPlace(id);setPicked(null);window.setTimeout(()=>machinesRef.current?.scrollIntoView?.({behavior:'smooth',block:'start'}),0);};
  const openOutage=(id:number)=>{setOpen(id);window.setTimeout(()=>document.getElementById('bl-outages')?.scrollIntoView?.({behavior:'smooth',block:'start'}),0);};
  const all=data.sites.flatMap(one=>one.machines),online=all.filter(one=>one.state==='live').length,offline=all.filter(one=>one.state==='silent').length,count=(status:string)=>data.sites.filter(one=>one.status===status).length;
  const feed=data.feed,punches=data.punchFeed,waits=punches?punches.waiting.machine+punches.waiting.locked:0;
  const site=data.sites.find(one=>one.id===place),why=picked?whyOf(data,picked):null,hours=Array.from({length:24},(_,hour)=>hour);
  const pick=(next:Picked)=>setPicked(next);
  const box=(one:Site,hour:number,machine?:Machine)=>{const shown=shownOf(data,one,hour,machine);return <td key={hour} className={hour===data.nowHour?'bl-nowcol':''}>
    <button type="button" className={`bl-cell ${shown.tone}${shown.back?' back':''}${picked?.site===one.id&&picked.hour===hour&&picked.machine===machine?.key?' on':''}`} title={`${hourRange(hour)}: ${shown.word}. Click for the reason.`}
      aria-label={`${hourRange(hour)}: ${shown.word}`} data-mark={shown.mark} style={splitStyle(shown)} onClick={()=>pick({site:one.id,hour,machine:machine?.key})}>{shown.text&&<span className="bl-print">{shown.text}</span>}</button></td>;};
  const statusCell=(tone:string,label:string,note:string)=><td className="bl-stat"><span className={`bl-status ${tone}`}>{label}</span>{note&&<small>{note}</small>}</td>;
  const sinceNote=(value:string|null)=>value?`since ${when(value,indiaDate(value)!==data.today)}`:'';
  const counted=data.countingSince&&data.date<data.today&&Date.parse(data.countingSince)>Date.parse(data.date+'T23:59:59+05:30');
  return <>
    <section className="dm-report" aria-label="Sites now">
      <h3><b data-smart-print-skip="">A</b>Sites now<small role="status">{busy?'Reading…':`as of ${data.asOf}`}</small></h3>
      {error&&<p role="alert" className="error">{error}</p>}
      {feed&&!feed.at&&<p className="dash-not-read" role="alert">The eSSL device list has not been received yet. The small program must be installed once on the eSSL server PC (docs/essl-agent in the project); until then every machine is shown as not in the eSSL list.</p>}
      {feed?.stale&&<p className="dash-not-read" role="alert">eSSL list not received since {when(feed.at)}. The machines are shown as they were then; nothing is counted or alerted until the program on the eSSL server PC sends again.</p>}
      {punches?.at&&punches.stale&&<p className="dash-not-read" role="alert">Punches not received from eSSL since {when(punches.at)}. Attendance already received is not changed; the punches come by themselves when the program on the eSSL server PC sends again, or import the machine's .DAT file.</p>}
      {punches&&waits>0&&<p className="dash-note" role="status"><b>{waits.toLocaleString('en-IN')} punches from eSSL are waiting.</b>{punches.waiting.machine>0&&<> {punches.waiting.machine.toLocaleString('en-IN')} are of a machine that is not an Active machine of the Machine Master{punches.waiting.serials.length>0&&<> (serial no. {punches.waiting.serials.map(one=>`${one.serial}: ${one.punches}`).join(', ')})</>}: they are taken in once its serial no. is entered there.</>}{punches.waiting.locked>0&&<> {punches.waiting.locked.toLocaleString('en-IN')} are of locked days: a locked day does not change; they are taken in only after the day is unlocked.</>}</p>}
      {data.sites.length>0&&<div className="bl-band" aria-label="Machines and sites now">
        <span><b>{all.length}</b>Machines</span><span className="good"><b>{online}</b>Online</span><span className="bad"><b>{offline}</b>Offline</span>
        <span className="good"><b>{count('live')}</b>Sites live</span><span className="warn"><b>{count('partly')}</b>Sites partly live</span><span className="bad"><b>{count('down')}</b>Sites not live</span></div>}
      {!data.sites.length?<p className="dash-empty">No machine of your sites is in the Machine Master (Biometric Attendance › Machine Master).</p>:<div className="dash-scroll"><table className="dash-table dm-table bl-sites">
        <thead><tr><th className="num">Sr.</th><th>Site</th><th className="num">Machines</th><th className="num">Online</th><th className="num">Offline</th><th>Status</th><th>Not live since</th><th>Down for</th><th>{punches?.at?'Last punches received':'Last .DAT import'}</th><th>Reason</th></tr></thead>
        <tbody>{data.sites.map((one,index)=>{const off=one.machines.filter(machine=>machine.state==='silent');return <tr key={one.id} className={one.id===place?'bl-picked':''}><td className="num">{index+1}</td>
          <td><button type="button" className="dash-link" title="Click for the machines of this site" aria-expanded={one.id===place} onClick={()=>openSite(one.id)}>{one.name}</button></td>
          <td className="num">{one.total}</td><td className="num">{one.live}</td><td className="num">{off.length||''}</td>
          <td><button type="button" className={`bl-status ${one.status}`} title="Click for the reason" onClick={()=>pick({site:one.id,hour:null})}>{one.statusLabel}</button></td>
          <td>{one.status==='down'?when(one.lastContact):''}</td><td>{one.status==='down'?span(one.silentMinutes):''}</td><td>{when(one.lastImport)}</td>
          <td className="bl-reason">{one.status==='partly'?`${off.length} ${off.length===1?'machine':'machines'} offline: ${off.map(machine=>machine.name).join(', ')}. Press the site for each reason.`:one.reason}</td></tr>;})}</tbody>
      </table></div>}
      <p className="dash-note">A machine is online when the eSSL server heard from it in the last {data.rules.liveWithinMinutes} minutes{feed?.at?` (list of ${feed.devices} devices, received ${when(feed.at)})`:''}. A site is <b>Live</b> (green) when every machine is online, <b>Not live</b> (red) when none is, <b>Partly live</b> (orange) when some are.
        One machine offline for {data.rules.alertHours} hours: Telegram to the site's HR, then once a day. The whole site not live for {data.rules.alertHours} hours: Telegram to the site's HR and to {data.told.linked.join(', ')||'nobody yet'}, a reminder every {data.rules.alertHours} hours, and a message when it is live again.
        {data.told.missing.length>0&&<> <b>Not on the CALIBER HR bot, so not told: {data.told.missing.join(', ')}.</b></>} {punches?.at?<>Attendance punches come from eSSL by themselves, for dates from {punches.from.split('-').reverse().join('-')} (last received {when(punches.at)}); the .DAT import stays as the backup.</>:<>Attendance itself still comes from each machine's .DAT import.</>}</p>
      {data.sites.some(one=>!one.siteHr.length)&&<p className="dash-not-read">No Site HR (HR Manager) is set in Approval Master › Hierarchy for: {data.sites.filter(one=>!one.siteHr.length).map(one=>one.name).join(', ')}. Their alerts go to the senior people only.</p>}
    </section>

    {site&&<section className="dm-report" aria-label="Machines of the site" ref={machinesRef}>
      <h3><b data-smart-print-skip="">A2</b>Machines of {site.name}<small>{site.total} machines · {site.live} online · {site.machines.filter(machine=>machine.state==='silent').length} offline</small></h3>
      <div className="dm-trail"><button type="button" className="dash-link" onClick={()=>{setPlace('');setPicked(null);}}><ChevronLeft aria-hidden="true"/>Back to all sites</button><span>/</span><b>{site.name}</b></div>
      <div className="dash-scroll"><table className="dash-table dm-table bl-sites">
        <thead><tr><th className="num">Sr.</th><th>Machine</th><th>Machine serial no.</th><th>Status</th><th>Last contact</th><th>Down since</th><th>Down for</th><th>Reason</th><th>Answered by</th><th/></tr></thead>
        <tbody>{site.machines.map((machine,index)=><tr key={machine.key} className={machine.state==='silent'?'bl-open':''}><td className="num">{index+1}</td>
          <td><b>{machine.name}</b>{machine.esslName&&<small className="bl-sub">eSSL: {machine.esslName}</small>}</td><td>{machine.serial||'Not in Machine Master'}</td>
          <td><span className={`bl-status ${MACHINE_TONE[machine.state]}`}>{MACHINE_LABEL[machine.state]}</span></td><td>{when(machine.lastContact)||'never'}</td>
          <td className={machine.downSince?'bl-bad':''}>{when(machine.downSince)}</td><td>{machine.downSince?span(machine.downMinutes||0):''}</td>
          <td className="bl-reason">{machine.reason}</td><td className="bl-reason">{machine.answeredBy}</td>
          <td>{machine.outage?<button type="button" className="dash-link" onClick={()=>openOutage(machine.outage as number)}>Write the reason</button>:null}</td></tr>)}</tbody>
      </table></div>
      <p className="dash-note">Green is online, red is offline. "System" is what HR Pulse works out by itself; the site's HR writes the real reason, and Virat Singh, Vinod Pinjarkar or Rohit Karade pass it. A machine gets its line for the reason once it is offline for 15 minutes.</p>
    </section>}

    <section className="dm-report" aria-label="Hour by hour">
      <h3><b data-smart-print-skip="">B</b>Hour by hour{site?` · ${site.name}`:''}<small>{counted?'Counting began after this date':''}</small>
        <label>Date<input type="date" value={date||data.date} max={data.today} onChange={event=>{setDate(event.target.value===data.today?'':event.target.value);setPicked(null);}}/></label></h3>
      {site&&<div className="dm-trail"><button type="button" className="dash-link" onClick={()=>{setPlace('');setPicked(null);}}><ChevronLeft aria-hidden="true"/>All sites</button><span>/</span><b>{site.name}</b></div>}
      <div className="dash-scroll"><table className="bl-grid">
        <thead><tr><th className="bl-sr">Sr.</th><th className="bl-name">{site?'Machine':'Site / machine'}</th>{site&&<th className="bl-serial">Machine serial no.</th>}<th className="bl-stat">Status</th>{hours.map(hour=><th key={hour} className={hour===data.nowHour?'bl-hour bl-nowcol':'bl-hour'}>{hourLabel(hour)} –<br/>{hourLabel((hour+1)%24)}</th>)}</tr></thead>
        <tbody>{site?site.machines.map((machine,index)=><tr key={machine.key}><td className="bl-sr">{index+1}</td><th title={machine.serial?`Serial no. ${machine.serial}`:'No serial no. in the Machine Master'}>{machine.name}{machine.esslName&&<small>eSSL: {machine.esslName}</small>}</th>
            <td className={machine.serial?'bl-serial':'bl-serial none'}>{machine.serial||'Not in Machine Master'}</td>{statusCell(MACHINE_TONE[machine.state],MACHINE_LABEL[machine.state],sinceNote(downFrom(site,machine)))}{hours.map(hour=>box(site,hour,machine))}</tr>)
          :data.sites.map((one,index)=><Fragment key={one.id}><tr className="bl-siterow"><td className="bl-sr">{index+1}</td><th><button type="button" className="dash-link" title="Click for the machines of this site" onClick={()=>openSite(one.id)}>{one.name}</button></th>{statusCell(one.status,one.statusLabel,one.status==='partly'?`${one.connected-one.live} of ${one.connected} offline`:sinceNote(downFrom(one)))}{hours.map(hour=>box(one,hour))}</tr>
            {/* Every machine of the site under it, hour by hour (owner, 22 Dec 2026: "it should display all machines present at that site for status in time"). */}
            {one.machines.map((machine,at)=><tr key={machine.key} className="bl-subrow"><td className="bl-sr">{index+1}.{at+1}</td><th className="bl-sub" title={machine.serial?`Serial no. ${machine.serial}`:'No serial no. in the Machine Master'}>{machine.name}<small>{machine.serial||'Not in Machine Master'}</small></th>
              {statusCell(MACHINE_TONE[machine.state],MACHINE_LABEL[machine.state],sinceNote(downFrom(one,machine)))}{hours.map(hour=>box(one,hour,machine))}</tr>)}</Fragment>)}</tbody>
      </table></div>
      <p className="dash-note"><span className="bl-key green">✓</span> online in every minute checked · <span className="bl-key amber split">4 min off</span> offline for part of the hour (a site: "2 of 3" machines online) · <span className="bl-key red">✕</span> offline the whole time · <span className="bl-key red back">✕</span> offline by eSSL's last ping, before HR Pulse was counting (the first box says from when) · <span className="bl-key grey">Grey</span> not checked, or still to come. Status is now. Click a box for the reason and the minutes. Read again every 5 minutes.</p>
      {why&&<div className={`bl-why ${why.tone}`} role="status"><h4>{why.title}</h4>{why.lines.map((line,index)=><p key={index}>{toneParts(line).map((part,at)=>part.tone?<span key={at} className={`bl-say ${part.tone}`}>{part.text}</span>:part.text)}</p>)}
        {why.outages.map(outage=><p key={outage.id}><b className={`bl-say ${outage.endedAt?'':'bad'}`}>{outage.machine||'The whole site'} {outage.endedAt?`was offline from ${when(outage.startedAt)} to ${when(outage.endedAt)}`:`has been offline since ${when(outage.startedAt)} and is still offline`} ({span(outage.minutes)}).</b> {outage.systemProof==='likely'?'Likely cause: ':''}{outage.systemReason}{outage.siteAt?`The site says: ${outage.siteHeadLabel}. ${outage.siteReason}`:''} {outage.decidedAt?`Responsibility: ${outage.finalHeadLabel}.`:''} <button type="button" className="dash-link" onClick={()=>openOutage(outage.id)}>Open this outage</button></p>)}
      </div>}
    </section>

    <section className="dm-report" aria-label="Outages" id="bl-outages">
      <h3><b data-smart-print-skip="">C</b>Outages of {data.date===data.today?'today, and those still open':data.date.split('-').reverse().join('-')}<small>{data.outages.length} in all</small></h3>
      {!data.outages.length?<p className="dash-empty">No site or machine went not live.</p>:<div className="dash-scroll"><table className="dash-table dm-table">
        <thead><tr><th className="num">Sr.</th><th>Site</th><th>Machine</th><th>Not live from</th><th>Live again</th><th>Down for</th><th className="num">Messages</th><th>On it</th><th>Counts as</th><th>Where it stands</th><th/></tr></thead>
        <tbody>{data.outages.map((outage,index)=><Fragment key={outage.id}><tr className={outage.endedAt?'':'bl-open'}><td className="num">{index+1}</td><td>{outage.site}</td><td>{outage.machine||'Whole site'}</td><td>{when(outage.startedAt)}</td><td>{outage.endedAt?when(outage.endedAt):'not yet'}</td><td>{span(outage.minutes)}</td>
          <td className="num">{outage.alerts||''}</td><td>{outage.ackBy?`${outage.ackBy}, ${when(outage.ackAt,false)}`:''}</td><td>{outage.counted.label}</td><td><span className={`bl-state ${outage.state}`}>{outage.stateLabel}</span></td>
          <td><button type="button" className="dash-link" aria-expanded={open===outage.id} onClick={()=>setOpen(open===outage.id?null:outage.id)}>{open===outage.id?'Close':'Open'}</button></td></tr>
          {open===outage.id&&<tr className="bl-detail-row"><td colSpan={11}><OutageDetail grant={grant} board={data} outage={outage} saved={reload}/></td></tr>}</Fragment>)}</tbody>
      </table></div>}
      <p className="dash-note">The site writes its reason within {data.rules.answerHours} hours of the alert; after that the outage counts as "Not answered by site". Virat Singh, Vinod Pinjarkar or Rohit Karade pass the site's answer, or reject it and set the responsibility.</p>
    </section>

    <Scorecard grant={grant} refresh={refresh}/>

    {data.everySite&&data.unknown.length>0&&<section className="dm-report" aria-label="In eSSL but not in the Machine Master">
      <h3><b data-smart-print-skip="">E</b>In eSSL but not in HR Pulse's Machine Master<small>{data.unknown.length}</small></h3>
      <div className="dash-scroll"><table className="dash-table dm-table"><thead><tr><th className="num">Sr.</th><th>Name in eSSL</th><th>Machine serial no.</th><th>Status</th><th>Last contact</th><th>Where from</th></tr></thead>
        <tbody>{data.unknown.map((one,index)=><tr key={one.serial}><td className="num">{index+1}</td><td>{one.name||'—'}</td><td>{one.serial}</td>
          <td>{one.listed?<span className={`bl-status ${one.online?'live':'down'}`}>{one.online?'Online':'Offline'}</span>:''}</td><td>{when(one.lastPing||null)||(one.listed?'never':when(one.lastSeen))}</td>
          <td>{one.listed?'eSSL list':'Called HR Pulse itself earlier; not in the eSSL list'}</td></tr>)}</tbody></table></div>
      <p className="dash-note">Enter this serial no. against the right machine of its site in Biometric Attendance › Machine Master, and the machine shows under its site within a minute.</p>
    </section>}
  </>;
}

export default function BiometricLive({grant}:{grant:string}){
  const [shown,setShown]=useState(false),[refresh,setRefresh]=useState(0);
  useEffect(()=>{
    if(!shown)return;
    const timer=window.setInterval(()=>{if(document.visibilityState==='visible')setRefresh(value=>value+1);},REFRESH_MS);
    return()=>window.clearInterval(timer);
  },[shown]);
  return <section className={'dm bl'+(shown?' on':'')} aria-label="Serial No. 3, Biometric Live">
    <div className="dm-head">
      <button type="button" className="dm-open" aria-expanded={shown} onClick={()=>setShown(value=>!value)}><span className="dm-no">3</span><span className="dm-name"><b>Biometric Live</b><small>Site-wise, hour by hour: which sites' biometric machines are in touch, why not, and who answers for it</small></span><span className="dm-go">{shown?<>Close<ChevronUp aria-hidden="true"/></>:<>Open<ChevronDown aria-hidden="true"/></>}</span></button>
      {shown&&<button type="button" className="dm-refresh" onClick={()=>setRefresh(value=>value+1)}><RefreshCw aria-hidden="true"/>Refresh</button>}
    </div>
    {shown&&<div className="dm-body"><Report grant={grant} refresh={refresh} reload={()=>setRefresh(value=>value+1)}/></div>}
  </section>;
}
