import {useCallback,useEffect,useRef,useState} from 'react';
import {Printer,Upload,X} from 'lucide-react';
import {api} from './api';
import {qrMatrix,qrPath} from './qr';
import {profileOf} from '../server/asset-identity.mjs';
import {fileData,indiaNow,when,type HistoryLine} from './assetForm';
import type {HeldAsset} from './EmployeeMasterAssets';

/* The asset identity sheet (owner, 17 Dec 2026, the employee asset form): every number of the asset, the handover
   (accessories, condition, photos, the employee's check), purchase and warranty, the history, a QR of the tag, the
   signature lines; Print / Save PDF, and the signed copy uploaded. A white sheet in a <div>, never an <aside>. */
type Sheet={asset:HeldAsset&{site:string};purchase:{date:string;cost:number|null;vendor:string;invoice:string;warranty:string};
  lastReturn:{on:string;by:string;condition:string;missing?:string[];recovery?:number|null}|null;
  files:{id:string;kind:string;label:string;name:string;type:string;size:number}[];history:HistoryLine[]};
const dmy=(v?:string)=>v&&/^\d{4}-\d{2}-\d{2}/.test(v)?`${v.slice(8,10)}-${v.slice(5,7)}-${v.slice(0,4)}`:'';
const SHEET_CSS=`body{margin:0;font:12px Arial,sans-serif;color:#1c1530}.ea-sheet{max-width:900px;margin:0 auto}.ea-sheet-band{background:#522e90;color:#fff;padding:12px 18px;display:flex;justify-content:space-between;gap:12px;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.ea-sheet-band b{font-size:20px}.ea-sheet-body{display:grid;grid-template-columns:1fr 160px;gap:16px;padding:14px 18px}.ea-sheet h4{margin:12px 0 4px;color:#522e90;font-size:11px;text-transform:uppercase;letter-spacing:.06em}
.ea-sheet table{width:100%;border-collapse:collapse}.ea-sheet td{border:1px solid #d9cfe6;padding:4px 7px;vertical-align:top}.ea-sheet td:first-child{width:38%;background:#f6f3fa;font-weight:bold;color:#5d5470;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.ea-sheet-qr{text-align:center;font-size:10px;color:#5d5470}.ea-sheet-qr svg{width:140px;height:140px}.ea-sheet-photos{display:flex;flex-wrap:wrap;gap:6px}.ea-sheet-photos img{width:150px;height:112px;object-fit:cover;border:1px solid #d9cfe6}
.ea-sheet-signs{display:grid;grid-template-columns:repeat(3,1fr);gap:14px;padding:6px 18px 0}.ea-sheet-signs div{border-top:1px solid #1c1530;padding-top:4px;min-height:50px;color:#5d5470}
.ea-sheet-decl{padding:8px 18px;color:#5d5470;font-size:11px}.ea-sheet-foot{padding:6px 18px 12px;color:#5d5470;font-size:10px;border-top:1px solid #d9cfe6}.ea-noprint{display:none}`;

export const sheetQrText=(a:HeldAsset)=>[`CALIBER asset ${a.tag}`,[a.category,a.makeModel||a.name].filter(Boolean).join(' · '),a.serial&&'Serial '+a.serial,
  a.holder?.code&&`With ${a.holder.code} ${a.holder.name||''}`.trim()].filter(Boolean).join('\n');

