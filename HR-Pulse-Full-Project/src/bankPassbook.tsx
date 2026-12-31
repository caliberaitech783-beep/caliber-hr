/* Opens the passbook kept with a bank account or a change that waits (GET bank-accounts?…), over the window that asked for it. */
import {useEffect,useState} from 'react';
import {api} from './api';

export function usePassbook(grant:string,onError:(words:string)=>void){
  const [file,setFile]=useState<{name:string;mime:string;url:string}>(),[busy,setBusy]=useState(false);
  useEffect(()=>()=>{if(file)URL.revokeObjectURL(file.url);},[file]);
  useEffect(()=>{if(!file)return;const key=(event:KeyboardEvent)=>{if(event.key==='Escape')setFile(undefined);};document.addEventListener('keydown',key);return()=>document.removeEventListener('keydown',key);},[file]);
  async function open(query:string){
    setBusy(true);onError('');
    try{
      const got=await api<{mime:string;name:string;data:string}>(grant,'bank-accounts?'+query),bytes=Uint8Array.from(atob(got.data),letter=>letter.charCodeAt(0));
      setFile({name:got.name,mime:got.mime,url:URL.createObjectURL(new Blob([bytes],{type:got.mime}))});
    }catch(problem){onError(problem instanceof Error?problem.message:'The passbook could not be opened.');}
    finally{setBusy(false);}
  }
  const shown=file&&<div className="ba-file" role="group" aria-label="Passbook">
    <div className="ba-row"><b>{file.name}</b><button type="button" onClick={()=>setFile(undefined)}>Close document</button></div>
    {file.mime==='application/pdf'?<iframe title={file.name} src={file.url+'#toolbar=0'}/>:<img alt={file.name} src={file.url}/>}
  </div>;
  return {open,busy,shown,isOpen:Boolean(file)};
}
