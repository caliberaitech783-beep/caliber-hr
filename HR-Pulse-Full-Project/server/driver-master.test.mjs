// Serial No. 1, Driver Master Details (driver-master.mjs). Every person and salary sheet below is made up.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createDriverMaster,categoryOf,loadSaves,SAVES_SQL,loadUpdated,updatedLabel,missingOf,SCREEN_SOURCES,UPDATED_SQL,UPDATED_FROM,MOVE_SOURCES,MOVED_FROM,SOURCE_NAMES} from './driver-master.mjs';
import {groupOf,istDay,addDays} from './dashboard-data.mjs';
import {statusFromDays,statusWords} from './employee-status.mjs';

const NOW=Date.parse('2026-12-28T06:00:00Z');
const SITES=[{id:'m',code:'WCL-MAJRI',name:'Majri OC'},{id:'s',code:'WCL-SASTI',name:'Sasti OC'},{id:'n',code:'HO-NAGPUR',name:'Nagpur CO'}];
let serial=0;
const person=(number,siteId,designation,more={})=>{const one={id:'p'+(++serial),joinedId:'',siteId,site:'',source:'register',code:'CMLL'+number,number:String(number),name:'Person '+number,gone:false,designation,category:'',joined:'2026-01-05',left:'',...more};one.group=groupOf(one);return one;};
const PEOPLE=[
  person(1,'m','VOLVO DRIVER'),person(2,'m','Volvo Driver',{joinedId:'j2'}),person(3,'m','DRIVER (TIPPER)',{source:'joining',joined:'2026-12-04'}),
  person(4,'m','EXCAVATOR OPERATOR',{gone:true,left:'2026-12-10'}),person(5,'m','HELPER'),person(6,'m','HELPER'),
  person(7,'s','SCANIA DRIVER'),person(8,'s','TIPPER DRIVER',{joined:'2026-12-02'}),person(9,'s','VOLVO DRIVER',{gone:true,left:'2026-12-12'}),person(10,'s','',{category:'Clerk'})];
const line=(number,more={})=>({number:String(number),employeeId:'CMLL'+number,name:'Person '+number,designation:'X',payableDays:20,toPay:9000,...more});
// Sheets by site|month|scheme. November is saved at both mines; December at Majri only, unless a test adds Sasti's.
const NOV={'Majri OB|2026-11|HPC':[1,2,4,5].map(n=>line(n)),'Majri OB|2026-11|FIX':[line(6),line(7),line(77),line(50,{payableDays:0,toPay:0})],'Sasti OB|2026-11|HPC':[line(9),line(10)]};
const DEC_MAJRI={'Majri OB|2026-12|HPC':[line(1),line(2),line(3)],'Majri OB|2026-12|FIX':[line(6,{payableDays:0,toPay:0})]};
const DEC_SASTI={'Sasti OB|2026-12|HPC':[line(7),line(8),line(10)]};
function make(sheets,{menus=['Dashboard','Payroll Management'],sites=SITES,down='',at=()=>NOW,updated,saves,status,scans}={}){
  const asked=[],base={sites:SITES,people:PEOPLE,byId:new Map(PEOPLE.map(one=>[one.id,one]))},ids=new Set(sites.map(one=>one.id));
  const people=PEOPLE.filter(one=>ids.has(one.siteId));
  const ctx={profile:{actor:'x',permissions:{hrDesktopAccess:menus}},today:istDay(NOW),base,sites,people,active:people.filter(one=>!one.gone),
    ...(updated===undefined?{}:{updated:async()=>updated}),
    ...(saves===undefined?{}:{saves:async()=>saves}),
    ...(status===undefined?{}:{status:async()=>status}),
    ...(scans===undefined?{}:{scans:async()=>{if(scans==='down')throw new Error('down');return scans;}}),
    requests:async()=>({leave:[{status:'APPROVED',employeeId:PEOPLE[4].id,fromDate:'2026-11-28',toDate:'2026-12-20'},{status:'PENDING',employeeId:PEOPLE[5].id,fromDate:'2026-12-01',toDate:'2026-12-20'}]})};
  const board=createDriverMaster({now:at,log:()=>{},showDay:day=>day,monthWords:month=>month,fail:message=>{throw new Error(message);},
    answer:(title,columns,rows,note='')=>({title,columns,rows,...(note?{note}:{})}),salarySheet:async(site,month,scheme)=>{asked.push(site+month+scheme);if(site===down)throw new Error('down');const lines=sheets[`${site}|${month}|${scheme}`];return lines?{run:{calcNo:'1'},lines}:{run:null};}});
  return {ctx,asked,board,report:(tab,more={})=>board.report(ctx,tab,new URLSearchParams(more)),list:spec=>board.list(ctx,spec)};
}
const add=(cells,site,key)=>cells.filter(cell=>cell.site===site).reduce((sum,cell)=>sum+cell[key],0);
const figures=(got,site)=>Object.fromEntries(['before','after','left','leave','check','movedOut','movedIn','added'].map(key=>[key,add(got.cells,site,key)]));

