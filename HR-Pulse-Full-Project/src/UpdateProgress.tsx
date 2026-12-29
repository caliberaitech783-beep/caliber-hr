import {Fragment,useState,type ReactNode} from 'react';
import {X} from 'lucide-react';
import type {ListSpec} from './Dashboard';
import {say,useReport} from './DriverMaster';
import {SortableHeader,useTableSort} from './sorting/SortableHeader';
import {StepSection} from './steps/StepSection';
import {listedFrom,personList} from './PersonFormPage';

/* Serial No. 1 › Update progress (owner, 21 Dec 2026, with Pulse-II's "Completed in 6, 12 and 24 hours" board: "if i click
   … at imported from excel count site wise i want 1st image type brief info who has updated what has updated"; shown
   docs/Updated-In-Software-Progress-Preview.html with eight points, "build it"). A step report under table A, opened by
   an Excel import in HR figure: Step 1 the sites, best first; Step 2 the logins of the site pressed; Step 3 the site's
   categories, total, done and balance; Step 4 the employees of the login or of the figure pressed. The server
   (driver-master.mjs, tab=update-progress) sends the names of the boxes changed, never a value. */
/* 29 Dec 2026 (owner: "the 100% completed form should appear in different columns, and the another who are only partially
   filled but got approved … in different column"; Serial-1-Complete-Split-Preview.html, "Yes, build it"): complete = approved
   by the RHR's OTP with nothing mandatory missing; approvedPartly = approved, details still missing; pct = the 100% complete
   share (the rank and Good / Average / Slow go by it); approvedPct = the Done % of before. */
type Site={site:string;todo:number;done:number;complete:number;approvedPartly:number;approvedPct:number;balance:number;partly:number;pct:number;now:string[];last:string;lastAt:string;lastBy:string;lastCode:string;lastName:string};
type User={by:string;completed:number;full:number;approvedPartly:number;partly:number;boxes:number;saves:number;employees:number;last:string;lastAt:string;now:boolean;top:string[]};
type Person={code:string;name:string;designation:string;changed:string[];missing:string[];at:string;by:string;status:string;empStatus?:string;open:ListSpec};
type Category={category:string;group:string;todo:number;done:number;complete:number;approvedPartly:number;balance:number;partly:number;pct:number};
type Show='balance'|'done'|'all'|'complete'|'partly';
type Progress={asOf:string;read:boolean;place:string;by:string;cat?:string;show?:Show;sites:Site[];users:User[];people:Person[];categories?:Category[]};
type Open=(spec:ListSpec)=>void;

const toneOf=(pct:number)=>pct>=75?['good','Good']:pct>=40?['warn','Average']:['bad','Slow'];
const STATUS:Record<string,string>={'100% complete':'good','Approved, partly filled':'warn',Partly:'warn','Not started':'plain'};
/** Box names as chips; the commas between them are for Smart Print and are not seen on the screen. */
const Boxes=({list,tone,none}:{list:string[];tone:string;none:string})=>list.length?<>{list.map((box,index)=><Fragment key={box}>{index>0&&<span className="up-sep">, </span>}<span className={'up-box '+tone}>{box}</span></Fragment>)}</>:<span className="dash-zero">{none}</span>;
const sum=<T,>(rows:T[],of:(row:T)=>number)=>rows.reduce((total,row)=>total+of(row),0);

