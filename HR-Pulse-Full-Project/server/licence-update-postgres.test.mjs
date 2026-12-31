// Update licence (licence-update.mjs) on a real database, through the Dashboard's own lists. The people below are made up.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import {createDashboard} from './dashboard.mjs';
import {istDay,addDays} from './dashboard-data.mjs';
import {LICENCE_OTP_TRIES} from './licence-update.mjs';
import {verifyConfig} from './licence-verify.mjs';

const schema=name=>readFile(new URL('./'+name,import.meta.url),'utf8');
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const MENUS=['Dashboard','Employee Master'];
const admin={actor:'head.office',name:'Head Office',role:'super',permissions:{application:'HR',adminLevel:'Super Admin',hrDesktopAccess:MENUS}};
const rhr={actor:'viratsingh',name:'Virat Singh',role:'super',permissions:{application:'HR',adminLevel:'Super Admin',hrDesktopAccess:MENUS}};
const other={actor:'someone.else',name:'Someone Else',role:'super',permissions:{application:'HR',adminLevel:'Super Admin',hrDesktopAccess:MENUS}};
const majriHr={actor:'majri.hr',name:'Majri HR',permissions:{application:'HR',adminLevel:'Site Admin',site:'WCL-MAJRI',hrDesktopAccess:['Dashboard']}};
const noMenu={actor:'x',permissions:{application:'HR',hrDesktopAccess:['Calendar']}};
const day=iso=>iso.split('-').reverse().join('-');

