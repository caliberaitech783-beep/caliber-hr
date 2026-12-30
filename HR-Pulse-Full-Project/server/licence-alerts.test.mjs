// Driving licence expiry alerts (licence-alerts.mjs). Every person below is made up.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {alertOf,alertMessage,createLicenceAlerts} from './licence-alerts.mjs';

const DAY='2026-12-31';
test('an alert at 30 days, 15 days and the day, 2 days late at most',()=>{
  assert.equal(alertOf('2027-01-30',DAY),30);
  assert.equal(alertOf('2027-01-28',DAY),30,'two days late');
  assert.equal(alertOf('2027-01-27',DAY),null,'27 days: none');
  assert.equal(alertOf('2027-01-15',DAY),15);
  assert.equal(alertOf('2026-12-31',DAY),0);
  assert.equal(alertOf('2026-12-29',DAY),0,'expired 2 days ago: still told');
  assert.equal(alertOf('2026-12-28',DAY),null,'expired longer ago: never (the first run does not flood)');
  assert.equal(alertOf('',DAY),null);
});

test('the message names each person under the alert, the day first',()=>{
  const text=alertMessage('Majri OB',[{mark:30,name:'Ram Lal',code:'CMLL1',designation:'Tipper Driver',dlNo:'MH12',dlTill:'2027-01-30'},{mark:0,name:'Shyam',code:'CMLL2',designation:'Dozer Operator',dlNo:'',dlTill:'2026-12-31'}]);
  assert.match(text,/DRIVING LICENCE ALERT · Majri OB/);
  assert.ok(text.indexOf('EXPIRES TODAY')<text.indexOf('EXPIRING IN 30 DAYS'));
  assert.match(text,/1\. Shyam \(CMLL2\) · Dozer Operator · DL not entered · valid upto 31-12-2026/);
  assert.match(text,/Update licence/);
});

function standIn(){
  const keys=new Set(),hierarchy={'WCL-MAJRI':{steps:[{label:'HR Manager',approvers:['MajriHR']},{label:'Project Manager',approvers:['majripm']}]}};
  const client={async query(sql,args=[]){
    if(/SELECT 1 FROM hr_licence_alerts/.test(sql))return {rows:keys.has(args[0])?[1]:[]};
    if(/INSERT INTO hr_licence_alerts/.test(sql)){if(keys.has(args[0]))return {rows:[]};keys.add(args[0]);return {rows:[{key:args[0]}]};}
    if(/joiningHierarchies/.test(sql)){const h=hierarchy[args[0]];return {rows:h?[{data:h}]:[]};}
    return {rows:[]};
  },release(){}};
  return {pool:{connect:async()=>client},keys};
}
const sites=[{id:'m',code:'WCL-MAJRI',name:'Majri OC'},{id:'o',code:'CMLL-CO',name:'Corporate Office'}];
const people=[
  {id:'1',siteId:'m',code:'CMLL1',name:'Driver Thirty',group:'Drivers',designation:'Tipper Driver',dlNo:'MH1',dlTill:'2027-01-30',gone:false},
  {id:'2',siteId:'m',code:'CMLL2',name:'Operator Today',group:'Operators',designation:'Dozer Operator',dlNo:'MH2',dlTill:'2026-12-31',gone:false},
  {id:'3',siteId:'m',code:'CMLL3',name:'Driver Left',group:'Drivers',designation:'Tipper Driver',dlNo:'MH3',dlTill:'2026-12-31',gone:true},
  {id:'4',siteId:'m',code:'CMLL4',name:'Driver Fine',group:'Drivers',designation:'Tipper Driver',dlNo:'MH4',dlTill:'2027-06-01',gone:false},
  {id:'5',siteId:'o',code:'CMLL5',name:'Office Driver',group:'Drivers',designation:'Car Driver',dlNo:'MH5',dlTill:'2027-01-15',gone:false},
];

test('once a day from 9:00, to the site HR Manager and the RHR, each alert once',async()=>{
  const {pool,keys}=standIn(),sent=[];let clock={day:DAY,hour:8};
  const alerts=createLicenceAlerts(pool,{now:()=>clock,readPeople:async()=>({people,sites}),queue:async(db,key,to,message)=>sent.push({key,to,message})});
  assert.deepEqual(await alerts.licenceAlerts(),{skipped:'before 9:00'});
  clock={day:DAY,hour:9};
  const first=await alerts.licenceAlerts();
  assert.equal(sent.length,2,'one message a site');
  const majri=sent.find(m=>/Majri OB/.test(m.message));
  assert.deepEqual(majri.to.sort(),['majrihr','viratsingh'],'the site HR Manager and WCL RHR, never the PM');
  assert.match(majri.message,/Operator Today/);assert.match(majri.message,/Driver Thirty/);
  assert.doesNotMatch(majri.message,/Driver Left|Driver Fine/);
  const office=sent.find(m=>/Corporate Office/.test(m.message));
  assert.deepEqual(office.to.sort(),['vinodpinjarkar','viratsingh'],'a site of no region: both RHRs');
  assert.equal(first.sent.length,2);
  assert.deepEqual(await alerts.licenceAlerts(),{skipped:'done today'});
  clock={day:'2027-01-01',hour:10};
  await alerts.licenceAlerts();
  assert.equal(sent.length,2,'the next day: each alert already sent, nothing again');
  assert.ok(keys.has('dl:2:2026-12-31:0'));
});

test('a renewed licence (another date) gets its own alerts later',async()=>{
  const {pool}=standIn(),sent=[];
  const alerts=createLicenceAlerts(pool,{now:()=>({day:DAY,hour:9}),readPeople:async()=>({people:[{...people[1],dlTill:'2027-01-30'}],sites}),queue:async(db,key,to,message)=>sent.push(message)});
  await alerts.licenceAlerts();
  assert.match(sent[0],/EXPIRING IN 30 DAYS/);
});
