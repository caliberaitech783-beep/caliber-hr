import assert from 'node:assert/strict';
import test from 'node:test';
import {bulkFinalize,bulkOne,bankOnRecord,BULK_PAGE} from './payroll.mjs';
import {zipFiles,crc32} from './zip.mjs';
import {attendanceDays,nonHpcPhRule,calculatePayroll,messForMonth,trainingForMonth,readPaidTraining,checkSignature,employerCost,maskAccount,maskPan,payroll,readAttendance,signSlip,slipRef,statutoryDetails,verificationCode,yearStart,yearToDate,OT_PAID,setOtPaid} from './payroll.mjs';

const KEY='k'.repeat(40);
const issued={ref:'PSL/2026-11/CMLL00000',verifyCode:'7KQ2M9XD4P',month:'2026-11',paidDays:28,days:30,gross:24100,withheld:1880,net:22220,issuedAt:'2026-11-29T05:12:00Z',
  employee:{code:'CMLL00000',name:'Sample Employee'},earnings:{basic:14000,hra:5600},deductions:{pf:1680,pt:200}};
test('digital signature: HMAC of what the slip pays, any change shows, no key means unsigned',()=>{
  const signature=signSlip(issued,KEY);
  assert.match(signature,/^[0-9a-f]{64}$/);
  assert.equal(signSlip({...issued,earnings:{hra:5600,basic:14000}},KEY),signature,'key order does not matter');
  assert.equal(checkSignature({...issued,signature},KEY),'valid');
  assert.equal(checkSignature({...issued,net:32220,signature},KEY),'changed');
  assert.equal(checkSignature({...issued,employee:{code:'CMLL00000',name:'Other Person'},signature},KEY),'changed');
  assert.equal(checkSignature({...issued,signature},'x'.repeat(40)),'changed','another key does not verify');
  assert.equal(checkSignature(issued,KEY),'unsigned');
  assert.equal(checkSignature({...issued,signature},''),'unchecked');
  assert.equal(signSlip(issued,'short'),null,'a key under 32 characters is not used');
});
test('send to Site HR: PAN-locked PDFs to the site HR Manager in messages of ten; no PAN is not sent',async()=>{
  const slips=Array.from({length:12},(_,i)=>({slip:{...issued,ref:'PSL/2026-11/CMLL'+i,employee:{code:'CMLL'+i,name:'Person '+i}},pan:i===3?'':'pqrst5678z'}));
  const queued=[],audits=[];
  const db={query:async(sql,params)=>{
    if(sql.includes("kind='sites'"))return {rows:params[0]==='s1'?[{id:'s1',code:'WCL-MAJRI',name:'Majri OC'}]:[]};
    if(sql.includes('joiningHierarchies'))return {rows:[{data:{steps:[{label:'HR Manager',approvers:['SiteHR1',' sitehr1 ']},{label:'Project Manager',approvers:['pm']}]}}]};
    if(sql.includes('FROM hr_payroll_period'))return {rows:slips};
    if(sql.includes('INSERT INTO hr_telegram_files'))return {rows:[{id:queued.length}]};
    if(sql.includes('INSERT INTO hr_telegram_outbox')){queued.push({key:params[0],actor:params[1],message:params[2],bot:params[3],files:JSON.parse(params[5]||'[]')});return {rows:[]};}
    if(sql.includes('hr_audit')){audits.push(params);return {rows:[]};}
    throw new Error('unexpected '+sql);
  }};
  const profile={actor:'payroll.head',name:'Payroll Head',permissions:{hrDesktopAccess:['Payroll Management']}};
  const out=await payroll(db,profile,'POST',new URLSearchParams(),{action:'sendSlips',site:'s1',month:'2026-11'});
  assert.deepEqual({...out,noPan:out.noPan},{site:'Majri OC',month:'2026-11',sent:11,parts:2,to:['sitehr1'],noPan:['CMLL3 Person 3']});
  assert.equal(queued.length,2);
  assert.deepEqual(queued.map(q=>[q.actor,q.bot,q.files.length]),[['sitehr1','mt',10],['sitehr1','mt',1]]);
  assert.match(queued[0].message,/Majri OC · November 2026 \(part 1 of 2\)/);
  assert.match(queued[0].message,/Not sent, no valid PAN in the joining record \(1\): CMLL3 Person 3/);
  assert.doesNotMatch(queued[1].message,/Not sent/);
  assert.doesNotMatch(queued.map(q=>q.message).join(),/PQRST5678Z/i,'the PAN is never in the message');
  assert.equal(audits.length,1);
  await assert.rejects(payroll(db,profile,'POST',new URLSearchParams(),{action:'sendSlips',site:'s2',month:'2026-11'}),{status:403});
  await assert.rejects(payroll(db,profile,'POST',new URLSearchParams(),{action:'sendSlips',site:'s1',month:'2026-13'}),/payroll month/);
});