test('a designation written in several ways is one category',()=>{
  for(const text of ['TIPPER DRIVER','Tipper  Driver','DRIVER (TIPPER)','Driver - Tipper','tipper driver.'])assert.equal(categoryOf({designation:text}),'Tipper Driver',text);
  assert.deepEqual(['PC OPERATOR','EICHER DRIVER (OB)','SCANIA DRIVER','DRIVER',''].map(designation=>categoryOf({designation})),['PC Operator','Eicher Driver (OB)','Scania Driver','Driver','Not set']);
  assert.equal(categoryOf({designation:'',category:'Volvo Driver'}),'Volvo Driver');
});

test('A: every active person once, software first, the rest Excel, under the final site names',async()=>{
  const {cells}=await make(NOV).report('driver-master');
  assert.equal(cells.reduce((sum,cell)=>sum+cell.software+cell.excel+cell.updated,0),8);
  assert.deepEqual([add(cells,'Majri OB','software'),add(cells,'Majri OB','excel'),add(cells,'Sasti OB','software'),add(cells,'Sasti OB','excel')],[2,3,0,3]);
  assert.deepEqual(cells.find(cell=>cell.category==='Volvo Driver'),{site:'Majri OB',group:'Drivers',category:'Volvo Driver',software:1,excel:1,updated:0,complete:0,partly:0,leave:0,inactive:0});
});

test('A: the names behind a figure are as many as the figure',async()=>{
  const one=make(NOV);
  assert.deepEqual((await one.list({k:'driverMaster',place:'Majri OB',from:'software'})).rows.map(row=>row.code),['CMLL2','CMLL3']);
  assert.equal((await one.list({k:'driverMaster',drivers:'yes'})).rows.length,5);
  assert.equal((await one.list({k:'driverMaster',drivers:'no'})).rows.length,3);
  assert.equal(await one.list({k:'people'}),null);
});

/* Owner, 22–23 Dec 2026: an Excel person moves to "Excel to MIS HR updated" when the form is saved with the RHR's OTP
   from 22-12-2026, and stays there; what is still blank no longer sends them back. Names: MIS HR enrolled, Excel import
   in HR, Excel to MIS HR updated. */
test('A: an Excel person moved by the form and the RHR\'s OTP is "Excel to MIS HR updated", for good',async()=>{
  // Persons 1, 5 (Excel, Majri), 2 (has a joining form), 4 (left), 8 (Excel, Sasti) and 10 (a clerk) each have a save with the RHR's OTP.
  const at='2026-12-22T12:12:00Z',updated=new Map([0,4,1,3,7,9].map(index=>[PEOPLE[index].id,{at,first:at,by:'stupal',firstBy:'stupal',fields:['UAN']}]));
  const all={uan:'100200300400',pan:'ABCPS1234K',bankName:true,ifsc:true,branch:true,bank:true,refType:'Employee',ref:'Somebody',father:'F',joined:'2020-01-01',dob:'1990-01-01',mobile:'9000000001',emergency:'9000000002',marital:'Married',address:'A',district:'D',state:'S',pin:'442401',aadhaar:'1',nominee:'N',nomineeRel:'Wife',identMark:'Mole',accommodation:'Camp',local:'Local',hours:'12 hours',skill:'Skilled',caste:'OBC',department:'Mining'},vtc={vtcNo:'V1',vtcTill:'2020-01-01'};
  Object.assign(PEOPLE[5],all,vtc);
  try{
    const one=make(NOV,{updated}),got=await one.report('driver-master');
    assert.equal(got.updatedRead,true);
    assert.deepEqual(['updated','excel','software'].map(key=>[add(got.cells,'Majri OB',key),add(got.cells,'Sasti OB',key)]),[[2,2],[1,1],[2,0]]);
    const list=await one.list({k:'driverMaster',from:'updated'});
    assert.equal(list.title,'Excel to MIS HR updated');
    assert.deepEqual(list.rows.map(row=>[row.code,row.at]),[['CMLL1',at+' · stupal'],['CMLL5',at+' · stupal'],['CMLL10',at+' · stupal'],['CMLL8',at+' · stupal']]);
    assert.deepEqual(list.columns.map(column=>column[0]),['code','name','site','designation','missing','at','status']);
    assert.deepEqual(list.rows[0].open,{k:'person',id:PEOPLE[0].id});
    // Excel import in HR holds the rest and says what each still needs; a box filled outside the form does not move anybody.
    const left=await one.list({k:'driverMaster',from:'excel'});
    assert.equal(left.title,'Excel import in HR');
    assert.deepEqual(left.rows.map(row=>[row.code,row.missing]),[['CMLL6','Nothing missing: save the form once'],['CMLL7',"Father's name, Date of birth, Mobile number, Emergency contact number, Married / Unmarried, Village / Address, District, State, PIN code, Aadhaar number, UAN, Bank name, Account no., IFSC code, Branch, Nominee name, Nominee relation, Identification mark, Reference type, Reference name, Accommodation type, Local / Non-local, Working hours, Category, Caste category, Department, DL number, DL valid upto"]]);
    assert.deepEqual([list.rows.map(row=>row.licence),left.rows.map(row=>row.licence)],[[1,undefined,undefined,1],[undefined,1]]);
    assert.ok(!('from' in left.rows[0]));
    assert.deepEqual((await one.list({k:'driverMaster',place:'Majri OB'})).rows.map(row=>row.from).sort(),['Excel import in HR','Excel to MIS HR updated','Excel to MIS HR updated','MIS HR enrolled','MIS HR enrolled']);
    assert.deepEqual((await one.list({k:'driverMaster',from:'software'})).title,SOURCE_NAMES.software);
    assert.ok(!JSON.stringify([list,left]).match(/100200300400|ABCPS1234K/),'no number is sent');
  }finally{for(const key of [...Object.keys(all),...Object.keys(vtc)])delete PEOPLE[5][key];}
});

