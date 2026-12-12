import {useEffect,useState} from 'react';
import {Clock3,Pencil,Plus,RefreshCw} from 'lucide-react';
import {api,type Module,type RecordRow} from './api';
import {setWorkingHours} from '../server/working-hours.mjs';
import './shift-master.css';
import './master-page.css';

/* Working Hour Master (owner, 28 Nov 2026: "add working hour master and it should be same for both corporate and coal").
   One list of working hours for Corporate / HO and OB / COAL: the joining form, Edit employee details, both Excel
   formats, the register's Edit and the hour-wise Excel update offer and accept only its active hours. Switching a line
   off keeps the hours already saved on employees; they are only no longer offered.
   Rebuilt 12 Dec 2026 (owner: "rebuild all this 4 tabs"): one tile per working hour with an on / off switch, the Add box
   beside the tiles, and a remark that can be changed later. The saved records and rules are unchanged. */
type Listing={rows:RecordRow[];total:number};
const hoursOf=(row:RecordRow)=>Number(row.code);
const USED_FOR='Corporate / HO and OB / COAL';
const remarkOf=(row:RecordRow)=>String(row.data.remarks||'');

export default function WorkingHourMaster({grant,module,onChange}:{grant:string;module?:Module;onChange?:(hours:readonly number[])=>void}){
 const[rows,setRows]=useState<RecordRow[]>([]),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState(''),[reload,setReload]=useState(0),[hours,setHours]=useState(''),[remarks,setRemarks]=useState('');
 const[editing,setEditing]=useState<{id:string;text:string}|null>(null);
 const canWrite=Boolean(module?.canWrite);
 useEffect(()=>{let live=true;setLoading(true);setError('');(async()=>{
  const all:RecordRow[]=[];
  for(let page=1;page<=20;page++){const result=await api<Listing>(grant,`records/workingHours?page=${page}`);all.push(...result.rows);if(all.length>=result.total||!result.rows.length)break;}
  if(!live)return;
  setRows(all.sort((a,b)=>hoursOf(a)-hoursOf(b)));
  const active=all.filter(row=>row.status==='ACTIVE').map(hoursOf).sort((a,b)=>a-b);
  const inUse=setWorkingHours(all.length?active:undefined);
  onChange?.(inUse);
 })().catch(e=>{if(live)setError((e as Error).message);}).finally(()=>{if(live)setLoading(false);});return()=>{live=false;};},[grant,reload]);

 const run=async(action:()=>Promise<unknown>,done:string)=>{setBusy(true);setError('');setMessage('');try{await action();setMessage(done);setReload(x=>x+1);return true;}catch(e){setError((e as Error).message);return false;}finally{setBusy(false);}};
 const add=(e:React.FormEvent)=>{e.preventDefault();const value=hours.trim();
  if(!/^\d{1,2}$/.test(value)||Number(value)<1||Number(value)>24){setError('Enter whole hours from 1 to 24.');return;}
  const old=rows.find(row=>hoursOf(row)===Number(value));
  if(old?.status==='ACTIVE'){setError(`${old.name} is already in the list.`);return;}
  void run(()=>old?api(grant,`records/workingHours/${old.id}`,'PUT',{code:value,remarks:remarks.trim(),version:old.version}):api(grant,'records/workingHours','POST',{code:value,remarks:remarks.trim()}),`${Number(value)} hours added. Corporate / HO and OB / COAL offer it now.`).then(()=>{setHours('');setRemarks('');});
 };
 const switchOff=(row:RecordRow)=>run(()=>api(grant,`records/workingHours/${row.id}/deactivate`,'POST',{version:row.version}),`${row.name} switched off. Employees who already have it keep it; it is no longer offered.`);
 const switchOn=(row:RecordRow)=>run(()=>api(grant,`records/workingHours/${row.id}`,'PUT',{code:row.code,remarks:remarkOf(row),version:row.version}),`${row.name} switched on again.`);
 /* A save of the record puts it back on the list, so a remark is changed only on hours that are on. */
 const saveRemark=(row:RecordRow)=>{if(!editing)return;void run(()=>api(grant,`records/workingHours/${row.id}`,'PUT',{code:row.code,remarks:editing.text.trim(),version:row.version}),`Remark of ${row.name} saved.`).then(ok=>{if(ok)setEditing(null);});};
 const active=rows.filter(row=>row.status==='ACTIVE');

 return <section className="shift-master" aria-label="Working Hour Master"><div className="shift-title"><span className="shift-icon"><Clock3/></span><div><small>MASTER CONFIGURATION</small><h1>Working Hour Master</h1><p>One list of working hours for Corporate / HO and OB / COAL. Every Working Hours field offers only the hours switched on here.</p></div>
  <button type="button" className="shift-refresh" aria-label="Refresh working hours" disabled={loading||busy} onClick={()=>setReload(x=>x+1)}><RefreshCw size={16}/></button></div>
  {error&&<p className="error" role="alert">{error}</p>}{message&&<p className="shift-success" role="status">{message}</p>}
  <div className="mp-bar"><span className="mp-chip ok">{active.length} offered</span><span className="mp-chip grey">{rows.length-active.length} switched off</span><span className="mp-grow"/>
   <span className="mp-note">Switching hours off does not change any employee: those who already have them keep them until HR changes them. Pulse-II gets every employee's hours as before.</span></div>
  {!canWrite&&<p className="shift-help">Only a head office login (one with every HR site) changes this list. Your account can view it.</p>}
  {loading&&!rows.length?<p className="mp-empty" role="status">Loading…</p>:!rows.length&&<p className="shift-help">No working hours yet. Until one is added, 8, 9, 10, 11 and 12 hours are used.</p>}
  <div className="mp-tiles" role="list" aria-label="Working hours">
   {rows.map(row=>{const on=row.status==='ACTIVE',edit=editing?.id===row.id;return <div role="listitem" key={row.id} className={`mp-tile${on?'':' mp-tile-off'}`}>
    <div className="mp-tile-top"><p className="mp-big">{row.name}</p>{canWrite&&<button type="button" role="switch" className="mp-switch" aria-checked={on} aria-label={on?`Switch off ${row.name}`:`Switch on ${row.name}`} title={on?'Switch off':'Switch on'} disabled={busy} onClick={()=>void(on?switchOff(row):switchOn(row))}/>}</div>
    <span className={`mp-chip ${on?'ok':'grey'}`}>{on?'Offered':'Switched off'}</span>
    <span className="mp-dim">{USED_FOR}</span>
    {edit?<form className="mp-foot" style={{marginTop:0}} onSubmit={e=>{e.preventDefault();saveRemark(row);}}><input aria-label={`Remark of ${row.name}`} value={editing.text} maxLength={300} disabled={busy} autoFocus onChange={e=>setEditing({id:row.id,text:e.target.value})}/><button className="mp-ghost mp-small" disabled={busy}>Save</button><button type="button" className="mp-ghost mp-small" disabled={busy} onClick={()=>setEditing(null)}>Cancel</button></form>
     :<><span>{remarkOf(row)||<span className="mp-dim">No remark</span>}</span>{canWrite&&on&&<button type="button" className="mp-ghost mp-small" disabled={busy} aria-label={`Edit remark of ${row.name}`} onClick={()=>setEditing({id:row.id,text:remarkOf(row)})}><Pencil size={12}/>Edit remark</button>}</>}
   </div>;})}
   <form role="listitem" className="mp-tile mp-tile-add" onSubmit={add} aria-label="Add working hours"><strong>Add working hours</strong><fieldset disabled={busy||loading||!canWrite} style={{display:'grid',gap:8}}>
    <input aria-label="Hours" inputMode="numeric" placeholder="Hours, e.g. 7" value={hours} onChange={e=>setHours(e.target.value)}/>
    <input aria-label="Remarks" placeholder="Remark (optional)" value={remarks} maxLength={300} onChange={e=>setRemarks(e.target.value)}/>
    <button className="shift-add primary" style={{marginTop:0,justifyContent:'center'}} type="submit"><Plus size={16}/>{busy?'Saving…':'Add hours'}</button></fieldset></form>
  </div>
 </section>;
}