test('payslip verification: random 10-character code, checked by reference and code within the login sites',async()=>{
  const codes=new Set(Array.from({length:200},verificationCode));
  assert.equal(codes.size,200);
  for(const c of codes) assert.match(c,/^[A-HJKMNP-Z2-9]{10}$/);
  assert.equal(slipRef('2026-11','CMLL00000'),'PSL/2026-11/CMLL00000');
  const slip={month:'2026-11',employee:{name:'Sample Employee',code:'CMLL00000'},paidDays:28,gross:24100,net:22220,verifyCode:'7KQ2M9XD4P',issuedAt:'2026-11-29T05:12:00Z'};
  const asked=[];
  const db={query:async(sql,params)=>{asked.push({sql,params});return {rows:sql.includes('hr_payroll_period')&&params[2]==='7KQ2M9XD4P'?[{slip}]:[]};}};
  // A login with no Pulse site limit has every site: siteIds answers null, which the query passes on as $1.
  const profile={permissions:{hrDesktopAccess:['Payroll Management']}};
  const verify=(ref,code)=>payroll(db,profile,'GET',new URLSearchParams({verify:ref,code}),{}).catch(e=>({error:e.message}));
  const ok=await verify('psl/2026-11/cmll00000','7kq2m-9xd4p');
  assert.deepEqual(ok,{valid:true,ref:'PSL/2026-11/CMLL00000',name:'Sample Employee',code:'CMLL00000',month:'2026-11',paidDays:28,gross:24100,net:22220,issuedAt:'2026-11-29T05:12:00Z',signature:'unsigned'});
  const q=asked.find(a=>a.sql.includes('hr_payroll_period'));
  assert.match(q.sql,/data->>'siteId'=ANY\(\$1\)/);
  assert.deepEqual(q.params.slice(1),['2026-11','7KQ2M9XD4P']);
  assert.deepEqual(await verify('PSL/2026-11/CMLL00000','7KQ2M9XD4Q'),{valid:false});
  assert.deepEqual(await verify('PSL/2026-11/CMLL99999','7KQ2M9XD4P'),{valid:false},'the code of another employee does not verify');
  assert.match((await verify('2026-11','7KQ2M9XD4P')).error,/payslip reference/);
  // Month + Employee ID typed another way (CMPL = CMLL = leading zeros) finds the same slip; another month does not.
  const numbered={...slip,employee:{name:'Sample Employee',code:'CMLL01234'}};
  const db2={query:async(sql,params)=>({rows:sql.includes('hr_payroll_period')&&params[1]==='2026-11'&&params[2]==='7KQ2M9XD4P'?[{slip:numbered}]:[]})};
  const verify2=(ref,code)=>payroll(db2,profile,'GET',new URLSearchParams({verify:ref,code}),{});
  for(const typed of ['CMLL01234','CMPL1234','1234','cmll 1234']) assert.equal((await verify2('PSL/2026-11/'+typed,'7KQ2M9XD4P')).ref,'PSL/2026-11/CMLL01234',typed);
  assert.deepEqual(await verify2('PSL/2026-10/CMLL01234','7KQ2M9XD4P'),{valid:false});
  assert.deepEqual(await verify2('PSL/2026-11/CMLL1235','7KQ2M9XD4P'),{valid:false});
});

test('payslip statutory details: PAN and account are masked, bank falls back to the Employee Master line',()=>{
  assert.equal(maskPan('abcpx1234k'),'ABCPX****K');
  assert.equal(maskPan('12345'),'Not valid');
  assert.equal(maskPan(''),'');
  assert.equal(maskAccount('0012 3456 4521'),'XXXX4521');
  assert.equal(maskAccount('123'),'123');
  const office={'UAN':'101234567845','PF Account No':'MH/NAG/0012345/123','PAN No.':'ABCPX1234K','Bank Name':'SBI','Bank Account No':'00123454521','IFSC Code':'sbin0001234','Joining Date *':'2022-03-12'};
  assert.deepEqual(statutoryDetails(office),{uan:'101234567845',pfNo:'MH/NAG/0012345/123',esicNo:'',pan:'ABCPX****K',bank:'SBI',account:'XXXX4521',ifsc:'SBIN0001234',joiningDate:'2022-03-12'});
  const s=statutoryDetails({'UAN No.':'1'},{joiningDate:'2023-01-05T00:00:00Z'},{bankName:'HDFC',accountNo:'99887766',ifscCode:'HDFC0000001'});
  assert.equal(s.uan,'1');assert.equal(s.bank,'HDFC');assert.equal(s.account,'XXXX7766');assert.equal(s.joiningDate,'2023-01-05');
  assert.equal(JSON.stringify(statutoryDetails(office)).includes('1234K'),false,'the full PAN never leaves the server');
});
test('employer cost: matching PF, ESIC 3.25% only when the employee pays ESIC, gratuity 4.81% of earned basic',()=>{
  const slip={gross:24100,earnings:{basic:14000},deductions:{pf:1680,esic:0}};
  assert.deepEqual(employerCost(slip),{pf:1680,esic:0,gratuity:673.4,ctc:26453.4});
  assert.equal(employerCost({...slip,deductions:{pf:1680,esic:106}}).esic,784);
});
test('year to date runs April to March and adds this month to the finalized slips before it',()=>{
  assert.equal(yearStart('2026-11'),'2026-04');
  assert.equal(yearStart('2027-02'),'2026-04');
  assert.equal(yearStart('2026-04'),'2026-04');
  const month=net=>({gross:24100,net,deductions:{pf:1680,pt:200,tds:0,esic:0}});
  assert.deepEqual(yearToDate('2026-11',[month(22220),month(22220)],month(22220)),{from:'2026-04',to:'2026-11',months:3,gross:72300,net:66660,pf:5040,esic:0,pt:600,tds:0});
});

