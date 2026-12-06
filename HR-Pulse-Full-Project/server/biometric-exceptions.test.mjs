import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createBiometricExceptions,exceptionRanges,rangesFor,exemptOn,presentOnLockedDays,NOT_WORKED,undoLockedDays,TAKEN_BACK,WAS_PATTERN,LOCKED_REMARK,NOT_IN_FORCE} from './biometric-exceptions.mjs';
import {buildRegister} from './attendance-register.mjs';
import {evaluateDay} from './attendance-policy.mjs';

const admin = {actor:'hr-admin',permissions:{hrDesktopAccess:['Master Configuration','Employee Master']}};
const TODAY = '2026-11-28';
const line = (employeeId,name,designation,extra={}) => ({id:'r-'+employeeId,site_id:'30000000-0000-4000-8000-000000000001',site_name:'Majri OB',name,
  data:{employeeId,name,designation,department:'STORE',status:'ACTIVE',...extra}});

test('an employee on the list is exempt from punching for the days of the entry, and only those days', () => {
  const ranges = new Map([['101',[{from:'2026-11-24',to:''}]],['102',[{from:'2026-11-20',to:'2026-11-23'}]]]);
  assert.deepEqual(rangesFor(ranges,'CMPL101'),[{from:'2026-11-24',to:''}]);
  assert.deepEqual(rangesFor(ranges,'CMLL0101'),[{from:'2026-11-24',to:''}]);
  assert.deepEqual(rangesFor(ranges,'CMLL999'),[]);
  assert.equal(exemptOn(rangesFor(ranges,'101'),'2026-11-23'),false);
  assert.equal(exemptOn(rangesFor(ranges,'101'),'2026-11-24'),true);
  assert.equal(exemptOn(rangesFor(ranges,'102'),'2026-11-23'),true);
  assert.equal(exemptOn(rangesFor(ranges,'102'),'2026-11-24'),false);
  // One punch is a miss punch for everybody else; an exempt day is Present with no late, early or cut.
  assert.equal(evaluateDay({inMinute:600,designation:'STORE KEEPER'}).status,'MP');
  assert.deepEqual(evaluateDay({inMinute:600,designation:'STORE KEEPER',exempt:true}),
    {status:'P',exempt:true,missPunch:false,workedMinutes:null,late:false,early:false,gatePassMinutes:0,gatePassDeduction:0});
});

test('the register marks an exempt employee present by itself; holidays and the others are as before', () => {
  const employees = [
    {id:'a',code:'CMLL101',name:'ON THE LIST',site:'Majri OB',siteId:'s1',designation:'STORE KEEPER',exceptions:[{from:'2026-11-24',to:'2026-11-27'}]},
    {id:'b',code:'CMLL104',name:'NOT ON THE LIST',site:'Majri OB',siteId:'s1',designation:'HELPER'},
  ];
  const register = buildRegister({from:'2026-11-22',to:'2026-11-28',today:TODAY,employees,
    punches:[{employeeId:'a',at:'2026-11-26 11:40'},{employeeId:'b',at:'2026-11-26 05:55'},{employeeId:'b',at:'2026-11-26 14:05'}],
    holidays:[{date:'2026-11-25',siteId:'',name:'Site Holiday'}]});
  const [listed,other] = register.rows;
  assert.deepEqual(listed.days.map(day=>day.status),['A','A','P','H','P','P','A']);
  assert.deepEqual(listed.days.map(day=>Boolean(day.biometricException)),[false,false,true,true,true,true,false]);
  assert.equal(listed.days[2].note,'Biometric exception: marked present, no punch needed');
  // A single late punch on an exempt day is still Present: no miss punch, no late mark.
  assert.deepEqual([listed.days[4].status,listed.days[4].missPunch,listed.days[4].late,listed.days[4].in],['P',false,false,'11:40']);
  assert.equal(listed.exempt,true);
  assert.equal(listed.biometricException,true);
  assert.equal(listed.summary.full,3);
  // Everyone else follows the biometric process exactly as before.
  assert.deepEqual(other.days.map(day=>day.status),['A','A','A','H','P','A','A']);
  assert.equal(other.exempt,false);
  assert.equal(other.biometricException,undefined);
  assert.equal(other.days.some(day=>'biometricException' in day),false);
});

