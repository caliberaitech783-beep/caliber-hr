// A vehicle-trial candidate has no Employee ID yet (owner, 12 Dec 2026): HR Pulse sends the trial form number
// (TF/2026-27/014) until the Directors approve and Site HR fills the joining form. Rows are counted by number, so the
// form number is read as 926000014: nine digits, never an employee number (those have five). HR Pulse reads it the same
// way (mis-employee-sync.mjs trialKey). Wherever an ID is shown, the key is written as the form number again.
export const trialKey=value=>{const match=/^TF\/\d\d(\d\d)-\d\d\/(\d{1,6})$/i.exec(String(value??'').trim());return match?'9'+match[1]+String(Number(match[2])).padStart(6,'0'):'';};
export const trialFormNo=number=>{const match=/^9(\d\d)(\d{6})$/.exec(String(number??''));return match?`TF/20${match[1]}-${String(Number(match[1])+1).padStart(2,'0')}/${String(Number(match[2])).padStart(3,'0')}`:'';};
export const idLabel=(prefix,number)=>trialFormNo(number)||prefix+number;
