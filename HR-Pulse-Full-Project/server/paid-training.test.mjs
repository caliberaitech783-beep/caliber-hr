import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createPaidTraining,checkTrainingForm,trainingDays,trainingAmount} from './paid-training.mjs';

const admin = {actor:'hr-admin',permissions:{hrDesktopAccess:['Master Configuration','Employee Master']}};
const TODAY = '2026-12-01';
const line = (employeeId,name,designation,extra={}) => ({id:'r-'+employeeId,site_id:'30000000-0000-4000-8000-000000000001',site_name:'Majri OB',name,
  data:{employeeId,name,designation,department:'',status:'ACTIVE',...extra}});
const form = (extra={}) => ({employeeId:'CMLL101',trainingType:'New vehicle / equipment',vehicle:'Dumper',trainer:'R. Kumar',fromDate:'2026-11-25',toDate:'2026-11-29',rate:500,remarks:'',...extra});

function database({lines=[],clash=null,entry=null}={}) {
  const statements = [];
  const db = {release(){},query:async(sql,params)=>{
    statements.push({sql,params});
    if (sql.includes('FROM lines')) return {rows:lines};
    if (sql.includes('FROM hr_paid_trainings') && sql.includes('LIMIT 1')) return {rows:clash?[clash]:[]};
    if (sql.includes('FROM hr_paid_trainings') && sql.includes('FOR UPDATE')) return {rows:entry?[entry]:[]};
    return {rows:[],rowCount:1};
  }};
  return {statements,pool:{connect:async()=>db,query:db.query}};
}
const writes = statements => statements.filter(({sql})=>/^\s*(INSERT|UPDATE|DELETE)/i.test(sql));
const service = pool => createPaidTraining(pool,{today:()=>TODAY});

test('days count both dates and the amount is days × rate to the paisa', () => {
  assert.equal(trainingDays('2026-11-25','2026-11-29'),5);
  assert.equal(trainingDays('2026-11-30','2026-12-01'),2);
  assert.equal(trainingDays('2026-11-29','2026-11-25'),0);
  assert.equal(trainingAmount(3,333.33),999.99);
  const checked = checkTrainingForm(form({rate:'450.50'}),TODAY);
  assert.deepEqual([checked.days,checked.rate,checked.amount],[5,450.5,2252.5]);
});

