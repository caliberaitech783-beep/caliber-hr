import {API,clearSession} from '../api';
import {PULSE_II_ORIGIN} from '../PulseIIPayrollPages';
import {inPulseII} from '../hr-paths';

/* What the copy of Pulse-II's Payroll Dashboard screen (./mis) needs from HR Pulse. The screen asks for
   /api/payroll-dashboard… and /api/salary/tracker…, as on Pulse-II; here those are HR Pulse's own /api/pulse-payroll/…,
   which the server passes on to Pulse-II (server/pulse-payroll.mjs). Reads only. */
export const payrollPath=(url:string)=>API+String(url).replace(/^\/api\//,'/api/pulse-payroll/');
// A little longer than the server waits for Pulse-II, so the server's own words arrive.
const WAIT_MS=115_000;

export async function pulseFetch(url:string,options:RequestInit={}):Promise<Response>{
 let response:Response;
 try{response=await fetch(payrollPath(url),{...options,signal:AbortSignal.timeout(WAIT_MS)});}
 catch(error){
  const late=error instanceof DOMException&&error.name==='TimeoutError';
  const message=late?'The Payroll Dashboard took too long to answer. Press Refresh in a minute.':'HR Pulse could not be reached. Check the connection and press Refresh.';
  return new Response(JSON.stringify({error:message}),{status:503,headers:{'Content-Type':'application/json'}});
 }
 // HR Pulse's own sign-in has ended (Pulse-II's refusals never arrive as 401).
 if(response.status===401){clearSession();window.dispatchEvent(new Event('hr-session-expired'));}
 return response;
}

/* The address of a page that is still Pulse-II's. */
export const pulsePage=(page:string)=>(inPulseII?'':PULSE_II_ORIGIN)+'/?page='+encodeURIComponent(page);