test('Serial No. 2: the moves day by day, by site and category, down to the employee and what the form changed',async()=>{
  const updated=new Map([[PEOPLE[0].id,{at:'2026-12-23T04:00:00Z',first:'2026-12-22T19:00:00Z',by:'amit',firstBy:'hr1',fields:['UAN','Bank name']}],
    [PEOPLE[4].id,{at:'2026-12-22T05:00:00Z',first:'2026-12-22T05:00:00Z',by:'hr1',firstBy:'hr1',fields:['Designation']}],[PEOPLE[7].id,{at:'2026-12-22T06:00:00Z',first:'2026-12-22T06:00:00Z',by:'hr2',firstBy:'hr2',fields:['PAN']}]]);
  const one=make(NOV,{updated}),got=await one.report('excel-moved');
  assert.equal(got.read,true);assert.equal(got.from,'2026-12-22');assert.deepEqual(got.sites,['Majri OB','Sasti OB']);assert.equal(got.excel,6);
  assert.equal(got.totals.filter(one=>one.site==='Majri OB').reduce((sum,one)=>sum+one.n,0),3,'everybody from Excel at Majri, moved or not: what a percentage is of');
  // Person 1 was moved at 00:30 India time on the 23rd: the India day counts.
  assert.deepEqual(got.cells.map(cell=>[cell.day,cell.site,cell.category,cell.n]).sort(),[['2026-12-22','Majri OB','Helper',1],['2026-12-22','Sasti OB','Tipper Driver',1],['2026-12-23','Majri OB','Volvo Driver',1]]);
  const day=await one.list({k:'excelMoved',day:'2026-12-22'});
  assert.deepEqual(day.rows.map(row=>[row.code,row.by,row.fields]),[['CMLL5','hr1','Designation'],['CMLL8','hr2','PAN']]);
  assert.deepEqual(day.rows[0].open,{k:'formChanges',id:PEOPLE[4].id});
  assert.equal((await one.list({k:'excelMoved',place:'Majri OB',category:'Volvo Driver'})).rows[0].code,'CMLL1');
  // A 0 of the report opens too (owner, 23 Dec 2026): nobody yet, and it says when names come.
  const none=await one.list({k:'excelMoved',day:'2026-12-22',place:'Nagpur CO'});
  assert.deepEqual(none.rows,[]);assert.match(JSON.stringify(none),/Nobody has moved here yet/);
  // What the form changed: before and after from the Audit Trail; a number never kept there is named only.
  const asked=[];one.ctx.read=async(name,sql,params)=>{asked.push(params);return [{at:'2026-12-22T05:00:00Z',by:'hr1',detail:{fields:['Designation','UAN'],changes:{designation:{from:'HELPER',to:'DUMPER HELPER'}},requestedBy:'hr1',rhr:['viratsingh']}}];};
  const changes=await one.list({k:'formChanges',id:PEOPLE[4].id});
  assert.deepEqual(asked[0],[PEOPLE[4].id,MOVED_FROM]);
  assert.deepEqual(changes.rows.map(row=>[row.by,row.approved,row.field,row.before,row.after]),[['hr1','viratsingh','Designation','HELPER','DUMPER HELPER'],['hr1','viratsingh','UAN',changes.rows[1].before,'changed']]);
  assert.match(changes.rows[1].before,/never in the Audit Trail/);
  assert.equal((await make(NOV,{updated:null}).report('excel-moved')).read,false);
});

/* 26 Dec 2026: "add employee status column in Serial No. 1 lists also". The lists show the Dashboard's one reading of everybody
   (employee-status.mjs): Working, Leave from the 31st day absent in a row, Inactive from 90. Shown only. */
