import {useEffect, useRef, useState} from 'react';
import {Search, X} from 'lucide-react';
import {exportAllowed} from '../accessRights';
import {readSearch, SETTINGS_EVENT, writeSearch} from './smartPrintStore';

/* Smart Search above a list (owner, 21 Dec 2026: "also give a smart search from MIS2"). What is typed hides the lines
 * that do not match on the screen, and Smart Print, PDF and Excel take the same lines. The words are matched by
 * server/smart-search.mjs, as in Pulse-II. Nothing is saved: another page or a reload starts with every line. */
const WAIT_MS = 160;

export default function SmartSearchBox({title,list,shown,total,onePage}: {title: string; list: string; shown: number; total: number; onePage?: boolean}) {
  const [text,setText]=useState(()=>readSearch(list));
  const timer=useRef<number>(undefined),input=useRef<HTMLInputElement>(null);
  useEffect(()=>{
    // Reset table, Clear filters and the search inside Smart Print change it too.
    const changed=(event: Event)=>{if((event as CustomEvent).detail===list){window.clearTimeout(timer.current);setText(now=>now.trim()===readSearch(list)?now:readSearch(list));}};
    window.addEventListener(SETTINGS_EVENT,changed);
    return ()=>{window.removeEventListener(SETTINGS_EVENT,changed);window.clearTimeout(timer.current);};
  },[list]);
  const put=(value: string,now=false)=>{
    setText(value);window.clearTimeout(timer.current);
    if(now)writeSearch(list,value);else timer.current=window.setTimeout(()=>writeSearch(list,value),WAIT_MS);
  };
  const searching=Boolean(readSearch(list));
  // "N of M records" stands beside it in the action buttons; a login without Print / Export has no buttons and reads it here.
  const note=!searching?'':!shown?'Nothing found. Try fewer words.':[exportAllowed()?'':`${shown.toLocaleString('en-IN')} of ${total.toLocaleString('en-IN')} found`,onePage?'This page of the list only':''].filter(Boolean).join(' · ');
  return <div className="smart-search" role="search" aria-label={`Smart Search: ${title}`}>
    <label className="smart-search-box"><Search aria-hidden="true"/>
      <input ref={input} type="search" value={text} maxLength={200} autoComplete="off" aria-label={`Smart Search in ${title}`}
        placeholder={onePage?'Smart Search on this page…':'Smart Search…'} title="Type any words, in any order: a name, an ID, a site, a date"
        onChange={event=>put(event.target.value)}
        onKeyDown={event=>{if(event.key==='Enter'){event.preventDefault();put(text,true);}else if(event.key==='Escape'&&text){event.preventDefault();event.stopPropagation();put('',true);}}}/>
      {text&&<button type="button" aria-label="Clear the search" onClick={()=>{put('',true);input.current?.focus();}}><X aria-hidden="true"/></button>}
    </label>
    {note&&<span className={`smart-search-count${shown?'':' none'}`} role="status">{note}</span>}
  </div>;
}
