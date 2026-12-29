// Owner, 4 Dec 2026: "since the employee master is in HR, we will upload there and then MIS will autofetch it from HR".
// Update from Excel reads a Joining Date column; the leave-od feed sends Employee Master's joining dates to Pulse-II.
// Made-up people.
import test from 'node:test';
import assert from 'node:assert/strict';
import {registerJoiningDate,joiningDateIso,employeeSourceFields,JOINING_DATE_KEY} from './employee-master-register.mjs';
import {readEmployeeMasterUpdateSheets,UPDATE_FIELDS} from './employee-master-update-sheet.mjs';
import {createEmployeeMasterUpdate,lineChanges} from './employee-master-update.mjs';
import {createMisLeaveOd,leaveOdFeed,registerJoinings,REGISTER_JOININGS_MS} from './mis-leave-od.mjs';

const hours=[8,9,10,11,12];

test('the joining date of an Employee Master line: an Edit, else the uploaded date, else the workbooks; one date or none',()=>{
  assert.equal(joiningDateIso('09-11-2026'),'2026-11-09');
  assert.equal(joiningDateIso('9-Nov-2026'),'2026-11-09');
  assert.equal(joiningDateIso('5/1/19'),'');
  assert.deepEqual(registerJoiningDate({written:['01/05/2019']}),{date:'2019-05-01',unclear:false});
  assert.deepEqual(registerJoiningDate({written:['01/05/2019','2019-05-01']}),{date:'2019-05-01',unclear:false},'the same date written two ways is one date');
  assert.deepEqual(registerJoiningDate({written:['01/05/2019','02/05/2019']}),{date:'',unclear:true});
  assert.deepEqual(registerJoiningDate({written:['5/1/19']}),{date:'',unclear:true});
  assert.deepEqual(registerJoiningDate({uploaded:'09-11-2026',written:['01/05/2019']}),{date:'2026-11-09',unclear:false},'the uploaded date wins over the workbooks');
  assert.deepEqual(registerJoiningDate({uploaded:'09-11-2026',overrides:{DOJ:'10-11-2026'}}),{date:'2026-11-10',unclear:false},'an Edit wins');
  assert.deepEqual(registerJoiningDate({}),{date:'',unclear:false});
  // The same answer Employee Master shows.
  const data={joiningDate:'09-11-2026',sources:[{label:'x',fields:[['DATE OF JOINING','01/05/2019']]}]};
  assert.equal(employeeSourceFields(data).sourceValues[JOINING_DATE_KEY],'09-11-2026');
});

test('the update workbook reads a Joining Date column; a date cell is read from its day number, never guessed',()=>{
  assert.ok(UPDATE_FIELDS.some(([field,label])=>field==='joiningDate'&&label==='Joining Date'));
  const rows=[['Employee ID','Name','DOJ'],['CMPL101','RAM KUMAR','11/9/26'],['CMPL102','SITA DEVI','09-11-2026'],['CMPL103','NO DATE','']];
  const rawRows=[['Employee ID','Name','DOJ'],['CMPL101','RAM KUMAR',46335],['CMPL102','SITA DEVI','09-11-2026'],['CMPL103','NO DATE','']];
  const {entries,sheets}=readEmployeeMasterUpdateSheets([{name:'S',rows,rawRows}]);
  assert.deepEqual(entries.map(entry=>entry.values.joiningDate),['09-11-2026','09-11-2026','']);
  assert.deepEqual(sheets[0].used,['Employee ID','Name','DOJ']);
  // Without the unformatted sheet the cell's text is kept as written.
  assert.equal(readEmployeeMasterUpdateSheets([{name:'S',rows}]).entries[0].values.joiningDate,'11/9/26');
  for(const heading of ['Date of Joining','JOINING DATE *','Joining Date'])
    assert.equal(readEmployeeMasterUpdateSheets([{name:'S',rows:[['Emp Code','Name',heading],['101','A','01-11-2026']]}]).entries[0].values.joiningDate,'01-11-2026',heading);
});

