import {useEffect,useState} from 'react';
import {api} from './api';
import {BoardTable,DetailView,Part,type Listing,type ListSpec,type Open,type Section} from './Dashboard';
import {SortableHeader,useTableSort} from './sorting/SortableHeader';
import {StepSection} from './steps/StepSection';

/* HR Analytics › Attendance › Biometric status (owner, 21 Dec 2026, shown docs/Biometric-Status-Preview.html: "Yes, build
   it"). How far each site has got with the month's biometric attendance: .DAT file imported → manual sheet uploaded →
   rectified (P*) → locked. A step report on the page: Step 1 the sites (it comes with the tab), Step 2 the days of the
   site pressed, Step 3 the date pressed. Steps 2 and 3 are the dashboard's own lists (server/biometric-status.mjs), so
   the same lists open in the side panel from the Overview. Every other figure opens the side panel as on the rest of
   the page. */
type Line={[key:string]:unknown;open?:ListSpec;tone?:string};
const STAGES=[['file','1 · .DAT file imported'],['manual','2 · Manual sheet'],['rectified','3 · Rectified'],['locked','4 · Locked']] as const;
const MARKS:Record<string,string>={y:'✓',w:'…',x:'✕',o:'–'};
const text=(value:unknown)=>value===null||value===undefined?'':String(value);
const dayKey=(value:unknown)=>text(value).replace(/^(\d{2})-(\d{2})-(\d{4})$/,'$3-$2-$1');

function useList(grant:string,spec:ListSpec|null,month:string,site:string,kind:string,refresh:number){
  const [state,setState]=useState<{data:Listing|null;error:string}>({data:null,error:''}),asked=spec?JSON.stringify(spec):'';
  useEffect(()=>{
    if(!asked)return;
    let active=true;setState({data:null,error:''});
    api<Listing>(grant,`dashboard/list?list=${encodeURIComponent(asked)}&month=${encodeURIComponent(month)}&site=${encodeURIComponent(site)}&kind=${encodeURIComponent(kind)}`,'GET',undefined,45000)
      .then(answer=>{if(active)setState({data:answer&&Array.isArray(answer.rows)?answer:null,error:answer&&Array.isArray(answer.rows)?'':'This list could not be read.'});})
      .catch(problem=>{if(active)setState({data:null,error:(problem as Error).message});});
    return()=>{active=false;};
  },[grant,asked,month,site,kind,refresh]);
  return state;
}

function Days({rows,picked,pick}:{rows:Line[];picked:string;pick:Open}){
  const {sorted,sort,onSort}=useTableSort(rows,(row,key)=>key==='day'?dayKey(row.day):text(row[key]));
  if(!rows.length)return <p className="dash-empty">No day of this month is counted yet: days are counted up to yesterday.</p>;
  return <div className="dash-scroll"><table className="dash-table bio-days"><thead><tr><SortableHeader label="Date" sortKey="day" sort={sort} onSort={onSort}/>
    {STAGES.map(([key,label])=><SortableHeader key={key} label={label} sortKey={key} sort={sort} onSort={onSort}/>)}<SortableHeader label="Status" sortKey="status" sort={sort} onSort={onSort}/></tr></thead>
    <tbody>{sorted.map(row=>{const day=row.open?.day||'';
      return <tr key={day||text(row.day)} className={'step-line'+(day&&day===picked?' step-picked':'')} onClick={()=>row.open&&pick(row.open)}>
        <td><button type="button" className="step-open" onClick={event=>{event.stopPropagation();if(row.open)pick(row.open);}}><strong>{text(row.day)}</strong></button></td>
        {STAGES.map(([key])=><td key={key}><span className={'bio-tick '+text(row[key+'Mark'])} aria-hidden="true">{MARKS[text(row[key+'Mark'])]||''}</span>{text(row[key])}{text(row[key+'By'])&&<small className="bio-by">{text(row[key+'By'])}</small>}</td>)}
        <td><span className={'dash-chip '+(row.tone||'plain')}>{text(row.status)}</span></td></tr>;})}</tbody></table></div>;
}

export default function BiometricStatus({section,open,grant,month,site,kind,refresh}:{section:Section;open:Open;grant:string;month:string;site:string;kind:string;refresh:number}){
  const [picked,setPicked]=useState<{site:string;day:string}>({site:'',day:''});
  const rows=section.rows||[],row=rows.find(one=>one.list?.site===picked.site),name=row?text(row.site):'';
  const days=useList(grant,name?{k:'bioDays',site:picked.site}:null,month,site,kind,refresh);
  const day=useList(grant,name&&picked.day?{k:'bioDay',site:picked.site,day:picked.day}:null,month,site,kind,refresh);
  /* A site opens Step 2 and a date Step 3, here on the page; anything else opens the side panel. */
  const pick:Open=spec=>{
    if(spec.k==='bioDays'&&spec.site)setPicked({site:spec.site,day:''});
    else if(spec.k==='bioDay'&&spec.site&&spec.day)setPicked({site:spec.site,day:spec.day});
    else open(spec);
  };
  const shown=picked.day.split('-').reverse().join('-'),detail=day.data?.detail;
  return <section className="dash-card dash-full bio">
    <h2>{section.title}</h2>
    <Part section={{type:'tiles',items:section.items}} open={open}/>
    <StepSection step={1} title="Biometric status · Sites" list="biometric-status-sites" note={`One line per site${section.period?', '+section.period:''}. Press a site for its days.`}>
      <BoardTable section={{...section,type:'table'}} open={pick}/>
    </StepSection>
    {section.note&&<p className="dash-note">{section.note}</p>}
    {name&&<StepSection key={picked.site} step={2} title={`${name} · Days`} list="biometric-status-days" note="One line per date: what is done and what is holding the lock. Press a date for its files and changes.">
      {days.error?<p role="alert" className="error">{days.error}</p>:!days.data?<p role="status">Reading…</p>:<Days rows={days.data.rows as Line[]} picked={picked.day} pick={pick}/>}
      <p className="bio-key"><span><i className="bio-tick y">✓</i>done</span><span><i className="bio-tick w">…</i>part done or waiting</span><span><i className="bio-tick x">✕</i>missing</span><span><i className="bio-tick o">–</i>nothing to do yet</span></p>
    </StepSection>}
    {name&&picked.day&&<StepSection key={picked.site+picked.day} step={3} title={`${name} · ${shown}`} list="biometric-status-day" note="The files that hold this date, the manual sheet, the changes to P* and the lock.">
      {day.error?<p role="alert" className="error">{day.error}</p>:!detail?<p role="status">Reading…</p>:<>
        <p className="bio-state">{(detail.chips||[]).map(chip=><span key={chip.text} className={'dash-chip '+(chip.tone||'plain')}>{chip.text}</span>)}</p>
        <DetailView detail={detail} open={open}/></>}
    </StepSection>}
  </section>;
}