test('payslip attendance: one code per day of the month from the Final Report, counted and paid',()=>{
  const rows=[{day:'2026-11-01',status:'WO'},{day:'2026-11-02',status:'P'},{day:'2026-11-03',status:'P*'},{day:'2026-11-04',status:'HD'},
    {day:'2026-11-05',status:'PL'},{day:'2026-11-06',status:'OD'},{day:'2026-11-07',status:'PH'},{day:'2026-11-08',status:'A'},{day:'2026-11-09',status:'MP'},
    {day:'2026-11-10',status:'DO'},{day:'2026-11-10',status:'P'}];
  const a=attendanceDays('2026-11',rows);
  assert.equal(a.days.length,30);
  assert.deepEqual(a.days.slice(0,3),[{date:'2026-11-01',code:'WO'},{date:'2026-11-02',code:'P'},{date:'2026-11-03',code:'P*'}]);
  assert.equal(a.days[9].code,'DO','the first row of a day counts');
  assert.equal(a.days[10].code,'','a day not locked has no code');
  assert.deepEqual(a.counts,{present:2,half:1,leave:1,unpaidLeave:0,od:1,vtc:0,ph:1,wo:1,absent:2,check:1,notLocked:20});
  const unpaid=attendanceDays('2026-11',[{day:'2026-11-01',status:'PL'},{day:'2026-11-02',status:'L'}]);
  assert.deepEqual([unpaid.counts.leave,unpaid.counts.unpaidLeave,unpaid.paidDays],[1,1,1],'PL is paid leave, L (not approved / unpaid type) is not paid');
  const vtc=attendanceDays('2026-11',[{day:'2026-11-01',status:'VTC'},{day:'2026-11-02',status:'OD'}]);
  assert.deepEqual([vtc.counts.vtc,vtc.counts.od,vtc.paidDays],[1,1,1],'a VTC training day is counted and not paid');
  assert.equal(a.paidDays,6.5);
  assert.equal(a.locked,10);
  assert.equal(attendanceDays('2028-02',[]).days.length,29);
});
test('payslip attendance is read by employee number, CMPL and CMLL alike, and never for a code that is not a number',async()=>{
  const asked=[];
  const db={query:async(sql,params)=>{asked.push({sql,params});return {rows:[{day:'2026-11-02',status:'P'}]};}};
  const a=await readAttendance(db,'CMPL00812','2026-11');
  assert.equal(a.counts.present,1);
  assert.deepEqual(asked[0].params,['812','2026-11-01','2026-11-30']);
  assert.match(asked[0].sql,/FROM hr_dat_final/);
  assert.match(asked[0].sql,/hr_employee_number\(employee_code\)=\$1/);
  assert.equal(await readAttendance(db,'CMLL6665/1A','2026-11'),null);
  assert.equal(asked.length,1);
});

const salary={basic:30000,hra:12000,fixedAllowance:3000};
test('monthly pay prorates fixed components and applies each adjustment once (with OT on)',t=>{
  setOtPaid(true);t.after(()=>setOtPaid(false));
  const result=calculatePayroll(salary,{
    paidDays:15,hours:2.5,hourlyRate:123.45,allowance:200,deduction:75,
    bonus:500,incentive:100,pf:1800,esic:50,pt:200,tds:100
  },'2026-11');
  assert.deepEqual(result.earnings,{basic:15000,hra:6000,fixedAllowance:1500,allowance:200,overtime:308.63,bonus:500,incentive:100});
  assert.equal(result.gross,23608.63);
  assert.equal(result.withheld,2225);
  assert.equal(result.net,21383.63);
});
test('OT is not calculated for now: no Overtime line, hours saved before are not paid',()=>{
  assert.equal(OT_PAID,false);
  const result=calculatePayroll(salary,{paidDays:15,hours:2.5,hourlyRate:123.45,allowance:200,bonus:500,incentive:100},'2026-11');
  assert.deepEqual(result.earnings,{basic:15000,hra:6000,fixedAllowance:1500,allowance:200,bonus:500,incentive:100});
  assert.equal(result.gross,23300);
  assert.ok(!('overtime' in result.earnings));
});
test('month length, half-days and zero paid days',()=>{
  assert.equal(calculatePayroll(salary,{},'2028-02').paidDays,29);
  assert.equal(calculatePayroll(salary,{paidDays:14.5},'2028-02').gross,22500);
  assert.equal(calculatePayroll(salary,{paidDays:0},'2028-02').gross,0);
  // A worked public holiday is paid twice: 28 days of February plus one PH worked = 29 paid days.
  assert.equal(calculatePayroll(salary,{paidDays:29},'2026-02').paidDays,29);
  for(const paidDays of [57,-1,0.25,NaN]) assert.throws(()=>calculatePayroll(salary,{paidDays},'2026-02'));
});
test('payroll rejects unauthorized menu access before reading employees',async()=>{
  await assert.rejects(payroll(null,{permissions:{hrDesktopAccess:['Employee Directory']}},'GET',new URLSearchParams(),{}),{status:403});
});