/** The whole check, on a pool whose search_path is an empty schema (CI: PostgreSQL 17). Exported for a local database. */
export async function licenceUpdateScenario(pool){
  const base=(await schema('schema.sql')).split('\n'),later=base.filter(row=>/^\s*ALTER TABLE hr_telegram_/.test(row));
  await pool.query(base.filter(row=>!later.includes(row)).join('\n'));
  for(const file of ['asset-schema.sql','telegram-schema.sql'])await pool.query(await schema(file));
  if(later.length)await pool.query(later.join('\n'));
  for(const file of ['attendance-schema.sql','employee-changes-schema.sql'])await pool.query(await schema(file));
  await pool.query((await schema('employee-register-query-schema.sql')).split(/CREATE INDEX/)[0]);
  const site=async code=>(await pool.query("SELECT id::text AS id,name FROM hr_records WHERE kind='sites' AND code=$1",[code])).rows[0];
  const majri=await site('WCL-MAJRI'),sasti=await site('WCL-SASTI');
  assert.ok(majri&&sasti,'the seeded sites');
  let clock=Date.now();
  const now=()=>clock,today=istDay(clock),renewed=addDays(today,5*365);
  const record=(n,kind,code,name,data,status='ACTIVE')=>pool.query('INSERT INTO hr_records(id,kind,code,name,data,status,created_by,updated_by) VALUES($1,$2,$3,$4,$5,$6,$7,$7)',[id(n),kind,code,name,JSON.stringify(data),status,'test']);
  const line=(n,where,name,data)=>pool.query(`INSERT INTO hr_employee_master_register(id,import_key,site_id,site_code,site_name,name,data,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,'test')`,
    [id(n),'k'+n,where.id,where===majri?'WCL-MAJRI':'WCL-SASTI',where.name,name,JSON.stringify(data)]);
  const sources=fields=>[{label:'Sheet / row 2',fields}];
  // Majri: a driver from the workbook whose licence expired, another one, and a driver who joined on the form alone.
  await line(101,majri,'Ramesh Kumar',{employeeId:'CMPL101',status:'ACTIVE',designation:'Volvo Driver',sources:sources([['DL NUMBER','MH34 OLD1'],['DL VALID UPTO',day(addDays(today,-5))]])});
  await line(102,majri,'Sunil Verma',{employeeId:'CMPL102',status:'ACTIVE',designation:'Volvo Driver',sources:sources([['DL NUMBER','MH34 OLD2'],['DL VALID UPTO',day(addDays(today,-9))]])});
  await line(103,majri,'Kishor Raut',{employeeId:'CMPL103',status:'ACTIVE',designation:'Dozer Operator',sources:sources([['DL NUMBER','MH34 OLD3'],['DL VALID UPTO',day(addDays(today,100))]])});
  await line(104,majri,'Naresh Uike',{employeeId:'CMPL104',status:'ACTIVE',designation:'Dozer Operator',sources:[]});
  await record(301,'employees','CMPL900','Dinesh Sahu',{siteId:majri.id,officeData:{'Designation *':'Tipper Driver','Joining Date *':'2026-01-10','Driving Licence No.':'MH34 FORM1','DL Valid Upto':addDays(today,-2)}});
  // Sasti: an Excel line with a joining form of the same number merged into it.
  await line(202,sasti,'Old Name',{employeeId:'CMLL0202',status:'ACTIVE',designation:'Scania Driver',sources:sources([['DL NUMBER','MH34 XL'],['DL VALID UPTO',day(addDays(today,-30))]])});
  await record(300,'employees','CMPL202','Mohan Lal',{siteId:sasti.id,officeData:{'Designation *':'Scania Driver','Joining Date *':'2026-02-03','DL Valid Upto':addDays(today,-20)}});

  const service=createDashboard(pool,{now});
  const list=async(profile,spec)=>service.dashboardList(profile,new URLSearchParams({list:JSON.stringify(spec)}));
  const view=(profile,person)=>service.licenceUpdates(profile,new URLSearchParams(person?{person}:{}));
  const act=(profile,input)=>service.licenceUpdateAction(profile,input);
  const otpOf=async kept=>{const request=kept.batch.id, {rows}=await pool.query('SELECT actor,message,bot FROM hr_telegram_outbox WHERE event_key=$1',['licence-update-otp:'+request]);
    assert.ok(rows.length>0,'the OTP message is queued');return {otp:rows[0].message.match(/OTP: (\d{6})/)[1],rows};};
  const wrongOf=otp=>otp==='000000'?'111111':'000000';
  const rowOf=(rows,code)=>rows.find(row=>row.code===code);

  // Every licence line carries the mark the screen turns into Update licence: expired, a period, not entered, and the Documents lists.
  const expired=await list(admin,{k:'licenceCompliance',what:'expired'});
  assert.deepEqual(expired.rows.map(row=>row.code).sort(),['CMPL101','CMPL102','CMPL202','CMPL900']);
  for(const row of expired.rows)assert.equal(row.licence,1);
  for(const spec of [{k:'licenceCompliance',period:'6',what:'due'},{k:'licenceCompliance',period:'4',what:'due'},{k:'licenceCompliance',what:'none'},{k:'docs',doc:'dl',state:'expired'},{k:'people',f:'no:dlTill',group:'driving'}]){
    const got=await list(admin,spec);assert.ok(got.rows.length>0&&got.rows.every(row=>row.licence===1&&row.open?.k==='person'),JSON.stringify(spec));}
  const ramesh=rowOf(expired.rows,'CMPL101').open.id,sunil=rowOf(expired.rows,'CMPL102').open.id,mohan=rowOf(expired.rows,'CMPL202').open.id,dinesh=rowOf(expired.rows,'CMPL900').open.id;

  // The box: what is on record, and who the RHR is.
  const before=await view(majriHr,ramesh);
  assert.equal(before.person.dlNo,'MH34 OLD1');assert.equal(before.person.dlTill,addDays(today,-5));assert.deepEqual(before.rhr,['Virat Singh']);assert.equal(before.pending,null);
  await assert.rejects(view(noMenu,ramesh),{status:403});
  await assert.rejects(view(majriHr,mohan),{status:403});
  await assert.rejects(view(admin,id(999)),{status:404});

  // What is refused before any OTP is sent.
  await assert.rejects(act(majriHr,{action:'request',person:ramesh,dlNo:'',dlTill:renewed}),/new DL number/);
  await assert.rejects(act(majriHr,{action:'request',person:ramesh,dlNo:'MH34 NEW1',dlTill:addDays(today,-1)}),/already over/);
  await assert.rejects(act(majriHr,{action:'request',person:mohan,dlNo:'MH34 NEW1',dlTill:renewed}),{status:403});
  await assert.rejects(act(noMenu,{action:'request',person:ramesh,dlNo:'MH34 NEW1',dlTill:renewed}),{status:403});
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM hr_licence_updates')).rows[0].n,0);

  // The request: the OTP goes to the RHR of WCL on CMLLHRBOT, and the Employee Master does not change.
  const asked=await act(majriHr,{action:'request',person:ramesh,dlNo:' mh34  new1 ',dlTill:renewed});
  assert.equal(asked.dlNo,'MH34 NEW1');assert.deepEqual(asked.batch.sentTo,['Virat Singh']);
  const sent=await otpOf(asked);
  assert.deepEqual(sent.rows.map(row=>row.actor),['viratsingh']);assert.equal(sent.rows[0].bot,'mt');
  assert.ok(sent.rows[0].message.includes('New: MH34 NEW1, valid upto '+day(renewed))&&sent.rows[0].message.includes('Now: MH34 OLD1')&&sent.rows[0].message.includes('CMPL101 · Ramesh Kumar')&&sent.rows[0].message.includes('asked by Majri HR'));
  const kept=[(await pool.query('SELECT * FROM hr_licence_updates WHERE id=$1',[asked.id])).rows[0],(await pool.query('SELECT * FROM hr_licence_batches WHERE id=$1',[asked.batch.id])).rows[0]];
  assert.ok(!JSON.stringify(kept).includes(sent.otp),'the OTP itself is not kept');
  assert.ok(!JSON.stringify(await view(majriHr,ramesh)).includes(sent.otp),'and never sent to the screen');
  assert.equal((await view(majriHr,ramesh)).pending.id,asked.id);
  assert.ok((await view(majriHr)).waiting.includes(ramesh));
  assert.equal(rowOf((await list(admin,{k:'licenceCompliance',what:'expired'})).rows,'CMPL101').dl,'MH34 OLD1');
  await assert.rejects(act(majriHr,{action:'send',ids:[asked.id]}),{status:429});
  // Another change asked within the minute is kept, and says why its OTP was not sent.
  const early=await act(majriHr,{action:'request',person:sunil,dlNo:'MH34 EARLY',dlTill:renewed});
  assert.equal(early.batch,null);assert.match(early.notSent,/less than a minute ago/);
  assert.deepEqual([(await view(majriHr)).waiting.includes(sunil),(await view(majriHr)).kept.includes(sunil)],[false,true]);
  assert.deepEqual(await act(majriHr,{action:'remove',id:early.id}),{removed:true});
  assert.equal((await view(majriHr,sunil)).pending,null);

  // Who may enter it; a wrong try is counted and stays counted; the right OTP saves.
  await assert.rejects(act(other,{action:'verify',batch:asked.batch.id,otp:sent.otp}),{status:403});
  await assert.rejects(act(majriHr,{action:'verify',batch:asked.batch.id,otp:'12'}),/6-digit/);
  await assert.rejects(act(majriHr,{action:'verify',batch:asked.batch.id,otp:wrongOf(sent.otp)}),/Wrong OTP\. 4 attempts left/);
  assert.equal((await view(majriHr,ramesh)).pending.batch.triesLeft,LICENCE_OTP_TRIES-1);
  const done=await act(rhr,{action:'verify',batch:asked.batch.id,otp:sent.otp});
  assert.deepEqual([done.saved.length,done.saved[0].dlNo,done.refused],[1,'MH34 NEW1',[]]);
  const after=await list(admin,{k:'licenceCompliance',what:'expired'});
  assert.equal(rowOf(after.rows,'CMPL101'),undefined,'the list is read again: no longer expired');
  const valid=rowOf((await list(admin,{k:'licenceCompliance',what:'valid'})).rows,'CMPL101');
  assert.equal(valid.dl,'MH34 NEW1');
  const saved=(await pool.query('SELECT data,version FROM hr_employee_master_register WHERE id=$1',[id(101)])).rows[0];
  assert.deepEqual(saved.data.sourceOverrides,{DLNUMBER:'MH34 NEW1',DLVALIDUPTO:day(renewed)});assert.equal(saved.version,2);
  assert.equal(saved.data.sources[0].fields[0][1],'MH34 OLD1','the workbook\'s own value is not rewritten');
  assert.equal((await view(majriHr,ramesh)).pending,null);assert.ok(!(await view(majriHr)).waiting.includes(ramesh));
  await assert.rejects(act(rhr,{action:'verify',batch:asked.batch.id,otp:sent.otp}),{status:409});
  await assert.rejects(act(majriHr,{action:'request',person:ramesh,dlNo:'MH34 NEW1',dlTill:renewed}),/already on the Employee Master/);

  // An Excel line with a joining form: both are written, and the form's version moves.
  const two=await act(admin,{action:'request',person:mohan,dlNo:'MH34 NEW2',dlTill:renewed});
  assert.deepEqual(two.batch.sentTo,['Virat Singh']);
  await act(admin,{action:'verify',batch:two.batch.id,otp:(await otpOf(two)).otp});
  const form=(await pool.query('SELECT data,version,updated_by FROM hr_records WHERE id=$1',[id(300)])).rows[0];
  assert.equal(form.data.officeData['Driving Licence No.'],'MH34 NEW2');assert.equal(form.data.officeData['DL Valid Upto'],renewed);assert.equal(form.data.officeData['Designation *'],'Scania Driver');
  assert.equal(form.version,2);assert.equal(form.updated_by,'head.office');
  assert.equal((await pool.query('SELECT data FROM hr_employee_master_register WHERE id=$1',[id(202)])).rows[0].data.sourceOverrides.DLNUMBER,'MH34 NEW2');
  assert.equal(rowOf((await list(admin,{k:'licenceCompliance',what:'valid'})).rows,'CMPL202').dl,'MH34 NEW2');

  // A joining form alone.
  clock+=61_000;
  const three=await act(majriHr,{action:'request',person:dinesh,dlNo:'MH34 NEW3',dlTill:renewed});
  await act(majriHr,{action:'verify',batch:three.batch.id,otp:(await otpOf(three)).otp});
  assert.equal((await pool.query('SELECT data FROM hr_records WHERE id=$1',[id(301)])).rows[0].data.officeData['Driving Licence No.'],'MH34 NEW3');
  assert.equal(rowOf((await list(admin,{k:'licenceCompliance',what:'expired'})).rows,'CMPL900'),undefined);

  // Five wrong tries close the OTP: even the right one is refused. A new request replaces it after a minute.
  clock+=61_000;
  const four=await act(majriHr,{action:'request',person:sunil,dlNo:'MH34 NEW4',dlTill:renewed}),fourOtp=(await otpOf(four)).otp;
  for(let n=1;n<LICENCE_OTP_TRIES;n++)await assert.rejects(act(majriHr,{action:'verify',batch:four.batch.id,otp:wrongOf(fourOtp)}),/Wrong OTP/);
  await assert.rejects(act(majriHr,{action:'verify',batch:four.batch.id,otp:wrongOf(fourOtp)}),{status:423});
  await assert.rejects(act(majriHr,{action:'verify',batch:four.batch.id,otp:fourOtp}),{status:409});
  clock+=61_000;
  // An OTP that has run out, and one that was cancelled.
  const five=await act(majriHr,{action:'request',person:sunil,dlNo:'MH34 NEW4',dlTill:renewed}),fiveOtp=(await otpOf(five)).otp;
  clock+=16*60_000;
  await assert.rejects(act(majriHr,{action:'verify',batch:five.batch.id,otp:fiveOtp}),{status:410});
  assert.equal((await view(majriHr,sunil)).pending.batch,null,'the change itself still waits');
  const six=await act(majriHr,{action:'request',person:sunil,dlNo:'MH34 NEW4',dlTill:renewed}),sixOtp=(await otpOf(six)).otp;
  await assert.rejects(act({...majriHr,permissions:{...majriHr.permissions,site:'WCL-SASTI'}},{action:'cancel',batch:six.batch.id}),{status:403});
  assert.deepEqual(await act(majriHr,{action:'cancel',batch:six.batch.id}),{cancelled:true});
  await assert.rejects(act(majriHr,{action:'verify',batch:six.batch.id,otp:sixOtp}),{status:409});
  assert.equal((await view(majriHr,sunil)).pending.id,six.id,'cancelled: the change stays in the waiting list');
  assert.deepEqual(await act(majriHr,{action:'remove',id:six.id}),{removed:true});
  assert.equal(rowOf((await list(admin,{k:'licenceCompliance',what:'expired'})).rows,'CMPL102').dl,'MH34 OLD2','nothing was saved for him');
  await assert.rejects(act(majriHr,{action:'purge'}),/not known/);

  // A first entry: Naresh has no licence on record, so it is saved at once with no OTP; changing it afterwards needs the OTP.
  const naresh=rowOf((await list(admin,{k:'licenceCompliance',what:'none'})).rows,'CMPL104').open.id;
  assert.equal((await view(majriHr,naresh)).firstEntry,true);
  const first=await act(majriHr,{action:'request',person:naresh,dlNo:'MH34 FIRST1',dlTill:renewed});
  assert.deepEqual([first.saved,first.first,first.dlNo,first.id],[true,true,'MH34 FIRST1',undefined]);
  const nareshNow=await view(majriHr,naresh);
  assert.deepEqual([nareshNow.person.dlNo,nareshNow.person.dlTill,nareshNow.firstEntry,nareshNow.pending],['MH34 FIRST1',renewed,false,null]);
  assert.equal((await pool.query("SELECT detail->>'source' AS source FROM hr_audit WHERE kind='employeeMasterRegister' AND record_id=$1 ORDER BY created_at DESC LIMIT 1",[naresh])).rows[0].source,'Update licence (first entry)');
  clock+=61_000;
  const second=await act(majriHr,{action:'request',person:naresh,dlNo:'MH34 FIRST2',dlTill:renewed});
  assert.ok(second.batch?.id&&!second.saved,'a change of what is on record waits for the OTP');
  assert.deepEqual(await act(majriHr,{action:'cancel',batch:second.batch.id}),{cancelled:true});

  assert.deepEqual(await act(majriHr,{action:'remove',id:second.id}),{removed:true});

  /* Many under one OTP (owner, 21 Dec 2026): kept, ticked, one list for the RHR; one changed meanwhile is named, the rest are saved. */
  const jayant=await site('NCL-JAYANT');assert.ok(jayant);
  await pool.query(`INSERT INTO hr_employee_master_register(id,import_key,site_id,site_code,site_name,name,data,created_by) VALUES($1,'k501',$2,'NCL-JAYANT',$3,'Anil Singh',$4,'test')`,
    [id(501),jayant.id,jayant.name,JSON.stringify({employeeId:'CMPL501',status:'ACTIVE',designation:'Volvo Driver',sources:sources([['DL NUMBER','UP64 OLD'],['DL VALID UPTO',day(addDays(today,-3))]])})]);
  clock+=6*60_000;await list(admin,{k:'licenceCompliance',what:'expired'});await new Promise(done=>setTimeout(done,300));
  const keptOne=await act(admin,{action:'keep',person:sunil,dlNo:'MH34 LIST1',dlTill:renewed}),keptTwo=await act(admin,{action:'keep',person:id(103),dlNo:'MH34 LIST2',dlTill:renewed}),keptThree=await act(admin,{action:'keep',person:id(501),dlNo:'UP64 LIST3',dlTill:renewed});
  assert.ok([keptOne,keptTwo,keptThree].every(one=>one.id&&one.batch===null&&!one.notSent));
  const waitList=profile=>service.licenceUpdates(profile,new URLSearchParams({list:'1'}));
  let all=await waitList(admin);
  assert.deepEqual(all.rows.map(row=>[row.code,row.rhr.join(),row.batch]).sort(),[['CMPL102','Virat Singh',null],['CMPL103','Virat Singh',null],['CMPL501','Vinod Pinjarkar',null]]);
  assert.deepEqual((await waitList(majriHr)).rows.map(row=>row.code).sort(),['CMPL102','CMPL103'],'only the sites of the login');
  await assert.rejects(act(majriHr,{action:'send',ids:[keptThree.id]}),{status:403});
  await assert.rejects(act(admin,{action:'send',ids:[]}),/Tick/);
  const lists=await act(admin,{action:'send',ids:[keptOne.id,keptTwo.id,keptThree.id]});
  assert.deepEqual(lists.batches.map(one=>[one.sentTo.join(),one.count]).sort(),[['Vinod Pinjarkar',1],['Virat Singh',2]],'two regions make two lists');
  const wcl=lists.batches.find(one=>one.count===2),wclSent=await otpOf({batch:wcl});
  assert.ok(wclSent.rows[0].message.includes('MH34 LIST1')&&wclSent.rows[0].message.includes('MH34 LIST2')&&!wclSent.rows[0].message.includes('UP64 LIST3'));
  assert.equal((await view(admin,sunil)).pending.batch.count,2);
  // Kishor's licence is changed another way meanwhile, behind the kept reading of the lists.
  await pool.query(`UPDATE hr_employee_master_register SET data=jsonb_set(data,'{sourceOverrides}','{"DLNUMBER":"MH34 ELSE"}'::jsonb),version=version+1 WHERE id=$1`,[id(103)]);
  const doneList=await act(rhr,{action:'verify',batch:wcl.id,otp:wclSent.otp});
  assert.deepEqual([doneList.saved.map(one=>one.code),doneList.refused.map(one=>one.code)],[['CMPL102'],['CMPL103']]);
  assert.match(doneList.refused[0].reason,/changed meanwhile/);
  assert.equal((await pool.query("SELECT data->'sourceOverrides'->>'DLNUMBER' AS dl FROM hr_employee_master_register WHERE id=$1",[id(103)])).rows[0].dl,'MH34 ELSE');
  assert.equal((await pool.query("SELECT data->'sourceOverrides'->>'DLNUMBER' AS dl FROM hr_employee_master_register WHERE id=$1",[id(102)])).rows[0].dl,'MH34 LIST1');
  all=await waitList(admin);
  assert.match(all.rows.find(row=>row.code==='CMPL103').note,/changed meanwhile/);
  await assert.rejects(act(rhr,{action:'verify',batch:wcl.id,otp:wclSent.otp}),/already used/);
  assert.deepEqual(await act(admin,{action:'cancel',batch:lists.batches.find(one=>one.count===1).id}),{cancelled:true});
  for(const one of [keptTwo,keptThree])assert.deepEqual(await act(admin,{action:'remove',id:one.id}),{removed:true});
  assert.deepEqual(await waitList(admin),{max:60,minutes:15,rows:[],batches:[]});
  await pool.query(`UPDATE hr_employee_master_register SET data=data-'sourceOverrides' WHERE id=$1`,[id(103)]);

  /* The employee form (person-form.mjs) on the same database: a change waits, one OTP saves a list, nothing is written before it. */
  /* The Majri Site HR fills it here, so it goes straight to the RHR (owner, 23 Dec 2026: "if site hr fills then he can take direct otp
     from rhr"); a junior's change, which needs the Site HR's OTP first, is checked after. */
  const EDIT=[...MENUS,'Master Configuration'],editor={...admin,actor:'manoharsheshraodeoke',name:'Manohar Sheshrao Deoke',permissions:{...admin.permissions,hrDesktopAccess:EDIT}},viratEdit={...rhr,permissions:{...rhr.permissions,hrDesktopAccess:EDIT}};
  const pform=person=>service.personForm(editor,new URLSearchParams({person})),psave=(profile,input)=>service.personFormSave(profile,input);
  const formOtp=async batch=>(await pool.query('SELECT message FROM hr_telegram_outbox WHERE event_key LIKE $1 ORDER BY event_key',['person-form-otp:'+batch+'%'])).rows.map(row=>row.message).join('\n');
  const uanOf=async n=>(await pool.query("SELECT data->'sourceOverrides'->>'UAN' AS uan FROM hr_employee_master_register WHERE id=$1",[id(n)])).rows[0].uan;
  clock+=61_000;
  const nForm=await pform(naresh);
  assert.deepEqual([nForm.rhr,nForm.waiting,nForm.values.uan],[['Virat Singh'],null,'']);
  /* 29 Dec 2026 (person-scans.mjs): Send OTP waits for the Aadhaar card scan and, for a driver or operator, the driving licence scan.
     Without them the change is kept and no OTP goes out; once they are uploaded it is sent from the waiting list. */
  const PNG='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  const scansOf=async person=>service.personScans(editor,new URLSearchParams({person}));
  const uploadScans=async person=>{const now=await scansOf(person);
    for(const kind of ['AADHAAR',...(now.licence?['DL_FRONT','DL_BACK']:[]),'PASSBOOK','PHOTO'])await service.personScanSave(editor,{person,kind,file:{name:kind.toLowerCase()+'.png',data:PNG}});
    assert.deepEqual((await scansOf(person)).missing,[],'the scans are on record');};
  assert.ok((await scansOf(naresh)).missing.includes('Aadhaar card scan'));
  // 29 Dec 2026: the bank passbook scan is asked of everybody too.
  assert.ok((await scansOf(naresh)).missing.includes('Bank passbook scan'));
  const complete={fatherName:'Sample Parent',department:'Mining',joiningDate:'2022-05-01',dob:'1987-03-01',mobile:'9000000001',emergency:'9000000002',marital:'Married',address:'Sample Road',district:'Nagpur',state:'Maharashtra',pin:'440001',aadhaar:'234567890124',uan:'100200300400',bankName:'State Bank',accountNo:'30123456789',ifscCode:'SBIN0001234',branch:'Nagpur',nomineeName:'Sample Nominee',nomineeRelation:'Wife',identMark:'Scar',refType:'Walk-in',refName:'Self',accommodation:'Self',local:'Local',workingHours:'8 hours',category:'Skilled',caste:'OBC'};
  const inputN={person:naresh,line:nForm.line,form:nForm.form,send:true,fields:complete};
  await assert.rejects(psave(editor,inputN),/Aadhaar card scan/);
  await psave(editor,{...inputN,action:'draft',fields:{fatherName:'Sample Parent'}});
  assert.deepEqual((await pform(naresh)).draft,{fatherName:'Sample Parent'});
  // 31 Dec 2026: the draft is shared; a colleague sees whose it is, and one who opened the form before it writes over nothing.
  const seen=await service.personForm(viratEdit,new URLSearchParams({person:naresh}));
  assert.deepEqual([seen.draft,seen.draftBy,seen.draftVersion,seen.approved],[{fatherName:'Sample Parent'},'Manohar Sheshrao Deoke',1,false]);
  assert.equal((await psave(viratEdit,{...inputN,action:'draft',draftVersion:null,request:null,fields:{fatherName:'Another'}})).conflict.what,'draft');
  const listed=(await service.personForm(editor,new URLSearchParams({waiting:'1'}))).shared;
  assert.deepEqual([listed.length,listed[0].code,listed[0].total-listed[0].filled],[1,'CMPL104',listed[0].missing.length]);
  assert.ok(listed[0].missing.includes('UAN')&&listed[0].missing.includes('Aadhaar card scan'));
  assert.equal((await pform(naresh)).waiting,null);
  await uploadScans(naresh);await uploadScans(id(103));
  await assert.rejects(psave(editor,{...inputN,fields:{...complete,branch:'N/A'}}),/Branch/);
  const keptN=await psave(editor,inputN);
  assert.equal((await pform(naresh)).draft,null);
  assert.ok(keptN.batch?.id,'the scans uploaded: its OTP asked');
  clock+=1_000;
  const kForm=await pform(id(103)),keptK=await psave(editor,{person:id(103),line:kForm.line,form:kForm.form,fields:{...complete,uan:'100200300401',aadhaar:'234567890130',accountNo:'30123456780'}});
  assert.ok(keptK.waiting&&!keptK.batch,'kept only');
  assert.equal(await uanOf(104),null,'nothing is written before the OTP');
  const textN=await formOtp(keptN.batch.id);
  assert.match(textN,/CMPL104 · Naresh Uike/);assert.match(textN,/UAN: \(blank\) → ••••0400/);assert.ok(!textN.includes('100200300400'));
  let waitingNow=await service.personForm(editor,new URLSearchParams({waiting:'1'}));
  assert.deepEqual(waitingNow.rows.map(row=>[row.code,Boolean(row.batch)]),[['CMPL104',true],['CMPL103',false]]);
  assert.equal((await pform(naresh)).waiting.batch.id,keptN.batch.id);
  const otpN=textN.match(/OTP: (\d{6})/)[1];
  await assert.rejects(psave(editor,{action:'verify',batch:keptN.batch.id,otp:wrongOf(otpN)}),/Wrong OTP. 4 attempts left/);
  assert.equal((await pform(naresh)).waiting.batch.triesLeft,4,'a wrong try stays counted');
  await assert.rejects(psave({...other,permissions:{...other.permissions,hrDesktopAccess:EDIT}},{action:'verify',batch:keptN.batch.id,otp:otpN}),/Only the person who asked, or the RHR/);
  // The second employee joins the first in one list: the new request replaces the OTP already out.
  clock+=61_000;
  const both=await psave(editor,{action:'send',ids:[keptN.id,keptK.id]});
  assert.deepEqual(both.batches.map(one=>[one.sentTo.join(),one.count]),[['Virat Singh',2]]);
  await assert.rejects(psave(editor,{action:'verify',batch:keptN.batch.id,otp:otpN}),/closed/);
  // Kishor's UAN is entered another way meanwhile: at the OTP he is named and stays; Naresh is saved.
  await pool.query(`UPDATE hr_employee_master_register SET data=jsonb_set(data,'{sourceOverrides}','{"UAN":"999999999999"}'::jsonb),version=version+1 WHERE id=$1`,[id(103)]);
  const textBoth=await formOtp(both.batches[0].id),doneBoth=await psave(viratEdit,{action:'verify',batch:both.batches[0].id,otp:textBoth.match(/OTP: (\d{6})/)[1]});
  assert.deepEqual(doneBoth,{saved:[{code:'CMPL104',name:'Naresh Uike'}],refused:[{code:'CMPL103',name:'Kishor Raut',reason:'UAN was changed meanwhile. Open the form and fill it again.'}]});
  assert.equal(await uanOf(104),'100200300400');assert.equal(await uanOf(103),'999999999999');
  assert.equal((await pool.query("SELECT detail->>'source' AS source FROM hr_audit WHERE kind='employeeMasterRegister' AND record_id=$1 ORDER BY created_at DESC LIMIT 1",[naresh])).rows[0].source,'HR Analytics person form (RHR OTP)');
  const afterForm=await pform(naresh);
  assert.deepEqual([afterForm.values.uan,afterForm.values.refType,afterForm.values.refName,afterForm.waiting],['100200300400','Walk-in','Self',null]);
  assert.equal(afterForm.approved,true,'approved as Serial No. 1 counts it');
  waitingNow=await service.personForm(editor,new URLSearchParams({waiting:'1'}));
  assert.deepEqual(waitingNow.rows.map(row=>[row.code,row.batch,row.note]),[['CMPL103',null,'UAN was changed meanwhile. Open the form and fill it again.']]);
  assert.deepEqual(await psave(editor,{action:'remove',id:keptK.id}),{removed:true});
  assert.equal((await service.personForm(editor,new URLSearchParams({waiting:'1'}))).rows.length,0);
  await assert.rejects(service.personForm(majriHr,new URLSearchParams({waiting:'1'})),/Edit on Employee Master/);
  const formAudit=(await pool.query("SELECT action,count(*)::int AS n FROM hr_audit WHERE kind='personForm' GROUP BY 1")).rows;
  assert.deepEqual(Object.fromEntries(formAudit.map(row=>[row.action,row.n])),{PERSON_FORM_DRAFT:1,PERSON_FORM_KEPT:2,PERSON_FORM_OTP_REQUEST:2,PERSON_FORM_SAVED:1,PERSON_FORM_OTP_ACCEPTED:1,PERSON_FORM_REMOVED:1,PERSON_SCAN_UPLOADED:10});
  /* A junior's change (owner, 22–23 Dec 2026): the Site HR's OTP first, the Site HR can send it back with a reason, then the RHR's OTP saves it. */
  const junior={...admin,permissions:{...admin.permissions,hrDesktopAccess:EDIT}},stageOf=async rid=>(await pool.query('SELECT stage,status,note FROM hr_person_form_requests WHERE id=$1',[rid])).rows[0];
  clock+=61_000;
  const jForm=await service.personForm(junior,new URLSearchParams({person:naresh}));
  assert.equal(jForm.siteHr,'Manohar Sheshrao Deoke');
  const keptJ=await psave(junior,{person:naresh,line:jForm.line,form:jForm.form,send:true,fields:{refName:'Self, walk-in'}});
  assert.deepEqual([keptJ.stage,keptJ.batch.step,keptJ.batch.sentTo],['SITE','SITE',['Manohar Sheshrao Deoke']]);
  assert.match(await formOtp(keptJ.batch.id),/as Site HR is needed \(1st OTP\)/);
  await assert.rejects(psave(viratEdit,{action:'reject',ids:[keptJ.id],reason:'Not complete'}),/Only the Site HR of the site/);
  assert.equal((await psave(editor,{action:'reject',ids:[keptJ.id],reason:'Reference is not complete'})).sentBack.length,1);
  const back=await stageOf(keptJ.id);assert.equal(back.stage,'BACK');assert.match(back.note,/Sent back by Manohar Sheshrao Deoke on .*: Reference is not complete/);
  await assert.rejects(psave(junior,{action:'send',ids:[keptJ.id]}),/was sent back/);
  clock+=61_000;
  const jAgain=await service.personForm(junior,new URLSearchParams({person:naresh}));
  const keptJ2=await psave(junior,{person:naresh,line:jAgain.line,form:jAgain.form,send:true,fields:{refName:'Self, walk-in (Majri gate)'}});
  assert.equal((await stageOf(keptJ.id)).status,'REPLACED');
  const siteOk=await psave(editor,{action:'verify',batch:keptJ2.batch.id,otp:(await formOtp(keptJ2.batch.id)).match(/OTP: (\d{6})/)[1]});
  assert.deepEqual(siteOk.forwarded,[{code:'CMPL104',name:'Naresh Uike',rhr:['Virat Singh']}]);
  assert.equal((await stageOf(keptJ2.id)).stage,'RHR');assert.equal((await pform(naresh)).values.refName,'Self','nothing is saved at the Site HR\'s OTP');
  clock+=61_000;
  const toRhr=(await psave(junior,{action:'send',ids:[keptJ2.id]})).batches[0];
  assert.deepEqual([toRhr.step,toRhr.sentTo],['RHR',['Virat Singh']]);
  assert.deepEqual((await psave(viratEdit,{action:'verify',batch:toRhr.id,otp:(await formOtp(toRhr.id)).match(/OTP: (\d{6})/)[1]})).saved,[{code:'CMPL104',name:'Naresh Uike'}]);
  assert.equal((await pform(naresh)).values.refName,'Self, walk-in (Majri gate)');
  // 31 Dec 2026, points 1 and 2: the name and the date of joining with their reasons, and a final approval that changes no detail.
  {
    clock+=61_000;
    const now1=await pform(naresh),keep=await psave(editor,{person:naresh,line:now1.line,form:now1.form,request:null,draftVersion:null,send:true,fields:{name:'Naresh Kumar Uike',joiningDate:'2022-06-01'},reasons:{name:'Spelling as per Aadhaar card',joiningDate:'As per the appointment letter'}});
    await psave(viratEdit,{action:'verify',batch:keep.batch.id,otp:(await formOtp(keep.batch.id)).match(/OTP: (\d{6})/)[1]});
    const row=(await pool.query('SELECT name,data FROM hr_employee_master_register WHERE id=$1',[naresh])).rows[0];
    assert.deepEqual([row.name,row.data.name,row.data.joiningDate],['Naresh Kumar Uike','Naresh Kumar Uike','01-06-2022']);
    clock+=61_000;
    const now2=await pform(naresh),last=await psave(editor,{action:'final',person:naresh,line:now2.line,form:now2.form,request:null,draftVersion:null,send:true});
    assert.deepEqual((await psave(viratEdit,{action:'verify',batch:last.batch.id,otp:(await formOtp(last.batch.id)).match(/OTP: (\d{6})/)[1]})).saved.map(one=>one.code),['CMPL104']);
    assert.equal((await pool.query('SELECT version FROM hr_employee_master_register WHERE id=$1',[naresh])).rows[0].version,now2.line,'no detail is written');
  }
  // The private drafts of before are copied once into the shared table, the newest with the others' boxes on the same record.
  {
    await pool.query("DELETE FROM hr_person_form_shared_drafts");await pool.query("DELETE FROM hr_schema_marks WHERE name='person-form-shared-drafts'");
    await pool.query("INSERT INTO hr_person_form_drafts(actor,person_id,fields,line_version,updated_at) VALUES('a','p-old','{\"uan\":\"1\",\"pan\":\"x\"}',3,now()-interval '2 days'),('b','p-old','{\"uan\":\"2\"}',3,now()),('c','p-old','{\"blood\":\"A+\"}',2,now()-interval '1 day')");
    const {readFile}=await import('node:fs/promises'),sql=await readFile(new URL('./schema.sql',import.meta.url),'utf8'),part=sql.slice(sql.indexOf('DO $shared$'),sql.indexOf('END $shared$;')+13);
    await pool.query(part);await pool.query(part);
    assert.deepEqual((await pool.query('SELECT fields,saved_by,version FROM hr_person_form_shared_drafts')).rows,[{fields:{pan:'x',uan:'2'},saved_by:'b',version:1}]);
    await pool.query("DELETE FROM hr_person_form_shared_drafts");await pool.query("DELETE FROM hr_person_form_drafts WHERE person_id='p-old'");
  }
  // The Site HR set-up check reads the real tables (owner, 23 Dec 2026: "check how many are not connected").
  const setup=await service.personForm({...admin,permissions:{...admin.permissions,hrDesktopAccess:EDIT}},new URLSearchParams({check:'1'}));
  assert.equal(setup.rows.length,9);assert.equal(setup.notConnected,9,'nobody of the test database is on CMLLHRBOT');
  assert.ok(setup.rows.find(row=>row.username==='viratsingh').site.includes(majri.name.split(' ')[0]),'the RHR\'s region holds Majri');

  // 26 Dec 2026: the automatic Employee Status (employee-status.mjs) is read for everybody at once, site by site; its statements must run on PostgreSQL.
  {
    const {loadEmployeeStatuses}=await import('./employee-status.mjs'),back=n=>addDays(today,-n);
    // A site of its own (nothing else of this check has machines, locked days or trip cards there), and an office.
    const mine=id(9901),office=id(9902),sites=[{id:mine,code:'WCL-STATUS',name:'Status Check Mine',type:''},{id:office,code:'CMLL-CO',name:'An office',type:'Office'}];
    const one=(id,number,group,more={})=>({id,code:'CMPL'+number,number,group,joined:'',siteId:mine,aForm:'',...more});
    const people=[one('a','777','Other staff'),one('b','778','Other staff'),one('c','779','Other staff'),one('d','778','Other staff',{joined:back(10)}),one('e','778','Other staff',{siteId:office}),
      one('f','778','Drivers'),one('g','780','Other staff',{gone:true}),one('h','781','Other staff')];
    const read=async()=>loadEmployeeStatuses(pool,{people,sites,today});
    assert.equal((await read()).get('a').status,'Not known','no attendance of the site yet');
    await pool.query("INSERT INTO hr_dat_machines(machine_key,site_id,machine_no) VALUES('status-check-1',$1,901)",[mine]);
    // The machine recorded somebody every day for 100 days; 777 last punched 40 days ago, 778 never, 779 yesterday (as 0779); 781 has a locked P 35 days ago.
    await pool.query(`INSERT INTO hr_dat_punches(device_serial,biometric_id,punched_at) SELECT 'status-check-1','900',($1::date-n)+time '08:00' FROM generate_series(1,100) n`,[today]);
    await pool.query(`INSERT INTO hr_dat_punches(device_serial,biometric_id,punched_at) VALUES('status-check-1','777',$1::date+time '08:00'),('status-check-1','0779',$2::date+time '08:00')`,[back(40),back(1)]);
    await pool.query(`INSERT INTO hr_dat_final(site_id,day,person_key,employee_code,status) VALUES($1,$2::date,'status-check','CMLL0781','P'),($1,$3::date,'status-check','CMLL0781','A')`,[mine,back(35),back(34)]);
    let got=await read();
    assert.deepEqual([got.get('a').status,got.get('a').absent,got.get('a').lastPresent],['Leave',39,back(40)]);
    assert.deepEqual([got.get('b').status,got.get('b').absent],['Inactive',100]);
    assert.equal(got.get('c').status,'Working');
    assert.equal(got.get('d').status,'Working','only the days since joining are looked at');
    assert.equal(got.get('e').status,'Working','office staff are not judged');
    assert.deepEqual([got.get('h').status,got.get('h').absent,got.get('h').lastPresent],['Leave',34,back(35)],'the locked Final Report counts as a day at work');
    assert.equal(got.has('g'),false,'a person who left has no status');
    // A driver is judged by the saved trip card days only: the machine's days say nothing of him.
    assert.equal(got.get('f').status,'Not known');
    await pool.query(`INSERT INTO hr_trip_card_days(site,day,rows,duties,saved_by) SELECT $1,$2::date-n,CASE WHEN n=35 THEN '[{"caliberCode":"CMLL0778","status":"Present"},{"caliberCode":"CMLL0779","status":"Absent"}]'::jsonb ELSE '[{"caliberCode":"CMLL5","status":"Present"}]'::jsonb END,1,'test' FROM generate_series(1,40) n`,['Status Check Mine',today]);
    got=await read();
    assert.deepEqual([got.get('f').status,got.get('f').absent,got.get('f').lastPresent],['Leave',34,back(35)]);
    assert.equal(got.get('b').absent,100,'a trip card duty is not a day at work for other staff');
    await pool.query("DELETE FROM hr_trip_card_days WHERE saved_by='test'");await pool.query("DELETE FROM hr_dat_final WHERE person_key='status-check'");
    await pool.query("DELETE FROM hr_dat_punches WHERE device_serial='status-check-1'");await pool.query("DELETE FROM hr_dat_machines WHERE machine_key='status-check-1'");
    // The form asks the Dashboard's one reading; the lists of Serial No. 1 carry the same.
    assert.ok(['Working','Not known'].includes((await service.personForm(editor,new URLSearchParams({person:naresh,status:'1'}))).status));
  }

  const audit=(await pool.query("SELECT action,count(*)::int AS n FROM hr_audit WHERE kind='licenceUpdates' GROUP BY 1")).rows;
  assert.deepEqual(Object.fromEntries(audit.map(row=>[row.action,row.n])),{LICENCE_UPDATE_KEPT:11,LICENCE_UPDATE_OTP_REQUEST:9,LICENCE_UPDATED:5,LICENCE_UPDATE_OTP_ACCEPTED:4,LICENCE_UPDATE_CANCELLED:3,LICENCE_UPDATE_REMOVED:5});

  {
  // Checked with the transport department (licence-verify.mjs), with a stand-in service. While no service is set there is no check at all.
  assert.equal((await view(admin)).verify,undefined);
  assert.equal((await view(admin,ramesh)).verify,undefined);
  await assert.rejects(act(admin,{action:'check',person:ramesh}),{status:409});
  await line(105,majri,'Vinay Check',{employeeId:'CMPL105',status:'ACTIVE',designation:'Volvo Driver',sources:sources([['DL NUMBER','MH34 CHK5'],['DL VALID UPTO',day(addDays(today,200))],['DATE OF BIRTH','12-07-1984']])});
  const asked=[];
  const checked=createDashboard(pool,{now,licenceCheck:{config:verifyConfig({DL_VERIFY_URL:'https://stand.in/dl',DL_VERIFY_KEY:'k',DL_VERIFY_RATE:'3'}),ask:async(url,init)=>{const sent=JSON.parse(init.body);asked.push(sent);
    return sent.id_number==='MH34CHK5'?Response.json({data:{name:'VINAY CHECK',doe:addDays(today,200),vehicle_classes:['TRANS','LMV'],current_status:'ACTIVE',address:'never kept'}}):Response.json({message:'No record found'},{status:422});}}});
  const cview=(profile,person)=>checked.licenceUpdates(profile,new URLSearchParams(person?{person}:{})),cact=(profile,input)=>checked.licenceUpdateAction(profile,input);
  const vinay=id(105),box=await cview(majriHr,vinay);
  assert.deepEqual(box.verify,{enabled:true,rate:3,dob:true,last:null});
  const first=await cact(majriHr,{action:'check',person:vinay});
  assert.deepEqual([first.tone,first.word,first.till,first.classes,first.charged,first.by],['good','Verified',addDays(today,200),'TRANS, LMV',true,'Majri HR']);
  assert.deepEqual(asked,[{id_number:'MH34CHK5',dob:'1984-07-12'}]);
  const second=await cact(admin,{action:'check',person:vinay});
  assert.deepEqual([second.word,second.reused,second.charged,asked.length],['Verified',true,false,1]);
  await assert.rejects(cact(noMenu,{action:'check',person:vinay}),{status:403});
  await assert.rejects(cact(majriHr,{action:'check',person:mohan}),{status:403});
  // No date of birth on record: not asked, not kept. Ticked together: the one that cannot be checked is named and the rest go on.
  const many=await cact(admin,{action:'checkMany',people:[vinay,sunil,id(999)]});
  assert.deepEqual(many.results.map(one=>[one.person,one.word||'',Boolean(one.error)]),[[vinay,'Verified',false],[sunil,'No date of birth on record',false],[id(999),'',true]]);
  assert.equal(asked.length,1);
  await assert.rejects(cact(admin,{action:'checkMany',people:Array.from({length:61},(_,n)=>'p'+n)}),/At most 60/);
  // The lists: the last check of each person of the login's sites.
  const marks=await cview(majriHr);
  assert.deepEqual([marks.verify,Object.keys(marks.checks),marks.checks[vinay].word],[{enabled:true,rate:3,max:60},[vinay],'Verified']);
  const kept=(await pool.query('SELECT * FROM hr_licence_checks')).rows;
  assert.equal(kept.length,1);
  assert.deepEqual([kept[0].dl_key,kept[0].found,kept[0].name_match,kept[0].holder_name,kept[0].till,kept[0].classes],['MH34CHK5',true,true,'',addDays(today,200),'TRANS, LMV']);
  assert.ok(!JSON.stringify(kept).includes('never kept')&&!JSON.stringify(kept.map(({id:_,...rest})=>rest)).includes('1984'));
  assert.equal((await pool.query("SELECT count(*)::int AS n FROM hr_audit WHERE kind='licenceUpdates' AND action='LICENCE_CHECKED'")).rows[0].n,1);
  // A check changes nothing on record, and the RHR's OTP message says what it found for the date being sent.
  assert.equal((await cview(admin,vinay)).person.dlTill,addDays(today,200));
  clock+=120_000;
  const asking=await cact(majriHr,{action:'request',person:vinay,dlNo:'MH34 CHK5',dlTill:renewed});
  assert.ok(asking.batch?.id,asking.notSent||'the OTP was asked');
  const told=(await pool.query('SELECT message FROM hr_telegram_outbox WHERE event_key=$1',['licence-update-otp:'+asking.batch.id])).rows[0].message;
  assert.match(told,/New: MH34 CHK5, valid upto [0-9-]+\n   Checked with transport dept\.: ⚠️ Date differs · Transport department: valid upto /);

  // Checked on Parivahan by hand (owner, 23 Dec 2026, "Yes, build it"): works while no paid service is set; the screenshot is the proof.
  await line(106,majri,'Pawan Heavy',{employeeId:'CMPL106',status:'ACTIVE',designation:'Tipper Driver',sources:sources([['DL NUMBER','MH34 HVY6'],['DL VALID UPTO',day(addDays(today,300))],['DATE OF BIRTH','03-02-1990']])});
  const hand=createDashboard(pool,{now}),hview=(profile,params)=>hand.licenceUpdates(profile,new URLSearchParams(params)),hact=(profile,input)=>hand.licenceUpdateAction(profile,input);
  const png={name:'parivahan-answer.png',data:Buffer.concat([Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]),Buffer.alloc(40,7)]).toString('base64')};
  const pawan=id(106),pbox=await hview(majriHr,{person:pawan});
  assert.deepEqual([pbox.verify,pbox.parivahan.dob,pbox.parivahan.transport,pbox.parivahan.last,pbox.parivahan.url],[undefined,'1990-02-03',true,null,'https://sarathi.parivahan.gov.in/sarathiservice/stateSelection.do']);
  const typed={action:'parivahan',person:pawan,found:true,name:'PAWAN HEAVY',status:'Active',till:addDays(today,300),tillTransport:addDays(today,300),classes:['HMV / HGMV','TRANS'],file:png};
  await assert.rejects(hact(majriHr,{...typed,file:null}),/screenshot/);
  await assert.rejects(hact(majriHr,{...typed,file:{name:'a.txt',data:Buffer.from('not a picture').toString('base64')}}),/PNG, JPEG or PDF/);
  await assert.rejects(hact(majriHr,{...typed,classes:[]}),/Tick the vehicle classes/);
  await assert.rejects(hact(majriHr,{...typed,till:'',tillTransport:''}),/valid upto/);
  await assert.rejects(hact(majriHr,{...typed,person:sunil}),/date of birth/);
  await assert.rejects(hact(noMenu,typed),{status:403});
  await assert.rejects(hact(majriHr,{...typed,person:mohan}),{status:403});
  const good=await hact(majriHr,typed);
  assert.deepEqual([good.word,good.source,good.problem,Boolean(good.shot),good.by],['Verified','PARIVAHAN',false,true,'Majri HR']);
  assert.equal((await pool.query("SELECT count(*)::int AS n FROM hr_telegram_outbox WHERE event_key LIKE 'licence-check:%'")).rows[0].n,0,'nobody is told of a licence that agrees');
  const shot=await hview(majriHr,{shot:good.shot});
  assert.deepEqual([shot.mime,shot.name,shot.data],['image/png','parivahan-answer.png',png.data]);
  await assert.rejects(hview(noMenu,{shot:good.shot}),{status:403});
  // A heavy-vehicle driver whose licence has no transport class: the site's PM and the RHR are told, never whoever recorded it.
  clock+=1000;
  const bad=await hact(rhr,{...typed,classes:['LMV'],tillTransport:''});
  assert.deepEqual([bad.word,bad.problem],['No transport class',true]);
  const sent=(await pool.query("SELECT actor,message,bot FROM hr_telegram_outbox WHERE event_key=$1",['licence-check:'+bad.checkId])).rows;
  assert.ok(!sent.some(row=>row.actor==='viratsingh'),'not to whoever recorded it');
  clock+=1000;
  const again=await hact(majriHr,{...typed,classes:['LMV'],tillTransport:''});
  const told2=(await pool.query("SELECT actor,message,bot FROM hr_telegram_outbox WHERE event_key=$1",['licence-check:'+again.checkId])).rows;
  assert.ok(told2.some(row=>row.actor==='viratsingh'&&row.bot==='mt'&&/Licence checked on Parivahan: No transport class/.test(row.message)&&/CMPL106 · Pawan Heavy/.test(row.message)),JSON.stringify(told2));
  assert.ok(!told2.some(row=>row.actor==='majri.hr'));
  // The lists and the check list: the last check, with its source; the date of birth is never kept with a check.
  const pmarks=await hview(majriHr,{});
  assert.deepEqual([pmarks.parivahan,pmarks.checks[pawan].word,pmarks.checks[pawan].source,pmarks.verify],[true,'No transport class','PARIVAHAN',undefined]);
  const plist=await hview(majriHr,{parivahan:'1'});
  const prow=plist.rows.find(row=>row.id===pawan),srow=plist.rows.find(row=>row.code==='CMPL102');
  assert.deepEqual([prow.due,prow.heavy,prow.last.word,prow.last.source],[false,true,'No transport class','PARIVAHAN']);
  assert.deepEqual([srow.due,srow.dob],[true,false]);
  assert.ok(plist.rows.every(row=>!/1990|1984/.test(JSON.stringify(row))),'no date of birth in the list');
  assert.ok(plist.rows.findIndex(row=>row.due)<plist.rows.findIndex(row=>!row.due),'due first');
  assert.ok(!plist.rows.some(row=>row.code==='CMLL0202'||row.code==='CMPL202'),'only the login\'s sites');
  assert.equal(plist.count.problem,1);
  const handRows=(await pool.query("SELECT * FROM hr_licence_checks WHERE source='PARIVAHAN'")).rows;
  assert.equal(handRows.length,3);
  assert.ok(handRows.every(row=>row.shot_id)&&!JSON.stringify(handRows).includes('1990'));
  // The signed consent of a driver already in Employee Master (owner, 23 Dec 2026): kept by employee number, the old one REPLACED.
  const before=await hview(majriHr,{consents:'1'});
  assert.ok(before.drivers.includes(pawan)&&!before.consents[pawan]);
  await assert.rejects(hact(majriHr,{action:'consent',person:pawan,signed:addDays(today,1),file:png}),/cannot be after today/);
  await assert.rejects(hact(majriHr,{action:'consent',person:pawan,signed:today}),/Add the signed consent form/);
  await assert.rejects(hact(majriHr,{action:'consent',person:pawan,signed:today,file:{name:'x.txt',data:Buffer.from('hello').toString('base64')}}),/must be a PNG, JPEG or PDF/);
  await hact(majriHr,{action:'consent',person:pawan,signed:addDays(today,-3),file:{...png,name:'old.png'}});
  const given=await hact(majriHr,{action:'consent',person:pawan,signed:today,file:{...png,name:'consent.png'}});
  assert.deepEqual([given.consent.source,given.consent.signed,given.consent.by],['UPLOAD',today,'Majri HR']);
  const after=await hview(majriHr,{consents:'1'});
  assert.equal(after.consents[pawan].signed,today);
  assert.equal((await hview(majriHr,{consent:pawan})).name,'consent.png');
  assert.deepEqual((await pool.query("SELECT status FROM hr_licence_consents ORDER BY uploaded_at,status")).rows.map(row=>row.status).sort(),['ACTIVE','REPLACED']);
  assert.ok((await hview(majriHr,{parivahan:'1'})).rows.find(row=>row.id===pawan).consent);
  assert.equal((await pool.query("SELECT count(*)::int AS n FROM hr_audit WHERE action='LICENCE_CONSENT'")).rows[0].n,2);
  // Checked on Parivahan within 6 months: the paid service is not asked for that licence.
  const paidAsked=[],paidNow=createDashboard(pool,{now,licenceCheck:{config:verifyConfig({DL_VERIFY_URL:'https://stand.in/dl',DL_VERIFY_KEY:'k'}),ask:async(url,init)=>{paidAsked.push(init.body);return Response.json({});}}});
  const paid=await paidNow.licenceUpdateAction(majriHr,{action:'check',person:pawan});
  assert.deepEqual([paid.reused,paid.charged,paid.source,paidAsked.length],[true,false,'PARIVAHAN',0]);
  // The RHR's OTP message says what Parivahan showed.
  clock+=120_000;
  const renewal=await hact(majriHr,{action:'request',person:pawan,dlNo:'MH34 HVY6',dlTill:addDays(today,900)});
  const said=(await pool.query('SELECT message FROM hr_telegram_outbox WHERE event_key=$1',['licence-update-otp:'+renewal.batch.id])).rows[0].message;
  assert.match(said,/   Checked on Parivahan: ⚠️ Date differs · .*\(by Majri HR, \d\d-\d\d-\d{4}\)/);
  }
}

// CI runs this only against its disposable PostgreSQL service, never production.
test('a new DL number is saved in the Employee Master only after the RHR\'s OTP',{skip:process.env.HR_QUERY_TEST_DATABASE!=='true',timeout:120000},async()=>{
  assert.equal(process.env.PGDATABASE,'hr_query_test');
  const {default:pg}=await import('pg');
  const setup=new pg.Pool({max:1});
  await setup.query('DROP SCHEMA IF EXISTS licence_update_test CASCADE; CREATE SCHEMA licence_update_test');await setup.end();
  const pool=new pg.Pool({max:5,statement_timeout:5000,query_timeout:6000,options:'-c search_path=licence_update_test'});
  try{await licenceUpdateScenario(pool);}finally{await pool.end();}
});
