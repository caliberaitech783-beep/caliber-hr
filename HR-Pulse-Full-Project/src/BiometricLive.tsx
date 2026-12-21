import {Fragment,useEffect,useState,type FormEvent} from 'react';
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
   "Live" is the machine's own "I am alive" call to HR Pulse; attendance still comes from the .DAT import.
   The server (server/biometric-live.mjs) decides everything; this file draws it and reads again every 5 minutes. */
type Cell={state:'green'|'amber'|'red'|'grey';minutes:number;counted:number;silent?:string[]};
type Machine={key:string;name:string;location:string;serial:string;state:'live'|'silent'|'awaiting'|'no-serial';firstContact:string|null;lastContact:string|null;cells:Cell[]};
type Site={id:string;name:string;status:'live'|'partly'|'down'|'awaiting'|'none';statusLabel:string;total:number;connected:number;live:number;awaiting:number;noSerial:number;lastContact:string|null;
  silentMinutes:number;reason:string;outage:number|null;lastImport:string|null;siteHr:string[];cells:Cell[];machines:Machine[];connect?:{sentAt:string;sentTo:string[];missing:string[];by:string;times:number;forwardTo?:string[]}|null};
type Outage={id:number;siteId:string;site:string;startedAt:string;endedAt:string|null;alerts:number;machines:string[];systemHeadLabel:string;systemProof:string;systemReason:string;ackBy:string;ackAt:string|null;
  siteHead:string;siteHeadLabel:string;siteReason:string;siteBy:string;siteAt:string|null;decision:string;finalHead:string;finalHeadLabel:string;delayHeadLabel:string;decidedBy:string;decidedAt:string|null;decisionRemark:string;
  state:string;stateLabel:string;counted:{key:string;label:string;firm:boolean};minutes:number;log:{at:string;what:string;detail:string}[]};
type Head={key:string;name:string;about?:string};
type Board={asOf:string;now:string;date:string;today:string;nowHour:number;countingSince:string|null;lastCount:string|null;rules:{liveWithinMinutes:number;alertHours:number;answerHours:number};heads:Head[];
  connectSteps?:string[];serverAddress?:string;canConfirm:boolean;everySite:boolean;told:{linked:string[];missing:string[]};sites:Site[];outages:Outage[];unknown:{serial:string;firstSeen:string;lastSeen:string;hits:number}[]};
type Line={site:string;outages:number;minutes:number;heads:Record<string,number>;notAnswered:number;open:number;time:string;average:string;ack:string};
type Month={asOf:string;month:string;heads:Head[];lines:Line[]};
type Picked={site:string;hour:number|null;machine?:string};

