import test from 'node:test';
import assert from 'node:assert/strict';
import {periodOf,periodRange,previousPeriod,periodLabel,dueDate,filingStatus,stepsDone,lateInterest,ecrLine,ecrText,buildFile,lwfFigures,proofFile,STARTING_TASKS} from './compliance-rules.mjs';
import {mergeLines,sheetLine,slipLine} from './compliance-salary.mjs';
import {createCompliance,filingLines,checkTask,CHECKS,seedCompliance} from './compliance.mjs';

const task=code=>({...STARTING_TASKS.find(t=>t.code===code),active:true});
const SITE='30000000-0000-4000-8000-000000000001';
const office={actor:'officehr',permissions:{hrDesktopAccess:['Compliance & Statutory','Payroll Management']}};
const rhr={actor:'viratsingh',permissions:{hrDesktopAccess:['Compliance & Statutory','Payroll Management']}};

test('periods, labels and due dates', () => {
  assert.equal(periodOf('monthly','2026-11'),'2026-11');
  assert.equal(periodOf('quarterly','2026-11'),'2026-Q3');
  assert.equal(periodOf('quarterly','2027-02'),'2026-Q4');
  assert.equal(periodOf('half-yearly','2026-11'),'2026-H2');
  assert.equal(periodOf('yearly','2027-03'),'2026-FY');
  assert.deepEqual(periodRange('2026-Q3'),{from:'2026-10-01',to:'2026-12-31'});
  assert.equal(previousPeriod('monthly','2027-01'),'2026-12');
  assert.equal(previousPeriod('quarterly','2026-Q1'),'2025-Q4');
  assert.match(periodLabel('2026-11'),/Nov/);
  assert.equal(dueDate(task('PF_ECR'),'2026-11'),'2026-12-15');
  assert.equal(dueDate(task('TDS_DEPOSIT'),'2027-03'),'2027-04-30','March tax is due on 30 April');
  assert.equal(dueDate(task('TDS_DEPOSIT'),'2026-11'),'2026-12-07');
  assert.equal(dueDate(task('TDS_RETURN'),'2026-Q3'),'2027-01-31');
  assert.equal(dueDate(task('BONUS'),'2026-FY'),'2027-11-30');
});

test('status and steps of a filing', () => {
  assert.equal(filingStatus(null,'2026-12-15','2026-12-01'),'due');
  assert.equal(filingStatus(null,'2026-12-15','2026-12-16'),'over');
  assert.equal(filingStatus(null,'2027-01-31','2026-12-01'),'na');
  assert.equal(filingStatus({status:'WITH_RHR'},'2026-12-15','2026-12-20'),'wait');
  assert.equal(filingStatus({status:'DONE'},'2026-12-15','2026-12-20'),'done');
  assert.equal(stepsDone({status:'OPEN',peopleCheckedAt:'x',salaryReady:{ready:true}},'ECR'),2);
  assert.equal(stepsDone({status:'DONE'},'NONE'),4);
  assert.equal(lateInterest(36500,'2026-12-15','2026-12-25'),120);
  assert.equal(lateInterest(36500,'2026-12-15','2026-12-10'),0);
});

test('the PF ECR line: wages worked back from the PF, no pension at 58', () => {
  const young=ecrLine({epf:1800,gross:20000,monthDays:30,payableDays:28},{uan:'1001 2345 6789',name:'Ram Kumar',dob:'1990-01-01'},'2026-11');
  assert.deepEqual([young.uan,young.epfWage,young.epsWage,young.ee,young.eps,young.er,young.ncp],['100123456789',15000,15000,1800,1250,550,2]);
  const old=ecrLine({epf:2400,gross:25000},{uan:'100123456789',dob:'1968-10-15'},'2026-11');
  assert.deepEqual([old.epsWage,old.eps,old.er],[0,0,2400]);
  assert.equal(ecrText([young]).split('#~#').length,11);
});

