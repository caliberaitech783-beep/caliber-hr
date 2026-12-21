// Serial No. 1, Driver Master Details (driver-master.mjs). Every person and salary sheet below is made up.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createDriverMaster,categoryOf,loadSaves,SAVES_SQL,loadUpdated,updatedLabel,missingOf,SCREEN_SOURCES,UPDATED_SQL,UPDATED_FROM} from './driver-master.mjs';
import {groupOf,istDay} from './dashboard-data.mjs';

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
function make(sheets,{menus=['Dashboard','Payroll Management'],sites=SITES,down='',at=()=>NOW,updated,saves}={}){
  const asked=[],base={sites:SITES,people:PEOPLE,byId:new Map(PEOPLE.map(one=>[one.id,one]))},ids=new Set(sites.map(one=>one.id));
  const people=PEOPLE.filter(one=>ids.has(one.siteId));
  const ctx={profile:{actor:'x',permissions:{hrDesktopAccess:menus}},today:istDay(NOW),base,sites,people,active:people.filter(one=>!one.gone),
    ...(updated===undefined?{}:{updated:async()=>updated}),
    ...(saves===undefined?{}:{saves:async()=>saves}),
    requests:async()=>({leave:[{status:'APPROVED',employeeId:PEOPLE[4].id,fromDate:'2026-11-28',toDate:'2026-12-20'},{status:'PENDING',employeeId:PEOPLE[5].id,fromDate:'2026-12-01',toDate:'2026-12-20'}]})};
  const board=createDriverMaster({now:at,log:()=>{},showDay:day=>day,monthWords:month=>month,fail:message=>{throw new Error(message);},
    answer:(title,columns,rows)=>({title,columns,rows}),salarySheet:async(site,month,scheme)=>{asked.push(site+month+scheme);if(site===down)throw new Error('down');const lines=sheets[`${site}|${month}|${scheme}`];return lines?{run:{calcNo:'1'},lines}:{run:null};}});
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
  assert.deepEqual(cells.find(cell=>cell.category==='Volvo Driver'),{site:'Majri OB',group:'Drivers',category:'Volvo Driver',software:1,excel:1,updated:0});
});

test('A: the names behind a figure are as many as the figure',async()=>{
  const one=make(NOV);
  assert.deepEqual((await one.list({k:'driverMaster',place:'Majri OB',from:'software'})).rows.map(row=>row.code),['CMLL2','CMLL3']);
  assert.equal((await one.list({k:'driverMaster',drivers:'yes'})).rows.length,5);
  assert.equal((await one.list({k:'driverMaster',drivers:'no'})).rows.length,3);
  assert.equal(await one.list({k:'people'}),null);
});