function Sites({rows,picked,pick}:{rows:Site[];picked:string;pick:(site:string)=>void}){
  const rank=new Map(rows.map((row,index)=>[row.site,index+1]));
  const {sorted,sort,onSort}=useTableSort(rows,(row,key)=>key==='rank'?rank.get(row.site):key==='now'?row.now.length:key==='last'?row.lastAt:key==='lastName'?row.lastName:(row as unknown as Record<string,unknown>)[key]);
  const head=(label:string,key:string,num=false)=><SortableHeader label={label} sortKey={key} sort={sort} onSort={onSort} className={num?'num':undefined}/>;
  const todo=sum(rows,row=>row.todo),done=sum(rows,row=>row.done),complete=sum(rows,row=>row.complete);
  return <div className="dash-scroll"><table className="dash-table dm-table up-table">
    <thead><tr>{head('Rank','rank')}{head('Site','site')}{head('Working now','now')}{head('Last action','last')}{head('Last worked by','lastBy')}{head('Last employee updated','lastName')}{head('To update','todo',true)}
      {head('100% complete','complete',true)}{head('Approved, partly filled','approvedPartly',true)}{head('Balance','balance',true)}{head('Balance: partly filled','partly',true)}{head('Complete %','pct',true)}{head('Approved %','approvedPct',true)}{head('Status','pct')}</tr></thead>
    <tbody>{sorted.map(row=>{const [tone,word]=toneOf(row.pct);
      return <tr key={row.site} className={'step-line'+(row.site===picked?' step-picked':'')} onClick={()=>pick(row.site)}>
        <td><span className={'up-rank '+tone}>{rank.get(row.site)}</span></td>
        <td><button type="button" className="step-open" title="Click to see who has updated at this site" onClick={event=>{event.stopPropagation();pick(row.site);}}><strong>{row.site}</strong></button></td>
        <td>{row.now.length?<><b>{row.now.length}</b> · {row.now.join(', ')}</>:<span className="dash-zero">Nobody</span>}</td>
        <td>{row.last||<span className="dash-zero">No save yet</span>}</td>
        <td className="up-by">{row.lastBy||<span className="dash-zero">—</span>}</td>
        <td>{row.lastCode||row.lastName?[row.lastCode,row.lastName].filter(Boolean).join(' · '):<span className="dash-zero">—</span>}</td>
        <td className="num">{say(row.todo)}</td><td className="num up-done">{say(row.complete)}</td><td className="num up-part">{say(row.approvedPartly)}</td><td className="num">{say(row.balance)}</td><td className="num">{say(row.partly)}</td>
        <td className="num"><span className="up-bar" aria-hidden="true"><i style={{width:row.pct+'%'}}/></span><b>{row.pct}%</b></td><td className="num">{row.approvedPct}%</td>
        <td><span className={'dash-chip '+tone}>{word}</span></td></tr>;})}</tbody>
    <tfoot><tr><td/><td>Total</td><td/><td/><td/><td/><td className="num">{say(todo)}</td><td className="num up-done">{say(complete)}</td><td className="num up-part">{say(done-complete)}</td><td className="num">{say(todo-done)}</td><td className="num">{say(sum(rows,row=>row.partly))}</td><td className="num">{todo?Math.round(complete*100/todo):0}%</td><td className="num">{todo?Math.round(done*100/todo):0}%</td><td/></tr></tfoot>
  </table></div>;
}

function Users({rows,picked,pick}:{rows:User[];picked:string;pick:(by:string)=>void}){
  const {sorted,sort,onSort}=useTableSort(rows,(row,key)=>key==='last'?row.lastAt:key==='top'?row.top.join(', '):(row as unknown as Record<string,unknown>)[key]);
  const head=(label:string,key:string,num=false)=><SortableHeader label={label} sortKey={key} sort={sort} onSort={onSort} className={num?'num':undefined}/>;
  return <div className="dash-scroll"><table className="dash-table dm-table up-table">
    <thead><tr><th className="num">Sr.</th>{head('Updated by','by')}{head('100% complete','full',true)}{head('Approved, partly filled','approvedPartly',true)}{head('Partly filled (not approved)','partly',true)}{head('Boxes filled','boxes',true)}{head('Forms saved','saves',true)}{head('Last action','last')}{head('Most filled boxes','top')}</tr></thead>
    <tbody>{sorted.map((row,index)=><tr key={row.by} className={'step-line'+(row.by===picked?' step-picked':'')} onClick={()=>pick(row.by)}>
      <td className="num">{index+1}</td>
      <td><button type="button" className="step-open" title="Click for the employees this login updated" onClick={event=>{event.stopPropagation();pick(row.by);}}><strong>{row.by}</strong></button>{row.now&&<span className="dash-chip good up-now">working now</span>}</td>
      <td className="num up-done">{say(row.full)}</td><td className="num up-part">{say(row.approvedPartly)}</td><td className="num">{say(row.partly)}</td><td className="num">{say(row.boxes)}</td><td className="num">{say(row.saves)}</td><td>{row.last}</td>
      <td><Boxes list={row.top} tone="plain" none="—"/></td></tr>)}</tbody>
    <tfoot><tr><td/><td>Total</td><td className="num up-done">{say(sum(rows,row=>row.full))}</td><td className="num up-part">{say(sum(rows,row=>row.approvedPartly))}</td><td className="num">{say(sum(rows,row=>row.partly))}</td><td className="num">{say(sum(rows,row=>row.boxes))}</td><td className="num">{say(sum(rows,row=>row.saves))}</td><td/><td/></tr></tfoot>
  </table></div>;
}

