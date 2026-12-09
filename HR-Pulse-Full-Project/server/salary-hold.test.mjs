// Payroll Management › Salary Hold (owner, 1 Dec 2026): the six named logins, Pulse-II called with the shared key,
// the release OTP sent on the CALIBER HR bot (never to the browser), a Director's ✅ Release tap, and the feed.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createSalaryHold,salaryHoldRole,parseSalaryHoldTap,holdButtons,stepNotice,savedText,passedText,heldDecisionText,SALARY_HOLD_RHR,SALARY_HOLD_DIRECTORS} from './salary-hold.mjs';
import {readFileSync} from 'node:fs';

const fakePool=()=>{
 const feed={trail_after:null,run_after:null},log=[];
 const query=async(sql,params=[])=>{log.push(sql);
  if(/SELECT trail_after,run_after FROM hr_salary_hold_feed/.test(sql))return {rows:[{...feed}]};
  if(/UPDATE hr_salary_hold_feed/.test(sql)){feed.trail_after=params[0];feed.run_after=params[1];}
  return {rows:[],rowCount:0};};
 return {feed,log,pool:{query,connect:async()=>({query,release(){}})}};
};
const fakeMis=(answers)=>{
 const calls=[];
 const request=async(url,options)=>{const path=url.pathname.replace('/api/integrations/hr/salary-hold/','');calls.push({path,url,options,body:options.body?JSON.parse(options.body):undefined});
  const answer=typeof answers[path]==='function'?answers[path]({url,options}):answers[path]||{status:200,body:{}};
  return {ok:answer.status<300,status:answer.status,json:async()=>answer.body};};
 return {calls,request};
};
const vinod={actor:'VinodPinjarkar',name:'Vinod Pinjarkar'},mohit={actor:'mohitchadda',name:'Mohit Chadda'},other={actor:'site.hr',name:'Site HR'};
const P=new URLSearchParams;

test('the six named logins and their roles',()=>{
 assert.deepEqual(SALARY_HOLD_RHR,['vinodpinjarkar','viratsingh','rohitkarade']);
 assert.deepEqual(SALARY_HOLD_DIRECTORS,['mohitchadda','manishchadda','rahulchadda']);
 assert.deepEqual(['VINODPINJARKAR','viratsingh','rohitkarade','mohitchadda','ManishChadda','rahulchadda','someone',''].map(salaryHoldRole),['RHR','RHR','RHR','Director','Director','Director','','']);
 assert.deepEqual(parseSalaryHoldTap('sh:r:42'),{release:true,holdId:42});
 assert.deepEqual(parseSalaryHoldTap('sh:k:7'),{release:false,holdId:7});
 for(const bad of ['sh:r:','sh:x:1','sh:r:1;drop','ta:x'])assert.equal(parseSalaryHoldTap(bad),null,bad);
 const markup=holdButtons(42);
 assert.deepEqual(markup.inline_keyboard[0].map(b=>b.callback_data),['sh:r:42','sh:k:42']);
 assert.ok(markup.inline_keyboard[0].every(b=>Buffer.byteLength(b.callback_data)<=64),'Telegram callback data limit');
});

