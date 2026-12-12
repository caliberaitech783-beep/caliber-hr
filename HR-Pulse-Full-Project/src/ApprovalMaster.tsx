import {useState} from 'react';
import HierarchyMaster from './HierarchyMaster';
import TransferFlowMaster from './TransferFlowMaster';
import {TrialRecipients} from './TrialForm';
import TelegramHierarchy from './TelegramHierarchy';
import CmllBotConnections from './CmllBotConnections';
import RectificationOtpMaster from './RectificationOtpMaster';
import './approvalMaster.css';

export default function ApprovalMaster({grant}:{grant:string}){
 const[tab,setTab]=useState('Trial Hierarchy');
 const[missing,setMissing]=useState(0),[trialStage,setTrialStage]=useState<'result'|'part1'>('result');
 return <>
  <div className="module-tabs am-tabs" aria-label="Approval Master setup">
   {['Trial Hierarchy','Leave','OD','Gate Pass','Employee Transfer','Trial Form','Rectification OTP','CMLLHRBOT'].map(name=><button key={name} type="button" className={tab===name?'selected':''} aria-pressed={tab===name} onClick={()=>setTab(name)}>{name}{name==='Trial Hierarchy'&&missing>0&&<span className="am-pill warn" aria-hidden="true">{missing}</span>}</button>)}
  </div>
  {tab==='Trial Hierarchy'&&<HierarchyMaster grant={grant} onMissing={setMissing}/>}
  {tab==='Leave'&&<section aria-label="Leave approval hierarchy"><h2>Leave Approval Flow</h2><TelegramHierarchy key="leave" grant={grant} leaveOnly/></section>}
  {tab==='OD'&&<section aria-label="OD approval hierarchy"><h2>OD Approval Flow</h2><TelegramHierarchy key="od" grant={grant} leaveOnly kind="od"/></section>}
  {tab==='Gate Pass'&&<TelegramHierarchy key="gate" grant={grant} leaveOnly kind="gate"/>}
  {tab==='Employee Transfer'&&<TransferFlowMaster grant={grant}/>}
  {tab==='CMLLHRBOT'&&<CmllBotConnections grant={grant}/>}
  {tab==='Rectification OTP'&&<RectificationOtpMaster grant={grant}/>}
  {tab==='Trial Form'&&<section className="data-card" aria-label="Trial form Telegram recipients">
   <div className="am-bar"><div><h2>Trial Form – Telegram recipients</h2></div><div><div className="am-seg" role="group" aria-label="Recipient list"><button type="button" aria-pressed={trialStage==='result'} onClick={()=>setTrialStage('result')}>Cleared to join</button><button type="button" aria-pressed={trialStage==='part1'} onClick={()=>setTrialStage('part1')}>Part 1</button></div></div></div>
   <p className="help-text">CMLLHRBOT delivers each approval to the next person assigned in Trial Hierarchy. The extra recipients here receive the final “Cleared to join” message.</p>
   <TrialRecipients key={trialStage} stage={trialStage}/>
  </section>}
 </>;
}
