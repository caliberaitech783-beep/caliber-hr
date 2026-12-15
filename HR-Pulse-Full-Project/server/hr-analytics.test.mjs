// HR Analytics (hr-analytics.mjs): its figures on made-up people, the lists behind every figure, the login's sites and
// what is never sent. The tabs are also read on a real database in dashboard-postgres.test.mjs.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createAnalytics,ANALYTICS_TABS} from './hr-analytics.mjs';
import {keeper} from './dashboard-data.mjs';

const MW=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const helpers={
  fail:(message,status=400)=>{throw Object.assign(new Error(message),{status});},
  answer:(title,columns,rows,note='')=>({title,columns:columns.map(([key,label,num])=>({key,label,num:Boolean(num)})),rows,note}),
  showDay:day=>day?`${day.slice(8,10)}-${day.slice(5,7)}-${day.slice(0,4)}`:'',showTime:()=>'15-12-2026 10:00',
  rupees:value=>'₹ '+Math.round(Number(value)||0).toLocaleString('en-IN'),number:value=>Number(value)||0,
  sum:(rows,pick)=>rows.reduce((total,row)=>total+(Number(pick(row))||0),0),
  tally:(rows,pick)=>{const counts=new Map();for(const row of rows){const key=pick(row);counts.set(key,(counts.get(key)||0)+1);}return counts;},
  top:(counts,limit=10)=>[...counts].sort((a,b)=>b[1]-a[1]).slice(0,limit),monthWords:month=>`${MW[Number(month.slice(5,7))-1]} ${month.slice(0,4)}`,
  daysBetween:(from,to)=>Math.round((Date.parse(to)-Date.parse(from))/86_400_000),bandOf:(bands,value)=>bands.find(([,from,until])=>value>=from&&value<until)?.[0]||'',
  SERVICE_BANDS:[['Under 3 months',0,90],['3 to 12 months',90,365],['1 years and more',365,Infinity]],AGE_BANDS:[['18 to 35',18,36],['36 and above',36,200]],
  MISSING_DETAILS:[['noBank','Bank account',person=>!person.bank],['noUan','UAN',person=>!person.uan],['noAadhaar','Aadhaar',person=>!person.aadhaar],['noPan','PAN',person=>!person.pan],
    ['noHours','Working hours',person=>!person.hours],['noJoinDate','Date of joining',person=>!person.joined],['noDob','Date of birth',person=>!person.dob],['noMobile','Mobile',person=>!person.mobile],['noDepartment','Department',person=>!person.department]],
};
const MAJRI='11111111-1111-4111-8111-111111111111',SASTI='22222222-2222-4222-8222-222222222222',JAYANT='33333333-3333-4333-8333-333333333333';
const SITES=[{id:MAJRI,code:'WCL-MAJRI',name:'Majri OC'},{id:SASTI,code:'WCL-SASTI',name:'Sasti OC'},{id:JAYANT,code:'NCL-JAYANT',name:'Jayant OB'}];
let serial=0;
const person=(siteId,more)=>({id:`p${++serial}`,code:`CMLL${1000+serial}`,name:`Person ${serial}`,siteId,site:SITES.find(site=>site.id===siteId).name,designation:'Dumper Driver',department:'Driver',group:'Drivers',
  joined:'2025-01-10',left:'',gone:false,bank:'On',uan:'On',aadhaar:'123412341234',pan:'ABCDE1234F',hours:'12',mobile:'9999999999',dob:'1990-01-01',scheme:'HPC',...more});
