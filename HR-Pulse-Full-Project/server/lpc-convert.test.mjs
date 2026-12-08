import {test} from 'node:test';
import assert from 'node:assert/strict';
import {convertNonHpc,convertHpc,createLpcConvert} from './lpc-convert.mjs';

const PAYROLL={actor:'hr',permissions:{hrDesktopAccess:['Payroll Management']}};
const asMade={earnedOtherIncome:0,otherIncome:0,arrear:0,epf:1800,esic:0,pt:200,mess:3075,tds:0,salaryAdvance:0,loanAdvance:0,otherDeduction:0,exGratia:0};

test('Non-HPC: the owner\'s note, ₹30,000 ÷ ₹1,409 = 21.29: A-Basic ₹29,589, B-Other allowance ₹411, EPF ₹3,000 on A-Basic', () => {
  const line=convertNonHpc({...asMade,payableDays:30,monthDays:30,fixedSalary:30000,earning:30000,gross:30000,deductions:5075,net:24925,toPay:24925},1409);
  assert.deepEqual([line.unitDays,line.lpcDays,line.basic,line.otherAllowance,line.epf,line.pfFixed],[21.29,21,29589,411,3000,true]);
  assert.deepEqual([line.gross,line.sheetEpf,line.sheetDeductions,line.sheetNet,line.sheetToPay],[30000,1800,5075,24925,24925],'the sheet\'s own figures are kept beside');
  const days=convertNonHpc({...asMade,payableDays:30,earning:30000,gross:30000,deductions:5075,net:24925,otDays:0,phWorkedDays:1,totalDays:31,exGratia:1000,toPay:25925},1409);
  assert.deepEqual([days.otDays,days.phWorkedDays,days.totalDays,days.exGratia,days.toPay],[0,1,31,1000,24725],'after net as on the sheet; total pay = net (EPF on A-Basic) + ex-gratia');
  assert.deepEqual([line.epf,line.pt,line.mess,line.deductions,line.net,line.toPay],[3000,200,3075,6275,23725,23725],'EPF on A-Basic overwrites the sheet\'s EPF; deductions, net and to pay follow it');
});

test('Non-HPC: the ERP sheet ₹18,500 at ₹1,354 is 13 days, ₹17,602 + ₹898, EPF ₹2,112; above 26 days the rest is B', () => {
  const erp=convertNonHpc({...asMade,payableDays:30,monthDays:30,earning:18500,gross:18500},1354);
  assert.deepEqual([erp.lpcDays,erp.basic,erp.otherAllowance,erp.epf],[13,17602,898,2112]);
  // ₹50,000 ÷ ₹1,409 = 35.49 days: 26 days A-Basic, the rest B (the note: "If the days surpass 26 then it will consider 26 as A-Basic").
  const high=convertNonHpc({...asMade,payableDays:30,monthDays:30,earning:50000,gross:50000},1409);
  assert.deepEqual([high.unitDays,high.lpcDays,high.basic,high.otherAllowance,high.epf],[35.49,26,36634,13366,3000]);
  const none=convertNonHpc({...asMade,payableDays:30,earning:20000,gross:20000},0);
  assert.deepEqual([none.lpcDays,none.basic,none.otherAllowance,none.epf,none.problems.length],[null,20000,0,1800,1]);
});

test('HPC: basic days at most 26, the days above split off as B-Other allowance; 26 days or fewer stay as they are', () => {
  const over=convertHpc({...asMade,rate:1409,payableDays:30,monthDays:30,earning:42270,gross:42270});
  assert.deepEqual([over.basicDays,over.extraDays,over.basic,over.otherAllowance],[26,4,36634,5636]);
  const under=convertHpc({...asMade,rate:1409,payableDays:24,monthDays:30,earning:33816,gross:33816});
  assert.deepEqual([under.basicDays,under.extraDays,under.basic,under.otherAllowance],[24,0,33816,0]);
});

