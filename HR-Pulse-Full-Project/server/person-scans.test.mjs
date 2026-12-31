// The Aadhaar card scan and the driving licence scan of the employee form (person-scans.mjs). Every person below is made up.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createPersonScans,createEmployeeScans,CHECKLIST_OF,DOCUMENT_KINDS,scansMissing,SCAN_KINDS,AADHAAR_SCAN,LICENCE_SCAN,BANK_SCAN,PHOTO_SCAN} from './person-scans.mjs';
import {routeNeed} from './user-access-catalog.mjs';

const hr={actor:'hr1',name:'HR One',permissions:{site:'Majri OC',hrDesktopAccess:['Dashboard','Employee Master','Master Configuration']}};
const jpeg=(more=[1,2,3])=>Buffer.from([0xff,0xd8,0xff,0xe0,...more]).toString('base64');
const entry={source:'UPLOAD',name:'a.jpg',by:'HR One',at:'2026-12-29T06:00:00.000Z'};

function fake({joiningDocs=[]}={}){
  const scans=[],audits=[],failAudit={on:false};let clock=Date.parse('2026-12-29T06:00:00Z');
  const query=async(sql,params=[])=>{
    const q=sql.replace(/\s+/g,' ').trim();
    if(q.includes("kind='sites'"))return {rows:[{id:'s1'}]};
    if(q.startsWith('SELECT person_key,kind,name'))return {rows:scans.filter(row=>row.status==='ACTIVE'&&params[0].includes(row.person_key))};
    if(q.startsWith("SELECT data->>'employeeId' AS id"))return {rows:joiningDocs.filter(doc=>params[0].includes(doc.id)&&params[1].includes(doc.type))};
    if(q.startsWith('SELECT mime,name,data FROM hr_person_scans'))return {rows:scans.filter(row=>row.status==='ACTIVE'&&row.person_key===params[0]&&row.kind===params[1]).slice(-1)};
    if(q.startsWith("UPDATE hr_person_scans SET status='REPLACED'")){for(const row of scans)if(row.status==='ACTIVE'&&row.person_key===params[0]&&row.kind===params[1])row.status='REPLACED';return {};}
    if(q.startsWith('INSERT INTO hr_person_scans')){const [id,person_key,person_id,site_id,employee_code,employee_name,kind,mime,name,size,data,uploaded_by,uploaded_name,uploaded_at]=params;
      scans.push({id,person_key,person_id,site_id,employee_code,employee_name,kind,mime,name,size,data,uploaded_by,uploaded_name,uploaded_at,status:'ACTIVE'});return {rowCount:1};}
    if(q.startsWith('SELECT id,mime,name,data FROM hr_person_scans'))return {rows:scans.filter(row=>row.status==='ACTIVE'&&row.person_key===params[0]&&row.kind===params[1]).slice(-1)};
    if(q.startsWith('SELECT kind,name,uploaded_by,uploaded_name,uploaded_at FROM hr_person_scans'))return {rows:scans.filter(row=>row.status==='ACTIVE'&&row.person_key===params[0]).reverse()};
    if(q.startsWith("SELECT data->>'documentType' AS type,max(updated_at)")){
      assert.match(q,/kind='employeeDocuments' AND data->>'employeeId'=\$1/,'the documents index is used only with these words');
      return {rows:joiningDocs.filter(doc=>doc.id===params[0]&&params[1].includes(doc.type)&&doc.at).map(doc=>({type:doc.type,at:doc.at}))};}
    if(q.includes("'VIEW_DOCUMENT'")){if(failAudit.on)throw new Error('audit down');audits.push({action:'VIEW_DOCUMENT',kind:'employeeDocuments',record:params[1],detail:params[2]});return {rowCount:1};}
    if(q.startsWith('INSERT INTO hr_audit')){audits.push({action:params[1],kind:params[2],detail:params[4]});return {rowCount:1};}
    if(/^UPDATE|^INSERT|^SELECT/.test(q))throw new Error('The stand-in database does not know: '+q.slice(0,90));
    return {rows:[]};
  };
  const pool={query,connect:async()=>({query,release(){}})};
  const driver={id:'l1',number:'90011',joinedId:'',source:'register',siteId:'s1',site:'Majri OC',code:'CMLL90011',name:'SAMPLE DRIVER',group:'Drivers',gone:false};
  const helper={id:'l2',number:'90012',joinedId:'',source:'register',siteId:'s1',site:'Majri OC',code:'CMLL90012',name:'SAMPLE HELPER',group:'Others',gone:false};
  const joined={id:'l4',number:'90014',joinedId:'f4',source:'register',siteId:'s1',site:'Majri OC',code:'CMLL90014',name:'SAMPLE OPERATOR',group:'Operators',gone:false};
  const away={id:'l3',number:'90013',joinedId:'',source:'register',siteId:'s3',site:'Jayant OB',code:'CMLL90013',name:'SAMPLE AWAY',group:'Drivers',gone:false};
  const left={id:'l5',number:'90015',joinedId:'',source:'register',siteId:'s1',site:'Majri OC',code:'CMLL90015',name:'SAMPLE LEFT',group:'Drivers',gone:true};
  const all=[driver,helper,joined,away,left];
  const service=createPersonScans(pool,{now:()=>clock,people:async()=>({people:all,sites:[{id:'s1',code:'WCL-MAJRI',name:'Majri OC'},{id:'s3',code:'NCL-JAYANT',name:'Jayant OB'}],byId:new Map(all.map(one=>[one.id,one]))})});
  return {service,scans,audits,pool,failAudit,later:ms=>{clock+=ms;}};
}
const get=(id,file)=>new URLSearchParams(file?{person:id,file}:{person:id});