// Paid Training Master in payroll (owner, 1 Dec 2026: "add the paid training amount to payroll").
test('paid training: only the days inside the month are paid, at each form\'s rate',()=>{
  const t=trainingForMonth('2026-11',[
    {id:'a',type:'Induction',from:'2026-10-28',to:'2026-11-03',rate:500},     // 3 days in November
    {id:'b',type:'Refresher',from:'2026-11-29',to:'2026-12-02',rate:333.33},  // 2 days in November
    {id:'c',type:'Safety',from:'2026-12-01',to:'2026-12-02',rate:500}]);      // none
  assert.deepEqual(t.lines.map(l=>[l.id,l.from,l.to,l.days,l.amount]),[['a','2026-11-01','2026-11-03',3,1500],['b','2026-11-29','2026-11-30',2,666.66]]);
  assert.deepEqual([t.amount,t.days],[2166.66,5]);
  assert.deepEqual(trainingForMonth('2026-11',[]),{amount:0,days:0,lines:[]});
});
test('paid training is an earning of its own, and a month without it is exactly as before',()=>{
  const without=calculatePayroll(salary,{paidDays:30},'2026-11');
  assert.equal('paidTraining' in without.earnings,false);
  assert.deepEqual(calculatePayroll(salary,{paidDays:30},'2026-11',0),without);
  const withTraining=calculatePayroll(salary,{paidDays:30,pf:1800},'2026-11',2166.66);
  assert.equal(withTraining.earnings.paidTraining,2166.66);
  assert.equal(withTraining.gross,round2(without.gross+2166.66));
  assert.equal(withTraining.net,round2(without.gross+2166.66-1800));
});
const round2=n=>Math.round(n*100)/100;
test('paid training is read by employee number, cancelled forms left out, and never fails payroll before the table exists',async()=>{
  const asked=[];
  const db={query:async(sql,params)=>{asked.push({sql,params});return {rows:[{id:'a',type:'Induction',from:'2026-11-02',to:'2026-11-06',rate:450}]};}};
  assert.equal((await readPaidTraining(db,'CMPL0812','2026-11')).amount,2250);
  assert.deepEqual(asked[0].params,['812','2026-11-01','2026-11-30']);
  assert.match(asked[0].sql,/FROM hr_paid_trainings WHERE employee_number=\$1 AND cancelled_at IS NULL AND from_date<=\$3::date AND to_date>=\$2::date/);
  assert.equal((await readPaidTraining(db,'CMLL6665/1A','2026-11')).amount,0);
  assert.equal(asked.length,1);
  const missing={query:async()=>{throw Object.assign(new Error('relation does not exist'),{code:'42P01'});}};
  assert.equal((await readPaidTraining(missing,'CMLL812','2026-11')).amount,0);
  await assert.rejects(readPaidTraining({query:async()=>{throw new Error('connection lost');}},'CMLL812','2026-11'),/connection lost/);
});
function payrollDb({slip=null,inputs={statutoryReviewed:true,paidDays:30},office={},messMaster=null}={}){
  const writes=[];
  const db={query:async(sql,params)=>{
    if(/FROM hr_records e/.test(sql)) return {rows:[{id:'e1',name:'DRIVER ONE',code:'CMLL812',status:'ACTIVE',site:'Majri OB',designation:'TIPPER DRIVER',department:'',office,joining_date:'2026-01-01'}]};
    if(/FROM hr_salary_structure/.test(sql)) return {rows:[{month:'2026-01',amounts:salary,reason:''}]};
    if(/SELECT \* FROM hr_payroll_period/.test(sql)) return {rows:[{inputs,version:2,slip}]};
    if(/FROM hr_paid_trainings/.test(sql)) return {rows:[{id:'a',type:'New vehicle / equipment',from:'2026-11-25',to:'2026-11-29',rate:500}]};
    if(/FROM hr_mess_master/.test(sql)) return {rows:messMaster?[messMaster]:[]};
    if(/^\s*INSERT/.test(sql)) writes.push({sql,params});
    return {rows:[]};
  }};
  return {db,writes};
}
const payrollAdmin={actor:'payroll-head',permissions:{hrDesktopAccess:['Payroll Management']}};
test('the payroll preview adds the month\'s paid training, and finalizing keeps it in the slip',async()=>{
  const {db}=payrollDb();
  const shown=await payroll(db,payrollAdmin,'GET',new URLSearchParams('employee=e1&month=2026-11'),{});
  assert.equal(shown.preview.earnings.paidTraining,2500);
  assert.equal(shown.preview.gross,47500);
  assert.equal(shown.paidTraining.lines[0].days,5);
  const {db:finalDb,writes}=payrollDb();
  await payroll(finalDb,payrollAdmin,'POST',new URLSearchParams('employee=e1&month=2026-11'),{action:'finalize',version:2,structureMonth:'2026-01'});
  const slip=writes.find(w=>/hr_payroll_period/.test(w.sql)).params[3];
  assert.equal(slip.earnings.paidTraining,2500);
  assert.equal(slip.gross,47500);
  assert.deepEqual([slip.paidTraining.amount,slip.paidTraining.days],[2500,5]);
  // A finalized month keeps what it was issued with: the master is not read again.
  const {db:doneDb}=payrollDb({slip:{...slip}});
  const done=await payroll(doneDb,payrollAdmin,'GET',new URLSearchParams('employee=e1&month=2026-11'),{});
  assert.equal(done.paidTraining,null);
});