test('Generate: reads the saved Pulse-II sheet with the key, converts it, and writes nothing', async () => {
  const writes=[],asked=[];
  const db={query:async(sql,args)=>{
    if(!/^\s*SELECT/i.test(sql))writes.push(sql);
    if(/FROM hr_records WHERE kind='sites'/.test(sql))return {rows:args[0]==='site-1'?[{id:'site-1',code:'WCL-MAJRI',name:'Majri OC'}]:[]};
    if(/kind='employees'/.test(sql))return {rows:[{number:'102',skill:'C'}]};
    if(/hr_employee_master_register/.test(sql))return {rows:[]};
    if(/hr_salary_head/.test(sql))return {rows:[]};
    throw new Error('unexpected '+sql);
  },release(){}};
  const pool={connect:async()=>db};
  const lines={
    FIX:[{...asMade,employeeId:'CMPL101',number:'101',name:'A',skill:'C',rate:1409,payableDays:30,monthDays:30,earning:30000,gross:30000,deductions:5000,net:25000,toPay:25000},
      {...asMade,employeeId:'CMPL102',number:'102',name:'B',skill:'',rate:0,payableDays:30,monthDays:30,earning:18500,gross:18500,deductions:2500,net:16000,toPay:16000},
      // Worked out by Pulse-II's LPC rule since 7 Dec 2026 (CMPL3482): rate 1,375 (B), A-Basic 2,750, PF 330. Category C here would be 1,409.
      {...asMade,employeeId:'CMPL3482',number:'3482',name:'Abhay',skill:'B',rate:1375,payableDays:3,monthDays:30,earning:3083,gross:3083,epf:330,pt:0,mess:0,deductions:330,net:2753,toPay:2753}],
    HPC:[{...asMade,employeeId:'CMPL201',number:'201',name:'C',skill:'C',rate:1409,payableDays:30,monthDays:30,earning:42270,gross:42270,net:40000,toPay:40000}]};
  const request=async(url,init)=>{
    asked.push([url.pathname,Object.fromEntries(url.searchParams),init.headers['X-HR-Pulse-Key']]);
    const scheme=url.searchParams.get('scheme');
    return {ok:true,status:200,json:async()=>({site:'Majri OB',scheme,run:{calcNo:scheme==='HPC'?'SC-0009':'SC-0010',stage:'With RHR for review'},lines:lines[scheme]})};
  };
  const {lpcConvert}=createLpcConvert(pool,{request,key:()=>'shared-key'});
  const fix=await lpcConvert(PAYROLL,new URLSearchParams({site:'site-1',month:'2026-11',convert:'FIX'}));
  assert.deepEqual(asked[0],['/api/integrations/hr/salary-hold/lpc',{site:'Majri OB',month:'2026-11',scheme:'FIX'},'shared-key'],'Site Master code → Pulse-II\'s site name');
  assert.equal(fix.run.calcNo,'SC-0010');
  assert.deepEqual(fix.people.map(p=>[p.code,p.skill,p.rate,p.lpcDays,p.basic,p.otherAllowance,p.net]),
    [['CMPL101','C',1409,21,29589,411,23800],['CMPL102','C',1409,13,18317,183,15602],['CMPL3482','B',1375,2,2750,333,2753]],'no skill on the sheet: the joining record\'s category');
  assert.deepEqual(fix.people.map(p=>p.rateFrom),['Salary Processing (Pulse-II)','HPC rate of category C','Salary Processing (Pulse-II)'],'the sheet\'s own rate first');
  const abhay=fix.people[2];
  assert.deepEqual([abhay.epf,abhay.sheetEpf,abhay.net,abhay.sheetNet],[330,330,2753,2753],'the LPC sheet is the salary sheet line for line');
  const hpc=await lpcConvert(PAYROLL,new URLSearchParams({site:'site-1',month:'2026-11',convert:'HPC'}));
  assert.deepEqual(hpc.people.map(p=>[p.code,p.basic,p.otherAllowance,p.gross]),[['CMPL201',36634,5636,42270]]);
  assert.deepEqual(writes,[]);
  await assert.rejects(lpcConvert(PAYROLL,new URLSearchParams({site:'other',month:'2026-11',convert:'FIX'})),/site of your login/);
  await assert.rejects(lpcConvert({actor:'x',permissions:{hrDesktopAccess:[]}},new URLSearchParams({site:'site-1',month:'2026-11',convert:'FIX'})),/Payroll Management/);
  await assert.rejects(createLpcConvert(pool,{request,key:()=>''}).lpcConvert(PAYROLL,new URLSearchParams({site:'site-1',month:'2026-11',convert:'HPC'})),/MIS_SYNC_KEY/);
  const notYet=createLpcConvert(pool,{request:async()=>({ok:false,status:404,json:async()=>({error:'Not found'})}),key:()=>'k'});
  await assert.rejects(notYet.lpcConvert(PAYROLL,new URLSearchParams({site:'site-1',month:'2026-11',convert:'HPC'})),/does not give the salary sheet/);
});

test('PH not worked but paid (PH-P) is ex-gratia in the LPC salary too, HPC and Non-HPC (owner, 7 Dec 2026)', async () => {
  // November, 29 days P + 1 PH-P, as Pulse-II's Salary Processing saves it since PR 783: 29 days of salary, PH-P in ex-gratia.
  const fix={...asMade,rate:1409,payableDays:29,monthDays:30,fixedSalary:30000,earning:29000,gross:29000,epf:3000,pt:200,mess:0,deductions:3200,net:25800,
    otDays:0,phWorkedDays:0,phPaidDays:1,totalDays:30,exGratia:1000,toPay:26800};
  const non=convertNonHpc(fix,1409);
  assert.deepEqual([non.paidDays,non.lpcDays,non.basic,non.otherAllowance,non.gross,non.epf,non.phPaidDays,non.exGratia,non.toPay],[29,20,28180,820,29000,3000,1,1000,26800],
    '29,000 ÷ 1,409 = 20.58: the PH-P is not in A-Basic or B; it is in ex-gratia');
  const hpcLine={...asMade,rate:1409,payableDays:29,monthDays:30,earning:40861,gross:40861,epf:3000,pt:200,mess:0,deductions:3200,net:37661,
    otDays:0,phWorkedDays:0,phPaidDays:1,totalDays:30,exGratia:1409,toPay:39070};
  const hpc=convertHpc(hpcLine);
  assert.deepEqual([hpc.basicDays,hpc.extraDays,hpc.basic,hpc.otherAllowance,hpc.phPaidDays,hpc.exGratia,hpc.toPay],[26,3,36634,4227,1,1409,39070]);
  // A line saved before the rule carries no phPaidDays: shown as such, and the sheet is named to be re-run.
  assert.equal(convertNonHpc({...fix,phPaidDays:undefined},1409).phPaidDays,null);
  const db={query:async(sql)=>/kind='sites'/.test(sql)?{rows:[{id:'site-1',code:'WCL-MAJRI',name:'Majri OC'}]}:{rows:[]},release(){}};
  const request=async()=>({ok:true,status:200,json:async()=>({site:'Majri OB',run:{calcNo:'SC-0010',stage:'Saved'},lines:[{...fix,number:'101'},{...fix,number:'102',phPaidDays:undefined}]})});
  const sheet=await createLpcConvert({connect:async()=>db},{request,key:()=>'k'}).lpcConvert(PAYROLL,new URLSearchParams({site:'site-1',month:'2026-11',convert:'FIX'}));
  assert.equal(sheet.phRuleMissing,1);
});