test('what is missing: the Aadhaar scan for everybody, the licence scan (front and back) only where a licence is asked',()=>{
  assert.deepEqual(scansMissing({aadhaar:null,licence:null,bank:entry,photo:entry}),[AADHAAR_SCAN]);
  assert.deepEqual(scansMissing({aadhaar:null,licence:null,bank:null,photo:entry}),[AADHAAR_SCAN,BANK_SCAN],'the passbook is asked of everybody');
  assert.deepEqual(scansMissing({aadhaar:entry,licence:null,bank:entry,photo:entry}),[]);
  assert.deepEqual(scansMissing({aadhaar:null,licence:{front:null,back:null,joining:false},bank:null,photo:entry}),[AADHAAR_SCAN,LICENCE_SCAN,BANK_SCAN]);
  assert.deepEqual(scansMissing({aadhaar:entry,licence:{front:entry,back:null,joining:false},bank:entry,photo:entry}),[LICENCE_SCAN],'the front alone is not the licence scan');
  assert.deepEqual(scansMissing({aadhaar:entry,licence:{front:entry,back:entry,joining:false},bank:entry,photo:entry}),[]);
  assert.deepEqual(scansMissing({aadhaar:entry,licence:{front:null,back:null,joining:true},bank:entry,photo:entry}),[],'the joining form\'s licence counts');
  assert.deepEqual(scansMissing({aadhaar:entry,licence:null,bank:entry,photo:null}),[PHOTO_SCAN],'the photo is asked of everybody');
  assert.deepEqual(scansMissing({aadhaar:null,licence:{front:null,back:null,joining:false},bank:null}),[AADHAAR_SCAN,LICENCE_SCAN,BANK_SCAN,PHOTO_SCAN],'in the order of the tiles');
  assert.deepEqual(Object.keys(SCAN_KINDS),['AADHAAR','DL_COMPLETE','DL_FRONT','DL_BACK','PASSBOOK','PHOTO']);
});

test('the route is governed as the form is: Edit on Employee Master, also to read',()=>{
  assert.deepEqual(routeNeed('GET','/api/person-scans',{}),routeNeed('GET','/api/person-form',{}));
  assert.equal(routeNeed('POST','/api/person-scans',{}).need,'edit');
});

