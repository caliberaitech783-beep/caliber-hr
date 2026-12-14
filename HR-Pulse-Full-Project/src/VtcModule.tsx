import {useEffect,useRef,useState} from 'react';
import './vtc-batch-module.css';

type VtcView='batches'|'employee-form';

function VtcFrame({title,src}:{title:string;src:string}){
 const frame=useRef<HTMLIFrameElement>(null);
 const [height,setHeight]=useState(900);
 useEffect(()=>{
  const iframe=frame.current;if(!iframe)return;
  let observer:ResizeObserver|undefined;
  const fit=()=>{
   const document=iframe.contentDocument;if(!document)return;
   setHeight(Math.max(window.innerHeight-160,document.documentElement.scrollHeight,document.body.scrollHeight));
   if(typeof ResizeObserver!=='undefined'){
    observer?.disconnect();observer=new ResizeObserver(fit);observer.observe(document.body);observer.observe(document.documentElement);
   }
  };
  iframe.addEventListener('load',fit);if(iframe.contentDocument?.readyState==='complete')fit();
  window.addEventListener('resize',fit);
  return()=>{iframe.removeEventListener('load',fit);window.removeEventListener('resize',fit);observer?.disconnect();};
 },[src]);
 return <iframe ref={frame} title={title} src={src} style={{height}} sandbox="allow-scripts allow-forms allow-modals allow-same-origin allow-downloads"/>;
}

/** VTC Module (owner, 30 Nov 2026: renamed from VTC Batch Module and moved into Employee Master › Leave / OD / Gatepass / VTC):
    the VTC batch planner and the supplied employee VTC / IME form, hosted inside HR Pulse. */
/* onApply (owner, 1 Dec 2026): VTC days reach the roster and salary only as an OD request of Duty type "VTC training",
   approved on the OD route (server vtc-duty.mjs). The planner and the form below are kept in this browser only. */
export default function VtcModule({onApply}:{onApply?:()=>void}={}){
 const [view,setView]=useState<VtcView>('batches');
 return <section className="vtc-batch-module" aria-label="VTC Module">
  <header className="vtc-head">
   <div><p>VTC days count in the attendance roster, the Final Report and Pulse-II's Final Attendance Roster only after an OD request with <b>Duty type: VTC training</b> is finally approved (OD route). A VTC day shows as VTC and is not paid. The batch planner and the employee form below are kept in this browser only.</p></div>
   {onApply&&<button type="button" className="vtc-apply" onClick={onApply}>Apply VTC training (OD form)</button>}
  </header>
  <nav className="vtc-module-options" aria-label="VTC module options">
   <button type="button" className={view==='batches'?'active':''} aria-pressed={view==='batches'} onClick={()=>setView('batches')}>VTC Batch Planner</button>
   <button type="button" className={view==='employee-form'?'active':''} aria-pressed={view==='employee-form'} onClick={()=>setView('employee-form')}>Employee VTC Form</button>
  </nav>
  {view==='batches'?<VtcFrame title="VTC Module" src="./vtc-batch-module.html"/>:<VtcFrame title="Employee VTC Form" src="./employee-vtc-form.html"/>}
 </section>;
}