export default function AssetSheet({grant,id,onClose,onChanged}:{grant:string;id:string;onClose:()=>void;onChanged?:()=>void}){
  const [sheet,setSheet]=useState<Sheet>();
  const [error,setError]=useState('');
  const [images,setImages]=useState<Record<string,string>>({});
  const [busy,setBusy]=useState(false);
  const [note,setNote]=useState('');
  const paper=useRef<HTMLDivElement>(null);
  const load=useCallback(async()=>{setError('');try{setSheet(await api<Sheet>(grant,'asset-management/sheet/'+id));}catch(e){setError((e as Error).message);}},[grant,id]);
  useEffect(()=>{void load();},[load]);
  useEffect(()=>{const close=(e:KeyboardEvent)=>{if(e.key==='Escape'&&!busy)onClose();};window.addEventListener('keydown',close);return()=>window.removeEventListener('keydown',close);},[busy,onClose]);
  // The photos of the handover are read once the sheet is known.
  useEffect(()=>{if(!sheet)return;let alive=true;
    for(const f of sheet.files.filter(x=>x.kind==='photo'))api<{type:string;data:string}>(grant,'asset-management/file/'+f.id).then(r=>{if(alive)setImages(m=>({...m,[f.id]:`data:${r.type};base64,${r.data}`}));}).catch(()=>{});
    return()=>{alive=false;};},[grant,sheet]);
  function print(){const html=paper.current?.outerHTML;if(!html)return;const w=window.open('','_blank');if(!w){setError('The print window was blocked by the browser. Allow pop-ups for HR Pulse.');return;}
    w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${sheet?.asset.tag||'Asset'} identity sheet</title><style>@page{size:A4;margin:10mm}${SHEET_CSS}</style></head><body>${html}</body></html>`);
    w.document.close();w.onload=()=>{w.focus();w.print();};}
  async function openFile(fileId:string){try{const r=await api<{type:string;data:string;name:string}>(grant,'asset-management/file/'+fileId);
    const bytes=Uint8Array.from(atob(r.data),c=>c.charCodeAt(0));const url=URL.createObjectURL(new Blob([bytes],{type:r.type}));window.open(url,'_blank');setTimeout(()=>URL.revokeObjectURL(url),60000);}
    catch(e){setError((e as Error).message);}}
  async function uploadSigned(file?:File){if(!file||!sheet)return;setBusy(true);setError('');setNote('');
    try{if(file.size>3_000_000)throw new Error('The signed sheet is over 3 MB');const {data}=await fileData(file);
      await api(grant,'asset-management/signed/'+sheet.asset.id,'POST',{version:sheet.asset.version,name:file.name,data},60000);
      setNote('Signed sheet uploaded.');await load();onChanged?.();}
    catch(e){setError((e as Error).message);}finally{setBusy(false);}}

  const a=sheet?.asset,h=a?.handover,profile=profileOf(a?.category||'');
  const rows=(list:[string,string|number|null|undefined][])=>list.filter(([,v])=>v!==undefined&&v!==null&&v!=='').map(([k,v])=><tr key={k}><td>{k}</td><td>{String(v)}</td></tr>);
  const {modules}=qrMatrix(a?sheetQrText(a):'CALIBER'),view=modules.length+8;
  return <div className="ea-sheet-shade" onMouseDown={e=>{if(e.target===e.currentTarget&&!busy)onClose();}}>
    <div className="ea-sheet-box" role="dialog" aria-modal="true" aria-label="Asset identity sheet">
      <div className="ea-sheet-tools">
        <button type="button" className="primary" disabled={!sheet} onClick={print}><Printer size={15}/> Print / Save PDF</button>
        {a&&a.status==='Assigned'&&h&&<label className="mp-ghost ea-upload"><Upload size={15}/> {h.signed?'Upload the signed sheet again':'Upload signed sheet'}
          <input type="file" accept="application/pdf,image/jpeg,image/png" disabled={busy} aria-label="Upload signed sheet" onChange={e=>{void uploadSigned(e.target.files?.[0]);e.target.value='';}}/></label>}
        <span className="mp-grow"/>
        <button type="button" className="mp-close" aria-label="Close" disabled={busy} onClick={onClose}><X size={18}/></button>
      </div>
      {error&&<p role="alert" className="error">{error}</p>}{note&&<p role="status" className="ea-msg ok">{note}</p>}
      {!sheet?!error&&<p role="status">Loading…</p>:a&&<div className="ea-sheet" ref={paper}>
        <div className="ea-sheet-band"><div><small>CALIBER · HR Pulse · Asset identity sheet</small><br/><b>{a.tag}</b> · {a.category}</div>
          <div style={{textAlign:'right'}}>{a.status==='Assigned'?<>Given on {dmy(a.issuedOn)||'—'}</>:a.status}<br/>{a.holder?.site||a.site}</div></div>
        <div className="ea-sheet-body"><div>
          {a.status==='Assigned'&&<><h4>Given to</h4><table><tbody>{rows([['Employee',`${a.holder?.name||''} (${a.holder?.code||a.number})`],['Site',a.holder?.site],['Purpose',h?.purpose],
            ['Given by',a.issuedBy],['Return by',dmy(a.expectedReturn)||'While in service']])}</tbody></table></>}
          <h4>Identification</h4><table><tbody>{rows([['Asset tag',a.tag],['Type',a.category],['Make / model',a.makeModel||a.name],['Serial number',a.serial],
            ...profile.fields.filter(f=>!['make','model'].includes(f.key)).map(f=>[f.label,a.ident?.[f.key]] as [string,string])])}</tbody></table>
          {h&&<><h4>Accessories</h4><table><tbody>{rows([['Given with it',h.accessories.map(x=>x.name+(x.serial?` (SN ${x.serial})`:'')).join(', ')||'None']])}</tbody></table>
            <h4>Condition at handover</h4><table><tbody>{rows([['Condition',h.condition],['Marks already on it',h.marks||'None noted'],['Photos',h.photos.length?`${h.photos.length} kept with the handover`:'None'],
              ['Checked with the employee',h.checked?`Yes, by ${h.checkedBy||h.by} on ${dmy(h.checkedOn||h.on)}`:h.fromJoining?'Not yet: given at joining, confirm it in Employee Master › Assets':'No'],['Signed sheet',h.signed?`Uploaded by ${h.signed.by}, ${when(h.signed.at)}`:'Not uploaded yet']])}</tbody></table>
            {!!h.photos.length&&<div className="ea-sheet-photos">{h.photos.map(p=>images[p.id]?<img key={p.id} src={images[p.id]} alt={p.label||p.name}/>:<span key={p.id} className="ea-msg">{p.label||p.name}…</span>)}</div>}</>}
          {sheet.lastReturn&&a.status!=='Assigned'&&<><h4>Last returned</h4><table><tbody>{rows([['On',dmy(sheet.lastReturn.on)],['Taken back by',sheet.lastReturn.by],['Condition',sheet.lastReturn.condition],
            ['Missing accessories',(sheet.lastReturn.missing||[]).join(', ')||'None'],['Amount to recover',sheet.lastReturn.recovery!=null?'₹'+Number(sheet.lastReturn.recovery).toLocaleString('en-IN'):'']])}</tbody></table></>}
          <h4>Purchase and warranty</h4><table><tbody>{rows([['Bought on',dmy(sheet.purchase.date)],['Cost',sheet.purchase.cost!=null?'₹'+Number(sheet.purchase.cost).toLocaleString('en-IN'):''],
            ['Vendor',sheet.purchase.vendor],['Invoice',sheet.purchase.invoice],['Warranty ends',dmy(sheet.purchase.warranty)]])}</tbody></table>
          <h4>History</h4><table><tbody>{sheet.history.slice(0,10).map((x,i)=><tr key={i}><td>{when(x.at)}</td><td>{x.action}{x.to?.name?` → ${x.to.name} (${x.to.code})`:x.from?.name?` ← ${x.from.name} (${x.from.code})`:''} · {x.by}
            {x.missing.length?` · missing ${x.missing.join(', ')}`:''}{x.recovery!=null?` · recover ₹${x.recovery}`:''}{x.notes?` · ${x.notes}`:''}</td></tr>)}</tbody></table>
        </div>
        <div className="ea-sheet-qr"><svg viewBox={`0 0 ${view} ${view}`} role="img" aria-label={`QR of ${a.tag}`} shapeRendering="crispEdges"><rect width={view} height={view} fill="#fff"/><path d={qrPath(modules)} fill="#1c1530"/></svg>
          <div>Scan: {a.tag}<br/>(plain text, no website needed)</div>
          {h?.signed?<p className="ea-noprint"><button type="button" className="mp-ghost mp-small" onClick={()=>void openFile(h.signed!.id)}>Open the signed sheet</button></p>:null}</div></div>
        {a.status==='Assigned'&&<><div className="ea-sheet-signs"><div>Employee's signature<br/>{a.holder?.name}</div><div>Given by (HR)<br/>{a.issuedBy}</div><div>Site PM / IT</div></div>
          <p className="ea-sheet-decl">I have received the asset and accessories above, in the condition and with the numbers written here. I will return them when asked or when I leave, and I am responsible for loss or damage by misuse.</p></>}
        <div className="ea-sheet-foot">Printed {indiaNow()} · HR Pulse</div>
      </div>}
    </div>
  </div>;
}
