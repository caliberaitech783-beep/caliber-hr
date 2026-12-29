import {excelApproval} from './excel-approval.mjs';
// Match Excel rows by Employee ID. Update existing hours only; add unknown IDs
// with Excel work details and an explicitly selected, permitted site.
import {randomUUID,createHash} from 'node:crypto';
import {employeeNumber,samePerson,heldNumbers,typedIdProblem} from './employee-number.mjs';
import {WORKING_HOURS_FIELD,allowedText,loadWorkingHours,normalizeWorkingHours,workingHoursNumber} from './working-hours.mjs';
export {readWorkingHoursSheets} from './working-hours-sheet.mjs';
import {isEmployeeEntry} from './employee-master-register.mjs';
import {grantedMenus} from './modules.mjs';
import {siteIds} from './scope.mjs';

export const WORKING_HOURS_IMPORT_LIMIT = 15000;
const LIST_LIMIT = 300;
const detailFields=['department','designation','category','reportingTo','contact','email','status'];
const fail = (message, status = 400) => Object.assign(new Error(message), {status});
const text = value => value === null || value === undefined ? '' : String(value).trim();
function parseRows(rows, allowed) {
  if (!Array.isArray(rows) || !rows.length || rows.length > WORKING_HOURS_IMPORT_LIMIT) throw fail(`Send 1 to ${WORKING_HOURS_IMPORT_LIMIT.toLocaleString('en-IN')} working hours rows at a time.`);
  return rows.map((row,index)=>{
    const employeeId = text(row?.employeeId), number = employeeNumber(employeeId), hours = normalizeWorkingHours(row?.hours, allowed);
    const clean = (value,max) => { const result = text(value); if (result.length>max || result.includes('\0')) throw fail(`Working Hours row ${index+1}: invalid value.`); return result; };
    if (!number||typedIdProblem(employeeId)) throw fail(`Working Hours row ${index+1}: enter a valid Employee ID.`);
    if (!hours) throw fail(`Working Hours row ${index+1}: hours must be ${allowedText(allowed)} (Working Hour Master).`);
    const details=Object.fromEntries(detailFields.filter(key=>row?.details?.[key]!==undefined).map(key=>[key,clean(row.details[key],1000)]));
    return {details,employeeId:clean(employeeId,40),number,hours,name:clean(row?.name,300),sheet:clean(row?.sheet,120),row:Number.isInteger(row?.row)?row.row:index+1};
  });
}

async function access(db, profile) {
  const menus = grantedMenus(profile);
  if (!menus.has('Master Configuration') || !menus.has('Employee Master')) throw fail('Master Configuration and Employee Master access are required.', 403);
  return siteIds(db, profile);
}

