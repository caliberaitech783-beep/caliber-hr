import {useCallback,useEffect,useRef,useState} from 'react';
import {RefreshCw} from 'lucide-react';
import {api} from './api';
import {StepSection} from './steps/StepSection';
import './salary-reconciliation.css';

/* Payroll Management › Salary Headcount Reconciliation (owner, 30 Dec 2026; shown
   docs/Salary-Headcount-Reconciliation-Preview.html with eight points: "Make it site wise for every user ... admin and
   directors should have view for all sites ... build it now"). Last month's paid people against this month's roster,
   site by site: every difference gets a reason before the new salary is made. The server works every figure out
   (server/salary-reconciliation.mjs); a login sees its own sites, an admin or a Director every site. */
type Who={name:string;id:string;why:string};
type Mistake={code:string;name:string;what:string;who:Who|null};
type Summary={last:number;now:number;added:number;dropped:number;auto:number;check:number;mistakes:Mistake[]};
type SiteLine={code:string;name:string;status:Status;summary:Summary|null;computedAt:string;passedBy:string;passedAt:string;rhr:string};
type Status='OPEN'|'SENT'|'PASSED';
type RegisterLine={name:string;id:string;site:string;why:string;counts:Record<string,number>;total:number};
type List={month:string;months:{key:string;label:string}[];monthLabel:string;beforeLabel:string;all:boolean;sites:SiteLine[];mistakeKinds:string[];register:RegisterLine[]};
type Choice={key:string;label:string;mistake?:string};
export type Line={key:string;number:string;code:string;name:string;designation:string;kind:string;side:'Added'|'Dropped';before:number;now:number;auto:string;proof:string;
 mistake:string;who:Who|null;reason:string;choice:string;remark:string;cleared:boolean;by:string;at:string};
type Detail={code:string;site:string;month:string;monthLabel:string;beforeLabel:string;status:Status;lines:Line[];summary:Summary;choices:Record<'Added'|'Dropped',Choice[]>;
 computedAt:string;sentBy:string;sentAt:string;passedBy:string;passedAt:string;backBy:string;backReason:string;rhr:string;siteHr:Who;
 can:{answer:boolean;send:boolean;pass:boolean;back:boolean}};