test('the lists of Serial No. 1 carry the automatic Employee Status, and say so when it was not read',async()=>{
  const status=new Map([[PEOPLE[0].id,{status:'Leave',absent:42,lastPresent:'2026-11-10',note:''}],[PEOPLE[4].id,{status:'Inactive',absent:120,lastPresent:'',note:''}],[PEOPLE[5].id,{status:'Working',absent:3,lastPresent:'2026-12-20',note:''}]]);
  const one=make(NOV,{updated:new Map(),saves:new Map(),status}),all=await one.list({k:'driverMaster',place:'Majri OB'});
  assert.deepEqual(all.columns.at(-1),['status','Employee status']);
  const shown=Object.fromEntries(all.rows.map(row=>[row.code,row.status]));
  assert.equal(shown[PEOPLE[0].code],'Leave · 42 days');assert.equal(shown[PEOPLE[4].code],'Inactive · 120 days');assert.equal(shown[PEOPLE[5].code],'Working');
  assert.ok(all.rows.some(row=>row.status==='Not known'),'a person the reading holds nothing for');
  const excel=await one.list({k:'driverMaster',from:'excel',place:'Majri OB'});
  assert.deepEqual(excel.columns.slice(-2).map(column=>column[0]),['missing','status']);
  const step=await one.report('update-progress',{place:'Majri OB',by:'*',show:'all'});
  assert.equal(step.people.find(row=>row.code===PEOPLE[0].code).empStatus,'Leave · 42 days');
  // 26 Dec 2026: "add Leave / Inactive count on the Serial No. 1 table": counted from the same reading, inside the total; a figure opens its people.
  const table=await one.report('driver-master'),sum=key=>table.cells.reduce((total,cell)=>total+cell[key],0);
  assert.equal(table.statusRead,true);assert.equal(sum('leave'),1);assert.equal(sum('inactive'),1);
  const away=await one.list({k:'driverMaster',status:'Leave'});
  assert.match(away.title,/^On leave: absent 31 days or more/);
  assert.deepEqual(away.rows.map(row=>[row.code,row.status]),[[PEOPLE[0].code,'Leave · 42 days']]);
  assert.deepEqual((await one.list({k:'driverMaster',status:'Inactive'})).rows.map(row=>row.code),[PEOPLE[4].code]);
  await assert.rejects(one.list({k:'driverMaster',status:'Working'}));
  const unread=make(NOV,{updated:new Map(),saves:new Map(),status:null}),blank=await unread.report('driver-master');
  assert.equal(blank.statusRead,false);assert.ok(blank.cells.every(cell=>cell.leave===0&&cell.inactive===0));
  await assert.rejects(unread.list({k:'driverMaster',status:'Leave'}),/could not be read/);
  // Not read (no reading, or it failed): the column says so; nobody is called Leave or Inactive by a guess.
  const none=await make(NOV,{updated:new Map(),saves:new Map(),status:null}).list({k:'driverMaster',place:'Majri OB'});
  assert.ok(none.rows.length&&none.rows.every(row=>row.status==='Not read'));
  // The rule itself: the days counted after the last day at work, since joining, up to yesterday.
  const days=Array.from({length:100},(_,i)=>addDays('2026-12-25',-i)).sort();
  assert.deepEqual(statusFromDays({last:addDays('2026-12-25',-30),counted:days,from:'2026-08-01',to:'2026-12-25'}),{status:'Working',absent:30,lastPresent:addDays('2026-12-25',-30)});
  assert.equal(statusFromDays({last:addDays('2026-12-25',-31),counted:days,from:'2026-08-01',to:'2026-12-25'}).status,'Leave','the 31st day');
  assert.equal(statusFromDays({last:addDays('2026-12-25',-89),counted:days,from:'2026-08-01',to:'2026-12-25'}).status,'Leave');
  assert.equal(statusFromDays({last:addDays('2026-12-25',-90),counted:days,from:'2026-08-01',to:'2026-12-25'}).status,'Inactive','90 days and beyond');
  assert.deepEqual(statusFromDays({last:'',counted:days,from:addDays('2026-12-25',-9),to:'2026-12-25'}),{status:'Working',absent:10,lastPresent:''},'only the days since joining');
  assert.equal(statusFromDays({last:'',counted:days.filter((_,i)=>i%2),from:'2026-08-01',to:'2026-12-25'}).absent,50,'a day HR Pulse cannot judge is not counted');
  assert.equal(statusWords(undefined),'Not known');
});

test('A: when the Audit Trail is not read the column says so, and the list is refused',async()=>{
  const one=make(NOV,{updated:null}),got=await one.report('driver-master');
  assert.equal(got.updatedRead,false);assert.deepEqual([add(got.cells,'Majri OB','excel'),add(got.cells,'Majri OB','updated')],[3,0]);
  assert.equal((await one.list({k:'driverMaster',from:'excel',place:'Majri OB'})).rows.length,3);
  await assert.rejects(one.list({k:'driverMaster',from:'updated'}),/could not be read/);
});

