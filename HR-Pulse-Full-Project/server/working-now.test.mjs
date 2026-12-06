// Owner, 3 Dec 2026, on the Dashboard: "also show how many users are working on which site". Asked what to count, he
// chose the logins signed in right now, in both softwares. The people and logins below are made up.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createWorkingNow,placeOf,siteReader,readPulseIILogins,workingGroups,WORKING_GROUPS,WORKING_WINDOW_SECONDS,NOTE_EVERY_MS,PULSE_II_EVERY_MS} from './working-now.mjs';
import {createApi} from './app.mjs';

const KEY='k'.repeat(40);
const MASTERS=[{id:'10000000-0000-4000-8000-0000000000a1',code:'WCL-MAJRI',name:'Majri OB'},{id:'10000000-0000-4000-8000-0000000000a2',code:'WCL-SASTI',name:'Sasti OB'},
 {id:'10000000-0000-4000-8000-0000000000a3',code:'NCL-DUDE',name:'Dudhichua OB East'},{id:'10000000-0000-4000-8000-0000000000a4',code:'NGP-HO',name:'Nagpur CO'}];
const hr=(actor,site,extra={})=>({actor,name:actor.toUpperCase(),permissions:{application:'HR',site,...extra}});
const director={actor:'sample.director',name:'Sample Director',role:'super',permissions:{application:'HR',adminLevel:'Super Admin'}};
const seen='2026-12-03T04:00:00.000Z';

test('a login is placed where Pulse places it: one site, several, every site or none',()=>{
 assert.deepEqual(placeOf(hr('a','Majri OB')),{scope:'site',sites:['Majri OB']});
 assert.deepEqual(placeOf(hr('a','Majri OB|Sasti OB')),{scope:'several',sites:['Majri OB','Sasti OB']});
 assert.deepEqual(placeOf(hr('a',['Majri OB','majri ob'])),{scope:'site',sites:['Majri OB']});
 assert.deepEqual(placeOf(hr('a','All Sites')),{scope:'all',sites:[]});
 assert.deepEqual(placeOf(director),{scope:'all',sites:[]});
 assert.deepEqual(placeOf(hr('a','',{adminLevel:'Site Admin'})),{scope:'none',sites:[]});
 // A site assignment HR Pulse cannot read is "no site", never an error on someone else's request.
 assert.deepEqual(placeOf(hr('a',[7])),{scope:'none',sites:[]});
 assert.deepEqual(placeOf(null),{scope:'all',sites:[]});
});

test('one site is one group, however HR Pulse and Pulse-II write it',()=>{
 const read=siteReader(MASTERS);
 assert.deepEqual(['Majri OB','majri oc','WCL-MAJRI','MAJRI II',MASTERS[0].id].map(value=>read(value)),Array(5).fill({key:'site:WCL-MAJRI',name:'Majri OB'}));
 assert.deepEqual(read('Dudhichua East OC'),{key:'site:NCL-DUDE',name:'Dudhichua OB East'});
 // A mine that is not in HR's Site Master yet still falls on its code, with the name the Employee Master copy uses.
 assert.deepEqual(read('Jayant OC'),{key:'site:NCL-JAYANT',name:'Jayant OB'});
 // Any other place goes by its name, "OC" read as "OB".
 assert.equal(read('Lalpeth OC').key,read('LALPETH  OB').key);
 assert.deepEqual(read('Nagpur CO'),{key:'site:NGP-HO',name:'Nagpur CO'});
});

test('only login lines are taken from Pulse-II',()=>{
 assert.deepEqual(readPulseIILogins({logins:[{login:' Majri.Operator ',name:'Majri Operator',scope:'site',sites:['Majri OC'],place:'Majri OC',lastSeenAt:seen},
  {login:'',name:''},null,{login:'x',scope:'sideways',sites:['A','B'],lastSeenAt:'not a time'}]}),
  [{login:'majri.operator',name:'Majri Operator',scope:'site',sites:['Majri OC'],place:'Majri OC',seenAt:seen},
   {login:'x',name:'x',scope:'several',sites:['A','B'],place:'',seenAt:null}]);
 assert.deepEqual(readPulseIILogins(null),[]);
 assert.deepEqual(readPulseIILogins({logins:'no'}),[]);
});

