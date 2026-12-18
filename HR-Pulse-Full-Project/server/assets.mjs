import {randomUUID} from 'node:crypto';
import {siteIds} from './scope.mjs';
import {employeeNumber} from './employee-number.mjs';
import {permit,role,fail,bookValue,transition,date,categoryData,customData,nextTag,seeds} from './asset-domain.mjs';
import {profileOf,readIdent,readAccessories,fileType,identKey,valueError,searchText,PURPOSES,MAX_PHOTOS,PHOTO_BYTES,SIGNED_BYTES} from './asset-identity.mjs';
export async function seedAssets(pool){
 for(const [name,prefix,group,rate,method='WDV'] of seeds){const fields=name==='Vehicle'?[{key:'registration',label:'Registration number',type:'text',required:true},{key:'insuranceExpiry',label:'Insurance expiry',type:'date',required:true},{key:'pucExpiry',label:'PUC expiry',type:'date',required:true}]:[];
 await pool.query('INSERT INTO hr_asset_categories(id,name,prefix,data) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING',[randomUUID(),name,prefix,{group,rate,method,serialMandatory:['Laptop','Desktop','Monitor','Mobile'].includes(name),fields}]);}
 for(const name of ['New','Good','Fair','Poor','Damaged'])await pool.query("INSERT INTO hr_asset_lookups(id,kind,name) VALUES($1,'condition',$2) ON CONFLICT DO NOTHING",[randomUUID(),name]);
 // Assets issued before the holder number existed (only to joined employees) get their Employee ID's number, so
 // Employee Master's Assets section shows them too. A second run finds nothing to do.
 const old=(await pool.query("SELECT a.id,e.code,e.name FROM hr_asset_register a JOIN hr_records e ON e.id=a.employee_id WHERE a.holder_number IS NULL")).rows;
 for(const row of old){const number=employeeNumber(row.code);if(number)await pool.query("UPDATE hr_asset_register SET holder_number=$2,data=jsonb_set(data,'{holder}',$3::jsonb) WHERE id=$1 AND holder_number IS NULL",[row.id,number,JSON.stringify({number,code:row.code,name:row.name})]);}
}
export async function assetReminders(pool){
 // Durable, deduplicated daily inbox. Re-run safely after restarts and on multiple instances.
 await pool.query(`INSERT INTO hr_asset_reminders(day,asset_id,kind,data)
 SELECT (now() AT TIME ZONE 'Asia/Kolkata')::date,a.id,dates.kind,jsonb_build_object('date',dates.value,'tag',a.tag)
 FROM hr_asset_register a CROSS JOIN LATERAL (VALUES
 ('Overdue return',CASE WHEN a.status='Assigned' THEN a.data->>'expectedReturn' END),
 ('Warranty expiry',a.data->>'warrantyExpiry'),('Insurance expiry',a.data->'custom'->>'insuranceExpiry'),('PUC expiry',a.data->'custom'->>'pucExpiry')) dates(kind,value)
 WHERE a.status NOT IN ('Lost','Disposed') AND dates.value ~ '^\\d{4}-\\d{2}-\\d{2}$'
 AND ((dates.kind='Overdue return' AND dates.value::date<(now() AT TIME ZONE 'Asia/Kolkata')::date)
 OR (dates.kind<>'Overdue return' AND dates.value::date BETWEEN (now() AT TIME ZONE 'Asia/Kolkata')::date AND (now() AT TIME ZONE 'Asia/Kolkata')::date+30)) ON CONFLICT DO NOTHING`);
}
const indiaToday=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata'}).format(new Date());
const nameKey=value=>String(value||'').split(/\r?\n/)[0].toLowerCase().replace(/[^a-z]/g,'');
// A status that means the person no longer works with Caliber: no asset is given to them.
const GONE=/^(left|exited|exit|terminated|absconded|inactive|resigned)/i;
/** What Employee Master's Assets section shows of an asset with somebody (or lost by somebody, recovery pending). */
export function heldLine(a){
 const d=a.data||{};
 return {id:a.id,tag:a.tag,version:a.version,status:a.status,categoryId:a.category_id,category:a.category,serial:a.serial||'',siteId:a.site_id,
  number:a.holder_number||d.lostNumber||'',holder:d.holder||d.lostHolder||null,name:d.name||'',makeModel:d.makeModel||'',condition:d.condition||'',
  issuedOn:d.issuedOn||'',issuedBy:d.issuedBy||'',expectedReturn:d.expectedReturn||'',custom:d.custom||{},
  lost:a.status==='Lost',recoveryAmount:a.status==='Lost'?Number(d.recoveryAmount||0):null,ident:d.ident||{},handover:handoverLine(d.handover)};
}
/** The handover of the asset now with somebody, as the screen shows it (the photos by name only). */
export function handoverLine(h){
 if(!h)return null;
 return {id:h.id||'',on:h.on||'',by:h.by||'',purpose:h.purpose||'',condition:h.condition||'',marks:h.marks||'',accessories:h.accessories||[],
  photos:(h.photos||[]).map(x=>({id:x.id,label:x.label||'',name:x.name||'',size:x.size||0})),checked:!!h.checked,checkedBy:h.checkedBy||'',checkedOn:h.checkedOn||'',fromJoining:!!h.fromJoining,
  signed:h.signed?{id:h.signed.id,name:h.signed.name||'',at:h.signed.at||'',by:h.signed.by||''}:null};
}
/* The joining form's Assets step (owner, 15 Dec 2026): "Asset 1" … "Asset 5" hold the tags HR chose from stock, with
   "Asset N Remarks". The assets are given when the employee becomes Active (the Directors' approval), never before. */
export const JOINING_ASSET_ROWS=5;
/** The details the joining form's Assets step saved on an asset in stock (owner, 17 Dec 2026), as the screen shows them. */
export function joiningLine(j){
 if(!j)return null;
 return {code:j.code||'',name:j.name||'',savedOn:j.savedOn||'',savedBy:j.savedBy||'',purpose:j.purpose||'',condition:j.condition||'',marks:j.marks||'',
  accessories:j.accessories||[],photos:(j.photos||[]).map(x=>({id:x.id,label:x.label||'',name:x.name||'',size:x.size||0}))};
}
export function joiningAssetTags(officeData={}){
 const list=[];
 for(let n=1;n<=JOINING_ASSET_ROWS;n++){const tag=String(officeData['Asset '+n]||'').trim().toUpperCase();if(tag&&!list.some(x=>x.tag===tag))list.push({n,tag,remarks:String(officeData['Asset '+n+' Remarks']||'').trim().slice(0,500)});}
 return list;
}
// Tags a joining form not yet given out has chosen: they are kept for it, not offered or given to anybody else.
const RESERVED_SQL=`SELECT upper(btrim(v.value)) AS tag,e.code,e.name,e.status FROM hr_records e CROSS JOIN LATERAL jsonb_each_text(COALESCE(e.data->'officeData','{}'::jsonb)) v
 WHERE e.kind='employees' AND e.status NOT IN ('REJECTED','CANCELLED','INACTIVE') AND v.key ~ '^Asset [1-5]$' AND btrim(v.value)<>''
 AND NOT EXISTS (SELECT 1 FROM hr_asset_joining j WHERE j.employee_id=e.id)`;
