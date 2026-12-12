// Who already holds this Aadhaar: joined employees and Employee Master lines. Only Employee ID, name, site and
// status leave the server; never the Aadhaar, bank or pay details.
const digits=value=>String(value??'').replace(/\D/g,'');
const label=value=>String(value??'').toUpperCase().replace(/[^A-Z0-9]/g,'');
const aadhaarLabel=key=>/ADHA+R/.test(label(key))&&!/NAME/.test(label(key));
const holds=(object,aadhaar)=>Object.entries(object||{}).some(([key,value])=>aadhaarLabel(key)&&digits(value)===aadhaar);
export const lineHoldsAadhaar=(data,aadhaar)=>holds(data?.officeData,aadhaar)||holds(data?.sourceOverrides,aadhaar)
 ||(data?.sources||[]).some(source=>(source?.fields||[]).some(([key,value])=>aadhaarLabel(key)&&digits(value)===aadhaar));
const numberKey=code=>String(code??'').toUpperCase().replace(/[\s/-]/g,'').replace(/^(CMPL|CMLL)/,'').replace(/^0+/,'');

export async function employeesWithAadhaar(db,aadhaar,{excludeCode=''}={}){
 const joined=(await db.query(`SELECT e.code,e.name,e.status,e.data->'officeData' AS office,s.name AS site FROM hr_records e
   LEFT JOIN hr_records s ON s.kind='sites' AND s.id::text=e.data->>'siteId'
   WHERE e.kind='employees' AND e.status NOT IN ('DRAFT','REJECTED','CANCELLED')
    AND regexp_replace(COALESCE(e.data->'officeData'->>'Aadhaar No. *',e.data->'officeData'->>'Aadhaar No.',''),'[^0-9]','','g')=$1 LIMIT 20`,[aadhaar])).rows;
 /* The text search only narrows the lines; lineHoldsAadhaar then reads the Aadhaar fields, so a bank account never matches. */
 const lines=(await db.query(`SELECT name,site_name,data FROM hr_employee_master_register
   WHERE replace(replace(data::text,' ',''),'-','') LIKE '%'||$1||'%' LIMIT 50`,[aadhaar])).rows;
 const skip=numberKey(excludeCode),seen=new Set(),found=[];
 const add=(code,name,site,status)=>{const key=numberKey(code)||label(name)+'|'+label(site);if(skip&&key===skip||seen.has(key))return;seen.add(key);found.push({code:code||'',name:name||'',site:site||'',status:status||''});};
 for(const row of joined)if(holds(row.office,aadhaar))add(row.code,row.name,row.site,row.status);
 for(const row of lines)if(lineHoldsAadhaar(row.data,aadhaar))add(row.data?.employeeId,row.name,row.site_name,row.data?.status);
 return found;
}