// Loan and Advances (owner, 1 Dec 2026): the month's instalments are a deduction; finalize records them on the loan.
test('loan recovery is a deduction of its own, and finalize writes it to the loan and the slip',async()=>{
  const without=calculatePayroll(salary,{paidDays:30},'2026-11');
  assert.equal('loanRecovery' in without.deductions,false);
  const withLoan=calculatePayroll(salary,{paidDays:30},'2026-11',0,10000);
  assert.equal(withLoan.deductions.loanRecovery,10000);
  assert.equal(withLoan.net,round2(without.net-10000));
  const writes=[];
  const db={query:async(sql,params)=>{
    if(/FROM hr_records e/.test(sql)) return {rows:[{id:'e1',name:'FITTER ONE',code:'CMLL812',status:'ACTIVE',site:'Majri OB',designation:'FITTER',department:'',office:{},joining_date:'2026-01-01'}]};
    if(/FROM hr_salary_structure/.test(sql)) return {rows:[{month:'2026-01',amounts:salary,reason:''}]};
    if(/SELECT \* FROM hr_payroll_period/.test(sql)) return {rows:[{inputs:{statutoryReviewed:true,paidDays:30},version:2,slip:null}]};
    if(/FROM hr_loans l/.test(sql)) return {rows:[{id:'l1',type:'Loan',purpose:'Medical',amount:120000,startMonth:'2026-07',emi:10000,firstPart:10000,plan:[{from:'2026-07',emi:10000}],foreclosure:null,cancelledAt:null}]};
    if(/^\s*INSERT|^\s*UPDATE/.test(sql)) writes.push({sql,params});
    return {rows:[]};
  }};
  const shown=await payroll(db,payrollAdmin,'GET',new URLSearchParams('employee=e1&month=2026-11'),{});
  assert.equal(shown.preview.deductions.loanRecovery,10000);
  assert.equal(shown.loanRecovery.lines[0].id,'l1');
  await payroll(db,payrollAdmin,'POST',new URLSearchParams('employee=e1&month=2026-11'),{action:'finalize',version:2,structureMonth:'2026-01'});
  const slip=writes.find(w=>/hr_payroll_period/.test(w.sql)).params[3];
  assert.equal(slip.deductions.loanRecovery,10000);
  assert.equal(slip.loanRecovery.amount,10000);
  const rec=writes.find(w=>/INSERT INTO hr_loan_recoveries/.test(w.sql));
  assert.deepEqual([rec.params[1],rec.params[2],rec.params[3],rec.params[4]],['l1','2026-11',10000,'PSL/2026-11/CMLL812']);
});

// Owner, 2 Dec 2026: "add mess deduction to HR Pulse payroll processing too", from the Mess Master and the joining record.
test('food (mess) is worked out from the Mess Master on the paid days, a deduction of its own only when there is some',async()=>{
  assert.deepEqual([messForMonth({messUnit:'day',messAmount:102.5},27),messForMonth({messUnit:'month',messAmount:500},3),messForMonth({messUnit:'month',messAmount:500},0),
    messForMonth({messUnit:'none',messAmount:0},30),messForMonth(null,30)],[2767.5,500,0,0,0]);
  assert.equal(messForMonth({messUnit:'day',messAmount:102.5},1),102.5,'owner, 4 Dec 2026: 102.50 stays 102.50, never 103');
  const without=calculatePayroll(salary,{paidDays:30},'2026-11');
  assert.equal('mess' in without.deductions,false);
  assert.deepEqual(calculatePayroll(salary,{paidDays:30},'2026-11',0,0,null),without);
  const camp={'Salary Type':'HPC','Site / Project':'Majri OB','Accommodation Category':'Camp'};
  const {db}=payrollDb({office:camp});
  const shown=await payroll(db,payrollAdmin,'GET',new URLSearchParams('employee=e1&month=2026-11'),{});
  assert.equal(shown.preview.deductions.mess,6150,'₹205 × 30 paid days');
  assert.equal(shown.mess.messRule,'Majri OB · Camp · HPC');
  assert.equal(shown.preview.withheld,6150);
  // The saved master, not the starting one.
  const saved={sites:[{site:'Majri OB',company:'CMLL',plans:false,rules:[{category:'Camp',duty:'HPC',rate:220,per:'day',food:'Allowed',remark:''}]}],plans:[{id:'NO',t:'none',r:0}]};
  assert.equal((await payroll(payrollDb({office:camp,messMaster:saved}).db,payrollAdmin,'GET',new URLSearchParams('employee=e1&month=2026-11'),{})).preview.deductions.mess,6600);
  // No Camp / Non-Camp saved: no mess ("Send no mess").
  const none=await payroll(payrollDb({office:{'Salary Type':'HPC','Site / Project':'Majri OB'}}).db,payrollAdmin,'GET',new URLSearchParams('employee=e1&month=2026-11'),{});
  assert.deepEqual([none.mess,'mess' in none.preview.deductions],[null,false]);
  // Finalize keeps it in the slip; a finalized month does not read the master again.
  const {db:finalDb,writes}=payrollDb({office:camp});
  await payroll(finalDb,payrollAdmin,'POST',new URLSearchParams('employee=e1&month=2026-11'),{action:'finalize',version:2,structureMonth:'2026-01'});
  const slip=writes.find(w=>/hr_payroll_period/.test(w.sql)).params[3];
  assert.deepEqual([slip.deductions.mess,slip.mess.messUnit,slip.mess.messAmount],[6150,'day',205]);
  const done=await payroll(payrollDb({slip:{...slip},office:camp,messMaster:saved}).db,payrollAdmin,'GET',new URLSearchParams('employee=e1&month=2026-11'),{});
  assert.deepEqual([done.mess,done.slip.deductions.mess],[null,6150]);
});

