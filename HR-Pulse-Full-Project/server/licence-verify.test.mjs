// Driving licence checked with the transport department (licence-verify.mjs). Every person, number and answer below is made up;
// the verification service is a stand-in, since the real one is not chosen yet.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {verifyConfig,readAnswer,answerDay,sameName,needsTransport,judge,checkLine,licenceKey,createLicenceCheck,CHECK_REUSE_DAYS} from './licence-verify.mjs';
import {licenceOtpMessage} from './licence-update.mjs';

const today='2026-12-21';
const driver={id:'p1',code:'CMLL1',name:'Ramesh Kumar Yadav',designation:'TIPPER DRIVER',group:'Drivers',dlNo:'UP64 20110045871',dlTill:'2031-08-13',dob:'1984-07-12',siteId:'s1'};
const facts=(over={})=>({found:true,nameMatch:true,holderName:'',till:'2031-08-13',tillTransport:'',classes:'TRANS, LMV',status:'Active',...over});

test('the check is on only with an https address and a key; the layout of the request can be set',()=>{
  assert.equal(verifyConfig({}).enabled,false);
  assert.equal(verifyConfig({DL_VERIFY_URL:'https://x.test/dl'}).enabled,false,'no key');
  assert.equal(verifyConfig({DL_VERIFY_URL:'http://x.test/dl',DL_VERIFY_KEY:'k'}).enabled,false,'not https');
  const set=verifyConfig({DL_VERIFY_URL:'https://x.test/dl',DL_VERIFY_KEY:'k',DL_VERIFY_HEADERS:'{"x-api-key":"{key}"}',DL_VERIFY_BODY:'{"dl":"{dl}","birth":"{dob}"}',DL_VERIFY_DOB:'dd-mm-yyyy',DL_VERIFY_RATE:'3'});
  assert.deepEqual([set.enabled,set.headers,set.body,set.dob,set.rate],[true,{'x-api-key':'{key}'},{dl:'{dl}',birth:'{dob}'},'dd-mm-yyyy',3]);
  assert.deepEqual(verifyConfig({DL_VERIFY_URL:'https://x.test',DL_VERIFY_KEY:'k',DL_VERIFY_BODY:'not json'}).body,{id_number:'{dl}',dob:'{dob}'},'a broken setting falls back');
});

test('a date of an answer is read day first, and what is no date is none',()=>{
  assert.deepEqual(['2031-08-13','13-08-2031','13/08/2031','13-Aug-2031','2031-08-13T00:00:00Z','31-02-2031','soon',''].map(answerDay),['2031-08-13','2031-08-13','2031-08-13','2031-08-13','2031-08-13','','','']);
});

test('the name, validity, classes and status are found in answers of different layouts, and nothing else is taken',()=>{
  const one=readAnswer({success:true,status_code:200,data:{license_number:'UP6420110045871',name:'RAMESH KUMAR YADAV',dob:'1984-07-12',doe:'2031-08-13',transport_doe:'2029-08-13',vehicle_classes:['TRANS','LMV'],current_status:'ACTIVE',permanent_address:'somewhere'}});
  assert.deepEqual(one,{found:true,name:'RAMESH KUMAR YADAV',till:'2031-08-13',tillTransport:'2029-08-13',classes:'TRANS, LMV',status:'Active'});
  const two=readAnswer({result:{holderName:'Sunil Prajapati',validity:{nonTransport:{from:'03-03-2006',to:'02-03-2026'},transport:{from:'01-01-2020',to:'31-12-2024'}},covDetails:[{cov:'LMV',issueDate:'03-03-2006'},{cov:'MCWG'}],status:'Expired'}});
  assert.deepEqual(two,{found:true,name:'Sunil Prajapati',till:'2026-03-02',tillTransport:'2024-12-31',classes:'LMV, MCWG',status:'Expired'});
  assert.equal(readAnswer({status:'success',message:'No record found'}).found,false,'the service\'s own "status" is not the licence\'s');
  assert.equal(readAnswer(null).found,false);
});

test('one name written two ways is the same person; another person is not',()=>{
  assert.equal(sameName('Ramesh Kumar Yadav','RAMESH KUMAR YADAV'),true);
  assert.equal(sameName('Mohd. Arif Khan','MOHAMMAD AARIF KHAN'),true,'Mohd = Mohammad, one letter of difference');
  assert.equal(sameName('Ramesh Kr Yadav','RAMESH KUMAR YADAV'),true);
  assert.equal(sameName('Ramesh Yadav','RAMESH KUMAR YADAV'),true,'a middle name left out');
  assert.equal(sameName('Ramesh Kumar Yadav','SURESH KUMAR YADAV'),false);
  assert.equal(sameName('Deepak Singh','DEEPAK SAHU'),false);
  assert.equal(sameName('','X Y'),false);
});

