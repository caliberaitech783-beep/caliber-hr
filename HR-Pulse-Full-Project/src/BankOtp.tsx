/* The OTP box of one list of bank accounts (server/bank-accounts.mjs): one OTP of the RHR for every employee in the list. Shared by the
   waiting list and an employee's Bank accounts window. It holds only what was typed for this list: emptied after every try. */
import {useState} from 'react';
import {KeyRound,RefreshCw} from 'lucide-react';

export type OtpList={id:string;sentTo:string[];count:number;expires:string;at:string;triesLeft:number;requestedBy:string;mine:boolean};
const clock=(iso:string)=>new Date(iso).toLocaleTimeString('en-IN',{hour:'2-digit',minute:'2-digit',timeZone:'Asia/Kolkata'});
export default function BankOtp({batch,busy,onVerify,onResend,onCancel}:{batch:OtpList;busy:boolean;onVerify:(otp:string)=>Promise<void>;onResend:()=>Promise<void>;onCancel:()=>Promise<void>}){
  const [otp,setOtp]=useState('');
  const run=async(action:Promise<void>)=>{setOtp('');await action;};
  return <div className="ba-otp" role="group" aria-label={`OTP of ${batch.sentTo.join(' / ')}`}>
    <b><KeyRound aria-hidden="true"/>One OTP of RHR {batch.sentTo.join(' / ')} for {batch.count.toLocaleString('en-IN')} {batch.count===1?'employee':'employees'}</b>
    <p className="ba-quiet">Sent on Telegram on {batch.at}, asked by {batch.requestedBy}. Valid till {clock(batch.expires)}. {batch.triesLeft<5?`${batch.triesLeft} ${batch.triesLeft===1?'attempt':'attempts'} left.`:''}</p>
    {batch.mine?<div className="ba-row">
      <input aria-label="OTP" inputMode="numeric" autoComplete="off" name={'bank-otp-'+batch.id} maxLength={6} placeholder="6 digits" value={otp} disabled={busy} onChange={event=>setOtp(event.target.value.replace(/\D/g,''))}/>
      <button type="button" className="ba-go" disabled={busy||otp.length!==6} onClick={()=>void run(onVerify(otp))}>{busy?'Please wait…':`Verify and save ${batch.count.toLocaleString('en-IN')}`}</button>
      <button type="button" disabled={busy} onClick={()=>void run(onResend())}><RefreshCw aria-hidden="true"/>Send the OTP again</button>
      <button type="button" disabled={busy} onClick={()=>void run(onCancel())}>Cancel this request</button>
    </div>:<p className="ba-quiet">Only the person who asked, or the RHR, enters it.</p>}
  </div>;
}
