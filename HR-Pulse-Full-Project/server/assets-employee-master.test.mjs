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
function fakePool({register=[],joined=[],assets=[]}={}){
  const writes=[];
  const query=async(sql,args=[])=>{
    if(/^(BEGIN|COMMIT|ROLLBACK)/.test(sql))return {rows:[]};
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
