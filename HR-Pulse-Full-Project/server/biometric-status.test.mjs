// Biometric status (biometric-status.mjs, owner 21 Dec 2026): how far each site has got with the month's biometric
// attendance. The sites, files and people below are made up. The reads themselves are checked in dashboard-postgres.test.mjs.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {biometricStatus,countedDays,createBiometricStatus,holdsDay} from './biometric-status.mjs';

const A='00000000-0000-4000-8000-00000000000a',B='00000000-0000-4000-8000-00000000000b';
const ist=(day,time)=>new Date(`${day}T${time}:00+05:30`).toISOString();
const file=(site,no,from,to,on,name=`${no}_attlog.dat`)=>({machine_key:`${site}:${no}`,site_id:site,file_name:name,file_lines:100,added:90,from_day:from,to_day:to,imported_by:'site.hr',imported_at:ist(on,'10:00')});
const machines=[{machine_key:A+':1',site_id:A,machine_no:1,name:'Gate',active:true},{machine_key:A+':2',site_id:A,machine_no:2,name:'Workshop',active:true},
  {machine_key:A+':3',site_id:A,machine_no:3,name:'Old',active:false},{machine_key:B+':1',site_id:B,machine_no:1,name:'',active:true}];
const data={
  // Machine 1 of A: one file imported on the 4th (holds 1 to 3 whole). Machine 2: a file whose last punch is on the 2nd, imported the same day.
  files:[file(A,1,'2026-11-20','2026-12-04','2026-12-04'),file(A,2,'2026-11-20','2026-12-02','2026-12-02')],
  manual:[{site_id:A,day:'2026-12-01',n:40,by:'site.hr',at:ist('2026-12-02','11:00'),file:'manual.xlsx'},{site_id:A,day:'2026-12-02',n:40,by:'site.hr',at:ist('2026-12-03','11:00'),file:'manual.xlsx'}],
  changed:[{site_id:A,day:'2026-12-01',n:3,by:'office.hr',at:ist('2026-12-03','15:00')}],
  waiting:[{site_id:A,day:'2026-12-02',n:2,by:'Office HR'}],
  locks:[{site_id:A,day:'2026-12-01',locked_by:'office.hr',locked_at:ist('2026-12-03','17:00')}]};
const sites=[{id:A,name:'Majri OB'},{id:B,name:'Sasti OB'},{id:'00000000-0000-4000-8000-00000000000c',name:'Head Office'}];

test('a file holds a day only once it reaches past it; days run from the 1st up to yesterday',()=>{
  const one=file(A,1,'2026-12-01','2026-12-04','2026-12-04');
  assert.deepEqual(['2026-11-30','2026-12-01','2026-12-03','2026-12-04','2026-12-05'].map(day=>holdsDay(one,day)),[false,true,true,false,false]);
  // The machine had no punch after the 4th, and the file was imported on the 6th: the 4th is whole.
  assert.equal(holdsDay({...one,imported_at:ist('2026-12-06','09:00')},'2026-12-04'),true);
  // Imported at 00:30 India time on the 5th: that is the 5th, not the 4th of the server's clock.
  assert.equal(holdsDay({...one,imported_at:ist('2026-12-05','00:30')},'2026-12-04'),true);
  assert.equal(holdsDay({...one,from_day:null},'2026-12-02'),false);
  assert.deepEqual(countedDays('2026-12','2026-12-05'),['2026-12-01','2026-12-02','2026-12-03','2026-12-04']);
  assert.deepEqual(countedDays('2026-12','2026-12-01'),[]);
  assert.equal(countedDays('2026-11','2026-12-21').length,30);
});

test('each day says what is done and what holds the lock, in the order the work is done',()=>{
  const {days,sites:got}=biometricStatus({data,machines,finalDays:[{site_id:A,day:'2026-12-01',n:41}],sites,month:'2026-12',today:'2026-12-05'});
  assert.equal(days.length,4);
  // A site with no machine, file, sheet or lock is not listed; a switched-off machine is not asked for a file.
  assert.deepEqual(got.map(site=>[site.name,site.machines.length]),[['Majri OB',2],['Sasti OB',1]]);
  const majri=got[0];
  assert.deepEqual(majri.lines.map(line=>[line.have,line.status,line.tone]),[[2,'Locked','good'],[1,'File missing: 1 machine','bad'],[1,'File missing: 1 machine','bad'],[0,'No file imported','bad']]);
  assert.deepEqual([majri.imported,majri.manual,majri.rectified,majri.rectifiedDays,majri.waiting,majri.locked,majri.lockedTo,majri.lines[0].people],[1,2,3,1,2,1,'2026-12-01',41]);
  assert.deepEqual(got[1].lines.map(line=>line.status),Array(4).fill('No file imported'));
  // With machine 2's file in, the 2nd waits for the OTP and the 3rd for its manual sheet; with nothing waiting it is ready.
  const more={...data,files:[...data.files,file(A,2,'2026-12-02','2026-12-05','2026-12-05')]};
  const next=biometricStatus({data:more,machines,sites,month:'2026-12',today:'2026-12-05'}).sites[0].lines.map(line=>line.status);
  assert.deepEqual(next,['Locked','Waiting for Directors\' OTP','Manual sheet missing','File missing: 1 machine']);
  assert.equal(biometricStatus({data:{...more,waiting:[]},machines,sites,month:'2026-12',today:'2026-12-05'}).sites[0].lines[1].status,'Ready to lock');
});

