import {useEffect,useMemo,useState,type ReactNode} from 'react';
import {ChevronDown,ChevronUp,Send,ShieldCheck} from 'lucide-react';
import {api} from './api';
import OtpPin,{OtpBox,showBoxes} from './OtpPin';
import type {ListSpec} from './Dashboard';
import {editNext,otpWords,validTill,type OtpBatch,type OtpResult} from './PersonForm';
import type {DraftInfo} from './PersonFormPage';

/* Waiting for RHR's OTP, under Serial No. 1 A (owner, 21 Dec 2026, on the employee form: "while updating the employee
   data here also i need otp to rhr … how will you keep the OTP single or bulk"; shown Person-Form-OTP-Preview.html,
   "Yes, build it"). Every change of the employee form that is kept and not saved yet, at the login's sites. Tick many
   and ask one OTP: each RHR (NCL Vinod Pinjarkar, WCL Virat Singh) gets his own list and OTP, 60 employees at most.
   The OTP of a list is entered here; it saves every employee of the list (server/person-form.mjs). Shown only to a
   login that may edit Employee Master: the server refuses the others and nothing is drawn.
   The same list, with its own words, is Licences waiting for RHR's OTP under Serial No. 4 (LicenceWaiting.tsx).
   Owner, 22–23 Dec 2026 (mockup Sr 3): a junior HR's change waits first for the Site HR's OTP (one employee at a time until 25 Dec 2026; now one OTP for all
   ticked employees of the Site HR, owner's word);
   then for the RHR's, one or many with one OTP. The Site HR (1st OTP) or the RHR (2nd OTP) can send it back with a
   reason; it stays here as Sent back until it is corrected on the form. OTP valid 1 hour; no limit on the RHR's list.
   A licence row has no stage: it is at the RHR.
   Owner, 31 Dec 2026: the employee form's box and the bank's are frozen at the top of HR Analytics (OtpPin.tsx); the list
   opens right under them, and the drafts of the site stay under Serial No. 1 (SharedDrafts). */
type Stage='SITE'|'RHR'|'BACK';
type Row={locked?:{field:string;label:string;from:string;to:string;reason:string}[];final?:boolean;designation?:{from:string;to:string;reason:string}|null;correction?:string;id:string;person:string;code:string;name:string;site:string;rhr:string[];fields:string[];requestedBy:string;at:string;note:string;batch:string|null;stage?:Stage;siteHr?:string;mayReject?:boolean;mayEdit?:boolean;region?:string;group?:string};
type Contact={name:string;mobile:string};
type Approvers={site:string;siteHr:Contact|null;rhr:Contact[]};
type Data={max:number;minutes:number;rows:Row[];batches:OtpBatch[];shared?:DraftInfo[];approvers?:Approvers[]};
const tel=(one:Contact)=>one.mobile?`${one.name} (${one.mobile})`:one.name;
const forwardedWords=(out:{forwarded:{code:string;name:string;rhr:string[]}[]})=>`Site HR's OTP accepted: ${out.forwarded.map(one=>`${one.code} ${one.name}`).join(', ')} now wait${out.forwarded.length===1?'s':''} for the RHR's OTP (${[...new Set(out.forwarded.flatMap(one=>one.rhr))].join(' / ')}). Nothing is in the Employee Master yet.`;
const validFor=(minutes:number)=>minutes%60?`${minutes} minutes`:`${minutes/60} hour${minutes===60?'':'s'}`;

export type WaitingWords={twoSteps?:boolean;title:string;sub:string;get:string;post:string;print:string;what:string;otpName:string;empty:string;note:string;done:(out:OtpResult)=>string};
type Props={grant:string;refresh:number;open:(spec:ListSpec)=>void;onSaved:()=>void};
const FORM_WORDS:WaitingWords={twoSteps:true,title:'Employee form: waiting for OTP',sub:'Changes of the employee form, not saved until the OTP of the RHR',get:'person-form?waiting=1',post:'person-form',print:'person-form-waiting',what:'What will change',otpName:'pform-list-otp-',
  empty:'Nothing is waiting. A change made on an employee\'s form comes here until the RHR\'s OTP is entered.',note:'at the OTP an employee whose details were changed meanwhile is named and stays in this list.',done:otpWords};
