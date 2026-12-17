import {randomUUID} from 'node:crypto';
import {siteIds} from './scope.mjs';
import {employeeNumber} from './employee-number.mjs';
import {permit,role,fail,bookValue,transition,date,categoryData,customData,nextTag,seeds} from './asset-domain.mjs';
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
  lost:a.status==='Lost',recoveryAmount:a.status==='Lost'?Number(d.recoveryAmount||0):null};
}
/* The joining form's Assets step (owner, 15 Dec 2026): "Asset 1" … "Asset 5" hold the tags HR chose from stock, with
   "Asset N Remarks". The assets are given when the employee becomes Active (the Directors' approval), never before. */
/** Assets given in one go from Employee Master › Assets (Add another asset). */
export const MAX_GIVE=10;
export const JOINING_ASSET_ROWS=5;
export function joiningAssetTags(officeData={}){
 const list=[];
 for(let n=1;n<=JOINING_ASSET_ROWS;n++){const tag=String(officeData['Asset '+n]||'').trim().toUpperCase();if(tag&&!list.some(x=>x.tag===tag))list.push({n,tag,remarks:String(officeData['Asset '+n+' Remarks']||'').trim().slice(0,500)});}
 return list;
}
// Tags a joining form not yet given out has chosen: they are kept for it, not offered or given to anybody else.
const RESERVED_SQL=`SELECT upper(btrim(v.value)) AS tag,e.code,e.name FROM hr_records e CROSS JOIN LATERAL jsonb_each_text(COALESCE(e.data->'officeData','{}'::jsonb)) v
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
 async function moveIn(db,p,a,input,target){
  const next=transition(a,input,target);const data={...a.data};
  if(['Issue','Transfer'].includes(input.action)){data.expectedReturn=date(input.expectedReturn,'Expected return');data.holder={number:target.number,code:target.code,name:target.name,siteId:target.siteId,siteCode:target.siteCode,site:target.site};data.issuedOn=indiaToday();data.issuedBy=p.actor;}
  else{delete data.expectedReturn;delete data.holder;delete data.issuedOn;delete data.issuedBy;}
  if(input.condition){if(!(await db.query("SELECT id FROM hr_asset_lookups WHERE kind='condition' AND name=$1",[input.condition])).rowCount)fail('Choose a valid condition');data.condition=input.condition;}
  if(input.action==='Mark lost'){data.lostEmployeeId=a.employee_id||'';data.lostNumber=a.holder_number||'';if(a.data.holder)data.lostHolder=a.data.holder;data.recoveryAmount=Number(input.amount);data.recoveryCleared=false;}
  if(input.action==='Found'){delete data.lostEmployeeId;delete data.lostNumber;delete data.lostHolder;delete data.recoveryAmount;delete data.recoveryCleared;}
  if(input.action==='Dispose'){data.disposalMethod=String(input.method).slice(0,120);data.disposalAmount=Number(input.amount);}
  await db.query('UPDATE hr_asset_register SET status=$2,employee_id=$3,holder_number=$4,data=$5,version=version+1,updated_at=now() WHERE id=$1',[a.id,next.status,next.employee_id,next.holder_number,data]);
  await db.query('INSERT INTO hr_asset_movements(id,asset_id,action,actor,data) VALUES($1,$2,$3,$4,$5)',[randomUUID(),a.id,input.action,p.actor,{from:a.status,to:next.status,fromEmployee:a.employee_id,toEmployee:next.employee_id,fromHolder:a.data.holder||null,toHolder:data.holder&&next.status==='Assigned'?data.holder:null,amount:input.amount,method:input.method,notes:String(input.notes||'').slice(0,2000),condition:data.condition,expectedReturn:data.expectedReturn}]);
  await audit(db,p,'ASSET_MOVEMENT',a.id,{action:input.action,tag:a.tag,holder:next.holder_number?data.holder:undefined,from:a.data.holder||undefined});
  return {ok:true};
 }
 /* The designation of each holder, for the Assets section's Designation filter (owner, 17 Dec 2026): the joined
    employee of the number first, else its Employee Master line, as Employee Master shows it. One read for all of them;
    a failure leaves the designations blank and never the list. */
 async function designationsOf(db,numbers){
  const map=new Map();if(!numbers.length)return map;
  try{
   for(const row of (await db.query(`SELECT hr_employee_number(r.data->>'employeeId') AS number,r.data->>'designation' AS designation FROM hr_employee_master_register r
    WHERE hr_employee_number(r.data->>'employeeId')=ANY($1) AND COALESCE(r.data->>'designation','')<>'' ORDER BY r.created_at`,[numbers])).rows)
    if(!map.has(row.number))map.set(row.number,row.designation.trim());
   for(const row of (await db.query(`SELECT hr_employee_number(e.code) AS number,COALESCE(NULLIF(e.data->>'designationTitle',''),des.name,e.data->'officeData'->>'Designation *','') AS designation
    FROM hr_records e LEFT JOIN hr_records des ON des.kind='designations' AND des.id::text=e.data->>'designationId'
    WHERE e.kind='employees' AND e.status IN ('ACTIVE','APPROVED','INACTIVE') AND hr_employee_number(e.code)=ANY($1)`,[numbers])).rows)
    if(row.designation)map.set(row.number,String(row.designation).trim());
  }catch(error){console.error('Asset holders: designations not read',error.message);}
  return map;
 }
 const HELD_SQL=
`SELECT a.*,c.name AS category FROM hr_asset_register a JOIN hr_asset_categories c ON c.id=a.category_id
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
     await moveIn(db,by,a,{action:'Issue',notes:['Given at joining',t.remarks].filter(Boolean).join(': ')},{...holder,id:holder.employeeId,status:'ACTIVE',data:{}});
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
  const assets=rows.map(heldLine);
  const posts=await designationsOf(pool,[...new Set(assets.map(a=>a.number).filter(Boolean))]);
  return {assets:assets.map(a=>({...a,designation:posts.get(a.number)||''}))};
 }
 /* One person's panel: who they are, what they hold, and the assets in stock that can be given (Available, of the
    login's sites). */
 if(path==='person'&&method==='GET'){
  const ctx=await context(pool,p);const holder=await holderOf(pool,ctx,params.get('number'));
  const held=(await pool.query(HELD_SQL+` AND (a.holder_number=$3 OR (a.data->>'lostNumber'=$3 AND COALESCE(a.data->>'recoveryCleared','false')<>'true')) ORDER BY a.tag`,[ctx.sites,ctx.self,holder.number])).rows.map(heldLine);
  const reserved=await reservedTags(pool);
  const stock=ctx.role==='Employee'?[]:(await pool.query(`SELECT a.id,a.tag,a.version,a.category_id,a.serial,a.site_id,a.data->>'name' AS name,a.data->>'makeModel' AS make_model,a.data->>'condition' AS condition FROM hr_asset_register a WHERE a.status='Available' AND ($1::text[] IS NULL OR a.site_id::text=ANY($1)) ORDER BY a.tag LIMIT 2000`,[ctx.sites])).rows.filter(a=>!reserved.has(a.tag.toUpperCase()));
  // What the joining form chose and could not be given (no longer in stock when the employee became Active).
  const joining=holder.employeeId?((await pool.query('SELECT data FROM hr_asset_joining WHERE employee_id=$1',[holder.employeeId])).rows[0]?.data?.assets||[]).filter(x=>!x.given):[];
  return {holder,assets:held,stock,joining};
 }
 /* The joining form's Assets step: the assets in stock (Available, of the login's sites) not kept for another joining
    form, with their type and site. ?employee= (an Employee ID) leaves that form's own choices out of the kept ones. */
 if(path==='stock'&&method==='GET'){
  const ctx=await context(pool,p);if(ctx.role==='Employee')return {stock:[]};const reserved=await reservedTags(pool,String(params.get('employee')||''));
  const rows=(await pool.query(`SELECT a.tag,a.serial,c.name AS category,a.data->>'name' AS name,a.data->>'makeModel' AS make_model,a.data->>'condition' AS condition,s.name AS site
   FROM hr_asset_register a JOIN hr_asset_categories c ON c.id=a.category_id LEFT JOIN hr_records s ON s.id=a.site_id
   WHERE a.status='Available' AND ($1::text[] IS NULL OR a.site_id::text=ANY($1)) ORDER BY c.name,a.tag LIMIT 2000`,[ctx.sites])).rows;
  return {stock:rows.filter(a=>!reserved.has(a.tag.toUpperCase())).map(a=>({tag:a.tag,serial:a.serial||'',category:a.category,name:a.name||'',makeModel:a.make_model||'',condition:a.condition||'',site:a.site||''}))};
 }
 /* Give an asset to an Employee Master employee: one in stock, or a new one entered here (made and given in one go). */
 /* Give: one asset ({assetId, version} from stock, or {asset} entered new), or several at once (owner, 17 Dec 2026:
    "i need the add on tab to add multiple assets"): items [{assetId, version} | {asset}], up to 10, in one transaction,
    so either all are given or none, and an error names the asset of the line it is about. */
 if(path==='give'&&method==='POST'){
  const items=Array.isArray(input.items)?input.items:[{assetId:input.assetId,version:input.version,asset:input.asset}];
  if(!items.length)fail('Choose an asset in stock or enter a new one');
  if(items.length>MAX_GIVE)fail(`Give at most ${MAX_GIVE} assets at a time`);
  permit(p,'move');if(items.some(item=>item?.asset))permit(p,'write');
  const stockIds=items.map(item=>item?.assetId).filter(Boolean);
  if(new Set(stockIds).size!==stockIds.length)fail('The same asset is chosen on two lines');
  return tx(async db=>{const ctx=await context(db,p);const holder=await holderOf(db,ctx,input.employeeId);
   if(!holder.active)fail(`${holder.name} (${holder.code}) has left: no asset is given to a person who has left`);
   const reserved=await reservedTags(db,holder.code);const given=[];
   for(const [index,item] of items.entries()){
    const line=items.length>1?`Asset ${index+1}: `:'';
    try{
     let id=item?.assetId,version=item?.version;
     if(item?.asset){const made=await createIn(db,p,ctx,{...item.asset,siteId:item.asset.siteId||holder.siteId});id=made.id;version=1;}
     else if(!id)fail('Choose an asset in stock or enter a new one');
     const a=await asset(db,p,id,true);if(version!==a.version)fail('Asset changed; refresh and try again',409);
     const kept=reserved.get(a.tag.toUpperCase());if(kept)fail(`${a.tag} is kept for the joining form of ${kept.name} (${kept.code})`,409);
     await moveIn(db,p,a,{action:'Issue',expectedReturn:input.expectedReturn,condition:input.condition,notes:input.notes},{...holder,id:holder.employeeId,status:'ACTIVE',data:{}});
     given.push({id,tag:a.tag});
    }catch(error){if(line&&error instanceof Error)error.message=line+error.message;throw error;}
   }
   return {ok:true,id:given[0].id,tag:given[0].tag,given};});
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
  return moveIn(db,p,a,input,target);});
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