test('Pulse-II is called with the shared key and the signed-in login; anyone else is refused before',async()=>{
 const {pool}=fakePool(),mis=fakeMis({sheets:{status:200,body:{month:'2026-11',sheets:[]}},hold:{status:201,body:{name:'A'}}});
 const hold=createSalaryHold(pool,{request:mis.request,key:()=>'shared-key',queue:async()=>{}});
 await assert.rejects(hold.salaryHoldApi(other,'sheets','GET',new URLSearchParams('month=2026-11'),{}),e=>e.status===403&&/only for the RHR/.test(e.message));
 assert.equal(mis.calls.length,0);
 const sheets=await hold.salaryHoldApi(vinod,'sheets','GET',new URLSearchParams('month=2026-11'),{});
 assert.equal(sheets.role,'RHR');
 const call=mis.calls[0];
 assert.deepEqual([call.url.origin,call.url.pathname,call.url.searchParams.get('month'),call.options.headers['X-HR-Pulse-Key'],call.options.headers['X-HR-Pulse-Login'],decodeURIComponent(call.options.headers['X-HR-Pulse-Name']),call.options.redirect],
  ['https://pulse-ll.cmll.in','/api/integrations/hr/salary-hold/sheets','2026-11','shared-key','vinodpinjarkar','Vinod Pinjarkar','error']);
 await hold.salaryHoldApi(vinod,'hold','POST',P,{site:'Majri OB',month:'2026-11',scheme:'FIX',calcNo:'SC-1',number:'2602',remark:'Attendance query',extra:'ignored'});
 assert.deepEqual(mis.calls[1].body,{site:'Majri OB',month:'2026-11',scheme:'FIX',calcNo:'SC-1',number:'2602',remark:'Attendance query'});
 await assert.rejects(hold.salaryHoldApi(vinod,'approve','POST',P,{}),e=>e.status===403&&/Only a Director approves/.test(e.message));
 await assert.rejects(hold.salaryHoldApi(mohit,'pass','POST',P,{}),e=>e.status===403&&/Only the RHR/.test(e.message));
 await assert.rejects(hold.salaryHoldApi(vinod,'otp','POST',P,{}),e=>e.status===403);
 const noKey=createSalaryHold(pool,{request:mis.request,key:()=>''});
 await assert.rejects(noKey.salaryHoldApi(vinod,'sheets','GET',P,{}),e=>e.status===503&&/MIS_SYNC_KEY/.test(e.message));
 const refused=createSalaryHold(pool,{request:fakeMis({hold:{status:409,body:{error:'This salary is already on hold.'}}}).request,key:()=>'k'});
 await assert.rejects(refused.salaryHoldApi(vinod,'hold','POST',P,{}),e=>e.status===409&&e.message==='This salary is already on hold.');
 const wrongKey=createSalaryHold(pool,{request:fakeMis({sheets:{status:401,body:{error:'HR Pulse key required.'}}}).request,key:()=>'k'});
 await assert.rejects(wrongKey.salaryHoldApi(vinod,'sheets','GET',P,{}),e=>e.status===503&&/shared key does not match/.test(e.message));
});

test('a release OTP goes on the CALIBER HR bot to the named Directors with buttons, never to the browser',async()=>{
 const {pool}=fakePool(),queued=[];
 const mis=fakeMis({otp:{status:201,body:{request:{id:'0f0e',number:'2602',name:'Anita Wankhede',sentTo:['mohitchadda','manishchadda','rahulchadda']},otp:'493817',
  directors:['mohitchadda','manishchadda','rahulchadda','director.site'],delivery:{holdId:12,site:'Majri OB',monthLabel:'November 2026',scheme:'',calcNo:'SC-1',employeeId:'CMPL2602',name:'Anita Wankhede',toPay:27540,remark:'Attendance query',heldBy:'Vinod Pinjarkar, RHR'}}}});
 const hold=createSalaryHold(pool,{request:mis.request,key:()=>'k',queue:async(db,key,to,text,bot,markup)=>queued.push({key,to,text,bot,markup})});
 const answer=await hold.salaryHoldApi(mohit,'otp','POST',P,{site:'Majri OB',month:'2026-11',scheme:'FIX',calcNo:'SC-1',number:'2602'});
 assert.equal(JSON.stringify(answer).includes('493817'),false,'the OTP is not in the answer to the browser');
 assert.deepEqual(answer.sentTo,['mohitchadda','manishchadda','rahulchadda'],'only the named Directors');
 assert.equal(queued.length,1);
 assert.deepEqual([queued[0].key,queued[0].to,queued[0].bot,queued[0].markup.inline_keyboard[0].map(b=>b.callback_data)],['salary-hold-otp:0f0e',['mohitchadda','manishchadda','rahulchadda'],'mt',['sh:r:12','sh:k:12']]);
 assert.match(queued[0].text,/Mohit Chadda asks to release the salary of Anita Wankhede \(CMPL2602\)[^]*To pay ₹27,540[^]*Hold remark: Attendance query \(held by Vinod Pinjarkar, RHR\)[^]*OTP: 493817/);
 await hold.salaryHoldApi(mohit,'otp-verify','POST',P,{id:'0f0e',otp:'49 38-17x'});
 assert.deepEqual(mis.calls.at(-1).body,{id:'0f0e',otp:'493817'});
 // Cancel this request: only the id goes to Pulse-II, which stops the OTP.
 await hold.salaryHoldApi(mohit,'otp-cancel','POST',P,{id:'0f0e',otp:'493817',site:'x'});
 assert.deepEqual([mis.calls.at(-1).path,mis.calls.at(-1).body],['otp/cancel',{id:'0f0e'}]);
});