const PEOPLE=[
  person(MAJRI,{}),person(MAJRI,{}),person(MAJRI,{group:'Other staff',designation:'Clerk',department:'HR'}),
  person(MAJRI,{joined:'2026-08-05',left:'2026-09-20',gone:true}),            // joined and left within 90 days
  person(MAJRI,{joined:'2024-03-01',left:'2026-10-15',gone:true}),            // left after long service
  person(MAJRI,{gone:true}),                                                  // marked Left with no leaving date
  person(MAJRI,{joined:'2026-11-03',bank:'',hours:''}),                       // joined in November, details missing
  person(MAJRI,{joined:'2026-12-02'}),                                        // joined this month: not in any month shown
  person(SASTI,{joined:'2026-07-01',left:'2026-11-30',gone:true,group:'Operators',designation:'Excavator Operator'}),
  person(SASTI,{}),
  person(JAYANT,{}),                                                          // a site the login does not have
];
const FINAL=[
  {site_id:MAJRI,month:'2026-11',kind:'driving',status:'P',n:50},{site_id:MAJRI,month:'2026-11',kind:'driving',status:'A',n:6},{site_id:MAJRI,month:'2026-11',kind:'others',status:'MP',n:4},
  {site_id:MAJRI,month:'2026-11',kind:'driving',status:'PL',n:3},{site_id:SASTI,month:'2026-11',kind:'driving',status:'P*',n:20},{site_id:JAYANT,month:'2026-11',kind:'driving',status:'A',n:99}];
const WEEKDAYS=[{site_id:MAJRI,dow:1,kind:'driving',absent:3,due:20},{site_id:MAJRI,dow:2,kind:'driving',absent:3,due:36}];
const REQUESTS=[
  {id:'r1',kind:'leaveRequests',code:'LR-1',employee_id:'p1',employee_name:'Person 1',site_id:MAJRI,from_date:'2026-11-01',to_date:'2026-11-10',days:'10',leave_type:'t1'},
  {id:'r2',kind:'outDutyRequests',code:'OD-1',employee_id:'p2',employee_name:'Person 2',site_id:MAJRI,od_date:'2026-10-05',to_date:'2026-10-06',duty_type:'On duty'},
  {id:'r3',kind:'outDutyRequests',code:'OD-2',employee_id:'p2',employee_name:'Person 2',site_id:MAJRI,od_date:'2026-09-01',to_date:'2026-09-01',duty_type:'VTC training'},
  {id:'r4',kind:'leaveRequests',code:'LR-2',employee_id:'p11',employee_name:'Person 11',site_id:JAYANT,from_date:'2026-11-01',to_date:'2026-11-05',days:'5',leave_type:'t1'}];
const TRIALS=[{id:'t-1',code:'TF/2026-27/001',name:'Ram',month:'2026-10',stage:'CLEARED',site:'Majri OC',result:'PASS',post:'VLB Driver'},
  {id:'t-2',code:'TF/2026-27/002',name:'Shyam',month:'2026-11',stage:'REJECTED',site:'WCL-SASTI',result:'FAIL',post:'ELB'},
  {id:'t-3',code:'TF/2026-27/003',name:'Mohan',month:'2026-11',stage:'APPROVAL',site:'Jayant OB',result:'PASS',post:'VLB'}];

