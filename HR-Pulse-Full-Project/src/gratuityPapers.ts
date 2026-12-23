import type {Claim,Nomination,Person} from './Gratuity';

/* The three A4 papers of Payroll Management › Gratuity (owner, 23 Dec 2026): Form F (nomination), the claim with its
   calculation and approvals, and Form L (notice of payment). Plain HTML, printed from the browser's print window. */
const COMPANY='Caliber Mining and Logistics Limited';
const esc=(value:unknown)=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]||c);
const dmy=(value:string)=>/^\d{4}-\d{2}-\d{2}/.test(value||'')?`${value.slice(8,10)}-${value.slice(5,7)}-${value.slice(0,4)}`:'';
const rupees=(value:number)=>'Rs. '+Number(value||0).toLocaleString('en-IN',{maximumFractionDigits:2});
const when=(value:string)=>value?new Date(value).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}):'';
const STEP:Record<string,string>={OFFICE_HR:'Office HR',RHR:'RHR',DIRECTOR:'Director'};
const CSS=`@page{size:A4;margin:14mm}*{box-sizing:border-box}body{font-family:Arial,Helvetica,sans-serif;font-size:12px;color:#111;margin:0}
h1{font-size:16px;text-align:center;margin:0 0 2px}h2{font-size:13px;text-align:center;margin:0 0 12px;font-weight:normal}h3{font-size:12.5px;margin:14px 0 6px}
table{width:100%;border-collapse:collapse;margin:6px 0}th,td{border:1px solid #444;padding:5px 7px;text-align:left;vertical-align:top}th{background:#eee}
.r{text-align:right}.k{width:34%;background:#f6f6f6}.sign{display:flex;justify-content:space-between;gap:20px;margin-top:46px}.sign div{flex:1;border-top:1px solid #444;padding-top:4px;text-align:center}
p{margin:6px 0;line-height:1.5}.small{font-size:10.5px;color:#444}`;
const rows=(pairs:[string,unknown][])=>`<table>${pairs.map(([k,v])=>`<tr><td class="k">${esc(k)}</td><td>${esc(v)}</td></tr>`).join('')}</table>`;
const head=(title:string,sub:string)=>`<h1>${esc(COMPANY)}</h1><h2>${esc(title)}<br><span class="small">${esc(sub)}</span></h2>`;