/* A row can be ticked to ask its OTP (not out yet, not sent back), or to send it back by the Site HR or the RHR. */
const tickable=(row:Row)=>!row.correction&&((!row.batch&&row.stage!=='BACK')||Boolean(row.mayReject));
const stageChip=(row:Row)=>row.correction?<span className="dash-chip bad">Correction required. {row.correction}</span>:row.stage==='BACK'?<span className="dash-chip bad" title={row.note}>{row.note||'Sent back'}</span>
  :row.batch?<span className="dash-chip good">{row.stage==='SITE'?'Site HR OTP sent':'OTP sent'}</span>
  :row.note?<span className="dash-chip bad" title={row.note}>Not saved: {row.note}</span>
  :row.stage==='SITE'?<span className="dash-chip warn">Waiting for Site HR's OTP{row.siteHr?` (${row.siteHr})`:''}</span>
  :<span className="dash-chip warn">{row.stage==='RHR'?'Waiting for RHR\'s OTP':'Waiting'}</span>;
/** `bank`: the box of the bank accounts, frozen together with this one. */
export default function PersonFormWaiting(props:Props&{bank?:ReactNode}){return <WaitingList {...props} words={FORM_WORDS}/>;}

type CheckRow={role:string;name:string;employeeId:string;username:string;site:string;login:{seen:string;name:string;scope:string;sites:string}|null;
  others:{login:string;name:string;telegram:boolean}[];telegram:boolean;edit:{ok:boolean|null;text:string};sitesOk:boolean;missing:string[];mobile:string;problems:string[]};
type Check={checked:string;rows:CheckRow[];notConnected:number;noLogin:number;noEdit:number;noSite:number;noMobile:number;ready:number};
const yes=(ok:boolean|null,text:string,title?:string)=><span className={'dash-chip '+(ok===null?'plain':ok?'good':'bad')} title={title}>{text}</span>;
/** Owner, 23 Dec 2026: "check how many are not connected … check with their user id linked". The live answer, for the RHRs and logins of every site. */
export function SetupCheck({grant}:{grant:Props['grant']}){
  const [check,setCheck]=useState<Check|null>(null),[problem,setProblem]=useState(''),[busy,setBusy]=useState(false);
  const run=()=>{setBusy(true);setProblem('');api<Check>(grant,'person-form?check=1').then(setCheck,error=>setProblem((error as Error).message)).finally(()=>setBusy(false));};
  return <div className="dm-setup" role="group" aria-label="Site HR set-up check">
    <p><button type="button" disabled={busy} onClick={run}><ShieldCheck aria-hidden="true"/>{busy?'Checking…':check?'Check again':'Site HR set-up check'}</button>
      <small> Telegram (CMLLHRBOT), login, Edit right, site and mobile of the 7 Site HRs and the 2 RHRs, read live.</small></p>
    {problem&&<p className="error" role="alert">{problem}</p>}
    {check&&<>
      <p className="dash-note" role="status"><b>{check.ready} of {check.rows.length} ready</b> · not connected to CMLLHRBOT: <b>{check.notConnected}</b> · not signed in to HR Pulse: <b>{check.noLogin}</b> · no Edit: <b>{check.noEdit}</b> · site not linked: <b>{check.noSite}</b> · no mobile: <b>{check.noMobile}</b> · checked {check.checked}</p>
      <div className="dash-scroll"><table className="dash-table" data-smart-print="print" data-smart-print-list="Site HR set-up check">
        <thead><tr><th>Role</th><th>Name</th><th>Caliber ID</th><th>Site</th><th>Login</th><th>CMLLHRBOT</th><th>Edit on Employee Master</th><th>Site linked</th><th>Mobile</th><th>To do</th></tr></thead>
        <tbody>{check.rows.map(row=><tr key={row.username}>
          <td>{row.role}</td><td>{row.name}</td><td>{row.employeeId}</td><td>{row.site}</td>
          <td>{row.login?yes(true,row.username,`Last seen ${row.login.seen} · ${row.login.sites||'no site'}`):yes(false,row.username+' not seen')}
            {row.others.map(one=><div key={one.login}><small>maybe {one.login} ({one.name}){one.telegram?', connected':''}</small></div>)}</td>
          <td>{yes(row.telegram,row.telegram?'Connected':'Not connected')}</td>
          <td>{yes(row.edit.ok,row.edit.ok===null?'By Pulse menus':row.edit.ok?'Yes':'No',row.edit.text)}</td>
          <td>{yes(row.login||row.sitesOk?row.sitesOk:null,row.sitesOk?'Yes':row.missing.length?'Missing: '+row.missing.join(', '):'Not known yet',row.login?.sites)}</td>
          <td>{row.mobile?yes(true,row.mobile):yes(false,'Not on Employee Master')}</td>
          <td>{row.problems.length?row.problems.join('. ')+'.':'Ready'}</td>
        </tr>)}</tbody></table></div>
      <p className="dash-note">To connect a person to CMLLHRBOT: Approval Management › Telegram › CMLLHRBOT connections lists the Site HRs and RHRs; send them the connect link from there. Pulse's own menus are checked when the person signs in, so "By Pulse menus" is right when no User Access role is set.</p>
    </>}
  </div>;
}