test('a driver: both scans are missing, each upload is kept at once, and the licence needs front and back',async()=>{
  const {service,scans,audits}=fake();
  let view=await service.personScans(hr,get('l1'));
  assert.deepEqual(view.missing,[AADHAAR_SCAN,LICENCE_SCAN,BANK_SCAN,PHOTO_SCAN]);assert.equal(view.aadhaar,null);assert.equal(view.bank,null);assert.deepEqual(view.licence,{complete:null,front:null,back:null,joining:false});
  view=await service.personScanSave(hr,{person:'l1',kind:'AADHAAR',file:{name:'aadhaar.jpg',data:jpeg()}});
  assert.deepEqual(view.missing,[LICENCE_SCAN,BANK_SCAN,PHOTO_SCAN]);assert.equal(view.aadhaar.source,'UPLOAD');assert.equal(view.aadhaar.by,'HR One');assert.equal(view.aadhaar.name,'aadhaar.jpg');
  view=await service.personScanSave(hr,{person:'l1',kind:'DL_FRONT',file:{name:'front.jpg',data:jpeg()}});
  assert.deepEqual(view.missing,[LICENCE_SCAN,BANK_SCAN,PHOTO_SCAN],'the back is still missing');
  view=await service.personScanSave(hr,{person:'l1',kind:'DL_BACK',file:{name:'back.jpg',data:'data:image/jpeg;base64,'+jpeg()}});
  assert.deepEqual(view.missing,[BANK_SCAN,PHOTO_SCAN],'the passbook is asked of a driver too');
  assert.equal(scans.length,3);assert.ok(scans.every(row=>row.person_key==='n:90011'&&row.mime==='image/jpeg'&&row.uploaded_by==='hr1'));
  // The audit names the document and the file; it never holds the picture or a number.
  assert.deepEqual(audits.map(one=>one.action),['PERSON_SCAN_UPLOADED','PERSON_SCAN_UPLOADED','PERSON_SCAN_UPLOADED']);
  assert.deepEqual(audits[0].detail,{code:'CMLL90011',name:'SAMPLE DRIVER',site:'Majri OB',document:'Aadhaar card',file:'aadhaar.jpg',size:7});
});

test('a new scan takes the place of the old one, which is kept as REPLACED; View gives the file on record',async()=>{
  const {service,scans}=fake();
  await service.personScanSave(hr,{person:'l2',kind:'AADHAAR',file:{name:'old.jpg',data:jpeg([1])}});
  await service.personScanSave(hr,{person:'l2',kind:'AADHAAR',file:{name:'new.jpg',data:jpeg([9,9])}});
  assert.deepEqual(scans.map(row=>[row.name,row.status]),[['old.jpg','REPLACED'],['new.jpg','ACTIVE']]);
  const file=await service.personScans(hr,get('l2','AADHAAR'));
  assert.deepEqual([file.mime,file.name,file.data],['image/jpeg','new.jpg',jpeg([9,9])]);
  await assert.rejects(service.personScans(hr,get('l2','DL_FRONT')),/not on record/);
  await assert.rejects(service.personScans(hr,get('l2','PASSPORT')),/not known/);
});

test('other staff are asked the Aadhaar scan only, and a driving licence scan is refused for them',async()=>{
  const {service}=fake();
  const view=await service.personScans(hr,get('l2'));
  assert.equal(view.licence,null);assert.deepEqual(view.missing,[AADHAAR_SCAN,BANK_SCAN,PHOTO_SCAN]);
  await assert.rejects(service.personScanSave(hr,{person:'l2',kind:'DL_FRONT',file:{name:'f.jpg',data:jpeg()}}),/drivers and operators only/);
});