function setup({payroll=true,sites=[MAJRI,SASTI],pick=''}={}){
  const asked=[];
  const read=async(name,sql,params)=>{asked.push(name);
    if(name==='analytics: final marks by month')return FINAL;
    if(name==='analytics: final marks by weekday')return WEEKDAYS;
    if(name==='analytics: leave and out duty')return REQUESTS;
    if(name==='analytics: leave types')return [{id:'t1',code:'PL',name:'Paid Leave'}];
    if(name==='analytics: trial forms')return TRIALS;
    if(name==='analytics: marks by site')return [{site_id:MAJRI,days:10,people:3},{site_id:JAYANT,days:99,people:40}];
    if(name==='analytics: marks of one site')return [{code:'CMLL1001',name:'Person 1',designation:'Dumper Driver',days:6,marks:'A',last:'2026-11-29'}];
    if(name==='analytics: loans running')return [{site_id:MAJRI,n:2,given:50000,recovered:20000},{site_id:JAYANT,n:9,given:900000,recovered:0}];
    if(name==='analytics: loans given')return [{site_id:MAJRI,month:'2026-10',n:1,amount:30000}];
    if(name==='analytics: loans recovered')return [{site_id:MAJRI,month:'2026-11',amount:5000}];
    if(name==='analytics: increments')return [{site_id:MAJRI,month:'2026-11',n:1,rise:1500}];
    if(name==='analytics: paid training')return [{site_id:SASTI,month:'2026-11',n:2,amount:4000}];
    if(name==='analytics: increments of the months')return [{employee_id:'CMLL1001',name:'Person 1',site_id:MAJRI,designation:'Driver',salary_type:'HPC',old_amount:1341,new_amount:1375,effective_month:'2026-11'}];
    return [];};
  const inSet=new Set(pick?[pick]:sites),everything=false;
  const byId=new Map(PEOPLE.map(one=>[one.id,one]));
  const ctx={profile:{actor:'majri.hr',permissions:{hrDesktopAccess:payroll?['Dashboard','Payroll Management']:['Dashboard']}},today:'2026-12-15',read,base:{byId,people:PEOPLE,sites:SITES},
    sites:SITES.filter(site=>inSet.has(site.id)),everything,inScope:siteId=>inSet.has(siteId),siteName:siteId=>SITES.find(site=>site.id===siteId)?.name||'Unassigned',
    siteOf:(siteId,employeeId)=>siteId||byId.get(employeeId)?.siteId||'',people:PEOPLE.filter(one=>inSet.has(one.siteId)),siteChoices:SITES.filter(site=>sites.includes(site.id)).map(({id,name})=>({id,name}))};
  const payrollRead=async(profile,app,path,{month})=>month==='2026-11'?{runs:[{calcNo:'SC-0009',site:'Majri OC',scheme:'HPC',totals:{gross:300000,toPay:270000,employees:10}}]}:{runs:[]};
  const openOf=(ctx,code)=>{const one=PEOPLE.find(p=>p.code===code);return one&&ctx.inScope(one.siteId)?{k:'person',id:one.id}:undefined;};
  const analytics=createAnalytics({keep:keeper(()=>0),now:()=>0,payrollRead,openOf,...helpers});
  return {ctx,analytics,asked};
}
const params=values=>new URLSearchParams(values);
const figures=section=>[...(section.items||[]),...(section.rows||[]),...(section.series||[])];

test('the months are whole months ending last month, and the figures follow the Employee Master dates',async()=>{
  const {ctx,analytics}=setup();
  const page=await analytics.tab(ctx,params({tab:'overview',months:'6'}));
  assert.deepEqual(page.period,{months:6,from:'2026-06',to:'2026-11',label:'Jun 2026 – Nov 2026'});
  assert.deepEqual(page.tabs.map(tab=>tab.key),ANALYTICS_TABS.map(([key])=>key));
  const tiles=Object.fromEntries(page.sections[0].items.map(item=>[item.label,item.value]));
  // On the books at the end of November: Majri 1,2,3 and 7 (6 has no leaving date and is never counted), Sasti 10; 9 left on 30 Nov.
  assert.equal(tiles['Headcount, end of Nov 2026'],5);
  assert.equal(tiles.Joined,3);                       // 9 in July, 4 in August, 7 in November
  assert.equal(tiles['Left within 90 days'],1);
  assert.equal(tiles['Marked Left, no leaving date'],1);
  assert.ok(!JSON.stringify(page).includes('Jayant'),'a site of another login is never in the page');
});

test('every figure of every tab opens a list that can be read, and no identity or bank number is sent',async()=>{
  const {ctx,analytics}=setup(),failures=[],seen=new Set();
  for(const [tab] of ANALYTICS_TABS){
    const page=await analytics.tab(ctx,params({tab,months:'12'}));
    const lists=[...page.hero.map(item=>item.list),...page.sections.flatMap(section=>[...figures(section).flatMap(one=>[one.list,...Object.values(one.lists||{}),...(Array.isArray(one.lists)?one.lists:[])]),...Object.values(section.totalLists||{})])].filter(Boolean);
    for(const spec of lists){
      if(!String(spec.k).startsWith('a'))continue;   // the Dashboard's own lists are checked by its own tests
      const key=JSON.stringify(spec);if(seen.has(key))continue;seen.add(key);
      try{const got=await analytics.list(ctx,spec);if(!got||!Array.isArray(got.rows))failures.push([tab,key,'no rows']);
        for(const row of got.rows)if(row.open&&row.open.k&&row.open.k.startsWith('a')&&row.open.site)await analytics.list(ctx,row.open);}
      catch(error){failures.push([tab,key,error.message]);}
    }
    const text=JSON.stringify(page);
    for(const secret of ['123412341234','ABCDE1234F','9999999999'])assert.ok(!text.includes(secret),`${tab} sends ${secret}`);
  }
  assert.deepEqual(failures,[]);
  assert.ok(seen.size>30,`only ${seen.size} lists were offered`);
});

