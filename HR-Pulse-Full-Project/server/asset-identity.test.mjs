// The employee asset form (owner, 17 Dec 2026: "create a asset form for employee which will help me identify it in
// details", then "replace the asset tab in employee master with this and make smart search and smart print and all
// other options"): every number that identifies an asset, checked and kept on the asset; the handover with its
// accessories, condition, photos and the employee's check; the return check; the signed sheet.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {valueError,tidy,readIdent,identKey,profileOf,readAccessories,fileType,searchText} from './asset-identity.mjs';
import {createAssets,heldLine} from './assets.mjs';

const hr={actor:'hr.user',assignedRole:'HR',permissions:{}};
const SITE='11111111-1111-1111-1111-111111111111';
const ASSET='33333333-3333-3333-3333-333333333333',OTHER_ASSET='88888888-8888-8888-8888-888888888888',MOBILE='44444444-4444-4444-4444-444444444444';
const JPEG=Buffer.from([0xff,0xd8,0xff,0xe0,0,1,2,3]).toString('base64'),PNG=Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a,1]).toString('base64');

test('IMEI, MAC, mobile, ICCID and computer name are checked and kept one way',()=>{
  assert.equal(valueError('imei','4901 5420 3237 518'),'');
  assert.match(valueError('imei','490154203237519'),/Not a real IMEI/);
  assert.match(valueError('imei','12345'),/15 figures/);
  assert.equal(tidy('mac','3c-22-fb-9a-41-07'),'3C:22:FB:9A:41:07');assert.equal(tidy('mac','3C22FB9A4107'),'3C:22:FB:9A:41:07');
  assert.match(valueError('mac','3C:22:FB'),/3C:22:FB:9A:41:07/);
  assert.equal(tidy('mobile','+91 98765 43210'),'9876543210');assert.match(valueError('mobile','12345'),/10/);
  assert.equal(valueError('iccid','89918740400123456789'),'');assert.match(valueError('iccid','8991'),/19 or 20/);
  assert.equal(tidy('host','cmll-mjr-lt042'),'CMLL-MJR-LT042');assert.match(valueError('host','a b'),/letters/);
  assert.equal(identKey('mac','3c:22:fb:9a:41:07'),identKey('mac','3C-22-FB-9A-41-07'));
  assert.equal(searchText(['3C:22:FB',' 7hxk-2y3']),'3C22FB7HXK2Y3');
});

test('each type has its own numbers; a required one left blank or a wrong one is named',()=>{
  assert.equal(profileOf('Laptop').photos,2);assert.equal(profileOf('SIM').key,'SIM');assert.equal(profileOf('Fuel card').key,'Other');
  const ok=readIdent('Mobile',{make:'Samsung',model:'A35',imei1:'490154203237518',mobileNo:'98765 43210',junk:'x'});
  assert.deepEqual(ok.ident,{make:'Samsung',model:'A35',imei1:'490154203237518',mobileNo:'9876543210'});
  assert.deepEqual(ok.keys,['IMEI:490154203237518']);// a phone's own mobile number is not unique (its SIM card is)
  assert.deepEqual(readIdent('Laptop',{make:'Dell'}).missing,['Model','Computer name','Wi‑Fi MAC address']);
  assert.deepEqual(readIdent('Mobile',{make:'S',model:'M',imei1:'490154203237519'}).errors,['IMEI 1: Not a real IMEI: check the figures']);
  assert.deepEqual(readAccessories([{name:' Charger ',serial:'CH1'},{name:'charger'},{name:''}]),[{name:'Charger',serial:'CH1'}]);
  assert.equal(fileType(Buffer.from(JPEG,'base64')),'image/jpeg');assert.equal(fileType(Buffer.from('%PDF-1.7')),'');assert.equal(fileType(Buffer.from('%PDF-1.7'),{pdf:true}),'application/pdf');
});

