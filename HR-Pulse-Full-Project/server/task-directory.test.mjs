// Task Management › HOD teams (task-directory.mjs, owner 17 Dec 2026): Reports to of Pulse C-Directory read as a
// team tree, a login found by email then name, and the reader. The people are made up.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {buildOrg,createDirectoryReader,lineOf,nameKey,splitReportsTo} from './task-directory.mjs';

export const SAMPLE_DIRECTORY=[
 {employeeId:'CMPL1',name:'MOHIT CHADDA',designation:'CHAIRMAN & MANAGING DIRECTOR',department:'MANAGEMENT',site:'Corporate Office, Nagpur',reportingTo:'-',status:'ACTIVE'},
 {employeeId:'CMPL2',name:'MANISH CHADDA',designation:'DIRECTOR',department:'MANAGEMENT',site:'Head Office, Chandrapur',reportingTo:'Rahul Chadda I Mohit Chadda',status:'ACTIVE'},
 {employeeId:'CMPL3',name:'RAHUL CHADDA',designation:'DIRECTOR',department:'MANAGEMENT',site:'Head Office, Chandrapur',reportingTo:'Mohit Chadda I Manish Chadda',status:'ACTIVE'},
 {employeeId:'CMPL101',name:'RAJESH VERMA',email:'Rajesh.Verma@example.test',designation:'GENERAL MANAGER',department:'MAINTENANCE',site:'Corporate Office, Nagpur',reportingTo:'MOHIT CHADDA',status:'ACTIVE'},
 {employeeId:'CMLL0102',name:'SUNIL NAIR',designation:'DY. GENERAL MANAGER',department:'MAINTENANCE',site:'Corporate Office, Nagpur',reportingTo:'Rajesh  Verma',status:'ACTIVE'},
 {employeeId:'CMPL103',name:'PRAKASH YADAV',designation:'SR. ENGINEER HEMM',department:'MAINTENANCE',site:'Dudhichua OB West',reportingTo:'SUNIL NAIR',status:'ACTIVE'},
 {employeeId:'CMPL104',name:'IMRAN KHAN',designation:'MECHANIC SUPERVISOR',department:'MAINTENANCE',site:'Majri OB',reportingTo:'SUNIL NAIR',status:'ACTIVE'},
 {employeeId:'CMPL105',name:'NEHA KULKARNI',designation:'GENERAL MANAGER',department:'HUMAN RESOURCES',site:'Head Office, Chandrapur',reportingTo:'DIRECTORS',status:'ACTIVE'},
 {employeeId:'CMPL106',name:'ARJUN MEHTA',designation:'SHIFT IN-CHARGE',department:'PRODUCTION',site:'Majri OB',reportingTo:'R. KUMAR',status:'ACTIVE'},
 {employeeId:'CMPL107',name:'FARHAN ALI',designation:'STORE KEEPER',department:'STORE',site:'Majri OB',reportingTo:'—',status:'ACTIVE'},
 {employeeId:'CMPL108',name:'OLD HAND',designation:'FITTER',department:'MAINTENANCE',site:'Majri OB',reportingTo:'SUNIL NAIR',status:'LEFT'},
 {employeeId:'CMPL109',name:'AMIT JOSHI',designation:'MANAGER',department:'PRODUCTION',site:'Majri OB',reportingTo:'A. SHAH',status:'ACTIVE'},
 {employeeId:'CMPL110',name:'A. SHAH',designation:'MANAGER',department:'PRODUCTION',site:'Majri OB',reportingTo:'AMIT JOSHI',status:'ACTIVE'},
];

test('Reports to as written', () => {
  assert.deepEqual(splitReportsTo('Rahul Chadda I Mohit Chadda').names,['RAHUL CHADDA','MOHIT CHADDA']);
  assert.deepEqual(splitReportsTo('A / B, C & D').names,['A','B','C','D']);
  assert.equal(splitReportsTo('DIRECTORS').directors,true);
  assert.equal(splitReportsTo('Directors.').directors,true);
  for(const blank of ['','-','—','  ','N/A','nil'])assert.equal(splitReportsTo(blank).blank,true,blank);
  assert.equal(nameKey(' Md.  Sabir '),'MD SABIR');
});

