import {API,clearSession} from '../api';

/* What the copy of Pulse-II's Salary Processing screen (./mis) needs from HR Pulse. The screen asks for /api/salary…,
   as on Pulse-II; here that is HR Pulse's own /api/pulse-salary…, which the server passes on to Pulse-II
   (server/pulse-salary.mjs). The headers carry HR Pulse's sign-in. */
export const pulsePath=(url:string)=>API+String(url).replace(/^\/api\/salary(?=[/?]|$)/,'/api/pulse-salary');

export async function pulseFetch(url:string,options:RequestInit={}):Promise<Response>{
 let response:Response;
 try{response=await fetch(pulsePath(url),{...options,signal:AbortSignal.timeout(120000)});}
 catch(error){
  const late=error instanceof DOMException&&error.name==='TimeoutError';
  const message=late?'Salary Processing took too long to answer. Press Refresh to see whether it was saved.':'HR Pulse could not be reached. Check the connection and try again.';
  return new Response(JSON.stringify({error:message}),{status:503,headers:{'Content-Type':'application/json'}});
 }
 // HR Pulse's own sign-in has ended (Pulse-II's refusals never arrive as 401).
 if(response.status===401){clearSession();window.dispatchEvent(new Event('hr-session-expired'));}
 return response;
}

/* An Excel file as rows of cells, an empty cell as null (what Pulse-II's reader gives). */
export async function readXlsxFile(file:File):Promise<unknown[][]>{
 const {read,utils}=await import('xlsx');
 const workbook=read(new Uint8Array(await file.arrayBuffer()),{type:'array'});
 const sheet=workbook.Sheets[workbook.SheetNames[0]];
 if(!sheet)throw new Error('The Excel file has no worksheet.');
 return utils.sheet_to_json<unknown[]>(sheet,{header:1,raw:true,defval:null,blankrows:false});
}

export async function pulseAsk<T>(grant:string,path:string,body?:unknown):Promise<T>{
 const response=await pulseFetch('/api/salary'+path,{headers:{Authorization:'Bearer '+grant,'Content-Type':'application/json'},...(body===undefined?{}:{method:'POST',body:JSON.stringify(body)})});
 const answer=await response.json().catch(()=>({}));
 if(!response.ok)throw new Error(answer.error||'Pulse-II could not be read.');
 return answer as T;
}