test('the lists behind the figures hold the right people, and a site of another login is refused',async()=>{
  const {ctx,analytics}=setup();
  const left=await analytics.list(ctx,{k:'aPeople',f:'left',from:'2025-12',to:'2026-11',kind:'all'});
  assert.deepEqual(left.rows.map(row=>row.code).sort(),['CMLL1004','CMLL1005','CMLL1009']);
  const early=await analytics.list(ctx,{k:'aPeople',f:'early',from:'2025-12',to:'2026-11',kind:'all'});
  assert.deepEqual(early.rows.map(row=>[row.code,row.detail]),[['CMLL1004','Stayed 2 months']]);
  const noDate=await analytics.list(ctx,{k:'aPeople',f:'noLeaveDate',kind:'all'});
  assert.deepEqual(noDate.rows.map(row=>row.code),['CMLL1006']);
  const drivers=await analytics.list(ctx,{k:'aPeople',f:'left',from:'2025-12',to:'2026-11',kind:'driving'});
  assert.deepEqual(drivers.rows.map(row=>row.code).sort(),['CMLL1004','CMLL1005','CMLL1009']);
  const marks=await analytics.list(ctx,{k:'aMarks',mark:'absent',from:'2026-11',to:'2026-11',kind:'all'});
  assert.deepEqual(marks.rows.map(row=>[row.site,row.days]),[['Majri OC',10]],'the sites first, only the login\'s');
  const leave=await analytics.list(ctx,{k:'aLeave',what:'leave',from:'2025-12',to:'2026-11',kind:'all'});
  assert.deepEqual(leave.rows.map(row=>[row.code,row.days]),[['LR-1',10]]);
  const vtc=await analytics.list(ctx,{k:'aLeave',what:'vtc',from:'2025-12',to:'2026-11',kind:'all'});
  assert.deepEqual(vtc.rows.map(row=>row.code),['OD-2']);
  const trials=await analytics.list(ctx,{k:'aTrials',from:'2025-12',to:'2026-11'});
  assert.deepEqual(trials.rows.map(row=>row.code),['TF/2026-27/001','TF/2026-27/002'],'Sasti is found by its code; Jayant is not the login\'s');
  await assert.rejects(analytics.list(ctx,{k:'aPeople',f:'everything',from:'2026-11',to:'2026-11'}),/not known/);
  await assert.rejects(analytics.list(ctx,{k:'aMarks',mark:'absent',from:'2026-13',to:'2026-11'}),/not known/);
});

test('Pay & cost needs Payroll Management, counts the login\'s sites only, and reads Pulse-II only from November 2026',async()=>{
  const none=setup({payroll:false});
  const page=await none.analytics.tab(none.ctx,params({tab:'cost'}));
  assert.equal(page.sections[0].type,'missing');
  await assert.rejects(none.analytics.list(none.ctx,{k:'aSheets',month:'2026-11'}),{status:403});
  const {ctx,analytics}=setup();
  const cost=await analytics.tab(ctx,params({tab:'cost',months:'12'}));
  const tiles=Object.fromEntries(cost.sections[0].items.map(item=>[item.label,item.value]));
  assert.equal(tiles['Gross, Nov 2026'],'₹ 3,00,000');
  assert.equal(tiles['Loans still to recover'],'₹ 30,000','Jayant\'s loans are not the login\'s');
  assert.equal(tiles['Paid training, 12 months'],'₹ 4,000');
});

test('a tab that cannot be read says so on its own card and the band still stands',async()=>{
  const {ctx,analytics}=setup();
  ctx.read=async()=>null;
  const page=await analytics.tab(ctx,params({tab:'attendance'}));
  assert.equal(page.sections[0].type,'missing');
  assert.equal(page.hero.length,4);
  await assert.rejects(analytics.tab(ctx,params({tab:'nothing'})),/Choose a tab/);
});