test('a file names who cannot go in it and never guesses', () => {
  const people=new Map([['101',{uan:'100123456789',esic:'1234567890',pan:'ABCDE1234F',name:'A'}],['102',{uan:'',esic:'12',pan:''}]]);
  const lines=[{number:'101',code:'CMPL101',name:'A',epf:1800,esic:100,tds:500,gross:15000,payableDays:26},{number:'102',code:'CMPL102',name:'B',epf:900,esic:50,tds:200,gross:9000},
    {number:'103',code:'CMPL103',name:'C',epf:600},{number:'104',code:'CMPL104',name:'D',epf:0}];
  const ecr=buildFile('ECR',lines,people,'2026-11');
  assert.equal(ecr.people,1);
  assert.deepEqual(ecr.leftOut.map(l=>[l.number,l.reason]),[['102','No UAN on Employee Master'],['103','Not on Employee Master']]);
  assert.equal(ecr.amount,3600);
  const esic=buildFile('ESIC',lines,people,'2026-11');
  assert.deepEqual([esic.people,esic.leftOut.length,esic.rows[0].ip],[1,1,'1234567890']);
  const tds=buildFile('TDS',lines,people,'2026-11');
  assert.equal(tds.people,2,'TDS keeps a person with no PAN');
  assert.equal(tds.leftOut[0].kept,true);
  assert.deepEqual(lwfFigures([{},{},{}],{employee:12,employer:36}),{people:3,employee:36,employer:108,amount:144,ratesSet:true});
});

test('a Pulse-II sheet wins over an HR Pulse payslip of the same number', () => {
  const site={id:SITE,name:'Majri OC'};
  const a=sheetLine({number:'CMLL00101',name:'A',epf:1800,gross:15000},site,'HPC');
  const b=slipLine({employee:{code:'CMPL101',name:'A'},gross:15000,deductions:{pf:1800}},site);
  const c=slipLine({employee:{code:'CMPL202',name:'C'},gross:9000,deductions:{pf:900}},site);
  const merged=mergeLines([a],[b,c]);
  assert.deepEqual(merged.lines.map(l=>[l.code,l.from]),[['CMPL101','Pulse-II HPC sheet'],['CMPL202','HR Pulse payslip']]);
  assert.equal(merged.twice.length,1);
});

test('a challan is a PDF, JPEG or PNG of at most 3 MB', () => {
  const pdf=Buffer.from('%PDF-1.4 test').toString('base64');
  assert.equal(proofFile({name:'challan.pdf',data:pdf}).type,'application/pdf');
  assert.throws(()=>proofFile({name:'x.exe',data:Buffer.from('MZ....').toString('base64')}),/PDF, JPEG or PNG/);
  assert.equal(proofFile(null),null);
});

test('the calendar: one line per task and registration, last month kept until done', () => {
  const tasks=[task('PF_ECR'),task('TDS_RETURN'),task('POSH')];
  const registrations=[{id:'r1',kind:'PF',number:'NGNAG0012345',siteIds:[],endedAt:null},{id:'r2',kind:'PF',number:'old',siteIds:[],endedAt:'2026-01-01'}];
  const filings=[{taskCode:'PF_ECR',registrationId:'r1',period:'2026-10',status:'DONE'}];
  const lines=filingLines({tasks,registrations,filings,month:'2026-11',today:'2026-12-20',scope:null});
  const keys=lines.map(l=>l.key);
  assert.ok(keys.includes('PF_ECR|r1|2026-11'));
  assert.ok(!keys.includes('PF_ECR|r1|2026-10'),'last month done is not listed');
  assert.ok(!keys.some(k=>k.includes('|r2|')),'an ended registration is not listed');
  assert.ok(keys.includes('TDS_RETURN|setup'),'no TAN saved asks for it');
  assert.equal(lines.find(l=>l.key==='PF_ECR|r1|2026-11').status,'over');
  const site=filingLines({tasks,registrations:[{id:'r3',kind:'PF',number:'X',siteIds:['other'],endedAt:null}],filings:[],month:'2026-11',today:'2026-12-01',scope:[SITE]});
  assert.ok(site.some(l=>l.key==='PF_ECR|setup'),'a site login does not see another site\'s registration');
});