export function createWorkingHoursImport(pool,{approve=excelApproval}={}) {
  return {
    // Preview never writes. Apply updates hours and inserts new IDs in one transaction.
    async importEmployeeWorkingHours(profile, input) {
      const scope = await access(pool, profile), apply = input?.apply === true, rows = parseRows(input?.rows, await loadWorkingHours(pool));
      const db = await pool.connect();
      try {
        await db.query('BEGIN');
        if(apply){
          await db.query("SET LOCAL lock_timeout='3s'");
          await db.query('LOCK TABLE hr_records,hr_employee_master_register IN SHARE ROW EXCLUSIVE MODE');
        }
        const siteOptions=(await db.query("SELECT id,code,name FROM hr_records WHERE kind='sites' AND status='ACTIVE' AND ($1::uuid[] IS NULL OR id=ANY($1)) ORDER BY name",[scope])).rows;
        const siteCode=text(input?.siteCode),site=siteOptions.find(item=>item.code===siteCode);
        if(siteCode&&!site)throw fail('Select an active site within your assigned locations.',403);
        const lock = apply ? ' FOR UPDATE' : '';
        const register = (await db.query(`SELECT id,name,site_name AS site,data->>'employeeId' AS employee_id,COALESCE(data->>'workingHours','') AS hours
          FROM hr_employee_master_register WHERE ($1::uuid[] IS NULL OR site_id=ANY($1)) AND ${isEmployeeEntry}${lock}`,[scope])).rows;
        const joined = (await db.query(`SELECT e.id,e.name,e.code AS employee_id,(SELECT name FROM hr_records site WHERE site.id::text=e.data->>'siteId' AND site.kind='sites') AS site,COALESCE(e.data->'officeData'->>$2,'') AS hours
          FROM hr_records e WHERE e.kind='employees' AND e.status IN ('ACTIVE','APPROVED','INACTIVE')
          AND ($1::text[] IS NULL OR e.data->>'siteId'=ANY($1::text[]))${lock}`,[scope?scope.map(String):null,WORKING_HOURS_FIELD])).rows;
        const index = list => { const map = new Map(); for (const line of list) { const number = employeeNumber(line.employee_id); if (number) (map.get(number) || map.set(number,[]).get(number)).push(line); } return map; };
        const registerBy = index(register), joinedBy = index(joined);

        // One answer per person in the file: the same hours twice is one row, two different hours is held.
        const byNumber = new Map();
        for (const row of rows) (byNumber.get(row.number) || byNumber.set(row.number,[]).get(row.number)).push(row);
        const held = {notFound:[],twoLines:[],twoHours:[]};
        const nameDiffers = [];
        const registerWrites = [], joinedWrites = [], additions = [];
        const taken=site?(await heldNumbers(db,isEmployeeEntry)).held:null;
        let people = 0, updated = 0, same = 0;
        const line = (row,detail) => ({employeeId:row.employeeId,name:row.name,sheet:row.sheet,row:row.row,hours:row.hours,detail});
        for (const [number,list] of byNumber) {
          people++;
          const row = list[0];
          if (new Set(list.map(item=>item.hours)).size > 1) { held.twoHours.push(line(row,list.map(item=>`${item.sheet||'row'} ${item.row}: ${item.hours}`).join(' / '))); continue; }
          const inRegister = registerBy.get(number) || [], inJoined = joinedBy.get(number) || [];
          if (!inRegister.length && !inJoined.length) {
            const name=list.find(item=>item.name)?.name||'';
            if(!site||!name||taken.has(Number(number))){held.notFound.push(line(row,!site?'Choose a site for new employees.':!name?'Employee name is required for a new ID.':'This ID is already used outside this list or reserved by a joining form.'));continue;}
            const details=Object.fromEntries(detailFields.map(key=>[key,list.find(item=>item.details[key])?.details[key]||'']));
            additions.push({id:randomUUID(),import_key:createHash('sha256').update('working-hours:'+randomUUID()).digest('hex'),
              site_id:site.id,site_code:site.code,site_name:site.name,name,
              data:{...details,employeeId:'CMLL'+number,name,workingHours:row.hours,status:details.status||'ACTIVE',
                sources:[{label:(row.sheet||'Excel')+' / Working Hours import / row '+row.row,fields:[['Employee ID','CMLL'+number],['Name',name],['Working Hours',row.hours],...detailFields.filter(key=>details[key]).map(key=>[key,details[key]])]}]}});
            taken.add(Number(number));continue;
          }
          if (inRegister.length > 1 || inJoined.length > 1) { held.twoLines.push(line(row,[...inRegister,...inJoined].map(item=>`${item.name}${item.site?', '+item.site:''}`).join(' / '))); continue; }
          const targets = [...inRegister,...inJoined];
          const other = row.name && targets.find(target=>text(target.name) && !samePerson(target.name,row.name));
          if (other) nameDiffers.push(line(row,`Employee Master: ${other.name}`));
          let changed = false;
          for (const target of inRegister) if (workingHoursNumber(target.hours) !== workingHoursNumber(row.hours)) { registerWrites.push({id:target.id,hours:row.hours,from:target.hours,site:target.site,employeeId:target.employee_id}); changed = true; }
          for (const target of inJoined) if (workingHoursNumber(target.hours) !== workingHoursNumber(row.hours)) { joinedWrites.push({id:target.id,hours:row.hours,from:target.hours,site:target.site,employeeId:target.employee_id}); changed = true; }
          if (changed) updated++; else same++;
        }
        const changes=[...registerWrites,...joinedWrites];
        const approval=await approve(db,profile,input,{kind:'working-hours',updates:updated,added:additions,
          sites:changes.map(c=>c.site),columns:['Working hours'],changes});
        if (input.requestOtp) return approval;
        if (apply) {
          for(let offset=0;offset<additions.length;offset+=500){
            await db.query(`INSERT INTO hr_employee_master_register(id,import_key,site_id,site_code,site_name,name,data,created_by)
              SELECT e.id,e.import_key,e.site_id,e.site_code,e.site_name,e.name,e.data,$2
              FROM jsonb_to_recordset($1::jsonb) AS e(id uuid,import_key text,site_id uuid,site_code text,site_name text,name text,data jsonb)`,
              [JSON.stringify(additions.slice(offset,offset+500)),profile.actor]);
          }
          for (let offset = 0; offset < registerWrites.length; offset += 1000) {
            await db.query(`UPDATE hr_employee_master_register r SET data=r.data||jsonb_build_object('workingHours',e.hours),version=r.version+1
              FROM jsonb_to_recordset($1::jsonb) AS e(id uuid,hours text) WHERE r.id=e.id`,[JSON.stringify(registerWrites.slice(offset,offset+1000).map(({id,hours})=>({id,hours})))]);
          }
          for (let offset = 0; offset < joinedWrites.length; offset += 1000) {
            await db.query(`UPDATE hr_records r SET data=jsonb_set(
                CASE WHEN jsonb_typeof(r.data->'officeData')='object' THEN r.data ELSE jsonb_set(r.data,'{officeData}','{}'::jsonb) END,
                ARRAY['officeData',$2::text],to_jsonb(e.hours)),version=r.version+1,updated_by=$3,updated_at=now()
              FROM jsonb_to_recordset($1::jsonb) AS e(id uuid,hours text) WHERE r.id=e.id AND r.kind='employees'`,
              [JSON.stringify(joinedWrites.slice(offset,offset+1000).map(({id,hours})=>({id,hours}))),WORKING_HOURS_FIELD,profile.actor]);
          }
          if (registerWrites.length || joinedWrites.length || additions.length) {
            await db.query("INSERT INTO hr_audit (actor,action,kind,detail) VALUES ($1,'WORKING_HOURS_IMPORT','employeeMasterRegister',$2)",
              [profile.actor,{fields:['workingHours'],changes,people:updated,registerLines:registerWrites.length,joinedEmployees:joinedWrites.length,
                same,added:additions.length,siteCode:site?.code||'',notFound:held.notFound.length,twoLines:held.twoLines.length,twoHours:held.twoHours.length,nameDiffers:nameDiffers.length}]);
          }
          await db.query('COMMIT');
        } else await db.query('ROLLBACK');
        const counts = Object.fromEntries(Object.entries(held).map(([key,list])=>[key,list.length]));
        return {...approval,applied:apply,added:additions.length,addedList:additions.slice(0,LIST_LIMIT).map(item=>({employeeId:item.data.employeeId,name:item.name,site:item.site_name,hours:item.data.workingHours})),duplicates:rows.length-byNumber.size,siteOptions:siteOptions.map(item=>({code:item.code,label:item.name})),rows:rows.length,people,updated,same,registerLines:registerWrites.length,joinedEmployees:joinedWrites.length,
          held:counts,lists:Object.fromEntries(Object.entries(held).map(([key,list])=>[key,list.slice(0,LIST_LIMIT)])),
          nameDiffers:nameDiffers.length,nameDiffersList:nameDiffers.slice(0,LIST_LIMIT),listLimit:LIST_LIMIT};
      } catch (error) {
        await db.query('ROLLBACK').catch(()=>{});
        if(error.code==='55P03')throw fail('Employee Master is being updated. Please preview the file again and retry.',409);
        throw error;
      } finally {
        db.release();
      }
    },
  };
}