const showDay=day=>day?`${day.slice(8,10)}-${day.slice(5,7)}-${day.slice(0,4)}`:'',fail=(message,status=400)=>{throw Object.assign(new Error(message),{status});};
const made=createBiometricStatus({fail,showDay,showTime:value=>value?'on '+String(value).slice(0,10):'',sum:(rows,pick)=>rows.reduce((total,row)=>total+(Number(pick(row))||0),0),monthWords:()=>'Dec 2026',
  answer:(title,columns,rows,note='')=>({title,columns:columns.map(([key,label])=>({key,label})),rows,note})});
const ctx=(more={})=>({month:'2026-12',today:'2026-12-05',sites,biometric:async()=>data,attendance:async()=>({machines,finalDays:[]}),
  read:async()=>[{biometric_id:'7',remark:'Punch missed',edited_by:'office.hr',edited_at:ist('2026-12-03','15:00')}],...more});

test('the block of the Attendance tab: five figures and one line a site, every figure with its list',async()=>{
  const part=await made.section(ctx());
  assert.deepEqual([part.type,part.title,part.period],['biostatus','Biometric status · Dec 2026','1 to 4 Dec 2026']);
  assert.deepEqual(part.items.map(item=>[item.label,item.value]),[['.DAT files imported',2],['Site-days imported','1 / 8'],['Manual attendance uploaded','2 / 8'],['Rectified (P*)',3],['Site-days locked','1 / 8']]);
  assert.ok(part.items.every(item=>item.list));
  const line=part.rows[0];
  assert.deepEqual([line.site,line.machines,line.files,line.imported,line.manual,line.rectified,line.waiting,line.locked,line.lockedTo,line.status,line.tone],['Majri OB',2,2,'1 / 4','2 / 4',3,2,'1 / 4','01-12-2026','3 days not locked','warn']);
  assert.deepEqual(line.list,{k:'bioDays',site:A});
  assert.deepEqual([part.total.imported,part.total.locked],['1 / 8','1 / 8']);
  // A reading that failed is said, never shown as noughts; on the 1st no day is counted yet.
  assert.equal((await made.section(ctx({biometric:async()=>({...data,locks:null})}))).type,'missing');
  assert.deepEqual((await made.section(ctx({today:'2026-12-01'}))).rows,[]);
});

test('the lists: a site\'s days, one day, the files and the site-days still to do',async()=>{
  const days=await made.lists(ctx(),{k:'bioDays',site:A});
  assert.deepEqual(days.rows.map(row=>[row.day,row.file,row.fileMark,row.manual,row.rectified,row.rectifiedMark,row.locked,row.status]),[
    ['01-12-2026','2 of 2 machines','y','Uploaded','3 changed to P*','y','Locked','Locked'],['02-12-2026','1 of 2 machines','w','Uploaded','2 waiting for OTP','w','Not locked','File missing: 1 machine'],
    ['03-12-2026','1 of 2 machines','w','Not uploaded','—','o','Not locked','File missing: 1 machine'],['04-12-2026','No file','x','Not uploaded','—','o','Not locked','No file imported']]);
  assert.deepEqual(days.rows[1].open,{k:'bioDay',site:A,day:'2026-12-02'});
  const card=await made.dayCard(ctx(),{k:'bioDay',site:A,day:'2026-12-02'});
  assert.deepEqual([card.detail.name,card.detail.chips[0].text],['Majri OB · 02-12-2026','File missing: 1 machine']);
  assert.deepEqual(card.detail.sections[0].rows.map(row=>[row.machine,row.file]),[['Machine 1 · Gate','1_attlog.dat'],['Machine 2 · Workshop','No file holds this date']]);
  assert.equal(card.detail.sections[2].rows[0].remark,'Punch missed');
  assert.match(card.detail.sections[2].note,/2 changes are waiting for the Directors' OTP/);
  assert.deepEqual(card.detail.links,[]);
  assert.deepEqual((await made.dayCard(ctx(),{k:'bioDay',site:A,day:'2026-12-01'})).detail.links[0].open,{k:'dayMarks',site:A,day:'2026-12-01'});
  await assert.rejects(made.dayCard(ctx(),{k:'bioDay',site:A,day:'2026-12-09'}),{status:404});
  await assert.rejects(made.dayCard(ctx(),{k:'bioDay',site:'x',day:'2026-12-01'}),{status:400});
  assert.equal((await made.lists(ctx(),{k:'bioFiles'})).rows.length,2);
  assert.deepEqual((await made.lists(ctx(),{k:'bioGaps',f:'open'})).rows.length,7);
  assert.deepEqual((await made.lists(ctx(),{k:'bioGaps',f:'manual',site:A})).rows.map(row=>row.day),['03-12-2026','04-12-2026']);
  await assert.rejects(made.lists(ctx(),{k:'bioGaps',f:'x'}),{status:400});
  assert.equal(await made.lists(ctx(),{k:'people'}),null);
});

test('the Overview says how many sites still have days to lock, and nothing when all are locked',async()=>{
  const line=await made.alert(ctx());
  assert.deepEqual([line.text,line.n,line.unit,line.list],['2 sites have biometric days of Dec 2026 not locked yet',7,'days',{k:'bioGaps',f:'open'}]);
  const locks=sites.slice(0,2).flatMap(site=>countedDays('2026-12','2026-12-05').map(day=>({site_id:site.id,day,locked_by:'x',locked_at:null})));
  assert.equal(await made.alert(ctx({biometric:async()=>({...data,locks})})),null);
  assert.equal(await made.alert(ctx({biometric:async()=>({...data,files:null})})),null);
});