test('reading who is exempt never fails the attendance register', async () => {
  const seen = [];
  const ranges = await exceptionRanges({query:async(sql,params)=>{seen.push({sql,params});return {rows:[
    {number:'101',from_date:'2026-11-24',to_date:''},{number:'101',from_date:'2026-10-01',to_date:'2026-10-05'},
    {number:'102',from_date:'2026-11-28',to_date:'2026-11-27'}]};}},'2026-11-01','2026-11-30');
  assert.match(seen[0].sql,/FROM hr_biometric_exceptions WHERE from_date<=\$2::date AND \(to_date IS NULL OR to_date>=\$1::date\)/);
  assert.deepEqual(seen[0].params,['2026-11-01','2026-11-30']);
  assert.deepEqual([...ranges],[['101',[{from:'2026-11-24',to:''},{from:'2026-10-01',to:'2026-10-05'}]]]);   // added and removed the same day: never exempt
  // The table is made at start-up: a server that has not restarted yet exempts nobody.
  assert.equal((await exceptionRanges({query:async()=>{throw Object.assign(new Error('relation does not exist'),{code:'42P01'});}},'2026-11-01','2026-11-30')).size,0);
  assert.equal((await exceptionRanges({query:async()=>undefined},'2026-11-01','2026-11-30')).size,0);
  await assert.rejects(exceptionRanges({query:async()=>{throw new Error('connection lost');}},'2026-11-01','2026-11-30'),/connection lost/);
});

function database({lines=[],active=false,entry=null}={}) {
  const statements = [];
  const db = {release(){},query:async(sql,params)=>{
    statements.push({sql,params});
    if (sql.includes('FROM lines')) return {rows:lines};
    if (sql.includes('WHERE employee_number=$1 AND removed_at IS NULL')) {
      const current = active === true ? {id:'old',to_date:''} : active || null;
      return {rows:current?[current]:[],rowCount:current?1:0};
    }
    if (sql.includes('FROM hr_biometric_exceptions') && sql.includes('FOR UPDATE')) return {rows:entry?[entry]:[]};
    if (sql.includes('hr_dat_final')) return {rows:[],rowCount:0};
    return {rows:[],rowCount:1};
  }};
  return {statements,pool:{connect:async()=>db,query:db.query}};
}
const writes = statements => statements.filter(({sql})=>/^\s*(INSERT|UPDATE|DELETE)/i.test(sql));

test('adding takes the employee from Employee Master by Employee ID and keeps who, from when and why', async () => {
  const {pool,statements} = database({lines:[line('CMLL101','STORE KEEPER ONE','STORE KEEPER')]});
  const service = createBiometricExceptions(pool,{today:()=>TODAY});
  const result = await service.addBiometricException(admin,{employeeId:'cmpl 101',fromDate:'2026-11-24',reason:'Works from the stores office'});
  assert.deepEqual({...result,id:''},{added:true,id:'',employeeId:'CMLL101',name:'STORE KEEPER ONE',fromDate:'2026-11-24',toDate:'',lockedDaysPresent:0,lockedDaysUndone:0});
  const [insert,audit] = writes(statements), locked = writes(statements).find(({sql})=>sql.includes("SET status='P'"));
  assert.match(insert.sql,/INSERT INTO hr_biometric_exceptions\(id,employee_number,employee_id,name,site_id,site,department,designation,from_date,to_date,reason,added_by\)/);
  assert.deepEqual(insert.params.slice(1),['101','CMLL101','STORE KEEPER ONE','30000000-0000-4000-8000-000000000001','Majri OB','STORE','STORE KEEPER','2026-11-24',null,'Works from the stores office','hr-admin']);
  assert.match(audit.sql,/INSERT INTO hr_audit/);
  // Days already locked in the Final Report are made present in the same transaction (none locked here).
  assert.match(locked.sql,/UPDATE hr_dat_final f SET status='P'/);
  assert.equal(locked.params[0],'101');
  assert.equal(writes(statements).filter(({sql})=>!sql.includes("hr_dat_final")||sql.includes("SET status='P'")).length,3);
  assert.equal(statements.at(-1).sql,'COMMIT');
  // The date defaults to today.
  const later = database({lines:[line('CMLL101','STORE KEEPER ONE','STORE KEEPER')]});
  assert.equal((await createBiometricExceptions(later.pool,{today:()=>TODAY}).addBiometricException(admin,{employeeId:'101',reason:'No machine at this office'})).fromDate,TODAY);
});