const PRESENT=[
 {actor:'majri.hr',name:'Majri HR',scope:'site',sites:['Majri OB'],seen_at:new Date(seen)},
 {actor:'sasti.hr',name:'Sasti HR',scope:'site',sites:['WCL-SASTI'],seen_at:new Date(seen)},
 {actor:'region.hr',name:'Region HR',scope:'several',sites:['Majri OB','Sasti OB'],seen_at:new Date(seen)},
 {actor:'sample.director',name:'Sample Director',scope:'all',sites:[],seen_at:new Date(seen)},
];
const PULSE=readPulseIILogins({logins:[
 {login:'majri.operator',name:'Majri Operator',scope:'site',sites:['Majri OC'],lastSeenAt:seen},
 {login:'majri.pm',name:'Majri PM',scope:'site',sites:['MAJRI II'],lastSeenAt:seen},
 {login:'MAJRI.HR',name:'Majri HR',scope:'site',sites:['Majri OC'],lastSeenAt:'2026-12-03T04:01:00.000Z'},
 {login:'wani.manager',name:'Wani Manager',scope:'several',sites:[],place:'Wani region',lastSeenAt:seen},
 {login:'new.login',name:'New Login',scope:'none',sites:[],lastSeenAt:seen},
]});

test('a login in both softwares is one line; the groups add up to the total',()=>{
 const answer=workingGroups({present:PRESENT,pulse:PULSE,read:siteReader(MASTERS),me:director});
 assert.equal(answer.everySite,true);
 assert.equal(answer.total,8);
 assert.equal(answer.groups.reduce((sum,group)=>sum+group.count,0),8);
 assert.deepEqual(answer.groups.map(group=>[group.site,group.count]),[['Majri OB',3],['Sasti OB',1],[WORKING_GROUPS.several,2],[WORKING_GROUPS.all,1],[WORKING_GROUPS.none,1]]);
 const majri=answer.groups[0];
 assert.deepEqual(majri.logins.map(line=>[line.name,line.software.join(' + ')]),[['Majri HR','HR Pulse + Pulse-II'],['Majri Operator','Pulse-II'],['Majri PM','Pulse-II']]);
 // The later of the two softwares' times is the login's time.
 assert.equal(majri.logins[0].seenAt,'2026-12-03T04:01:00.000Z');
 const several=answer.groups[2];
 assert.deepEqual(several.logins.map(line=>[line.name,line.sites]),[['Region HR',['Majri OB','Sasti OB']],['Wani Manager',['Wani region']]]);
});

test('without Pulse-II the count is HR Pulse\'s alone',()=>{
 const answer=workingGroups({present:PRESENT,pulse:null,read:siteReader(MASTERS),me:director});
 assert.equal(answer.total,4);
 assert.ok(answer.groups.every(group=>group.logins.every(line=>line.software.join()==='HR Pulse')));
});

test('a login limited to sites sees its own sites only, and always itself',()=>{
 const read=siteReader(MASTERS);
 const site=workingGroups({present:PRESENT,pulse:PULSE,read,me:hr('majri.hr','Majri OB')});
 assert.equal(site.everySite,false);
 assert.deepEqual(site.groups.map(group=>[group.site,group.logins.map(line=>line.login)]),[['Majri OB',['majri.hr','majri.operator','majri.pm']]]);
 assert.equal(site.total,3);
 const region=workingGroups({present:PRESENT,pulse:PULSE,read,me:hr('region.hr','Majri OB|Sasti OB')});
 assert.deepEqual(region.groups.map(group=>[group.site,group.count]),[['Majri OB',3],['Sasti OB',1],[WORKING_GROUPS.several,1]]);
 assert.deepEqual(region.groups[2].logins.map(line=>line.login),['region.hr']);
 const nowhere=workingGroups({present:[...PRESENT,{actor:'loose.login',name:'Loose Login',scope:'none',sites:[],seen_at:new Date(seen)}],pulse:PULSE,read,me:hr('loose.login','',{adminLevel:'Site Admin'})});
 assert.deepEqual(nowhere.groups.map(group=>[group.site,group.logins.map(line=>line.login)]),[[WORKING_GROUPS.none,['loose.login']]]);
});

// A stand-in for the two tables the read touches.
function store({rows=[],fail=false}={}){
 const state={rows:[...rows],statements:[],notes:[]};
 const query=async(sql,params=[])=>{
  state.statements.push(sql.trim().split(/\s+/).slice(0,3).join(' '));
  if(fail)throw new Error('database is away');
  if(sql.startsWith('CREATE TABLE IF NOT EXISTS hr_working_now'))return {rows:[]};
  if(sql.startsWith('INSERT INTO hr_working_now')){
   const [actor,name,scope,sites]=params;
   state.notes.push(actor);
   state.rows=[...state.rows.filter(row=>row.actor!==actor),{actor,name,scope,sites,seen_at:new Date(seen)}];
   return {rows:[]};
  }
  if(sql.startsWith('SELECT actor,name,scope,sites,seen_at FROM hr_working_now')){assert.deepEqual(params,[WORKING_WINDOW_SECONDS]);return {rows:[...state.rows]};}
  if(sql.includes("kind='sites'"))return {rows:MASTERS};
  throw new Error('unexpected statement: '+sql);
 };
 return {state,pool:{query}};
}
const settle=()=>new Promise(resolve=>setTimeout(resolve,5));