test('the team tree from C-Directory', () => {
  const org=buildOrg(SAMPLE_DIRECTORY);
  const key=name=>org.people.find(p=>p.name===name).key;
  assert.equal(key('SUNIL NAIR'),'emp:102','CMLL0102 is number 102');
  assert.ok(!org.people.some(p=>p.name==='OLD HAND'),'a person who left is not in a team');
  assert.deepEqual(org.byKey.get(key('SUNIL NAIR')).managers,[key('RAJESH VERMA')],'two spaces in the name still match');
  assert.deepEqual(org.below(key('RAJESH VERMA')).map(x=>[org.byKey.get(x.key).name,x.depth]),[['SUNIL NAIR',1],['PRAKASH YADAV',2],['IMRAN KHAN',2]],'the whole chain below');
  assert.deepEqual(org.below(key('RAJESH VERMA'),{deep:false}).map(x=>org.byKey.get(x.key).name),['SUNIL NAIR'],'direct reports only');
  assert.deepEqual(org.above(key('PRAKASH YADAV')).map(k=>org.byKey.get(k).name),['SUNIL NAIR','RAJESH VERMA','MOHIT CHADDA']);
  assert.deepEqual(org.byKey.get(key('NEHA KULKARNI')).managers.sort(),[key('MANISH CHADDA'),key('MOHIT CHADDA'),key('RAHUL CHADDA')].sort(),'DIRECTORS = the three');
  assert.deepEqual(org.byKey.get(key('MANISH CHADDA')).managers.sort(),[key('MOHIT CHADDA'),key('RAHUL CHADDA')].sort(),'two managers');
  const why=Object.fromEntries(org.unmatched.map(p=>[p.name,p.reason]));
  assert.deepEqual(Object.keys(why).sort(),['ARJUN MEHTA','FARHAN ALI'],'Directors are never listed; a loop still has managers');
  assert.match(why['ARJUN MEHTA'],/Nobody is named R KUMAR/);
  assert.match(why['FARHAN ALI'],/blank/);
  // A loop in Reports to (Amit ↔ Shah) never runs for ever.
  assert.deepEqual(org.below(key('AMIT JOSHI')).map(x=>org.byKey.get(x.key).name),['A. SHAH']);
});

test('two people of one name are never guessed', () => {
  const org=buildOrg([...SAMPLE_DIRECTORY,{employeeId:'CMPL200',name:'Sunil Nair',designation:'CLERK',site:'Majri OB',reportingTo:'FARHAN ALI'}]);
  assert.match(org.unmatched.find(p=>p.name==='PRAKASH YADAV').reason,/Two people are named SUNIL NAIR/);
  assert.equal(lineOf(org,{name:'Sunil Nair'}),null,'nor a login of that name');
});

test('a login is found by its email, then its exact name', () => {
  const org=buildOrg(SAMPLE_DIRECTORY);
  assert.equal(lineOf(org,{email:'rajesh.verma@EXAMPLE.test',name:'Someone else'}).name,'RAJESH VERMA');
  assert.equal(lineOf(org,{email:'',name:'Prakash  Yadav'}).name,'PRAKASH YADAV');
  assert.equal(lineOf(org,{email:'nobody@example.test',name:'Nobody'}),null);
});

test('the reader keeps a read for a grant, and says why when Pulse cannot be read', async () => {
  let asked=0,clock=0,up=true;
  const fetch=async(url,init)=>{asked++;assert.equal(JSON.parse(init.body).grant,'g'.repeat(43));
   if(!up)return new Response(JSON.stringify({error:'down'}),{status:503});
   return new Response(JSON.stringify({rows:SAMPLE_DIRECTORY,sites:[]}),{status:200});};
  const read=createDirectoryReader({fetch,now:()=>clock});
  const [a,b]=await Promise.all([read('g'.repeat(43)),read('g'.repeat(43))]);
  assert.equal(asked,1,'requests at the same moment share one read');
  assert.equal(a.org.people.length,12);assert.equal(b.error,'');
  clock=60_000;await read('g'.repeat(43));assert.equal(asked,1,'kept for 5 minutes');
  clock=6*60_000;up=false;
  const stale=await read('g'.repeat(43));
  assert.equal(stale.org.people.length,12,'the last good read when Pulse is down');assert.equal(stale.error,'');
  clock=60*60_000;
  const gone=await read('g'.repeat(43));
  assert.equal(gone.org.people.length,0);assert.match(gone.error,/could not be read from Pulse/);
  assert.match((await read('')).error,/sign in again/);
});

// The people of each location (task-people.mjs, 18 Dec 2026) run with these tests, in the API deploy list.
import './task-people.test.mjs';
