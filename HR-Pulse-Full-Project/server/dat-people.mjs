/* Who biometric attendance can match: Employee Master lines and joined employees (owner, 16 Dec 2026, Majri OB).
   Shared by dat-import.mjs (matchIds, applyIdMaps) and dat-rectification.mjs (the machine ID map). SQL fragments only. */

/** Employee Master can merge duplicate/imported lines and an approved joining record. DAT must read Working Hours the
 * same way: the linked line first, then another nonblank line of the normalized number at that site, then the joined
 * employee. Thus CMLL16047, CMPL16047 and 16047 are one person and HM means hours are blank in every valid source. */
export const datRegisterWorkingHours = (line = 'e') => `coalesce(nullif(${line}.data->>'workingHours',''),(
  SELECT nullif(wh_register.data->>'workingHours','')
  FROM hr_employee_master_register wh_register
  WHERE wh_register.id<>${line}.id AND wh_register.site_id=${line}.site_id
   AND hr_employee_number(wh_register.data->>'employeeId')=hr_employee_number(${line}.data->>'employeeId')
   AND nullif(wh_register.data->>'workingHours','') IS NOT NULL
  ORDER BY (regexp_replace(upper(wh_register.name),'[^A-Z0-9]','','g')=regexp_replace(upper(${line}.name),'[^A-Z0-9]','','g')) DESC,
   wh_register.id
  LIMIT 1),(
  SELECT nullif(wh_employee.data#>>'{officeData,Working Hours *}','')
  FROM hr_records wh_employee
  WHERE wh_employee.kind='employees' AND wh_employee.status IN ('ACTIVE','APPROVED','INACTIVE')
   AND hr_employee_number(wh_employee.code)=hr_employee_number(${line}.data->>'employeeId')
   AND nullif(wh_employee.data#>>'{officeData,Working Hours *}','') IS NOT NULL
  ORDER BY (wh_employee.data->>'siteId'=${line}.site_id::text) DESC,wh_employee.updated_at DESC,wh_employee.id
  LIMIT 1),'')`;

/** Employee Master lines and joined employees of one site (site: a SQL uuid value), by number when numbers is given. */
export const datSitePeople = (site, numbers = '') => `SELECT e.id AS employee_id,hr_employee_number(e.data->>'employeeId') AS number,e.data->>'employeeId' AS code,e.name,
    coalesce(e.data->>'designation','') AS designation,coalesce(e.data->>'status','') AS status
  FROM hr_employee_master_register e WHERE e.site_id=${site} ${numbers ? `AND hr_employee_number(e.data->>'employeeId')=ANY(${numbers})` : ''}
  UNION ALL SELECT employee_id,number,code,name,designation,status FROM (${joinedDatPeople(numbers, `${site}::text`)}) j`;

export const joinedDatPeople = (numbers, site = '') => `SELECT j.id AS employee_id,j.data->>'siteId' AS site_id,hr_employee_number(j.code) AS number,j.code,j.name,
    coalesce(nullif(j.data->>'designationTitle',''),des.name,j.data#>>'{officeData,Designation *}',j.data#>>'{officeData,Designation}','') AS designation,
    coalesce(dep.name,j.data#>>'{officeData,Department *}',j.data#>>'{officeData,Department}','') AS department,
    coalesce(j.data#>>'{officeData,Working Hours *}','') AS working_hours,
    coalesce(j.data#>>'{officeData,A-Form No.}','') AS a_form,CASE WHEN j.status='INACTIVE' THEN 'LEFT' ELSE 'ACTIVE' END AS status
  FROM hr_records j
  LEFT JOIN hr_records dep ON dep.kind='departments' AND dep.id::text=j.data->>'departmentId'
  LEFT JOIN hr_records des ON des.kind='designations' AND des.id::text=j.data->>'designationId'
  WHERE j.kind='employees' AND j.status IN ('ACTIVE','APPROVED','INACTIVE') AND hr_employee_number(j.code)<>''
   ${numbers ? `AND hr_employee_number(j.code)=ANY(${numbers})` : ''} ${site ? `AND j.data->>'siteId'=${site}` : ''}
   AND NOT EXISTS (SELECT 1 FROM hr_employee_master_register r WHERE hr_employee_number(r.data->>'employeeId')=hr_employee_number(j.code))`;
