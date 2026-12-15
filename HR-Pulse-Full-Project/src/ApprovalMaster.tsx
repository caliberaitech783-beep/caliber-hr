import {useState} from 'react';
import HierarchyMaster from './HierarchyMaster';
import TransferFlowMaster from './TransferFlowMaster';
import LoanFlowMaster from './LoanFlowMaster';
import TelegramHierarchy from './TelegramHierarchy';
import './approvalMaster.css';

export default function ApprovalMaster({grant}:{grant:string}){
 const[tab,setTab]=useState('Trial Hierarchy');
 const[missing,setMissing]=useState(0);
 return <>
  <div className="module-tabs am-tabs" aria-label="Approval Hierarchy setup">
   {['Trial Hierarchy','Leave','OD','Gate Pass','Employee Transfer','Loan'].map(name=><button key={name} type="button" className={tab===name?'selected':''} aria-pressed={tab===name} onClick={()=>setTab(name)}>{name}{name==='Trial Hierarchy'&&missing>0&&<span className="am-pill warn" aria-hidden="true">{missing}</span>}</button>)}
  </div>
  {tab==='Trial Hierarchy'&&<HierarchyMaster grant={grant} onMissing={setMissing}/>}
  {tab==='Leave'&&<section aria-label="Leave approval hierarchy"><h2>Leave Approval Flow</h2><TelegramHierarchy key="leave" grant={grant} leaveOnly/></section>}
  {tab==='OD'&&<section aria-label="OD approval hierarchy"><h2>OD Approval Flow</h2><TelegramHierarchy key="od" grant={grant} leaveOnly kind="od"/></section>}
  {tab==='Gate Pass'&&<TelegramHierarchy key="gate" grant={grant} leaveOnly kind="gate"/>}
  {tab==='Employee Transfer'&&<TransferFlowMaster grant={grant}/>}
  {tab==='Loan'&&<LoanFlowMaster grant={grant}/>}
 </>;
}
