// The employee's form on the HR Analytics person card (person-form.mjs). Every person and number below is made up.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {cleanPersonField,mayEditPerson,personFormValues,createPersonForm,personFormRhr,personOtpMessages,PERSON_FORM_FIELDS,PERSON_OTP_SOURCE,PERSON_OTP_TRIES} from './person-form.mjs';
import {SCREEN_SOURCES} from './driver-master.mjs';
import {routeNeed} from './user-access-catalog.mjs';

const hr={actor:'hr1',name:'HR One',permissions:{site:'Majri OC',hrDesktopAccess:['Dashboard','Employee Master','Master Configuration']}};

test('each box is kept one way, and what cannot be right is refused',()=>{
  assert.equal(cleanPersonField('uan','1002 0030 0400'),'100200300400');
  assert.throws(()=>cleanPersonField('uan','12345'),/12 digits/);
  assert.equal(cleanPersonField('pan','abcps1234k'),'ABCPS1234K');
  assert.throws(()=>cleanPersonField('pan','ABC1234567'),/PAN/);
  assert.equal(cleanPersonField('ifscCode','sbin0001234'),'SBIN0001234');
  assert.throws(()=>cleanPersonField('ifscCode','SBIN1001234'),/IFSC/);
  assert.equal(cleanPersonField('accountNo','30123 456789'),'30123456789');
  assert.throws(()=>cleanPersonField('accountNo','1234'),/9 to 18 digits/);
  assert.equal(cleanPersonField('vtcTill','2027-06-30','2026-12-21'),'2027-06-30');
  assert.throws(()=>cleanPersonField('vtcTill','2027-02-30','2026-12-21'),/VTC valid upto/);
  assert.throws(()=>cleanPersonField('vtcTill','2060-01-01','2026-12-21'),/25 years/);
  assert.equal(cleanPersonField('refType','employee'),'Employee');
  assert.throws(()=>cleanPersonField('refType','Friend'),/list/);
  assert.equal(cleanPersonField('designation','  TIPPER   DRIVER '),'TIPPER DRIVER');
  assert.throws(()=>cleanPersonField('refName','—'),/reference name/);
  // Added 21 Dec 2026: department, employee category, working hours (the Working Hour Master's hours only), resident.
  assert.equal(cleanPersonField('department','  Production '),'Production');
  assert.throws(()=>cleanPersonField('department','P'),/department/);
  assert.equal(cleanPersonField('category','Driver'),'Driver');
  assert.equal(cleanPersonField('workingHours','12 hrs','',[8,12]),'12 hours');
  assert.throws(()=>cleanPersonField('workingHours','10','',[8,12]),/Working Hours must be/);
  assert.equal(cleanPersonField('resident','local'),'LOCAL');
  assert.equal(cleanPersonField('resident','non-local'),'Non-local');
  assert.throws(()=>cleanPersonField('resident','Village'),/CAMP, LOCAL or Non-local/);
});

test('only a login that may edit Employee Master opens the form, and User Access governs it as Edit',()=>{
  assert.equal(mayEditPerson(hr),true);
  assert.equal(mayEditPerson({...hr,permissions:{hrDesktopAccess:['Dashboard']}}),false);
  assert.equal(mayEditPerson({...hr,assignedRole:'PM'}),false);
  const key='Employee Master › Employee Master';
  assert.deepEqual(routeNeed('GET','/api/person-form',{}).need,'edit','reading it shows numbers, so it needs Edit too');
  const cells=need=>({[routeNeed('GET','/api/person-form',{}).keys[0]]:{lv:need,del:false,exp:true,imp:false}});
  assert.equal(mayEditPerson({...hr,userAccess:{role:'r',cells:cells(1)}}),false,key+' View only');
  assert.equal(mayEditPerson({...hr,userAccess:{role:'r',cells:cells(2)}}),true);
});

