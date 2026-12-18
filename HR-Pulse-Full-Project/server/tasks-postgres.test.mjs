// Task Management on a real database (owner, 15 Dec 2026): give → start → steps → proof → sent for checking → sent
// back → closed (on time) → the repeating copy; moved to someone else; new date; cancel; who may see and act; the
// Telegram messages and the reminders. The people below are made up.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import {createTasks,seedTaskPeople} from './tasks.mjs';
import {buildOrg} from './task-directory.mjs';
import {SAMPLE_DIRECTORY} from './task-directory.test.mjs';

const schema=name=>readFile(new URL('./'+name,import.meta.url),'utf8');
const login=(actor,site,role)=>({actor,name:actor.toUpperCase(),...(role?{assignedRole:role}:{}),permissions:{application:'HR',hrDesktopAccess:['Dashboard','Employee Master'],...(site!==undefined?{site}:{})}});
const director=login('mohitchadda'),rhr=login('vinodpinjarkar','NCL-DUDW'),dudw=login('dudwhr','NCL-DUDW','Site HR');
const majri=login('majrihr','WCL-MAJRI','Site HR'),pm={actor:'pmdudw',name:'PM',permissions:{application:'HR',hrDesktopAccess:['Approval Management'],role:'PM'},assignedRole:'Project Manager'};
// HOD teams (17 Dec 2026): logins that are not HR logins, found in C-Directory (SAMPLE_DIRECTORY) by email or name.
const staff=(actor,name,site,email='')=>({actor,name,email,permissions:{application:'HR',hrDesktopAccess:['Leave / OD / Gatepass'],site}});
const rajesh=staff('rajeshv','Rajesh Verma','CMLL-CO','rajesh.verma@example.test'),sunil=staff('sunil','Sunil Nair','CMLL-CO');
const imran=staff('imrank','Imran Khan','WCL-MAJRI'),stranger=staff('stranger','Not In Directory','WCL-MAJRI');

