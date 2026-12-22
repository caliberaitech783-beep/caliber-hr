import {useEffect,useRef,useState,type ReactNode} from 'react';
import {createPortal} from 'react-dom';
import './load-timer.css';

/* The loader that says how long a read is taking (owner, 22 Dec 2026, on Final Attendance Roster: "add loader to see
   how much time is taking to load the data", then "also add same loader in salary processing"). The seconds are real:
   counted from the moment the read starts. The bar is the time used out of the longest the page waits, never "work
   done": Pulse-II sends one answer at the end and does not say which part it has reached. Never show a percentage. */

export const SLOW_AFTER=15,LATE_AFTER=40;
const STORE='hrPulse.loadTimes',KEEP=5;

const stored=():Record<string,number[]>=>{try{return JSON.parse(localStorage.getItem(STORE)||'{}')||{};}catch{return {};}};
/** The last five load times of one thing are remembered in this browser only. */
export function noteLoad(key:string,seconds:number){
 if(!key||!Number.isFinite(seconds))return;
 try{const all=stored();all[key]=[...(Array.isArray(all[key])?all[key]:[]),Math.round(seconds*10)/10].slice(-KEEP);localStorage.setItem(STORE,JSON.stringify(all));}catch{/* a browser that keeps nothing shows no usual time */}
}
/** The middle value of the remembered times, or null before the first load. */
export function usualLoad(key:string):number|null{
 const times=(stored()[key]||[]).filter(Number.isFinite).sort((a,b)=>a-b);
 return times.length?times[Math.floor((times.length-1)/2)]:null;
}
export const secondsText=(seconds:number)=>seconds<1?'under 1 s':Math.round(seconds)+' s';
export const loadTone=(seconds:number)=>seconds>LATE_AFTER?'late':seconds>SLOW_AFTER?'slow':'ok';

/** Seconds since `startedAt` (a Date.now() value), counted while the loader is on screen. */
function useSeconds(startedAt:number,stopped:boolean){
 const [now,setNow]=useState(()=>Date.now());
 useEffect(()=>{if(stopped)return;setNow(Date.now());const tick=setInterval(()=>setNow(Date.now()),250);return()=>clearInterval(tick);},[startedAt,stopped]);
 return Math.max(0,(now-startedAt)/1000);
}

type Props={title?:ReactNode;startedAt:number;limit?:number;usualKey?:string;reading?:string[];inline?:boolean;
 /** Set when the read ended without an answer: the loader stops and turns red. */
 failed?:{seconds:number;message:string;onRetry?:()=>void}};

export default function LoadTimer({title,startedAt,limit=60,usualKey='',reading=[],inline=false,failed}:Props){
 const running=useSeconds(startedAt,Boolean(failed)),seconds=failed?failed.seconds:running;
 const usual=usualKey?usualLoad(usualKey):null,tone=failed?'fail':loadTone(seconds);
 const say=failed?failed.message:tone==='late'?`Still working this out. The page waits up to ${limit} s.`:tone==='slow'?'Taking longer than usual.':'Asking for the data.';
 const Box=inline?'span':'div';
 return <Box className={`load-timer is-${tone}${inline?' is-inline':''}`} {...(inline?{}:{role:'status'})}>
  <span className="lt-top">
   {title&&<span className="lt-title">{!failed&&<span className="lt-spin" aria-hidden="true"/>}{title}</span>}
   <span className="lt-time"><span role="timer" aria-label="Time taken so far">{failed?secondsText(seconds):Math.floor(seconds)+' s'}</span>
    {usual!==null&&!failed&&<small> · usually about {secondsText(usual)} here</small>}</span>
  </span>
  <span className="lt-bar" aria-hidden="true"><i style={{width:Math.min(100,seconds/limit*100)+'%'}}/>{usual!==null&&usual<limit&&<u style={{left:usual/limit*100+'%'}}/>}</span>
  <span className="lt-scale" aria-hidden="true"><span>0 s</span><span>{limit} s · the longest it waits</span></span>
  <span className="lt-say">{say}{failed?.onRetry&&<> <button type="button" className="secondary" onClick={failed.onRetry}>Try again</button></>}</span>
  {!failed&&reading.length>0&&<span className="lt-list">{reading.map(item=><span key={item}>{item}</span>)}</span>}
 </Box>;
}

/* For a screen that cannot be changed (the copy of Pulse-II's Salary Processing, src/pulse-salary/mis): every waiting
   line it shows (`selector`) gets the timer inside it, and when the line goes the time it took stays for a while at
   the foot. The screen's own files are not touched.
   The timer is drawn into a box of our own (`box`) that is hung inside the line, never straight into the line: the
   screen's React may empty or reuse that line at any moment, and a node of ours it removed would break the page. */
type Waiting={node:Element;box:HTMLElement;text:string;startedAt:number};
const SHOW_DONE_MS=20000;

export function LoadWatch({selector,limit,children,className,...rest}:{selector:string;limit:number;children:ReactNode;className?:string}&Record<`data-${string}`,string>){
 const box=useRef<HTMLDivElement>(null),live=useRef<Waiting[]>([]);
 const [waiting,setWaiting]=useState<Waiting[]>([]),[done,setDone]=useState<{text:string;seconds:number}|null>(null);
 useEffect(()=>{
  const root=box.current;if(!root)return;
  const scan=()=>{
   const found=[...root.querySelectorAll(selector)],now=Date.now();
   const kept=live.current.filter(w=>found.includes(w.node)),gone=live.current.filter(w=>!found.includes(w.node));
   const added=found.filter(node=>!kept.some(w=>w.node===node)).map(node=>({node,box:document.createElement('span'),text:(node.textContent||'').replace(/[….\s]+$/,''),startedAt:now}));
   // Hung again when the screen emptied the line under it.
   for(const w of [...kept,...added])if(w.box.parentNode!==w.node)w.node.appendChild(w.box);
   if(!gone.length&&!added.length)return;
   for(const w of gone){
    const seconds=(now-w.startedAt)/1000;
    // A line that went because of an error is not a load time worth remembering.
    if(!root.querySelector('[role="alert"]'))noteLoad(w.text,seconds);
    setDone({text:w.text,seconds});
   }
   live.current=[...kept,...added];setWaiting(live.current);
  };
  scan();
  const watch=new MutationObserver(scan);watch.observe(root,{childList:true,subtree:true});
  return()=>watch.disconnect();
 },[selector]);
 useEffect(()=>{if(!done)return;const hide=setTimeout(()=>setDone(null),SHOW_DONE_MS);return()=>clearTimeout(hide);},[done]);
 return <div ref={box} className={className} {...rest}>
  {children}
  {waiting.map(w=>createPortal(<LoadTimer inline startedAt={w.startedAt} limit={limit} usualKey={w.text}/>,w.box))}
  {done&&<p className="load-took" role="status"><span>{done.text}: took {secondsText(done.seconds)}</span><button type="button" aria-label="Hide" onClick={()=>setDone(null)}>×</button></p>}
 </div>;
}
