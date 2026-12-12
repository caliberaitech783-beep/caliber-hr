// Dashboard › document alerts (owner, 12 Dec 2026): employee documents (VTC, IME / PME, driving licence), site
// documents (labour licence, GMC / GPA, WC, mining lease / work order) and vehicle documents (fitness, insurance,
// PUC, road tax / permit, gate pass) that are pending, expired or expiring in the current month, site by site.
// Employee dates are read from the joining form and Employee Master; site and vehicle documents are kept here.
import {randomUUID} from 'node:crypto';
import {canWrite} from './modules.mjs';
import {dashboardScope} from './dashboard-scope.mjs';
import {validateDocument} from './holiday-documents.mjs';
import {joiningDateIso} from './employee-master-register.mjs';
import {employeeNumber} from './employee-number.mjs';
import {isDriverOrOperator} from './attendance-policy.mjs';
import {todayInIndia} from './joining-required.mjs';
import {OFFICE_SITES,isOfficeSite} from './office-staff-routing.mjs';

export const SITE_DOCUMENTS=['Labour Licence / Labour Certificate','GMC / GPA Policy','WC Policy','Mining Lease / Work Order'];
export const VEHICLE_DOCUMENTS=['Fitness','Insurance','PUC','Road Tax / Permit','Gate Pass'];
export const IMPORT_MAX=2000;
const fail=(message,status=400)=>{throw Object.assign(new Error(message),{status});};
const text=value=>String(value??'').trim();
const uuid=value=>/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(String(value||''));
export const vehicleKey=value=>text(value).toUpperCase().replace(/[^A-Z0-9]/g,'');
const labelKey=value=>text(value).toUpperCase().replace(/[^A-Z0-9]/g,'');

/* Where each expiry is written: the joining form's own field, then the headings of the site workbooks. */
const EMPLOYEE_DOCUMENTS=[
  {type:'VTC',office:['VTC Valid Upto'],sheet:['VTCVALIDUPTO','VTCEXPREDDATE','VTCEXPIREDDATE','VTCEXPIRYDATE','VTCDATETO','VALIDUPTO']},
  {type:'IME / PME',office:['Medical Fitness Valid Upto'],sheet:['IMEEXPIREDDATE','IMEEXPIRYDATE','IMEVALIDUPTO','PMEEXPIRYDATE','PMEVALIDUPTO','MEDICALFITNESSVALIDUPTO']},
  {type:'Driving licence',office:['DL Valid Upto','Rejoin - dlValidUpto'],sheet:['DLVALIDUPTO','LICENCEVALIDITY','DLVALIDITY','DLEXPIRYDATE']},
];
export const SHEET_KEYS=[...new Set(EMPLOYEE_DOCUMENTS.flatMap(item=>item.sheet))];

/** The latest date written ("TR date, NT date"), as YYYY-MM-DD; '' when none can be read without guessing. */
export function latestDate(values){
  return values.flatMap(value=>text(value).split(/[,;·|]/)).map(part=>joiningDateIso(part.trim())).filter(Boolean).sort().at(-1)||'';
}
const monthEnd=today=>{const [y,m]=today.split('-').map(Number);return new Date(Date.UTC(y,m,0)).toISOString().slice(0,10);};
/** '' when nothing is to be said. */
export function alertStatus(expiry,today){
  if(!expiry)return 'Pending';
  if(expiry<today)return 'Expired';
  return expiry<=monthEnd(today)?'Expires this month':'';
}

/** person: {code,name,siteId,site,siteCode,category,designation,department,office,sheet:{KEY:[values]}} */
export function employeeAlerts(person,today){
  if(isOfficeSite(person.siteCode))return [];
  const driver=['Driver','Operator'].includes(person.category)||isDriverOrOperator(person.designation,person.department);
  const alerts=[];
  for(const document of EMPLOYEE_DOCUMENTS){
    if(document.type==='Driving licence'&&!driver)continue;
    // The joining form wins; the workbooks are read only when the form has no date.
    const expiry=latestDate(document.office.map(key=>person.office?.[key]))||latestDate(document.sheet.flatMap(key=>person.sheet?.[key]||[]));
    const status=alertStatus(expiry,today);
    if(status)alerts.push({category:'EMPLOYEE',siteId:person.siteId,site:person.site,name:person.name,code:person.code,docType:document.type,expiry,status});
  }
  return alerts;
}

