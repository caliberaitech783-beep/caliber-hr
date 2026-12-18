// Task Management › the people of each location (task-people.mjs) and Employee Master's Reporting To under
// C-Directory (buildOrg's extra). Owner, 18 Dec 2026, "Yes, build it" after docs/Task-Management-Final-Preview.html.
// The people are made up.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {buildOrg} from './task-directory.mjs';
import {createTaskPeopleReader,mergePeople} from './task-people.mjs';
import {SAMPLE_DIRECTORY} from './task-directory.test.mjs';

const MAJRI={id:'s-majri',code:'WCL-MAJRI',name:'Majri OC'},SASTI={id:'s-sasti',code:'WCL-SASTI',name:'Sasti OC'};
const line=(employeeId,name,more={})=>({employeeId,name,designation:'VLB Driver',department:'Driver',category:'',reportingTo:'',email:'',status:'ACTIVE',...more});

test('Employee Master: one line a person, who left is not read, a joined employee over its line', () => {
  const register=new Map([[MAJRI.id,[line('CMPL7001','Ramesh Yadav'),line('CMLL07001','Ramesh Yadav twice'),line('CMLL7002','Gone Man',{status:'LEFT'}),
    line('CMLL7003','Suresh Sahu',{reportingTo:'CMLL0102'}),line('CMLL7004','Old Line',{designation:'Helper'})]],[SASTI.id,[line('CMLL7101','Deepak Pawar')]]]);
  const joined=[{site_id:MAJRI.id,number:'7004',data:{employeeId:'CMLL7004',name:'New Name',designation:'',department:'Maintenance',status:'ACTIVE'}},
    {site_id:MAJRI.id,number:'7101',data:{employeeId:'CMLL7101',name:'Elsewhere',status:'ACTIVE'}},
    {site_id:SASTI.id,number:'7200',data:{employeeId:'CMLL7200',name:'Joined Only',designation:'Fitter',department:'Maintenance',status:'ACTIVE'}},
    {site_id:SASTI.id,number:'7201',data:{employeeId:'CMLL7201',name:'Joined Left',status:'LEFT'}}];
  const people=mergePeople([MAJRI,SASTI],register,joined);
  const at=id=>people.filter(p=>p.siteId===id).map(p=>p.name);
  assert.deepEqual(at(MAJRI.id),['Ramesh Yadav','Suresh Sahu','New Name'],'the number once, nobody who left, the joined form\'s name over its line');
  assert.equal(people.find(p=>p.name==='New Name').designation,'Helper','a blank of the joining form never hides the line\'s value');
  assert.deepEqual(at(SASTI.id),['Deepak Pawar','Joined Only'],'a joined employee whose number another site holds is that site\'s; one with no line is listed');
  assert.equal(people[0].key,'emp:7001','CMPL7001 = CMLL07001 = 7001');
});

test('Reporting To of Employee Master gives a team where C-Directory has nobody', () => {
  const em=[{...line('CMLL7003','Suresh Sahu',{reportingTo:'CMLL0102'}),key:'emp:7003',siteCode:'WCL-MAJRI',site:'Majri OC'},
   {...line('CMLL7005','Kamlesh Thakur',{reportingTo:'Suresh Sahu'}),key:'emp:7005',siteCode:'WCL-MAJRI',site:'Majri OC'},
   {...line('CMLL7006','Ajay Dubey',{reportingTo:'Rajesh Verma'}),key:'emp:7006',siteCode:'WCL-MAJRI',site:'Majri OC'},
   {...line('CMLL7007','Sunil Nair',{reportingTo:'Rajesh Verma'}),key:'emp:7007',siteCode:'WCL-MAJRI',site:'Majri OC'},
   {...line('CMPL104','Imran Khan the second',{reportingTo:'Nobody Here'}),key:'emp:104',siteCode:'WCL-MAJRI',site:'Majri OC'}];
  const org=buildOrg(SAMPLE_DIRECTORY,em);
  const name=k=>org.byKey.get(k).name;
  assert.equal(name('emp:104'),'IMRAN KHAN','a person in both lists is C-Directory\'s line (question 5)');
  assert.deepEqual(org.byKey.get('emp:7003').managers,['emp:102'],'an employee number in Reporting To');
  assert.deepEqual(org.byKey.get('emp:7005').managers,['emp:7003'],'a name of Employee Master');
  assert.deepEqual(org.byKey.get('emp:7006').managers,['emp:101'],'a name of C-Directory');
  assert.deepEqual(org.byKey.get('emp:102').managers,['emp:101'],'a C-Directory line keeps its own reading, though Employee Master has a second Sunil Nair');
  assert.deepEqual(org.below('emp:101').map(x=>name(x.key)).sort(),['Ajay Dubey','IMRAN KHAN','Kamlesh Thakur','PRAKASH YADAV','SUNIL NAIR','Sunil Nair','Suresh Sahu'].sort(),'the whole chain, through both lists');
  assert.equal(org.byKey.get('emp:7007').managers[0],'emp:101');
  assert.ok(!org.unmatched.some(p=>p.from==='em'),'C-Dir check lists C-Directory\'s own lines only');
  assert.deepEqual(buildOrg(SAMPLE_DIRECTORY).unmatched.map(p=>p.key).sort(),org.unmatched.map(p=>p.key).sort());
});

test('the reader reads a site at a time, keeps the read, and says why when it cannot read', async () => {
  let calls=0,broken=false,clock=0;
  const pool={query:async(sql,args)=>{calls++;if(broken)throw new Error('database busy');
    if(/kind='sites'/.test(sql))return {rows:[MAJRI]};
    if(/hr_employee_master_register/.test(sql))return {rows:args[0]===MAJRI.id?[line('CMLL7001','Ramesh Yadav')]:[]};
    return {rows:[]};}};
  const read=createTaskPeopleReader(pool,{now:()=>clock,log:()=>{}});
  const first=await read();
  assert.deepEqual(first.bySite.get(MAJRI.id).map(p=>p.name),['Ramesh Yadav']);
  const asked=calls;await read();assert.equal(calls,asked,'kept 5 minutes');
  broken=true;clock=6*60_000;
  assert.equal((await read()).people.length,1,'a failed read keeps the last good one');
  clock=40*60_000;
  const failed=await read();
  assert.equal(failed.people.length,0);assert.match(failed.error,/Employee Master could not be read/);
});