export const REFRESH_MS=5*60_000;
const isBoard=(value:unknown):value is Board=>Boolean(value)&&Array.isArray((value as Board).sites)&&Array.isArray((value as Board).outages);
const isMonth=(value:unknown):value is Month=>Boolean(value)&&Array.isArray((value as Month).lines);
export const hourLabel=(hour:number)=>`${hour%12||12} ${hour<12?'AM':'PM'}`;
export const when=(value:string|null|undefined,withDay=true)=>{
  if(!value)return '';
  const time=new Date(value);if(Number.isNaN(time.getTime()))return '';
  return time.toLocaleString('en-IN',{timeZone:'Asia/Kolkata',...(withDay?{day:'2-digit',month:'short'}:{}),hour:'numeric',minute:'2-digit',hour12:true});
};
export const span=(minutes:number)=>{
  const value=Math.max(0,Math.round(minutes)),days=Math.floor(value/1440),hours=Math.floor(value%1440/60),rest=value%60;
  return [days?`${days} d`:'',hours?`${hours} h`:'',(!days&&rest)||(!days&&!hours)?`${rest} m`:''].filter(Boolean).join(' ');
};
const hoursOf=(minutes:number)=>minutes?(minutes/60).toFixed(1):'';
const MACHINE_LABEL={live:'Live','silent':'Not live',awaiting:'Awaiting contact','no-serial':'No serial no. in Machine Master'} as const;
const CELL_WORD={green:'Live the whole hour',amber:'Live for part of the hour',red:'Not live in this hour',grey:'Nothing counted'} as const;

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
    if(site.status==='live')lines.push('Every connected machine called HR Pulse in the last few minutes.');
    for(const one of site.machines)lines.push(`${one.name}${one.serial?` (${one.serial})`:''}: ${MACHINE_LABEL[one.state]}${one.lastContact?`, last contact ${when(one.lastContact)}`:''}.`);
    return {title:`${name} · now · ${site.statusLabel}`,tone:site.status==='live'?'green':site.status==='partly'?'amber':site.status==='down'?'red':'grey',lines,outages:board.outages.filter(one=>one.siteId===site.id&&!one.endedAt)};
  }
  const cell=(machine?machine.cells:site.cells)[picked.hour]||{state:'grey',minutes:0,counted:0},from=Date.parse(`${board.date}T${String(picked.hour).padStart(2,'0')}:00:00+05:30`),to=from+3600000;
  const inHour=board.outages.filter(one=>one.siteId===site.id&&Date.parse(one.startedAt)<to&&(!one.endedAt||Date.parse(one.endedAt)>=from));
  const lines:string[]=[];
  if(cell.state==='grey')lines.push(board.date===board.today&&picked.hour>board.nowHour?'This hour is still to come.':
    !site.connected?'No machine of this site has called HR Pulse yet, so nothing is counted.':'Nothing was counted in this hour: it is before the machine\'s first contact, before counting began, or HR Pulse itself was not running.');
  else{
    lines.push(`In touch ${cell.minutes} of the ${cell.counted} minutes counted.`);
    if(cell.counted<55&&!(board.date===board.today&&picked.hour===board.nowHour))lines.push(`Only ${cell.counted} of 60 minutes were counted: HR Pulse itself was not running for the rest, or the machine first called in this hour.`);
    if(cell.state==='green')lines.push('The machine called HR Pulse in every counted minute.');
    if(cell.state==='amber'&&'silent' in cell&&cell.silent?.length)lines.push(`Silent in this hour: ${cell.silent.join(', ')}.`);
    if(cell.state==='amber'&&!inHour.length)lines.push(machine?'The machine dropped for part of the hour: its power, its cable or the site\'s internet.':'Some machines were in touch, so the site\'s internet was working: look at the silent machine\'s power, cable or cloud server setting.');
    if(cell.state==='red'&&!inHour.length)lines.push('No call in this hour: the machine\'s power, its cable, the site\'s internet or its cloud server setting.');
  }
  return {title:`${name} · ${hourLabel(picked.hour)} · ${CELL_WORD[cell.state]}`,tone:cell.state,lines,outages:inHour};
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

/** The sites with a machine still to connect: the steps (done on the machine's own keypad at the site), each machine's
    serial no., and to whom the steps went on the CALIBER HR bot (owner, 21 Dec 2026: "CONNECT THEM", "Yes, build and send"). */