test('a joining form that holds the Aadhaar and the driving licence has them on record already',async()=>{
  const {service}=fake({joiningDocs:[{id:'f4',type:'Aadhaar (masked display)'},{id:'f4',type:'Driving licence'}]});
  const view=await service.personScans(hr,get('l4'));
  assert.deepEqual(view.missing,[BANK_SCAN,PHOTO_SCAN]);assert.equal(view.aadhaar.source,'JOINING');assert.equal(view.licence.joining,true);
  await assert.rejects(service.personScans(hr,get('l4','AADHAAR')),/joining form/);
  // Without the documents on the joining form the scans are asked as for anybody.
  assert.deepEqual((await fake().service.personScans(hr,get('l4'))).missing,[AADHAAR_SCAN,LICENCE_SCAN,BANK_SCAN,PHOTO_SCAN]);
});

test('who: Edit on Employee Master, a site of the login, an employee who has not left; and only a real picture or PDF',async()=>{
  const {service,scans}=fake();
  await assert.rejects(service.personScans({...hr,permissions:{site:'Majri OC',hrDesktopAccess:['Dashboard']}},get('l1')),error=>error.status===403);
  await assert.rejects(service.personScans(hr,get('l3')),error=>error.status===403&&/site assigned to your login/.test(error.message));
  await assert.rejects(service.personScanSave(hr,{person:'l3',kind:'AADHAAR',file:{name:'a.jpg',data:jpeg()}}),error=>error.status===403);
  await assert.rejects(service.personScans(hr,get('nobody')),error=>error.status===404);
  await assert.rejects(service.personScanSave(hr,{person:'l5',kind:'AADHAAR',file:{name:'a.jpg',data:jpeg()}}),error=>error.status===409&&/has left/.test(error.message));
  await assert.rejects(service.personScanSave(hr,{person:'l1',kind:'PAN',file:{name:'a.jpg',data:jpeg()}}),/Aadhaar card, the driving licence, the bank passbook or the candidate photo/);
  await assert.rejects(service.personScanSave(hr,{person:'l1',kind:'AADHAAR'}),/Add the Aadhaar card/);
  await assert.rejects(service.personScanSave(hr,{person:'l1',kind:'AADHAAR',file:{name:'a.txt',data:Buffer.from('hello there').toString('base64')}}),/PNG, JPEG or PDF/);
  await assert.rejects(service.personScanSave(hr,{person:'l1',kind:'DL_FRONT',file:{name:'big.jpg',data:Buffer.concat([Buffer.from([0xff,0xd8,0xff]),Buffer.alloc(2_100_000)]).toString('base64')}}),/larger than 2 MB/);
  assert.equal(scans.length,0,'nothing refused was kept');
});

test('for Send OTP: only the employees who lack a scan are named, each with what is missing; one who left is not asked',async()=>{
  const {service}=fake();
  await service.personScanSave(hr,{person:'l2',kind:'AADHAAR',file:{name:'a.jpg',data:jpeg()}});
  await service.personScanSave(hr,{person:'l2',kind:'PASSBOOK',file:{name:'p.jpg',data:jpeg()}});
  await service.personScanSave(hr,{person:'l1',kind:'AADHAAR',file:{name:'a.jpg',data:jpeg()}});
  const lack=await service.lacking(['l1','l2','l5','nobody']);
  assert.deepEqual([...lack],[['l1',[LICENCE_SCAN,BANK_SCAN,PHOTO_SCAN]],['l2',[PHOTO_SCAN]]]);
});