test('Excel to MIS HR updated is read from the saves with the RHR\'s OTP from 22-12-2026 only, and names boxes, never values',async()=>{
  const asked=[],rows=[{id:'a',at:'2026-12-22T10:00:00Z',first:'2026-12-22T09:00:00Z',by:'stupal',firstBy:'hr1',fields:[['bankName','accountNo','source:UANNO'],['source:DLNUMBER','bankName'],[]]}];
  const got=await loadUpdated(async(name,sql,params)=>{asked.push([sql,params]);return rows;});
  assert.deepEqual(got.get('a'),{at:rows[0].at,first:rows[0].first,by:'stupal',firstBy:'hr1',fields:['Bank name','Account no.','UAN','DL number']});
  assert.deepEqual(asked[0],[UPDATED_SQL,[MOVE_SOURCES,MOVED_FROM]]);
  assert.equal(MOVED_FROM,'2026-12-21T18:30:00Z','22-12-2026, 00:00 India time');
  assert.deepEqual(MOVE_SOURCES,['HR Analytics person form (RHR OTP)','Update licence (RHR OTP)'],'never Employee Master › Edit, nor a form kept without the OTP');
  assert.match(UPDATED_SQL,/created_at>=\$2/);
  // 26 Dec 2026: the mandatory boxes are the file's; PAN and VTC are optional, the licence only for drivers and operators.
  assert.deepEqual(missingOf({group:'Other staff',designation:'Clerk',joined:'2020-01-01'}),"Father's name, Date of birth, Mobile number, Emergency contact number, Married / Unmarried, Village / Address, District, State, PIN code, Aadhaar number, UAN, Bank name, Account no., IFSC code, Branch, Nominee name, Nominee relation, Identification mark, Reference type, Reference name, Accommodation type, Local / Non-local, Working hours, Category, Caste category, Department".split(', '));
  const filled={father:1,joined:1,dob:1,mobile:1,emergency:1,marital:1,address:1,district:1,state:1,pin:1,aadhaar:1,uan:1,bankName:1,bank:1,ifsc:1,branch:1,nominee:1,nomineeRel:1,identMark:1,refType:'Supervisor',ref:1,accommodation:1,local:1,hours:1,skill:1,caste:1,department:1};
  assert.deepEqual(missingOf({group:'Operators',designation:'PC Operator',...filled,dlNo:'X'}),['DL valid upto'],'no PAN or VTC asked');
  assert.deepEqual(missingOf({group:'Helpers',designation:'Helper',...filled}),[],'a helper is asked neither a licence nor a VTC');
  assert.deepEqual(missingOf({group:'Drivers',designation:'Driver',...filled,dlNo:'X',dlTill:'2030-01-01',skill:''}),['Category'],'a category that is not one of the four skills is asked');
  assert.ok(SCREEN_SOURCES.includes('Update licence (first entry)'));
  assert.ok(SCREEN_SOURCES.includes('')&&!SCREEN_SOURCES.some(source=>/excel|increment/i.test(source)));
  assert.equal(await loadUpdated(async()=>null),null);
  assert.deepEqual(['source:VTCVALIDUPTO','source:REFERENCEBY','reportingTo','source:BLOODGROUP','source:SHOESIZE','someNewBox'].map(updatedLabel),['VTC valid upto','Reference name','Reporting to','Blood group','SHOESIZE','Some New Box']);
});

test('B: once December is saved, each person not paid again is left, on leave, moved or to be checked, and the sum holds',async()=>{
  const one=make({...NOV,...DEC_MAJRI,...DEC_SASTI}),got=await one.report('left-added');
  assert.deepEqual([got.month,got.beforeLabel,got.payroll],['2026-12','2026-11',true]);
  // Majri: 4 left, 5 on leave, 6 (no paid day) and 77 (on nobody's master) to be checked, 7 now paid at Sasti, 3 added.
  assert.deepEqual(figures(got,'Majri OB'),{before:7,after:3,left:1,leave:1,check:2,movedOut:1,movedIn:0,added:1});
  assert.deepEqual(figures(got,'Sasti OB'),{before:2,after:3,left:1,leave:0,check:0,movedOut:0,movedIn:1,added:1});
  for(const site of ['Majri OB','Sasti OB']){const f=figures(got,site);assert.equal(f.before-f.left-f.leave-f.check-f.movedOut+f.added+f.movedIn,f.after,site);}
  const names=async(what,place)=>(await one.list({k:'leftAdded',what,of:'2026-12',place})).rows.map(row=>[row.code,row.detail]);
  assert.deepEqual(await names('check','Majri OB'),[['CMLL6','No leave and no leaving is recorded'],['CMLL77','Not on the Employee Master']]);
  assert.deepEqual(await names('movedOut','Majri OB'),[['CMLL7','Paid at Sasti OB']]);
  assert.ok(!JSON.stringify([got,await one.list({k:'leftAdded',what:'before'})]).includes('9000'),'no amount is sent');
  await assert.rejects(one.list({k:'leftAdded',what:'salary'}),/not known/);
});