/* Region wise (asked 25 Dec 2026: "Region wise User driver operator should show"; "WCL / NCL. Step 1 by region, then sites
   and employees, with a Driver / Operator filter"). Step 1 one line per region, Step 2 the sites of the region pressed,
   Step 3 the employees; the Show box narrows all three. Only where the server sends a region (the employee form's list). */
const SHOW=['All employees','Drivers and operators','Drivers','Operators','Other staff'] as const;
type Show=typeof SHOW[number];
const inShow=(row:Row,show:Show)=>show==='All employees'||(show==='Drivers and operators'?row.group==='Driver'||row.group==='Operator':show==='Drivers'?row.group==='Driver':show==='Operators'?row.group==='Operator':row.group!=='Driver'&&row.group!=='Operator');
const REGION_ORDER=['WCL','NCL'];
const figures=[
  {key:'siteHr',short:'Site HR',label:"Waiting for the Site HR's OTP",matches:(r:Row)=>!r.correction&&!r.batch&&r.stage==='SITE'},
  {key:'rhr',short:'RHR',label:"Waiting for the RHR's OTP",matches:(r:Row)=>!r.correction&&!r.batch&&r.stage!=='SITE'&&r.stage!=='BACK'},
  {key:'sent',short:'OTP sent',label:'OTP sent, to be entered',matches:(r:Row)=>!!r.batch},
  {key:'back',short:'Sent back',label:'Sent back with a reason',matches:(r:Row)=>r.stage==='BACK'},
  {key:'fix',short:'Correction',label:'Correction required: details missing or changed',matches:(r:Row)=>!!r.correction}
] as const;
type Figure=typeof figures[number];
const tally=(rows:Row[])=>({all:rows.length,siteHr:rows.filter(figures[0].matches).length,rhr:rows.filter(figures[1].matches).length,
  sent:rows.filter(figures[2].matches).length,back:rows.filter(figures[3].matches).length,drivers:rows.filter(row=>row.group==='Driver').length,operators:rows.filter(row=>row.group==='Operator').length});