/* A name opens the employee's form as a full page (PersonFormPage.tsx) with these employees, in the order shown, on its left. */
function People({rows,open,title}:{rows:Person[];open:Open;title:string}){
  const {sorted,sort,onSort}=useTableSort(rows,(row,key)=>key==='changed'||key==='missing'?row[key].join(', '):(row as unknown as Record<string,unknown>)[key]);
  const head=(label:string,key:string)=><SortableHeader label={label} sortKey={key} sort={sort} onSort={onSort}/>;
  return <div className="dash-scroll"><table className="dash-table dm-table up-table">
    <thead><tr><th className="num">Sr.</th>{head('Employee code','code')}{head('Name','name')}{head('Designation','designation')}{head('What was updated','changed')}{head('Still missing','missing')}{head('Last updated','at')}{head('Counted under','by')}{head('Status','status')}{head('Employee status','empStatus')}</tr></thead>
    <tbody>{sorted.map((row,index)=><tr key={row.code+index}>
      <td className="num">{index+1}</td><td>{row.code}</td>
      <td><button type="button" className="dash-link" title="Click for the person's card and form" onClick={()=>{personList.people=listedFrom(sorted as unknown as Record<string,unknown>[]);personList.title=title;personList.back='Step 4';open(row.open);}}>{row.name}</button></td>
      <td>{row.designation}</td><td><Boxes list={row.changed} tone="good" none="Nothing yet"/></td><td><Boxes list={row.missing} tone="warn" none="Nothing"/></td>
      <td>{row.at||'—'}</td><td>{row.by||'—'}</td><td><span className={'dash-chip '+(STATUS[row.status]||'plain')}>{row.status}</span></td>
      {/* Automatic (26 Dec 2026): Working, Leave from the 31st day absent, Inactive from 90. Shown only. */}
      <td><span className={'dash-chip '+(/^Inactive/.test(row.empStatus||'')?'bad':/^Leave/.test(row.empStatus||'')?'warn':/^Working/.test(row.empStatus||'')?'good':'plain')}>{row.empStatus||'Not read'}</span></td></tr>)}</tbody>
  </table></div>;
}

/* Step 3 (owner, 23 Dec 2026, with the employee list on his screen: "step no 3 should be category wise total, done and
   balance, it is missing"): the site's categories; each figure lists those names in Step 4. */