test('a Joining Date is written only when it is a date read without guessing and not after today',()=>{
  const change=(current,value)=>lineChanges(current,{joiningDate:value},hours);
  assert.deepEqual(change({joiningDate:''},'2026-11-09').changes.map(c=>[c.field,c.label,c.from,c.to]),[['joiningDate','Joining Date','','09-11-2026']]);
  assert.deepEqual(change({joiningDate:'01-05-2019'},'9-Nov-2026').changes.map(c=>[c.from,c.to]),[['01-05-2019','09-11-2026']]);
  assert.equal(change({joiningDate:'09-11-2026'},'2026-11-09').changes.length,0,'the same date written another way is not a change');
  assert.equal(change({joiningDate:'09-11-2026'},'').changes.length,0,'a blank cell never overwrites');
  const guessed=change({joiningDate:''},'5/1/19');
  assert.equal(guessed.changes.length,0);assert.match(guessed.ignored[0],/Joining Date "5\/1\/19" is not a date read without guessing/);
  const future=change({joiningDate:''},'01-01-2090');
  assert.equal(future.changes.length,0);assert.match(future.ignored[0],/after today/);
});

const admin={actor:'hr-test',permissions:{hrDesktopAccess:['Master Configuration','Employee Master']}};
const line=(id,employeeId,name,data={},sources=[])=>({id,name,site_code:'WCL-MAJRI',employee_id:employeeId,data:{employeeId,name,...data},sources});
function database(register){
  const statements=[];
  const db={release(){},query:async(sql,params)=>{
    statements.push({sql,params});
    if(sql.includes("FROM hr_records WHERE kind='sites'"))return {rows:[{id:'30000000-0000-4000-8000-000000000001',code:'WCL-MAJRI',name:'Majri OC'}]};
    if(sql.includes('FROM hr_employee_master_register WHERE'))return {rows:register};
    return {rows:[],rowCount:1};
  }};
  return {statements,pool:{connect:async()=>db,query:async()=>({rows:[]})}};
}

test('Update from Excel saves the Joining Date, replaces an earlier Edit of it and audits before and after',async()=>{
  const register=[
    line('10000000-0000-4000-8000-000000000001','CMLL101','RAM KUMAR',{sourceOverrides:{DOJ:'01-05-2019'}}),
    line('10000000-0000-4000-8000-000000000002','CMLL102','SITA DEVI',{},[{label:'x',fields:[['DATE OF JOINING','09/11/2026']]}]),
  ];
  const rows=[{employeeId:'CMPL101',sheet:'S',row:2,values:{name:'RAM KUMAR',joiningDate:'09-11-2026'}},
    {employeeId:'CMPL102',sheet:'S',row:3,values:{name:'SITA DEVI',joiningDate:'2026-11-09'}}];
  const {pool,statements}=database(register);
  const preview=await createEmployeeMasterUpdate(pool).updateEmployeeMasterFromExcel(admin,{rows});
  assert.deepEqual([preview.updated,preview.same,preview.fieldCounts],[1,1,{joiningDate:1}]);
  assert.deepEqual(preview.updatedList[0].changes.map(c=>[c.field,c.from,c.to]),[['joiningDate','01-05-2019','09-11-2026']]);
  assert.equal(statements.some(({sql})=>/^\s*(UPDATE|INSERT)/i.test(sql)),false,'the preview writes nothing');
  const applied=database(register);
  await createEmployeeMasterUpdate(applied.pool,{approve:async()=>({})}).updateEmployeeMasterFromExcel(admin,{rows,apply:true,file:'Joining.xlsx'});
  const updates=applied.statements.filter(({sql})=>sql.includes('UPDATE hr_employee_master_register'));
  assert.equal(updates.length,2);
  const [patch]=JSON.parse(updates[0].params[0]);
  assert.deepEqual([patch.patch,patch.detail.before,patch.detail.after],[{joiningDate:'09-11-2026'},{joiningDate:'01-05-2019'},{joiningDate:'09-11-2026'}]);
  assert.match(updates[1].sql,/sourceOverrides/);assert.ok(updates[1].params[1].includes('DOJ')&&updates[1].params[1].includes('JOININGDATE'));
  assert.equal(applied.statements.at(-1).sql,'COMMIT');
});