test('B: before December is saved nobody is counted as not paid; left and added are the Employee Master\'s dates',async()=>{
  const got=await make(NOV).report('left-added');
  assert.deepEqual(got.sites.map(one=>[one.site,one.state]),[['Majri OB','waiting'],['Sasti OB','waiting'],['Nagpur CO','none']]);
  assert.deepEqual(figures(got,'Majri OB'),{before:7,after:0,left:1,leave:0,check:0,movedOut:0,movedIn:0,added:1});
  // One of a site's two sheets is not enough: the people of the other would all look unpaid.
  const half=await make({...NOV,'Majri OB|2026-12|HPC':[line(1)]}).report('left-added');
  assert.equal(half.sites[0].state,'waiting');assert.equal(add(half.cells,'Majri OB','check'),0);
});

test('B: a site not read from Pulse-II says so; a login without Payroll Management never asks for a sheet',async()=>{
  const down=await make({...NOV,...DEC_MAJRI},{down:'Sasti OB'}).report('left-added');
  assert.deepEqual(down.sites.map(one=>one.state),['ready','unread','none']);
  const noPay=make({...NOV,...DEC_MAJRI},{menus:['Dashboard']}),got=await noPay.report('left-added');
  assert.deepEqual([noPay.asked.length,got.payroll,add(got.cells,'Majri OB','before'),add(got.cells,'Majri OB','left')],[0,false,0,1]);
});

test('a login of one site sees that site only, and a person paid elsewhere has moved, not left',async()=>{
  const one=make({...NOV,...DEC_MAJRI,...DEC_SASTI},{sites:[SITES[0]]});
  for(const tab of ['driver-master','left-added'])assert.deepEqual([...new Set((await one.report(tab)).cells.map(cell=>cell.site))],['Majri OB']);
  assert.equal(figures(await one.report('left-added'),'Majri OB').movedOut,1);
});

test('a month before the first or after today is not asked for; sheets are read again after five minutes',async()=>{
  let clock=NOW;const one=make(NOV,{at:()=>clock});
  assert.equal((await one.report('left-added',{month:'2026-11'})).month,'2026-12');
  assert.equal((await one.report('left-added',{month:'2027-03'})).month,'2026-12');
  const first=one.asked.length;assert.equal(first,28);
  clock+=6*60_000;await one.report('left-added');assert.equal(one.asked.length,first*2);
});