function ConnectSteps({grant,board,saved}:{grant:string;board:Board;saved:()=>void}){
  const [busy,setBusy]=useState(''),[said,setSaid]=useState<{site:string;text:string;bad:boolean}|null>(null);
  const waiting=board.sites.filter(site=>site.awaiting>0||site.noSerial>0);
  if(!waiting.length||!board.connectSteps?.length)return null;
  const send=async(site:Site)=>{
    setBusy(site.id);setSaid(null);
    try{const answer=await api<{sent:string[];forward?:string[]}>(grant,'biometric-live/connect-steps','POST',{site:site.id});setSaid({site:site.id,text:answer.sent.length?`Sent to ${answer.sent.join(', ')}.`:`The site's HR is not on the bot. Sent to ${(answer.forward||[]).join(', ')} to forward.`,bad:false});saved();}
    catch(problem){setSaid({site:site.id,text:(problem as Error).message,bad:true});}finally{setBusy('');}
  };
  return <div className="bl-connect">
    <h4>🔌 Connect the machines: {waiting.length} {waiting.length===1?'site has':'sites have'} a machine that is not connected yet</h4>
    <p>A machine is connected on its own keypad at the site, about 2 minutes a machine. HR Pulse cannot do it from here.</p>
    <ol>{board.connectSteps.map((step,index)=><li key={index}>{step}</li>)}</ol>
    <div className="dash-scroll"><table className="dash-table dm-table">
      <thead><tr><th className="num">Sr.</th><th>Site</th><th>Machines to connect</th><th>Steps sent on Telegram to</th><th>Sent on</th><th/></tr></thead>
      <tbody>{waiting.map((site,index)=><tr key={site.id}><td className="num">{index+1}</td><td>{site.name}</td>
        <td className="bl-reason">{site.machines.filter(machine=>machine.state==='awaiting'||machine.state==='no-serial').map(machine=>`${machine.name}: ${machine.serial?`serial no. ${machine.serial}, has not called yet`:'no serial no. in the Machine Master'}`).join(' · ')}</td>
        <td className="bl-reason">{site.connect?.sentTo.length?site.connect.sentTo.join(', '):<b className="bl-bad">{site.siteHr.length?`Not sent: ${site.siteHr.join(', ')} not on the CALIBER HR bot`:'Not sent: no Site HR set'}{site.connect?.forwardTo?.length?`. Sent to ${site.connect.forwardTo.join(', ')} to forward`:''}</b>}</td>
        <td>{site.connect?.sentTo.length||site.connect?.forwardTo?.length?when(site.connect.sentAt):''}</td>
        <td><button type="button" className="dash-link" disabled={busy===site.id} onClick={()=>void send(site)}>{busy===site.id?'Sending…':site.connect?.sentTo.length?'Send again':'Send the steps'}</button>
          {said?.site===site.id&&<small role={said.bad?'alert':'status'} className={said.bad?'bl-bad':''}> {said.text}</small>}</td></tr>)}</tbody>
    </table></div>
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
    <p className="dash-note">Each time a site's every connected machine was silent for 15 minutes or more. Hours are under the confirmed responsibility; until it is confirmed, under what the site says or the system finds, and "Not answered by site" once the site's time is over.</p>
  </section>;
}