function Categories({rows,cat,show,pick}:{rows:Category[];cat:string;show:Show|'';pick:(cat:string,show:Show)=>void}){
  const {sorted,sort,onSort}=useTableSort(rows,(row,key)=>(row as unknown as Record<string,unknown>)[key]);
  const head=(label:string,key:string,num=false)=><SortableHeader label={label} sortKey={key} sort={sort} onSort={onSort} className={num?'num':undefined}/>;
  const figure=(row:Category|null,n:number,which:Show,label:string)=>{
    const on=(row?row.category:'')===cat&&show===which;
    return n?<button type="button" className={'dash-link'+(on?' up-on':'')} aria-pressed={on} aria-label={`${label}: ${row?row.category:'all categories'}, ${n}`} onClick={()=>pick(row?row.category:'',which)}>{say(n)}</button>:<span className="dash-zero">0</span>;};
  const total={todo:sum(rows,row=>row.todo),done:sum(rows,row=>row.done),complete:sum(rows,row=>row.complete),balance:sum(rows,row=>row.balance),partly:sum(rows,row=>row.partly)};
  return <div className="dash-scroll"><table className="dash-table dm-table up-table">
    <thead><tr><th className="num">Sr.</th>{head('Category','category')}{head('Total','todo',true)}{head('100% complete','complete',true)}{head('Approved, partly filled','approvedPartly',true)}{head('Balance','balance',true)}{head('Balance: partly filled','partly',true)}{head('Complete %','pct',true)}</tr></thead>
    <tbody>{sorted.map((row,index)=>{const [tone]=toneOf(row.pct);return <tr key={row.category} className={row.category===cat?'step-picked':undefined}>
      <td className="num">{index+1}</td><td><strong>{row.category}</strong></td>
      <td className="num">{figure(row,row.todo,'all','Total')}</td><td className="num">{figure(row,row.complete,'complete','100% complete')}</td><td className="num">{figure(row,row.approvedPartly,'partly','Approved, partly filled')}</td><td className="num">{figure(row,row.balance,'balance','Balance')}</td>
      <td className="num">{say(row.partly)}</td><td className="num"><span className={'dash-chip '+tone}>{row.pct}%</span></td></tr>;})}</tbody>
    <tfoot><tr><td/><td><strong>Total</strong></td><td className="num">{figure(null,total.todo,'all','Total')}</td><td className="num">{figure(null,total.complete,'complete','100% complete')}</td><td className="num">{figure(null,total.done-total.complete,'partly','Approved, partly filled')}</td>
      <td className="num">{figure(null,total.balance,'balance','Balance')}</td><td className="num">{say(total.partly)}</td><td className="num">{total.todo?Math.round(total.complete*100/total.todo):0}%</td></tr></tfoot>
  </table></div>;
}

/* A site's figure opens on Step 3, the site's categories (owner, 23 Dec 2026: "upon clicking 800 it is taking to step 4
   and not step 3"); Steps 1 and 2 stand above it, and a figure of Step 3 opens the names in Step 4. */
/* 29 Dec 2026: Step 1 is always open under table A (no onClose then), and `after` (Waiting for OTP) stands right under Step 1,
   with Steps 2 to 4 below it. */