test('update progress: sites best first, the logins of a site, the employees of a login, and never a value',async()=>{
  const ago=minutes=>new Date(NOW-minutes*60_000).toISOString(),save=(by,minutes,fields,n=1)=>({by,at:ago(minutes),day:istDay(NOW-minutes*60_000),n,fields});
  const all={uan:'100200300400',pan:'ABCPS1234K',bankName:true,ifsc:true,branch:true,bank:true,refType:'Employee',ref:'Somebody',father:'F',joined:'2020-01-01',dob:'1990-01-01',mobile:'9000000001',emergency:'9000000002',marital:'Married',address:'A',district:'D',state:'S',pin:'442401',aadhaar:'1',nominee:'N',nomineeRel:'Wife',identMark:'Mole',accommodation:'Camp',local:'Local',hours:'12 hours',skill:'Skilled',caste:'OBC',department:'Mining',dlNo:'DL1',dlTill:'2030-01-01'},vtc={vtcNo:'V1',vtcTill:'2020-01-01'};
  // 1: complete, anita began it yesterday and bharat finished it five minutes ago. 5 (a helper, no VTC): anita today. 6: complete, never saved. 8: one box short, saved by chetan. 2 has a joining form.
  Object.assign(PEOPLE[0],all,vtc);Object.assign(PEOPLE[4],all);Object.assign(PEOPLE[5],all,vtc);Object.assign(PEOPLE[7],all,vtc,{pan:''});
  const saves=new Map([[PEOPLE[0].id,[save('anita',1500,['Bank name','UAN']),save('bharat',5,['Branch'],2)]],[PEOPLE[4].id,[save('anita',120,['Designation'])]],[PEOPLE[7].id,[save('chetan',3000,[])]],[PEOPLE[1].id,[save('anita',1,['UAN'])]]]);
  // Moved (the RHR's OTP): person 1 only; the other saves are partly filled.
  const updated=new Map([[PEOPLE[0].id,{at:ago(5),first:ago(5),by:'bharat',firstBy:'bharat',fields:[]}]]);
  try{
    const one=make(NOV,{updated,saves}),got=await one.report('update-progress');
    assert.equal(got.read,true);
    assert.deepEqual(got.sites.map(line=>[line.site,line.todo,line.done,line.balance,line.partly,line.pct,line.now.join(),line.last,line.lastBy,line.lastCode]),
      [['Majri OB',3,1,2,1,33,'bharat','5 min ago','bharat','CMLL1'],['Sasti OB',3,0,3,1,0,'','2 d ago','chetan','CMLL8']]);
    assert.deepEqual([got.users,got.people],[[],[]]);
    const site=await one.report('update-progress',{place:'Majri OB'});
    assert.deepEqual(site.users.map(user=>[user.by,user.completed,user.partly,user.boxes,user.saves,user.employees,user.now,user.last,user.top.join()]),
      [['bharat',1,0,1,2,1,true,'5 min ago','Branch'],['anita',0,1,3,2,2,false,'2 h ago','Bank name,Designation,UAN']]);
    // A login's employees: the boxes that login changed; the balance: everybody not completed, with every box changed.
    const hers=await one.report('update-progress',{place:'Majri OB',by:'anita'});
    assert.deepEqual(hers.people.map(row=>[row.code,row.changed.join(),row.missing.join(),row.status,row.by]),[['CMLL1','Bank name,UAN','','100% complete','bharat'],['CMLL5','Designation','','Partly','anita']]);
    assert.deepEqual(hers.people[0].open,{k:'person',id:PEOPLE[0].id});
    const left=await one.report('update-progress',{place:'Majri OB',by:'*'});
    assert.deepEqual(left.people.map(row=>[row.code,row.status]),[['CMLL5','Partly'],['CMLL6','Not started']]);
    // Step 3 (owner, 23 Dec 2026): the site's categories with Total, Done and Balance; a figure lists those names.
    assert.deepEqual(left.categories.map(cell=>[cell.category,cell.todo,cell.done,cell.balance,cell.partly]).sort(),
      site.categories.map(cell=>[cell.category,cell.todo,cell.done,cell.balance,cell.partly]).sort());
    assert.equal(site.categories.reduce((sum,cell)=>sum+cell.todo,0),3);assert.equal(site.categories.reduce((sum,cell)=>sum+cell.done,0),1);
    const doneCat=site.categories.find(cell=>cell.done).category;
    const doneList=await one.report('update-progress',{place:'Majri OB',by:'*',cat:doneCat,show:'done'});
    assert.deepEqual([doneList.cat,doneList.show,doneList.people.map(row=>row.code)],[doneCat,'done',['CMLL1']]);
    const allList=await one.report('update-progress',{place:'Majri OB',by:'*',show:'all'});
    assert.deepEqual(allList.people.map(row=>row.code).sort(),['CMLL1','CMLL5','CMLL6']);
    // Today only: yesterday's saves are left out of the logins and of their employees.
    const today=await one.report('update-progress',{place:'Majri OB',by:'anita',day:'today'});
    assert.deepEqual(today.users.map(user=>[user.by,user.completed,user.partly,user.boxes,user.saves]),[['bharat',1,0,1,2],['anita',0,1,1,1]]);
    assert.deepEqual(today.people.map(row=>row.code),['CMLL5']);
    assert.deepEqual((await one.report('update-progress',{drivers:'yes'})).sites.map(line=>[line.site,line.todo,line.done]),[['Majri OB',1,1],['Sasti OB',2,0]]);
    assert.deepEqual((await one.report('update-progress',{group:'Helpers',place:'Majri OB'})).sites.map(line=>[line.site,line.todo]),[['Majri OB',2]]);
    assert.ok(!JSON.stringify([got,site,hers,left]).match(/100200300400|ABCPS1234K/),'no number is sent');
    // The Audit Trail not read: said so, never noughts.
    assert.deepEqual(await make(NOV,{updated:null,saves}).report('update-progress'),{read:false,sites:[],users:[],people:[],categories:[]});
    assert.equal((await make(NOV,{updated,saves:null}).report('update-progress')).read,false);
  }finally{for(const index of [0,4,5,7])for(const key of [...Object.keys(all),...Object.keys(vtc)])delete PEOPLE[index][key];}
});

test('the saves of update progress are the screens\' audit lines, by line, login and India day',async()=>{
  const asked=[],rows=[{id:'a',by:'bharat',day:'2026-12-22',n:2,at:'2026-12-22T05:00:00Z',fields:[['source:PANNO'],['bankName']]},{id:'a',by:'anita',day:'2026-12-21',n:1,at:new Date('2026-12-21T12:00:00Z'),fields:[['accountNo']]}];
  const got=await loadSaves(async(name,sql,params)=>{asked.push([sql,params]);return rows;});
  assert.deepEqual(got.get('a'),[{by:'anita',day:'2026-12-21',n:1,at:'2026-12-21T12:00:00.000Z',fields:['Account no.']},{by:'bharat',day:'2026-12-22',n:2,at:'2026-12-22T05:00:00.000Z',fields:['PAN','Bank name']}]);
  assert.deepEqual(asked[0],[SAVES_SQL,[SCREEN_SOURCES,UPDATED_FROM]]);
  assert.match(SAVES_SQL,/Asia\/Kolkata/);assert.match(SAVES_SQL,/created_at>=\$2/);
  assert.equal(await loadSaves(async()=>null),null);
});

