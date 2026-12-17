import {useEffect,useState} from 'react';
import {Search} from 'lucide-react';
import {api} from './api';
import SmartPrintToolbar from './smartPrint/SmartPrintToolbar';
import {profileOf} from '../server/asset-identity.mjs';
import {ASSET_COLUMNS,assetRows,findIn,searchKey,when,type HistoryLine} from './assetForm';
import type {HeldAsset} from './EmployeeMasterAssets';

/* Employee Master › Assets › Identify an asset (owner, 17 Dec 2026: "make smart search"): any number, or a part of it,
   finds the asset and who has it: tag, serial, service tag, IMEI, MAC address, computer name, SIM, mobile number, an
   accessory's serial, or the holder's Employee ID or name. The login's sites only (asset-management/identify). */
type Hit=HeldAsset&{site:string;history:HistoryLine[]};
const STATUS:Record<string,string>={Assigned:'With the employee',Available:'In stock','Under Repair':'Under repair',Lost:'Lost',Disposed:'Disposed'};

function Marked({text,q}:{text:string;q:string}){const hit=findIn(text,q);return hit?<>{hit[0]}<mark>{hit[1]}</mark>{hit[2]}</>:<>{text}</>;}

export default function AssetIdentify({grant,onSheet}:{grant:string;onSheet:(id:string)=>void}){
  const [q,setQ]=useState('');
  const [hits,setHits]=useState<Hit[]>();
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const key=searchKey(q);
  useEffect(()=>{if(key.length<3){setHits(undefined);return;}let alive=true;setBusy(true);
    const t=setTimeout(()=>{api<{assets:Hit[]}>(grant,'asset-management/identify?'+new URLSearchParams({q})).then(r=>{if(alive){setHits(r.assets);setError('');}})
      .catch(e=>{if(alive)setError((e as Error).message);}).finally(()=>{if(alive)setBusy(false);});},300);
    return()=>{alive=false;clearTimeout(t);};},[grant,q,key]);
  return <div className="ea-identify">
    <p className="mp-note">Type any number, or a part of it: asset tag, serial, service tag, IMEI, MAC address, computer name, SIM / ICCID, mobile number, an accessory's serial, or an Employee ID or name.</p>
    <div className="ea-bar">
      <label className="ea-search"><Search size={16} aria-hidden="true"/><input aria-label="Identify an asset" value={q} placeholder="e.g. 7HXK2Y3, 3C:22:FB, 3569 3803, CMLL21808" onChange={e=>setQ(e.target.value)} autoFocus/></label>
      <span className="mp-grow"/>
      <SmartPrintToolbar title="Employee Master – Identify an asset" subtitle={q?`Search “${q}”`:''} list="employee-master-asset-identify" columns={ASSET_COLUMNS}
        read={()=>({columns:ASSET_COLUMNS,rows:assetRows(hits??[])})} disabled={!hits?.length}/>
    </div>
    {error&&<p role="alert" className="error">{error}</p>}
    {key.length>0&&key.length<3&&<p className="mp-note">Type at least 3 letters or figures.</p>}
    {busy&&!hits&&<p role="status">Searching…</p>}
    {hits&&!hits.length&&<p className="mp-empty">No asset of your sites has “{q}”.</p>}
    {!!hits?.length&&<div className="ea-hits" aria-label="Assets found">{hits.map(a=>{const p=profileOf(a.category),tone=a.lost?'bad':a.status==='Assigned'?'ok':'wait';
      const ids=([['Serial number',a.serial] as [string,string],...p.fields.filter(f=>a.ident?.[f.key]).map(f=>[f.label,a.ident[f.key]] as [string,string]),
        ...(a.handover?.accessories||[]).filter(x=>x.serial).map(x=>[x.name+' serial',x.serial] as [string,string])] as [string,string][]).filter(([,v])=>v);
      return <article key={a.id} className="ea-hit" aria-label={a.tag}>
        <div><h4><Marked text={a.tag} q={key}/> <span className={'ea-badge '+tone}>{STATUS[a.status]||a.status}</span></h4>
          <p className="ea-msg">{a.category} · <Marked text={a.makeModel||a.name} q={key}/> · {a.site}</p>
          <p>{a.holder?.code?<>Held by <b><Marked text={`${a.holder.code} · ${a.holder.name||''}`} q={key}/></b>{a.lost?' (lost by them)':''}</>:'Not with anybody'}</p>
          <dl className="ea-dl">{ids.map(([k,v])=><div key={k} style={{display:'contents'}}><dt>{k}</dt><dd><Marked text={v} q={key}/></dd></div>)}</dl>
          <button type="button" className="mp-ghost mp-small" onClick={()=>onSheet(a.id)}>Identity sheet</button></div>
        <div><b>History</b><ul className="ea-tl">{a.history.map((h,i)=><li key={i}><b>{h.action}{h.to?.name?` → ${h.to.name}`:''}</b><br/><small>{when(h.at)} · {h.by}{h.missing.length?` · missing ${h.missing.join(', ')}`:''}{h.notes?` · ${h.notes}`:''}</small></li>)}</ul></div>
      </article>;})}</div>}
  </div>;
}
