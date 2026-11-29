-- Workbook-source visibility is immutable for a given register row. The partial
-- index maintains eligibility and normalized numbers automatically on every edit/import.
CREATE OR REPLACE FUNCTION hr_employee_register_visible(site_code text,name text,data jsonb)
RETURNS boolean LANGUAGE sql IMMUTABLE PARALLEL SAFE
AS $predicate$ SELECT NOT (
  site_code='NCL-DUDE' AND name='0'
  AND COALESCE(data->>'employeeId','')=''
  AND COALESCE(data->>'department','')='0'
  AND COALESCE(data->>'designation','')='0'
  AND COALESCE(data->>'contact','')='0'
  AND COALESCE(jsonb_array_length(data->'sources'),0)=1
  AND COALESCE(data->'sources'->0->>'label','') ~ '^DUDHICHUA EAST OB / SOFTWARE DATA / row (121[2-9]|12[2-7][0-9]|128[0-2])$'
) AND NOT CASE WHEN COALESCE(data->'sources'->0->>'label','') ~ '^DUDHICHUA EAST OB / (LEFT EMPLOYEE|NOC DATA|Sheet6 [(]2[)]) / row [0-9]+$' THEN EXISTS (
  SELECT 1 FROM jsonb_array_elements(data->'sources') AS source
  HAVING bool_and(COALESCE(source->>'label','') ~ '^DUDHICHUA EAST OB / (LEFT EMPLOYEE|NOC DATA|Sheet6 [(]2[)]) / row [0-9]+$')
) ELSE false END AND NOT (
  site_code='WCL-GAURI' AND EXISTS (
    SELECT 1 FROM jsonb_array_elements(data->'sources') AS source
    HAVING bool_and(COALESCE(source->>'label','') ~ '^GOURI POUNI OB 2ND / Joining Form / row [0-9]+$')
  )
) $predicate$;
CREATE INDEX CONCURRENTLY IF NOT EXISTS hr_employee_register_visible_number
ON hr_employee_master_register (((CASE WHEN regexp_replace(upper(coalesce(data->>'employeeId','')),'[[:space:]/-]','','g') ~ '^(CMPL|CMLL)?[0-9]{1,9}$'
  THEN ltrim(regexp_replace(regexp_replace(upper(coalesce(data->>'employeeId','')),'[[:space:]/-]','','g'),'^(CMPL|CMLL)',''),'0') ELSE '' END)))
WHERE hr_employee_register_visible(site_code,name,data);
