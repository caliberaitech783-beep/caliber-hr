// The employee's form on the HR Analytics person card (person-form.mjs). Every person and number below is made up.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {cleanPersonField,mayEditPerson,personFormValues,createPersonForm,personFormRhr,personFormRegion,personFormGroup,personOtpMessages,firstStage,PERSON_FORM_FIELDS,MANDATORY_FIELDS,PERSON_OTP_SOURCE,PERSON_OTP_TRIES,PERSON_OTP_MINUTES,PERSON_OTP_MAX} from './person-form.mjs';
import {aadhaarValid,fieldProblem,pairProblems} from './person-form-fields.mjs';
import {personFormSiteHr,mobileOf,PERSON_FORM_SITE_HR} from './person-form-approvers.mjs';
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
  for(const value of ['Regional HR Manager','Supervisor','Driver'])assert.equal(cleanPersonField('refType',value),value);
  assert.throws(()=>cleanPersonField('refType','Friend'),/list/);
  assert.equal(cleanPersonField('designation','  TIPPER   DRIVER '),'TIPPER DRIVER');
  assert.throws(()=>cleanPersonField('refName','—'),/reference name/);
  // Added 21 Dec 2026: department, employee category, working hours (the Working Hour Master's hours only), resident.
  assert.equal(cleanPersonField('department','  Production '),'Production');
  assert.throws(()=>cleanPersonField('department','P'),/department/);
  // 26 Dec 2026: Category is the skill, one of four; the boxes of "Employee Master Data: Column Status".
  assert.equal(cleanPersonField('category','semi skilled'),'Semi-skilled');
  assert.throws(()=>cleanPersonField('category','Driver'),/Highly Skilled, Skilled, Semi-skilled, Unskilled/);
  assert.equal(cleanPersonField('mobile','+91 98765 43210'),'9876543210');assert.throws(()=>cleanPersonField('emergency','12345'),/10-digit mobile/);
  assert.equal(cleanPersonField('aadhaar','2345 6789 0124'),'234567890124');assert.throws(()=>cleanPersonField('aadhaar','2345 6789 0125'),/not a valid Aadhaar number/);assert.throws(()=>cleanPersonField('nomineeAadhaar','1234'),/12 digits/);
  assert.equal(cleanPersonField('pin','442401'),'442401');assert.throws(()=>cleanPersonField('pin','4424'),/6 digits/);
  assert.equal(cleanPersonField('dob','1990-06-14','2026-12-26'),'1990-06-14');assert.throws(()=>cleanPersonField('dob','2010-01-01','2026-12-26'),/18 years/);
  assert.throws(()=>cleanPersonField('joiningDate','2027-01-01','2026-12-26'),/cannot be after today/);
  assert.equal(cleanPersonField('marital','unmarried'),'Unmarried');assert.throws(()=>cleanPersonField('marital','Yes'),/list/);
  assert.equal(cleanPersonField('accommodation','camp'),'Camp');assert.equal(cleanPersonField('local','non local'),'Non-local');
  assert.equal(cleanPersonField('caste','obc'),'OBC');assert.equal(cleanPersonField('caste','NT-B'),'NT-B','a caste word not on the list is kept as typed');
  assert.equal(cleanPersonField('address','Ward 4, Sample village, near the school'),'Ward 4, Sample village, near the school');
  // Analytics also requires Reference type. PAN and VTC remain optional.
  assert.equal(MANDATORY_FIELDS.length,28);assert.ok(['pan','vtcNo','vtcTill','aForm','wuin','blood'].every(field=>!MANDATORY_FIELDS.includes(field)));
  assert.ok(MANDATORY_FIELDS.every(field=>PERSON_FORM_FIELDS[field]));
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
  assert.deepEqual(values,{...Object.fromEntries(Object.keys(PERSON_FORM_FIELDS).map(field=>[field,''])),designation:'TIPPER DRIVER',uan:'100200300400',pan:'ABCPS1234K',bankName:'State Bank',ifscCode:'SBIN0001234',accountNo:'30123456789',
    vtcTill:'2027-06-30',refName:'R Sharma'});
  // Written under the column the workbook already uses; a box the workbook never had goes under the tab's own column.
  assert.equal(keys.uan,'UANNO');assert.equal(keys.vtcTill,'VTCDATETO');assert.equal(keys.refName,'REFERREDBY');assert.equal(keys.vtcNo,'VTCERTIFICATENO');assert.equal(keys.pan,'PANNO');
  const form={id:'f1',version:2,data:{designationTitle:'',officeData:{'Designation *':'DOZER OPERATOR','UAN':'999900001111','New Account No':'555566667777','Bank Account No':'1'}}};
  const both=personFormValues(line,form).values;
  assert.equal(both.designation,'DOZER OPERATOR');assert.equal(both.uan,'999900001111');assert.equal(both.accountNo,'555566667777');
  assert.equal(both.bankName,'State Bank','a blank of the form never hides the line');
  // The new boxes: the line's own fields, hours as the master names them, Resident from the workbook column.
  const posted={...line,data:{...line.data,department:'PRODUCTION',category:'SKILLED',workingHours:'12',sources:[{fields:[['Resident','local']]}]}};
  const more=personFormValues(posted,null);
  assert.deepEqual([more.values.department,more.values.category,more.values.workingHours,more.values.resident],['PRODUCTION','Skilled','12 hours','LOCAL']);
  assert.equal(more.keys.resident,'RESIDENT');
  const joinedForm={id:'f1',version:2,department:'Driver',data:{category:'Driver',officeData:{'Department *':'Old name','Working Hours *':'8 hours','Resident':'CAMP'}}};
  const j=personFormValues(posted,joinedForm).values;
  assert.deepEqual([j.department,j.category,j.workingHours,j.resident],['Driver','Skilled','8 hours','CAMP'],'the joining form first, its department by the master\'s name');
});

