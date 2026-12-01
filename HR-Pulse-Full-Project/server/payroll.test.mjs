import assert from 'node:assert/strict';
import test from 'node:test';
import {attendanceDays,calculatePayroll,checkSignature,employerCost,maskAccount,maskPan,payroll,readAttendance,signSlip,slipRef,statutoryDetails,verificationCode,yearStart,yearToDate} from './payroll.mjs';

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
  assert.deepEqual(a.counts,{present:2,half:1,leave:1,od:1,vtc:0,ph:1,wo:1,absent:2,check:1,notLocked:20});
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