/** A database that answers the statements of the give, move and signed routes from lines kept in memory. */
function fakePool({assets,category='Mobile',serialMandatory=true}){
  const files=[],audits=[],moves=[];
  const query=async(sql,args=[])=>{
    if(/^(BEGIN|COMMIT|ROLLBACK)/.test(sql))return {rows:[]};
    if(/jsonb_each_text\(COALESCE\(e.data->'officeData'/.test(sql))return {rows:[]};
    if(/FROM hr_records e LEFT JOIN hr_records s/.test(sql))return {rows:[]};
    if(/FROM hr_employee_master_register WHERE hr_employee_number/.test(sql))return {rows:args[0]==='9876'?[{id:'r1',site_id:SITE,site_code:'WCL-MAJRI',site_name:'Majri OB',name:'Ramesh Kumar',data:{employeeId:'CMLL9876',status:'ACTIVE'}}]:[]};
    if(/SELECT \* FROM hr_asset_register WHERE id=\$1/.test(sql))return {rows:assets.filter(x=>x.id===args[0])};
    if(/SELECT name,data FROM hr_asset_categories WHERE id=\$1/.test(sql))return {rows:[{name:category,data:{serialMandatory}}]};
    if(/data->'identKeys' \?\| \$2::text\[\]/.test(sql)){const hit=assets.find(a=>a.id!==args[0]&&(a.data.identKeys||[]).some(k=>args[1].includes(k)));return {rows:hit?[{tag:hit.tag,keys:hit.data.identKeys}]:[]};}
    if(/lower\(serial\)=lower\(\$2\)/.test(sql)){const n=assets.filter(a=>a.id!==args[0]&&String(a.serial||'').toLowerCase()===String(args[1]).toLowerCase()).length;return {rows:[],rowCount:n};}
    if(/^UPDATE hr_asset_register SET serial/.test(sql)){assets.find(a=>a.id===args[0]).serial=args[1];return {rows:[]};}
    if(/kind='condition' AND name=\$1/.test(sql))return {rows:[{id:'c'}],rowCount:1};
    if(/^UPDATE hr_asset_register SET status/.test(sql)){const a=assets.find(x=>x.id===args[0]);Object.assign(a,{status:args[1],employee_id:args[2],holder_number:args[3],data:args[4],version:a.version+1});return {rows:[]};}
    if(/^UPDATE hr_asset_register SET data=\$2,version/.test(sql)){const a=assets.find(x=>x.id===args[0]);Object.assign(a,{data:args[1],version:a.version+1});return {rows:[]};}
    if(/INSERT INTO hr_asset_files/.test(sql)){files.push(args);return {rows:[]};}
    if(/INSERT INTO hr_asset_movements/.test(sql)){moves.push(args);return {rows:[]};}
    if(/INSERT INTO hr_audit/.test(sql)){audits.push(args);return {rows:[]};}
    throw new Error('Unexpected statement: '+sql.slice(0,90));
  };
  return {files,audits,moves,assets,query,connect:async()=>({query,release(){}})};
}
const stockPhone=()=>({id:ASSET,tag:'MOB-0003',category_id:MOBILE,serial:'R58X21',site_id:SITE,status:'Available',version:2,employee_id:null,holder_number:null,data:{name:'Mobile',condition:'New',ident:{make:'Samsung',model:'A35'}}});
const form=(over={})=>({employeeId:'CMLL9876',assetId:ASSET,version:2,ident:{make:'Samsung',model:'Galaxy A35',imei1:'4901 5420 3237 518'},serial:'',
  accessories:[{name:'Charger'},{name:'Back cover'}],condition:'New',marks:'',purpose:'Daily work',checked:true,
  photos:[{label:'Front',name:'f.jpg',data:JPEG},{label:'Back',name:'b.png',data:PNG}],...over});

test('the form gives a mobile with its numbers, accessories, photos and the employee\'s check',async()=>{
  const pool=fakePool({assets:[stockPhone()]});
  const result=await createAssets(pool).assetApi(hr,'give','POST',form());
  assert.equal(result.tag,'MOB-0003');
  const a=pool.assets[0],shown=heldLine({...a,category:'Mobile'});
  assert.equal(a.status,'Assigned');assert.equal(a.holder_number,'9876');
  assert.deepEqual(a.data.ident,{make:'Samsung',model:'Galaxy A35',imei1:'490154203237518'});
  assert.deepEqual(a.data.identKeys,['IMEI:490154203237518']);assert.equal(a.data.makeModel,'Samsung Galaxy A35');
  assert.deepEqual(shown.handover.accessories,[{name:'Charger',serial:''},{name:'Back cover',serial:''}]);
  assert.equal(shown.handover.checked,true);assert.equal(shown.handover.signed,null);assert.equal(shown.handover.photos.length,2);
  // The photos are kept with the handover (the Issue movement), read by their first bytes.
  const movementId=pool.moves[0][0];assert.equal(shown.handover.id,movementId);
  assert.deepEqual(pool.files.map(f=>[f[1],f[2],f[5]]),[[ASSET,movementId,'image/jpeg'],[ASSET,movementId,'image/png']]);
  assert.ok(pool.audits.some(x=>x[1]==='ASSET_HANDOVER'));
});

test('the form refuses a number on another asset, a missing number, too few photos, a wrong file and no check',async()=>{
  const give=async(over,extra=[])=>{const pool=fakePool({assets:[stockPhone(),...extra]});await assert.rejects(createAssets(pool).assetApi(hr,'give','POST',form(over)),e=>(give.last=e,true));assert.equal(pool.assets[0].status,'Available');return give.last;};
  const other={id:OTHER_ASSET,tag:'MOB-0001',category_id:MOBILE,serial:'X1',site_id:SITE,status:'Assigned',version:1,data:{identKeys:['IMEI:490154203237518']}};
  const dup=await give({},[other]);assert.equal(dup.status,409);assert.match(dup.message,/IMEI 1 490154203237518 is already on MOB-0001/);
  assert.match((await give({ident:{make:'Samsung',model:'',imei1:''}})).message,/Fill Model, IMEI 1/);
  assert.match((await give({ident:{make:'S',model:'M',imei1:'490154203237519'}})).message,/Not a real IMEI/);
  assert.match((await give({photos:[{label:'Front',data:JPEG}]})).message,/at least 2 photos of the mobile \(Front, Back\)/);
  assert.match((await give({photos:[{label:'Front',data:JPEG},{label:'Back',data:Buffer.from('GIF89a').toString('base64')}]})).message,/Photo 2: only a JPEG or PNG/);
  assert.match((await give({checked:false})).message,/employee checked the asset/);
  assert.match((await give({purpose:'Gift'})).message,/purpose/);
});

test('a stock asset with no serial takes the serial typed on the form, unless another asset has it',async()=>{
  const blank={...stockPhone(),serial:null};
  const pool=fakePool({assets:[blank]});await createAssets(pool).assetApi(hr,'give','POST',form({serial:'R58NEW'}));assert.equal(pool.assets[0].serial,'R58NEW');
  const taken=fakePool({assets:[{...stockPhone(),serial:null},{id:OTHER_ASSET,tag:'MOB-0001',serial:'r58new',status:'Available',version:1,data:{}}]});
  await assert.rejects(createAssets(taken).assetApi(hr,'give','POST',form({serial:'R58NEW'})),/Serial R58NEW is already on another asset/);
  await assert.rejects(createAssets(fakePool({assets:[{...stockPhone(),serial:null}]})).assetApi(hr,'give','POST',form()),/Fill Serial number/);
});

test('taking back notes the accessories that did not come back and the amount to recover; the handover leaves with the person',async()=>{
  const pool=fakePool({assets:[stockPhone()]});const api=createAssets(pool);
  await api.assetApi(hr,'give','POST',form());
  await assert.rejects(api.assetApi(hr,'move/'+ASSET,'POST',{action:'Return',version:3,accessoriesBack:['Charger'],recovery:'-5'}),/valid amount/);
  await api.assetApi(hr,'move/'+ASSET,'POST',{action:'Return',version:3,condition:'Fair',accessoriesBack:['charger'],recovery:'350'});
  const a=pool.assets[0];
  assert.equal(a.status,'Available');assert.equal(a.data.handover,undefined);
  assert.deepEqual({missing:a.data.lastReturn.missing,recovery:a.data.lastReturn.recovery,condition:a.data.lastReturn.condition},{missing:['Back cover'],recovery:350,condition:'Fair'});
  const back=pool.moves.at(-1)[4];assert.deepEqual(back.returned,{missing:['Back cover'],recovery:350});assert.equal(back.handover.accessories.length,2);
  // The numbers stay with the asset for its next holder.
  assert.equal(a.data.ident.imei1,'490154203237518');
});

test('the signed sheet is a PDF, JPEG or PNG up to 3 MB, kept with the handover',async()=>{
  const pool=fakePool({assets:[stockPhone()]});const api=createAssets(pool);
  await api.assetApi(hr,'give','POST',form());
  await assert.rejects(api.assetApi(hr,'signed/'+ASSET,'POST',{version:3,name:'x.txt',data:Buffer.from('hello').toString('base64')}),/PDF, JPEG or PNG/);
  await assert.rejects(api.assetApi(hr,'signed/'+ASSET,'POST',{version:2,name:'s.pdf',data:Buffer.from('%PDF-1.7').toString('base64')}),e=>e.status===409);
  const r=await api.assetApi(hr,'signed/'+ASSET,'POST',{version:3,name:'signed.pdf',data:Buffer.from('%PDF-1.7 x').toString('base64')});
  const a=pool.assets[0];
  assert.equal(a.data.handover.signed.id,r.signed.id);assert.equal(a.data.handover.signed.by,'hr.user');
  assert.equal(pool.files.at(-1)[2],a.data.handover.id);assert.equal(pool.files.at(-1)[4],'application/pdf');
  assert.ok(pool.audits.some(x=>x[1]==='ASSET_SIGNED_SHEET'));
});

test('a give without the form (Asset Management, the joining form) works as before',async()=>{
  const pool=fakePool({assets:[stockPhone()]});
  await createAssets(pool).assetApi(hr,'give','POST',{employeeId:'CMLL9876',assetId:ASSET,version:2});
  assert.equal(pool.assets[0].status,'Assigned');assert.equal(pool.assets[0].data.handover,undefined);assert.equal(pool.files.length,0);
});
