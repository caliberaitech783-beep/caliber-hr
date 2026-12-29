import {useEffect,useState} from 'react';

export type ExcelProof={planHash?:string;requestOtp?:boolean;approvalId?:string;otp?:string};
export type ExcelApproval={planHash?:string;approvalId?:string;expires?:string;sentTo?:string[]};

export default function DirectorApproval({preview,busy,stale,submit}:{
  preview:{result:ExcelApproval & {updated:number;added?:number}};
  busy:boolean;stale:boolean;submit:(proof:ExcelProof)=>Promise<ExcelApproval|undefined>;
}){
  const [batch,setBatch]=useState<ExcelApproval>();
  const [otp,setOtp]=useState('');
  const [now,setNow]=useState(Date.now);
  useEffect(()=>{setBatch(undefined);setOtp('');},[preview,stale]);
  useEffect(()=>{
    if(!batch)return;
    const timer=setInterval(()=>setNow(Date.now()),1000);
    return ()=>clearInterval(timer);
  },[batch]);
  const {updated,added=0,planHash}=preview.result;
  const seconds=Math.max(0,Math.ceil((Date.parse(batch?.expires||'')-now)/1000));
  async function request(){
    const result=await submit({requestOtp:true,planHash});
    if(result?.approvalId){setOtp('');setNow(Date.now());setBatch(result);}
  }
  if(!updated)return <button type="button" className="primary" disabled={busy||stale||!added} onClick={()=>void submit({})}>
    Apply 0 updates and {added} {added===1?'addition':'additions'}</button>;
  return <div className="excel-approval">
    <strong>Director OTP · {updated} {updated===1?'update':'updates'}{added?' + '+added+' new':''}</strong>
    <p>One OTP covers this selection. Only the latest request for your login is valid.</p>
    {batch&&!stale&&<>
      <p role="status">Queued for {batch.sentTo?.join(', ')} on Telegram. {seconds?Math.floor(seconds/60)+'m '+seconds%60+'s remaining':'Expired'} · Five attempts maximum.</p>
      <label>Director OTP<input inputMode="numeric" autoComplete="one-time-code" maxLength={6} disabled={busy||!seconds}
        value={otp} onChange={e=>setOtp(e.target.value.replace(/\D/g,''))}/></label>
      <button type="button" className="primary" disabled={busy||!seconds||otp.length!==6}
        onClick={()=>void submit({approvalId:batch.approvalId,planHash:batch.planHash??planHash,otp})}>Verify &amp; apply</button>
    </>}
    <button type="button" className={batch?'':'primary'} disabled={busy||stale} onClick={()=>void request()}>
      {busy?'Please wait…':batch?'Resend Director OTP':'Send Director OTP'}</button>
  </div>;
}
