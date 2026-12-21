import {useEffect,useMemo,useState} from 'react';
import {ChevronDown,ChevronUp,Send,ShieldCheck} from 'lucide-react';
import {api} from './api';
import type {ListSpec} from './Dashboard';
import {otpWords,validTill,type OtpBatch,type OtpResult} from './PersonForm';

/* Waiting for RHR's OTP, under Serial No. 1 A (owner, 21 Dec 2026, on the employee form: "while updating the employee
   data here also i need otp to rhr … how will you keep the OTP single or bulk"; shown Person-Form-OTP-Preview.html,
   "Yes, build it"). Every change of the employee form that is kept and not saved yet, at the login's sites. Tick many
   and ask one OTP: each RHR (NCL Vinod Pinjarkar, WCL Virat Singh) gets his own list and OTP, 60 employees at most.
   The OTP of a list is entered here; it saves every employee of the list (server/person-form.mjs). Shown only to a
   login that may edit Employee Master: the server refuses the others and nothing is drawn.
   The same list, with its own words, is Licences waiting for RHR's OTP under Serial No. 4 (LicenceWaiting.tsx). */
type Row={id:string;person:string;code:string;name:string;site:string;rhr:string[];fields:string[];requestedBy:string;at:string;note:string;batch:string|null};
type Data={max:number;minutes:number;rows:Row[];batches:OtpBatch[]};

export type WaitingWords={title:string;sub:string;get:string;post:string;print:string;what:string;otpName:string;empty:string;note:string;done:(out:OtpResult)=>string};
type Props={grant:string;refresh:number;open:(spec:ListSpec)=>void;onSaved:()=>void};
const FORM_WORDS:WaitingWords={title:'Waiting for RHR\'s OTP',sub:'Changes of the employee form, not saved until the OTP of the RHR',get:'person-form?waiting=1',post:'person-form',print:'person-form-waiting',what:'What will change',otpName:'pform-list-otp-',
  empty:'Nothing is waiting. A change made on an employee\'s form comes here until the RHR\'s OTP is entered.',note:'at the OTP an employee whose details were changed meanwhile is named and stays in this list.',done:otpWords};
export default function PersonFormWaiting(props:Props){return <WaitingList {...props} words={FORM_WORDS}/>;}