async function reservedTags(db,except=''){const map=new Map();for(const row of (await db.query(RESERVED_SQL)).rows)if(row.code!==except)map.set(row.tag,row);return map;}
export function createAssets(pool){
 const tx=async fn=>{const db=await pool.connect();try{await db.query('BEGIN');const out=await fn(db);await db.query('COMMIT');return out;}catch(e){await db.query('ROLLBACK');throw e;}finally{db.release();}};
 const audit=(db,p,action,id,data)=>db.query("INSERT INTO hr_audit(actor,action,kind,record_id,detail) VALUES($1,$2,'assetRegister',$3,$4)",[p.actor,action,id,data]);
 async function context(db,p){
  permit(p,'read');const sites=await siteIds(db,p);const r=role(p);let self=null;
  if(r==='Employee'){const matches=await db.query("SELECT id FROM hr_records WHERE kind='employees' AND (lower(data->>'pulseUsername')=$1 OR lower(data->>'username')=$1 OR (id::text=$2 AND $2<>''))",[p.actor,String(p.employeeId||'')]);if(matches.rows.length!==1)fail('Your Pulse account must be linked to one employee record before viewing assets',403);self=matches.rows[0].id;}
  return {sites,self,role:r};
 }
 async function asset(db,p,id,lock=false){const ctx=await context(db,p);const row=(await db.query('SELECT * FROM hr_asset_register WHERE id=$1'+(lock?' FOR UPDATE':''),[id])).rows[0];if(!row)fail('Asset not found',404);if(ctx.sites&&!ctx.sites.includes(row.site_id)||ctx.self&&ctx.self!==row.employee_id&&ctx.self!==row.data.lostEmployeeId)fail('Asset is outside your access',403);return row;}
 async function employee(db,p,id){const ctx=await context(db,p);const row=(await db.query("SELECT * FROM hr_records WHERE id=$1 AND kind='employees' FOR UPDATE",[id])).rows[0];if(!row)fail('Employee not found',404);if(ctx.sites&&!ctx.sites.includes(row.data.siteId)||ctx.self&&ctx.self!==id)fail('Employee is outside your access',403);return row;}
 /** The person of an Employee ID as Employee Master lists them: the joined employee of the number first, else the
     Employee Master line(s) of the number (lines of one site under one name are one person entered twice). */
 async function holderOf(db,ctx,typed){
  const number=employeeNumber(typed);if(!number)fail('Enter the Employee ID as Employee Master shows it');
  const joined=(await db.query(`SELECT e.id,e.code,e.name,e.status,e.data,s.code AS site_code,s.name AS site_name FROM hr_records e LEFT JOIN hr_records s ON s.kind='sites' AND s.id::text=e.data->>'siteId'
   WHERE e.kind='employees' AND e.status IN ('ACTIVE','APPROVED','INACTIVE') AND hr_employee_number(e.code)=$1`,[number])).rows;
  if(joined.length>1)fail(`Employee ID ${typed} is on more than one joining record; HR to check it first`,409);
  let holder;
  if(joined.length){const e=joined[0];const work=String(e.data.employmentStatus||e.data.officeData?.['Employment Status']||e.data.officeData?.Status||'');
   holder={number,employeeId:e.id,code:e.code,name:e.name,siteId:String(e.data.siteId||''),siteCode:e.site_code||'',site:e.site_name||'',active:['ACTIVE','APPROVED'].includes(e.status)&&!GONE.test(work.trim())};}
  else{const lines=(await db.query("SELECT id,site_id,site_code,site_name,name,data FROM hr_employee_master_register WHERE hr_employee_number(data->>'employeeId')=$1",[number])).rows;
   if(!lines.length)fail(`Employee ID ${typed} is not in Employee Master`,404);
   if(new Set(lines.map(l=>l.site_id+'|'+nameKey(l.name))).size>1)fail(`Employee ID ${typed} is on more than one Employee Master line; HR to check it first`,409);
   const line=lines.find(l=>!GONE.test(String(l.data.status||'').trim()))||lines[0];
   holder={number,employeeId:null,code:line.data.employeeId||typed,name:line.name,siteId:String(line.site_id),siteCode:line.site_code,site:line.site_name,active:!GONE.test(String(line.data.status||'').trim())};}
  if(ctx.sites&&!ctx.sites.includes(holder.siteId))fail('This employee is outside your sites',403);
  if(ctx.self&&ctx.self!==holder.employeeId)fail('Employee is outside your access',403);
  return holder;
 }
 const holderFrom=row=>{const number=employeeNumber(row.code);return {number,employeeId:row.id,code:row.code,name:row.name,siteId:String(row.data.siteId||''),siteCode:'',site:'',status:row.status,data:row.data};};
 async function clearance(db,id,number){const rows=(await db.query("SELECT id,tag,status,data FROM hr_asset_register WHERE employee_id=$1 OR (holder_number=$2 AND $2<>'') OR ((data->>'lostEmployeeId'=$1::text OR (data->>'lostNumber'=$2 AND $2<>'')) AND COALESCE(data->>'recoveryCleared','false')<>'true')",[id,number||''])).rows;return {employeeId:id,pending:rows.length,label:rows.length?rows.length+' pending':'No dues',assets:rows};}
 async function createIn(db,p,ctx,input){
  const c=(await db.query('SELECT * FROM hr_asset_categories WHERE id=$1 FOR SHARE',[input.categoryId])).rows[0];if(!c)fail('Choose a category');const site=(await db.query("SELECT id FROM hr_records WHERE id=$1 AND kind='sites' AND status='ACTIVE'",[input.siteId])).rows[0];if(!site||ctx.sites&&!ctx.sites.includes(site.id))fail('Choose an accessible location',403);
  const name=String(input.name||'').trim(),serial=String(input.serial||'').trim();if(!name||name.length>200||serial.length>200||c.data.serialMandatory&&!serial)fail('Name and required serial must be supplied');const cost=Number(input.purchaseCost);if(input.purchaseCost==null||String(input.purchaseCost).trim()===''||!Number.isFinite(cost)||cost<0)fail('Enter a valid purchase cost');
  const condition=(await db.query("SELECT name FROM hr_asset_lookups WHERE kind='condition' AND name=$1",[input.condition])).rows[0];if(!condition)fail('Choose a condition');if(input.vendor&&!(await db.query("SELECT id FROM hr_asset_lookups WHERE kind='vendor' AND name=$1",[input.vendor])).rowCount)fail('Choose a vendor');
  if(serial&&(await db.query('SELECT 1 FROM hr_asset_register WHERE lower(serial)=lower($1)',[serial])).rowCount)fail(`Serial ${serial} is already on another asset`,409);
  const data={name,makeModel:String(input.makeModel||'').slice(0,200),purchaseCost:cost,purchaseDate:date(input.purchaseDate,'Purchase date',true),warrantyExpiry:date(input.warrantyExpiry,'Warranty expiry'),condition:input.condition,vendor:input.vendor||'',invoice:String(input.invoice||'').slice(0,300),custom:customData(c.data.fields||[],input.custom||{}),depreciation:{rate:c.data.rate,method:c.data.method}};
  const tag=await nextTag(db,c.prefix),id=randomUUID();await db.query("INSERT INTO hr_asset_register(id,tag,category_id,serial,site_id,status,data) VALUES($1,$2,$3,$4,$5,'Available',$6)",[id,tag,c.id,serial||null,site.id,data]);await db.query("INSERT INTO hr_asset_movements(id,asset_id,action,actor,data) VALUES($1,$2,'Created',$3,$4)",[randomUUID(),id,p.actor,{to:'Available'}]);await audit(db,p,'ASSET_CREATED',id,{tag});return {id,tag};
 }
 /** One movement of a locked asset row; target is the person an Issue / Transfer gives it to. */
 async function moveIn(db,p,a,input,target,extra={}){
  const next=transition(a,input,target);const data={...a.data},handedOver=a.data.handover||null;const movementId=randomUUID();
  if(['Issue','Transfer'].includes(input.action)){data.expectedReturn=date(input.expectedReturn,'Expected return');data.holder={number:target.number,code:target.code,name:target.name,siteId:target.siteId,siteCode:target.siteCode,site:target.site};data.issuedOn=indiaToday();data.issuedBy=p.actor;}
  else{delete data.expectedReturn;delete data.holder;delete data.issuedOn;delete data.issuedBy;}
  // A handover belongs to the person it was made with: it leaves with them; the movement keeps it for ever.
  if(next.status==='Assigned'&&extra.handover)data.handover={id:movementId,...extra.handover};else if(next.status!=='Assigned')delete data.handover;
  if(input.action==='Return')data.lastReturn={on:indiaToday(),by:p.actor,from:a.data.holder||null,condition:input.condition||a.data.condition||'',...(extra.returned||{})};
  if(input.condition){if(!(await db.query("SELECT id FROM hr_asset_lookups WHERE kind='condition' AND name=$1",[input.condition])).rowCount)fail('Choose a valid condition');data.condition=input.condition;}
  if(input.action==='Mark lost'){data.lostEmployeeId=a.employee_id||'';data.lostNumber=a.holder_number||'';if(a.data.holder)data.lostHolder=a.data.holder;data.recoveryAmount=Number(input.amount);data.recoveryCleared=false;}
  if(input.action==='Found'){delete data.lostEmployeeId;delete data.lostNumber;delete data.lostHolder;delete data.recoveryAmount;delete data.recoveryCleared;}
  if(input.action==='Dispose'){data.disposalMethod=String(input.method).slice(0,120);data.disposalAmount=Number(input.amount);}
  await db.query('UPDATE hr_asset_register SET status=$2,employee_id=$3,holder_number=$4,data=$5,version=version+1,updated_at=now() WHERE id=$1',[a.id,next.status,next.employee_id,next.holder_number,data]);
  await db.query('INSERT INTO hr_asset_movements(id,asset_id,action,actor,data) VALUES($1,$2,$3,$4,$5)',[movementId,a.id,input.action,p.actor,{from:a.status,to:next.status,fromEmployee:a.employee_id,toEmployee:next.employee_id,fromHolder:a.data.holder||null,toHolder:data.holder&&next.status==='Assigned'?data.holder:null,amount:input.amount,method:input.method,notes:String(input.notes||'').slice(0,2000),condition:data.condition,expectedReturn:data.expectedReturn,
   ...(extra.handover?{handover:extra.handover}:{}),...(extra.returned?{returned:extra.returned,handover:handedOver}:{})}]);
  await audit(db,p,'ASSET_MOVEMENT',a.id,{action:input.action,tag:a.tag,holder:next.holder_number?data.holder:undefined,from:a.data.holder||undefined,...(extra.returned?{returned:extra.returned}:{})});
  return {ok:true,movementId};
 }
 /** The form's identification and handover of a locked asset: checked, then put on the asset (a.data) for moveIn. */
 async function handoverIn(db,p,a,input,opt={}){
  const cat=(await db.query('SELECT name,data FROM hr_asset_categories WHERE id=$1',[a.category_id])).rows[0]||{name:'',data:{}};
  const read=readIdent(cat.name,{...(a.data.ident||{}),...(input.ident&&typeof input.ident==='object'?input.ident:{})});
  if(read.errors.length)fail(read.errors.join('; '));
  let serial=a.serial||'';const typed=String(input.serial||'').trim();
  if(!serial&&typed){if(typed.length>200)fail('Serial number is too long');serial=typed;}
  if(!serial&&cat.data?.serialMandatory)read.missing.unshift('Serial number');
  if(read.missing.length)fail('Fill '+read.missing.join(', '));
  await sameNumber(db,a.id,read,serial!==(a.serial||'')?serial:'');
  let accessories;try{accessories=readAccessories(input.accessories);}catch(error){fail(error.message);}
  if(!String(input.condition||'').trim())fail('Choose the condition at handover');
  const purpose=String(input.purpose||PURPOSES[0]);if(!PURPOSES.includes(purpose))fail('Choose a purpose');
  if(!opt.joining&&input.checked!==true)fail('Tick that the employee checked the asset, its numbers and the accessories with you');
  const kept=opt.kept||[];
  const photos=(Array.isArray(input.photos)?input.photos:[]).filter(x=>!x?.keep);if(photos.length+kept.length>MAX_PHOTOS)fail(`At most ${MAX_PHOTOS} photos`);
  const files=photos.map((x,i)=>{const bytes=Buffer.from(String(x?.data||''),'base64'),type=fileType(bytes);
   if(!type)fail(`Photo ${i+1}: only a JPEG or PNG picture`);if(bytes.length>PHOTO_BYTES)fail(`Photo ${i+1} is over 1 MB`);
   return {id:randomUUID(),label:String(x.label||'').slice(0,60),name:String(x.name||'photo').slice(0,120),type,size:bytes.length,bytes};});
  const need=read.profile.photos;
  if(files.length+kept.length<need)fail(`Add at least ${need} photos of the ${String(cat.name).toLowerCase()} (${read.profile.photoLabels.slice(0,need).join(', ')})`);
  const make=read.ident.make||'',model=read.ident.model||'';
  a.data={...a.data,ident:read.ident,identKeys:read.keys,...(make||model?{makeModel:[make,model].filter(Boolean).join(' ')}:{})};
  if(serial!==(a.serial||''))await db.query('UPDATE hr_asset_register SET serial=$2 WHERE id=$1',[a.id,serial]);
  return {handover:{on:indiaToday(),by:p.actor,purpose,condition:String(input.condition).trim(),marks:String(input.marks||'').trim().slice(0,300),accessories,
   photos:[...kept,...files.map(({id,label,name,size})=>({id,label,name,size}))],checked:!opt.joining,signed:null},files};
 }
 /** No number that tells one asset from another may be on two assets (the serial, and the unique numbers of data.ident). */
 async function sameNumber(db,id,read,serial){
  if(read.keys.length){const hit=(await db.query("SELECT tag,data->'identKeys' AS keys FROM hr_asset_register WHERE ($1::uuid IS NULL OR id<>$1) AND data->'identKeys' ?| $2::text[] LIMIT 1",[id,read.keys])).rows[0];
   if(hit){const key=read.keys.find(k=>(hit.keys||[]).includes(k)),field=read.profile.fields.find(f=>f.unique&&read.ident[f.key]&&identKey(f.kind,read.ident[f.key])===key);
    fail(`${field?.label||'This number'} ${field?read.ident[field.key]:''} is already on ${hit.tag}`,409);}}
  if(serial&&(await db.query('SELECT 1 FROM hr_asset_register WHERE ($1::uuid IS NULL OR id<>$1) AND lower(serial)=lower($2)',[id,serial])).rowCount)fail(`Serial ${serial} is already on another asset`,409);
 }
 const historyLine=h=>({action:h.action,by:h.actor,at:h.occurred_at,to:h.data?.toHolder||null,from:h.data?.fromHolder||null,notes:h.data?.notes||'',
  condition:h.data?.condition||'',missing:h.data?.returned?.missing||[],recovery:h.data?.returned?.recovery??null,photos:(h.data?.handover?.photos||[]).length&&h.action!=='Return'?h.data.handover.photos.length:0});
 const HELD_SQL=`SELECT a.*,c.name AS category FROM hr_asset_register a JOIN hr_asset_categories c ON c.id=a.category_id
  WHERE ($1::text[] IS NULL OR a.site_id::text=ANY($1) OR a.data->'holder'->>'siteId'=ANY($1) OR a.data->'lostHolder'->>'siteId'=ANY($1)) AND ($2::uuid IS NULL OR a.employee_id=$2 OR a.data->>'lostEmployeeId'=$2::text)`;
 /** Gives the assets a joining form chose, once, to an employee now Active. Each asset on its own savepoint: one that is
     no longer in stock is noted and the rest are still given. */
 async function issueJoining(e){
  return tx(async db=>{
   if(!(await db.query('INSERT INTO hr_asset_joining(employee_id,data) VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING employee_id',[e.id,{assets:[]}])).rowCount)return null;
   const tags=joiningAssetTags(e.data.officeData),results=[];
   const by={actor:String(e.created_by||'HR')+' (joining form)'};
   let holder=null;
   if(tags.length)try{holder=await holderOf(db,{sites:null,self:null},e.code);}catch(error){for(const t of tags)results.push({...t,given:false,why:error.message});}
   if(holder)for(const t of tags){
    await db.query('SAVEPOINT joining_asset');
    try{
     const a=(await db.query('SELECT * FROM hr_asset_register WHERE upper(tag)=$1 FOR UPDATE',[t.tag])).rows[0];
     if(!a)throw new Error(t.tag+' is not in the asset register');
     if(a.status!=='Available')throw new Error(`${a.tag} was no longer in stock (${a.status})`);
     // The details the joining form's Assets step saved (17 Dec 2026) become the handover; HR confirms the employee's
     // check in Employee Master › Assets and uploads the signed sheet. A form saved before keeps the plain issue.
     const j=a.data.joining&&(!a.data.joining.code||a.data.joining.code===e.code)?a.data.joining:null;
     const handover=j?{on:indiaToday(),by:by.actor,purpose:j.purpose||PURPOSES[0],condition:j.condition||'',marks:j.marks||'',accessories:j.accessories||[],
      photos:j.photos||[],checked:false,signed:null,fromJoining:true,detailsBy:j.savedBy||''}:null;
     const moved=await moveIn(db,by,a,{action:'Issue',condition:j?.condition||undefined,notes:['Given at joining',t.remarks].filter(Boolean).join(': ')},{...holder,id:holder.employeeId,status:'ACTIVE',data:{}},handover?{handover}:{});
     if(a.data.joining)await db.query("UPDATE hr_asset_register SET data=data-'joining' WHERE id=$1",[a.id]);
     if(j){if(handover.photos.length)await db.query('UPDATE hr_asset_files SET handover_id=$2 WHERE asset_id=$1 AND id=ANY($3::uuid[])',[a.id,moved.movementId,handover.photos.map(x=>x.id)]);
      await audit(db,by,'ASSET_HANDOVER',a.id,{tag:a.tag,holder:holder.code,ident:a.data.ident,accessories:handover.accessories,photos:handover.photos.length,purpose:handover.purpose,joining:true});}
     await db.query('RELEASE SAVEPOINT joining_asset');results.push({...t,given:true});
    }catch(error){await db.query('ROLLBACK TO SAVEPOINT joining_asset');results.push({...t,given:false,why:error.message});}
   }
   await db.query('UPDATE hr_asset_joining SET data=$2 WHERE employee_id=$1',[e.id,{assets:results}]);
   return results;
  });
 }
 return {issueJoining,async assetApi(p,path,method,input={},params=new URLSearchParams()){
 if(path==='bootstrap'&&method==='GET'){
  const ctx=await context(pool,p);const categories=(await pool.query('SELECT * FROM hr_asset_categories ORDER BY name')).rows;
  const employees=(await pool.query("SELECT id,code,name,status,data->>'siteId' AS site_id,COALESCE(data->>'employmentStatus',data->'officeData'->>'Employment Status',data->'officeData'->>'Status','') AS employment_status FROM hr_records WHERE kind='employees' AND ($1::text[] IS NULL OR data->>'siteId'=ANY($1)) AND ($2::uuid IS NULL OR id=$2) ORDER BY name",[ctx.sites,ctx.self])).rows;
  const locations=(await pool.query("SELECT id,code,name FROM hr_records WHERE kind='sites' AND status='ACTIVE' AND ($1::text[] IS NULL OR id::text=ANY($1)) ORDER BY name",[ctx.sites])).rows;
  const lookups=(await pool.query('SELECT * FROM hr_asset_lookups ORDER BY kind,name')).rows;
  const settings=(await pool.query('SELECT * FROM hr_asset_settings WHERE id=1')).rows[0];return {...ctx,categories,employees,locations,lookups,settings};
 }
 if(path==='register'&&method==='GET'){
  const ctx=await context(pool,p);const rows=(await pool.query(`SELECT a.*,c.name AS category,c.data AS category_data,COALESCE(e.name,a.data->'holder'->>'name') AS employee FROM hr_asset_register a JOIN hr_asset_categories c ON c.id=a.category_id LEFT JOIN hr_records e ON e.id=a.employee_id WHERE ($1::text[] IS NULL OR a.site_id::text=ANY($1)) AND ($2::uuid IS NULL OR (a.employee_id=$2 OR a.data->>'lostEmployeeId'=$2::text)) ORDER BY a.created_at DESC`,[ctx.sites,ctx.self])).rows;
  return rows.map(a=>({...a,bookValue:bookValue({...a.data,status:a.status},a.data.depreciation||a.category_data)}));
 }
 /* Employee Master › Assets (owner, 15 Dec 2026): every asset now with somebody, and every lost one whose recovery is
    pending, of the login's sites (the asset's site or the person's). With ?number= only that person's. */
 if(path==='held'&&method==='GET'){
  const ctx=await context(pool,p);const number=params.get('number')?employeeNumber(params.get('number')):'';
  if(params.get('number')&&!number)fail('Enter the Employee ID as Employee Master shows it');
  const rows=(await pool.query(HELD_SQL+(number?` AND (a.holder_number=$3 OR (a.data->>'lostNumber'=$3 AND COALESCE(a.data->>'recoveryCleared','false')<>'true'))`:` AND (a.status='Assigned' OR (a.status='Lost' AND COALESCE(a.data->>'lostNumber','')<>'' AND COALESCE(a.data->>'recoveryCleared','false')<>'true'))`)+' ORDER BY a.tag',number?[ctx.sites,ctx.self,number]:[ctx.sites,ctx.self])).rows;
  return {assets:rows.map(heldLine)};
 }
 /* One person's panel: who they are, what they hold, and the assets in stock that can be given (Available, of the
    login's sites). */
 if(path==='person'&&method==='GET'){
  const ctx=await context(pool,p);const holder=await holderOf(pool,ctx,params.get('number'));
  const held=(await pool.query(HELD_SQL+` AND (a.holder_number=$3 OR (a.data->>'lostNumber'=$3 AND COALESCE(a.data->>'recoveryCleared','false')<>'true')) ORDER BY a.tag`,[ctx.sites,ctx.self,holder.number])).rows.map(heldLine);
  const reserved=await reservedTags(pool);
  const stock=ctx.role==='Employee'?[]:(await pool.query(`SELECT a.id,a.tag,a.version,a.category_id,a.serial,a.site_id,a.data->>'name' AS name,a.data->>'makeModel' AS make_model,a.data->>'condition' AS condition,
   COALESCE(a.data->'ident','{}'::jsonb) AS ident,a.data->>'purchaseDate' AS purchase_date,a.data->>'purchaseCost' AS purchase_cost,a.data->>'vendor' AS vendor,a.data->>'invoice' AS invoice,a.data->>'warrantyExpiry' AS warranty FROM hr_asset_register a WHERE a.status='Available' AND ($1::text[] IS NULL OR a.site_id::text=ANY($1)) ORDER BY a.tag LIMIT 2000`,[ctx.sites])).rows.filter(a=>!reserved.has(a.tag.toUpperCase()));
  // What the joining form chose and could not be given (no longer in stock when the employee became Active).
  const joining=holder.employeeId?((await pool.query('SELECT data FROM hr_asset_joining WHERE employee_id=$1',[holder.employeeId])).rows[0]?.data?.assets||[]).filter(x=>!x.given):[];
  return {holder,assets:held,stock,joining};
 }
 /* The joining form's Assets step: the assets in stock (Available, of the login's sites) not kept for another joining
    form, with their type and site. ?employee= (an Employee ID) leaves that form's own choices out of the kept ones. */
 if(path==='stock'&&method==='GET'){
  const ctx=await context(pool,p);if(ctx.role==='Employee')return {stock:[]};const reserved=await reservedTags(pool,String(params.get('employee')||''));
  const rows=(await pool.query(`SELECT a.id,a.version,a.tag,a.serial,c.name AS category,a.data->>'name' AS name,a.data->>'makeModel' AS make_model,a.data->>'condition' AS condition,s.name AS site,
   COALESCE(a.data->'ident','{}'::jsonb) AS ident,a.data->'joining' AS joining,a.data->>'purchaseDate' AS purchase_date,a.data->>'purchaseCost' AS purchase_cost,a.data->>'vendor' AS vendor,a.data->>'invoice' AS invoice,a.data->>'warrantyExpiry' AS warranty
   FROM hr_asset_register a JOIN hr_asset_categories c ON c.id=a.category_id LEFT JOIN hr_records s ON s.id=a.site_id
   WHERE a.status='Available' AND ($1::text[] IS NULL OR a.site_id::text=ANY($1)) ORDER BY c.name,a.tag LIMIT 2000`,[ctx.sites])).rows;
  const code=String(params.get('employee')||'');
  return {stock:rows.filter(a=>!reserved.has(a.tag.toUpperCase())).map(a=>({id:a.id,version:a.version,tag:a.tag,serial:a.serial||'',category:a.category,name:a.name||'',makeModel:a.make_model||'',condition:a.condition||'',site:a.site||'',
   ident:a.ident||{},purchase:{date:a.purchase_date||'',cost:a.purchase_cost??null,vendor:a.vendor||'',invoice:a.invoice||'',warranty:a.warranty||''},
   details:a.joining&&(a.joining.code||'')===code?joiningLine(a.joining):null}))};
 }
 /* The joining form's Assets step (owner, 17 Dec 2026: "Yes, build it" to the full asset form there): the numbers,
    accessories, condition, photos and purpose of an asset in stock chosen for the form, checked as Give an asset checks
    them and kept on the asset (data.joining) until the Directors' approval makes the employee Active; then they are its
    handover (issueJoining). The employee's own check is confirmed in Employee Master › Assets after that. */
 const joiningDetails=path.match(/^joining-details\/([a-f0-9-]{36})$/i);if(joiningDetails&&method==='POST'){
  permit(p,'move');return tx(async db=>{const a=await asset(db,p,joiningDetails[1],true);if(input.version!==a.version)fail('Asset changed; refresh and try again',409);
   if(a.status!=='Available')fail(`${a.tag} is not in stock (${a.status})`);
   const code=String(input.employee||'').trim().slice(0,40),name=String(input.name||'').trim().slice(0,200);
   const kept=(await reservedTags(db,code)).get(a.tag.toUpperCase());if(kept)fail(`${a.tag} is kept for the joining form of ${kept.name} (${kept.code})`,409);
   const before=a.data.joining&&(a.data.joining.code||'')===code?a.data.joining.photos||[]:[];
   const keep=(Array.isArray(input.photos)?input.photos:[]).filter(x=>x?.keep).map(x=>{const hit=before.find(b=>b.id===String(x.keep));if(!hit)fail('A saved photo is no longer on this asset: add it again');return hit;});
   const form=await handoverIn(db,p,a,input,{joining:true,kept:keep});
   if(!(await db.query("SELECT 1 FROM hr_asset_lookups WHERE kind='condition' AND name=$1",[form.handover.condition])).rowCount)fail('Choose a valid condition');
   for(const x of form.files)await db.query("INSERT INTO hr_asset_files(id,asset_id,handover_id,kind,label,name,type,size,bytes,created_by) VALUES($1,$2,NULL,'photo',$3,$4,$5,$6,$7,$8)",[x.id,a.id,x.label,x.name,x.type,x.size,x.bytes,p.actor]);
   const {purpose,condition,marks,accessories,photos}=form.handover;
   const joining={code,name,savedOn:new Date().toISOString(),savedBy:p.actor,purpose,condition,marks,accessories,photos};
   const version=a.version+1;
   await db.query('UPDATE hr_asset_register SET data=$2,version=version+1,updated_at=now() WHERE id=$1',[a.id,{...a.data,joining}]);
   await audit(db,p,'ASSET_JOINING_DETAILS',a.id,{tag:a.tag,employee:code,name,ident:a.data.ident,accessories,photos:photos.length,purpose});
   return {ok:true,version,details:joiningLine(joining)};});
 }
 /* Employee Master › Assets: every asset in stock a joining form chose and keeps (the employee is not Active yet), so
    HR sees it before the Directors' approval (owner, 17 Dec 2026: "whoever's asset is added in add new employee
    should reflect in Asset"). */
 if(path==='joining-kept'&&method==='GET'){
  const ctx=await context(pool,p);if(ctx.role==='Employee')return {kept:[]};
  const reserved=await reservedTags(pool);if(!reserved.size)return {kept:[]};
  const rows=(await pool.query(`SELECT a.id,a.tag,a.status,a.serial,c.name AS category,a.data->>'name' AS name,a.data->>'makeModel' AS make_model,a.data->'joining' AS joining,s.name AS site
   FROM hr_asset_register a JOIN hr_asset_categories c ON c.id=a.category_id LEFT JOIN hr_records s ON s.id=a.site_id
   WHERE upper(a.tag)=ANY($1::text[]) AND ($2::text[] IS NULL OR a.site_id::text=ANY($2)) ORDER BY a.tag`,[[...reserved.keys()],ctx.sites])).rows;
  return {kept:rows.map(a=>{const r=reserved.get(a.tag.toUpperCase()),j=a.joining&&(a.joining.code||'')===r.code?a.joining:null;
   return {id:a.id,tag:a.tag,status:a.status,category:a.category,name:a.name||'',makeModel:a.make_model||'',serial:a.serial||'',site:a.site||'',
    code:r.code||'',employee:r.name||'',formStatus:r.status||'',details:!!j,photos:j?.photos?.length||0,accessories:(j?.accessories||[]).map(x=>x.name)};})};
 }
 /* An asset given at joining reaches the employee with the details of the form but without their own check: HR
    confirms it here once the employee has checked the asset, its numbers and the accessories (then prints the sheet). */
 const handoverCheck=path.match(/^handover-check\/([a-f0-9-]{36})$/i);if(handoverCheck&&method==='POST'){
  permit(p,'move');return tx(async db=>{const a=await asset(db,p,handoverCheck[1],true);if(input.version!==a.version)fail('Asset changed; refresh and try again',409);
   if(a.status!=='Assigned'||!a.data.handover)fail('The handover is confirmed for an asset now with an employee');
   if(a.data.handover.checked)fail('The handover of this asset is already confirmed',409);
   if(input.checked!==true)fail('Tick that the employee checked the asset, its numbers and the accessories with you');
   const handover={...a.data.handover,checked:true,checkedBy:p.actor,checkedOn:indiaToday()};
   const version=a.version+1;
   await db.query('UPDATE hr_asset_register SET data=$2,version=version+1,updated_at=now() WHERE id=$1',[a.id,{...a.data,handover}]);
   await db.query("INSERT INTO hr_asset_movements(id,asset_id,action,actor,data) VALUES($1,$2,'Handover checked',$3,$4)",[randomUUID(),a.id,p.actor,{holder:a.data.holder||null}]);
   await audit(db,p,'ASSET_HANDOVER_CHECKED',a.id,{tag:a.tag,holder:a.data.holder?.code});
   return {ok:true,version};});
 }
 /* Give an asset to an Employee Master employee: one in stock, or a new one entered here (made and given in one go). */
 if(path==='give'&&method==='POST'){
  permit(p,'move');if(input.asset)permit(p,'write');
  return tx(async db=>{const ctx=await context(db,p);const holder=await holderOf(db,ctx,input.employeeId);
   if(!holder.active)fail(`${holder.name} (${holder.code}) has left: no asset is given to a person who has left`);
   let id=input.assetId,version=input.version;
   if(input.asset){const made=await createIn(db,p,ctx,{...input.asset,siteId:input.asset.siteId||holder.siteId});id=made.id;version=1;}
   else if(!id)fail('Choose an asset in stock or enter a new one');
   const a=await asset(db,p,id,true);if(version!==a.version)fail('Asset changed; refresh and try again',409);
   const kept=(await reservedTags(db,holder.code)).get(a.tag.toUpperCase());if(kept)fail(`${a.tag} is kept for the joining form of ${kept.name} (${kept.code})`,409);
   // The employee asset form (17 Dec 2026) sends ident: the numbers, accessories, condition, photos and the check.
   const form=input.ident!==undefined?await handoverIn(db,p,a,input):null;
   const moved=await moveIn(db,p,a,{action:'Issue',expectedReturn:input.expectedReturn,condition:input.condition,notes:input.notes},{...holder,id:holder.employeeId,status:'ACTIVE',data:{}},form?{handover:form.handover}:{});
   if(form){for(const x of form.files)await db.query("INSERT INTO hr_asset_files(id,asset_id,handover_id,kind,label,name,type,size,bytes,created_by) VALUES($1,$2,$3,'photo',$4,$5,$6,$7,$8,$9)",[x.id,a.id,moved.movementId,x.label,x.name,x.type,x.size,x.bytes,p.actor]);
    await audit(db,p,'ASSET_HANDOVER',a.id,{tag:a.tag,holder:holder.code,ident:a.data.ident,accessories:form.handover.accessories,photos:form.files.length,purpose:form.handover.purpose});}
   return {ok:true,id,tag:a.tag};});
 }
 /* Identify an asset (smart search): any number or a part of it (tag, serial, service tag, IMEI, MAC, computer name,
    SIM, mobile number, an accessory's serial) or the holder's Employee ID or name, in the login's sites. */
 if(path==='identify'&&method==='GET'){
  const ctx=await context(pool,p);const raw=String(params.get('q')||'').slice(0,100),q=searchText([raw]);
  if(q.length<3)return {assets:[]};
  const number=/^(CM[PL]L)?\d{2,}$/i.test(raw.replace(/\s/g,''))?employeeNumber(raw):'';
  const rows=(await pool.query(`SELECT a.*,c.name AS category,s.name AS site_name FROM hr_asset_register a JOIN hr_asset_categories c ON c.id=a.category_id LEFT JOIN hr_records s ON s.id=a.site_id
   WHERE ($1::text[] IS NULL OR a.site_id::text=ANY($1) OR a.data->'holder'->>'siteId'=ANY($1) OR a.data->'lostHolder'->>'siteId'=ANY($1)) AND ($2::uuid IS NULL OR a.employee_id=$2 OR a.data->>'lostEmployeeId'=$2::text)
   AND (regexp_replace(upper(concat_ws(' ',a.tag,a.serial,a.data->>'name',a.data->>'makeModel',a.holder_number,a.data->'holder'->>'code',a.data->'holder'->>'name',a.data->'lostHolder'->>'code',a.data->'lostHolder'->>'name',
     (SELECT string_agg(v.value,' ') FROM jsonb_each_text(CASE WHEN jsonb_typeof(a.data->'ident')='object' THEN a.data->'ident' ELSE '{}'::jsonb END) v),
     (SELECT string_agg(x->>'serial',' ') FROM jsonb_array_elements(CASE WHEN jsonb_typeof(a.data->'handover'->'accessories')='array' THEN a.data->'handover'->'accessories' ELSE '[]'::jsonb END) x))),'[^A-Z0-9]','','g') LIKE '%'||$3||'%'
    OR ($4::text<>'' AND (a.holder_number=$4 OR a.data->>'lostNumber'=$4)))
   ORDER BY (a.status='Assigned') DESC,a.tag LIMIT 50`,[ctx.sites,ctx.self,q,number])).rows;
  const history=rows.length?(await pool.query('SELECT asset_id,action,actor,occurred_at,data FROM hr_asset_movements WHERE asset_id=ANY($1::uuid[]) ORDER BY occurred_at DESC,id',[rows.map(r=>r.id)])).rows:[];
  return {assets:rows.map(a=>({...heldLine(a),site:a.site_name||'',history:history.filter(h=>h.asset_id===a.id).slice(0,8).map(historyLine)}))};
 }
 /* While a number is typed on the form: is it right, and is it on another asset of the register (any site)? */
 if(path==='ident-check'&&method==='GET'){
  const ctx=await context(pool,p);const key=String(params.get('key')||''),value=String(params.get('value')||'').slice(0,200);
  const except=/^[a-f0-9-]{36}$/i.test(params.get('except')||'')?params.get('except'):null;
  let row;
  if(key==='serial'){if(!value.trim())return {};row=(await pool.query("SELECT tag,status,site_id,data->'holder' AS holder FROM hr_asset_register WHERE ($1::uuid IS NULL OR id<>$1) AND lower(serial)=lower($2) LIMIT 1",[except,value.trim()])).rows[0];}
  else{const field=profileOf(params.get('category')).fields.find(x=>x.key===key);if(!field)fail('Unknown field');const error=valueError(field.kind,value);if(error)return {error};
   if(!field.unique||!value.trim())return {};
   row=(await pool.query("SELECT tag,status,site_id,data->'holder' AS holder FROM hr_asset_register WHERE ($1::uuid IS NULL OR id<>$1) AND data->'identKeys' ? $2 LIMIT 1",[except,identKey(field.kind,value)])).rows[0];}
  if(!row)return {};
  const mine=!ctx.sites||ctx.sites.includes(String(row.site_id))||ctx.sites.includes(String(row.holder?.siteId||''));
  return {on:{tag:row.tag,with:!mine?'another site':row.holder?.name?`${row.holder.code} · ${row.holder.name}`:row.status}};
 }
 /* The asset identity sheet: every number, the handover (accessories, condition, photos, the employee's check and the
    signed copy), purchase and warranty, and the history. */
 const sheet=path.match(/^sheet\/([a-f0-9-]{36})$/i);if(sheet&&method==='GET'){
  const a=await asset(pool,p,sheet[1]);const more=(await pool.query('SELECT c.name AS category,s.name AS site_name FROM hr_asset_categories c LEFT JOIN hr_records s ON s.id=$2 WHERE c.id=$1',[a.category_id,a.site_id])).rows[0]||{};
  const files=(await pool.query('SELECT id,kind,label,name,type,size,handover_id,created_at FROM hr_asset_files WHERE asset_id=$1 ORDER BY created_at',[a.id])).rows;
  const history=(await pool.query('SELECT asset_id,action,actor,occurred_at,data FROM hr_asset_movements WHERE asset_id=$1 ORDER BY occurred_at DESC,id LIMIT 30',[a.id])).rows.map(historyLine);
  const d=a.data||{},now=d.handover?.id||null;
  return {asset:{...heldLine({...a,category:more.category||''}),site:more.site_name||''},purchase:{date:d.purchaseDate||'',cost:d.purchaseCost??null,vendor:d.vendor||'',invoice:d.invoice||'',warranty:d.warrantyExpiry||''},
   lastReturn:d.lastReturn||null,files:files.filter(f=>now&&f.handover_id===now).map(f=>({id:f.id,kind:f.kind,label:f.label,name:f.name,type:f.type,size:f.size})),history};
 }
 const file=path.match(/^file\/([a-f0-9-]{36})$/i);if(file&&method==='GET'){
  const row=(await pool.query('SELECT * FROM hr_asset_files WHERE id=$1',[file[1]])).rows[0];if(!row)fail('File not found',404);await asset(pool,p,row.asset_id);
  return {name:row.name,type:row.type,data:Buffer.from(row.bytes).toString('base64')};
 }
 /* The handover sheet the employee signed, uploaded after it was printed (PDF, JPEG or PNG up to 3 MB). */
 const signed=path.match(/^signed\/([a-f0-9-]{36})$/i);if(signed&&method==='POST'){
  permit(p,'move');return tx(async db=>{const a=await asset(db,p,signed[1],true);if(input.version!==a.version)fail('Asset changed; refresh and try again',409);
   if(a.status!=='Assigned'||!a.data.handover)fail('The signed sheet is uploaded for an asset now with an employee');
   const bytes=Buffer.from(String(input.data||''),'base64'),type=fileType(bytes,{pdf:true});
   if(!type)fail('Upload the signed sheet as a PDF, JPEG or PNG');if(bytes.length>SIGNED_BYTES)fail('The signed sheet is over 3 MB');
   const id=randomUUID(),name=String(input.name||'Signed sheet').slice(0,120);
   await db.query("INSERT INTO hr_asset_files(id,asset_id,handover_id,kind,label,name,type,size,bytes,created_by) VALUES($1,$2,$3,'signed','Signed handover sheet',$4,$5,$6,$7,$8)",[id,a.id,a.data.handover.id||null,name,type,bytes.length,bytes,p.actor]);
   const info={id,name,at:new Date().toISOString(),by:p.actor};
   await db.query('UPDATE hr_asset_register SET data=$2,version=version+1,updated_at=now() WHERE id=$1',[a.id,{...a.data,handover:{...a.data.handover,signed:info}}]);
   await db.query("INSERT INTO hr_asset_movements(id,asset_id,action,actor,data) VALUES($1,$2,'Signed sheet uploaded',$3,$4)",[randomUUID(),a.id,p.actor,{fileId:id,name,holder:a.data.holder||null}]);
   await audit(db,p,'ASSET_SIGNED_SHEET',a.id,{tag:a.tag,file:name,holder:a.data.holder?.code});
   return {ok:true,signed:info};});
 }
 if(path==='reminders'&&method==='GET'){const ctx=await context(pool,p);return (await pool.query("SELECT r.* FROM hr_asset_reminders r JOIN hr_asset_register a ON a.id=r.asset_id WHERE day=(now() AT TIME ZONE 'Asia/Kolkata')::date AND ($1::text[] IS NULL OR a.site_id::text=ANY($1)) AND ($2::uuid IS NULL OR (a.employee_id=$2 OR a.data->>'lostEmployeeId'=$2::text)) ORDER BY kind",[ctx.sites,ctx.self])).rows;}
 if(path==='category'&&method==='POST'){
  permit(p,'admin');if((await siteIds(pool,p))!==null)fail('Category changes require access to all sites',403);const data=categoryData(input);
  return tx(async db=>{const id=input.id||randomUUID();if(input.id){const old=(await db.query('SELECT * FROM hr_asset_categories WHERE id=$1 FOR UPDATE',[id])).rows[0];if(!old)fail('Category not found',404);if(old.prefix!==data.prefix)fail('Tag prefix cannot change after creation');await db.query('UPDATE hr_asset_categories SET name=$2,data=$3,updated_at=now() WHERE id=$1',[id,data.name,data]);}else await db.query('INSERT INTO hr_asset_categories(id,name,prefix,data) VALUES($1,$2,$3,$4)',[id,data.name,data.prefix,data]);await audit(db,p,'ASSET_CATEGORY',id,data);return {id};});
 }
 if(path==='lookup'&&method==='POST'){permit(p,'write');const ctx=await context(pool,p);const name=String(input.name||'').trim();if(!name||name.length>120)fail('Enter a name');if(input.kind==='location'){if(ctx.sites!==null)fail('New locations require all-site access',403);return tx(async db=>{const id=randomUUID(),code='LOC-'+id.slice(0,8);await db.query("INSERT INTO hr_records(id,kind,code,name,data,status,created_by,updated_by) VALUES($1,'sites',$2,$3,$4,'ACTIVE',$5,$5)",[id,code,name,{code,name},p.actor]);await audit(db,p,'ASSET_LOCATION',id,{name});return {id};});}if(!['vendor','condition'].includes(input.kind))fail('Invalid lookup');if(ctx.sites!==null)fail('Global lookup changes require all-site access',403);return tx(async db=>{const id=randomUUID();await db.query('INSERT INTO hr_asset_lookups(id,kind,name) VALUES($1,$2,$3)',[id,input.kind,name]);await audit(db,p,'ASSET_LOOKUP',id,input);return {id};});}
 if(path==='settings'&&method==='POST'){permit(p,'admin');if((await siteIds(pool,p))!==null)fail('Settings require all-site access',403);if(typeof input.blockFNF!=='boolean')fail('Invalid setting');return tx(async db=>{await db.query('UPDATE hr_asset_settings SET block_fnf=$1 WHERE id=1',[input.blockFNF]);await audit(db,p,'ASSET_SETTINGS',null,input);return {ok:true};});}
 if(path==='register'&&method==='POST'){
  permit(p,'write');return tx(async db=>createIn(db,p,await context(db,p),input));
 }
 const detail=path.match(/^detail\/([a-f0-9-]{36})$/i);if(detail&&method==='GET'){const a=await asset(pool,p,detail[1]);return {...a,history:(await pool.query('SELECT * FROM hr_asset_movements WHERE asset_id=$1 ORDER BY occurred_at,id',[a.id])).rows};}
 const move=path.match(/^move\/([a-f0-9-]{36})$/i);if(move&&method==='POST'){
  permit(p,'move');return tx(async db=>{const a=await asset(db,p,move[1],true);if(input.version!==a.version)fail('Asset changed; refresh and try again',409);
  let target=null;
  if(['Issue','Transfer'].includes(input.action)){
   // Asset Management picks a joined employee by record; Employee Master sends the Employee ID of any of its lines.
   if(input.employeeNumber){const h=await holderOf(db,await context(db,p),input.employeeNumber);target={...h,id:h.employeeId,status:h.active?'ACTIVE':'LEFT',data:{}};}
   else target=holderFrom(await employee(db,p,input.employeeId));
  }
  // Taking back an asset given with the form: the accessories that came back, what is missing and the amount to recover.
  let extra={};
  if(input.action==='Return'&&a.data.handover&&Array.isArray(input.accessoriesBack)){
   const back=new Set(input.accessoriesBack.map(x=>String(x).toLowerCase()));
   const missing=(a.data.handover.accessories||[]).filter(x=>!back.has(String(x.name).toLowerCase())).map(x=>x.name);
   let recovery=null;if(input.recovery!=null&&String(input.recovery).trim()!==''){recovery=Number(input.recovery);if(!Number.isFinite(recovery)||recovery<0||recovery>10_000_000)fail('Enter a valid amount to recover');}
   extra={returned:{missing,recovery}};
  }
  return moveIn(db,p,a,input,target,extra);});
 }
 const clear=path.match(/^employee\/([a-f0-9-]{36})$/i);if(clear&&method==='GET'){const e=await employee(pool,p,clear[1]);return clearance(pool,clear[1],employeeNumber(e.code));}
 if(path==='link-employee'&&method==='POST'){permit(p,'admin');return tx(async db=>{const e=await employee(db,p,input.employeeId);const username=String(input.username||'').trim().toLowerCase();if(!/^[a-z0-9_.@-]{2,120}$/.test(username))fail('Enter the exact Pulse username');await db.query('SELECT pg_advisory_xact_lock(hashtext($1))',['asset-user-'+username]);if((await db.query("SELECT id FROM hr_records WHERE kind='employees' AND lower(data->>'pulseUsername')=$1 AND id<>$2",[username,e.id])).rowCount)fail('Username already linked',409);await db.query("UPDATE hr_records SET data=jsonb_set(data,'{pulseUsername}',to_jsonb($2::text)),version=version+1 WHERE id=$1",[e.id,username]);await audit(db,p,'ASSET_EMPLOYEE_LINK',e.id,{username});return {ok:true};});}
 if(path==='fnf-check'&&method==='POST'){permit(p,'write');return tx(async db=>{const e=await employee(db,p,input.employeeId);const result=await clearance(db,input.employeeId,employeeNumber(e.code));const setting=(await db.query('SELECT block_fnf FROM hr_asset_settings WHERE id=1')).rows[0];if(setting.block_fnf&&result.pending)fail('F&F blocked: '+result.label);const id=randomUUID();await db.query('INSERT INTO hr_asset_fnf_checks(id,employee_id,actor,data) VALUES($1,$2,$3,$4)',[id,input.employeeId,p.actor,result]);return {...result,eligible:true};});}
 fail('Asset endpoint not found',404);
 }};
}

/** Every minute: employees made Active whose joining form chose assets get them, once (issueJoining). */
export async function issueJoiningAssets(pool){
 const rows=(await pool.query(`SELECT e.id,e.code,e.name,e.created_by,e.data FROM hr_records e
  WHERE e.kind='employees' AND e.status='ACTIVE' AND e.data->'officeData' ?| ARRAY['Asset 1','Asset 2','Asset 3','Asset 4','Asset 5']
  AND NOT EXISTS (SELECT 1 FROM hr_asset_joining j WHERE j.employee_id=e.id) ORDER BY e.updated_at LIMIT 50`)).rows;
 const api=createAssets(pool);let given=0;
 for(const e of rows){const out=await api.issueJoining(e);given+=(out||[]).filter(x=>x.given).length;}
 return {employees:rows.length,given};
}
