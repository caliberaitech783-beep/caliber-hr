import {useEffect,useState} from 'react';
import {api,savedSession} from './api';

/* Joining form (OB / COAL): a warning when the site has reached the workers its contractor licence allows, or the
   licence has ended (owner, 15 Dec 2026: "warn only, don't stop the joining"). It never blocks Next or Submit, and
   it says nothing when the licence or the site cannot be read. Licences are kept in Compliance & Statutory. */
type Check={known:boolean;site?:string;active?:number;over?:boolean;ended?:boolean;licence?:{number:string;workers:number|null;validTo:string|null}|null};
const dmy=(day:string)=>`${day.slice(8,10)}-${day.slice(5,7)}-${day.slice(0,4)}`;

export default function LicenceWarning({site}:{site:string}){
 const[check,setCheck]=useState<Check|null>(null);
 useEffect(()=>{setCheck(null);const grant=savedSession()?.grant;if(!grant||!site)return;let live=true;
  api<Check>(grant,`compliance/licence?site=${encodeURIComponent(site)}`).then(r=>{if(live)setCheck(r);},()=>{});
  return()=>{live=false;};},[site]);
 const l=check?.licence;
 if(!check?.known||!l||(!check.over&&!check.ended))return null;
 const n=(v:number)=>v.toLocaleString('en-IN');
 return <div className="joining-licence-warning" role="status">
  <b>Contractor licence: please check.</b>{' '}
  {check.over&&<>{check.site} has {n(check.active||0)} active workers and its licence {l.number} allows {n(l.workers||0)}; this joining makes {n((check.active||0)+1)}. </>}
  {check.ended&&l.validTo&&<>The licence {l.number} ended on {dmy(l.validTo)}. </>}
  The joining can still be submitted; get the licence amended or renewed in Compliance &amp; Statutory › Licences.
 </div>;
}
