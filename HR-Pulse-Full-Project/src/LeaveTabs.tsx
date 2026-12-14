/* Leave / OD / Gatepass / VTC tabs (owner, 12 Dec 2026, with a screen of the loose row of buttons: "rebuild this also
   proper"): one bar, each kind of request named with its form and approvals side by side. */
import {Briefcase,CalendarCheck,CalendarDays,DoorOpen,GraduationCap,Info} from 'lucide-react';
import './leaveTabs.css';

type Props={tab:string;select:(tab:string)=>void;canApprove:boolean;focus?:'od'|'gate';vtc?:boolean};

export default function LeaveTabs({tab,select,canApprove,focus,vtc=false}:Props){
  const review=(id:string,label:string):[string,string][]=>canApprove?[[id,label]]:[];
  const groups=[
    {name:'Leave',Icon:CalendarDays,show:!focus,tabs:[['leave','Employee Leave Form'],...review('review','Approve / reject')]},
    {name:'On duty',Icon:Briefcase,show:!focus||focus==='od',tabs:[['od','OD Form'],...review('od-review','OD approvals')]},
    {name:'Gate pass',Icon:DoorOpen,show:!focus||focus==='gate',tabs:[['gate','Gate Pass'],...review('gate-review','Gate pass approvals')]},
    {name:'Comp off',Icon:CalendarCheck,show:!focus,tabs:[['coff','C-Off']]},
    {name:'Training',Icon:GraduationCap,show:vtc&&!focus,tabs:[['vtc','VTC Module']]},
  ].filter(group=>group.show);
  return <>
    <div className="leave-nav" aria-label="Leave forms">{groups.map(({name,Icon,tabs})=><div key={name} className={'leave-nav-group'+(tabs.some(([id])=>id===tab)?' current':'')} role="group" aria-label={name}>
      <span className="leave-nav-name"><Icon aria-hidden="true"/>{name}</span>
      <div>{tabs.map(([id,label])=><button type="button" key={id} className={tab===id?'selected':''} aria-pressed={tab===id} onClick={()=>select(id)}>{label}</button>)}</div>
    </div>)}</div>
    {tab==='leave'&&<p className="leave-nav-note"><Info aria-hidden="true"/>Save a draft, then submit it for approval. Days include weekends and holidays; a half day counts as 0.5 day.</p>}
  </>;
}