test('A: an Excel person is "updated in software" only with every detail on record and a save on a screen',async()=>{
  // Persons 1, 5 (Excel, Majri), 2 (has a joining form), 4 (left), 8 (Excel, Sasti) and 10 (a clerk) each have a save on a screen.
  const at='2026-12-21T12:12:00Z',updated=new Map([0,4,1,3,7,9].map(index=>[PEOPLE[index].id,{at,by:'stupal',fields:['UAN']}]));
  const all={uan:'100200300400',pan:'ABCPS1234K',bankName:true,ifsc:true,branch:true,bank:true,refType:'Employee',ref:'Somebody'},vtc={vtcNo:'V1',vtcTill:'2020-01-01'},dl={dlNo:'MH34 20110045678',dlTill:'2020-01-01'};
  // 1 and 2: everything. 5 (a helper): no VTC. 6: everything, but never saved on a screen. 8: one box short. 10 (a clerk): no VTC, which a clerk does not need.
  // A driver or operator also needs the driving licence (an expired one is on record all the same): 1 has it, 8 has not.
  Object.assign(PEOPLE[0],all,vtc,dl);Object.assign(PEOPLE[1],all,vtc);Object.assign(PEOPLE[4],all);Object.assign(PEOPLE[5],all,vtc);Object.assign(PEOPLE[7],all,vtc,{pan:''});Object.assign(PEOPLE[9],all,{designation:'Clerk'});
  try{
    const one=make(NOV,{updated}),got=await one.report('driver-master');
    assert.equal(got.updatedRead,true);
    assert.deepEqual(['updated','excel','software'].map(key=>[add(got.cells,'Majri OB',key),add(got.cells,'Sasti OB',key)]),[[1,1],[2,2],[2,0]]);
    const list=await one.list({k:'driverMaster',from:'updated'});
    assert.deepEqual(list.rows.map(row=>[row.code,row.at]),[['CMLL1',at+' · stupal'],['CMLL10',at+' · stupal']]);
    assert.deepEqual(list.columns.map(column=>column[0]),['code','name','site','designation','at']);
    assert.deepEqual(list.rows[0].open,{k:'person',id:PEOPLE[0].id});
    // Imported from Excel holds the rest and says what each still needs; an expired VTC date is on record all the same.
    const left=await one.list({k:'driverMaster',from:'excel'});
    assert.deepEqual(left.rows.map(row=>[row.code,row.missing]),[['CMLL5','VT certificate no., VTC valid upto'],['CMLL6','Nothing missing: save the form once'],['CMLL7','UAN, PAN, Bank name, IFSC code, Branch, Account no., VT certificate no., VTC valid upto, Reference type, Reference name, DL number, DL valid upto'],['CMLL8','PAN, DL number, DL valid upto']]);
    // Update licence is offered on the lines of drivers and operators, in every list of Serial No. 1.
    assert.deepEqual([list.rows.map(row=>row.licence),left.rows.map(row=>row.licence)],[[1,undefined],[undefined,undefined,1,1]]);
    // A driver with every other box and a save on a screen, but no licence, stays under Imported from Excel.
    delete PEOPLE[0].dlNo;delete PEOPLE[0].dlTill;
    assert.deepEqual((await one.list({k:'driverMaster',from:'updated'})).rows.map(row=>row.code),['CMLL10']);
    assert.equal((await one.list({k:'driverMaster',from:'excel',place:'Majri OB'})).rows.find(row=>row.code==='CMLL1').missing,'DL number, DL valid upto');
    Object.assign(PEOPLE[0],dl);
    assert.ok(!('from' in left.rows[0]));
    assert.deepEqual((await one.list({k:'driverMaster',place:'Majri OB'})).rows.map(row=>row.from).sort(),['Excel','Excel','Software','Software','Updated in software']);
    assert.ok(!JSON.stringify([list,left]).match(/100200300400|ABCPS1234K/),'no number is sent');
  }finally{for(const index of [0,1,4,5,7,9])for(const key of [...Object.keys(all),...Object.keys(vtc),...Object.keys(dl)])delete PEOPLE[index][key];PEOPLE[9].designation='';}
});

test('A: when the Audit Trail is not read the column says so, and the list is refused',async()=>{
  const one=make(NOV,{updated:null}),got=await one.report('driver-master');
  assert.equal(got.updatedRead,false);assert.deepEqual([add(got.cells,'Majri OB','excel'),add(got.cells,'Majri OB','updated')],[3,0]);
  assert.equal((await one.list({k:'driverMaster',from:'excel',place:'Majri OB'})).rows.length,3);
  await assert.rejects(one.list({k:'driverMaster',from:'updated'}),/could not be read/);
});