test('From date and To date: the entry keeps its last exempt day and the register stops exempting after it', async () => {
  const {pool,statements} = database({lines:[line('CMLL101','STORE KEEPER ONE','STORE KEEPER')]});
  const result = await createBiometricExceptions(pool,{today:()=>TODAY}).addBiometricException(admin,{employeeId:'CMLL101',fromDate:'2026-11-24',toDate:'2026-12-10',reason:'Works from the stores office'});
  assert.equal(result.toDate,'2026-12-10');
  const [insert,audit] = writes(statements);
  assert.deepEqual(insert.params.slice(8,10),['2026-11-24','2026-12-10']);
  assert.equal(audit.params[2].toDate,'2026-12-10');
  const ranges = [{from:'2026-11-24',to:'2026-12-10'}];
  assert.deepEqual(['2026-11-23','2026-11-24','2026-12-10','2026-12-11'].map(date=>exemptOn(ranges,date)),[false,true,true,false]);
  // Refused: To before From, not a date, more than a year.
  const add = input => createBiometricExceptions(database({lines:[line('CMLL101','STORE KEEPER ONE','STORE KEEPER')]}).pool,{today:()=>TODAY})
    .addBiometricException(admin,{employeeId:'CMLL101',fromDate:'2026-11-24',reason:'A real reason',...input});
  await assert.rejects(add({toDate:'2026-11-23'}),/To date cannot be before From date/);
  await assert.rejects(add({toDate:'10-12-2026'}),/last day of the exemption/);
  await assert.rejects(add({toDate:'2027-11-25'}),/at most 366 days/);
  assert.equal((await add({toDate:'2026-11-24'})).toDate,'2026-11-24');
});

test('an entry whose To date has passed is closed when the person is added again; one still running is refused', async () => {
  const one = [line('CMLL101','STORE KEEPER ONE','STORE KEEPER')];
  const ended = database({lines:one,active:{id:'old',to_date:'2026-11-20'}});
  await createBiometricExceptions(ended.pool,{today:()=>TODAY}).addBiometricException(admin,{employeeId:'CMLL101',fromDate:'2026-11-25',reason:'Back at the stores office'});
  const [close,insert] = writes(ended.statements);
  assert.match(close.sql,/UPDATE hr_biometric_exceptions SET removed_by=\$2,removed_at=now\(\),remove_reason=\$3 WHERE id=\$1/);
  assert.deepEqual(close.params,['old','hr-admin','Exemption period ended 20-11-2026']);
  assert.match(insert.sql,/INSERT INTO hr_biometric_exceptions/);
  const running = database({lines:one,active:{id:'old',to_date:'2026-12-10'}});
  await assert.rejects(createBiometricExceptions(running.pool,{today:()=>TODAY}).addBiometricException(admin,{employeeId:'CMLL101',fromDate:'2026-12-20',reason:'Another period'}),
    {status:409,message:/already on the exception list up to 10-12-2026/});
  // Removing an entry that already ended keeps its own To date.
  const id = '40000000-0000-4000-8000-000000000001';
  const gone = database({entry:{id,employee_id:'CMLL101',name:'STORE KEEPER ONE',site:'Majri OB',from_date:'2026-11-01',to_date:'2026-11-10'}});
  assert.deepEqual(await createBiometricExceptions(gone.pool,{today:()=>TODAY}).removeBiometricException(admin,id,{reason:'Period is over'}),{removed:true,lastDay:'2026-11-10'});
});