// 29 Dec 2026: the bank passbook scan, for everybody, mandatory as the Aadhaar scan is.
test('the bank passbook scan: asked of everybody, kept at once, replaced by a new one, and on record with the joining form\'s bank proof',async()=>{
  const {service,scans,audits}=fake();
  let view=await service.personScanSave(hr,{person:'l2',kind:'PASSBOOK',file:{name:'passbook.jpg',data:jpeg()}});
  assert.deepEqual(view.missing,[AADHAAR_SCAN,PHOTO_SCAN],'other staff: the passbook is on record, the Aadhaar is still asked');
  assert.equal(view.bank.source,'UPLOAD');assert.equal(view.bank.name,'passbook.jpg');assert.equal(view.bank.by,'HR One');
  assert.equal((await service.personScans(hr,get('l2','PASSBOOK'))).name,'passbook.jpg');
  view=await service.personScanSave(hr,{person:'l2',kind:'PASSBOOK',file:{name:'cheque.jpg',data:jpeg([4,5,6])}});
  assert.equal(view.bank.name,'cheque.jpg');
  assert.deepEqual(scans.map(row=>[row.kind,row.name,row.status]),[['PASSBOOK','passbook.jpg','REPLACED'],['PASSBOOK','cheque.jpg','ACTIVE']]);
  assert.equal(audits.at(-1).action,'PERSON_SCAN_UPLOADED');assert.equal(audits.at(-1).detail.document,'Bank passbook');
  await assert.rejects(service.personScanSave(hr,{person:'l2',kind:'PASSBOOK'}),/first page of the bank passbook, or a cancelled cheque/);
  await assert.rejects(service.personScanSave(hr,{person:'l5',kind:'PASSBOOK',file:{name:'p.jpg',data:jpeg()}}),error=>error.status===409&&/has left/.test(error.message));
  // The joining form's bank proof counts, under the name the checklist saves it by.
  const withForm=fake({joiningDocs:[{id:'f4',type:'Bank proof / cancelled cheque'}]});
  view=await withForm.service.personScans(hr,get('l4'));
  assert.equal(view.bank.source,'JOINING');assert.deepEqual(view.missing,[AADHAAR_SCAN,LICENCE_SCAN,PHOTO_SCAN]);
  await assert.rejects(withForm.service.personScans(hr,get('l4','PASSBOOK')),/joining form/);
});

// 29 Dec 2026: Employee Master › View › Document Checklist reads the same scans (createEmployeeScans).
const LINES={l1:{employeeId:'CMLL90011',name:'SAMPLE DRIVER'},l4:{employeeId:'CMPL090014',name:'SAMPLE OPERATOR'},odd:{employeeId:'TEMP/7',name:'SAMPLE ODD'}};
function checklist(world,{forms={}}={}){
  const asked=[];
  const read=createEmployeeScans(world.pool,{
    line:async(profile,id)=>{asked.push([profile.actor,id]);if(profile.actor==='other.site'||!LINES[id])throw Object.assign(new Error('Employee entry not found.'),{status:404});return LINES[id];},
    formOf:async id=>forms[id]||''});
  return {read,asked};
}
const viewer={actor:'viewer1',name:'Viewer One'};

/* 29 Dec 2026: "also add upload candidate photo also at side of bank passbook scan"; then, asked, "yes make candidate photo
   mandatory": asked of everybody, listed as missing, and Send OTP waits for it, as for the Aadhaar and passbook scans. */
