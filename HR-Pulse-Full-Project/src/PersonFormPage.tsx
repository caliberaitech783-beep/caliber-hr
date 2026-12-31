import {useEffect,useMemo,useRef,useState,type ReactNode} from 'react';
import {ArrowLeft,ChevronLeft,ChevronRight,Users} from 'lucide-react';
import {matchesSmartSearch} from '../server/smart-search.mjs';
import './person-form-page.css';

/* The employee form as a full page, employee wise (asked 29 Dec 2026 with the form in the narrow side panel: "can you make
   this in a full page and redevelop it with a proper preview with a proper employee wise"; shown
   docs/Employee-Form-Full-Page-Preview.html with nine points and a suggested answer each, "Yes, build it"). This file is
   the frame only: the bar with Back and Previous / Next, the employees of the list the form was opened from on the
   left, and the person's name. The form itself is PersonForm (page), put in by Drill of Dashboard.tsx.
   Plain <div>s: the app paints every <aside>, <nav> and <header>. */

/** One employee of the list on the left. missing / status come with the list the page was opened from, when it has them. */
export type Listed={id:string;code:string;name:string;sub:string;missing?:number;status?:string;open:Record<string,string>};
/** A draft saved for the site and not sent yet, with its real progress (31 Dec 2026). filled / total are left out for a draft from before. */
export type DraftInfo={person:string;code:string;name:string;designation?:string;site:string;by:string;at:string;filled?:number;total?:number;missing?:string[]};
export type Mark='draft'|'site'|'correction'|'kept'|'otp'|'back';
/* The list a name was pressed in (Update progress › Step 4), handed to the page that opens next. Emptied once read. */
export const personList:{people:Listed[];title:string;back:string}={people:[],title:'',back:''};

/** The rows of a Dashboard list that open a person, as the page's employees. */
export function listedFrom(rows:Record<string,unknown>[]):Listed[]{
  const seen=new Set<string>(),out:Listed[]=[];
  for(const row of rows){
    const open=row.open as Record<string,string>|undefined;
    if(!open||open.k!=='person'||!open.id||seen.has(open.id))continue;
    seen.add(open.id);
    const lack=row.missing,words=Array.isArray(lack)?lack.map(String):typeof lack==='string'?lack.split(',').map(word=>word.trim()).filter(Boolean):null;
    out.push({id:open.id,code:String(row.code??''),name:String(row.name??''),sub:String(row.designation??''),open,
      ...(words?{missing:words.length===1&&/^nothing/i.test(words[0])?0:words.length}:{}),...(typeof row.status==='string'&&/^(Completed|Partly|Not started)$/.test(row.status)?{status:row.status}:{})});
  }
  return out;
}

const initials=(name:string)=>{const words=name.split(/\s+/).filter(Boolean);return ((words[0]?.[0]||'')+(words.length>1?words[words.length-1][0]:'')).toUpperCase();};
const CHIPS=['All','Missing','Not started','Incomplete','Kept','Waiting OTP','Draft saved','Correction required','Sent back','Ready for approval','Complete'] as const;
const MARK:Record<Mark,[string,string]>={draft:['Draft saved','k'],site:['Waiting Site HR OTP','w'],correction:['Correction required','b'],kept:['Kept','k'],otp:['Waiting RHR OTP','w'],back:['Sent back','b']};
const STATUS:Record<string,string>={Completed:'d',Partly:'p','Not started':'k'};