test('the Compliance Master: due dates and rates are checked', () => {
  const t={...task('LWF_MH'),dueDay:null,marchDue:'',dues:['07-15','01-15'],rates:{},version:1};
  assert.deepEqual(checkTask({dues:'07-15, 01-15',rates:{employee:'12',employer:'36'}},t).rates,{employee:12,employer:36});
  assert.throws(()=>checkTask({dues:'13-01'},t),/MM-DD/);
  assert.throws(()=>checkTask({dueDay:40},{...task('PF_ECR'),dueDay:15,marchDue:'',dues:[],rates:{}}),/1 to 31/);
});

test('employee checks: VTC and medical only at coal sites, ending within 60 days', () => {
  const vtc=CHECKS.find(c=>c.key==='vtc');
  assert.equal(vtc.coal,true);
  assert.equal(vtc.test({vtcTill:'2027-01-10'},'2026-12-15'),true);
  assert.equal(vtc.test({vtcTill:'2027-06-10'},'2026-12-15'),false);
  assert.equal(CHECKS.find(c=>c.key==='uan').test({uan:'100123456789'}),false);
});

/** An in-memory database: enough of the tables for a filing from the people check to Regional HR. */
function database(){
  const filings=[],audits=[],telegram=[];
  const task={code:'PT_MP',name:'Professional Tax (Madhya Pradesh)',law:'MP PT Act',frequency:'monthly',dueDay:10,marchDue:'',dues:[],registration:'PT_MP',makes:'PT',rateNote:'',rates:{},
    confirm:true,prepares:'Office HR',checks:'Regional HR',appliesTo:'',active:true,sort:4,version:1};
  const reg={id:'40000000-0000-4000-8000-000000000001',kind:'PT_MP',number:'PT-123',title:'',siteIds:[SITE],endedAt:null};
  const db={release(){},query:async(sql,params=[])=>{
    if(/^(BEGIN|COMMIT|ROLLBACK|SAVEPOINT|RELEASE)/.test(sql.trim()))return {rows:[]};
    if(sql.includes("kind='sites' AND (lower(code)"))return {rows:[{id:SITE}]};
    if(sql.includes("FROM hr_records WHERE kind='sites'"))return {rows:[{id:SITE,code:'NCL-JAYANT',name:'Jayant OB',type:''}]};
    if(sql.includes('FROM hr_compliance_tasks WHERE code'))return {rows:[task]};
    if(sql.includes('FROM hr_compliance_registrations WHERE id::text=$1 AND kind'))return {rows:params[0]===reg.id?[reg]:[]};
    if(sql.includes('FROM hr_compliance_filings WHERE task_code=$1'))return {rows:filings.filter(f=>f.taskCode===params[0]&&f.period===params[2]).map(f=>({...f}))};
    if(sql.startsWith('INSERT INTO hr_compliance_filings')){filings.push({id:params[0],taskCode:params[1],registrationId:params[2]||'',period:params[3],due:params[4],status:'OPEN',version:1,history:[]});return {rows:[]};}
    if(sql.startsWith('UPDATE hr_compliance_filings')){
      const f=filings.find(x=>x.id===params[0]);if(!f||f.version!==params[1])return {rows:[]};
      const cols=[...sql.matchAll(/(\w+)=\$(\d+)/g)].map(m=>[m[1],params[Number(m[2])-1]]);
      const map={people_checked_by:'peopleCheckedBy',people_checked_at:'peopleCheckedAt',file_made_by:'fileMadeBy',file_made_at:'fileMadeAt',recorded_by:'recordedBy',recorded_at:'recordedAt',
        checked_by:'checkedBy',checked_at:'checkedAt',reject_reason:'rejectReason',paid_on:'paidOn',file_name:'fileName',salary_ready:'salaryReady',left_out:'leftOut',difference_reason:'differenceReason'};
      for(const [c,v] of cols){if(['id','version','history'].includes(c))continue;const k=map[c]||c;f[k]=c==='figures'?JSON.parse(v):v;if(c==='file_data')f.hasFile=true;}
      f.version++;return {rows:[{...f}]};
    }
    if(sql.includes('INSERT INTO hr_audit')){audits.push(params);return {rows:[]};}
    if(sql.includes('hr_telegram'))return {rows:[]};
    return {rows:[]};
  }};
  return {filings,audits,telegram,reg,pool:{connect:async()=>db,query:db.query}};
}

