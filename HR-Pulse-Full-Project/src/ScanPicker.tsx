import {useEffect,useRef,useState,type ChangeEvent} from 'react';
import {ArrowLeftRight,Camera,Images,Upload} from 'lucide-react';

const pdf=(file:File)=>file.type==='application/pdf'||/\.pdf$/i.test(file.name);
function Preview({file,label}:{file:File;label:string}){
  const [url,setUrl]=useState('');
  useEffect(()=>{
    const next=URL.createObjectURL(file);
    setUrl(next);
    return ()=>URL.revokeObjectURL(next);
  },[file]);
  return <div style={{minWidth:0,overflowWrap:'anywhere'}}>
    <p><strong>{label}</strong> · {file.name}</p>
    {url&&(pdf(file)?<a href={url} target="_blank" rel="noreferrer">Preview PDF</a>
      :<img src={url} alt={label} style={{width:'100%',height:112,objectFit:'contain'}}/>)}
  </div>;
}

export default function ScanPicker({aadhaar=false,save}:{aadhaar?:boolean;save:(front:File,back?:File)=>Promise<string>}){
  const [files,setFiles]=useState<File[]>([]),[open,setOpen]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
  const gallery=useRef<HTMLInputElement>(null),camera=useRef<HTMLInputElement>(null);
  const title=aadhaar?'Aadhaar Card':'Driving Licence';
  const [front,back]=files;
  const adding=front&&!back&&!(aadhaar&&pdf(front));
  function choose(event:ChangeEvent<HTMLInputElement>){
    const selected=Array.from(event.currentTarget.files??[]);
    event.currentTarget.value='';
    if(!selected.length)return;
    const next=adding?[front,...selected]:selected;
    if(next.length>2||next.some(file=>!pdf(file)&&!/^image\/(jpeg|png)$/.test(file.type)&&!/\.(jpe?g|png)$/i.test(file.name))){
      setMessage('Choose up to two JPG, PNG or PDF files.');return;
    }
    if(aadhaar&&next.length===2&&next.some(pdf)){
      setMessage('Choose one complete Aadhaar PDF or two photos.');return;
    }
    if(next.some(file=>file.size>(pdf(file)?1_300_000:20_000_000))){
      setMessage('Use photos up to 20 MB each or PDFs up to 1.3 MB each.');return;
    }
    setFiles(next);setOpen(false);setMessage('');
  }
  async function submit(){
    setBusy(true);setMessage('Saving and reading…');
    try{
      setMessage(await save(front,back));
      setFiles([]);
    }catch(error){setMessage(error instanceof Error?error.message:'Could not save the scan. Try again.');}
    finally{setBusy(false);}
  }
  return <div className="aadhaar-upload">
    <p>Upload one image or unlocked PDF showing both sides. For separate photos, choose the front first and then the back.</p>
    {front&&<div style={{display:'grid',gridTemplateColumns:back?'1fr 1fr':'1fr',gap:8}}>
      <Preview file={front} label={back?'Front':aadhaar?'Aadhaar':'Driving licence'}/>
      {back&&<Preview file={back} label="Back"/>}
    </div>}
    <div className="dash-scan-acts">
      {front&&!back&&<button type="button" className="employee-import" disabled={busy} onClick={()=>{setOpen(false);void submit();}}>{aadhaar?'Save as complete Aadhaar':'Save as complete driving licence'}</button>}
      {(!front||adding)&&<button type="button" className="employee-import" disabled={busy} aria-expanded={open} onClick={()=>setOpen(!open)}><Upload/>{adding?'Add back (optional)':"Upload "+title}</button>}
      {open&&<>
        <button type="button" onClick={()=>gallery.current?.click()}><Images/>Gallery / Document</button>
        <button type="button" onClick={()=>camera.current?.click()}><Camera/>Camera</button>
      </>}
      <input hidden ref={gallery} aria-label={'Choose '+title+' files'} type="file" multiple={!adding} accept=".jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf" onChange={choose}/>
      <input hidden ref={camera} aria-label={'Capture '+title} type="file" accept="image/jpeg,image/png" capture="environment" onChange={choose}/>
      {back&&<button type="button" disabled={busy} onClick={()=>setFiles([back,front])}><ArrowLeftRight/>Swap sides</button>}
      {front&&back&&<button type="button" className="employee-import" disabled={busy} onClick={()=>{setOpen(false);void submit();}}>Save both sides</button>}
      {front&&<button type="button" disabled={busy} onClick={()=>{setFiles([]);setOpen(false);setMessage('');}}>Cancel</button>}
    </div>
    {message&&<p role="status">{message}</p>}
  </div>;
}