/** entries: rows of hr_site_documents (and the asset register's vehicle dates). The latest expiry of a kind counts. */
export function siteAndVehicleAlerts(sites,entries,today){
  const best=new Map(),vehicles=new Map();
  for(const entry of entries){
    const key=[entry.category,entry.siteId,vehicleKey(entry.vehicleNo),entry.docType].join('|');
    const held=best.get(key);
    if(!held||text(entry.expiry)>text(held.expiry)||entry.expiry===held.expiry&&entry.hasFile)best.set(key,entry);
    if(entry.category==='VEHICLE')vehicles.set(entry.siteId+'|'+vehicleKey(entry.vehicleNo),{siteId:entry.siteId,vehicleNo:entry.vehicleNo});
  }
  const alerts=[];
  const add=(category,site,vehicleNo,docType)=>{
    const entry=best.get([category,site.id,vehicleKey(vehicleNo),docType].join('|'));
    let status=alertStatus(entry?.expiry||'',today);
    if(entry&&!status&&!entry.hasFile)status='Not uploaded';
    if(status)alerts.push({category,siteId:site.id,site:site.name,name:category==='SITE'?site.name:vehicleNo,code:'',vehicleNo:category==='VEHICLE'?vehicleNo:'',docType,expiry:entry?.expiry||'',status});
  };
  const byId=new Map(sites.map(site=>[site.id,site]));
  for(const site of sites)if(!isOfficeSite(site.code))for(const docType of SITE_DOCUMENTS)add('SITE',site,'',docType);
  for(const vehicle of vehicles.values()){
    const site=byId.get(vehicle.siteId);
    if(site)for(const docType of VEHICLE_DOCUMENTS)add('VEHICLE',site,vehicle.vehicleNo,docType);
  }
  return alerts;
}

async function readSites(pool){
  return (await pool.query("SELECT id::text AS id,code,name FROM hr_records WHERE kind='sites' AND status='ACTIVE' ORDER BY name")).rows;
}
async function readEntries(pool){
  const saved=(await pool.query(`SELECT site_id::text AS "siteId",category,doc_type AS "docType",vehicle_no AS "vehicleNo",
      to_char(expiry,'YYYY-MM-DD') AS expiry,(content IS NOT NULL) AS "hasFile" FROM hr_site_documents`)).rows;
  // Vehicles of Asset Management, with the insurance and PUC dates it already holds.
  const assets=(await pool.query(`SELECT a.site_id::text AS "siteId",a.data->'custom' AS custom FROM hr_asset_register a
      JOIN hr_asset_categories c ON c.id=a.category_id WHERE lower(c.name)='vehicle' AND COALESCE(a.status,'')<>'RETIRED'`)).rows;
  for(const asset of assets){
    const vehicleNo=text(asset.custom?.registration);
    if(!vehicleNo)continue;
    for(const [docType,key] of [['Insurance','insuranceExpiry'],['PUC','pucExpiry']]){
      const expiry=joiningDateIso(text(asset.custom?.[key]));
      // The asset register holds no copy of the paper: the date alone is not an alert once it is in order.
      saved.push({siteId:asset.siteId,category:'VEHICLE',docType,vehicleNo,expiry,hasFile:Boolean(expiry)});
    }
  }
  return saved;
}