const line={id:'l1',version:3,data:{employeeId:'CMLL90011',designation:'TIPPER DRIVER',accountNo:'',sourceOverrides:{PANNO:'ABCPS1234K'},
  sources:[{fields:[['UAN NO','100200300400'],['Bank Name','State Bank'],['IFSC Code','SBIN0001234'],['Account No','30123456789'],['VTC DATE TO','30-06-2027'],['Referred By','R Sharma']]}]}};

test('the boxes read the joining form first, then an Edit of the line, then the workbook, as the Employee Master does',()=>{
  const {values,keys}=personFormValues(line,null);
  assert.deepEqual(values,{designation:'TIPPER DRIVER',department:'',category:'',workingHours:'',resident:'',uan:'100200300400',pan:'ABCPS1234K',bankName:'State Bank',ifscCode:'SBIN0001234',branch:'',accountNo:'30123456789',
    vtcNo:'',vtcTill:'2027-06-30',refType:'',refName:'R Sharma'});
  // Written under the column the workbook already uses; a box the workbook never had goes under the tab's own column.
  assert.equal(keys.uan,'UANNO');assert.equal(keys.vtcTill,'VTCDATETO');assert.equal(keys.refName,'REFERREDBY');assert.equal(keys.vtcNo,'VTCERTIFICATENO');assert.equal(keys.pan,'PANNO');
  const form={id:'f1',version:2,data:{designationTitle:'',officeData:{'Designation *':'DOZER OPERATOR','UAN':'999900001111','New Account No':'555566667777','Bank Account No':'1'}}};
  const both=personFormValues(line,form).values;
  assert.equal(both.designation,'DOZER OPERATOR');assert.equal(both.uan,'999900001111');assert.equal(both.accountNo,'555566667777');
  assert.equal(both.bankName,'State Bank','a blank of the form never hides the line');
  // The new boxes: the line's own fields, hours as the master names them, Resident from the workbook column.
  const posted={...line,data:{...line.data,department:'PRODUCTION',category:'SKILLED',workingHours:'12',sources:[{fields:[['Resident','local']]}]}};
  const more=personFormValues(posted,null);
  assert.deepEqual([more.values.department,more.values.category,more.values.workingHours,more.values.resident],['PRODUCTION','SKILLED','12 hours','LOCAL']);
  assert.equal(more.keys.resident,'RESIDENT');
  const joinedForm={id:'f1',version:2,department:'Driver',data:{category:'Driver',officeData:{'Department *':'Old name','Working Hours *':'8 hours','Resident':'CAMP'}}};
  const j=personFormValues(posted,joinedForm).values;
  assert.deepEqual([j.department,j.category,j.workingHours,j.resident],['Driver','Driver','8 hours','CAMP'],'the joining form first, its department by the master\'s name');
});

