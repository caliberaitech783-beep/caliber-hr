// "Search employee ID or name" on the RHR / Director review sheet and the hold salary ledger (owner's payroll deck, steps
// 9, 10 and 12; built 30 Nov 2026). A Step table shows no search box of its own (report step style), so the box sits above
// it. It only narrows what is shown: Save and pass, Approve and the summary always mean the whole sheet.
import React from 'react';
import {personMatches} from './person-search.mjs';

export {personMatches};

export function PersonSearch({query,setQuery,shown,total,label='Search employee ID or name'}){
 return <div className="am-actions salary-search" role="search">
  <input type="search" value={query} onChange={e=>setQuery(e.target.value)} placeholder={label} aria-label={label} maxLength={80} style={{minWidth:260}}/>
  {query.trim()&&<><span className="cr-sub">{shown} of {total} shown</span><button type="button" onClick={()=>setQuery('')}>Clear</button></>}
 </div>;
}
