// Task Management rules (tasks.mjs): who may give to whom, the form, dates, files. The people are made up.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {addMonths,canGive,checkEmployees,checkTask,fileType,nextDue,onTime,personOf,siteKey,siteKeysOf,worksAt} from './tasks.mjs';

const login=(actor,site,extra={})=>({actor,name:actor.toUpperCase(),...extra,permissions:{application:'HR',hrDesktopAccess:['Dashboard'],...(site!==undefined?{site}:{}),...(extra.permissions||{})}});

test('where a login works and its role', () => {
  assert.deepEqual(personOf(login('mohitchadda','NCL-JAYANT')),{actor:'mohitchadda',name:'MOHITCHADDA',role:'Director',scope:'all',sites:[]});
  const rhr=personOf(login('vinodpinjarkar','NCL-DUDW'));
  assert.equal(rhr.role,'Regional HR');assert.equal(rhr.scope,'several');
  assert.ok(rhr.sites.includes('NCL-DUDW')&&rhr.sites.includes('NCL-JAYANT'));
  const site=personOf(login('dudwhr','Dudhichua OB West',{assignedRole:'Site HR'}));
  assert.deepEqual([site.scope,site.sites,site.role],['site',['NCL-DUDW'],'Site HR']);
  assert.equal(personOf(login('ho',undefined)).scope,'all');
  assert.equal(personOf(login('two','WCL-MAJRI|WCL-SASTI')).scope,'several');
  assert.equal(siteKey('Gauri Pauni OB 2nd'),'WCL-GAURI');
});

test('who may give a task to whom', () => {
  const director=personOf(login('mohitchadda')),rhr=personOf(login('vinodpinjarkar','NCL-DUDW')),wcl=personOf(login('viratsingh','WCL-MAJRI'));
  const dudw=personOf(login('dudwhr','NCL-DUDW')),majri=personOf(login('majrihr','WCL-MAJRI')),ho=personOf(login('nagpurho',undefined));
  assert.ok(canGive(director,dudw)&&canGive(director,rhr)&&canGive(ho,director));
  assert.ok(canGive(rhr,dudw),'Regional HR gives to the sites of the region');
  assert.ok(!canGive(rhr,majri),'never to another region');
  assert.ok(!canGive(rhr,director)&&!canGive(rhr,ho),'never to an all-site login');
  // Owner, 18 Dec 2026 (question 2 of docs/Task-Management-Final-Preview.html): a one-site login gives to its own site.
  assert.ok(canGive(dudw,personOf(login('dudwexec','NCL-DUDW'))),'a one-site login gives to the people of its site');
  assert.ok(!canGive(dudw,rhr)&&!canGive(dudw,majri)&&!canGive(dudw,director),'never above it, nor to another site');
  assert.ok(canGive(dudw,dudw));
  assert.ok(!canGive(wcl,dudw)&&canGive(wcl,majri));
  assert.ok(!canGive(personOf(login('two','WCL-MAJRI|WCL-SASTI')),personOf(login('three','WCL-MAJRI|NCL-DUDW'))),'every site of the person must be inside');
});

test('the new task form', () => {
  const ok={title:'Collect bank details',category:'Joining & documents',due:'2026-12-18',assignees:['DudwHR'],steps:['One','  ','Two'],employees:'cmpl6219, CMPL6220 cmpl6219'};
  const form=checkTask(ok,'2026-12-15');
  assert.deepEqual(form.assignees,['dudwhr']);
  assert.deepEqual(form.steps,[{text:'One',done:false},{text:'Two',done:false}]);
  assert.deepEqual(form.employees,['CMPL6219','CMPL6220']);
  assert.equal(form.priority,'Medium');assert.equal(form.checkNeeded,true);assert.equal(form.proofNeeded,false);
  assert.throws(()=>checkTask({...ok,title:'ab'},'2026-12-15'),/at least 4/);
  assert.throws(()=>checkTask({...ok,category:'Gardening'},'2026-12-15'),/type of work/);
  assert.throws(()=>checkTask({...ok,due:'2026-12-14'},'2026-12-15'),/past/);
  assert.throws(()=>checkTask({...ok,due:'2026-02-30'},'2026-12-15'),/finish date/);
  assert.throws(()=>checkTask({...ok,assignees:[]},'2026-12-15'),/at least one/);
  assert.throws(()=>checkTask({...ok,repeat:'WEEK'},'2026-12-15'),/repeats/);
  assert.throws(()=>checkEmployees('CMPL 62<19>'),/Employee codes/);
});

test('dates, on time and files', () => {
  assert.equal(addMonths('2027-01-31',1),'2027-02-28');
  assert.equal(nextDue('2026-12-15','MONTH'),'2027-01-15');
  assert.equal(nextDue('2026-11-30','QUARTER'),'2027-02-28');
  assert.equal(nextDue('2026-12-15','YEAR'),'2027-12-15');
  assert.equal(onTime({doneOn:'2026-12-20',submittedOn:'2026-12-15',firstDue:'2026-12-15'}),true,'sent for checking by the first date');
  assert.equal(onTime({doneOn:'2026-12-16',submittedOn:null,firstDue:'2026-12-15'}),false);
  assert.equal(onTime({doneOn:null,firstDue:'2026-12-15'}),false);
  assert.equal(fileType(Buffer.from('%PDF-1.7 x')),'application/pdf');
  assert.equal(fileType(Buffer.from([0xff,0xd8,0xff,0xe0,1])),'image/jpeg');
  assert.equal(fileType(Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a,0])),'image/png');
  assert.equal(fileType(Buffer.from('MZ not a pdf')),'');
});

test('who works at a location (location-wise tasks, 17 Dec 2026)', () => {
  const dudwSite={id:'11111111-1111-4111-8111-111111111111',code:'NCL-DUDW',name:'Dudhichua OB West'},majriSite={id:'x',code:'WCL-MAJRI',name:'Majri OC'};
  assert.ok(siteKeysOf(dudwSite).includes('NCL-DUDW'));
  const dudw=personOf(login('dudwhr','Dudhichua OB West')),rhr=personOf(login('vinodpinjarkar','NCL-DUDW')),ho=personOf(login('nagpurho',undefined));
  assert.ok(worksAt(dudw,dudwSite)&&!worksAt(dudw,majriSite));
  assert.ok(worksAt(rhr,dudwSite)&&!worksAt(rhr,majriSite),'Regional HR works at the sites of the region');
  assert.ok(worksAt(ho,majriSite),'a login of every site works at every location');
  assert.ok(!worksAt({actor:'nobody',scope:'none',sites:[]},dudwSite),'a login with no site works nowhere');
  assert.ok(worksAt(personOf(login('byid','11111111-1111-4111-8111-111111111111')),dudwSite),'a site written as its id');
});