/* Employee Master is read a thousand lines at a time, each well inside the database's five seconds. */
async function readPeople(pool,sites){
  const byId=new Map(sites.map(site=>[site.id,site]));
  const people=new Map();
  const person=(number,id,siteId)=>{
    const site=byId.get(siteId);if(!site)return null;
    const key=siteId+'|'+(number||id);
    if(!people.has(key))people.set(key,{siteId,site:site.name,siteCode:site.code,office:{},sheet:{},code:'',name:'',category:'',designation:'',department:''});
    return people.get(key);
  };
  let after='00000000-0000-0000-0000-000000000000';
  for(;;){
    const rows=(await pool.query(`SELECT r.id::text AS id,r.site_id::text AS site_id,r.name,r.data->>'employeeId' AS code,r.data->>'status' AS status,
        r.data->>'category' AS category,r.data->>'designation' AS designation,r.data->>'department' AS department,
        r.data->'officeData' AS office,r.data->'sourceOverrides' AS overrides,
        (SELECT jsonb_agg(jsonb_build_array(f->>0,f->>1)) FROM jsonb_array_elements(COALESCE(r.data->'sources','[]'::jsonb)) w
           CROSS JOIN LATERAL jsonb_array_elements(w->'fields') f
          WHERE upper(regexp_replace(f->>0,'[^A-Za-z0-9]','','g'))=ANY($2) AND btrim(COALESCE(f->>1,''))<>'') AS written
      FROM hr_employee_master_register r
      WHERE r.id>$1::uuid AND hr_employee_register_visible(r.site_code,r.name,r.data)
      ORDER BY r.id LIMIT 1000`,[after,SHEET_KEYS])).rows;
    for(const row of rows){
      if(/left|inactive|resign|terminat/i.test(text(row.status)))continue;
      const entry=person(employeeNumber(row.code),row.id,row.site_id);if(!entry)continue;
      Object.assign(entry,{code:text(row.code),name:row.name,category:text(row.category),designation:text(row.designation),department:text(row.department)});
      Object.assign(entry.office,row.office||{});
      for(const [label,value] of row.written||[])(entry.sheet[labelKey(label)]??=[]).push(value);
      // An Edit in Employee Master replaces what the workbook wrote.
      for(const [key,value] of Object.entries(row.overrides||{}))if(SHEET_KEYS.includes(key))entry.sheet[key]=[value];
    }
    if(rows.length<1000)break;
    after=rows.at(-1).id;
  }
  const joined=(await pool.query(`SELECT e.id::text AS id,e.code,e.name,e.data->>'siteId' AS site_id,e.data->'officeData' AS office
      FROM hr_records e WHERE e.kind='employees' AND e.status IN ('ACTIVE','APPROVED','PENDING')`)).rows;
  for(const row of joined){
    const entry=person(employeeNumber(row.code),row.id,row.site_id);if(!entry)continue;
    const office=row.office||{};
    Object.assign(entry,{code:row.code,name:row.name,category:text(office['Employee Category'])||entry.category,
      designation:text(office['Designation *'])||entry.designation,department:text(office['Department *'])||entry.department});
    for(const [key,value] of Object.entries(office))if(text(value))entry.office[key]=value;
  }
  return [...people.values()];
}

const KEEP_MS=5*60*1000;