function StepTable({title,first,keys,rowsOf,chosen,pick,print}:{title:string;first:string;keys:string[];rowsOf:(key:string)=>Row[];chosen:string;pick:(key:string)=>void;print:string}){
  const cells=(rows:Row[])=>{const t=tally(rows);return <><td>{t.all}</td><td>{t.drivers}</td><td>{t.operators}</td><td>{t.siteHr}</td><td>{t.rhr}</td><td>{t.sent}</td><td>{t.back}</td></>;};
  return <><h4 className="dm-wait-step">{title}</h4>
    <div className="dash-scroll"><table className="dash-table dm-wait-steps" aria-label={title} data-smart-print="print" data-smart-print-list={print}>
      <thead><tr><th>{first}</th><th>Employees waiting</th><th>Drivers</th><th>Operators</th><th>Waiting for Site HR's OTP</th><th>Waiting for RHR's OTP</th><th>OTP sent</th><th>Sent back</th></tr></thead>
      <tbody>{keys.map(key=><tr key={key} className={key===chosen?'dm-wait-on':undefined}><td><button type="button" className="dash-link" aria-pressed={key===chosen} onClick={()=>pick(key)}>{key}</button></td>{cells(rowsOf(key))}</tr>)}
        <tr className="dm-wait-total"><td><b>Total</b></td>{cells(keys.flatMap(rowsOf))}</tr></tbody></table></div></>;
}