/** Opens the print window; returns a message when the browser blocked it. */
export function printPaper(title:string,body:string){
 const w=window.open('','_blank');
 if(!w)return 'The print window was blocked by the browser. Allow pop-ups for HR Pulse.';
 w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>${CSS}</style></head><body>${body}</body></html>`);
 w.document.close();w.onload=()=>{w.focus();w.print();};
 return '';
}

export function formFPaper(person:Person,nomination:Nomination){
 return `${head("FORM 'F' – Nomination","Payment of Gratuity Act, 1972")}
 <p>I, <b>${esc(person.name)}</b> (Employee ID ${esc(person.employeeId)}), hereby nominate the person(s) mentioned below to receive the gratuity payable after my death, as also the gratuity standing to my credit in the event of my death before that amount has become payable or, having become payable, has not been paid, and direct that the said amount of gratuity shall be paid in the proportion indicated against the name(s) of the nominee(s).</p>
 <table><tr><th>Sr.</th><th>Name of the nominee</th><th>Relationship</th><th>Date of birth</th><th>Address</th><th class="r">Share of gratuity</th></tr>
 ${nomination.nominees.map((n,i)=>`<tr><td>${i+1}</td><td>${esc(n.name)}</td><td>${esc(n.relation)}</td><td>${dmy(n.dob)}</td><td>${esc(n.address)}</td><td class="r">${esc(n.share)}%</td></tr>`).join('')}</table>
 <h3>Statement</h3>
 ${rows([['Name of the employee',person.name],['Employee ID',person.employeeId],['Department',person.department],['Post held',person.designation],['Site / office',person.site],['Date of appointment',dmy(person.joiningDate)]])}
 <p>Date of nomination: ${dmy(nomination.nominatedOn)}</p>
 <div class="sign"><div>Signature / thumb impression of the employee</div><div>Witness 1: ${esc(nomination.witness1)}</div><div>Witness 2: ${esc(nomination.witness2)}</div></div>
 <div class="sign"><div>Certificate by the employer: the particulars are verified and recorded.</div><div>Signature of the employer / authorised officer, with date</div></div>
 <p class="small">Recorded in HR Pulse by ${esc(nomination.savedBy)} on ${when(nomination.savedAt)}.</p>`;
}

const calcRows=(claim:Claim):[string,unknown][]=>[['Date of joining',dmy(claim.joiningDate)],['Last working day',dmy(claim.lastDay)],['Reason for leaving',claim.reason],
 ['Service',`${claim.service}${claim.breakDays?` (${claim.breakDays} days not counted)`:''}`],['Completed years for gratuity',claim.years],
 ['Last drawn Basic a month',`${rupees(claim.basic)}${claim.basicReason?` (${claim.basicReason})`:claim.basicNote?` (${claim.basicNote})`:''}`],
 ['Calculation',`${rupees(claim.basic)} × 15 ÷ 26 × ${claim.years} = ${rupees(claim.worked)}`],
 ...(claim.forfeited?[[claim.reason,claim.amount>0?`Forfeited; ${rupees(claim.amount)} released by the Director`:'Forfeited'] as [string,unknown]]:[]),['Gratuity payable',rupees(claim.amount)]];

export function claimPaper(claim:Claim){
 const trail=claim.approval?.trail||[];
 return `${head('Gratuity claim',`${claim.no} · ${claim.statusText}`)}
 ${rows([['Name of the employee',claim.name],['Employee ID',claim.employeeId],['Designation',claim.designation],['Department',claim.department],['Site / office',claim.site],['Salary scheme',claim.scheme]])}
 <h3>Calculation</h3>${rows(calcRows(claim))}
 ${claim.toCheck?'<p>To check: 4 years and 240 days or more, less than 5 years. Paid only on the Director’s word.</p>':''}
 ${claim.forfeited?`<p>${esc(claim.reason)}: forfeited unless a Director releases a part or all with a written reason.</p>`:''}
 ${rows([['Paid to',claim.payee],['Remarks',claim.remarks],...(claim.status==='PAID'?[['Paid on',`${dmy(claim.paidOn)} · ${claim.paidRef}`] as [string,unknown]]:[])])}
 <h3>Approvals</h3>
 <table><tr><th>Step</th><th>Decision</th><th>By</th><th>Date and time</th><th>Remark</th></tr>
 ${trail.map(t=>`<tr><td>${esc(STEP[t.step]||t.step)}</td><td>${esc(t.action)}${t.release!==undefined?` · released ${rupees(t.release)}`:''}</td><td>${esc(t.by)}</td><td>${when(t.at)}</td><td>${esc(t.remark||'')}</td></tr>`).join('')||'<tr><td colspan="5">Not sent for approval yet.</td></tr>'}</table>
 <div class="sign"><div>Prepared by (HR)</div><div>Regional HR</div><div>Director</div></div>`;
}

export function formLPaper(claim:Claim){
 return `${head("FORM 'L' – Notice for payment of gratuity","Payment of Gratuity Act, 1972")}
 <p>To<br><b>${esc(claim.payee==='The employee'?claim.name:`${claim.payee} of ${claim.name}`)}</b><br>Employee ID ${esc(claim.employeeId)} · ${esc(claim.site)}</p>
 <p>You are hereby informed that the claim for payment of gratuity (${esc(claim.no)}) is found admissible, and the amount payable is <b>${rupees(claim.amount)}</b>, worked out as below.</p>
 ${rows([['Name of the employee',claim.name],['Post held',claim.designation],...calcRows(claim)])}
 <p>${claim.status==='PAID'?`The amount was paid on ${dmy(claim.paidOn)} (${esc(claim.paidRef)}).`:'The amount will be paid to the bank account on record, with the full and final settlement.'}</p>
 <div class="sign"><div>Place and date</div><div>Signature of the employer / authorised officer</div></div>`;
}