/* A stand-in database: the two tables of the waiting list, the Employee Master lines and what was written. */
function fake({form=null}={}){
  const audits=[],updates=[],joined=[],sent=[],requests=[],batches=[];let clock=Date.parse('2026-12-21T06:00:00Z');
  const lines={l1:{...line,version:line.version},l2:{id:'l2',version:1,data:{employeeId:'CMLL90012',designation:'HELPER',sources:[]}},l3:{id:'l3',version:1,data:{employeeId:'CMLL90013',designation:'DUMPER OPERATOR',sources:[]}}};
  const waiting=row=>row.status==='WAITING',has=(list,id)=>list.map(String).includes(String(id));
  const query=async(sql,params=[])=>{
    const q=sql.replace(/\s+/g,' ').trim();
    if(q.includes("kind='sites'"))return {rows:[{id:'s1'},{id:'s3'}]};
    if(q.includes('FROM hr_employee_master_register'))return {rows:lines[params[0]]?[lines[params[0]]]:[]};
    if(q.includes('FROM hr_records e'))return {rows:form?[form]:[]};
    if(q.startsWith('UPDATE hr_employee_master_register')){const patch=JSON.parse(params[1]),one=lines[params[0]];updates.push(patch);one.data={...one.data,...patch};one.version++;return {rowCount:1};}
    if(q.includes('INSERT INTO hr_audit')){const fixed=/VALUES\(\$1,'([A-Z_]+)'/.exec(q);audits.push(fixed?{action:fixed[1],detail:params[2]}:{action:params[1],detail:params[4]});return {rowCount:1};}
    if(q.startsWith('INSERT INTO hr_person_form_requests')){const [id,person_key,person_id,employee_code,employee_name,site_id,site_code,site_name,changes,requested_by,requested_name,requested_at]=params;
      requests.push({id,person_key,person_id,employee_code,employee_name,site_id,site_code,site_name,changes:JSON.parse(changes),requested_by,requested_name,requested_at,status:'WAITING',batch_id:null,note:''});return {rowCount:1};}
    if(q.startsWith('INSERT INTO hr_person_form_batches')){const [id,rhr,otp_hash,people,expires_at,requested_by,requested_name,requested_at]=params;
      batches.push({id,rhr:JSON.parse(rhr),otp_hash,people,expires_at,requested_by,requested_name,requested_at,wrong:0,status:'PENDING'});return {rowCount:1};}
    if(q.startsWith("SELECT * FROM hr_person_form_requests WHERE status='WAITING'"))return {rows:requests.filter(waiting)};
    if(q.startsWith('SELECT * FROM hr_person_form_requests WHERE person_key=$1'))return {rows:requests.filter(row=>waiting(row)&&row.person_key===params[0]).slice(-1)};
    if(q.startsWith('SELECT * FROM hr_person_form_requests WHERE id=ANY'))return {rows:requests.filter(row=>waiting(row)&&has(params[0],row.id))};
    if(q.startsWith('SELECT * FROM hr_person_form_requests WHERE batch_id=$1'))return {rows:requests.filter(row=>waiting(row)&&row.batch_id===params[0])};
    if(q.startsWith('SELECT * FROM hr_person_form_requests WHERE id=$1'))return {rows:requests.filter(row=>row.id===params[0])};
    if(q.startsWith("SELECT * FROM hr_person_form_batches WHERE status='PENDING'"))return {rows:batches.filter(row=>row.status==='PENDING'&&row.expires_at>params[0])};
    if(q.startsWith('SELECT requested_at FROM hr_person_form_batches'))return {rows:batches.filter(row=>row.requested_by===params[0]).slice(-1)};
    if(q.startsWith('SELECT * FROM hr_person_form_batches WHERE id=$1'))return {rows:batches.filter(row=>row.id===params[0])};
    if(q.startsWith("UPDATE hr_person_form_requests SET status='REPLACED'")){for(const row of requests)if(waiting(row)&&row.person_key===params[0]){row.status='REPLACED';row.batch_id=null;}return {};}
    if(q.startsWith('UPDATE hr_person_form_requests SET batch_id=NULL WHERE batch_id=ANY')){for(const row of requests)if(waiting(row)&&has(params[0],row.batch_id))row.batch_id=null;return {};}
    if(q.startsWith('UPDATE hr_person_form_requests SET batch_id=NULL WHERE batch_id=$1')){for(const row of requests)if(waiting(row)&&row.batch_id===params[0])row.batch_id=null;return {};}
    if(q.startsWith('UPDATE hr_person_form_requests SET batch_id=NULL,note=$2')){const row=requests.find(one=>one.id===params[0]);row.batch_id=null;row.note=params[1];return {};}
    if(q.startsWith("UPDATE hr_person_form_requests SET batch_id=$1,note=''")){for(const row of requests)if(has(params[1],row.id)){row.batch_id=params[0];row.note='';}return {};}
    if(q.startsWith("UPDATE hr_person_form_requests SET status='SAVED'")){requests.find(one=>one.id===params[0]).status='SAVED';return {};}
    if(q.startsWith("UPDATE hr_person_form_requests SET status='REMOVED'")){const row=requests.find(one=>one.id===params[0]);row.status='REMOVED';row.batch_id=null;return {};}
    if(q.startsWith("UPDATE hr_person_form_batches SET status='REPLACED'")){for(const row of batches)if(row.status==='PENDING'&&has(params[0],row.id)){row.status='REPLACED';row.otp_hash=null;}return {};}
    if(q.startsWith('UPDATE hr_person_form_batches SET wrong=$2')){const row=batches.find(one=>one.id===params[0]);row.wrong=params[1];row.status=params[2];if(params[3])row.otp_hash=null;return {};}
    if(q.startsWith("UPDATE hr_person_form_batches SET status='APPROVED'")){const row=batches.find(one=>one.id===params[0]);row.status='APPROVED';row.otp_hash=null;return {};}
    if(q.startsWith("UPDATE hr_person_form_batches SET status='CANCELLED'")){const row=batches.find(one=>one.id===params[0]);row.status='CANCELLED';row.otp_hash=null;return {};}
    if(/^UPDATE|^INSERT|^SELECT \*/.test(q))throw new Error('The stand-in database does not know: '+q.slice(0,90));
    return {rows:[]};
  };
  const pool={query,connect:async()=>({query,release(){}})};
  const person={id:'l1',joinedId:form?'f1':'',source:'register',siteId:'s1',site:'Majri OC',code:'CMLL90011',name:'SAMPLE DRIVER',gone:false};
  const helper={id:'l2',joinedId:'',source:'register',siteId:'s1',site:'Majri OC',code:'CMLL90012',name:'SAMPLE HELPER',gone:false};
  const jayant={id:'l3',joinedId:'',source:'register',siteId:'s3',site:'Jayant OB',code:'CMLL90013',name:'SAMPLE OPERATOR',gone:false};
  let forgot=0;
  const service=createPersonForm(pool,{now:()=>clock,people:async()=>({sites:[{id:'s1',code:'WCL-MAJRI',name:'Majri OC'},{id:'s3',code:'NCL-JAYANT',name:'Jayant OB'}],byId:new Map([['l1',person],['l2',helper],['l3',jayant]])}),saved:()=>{forgot++;},
    writeJoined:async(db,profile,id,v,office)=>{joined.push({id,v,office});},notify:async(db,key,usernames,message)=>{sent.push({key,usernames,message});}});
  const otpOf=batch=>/OTP: (\d{6})/.exec(sent.filter(one=>one.key.startsWith('person-form-otp:'+batch)).map(one=>one.message).join('\n'))[1];
  return {service,audits,updates,joined,sent,requests,batches,lines,person,otpOf,forgot:()=>forgot,later:ms=>{clock+=ms;}};
}
const get=id=>new URLSearchParams({person:id});
const list=service=>service.personForm(hr,new URLSearchParams({waiting:'1'}));
const virat={...hr,actor:'viratsingh',name:'Virat Singh'},other={...hr,actor:'someone',name:'Someone'};

test('the RHR of the region gets the OTP: WCL Virat Singh, NCL Vinod Pinjarkar, a site of no region both',()=>{
  assert.deepEqual(personFormRhr('WCL-MAJRI').map(r=>r.username),['viratsingh']);
  assert.deepEqual(personFormRhr('NCL-JAYANT').map(r=>r.username),['vinodpinjarkar']);
  assert.equal(personFormRhr('CMLL-CO').length>=2,true);
  assert.ok(SCREEN_SOURCES.includes(PERSON_OTP_SOURCE),'a save after the OTP is a save on a screen for Updated in software');
});

test('an Excel person: nothing is written before the OTP; the RHR sees last 4 only; the right OTP saves the changed boxes',async()=>{
  const {service,audits,updates,sent,otpOf,forgot}=fake();
  const view=await service.personForm(hr,get('l1'));
  assert.equal(view.person.source,'Imported from Excel');assert.equal(view.line,3);assert.equal(view.values.uan,'100200300400');assert.deepEqual(view.rhr,['Virat Singh']);assert.equal(view.waiting,null);
  const kept=await service.personFormSave(hr,{person:'l1',line:3,form:null,send:true,fields:{...view.values,designation:'VOLVO DRIVER',accountNo:'40123456780',pan:'abcps9999k',vtcNo:'VT/26/0412',vtcTill:'2028-01-31',refType:'Employee'}});
  assert.deepEqual(kept.fields,['Designation','PAN','Account no.','VT certificate no.','VTC valid upto','Reference type']);
  assert.equal(kept.waiting,true);assert.deepEqual(kept.batch.sentTo,['Virat Singh']);assert.equal(kept.batch.count,1);
  assert.equal(updates.length,0,'nothing in the Employee Master yet');assert.equal(forgot(),0);
  // Telegram: to the RHR of WCL, with the numbers by their last 4 characters.
  assert.deepEqual(sent[0].usernames,['viratsingh']);
  assert.match(sent[0].message,/1\. CMLL90011 · SAMPLE DRIVER · Majri OB/);
  assert.match(sent[0].message,/Designation: TIPPER DRIVER → VOLVO DRIVER/);assert.match(sent[0].message,/Account no\.: ••••6789 → ••••6780/);assert.match(sent[0].message,/PAN: ••••234K → ••••999K/);
  assert.match(sent[0].message,/VTC valid upto: 30-06-2027 → 31-01-2028/);
  assert.ok(!sent[0].message.includes('40123456780')&&!sent[0].message.includes('ABCPS9999K'));
  // The form now shows the change as waiting, with its OTP out.
  const shown=await service.personForm(hr,get('l1'));
  assert.equal(shown.waiting.values.designation,'VOLVO DRIVER');assert.equal(shown.waiting.batch.id,kept.batch.id);assert.equal(shown.values.designation,'TIPPER DRIVER');
  // A wrong OTP stays counted; somebody else cannot enter it; the RHR or the asker can.
  const right=otpOf(kept.batch.id),wrong=right==='000000'?'111111':'000000';
  await assert.rejects(service.personFormSave(hr,{action:'verify',batch:kept.batch.id,otp:wrong}),new RegExp(`Wrong OTP. ${PERSON_OTP_TRIES-1} attempts left`));
  await assert.rejects(service.personFormSave(other,{action:'verify',batch:kept.batch.id,otp:right}),/Only the person who asked, or the RHR/);
  const out=await service.personFormSave(virat,{action:'verify',batch:kept.batch.id,otp:right});
  assert.deepEqual(out,{saved:[{code:'CMLL90011',name:'SAMPLE DRIVER'}],refused:[]});
  assert.deepEqual(updates[0],{designation:'VOLVO DRIVER',accountNo:'40123456780',sourceOverrides:{PANNO:'ABCPS9999K',VTCERTIFICATENO:'VT/26/0412',VTCDATETO:'31-01-2028',REFERENCETYPE:'Employee'}});
  assert.equal(audits.find(one=>one.action==='UPDATE').detail.source,PERSON_OTP_SOURCE);
  const told=audits.find(one=>one.action==='PERSON_FORM_SAVED').detail;
  assert.deepEqual(told.changes.designation,{from:'TIPPER DRIVER',to:'VOLVO DRIVER'});assert.equal(told.requestedBy,'hr1');assert.deepEqual(told.rhr,['viratsingh']);
  assert.deepEqual(audits.map(one=>one.action),['PERSON_FORM_KEPT','PERSON_FORM_OTP_REQUEST','UPDATE','PERSON_FORM_SAVED','PERSON_FORM_OTP_ACCEPTED']);
  assert.ok(!JSON.stringify(audits).includes('40123456780')&&!JSON.stringify(audits).includes('ABCPS9999K'));
  assert.equal(forgot(),1,'the Dashboard reads the people again');
  await assert.rejects(service.personFormSave(hr,{action:'verify',batch:kept.batch.id,otp:right}),/already used/);
  assert.equal((await service.personForm(hr,get('l1'))).waiting,null);
});

test('bulk: changes are kept, ticked and sent as one list for each RHR; one changed meanwhile is named and the rest are saved',async()=>{
  const {service,updates,sent,lines,otpOf,later,batches}=fake();
  const keep=(person,fields)=>service.personFormSave(hr,{person,line:lines[person].version,form:null,fields});
  const a=await keep('l1',{branch:'CHANDRAPUR MAIN'}),b=await keep('l2',{uan:'100200300499'}),c=await keep('l3',{refType:'Walk-in',refName:'Self'});
  assert.equal(sent.length,0,'kept only: no OTP is asked');
  let now=await list(service);
  assert.deepEqual(now.rows.map(row=>[row.code,row.rhr.join(),row.fields.join(),row.batch]),[['CMLL90011','Virat Singh','Branch',null],['CMLL90012','Virat Singh','UAN',null],['CMLL90013','Vinod Pinjarkar','Reference type,Reference name',null]]);
  // A second change of the same employee replaces the first.
  const a2=await keep('l1',{branch:'CHANDRAPUR CITY'});
  assert.equal((await list(service)).rows.length,3);
  const out=await service.personFormSave(hr,{action:'send',ids:[a.id,a2.id,b.id,c.id]});
  assert.deepEqual(out.batches.map(one=>[one.sentTo.join(),one.count]),[['Virat Singh',2],['Vinod Pinjarkar',1]]);
  assert.deepEqual(sent.map(one=>one.usernames.join()),['viratsingh','vinodpinjarkar']);
  assert.match(sent[0].message,/2 employees · asked by HR One/);assert.match(sent[0].message,/1\. CMLL90012 · SAMPLE HELPER/);assert.match(sent[0].message,/UAN: \(blank\) → ••••0499/);
  await assert.rejects(service.personFormSave(hr,{action:'send',ids:[b.id]}),/less than a minute ago/);
  now=await list(service);assert.equal(now.batches.length,2);assert.ok(now.rows.every(row=>row.batch));
  // The helper's UAN is entered elsewhere meanwhile: at the OTP that employee is named and stays; the other is saved.
  lines.l2.data={...lines.l2.data,sourceOverrides:{UAN:'999999999999'}};
  const wcl=out.batches[0],done=await service.personFormSave(hr,{action:'verify',batch:wcl.id,otp:otpOf(wcl.id)});
  assert.deepEqual(done.saved,[{code:'CMLL90011',name:'SAMPLE DRIVER'}]);
  assert.deepEqual(done.refused,[{code:'CMLL90012',name:'SAMPLE HELPER',reason:'UAN was changed meanwhile. Open the form and fill it again.'}]);
  assert.deepEqual(updates,[{branch:'CHANDRAPUR CITY'}]);
  now=await list(service);
  assert.deepEqual(now.rows.map(row=>[row.code,row.note,Boolean(row.batch)]),[['CMLL90012','UAN was changed meanwhile. Open the form and fill it again.',false],['CMLL90013','',true]]);
  // Cancel: the NCL OTP stops working, the change stays in the list; an expired OTP is refused; a change can be removed.
  const ncl=out.batches[1],otp=otpOf(ncl.id);
  assert.deepEqual(await service.personFormSave(hr,{action:'cancel',batch:ncl.id}),{cancelled:true});
  await assert.rejects(service.personFormSave(hr,{action:'verify',batch:ncl.id,otp}),/closed/);
  later(61_000);
  const again=(await service.personFormSave(hr,{action:'send',ids:[c.id]})).batches[0];
  later(16*60_000);
  await assert.rejects(service.personFormSave(hr,{action:'verify',batch:again.id,otp:otpOf(again.id)}),/expired/);
  assert.equal((await list(service)).rows.find(row=>row.code==='CMLL90013').batch,null);
  assert.deepEqual(await service.personFormSave(hr,{action:'remove',id:c.id}),{removed:true});
  assert.deepEqual((await list(service)).rows.map(row=>row.code),['CMLL90012']);
  assert.equal(batches.length,3);assert.equal(updates.length,1);
});

test('five wrong OTPs close the request; asked again within a minute the change still stays in the waiting list',async()=>{
  const {service,otpOf,updates,later}=fake();
  const kept=await service.personFormSave(hr,{person:'l2',line:1,form:null,send:true,fields:{uan:'100200300499'}});
  const right=otpOf(kept.batch.id),wrong=right==='000000'?'111111':'000000';
  for(let i=1;i<PERSON_OTP_TRIES;i++)await assert.rejects(service.personFormSave(hr,{action:'verify',batch:kept.batch.id,otp:wrong}),/Wrong OTP/);
  await assert.rejects(service.personFormSave(hr,{action:'verify',batch:kept.batch.id,otp:wrong}),/Too many wrong attempts/);
  await assert.rejects(service.personFormSave(hr,{action:'verify',batch:kept.batch.id,otp:right}),/closed/);
  const soon=await service.personFormSave(hr,{person:'l3',line:1,form:null,send:true,fields:{refName:'Self'}});
  assert.equal(soon.waiting,true);assert.match(soon.notSent,/less than a minute ago/);assert.equal(soon.batch,undefined);
  later(61_000);
  assert.equal((await service.personFormSave(hr,{action:'send',ids:[soon.id]})).batches[0].sentTo.join(),'Vinod Pinjarkar');
  assert.equal(updates.length,0);
});

test('refused: no change, a stale form, an emptied box, half a bank, another site, a login without Edit',async()=>{
  const {service,person,updates,requests}=fake();
  const view=await service.personForm(hr,get('l1')),save=(fields,more={})=>service.personFormSave(hr,{person:'l1',line:3,form:null,fields:{...view.values,...fields},...more});
  await assert.rejects(save({}),/Make a change/);
  await assert.rejects(save({uan:'100200300401'},{line:2}),/changed while the form was open/);
  await assert.rejects(save({uan:''}),/UAN cannot be emptied here/);
  await assert.rejects(save({uan:'12'}),/12 digits/);
  person.siteId='s2';
  await assert.rejects(save({uan:'100200300401'}),/not at a site assigned/);
  person.siteId='s1';person.gone=true;
  await assert.rejects(save({uan:'100200300401'}),/has left/);
  const noEdit={...hr,permissions:{hrDesktopAccess:['Dashboard']}};
  await assert.rejects(service.personForm(noEdit,get('l1')),/Edit on Employee Master/);
  await assert.rejects(service.personForm(noEdit,new URLSearchParams({waiting:'1'})),/Edit on Employee Master/);
  await assert.rejects(service.personFormSave(noEdit,{action:'send',ids:['00000000-0000-4000-8000-000000000001']}),/Edit on Employee Master/);
  await assert.rejects(service.personFormSave(hr,{action:'send',ids:[]}),/Tick the employees/);
  await assert.rejects(service.personFormSave(hr,{action:'nothing'}),/not known/);
  assert.equal(updates.length,0);assert.equal(requests.length,0);
  const empty=fake();
  empty.lines.l1.data={...empty.lines.l1.data,sources:[{fields:line.data.sources[0].fields.filter(([label])=>!/bank|ifsc|account/i.test(label))}]};
  const blank=await empty.service.personForm(hr,get('l1'));
  await assert.rejects(empty.service.personFormSave(hr,{person:'l1',line:3,form:null,fields:{...blank.values,accountNo:'40123456780'}}),/go together/);
});

test('a person with a joining form: after the OTP, saved on the form under its own headings, and on the line too',async()=>{
  const form={id:'f1',version:7,status:'ACTIVE',designation:'',data:{officeData:{'Designation *':'TIPPER DRIVER'}}};
  const {service,joined,updates,otpOf}=fake({form});
  const view=await service.personForm(hr,get('l1'));
  assert.equal(view.person.source,'Joining form');assert.equal(view.form,7);
  const kept=await service.personFormSave(hr,{person:'l1',line:3,form:7,send:true,fields:{...view.values,bankName:'Bank of India',ifscCode:'BKID0008765',accountNo:'876510110001234',refName:'R Sharma (CMLL4021)'}});
  assert.equal(joined.length,0);
  await service.personFormSave(hr,{action:'verify',batch:kept.batch.id,otp:otpOf(kept.batch.id)});
  assert.deepEqual(joined[0],{id:'f1',v:7,office:{'Bank Name':'Bank of India','IFSC Code':'BKID0008765','New Account No':'876510110001234','Reference Name':'R Sharma (CMLL4021)'}});
  assert.equal(updates[0].bankName,'Bank of India');assert.equal(updates[0].sourceOverrides.REFERREDBY,'R Sharma (CMLL4021)','under the column the workbook already uses');
  assert.ok(Object.values(PERSON_FORM_FIELDS).every(spec=>spec.office.length&&(spec.line||spec.source)));
});

test('department, employee category, working hours and resident wait for the OTP like every box, then go where the Employee Master reads them',async()=>{
  const {service,updates,sent,otpOf}=fake();
  const view=await service.personForm(hr,get('l1'));
  assert.deepEqual(view.residentTypes,['CAMP','LOCAL','Non-local']);assert.ok(view.workingHours.includes('12 hours'));
  await assert.rejects(service.personFormSave(hr,{person:'l1',line:3,form:null,fields:{workingHours:'7 hours'}}),/Working Hours must be/);
  const kept=await service.personFormSave(hr,{person:'l1',line:3,form:null,send:true,fields:{department:'Production',category:'Driver',workingHours:'12 hours',resident:'LOCAL'}});
  assert.deepEqual(kept.fields,['Department','Employee category','Working hours','Resident']);
  assert.equal(updates.length,0,'nothing before the OTP');
  assert.match(sent[0].message,/Working hours: \(blank\) → 12 hours/);assert.match(sent[0].message,/Resident: \(blank\) → LOCAL/);
  await service.personFormSave(hr,{action:'verify',batch:kept.batch.id,otp:otpOf(kept.batch.id)});
  assert.equal(updates[0].department,'Production');assert.equal(updates[0].category,'Driver');assert.equal(updates[0].workingHours,'12 hours');
  assert.equal(updates[0].sourceOverrides.RESIDENT,'LOCAL');
  assert.equal('accommodation' in updates[0],false,'Camp / Non-Camp of the mess is not touched by Resident');
});

test('a long list goes to the RHR in parts, the OTP in the last one',()=>{
  const rows=Array.from({length:60},(_,i)=>({employee_code:'CMLL'+(90000+i),employee_name:'SAMPLE PERSON '+i,site_name:'Majri OB',changes:{uan:{from:'',to:'100200300'+String(100+i)},refName:{from:'',to:'A reference of some length '+i},branch:{from:'',to:'CHANDRAPUR MAIN BRANCH'}}}));
  const parts=personOtpMessages({rows,otp:'123456',requestedBy:'HR One'});
  assert.ok(parts.length>1&&parts.every(part=>part.length<=4096));
  assert.ok(parts.at(-1).includes('OTP: 123456')&&!parts[0].includes('OTP: 123456'));
  assert.match(parts[0],/\(part 1 of \d\)/);assert.match(parts.join('\n'),/60\. CMLL90059/);
});
