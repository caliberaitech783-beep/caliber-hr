import test from 'node:test';
import assert from 'node:assert/strict';
import {ownOfficeCodes,seesEveryOffice,dashboardScope} from './dashboard-scope.mjs';
import {joiningRow} from './dashboard-joinings.mjs';
import {alertStatus,employeeAlerts,siteAndVehicleAlerts,latestDate,createDocumentAlerts,SITE_DOCUMENTS,VEHICLE_DOCUMENTS} from './document-alerts.mjs';

const hierarchy=[{code:'WCL-MAJRI',data:{steps:[{label:'HR Manager',approvers:['sitehr']},{label:'Office HR — either one',approvers:['officehr']},
  {label:'HR Manager — either one',approvers:['viratsingh']}]}},{code:'CMLL-CO',data:{steps:[{label:'HR Manager',approvers:['regional']}]}}];

test('Office HR and Site HR see their own office; Regional HR and Directors see every office',async()=>{
  assert.deepEqual(ownOfficeCodes('officehr',hierarchy),['WCL-MAJRI']);
  assert.deepEqual(ownOfficeCodes('SiteHR',hierarchy),['WCL-MAJRI']);
  assert.deepEqual(ownOfficeCodes('mayuriumate',hierarchy),['CMLL-CO']);
  assert.deepEqual(ownOfficeCodes('regional',hierarchy),[]);
  assert.equal(seesEveryOffice('viratsingh'),true);
  assert.equal(seesEveryOffice('mohitchadda'),true);
  assert.equal(seesEveryOffice('officehr'),false);
  const db={query:async sql=>sql.includes('joiningHierarchies')?{rows:hierarchy}:{rows:[{id:'majri'}]}};
  const login=actor=>({actor,role:'admin',permissions:{hrDesktopAccess:['Employee Master','Dashboard']}});
  assert.deepEqual(await dashboardScope(db,login('officehr')),{all:false,ids:['majri']});
  assert.deepEqual(await dashboardScope(db,login('rahulchadda')),{all:true,ids:null});
});

test('a pending joining names who it waits for, its missing attachments and its mistakes',()=>{
  const row=joiningRow({id:'1',code:'CMLL22501',name:'Ram',status:'PENDING',site_name:'Majri OC',kept:[],
      office:{'Designation *':'Dumper Operator','Mobile *':'123','Employee Category':'Operator'},updated_at:'2026-12-01'},
    {state:'PENDING',stage:1,approval_steps:[{label:'HR Manager',approvers:['a']},{label:'Project Manager',approvers:['pm']}],created_at:'2026-12-02'},
    new Set(['Candidate photo']));
  assert.equal(row.step,'Project Manager');
  assert.deepEqual(row.waitingOn,['pm']);
  assert.deepEqual(row.attachments,['Aadhaar (masked display)','Driving licence']);
  assert.ok(row.errors.includes('Mobile number must be 10 digits'));
  assert.ok(row.errors.includes('UAN missing'));
  assert.ok(row.errors.includes('VTC certificate number missing'));
});

test('expiry: expired, this month, later and unreadable',()=>{
  assert.equal(alertStatus('2026-11-30','2026-12-12'),'Expired');
  assert.equal(alertStatus('2026-12-31','2026-12-12'),'Expires this month');
  assert.equal(alertStatus('2027-01-01','2026-12-12'),'');
  assert.equal(alertStatus('','2026-12-12'),'Pending');
  assert.equal(latestDate(['01-01-2027, 05-06-2028','5/1/19']),'2028-06-05');
});

test('an operator is asked for VTC, IME and DL; office employees for none',()=>{
  const person={siteId:'s',site:'Majri OC',siteCode:'WCL-MAJRI',name:'Ram',code:'CMLL1',category:'Operator',designation:'',department:'',
    office:{'VTC Valid Upto':'2026-12-20'},sheet:{IMEEXPIREDDATE:['01.02.2028'],DLVALIDUPTO:['01-01-2026']}};
  assert.deepEqual(employeeAlerts(person,'2026-12-12').map(a=>[a.docType,a.status,a.expiry]),
    [['VTC','Expires this month','2026-12-20'],['Driving licence','Expired','2026-01-01']]);
  assert.deepEqual(employeeAlerts({...person,siteCode:'CMLL-CO'},'2026-12-12'),[]);
});

test('every site is asked for its four documents and every vehicle for its five',()=>{
  const sites=[{id:'s',code:'WCL-MAJRI',name:'Majri OC'},{id:'o',code:'CMLL-CO',name:'Nagpur Office'}];
  const entries=[{siteId:'s',category:'SITE',docType:'WC Policy',vehicleNo:'',expiry:'2027-05-01',hasFile:true},
    {siteId:'s',category:'SITE',docType:'GMC / GPA Policy',vehicleNo:'',expiry:'2027-05-01',hasFile:false},
    {siteId:'s',category:'VEHICLE',docType:'PUC',vehicleNo:'MH 34 AB 1234',expiry:'2026-12-15',hasFile:true}];
  const alerts=siteAndVehicleAlerts(sites,entries,'2026-12-12');
  const site=alerts.filter(a=>a.category==='SITE');
  assert.equal(site.length,SITE_DOCUMENTS.length-1);
  assert.equal(site.find(a=>a.docType==='GMC / GPA Policy').status,'Not uploaded');
  const vehicle=alerts.filter(a=>a.category==='VEHICLE');
  assert.equal(vehicle.length,VEHICLE_DOCUMENTS.length);
  assert.equal(vehicle.find(a=>a.docType==='PUC').status,'Expires this month');
  assert.equal(vehicle[0].vehicleNo,'MH 34 AB 1234');
});

test('a document is saved only for a site of the login',async()=>{
  const added=[];
  const query=async(sql,values)=>{
    if(sql.includes('joiningHierarchies'))return {rows:hierarchy};
    if(sql.includes("kind='sites' AND code=ANY"))return {rows:[{id:'11111111-1111-1111-1111-111111111111'}]};
    if(sql.includes("kind='sites' AND status"))return {rows:[{id:'11111111-1111-1111-1111-111111111111',code:'WCL-MAJRI',name:'Majri OC'},{id:'22222222-2222-2222-2222-222222222222',code:'WCL-SASTI',name:'Sasti OC'}]};
    if(sql.startsWith('INSERT INTO hr_site_documents'))added.push(values);
    return {rows:[]};
  };
  const service=createDocumentAlerts({query,connect:async()=>({query,release(){}})});
  const profile={actor:'officehr',role:'admin',permissions:{hrDesktopAccess:['Employee Master']}};
  const line={action:'save',category:'SITE',docType:'WC Policy',expiry:'2027-01-31',siteId:'11111111-1111-1111-1111-111111111111'};
  assert.deepEqual(await service.siteDocuments(profile,new URLSearchParams(),line),{added:1});
  assert.equal(added[0][6],'2027-01-31');
  await assert.rejects(service.siteDocuments(profile,new URLSearchParams(),{...line,siteId:'22222222-2222-2222-2222-222222222222'}),/outside your assigned sites/);
});
