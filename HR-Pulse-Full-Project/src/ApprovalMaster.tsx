import {useState} from 'react';
import HierarchyMaster from './HierarchyMaster';
import TransferFlowMaster from './TransferFlowMaster';
import {TrialRecipients} from './TrialForm';
import TelegramHierarchy from './TelegramHierarchy';
import CmllBotConnections from './CmllBotConnections';
import RectificationOtpMaster from './RectificationOtpMaster';

export default function ApprovalMaster({grant}:{grant:string}){
 const[tab,setTab]=useState('Trial Hierarchy');
 return <>
  <div className="module-tabs" aria-label="Approval Master setup">
   {['Trial Hierarchy','Leave','OD','Gate Pass','Employee Transfer','Trial Form','Rectification OTP','CMLLHRBOT'].map(name=><button key={name} type="button" className={tab===name?'selected':''} aria-pressed={tab===name} onClick={()=>setTab(name)}>{name}</button>)}
  </div>
  {tab==='Trial Hierarchy'&&<HierarchyMaster grant={grant}/>}
  {tab==='Leave'&&<section aria-label="Leave approval hierarchy"><h2>Leave Approval Flow</h2><TelegramHierarchy key="leave" grant={grant} leaveOnly/></section>}
  {tab==='OD'&&<section aria-label="OD approval hierarchy"><h2>OD Approval Flow</h2><TelegramHierarchy key="od" grant={grant} leaveOnly kind="od"/></section>}
  {tab==='Gate Pass'&&<TelegramHierarchy key="gate" grant={grant} leaveOnly kind="gate"/>}
  {tab==='Employee Transfer'&&<TransferFlowMaster grant={grant}/>}
  {tab==='CMLLHRBOT'&&<CmllBotConnections grant={grant}/>}
  {tab==='Rectification OTP'&&<RectificationOtpMaster grant={grant}/>}
  {tab==='Trial Form'&&<section className="data-card" aria-label="Trial form Telegram recipients"><h2>Trial Form – Telegram recipients</h2><p className="help-text">CMLLHRBOT delivers each approval to the next person assigned in Trial Hierarchy. The extra recipients below receive the final “Cleared to join” message.</p><TrialRecipients stage="part1"/><TrialRecipients stage="result"/></section>}
 </>;
}