/* A stand-in database: the two tables of the waiting list, the Employee Master lines and what was written. */
/* siteHr: the Site HR of a site; the first tests are of sites with none (the change goes straight to the RHR). */
function fake({form=null,siteHr=()=>null,mobiles=[],required=[],scans={lacking:async()=>new Map()}}={}){
  const audits=[],updates=[],joined=[],sent=[],requests=[],batches=[],drafts=new Map();let clock=Date.parse('2026-12-21T06:00:00Z');
  const lines={l1:{...line,version:line.version},l2:{id:'l2',version:1,data:{employeeId:'CMLL90012',designation:'HELPER',sources:[]}},l3:{id:'l3',version:1,data:{employeeId:'CMLL90013',designation:'DUMPER OPERATOR',sources:[]}}};
  const waiting=row=>row.status==='WAITING',has=(list,id)=>list.map(String).includes(String(id));
  const query=async(sql,params=[])=>{
    const q=sql.replace(/\s+/g,' ').trim();
    if(q.includes("kind='sites'"))return {rows:[{id:'s1'},{id:'s3'}]};
    if(q.includes('FROM hr_employee_master_register'))return {rows:lines[params[0]]?[lines[params[0]]]:[]};
    if(q.includes('FROM hr_records e'))return {rows:form?[form]:[]};
    if(q.startsWith('UPDATE hr_employee_master_register')){const patch=JSON.parse(params[1]),one=lines[params[0]];updates.push(patch);if(params[2])one.name=params[2];one.data={...one.data,...patch};one.version++;return {rowCount:1};}
    if(q.includes('INSERT INTO hr_audit')){const fixed=/VALUES\(\$1,'([A-Z_]+)'/.exec(q);audits.push(fixed?{action:fixed[1],detail:params[2]}:{action:params[1],detail:params[4]});return {rowCount:1};}
    if(q.startsWith('INSERT INTO hr_person_form_requests')){const [id,person_key,person_id,employee_code,employee_name,site_id,site_code,site_name,changes,requested_by,requested_name,requested_at]=params;
      requests.push({id,person_key,person_id,employee_code,employee_name,site_id,site_code,site_name,changes:JSON.parse(changes),requested_by,requested_name,requested_at,stage:params[12],status:'WAITING',batch_id:null,note:''});return {rowCount:1};}
    if(q.startsWith('INSERT INTO hr_person_form_batches')){const [id,rhr,otp_hash,people,expires_at,requested_by,requested_name,requested_at]=params;
      batches.push({id,rhr:JSON.parse(rhr),otp_hash,people,expires_at,requested_by,requested_name,requested_at,step:params[8],wrong:0,status:'PENDING'});return {rowCount:1};}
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
    if(q.startsWith("UPDATE hr_person_form_requests SET stage='RHR'")){for(const row of requests)if(waiting(row)&&row.batch_id===params[0]){row.stage='RHR';row.batch_id=null;row.note='';row.site_hr_ok=JSON.parse(params[1]);}return {};}
    if(q.startsWith("UPDATE hr_person_form_requests SET stage='BACK'")){const row=requests.find(one=>one.id===params[0]);row.stage='BACK';row.batch_id=null;row.note=params[1];row.rejected=JSON.parse(params[2]);return {};}
    if(q.startsWith("UPDATE hr_person_form_batches SET status='CANCELLED',otp_hash=NULL WHERE id=ANY")){for(const row of batches)if(row.status==='PENDING'&&has(params[0],row.id)){row.status='CANCELLED';row.otp_hash=null;}return {};}
    if(q.startsWith("UPDATE hr_person_form_batches SET status='CANCELLED'")){const row=batches.find(one=>one.id===params[0]);row.status='CANCELLED';row.otp_hash=null;return {};}
    if(q.startsWith('SELECT stage,site_hr_ok FROM hr_person_form_requests WHERE person_key=$1'))return {rows:requests.filter(row=>waiting(row)&&row.person_key===params[0])};
    if(q.startsWith('SELECT employee_code,employee_name,site_name,changes FROM hr_person_form_requests'))return {rows:requests.filter(row=>waiting(row)&&row.person_key!==params[0])};
    // The shared draft of an employee (31 Dec 2026).
    if(q.startsWith('SELECT * FROM hr_person_form_shared_drafts WHERE person_id=$1'))return {rows:drafts.has(params[0])?[drafts.get(params[0])]:[]};
    if(q.startsWith('SELECT person_id,missing,saved_by'))return {rows:[...drafts.values()]};
    if(q.startsWith('INSERT INTO hr_person_form_shared_drafts')){const [person_id,fields,base,reasons,missing,line_version,form_version,request_id,saved_by,saved_name,saved_at]=params,version=(drafts.get(person_id)?.version||0)+1;
      drafts.set(person_id,{person_id,fields:JSON.parse(fields),base:JSON.parse(base),reasons:JSON.parse(reasons),missing:JSON.parse(missing),line_version,form_version,request_id,saved_by,saved_name,saved_at,version});return {rows:[{version}]};}
    if(q.startsWith('DELETE FROM hr_person_form_shared_drafts')){drafts.delete(params[0]);return {};}
    if(/^UPDATE|^INSERT|^DELETE|^SELECT \*/.test(q))throw new Error('The stand-in database does not know: '+q.slice(0,90));
    return {rows:[]};
  };
  const pool={query,connect:async()=>({query,release(){}})};
  const person={id:'l1',joinedId:form?'f1':'',source:'register',siteId:'s1',site:'Majri OC',code:'CMLL90011',name:'SAMPLE DRIVER',gone:false};
  const helper={id:'l2',joinedId:'',source:'register',siteId:'s1',site:'Majri OC',code:'CMLL90012',name:'SAMPLE HELPER',gone:false};
  const jayant={id:'l3',joinedId:'',source:'register',siteId:'s3',site:'Jayant OB',code:'CMLL90013',name:'SAMPLE OPERATOR',gone:false};
  let forgot=0;
  const service=createPersonForm(pool,{now:()=>clock,siteHr,scans,required,people:async()=>({people:[person,helper,jayant,...mobiles],sites:[{id:'s1',code:'WCL-MAJRI',name:'Majri OC'},{id:'s3',code:'NCL-JAYANT',name:'Jayant OB'}],byId:new Map([['l1',person],['l2',helper],['l3',jayant]])}),saved:()=>{forgot++;},
    writeJoined:async(db,profile,id,v,office)=>{joined.push({id,v,office});},notify:async(db,key,usernames,message)=>{sent.push({key,usernames,message});}});
  const otpOf=batch=>/OTP: (\d{6})/.exec(sent.filter(one=>one.key.startsWith('person-form-otp:'+batch)).map(one=>one.message).join('\n'))[1];
  return {service,audits,updates,joined,sent,requests,batches,lines,person,helper,drafts,otpOf,forgot:()=>forgot,later:ms=>{clock+=ms;}};
}
const get=id=>new URLSearchParams({person:id});
const list=service=>service.personForm(hr,new URLSearchParams({waiting:'1'}));
const virat={...hr,actor:'viratsingh',name:'Virat Singh'},other={...hr,actor:'someone',name:'Someone'};

test('the RHR of the region gets the OTP: WCL Virat Singh, NCL Vinod Pinjarkar, a site of no region both',()=>{
  assert.deepEqual(personFormRhr('WCL-MAJRI').map(r=>r.username),['viratsingh']);
  assert.deepEqual(personFormRhr('NCL-JAYANT').map(r=>r.username),['vinodpinjarkar']);
  // Owner, 22 Dec 2026: Nagpur CO is Vinod's; Chandrapur main office and Lalpet are Virat's. A site of no region still goes to both.
  assert.deepEqual(personFormRhr('CMLL-CO').map(r=>r.username),['vinodpinjarkar']);
  assert.deepEqual(personFormRhr('CMLL-HO').map(r=>r.username),['viratsingh']);
  assert.deepEqual(personFormRhr('WCL-LALPETH').map(r=>r.username),['viratsingh']);
  assert.equal(personFormRhr('XX-UNKNOWN').length,2);
  assert.ok(SCREEN_SOURCES.includes(PERSON_OTP_SOURCE),'a save after the OTP is a save on a screen for Updated in software');
});

test('an Excel person: nothing is written before the OTP; the RHR sees last 4 only; the right OTP saves the changed boxes',async()=>{
  const {service,audits,updates,sent,otpOf,forgot}=fake();
  const view=await service.personForm(hr,get('l1'));
  assert.equal(view.person.source,'Excel import in HR');assert.equal(view.line,3);assert.equal(view.values.uan,'100200300400');assert.deepEqual(view.rhr,['Virat Singh']);assert.equal(view.waiting,null);
  // 30 Dec 2026: the bank on record is read only on the form; it is changed under Bank accounts. A blank bank box is still filled.
  assert.deepEqual(view.bankLocked,['bankName','ifscCode','accountNo']);
  await assert.rejects(service.personFormSave(hr,{person:'l1',line:3,form:null,fields:{...view.values,accountNo:'40123456780'}}),/changed under Bank accounts/);
  await assert.rejects(service.personFormSave(hr,{person:'l1',line:3,form:null,fields:{...view.values,bankName:'Other Bank'}}),/changed under Bank accounts/);
  const kept=await service.personFormSave(hr,{person:'l1',line:3,form:null,send:true,designationReason:'Change of work',fields:{...view.values,designation:'VOLVO DRIVER',uan:'100200300499',branch:'Wani',pan:'abcps9999k',vtcNo:'VT/26/0412',vtcTill:'2028-01-31',refType:'Employee'}});
  assert.deepEqual(kept.fields,['Designation','UAN','PAN','Branch','VT certificate no.','VTC valid upto','Reference type']);
  assert.equal(kept.waiting,true);assert.deepEqual(kept.batch.sentTo,['Virat Singh']);assert.equal(kept.batch.count,1);
  assert.equal(updates.length,0,'nothing in the Employee Master yet');assert.equal(forgot(),0);
  // Telegram: to the RHR of WCL, with the numbers by their last 4 characters.
  assert.deepEqual(sent[0].usernames,['viratsingh']);
  assert.match(sent[0].message,/1\. CMLL90011 · SAMPLE DRIVER · Majri OB/);
  assert.match(sent[0].message,/Designation: TIPPER DRIVER → VOLVO DRIVER/);assert.match(sent[0].message,/UAN: ••••0400 → ••••0499/);assert.match(sent[0].message,/PAN: ••••234K → ••••999K/);
  assert.match(sent[0].message,/VTC valid upto: 30-06-2027 → 31-01-2028/);
  assert.ok(!sent[0].message.includes('100200300499')&&!sent[0].message.includes('ABCPS9999K'));
  // The form now shows the change as waiting, with its OTP out.
  const shown=await service.personForm(hr,get('l1'));
  assert.equal(shown.waiting.values.designation,'VOLVO DRIVER');assert.equal(shown.waiting.batch.id,kept.batch.id);assert.equal(shown.values.designation,'TIPPER DRIVER');
  // A wrong OTP stays counted; somebody else cannot enter it; the RHR or the asker can.
  const right=otpOf(kept.batch.id),wrong=right==='000000'?'111111':'000000';
  await assert.rejects(service.personFormSave(hr,{action:'verify',batch:kept.batch.id,otp:wrong}),new RegExp(`Wrong OTP. ${PERSON_OTP_TRIES-1} attempts left`));
  await assert.rejects(service.personFormSave(other,{action:'verify',batch:kept.batch.id,otp:right}),/Only the person who asked, or the RHR/);
  const out=await service.personFormSave(virat,{action:'verify',batch:kept.batch.id,otp:right});
  assert.deepEqual(out,{saved:[{code:'CMLL90011',name:'SAMPLE DRIVER'}],refused:[]});
  assert.deepEqual(updates[0],{designation:'VOLVO DRIVER',branch:'Wani',sourceOverrides:{PANNO:'ABCPS9999K',UANNO:'100200300499',VTCERTIFICATENO:'VT/26/0412',VTCDATETO:'31-01-2028',REFERENCETYPE:'Employee'}});
  assert.equal(audits.find(one=>one.action==='UPDATE').detail.source,PERSON_OTP_SOURCE);
  const told=audits.find(one=>one.action==='PERSON_FORM_SAVED').detail;
  assert.deepEqual(told.changes.designation,{from:'TIPPER DRIVER',to:'VOLVO DRIVER'});assert.equal(told.requestedBy,'hr1');assert.deepEqual(told.rhr,['viratsingh']);
  assert.deepEqual(audits.map(one=>one.action),['PERSON_FORM_KEPT','PERSON_FORM_OTP_REQUEST','UPDATE','PERSON_FORM_SAVED','PERSON_FORM_OTP_ACCEPTED']);
  assert.ok(!JSON.stringify(audits).includes('100200300499')&&!JSON.stringify(audits).includes('ABCPS9999K'));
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
  later((PERSON_OTP_MINUTES+1)*60_000);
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
  const {service,joined,updates,otpOf,lines}=fake({form});
  // No bank on record yet: a first entry is filled on the form (a bank on record is changed under Bank accounts, 30 Dec 2026).
  lines.l1.data={...lines.l1.data,sources:[{fields:line.data.sources[0].fields.filter(([label])=>!/bank|ifsc|account/i.test(label))}]};
  const view=await service.personForm(hr,get('l1'));
  assert.equal(view.person.source,'Joining form');assert.equal(view.form,7);assert.deepEqual(view.bankLocked,[]);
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
  const kept=await service.personFormSave(hr,{person:'l1',line:3,form:null,send:true,fields:{department:'Production',category:'Skilled',workingHours:'12 hours',resident:'LOCAL'}});
  assert.deepEqual(kept.fields,['Department','Category','Working hours','Resident']);
  assert.equal(updates.length,0,'nothing before the OTP');
  assert.match(sent[0].message,/Working hours: \(blank\) → 12 hours/);assert.match(sent[0].message,/Resident: \(blank\) → LOCAL/);
  await service.personFormSave(hr,{action:'verify',batch:kept.batch.id,otp:otpOf(kept.batch.id)});
  assert.equal(updates[0].department,'Production');assert.equal(updates[0].category,'Skilled');assert.equal(updates[0].workingHours,'12 hours');
  assert.equal(updates[0].sourceOverrides.RESIDENT,'LOCAL');
  assert.equal('accommodation' in updates[0],false,'Camp / Non-Camp of the mess is not touched by Resident');
});

/* 26 Dec 2026, "Employee Master Data: Column Status": the new boxes are read where the Employee Master holds them, wait for
   the OTP like every box, and are written to the line or as an Edit of the workbook column. */
test('the boxes of the column status file: read from the workbook, mandatory ones named, saved after the OTP, identity numbers by their last 4',async()=>{
  const data={employeeId:'CMLL90011',designation:'TIPPER DRIVER',category:'SEMI SKILLED',contact:'',accommodation:'NonCamp',joiningDate:'01-04-2023',
    sources:[{fields:[['FATHER NAME','RAM SAMPLE'],['MOBILE NUMBER','9000000001'],['DOB','14-06-1990'],['MARRIED/UNMARRIED','MARRIED'],['AADHAR NO','123456789012'],['Resident','Non-local'],['DIST','Chandrapur'],['NOMINEE','SITA SAMPLE']]}]};
  const {values,keys}=personFormValues({id:'l1',version:1,data},null);
  assert.deepEqual([values.fatherName,values.mobile,values.dob,values.marital,values.aadhaar,values.district,values.nomineeName,values.joiningDate],['RAM SAMPLE','9000000001','1990-06-14','Married','123456789012','Chandrapur','SITA SAMPLE','2023-04-01']);
  assert.equal(values.category,'Semi-skilled','the line\'s Category, as one of the four');
  assert.equal(values.local,'Non-local','from the Resident column');assert.equal(values.accommodation,'Self','from Camp / Non-Camp of the mess');
  assert.equal(keys.accommodation,'ACCOMMODATIONTYPE','written under its own column, never Resident');assert.equal(keys.fatherName,'FATHERNAME');
  // A word that is not a skill is shown and is not "on record".
  assert.equal(personFormValues({id:'l1',version:1,data:{...data,category:'Contract'}},null).values.category,'Contract');
  // A joined employee: the HPC rate is the skill, the first family member the nominee.
  const joinedValues=personFormValues(null,{id:'f1',version:1,data:{joiningDate:'2024-01-15',officeData:{'Skill Category':'1409','Family Member Name':'GITA|RAVI','Relationship':'Wife|Son','Resident':'CAMP'}}}).values;
  assert.deepEqual([joinedValues.category,joinedValues.nomineeName,joinedValues.nomineeRelation,joinedValues.accommodation,joinedValues.joiningDate],['Skilled','GITA','Wife','Camp','2024-01-15']);

  const {service,updates,sent,otpOf}=fake();
  const view=await service.personForm(hr,get('l1'));
  assert.ok(view.mandatory.includes('fatherName')&&view.mandatory.includes('caste')&&!view.mandatory.includes('pan'));
  assert.deepEqual(view.lists.category,['Highly Skilled','Skilled','Semi-skilled','Unskilled']);
  const kept=await service.personFormSave(hr,{person:'l1',line:3,form:null,send:true,fields:{fatherName:'RAM SAMPLE',aadhaar:'2345 6789 0124',mobile:'9000000001',accommodation:'Camp',local:'Local',caste:'OBC',dob:'1990-06-14',pin:'442401'}});
  assert.equal(updates.length,0,'nothing before the OTP');
  assert.match(sent[0].message,/Aadhaar number: \(blank\) → ••••0124/);assert.match(sent[0].message,/Mobile number: \(blank\) → ••••0001/);assert.doesNotMatch(sent[0].message,/234567890124|9000000001/);
  assert.match(sent[0].message,/Date of birth: \(blank\) → 14-06-1990/);
  await service.personFormSave(hr,{action:'verify',batch:kept.batch.id,otp:otpOf(kept.batch.id)});
  const over=updates[0].sourceOverrides;
  assert.equal(updates[0].contact,'9000000001','the mobile is the line\'s own Contact');
  assert.deepEqual([over.FATHERSPOUSENAME,over.AADHAARNO,over.ACCOMMODATIONTYPE,over.LOCALNONLOCAL,over.CASTECATEGORY,over.DATEOFBIRTH,over.PINCODE],['RAM SAMPLE','234567890124','Camp','Local','OBC','14-06-1990','442401']);
  assert.equal('accommodation' in updates[0],false,'Camp / Non-Camp of the mess is not touched by Accommodation type');
});

test('a long list goes to the RHR in parts, the OTP in the last one',()=>{
  const rows=Array.from({length:60},(_,i)=>({employee_code:'CMLL'+(90000+i),employee_name:'SAMPLE PERSON '+i,site_name:'Majri OB',changes:{uan:{from:'',to:'100200300'+String(100+i)},refName:{from:'',to:'A reference of some length '+i},branch:{from:'',to:'CHANDRAPUR MAIN BRANCH'}}}));
  const parts=personOtpMessages({rows,otp:'123456',requestedBy:'HR One'});
  assert.ok(parts.length>1&&parts.every(part=>part.length<=4096));
  assert.ok(parts.at(-1).includes('OTP: 123456')&&!parts[0].includes('OTP: 123456'));
  assert.match(parts[0],/\(part 1 of \d\)/);assert.match(parts.join('\n'),/60\. CMLL90059/);
});

/* Owner, 22–23 Dec 2026 (mockup Sr 3 / Sr 4, Site_HR_List.xlsx): a junior HR's change needs the Site HR's OTP (one at a
   time) and then the RHR's (one or many); the Site HR's own change goes straight to the RHR; the Site HR or the RHR can
   send it back with a reason. The Site HRs below are the owner's list; the employees are made up. */
const manohar={...hr,actor:'manoharsheshraodeoke',name:'Manohar Sheshrao Deoke'},amit={...hr,actor:'amitsinghraghuwanshi',name:'Amit Singh Raghuwanshi'};
const vinod={...hr,actor:'vinodpinjarkar',name:'Vinod Pinjarkar'};

test('the Site HR list: seven mines by code, the offices and Lalpet with none, and the first step of each login',()=>{
  assert.equal(PERSON_FORM_SITE_HR.length,7);
  assert.equal(personFormSiteHr('WCL-MAJRI').username,'manoharsheshraodeoke');
  assert.equal(personFormSiteHr('NCL-DUDW').name,'Yogesh Laxman Sorte','Dudhichua OC is the former Dudhichua OB West');
  assert.equal(personFormSiteHr('NCL-JAYANT-W').username,'amitsinghraghuwanshi','Jayant 1 and 2 are both Jayant OC');
  for(const code of ['CMLL-CO','CMLL-HO','WCL-LALPETH'])assert.equal(personFormSiteHr(code),null);
  assert.equal(firstStage('hr1','WCL-MAJRI'),'SITE','a junior HR: the Site HR first');
  assert.equal(firstStage('manoharsheshraodeoke','WCL-MAJRI'),'RHR','the Site HR: straight to the RHR');
  assert.equal(firstStage('viratsingh','WCL-MAJRI'),'RHR');
  assert.equal(firstStage('hr1','CMLL-CO'),'RHR','Nagpur CO: the RHR is the Site HR, one OTP');
  assert.equal(PERSON_OTP_MINUTES,60);assert.equal(PERSON_OTP_MAX,0,'no limit on the RHR\'s list');
  // The mobile from the Employee Master by Caliber ID (CMPL18114 = CMLL18114), else the list's number.
  const people=[{code:'CMLL18114',mobile:'+91 98765 43210'},{code:'CMLL8151',mobile:''}];
  assert.equal(mobileOf(people,'CMPL18114'),'9876543210');
  assert.equal(mobileOf(people,'CMLL8151','9000000009'),'9000000009','the fallback when the master has none');
  assert.ok(PERSON_FORM_SITE_HR.every(one=>!('mobile' in one)),'no mobile number is kept in the code');
});

test('a junior\'s change: the Site HR\'s OTP (one employee), then the RHR\'s for many; nothing is saved before the RHR',async()=>{
  const {service,sent,updates,otpOf,later,requests,lines}=fake({siteHr:personFormSiteHr,mobiles:[{code:'CMLL8151',mobile:'9000000001'},{code:'CMLL18114',mobile:'9000000002'}]});
  const view=await service.personForm(hr,get('l1'));
  assert.equal(view.siteHr,'Manohar Sheshrao Deoke','the form says the Site HR gives the 1st OTP');
  const a=await service.personFormSave(hr,{person:'l1',line:3,form:null,fields:{branch:'CHANDRAPUR MAIN'}});
  const b=await service.personFormSave(hr,{person:'l2',line:1,form:null,fields:{uan:'100200300499'}});
  assert.equal(a.stage,'SITE');assert.equal(a.siteHr,'Manohar Sheshrao Deoke');
  const first=(await service.personFormSave(hr,{action:'send',ids:[a.id]})).batches[0];
  assert.equal(first.step,'SITE');assert.deepEqual(first.sentTo,['Manohar Sheshrao Deoke']);
  assert.deepEqual(sent[0].usernames,['manoharsheshraodeoke']);assert.match(sent[0].message,/as Site HR is needed \(1st OTP\)/);assert.match(sent[0].message,/Valid for 1 hour/);
  // The list shows who gives each OTP, with the mobiles of the Employee Master.
  const shown=await list(service);
  assert.deepEqual(shown.approvers,[{site:'Majri OB',siteHr:{name:'Manohar Sheshrao Deoke',mobile:'9000000001'},rhr:[{name:'Virat Singh',mobile:'9000000002'}]}]);
  assert.deepEqual(shown.rows.map(row=>[row.code,row.stage,row.mayReject]),[['CMLL90011','SITE',false],['CMLL90012','SITE',false]]);
  assert.equal((await list(service)).rows.length,2);
  // The Site HR's right OTP: the change goes on to the RHR; nothing is in the Employee Master.
  const ok=await service.personFormSave(manohar,{action:'verify',batch:first.id,otp:otpOf(first.id)});
  assert.deepEqual(ok.forwarded,[{code:'CMLL90011',name:'SAMPLE DRIVER',rhr:['Virat Singh']}]);
  assert.equal(updates.length,0);assert.equal(requests.find(row=>row.id===a.id).stage,'RHR');
  later(61_000);
  const second=(await service.personFormSave(hr,{action:'send',ids:[b.id]})).batches[0];
  await service.personFormSave(manohar,{action:'verify',batch:second.id,otp:otpOf(second.id)});
  // Both now wait for the RHR: one OTP of Virat Singh saves both.
  later(61_000);
  const rhr=(await service.personFormSave(hr,{action:'send',ids:[a.id,b.id]})).batches[0];
  assert.equal(rhr.step,'RHR');assert.equal(rhr.count,2);assert.deepEqual(rhr.sentTo,['Virat Singh']);
  const done=await service.personFormSave(virat,{action:'verify',batch:rhr.id,otp:otpOf(rhr.id)});
  assert.equal(done.saved.length,2);assert.equal(updates.length,2);assert.equal(lines.l1.data.branch,'CHANDRAPUR MAIN');
});

/* Owner, 25 Dec 2026: "before sending for otp user should be able to edit employee details … after otp confirmation that button should not display". */
test('a kept change is edited until an OTP is asked or given: not while an OTP is out, never after the Site HR\'s OTP',async()=>{
  const {service,otpOf,later,requests,updates}=fake({siteHr:personFormSiteHr});
  const a=await service.personFormSave(hr,{person:'l1',line:3,form:null,fields:{branch:'CHANDRAPUR MAIN'}});
  assert.equal((await service.personForm(hr,get('l1'))).waiting.mayEdit,true);assert.deepEqual((await list(service)).rows.map(row=>row.mayEdit),[true]);
  // Edited before the OTP: the corrected change takes the place of the first; one change waits.
  const b=await service.personFormSave(hr,{person:'l1',line:3,form:null,fields:{branch:'WANI'}});
  assert.equal(requests.find(row=>row.id===a.id).status,'REPLACED');assert.deepEqual((await list(service)).rows.map(row=>[row.id,row.mayEdit]),[[b.id,true]]);
  assert.equal((await service.personForm(hr,get('l1'))).waiting.values.branch,'WANI');
  // An OTP is out: no Edit until the request is cancelled.
  const first=(await service.personFormSave(hr,{action:'send',ids:[b.id]})).batches[0];
  assert.equal((await service.personForm(hr,get('l1'))).waiting.mayEdit,false);assert.deepEqual((await list(service)).rows.map(row=>row.mayEdit),[false]);
  await service.personFormSave(hr,{action:'cancel',batch:first.id});
  assert.equal((await service.personForm(hr,get('l1'))).waiting.mayEdit,true);
  // The Site HR's OTP is given: no Edit, and the server refuses a new change over it.
  later(61_000);
  const again=(await service.personFormSave(hr,{action:'send',ids:[b.id]})).batches[0];
  await service.personFormSave(manohar,{action:'verify',batch:again.id,otp:otpOf(again.id)});
  assert.equal((await service.personForm(hr,get('l1'))).waiting.mayEdit,false);assert.deepEqual((await list(service)).rows.map(row=>row.mayEdit),[false]);
  await assert.rejects(service.personFormSave(hr,{person:'l1',line:3,form:null,fields:{branch:'NAGPUR'}}),error=>error.status===409&&/Site HR's OTP was already given/.test(error.message));
  assert.equal(requests.find(row=>row.id===b.id).status,'WAITING');assert.equal(updates.length,0);
  // Sent back by the RHR: it is corrected on the form and sent again, as before.
  await service.personFormSave(virat,{action:'reject',ids:[b.id],reason:'Wrong branch name'});
  const c=await service.personFormSave(hr,{person:'l1',line:3,form:null,fields:{branch:'WANI MAIN'}});
  assert.equal(c.stage,'SITE');assert.equal((await service.personForm(hr,get('l1'))).waiting.mayEdit,true);
});

test('the Site HR\'s own change and an office\'s go straight to the RHR: one OTP',async()=>{
  const {service,sent}=fake({siteHr:personFormSiteHr});
  const own=await service.personFormSave(manohar,{person:'l1',line:3,form:null,send:true,fields:{branch:'CHANDRAPUR MAIN'}});
  assert.equal(own.stage,'RHR');assert.equal(own.batch.step,'RHR');assert.deepEqual(sent[0].usernames,['viratsingh']);
  assert.equal((await service.personForm(manohar,get('l2'))).siteHr,null,'no 1st OTP for the Site HR');
});

/* Owner, 25 Dec 2026 (asked by a Site HR who got one OTP for each employee): one OTP of the Site HR for all ticked
   employees of his site, only the ticked ones; another site's Site HR gets his own list and OTP. */
test('one OTP of the Site HR takes every ticked employee of his site, and only the ticked ones',async()=>{
  const {service,sent,updates,otpOf,later,requests}=fake({siteHr:personFormSiteHr});
  const a=await service.personFormSave(hr,{person:'l1',line:3,form:null,fields:{branch:'CHANDRAPUR MAIN'}});
  const b=await service.personFormSave(hr,{person:'l2',line:1,form:null,fields:{uan:'100200300499'}});
  const c=await service.personFormSave(hr,{person:'l3',line:1,form:null,fields:{refName:'Self'}});
  // Only one is ticked: the other two are in no list.
  const one=(await service.personFormSave(hr,{action:'send',ids:[a.id]})).batches;
  assert.equal(one.length,1);assert.equal(one[0].count,1);
  assert.equal(requests.find(row=>row.id===b.id).batch_id??null,null);assert.equal(requests.find(row=>row.id===c.id).batch_id??null,null);
  later(61_000);sent.length=0;
  // All three ticked: Majri's two make ONE list and ONE OTP of its Site HR; Jayant's one goes to its own Site HR.
  const lists=(await service.personFormSave(hr,{action:'send',ids:[a.id,b.id,c.id]})).batches;
  assert.deepEqual(lists.map(list=>[list.step,list.sentTo.join(),list.count]),[['SITE','Manohar Sheshrao Deoke',2],['SITE','Amit Singh Raghuwanshi',1]]);
  const otps=sent.filter(one=>one.key.startsWith('person-form-otp:'));
  assert.equal(otps.length,2,'one message, with one OTP, for each Site HR');
  assert.deepEqual(otps[0].usernames,['manoharsheshraodeoke']);
  assert.match(otps[0].message,/2 employees/);assert.match(otps[0].message,/CMLL90011/);assert.match(otps[0].message,/CMLL90012/);assert.doesNotMatch(otps[0].message,/CMLL90013/);
  assert.equal(otps[0].message.match(/OTP: \d{6}/g).length,1);
  // The first OTP, of one employee, no longer works: the new list replaced it.
  await assert.rejects(service.personFormSave(manohar,{action:'verify',batch:one[0].id,otp:'123456'}),/closed/);
  // The Site HR's one OTP passes both on to the RHR; nothing is saved, and Jayant's still waits for its Site HR.
  const ok=await service.personFormSave(manohar,{action:'verify',batch:lists[0].id,otp:otpOf(lists[0].id)});
  assert.deepEqual(ok.forwarded.map(one=>one.code),['CMLL90011','CMLL90012']);assert.equal(updates.length,0);
  assert.deepEqual([a,b,c].map(one=>requests.find(row=>row.id===one.id).stage),['RHR','RHR','SITE']);
  // Another Site HR cannot enter it.
  await assert.rejects(service.personFormSave(manohar,{action:'verify',batch:lists[1].id,otp:otpOf(lists[1].id)}),/Only the person who asked/);
});

/* 25 Dec 2026: the waiting list is drawn region wise (WCL / NCL), with Driver / Operator / Other staff of each employee. */
test('each waiting change carries its region and whether the employee is a driver or an operator',async()=>{
  assert.deepEqual(['WCL-MAJRI','NCL-JAYANT','CMLL-CO','WCL-LALPETH','UNKNOWN'].map(personFormRegion),['WCL','NCL','NCL','WCL','No region']);
  assert.deepEqual([{group:'Drivers'},{group:'Operators'},{group:'Helpers'},{group:'Other staff'},undefined].map(personFormGroup),['Driver','Operator','Other staff','Other staff','Other staff']);
  const {service}=fake();
  await service.personFormSave(hr,{person:'l1',line:3,form:null,fields:{branch:'CHANDRAPUR MAIN'}});
  await service.personFormSave(hr,{person:'l3',line:1,form:null,fields:{refName:'Self'}});
  assert.deepEqual((await list(service)).rows.map(row=>[row.code,row.region,row.group]),[['CMLL90011','WCL','Other staff'],['CMLL90013','NCL','Other staff']]);
});

test('sent back with a reason: the Site HR one at a time at the 1st OTP, the RHR one or many at the 2nd; corrected and sent again',async()=>{
  const {service,sent,otpOf,later,requests,batches,updates}=fake({siteHr:personFormSiteHr});
  const a=await service.personFormSave(hr,{person:'l1',line:3,form:null,send:true,fields:{branch:'CHANDRAPUR MAIN'}});
  const c=await service.personFormSave(hr,{person:'l3',line:1,form:null,fields:{refName:'Self'}});
  // Only the Site HR of the site, and a reason.
  await assert.rejects(service.personFormSave(amit,{action:'reject',ids:[a.id],reason:'Wrong branch name'}),/Only the Site HR of the site/);
  await assert.rejects(service.personFormSave(virat,{action:'reject',ids:[a.id],reason:'Wrong branch name'}),/Only the Site HR of the site/,'the RHR acts at the 2nd OTP');
  await assert.rejects(service.personFormSave(manohar,{action:'reject',ids:[a.id],reason:'no'}),/reason/);
  const back=await service.personFormSave(manohar,{action:'reject',ids:[a.id],reason:'Wrong branch name'});
  assert.deepEqual(back.sentBack,[{code:'CMLL90011',name:'SAMPLE DRIVER'}]);
  assert.equal(batches[0].status,'CANCELLED','the OTP out stops working');
  const row=requests.find(one=>one.id===a.id);assert.equal(row.stage,'BACK');assert.match(row.note,/Sent back by Manohar Sheshrao Deoke on .*: Wrong branch name/);
  assert.deepEqual(sent.at(-1).usernames,['hr1']);assert.match(sent.at(-1).message,/Reason: Wrong branch name/);
  await assert.rejects(service.personFormSave(hr,{action:'send',ids:[a.id]}),/was sent back/);
  const form=await service.personForm(hr,get('l1'));assert.equal(form.waiting.stage,'BACK');assert.match(form.waiting.note,/Wrong branch name/);
  // Corrected on the form: a new change, back to the Site HR's OTP.
  later(61_000);
  const again=await service.personFormSave(hr,{person:'l1',line:3,form:null,fields:{branch:'CHANDRAPUR CITY'}});
  assert.equal(again.stage,'SITE');assert.equal(requests.find(one=>one.id===a.id).status,'REPLACED');
  // Two at the RHR: the Site HRs pass them on; Vinod is not their RHR; Virat sends both back with one reason.
  for(const [id,siteHr] of [[again.id,manohar],[c.id,amit]]){later(61_000);const one=(await service.personFormSave(hr,{action:'send',ids:[id]})).batches[0];await service.personFormSave(siteHr,{action:'verify',batch:one.id,otp:otpOf(one.id)});}
  await assert.rejects(service.personFormSave(vinod,{action:'reject',ids:[again.id,c.id],reason:'Check the documents'}),/Only the Site HR of the site/);
  const majriOnly=await service.personFormSave(virat,{action:'reject',ids:[again.id],reason:'Check the documents'});
  assert.equal(majriOnly.sentBack.length,1);
  const ncl=await service.personFormSave(vinod,{action:'reject',ids:[c.id],reason:'Reference name is incomplete'});
  assert.equal(ncl.sentBack[0].code,'CMLL90013');
  assert.equal(updates.length,0,'nothing is written by sending back');
  assert.deepEqual((await list(service)).rows.map(one=>one.stage),['BACK','BACK']);
});

/* Owner, 23 Dec 2026: "check how many are not connected … check with their user id linked". The set-up check, on a stand-in database. */
test('the Site HR set-up check says who is not connected, not signed in, without Edit, site or mobile',async()=>{
  const everyone={actor:'head.office',name:'Head Office',permissions:{adminLevel:'Super Admin',hrDesktopAccess:['Dashboard','Employee Master','Master Configuration']}};
  const query=async(sql,params)=>{
    const q=sql.replace(/\s+/g,' ').trim();
    if(q.startsWith('SELECT actor,name,role,scope,sites,seen_at FROM hr_task_people'))return {rows:[
      {actor:'manoharsheshraodeoke',name:'Manohar Sheshrao Deoke',role:'HR',scope:'site',sites:['WCL-MAJRI'],seen_at:'2026-12-22T05:00:00Z'},
      {actor:'deepaknoriya',name:'Deepak Noriya',role:'HR',scope:'site',sites:['WCL-MAJRI'],seen_at:'2026-12-22T05:00:00Z'},
      {actor:'ankit.tiwari',name:'Ankit Tiwari',role:'HR',scope:'site',sites:['NCL-DUDE'],seen_at:'2026-12-22T05:00:00Z'},
      {actor:'viratsingh',name:'Virat Singh',role:'HR',scope:'all',sites:[],seen_at:'2026-12-22T05:00:00Z'}]};
    if(q.startsWith('SELECT actor,role,access,sites,menus FROM hr_user_access'))return {rows:[{actor:'deepaknoriya',role:'Viewer',access:{},sites:null,menus:true}]};
    if(q.startsWith('SELECT name,access FROM hr_user_access_roles'))return {rows:[{name:'Viewer',access:{}}]};
    if(q.includes('FROM hr_telegram_accounts'))return {rows:params[0].filter(actor=>['manoharsheshraodeoke','ankit.tiwari'].includes(actor)).map(actor=>({actor}))};
    return {rows:[]};
  };
  const service=createPersonForm({query},{now:()=>Date.parse('2026-12-23T06:00:00Z'),people:async()=>({people:[{code:'CMLL8151',mobile:'9000000001'}],
    sites:[{id:'s1',code:'WCL-MAJRI',name:'Majri OC'},{id:'s2',code:'WCL-SASTI',name:'Sasti OC'},{id:'s3',code:'NCL-DUDE',name:'Dudhichua OB East'}],byId:new Map()})});
  const check=await service.personForm(everyone,new URLSearchParams({check:'1'}));
  assert.equal(check.rows.length,PERSON_FORM_SITE_HR.length+2);
  const of=login=>check.rows.find(row=>row.username===login);
  const majri=of('manoharsheshraodeoke');
  assert.deepEqual([majri.telegram,majri.sitesOk,majri.mobile,majri.edit.ok,majri.problems],[true,true,'9000000001',null,[]]);
  const sasti=of('deepaknoriya');
  assert.equal(sasti.telegram,false);assert.equal(sasti.edit.ok,false);assert.deepEqual(sasti.missing,['Sasti OB']);
  assert.match(sasti.problems.join(' | '),/Not connected to CMLLHRBOT.*No Edit on Employee Master.*Site not linked to the login: Sasti OB.*No mobile on the Employee Master for CMLL9600/);
  // Signed in under another login: named, with its Telegram link.
  const dude=of('ankittiwari');
  assert.equal(dude.login,null);assert.deepEqual(dude.others,[{login:'ankit.tiwari',name:'Ankit Tiwari',telegram:true}]);
  assert.match(dude.problems[0],/has not signed in to HR Pulse; maybe ankit\.tiwari/);
  assert.equal(of('viratsingh').login.sites,'All sites');
  assert.deepEqual([check.ready,check.notConnected,check.noEdit,check.noSite],[1,PERSON_FORM_SITE_HR.length+2-1,1,1]);
  // A site's own login does not get it.
  await assert.rejects(service.personForm(hr,new URLSearchParams({check:'1'})),/RHRs and logins of every site/);
});

/* 29 Dec 2026: "Live checks, duplicate check, section strip, review; wrong values stop the OTP". */
test('an Aadhaar number is judged by its check digit, and two boxes that contradict each other are named',()=>{
  assert.equal(aadhaarValid('2345 6789 0124'),true);assert.equal(aadhaarValid('234567890125'),false,'one digit off');
  assert.equal(aadhaarValid('123456789012'),false,'never starts with 0 or 1');assert.equal(aadhaarValid('23456789012'),false);
  // The screen asks the server's own rule as a box is typed; a blank box is never wrong.
  assert.equal(fieldProblem('aadhaar',''),'');assert.equal(fieldProblem('uan','100200300400'),'');
  assert.match(fieldProblem('aadhaar','234567890125'),/not a valid Aadhaar number/);assert.match(fieldProblem('mobile','12345'),/10-digit mobile/);
  assert.match(fieldProblem('dob','2010-03-14','2026-12-29'),/18 years/);assert.match(fieldProblem('ifscCode','SBIN1001234'),/5th is a zero/);
  assert.deepEqual(pairProblems({mobile:'9000000001',emergency:'9000000002',vtcFrom:'2026-01-01',vtcTill:'2029-01-01'}),{});
  const said=pairProblems({mobile:'9000000001',emergency:'+91 90000 00001',vtcFrom:'2026-01-02',vtcTill:'2025-01-01',imeDate:'2026-05-01',imeTill:'2026-04-30',aadhaar:'234567890124',nomineeAadhaar:'2345 6789 0124'});
  assert.deepEqual(Object.keys(said).sort(),['emergency','imeTill','nomineeAadhaar','vtcTill']);
});

test('boxes that contradict each other stop the change when one of them is being changed',async()=>{
  const {service,requests}=fake();
  const view=await service.personForm(hr,get('l1')),base={person:'l1',line:view.line,form:view.form};
  await assert.rejects(service.personFormSave(hr,{...base,fields:{mobile:'9000000001',emergency:'9000000001'}}),/own mobile number/);
  await assert.rejects(service.personFormSave(hr,{...base,fields:{vtcFrom:'2026-01-02',vtcTill:'2025-12-01'}}),/before VTC date from/);
  await assert.rejects(service.personFormSave(hr,{...base,fields:{aadhaar:'234567890125'}}),/not a valid Aadhaar number/);
  assert.equal(requests.length,0,'nothing was kept');
  await service.personFormSave(hr,{...base,fields:{mobile:'9000000001',emergency:'9000000002'}});
  assert.equal(requests.length,1);
});

test('one number, one employee: Aadhaar, UAN and account no. on another employee stop the change, a shared mobile only warns',async()=>{
  const others=[{id:'x1',code:'CMLL70001',name:'OTHER ONE',site:'Sasti OC',aadhaar:'2345 6789 0124',uan:'700800900100',accountNo:'40555666777',mobile:'9000000009',gone:false},
    {id:'x2',code:'CMLL70002',name:'LEFT ONE',site:'Sasti OC',aadhaar:'555544443333',accountNo:'99887766554',gone:true}];
  const {service,requests,lines}=fake({mobiles:others});
  // No bank on record, so the account typed below is a first entry (30 Dec 2026).
  lines.l1.data={...lines.l1.data,sources:[{fields:line.data.sources[0].fields.filter(([label])=>!/bank|ifsc|account/i.test(label))}]};
  const view=await service.personForm(hr,get('l1')),base={person:'l1',line:view.line,form:view.form};
  // The form asks while the numbers are typed: nothing is changed, and the other employee is named.
  const asked=await service.personFormSave(hr,{action:'check',person:'l1',fields:{aadhaar:'234567890124',uan:'100200300401',accountNo:'40555666777',mobile:'9000000009'}});
  assert.deepEqual(Object.keys(asked.duplicates).sort(),['aadhaar','accountNo','mobile']);
  assert.equal(asked.duplicates.accountNo.stop,true);assert.match(asked.duplicates.accountNo.message,/Account no\. is already on CMLL70001 OTHER ONE \(Sasti OC\)/);
  assert.equal(asked.duplicates.mobile.stop,false);assert.match(asked.duplicates.mobile.message,/own number/);
  assert.equal(requests.length,0);
  // The save refuses the same, whatever the screen did.
  await assert.rejects(service.personFormSave(hr,{...base,fields:{aadhaar:'234567890124'}}),error=>error.status===409&&/Aadhaar number is already on CMLL70001/.test(error.message));
  await assert.rejects(service.personFormSave(hr,{...base,fields:{uan:'700800900100'}}),/UAN is already on CMLL70001/);
  await assert.rejects(service.personFormSave(hr,{...base,fields:{bankName:'HDFC Bank',ifscCode:'HDFC0000123',accountNo:'40555666777'}}),/Account no\. is already on CMLL70001/);
  // A person who left is passed over (a rejoining), and a shared mobile is kept.
  await service.personFormSave(hr,{...base,fields:{aadhaar:'555544443333',mobile:'9000000009'}});
  assert.equal(requests.length,1);
  // A number in another employee's change that still waits for its OTP is found too.
  const second=await service.personForm(hr,get('l2'));
  const again=await service.personFormSave(hr,{action:'check',person:'l2',fields:{aadhaar:'555544443333'}});
  assert.match(again.duplicates.aadhaar.message,/CMLL90011 SAMPLE DRIVER.*waits for its OTP/);
  await assert.rejects(service.personFormSave(hr,{person:'l2',line:second.line,form:second.form,fields:{aadhaar:'555544443333'}}),/already on CMLL90011/);
});

// 29 Dec 2026 (person-scans.mjs): the Aadhaar card scan, and for a driver or operator the driving licence scan, are mandatory.
test('Send OTP waits for the scans: no change is kept, no OTP goes out, and it is sent once the scans are on record',async()=>{
  const missing=new Map([['l1',['Aadhaar card scan','Driving licence scan']]]);
  const {service,sent,requests,batches}=fake({scans:{lacking:async ids=>new Map([...missing].filter(([id])=>ids.map(String).includes(id)))}});
  const view=await service.personForm(hr,get('l1'));
  const input={person:'l1',line:view.line,form:view.form,fields:{uan:'100200300411'},send:true};
  await assert.rejects(service.personFormSave(hr,input),/Aadhaar card scan/);
  assert.equal(requests.length,0);assert.equal(sent.length,0);
  missing.clear();
  const out=await service.personFormSave(hr,{...input,send:false});
  missing.set('l1',['Aadhaar card scan']);
  // From the waiting list it is refused the same way.
  await assert.rejects(service.personFormSave(hr,{action:'send',ids:[out.id]}),error=>error.status===409&&/Aadhaar card scan/.test(error.message));
  // Other employees remain eligible.
  assert.equal((await service.personFormSave(hr,{person:'l2',line:1,form:null,fields:{uan:'100200300401'}})).waiting,true);
  // The scans uploaded: the OTP goes out.
  missing.clear();
  const done=await service.personFormSave(hr,{action:'send',ids:[out.id]});
  assert.equal(done.batches.length,1);assert.equal(sent.length,1);
});

test('complete mandatory details are required before keep, bulk send and verification',async()=>{
  const missing=new Map();
  const {service,requests,otpOf,updates}=fake({required:MANDATORY_FIELDS,scans:{lacking:async()=>missing}});
  const complete={fatherName:'Sample Parent',department:'Mining',joiningDate:'2022-05-01',dob:'1987-03-01',mobile:'9000000001',emergency:'9000000002',marital:'Married',address:'Sample Road',district:'Nagpur',state:'Maharashtra',pin:'440001',aadhaar:'234567890124',uan:'100200300400',bankName:'State Bank',accountNo:'30123456789',ifscCode:'SBIN0001234',branch:'Nagpur',nomineeName:'Sample Nominee',nomineeRelation:'Wife',identMark:'Scar',refType:'Walk-in',refName:'Self',accommodation:'Self',local:'Local',workingHours:'8 hours',category:'Skilled',caste:'OBC'};

  const input={person:'l2',line:1,form:null,fields:complete};
  const save=input=>service.personFormSave(hr,input);
  await assert.rejects(save({...input,fields:{...complete,branch:'N/A'}}),/Branch/);
  assert.equal(requests.length,0);
  await assert.rejects(save({...input,send:true,fields:{...complete,refType:''}}),/Reference type/);
  const kept=await save(input);
  missing.set('l2',['Candidate photo']);
  await assert.rejects(save({action:'send',ids:[kept.id]}),/Candidate photo/);
  missing.clear();
  const {batches:[batch]}=await save({action:'send',ids:[kept.id]});
  missing.set('l2',['Candidate photo']);
  const result=await save({action:'verify',batch:batch.id,otp:otpOf(batch.id)});
  assert.match(result.refused[0].reason,/Candidate photo/);
  assert.equal(updates.length,0);
});

/* Owner, 29 Dec 2026: "in the employee who are joined … the edit option for designation is still available … it should require
   the RHR OTP" (docs/Designation-Change-RHR-OTP-Preview.html, "Build all ten … a designation change needs only the RHR's OTP"). */
test('the designation of a joined employee is locked: only with a reason, alone it needs only the RHR\'s OTP, and it stands first in his list',async()=>{
  const form={id:'f1',version:7,status:'ACTIVE',designation:'',data:{officeData:{'Designation *':'TIPPER DRIVER'}}};
  const {service,joined,sent,audits,otpOf,requests,later}=fake({form,siteHr:personFormSiteHr});
  const view=await service.personForm(hr,get('l1'));
  assert.equal(view.designationLocked,true);assert.equal(view.siteHr,'Manohar Sheshrao Deoke','any other box of this junior goes to the Site HR first');
  // Without the reason it is refused, alone or with other boxes; nothing is kept.
  await assert.rejects(service.personFormSave(hr,{person:'l1',line:3,form:7,fields:{designation:'VOLVO DRIVER'}}),/The designation is locked/);
  await assert.rejects(service.personFormSave(hr,{person:'l1',line:3,form:7,designationReason:'ok',fields:{designation:'VOLVO DRIVER',branch:'CHANDRAPUR MAIN'}}),/is locked/);
  await assert.rejects(service.personFormSave(hr,{person:'l1',line:3,form:7,designationReason:'x'.repeat(201),fields:{designation:'VOLVO DRIVER'}}),/too long/);
  assert.equal(requests.length,0);
  // Alone, with its reason: straight to the RHR, though a junior of the site filled it.
  const kept=await service.personFormSave(hr,{person:'l1',line:3,form:7,send:true,designationReason:'  Promotion  ',fields:{designation:'VOLVO DRIVER'}});
  assert.equal(kept.stage,'RHR');assert.equal(kept.siteHr,null);assert.equal(kept.batch.step,'RHR');assert.deepEqual(kept.batch.sentTo,['Virat Singh']);
  assert.deepEqual(sent[0].usernames,['viratsingh']);
  assert.match(sent[0].message,/⚠ DESIGNATION CHANGE\n   Designation: TIPPER DRIVER → VOLVO DRIVER\n   Reason: Promotion/);
  assert.equal(joined.length,0,'nothing on the joining form before the OTP');
  const shown=await service.personForm(hr,get('l1'));
  assert.deepEqual(shown.waiting.designation,{from:'TIPPER DRIVER',to:'VOLVO DRIVER',reason:'Promotion'});assert.equal(shown.values.designation,'TIPPER DRIVER');
  assert.deepEqual((await list(service)).rows[0].designation,{from:'TIPPER DRIVER',to:'VOLVO DRIVER',reason:'Promotion'});
  await service.personFormSave(virat,{action:'verify',batch:kept.batch.id,otp:otpOf(kept.batch.id)});
  assert.deepEqual(joined[0].office,{'Designation *':'VOLVO DRIVER'});
  assert.deepEqual(audits.find(one=>one.action==='PERSON_FORM_KEPT').detail.designation,{from:'TIPPER DRIVER',to:'VOLVO DRIVER',reason:'Promotion'});
  assert.equal(audits.find(one=>one.action==='PERSON_FORM_SAVED').detail.designationReason,'Promotion');
});

test('a designation change kept with other boxes waits with them on their route; an Excel person\'s designation is locked too',async()=>{
  const form={id:'f1',version:7,status:'ACTIVE',designation:'',data:{officeData:{'Designation *':'TIPPER DRIVER'}}};
  const {service,requests}=fake({form,siteHr:personFormSiteHr});
  const mixed=await service.personFormSave(hr,{person:'l1',line:3,form:7,designationReason:'Change of work',fields:{designation:'VOLVO DRIVER',branch:'CHANDRAPUR MAIN'}});
  assert.equal(mixed.stage,'SITE','the other box keeps the Site HR\'s OTP first');
  assert.equal(requests.find(row=>row.id===mixed.id).changes.designation.reason,'Change of work');assert.equal(requests.find(row=>row.id===mixed.id).changes.branch.reason,undefined);
  // No joining form (owner, 30 Dec 2026: "Lock for everyone"): locked the same way; alone, straight to the RHR.
  const excel=fake({siteHr:personFormSiteHr});
  assert.equal((await excel.service.personForm(hr,get('l1'))).designationLocked,true);
  await assert.rejects(excel.service.personFormSave(hr,{person:'l1',line:3,form:null,fields:{designation:'VOLVO DRIVER'}}),/The designation is locked/);assert.equal(excel.requests.length,0);
  const plain=await excel.service.personFormSave(hr,{person:'l1',line:3,form:null,designationReason:'Promotion',fields:{designation:'VOLVO DRIVER'}});
  assert.equal(plain.stage,'RHR');assert.equal(excel.requests.find(row=>row.id===plain.id).changes.designation.reason,'Promotion');
});

test('in the RHR\'s message the designation changes stand first',()=>{
  const row=(code,changes)=>({employee_code:code,employee_name:'N '+code,site_name:'Majri OB',changes});
  const [message]=personOtpMessages({otp:'123456',requestedBy:'HR One',rows:[row('A1',{branch:{from:'',to:'MAIN'}}),row('A2',{designation:{from:'Executive',to:'Senior Executive',reason:'Promotion'}}),row('A3',{designation:{from:'HELPER',to:'FITTER'}})]});
  assert.match(message,/1\. A2 · N A2 · Majri OB\n   ⚠ DESIGNATION CHANGE\n   Designation: Executive → Senior Executive\n   Reason: Promotion\n2\. A1 /);
  assert.match(message,/3\. A3 · N A3 · Majri OB\n   Designation: HELPER → FITTER\n/,'a change kept before the lock (no reason) is a plain line');
});

/* Owner, 30 Dec 2026: "allow the driver or operator designation change with RHR OTP". Before, the form refused it for a
   person who is not a driver or operator today ("Update the designation in Employee Master … first"). */
test('a helper can be made a driver: the change is kept and goes for its OTPs, and the approver is told the licence comes after',async()=>{
  // A helper from Excel: with the reason, straight to the RHR. It was refused outright before.
  const {service,sent,requests}=fake({required:['designation'],siteHr:personFormSiteHr});
  const kept=await service.personFormSave(hr,{person:'l2',line:1,form:null,send:true,designationReason:'Change of work',fields:{designation:'TIPPER DRIVER'}});
  assert.equal(kept.waiting,true);assert.equal(kept.notSent,undefined);assert.equal(requests.length,1);
  assert.match(sent[0].message,/Designation: HELPER → TIPPER DRIVER\n   Reason: Change of work\n   ⚠ Becomes a driver \/ operator: the driving licence and its scan are entered after this OTP/);
  // A joined employee: with the reason, in the RHR's list.
  const [locked]=personOtpMessages({otp:'123456',requestedBy:'HR One',rows:[{employee_code:'A2',employee_name:'N',site_name:'Majri OB',changes:{designation:{from:'Executive',to:'Dozer Operator',reason:'Change of work'}}}]});
  assert.match(locked,/Reason: Change of work\n   ⚠ Becomes a driver \/ operator/);
  // One driver's designation to another is no such change.
  const [plain]=personOtpMessages({otp:'123456',requestedBy:'HR One',rows:[{employee_code:'A1',employee_name:'N',site_name:'Majri OB',changes:{designation:{from:'TIPPER DRIVER',to:'VOLVO DRIVER'}}}]});
  assert.ok(!plain.includes('Becomes a driver'));
});

/* 31 Dec 2026, six points of the employee form ("build this all 6 points"). */
test('point 1: the name and the date of joining on record change only with a reason, need the RHR\'s OTP alone, and the RHR sees each marked',async()=>{
  const {service,lines,sent,otpOf,updates,batches}=fake({siteHr:()=>({name:'Site HR',username:'site.hr'})});
  Object.assign(lines.l1,{name:'SAMPLE DRIVER'});Object.assign(lines.l1.data,{joiningDate:'01-05-2022',sourceOverrides:{...(lines.l1.data.sourceOverrides||{}),DOJ:'02-05-2022'}});
  const view=await service.personForm(hr,get('l1')),input={person:'l1',line:view.line,form:view.form};
  assert.equal(view.values.name,'SAMPLE DRIVER');assert.equal(view.values.joiningDate,'2022-05-02','as the Employee Master shows it: the Edit first');
  assert.ok(['name','joiningDate'].every(field=>view.lockedFields.includes(field)));
  await assert.rejects(service.personFormSave(hr,{...input,fields:{name:'SAMPLE DRIVER KUMAR'}}),/employee name is locked/);
  await assert.rejects(service.personFormSave(hr,{...input,fields:{joiningDate:'2022-06-01'},reasons:{joiningDate:'abc'}}),/date of joining is locked/);
  await assert.rejects(service.personFormSave(hr,{...input,fields:{name:'SAMPLE 1'},reasons:{name:'Spelling as per Aadhaar'}}),/no numbers/);
  await assert.rejects(service.personFormSave(hr,{...input,fields:{joiningDate:'1995-01-01',dob:'1990-01-01'},reasons:{joiningDate:'Wrong date in Excel'}}),/before the employee was 18/);
  const out=await service.personFormSave(hr,{...input,send:true,fields:{name:'SAMPLE DRIVER KUMAR',joiningDate:'2022-06-01'},reasons:{name:'Spelling as per Aadhaar',joiningDate:'Wrong date in Excel'}});
  assert.equal(out.stage,'RHR','a junior\'s change of locked details alone goes straight to the RHR');
  assert.match(sent[0].message,/NAME CHANGE\n {3}Employee name: SAMPLE DRIVER → SAMPLE DRIVER KUMAR\n {3}Reason: Spelling as per Aadhaar/);
  assert.match(sent[0].message,/JOINING DATE CHANGE\n {3}Date of joining: 02-05-2022 → 01-06-2022/);
  assert.equal(updates.length,0);
  await service.personFormSave(hr,{action:'verify',batch:batches[0].id,otp:otpOf(batches[0].id)});
  assert.equal(lines.l1.name,'SAMPLE DRIVER KUMAR');assert.equal(lines.l1.data.name,'SAMPLE DRIVER KUMAR');
  assert.equal(lines.l1.data.joiningDate,'01-06-2022');assert.ok(!('DOJ' in lines.l1.data.sourceOverrides),'the old Edit no longer hides the new date');
  assert.equal((await service.personForm(hr,get('l1'))).values.joiningDate,'2022-06-01');
  // With another box the change keeps its route: the Site HR first.
  const next=await service.personForm(hr,get('l1'));
  assert.equal((await service.personFormSave(hr,{person:'l1',line:next.line,form:next.form,fields:{name:'SAMPLE DRIVER',refName:'Self'},reasons:{name:'Back as it was'}})).stage,'SITE');
});

test('point 2: nothing changed but everything complete: final approval by OTP, no detail written, counted as approved',async()=>{
  const {service,updates,audits,sent,otpOf,person,requests}=fake();
  const view=await service.personForm(hr,get('l1')),input={action:'final',person:'l1',line:view.line,form:view.form,request:null,draftVersion:null,send:true};
  Object.assign(person,{group:'Drivers',dlNo:'MH34 20110045678',dlTill:'2026-12-20'});
  await assert.rejects(service.personFormSave(hr,input),/licence has expired/);
  person.dlTill='2026-12-21';
  const out=await service.personFormSave(hr,input);
  assert.match(sent[0].message,/FINAL APPROVAL/);assert.deepEqual(out.fields,['Final approval (no detail is changed)']);
  assert.equal((await list(service)).rows[0].final,true);
  await assert.rejects(service.personFormSave(hr,{...input,request:requests[0].id}),/already waiting/);
  const done=await service.personFormSave(hr,{action:'verify',batch:out.batch.id,otp:otpOf(out.batch.id)});
  assert.deepEqual(done.saved.map(one=>one.code),['CMLL90011']);assert.equal(updates.length,0,'no detail of the employee is written');
  const line=audits.find(one=>one.action==='UPDATE');
  assert.equal(line.detail.source,PERSON_OTP_SOURCE);assert.deepEqual(line.detail.fields,[]);
});

test('point 2: with something still missing there is no final approval',async()=>{
  const {service}=fake({scans:{lacking:async()=>new Map([['l1',['Candidate photo']]])}}),view=await service.personForm(hr,get('l1'));
  await assert.rejects(service.personFormSave(hr,{action:'final',person:'l1',line:view.line,form:view.form}),/Candidate photo/);
});

test('points 3 and 4: an incomplete draft is saved for the site with its progress; the second person is told and writes over nothing',async()=>{
  const {service,drafts,later,lines,audits}=fake({required:['fatherName','uan','refName'],scans:{lacking:async()=>new Map([['l1',['Candidate photo']]])}});
  const mine=await service.personForm(hr,get('l1')),input={action:'draft',person:'l1',line:mine.line,form:mine.form,request:null};
  assert.equal(mine.draftVersion,null);
  const first=await service.personFormSave(hr,{...input,draftVersion:null,fields:{fatherName:'RAM SAMPLE'}});
  assert.equal(first.version,1);
  // A colleague opens it, with who saved it and when.
  const theirs=await service.personForm(other,get('l1'));
  assert.deepEqual([theirs.draft,theirs.draftBy,theirs.draftVersion],[{fatherName:'RAM SAMPLE'},hr.name||hr.actor,1]);
  const shared=(await list(service)).shared;
  assert.deepEqual([shared.length,shared[0].total-shared[0].filled,shared[0].total],[1,shared[0].missing.length,8]);
  assert.ok(shared[0].missing.includes('Candidate photo')&&!shared[0].missing.includes('Father\'s name'));
  // The first person still has the form of before anybody saved: nothing is written over, by a draft, a kept change or a discard.
  later(1000);
  for(const stale of [{...input,draftVersion:null,fields:{fatherName:'SHYAM'}},{action:'dropDraft',person:'l1',draftVersion:7},{person:'l1',line:mine.line,form:mine.form,request:null,draftVersion:null,fields:{refName:'Self'}}])
    assert.equal((await service.personFormSave(other,stale)).conflict.what,'draft');
  assert.equal(drafts.get('l1').fields.fatherName,'RAM SAMPLE');
  // An older page sends no version: its own draft is replaced, another login's is not.
  assert.match((await service.personFormSave(other,{...input,fields:{fatherName:'SHYAM'}})).conflict.message,/saved a draft of this employee on .* Nothing was written over/);
  assert.equal((await service.personFormSave(other,{...input,draftVersion:1,fields:{fatherName:'RAM SAMPLE',refName:'Self'}})).version,2);
  // Another box saved on the record meanwhile does not throw the draft away; a box changed on record is left out and named.
  lines.l1.version++;lines.l1.data={...lines.l1.data,sourceOverrides:{...(lines.l1.data.sourceOverrides||{}),REFERENCENAME:'Someone else'}};
  const after=await service.personForm(hr,get('l1'));
  assert.deepEqual([after.draft,after.draftLeft],[{fatherName:'RAM SAMPLE'},['Reference name']]);
  assert.deepEqual(await service.personFormSave(hr,{action:'dropDraft',person:'l1',draftVersion:2}),{dropped:true});
  assert.equal(drafts.size,0);assert.ok(audits.some(one=>one.action==='PERSON_FORM_DRAFT_DISCARDED'));
});

test('point 4: a change kept by somebody else after the form was opened is not replaced silently',async()=>{
  const {service,requests}=fake(),view=await service.personForm(hr,get('l1')),input={person:'l1',line:view.line,form:view.form,request:null,draftVersion:null};
  await service.personFormSave(hr,{...input,fields:{refName:'First'}});
  const second=await service.personFormSave(other,{...input,fields:{refName:'Second'}});
  assert.equal(second.conflict.what,'request');assert.equal(requests.length,1);assert.equal(requests[0].status,'WAITING');
});

test('point 6: an expired licence does not stop the OTP of other details',async()=>{
  const {service,person}=fake();Object.assign(person,{group:'Drivers',dlNo:'MH34 20110045678',dlTill:'2020-01-01'});
  const view=await service.personForm(hr,get('l1'));assert.equal(view.licence.expired,true);
  assert.ok((await service.personFormSave(hr,{person:'l1',line:view.line,form:view.form,send:true,fields:{refName:'Self'}})).batch);
});