test('what is refused: no Master Configuration, an unknown or doubled ID, a driver, a person who left, a second entry, a bad date or no reason', async () => {
  const add = (setup,input,profile=admin) => createBiometricExceptions(database(setup).pool,{today:()=>TODAY}).addBiometricException(profile,{fromDate:'2026-11-24',reason:'A real reason',...input});
  const one = [line('CMLL101','STORE KEEPER ONE','STORE KEEPER')];
  await assert.rejects(add({lines:one},{employeeId:'CMLL101'},{actor:'x',permissions:{hrDesktopAccess:['Employee Master']}}),{status:403});
  await assert.rejects(add({lines:one},{employeeId:'LEFT'}),/valid Employee ID/);
  await assert.rejects(add({lines:[]},{employeeId:'CMLL999'}),{status:404});
  await assert.rejects(add({lines:[...one,line('CMPL101','ANOTHER LINE','HELPER')]},{employeeId:'CMLL101'}),{status:409,message:/more than one line/});
  await assert.rejects(add({lines:[line('CMLL102','DRIVER ONE','TIPPER DRIVER')]},{employeeId:'CMLL102'}),{status:409,message:/trip card and logbook/});
  await assert.rejects(add({lines:[line('CMLL103','LEFT ONE','HELPER',{status:'Left'})]},{employeeId:'CMLL103'}),{status:409,message:/has left/});
  await assert.rejects(add({lines:one,active:true},{employeeId:'CMLL101'}),{status:409,message:/already on the exception list/});
  await assert.rejects(add({lines:one},{employeeId:'CMLL101',reason:'no'}),/Write why/);
  await assert.rejects(add({lines:one},{employeeId:'CMLL101',fromDate:'24-11-2026'}),/date the exemption starts/);
  await assert.rejects(add({lines:one},{employeeId:'CMLL101',fromDate:'2026-08-01'}),/62 days back/);
  await assert.rejects(add({lines:one},{employeeId:'CMLL101',fromDate:'2027-02-01'}),/31 days ahead/);
});

test('removing ends the exemption with yesterday and keeps the entry', async () => {
  const id = '40000000-0000-4000-8000-000000000001';
  const {pool,statements} = database({entry:{id,employee_id:'CMLL101',name:'STORE KEEPER ONE',site:'Majri OB',from_date:'2026-11-24'}});
  const service = createBiometricExceptions(pool,{today:()=>TODAY});
  await assert.rejects(service.removeBiometricException(admin,id,{reason:'x'}),/Write why/);
  assert.deepEqual(await service.removeBiometricException(admin,id,{reason:'Back on site duty'}),{removed:true,lastDay:'2026-11-27'});
  const [update,audit] = writes(statements);
  assert.match(update.sql,/UPDATE hr_biometric_exceptions SET to_date=\$2::date,removed_by=\$3,removed_at=now\(\),remove_reason=\$4 WHERE id=\$1/);
  assert.deepEqual(update.params,[id,'2026-11-27','hr-admin','Back on site duty']);
  assert.match(audit.sql,/INSERT INTO hr_audit/);
  assert.equal(statements.some(({sql})=>/DELETE/i.test(sql)),false);
  await assert.rejects(createBiometricExceptions(database().pool,{today:()=>TODAY}).removeBiometricException(admin,id,{reason:'Back on site duty'}),{status:404});
});

test('the list and the Employee Master search stay inside the login\'s sites', async () => {
  const {pool,statements} = database({lines:[line('CMLL101','STORE KEEPER ONE','STORE KEEPER'),line('CMLL102','DRIVER ONE','TIPPER DRIVER')]});
  const service = createBiometricExceptions(pool,{today:()=>TODAY});
  const found = await service.biometricExceptions(admin,new URLSearchParams({find:'one'}));
  assert.deepEqual(found.employees.map(person=>[person.employeeId,person.name,person.site,person.driver,person.onList]),[['CMLL101','STORE KEEPER ONE','Majri OB',false,false],['CMLL102','DRIVER ONE','Majri OB',true,false]]);
  assert.match(statements[0].sql,/\(\$1::uuid\[\] IS NULL OR site_id=ANY\(\$1\)\)/);
  assert.deepEqual(await service.biometricExceptions(admin,new URLSearchParams({find:'x'})),{employees:[]});
  statements.length = 0;
  const list = await service.biometricExceptions(admin,new URLSearchParams());
  assert.deepEqual([list.today,list.entries],[TODAY,[]]);
  assert.match(statements[0].sql,/\(\$1::uuid\[\] IS NULL OR x\.site_id=ANY\(\$1\)\) AND \(\$2 OR x\.removed_at IS NULL\)/);
  assert.deepEqual(statements[0].params,[null,false]);
});