test('what the check says: verified, name or date differs, no transport class, expired, not found',()=>{
  assert.deepEqual([judge(driver,facts(),today).tone,judge(driver,facts(),today).word],['good','Verified']);
  assert.equal(judge(driver,facts({nameMatch:false,holderName:'SOMEONE ELSE'}),today).word,'Name differs');
  assert.ok(judge(driver,facts({nameMatch:false,holderName:'SOMEONE ELSE'}),today).notes.includes('Name with the transport department: SOMEONE ELSE'));
  const renewed=judge({...driver,dlTill:'2026-08-14'},facts(),today);
  assert.deepEqual([renewed.tone,renewed.word,renewed.till],['warn','Date differs','2031-08-13']);
  assert.ok(renewed.notes.includes('Transport department: valid upto 13-08-2031'));
  assert.equal(judge(driver,facts({classes:'LMV, MCWG'}),today).word,'No transport class');
  assert.equal(judge(driver,facts({classes:'LMV-NT, NON TRANSPORT'}),today).word,'No transport class');
  assert.equal(judge({...driver,designation:'DOZER OPERATOR',group:'Operators'},facts({classes:'LMV'}),today).word,'Verified','only a heavy-vehicle driver is asked for a transport class');
  assert.equal(needsTransport({group:'Drivers',designation:'LMV DRIVER'}),false);
  assert.deepEqual([judge(driver,facts({till:'2026-03-02'}),today).tone,judge(driver,facts({till:'2026-03-02'}),today).word],['bad','Expired']);
  assert.equal(judge(driver,facts({status:'Suspended'}),today).word,'Suspended');
  assert.equal(judge(driver,facts({till:'2040-01-01',tillTransport:'2031-08-13'}),today).word,'Verified','a heavy-vehicle driver is judged by the transport validity');
  assert.deepEqual([judge(driver,{found:false},today).tone,judge(driver,{found:false},today).word],['bad','Not found']);
});

test('the RHR\'s OTP message says what the check found for the new licence, or that it was not checked',()=>{
  assert.equal(checkLine(driver,null,today,'2031-08-13'),'Checked with transport dept.: ⚠️ not checked');
  assert.equal(checkLine(driver,facts(),today,'2031-08-13'),'Checked with transport dept.: ✅ name matches · Valid upto 13-08-2031 · TRANS, LMV · Active');
  assert.match(checkLine(driver,facts(),today,'2030-01-01'),/⚠️ Date differs · Transport department: valid upto 13-08-2031/);
  assert.match(checkLine(driver,{found:false},today,'2031-08-13'),/⚠️ not found/);
  const text=licenceOtpMessage({person:driver,site:'S',oldNo:'A1234',oldTill:'2026-08-14',dlNo:'A1234',dlTill:'2031-08-13',otp:'123456',requestedBy:'Asker',check:checkLine(driver,facts(),today,'2031-08-13')});
  assert.ok(text.indexOf('New DL valid upto: 13-08-2031')<text.indexOf('Checked with transport dept.: ✅')&&text.indexOf('Checked with transport dept.')<text.indexOf('Asked by'));
  assert.ok(!licenceOtpMessage({person:driver,site:'S',oldNo:'',oldTill:'',dlNo:'A1234',dlTill:'2031-08-13',otp:'1',requestedBy:'A'}).includes('Checked with'),'no line while the check is not switched on');
});

/** A stand-in for the two tables the check writes. */
function fakePool(){
  const checks=[],audit=[];
  return {checks,audit,async query(sql,args=[]){
    if(/^INSERT INTO hr_licence_checks/.test(sql)){const names=sql.slice(sql.indexOf('(')+1,sql.indexOf(')')).split(',');checks.push(Object.fromEntries(names.map((name,index)=>[name.trim(),args[index]])));return {rows:[]};}
    if(/^INSERT INTO hr_audit/.test(sql)){audit.push({action:args[1],kind:args[2],detail:args[4]});return {rows:[]};}
    if(/DISTINCT ON \(person_key\)/.test(sql)){const last=new Map();for(const row of checks)if(!last.has(row.person_key)||last.get(row.person_key).checked_at<row.checked_at)last.set(row.person_key,row);return {rows:[...last.values()]};}
    if(/FROM hr_licence_checks WHERE person_key=\$1 AND dl_key=\$2/.test(sql))return {rows:checks.filter(row=>row.person_key===args[0]&&row.dl_key===args[1]&&(!args[2]||row.checked_at>args[2])).sort((a,b)=>b.checked_at-a.checked_at).slice(0,1)};
    throw new Error('not expected: '+sql);
  }};
}
const config=verifyConfig({DL_VERIFY_URL:'https://stand.in/dl',DL_VERIFY_KEY:'secret-key',DL_VERIFY_RATE:'3'});
const who={actor:'office.hr',name:'Office HR'};