test('a signed-in login is noted at most once a minute, and a failing database never reaches the caller',async()=>{
 let at=1_000_000;
 const {state,pool}=store();
 const working=createWorkingNow(pool,{now:()=>at,key:()=>''});
 working.noteWorking(hr('Majri.HR','Majri OB'));working.noteWorking(hr('majri.hr','Majri OB'));
 await settle();
 assert.deepEqual(state.notes,['majri.hr']);
 at+=NOTE_EVERY_MS-1;working.noteWorking(hr('majri.hr','Majri OB'));await settle();
 assert.equal(state.notes.length,1);
 at+=1;working.noteWorking(hr('majri.hr','Majri OB|Sasti OB'));await settle();
 assert.equal(state.notes.length,2);
 assert.deepEqual(state.rows[0],{actor:'majri.hr',name:'MAJRI.HR',scope:'several',sites:['Majri OB','Sasti OB'],seen_at:new Date(seen)});
 // No login, a broken profile, a database that is away: nothing is thrown.
 working.noteWorking(null);working.noteWorking({});
 const away=createWorkingNow(store({fail:true}).pool,{now:()=>at,key:()=>''});
 assert.doesNotThrow(()=>away.noteWorking(hr('sasti.hr','Sasti OB')));
 await settle();
});

test('the answer counts both softwares, asks Pulse-II once in 30 seconds with the shared key, and counts the asker',async()=>{
 let at=5_000_000;const calls=[];
 const {pool}=store({rows:PRESENT.slice(0,2)});
 const request=async(url,options)=>{calls.push([String(url),options.headers['X-HR-Pulse-Key'],options.redirect]);return Response.json({logins:[{login:'majri.operator',name:'Majri Operator',scope:'site',sites:['Majri OC'],lastSeenAt:seen}]});};
 const working=createWorkingNow(pool,{now:()=>at,key:()=>KEY,request,origin:'https://pulse-ii.example'});
 const answer=await working.workingNow(director);
 assert.deepEqual(calls,[['https://pulse-ii.example/api/integrations/hr/working-now',KEY,'error']]);
 assert.equal(answer.pulseII,true);
 assert.equal(answer.withinMinutes,3);
 assert.equal(answer.asOf,new Date(at).toISOString());
 assert.deepEqual(answer.groups.map(group=>[group.site,group.count]),[['Majri OB',2],['Sasti OB',1],[WORKING_GROUPS.all,1]]);
 assert.equal(answer.total,4);
 at+=PULSE_II_EVERY_MS-1;await working.workingNow(director);
 assert.equal(calls.length,1);
 at+=1;await Promise.all([working.workingNow(director),working.workingNow(director)]);
 assert.equal(calls.length,2);
});

test('Pulse-II away, not released yet or not connected: HR Pulse\'s logins are still counted',async()=>{
 const logged=[];
 for(const [request,key,logs] of [
  [async()=>{throw new Error('timed out');},()=>KEY,0],
  [async()=>new Response('{}',{status:404}),()=>KEY,0],
  [async()=>new Response('{}',{status:500}),()=>KEY,1],
  [async()=>{throw new Error('must not be asked without the key');},()=>'',0],
 ]){
  logged.length=0;
  const working=createWorkingNow(store({rows:PRESENT.slice(0,2)}).pool,{now:()=>1,key,request,log:line=>logged.push(line)});
  const answer=await working.workingNow(hr('majri.hr','Majri OB'));
  assert.equal(answer.pulseII,false);
  assert.deepEqual(answer.groups.map(group=>[group.site,group.count]),[['Majri OB',1]]);
  assert.equal(logged.length,logs);
 }
});

test('the route answers a signed-in login only, and every signed-in call notes its login',async()=>{
 const noted=[];
 const service={noteWorking:profile=>noted.push(profile.actor),workingNow:async profile=>({total:1,asked:profile.actor}),config:async()=>({ok:true})};
 const grant='g'.repeat(43);
 const server=createApi({query:async()=>({}),service,authenticate:async token=>token===grant?{actor:'majri.hr',name:'Majri HR',permissions:{application:'HR'}}:null}).listen(0);
 try{
  const base=`http://127.0.0.1:${server.address().port}`;
  assert.equal((await fetch(base+'/api/working-now')).status,401);
  assert.deepEqual(noted,[]);
  const answer=await fetch(base+'/api/working-now',{headers:{Authorization:'Bearer '+grant}});
  assert.equal(answer.status,200);
  assert.deepEqual(await answer.json(),{total:1,asked:'majri.hr'});
  await fetch(base+'/api/config',{headers:{Authorization:'Bearer '+grant}});
  assert.deepEqual(noted,['majri.hr','majri.hr']);
 }finally{server.close();}
});