export function createDocumentAlerts(pool,{now=()=>new Date()}={}){
  let kept=null;
  async function allAlerts(){
    const today=todayInIndia(now());
    if(!kept||kept.today!==today||now().getTime()-kept.at>=KEEP_MS){
      const entry={today,at:now().getTime()};
      entry.reading=(async()=>{
        const sites=await readSites(pool);
        const people=await readPeople(pool,sites);
        return {sites,alerts:[...siteAndVehicleAlerts(sites,await readEntries(pool),today),...people.flatMap(person=>employeeAlerts(person,today))]};
      })();
      kept=entry;
      entry.reading.catch(()=>{if(kept===entry)kept=null;});
    }
    return {today:kept.today,...await kept.reading};
  }
  const visibleIds=async profile=>{const scope=await dashboardScope(pool,profile);return scope.ids===null?null:new Set(scope.ids.map(String));};
  async function writable(profile,siteId){
    const ids=await visibleIds(profile);
    if(!canWrite(profile,'employees'))fail('Employee Master write access is required',403);
    if(ids!==null&&!ids.has(String(siteId)))fail('This site is outside your assigned sites',403);
  }
  const audit=(db,actor,action,id,detail)=>db.query("INSERT INTO hr_audit(actor,action,kind,record_id,detail) VALUES($1,$2,'siteDocuments',$3,$4)",[actor,action,id,detail]);

  /** One checked line of the register; the file is optional. */
  function document(input,sites){
    const category=input.category==='VEHICLE'?'VEHICLE':input.category==='SITE'?'SITE':fail('Choose Site or Vehicle document');
    const site=sites.find(item=>item.id===String(input.siteId||''))||fail('Choose a site');
    const vehicleNo=category==='VEHICLE'?text(input.vehicleNo).toUpperCase().replace(/\s+/g,' '):'';
    if(category==='VEHICLE'&&!/^[A-Z0-9][A-Z0-9 /-]{3,19}$/.test(vehicleNo))fail('Enter the vehicle number');
    const docType=text(input.docType);
    if(!(category==='SITE'?SITE_DOCUMENTS:VEHICLE_DOCUMENTS).includes(docType))fail('Choose the document');
    const expiry=joiningDateIso(text(input.expiry));
    if(!expiry)fail('Enter the expiry date (DD-MM-YYYY)');
    const file=input.content?validateDocument({name:input.name,content:input.content}):null;
    return {category,site,vehicleNo,docType,expiry,reference:text(input.reference).slice(0,200),file};
  }
  const insert=async(db,actor,item)=>{
    const id=randomUUID();
    await db.query(`INSERT INTO hr_site_documents(id,site_id,category,doc_type,vehicle_no,reference,expiry,file_name,mime,content,size,created_by)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,[id,item.site.id,item.category,item.docType,item.vehicleNo,item.reference,item.expiry,
      item.file?.name??null,item.file?.mime??null,item.file?.content??null,item.file?.size??null,actor]);
    await audit(db,actor,'ADD',id,{site:item.site.name,category:item.category,docType:item.docType,vehicleNo:item.vehicleNo,expiry:item.expiry,file:item.file?.name||''});
    return id;
  };
  async function inTransaction(work){
    const db=await pool.connect();
    try{await db.query('BEGIN');const result=await work(db);await db.query('COMMIT');kept=null;return result;}
    catch(error){await db.query('ROLLBACK');throw error;}
    finally{db.release();}
  }

  return {
    /** Counts for every site the login sees; with ?site= also that site's lines ('all' for every line's detail). */
    async dashboardDocuments(profile,params){
      const visible=await visibleIds(profile),{today,sites,alerts}=await allAlerts();
      const mine=visible===null?alerts:alerts.filter(alert=>visible.has(alert.siteId));
      const counts=new Map();
      for(const alert of mine){
        if(!counts.has(alert.siteId))counts.set(alert.siteId,{siteId:alert.siteId,site:alert.site,expired:0,expiring:0,pending:0});
        const row=counts.get(alert.siteId);
        row[alert.status==='Expired'?'expired':alert.status==='Expires this month'?'expiring':'pending']++;
      }
      const chosen=params?.get('site')||'';
      return {today,
        documentTypes:{SITE:SITE_DOCUMENTS,VEHICLE:VEHICLE_DOCUMENTS},
        sites:sites.filter(site=>visible===null||visible.has(site.id)).map(site=>({id:site.id,name:site.name})),
        counts:[...counts.values()].sort((a,b)=>a.site.localeCompare(b.site)),
        alerts:chosen?mine.filter(alert=>alert.siteId===chosen):[],
      };
    },
    async siteDocuments(profile,params,input){
      if(!input){
        const visible=await visibleIds(profile),id=params.get('id');
        if(id){
          if(!uuid(id))fail('Document not found',404);
          const row=(await pool.query('SELECT site_id::text AS site_id,file_name AS name,mime,content FROM hr_site_documents WHERE id=$1',[id])).rows[0];
          if(!row?.content||visible!==null&&!visible.has(row.site_id))fail('Document not found',404);
          return {name:row.name,mime:row.mime,content:row.content};
        }
        const site=params.get('site')||'';
        if(!uuid(site)||visible!==null&&!visible.has(site))fail('Choose a site of your own');
        return (await pool.query(`SELECT id::text AS id,category,doc_type AS "docType",vehicle_no AS "vehicleNo",reference,
            to_char(expiry,'YYYY-MM-DD') AS expiry,file_name AS "fileName",created_by AS "createdBy"
          FROM hr_site_documents WHERE site_id=$1 ORDER BY category,vehicle_no,doc_type,expiry DESC`,[site])).rows;
      }
      if(input.action==='delete'){
        if(!uuid(input.id))fail('Document not found',404);
        const row=(await pool.query('SELECT site_id::text AS site_id,category,doc_type,vehicle_no,file_name FROM hr_site_documents WHERE id=$1',[input.id])).rows[0];
        if(!row)fail('Document not found',404);
        await writable(profile,row.site_id);
        return inTransaction(async db=>{
          await db.query('DELETE FROM hr_site_documents WHERE id=$1',[input.id]);
          await audit(db,profile.actor,'DELETE',input.id,row);
          return {deleted:true};
        });
      }
      const lines=input.action==='import'?input.lines:[input];
      if(!Array.isArray(lines)||!lines.length||lines.length>IMPORT_MAX)fail(`Send 1 to ${IMPORT_MAX} lines`);
      const sites=await readSites(pool);
      const items=lines.map((line,index)=>{
        try{return document(line,sites);}
        catch(error){if(input.action==='import')error.message=`Line ${index+1}: ${error.message}`;throw error;}
      });
      for(const siteId of new Set(items.map(item=>item.site.id)))await writable(profile,siteId);
      return inTransaction(async db=>{
        const ids=[];
        for(const item of items)ids.push(await insert(db,profile.actor,item));
        return {added:ids.length};
      });
    },
  };
}