test('a check asks the service once, keeps only the result, and is not asked again for 30 days',async()=>{
  const pool=fakePool(),sent=[];let clock=Date.parse('2026-12-21T06:00:00Z');
  const check=createLicenceCheck(pool,{now:()=>clock,config,ask:async(url,init)=>{sent.push({url,headers:init.headers,body:JSON.parse(init.body)});
    return Response.json({data:{name:'RAMESH KUMAR YADAV',doe:'2031-08-13',vehicle_classes:['TRANS','LMV'],current_status:'ACTIVE',permanent_address:'not to be kept',father_or_husband_name:'not to be kept'}});}});
  assert.deepEqual([check.enabled,check.rate,check.max],[true,3,60]);
  const out=await check.run(who,driver,'n:1','Dudhichua OB West',driver.dlNo);
  assert.deepEqual([out.tone,out.word,out.till,out.classes,out.status,out.charged,out.by],['good','Verified','2031-08-13','TRANS, LMV','Active',true,'Office HR']);
  assert.deepEqual(sent,[{url:'https://stand.in/dl',headers:{'Content-Type':'application/json',Accept:'application/json',Authorization:'Bearer secret-key'},body:{id_number:'UP6420110045871',dob:'1984-07-12'}}]);
  assert.equal(pool.checks.length,1);
  assert.ok(!JSON.stringify(pool.checks).includes('not to be kept')&&!JSON.stringify(pool.audit).includes('not to be kept'),'the full answer is never kept');
  assert.equal(pool.checks[0].holder_name,'','the name is kept only when it differs');
  assert.ok(!JSON.stringify(pool.checks).includes('1984')&&!JSON.stringify(pool.audit).includes('secret-key'));
  assert.deepEqual(pool.audit.map(line=>[line.action,line.kind,line.detail.result]),[['LICENCE_CHECKED','licenceUpdates','Verified']]);
  const again=await check.run(who,driver,'n:1','Dudhichua OB West','up64-20110045871');
  assert.deepEqual([again.word,again.reused,again.charged,sent.length,pool.checks.length],['Verified',true,false,1,1]);
  clock+=(CHECK_REUSE_DAYS+1)*86_400_000;
  assert.equal((await check.run(who,driver,'n:1','Dudhichua OB West',driver.dlNo)).charged,true,'after 30 days it is asked again');
  assert.equal(sent.length,2);
});

test('the last check is read against the person as on record now, and only for the number on record',async()=>{
  const pool=fakePool(),clock=Date.parse('2026-12-21T06:00:00Z');
  const check=createLicenceCheck(pool,{now:()=>clock,config,ask:async()=>Response.json({name:'RAMESH KUMAR YADAV',validity_to:'13-08-2031',cov:'TRANS'})});
  const old={...driver,dlTill:'2026-08-14'};
  assert.equal((await check.run(who,old,'n:1','S',old.dlNo)).word,'Date differs');
  const base=people=>({byId:new Map(people.map(one=>[one.id,one]))});
  assert.equal((await check.marks(base([old]),null)).p1.word,'Date differs');
  assert.equal((await check.marks(base([driver]),null)).p1.word,'Verified','once the renewed date is saved the same check reads Verified');
  assert.deepEqual(await check.marks(base([{...driver,dlNo:'UP64 OTHER99'}]),null),{},'a check of another number is not shown');
  assert.deepEqual(await check.marks(base([driver]),['another-site']),{},'only the login\'s sites');
  assert.deepEqual(await check.marks(base([{...driver,gone:true}]),null),{});
  assert.equal((await check.last(driver,'n:1')).view.word,'Verified');
  assert.equal(await check.last(driver,'n:1','UP64 OTHER99'),null);
});

test('no date of birth, a service that is down or refuses the key, and a licence not found',async()=>{
  const pool=fakePool();let answer=async()=>{throw new Error('network');},calls=0;
  const check=createLicenceCheck(pool,{now:()=>Date.parse('2026-12-21T06:00:00Z'),config,ask:(...all)=>{calls++;return answer(...all);}});
  const none=await check.run(who,{...driver,dob:''},'n:1','S',driver.dlNo);
  assert.deepEqual([none.word,none.noDob,none.charged,calls],['No date of birth on record',true,false,0]);
  await assert.rejects(check.run(who,driver,'n:1','S',driver.dlNo),{status:502,message:/did not answer/});
  answer=async()=>Response.json({error:'bad key'},{status:401});
  await assert.rejects(check.run(who,driver,'n:1','S',driver.dlNo),{status:502,message:/refused HR Pulse's key/});
  answer=async()=>new Response('oops',{status:503});
  await assert.rejects(check.run(who,driver,'n:1','S',driver.dlNo),{status:502,message:/busy or down/});
  assert.equal(pool.checks.length,0,'a check that did not happen is not kept');
  await assert.rejects(check.run(who,driver,'n:1','S','AB'),/no DL number/);
  answer=async()=>Response.json({message:'No record found'},{status:422});
  const missing=await check.run(who,driver,'n:1','S',driver.dlNo);
  assert.deepEqual([missing.tone,missing.word,missing.charged,pool.checks.length],['bad','Not found',true,1]);
  const off=createLicenceCheck(pool,{config:verifyConfig({})});
  await assert.rejects(off.run(who,driver,'n:1','S',driver.dlNo),{status:409});
  assert.deepEqual([off.enabled,await off.marks({byId:new Map()},null),await off.last(driver,'n:1')],[false,{},null]);
  assert.equal(licenceKey(' up64-2011 0045871 '),'UP6420110045871');
});