/* Bulk payslips (owner, 3 Dec 2026): every employee of a site through the same GET and finalize as one employee. */
const full=(over={})=>({slip:null,exitMonth:null,version:3,history:[{month:'2026-04'}],inputs:{statutoryReviewed:true},
  preview:{days:30,paidDays:30,net:22000},attendance:{paidDays:30,counts:{notLocked:0}},...over});
function runner(byId){
  const calls=[];
  const run=async(_db,_p,method,params,input)=>{const id=params.get('employee');calls.push([id,method,input.action??'read',input]);
    const v=byId[id];if(v instanceof Error)throw v;return method==='GET'?v:{ok:true};};
  return {run,calls};
}
test('bulk payslip: what each employee gets',async()=>{
  const e=id=>({id,code:'CMLL'+id,name:'Person '+id});
  const {run,calls}=runner({
    issued:full(),
    typed:full({inputs:{paidDays:27,statutoryReviewed:true},attendance:null}),
    already:full({slip:{}}),
    closed:full({exitMonth:'2026-10'}),
    nostructure:full({preview:null}),
    heads:full({preview:null,salaryHeads:{error:'HPC: formula failed'}}),
    noattendance:full({attendance:null}),
    notlocked:full({attendance:{paidDays:20,counts:{notLocked:3}}}),
    short:full({attendance:{paidDays:28,counts:{notLocked:0}}}),
    unreviewed:full({inputs:{paidDays:30}}),
    negative:full({preview:{days:30,paidDays:30,net:-5}}),
  });
  const one=id=>bulkOne(null,{},e(id),'2026-11',run);
  assert.deepEqual(await one('issued'),{code:'CMLLissued',name:'Person issued',status:'issued',paidDays:30,net:22000});
  assert.equal((await one('typed')).status,'issued','paid days HR saved are kept; no Final Report needed');
  assert.equal((await one('already')).status,'already');
  assert.match((await one('closed')).reason,/full and final settlement/);
  assert.match((await one('nostructure')).reason,/No salary structure/);
  assert.match((await one('heads')).reason,/Salary Head Master: HPC: formula failed/);
  assert.match((await one('noattendance')).reason,/No Final Report attendance/);
  assert.match((await one('notlocked')).reason,/3 days not locked yet/);
  const short=await one('short');
  assert.equal(short.status,'review');
  assert.match(short.reason,/Paid days set to 28 from the Final Report/);
  assert.match((await one('unreviewed')).reason,/PF \/ ESIC \/ PT \/ TDS not reviewed/);
  // No bank details, no payslip (owner, 21 Dec 2026): listed, never generated; a payslip already issued stays.
  const noBank=id=>bulkOne(null,{},e(id),'2026-11',run,async()=>false);
  assert.match((await noBank('issued')).reason,/^No bank details\./);assert.equal((await noBank('issued')).status,'skipped');
  assert.equal((await noBank('already')).status,'already');
  assert.match((await one('negative')).reason,/Deductions exceed earnings/);
  const posts=calls.filter(c=>c[1]==='POST');
  assert.deepEqual(posts.map(c=>[c[0],c[2]]),[['issued','finalize'],['typed','finalize'],['short','days']],'only ready employees are finalized; a short month saves its paid days');
  assert.deepEqual(posts[0][3],{action:'finalize',version:3,structureMonth:'2026-04'});
  assert.deepEqual(posts[2][3],{action:'days',paidDays:28,version:3,structureMonth:'2026-04'});
});
test('bulk payslip: a site in pages, one savepoint per employee, an error is listed and the rest go on',async()=>{
  const people=Array.from({length:BULK_PAGE+3},(_,i)=>({id:'p'+i,code:'CMLL'+i,name:'P'+String(i).padStart(3,'0')}));
  const sql=[];
  const db={query:async(q,params)=>{sql.push(q);
    if(q.includes("kind='sites'"))return {rows:params[0]==='s1'?[{id:'s1',code:'WCL-MAJRI',name:'Majri OC'}]:[]};
    if(q.includes("kind='employees'"))return {rows:people};
    return {rows:[]};}};
  const byId=Object.fromEntries(people.map(p=>[p.id,full()]));
  byId.p1=Object.assign(new Error('Payroll changed. Reload the period before saving.'),{status:409});
  byId.p2=new Error('connection reset');
  const {run}=runner(byId);
  const first=await bulkFinalize(db,{actor:'hr'},null,{site:'s1',month:'2026-11',offset:0},run);
  assert.equal(first.total,BULK_PAGE+3);assert.equal(first.done,BULK_PAGE);assert.equal(first.next,BULK_PAGE);
  assert.equal(first.results.length,BULK_PAGE);
  assert.deepEqual(first.results[1],{code:'CMLL1',name:'P001',status:'skipped',reason:'Payroll changed. Reload the period before saving.'});
  assert.equal(first.results[2].reason,'Could not be generated: connection reset');
  assert.equal(sql.filter(q=>q==='ROLLBACK TO SAVEPOINT payroll_bulk_one').length,2);
  assert.equal(sql.filter(q=>q==='SAVEPOINT payroll_bulk_one').length,BULK_PAGE);
  assert.equal(sql.filter(q=>q.includes("'BULK_PAYSLIPS'")).length,1);
  const last=await bulkFinalize(db,{actor:'hr'},null,{site:'s1',month:'2026-11',offset:BULK_PAGE},run);
  assert.equal(last.results.length,3);assert.equal(last.next,null);
  await assert.rejects(bulkFinalize(db,{actor:'hr'},null,{site:'s2',month:'2026-11'},run),{status:403});
  await assert.rejects(bulkFinalize(db,{actor:'hr'},null,{site:'s1',month:'2026-13'},run),/payroll month/);
});
test('bulk ZIP: PAN-locked PDFs of the site, no valid PAN left out and named',async()=>{
  assert.equal(crc32(Buffer.from('123456789')).toString(16),'cbf43926');
  const slip=i=>({ref:'PSL/2026-11/CMLL'+i,verifyCode:'7KQ2M9XD4P',month:'2026-11',days:30,paidDays:30,gross:24100,withheld:1880,net:22220,
    employee:{code:'CMLL'+i,name:'Person '+i},earnings:{basic:14000},deductions:{pf:1680}});
  const db={query:async(q,params)=>{
    if(q.includes("kind='sites'"))return {rows:[{id:'s1',code:'WCL-MAJRI',name:'Majri OC'}]};
    if(q.includes('FROM hr_payroll_period'))return {rows:[{slip:slip(1),pan:'pqrst5678z'},{slip:slip(2),pan:''},{slip:slip(3),pan:'ABCDE1234F'}]};
    return {rows:[]};}};
  const profile={actor:'hr',permissions:{hrDesktopAccess:['Payroll Management']}};
  const out=await payroll(db,profile,'GET',new URLSearchParams({bulk:'zip',site:'s1',month:'2026-11'}),{});
  assert.equal(out.name,'Payslips-Majri-OC-2026-11.zip');assert.equal(out.count,2);assert.deepEqual(out.noPan,['CMLL2 Person 2']);
  const zip=Buffer.from(out.data,'base64');
  assert.equal(zip.readUInt32LE(0),0x04034b50);
  assert.ok(zip.includes(Buffer.from('Payslip-CMLL1-2026-11.pdf'))&&zip.includes(Buffer.from('Payslip-CMLL3-2026-11.pdf')));
  assert.ok(!zip.includes(Buffer.from('22,220.00')),'the PDFs inside are locked');
  assert.equal(zip.readUInt16LE(zip.length-12),2,'two files in the directory');
  const slips=await payroll(db,profile,'GET',new URLSearchParams({bulk:'slips',site:'s1',month:'2026-11'}),{});
  assert.equal(slips.slips.length,3);assert.equal(slips.site,'Majri OC');
  assert.deepEqual(zipFiles([]).length,22);
});