function Report({grant,refresh,reload}:{grant:string;refresh:number;reload:()=>void}){
  const [date,setDate]=useState(''),[place,setPlace]=useState(''),[picked,setPicked]=useState<Picked|null>(null),[open,setOpen]=useState<number|null>(null);
  const {data,error,busy}=useLoad<Board>(grant,'biometric-live'+(date?'?date='+date:''),refresh,isBoard);
  if(!data)return <div className="dm-report">{error?<p role="alert" className="error">{error}</p>:<p className="dash-empty">Reading…</p>}</div>;
  const site=data.sites.find(one=>one.id===place),why=picked?whyOf(data,picked):null,hours=Array.from({length:24},(_,hour)=>hour);
  const pick=(next:Picked)=>setPicked(next);
  const box=(cell:Cell,siteId:string,hour:number,machine?:string)=><td key={hour} className={hour===data.nowHour?'bl-nowcol':''}>
    <button type="button" className={`bl-cell ${cell.state}${picked?.site===siteId&&picked.hour===hour&&picked.machine===machine?' on':''}`} title={`${hourLabel(hour)}: ${CELL_WORD[cell.state]}. Click for the reason.`}
      aria-label={`${hourLabel(hour)}: ${CELL_WORD[cell.state]}`} onClick={()=>pick({site:siteId,hour,machine})}>{cell.state==='grey'?'':cell.minutes}</button></td>;
  const counted=data.countingSince&&data.date<data.today&&Date.parse(data.countingSince)>Date.parse(data.date+'T23:59:59+05:30');
  return <>
    <section className="dm-report" aria-label="Sites now">
      <h3><b data-smart-print-skip="">A</b>Sites now<small role="status">{busy?'Reading…':`as of ${data.asOf}`}</small></h3>
      {error&&<p role="alert" className="error">{error}</p>}
      {!data.sites.length?<p className="dash-empty">No machine of your sites is in the Machine Master (Biometric Attendance › Machine Master).</p>:<div className="dash-scroll"><table className="dash-table dm-table bl-sites">
        <thead><tr><th className="num">Sr.</th><th>Site</th><th className="num">Machines</th><th className="num">Live now</th><th>Last contact</th><th>Not live since</th><th>Down for</th><th>Last .DAT import</th><th>Status</th><th>Reason</th></tr></thead>
        <tbody>{data.sites.map((one,index)=><tr key={one.id}><td className="num">{index+1}</td>
          <td><button type="button" className="dash-link" title="Click for the machines of this site" onClick={()=>{setPlace(one.id);setPicked(null);}}>{one.name}</button></td>
          <td className="num">{one.total}</td><td className="num">{one.connected?`${one.live} of ${one.connected}`:'—'}</td><td>{when(one.lastContact)||'never'}</td>
          <td>{one.status==='down'?when(one.lastContact):''}</td><td>{one.status==='down'?span(one.silentMinutes):''}</td><td>{when(one.lastImport)}</td>
          <td><button type="button" className={`bl-status ${one.status}`} title="Click for the reason" onClick={()=>pick({site:one.id,hour:null})}>{one.statusLabel}</button></td>
          <td className="bl-reason">{one.reason}</td></tr>)}</tbody>
      </table></div>}
      <p className="dash-note">A machine is live when it called HR Pulse in the last {data.rules.liveWithinMinutes} minutes. A site is <b>Not live</b> (red) when every connected machine is silent, <b>Partly live</b> (orange) when some are.
        Not live for {data.rules.alertHours} hours: Telegram to the site's HR and to {data.told.linked.join(', ')||'nobody yet'}, a reminder every {data.rules.alertHours} hours, and a message when it is live again.
        {data.told.missing.length>0&&<> <b>Not on the CALIBER HR bot, so not told: {data.told.missing.join(', ')}.</b></>} Attendance itself still comes from each machine's .DAT import.</p>
      {data.sites.some(one=>!one.siteHr.length)&&<p className="dash-not-read">No Site HR (HR Manager) is set in Approval Master › Hierarchy for: {data.sites.filter(one=>!one.siteHr.length).map(one=>one.name).join(', ')}. Their alerts go to the senior people only.</p>}
      <ConnectSteps grant={grant} board={data} saved={reload}/>
    </section>

    <section className="dm-report" aria-label="Hour by hour">
      <h3><b data-smart-print-skip="">B</b>Hour by hour{site?` · ${site.name}`:''}<small>{counted?'Counting began after this date':''}</small>
        <label>Date<input type="date" value={date||data.date} max={data.today} onChange={event=>{setDate(event.target.value===data.today?'':event.target.value);setPicked(null);}}/></label></h3>
      {site&&<div className="dm-trail"><button type="button" className="dash-link" onClick={()=>{setPlace('');setPicked(null);}}><ChevronLeft aria-hidden="true"/>All sites</button><span>/</span><b>{site.name}</b></div>}
      <div className="dash-scroll"><table className="bl-grid">
        <thead><tr><th className="bl-sr">Sr.</th><th className="bl-name">{site?'Machine':'Site'}</th>{site&&<th className="bl-serial">Machine serial no.</th>}{hours.map(hour=><th key={hour} className={hour===data.nowHour?'bl-nowcol':''}>{hourLabel(hour)}</th>)}</tr></thead>
        <tbody>{site?site.machines.map((machine,index)=><tr key={machine.key}><td className="bl-sr">{index+1}</td><th title={machine.serial?`Serial no. ${machine.serial}`:'No serial no. in the Machine Master'}>{machine.name}<small>{MACHINE_LABEL[machine.state]}</small></th>
            <td className={machine.serial?'bl-serial':'bl-serial none'}>{machine.serial||'Not in Machine Master'}</td>{machine.cells.map((cell,hour)=>box(cell,site.id,hour,machine.key))}</tr>)
          :data.sites.map((one,index)=><tr key={one.id}><td className="bl-sr">{index+1}</td><th><button type="button" className="dash-link" title="Click for the machines of this site" onClick={()=>{setPlace(one.id);setPicked(null);}}>{one.name}</button></th>{one.cells.map((cell,hour)=>box(cell,one.id,hour))}</tr>)}</tbody>
      </table></div>
      <p className="dash-note">Each box: the minutes of that hour in touch. <span className="bl-key green">Green</span> the whole hour · <span className="bl-key amber">Orange</span> part of the hour, or only some machines · <span className="bl-key red">Red</span> not at all · <span className="bl-key grey">Grey</span> nothing counted (the hour is still to come, or HR Pulse was not running). Click a box for the reason. Read again every 5 minutes.</p>
      {why&&<div className={`bl-why ${why.tone}`} role="status"><h4>{why.title}</h4>{why.lines.map((line,index)=><p key={index}>{line}</p>)}
        {why.outages.map(outage=><p key={outage.id}><b>Outage from {when(outage.startedAt)}{outage.endedAt?` to ${when(outage.endedAt)}`:', still not live'} ({span(outage.minutes)}).</b> {outage.systemReason} {outage.siteAt?`The site says: ${outage.siteHeadLabel}. ${outage.siteReason}`:''} {outage.decidedAt?`Responsibility: ${outage.finalHeadLabel}.`:''} <button type="button" className="dash-link" onClick={()=>setOpen(outage.id)}>Open this outage</button></p>)}
      </div>}
    </section>

    <section className="dm-report" aria-label="Outages">
      <h3><b data-smart-print-skip="">C</b>Outages of {data.date===data.today?'today, and those still open':data.date.split('-').reverse().join('-')}<small>{data.outages.length} in all</small></h3>
      {!data.outages.length?<p className="dash-empty">No site went not live.</p>:<div className="dash-scroll"><table className="dash-table dm-table">
        <thead><tr><th className="num">Sr.</th><th>Site</th><th>Not live from</th><th>Live again</th><th>Down for</th><th className="num">Messages</th><th>On it</th><th>Counts as</th><th>Where it stands</th><th/></tr></thead>
        <tbody>{data.outages.map((outage,index)=><Fragment key={outage.id}><tr className={outage.endedAt?'':'bl-open'}><td className="num">{index+1}</td><td>{outage.site}</td><td>{when(outage.startedAt)}</td><td>{outage.endedAt?when(outage.endedAt):'not yet'}</td><td>{span(outage.minutes)}</td>
          <td className="num">{outage.alerts||''}</td><td>{outage.ackBy?`${outage.ackBy}, ${when(outage.ackAt,false)}`:''}</td><td>{outage.counted.label}</td><td><span className={`bl-state ${outage.state}`}>{outage.stateLabel}</span></td>
          <td><button type="button" className="dash-link" aria-expanded={open===outage.id} onClick={()=>setOpen(open===outage.id?null:outage.id)}>{open===outage.id?'Close':'Open'}</button></td></tr>
          {open===outage.id&&<tr className="bl-detail-row"><td colSpan={10}><OutageDetail grant={grant} board={data} outage={outage} saved={reload}/></td></tr>}</Fragment>)}</tbody>
      </table></div>}
      <p className="dash-note">The site writes its reason within {data.rules.answerHours} hours of the alert; after that the outage counts as "Not answered by site". Virat Singh, Vinod Pinjarkar or Rohit Karade pass the site's answer, or reject it and set the responsibility.</p>
    </section>

    <Scorecard grant={grant} refresh={refresh}/>

    {data.everySite&&data.unknown.length>0&&<section className="dm-report" aria-label="Machines calling that are not in the Machine Master">
      <h3><b data-smart-print-skip="">E</b>Machines calling HR Pulse that are not in the Machine Master<small>{data.unknown.length}</small></h3>
      <div className="dash-scroll"><table className="dash-table dm-table"><thead><tr><th className="num">Sr.</th><th>Serial no. it sends</th><th>First seen</th><th>Last seen</th><th className="num">Calls noted</th></tr></thead>
        <tbody>{data.unknown.map((one,index)=><tr key={one.serial}><td className="num">{index+1}</td><td>{one.serial}</td><td>{when(one.firstSeen)}</td><td>{when(one.lastSeen)}</td><td className="num">{one.hits}</td></tr>)}</tbody></table></div>
      <p className="dash-note">Enter this serial no. against the right machine in Biometric Attendance › Machine Master, and the machine shows under its site within a minute.</p>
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
