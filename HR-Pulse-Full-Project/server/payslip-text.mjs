/** Payslip text shared by the payslip page (src/Payslip.tsx) and the payslip PDF (payslip-pdf.mjs), so both say the same. */
const MONTHS=['January','February','March','April','May','June','July','August','September','October','November','December'];
export const monthName=month=>MONTHS[Number(month.slice(5))-1]+' '+month.slice(0,4);
export const amount=n=>Number(n||0).toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2});
/** 10 characters as two groups of five: 7KQ2M-9XD4P. */
export const showCode=code=>code.slice(0,5)+'-'+code.slice(5);

const ONES=['','one','two','three','four','five','six','seven','eight','nine','ten','eleven','twelve','thirteen','fourteen','fifteen','sixteen','seventeen','eighteen','nineteen'];
const TENS=['','','twenty','thirty','forty','fifty','sixty','seventy','eighty','ninety'];
const two=n=>n<20?ONES[n]:TENS[Math.floor(n/10)]+(n%10?'-'+ONES[n%10]:'');
const three=n=>[n>=100?ONES[Math.floor(n/100)]+' hundred':'',n%100?two(n%100):''].filter(Boolean).join(' ');
/** Indian numbering: crore, lakh, thousand. "Rupees twenty-two thousand two hundred twenty only". */
export function rupeesInWords(value){
  const whole=Math.floor(value),paise=Math.round((value-whole)*100);
  const parts=[[Math.floor(whole/10000000),'crore'],[Math.floor(whole/100000)%100,'lakh'],[Math.floor(whole/1000)%100,'thousand']];
  const words=[...parts.filter(([n])=>n).map(([n,unit])=>(n>=100?three(n):two(n))+' '+unit),three(whole%1000)].filter(Boolean).join(' ')||'zero';
  return 'Rupees '+words+(paise?' and '+two(paise)+' paise':'')+' only';
}

/** What a phone shows when the payslip's QR is scanned: plain text, so no website is needed to read it. */
export function slipQrText(slip){
  return ['Caliber Mining & Logistics Ltd. payslip','Ref '+slip.ref,slip.employee.code+' · '+slip.employee.name,
    monthName(slip.month)+' · Net pay ₹'+amount(slip.net),'Code '+showCode(slip.verifyCode||''),'Verify: Caliber HR › Payroll › Verify a payslip'].join('\n');
}