test('a tap on ✅ Release: Directors only; Pulse-II decides; the buttons are spent unless Pulse-II was not reached',async()=>{
 const {pool}=fakePool();
 const mis=fakeMis({release:({options})=>JSON.parse(options.body).holdId===5?{status:409,body:{error:'Already released by Rahul Chadda.'}}:{status:200,body:{name:'Anita Wankhede',toPay:27540}}});
 const hold=createSalaryHold(pool,{request:mis.request,key:()=>'k'});
 assert.deepEqual(await hold.salaryHoldTap('vinodpinjarkar','sh:r:12'),{text:'Only the Directors (mohitchadda, manishchadda, rahulchadda) can release a held salary.',done:false});
 assert.equal(mis.calls.length,0);
 assert.deepEqual(await hold.salaryHoldTap('mohitchadda','sh:k:12'),{text:'Kept on hold. It stays held until a Director releases it.',done:true});
 assert.deepEqual(await hold.salaryHoldTap('MohitChadda','sh:r:12','Mohit C'),{text:'Released ✅ Anita Wankhede · ₹27,540',done:true});
 assert.deepEqual([mis.calls[0].body,mis.calls[0].options.headers['X-HR-Pulse-Login']],[{holdId:12},'mohitchadda']);
 assert.deepEqual(await hold.salaryHoldTap('rahulchadda','sh:r:5'),{text:'Already released by Rahul Chadda.',done:true});
 const down=createSalaryHold(pool,{request:async()=>{throw new Error('offline');},key:()=>'k'});
 assert.equal((await down.salaryHoldTap('rahulchadda','sh:r:5')).done,false,'Pulse-II not reached: the buttons stay');
});

test('the feed: Office HR saves → RHR; RHR passes → Directors with a decision per hold; release and approval → all six',async()=>{
 const {pool,feed}=fakePool(),queued=[];
 const passed={id:'31',action:'rhr-passed',site:'Majri OB',month:'2026-11',monthLabel:'November 2026',scheme:'',calcNo:'SC-1',role:'RHR',by:'Vinod Pinjarkar',byLogin:'vinodpinjarkar',details:{passing:109,passAmount:3842610,onHold:2,holdAmount:50320},
  holds:[{holdId:12,employeeId:'CMPL2102',name:'Sunil Pawar',remark:'Attendance query',role:'RHR',by:'Vinod Pinjarkar',toPay:27540},{holdId:13,employeeId:'CMPL2115',name:'Anil Dhurve',remark:'Docs pending',role:'RHR',by:'Vinod Pinjarkar',toPay:22780}]};
 const pages=[{trailAfter:'30',runAfter:'8',steps:[],saves:[]},
  {trailAfter:'34',runAfter:'9',saves:[{id:'9',site:'Majri OB',month:'2026-11',monthLabel:'November 2026',scheme:'',calcNo:'SC-1',by:'Site HR',employees:112,toPay:3916560}],
   steps:[{id:'30',action:'held',role:'RHR'},passed,{id:'32',action:'released',site:'Majri OB',month:'2026-11',monthLabel:'November 2026',calcNo:'SC-1',by:'Rahul Chadda',employeeId:'CMPL2115',name:'Anil Dhurve',remark:'Docs pending',details:{via:'CALIBER HR bot',heldBy:'Vinod Pinjarkar',toPay:22780}},
    {id:'34',action:'approved',site:'Majri OB',month:'2026-11',monthLabel:'November 2026',calcNo:'SC-1',by:'Mohit Chadda',details:{passing:110,passAmount:3865390,onHold:1,holdAmount:27540}}]}];
 const mis=fakeMis({events:()=>({status:200,body:pages.shift()})});
 const hold=createSalaryHold(pool,{request:mis.request,key:()=>'k',queue:async(db,key,to,text,bot,markup)=>queued.push({key,to,text,bot,markup})});
 assert.deepEqual(await hold.pollSalaryHold(),{told:0},'first read: only the cursor');
 assert.deepEqual([mis.calls[0].url.searchParams.get('trailAfter'),mis.calls[0].options.headers['X-HR-Pulse-Login'],feed.trail_after,feed.run_after],[null,undefined,'30','8']);
 assert.deepEqual(await hold.pollSalaryHold(),{told:6});
 assert.deepEqual([mis.calls[1].url.searchParams.get('trailAfter'),mis.calls[1].url.searchParams.get('runAfter'),feed.trail_after,feed.run_after],['30','8','34','9']);
 assert.deepEqual(queued.map(q=>[q.key,q.to.join(','),q.bot]),[
  ['salary-hold:save:9','vinodpinjarkar,viratsingh,rohitkarade','mt'],
  ['salary-hold:step:31','mohitchadda,manishchadda,rahulchadda','mt'],
  ['salary-hold:decide:31:12','mohitchadda,manishchadda,rahulchadda','mt'],
  ['salary-hold:decide:31:13','mohitchadda,manishchadda,rahulchadda','mt'],
  ['salary-hold:step:32','vinodpinjarkar,viratsingh,rohitkarade,mohitchadda,manishchadda,rahulchadda','mt'],
  ['salary-hold:step:34','vinodpinjarkar,viratsingh,rohitkarade,mohitchadda,manishchadda,rahulchadda','mt']]);
 assert.deepEqual(queued[2].markup.inline_keyboard[0].map(b=>b.callback_data),['sh:r:12','sh:k:12']);
 assert.match(queued[0].text,/READY FOR RHR REVIEW\nMajri OB · November 2026 · SC-1\nSaved by Office HR: Site HR\n112 employees · To pay ₹39,16,560/);
 assert.match(queued[1].text,/Passing 109 · ₹38,42,610\nOn hold 2 · ₹50,320/);
 assert.match(queued[3].text,/Anil Dhurve \(CMPL2115\)[^]*Hold remark: Docs pending\nHeld by Vinod Pinjarkar \(RHR\)/);
 assert.match(queued[4].text,/RELEASED[^]*Released by Rahul Chadda · tap on CALIBER HR bot/);
 assert.match(queued[5].text,/APPROVED[^]*Still on hold 1 · ₹27,540/);
});