test('a filing goes step by step: people, file, record, Regional HR', async () => {
  const {filings,audits,reg,pool}=database(),sent=[];
  const lines=[{number:'101',code:'CMPL101',name:'A',site:'Jayant OB',gross:20000,pt:208},{number:'102',code:'CMPL102',name:'B',site:'Jayant OB',gross:9000,pt:0}];
  const salary={salaryOf:async()=>({lines,twice:[],sources:[{site:'Jayant OB',sheets:[{scheme:'HPC',lines:2,approved:true}],slips:0,lockedDays:30,monthDays:30}]})};
  const people=[{id:'p1',siteId:SITE,site:'Jayant OB',number:'101',code:'CMPL101',name:'A',gone:false},{id:'p2',siteId:SITE,site:'Jayant OB',number:'102',code:'CMPL102',name:'B',gone:false}];
  const service=createCompliance(pool,{today:()=>'2026-12-12',salary,readPeople:async()=>({people,byId:new Map()}),queue:async(db,key,to,text)=>sent.push({key,to,text})});
  const ctx={task:'PT_MP',registration:reg.id,period:'2026-11'};
  // Make the file before checking the people: refused.
  await assert.rejects(service.complianceAction(office,{action:'makeFile',...ctx}),/Check the people first/);
  await service.complianceAction(office,{action:'checkPeople',...ctx});
  assert.equal(filings[0].peopleCheckedBy,'officehr');
  const made=await service.complianceAction(office,{action:'makeFile',...ctx});
  assert.equal(made.figures.amount,208);
  assert.equal(made.file.rows.length,1);
  const pdf={name:'challan.pdf',data:Buffer.from('%PDF-1.4').toString('base64')};
  await assert.rejects(service.complianceAction(office,{action:'record',...ctx,reference:'CH-1',paidOn:'2026-12-09',amount:200,file:pdf}),/differs from the file/);
  await service.complianceAction(office,{action:'record',...ctx,reference:'CH-1',paidOn:'2026-12-09',amount:208,file:pdf});
  assert.equal(filings[0].status,'WITH_RHR');
  assert.deepEqual(sent.at(-1).to,['vinodpinjarkar'],'Jayant is NCL: Vinod Pinjarkar checks it');
  await assert.rejects(service.complianceAction(office,{action:'approve',...ctx}),/Only Regional HR/);
  await assert.rejects(service.complianceAction({...rhr,actor:'officehr'},{action:'approve',...ctx}),/Only Regional HR/);
  await service.complianceAction(rhr,{action:'approve',...ctx});
  assert.equal(filings[0].status,'DONE');
  await assert.rejects(service.complianceAction(office,{action:'record',...ctx,reference:'CH-2',paidOn:'2026-12-09',amount:208}),/checked and closed/);
  assert.deepEqual(audits.map(a=>a[1]),['PEOPLE_CHECKED','FILE_MADE','RECORDED','CHECKED']);
});

test('without the menu nothing is read', async () => {
  const {pool}=database();
  const service=createCompliance(pool,{today:()=>'2026-12-12'});
  await assert.rejects(service.compliance({actor:'x',permissions:{hrDesktopAccess:['Employee Master']}},new URLSearchParams('view=tasks')),/not assigned/);
});