// Owner, 4 Dec 2026, with his table (7 Nov, 8 Nov PH, 9 Nov → SAL) and "if any user works on PH day, his mess should be
// deducted": the salary of the three days as the table, and mess on the days worked only, a PH worked once.
test('PH and mess: the owner table 7 / 8 (PH) / 9 Nov table, mess only on the days worked (owner, 4 Dec 2026)',()=>{
  const day=(d,v)=>v==='PH'?{day:'2026-11-0'+d,status:'PH'}:v==='Y'?{day:'2026-11-0'+d,status:'P',holiday:d===8}:{day:'2026-11-0'+d,status:'A'};
  const table=[['Y','PH','Y',3,2],['Y','PH','N',2,1],['N','PH','Y',2,1],['N','Y','Y',3,2],['N','Y','N',2,1],['Y','Y','Y',4,3],['N','PH','N',0,0]];
  const mess={messUnit:'day',messAmount:205};
  for(const [a,b,c,sal,food] of table){
    const att=attendanceDays('2026-11',[day(7,a),day(8,b),day(9,c)],{phRule:true});
    assert.equal(att.paidDays,sal,[a,b,c].join(' ')+' → '+sal+' SAL');
    assert.equal(messForMonth(mess,att.paidDays,att.messPhOff),205*food,[a,b,c].join(' ')+': mess for '+food+' day(s)');
  }
  // HPC and the rest: a PH not worked is paid once, no mess; a PH worked is locked P, mess once.
  const hpc=attendanceDays('2026-11',[day(7,'Y'),day(8,'PH'),day(9,'Y')]);
  assert.deepEqual([hpc.paidDays,hpc.messPhOff,messForMonth(mess,hpc.paidDays,hpc.messPhOff)],[3,1,410]);
  // SITE_STAFF: the PH is not paid, so nothing to take off.
  const site=attendanceDays('2026-11',[day(7,'Y'),day(8,'PH'),day(9,'Y')],{phPaid:false});
  assert.deepEqual([site.paidDays,site.messPhOff],[2,0]);
  const slip=calculatePayroll(salary,{paidDays:3},'2026-11',0,0,mess,null,1);
  assert.deepEqual([slip.deductions.mess,slip.messDays],[410,2]);
  assert.equal(messForMonth(mess,1,3),0,'never below nothing');
});

