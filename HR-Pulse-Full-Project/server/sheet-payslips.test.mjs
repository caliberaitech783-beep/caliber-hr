import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createSheetPayslips,sheetSlip,personDetails} from './sheet-payslips.mjs';
import {payslipContent} from './payslip-pdf.mjs';

const PAYROLL={actor:'hr',permissions:{hrDesktopAccess:['Payroll Management']}};
const line={employeeId:'CMPL101',number:'101',name:'Imported Driver',designation:'Driver',monthDays:30,payableDays:28,rate:1409,earning:39452,basic:36634,otherAllowance:2818,
  earnedOtherIncome:0,otherIncome:500,arrear:0,gross:39952,epf:3000,esic:0,pt:200,tds:0,mess:2870,salaryAdvance:1000,loanAdvance:500,otherDeduction:0,deductions:7570,net:32382,exGratia:1409,toPay:33791};
const run={calcNo:'SC-0021',status:'saved',stage:'With RHR for review'};

test('a payslip is the sheet line: ex-gratia inside gross and net, every deduction, provisional until approved', () => {
  const slip=sheetSlip(line,{month:'2026-11',scheme:'FIX',site:'Majri OC',run},{statutory:{}});
  assert.deepEqual([slip.gross,slip.withheld,slip.net,slip.paidDays,slip.days],[41361,7570,33791,28,30]);
  const sum=o=>Object.values(o).reduce((a,b)=>a+b,0);
  assert.deepEqual([sum(slip.earnings),sum(slip.deductions)],[slip.gross,slip.withheld],'the lines add up to the totals');
  assert.equal(slip.sheet.approved,false);
  assert.equal(slip.verifyCode,undefined);
  assert.match(payslipContent(slip),/PROVISIONAL[\s\S]*/);
  const approved=sheetSlip(line,{month:'2026-11',scheme:'FIX',site:'Majri OC',run:{...run,status:'approved'}},{statutory:{}});
  assert.doesNotMatch(payslipContent(approved),/PROVISIONAL/);
});

test('details of an imported employee come from the workbook columns; PAN is masked; two PANs are none', () => {
  const data={department:'Production',bankName:'SBI',accountNo:'123456789012',ifscCode:'SBIN0001234',sources:[{fields:[['PAN NO.','ABCPX1234K'],['UAN NUMBER','100200300400']]}]};
  const one=personDetails(null,[data]);
  assert.deepEqual([one.pan,one.statutory.pan,one.statutory.account,one.statutory.uan,one.department],['ABCPX1234K','ABCPX****K','XXXX9012','100200300400','Production']);
  assert.equal(personDetails(null,[data,{sources:[{fields:[['PAN NO.','ZZZPX9999Z']]}]}]).pan,'');
});

const pool=()=>{
  const db={query:async sql=>{
    assert.match(sql,/^\s*SELECT/i,'nothing is written');
    if(/FROM hr_records WHERE kind='sites'/.test(sql))return {rows:[{id:'site-1',code:'WCL-MAJRI',name:'Majri OC'}]};
    if(/kind='employees'/.test(sql))return {rows:[]};
    if(/hr_employee_master_register/.test(sql))return {rows:[{number:'101',data:{sources:[{fields:[['PAN NO.','ABCPX1234K']]}]}}]};
    if(/FROM hr_dat_final/.test(sql))return {rows:[{number:'101',day:'2026-11-01',status:'P'},{number:'101',day:'2026-11-02',status:'A'}]};
    throw new Error('unexpected '+sql);
  },release(){}};
  return {connect:async()=>db};
};
const request=async url=>({ok:true,status:200,json:async()=>url.searchParams.get('scheme')==='HPC'
  ?{run,lines:[line,{...line,employeeId:'CMPL102',number:'102',name:'No Pan'}]}:{run:null,lines:[]}});
const ask=(form,more={})=>createSheetPayslips(pool(),{request,key:()=>'k'}).sheetPayslips(PAYROLL,new URLSearchParams({sheet:form,site:'site-1',month:'2026-11',...more}));

test('the site\'s sheets give a payslip each; PDFs are locked, and nobody without a PAN gets one', async () => {
  const shown=await ask('slips');
  assert.deepEqual(shown.people.map(p=>[p.slip.employee.code,p.hasPan]),[['CMPL101',true],['CMPL102',false]]);
  assert.doesNotMatch(JSON.stringify(shown),/ABCPX1234K/,'the full PAN never leaves the server');
  const [locked,none]=shown.people.map(p=>p.slip.attendance);
  assert.deepEqual([locked.days.length,locked.days[0].code,locked.counts.present,locked.counts.absent,locked.counts.notLocked],[30,'P',1,1,28]);
  assert.equal(none,null,'no locked day, no strip');
  assert.equal(shown.people[0].slip.paidDays,28,'the sheet\'s paid days stand');
  assert.match(payslipContent(shown.people[0].slip),/from the Final Report/);
  const pdf=await ask('pdf',{number:'101'});
  assert.match(Buffer.from(pdf.data,'base64').toString('latin1'),/\/Encrypt/);
  await assert.rejects(ask('pdf',{number:'102'}),/no valid PAN/);
  const zip=await ask('zip');
  assert.deepEqual([zip.count,zip.noPan],[1,['CMPL102 No Pan']]);
});

test('refused without Payroll Management, and with nothing saved there is nothing to download', async () => {
  const {sheetPayslips}=createSheetPayslips(pool(),{request:async()=>({ok:true,status:200,json:async()=>({run:null,lines:[]})}),key:()=>'k'});
  const query=form=>new URLSearchParams({sheet:form,site:'site-1',month:'2026-11'});
  await assert.rejects(sheetPayslips({permissions:{hrDesktopAccess:[]}},query('slips')),/not assigned/);
  assert.deepEqual((await sheetPayslips(PAYROLL,query('slips'))).people,[]);
  await assert.rejects(sheetPayslips(PAYROLL,query('zip')),/No salary sheet is saved/);
});