test('the candidate photo: mandatory for everybody, a picture only, kept at once, replaced by a new one, and Send OTP waits for it',async()=>{
  const {service,scans,audits}=fake();
  let status=await service.personScans(hr,get('l2'));
  assert.equal(status.photo,null);assert.deepEqual(status.missing,[AADHAAR_SCAN,BANK_SCAN,PHOTO_SCAN]);
  await assert.rejects(service.personScanSave(hr,{person:'l2',kind:'PHOTO',file:{name:'p.pdf',data:Buffer.from('%PDF-1.4 x').toString('base64')}}),/JPG or PNG picture, not a PDF/);
  await assert.rejects(service.personScanSave(hr,{person:'l2',kind:'PHOTO'}),/photo of the employee/);
  // With the Aadhaar and the passbook on record the photo alone still stops Send OTP.
  await service.personScanSave(hr,{person:'l2',kind:'AADHAAR',file:{name:'a.jpg',data:jpeg()}});await service.personScanSave(hr,{person:'l2',kind:'PASSBOOK',file:{name:'b.jpg',data:jpeg()}});
  assert.deepEqual([...await service.lacking(['l2'])],[['l2',[PHOTO_SCAN]]]);
  status=await service.personScanSave(hr,{person:'l2',kind:'PHOTO',file:{name:'face.jpg',data:jpeg()}});
  assert.equal(status.photo.source,'UPLOAD');assert.equal(status.photo.name,'face.jpg');assert.equal(status.photo.by,'HR One');
  assert.deepEqual(status.missing,[]);assert.equal((await service.lacking(['l2'])).size,0,'with the photo nothing is lacking');
  assert.equal(audits.at(-1).detail.document,'Candidate photo');
  await service.personScanSave(hr,{person:'l2',kind:'PHOTO',file:{name:'face2.jpg',data:jpeg([9])}});
  assert.deepEqual(scans.filter(row=>row.kind==='PHOTO').map(row=>row.status),['REPLACED','ACTIVE']);
  assert.equal((await service.personScans(hr,get('l2','PHOTO'))).name,'face2.jpg');
  // The joining form's Candidate photo counts as on record; and the photo stands on the checklist under Candidate photo.
  const withForm=fake({joiningDocs:[{id:'f4',type:'Candidate photo'}]}),joined=await withForm.service.personScans(hr,get('l4'));
  assert.equal(joined.photo.source,'JOINING');assert.ok(!joined.missing.includes(PHOTO_SCAN));
  assert.equal(CHECKLIST_OF.PHOTO,'Candidate photo');
});

test('the checklist lists the scans of the employee form under the checklist\'s own lines, in the checklist\'s order, never the file',async()=>{
  const world=fake(),{read}=checklist(world);
  assert.deepEqual(await read(viewer,'l1',new URLSearchParams()),{documents:[],mayAdd:false},'nothing uploaded: nothing listed');
  await world.service.personScanSave(hr,{person:'l1',kind:'PASSBOOK',file:{name:'pass.jpg',mime:'image/jpeg',data:jpeg()}});
  await world.service.personScanSave(hr,{person:'l1',kind:'DL_BACK',file:{name:'back.jpg',mime:'image/jpeg',data:jpeg()}});
  await world.service.personScanSave(hr,{person:'l1',kind:'AADHAAR',file:{name:'old.jpg',mime:'image/jpeg',data:jpeg()}});
  world.later(60_000);
  await world.service.personScanSave(hr,{person:'l1',kind:'AADHAAR',file:{name:'new.jpg',mime:'image/jpeg',data:jpeg([9])}});
  const {documents}=await read(viewer,'l1',new URLSearchParams());
  assert.deepEqual(documents.map(one=>[one.kind,one.documentType,one.title,one.name,one.by,one.joiningNewer]),[
    ['AADHAAR','Aadhaar (masked display)','Aadhaar card','new.jpg','HR One',false],
    ['DL_BACK','Driving licence','Driving licence (back)','back.jpg','HR One',false],
    ['PASSBOOK','Bank proof / cancelled cheque','Bank passbook','pass.jpg','HR One',false]],'Scan again is what the checklist shows');
  assert.ok(documents.every(one=>!('data' in one)&&!('content' in one)));
  assert.deepEqual(Object.values(CHECKLIST_OF).filter((name,index,all)=>all.indexOf(name)===index),['Aadhaar (masked display)','Driving licence','Bank proof / cancelled cheque','Candidate photo',...Object.values(DOCUMENT_KINDS)]);
});