test('SITE_STAFF: a public holiday is counted on the payslip and never paid (owner, 4 Dec 2026)',()=>{
  const rows=[{day:'2026-12-01',status:'P'},{day:'2026-12-02',status:'PH'},{day:'2026-12-03',status:'P'}];
  const non=attendanceDays('2026-12',rows),site=attendanceDays('2026-12',rows,{phPaid:false});
  assert.deepEqual([non.paidDays,non.counts.ph,non.phPaid],[3,1,undefined],'Non-HPC and the rest: PH is a paid day');
  assert.deepEqual([site.paidDays,site.counts.ph,site.phPaid],[2,1,false],'SITE_STAFF: PH counted, not paid');
});

test('Non-HPC: Pulse-II PH rule — worked paid twice, paid when present beside it, not paid when absent both sides (owner, 4 Dec 2026)',async()=>{
  const rows=[
    {day:'2026-11-30',status:'P'},                                   // month before: present
    {day:'2026-12-01',status:'PH'},                                  // looks back to 30 Nov → paid
    {day:'2026-12-02',status:'A'},
    {day:'2026-12-03',status:'PH'},{day:'2026-12-04',status:'WO'},   // A before; after passes WO and PH to A → not paid
    {day:'2026-12-05',status:'PH'},{day:'2026-12-06',status:'A'},
    {day:'2026-12-07',status:'P',holiday:true},                      // PH worked → 2
    {day:'2026-12-08',status:'A'},{day:'2026-12-09',status:'PH'},{day:'2026-12-10',status:'PL'}, // paid leave after → paid
    {day:'2026-12-11',status:'P',holiday:false}];
  const a=attendanceDays('2026-12',rows,{phRule:true});
  assert.deepEqual(a.phRule,{worked:1,paid:2,notPaid:2});
  assert.deepEqual(a.days.filter(d=>d.ph).map(d=>[d.date.slice(8),d.ph]),[['01','paid'],['03','notPaid'],['05','notPaid'],['07','worked'],['09','paid']]);
  assert.equal(a.days[0].phBy,'2026-11-30');
  assert.equal(a.days.length,31,'the month before is read, not listed');
  assert.equal(a.paidDays,1+1+2+1+1+1,'PH 1 + WO + worked PH 2 + PH 9 + PL + P');
  const plain=attendanceDays('2026-12',rows);
  assert.equal(plain.phRule,undefined,'other schemes: every PH paid once');
  assert.equal(plain.paidDays,4+1+1+1+1,'4 PH + WO + P + PL + P');
  assert.equal(attendanceDays('2026-12',rows,{phRule:true,phPaid:false}).phRule,undefined,'SITE_STAFF wins: no PH paid');
  assert.deepEqual(attendanceDays('2026-12',[{day:'2026-12-31',status:'PH'}],{phRule:true}).phRule,{worked:0,paid:0,notPaid:1},'nothing locked beside it: not paid');
  assert.equal(nonHpcPhRule('NON'),true);assert.equal(nonHpcPhRule('NON-HPC'),true);
  assert.equal(nonHpcPhRule('SITE_STAFF'),false);assert.equal(nonHpcPhRule('HPC'),false);assert.equal(nonHpcPhRule('STD'),false);
  const asked=[];
  const db={query:async(sql,params)=>{asked.push({sql,params});return {rows};}};
  assert.deepEqual((await readAttendance(db,'CMPL812','2026-12',{phRule:true})).phRule,{worked:1,paid:2,notPaid:2});
  assert.match(asked[0].sql,/\$2::date-10/);assert.match(asked[0].sql,/kind='holidays'/);
});

test('bank on record for a payslip: the joining form first, else the one Employee Master line with its workbook columns',async()=>{
  const db=(office,lines)=>({query:async q=>q.includes('hr_employee_master_register')?{rows:lines}:{rows:[{office}]}});
  const person={id:'e1',code:'CMLL90011'};
  assert.equal(await bankOnRecord(db({'New Account No':'30123456789','IFSC Code':'SBIN0001234'},[]),person),true);
  assert.equal(await bankOnRecord(db({},[]),person),false);
  assert.equal(await bankOnRecord(db({},[{data:{accountNo:'30123456789',ifscCode:'SBIN0001234'}}]),person),true);
  assert.equal(await bankOnRecord(db({},[{data:{sources:[{fields:[['Account No','30123456789'],['IFSC Code','SBIN0001234']]}]}}]),person),true,'the workbook columns count, as on Bank Details');
  assert.equal(await bankOnRecord(db({},[{data:{accountNo:'30123456789'}}]),person),false,'an account with no IFSC cannot be paid');
  assert.equal(await bankOnRecord(db({},[{data:{accountNo:'1',ifscCode:'A'}},{data:{accountNo:'2',ifscCode:'B'}}]),person),false,'two lines of one number: not guessed');
});
