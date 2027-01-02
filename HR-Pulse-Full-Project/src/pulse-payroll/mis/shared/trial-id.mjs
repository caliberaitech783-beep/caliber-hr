// A vehicle-trial candidate has no Employee ID yet (owner, 12 Dec 2026): HR Pulse sends the trial form number
// (TF/2026-27/014) until the Directors approve and Site HR fills the joining form. Rows are counted by number, so the
// form number is read as 926000014: nine digits, never an employee number (those have five). HR Pulse reads it the same
// way (mis-employee-sync.mjs trialKey). Wherever an ID is shown, the key is written as the form number again.
export const trialKey=value=>{const match=/^TF\/\d\d(\d\d)-\d\d\/(\d{1,6})$/i.exec(String(value??'').trim());return match?'9'+match[1]+String(Number(match[2])).padStart(6,'0'):'';};
export const trialFormNo=number=>{const match=/^9(\d\d)(\d{6})$/.exec(String(number??''));return match?`TF/20${match[1]}-${String(Number(match[1])+1).padStart(2,'0')}/${String(Number(match[2])).padStart(3,'0')}`:'';};
export const idLabel=(prefix,number)=>trialFormNo(number)||prefix+number;

// What a driver may write on a card, or a person type, instead of the whole form number (owner, 12 Dec 2026):
// TF-14 (also TF14, TF 14, TF/14). The scan also gives the whole number with its marks taken out (TF202627014).
// The answer is the form numbers it can stand for, the likelier first: the short form means the financial year
// (April to March) of the card's date, today's in India with none, and else the year before. [] = not such a number.
const formNoOf=(year,serial)=>trialFormNo(trialKey('TF/'+year+'-'+String((year+1)%100).padStart(2,'0')+'/'+serial));
export function trialWritten(value,date=''){
 const text=String(value??'').trim().toUpperCase().replace(/[\s\/_.-]/g,'');
 const whole=/^TF(20\d\d)(\d\d)(\d{3,6})$/.exec(text);
 if(whole)return Number(whole[2])===(Number(whole[1])+1)%100?[formNoOf(Number(whole[1]),whole[3])]:[];
 const short=/^TF(\d{1,4})$/.exec(text);
 if(!short||!Number(short[1]))return [];
 const day=/^\d{4}-\d{2}-\d{2}/.test(String(date))?String(date):new Date(Date.now()+19800000).toISOString();
 const year=Number(day.slice(0,4))-(Number(day.slice(5,7))<4?1:0);
 return [formNoOf(year,short[1]),formNoOf(year-1,short[1])];
}
