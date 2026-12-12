/* Security audit, 8 Dec 2026, finding 6. The Directors' OTP for leave, a new employee and a vehicle trial allowed 5 wrong
   tries, but every Resend gave a fresh OTP with the count back at zero and no wait, so the limit did not hold.
   Now, for one approval step: one Resend a minute (as every DAT OTP already has), and the wrong tries are added up
   across resends. After OTP_MAX_WRONG the OTP is closed for that step: a Director approves it directly. */
export const OTP_RESEND_SECONDS=60,OTP_MAX_WRONG=15;
export const OTP_CLOSED='Too many wrong OTPs were entered for this approval. The OTP is closed: a Director must approve it directly.';
const problem=(message,status)=>Object.assign(new Error(message),{status});
/** The wrong tries so far in this round. `old` is the OTP saved before; `sameRound` says it belongs to the same open step. */
export const wrongSoFar=(old,sameRound=true)=>old&&sameRound?Number(old.wrongTotal)||0:0;
/** Before a new OTP is issued. Returns the wrong tries to carry into the new OTP; throws when it may not be issued. */
export function beforeNewOtp(old,sameRound=true,now=Date.now()){
 const wrong=wrongSoFar(old,sameRound);
 if(wrong>=OTP_MAX_WRONG)throw problem(OTP_CLOSED,429);
 const asked=old&&sameRound?Date.parse(old.requestedAt):NaN,wait=Math.ceil(OTP_RESEND_SECONDS-(now-asked)/1000);
 if(wait>0)throw problem(`An OTP was sent less than a minute ago. Wait ${wait} second${wait===1?'':'s'}, then press Resend OTP.`,429);
 return wrong;
}
/** Before an entered OTP is compared. */
export function beforeOtpCheck(old){if(wrongSoFar(old)>=OTP_MAX_WRONG)throw problem(OTP_CLOSED,429);}