export function WaitingList({grant,refresh,open,onSaved,words,bank}:Props&{words:WaitingWords;bank?:ReactNode}){
  const [data,setData]=useState<Data|null>(null),[shown,setShown]=useState(false),[ticked,setTicked]=useState<Set<string>>(new Set()),[otps,setOtps]=useState<Record<string,string>>({});
  const [busy,setBusy]=useState(''),[problem,setProblem]=useState(''),[said,setSaid]=useState(''),[again,setAgain]=useState(0);
  const [failed,setFailed]=useState(false);
  const [back,setBack]=useState<string[]|null>(null),[reason,setReason]=useState('');
  const [figure,setFigure]=useState<Figure|null>(null);
  const [show,setShow]=useState<Show>('All employees'),[region,setRegion]=useState(''),[site,setSite]=useState('');
  useEffect(()=>{
    let live=true;
    api<Data>(grant,words.get).then(out=>{if(!live||!Array.isArray(out?.rows))return;setData(out);setFailed(false);
      setTicked(current=>new Set([...current].filter(id=>out.rows.some(row=>row.id===id&&tickable(row)))));}).catch(error=>{if(!live)return;
      // Frozen: a box that could not be read stays and says so; only a login that may not edit Employee Master sees none.
      const refused=(error as {status?:number}).status===403;setFailed(!refused);if(refused||!words.twoSteps)setData(null);});
    return()=>{live=false;};
  },[grant,refresh,again,words.get,words.twoSteps]);
  const allFree=useMemo(()=>(data?.rows||[]).filter(row=>!row.correction&&!row.batch&&row.stage!=='BACK'),[data]);
  if(!data)return words.twoSteps?<OtpPin>{failed&&<OtpBox icon={<ShieldCheck aria-hidden="true"/>} title={words.title} sub={words.sub} total={null} tiles={[]} acts={null} failed onAgain={()=>setAgain(count=>count+1)} press={()=>{}}/>}{bank}</OtpPin>:null;
  // What the Show box, the region and the site pressed leave: the employee list, Tick all and the OTP act on these only.
  const matching=figure?data.rows.filter(figure.matches):data.rows;
  const byRegion=data.rows.some(row=>row.region),kind=matching.filter(row=>inShow(row,show));
  const regions=[...new Set(kind.map(row=>row.region||'No region'))].sort((a,b)=>(REGION_ORDER.indexOf(a)+1||9)-(REGION_ORDER.indexOf(b)+1||9)||a.localeCompare(b));
  const inRegion=region&&regions.includes(region)?kind.filter(row=>(row.region||'No region')===region):kind,sites=[...new Set(inRegion.map(row=>row.site))].sort();
  const listed=byRegion?(site&&sites.includes(site)?inRegion.filter(row=>row.site===site):inRegion):matching;
  const free=allFree.filter(row=>listed.includes(row));
  const narrow=(next:()=>void)=>{next();setTicked(new Set());};
  const reload=()=>setAgain(count=>count+1);
  async function act(name:string,body:Record<string,unknown>,done:(out:unknown)=>void){
    setProblem('');setSaid('');setBusy(name);
    try{done(await api<unknown>(grant,words.post,'POST',body,90_000));}
    catch(error){setProblem((error as Error).message);}
    finally{setBusy('');}
  }
  const tick=(id:string,on:boolean)=>setTicked(current=>{const next=new Set(current);if(on)next.add(id);else next.delete(id);return next;});
  const send=()=>void act('send',{action:'send',ids:[...ticked].filter(id=>free.some(row=>row.id===id))},out=>{
    const {batches:lists,refused=[]}=out as {batches:OtpBatch[];refused?:OtpResult["refused"]};
    setSaid(`OTP sent on Telegram: ${lists.map(one=>`${one.step==='SITE'?'Site HR ':''}${one.sentTo.join(' / ')} for ${one.count} employee${one.count===1?'':'s'}`).join('; ')}. Enter ${lists.length>1?'each OTP':'the OTP'} below. Nothing is saved until then.`+refused.map(one=>" Excluded "+one.code+" "+one.reason).join(" "));
    if(figure&&lists.length)showFigure(figures[2]);
    setTicked(new Set());reload();});
  const verify=(batch:OtpBatch)=>void act('verify:'+batch.id,{action:'verify',batch:batch.id,otp:otps[batch.id]||''},out=>{
    const result=out as OtpResult&{forwarded?:{code:string;name:string;rhr:string[]}[]};
    setSaid(result.forwarded?.length?forwardedWords({forwarded:result.forwarded})+result.refused.map(one=>" Excluded "+one.code+" "+one.reason).join(" "):words.done(result));setOtps(current=>({...current,[batch.id]:''}));reload();if(result.saved.length)onSaved();});
  const sendBack=(ids:string[])=>void act('reject',{action:'reject',ids,reason},out=>{
    const done=(out as {sentBack:{code:string;name:string}[]}).sentBack;
    setSaid(`Sent back to who filled it, with the reason: ${done.map(one=>`${one.code} ${one.name}`).join(', ')}. It stays in this list as Sent back until it is corrected on the form.`);
    setBack(null);setReason('');setTicked(new Set());reload();});
  const rejectable=[...ticked].filter(id=>data.rows.some(row=>row.id===id&&row.mayReject));
  const count=data.rows.length;
  function showFigure(next:Figure|null){
    setShown(true);setFigure(next);setRegion('');setSite('');setShow('All employees');
    setTicked(new Set());setBack(null);setReason('');
    if(words.twoSteps)showBoxes();
  }
  return <>{words.twoSteps&&<OtpPin>
    <OtpBox icon={<ShieldCheck aria-hidden="true"/>} title={words.title} sub={words.sub} total={count} failed={failed} onAgain={reload} busy={!!busy} pressed={shown} press={()=>showFigure(null)}
      tiles={figures.map(item=>({key:item.key,label:item.label,short:item.short,n:data.rows.filter(item.matches).length,tone:item.key==='back'?'bad':item.key==='fix'?'warn':item.key==='sent'?'hot':undefined,pressed:shown&&item===figure,press:()=>showFigure(item)}))}
      acts={<button type="button" aria-expanded={shown} onClick={()=>{if(!shown)showBoxes();setShown(value=>!value);}}>{shown?<>Close the list<ChevronUp aria-hidden="true"/></>:<>Open the list<ChevronDown aria-hidden="true"/></>}</button>}/>
    {bank}</OtpPin>}
  <div className={words.twoSteps?'ow-list':'dm-wait-box'}>
    {!words.twoSteps&&<button type="button" className="dm-wait-open" aria-expanded={shown} onClick={()=>setShown(value=>!value)}>
      <ShieldCheck aria-hidden="true"/><b>{words.title}</b><span className={'dash-chip '+(count?'warn':'plain')}>{count}</span>
      <small>{words.sub}</small><span className="dm-wait-go">{shown?<>Close the list<ChevronUp aria-hidden="true"/></>:<>Open the list<ChevronDown aria-hidden="true"/></>}</span></button>}
    {shown&&<section className="dm-wait" aria-label={words.title}>
      {said&&<p className="dash-lic-done" role="status">{said}</p>}
      {problem&&<p className="error" role="alert">{problem}</p>}
      {figure&&<p className="dm-wait-show"><strong role="status">{figure.label} · {matching.length}</strong>
        <button type="button" disabled={!!busy} onClick={()=>showFigure(null)}>Show all ({count})</button></p>}
      {(!figure||figure.key==='sent')&&data.batches.map(batch=><div className="dash-lic-otp" key={batch.id} role="group" aria-label={`OTP of ${batch.sentTo.join(' / ')}`}>
        <p><ShieldCheck aria-hidden="true"/><span>{batch.step==='SITE'?'1st OTP (Site HR): ':''}One list of <b>{batch.count} employee{batch.count===1?'':'s'}</b> sent to <b>{batch.sentTo.join(' / ')}</b> on Telegram · asked by {batch.requestedBy} · valid till {validTill(batch.expires)}.
          {batch.mine?(batch.step==='SITE'?' After this OTP the change goes to the RHR for the 2nd OTP.':' The OTP saves every employee of the list.'):` Only ${batch.requestedBy}, who asked, or ${batch.step==='SITE'?'the Site HR':'the RHR'} can enter it.`}</span></p>
        {batch.mine&&<><input aria-label={`OTP from ${batch.sentTo.join(' / ')}`} inputMode="numeric" autoComplete="off" name={words.otpName+batch.id} maxLength={6} placeholder="6 digits" value={otps[batch.id]||''} disabled={Boolean(busy)}
            onChange={event=>setOtps(current=>({...current,[batch.id]:event.target.value.replace(/\D/g,'')}))}/>
          <button type="button" className="dash-lic-go" disabled={Boolean(busy)||(otps[batch.id]||'').length!==6} onClick={()=>verify(batch)}>{busy==='verify:'+batch.id?'Saving…':batch.step==='SITE'?'Verify and send to RHR':`Verify and save ${batch.count}`}</button>
          <button type="button" disabled={Boolean(busy)} onClick={()=>void act('cancel',{action:'cancel',batch:batch.id},()=>{setSaid('The OTP request was cancelled. Its changes are still in the list.');reload();})}>Cancel this request</button></>}
      </div>)}
      {figure&&!matching.length?<p className="dash-empty">No employees in this status.</p>:count?<>
        {byRegion&&<div className="dm-wait-region">
          <p className="dm-wait-show"><label>Show <select aria-label="Show employees" value={show} disabled={Boolean(busy)} onChange={event=>narrow(()=>setShow(event.target.value as Show))}>{SHOW.map(one=><option key={one}>{one}</option>)}</select></label>
            {(region||site)&&<button type="button" disabled={Boolean(busy)} onClick={()=>narrow(()=>{setRegion('');setSite('');})}>Show all regions</button>}
            <small>Press a region to open its sites, and a site to open its employees. Ticks are cleared when the list changes.</small></p>
          {kind.length?<>
            <StepTable title="Step 1 · Regions" first="Region" keys={regions} rowsOf={key=>kind.filter(row=>(row.region||'No region')===key)} chosen={region} pick={key=>narrow(()=>{setRegion(key===region?'':key);setSite('');})} print={words.print+'-regions'}/>
            {region&&regions.includes(region)&&<StepTable title={`Step 2 · Sites of ${region}`} first="Site" keys={sites} rowsOf={key=>inRegion.filter(row=>row.site===key)} chosen={site} pick={key=>narrow(()=>setSite(key===site?'':key))} print={words.print+'-sites'}/>}
            <h4 className="dm-wait-step">{site&&sites.includes(site)?`Step 3 · Employees of ${site}`:region&&regions.includes(region)?`Step 3 · Employees of ${region}`:'Employees of all regions'}{show==='All employees'?'':` · ${show}`}</h4>
          </>:<p className="dash-empty">No {show.toLowerCase()} waiting.</p>}
        </div>}
        <div className="dm-wait-bar"><span><b>{ticked.size}</b> ticked of {free.length} not sent yet · {data.max?`one OTP takes ${data.max} employees of an RHR at most`:'one OTP takes all ticked employees of a Site HR, or of an RHR'}</span>
          <span><button type="button" disabled={Boolean(busy)||!free.length} onClick={()=>setTicked(new Set(free.map(row=>row.id)))}>Tick all</button>
            <button type="button" disabled={Boolean(busy)||!ticked.size} onClick={()=>setTicked(new Set())}>Clear</button>
            <button type="button" className="dash-lic-go" disabled={Boolean(busy)||!ticked.size} onClick={send}><Send aria-hidden="true"/>{busy==='send'?'Sending…':`Send OTP for ${ticked.size} ticked`}</button>
            {data.rows.some(row=>row.mayReject)&&<button type="button" disabled={Boolean(busy)||!rejectable.length} onClick={()=>{setBack(rejectable);setReason('');}}>{`Send back ${rejectable.length} ticked`}</button>}</span></div>
        {back&&<div className="dash-lic-otp" role="group" aria-label="Send back with a reason">
          <p><span>Send back <b>{back.length} change{back.length===1?'':'s'}</b> to who filled {back.length===1?'it':'them'}. Nothing is saved; {back.length===1?'it stays':'they stay'} here as Sent back until corrected on the form.</span></p>
          <input aria-label="Reason for sending back" maxLength={300} placeholder="Reason (needed)" value={reason} disabled={Boolean(busy)} onChange={event=>setReason(event.target.value)}/>
          <button type="button" className="dash-lic-go" disabled={Boolean(busy)||reason.trim().length<5} onClick={()=>sendBack(back)}>{busy==='reject'?'Sending back…':'Send back'}</button>
          <button type="button" disabled={Boolean(busy)} onClick={()=>setBack(null)}>Close</button></div>}
        <div className="dash-scroll"><table className="dash-table" data-smart-print="print" data-smart-print-list={words.print}>
          <thead><tr><th>Tick</th><th>Employee code</th><th>Name</th><th>Site</th>{byRegion&&<><th>Region</th><th>Category</th></>}<th>RHR</th><th>{words.what}</th><th>Asked by</th><th>Kept on</th><th>Status</th><th>Edit</th><th>Remove</th></tr></thead>
          <tbody>{listed.map(row=><tr key={row.id}>
            <td>{tickable(row)&&<input type="checkbox" aria-label={`Tick ${row.code} ${row.name}`} checked={ticked.has(row.id)} disabled={Boolean(busy)} onChange={event=>tick(row.id,event.target.checked)}/>}</td>
            <td>{row.code}</td><td><button type="button" className="dash-link" title="Open the employee's card and form" onClick={()=>open({k:'person',id:row.person})}>{row.name}</button></td>
            <td>{row.site}</td>{byRegion&&<><td>{row.region||'No region'}</td><td>{row.group||'Other staff'}</td></>}<td>{row.rhr.join(' / ')}</td><td>{row.fields.join(', ')}{row.designation&&<small className="warn"><br/>Designation change: {row.designation.from||'blank'} → {row.designation.to} · reason: {row.designation.reason}</small>}{(row.locked||[]).filter(one=>one.field!=='designation').map(one=><small key={one.field} className="warn"><br/>{one.label} change: {one.from||'blank'} → {one.to} · reason: {one.reason}</small>)}</td><td>{row.requestedBy}</td><td>{row.at}</td>
            <td>{stageChip(row)}{row.mayReject&&<> <button type="button" className="dash-link" aria-label={`Send back ${row.code} ${row.name}`} disabled={Boolean(busy)} onClick={()=>{setBack([row.id]);setReason('');}}>Send back</button></>}</td>
            {/* Owner, 25 Dec 2026: an Edit button for each person, only until an OTP is asked or given for the change. */}
            <td>{row.mayEdit&&<button type="button" className="dash-link" aria-label={`Edit the details of ${row.code} ${row.name}`} disabled={Boolean(busy)} onClick={()=>{editNext.person=row.person;open({k:'person',id:row.person});}}>Edit</button>}</td>
            <td><button type="button" className="dash-link" aria-label={`Remove the change of ${row.code} ${row.name}`} disabled={Boolean(busy)} onClick={()=>void act('remove',{action:'remove',id:row.id},()=>{setSaid(`Removed from the waiting list: ${row.fields.join(', ')} of ${row.code} ${row.name}. Nothing was changed.`);reload();})}>Remove</button></td>
          </tr>)}</tbody></table></div>
      </>:<p className="dash-empty">{words.empty}</p>}
      {Boolean(data.approvers?.length)&&<p className="dash-note">Who gives the OTP: {data.approvers!.map(one=><span key={one.site}> <b>{one.site}</b>: {one.siteHr?<>Site HR {tel(one.siteHr)} (1st OTP, for a change filled by the site's HR team), then </>:''}RHR {one.rhr.map(tel).join(' / ')}.</span>)}</p>}
      {words.twoSteps?<p className="dash-note">Nothing here is in the Employee Master yet. A change filled by the site's HR team needs the Site HR's OTP first (one OTP for all ticked employees of his site); one filled by the Site HR goes straight to the RHR. NCL sites and Nagpur CO go to Vinod Pinjarkar; WCL sites, Lalpet and Chandrapur main office to Virat Singh. Ticked employees of two Site HRs or two RHRs make two lists, each with its own OTP. The OTP is valid for {validFor(data.minutes)}; {words.note}</p>
        :<p className="dash-note">Nothing here is in the Employee Master yet. NCL sites go to Vinod Pinjarkar, WCL sites to Virat Singh; a site of no region goes to both. Ticked employees of two regions make two lists, each with its own OTP. The OTP is valid for {validFor(data.minutes)}; {words.note}</p>}
      {words.twoSteps&&<SetupCheck grant={grant}/>}
    </section>}
  </div></>;
}

/** 31 Dec 2026, points 3 and 4: work saved and not sent, with how far each one is and who saved it. Anybody of the site who may
 *  edit goes on with it. Under Step 1 of Serial No. 1, not frozen. */
export function SharedDrafts({grant,refresh,open}:{grant:string;refresh:number;open:Props['open']}){
  const [list,setList]=useState<DraftInfo[]>([]);
  useEffect(()=>{let live=true;api<Data>(grant,FORM_WORDS.get).then(out=>{if(live)setList(Array.isArray(out?.shared)?out.shared:[]);}).catch(()=>{});return()=>{live=false;};},[grant,refresh]);
  if(!list.length)return null;
  return <details className="dm-drafts"><summary><b>Drafts saved, not sent yet: {list.length}</b> <small>shared with everyone at the site who can edit the employee</small></summary>
      <div className="dash-scroll"><table className="dash-table" data-smart-print="print" data-smart-print-list="person-form-drafts">
        <thead><tr><th>Employee code</th><th>Name</th><th>Site</th><th>Designation</th><th>Filled</th><th>Still missing</th><th>Saved by</th><th>Saved on</th></tr></thead>
        <tbody>{list.map(one=><tr key={one.person}><td>{one.code}</td><td><button type="button" className="dash-link" title="Open the form and go on" onClick={()=>open({k:'person',id:one.person})}>{one.name}</button></td><td>{one.site}</td><td>{one.designation}</td>
          <td>{one.total?`${one.filled} of ${one.total}`:'Open to count'}</td><td>{one.missing?one.missing.join(', ')||'Nothing missing: send it':''}</td><td>{one.by}</td><td>{one.at}</td></tr>)}</tbody></table></div></details>;
}
