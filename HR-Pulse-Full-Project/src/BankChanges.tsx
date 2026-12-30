/* Every change of the salary bank, across employees (server/bank-accounts.mjs `changes`; owner, 30 Dec 2026: "add a list of
   all changes of bank across employees"). A window over Employee Master › Bank Details: one line each time another account
   became the bank an employee's salary goes to, newest first, with the old and the new bank, from which salary, the reason,
   who asked and whose OTPs. Dates, a search, a Show box and Print/Export. The employee's name opens that employee's Bank accounts.
   Plain <div>s (never <header>, <aside>, <nav>: the theme paints those). */
import {useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {History,RefreshCw,X} from 'lucide-react';
import {api} from './api';
import {matchesSmartSearch} from '../server/smart-search.mjs';
import SmartPrintToolbar from './smartPrint/SmartPrintToolbar';
import {listKey,type SpColumn} from './smartPrint/smartPrintModel';
import './bank-accounts.css';

export type BankChange={id:string;at:string;day:string;person:string;code:string;name:string;site:string;gone:boolean;oldBank:string;oldAccount:string;oldIfsc:string;
  newBank:string;newAccount:string;newIfsc:string;newBranch:string;from:string;how:string;reason:string;by:string;approvedBy:string[]};
type Answer={changes:BankChange[];from:string;to:string;more:boolean;max:number;allSites:boolean};

const COLUMNS:SpColumn[]=[['at','Changed on'],['code','Employee ID'],['name','Employee'],['site','Site'],['oldBank','Old bank'],['oldAccount','Old account no.'],['oldIfsc','Old IFSC'],
  ['newBank','New bank'],['newAccount','New account no.'],['newIfsc','New IFSC'],['newBranch','New branch'],['from','Salary from'],['how','Changed by'],['reason','Reason'],
  ['by','Asked by'],['approvedBy','Approved by (OTP)']].map(([key,label])=>({key,label}));
export const changeLines=(changes:BankChange[])=>changes.map(one=>({at:one.at,code:one.code,name:one.name,site:one.site,oldBank:one.oldBank||'No bank on record',oldAccount:one.oldAccount,oldIfsc:one.oldIfsc,
  newBank:one.newBank,newAccount:one.newAccount,newIfsc:one.newIfsc,newBranch:one.newBranch,from:one.from,how:one.how,reason:one.reason,by:one.by,approvedBy:one.approvedBy.join(', ')}));
const SHOW=[['','All changes'],['otp','Make Active (OTP)'],['outside','Outside Bank accounts']] as const;

export default function BankChanges({grant,onClose,onOpen}:{grant:string;onClose:()=>void;onOpen:(person:{id:string;name:string})=>void}){
  const [answer,setAnswer]=useState<Answer>();
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const [from,setFrom]=useState('');
  const [to,setTo]=useState('');
  const [asked,setAsked]=useState({from:'',to:''});
  const [search,setSearch]=useState('');
  const [show,setShow]=useState('');
  const [site,setSite]=useState('');
  const close=useRef(onClose);close.current=onClose;
  const load=useCallback(async(dates:{from:string;to:string})=>{
    setBusy(true);setError('');
    try{
      const params=new URLSearchParams({changes:'1'});if(dates.from)params.set('from',dates.from);if(dates.to)params.set('to',dates.to);
      setAnswer(await api<Answer>(grant,'bank-accounts?'+params,'GET',undefined,60000));setAsked(dates);
    }catch(problem){setError(problem instanceof Error?problem.message:'The changes of bank could not be read.');}
    finally{setBusy(false);}
  },[grant]);
  useEffect(()=>{void load({from:'',to:''});},[load]);
  useEffect(()=>{
    // Escape closes the window, unless Smart Print or one of its menus is open on top of it.
    const key=(event:KeyboardEvent)=>{if(event.key==='Escape'&&!document.querySelector('.smart-print-backdrop,.sp-menu-popover'))close.current();};
    document.addEventListener('keydown',key);return()=>document.removeEventListener('keydown',key);
  },[]);
  const sites=useMemo(()=>[...new Set((answer?.changes||[]).map(one=>one.site))].sort(),[answer]);
  const lines=useMemo(()=>(answer?.changes||[]).filter(one=>(!site||one.site===site)&&(!show||(show==='otp')===(one.how!=='Outside Bank accounts'))
    &&matchesSmartSearch(search,one.code,one.name,one.site,one.oldBank,one.oldAccount,one.newBank,one.newAccount,one.newBranch,one.reason,one.by,...one.approvedBy)),[answer,site,show,search]);
  const people=new Set(lines.map(one=>one.code)).size;
  const dates=[asked.from&&'from '+asked.from.split('-').reverse().join('-'),asked.to&&'to '+asked.to.split('-').reverse().join('-')].filter(Boolean).join(' ');
  const subtitle=[dates||'All dates',site||'Every site of the login',SHOW.find(one=>one[0]===show)![1],search&&'Search: '+search].filter(Boolean).join(' · ');

  return <div className="ba-shade" onMouseDown={event=>{if(event.target===event.currentTarget)onClose();}}>
    <div className="ba-box bc-box" role="dialog" aria-modal="true" aria-label="Bank changes">
      <div className="ba-head">
        <History aria-hidden="true"/>
        <div><h2>Bank changes</h2><p>Every time the bank an employee's salary goes to was changed, newest first</p></div>
        <button type="button" className="ba-close" aria-label="Close bank changes" onClick={onClose}><X aria-hidden="true"/></button>
      </div>
      <div className="ba-body">
        <form className="bc-filters" onSubmit={event=>{event.preventDefault();void load({from,to});}}>
          <label className="ba-field">From<input type="date" value={from} max={to||undefined} onChange={event=>setFrom(event.target.value)}/></label>
          <label className="ba-field">To<input type="date" value={to} min={from||undefined} onChange={event=>setTo(event.target.value)}/></label>
          <button type="submit" className="ba-go" disabled={busy}><RefreshCw aria-hidden="true"/> {busy?'Reading…':'Show'}</button>
          {(asked.from||asked.to)&&<button type="button" disabled={busy} onClick={()=>{setFrom('');setTo('');void load({from:'',to:''});}}>All dates</button>}
          <label className="ba-field bc-grow">Search<input type="search" data-smart-search value={search} placeholder="Employee, ID, bank, branch, account no., reason" onChange={event=>setSearch(event.target.value)}/></label>
          <label className="ba-field">Site<select value={site} onChange={event=>setSite(event.target.value)}><option value="">All sites</option>{sites.map(name=><option key={name}>{name}</option>)}</select></label>
          <label className="ba-field">Show<select value={show} onChange={event=>setShow(event.target.value)}>{SHOW.map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>
        </form>
        {error&&<p className="ba-note bad" role="alert">{error}</p>}
        {!answer&&!error&&<p className="ba-quiet" role="status">Reading the changes of bank…</p>}
        {answer&&<>
          <p className="ba-quiet" role="status" aria-label="Bank changes count">{lines.length.toLocaleString('en-IN')} {lines.length===1?'change':'changes'} of {people.toLocaleString('en-IN')} {people===1?'employee':'employees'}
            {lines.length!==answer.changes.length&&<> · {answer.changes.length.toLocaleString('en-IN')} in all for these dates</>}</p>
          {answer.more&&<p className="ba-note">Only the newest {answer.max.toLocaleString('en-IN')} changes are read. Choose dates to see earlier ones.</p>}
          {lines.length>0&&<SmartPrintToolbar title="Bank changes" subtitle={subtitle} list={listKey('Bank changes across employees',COLUMNS)} columns={COLUMNS}
            count={{shown:lines.length,total:answer.changes.length}} read={()=>({columns:COLUMNS,rows:changeLines(lines)})}/>}
          {lines.length?<div className="ba-scroll"><table className="ba-table bc-table" data-smart-print="manual" aria-label="Bank changes">
            <thead><tr><th>Sr.</th><th>Changed on</th><th>Employee</th><th>Site</th><th>Old bank</th><th>New bank</th><th>Salary from</th><th>Reason</th><th>Asked by · approved by</th></tr></thead>
            <tbody>{lines.map((one,index)=><tr key={one.id}>
              <td>{index+1}</td>
              <td className="ba-num">{one.at}</td>
              <td>{one.person?<button type="button" className="ba-link" aria-label={`Bank accounts of ${one.name}`} title="Open the bank accounts of this employee" onClick={()=>onOpen({id:one.person,name:one.name})}><b>{one.name}</b></button>:<b>{one.name}</b>}<small>{one.code}{one.gone?' · left':''}</small></td>
              <td>{one.site}</td>
              <td>{one.oldBank?<>{one.oldBank}<small className="ba-num">{one.oldAccount} · {one.oldIfsc}</small></>:<span className="ba-quiet">No bank on record</span>}</td>
              <td><b>{one.newBank}</b><small className="ba-num">{one.newAccount} · {one.newIfsc}</small></td>
              <td>{one.from}</td>
              <td>{one.reason}</td>
              <td>{one.by?<>{one.by}{one.approvedBy.length>0&&<small>OTP: {one.approvedBy.join(', ')}</small>}</>:<span className="ba-pill wait">Outside Bank accounts</span>}</td>
            </tr>)}</tbody>
          </table></div>
          :<p className="ba-rule">{answer.changes.length?'No change matches the search and filters.':asked.from||asked.to?'No bank was changed in these dates.':'No bank has been changed yet. A change is listed here once an account is made Active for salary under Bank accounts.'}</p>}
          <p className="ba-quiet">A change is listed when another account became the salary bank: by Make Active with its OTPs, or found on the Employee Master when it was changed by another road. The bank that was on record before Bank accounts is not a change. The site is the employee's site now. Press a name to open that employee's bank accounts.</p>
        </>}
      </div>
    </div>
  </div>;
}