test('the texts and who is told, step by step',()=>{
 assert.equal(stepNotice({action:'held',role:'RHR'}),null,'an RHR hold is told when the sheet is passed');
 assert.deepEqual(stepNotice({action:'held',role:'Director',site:'S',month:'2026-11',calcNo:'C',name:'A',employeeId:'CMPL1',remark:'KYC pending',by:'Mohit Chadda',details:{toPay:100}}).to,[...SALARY_HOLD_RHR]);
 assert.deepEqual(stepNotice({action:'sent-back',byLogin:'mohitchadda',site:'S',month:'m',calcNo:'C',by:'Mohit',role:'Director',remark:'r',details:{to:'RHR'}}).to,['vinodpinjarkar','viratsingh','rohitkarade','manishchadda','rahulchadda']);
 assert.deepEqual(stepNotice({action:'reopened',site:'S',month:'m',calcNo:'C',remark:'r'}).to,[...SALARY_HOLD_DIRECTORS]);
 assert.equal(stepNotice({action:'release-asked'}),null);
 assert.match(savedText({site:'S',month:'2026-11',calcNo:'C',by:'X',employees:1,toPay:1}),/Save and pass/);
 assert.match(passedText({site:'S',month:'m',calcNo:'C',by:'X',details:{passing:3,passAmount:1,onHold:0,holdAmount:0},holds:[]}),/Nothing is on hold/);
 assert.match(heldDecisionText({site:'S',month:'m',calcNo:'C'},{name:'A',employeeId:'CMPL1',toPay:5,remark:'r',by:'B',role:'RHR'}),/DECIDE/);
});

test('wired: the route, the webhook tap, the service, the timer and the table outside the purge',()=>{
 const app=readFileSync(new URL('./app.mjs',import.meta.url),'utf8'),telegram=readFileSync(new URL('./telegram.mjs',import.meta.url),'utf8');
 const service=readFileSync(new URL('./service.mjs',import.meta.url),'utf8'),index=readFileSync(new URL('./index.mjs',import.meta.url),'utf8'),schema=readFileSync(new URL('./attendance-schema.sql',import.meta.url),'utf8');
 assert.match(app,/\\\/api\\\/salary-hold\\\/\(sheets\|review\|hold\|unhold\|pass\|approve\|otp\|otp-verify\|otp-cancel\)\$/);
 assert.match(app,/!salaryHoldRoute&&/);
 assert.match(telegram,/action\.startsWith\('sh:'\)/);
 assert.match(service,/createTelegram\(pool,\{salaryHoldTap:salaryHold\.salaryHoldTap\}\)/);
 assert.match(index,/service\.pollSalaryHold\(\)/);
 const table=schema.indexOf('CREATE TABLE IF NOT EXISTS hr_salary_hold_feed'),purge=schema.lastIndexOf('TRUNCATE TABLE');
 assert.ok(table>0&&!schema.slice(purge).includes('hr_salary_hold_feed'));
});