test('a scan opens with a line in the Audit Trail, and not at all when the line cannot be written',async()=>{
  const world=fake(),{read}=checklist(world);
  await world.service.personScanSave(hr,{person:'l1',kind:'AADHAAR',file:{name:'card.jpg',mime:'image/jpeg',data:jpeg([7,7])}});
  const before=world.audits.length;
  const file=await read(viewer,'l1',new URLSearchParams({kind:'AADHAAR'}));
  assert.deepEqual([file.name,file.mime,file.content],['card.jpg','image/jpeg',jpeg([7,7])]);
  const line=world.audits.at(-1);
  assert.equal(world.audits.length,before+1);
  assert.deepEqual([line.action,line.kind,line.record],['VIEW_DOCUMENT','employeeDocuments',world.scans[0].id]);
  assert.deepEqual(line.detail,{employeeCode:'CMLL90011',employeeName:'SAMPLE DRIVER',documentType:'Aadhaar (masked display)',scan:'Aadhaar card',name:'card.jpg'});
  await assert.rejects(read(viewer,'l1',new URLSearchParams({kind:'DL_FRONT'})),{status:404},'not uploaded');
  await assert.rejects(read(viewer,'l1',new URLSearchParams({kind:'PAN'})),{status:404},'not a scan of the form');
  assert.equal(world.audits.length,before+1,'a refusal writes no line');
  world.failAudit.on=true;
  await assert.rejects(read(viewer,'l1',new URLSearchParams({kind:'AADHAAR'})),/audit down/);
});

test('who: only a login that Employee Master lets open the employee; the scan is found by the number, however the ID is written',async()=>{
  const world=fake(),{read,asked}=checklist(world);
  await world.service.personScanSave(hr,{person:'l4',kind:'AADHAAR',file:{name:'op.jpg',mime:'image/jpeg',data:jpeg()}});
  await assert.rejects(read({actor:'other.site'},'l4',new URLSearchParams()),{status:404});
  await assert.rejects(read({actor:'other.site'},'l4',new URLSearchParams({kind:'AADHAAR'})),{status:404});
  assert.equal(world.audits.filter(one=>one.action==='VIEW_DOCUMENT').length,0);
  assert.deepEqual(asked.at(-1),['other.site','l4'],'the access check is asked before anything is read');
  assert.equal((await read(viewer,'l4',new URLSearchParams())).documents[0].name,'op.jpg','CMPL090014 is number 90014');
  // An ID that is no number: kept by the line's own id.
  world.scans.push({id:'x1',person_key:'id:odd',kind:'PASSBOOK',name:'odd.pdf',mime:'application/pdf',data:Buffer.from('%PDF'),uploaded_by:'hr1',uploaded_name:'',uploaded_at:new Date('2026-12-29T07:00:00Z'),status:'ACTIVE'});
  assert.deepEqual((await read(viewer,'odd',new URLSearchParams())).documents.map(one=>[one.kind,one.by]),[['PASSBOOK','hr1']]);
});

test('both on record: the list says when the joining form holds the newer file of that line',async()=>{
  const world=fake({joiningDocs:[{id:'f4',type:'Aadhaar (masked display)',at:'2026-12-30T00:00:00Z'},{id:'f4',type:'Bank proof / cancelled cheque',at:'2026-11-01T00:00:00Z'}]});
  const {read}=checklist(world,{forms:{l4:'f4'}});
  await world.service.personScanSave(hr,{person:'l4',kind:'AADHAAR',file:{name:'a.jpg',mime:'image/jpeg',data:jpeg()}});
  await world.service.personScanSave(hr,{person:'l4',kind:'PASSBOOK',file:{name:'p.jpg',mime:'image/jpeg',data:jpeg()}});
  const {documents}=await read(viewer,'l4',new URLSearchParams());
  assert.deepEqual(documents.map(one=>[one.kind,one.joiningNewer]),[['AADHAAR',true],['PASSBOOK',false]]);
});

test('the route is governed as Employee Master\'s View is',()=>{
  const id='11111111-1111-1111-1111-111111111111';
  assert.deepEqual(routeNeed('GET','/api/employee-master-register/'+id+'/scans',{}),routeNeed('GET','/api/employee-master-register/'+id,{}));
});

