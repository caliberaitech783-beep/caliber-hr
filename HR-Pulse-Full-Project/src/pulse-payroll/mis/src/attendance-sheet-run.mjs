import {pulseFetch} from '../../bridge';
// Attendance Sheet Mismatch: reading the uploaded Excel and running the check (the screen is src/attendance-sheet-check.jsx,
// the rules shared/attendance-sheet-check.mjs). Kept apart from the screen so it runs in a test without a browser.
import {OPERATIONAL_START} from '../shared/operational-start.mjs';

export const todayIst=()=>new Date(Date.now()+330*60000).toISOString().slice(0,10);
// The months offered under "Month of this sheet" (src/sheet-month-ask.jsx), the newest first: this month (India time)
// back to the first operating month. None is chosen for the user: the sheet of 1 to 20 is as often this month's as
// last month's, and a sheet read under the wrong month is compared with the wrong trip cards.
const monthBefore=month=>{const year=Number(month.slice(0,4)),m=Number(month.slice(5,7));return m===1?(year-1)+'-12':year+'-'+String(m-1).padStart(2,'0');};
export function sheetMonthChoices(today=todayIst()){
 const first=OPERATIONAL_START.slice(0,7),months=[];
 for(let month=String(today).slice(0,7);/^\d{4}-\d{2}$/.test(month)&&month>=first&&months.length<120;month=monthBefore(month))months.push(month);
 return months;
}

// Every call carries the login's Bearer token: a call without it signs the user out.
export async function sheetApi(url,session,options={}){
 const response=await pulseFetch(url,{...options,headers:{Authorization:'Bearer '+session.token,...(options.body?{'Content-Type':'application/json'}:{})}});
 const payload=await response.json().catch(()=>({}));
 if(!response.ok)throw Error(payload.error||'Pulse-II could not be read. Please try again.');
 return payload;
}