/** The whole check, on a pool whose search_path is an empty schema (CI: PostgreSQL 17). Exported for a local database. */
export async function tasksScenario(pool){
  await pool.query('CREATE TABLE IF NOT EXISTS hr_records(id uuid PRIMARY KEY,kind text NOT NULL,code text,name text,data jsonb NOT NULL DEFAULT \'{}\',status text NOT NULL DEFAULT \'ACTIVE\')');
  await pool.query('CREATE TABLE IF NOT EXISTS hr_audit(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,actor text NOT NULL,action text NOT NULL,kind text NOT NULL,record_id uuid,detail jsonb NOT NULL DEFAULT \'{}\',created_at timestamptz NOT NULL DEFAULT now())');
  await pool.query("INSERT INTO hr_records(id,kind,code,name) VALUES('11111111-1111-4111-8111-111111111111','sites','NCL-DUDW','Dudhichua OB West'),('22222222-2222-4222-8222-222222222222','sites','WCL-MAJRI','Majri OB'),('33333333-3333-4333-8333-333333333333','sites','CMLL-CO','Nagpur Corporate Office') ON CONFLICT DO NOTHING");
  // Employee Master (18 Dec 2026): the people of each location, read by task-people.mjs. The real visibility rule is
  // Employee Master's own (employee-register-setup.mjs); here every line is visible.
  await pool.query("CREATE TABLE IF NOT EXISTS hr_employee_master_register(id uuid PRIMARY KEY,site_id uuid,site_code text,name text,data jsonb NOT NULL DEFAULT '{}')");
  await pool.query("CREATE OR REPLACE FUNCTION hr_employee_register_visible(text,text,jsonb) RETURNS boolean LANGUAGE sql IMMUTABLE AS 'SELECT true'");
  const emLine=(n,site,code,name,data)=>pool.query('INSERT INTO hr_employee_master_register(id,site_id,site_code,name,data) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING',
   [`55555555-5555-4555-8555-${String(n).padStart(12,'0')}`,site,code,name,{status:'ACTIVE',...data,name}]);
  const MAJRI_SITE='22222222-2222-4222-8222-222222222222',DUDW_SITE='11111111-1111-4111-8111-111111111111';
  await emLine(1,MAJRI_SITE,'WCL-MAJRI','Ramesh Yadav',{employeeId:'CMLL7001',designation:'VLB Driver',department:'Driver'});
  await emLine(2,MAJRI_SITE,'WCL-MAJRI','Imran Khan',{employeeId:'CMPL104',designation:'Mechanic Supervisor',department:'Maintenance'});
  await emLine(3,MAJRI_SITE,'WCL-MAJRI','Kamlesh Thakur',{employeeId:'CMLL7005',designation:'Store Assistant',department:'Store',reportingTo:'CMPL107'});
  await emLine(4,MAJRI_SITE,'WCL-MAJRI','Gone Man',{employeeId:'CMLL7002',status:'LEFT'});
  await emLine(5,DUDW_SITE,'NCL-DUDW','Santosh Meshram',{employeeId:'CMLL7101',designation:'Helper',department:'Maintenance'});
  await pool.query(await schema('tasks-schema.sql'));
  await pool.query(await schema('tasks-schema.sql')); // twice: the server runs it at every start
  await seedTaskPeople(pool);await seedTaskPeople(pool);
  let day='2026-12-15',hour=8;const sent=[];
  const queue=async(db,key,actors,message)=>{for(const actor of actors)sent.push({key,actor,message});};
  const org=buildOrg(SAMPLE_DIRECTORY);let directoryDown=false;
  const directory=async grant=>{assert.equal(grant,'grant-of-the-login');return directoryDown?{org:buildOrg([]),error:'C-Directory could not be read from Pulse (down).'}:{org,error:''};};
  const service=createTasks(pool,{today:()=>day,hour:()=>hour,queue,now:()=>Date.parse(day+'T06:00:00Z'),directory});
  const act=(profile,input)=>service.taskAction(profile,input,'grant-of-the-login');
  const view=profile=>service.tasks(profile,new URLSearchParams(),'grant-of-the-login');
  await Promise.all([director,rhr,dudw,majri,pm,rajesh,sunil,imran].map(p=>service.noteTaskPerson(p)));

  // The list of people: HR logins and the fixed Directors / Regional HR; a PM login is noted only as not HR.
  const people=(await pool.query('SELECT actor,role,scope FROM hr_task_people ORDER BY actor')).rows;
  assert.equal((await pool.query("SELECT hr FROM hr_task_people WHERE actor='pmdudw'")).rows[0].hr,false,'a PM login is never in HR\'s site-wise teams');
  assert.equal((await pool.query("SELECT email FROM hr_task_people WHERE actor='rajeshv'")).rows[0].email,'rajesh.verma@example.test');
  assert.deepEqual(people.find(p=>p.actor==='dudwhr'),{actor:'dudwhr',role:'Site HR',scope:'site'});
  assert.ok(people.some(p=>p.actor==='manishchadda'&&p.role==='Director'),'fixed Directors are listed before they sign in');
  await assert.rejects(view(pm),{status:403});

  // Who appears in each team.
  const rv=await view(rhr);
  assert.deepEqual(rv.team.map(p=>p.actor),['dudwhr'],'Regional HR sees the people of the region only (never a login that is not HR)');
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

  // HOD teams from C-Directory (17 Dec 2026).
  day='2026-12-27';sent.length=0;
  await assert.rejects(view(stranger),{status:403},'a login that is neither HR nor in C-Directory');
  const rj=await view(rajesh);
  assert.deepEqual(rj.team.map(p=>p.actor).sort(),['emp:103','imrank','sunil'],'the whole chain below the HOD, matched to logins where there are');
  assert.equal(rj.me.hod,true);assert.deepEqual(rj.me.keys,['rajeshv','emp:101']);
  assert.deepEqual(rj.team.find(p=>p.actor==='emp:103'),{...rj.team.find(p=>p.actor==='emp:103'),login:false,name:'PRAKASH YADAV',sites:['NCL-DUDW'],depth:2,managerNames:['SUNIL NAIR']});
  assert.ok(rj.team.find(p=>p.actor==='sunil').login&&rj.team.find(p=>p.actor==='sunil').keys.includes('emp:102'));
  assert.deepEqual(rj.sites.map(x=>x.code).sort(),['CMLL-CO','NCL-DUDW','WCL-MAJRI'],'his own location and those of his team');
  assert.deepEqual(rj.directory.unmatched,[],'C-Dir check is for HR logins only');
  assert.ok((await view(rhr)).directory.unmatched.some(p=>p.name==='ARJUN MEHTA'&&/R KUMAR/.test(p.reason)));
  // Give: to the team at any location; never to HR people outside the team.
  const hodForm={title:'Check brake liners of every dumper',category:'Other',due:'2026-12-30',priority:'High',siteId:DUDW};
  await assert.rejects(act(rajesh,{action:'create',...hodForm,assignees:['majrihr']}),{status:403});
  await assert.rejects(act(rajesh,{action:'create',...hodForm,siteId:'44444444-4444-4444-8444-444444444444',assignees:['imrank']}),/location from the list/);
  const hod=(await act(rajesh,{action:'create',...hodForm,assignees:['emp:103','imrank']})).made;
  assert.equal(hod.length,2);
  assert.deepEqual(sent.filter(m=>m.key.endsWith(':new')).map(m=>m.actor),['imrank'],'a person without a login has no Telegram');
  const noLogin=hod.find(m=>m.assignee==='emp:103').id,withLogin=hod.find(m=>m.assignee==='imrank').id;
  assert.equal((await pool.query('SELECT assignee_name FROM hr_tasks WHERE id=$1',[noLogin])).rows[0].assignee_name,'PRAKASH YADAV');
  // Who sees what: the team lead sees the tasks of his team; a team member only his own.
  assert.ok((await view(sunil)).tasks.some(t=>t.id===noLogin),'Sunil sees the tasks of the people below him');
  const im=await view(imran);
  assert.deepEqual(im.tasks.map(t=>t.id),[withLogin],'a team member sees only his own');assert.deepEqual(im.team,[]);
  // The giver (or anyone above) does the steps for a person without a login; never for one with a login.
  let p=(await view(rajesh)).tasks.find(t=>t.id===noLogin);
  await assert.rejects(act(imran,{action:'start',id:noLogin,version:p.version}),{status:404});
  await act(sunil,{action:'start',id:noLogin,version:p.version});
  await act(sunil,{action:'comment',id:noLogin,text:'Two liners ordered.'});
  p=(await view(rajesh)).tasks.find(t=>t.id===noLogin);
  assert.equal(p.status,'DOING');
  const q=(await view(rajesh)).tasks.find(t=>t.id===withLogin);
  await assert.rejects(act(rajesh,{action:'start',id:withLogin,version:q.version}),/Only Imran Khan/);
  assert.equal((await act(rajesh,{action:'submit',id:noLogin,version:p.version})).status,'DONE','the giver doing it for him closes it');
  // Late: 3 days late goes to the giver's own Reports to (Rajesh for a task Sunil gave).
  const fromSunil=(await act(sunil,{action:'create',title:'Fire extinguisher refill',category:'Other',due:'2026-12-28',siteId:MAJRI,assignees:['imrank']})).made[0];
  assert.deepEqual((await pool.query('SELECT escalate FROM hr_tasks WHERE id=$1',[fromSunil.id])).rows[0].escalate,['rajeshv']);
  const quietOne=(await act(rajesh,{action:'create',...hodForm,title:'Tyre stock count',due:'2026-12-28',assignees:['emp:103']})).made[0];
  await pool.query("UPDATE hr_tasks SET last_update_at='2026-12-27T06:00:00Z' WHERE id=ANY($1::uuid[])",[[fromSunil.id,quietOne.id]]);
  sent.length=0;day='2026-12-31';hour=10;await service.taskReminders();
  assert.deepEqual(sent.filter(m=>m.key.startsWith(`task:late3:${fromSunil.id}`)).map(m=>m.actor),['rajeshv'],'not the Regional HR');
  assert.ok(!sent.some(m=>m.actor.startsWith('emp:')),'nothing is sent to a person without a login');
  assert.deepEqual(sent.filter(m=>m.key.startsWith(`task:quiet:${quietOne.id}`)).map(m=>m.actor),['rajeshv'],'the giver is asked for the update');
  assert.match(sent.find(m=>m.key===`task:digest:rajeshv:${day}`).message,/Tyre stock count · for PRAKASH YADAV/);
  // Once Prakash signs in, the tasks given to his C-Directory line are his, and nobody does them for him.
  const prakash=staff('prakashy','Prakash Yadav','NCL-DUDW');await service.noteTaskPerson(prakash);
  const pv=await view(prakash);
  assert.ok(pv.tasks.some(t=>t.id===quietOne.id));assert.ok(pv.me.keys.includes('emp:103'));
  let r=pv.tasks.find(t=>t.id===quietOne.id);
  await assert.rejects(act(rajesh,{action:'start',id:quietOne.id,version:r.version}),/Only/);
  await act(prakash,{action:'start',id:quietOne.id,version:r.version});
  // Location-wise people from Employee Master (owner, 18 Dec 2026, docs/Task-Management-Final-Preview.html).
  sent.length=0;
  const mv=await view(majri);
  assert.equal(mv.me.lead,true);assert.equal(mv.employeeMaster.count,4,'nobody who left');
  const crowd=await service.tasks(majri,new URLSearchParams({people:MAJRI}),'grant-of-the-login');
  assert.deepEqual(crowd.people.map(x=>[x.actor,x.login]).sort(),[['emp:7001',false],['emp:7005',false],['imrank',true]],'everyone of Majri in Employee Master, a login where it is one');
  assert.deepEqual(crowd.people.find(x=>x.actor==='imrank').keys,['imrank','emp:104']);
  await assert.rejects(service.tasks(majri,new URLSearchParams({people:DUDW}),'grant-of-the-login'),{status:403},'never another location');
  const licenceForm={title:'Licence copy of every driver',category:'Other',due:'2027-01-05',siteId:MAJRI};
  const given=(await act(majri,{action:'create',...licenceForm,assignees:['emp:7001','imrank']})).made;
  assert.equal(given.length,2,'a one-location login gives tasks to the people of its location');
  const forRamesh=given.find(x=>x.assignee==='emp:7001').id;
  assert.equal((await pool.query('SELECT assignee_name FROM hr_tasks WHERE id=$1',[forRamesh])).rows[0].assignee_name,'Ramesh Yadav');
  assert.deepEqual(sent.filter(m=>m.key.endsWith(':new')).map(m=>m.actor),['imrank']);
  await assert.rejects(act(dudw,{action:'create',...licenceForm,siteId:DUDW,assignees:['emp:7001']}),{status:403},'never a person of another location');
  await assert.rejects(act(majri,{action:'create',...licenceForm,assignees:['emp:7101']}),{status:403});
  // The site's HR sees every task of the site, also those others gave; another site's HR does not.
  const mv2=await view(majri);
  assert.ok(mv2.tasks.some(t=>t.id===fromSunil.id),'Sunil\'s task at Majri');
  assert.ok(!(await view(dudw)).tasks.some(t=>t.id===forRamesh));
  // A person with no login: the site's HR does the steps for him.
  const rt=mv2.tasks.find(t=>t.id===forRamesh);
  await act(majri,{action:'start',id:forRamesh,version:rt.version});
  await act(majri,{action:'reassign',id:forRamesh,to:'emp:7005',reason:'Ramesh is on leave'});
  assert.equal((await pool.query('SELECT assignee,assignee_name FROM hr_tasks WHERE id=$1',[forRamesh])).rows[0].assignee_name,'Kamlesh Thakur');
  // Employee Master's Reporting To where C-Directory has nobody: Kamlesh reports to CMPL107 (Farhan Ali, C-Directory).
  const farhan=staff('farhana','Farhan Ali','WCL-MAJRI');await service.noteTaskPerson(farhan);
  const fv=await view(farhan);
  assert.equal(fv.me.hod,true);assert.deepEqual(fv.team.map(x=>x.actor),['emp:7005']);
  assert.ok(fv.tasks.some(t=>t.id===forRamesh),'the HOD sees his team\'s task');

  // Pulse down: HR logins keep their site-wise teams; a login known only from C-Directory is told why.
  directoryDown=true;
  await assert.rejects(view(rajesh),{status:503,message:/could not be read from Pulse/});
  const rd=await view(rhr);assert.deepEqual(rd.team.map(x=>x.actor),['dudwhr']);assert.equal(rd.directory.ok,false);
  directoryDown=false;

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
