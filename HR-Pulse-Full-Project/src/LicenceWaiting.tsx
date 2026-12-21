import {useEffect,useState} from 'react';
import type {ListSpec} from './Dashboard';
import {WaitingList,type WaitingWords} from './PersonFormWaiting';
import {LICENCE_KEPT_EVENT,licenceWords,type LicenceDone} from './LicenceUpdate';

/* Licences waiting for RHR's OTP, under Serial No. 4 License Compliance (owner, 21 Dec 2026, on the driving licence: "is
   this DL also should get edit in bulk"; shown Licence-Bulk-OTP-Preview.html, "Yes, build it"). The renewed licences kept
   in the Update licence box: tick many and ask one OTP, a list for each RHR, 60 employees at most. Apart from the
   employee form's list under Serial No. 1. Server: server/licence-update.mjs. */
const WORDS:WaitingWords={title:'Licences waiting for RHR\'s OTP',sub:'Renewed driving licences, not saved until the OTP of the RHR',get:'licence-updates?list=1',post:'licence-updates',print:'licence-updates-waiting',what:'Licence: old → new',otpName:'licence-list-otp-',
  empty:'Nothing is waiting. Open a list of licences, press Update licence and Keep in waiting list.',note:'at the OTP an employee whose licence was changed meanwhile, who has left, or whose new date is over is named and stays in this list.',
  done:out=>licenceWords(out as unknown as LicenceDone)};

export default function LicenceWaiting({grant,refresh,open,onSaved}:{grant:string;refresh:number;open:(spec:ListSpec)=>void;onSaved:()=>void}){
  /* A change kept, sent or saved in the side panel shows here at once. */
  const [moved,setMoved]=useState(0);
  useEffect(()=>{const on=()=>setMoved(count=>count+1);window.addEventListener(LICENCE_KEPT_EVENT,on);return()=>window.removeEventListener(LICENCE_KEPT_EVENT,on);},[]);
  return <WaitingList grant={grant} refresh={refresh*1000+moved} open={open} onSaved={onSaved} words={WORDS}/>;
}
