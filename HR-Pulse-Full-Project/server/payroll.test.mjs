import assert from 'node:assert/strict';
import test from 'node:test';
import {attendanceDays,calculatePayroll,employerCost,maskAccount,maskPan,payroll,readAttendance,slipRef,statutoryDetails,verificationCode,yearStart,yearToDate} from './payroll.mjs';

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
  assert.deepEqual(ok,{valid:true,ref:'PSL/2026-11/CMLL00000',name:'Sample Employee',code:'CMLL00000',month:'2026-11',paidDays:28,gross:24100,net:22220,issuedAt:'2026-11-29T05:12:00Z'});
  const q=asked.find(a=>a.sql.includes('hr_payroll_period'));
  assert.match(q.sql,/data->>'siteId'=ANY\(\$1\)/);
  assert.deepEqual(q.params.slice(1),['2026-11','7KQ2M9XD4P']);
  assert.deepEqual(await verify('PSL/2026-11/CMLL00000','7KQ2M9XD4Q'),{valid:false});
  assert.deepEqual(await verify('PSL/2026-11/CMLL99999','7KQ2M9XD4P'),{valid:false},'the code of another employee does not verify');
  assert.match((await verify('2026-11','7KQ2M9XD4P')).error,/payslip reference/);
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
    {day:'2026-11-05',status:'L'},{day:'2026-11-06',status:'OD'},{day:'2026-11-07',status:'PH'},{day:'2026-11-08',status:'A'},{day:'2026-11-09',status:'MP'},
    {day:'2026-11-10',status:'DO'},{day:'2026-11-10',status:'P'}];
  const a=attendanceDays('2026-11',rows);
  assert.equal(a.days.length,30);
  assert.deepEqual(a.days.slice(0,3),[{date:'2026-11-01',code:'WO'},{date:'2026-11-02',code:'P'},{date:'2026-11-03',code:'P*'}]);
  assert.equal(a.days[9].code,'DO','the first row of a day counts');
  assert.equal(a.days[10].code,'','a day not locked has no code');
  assert.deepEqual(a.counts,{present:2,half:1,leave:1,od:1,ph:1,wo:1,absent:2,check:1,notLocked:20});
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
test('monthly pay prorates fixed components and applies each adjustment once',()=>{
  const result=calculatePayroll(salary,{
    paidDays:15,hours:2.5,hourlyRate:123.45,allowance:200,deduction:75,
    bonus:500,incentive:100,pf:1800,esic:50,pt:200,tds:100
  },'2026-11');
  assert.deepEqual(result.earnings,{basic:15000,hra:6000,fixedAllowance:1500,allowance:200,overtime:308.63,bonus:500,incentive:100});
  assert.equal(result.gross,23608.63);
  assert.equal(result.withheld,2225);
  assert.equal(result.net,21383.63);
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

