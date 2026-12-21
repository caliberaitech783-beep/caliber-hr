// The employee's form on the HR Analytics person card (person-form.mjs). Every person and number below is made up.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {cleanPersonField,mayEditPerson,personFormValues,createPersonForm,PERSON_FORM_FIELDS} from './person-form.mjs';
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
  assert.deepEqual(values,{designation:'TIPPER DRIVER',uan:'100200300400',pan:'ABCPS1234K',bankName:'State Bank',ifscCode:'SBIN0001234',branch:'',accountNo:'30123456789',
    vtcNo:'',vtcTill:'2027-06-30',refType:'',refName:'R Sharma'});
  // Written under the column the workbook already uses; a box the workbook never had goes under the tab's own column.
  assert.equal(keys.uan,'UANNO');assert.equal(keys.vtcTill,'VTCDATETO');assert.equal(keys.refName,'REFERREDBY');assert.equal(keys.vtcNo,'VTCERTIFICATENO');assert.equal(keys.pan,'PANNO');
  const form={id:'f1',version:2,data:{designationTitle:'',officeData:{'Designation *':'DOZER OPERATOR','UAN':'999900001111','New Account No':'555566667777','Bank Account No':'1'}}};
  const both=personFormValues(line,form).values;
  assert.equal(both.designation,'DOZER OPERATOR');assert.equal(both.uan,'999900001111');assert.equal(both.accountNo,'555566667777');
  assert.equal(both.bankName,'State Bank','a blank of the form never hides the line');
});

function fake({form=null}={}){
  const audits=[],updates=[],joined=[];let version=line.version;
  const query=async(sql,params)=>{
    if(sql.includes("kind='sites'"))return {rows:[{id:'s1'}]};
    if(sql.includes('FROM hr_employee_master_register'))return {rows:[{...line,version}]};
    if(sql.includes('FROM hr_records e'))return {rows:form?[form]:[]};
    if(sql.startsWith('UPDATE hr_employee_master_register')){updates.push(JSON.parse(params[1]));version++;return {rowCount:1};}
    if(sql.includes('INSERT INTO hr_audit')){audits.push({action:/'([A-Z_]+)'/.exec(sql)[1],detail:params[2]});return {rowCount:1};}
    return {rows:[]};
  };
  const pool={query,connect:async()=>({query,release(){}})};
  const person={id:'l1',joinedId:form?'f1':'',source:'register',siteId:'s1',site:'Majri OC',code:'CMLL90011',name:'SAMPLE DRIVER',gone:false};
  let forgot=0;
  const service=createPersonForm(pool,{now:()=>Date.parse('2026-12-21T06:00:00Z'),people:async()=>({sites:[{id:'s1',code:'WCL-MAJRI',name:'Majri OC'}],byId:new Map([['l1',person]])}),saved:()=>{forgot++;},
    writeJoined:async(db,profile,id,v,office)=>{joined.push({id,v,office});}});
  return {service,audits,updates,joined,person,forgot:()=>forgot};
}
const get=id=>new URLSearchParams({person:id});

test('an Excel person: the changed boxes are saved on the line, and the audit never holds a bank, UAN or PAN number',async()=>{
  const {service,audits,updates,forgot}=fake();
  const view=await service.personForm(hr,get('l1'));
  assert.equal(view.person.source,'Imported from Excel');assert.equal(view.line,3);assert.equal(view.values.uan,'100200300400');
  const out=await service.personFormSave(hr,{person:'l1',line:3,form:null,fields:{...view.values,designation:'VOLVO DRIVER',accountNo:'40123456780',pan:'abcps9999k',vtcNo:'VT/26/0412',vtcTill:'2028-01-31',refType:'Employee'}});
  assert.deepEqual(out.fields,['Designation','PAN','Account no.','VT certificate no.','VTC valid upto','Reference type']);
  assert.deepEqual(updates[0],{designation:'VOLVO DRIVER',accountNo:'40123456780',sourceOverrides:{PANNO:'ABCPS9999K',VTCERTIFICATENO:'VT/26/0412',VTCDATETO:'31-01-2028',REFERENCETYPE:'Employee'}});
  const told=audits.find(one=>one.action==='PERSON_FORM_SAVED').detail;
  assert.deepEqual(told.changes.designation,{from:'TIPPER DRIVER',to:'VOLVO DRIVER'});
  assert.ok(!JSON.stringify(audits).includes('40123456780')&&!JSON.stringify(audits).includes('ABCPS9999K'));
  assert.equal(forgot(),1,'the Dashboard reads the people again');
});

test('refused: no change, a stale form, an emptied box, half a bank, another site, a login without Edit',async()=>{
  const {service,person,updates}=fake();
  const view=await service.personForm(hr,get('l1')),save=(fields,more={})=>service.personFormSave(hr,{person:'l1',line:3,form:null,fields:{...view.values,...fields},...more});
  await assert.rejects(save({}),/Make a change/);
  await assert.rejects(save({uan:'100200300401'},{line:2}),/changed while the form was open/);
  await assert.rejects(save({uan:''}),/UAN cannot be emptied here/);
  await assert.rejects(save({uan:'12'}),/12 digits/);
  person.siteId='s2';
  await assert.rejects(save({uan:'100200300401'}),/not at a site assigned/);
  person.siteId='s1';person.gone=true;
  await assert.rejects(save({uan:'100200300401'}),/has left/);
  await assert.rejects(service.personForm({...hr,permissions:{hrDesktopAccess:['Dashboard']}},get('l1')),/Edit on Employee Master/);
  assert.equal(updates.length,0);
  const empty=fake();empty.person.gone=false;
  line.data.sources[0].fields=line.data.sources[0].fields.filter(([label])=>!/bank|ifsc|account/i.test(label));
  const blank=await empty.service.personForm(hr,get('l1'));
  await assert.rejects(empty.service.personFormSave(hr,{person:'l1',line:3,form:null,fields:{...blank.values,accountNo:'40123456780'}}),/go together/);
});

test('a person with a joining form: saved on the form under its own headings, and on the line too',async()=>{
  const form={id:'f1',version:7,status:'ACTIVE',designation:'',data:{officeData:{'Designation *':'TIPPER DRIVER'}}};
  const {service,joined,updates}=fake({form});
  const view=await service.personForm(hr,get('l1'));
  assert.equal(view.person.source,'Joining form');assert.equal(view.form,7);
  await service.personFormSave(hr,{person:'l1',line:3,form:7,fields:{...view.values,bankName:'Bank of India',ifscCode:'BKID0008765',accountNo:'876510110001234',refName:'R Sharma (CMLL4021)'}});
  assert.deepEqual(joined[0],{id:'f1',v:7,office:{'Bank Name':'Bank of India','IFSC Code':'BKID0008765','New Account No':'876510110001234','Reference Name':'R Sharma (CMLL4021)'}});
  assert.equal(updates[0].bankName,'Bank of India');assert.equal(updates[0].sourceOverrides.REFERREDBY,'R Sharma (CMLL4021)','under the column the workbook already uses');
  assert.ok(Object.values(PERSON_FORM_FIELDS).every(spec=>spec.office.length&&(spec.line||spec.source)));
});