test('the form is refused until it is complete and sensible', () => {
  const refused = (extra,pattern) => assert.throws(()=>checkTrainingForm(form(extra),TODAY),pattern);
  refused({trainingType:'Picnic'},/Choose the training type/);
  refused({trainer:' '},/trainer's name/);
  refused({toDate:'2026-11-20'},/cannot end before it starts/);
  refused({fromDate:'2026-08-01',toDate:'2026-08-02'},/at most 92 days back/);
  refused({fromDate:'2027-01-05',toDate:'2027-01-06'},/at most 31 days ahead/);
  refused({fromDate:'2026-09-01',toDate:'2026-12-01'},/at most 90 days/);
  refused({rate:0},/rate per day/);
  refused({rate:10001},/rate per day/);
  refused({rate:12.345},/rate per day/);
  refused({fromDate:'2026-02-30'},/date the training starts/);
});

test('a driver or operator of Employee Master is saved with the server\'s days and amount, and audited', async () => {
  const {pool,statements} = database({lines:[line('CMLL101','DUMPER OPERATOR ONE','DUMPER OPERATOR')]});
  const result = await service(pool).addPaidTraining(admin,form({employeeId:'CMPL0101',days:99,amount:1}));
  assert.deepEqual({...result,id:undefined},{added:true,id:undefined,employeeId:'CMLL101',name:'DUMPER OPERATOR ONE',fromDate:'2026-11-25',toDate:'2026-11-29',days:5,amount:2500});
  const [insert,audit] = writes(statements);
  assert.match(insert.sql,/INSERT INTO hr_paid_trainings/);
  assert.deepEqual(insert.params.slice(1),['101','CMLL101','DUMPER OPERATOR ONE','30000000-0000-4000-8000-000000000001','Majri OB','','DUMPER OPERATOR',
    'New vehicle / equipment','Dumper','R. Kumar','2026-11-25','2026-11-29',5,500,2500,'','hr-admin']);
  assert.match(audit.sql,/'ADD','paidTrainings'/);
  assert.equal(audit.params[2].amount,2500);
  assert.ok(statements.some(({sql})=>sql==='COMMIT'));
  assert.ok(statements.some(({sql,params})=>/pg_advisory_xact_lock/.test(sql)&&params[0]==='paid-training:101'));
});

test('staff, a person who has left, a number on two lines and overlapping dates are refused, and nothing is written', async () => {
  const refused = async (options,pattern,input=form()) => {
    const {pool,statements} = database(options);
    await assert.rejects(service(pool).addPaidTraining(admin,input),pattern);
    assert.deepEqual(writes(statements),[]);
    assert.ok(statements.some(({sql})=>sql==='ROLLBACK'));
  };
  await refused({lines:[line('CMLL101','TRAINER ONE','DRIVER TRAINER')]},/not a driver or an operator/);
  await refused({lines:[line('CMLL101','DEO ONE','DATA ENTRY OP')]},/not a driver or an operator/);
  await refused({lines:[line('CMLL101','DRIVER ONE','TIPPER DRIVER',{status:'left'})]},/has left/);
  await refused({lines:[line('CMLL101','A','TIPPER DRIVER'),line('CMPL101','B','TIPPER DRIVER')]},/more than one line/);
  await refused({lines:[]},/not in Employee Master/);
  await refused({lines:[line('CMLL101','DRIVER ONE','TIPPER DRIVER')],clash:{from_date:'27-11-2026',to_date:'30-11-2026'}},/already has a paid training from 27-11-2026 to 30-11-2026/);
  // A department of drivers makes a helper title a driver too.
  const {pool} = database({lines:[line('CMLL101','HELPER ONE','HELPER',{department:'DRIVER'})]});
  assert.equal((await service(pool).addPaidTraining(admin,form())).added,true);
});

test('cancelling keeps the form with who, when and why; only Master Configuration may use the master', async () => {
  const {pool,statements} = database({entry:{id:'x',employee_id:'CMLL101',name:'DRIVER ONE',site:'Majri OB',from_date:'2026-11-25',to_date:'2026-11-29',amount:2500}});
  await assert.rejects(service(pool).cancelPaidTraining(admin,'x',{reason:'no'}),/5 to 500/);
  assert.deepEqual(await service(pool).cancelPaidTraining(admin,'x',{reason:'Training postponed'}),{cancelled:true});
  const [update,audit] = writes(statements);
  assert.match(update.sql,/UPDATE hr_paid_trainings SET cancelled_by=\$2,cancelled_at=now\(\),cancel_reason=\$3/);
  assert.deepEqual(update.params,['x','hr-admin','Training postponed']);
  assert.match(audit.sql,/'CANCEL','paidTrainings'/);
  assert.equal(writes(statements).some(({sql})=>/DELETE/i.test(sql)),false);
  await assert.rejects(service(pool).paidTrainings({actor:'x',permissions:{hrDesktopAccess:['Employee Master']}},new URLSearchParams()),/Master Configuration access/);
});

test('the find marks who can be taken; the table is made at start-up and kept out of the purge', async () => {
  const {pool} = database({lines:[line('CMLL101','DRIVER ONE','TIPPER DRIVER'),line('CMLL102','TRAINER ONE','DRIVER TRAINER')]});
  const {employees} = await service(pool).paidTrainings(admin,new URLSearchParams('find=one'));
  assert.deepEqual(employees.map(person=>[person.employeeId,person.driverOrOperator]),[['CMLL101',true],['CMLL102',false]]);
  const schema = readFileSync(new URL('./attendance-schema.sql',import.meta.url),'utf8');
  assert.match(schema,/CREATE TABLE IF NOT EXISTS hr_paid_trainings\(/);
  const purge = schema.slice(schema.lastIndexOf('TRUNCATE TABLE'));
  assert.equal(purge.slice(0,purge.indexOf(';')).includes('hr_paid_trainings'),false);
});