test('the feed sends Employee Master joining dates: after the first date asked in joinings, earlier ones in joinedEarlier',async()=>{
  const register=registerJoinings([
    {employee_code:'CMLL101',number:'101',site:'Majri OB',uploaded:'09-11-2026',office:'',overrides:null,written:null},
    {employee_code:'CMLL102',number:'102',site:'Majri OB',uploaded:'',office:'',overrides:null,written:['01/05/2019']},
    {employee_code:'CMLL103',number:'103',site:'Majri OB',uploaded:'',office:'',overrides:null,written:['5/1/19']},
    {employee_code:'CMLL104',number:'104',site:'Majri OB',uploaded:'',office:'',overrides:null,written:null},
    {employee_code:'CMLL105',number:'105',site:'Majri OB',uploaded:'10-11-2026',office:'',overrides:null,written:null},
    {employee_code:'CMPL105',number:'105',site:'Sasti OB',uploaded:'12-11-2026',office:'',overrides:null,written:null},
    {employee_code:'CMLL21365',number:'21365',site:'Majri OB',uploaded:'20-11-2026',office:'',overrides:null,written:null},
    {employee_code:'',number:'',site:'Majri OB',uploaded:'20-11-2026',office:'',overrides:null,written:null},
  ]);
  assert.deepEqual(register.list.map(item=>[item.number,item.date]),[['101','2026-11-09'],['102','2019-05-01'],['21365','2026-11-20']]);
  assert.equal(register.unclear,2,'5/1/19, and one number on two lines with two dates');
  const form=[{employee_code:'CMPL21365',number:'21365',joining_date:'2026-11-12',site:'Majri OB'}];
  const feed=leaveOdFeed([],[],[],[],form,register,'2026-11-01');
  assert.deepEqual(feed.joinings,[{employeeCode:'CMLL101',number:'101',date:'2026-11-09',site:'Majri OB',source:'Employee Master'},
    {employeeCode:'CMPL21365',number:'21365',date:'2026-11-12',site:'Majri OB'}],'the joining form wins for a number that has both');
  assert.deepEqual(feed.joinedEarlier,['102']);
  assert.deepEqual(feed.joinedEarlierDates,[{number:'102',date:'2019-05-01',site:'Majri OB'}],'the real date is sent, not only the number');
  const old=leaveOdFeed([],[],[],[],[{employee_code:'CMPL7',number:'7',joining_date:'2023-03-14',site:'Sasti OB'},...form],register,'2026-11-01');
  assert.deepEqual(old.joinedEarlierDates,[{number:'7',date:'2023-03-14',site:'Sasti OB'},{number:'102',date:'2019-05-01',site:'Majri OB'}],'a joining form dated before the month is sent with its date too');
  assert.deepEqual(old.joinings.map(j=>j.number),['101','21365']);
  assert.equal(feed.leftOut.joinings,2);

  let clock=1000,reads=0;
  const pool={query:async sql=>{if(sql.includes('FROM hr_employee_master_register m'))reads++;
    return {rows:sql.includes('FROM hr_employee_master_register m')?[{employee_code:'CMLL101',number:'101',site:'Majri OB',uploaded:'09-11-2026',office:'',overrides:null,written:null}]:[]};}};
  const key='k'.repeat(40),api=createMisLeaveOd(pool,{syncKey:key,now:()=>clock});
  const answer=await api.misLeaveOd(key,{from:'2026-11-01',to:'2026-11-30'});
  assert.deepEqual(answer.joinings.map(j=>[j.number,j.date]),[['101','2026-11-09']]);
  await api.misLeaveOd(key,{from:'2026-11-01',to:'2026-11-30'});
  assert.equal(reads,1,'Employee Master is read once, then kept');
  clock+=REGISTER_JOININGS_MS+1;
  await api.misLeaveOd(key,{from:'2026-12-01',to:'2026-12-31'});
  assert.equal(reads,2);
});
