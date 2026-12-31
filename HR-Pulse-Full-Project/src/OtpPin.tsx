import {useEffect,useRef,type ReactNode} from 'react';
import './otp-pin.css';

/* The two waiting lists always in view on HR Analytics (owner, 31 Dec 2026: "bank updation OTP visible properly like the
   updation form … make this both freezed means it should be not be hidden anytime … so that the HRs can see it clearly";
   shown Waiting-OTP-Frozen-Preview.html with five suggestions, "Yes, build it"). Both boxes stand at the top of the page,
   above Serial No. 1, and stay under the top bar while the page moves: full size at the top, one line each once scrolled.
   The same day, seeing them live: "make it freezzed but inside driver master details". They stand at the top of Serial No. 1
   while it is open, and stay as long as it is on the screen (a sticky block never leaves the box it is in).
   Plain <div>s (never <header>, <aside>, <nav>: the theme paints those). */

export type OtpTile={key:string;label:string;short:string;n:number|null;tone?:string;pressed?:boolean;press:()=>void};
export function OtpBox({icon,title,sub,total,tiles,acts,failed,onAgain,busy=false,press,pressed}:{icon:ReactNode;title:string;sub:string;total:number|null;tiles:OtpTile[];acts:ReactNode;failed:boolean;onAgain:()=>void;busy?:boolean;press:()=>void;pressed?:boolean}){
  return <div className="ow-box" role="group" aria-label={title}>
    <div className="ow-head">
      <button type="button" className="ow-title" disabled={busy||total===null} aria-expanded={pressed} title="Show all employees" onClick={press}>{icon}<b>{title}</b>
        <span className={'dash-chip '+(total===null?'bad':total?'warn':'good')}>{total===null?'not read':total?total.toLocaleString('en-IN'):'0 · nothing waiting'}</span></button>
      <small>{sub}</small><div className="ow-acts">{failed&&<button type="button" className="ow-again" onClick={onAgain}>Read again</button>}{total!==null&&acts}</div>
    </div>
    {failed&&<p className="ow-fail" role="alert">{total===null?'The waiting list could not be read just now.':'Could not be read again just now: these are the earlier figures.'}</p>}
    {total!==null&&<div className="ow-tiles" role="group" aria-label={title+', in figures'}>{tiles.map(one=>{const n=one.n===null?'…':one.n.toLocaleString('en-IN');
      return <button type="button" key={one.key} disabled={busy} title={one.label} aria-label={`${one.n===null?'Not read yet:':n} ${one.label}`} aria-pressed={one.pressed} className={one.n&&one.tone||undefined} onClick={one.press}>
        <strong>{n}</strong><span className="ow-long">{one.label}</span><span className="ow-short">{one.short}</span></button>;})}</div>}
  </div>;
}

const barHeight=()=>document.querySelector('.workspace-header')?.getBoundingClientRect().height||0;
/** Brings the page back to the boxes at full size, so a list opened from them starts right below them. */
export function showBoxes(){
  const mark=document.querySelector('.ow-mark');if(!mark)return;
  const top=mark.getBoundingClientRect().top-barHeight();
  if(top>=0)return;
  // The list opens above what was being read: the browser would hold that part still and push the list out of view.
  const root=document.documentElement;root.style.setProperty('overflow-anchor','none');
  window.scrollTo(0,window.scrollY+top);
  window.setTimeout(()=>root.style.removeProperty('overflow-anchor'),400);
}

export default function OtpPin({children}:{children:ReactNode}){
  const mark=useRef<HTMLDivElement>(null),pin=useRef<HTMLDivElement>(null),gap=useRef<HTMLDivElement>(null);
  /* The block is made small only after the page has moved by the height it loses, and that height is kept by the gap under it
     (not by a margin: the block would then leave the screen that much before the end of Serial No. 1):
     the page below never jumps. The classes are set here, not by React, because both heights have to be measured. */
  useEffect(()=>{
    const node=pin.current,at=mark.current,rest=gap.current,root=document.documentElement;if(!node||!at||!rest)return;
    let full=0,small=0,width=0,bar=0;
    const fold=()=>{const on=full>small&&at.getBoundingClientRect().top-bar<small-full;
      node.classList.toggle('small',on);rest.style.height=on?full-small+'px':'';};
    const measure=()=>{
      bar=barHeight();width=node.offsetWidth;node.style.top=bar+'px';rest.style.height='';
      node.classList.remove('small');full=node.offsetHeight;node.classList.add('small');small=node.offsetHeight;fold();
      // A step or a list brought to the top of the page stops under the boxes, not behind them.
      root.style.scrollPaddingTop=small?small+'px':'';
    };
    measure();
    const watch=typeof ResizeObserver==='function'?new ResizeObserver(()=>{if(node.offsetWidth!==width||barHeight()!==bar)measure();}):null;
    watch?.observe(node);const header=document.querySelector('.workspace-header');if(header)watch?.observe(header);
    // Another figure, a note or a box that came: the heights are measured again (attributes are ours, so they are not watched).
    const words=new MutationObserver(measure);words.observe(node,{childList:true,subtree:true,characterData:true});
    window.addEventListener('scroll',fold,{passive:true});window.addEventListener('resize',measure);
    return()=>{watch?.disconnect();words.disconnect();window.removeEventListener('scroll',fold);window.removeEventListener('resize',measure);root.style.scrollPaddingTop='';};
  },[]);
  return <><div ref={mark} className="ow-mark"/><div ref={pin} className="ow-pin">{children}</div><div ref={gap}/></>;
}