export function WaitingList({grant,refresh,open,onSaved,words}:Props&{words:WaitingWords}){
  const [data,setData]=useState<Data|null>(null),[shown,setShown]=useState(false),[ticked,setTicked]=useState<Set<string>>(new Set()),[otps,setOtps]=useState<Record<string,string>>({});
  const [busy,setBusy]=useState(''),[problem,setProblem]=useState(''),[said,setSaid]=useState(''),[again,setAgain]=useState(0);
  useEffect(()=>{
    let live=true;
    api<Data>(grant,words.get).then(out=>{if(!live||!Array.isArray(out?.rows))return;setData(out);
      setTicked(current=>new Set([...current].filter(id=>out.rows.some(row=>row.id===id&&!row.batch))));}).catch(()=>{if(live)setData(null);});
    return()=>{live=false;};
  },[grant,refresh,again,words.get]);
  const free=useMemo(()=>(data?.rows||[]).filter(row=>!row.batch),[data]);
  if(!data)return null;
  const reload=()=>setAgain(count=>count+1);
  async function act(name:string,body:Record<string,unknown>,done:(out:unknown)=>void){
    setProblem('');setSaid('');setBusy(name);
    try{done(await api<unknown>(grant,words.post,'POST',body,90_000));}
    catch(error){setProblem((error as Error).message);}
    finally{setBusy('');}
  }
  const tick=(id:string,on:boolean)=>setTicked(current=>{const next=new Set(current);if(on)next.add(id);else next.delete(id);return next;});
  const send=()=>void act('send',{action:'send',ids:[...ticked]},out=>{
    const lists=(out as {batches:OtpBatch[]}).batches;
    setSaid(`OTP sent on Telegram: ${lists.map(one=>`${one.sentTo.join(' / ')} for ${one.count} employee${one.count===1?'':'s'}`).join('; ')}. Enter ${lists.length>1?'each OTP':'the OTP'} below. Nothing is saved until then.`);
    setTicked(new Set());reload();});
  const verify=(batch:OtpBatch)=>void act('verify:'+batch.id,{action:'verify',batch:batch.id,otp:otps[batch.id]||''},out=>{
    setSaid(words.done(out as OtpResult));setOtps(current=>({...current,[batch.id]:''}));reload();if((out as OtpResult).saved.length)onSaved();});
  const count=data.rows.length;
  return <div className="dm-wait-box">
    <button type="button" className="dm-wait-open" aria-expanded={shown} onClick={()=>setShown(value=>!value)}>
      <ShieldCheck aria-hidden="true"/><b>{words.title}</b><span className={'dash-chip '+(count?'warn':'plain')}>{count}</span>
      <small>{words.sub}</small>{shown?<ChevronUp aria-hidden="true"/>:<ChevronDown aria-hidden="true"/>}</button>
    {shown&&<section className="dm-wait" aria-label={words.title}>
      {said&&<p className="dash-lic-done" role="status">{said}</p>}
      {problem&&<p className="error" role="alert">{problem}</p>}
      {data.batches.map(batch=><div className="dash-lic-otp" key={batch.id} role="group" aria-label={`OTP of ${batch.sentTo.join(' / ')}`}>
        <p><ShieldCheck aria-hidden="true"/><span>One list of <b>{batch.count} employee{batch.count===1?'':'s'}</b> sent to <b>{batch.sentTo.join(' / ')}</b> on Telegram · asked by {batch.requestedBy} · valid till {validTill(batch.expires)}.
          {batch.mine?' The OTP saves every employee of the list.':` Only ${batch.requestedBy}, who asked, or the RHR can enter it.`}</span></p>
        {batch.mine&&<><input aria-label={`OTP from ${batch.sentTo.join(' / ')}`} inputMode="numeric" autoComplete="off" name={words.otpName+batch.id} maxLength={6} placeholder="6 digits" value={otps[batch.id]||''} disabled={Boolean(busy)}
            onChange={event=>setOtps(current=>({...current,[batch.id]:event.target.value.replace(/\D/g,'')}))}/>
          <button type="button" className="dash-lic-go" disabled={Boolean(busy)||(otps[batch.id]||'').length!==6} onClick={()=>verify(batch)}>{busy==='verify:'+batch.id?'Saving…':`Verify and save ${batch.count}`}</button>
          <button type="button" disabled={Boolean(busy)} onClick={()=>void act('cancel',{action:'cancel',batch:batch.id},()=>{setSaid('The OTP request was cancelled. Its changes are still in the list.');reload();})}>Cancel this request</button></>}
      </div>)}
      {count?<>
        <div className="dm-wait-bar"><span><b>{ticked.size}</b> ticked of {free.length} not sent yet · one OTP takes {data.max} employees of an RHR at most</span>
          <span><button type="button" disabled={Boolean(busy)||!free.length} onClick={()=>setTicked(new Set(free.map(row=>row.id)))}>Tick all</button>
            <button type="button" disabled={Boolean(busy)||!ticked.size} onClick={()=>setTicked(new Set())}>Clear</button>
            <button type="button" className="dash-lic-go" disabled={Boolean(busy)||!ticked.size} onClick={send}><Send aria-hidden="true"/>{busy==='send'?'Sending…':`Send OTP for ${ticked.size} ticked`}</button></span></div>
        <div className="dash-scroll"><table className="dash-table" data-smart-print="print" data-smart-print-list={words.print}>
          <thead><tr><th>Tick</th><th>Employee code</th><th>Name</th><th>Site</th><th>RHR</th><th>{words.what}</th><th>Asked by</th><th>Kept on</th><th>Status</th><th>Remove</th></tr></thead>
          <tbody>{data.rows.map(row=><tr key={row.id}>
            <td>{!row.batch&&<input type="checkbox" aria-label={`Tick ${row.code} ${row.name}`} checked={ticked.has(row.id)} disabled={Boolean(busy)} onChange={event=>tick(row.id,event.target.checked)}/>}</td>
            <td>{row.code}</td><td><button type="button" className="dash-link" title="Open the employee's card and form" onClick={()=>open({k:'person',id:row.person})}>{row.name}</button></td>
            <td>{row.site}</td><td>{row.rhr.join(' / ')}</td><td>{row.fields.join(', ')}</td><td>{row.requestedBy}</td><td>{row.at}</td>
            <td>{row.batch?<span className="dash-chip good">OTP sent</span>:row.note?<span className="dash-chip bad" title={row.note}>Not saved: {row.note}</span>:<span className="dash-chip warn">Waiting</span>}</td>
            <td><button type="button" className="dash-link" aria-label={`Remove the change of ${row.code} ${row.name}`} disabled={Boolean(busy)} onClick={()=>void act('remove',{action:'remove',id:row.id},()=>{setSaid(`Removed from the waiting list: ${row.fields.join(', ')} of ${row.code} ${row.name}. Nothing was changed.`);reload();})}>Remove</button></td>
          </tr>)}</tbody></table></div>
      </>:<p className="dash-empty">{words.empty}</p>}
      <p className="dash-note">Nothing here is in the Employee Master yet. NCL sites go to Vinod Pinjarkar, WCL sites to Virat Singh; a site of no region goes to both. Ticked employees of two regions make two lists, each with its own OTP. The OTP is valid for {data.minutes} minutes; {words.note}</p>
    </section>}
  </div>;
}
