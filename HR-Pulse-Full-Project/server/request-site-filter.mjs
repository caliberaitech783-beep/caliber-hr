// Match a request or allocation to the selected Site Master row through every site identity kept by old and new records.
// Records carry their sites in request_site_ids, worked out when they are saved (request-site-schema.sql), so a site
// choice is one quick check per row. A row whose sites are not worked out yet (NULL) gets the full test below, which
// follows the same rules; so does every row until the column is in place (request-site-setup.mjs).
let requestSiteColumnReady=false;
export function setRequestSiteColumnReady(ready){requestSiteColumnReady=Boolean(ready);}
export function requestSiteFilterSql(recordAlias,siteParameter){
 if(!/^[a-z][a-z0-9_]*$/i.test(recordAlias)||!/^\$\d+$/.test(siteParameter))throw new Error('Invalid request site filter');
 const full=fullRequestSiteFilterSql(recordAlias,siteParameter);
 // CASE (not OR): the database evaluates the full test only for rows that have no stored sites.
 return requestSiteColumnReady?`(CASE WHEN ${recordAlias}.request_site_ids IS NOT NULL THEN ${siteParameter}=ANY(${recordAlias}.request_site_ids::text[]) ELSE ${full} END)`:full;
}
function fullRequestSiteFilterSql(recordAlias,siteParameter){
 const normalized=value=>`btrim(replace(' '||regexp_replace(lower(COALESCE(${value},'')),'[^a-z0-9]+',' ','g')||' ',' ob ',' oc '))`;
 const rawEmployee=`COALESCE(NULLIF(${recordAlias}.data->>'employeeId',''),NULLIF(${recordAlias}.data->>'empCode',''),${recordAlias}.data->>'employeeCode')`;
 // An employee reference without a number (a record id) must not match every employee whose code has no number.
 const employeeNumber=`hr_employee_number(${rawEmployee})`;
 return `EXISTS(SELECT 1 FROM hr_records selected_site CROSS JOIN LATERAL unnest(ARRAY[${recordAlias}.data->>'siteId',${recordAlias}.data->>'site',(SELECT e.data->>'siteId' FROM hr_records e WHERE e.kind='employees' AND e.id::text=${recordAlias}.data->>'employeeId'),(SELECT request_employee.site_id::text FROM hr_employee_master_register request_employee WHERE request_employee.id::text=${recordAlias}.data->>'employeeId')]) request_site(value) LEFT JOIN hr_records candidate_site ON candidate_site.kind='sites' AND candidate_site.id::text=request_site.value WHERE selected_site.kind='sites' AND selected_site.id::text=${siteParameter} AND (request_site.value=ANY(ARRAY[selected_site.id::text,selected_site.code,selected_site.name]) OR lower(request_site.value)=lower(selected_site.code) OR ${normalized('request_site.value')}=${normalized('selected_site.name')} OR lower(candidate_site.code)=lower(selected_site.code) OR ${normalized('candidate_site.name')}=${normalized('selected_site.name')} OR (${employeeNumber}<>'' AND EXISTS(SELECT 1 FROM hr_records imported_joined_employee WHERE imported_joined_employee.kind='employees' AND imported_joined_employee.status IN ('ACTIVE','APPROVED','INACTIVE') AND imported_joined_employee.data->>'siteId'=selected_site.id::text AND hr_employee_number(imported_joined_employee.code)=${employeeNumber})) OR (${employeeNumber}<>'' AND EXISTS(SELECT 1 FROM hr_employee_master_register imported_register_employee WHERE imported_register_employee.site_id=selected_site.id AND hr_employee_number(imported_register_employee.data->>'employeeId')=${employeeNumber}))))`;
}
