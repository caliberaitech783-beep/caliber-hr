// Employee Master › Assets (owner, 15 Dec 2026: "mujhe user ko laptop, desktop ya mobile dena hai....ye sabhi asset
// details employee master me chahiye"): an asset is given by Employee ID to anyone Employee Master lists.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {transition} from './asset-domain.mjs';
import {createAssets,heldLine} from './assets.mjs';

const hr={actor:'hr.user',assignedRole:'HR',permissions:{}};
const SITE='11111111-1111-1111-1111-111111111111',OTHER='22222222-2222-2222-2222-222222222222';
const ASSET='33333333-3333-3333-3333-333333333333',LAPTOP='44444444-4444-4444-4444-444444444444';

/** A database that answers the statements of assets.mjs from a few lines kept in memory. */
function fakePool({register=[],joined=[],assets=[],reserved=[]}={}){
  const writes=[];
  const query=async(sql,args=[])=>{
    if(/^(BEGIN|COMMIT|ROLLBACK)/.test(sql))return {rows:[]};
    if(/jsonb_each_text\(COALESCE\(e.data->'officeData'/.test(sql))return {rows:reserved};
    if(/SELECT id FROM hr_records WHERE kind='sites' AND \(lower\(code\)/.test(sql))return {rows:args[0].includes(OTHER)?[{id:OTHER}]:[]};
    if(/FROM hr_records e LEFT JOIN hr_records s/.test(sql))return {rows:joined.filter(e=>e.number===args[0])};
    if(/FROM hr_employee_master_register WHERE hr_employee_number/.test(sql))return {rows:register.filter(l=>l.number===args[0])};
    if(/SELECT \* FROM hr_asset_register WHERE id=\$1/.test(sql))return {rows:assets.filter(x=>x.id===args[0])};
    if(/SELECT \* FROM hr_asset_categories WHERE id=\$1/.test(sql))return {rows:args[0]===LAPTOP?[{id:LAPTOP,name:'Laptop',prefix:'LAP',data:{rate:40,method:'WDV',serialMandatory:true,fields:[]}}]:[]};
    if(/FROM hr_records WHERE id=\$1 AND kind='sites'/.test(sql))return {rows:[SITE,OTHER].includes(args[0])?[{id:args[0]}]:[]};
    if(/kind='condition' AND name=\$1/.test(sql))return {rows:[{name:args[0],id:'c'}],rowCount:1};
    if(/lower\(serial\)=lower/.test(sql))return {rows:[],rowCount:0};
    if(/INSERT INTO hr_asset_counters/.test(sql))return {rows:[{value:7}]};
    if(/INSERT INTO hr_asset_register/.test(sql)){assets.push({id:args[0],tag:args[1],category_id:args[2],serial:args[3],site_id:args[4],status:'Available',version:1,data:args[5],employee_id:null,holder_number:null});return {rows:[]};}
    if(/^UPDATE hr_asset_register SET status/.test(sql)){writes.push(args);const a=assets.find(x=>x.id===args[0]);Object.assign(a,{status:args[1],employee_id:args[2],holder_number:args[3],data:args[4],version:a.version+1});return {rows:[]};}
    if(/INSERT INTO hr_asset_movements|INSERT INTO hr_audit/.test(sql))return {rows:[]};
    throw new Error('Unexpected statement: '+sql.slice(0,90));
  };
  return {writes,assets,query,connect:async()=>({query,release(){}})};
}
const line=(over={})=>({id:'r1',number:'9876',site_id:SITE,site_code:'WCL-MAJRI',site_name:'Majri OB',name:'Ramesh Kumar',data:{employeeId:'CMLL9876',status:'ACTIVE'},...over});
const available=()=>({id:ASSET,tag:'LAP-0001',category_id:LAPTOP,serial:'SN1',site_id:SITE,status:'Available',version:3,employee_id:null,holder_number:null,data:{name:'Laptop',condition:'Good'}});

test('a laptop in stock is given to an imported Employee Master employee by Employee ID',async()=>{
  const pool=fakePool({register:[line()],assets:[available()]});
  const result=await createAssets(pool).assetApi(hr,'give','POST',{employeeId:'CMPL09876',assetId:ASSET,version:3,notes:'At joining'});
  assert.equal(result.tag,'LAP-0001');
  const a=pool.assets[0];
  assert.equal(a.status,'Assigned');assert.equal(a.employee_id,null);assert.equal(a.holder_number,'9876');
  assert.deepEqual({code:a.data.holder.code,name:a.data.holder.name,site:a.data.holder.site},{code:'CMLL9876',name:'Ramesh Kumar',site:'Majri OB'});
  assert.match(a.data.issuedOn,/^\d{4}-\d{2}-\d{2}$/);assert.equal(a.data.issuedBy,'hr.user');
  const shown=heldLine({...a,category:'Laptop'});
  assert.equal(shown.number,'9876');assert.equal(shown.holder.code,'CMLL9876');assert.equal(shown.lost,false);
});

test('a new mobile is entered and given in one go, at the employee\'s site',async()=>{
  const pool=fakePool({register:[line()]});
  const result=await createAssets(pool).assetApi(hr,'give','POST',{employeeId:'CMLL9876',asset:{categoryId:LAPTOP,name:'Laptop',serial:'ABC123',makeModel:'Dell Latitude',condition:'New',purchaseDate:'2026-12-01',purchaseCost:'52000'}});
  assert.equal(result.tag,'LAP-0007');
  const a=pool.assets[0];assert.equal(a.site_id,SITE);assert.equal(a.status,'Assigned');assert.equal(a.holder_number,'9876');assert.equal(a.data.makeModel,'Dell Latitude');
});

test('a joined employee keeps employee_id and gets the holder number too',async()=>{
  const pool=fakePool({joined:[{id:'55555555-5555-5555-5555-555555555555',number:'22510',code:'CMLL22510',name:'New Joiner',status:'ACTIVE',data:{siteId:SITE},site_code:'WCL-MAJRI',site_name:'Majri OB'}],register:[line({number:'22510'})],assets:[available()]});
  await createAssets(pool).assetApi(hr,'give','POST',{employeeId:'22510',assetId:ASSET,version:3});
  assert.equal(pool.assets[0].employee_id,'55555555-5555-5555-5555-555555555555');assert.equal(pool.assets[0].holder_number,'22510');
});

test('nothing is given to a person who left, outside the login\'s sites, unknown or on two lines',async()=>{
  const give=(pool,profile=hr,employeeId='CMLL9876')=>createAssets(pool).assetApi(profile,'give','POST',{employeeId,assetId:ASSET,version:3});
  await assert.rejects(give(fakePool({register:[line({data:{employeeId:'CMLL9876',status:'LEFT'}})],assets:[available()]})),/has left/);
  await assert.rejects(give(fakePool({register:[line()],assets:[available()]}),hr,'CMLL1'),e=>e.status===404);
  await assert.rejects(give(fakePool({register:[line(),line({id:'r2',site_id:OTHER,site_name:'Sasti OB'})],assets:[available()]})),e=>e.status===409);
  await assert.rejects(give(fakePool({register:[line()],assets:[available()]}),hr,'abc'),/Employee ID/);
  const pool=fakePool({register:[line()],assets:[available()]});
  await assert.rejects(give(pool,{...hr,permissions:{site:OTHER}}),e=>e.status===403);
  assert.equal(pool.assets[0].status,'Available');
  await assert.rejects(createAssets(fakePool({register:[line()],assets:[available()]})).assetApi(hr,'give','POST',{employeeId:'CMLL9876',assetId:ASSET,version:2}),e=>e.status===409);
});

test('a Manager may give from stock but not enter a new asset; an Employee login may not give',async()=>{
  const manager={...hr,assignedRole:'Manager'};
  await assert.rejects(createAssets(fakePool({register:[line()]})).assetApi(manager,'give','POST',{employeeId:'CMLL9876',asset:{categoryId:LAPTOP}}),e=>e.status===403);
  const pool=fakePool({register:[line()],assets:[available()]});
  await createAssets(pool).assetApi(manager,'give','POST',{employeeId:'CMLL9876',assetId:ASSET,version:3});
  assert.equal(pool.assets[0].status,'Assigned');
  await assert.rejects(createAssets(fakePool()).assetApi({...hr,assignedRole:'Employee'},'give','POST',{}),e=>e.status===403);
});

test('an asset chosen on another joining form is not given here',async()=>{
  const pool=fakePool({register:[line()],assets:[available()],reserved:[{tag:'LAP-0001',code:'CMLL22520',name:'New Joiner'}]});
  await assert.rejects(createAssets(pool).assetApi(hr,'give','POST',{employeeId:'CMLL9876',assetId:ASSET,version:3}),/kept for the joining form of New Joiner \(CMLL22520\)/);
  assert.equal(pool.assets[0].status,'Available');
});

test('taking back clears the holder, the issue date and who issued it',async()=>{
  const pool=fakePool({register:[line()],assets:[available()]});const api=createAssets(pool);
  await api.assetApi(hr,'give','POST',{employeeId:'CMLL9876',assetId:ASSET,version:3});
  await api.assetApi(hr,'move/'+ASSET,'POST',{action:'Return',version:4,condition:'Fair'});
  const a=pool.assets[0];
  assert.equal(a.status,'Available');assert.equal(a.holder_number,null);assert.equal(a.employee_id,null);
  assert.equal(a.data.holder,undefined);assert.equal(a.data.issuedOn,undefined);assert.equal(a.data.condition,'Fair');
});

test('a transition keeps a register holder by number and refuses a transfer to the same number',()=>{
  const holder={id:null,number:'9876',status:'ACTIVE',data:{}};
  assert.deepEqual(transition({status:'Available'},{action:'Issue'},holder),{status:'Assigned',employee_id:null,holder_number:'9876'});
  assert.throws(()=>transition({status:'Assigned',holder_number:'9876'},{action:'Transfer'},holder),/different/);
  assert.deepEqual(transition({status:'Assigned',holder_number:'9876'},{action:'Return'}),{status:'Available',employee_id:null,holder_number:null});
});

// The joining form's Assets step (owner, 15 Dec 2026: "joining form me bhi asset dene ka step add karo").
import {joiningAssetTags,issueJoiningAssets} from './assets.mjs';

test('the joining form\'s tags are read once each, in capitals, with their remarks',()=>{
  assert.deepEqual(joiningAssetTags({'Asset 1':' lap-0001 ','Asset 1 Remarks':'With bag','Asset 2':'','Asset 3':'LAP-0001','Asset 4':'MOB-0002'}),
    [{n:1,tag:'LAP-0001',remarks:'With bag'},{n:4,tag:'MOB-0002',remarks:''}]);
  assert.deepEqual(joiningAssetTags({}),[]);
});

function joiningPool({assets,employee,done=new Set()}){
  const base=fakePool({joined:[{id:employee.id,number:'22520',code:'CMLL22520',name:'New Joiner',status:'ACTIVE',data:{siteId:SITE},site_code:'WCL-MAJRI',site_name:'Majri OB'}],assets});
  const results={};
  const query=async(sql,args=[])=>{
    if(/^(SAVEPOINT|RELEASE SAVEPOINT|ROLLBACK TO SAVEPOINT)/.test(sql))return {rows:[]};
    if(/FROM hr_records e\s+WHERE e.kind='employees' AND e.status='ACTIVE' AND e.data->'officeData' \?\|/.test(sql))return {rows:done.has(employee.id)?[]:[employee]};
    if(/INSERT INTO hr_asset_joining/.test(sql)){if(done.has(args[0]))return {rows:[],rowCount:0};done.add(args[0]);return {rows:[{employee_id:args[0]}],rowCount:1};}
    if(/UPDATE hr_asset_joining/.test(sql)){results[args[0]]=args[1];return {rows:[]};}
    if(/WHERE upper\(tag\)=\$1 FOR UPDATE/.test(sql))return {rows:assets.filter(a=>a.tag===args[0])};
    return base.query(sql,args);
  };
  return {...base,results,done,query,connect:async()=>({query,release(){}})};
}

test('an employee made Active gets the assets chosen on the joining form, once; one no longer in stock is noted',async()=>{
  const employee={id:'66666666-6666-6666-6666-666666666666',code:'CMLL22520',name:'New Joiner',created_by:'site.hr',data:{officeData:{'Asset 1':'LAP-0001','Asset 1 Remarks':'With bag','Asset 2':'MOB-0009'}}};
  const pool=joiningPool({employee,assets:[available(),{...available(),id:'77777777-7777-7777-7777-777777777777',tag:'MOB-0009',status:'Assigned',holder_number:'1'}]});
  assert.deepEqual(await issueJoiningAssets(pool),{employees:1,given:1});
  const laptop=pool.assets[0];
  assert.equal(laptop.status,'Assigned');assert.equal(laptop.holder_number,'22520');assert.equal(laptop.employee_id,employee.id);
  assert.equal(laptop.data.issuedBy,'site.hr (joining form)');
  const noted=pool.results[employee.id].assets;
  assert.deepEqual(noted.map(x=>[x.tag,x.given]),[['LAP-0001',true],['MOB-0009',false]]);
  assert.match(noted[1].why,/no longer in stock \(Assigned\)/);
  // A second run gives nothing again.
  assert.deepEqual(await issueJoiningAssets(pool),{employees:0,given:0});
});

// The joining form's Assets step with the full asset form (owner, 17 Dec 2026: "Yes, build it").
const JPEG=Buffer.from([0xff,0xd8,0xff,0xe0,1,2,3,4]).toString('base64');
function detailsPool({assets,employee,reserved=[]}){
  const files=[],moves=[];const base=joiningPool({assets,employee});
  const query=async(sql,args=[])=>{
    if(/jsonb_each_text\(COALESCE\(e.data->'officeData'/.test(sql))return {rows:reserved};
    if(/data->'identKeys' \?\| /.test(sql))return {rows:[]};
    if(/SELECT name,data FROM hr_asset_categories WHERE id=\$1/.test(sql))return {rows:[{name:'Laptop',data:{serialMandatory:true}}]};
    if(/^UPDATE hr_asset_register SET serial/.test(sql))return {rows:[]};
    if(/INSERT INTO hr_asset_files/.test(sql)){files.push(args);return {rows:[]};}
    if(/^UPDATE hr_asset_files SET handover_id/.test(sql)){moves.push(args);return {rows:[]};}
    if(/^UPDATE hr_asset_register SET data=\$2,version=version\+1/.test(sql)){const a=assets.find(x=>x.id===args[0]);Object.assign(a,{data:args[1],version:a.version+1});return {rows:[]};}
    if(/^UPDATE hr_asset_register SET data=data-'joining'/.test(sql)){const a=assets.find(x=>x.id===args[0]);const {joining,...rest}=a.data;a.data=rest;return {rows:[]};}
    return base.query(sql,args);
  };
  return {...base,files,moves,query,connect:async()=>({query,release(){}})};
}
const details=(over={})=>({version:3,employee:'CMLL22520',name:'New Joiner',ident:{make:'Dell',model:'Latitude 5440',computerName:'CMLL-NGP-07',wifiMac:'3C:22:FB:9A:41:07'},
  accessories:[{name:'Charger (adapter)',serial:'CH-1'},{name:'Laptop bag'}],condition:'New',marks:'',purpose:'Daily work',
  photos:[{label:'Front',name:'a.jpg',data:JPEG},{label:'Back',name:'b.jpg',data:JPEG}],...over});

test('the joining form saves the asset\'s details without the employee\'s check, and they become its handover at approval',async()=>{
  const employee={id:'66666666-6666-6666-6666-666666666666',code:'CMLL22520',name:'New Joiner',created_by:'site.hr',data:{officeData:{'Asset 1':'LAP-0001'}}};
  const pool=detailsPool({employee,assets:[available()]});const api=createAssets(pool);
  await assert.rejects(api.assetApi(hr,'joining-details/'+ASSET,'POST',details({photos:[]})),/at least 2 photos/);
  await assert.rejects(api.assetApi(hr,'joining-details/'+ASSET,'POST',details({ident:{make:'Dell'}})),/Fill /);
  const saved=await api.assetApi(hr,'joining-details/'+ASSET,'POST',details());
  assert.equal(saved.version,4);assert.equal(saved.details.photos.length,2);assert.equal(pool.files.length,2);
  const laptop=pool.assets[0];
  assert.equal(laptop.status,'Available');assert.equal(laptop.data.ident.computerName,'CMLL-NGP-07');assert.equal(laptop.data.joining.code,'CMLL22520');
  // Saved again with one photo kept and one new: the kept one is not sent again.
  const kept=saved.details.photos[0].id;
  const again=await api.assetApi(hr,'joining-details/'+ASSET,'POST',details({version:4,photos:[{keep:kept},{label:'Back',name:'c.jpg',data:JPEG}]}));
  assert.deepEqual(again.details.photos.map(x=>x.id).slice(0,1),[kept]);assert.equal(pool.files.length,3);
  await assert.rejects(api.assetApi(hr,'joining-details/'+ASSET,'POST',details({version:5,photos:[{keep:'nope'},{label:'Back',name:'c.jpg',data:JPEG}]})),/no longer on this asset/);
  // The Directors' approval: the details are its handover, not checked yet; the photos belong to that handover.
  assert.deepEqual(await issueJoiningAssets(pool),{employees:1,given:1});
  assert.equal(laptop.status,'Assigned');assert.equal(laptop.data.joining,undefined);
  const h=laptop.data.handover;
  assert.equal(h.checked,false);assert.equal(h.fromJoining,true);assert.equal(h.condition,'New');
  assert.deepEqual(h.accessories.map(x=>x.name),['Charger (adapter)','Laptop bag']);assert.equal(h.photos.length,2);
  assert.equal(pool.moves.length,1);assert.deepEqual(pool.moves[0][2],h.photos.map(x=>x.id));
  // HR confirms the employee's check afterwards.
  await assert.rejects(api.assetApi(hr,'handover-check/'+ASSET,'POST',{version:laptop.version}),/Tick that the employee/);
  await api.assetApi(hr,'handover-check/'+ASSET,'POST',{version:laptop.version,checked:true});
  assert.equal(laptop.data.handover.checked,true);assert.equal(laptop.data.handover.checkedBy,'hr.user');
  await assert.rejects(api.assetApi(hr,'handover-check/'+ASSET,'POST',{version:laptop.version,checked:true}),/already confirmed/);
});

test('another joining form\'s asset cannot take this form\'s details; a form saved before the details keeps the plain issue',async()=>{
  const employee={id:'66666666-6666-6666-6666-666666666666',code:'CMLL22520',name:'New Joiner',created_by:'site.hr',data:{officeData:{'Asset 1':'LAP-0001'}}};
  const pool=detailsPool({employee,assets:[available()],reserved:[{tag:'LAP-0001',code:'CMLL22530',name:'Somebody Else',status:'PENDING'}]});
  await assert.rejects(createAssets(pool).assetApi(hr,'joining-details/'+ASSET,'POST',details()),/kept for the joining form of Somebody Else/);
  const plain=detailsPool({employee,assets:[available()]});
  await issueJoiningAssets(plain);
  assert.equal(plain.assets[0].status,'Assigned');assert.equal(plain.assets[0].data.handover,undefined);
});

test('Employee Master › Assets lists the assets joining forms keep, with whether their details are saved',async()=>{
  const assets=[{...available(),data:{name:'Laptop',makeModel:'Dell Latitude',joining:{code:'CMLL22520',photos:[{id:'p'}],accessories:[{name:'Laptop bag'}]}}}];
  const pool=fakePool({assets,reserved:[{tag:'LAP-0001',code:'CMLL22520',name:'New Joiner',status:'PENDING'}]});
  const q=pool.query;pool.query=async(sql,args)=>/WHERE upper\(a.tag\)=ANY/.test(sql)?{rows:assets.map(a=>({...a,category:'Laptop',name:a.data.name,make_model:a.data.makeModel,joining:a.data.joining,site:'Majri OB'}))}:q(sql,args);
  const out=await createAssets(pool).assetApi(hr,'joining-kept','GET');
  assert.deepEqual(out.kept.map(k=>[k.tag,k.code,k.employee,k.formStatus,k.details,k.photos]),[['LAP-0001','CMLL22520','New Joiner','PENDING',true,1]]);
});
