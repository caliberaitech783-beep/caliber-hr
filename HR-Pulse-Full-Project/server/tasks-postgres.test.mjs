// Task Management on a real database (owner, 15 Dec 2026): give → start → steps → proof → sent for checking → sent
// back → closed (on time) → the repeating copy; moved to someone else; new date; cancel; who may see and act; the
// Telegram messages and the reminders. The people below are made up.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import {createTasks,seedTaskPeople} from './tasks.mjs';

const schema=name=>readFile(new URL('./'+name,import.meta.url),'utf8');
const login=(actor,site,role)=>({actor,name:actor.toUpperCase(),...(role?{assignedRole:role}:{}),permissions:{application:'HR',hrDesktopAccess:['Dashboard','Employee Master'],...(site!==undefined?{site}:{})}});
const director=login('mohitchadda'),rhr=login('vinodpinjarkar','NCL-DUDW'),dudw=login('dudwhr','NCL-DUDW','Site HR');
const majri=login('majrihr','WCL-MAJRI','Site HR'),pm={actor:'pmdudw',name:'PM',permissions:{application:'HR',hrDesktopAccess:['Approval Management'],role:'PM'},assignedRole:'Project Manager'};

/** The whole check, on a pool whose search_path is an empty schema (CI: PostgreSQL 17). Exported for a local database. */
export async function tasksScenario(pool){
  await pool.query('CREATE TABLE IF NOT EXISTS hr_records(id uuid PRIMARY KEY,kind text NOT NULL,code text,name text,data jsonb NOT NULL DEFAULT \'{}\',status text NOT NULL DEFAULT \'ACTIVE\')');
  await pool.query('CREATE TABLE IF NOT EXISTS hr_audit(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,actor text NOT NULL,action text NOT NULL,kind text NOT NULL,record_id uuid,detail jsonb NOT NULL DEFAULT \'{}\',created_at timestamptz NOT NULL DEFAULT now())');
  await pool.query("INSERT INTO hr_records(id,kind,code,name) VALUES('11111111-1111-4111-8111-111111111111','sites','NCL-DUDW','Dudhichua OB West'),('22222222-2222-4222-8222-222222222222','sites','WCL-MAJRI','Majri OB') ON CONFLICT DO NOTHING");
  await pool.query(await schema('tasks-schema.sql'));
  await pool.query(await schema('tasks-schema.sql')); // twice: the server runs it at every start
  await seedTaskPeople(pool);await seedTaskPeople(pool);
  let day='2026-12-15',hour=8;const sent=[];
  const queue=async(db,key,actors,message)=>{for(const actor of actors)sent.push({key,actor,message});};
  const service=createTasks(pool,{today:()=>day,hour:()=>hour,queue,now:()=>Date.parse(day+'T06:00:00Z')});
  const act=(profile,input)=>service.taskAction(profile,input);
  const view=profile=>service.tasks(profile,new URLSearchParams());
  await Promise.all([director,rhr,dudw,majri,pm].map(p=>service.noteTaskPerson(p)));

  // The list of people: HR logins and the fixed Directors / Regional HR; never a PM login.
  const people=(await pool.query('SELECT actor,role,scope FROM hr_task_people ORDER BY actor')).rows;
  assert.ok(!people.some(p=>p.actor==='pmdudw'),'a PM login is not given tasks');
  assert.deepEqual(people.find(p=>p.actor==='dudwhr'),{actor:'dudwhr',role:'Site HR',scope:'site'});
  assert.ok(people.some(p=>p.actor==='manishchadda'&&p.role==='Director'),'fixed Directors are listed before they sign in');
  await assert.rejects(view(pm),{status:403});

  // Who appears in each team.
  const rv=await view(rhr);
  assert.deepEqual(rv.team.map(p=>p.actor),['dudwhr'],'Regional HR sees the people of the region only');
  assert.deepEqual((await view(dudw)).team,[],'a one-site login has no team');
  assert.ok((await view(director)).team.some(p=>p.actor==='majrihr'));

  // Give. Regional HR may not give to another region; the site must be one of the giver's.
  const form={title:'Collect bank details of new joiners',category:'Joining & documents',due:'2026-12-18',priority:'High',
    siteId:'11111111-1111-4111-8111-111111111111',steps:['Get the list','Enter in Employee Master'],employees:'CMPL6219,CMPL6220',proofNeeded:true,repeat:'MONTH'};
  await assert.rejects(act(rhr,{action:'create',...form,assignees:['majrihr']}),{status:403});
  await assert.rejects(act(rhr,{action:'create',...form,assignees:['dudwhr'],siteId:'22222222-2222-4222-8222-222222222222'}),{status:403});
  const {made}=await act(rhr,{action:'create',...form,assignees:['dudwhr']});
  assert.equal(made[0].number,'T-0001');
  const telegramNew=sent.filter(m=>m.key.endsWith(':new'));
  assert.deepEqual(telegramNew.map(m=>m.actor),['dudwhr'],'only the person given the task is told, never the sender');
  const id=made[0].id;
  let task=(await view(dudw)).tasks.find(t=>t.id===id);
  assert.deepEqual([task.status,task.site,task.firstDue,task.givenBy],['TODO','Dudhichua OB West','2026-12-18','vinodpinjarkar']);
  assert.equal((await view(majri)).tasks.length,0,'another site never sees it');

  // Only the person doing it moves it; the giver can write an update.
  await assert.rejects(act(rhr,{action:'start',id,version:task.version}),{status:403});
  await act(dudw,{action:'start',id,version:task.version});
  await act(dudw,{action:'step',id,index:0,done:true});
  await act(rhr,{action:'comment',id,text:'Please finish before the salary run.'});
  assert.ok(sent.some(m=>m.key.includes(':note:')&&m.actor==='dudwhr'));
  task=(await view(dudw)).tasks.find(t=>t.id===id);
  await assert.rejects(act(dudw,{action:'submit',id,version:task.version}),/proof/);
  await assert.rejects(act(dudw,{action:'attach',id,name:'x.exe',data:Buffer.from('MZ....').toString('base64')}),/PDF, JPEG or PNG/);
  await act(dudw,{action:'attach',id,name:'passbooks.pdf',data:Buffer.from('%PDF-1.4 sample').toString('base64')});
  task=(await view(dudw)).tasks.find(t=>t.id===id);
  assert.equal(task.files.length,1);
  const file=await service.tasks(rhr,new URLSearchParams({file:task.files[0].id}));
  assert.equal(Buffer.from(file.data,'base64').toString(),'%PDF-1.4 sample');
  await assert.rejects(service.tasks(majri,new URLSearchParams({file:task.files[0].id})),{status:403});

  // Sent for checking, sent back (reason needed), sent again, closed by the giver: on time, the next month made.
  await act(dudw,{action:'submit',id,version:task.version});
  assert.ok(sent.some(m=>m.key.includes(':review:')&&m.actor==='vinodpinjarkar'));
  task=(await view(rhr)).tasks.find(t=>t.id===id);
  await assert.rejects(act(dudw,{action:'close',id,version:task.version}),{status:403});
  await assert.rejects(act(rhr,{action:'sendBack',id,version:task.version,reason:''}),/at least 3/);
  await act(rhr,{action:'sendBack',id,version:task.version,reason:'Two passbooks are missing'});
  await assert.rejects(act(rhr,{action:'close',id,version:task.version}),{status:409},'an old version is refused');
  day='2026-12-18';
  task=(await view(dudw)).tasks.find(t=>t.id===id);
  await act(dudw,{action:'submit',id,version:task.version});
  day='2026-12-19';
  task=(await view(rhr)).tasks.find(t=>t.id===id);
  const closed=await act(rhr,{action:'close',id,version:task.version});
  task=(await view(rhr)).tasks.find(t=>t.id===id);
  assert.deepEqual([task.status,task.submittedOn,task.doneOn,task.doneBy],['DONE','2026-12-18','2026-12-19','vinodpinjarkar']);
  assert.equal(closed.next.due,'2027-01-18');
  const next=(await view(dudw)).tasks.find(t=>t.id===closed.next.id);
  assert.deepEqual([next.status,next.number,next.source,next.steps.every(s=>!s.done),next.files.length],['TODO','T-0002','repeat',true,0]);
  await act(rhr,{action:'reopen',id,version:task.version,reason:'Wrong account number found'});
  task=(await view(rhr)).tasks.find(t=>t.id===id);
  await act(dudw,{action:'submit',id,version:task.version});
  task=(await view(rhr)).tasks.find(t=>t.id===id);
  await act(rhr,{action:'close',id,version:task.version});
  assert.equal((await pool.query("SELECT count(*)::int AS n FROM hr_tasks WHERE source='repeat'")).rows[0].n,1,'closing again never makes a second copy');

  // A task given to oneself closes at once; date change and move need a reason; cancel.
  const own=(await act(dudw,{action:'create',title:'Canteen meeting notes',category:'Employee relations',due:'2026-12-20',assignees:['dudwhr']})).made[0];
  let o=(await view(dudw)).tasks.find(t=>t.id===own.id);
  assert.equal((await act(dudw,{action:'submit',id:own.id,version:o.version})).status,'DONE');
  // Location-wise (17 Dec 2026): a task needs its location, and goes only to people who work there.
  const DUDW='11111111-1111-4111-8111-111111111111',MAJRI='22222222-2222-4222-8222-222222222222';
  await assert.rejects(act(director,{action:'create',title:'Reply to labour inspector',category:'Audit & queries',due:'2026-12-20',assignees:['dudwhr']}),/location/);
  await assert.rejects(act(director,{action:'create',title:'Reply to labour inspector',category:'Audit & queries',due:'2026-12-20',siteId:MAJRI,assignees:['dudwhr']}),/Not at Majri OB/);
  const two=(await act(director,{action:'create',title:'Reply to labour inspector',category:'Audit & queries',due:'2026-12-20',siteId:DUDW,assignees:['dudwhr','vinodpinjarkar']})).made;
  assert.equal(two.length,2,'one copy for each person');
  const atMajri=(await act(director,{action:'create',title:'Reply to labour inspector',category:'Audit & queries',due:'2026-12-20',siteId:MAJRI,assignees:['majrihr']})).made[0];
  assert.equal((await view(majri)).tasks.find(t=>t.id===atMajri.id).site,'Majri OB');
  assert.ok((await view(director)).sites.find(s=>s.code==='WCL-MAJRI').keys.includes('WCL-MAJRI'));
  let t2=(await view(director)).tasks.find(t=>t.id===two[0].id);
  await assert.rejects(act(director,{action:'redate',id:t2.id,version:t2.version,due:'2026-12-24'}),/Reason/);
  await act(director,{action:'redate',id:t2.id,version:t2.version,due:'2026-12-24',reason:'Inspector gave more time'});
  t2=(await view(director)).tasks.find(t=>t.id===two[0].id);
  assert.deepEqual([t2.due,t2.firstDue],['2026-12-24','2026-12-20'],'the first date is kept');
  await assert.rejects(act(rhr,{action:'reassign',id:atMajri.id,version:1,to:'dudwhr',reason:'x'}),{status:404},'Regional HR of NCL cannot touch a Majri task');
  await assert.rejects(act(director,{action:'reassign',id:t2.id,version:t2.version,to:'majrihr',reason:'Another site'}),/does not work at Dudhichua OB West/);
  await act(director,{action:'reassign',id:t2.id,version:t2.version,to:'vinodpinjarkar',reason:'Needs the Regional HR'});
  assert.equal((await view(rhr)).tasks.find(t=>t.id===t2.id).assignee,'vinodpinjarkar');
  const t3=(await view(director)).tasks.find(t=>t.id===atMajri.id);
  await act(director,{action:'cancel',id:t3.id,version:t3.version,reason:'Raised twice'});
  assert.equal((await view(majri)).tasks.find(t=>t.id===t3.id).status,'CANCELLED');

  // Reminders: the day's list from 9:00; late 1 → person and giver; late 3 → Regional HR; late 7 → Directors; once each.
  const lateTask=(await act(rhr,{action:'create',title:'Lock November attendance',category:'Attendance',due:'2026-12-19',assignees:['dudwhr'],siteId:'11111111-1111-4111-8111-111111111111'})).made[0];
  await pool.query("UPDATE hr_tasks SET last_update_at='2026-12-19T06:00:00Z' WHERE id=$1",[lateTask.id]); // the database clock is today's
  sent.length=0;day='2026-12-20';hour=8;
  await service.taskReminders();
  assert.ok(!sent.some(m=>m.key.startsWith('task:digest')),'no list before 9:00');
  assert.deepEqual(sent.filter(m=>m.key.startsWith(`task:late1:${lateTask.id}`)).map(m=>m.actor).sort(),['dudwhr','vinodpinjarkar']);
  hour=9;await service.taskReminders();
  const digest=sent.find(m=>m.key===`task:digest:dudwhr:${day}`);
  assert.match(digest.message,/Late \(1\)[\s\S]*Lock November attendance/);
  const count=sent.length;await service.taskReminders();
  assert.equal(sent.length,count,'each reminder once');
  day='2026-12-22';await service.taskReminders();
  assert.deepEqual(sent.filter(m=>m.key.startsWith(`task:late3:${lateTask.id}`)).map(m=>m.actor),['vinodpinjarkar']);
  assert.ok(sent.some(m=>m.key.startsWith(`task:quiet:${lateTask.id}`)&&m.actor==='dudwhr'),'3 days with no update');
  day='2026-12-26';await service.taskReminders();
  assert.deepEqual(sent.filter(m=>m.key.startsWith(`task:late7:${lateTask.id}`)).map(m=>m.actor).sort(),['manishchadda','mohitchadda','rahulchadda']);

  // Every change is in the audit.
  const audit=(await pool.query("SELECT DISTINCT action FROM hr_audit WHERE kind='tasks' ORDER BY action")).rows.map(r=>r.action);
  assert.deepEqual(audit,['ATTACH','CANCEL','CLOSE','CREATE','REASSIGN','REDATE','REOPEN','REPEAT','SEND_BACK','SUBMIT']);
}

// CI runs this only against its disposable PostgreSQL service, never production.
test('task management from giving to closing',{skip:process.env.HR_QUERY_TEST_DATABASE!=='true',timeout:120000},async()=>{
  assert.equal(process.env.PGDATABASE,'hr_query_test');
  const {default:pg}=await import('pg');
  const setup=new pg.Pool({max:1});
  await setup.query('DROP SCHEMA IF EXISTS tasks_test CASCADE; CREATE SCHEMA tasks_test');await setup.end();
  const pool=new pg.Pool({max:5,statement_timeout:5000,query_timeout:6000,options:'-c search_path=tasks_test'});
  try{await tasksScenario(pool);}finally{await pool.end();}
});