test('updated in software is read from the screens\' audit lines only, and names boxes, never values',async()=>{
  const asked=[],rows=[{id:'a',at:'2026-12-21T10:00:00Z',by:'stupal',fields:[['bankName','accountNo','source:UANNO'],['source:DLNUMBER','bankName'],[]]}];
  const got=await loadUpdated(async(name,sql,params)=>{asked.push([sql,params]);return rows;});
  assert.deepEqual(got.get('a'),{at:rows[0].at,by:'stupal',fields:['Bank name','Account no.','UAN','DL number']});
  assert.deepEqual(asked[0],[UPDATED_SQL,[SCREEN_SOURCES,UPDATED_FROM]]);
  assert.match(UPDATED_SQL,/created_at>=\$2/);
  assert.deepEqual(missingOf({group:'Other staff',designation:'Clerk'}),['UAN','PAN','Bank name','IFSC code','Branch','Account no.','Reference type','Reference name']);
  assert.deepEqual(missingOf({group:'Operators',designation:'PC Operator',uan:1,pan:1,bankName:1,ifsc:1,branch:1,bank:1,refType:1,ref:1,vtcNo:1,vtcTill:1,dlNo:'X'}),['DL valid upto']);
  assert.ok(SCREEN_SOURCES.includes('Update licence (first entry)'));
  assert.ok(SCREEN_SOURCES.includes('')&&!SCREEN_SOURCES.some(source=>/excel|increment/i.test(source)));
  assert.equal(await loadUpdated(async()=>null),null);
  assert.deepEqual(['source:VTCVALIDUPTO','source:REFERENCEBY','reportingTo','source:BLOODGROUP','someNewBox'].map(updatedLabel),['VTC valid upto','Reference name','Reporting to','BLOODGROUP','Some New Box']);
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
  const all={uan:'100200300400',pan:'ABCPS1234K',bankName:true,ifsc:true,branch:true,bank:true,refType:'Employee',ref:'Somebody',dlNo:'DL1',dlTill:'2030-01-01'},vtc={vtcNo:'V1',vtcTill:'2020-01-01'};
  // 1: complete, anita began it yesterday and bharat finished it five minutes ago. 5 (a helper, no VTC): anita today. 6: complete, never saved. 8: one box short, saved by chetan. 2 has a joining form.
  Object.assign(PEOPLE[0],all,vtc);Object.assign(PEOPLE[4],all);Object.assign(PEOPLE[5],all,vtc);Object.assign(PEOPLE[7],all,vtc,{pan:''});
  const saves=new Map([[PEOPLE[0].id,[save('anita',1500,['Bank name','UAN']),save('bharat',5,['PAN'],2)]],[PEOPLE[4].id,[save('anita',120,['Designation'])]],[PEOPLE[7].id,[save('chetan',3000,[])]],[PEOPLE[1].id,[save('anita',1,['UAN'])]]]);
  const updated=new Map([...saves].map(([id,list])=>[id,{at:list[list.length-1].at,by:list[list.length-1].by,fields:[]}]));
  try{
    const one=make(NOV,{updated,saves}),got=await one.report('update-progress');
    assert.equal(got.read,true);
    assert.deepEqual(got.sites.map(line=>[line.site,line.todo,line.done,line.balance,line.partly,line.pct,line.now.join(),line.last,line.lastBy,line.lastCode]),
      [['Majri OB',3,1,2,1,33,'bharat','5 min ago','bharat','CMLL1'],['Sasti OB',3,0,3,1,0,'','2 d ago','chetan','CMLL8']]);
    assert.deepEqual([got.users,got.people],[[],[]]);
    const site=await one.report('update-progress',{place:'Majri OB'});
    assert.deepEqual(site.users.map(user=>[user.by,user.completed,user.partly,user.boxes,user.saves,user.employees,user.now,user.last,user.top.join()]),
      [['bharat',1,0,1,2,1,true,'5 min ago','PAN'],['anita',0,1,3,2,2,false,'2 h ago','Bank name,Designation,UAN']]);
    // A login's employees: the boxes that login changed; the balance: everybody not completed, with every box changed.
    const hers=await one.report('update-progress',{place:'Majri OB',by:'anita'});
    assert.deepEqual(hers.people.map(row=>[row.code,row.changed.join(),row.missing.join(),row.status,row.by]),[['CMLL1','Bank name,UAN','','Completed','bharat'],['CMLL5','Designation','VT certificate no., VTC valid upto'.replace(', ',','),'Partly','anita']]);
    assert.deepEqual(hers.people[0].open,{k:'person',id:PEOPLE[0].id});
    const left=await one.report('update-progress',{place:'Majri OB',by:'*'});
    assert.deepEqual(left.people.map(row=>[row.code,row.status]),[['CMLL5','Partly'],['CMLL6','Not started']]);
    // Today only: yesterday's saves are left out of the logins and of their employees.
    const today=await one.report('update-progress',{place:'Majri OB',by:'anita',day:'today'});
    assert.deepEqual(today.users.map(user=>[user.by,user.completed,user.partly,user.boxes,user.saves]),[['bharat',1,0,1,2],['anita',0,1,1,1]]);
    assert.deepEqual(today.people.map(row=>row.code),['CMLL5']);
    assert.deepEqual((await one.report('update-progress',{drivers:'yes'})).sites.map(line=>[line.site,line.todo,line.done]),[['Majri OB',1,1],['Sasti OB',2,0]]);
    assert.deepEqual((await one.report('update-progress',{group:'Helpers',place:'Majri OB'})).sites.map(line=>[line.site,line.todo]),[['Majri OB',2]]);
    assert.ok(!JSON.stringify([got,site,hers,left]).match(/100200300400|ABCPS1234K/),'no number is sent');
    // The Audit Trail not read: said so, never noughts.
    assert.deepEqual(await make(NOV,{updated:null,saves}).report('update-progress'),{read:false,sites:[],users:[],people:[]});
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