test('the joining form is warned, never stopped, when a site reaches its licensed workers', async () => {
  const site={id:SITE,code:'NCL-JAYANT',name:'Jayant OB'};
  let licence={number:'CLRA/1',principal:'NCL',workers:2,validTo:'2027-01-20'};
  const db={release(){},query:async(sql,params=[])=>{
    if(sql.includes("kind='sites' AND (($1<>''"))return {rows:params[0]==='NCL-JAYANT'||params[1].toLowerCase()==='jayant ob'?[site]:[]};
    if(sql.includes("kind='sites' AND (lower(code)"))return {rows:[{id:'other'}]};
    if(sql.includes("kind='CLRA'"))return {rows:licence?[licence]:[]};
    return {rows:[]};
  }};
  const people=[{siteId:SITE,gone:false},{siteId:SITE,gone:false},{siteId:SITE,gone:true},{siteId:'x',gone:false}];
  const service=createCompliance({connect:async()=>db,query:db.query},{today:()=>'2026-12-15',readPeople:async()=>({people,byId:new Map()})});
  const hr={actor:'site.hr',permissions:{hrDesktopAccess:['Employee Master']}};
  const ask=(profile,name)=>service.complianceLicence(profile,new URLSearchParams({site:name}));
  // "Jayant OC" is a name the joining form may use for Jayant OB: found by its site code.
  let r=await ask(hr,'Jayant OC');
  assert.deepEqual([r.known,r.active,r.over,r.ended],[true,2,true,false],'2 active, licence for 2: the third joining is over');
  licence={...licence,workers:3};
  r=await ask(hr,'Jayant OB');
  assert.equal(r.over,false);
  licence={...licence,validTo:'2026-12-01'};
  assert.equal((await ask(hr,'Jayant OB')).ended,true);
  licence=null;
  assert.deepEqual(await ask(hr,'Jayant OB'),{known:true,site:'Jayant OB',licence:null});
  assert.deepEqual(await ask(hr,'Nowhere'),{known:false});
  assert.deepEqual(await ask({actor:'majri.hr',permissions:{site:'WCL-MAJRI',hrDesktopAccess:['Employee Master']}},'Jayant OB'),{known:false},'another site of the login: no warning');
  await assert.rejects(ask({actor:'x',permissions:{hrDesktopAccess:['Payroll Management']}},'Jayant OB'),/not assigned/);
});

test('Office HR files every task; the contractor return moves to Office HR only where HR has not changed it', async () => {
  assert.deepEqual([...new Set(STARTING_TASKS.map(t=>t.prepares))],['Office HR']);
  const statements=[];
  await seedCompliance({query:async(sql,params)=>{statements.push({sql,params});return {rows:[]};}});
  assert.equal(statements.filter(s=>s.sql.startsWith('INSERT INTO hr_compliance_tasks')&&s.sql.includes('ON CONFLICT (code) DO NOTHING')).length,STARTING_TASKS.length);
  const move=statements.find(s=>s.sql.startsWith('UPDATE hr_compliance_tasks'));
  assert.match(move.sql,/code='CLRA_HY' AND prepares='Site HR' AND updated_by='HR Pulse'/);
});

test('the inspection file holds Excel files, never CSV (21 December 2026)', async () => {
  const site={id:SITE,code:'NCL-JAYANT',name:'Jayant OB'},db={release(){},query:async sql=>({rows:/kind='sites'/.test(sql)?[site]:[]})};
  const people=[{siteId:SITE,gone:false,joined:'2026-11-02',left:'',code:'CMLL1',name:'Ravi',designation:'Volvo Driver',department:'HEMM',dob:'1990-01-05',uan:'100200300400',esic:'0012345678'}];
  const service=createCompliance({connect:async()=>db,query:db.query},{today:()=>'2026-12-21',readPeople:async()=>({people,byId:new Map()}),salary:{salaryOf:async()=>({lines:[]})}});
  const made=await service.complianceAction(office,{action:'inspection',site:SITE,from:'2026-11',to:'2026-11'});
  const bytes=Buffer.from(made.data,'base64'),names=bytes.toString('latin1');
  assert.match(names,/Cover sheet\.xlsx/);assert.match(names,/2026-11\/Register of workmen\.xlsx/);assert.doesNotMatch(names,/\.csv/);
});