export default function UpdateProgress({grant,refresh,spec,open,onClose,after}:{grant:string;refresh:number;spec:ListSpec;open:Open;onClose?:()=>void;after?:ReactNode}){
  const [place,setPlace]=useState(String(spec.place||'')),[by,setBy]=useState(''),[day,setDay]=useState(''),[cat,setCat]=useState(''),[show,setShow]=useState<Show>('balance');
  const ask=new URLSearchParams({tab:'update-progress',drivers:String(spec.drivers||''),group:String(spec.group||''),category:String(spec.category||''),place,by,day,...(by==='*'?{cat,show}:{})});
  const {data,error,busy}=useReport<Progress>(grant,'dashboard?'+ask,refresh);
  const whom=[spec.category||spec.group||(spec.drivers==='yes'?'Drivers':spec.drivers==='no'?'Not drivers':'All employees')].join('');
  const site=data?.sites?.find(row=>row.site===place),here=Boolean(data&&site&&data.place===place),all=by==='*',listed=here&&Boolean(by)&&data!.by===by;
  const days=<span className="dm-pick up-days" role="group" aria-label="Which days">{([['','All days'],['today','Today']] as const).map(([value,label])=><button key={label} type="button" aria-pressed={day===value} onClick={()=>setDay(value)}>{label}</button>)}</span>;
  return <div className="up" role="region" aria-label="Update progress">
    <div className="up-head"><h4>Update progress · {whom}<small role="status">{busy?'Reading…':data?`as on ${data.asOf}`:''}</small></h4>
      {onClose&&<button type="button" className="up-close" title="Back to all employees" onClick={onClose}><X aria-hidden="true"/>Close</button>}</div>
    {error&&<p role="alert" className="error">{error}</p>}
    {data&&!data.read&&<p className="dash-not-read">Who updated what could not be read from the Audit Trail just now. Press Refresh in a minute.</p>}
    {!data?.read&&after}
    {data?.read&&<>
      <StepSection step={1} title={'All sites · update progress · '+whom} list="update-progress-sites" note="One line per site, best first by Complete %. To update = everybody who came from Excel. 100% complete = approved by the RHR's OTP and nothing mandatory missing. Approved, partly filled = approved by the OTP, mandatory details still missing. Balance = still under Excel import in HR; Balance: partly filled = some boxes saved, no OTP yet. Approved % counts both approved columns. Press a site to see who has updated.">
        {data.sites.length?<Sites rows={data.sites} picked={place} pick={one=>{setPlace(one);setBy('');setCat('');setShow('balance');}}/>:<p className="dash-empty">Nobody of this kind was imported from Excel.</p>}
      </StepSection>
      {after}
      {place&&(here?<StepSection key={place} step={2} title={`${place} · who has updated`} list="update-progress-logins"
          note={<>{say(site!.complete)} of {say(site!.todo)} 100% complete · {say(site!.approvedPartly)} approved, partly filled · {say(site!.partly)} partly filled, not approved · {say(site!.balance)} still under Excel import in HR. Press a login for its employees. {days}</>}>
          {data.users.length?<Users rows={data.users} picked={by} pick={one=>{setBy(one);setCat('');}}/>:<p className="dash-empty">{day?'Nobody has saved an employee of this site today.':'Nobody has saved an employee of this site in the software yet.'}</p>}
          <p className="up-balance">Balance: {site!.balance?<button type="button" className="dash-link" onClick={()=>{setBy('*');setCat('');setShow('balance');}}>{say(site!.balance)} employees still under Excel import in HR</button>:'nobody is left under Excel import in HR'}{site!.balance>0&&<span> (the names, what was updated and what is still missing)</span>}</p>
        </StepSection>
        :!busy&&<p className="dash-empty">Nobody of this kind at {place} was imported from Excel.</p>)}
      {here&&<StepSection key={place+'|cat'} step={3} title={`${place} · category-wise total, done and balance`} list="update-progress-categories"
        note="Total = everybody of the category who came from Excel. 100% complete = approved by the RHR's OTP and nothing mandatory missing. Approved, partly filled = approved, mandatory details still missing. Balance = still under Excel import in HR. Press a figure for the names in Step 4.">
        {data.categories?.length?<Categories rows={data.categories} cat={all?cat:''} show={all?show:''} pick={(one,which)=>{setBy('*');setCat(one);setShow(which);}}/>:<p className="dash-empty">No category to show.</p>}
      </StepSection>}
      {listed&&<StepSection key={place+'|'+by+'|'+cat+'|'+show} step={4} title={`${place}${all&&cat?' · '+cat:''} · ${all?{balance:'still under Excel import in HR (balance)',done:'done: moved to Excel to MIS HR updated',complete:'100% complete',partly:'approved, partly filled',all:'everybody from Excel (total)'}[show]:'updated by '+by}`} list="update-progress-employees"
        note={<>{say(data.people.length)} employee{data.people.length===1?'':'s'}{all?'':day?' saved by this login today':' saved by this login'}. Only the names of the boxes, never what was typed in them. A name opens the person's card and form.{!all&&<> {days}</>}</>}>
        {data.people.length?<People rows={data.people} open={open} title={`Update progress › Step 4 · ${place}${all&&cat?' · '+cat:''}`}/>:<p className="dash-empty">{all?'Nobody here.':'This login saved nobody of this site '+(day?'today.':'yet.')}</p>}
      </StepSection>}
    </>}
  </div>;
}