const n=(value:number|undefined)=>Number(value||0).toLocaleString('en-IN');
const when=(iso:string)=>iso?new Date(iso).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}).replace(/\//g,'-'):'';
const STATUS:Record<Status,[string,string]>={OPEN:['Site HR to clear','warn'],SENT:['Waiting for the RHR','plain'],PASSED:['Passed by the RHR','good']};
const message=(error:unknown)=>error instanceof Error?error.message:'Unable to complete the request.';

export default function SalaryReconciliation({grant}:{grant:string}){
 const [month,setMonth]=useState('');
 const [list,setList]=useState<List|null>(null);
 const [picked,setPicked]=useState('');
 const [detail,setDetail]=useState<Detail|null>(null);
 const [loading,setLoading]=useState('');
 const [error,setError]=useState('');
 const [siteError,setSiteError]=useState('');
 const [busy,setBusy]=useState('');
 const [note,setNote]=useState('');
 const [remarks,setRemarks]=useState<Record<string,string>>({});
 const [other,setOther]=useState<Record<string,boolean>>({});
 const [backReason,setBackReason]=useState('');
 const run=useRef(0);

 const readList=useCallback(async(asked:string)=>{
  try{const got=await api<List>(grant,`salary-reconciliation${asked?`?month=${asked}`:''}`);setList(got);setMonth(got.month);setError('');return got;}
  catch(problem){setError(message(problem));return null;}
 },[grant]);
 useEffect(()=>{void readList('');},[readList]);

 const openSite=async(code:string,fresh=false,asked=month)=>{
  const mine=++run.current;setPicked(code);setSiteError('');setNote('');setLoading(code);if(detail?.code!==code)setDetail(null);
  try{const got=await api<Detail>(grant,`salary-reconciliation?month=${asked}&site=${encodeURIComponent(code)}${fresh?'&fresh=1':''}`,'GET',undefined,90000);
   if(run.current!==mine)return;setDetail(got);setRemarks({});setOther({});void readList(asked);}
  catch(problem){
   if(run.current!==mine)return;setSiteError(message(problem));
   /* A refusal may have dropped the site's kept figures on the server (a roster not final): the list says so, and the
      old lines must not stay on screen under the red message. */
   const now=await readList(asked);
   if(run.current===mine&&now&&!now.sites.find(site=>site.code===code)?.summary)setDetail(null);}
  finally{if(run.current===mine)setLoading('');}
 };
 /* Refresh also tries again a site that did not open: its message asks for Refresh (sign in to Pulse-II, then Refresh),
    and the old message must not stay on the screen as if the new try had failed too. */
 const refresh=()=>{if(picked&&!detail&&!loading)void openSite(picked);else{if(!detail)setSiteError('');void readList(month);}};
 const changeMonth=(value:string)=>{run.current++;setMonth(value);setPicked('');setDetail(null);setSiteError('');setLoading('');void readList(value);};
 const act=async(body:Record<string,unknown>,done:string)=>{
  if(!detail)return;setBusy(String(body.key||body.action));setSiteError('');setNote('');
  try{const got=await api<Detail>(grant,'salary-reconciliation','POST',{site:detail.code,month:detail.month,...body});setDetail(got);setNote(done);setBackReason('');void readList(detail.month);}
  catch(problem){setSiteError(message(problem));
   /* Send refused because a roster is no longer final: the server dropped the figures, so the old lines go too. */
   const now=await readList(detail.month);if(now&&!now.sites.find(site=>site.code===detail.code)?.summary)setDetail(null);}
  finally{setBusy('');}
 };
 const choose=(line:Line,choice:string)=>{
  if(choice==='other'){setOther(all=>({...all,[line.key]:true}));return;}
  setOther(all=>({...all,[line.key]:false}));void act({action:'answer',key:line.key,choice},'');
 };

 const sites=list?.sites||[],known=sites.filter(site=>site.summary),sum=(pick:(s:Summary)=>number)=>known.reduce((all,site)=>all+pick(site.summary as Summary),0);
 const differences=sum(s=>s.added+s.dropped),passed=sites.filter(site=>site.status==='PASSED').length;
 const summary=detail?.summary,left=summary?.check||0;

 return <div className="sr-page">
  <div className="sr-top"><div><h2>Salary Headcount Reconciliation</h2>
   <p>Last month&apos;s paid people are matched with this month&apos;s roster. Every difference must have a reason before the new salary is made.
    {list&&<> {list.all?'You see every site.':'You see the sites of your login.'}</>}</p></div>
   <label>Month<select aria-label="Month" value={month} onChange={event=>changeMonth(event.target.value)}>{(list?.months||[]).map(one=><option key={one.key} value={one.key}>{one.label}</option>)}</select></label>
   <button type="button" onClick={refresh}><RefreshCw aria-hidden="true" size={15}/> Refresh</button></div>
  {error&&<p className="sr-error" role="alert">{error}</p>}
  {list&&<>
   <div className="sr-sum">
    <div><strong>{n(sum(s=>s.last))}</strong>Paid in {list.beforeLabel}</div><i>+</i>
    <div className="sr-ok"><strong>{n(sum(s=>s.added))}</strong>Added</div><i>−</i>
    <div className="sr-part"><strong>{n(sum(s=>s.dropped))}</strong>Dropped</div><i>=</i>
    <div><strong>{n(sum(s=>s.now))}</strong>To pay in {list.monthLabel}</div>
    <div className="sr-red"><strong>{n(differences)}</strong>Differences to clear</div>
   </div>
   <div className="sr-tiles">
    <div><strong className="sr-g">{n(sum(s=>s.auto))}</strong><span>Reason filled by the system from records</span></div>
    <div><strong className="sr-o">{n(sum(s=>s.check))}</strong><span>To be checked by the Site HR</span></div>
    <div><strong className="sr-r">{n(sum(s=>s.mistakes.length))}</strong><span>HR mistakes found so far</span></div>
    <div><strong>{passed} of {sites.length}</strong><span>Sites open for Salary Processing</span></div>
   </div>
   {known.length<sites.length&&<p className="sr-note">{sites.length-known.length} of your {sites.length} sites {sites.length-known.length===1?'is':'are'} not worked out yet for {list.monthLabel}, so the figures above leave {sites.length-known.length===1?'it':'them'} out. Press a site to work it out.</p>}

   <StepSection step={1} title={`Sites · ${list.beforeLabel} → ${list.monthLabel}`} list="salary-reconciliation-sites"
    note="Salary Processing of a site stays stopped until the Site HR clears every difference and the RHR passes it. Press a site for its differences. A site is worked out only after both its rosters are marked final in Final Attendance Roster.">
    <div className="sr-scroll"><table className="sr-table"><thead><tr><th>Sr.</th><th className="l">Site</th><th>Paid last month</th><th>Added</th><th>Dropped</th><th>To pay this month</th><th>Differences</th>
     <th>Filled by system</th><th>To be checked</th><th>HR mistakes</th><th>Cleared %</th><th className="l">Status</th><th className="l">Salary Processing</th></tr></thead>
     <tbody>{sites.map((site,index)=>{const s=site.summary,diff=s?s.added+s.dropped:0,[words,tone]=STATUS[site.status];
      return <tr key={site.code} className={`step-line${picked===site.code?' step-picked':''}`} onClick={()=>void openSite(site.code)}>
       <td>{index+1}</td><td className="l"><button type="button" className="step-open">{site.name}</button></td>
       {s?<><td>{n(s.last)}</td><td className="sr-g">{n(s.added)}</td><td className="sr-o">{n(s.dropped)}</td><td>{n(s.now)}</td><td>{n(diff)}</td><td className="sr-g">{n(s.auto)}</td>
        <td className="sr-o">{n(s.check)}</td><td className="sr-r">{n(s.mistakes.length)}</td><td>{diff?Math.round((diff-s.check)*100/diff):100}%</td></>
        :<td colSpan={9} className="l sr-z">Not worked out yet: press the site</td>}
       <td className="l"><span className={`sr-chip ${tone}`}>{words}</span></td>
       <td className="l"><span className={`sr-chip ${site.status==='PASSED'?'good':'bad'}`}>{site.status==='PASSED'?'Open':'Stopped'}</span></td></tr>;})}
      {!sites.length&&<tr><td colSpan={13} className="l">No mine is assigned to your login.</td></tr>}</tbody>
     {known.length>0&&<tfoot><tr><td></td><td className="l">Total</td><td>{n(sum(s=>s.last))}</td><td>{n(sum(s=>s.added))}</td><td>{n(sum(s=>s.dropped))}</td><td>{n(sum(s=>s.now))}</td><td>{n(differences)}</td>
      <td>{n(sum(s=>s.auto))}</td><td>{n(sum(s=>s.check))}</td><td>{n(sum(s=>s.mistakes.length))}</td><td>{differences?Math.round((differences-sum(s=>s.check))*100/differences):100}%</td><td></td><td></td></tr></tfoot>}
    </table></div>
   </StepSection>

   {picked&&<StepSection key={picked+month} step={2} title={`Differences of ${sites.find(site=>site.code===picked)?.name||picked} · ${list.monthLabel}`} list="salary-reconciliation-lines"
    note={summary?`Paid in ${detail.beforeLabel}: ${n(summary.last)}. Added: ${n(summary.added)}. Dropped: ${n(summary.dropped)}. To pay in ${detail.monthLabel}: ${n(summary.now)}. Differences: ${n(summary.added+summary.dropped)}, of which ${n(left)} to be checked.`:undefined}>
    {loading===picked&&<p className="sr-wait" role="status">Working out the differences: last month&apos;s salary sheets and this month&apos;s Final Attendance Roster are read from Pulse-II. This can take up to a minute.</p>}
    {siteError&&<p className="sr-error" role="alert">{siteError}</p>}
    {note&&<p className="sr-done" role="status">{note}</p>}
    {detail&&detail.code===picked&&<>
     {detail.backReason&&detail.status==='OPEN'&&<p className="sr-error">Sent back by {detail.backBy}: {detail.backReason}</p>}
     <div className="sr-scroll"><table className="sr-table sr-lines" data-smart-print="print"><thead><tr><th>Sr.</th><th className="l">Employee ID</th><th className="l">Name</th><th className="l">Designation</th><th className="l">Kind</th><th className="l">Difference</th>
      <th>{detail.beforeLabel} paid days</th><th>{detail.monthLabel} days</th><th className="l">Reason</th><th className="l">Proof</th><th className="l">HR mistake</th><th className="l">Responsible HR</th><th className="l">Status</th></tr></thead>
      <tbody>{detail.lines.map((line,index)=>{const typing=other[line.key]===true;
       return <tr key={line.key}><td>{index+1}</td><td className="l">{line.code}</td><td className="l">{line.name}</td><td className="l">{line.designation}</td><td className="l">{line.kind}</td>
        <td className="l"><span className={`sr-chip ${line.side==='Added'?'good':'warn'}`}>{line.side}</span></td><td>{n(line.before)}</td><td>{n(line.now)}</td>
        <td className="l w">{line.auto?<><b>{line.auto}</b> <span className="sr-chip plain">from records</span></>
         :detail.can.answer?<>
          <select aria-label={`Reason for ${line.code}`} value={typing?'other':line.choice} disabled={busy===line.key} onChange={event=>choose(line,event.target.value)}>
           <option value="">Choose the reason…</option>{detail.choices[line.side].map(one=><option key={one.key} value={one.key}>{one.label}{one.mistake?' (HR mistake)':''}</option>)}</select>
          {typing&&<span className="sr-rem"><input aria-label={`Remark for ${line.code}`} placeholder="Remark (5 letters or more)" maxLength={300} value={remarks[line.key]??line.remark} onChange={event=>setRemarks(all=>({...all,[line.key]:event.target.value}))}/>
           <button type="button" disabled={busy===line.key||(remarks[line.key]??line.remark).trim().length<5} onClick={()=>{setOther(all=>({...all,[line.key]:false}));void act({action:'answer',key:line.key,choice:'other',remark:remarks[line.key]??line.remark},'');}}>Save</button></span>}
          {line.cleared&&line.remark&&!typing&&<span className="sr-proof">{line.remark}</span>}</>
         :<><b>{line.reason||'Not chosen'}</b>{line.remark&&<span className="sr-proof">{line.remark}</span>}</>}
         {line.by&&<span className="sr-proof">by {line.by}{line.at?` · ${when(line.at)}`:''}</span>}</td>
        <td className="l w">{line.proof}</td>
        <td className="l">{line.mistake&&line.cleared?<span className="sr-chip bad">{line.mistake}</span>:<span className="sr-z">None</span>}</td>
        <td className="l">{line.mistake&&line.cleared&&line.who?<>{line.who.name}{line.who.id?` · ${line.who.id}`:''}<span className="sr-proof">{line.who.why}</span></>:''}</td>
        <td className="l"><span className={`sr-chip ${line.cleared?'good':'warn'}`}>{line.cleared?'Cleared':'To be checked'}</span></td></tr>;})}
       {!detail.lines.length&&<tr><td colSpan={13} className="l">No difference: the same people as last month.</td></tr>}</tbody></table></div>
     <div className="sr-acts">
      <span>{detail.status==='PASSED'?<><b className="sr-g">Passed by {detail.passedBy}{detail.passedAt?` on ${when(detail.passedAt)}`:''}.</b> The reasons are locked and Salary Processing is open for this site.</>
       :detail.status==='SENT'?<><b>Sent to the RHR ({detail.rhr}) by {detail.sentBy}{detail.sentAt?` on ${when(detail.sentAt)}`:''}.</b> The RHR passes it, or sends it back with a reason.</>
       :left?<><b className="sr-o">{n(left)} difference{left===1?'':'s'} still to be checked.</b> Send to RHR opens when none is left.</>
       :<><b className="sr-g">Every difference has a reason.</b> Send it to the RHR ({detail.rhr}).</>}
       {detail.computedAt&&detail.status==='OPEN'&&<small> Worked out at {when(detail.computedAt)}.</small>}</span>
      {detail.status==='OPEN'&&<button type="button" disabled={Boolean(loading)} onClick={()=>void openSite(detail.code,true)}><RefreshCw aria-hidden="true" size={15}/> Work out again</button>}
      {detail.status==='OPEN'&&<button type="button" className="sr-main" disabled={!detail.can.send||Boolean(busy)} onClick={()=>void act({action:'send'},'Sent to the RHR.')}>Send to RHR</button>}
      {detail.can.pass&&<button type="button" className="sr-main" disabled={Boolean(busy)} onClick={()=>void act({action:'pass'},'Passed. Salary Processing is open for this site.')}>Pass</button>}
      {detail.can.back&&<span className="sr-rem"><input aria-label="Reason for sending back" placeholder="Why it is sent back (5 letters or more)" maxLength={300} value={backReason} onChange={event=>setBackReason(event.target.value)}/>
       <button type="button" disabled={Boolean(busy)||backReason.trim().length<5} onClick={()=>void act({action:'back',reason:backReason},'Sent back to the Site HR.')}>{detail.status==='PASSED'?'Open again':'Send back'}</button></span>}
     </div>
    </>}
   </StepSection>}

   <StepSection step={3} title={`HR mistake register · ${list.monthLabel}`} list="salary-reconciliation-register"
    note="By HR person, with name and ID: the Site HR of the site, or the login that made a late entry where the Audit Trail shows it. A site is counted once it is worked out.">
    <div className="sr-scroll"><table className="sr-table"><thead><tr><th>Sr.</th><th className="l">HR person</th><th className="l">Caliber ID</th><th className="l">Site</th><th className="l">Named because</th>
     {list.mistakeKinds.map(kind=><th key={kind}>{kind}</th>)}<th>Total</th></tr></thead>
     <tbody>{list.register.map((line,index)=><tr key={line.site+line.name+line.id}><td>{index+1}</td><td className="l">{line.name}</td><td className="l">{line.id}</td><td className="l">{line.site}</td><td className="l">{line.why}</td>
      {list.mistakeKinds.map(kind=><td key={kind}>{n(line.counts[kind])}</td>)}<td className="sr-r">{n(line.total)}</td></tr>)}
      {!list.register.length&&<tr><td colSpan={6+list.mistakeKinds.length} className="l">No HR mistake is recorded for {list.monthLabel} so far.</td></tr>}</tbody></table></div>
   </StepSection>
  </>}
 </div>;
}