test('the table is made at start-up with the attendance schema', () => {
  const schema = readFileSync(new URL('./attendance-schema.sql',import.meta.url),'utf8');
  assert.match(schema,/CREATE TABLE IF NOT EXISTS hr_biometric_exceptions\(/);
  assert.match(schema,/CREATE UNIQUE INDEX IF NOT EXISTS hr_biometric_exceptions_active ON hr_biometric_exceptions\(employee_number\) WHERE removed_at IS NULL/);
  // The list is a master the owner keeps: no start-up purge may empty it (it was emptied at every start from 28 to 29 Nov 2026).
  for (const purge of schema.match(/TRUNCATE[^;]*;/gi) || []) assert.doesNotMatch(purge,/hr_biometric_exceptions/);
  assert.doesNotMatch(schema,/DELETE\s+FROM\s+hr_biometric_exceptions|DROP\s+TABLE[^;]*hr_biometric_exceptions/i);
});

test('a listed employee is present on days already locked in the Final Report (owner, 3 Dec 2026)', async () => {
  const statements = [];
  const db = {query:async(sql,params)=>{
    statements.push({sql,params});
    if (sql.includes('UPDATE hr_dat_final')) return {rows:[],rowCount:4};
    if (sql.includes('JOIN hr_dat_locks')) return {rows:[
      {number:'1408',code:'CMLL1408',name:'PM ONE',designation:'PROJECT MANAGER',department:'ADMIN',site_id:'s1',day:'2026-11-02',key:'1408'},
      {number:'1408',code:'CMLL1408',name:'PM ONE',designation:'PROJECT MANAGER',department:'ADMIN',site_id:'s1',day:'2026-11-03',key:null}]};
    return {rows:[],rowCount:2};
  }};
  const calendar = async (_db,codes,from,to) => { assert.deepEqual([codes,from,to],[['CMLL1408'],'2026-11-02','2026-11-03']);
    return {rows:[{code:'CMLL1408',days:[{date:'2026-11-03',calendar:'H'}]}]}; };
  assert.deepEqual(await presentOnLockedDays(db,{number:'1408',today:()=>TODAY,calendar}),{updated:4,added:2});
  // Only days biometric left not worked turn P; leave, holiday, OD and P* stay as locked.
  assert.deepEqual(NOT_WORKED,['A','MP','HD','DO','HM']);
  assert.deepEqual(statements[0].params,['1408','Biometric exception: present, no punch needed',NOT_WORKED]);
  // A locked day with no line of the person gets one: P, or the day's holiday; the person's own key is kept.
  const insert = statements.at(-1);
  assert.match(insert.sql,/INSERT INTO hr_dat_final/);
  assert.deepEqual(insert.params[1],['2026-11-02','2026-11-03']);
  assert.deepEqual(insert.params[2],['1408','EX-CMLL1408']);
  assert.deepEqual(insert.params[7],['P','PH']);
  // Nothing locked and missing: no calendar read, no insert.
  const quiet = [];
  assert.deepEqual(await presentOnLockedDays({query:async(sql)=>{quiet.push(sql);return {rows:[],rowCount:0};}},{calendar:()=>assert.fail('not read')}),{updated:0,added:0});
  assert.equal(quiet.length,2);
});

test('the list as shown decides: a removed entry met by a new one, or removed the day it was added, exempts no day (owner, 3 Dec 2026)', async () => {
  // 21808 was put on the list from 01-11-2026, removed, and put on again for 11-11-2026 to 30-11-2026: the roster showed him
  // present from 01-11. Adding him again now takes back the removed entry and the locked days it alone made present.
  const statements = [];
  const db = {release(){},query:async(sql,params)=>{
    statements.push({sql,params});
    if (sql.includes('FROM lines')) return {rows:[line('CMLL21808','NIJAMUDDEEN','AUTO ELECTRICIAN')]};
    if (sql.includes('WHERE employee_number=$1 AND removed_at IS NULL')) return {rows:[]};
    if (/^\s*WITH hit AS/.test(sql)) return {rows:[{number:'21808'}]};
    if (sql.includes('UPDATE hr_dat_final f SET status=substring')) return {rows:[],rowCount:9};
    if (sql.includes('DELETE FROM hr_dat_final')) return {rows:[],rowCount:1};
    if (sql.includes('UPDATE hr_dat_final')) return {rows:[],rowCount:0};
    return {rows:[],rowCount:1};
  }};
  const result = await createBiometricExceptions({connect:async()=>db,query:db.query},{today:()=>'2026-12-03'})
    .addBiometricException(admin,{employeeId:'CMLL21808',fromDate:'2026-11-11',toDate:'2026-11-30',reason:'NO PUNCH'});
  assert.equal(result.lockedDaysUndone,10);
  const take = statements.find(({sql})=>/^\s*WITH hit AS/.test(sql));
  assert.deepEqual(take.params,['21808',TAKEN_BACK]);
  assert.match(take.sql,/SET to_date=o\.from_date-1/);
  assert.match(take.sql,/n\.from_date<=o\.to_date AND \(n\.to_date IS NULL OR n\.to_date>=o\.from_date\)/);
  assert.match(take.sql,/::date AS same_day/);   // also an ended entry closed the day it was added
  // Take back and undo come before the locked days are made present for the new dates.
  const order = ['WITH hit AS','SET status=substring','DELETE FROM hr_dat_final',"SET status='P'"].map(part=>statements.findIndex(({sql})=>sql.includes(part)));
  assert.deepEqual([...order].sort((a,b)=>a-b),order);
  assert.ok(statements.some(({sql,params})=>sql.includes("'REPLACED'")&&params[2].restored===9&&params[2].removed===1));
  assert.equal(statements.at(-1).sql,'COMMIT');

  // Removed on the day it was added: taken back whole, and its locked days go back.
  const id = '40000000-0000-4000-8000-000000000001';
  const {pool,statements:seen} = database({entry:{id,employee_number:'21808',employee_id:'CMLL21808',name:'NIJAMUDDEEN',site:'Majri OB',from_date:'2026-11-01',to_date:'',added_day:'2026-12-03'}});
  const removed = await createBiometricExceptions(pool,{today:()=>'2026-12-03'}).removeBiometricException(admin,id,{reason:'Wrong From date'});
  assert.deepEqual(removed,{removed:true,lastDay:'2026-10-31',takenBack:true,lockedDaysUndone:0});
  const update = seen.find(({sql})=>sql.startsWith('UPDATE hr_biometric_exceptions'));
  assert.deepEqual(update.params,[id,'2026-10-31','hr-admin','Wrong From date; '+TAKEN_BACK]);
  assert.ok(seen.some(({sql,params})=>sql.includes('UPDATE hr_dat_final f SET status=substring')&&params[0]==='21808'&&params[2]===WAS_PATTERN));
  assert.equal(new RegExp(WAS_PATTERN).exec(LOCKED_REMARK+' (was MP)')[1],'MP');
  // Removed on a later day: ends with yesterday as before, nothing taken back.
  const later = database({entry:{id,employee_number:'21808',employee_id:'CMLL21808',name:'NIJAMUDDEEN',site:'Majri OB',from_date:'2026-11-01',to_date:'',added_day:'2026-12-01'}});
  assert.deepEqual(await createBiometricExceptions(later.pool,{today:()=>'2026-12-03'}).removeBiometricException(admin,id,{reason:'Back on site duty'}),{removed:true,lastDay:'2026-12-02'});
  assert.equal(later.statements.some(({sql})=>sql.includes('hr_dat_final')),false);
});

test('undoing locked days touches only days no entry covers, and only what the exception wrote', async () => {
  const seen = [];
  const db = {query:async(sql,params)=>{seen.push({sql,params});return {rows:[],rowCount:sql.startsWith('UPDATE')?2:1};}};
  assert.deepEqual(await undoLockedDays(db,{number:'21808'}),{restored:4,removed:1});
  const [restore,remove,relock] = seen;
  assert.match(relock.sql,/SET status='A',bio_status='',remark=\$3/);
  assert.match(relock.sql,/f\.status='P' AND f\.remark=\$2 AND f\.bio_status='P'/);
  assert.deepEqual(relock.params,['21808',LOCKED_REMARK,NOT_IN_FORCE]);
  assert.match(restore.sql,/SET status=substring\(f\.remark from \$3\),remark=''/);
  assert.match(restore.sql,/starts_with\(f\.remark,\$2\|\|' \(was '\)/);
  assert.match(remove.sql,/f\.status='P' AND f\.remark=\$2 AND f\.bio_status=''/);
  for (const {sql} of seen) assert.match(sql,/NOT EXISTS \(SELECT 1 FROM hr_biometric_exceptions x WHERE x\.employee_number=hr_employee_number\(f\.employee_code\)\s+AND x\.from_date<=f\.day AND \(x\.to_date IS NULL OR f\.day<=x\.to_date\)\)/);
  assert.deepEqual(seen.map(({params})=>params[0]),['21808','21808','21808']);
  // At start-up both run for everybody.
  const start = readFileSync(new URL('./index.mjs',import.meta.url),'utf8');
  assert.ok(start.indexOf('await takeBackReplaced(pool)')>0 && start.indexOf('await takeBackReplaced(pool)')<start.indexOf('await presentOnLockedDays(pool)'));
});