/* Owner, 29 Dec 2026 ("the 100% completed form should appear in different columns, and the another who are only partially
   filled but got approved … in different column"): the approved are 100% complete when nothing mandatory is missing on record
   (the boxes, the licence, the scans of the form), else partly filled; the two add up to Excel to MIS HR updated. */
/** Every mandatory box and the licence on record for this person; the answer puts the person back. */
function fillAll(one){
  const before={...one},filled={father:1,joined:'2020-01-01',dob:1,mobile:1,emergency:1,marital:1,address:1,district:1,state:1,pin:1,aadhaar:1,uan:1,bankName:1,bank:1,ifsc:1,branch:1,nominee:1,nomineeRel:1,identMark:1,refType:'Supervisor',ref:1,accommodation:1,local:1,hours:1,skill:1,caste:1,department:1,dlNo:'X',dlTill:'2030-01-01'};
  Object.assign(one,filled);
  return()=>{for(const key of Object.keys(filled))if(!(key in before))delete one[key];Object.assign(one,before);};
}
test('A: the approved are split into 100% complete and partly filled, and add up to Excel to MIS HR updated',async()=>{
  const at='2026-12-22T12:12:00Z',updated=new Map([0,4,6].map(index=>[PEOPLE[index].id,{at,first:at,by:'rhr',firstBy:'hr1',fields:['UAN']}]));
  const whole=fillAll(PEOPLE[0]),restore=fillAll(PEOPLE[4]);
  try{
    // Person 1: every box and no scan missing. Person 5: every box, the photo missing. Person 7: boxes missing.
    const scans=new Map([[PEOPLE[4].id,['Candidate photo']]]),one=make(NOV,{updated,saves:new Map(),scans}),got=await one.report('driver-master');
    assert.equal(got.completeRead,true);
    assert.deepEqual(['updated','complete','partly'].map(key=>[add(got.cells,'Majri OB',key),add(got.cells,'Sasti OB',key)]),[[2,1],[1,0],[1,1]]);
    for(const cell of got.cells)assert.equal(cell.complete+cell.partly,cell.updated);
    const full=await one.list({k:'driverMaster',from:'updated',fill:'complete'}),part=await one.list({k:'driverMaster',from:'updated',fill:'partly'});
    assert.equal(full.title,'Updated · 100% complete');assert.deepEqual(full.rows.map(row=>[row.code,row.missing]),[['CMLL1','Nothing missing']]);
    assert.equal(part.title,'Updated · partly filled (approved by OTP)');
    assert.deepEqual(part.rows.map(row=>row.code),['CMLL5','CMLL7']);
    assert.equal(part.rows[0].missing,'Candidate photo');assert.match(part.rows[1].missing,/UAN/);
    assert.equal((await one.list({k:'driverMaster',from:'updated'})).rows.length,3);
    // Update progress: Done % is the 100% complete; the approved share is kept beside it.
    const steps=await one.report('update-progress',{place:'Majri OB',by:'*',show:'partly'}),majri=steps.sites.find(line=>line.site==='Majri OB');
    assert.deepEqual([majri.done,majri.complete,majri.approvedPartly,majri.balance],[2,1,1,majri.todo-2]);
    assert.equal(majri.pct,Math.round(100/majri.todo));assert.equal(majri.approvedPct,Math.round(200/majri.todo));
    assert.deepEqual(steps.people.map(row=>[row.code,row.status,row.missing.join()]),[['CMLL5','Approved, partly filled','Candidate photo']]);
    assert.deepEqual((await one.report('update-progress',{place:'Majri OB',by:'*',show:'complete'})).people.map(row=>[row.code,row.status]),[['CMLL1','100% complete']]);
    // 31 Dec 2026, point 6: a licence over by yesterday is not complete, the last day still is; renewed, the person is complete again.
    for(const [dlTill,complete] of [['2026-12-27',0],['2026-12-28',1]]){PEOPLE[0].dlTill=dlTill;const now=await one.report('driver-master');assert.equal(add(now.cells,'Majri OB','complete'),complete,dlTill);assert.equal(add(now.cells,'Majri OB','updated'),2);
      if(!complete)assert.ok((await one.list({k:'driverMaster',from:'updated',fill:'partly'})).rows.some(row=>row.code==='CMLL1'&&row.missing==='Driving licence expired'));}
    PEOPLE[0].dlTill='2030-01-01';
    // The scans not read: nobody is called complete or partly; the page says "not read".
    const blind=make(NOV,{updated,saves:new Map(),scans:'down'}),unread=await blind.report('driver-master');
    assert.equal(unread.completeRead,false);assert.equal(add(unread.cells,'Majri OB','updated'),2);assert.equal(add(unread.cells,'Majri OB','complete')+add(unread.cells,'Majri OB','partly'),0);
    assert.equal((await blind.report('update-progress')).read,false);
    await assert.rejects(()=>blind.list({k:'driverMaster',from:'updated',fill:'partly'}),/scans/);
  }finally{whole();restore();}
});