test('one combined licence counts once, opens and replaces separate scans without treating a lone front as complete',async()=>{
  const {service,scans}=fake();
  const save=kind=>service.personScanSave(hr,{person:'l1',kind,file:{name:kind+'.jpg',data:jpeg()}});
  await save('DL_FRONT');await save('DL_BACK');
  const status=await save('DL_COMPLETE');
  assert.equal(status.missing.includes(LICENCE_SCAN),false);
  assert.equal(status.licence.complete.name,'DL_COMPLETE.jpg');
  assert.deepEqual(scans.filter(s=>s.status==='ACTIVE').map(s=>s.kind),['DL_COMPLETE']);
  assert.equal((await service.personScans(hr,get('l1','DL_COMPLETE'))).name,'DL_COMPLETE.jpg');
  assert.equal(CHECKLIST_OF.DL_COMPLETE,'Driving licence');
  assert.ok((await save('DL_FRONT')).missing.includes(LICENCE_SCAN));
  assert.equal((await save('DL_BACK')).missing.includes(LICENCE_SCAN),false);
});

/* 31 Dec 2026: Document Checklist › Upload documents keeps any line of the checklist. */
test('the checklist upload keeps every document under its own name, and asks nothing more of the employee form',async()=>{
  const world=fake(),{service,scans,audits}=world;
  const save=(person,kind,more={})=>service.personScanSave(hr,{person,kind,checklist:true,file:{name:kind+'.jpg',data:jpeg()},...more});
  const before=(await service.personScans(hr,get('l2'))).missing;
  for(const kind of Object.keys(DOCUMENT_KINDS))await save('l2',kind);
  assert.deepEqual((await service.personScans(hr,get('l2'))).missing,before,'PAN and the others are not asked by the form');
  assert.equal(scans.length,12);
  await save('l2','PAN');
  assert.deepEqual(scans.filter(row=>row.kind==='PAN').map(row=>row.status),['REPLACED','ACTIVE'],'the earlier one is kept');
  assert.equal(audits.at(-1).detail.document,'PAN');assert.equal(audits.at(-1).detail.source,'Document Checklist upload');
  // The licence of other staff is kept on the checklist; the form still asks none of them.
  const status=await save('l2','DL_COMPLETE');assert.equal(status.licence,null);
  const list=createEmployeeScans(world.pool,{line:async()=>({employeeId:'CMLL90012',name:'SAMPLE HELPER'})});
  const {documents,mayAdd}=await list(hr,'l2',new URLSearchParams());
  assert.equal(mayAdd,true);assert.equal(documents.length,13);
  assert.deepEqual(documents.filter(one=>one.kind==='PAN').map(one=>[one.documentType,one.title]),[['PAN','PAN']]);
  assert.equal((await list(hr,'l2',new URLSearchParams({kind:'PAN'}))).name,'PAN.jpg');
  assert.equal((await list({...hr,permissions:{site:'Majri OC',hrDesktopAccess:['Employee Master']}},'l2',new URLSearchParams())).mayAdd,false,'a login that only reads gets no upload');
});

test('the checklist upload keeps the rules of every upload; without its mark the form\'s own route takes only its six',async()=>{
  const {service,scans}=fake(),file={name:'a.jpg',data:jpeg()};
  await assert.rejects(service.personScanSave(hr,{person:'l1',kind:'PAN',file}),/Choose the Aadhaar card/);
  await assert.rejects(service.personScanSave(hr,{person:'l1',kind:'OTHER',checklist:true,file}),error=>error.status===400);
  await assert.rejects(service.personScanSave(hr,{person:'l3',kind:'PAN',checklist:true,file}),error=>error.status===403);
  await assert.rejects(service.personScanSave(hr,{person:'l5',kind:'PAN',checklist:true,file}),error=>error.status===409);
  await assert.rejects(service.personScanSave(hr,{person:'l1',kind:'PAN',checklist:true,file:{name:'a.exe',data:Buffer.from('MZ and more').toString('base64')}}),/PNG, JPEG or PDF/);
  assert.equal(scans.length,0);
});