export default function PersonFormPage({back,where,people,at,marks,counts,drafts,go,close,nextRef,name,sub,chips,children}:{
  back:string;where:string;people:Listed[];at:string;marks:Map<string,Mark>;counts:Map<string,[number,number,boolean]>;drafts?:Map<string,DraftInfo>;go:(one:Listed)=>void;close:()=>void;
  nextRef:{current:Listed|null};name:string;sub:string;chips?:ReactNode;children:ReactNode;
}){
  const [find,setFind]=useState(''),[chip,setChip]=useState<typeof CHIPS[number]>('All'),[listOpen,setListOpen]=useState(false),list=useRef<HTMLDivElement|null>(null);
  /* What is known of each employee: the exact count once their form was opened here, else what the list said. */
  const lackOf=(one:Listed)=>{const count=counts.get(one.id);const saved=drafts?.get(one.id);return count?count[1]-count[0]:saved?.total?saved.total-(saved.filled||0):one.missing;};
  const state=(one:Listed)=>{
    const mark=marks.get(one.id);
    if(mark)return MARK[mark][0];
    if(lackOf(one)===0&&counts.has(one.id))return counts.get(one.id)?.[2]?'Completed':'Ready for approval';
    if(lackOf(one)===0)return 'Check form';
    return one.status==='Not started'&&!counts.has(one.id)?'Not started':'Incomplete';
  };
  const passes=(one:Listed,which:typeof CHIPS[number])=>which==='All'||(which==='Missing'&&(lackOf(one)||0)>0)||(which==='Complete'&&state(one)==='Completed')||(which==='Waiting OTP'&&['site','otp'].includes(marks.get(one.id)||''))||which===state(one);
  const needle=find.trim();
  const shown=useMemo(()=>people.filter(one=>passes(one,chip)&&matchesSmartSearch(needle,one.code,one.name,one.sub)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [people,chip,needle,marks,counts,drafts]);
  const pos=shown.findIndex(one=>one.id===at),many=people.length>1;
  nextRef.current=pos>=0?shown[pos+1]||null:null;
  useEffect(()=>{list.current?.querySelector<HTMLElement>('[aria-current="true"]')?.scrollIntoView?.({block:'nearest'});},[at]);
  return <div className="dash-panel pf-full" data-smart-print="on" role="dialog" aria-modal="true" aria-label={name?`Employee form of ${name}`:'Employee form'}>
    <div className="pf-bar">
      <button type="button" className="pf-back" onClick={close}><ArrowLeft aria-hidden="true"/>Back to {back}</button>
      <span className="pf-where">{where}</span>
      {many&&<span className="pf-nav" role="group" aria-label="Move between employees">
        <button type="button" disabled={pos<=0} onClick={()=>go(shown[pos-1])}><ChevronLeft aria-hidden="true"/>Previous</button>
        <b role="status">{pos<0?`${shown.length} shown`:`Employee ${pos+1} of ${shown.length}`}{shown.length!==people.length?` shown (${people.length} in the list)`:''}</b>
        <button type="button" disabled={pos<0||pos>=shown.length-1} onClick={()=>go(shown[pos+1])}>Next<ChevronRight aria-hidden="true"/></button></span>}
    </div>
    <div className={'pf-cols'+(many?'':' single')}>
      {many&&<div className={'pf-people'+(listOpen?' open':'')} role="group" aria-label="Employees of this list">
        <div className="pf-phead">
          <button type="button" className="pf-toggle" aria-expanded={listOpen} onClick={()=>setListOpen(open=>!open)}><Users aria-hidden="true"/>{listOpen?'Hide the employees':`Show the ${people.length} employees`}</button>
          <input type="search" aria-label="Search the employees" data-smart-search placeholder="Search name or Employee ID…" value={find} onChange={event=>setFind(event.target.value)}/>
          <div className="pf-chips" role="group" aria-label="Which employees">{CHIPS.map(one=><button type="button" key={one} aria-pressed={chip===one} onClick={()=>setChip(one)}>{one}<i>{people.filter(person=>passes(person,one)).length}</i></button>)}</div>
        </div>
        <div className="pf-plist" ref={list}>
          {shown.map(one=>{const saved=drafts?.get(one.id),count=counts.get(one.id)||(saved?.total?[saved.filled||0,saved.total] as const:undefined),lack=lackOf(one),mark=marks.get(one.id);
            return <button type="button" key={one.id} className="pf-pl" aria-current={one.id===at?'true':undefined} onClick={()=>{if(one.id!==at)go(one);setListOpen(false);}}>
              <span className="pf-av" aria-hidden="true">{initials(one.name)}</span>
              <span className="pf-pt"><b>{one.name}</b><small>{[one.code,one.sub].filter(Boolean).join(' · ')}</small>
                <span className="pf-mini">
                  {count?<><i aria-hidden="true"><u className={lack?'':'full'} style={{width:(count[1]?count[0]*100/count[1]:0)+'%'}}/></i><span>filled {count[0]} / {count[1]}</span></>
                    :lack===undefined?null:<span className={lack?'lack':'full'}>{lack?`${lack} missing`:'Nothing missing'}</span>}
                  {mark?<em className={MARK[mark][1]}>{MARK[mark][0]}</em>:<em className={STATUS[state(one)]||'k'}>{state(one)}</em>}
                </span>
                {saved&&mark==='draft'&&<small className="pf-draft">by {saved.by}, {saved.at}{saved.missing?.length?` · missing: ${saved.missing.slice(0,3).join(', ')}${saved.missing.length>3?` +${saved.missing.length-3}`:''}`:''}</small>}</span></button>;})}
          {!shown.length&&<p className="pf-none">Nobody of this list matches.</p>}
        </div>
      </div>}
      <div className="pf-work">
        <div className="pf-who"><span className="dash-avatar" aria-hidden="true">{initials(name)||'…'}</span>
          <div><h3>{name||'Reading…'}</h3>{sub&&<div className="sub">{sub}</div>}{chips&&<div className="chips">{chips}</div>}</div></div>
        {children}
      </div>
    </div>
  </div>;
}
