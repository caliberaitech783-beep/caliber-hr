import assert from 'node:assert/strict';
import test from 'node:test';
import {attendanceDays,calculatePayroll,payroll,readAttendance} from './payroll.mjs';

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

