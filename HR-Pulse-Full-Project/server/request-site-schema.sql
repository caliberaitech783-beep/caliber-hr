-- Site / Office of leave and OD requests, worked out once when a request is saved (3 Dec 2026).
-- Choosing a site on Leave Request used to test every request against four site sources and every employee of
-- the site, for each page, twice (count + page). With the imported leave this went past the 5-second database
-- limit and the page showed "Unable to complete the request". Each request now carries request_site_ids: every
-- site it belongs to, by the same rules (request-site-filter.mjs). NULL means "not worked out yet": the list then
-- falls back to the full test for that row, so a row is never hidden while it waits for the catch-up
-- (request-site-setup.mjs).

-- A site name read the same way as the list filter: lower case, punctuation as spaces, "OB" = "OC".
CREATE OR REPLACE FUNCTION hr_site_match_name(value text) RETURNS text LANGUAGE sql IMMUTABLE AS $fn$
 SELECT btrim(replace(' '||regexp_replace(lower(COALESCE(value,'')),'[^a-z0-9]+',' ','g')||' ',' ob ',' oc '))
$fn$;

-- A text that is a record id, as uuid; anything else is NULL (no error), so the primary keys can be used.
CREATE OR REPLACE FUNCTION hr_try_uuid(value text) RETURNS uuid LANGUAGE sql IMMUTABLE AS $fn$
 SELECT CASE WHEN value ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN value::uuid END
$fn$;

-- Every site a request belongs to. A request matches a site when
--  * its siteId / site, its employee's site (joined employee or Employee Master line) is the site's id, code or
--    name (or a site with the same code or name), or
--  * a joined employee (ACTIVE/APPROVED/INACTIVE) or Employee Master line of that site has the same employee number.
-- An employee reference without a number (a record id) matches nobody by number.
CREATE OR REPLACE FUNCTION hr_request_site_ids(request jsonb) RETURNS uuid[] LANGUAGE sql STABLE AS $fn$
 WITH named AS (
  SELECT value FROM unnest(ARRAY[
   request->>'siteId',
   request->>'site',
   (SELECT e.data->>'siteId' FROM hr_records e WHERE e.id=hr_try_uuid(request->>'employeeId') AND e.kind='employees'),
   (SELECT re.site_id::text FROM hr_employee_master_register re WHERE re.id=hr_try_uuid(request->>'employeeId'))
  ]) AS value WHERE value IS NOT NULL
 ), named_site AS (
  SELECT n.value,lower(n.value) AS lowered,hr_site_match_name(n.value) AS matched,
   lower(c.code) AS site_code,hr_site_match_name(c.name) AS site_name
  FROM named n LEFT JOIN hr_records c ON c.kind='sites' AND c.id::text=n.value
 ), numbered_site AS (
  -- The number is compared as a value (not joined), so the two number indexes are used: hr_records_employee_number
  -- (request-site-setup.mjs) and the register's partial index, whose "<>''" is repeated here for the planner.
  SELECT je.data->>'siteId' AS site_id FROM hr_records je
   WHERE je.kind='employees' AND je.status IN ('ACTIVE','APPROVED','INACTIVE')
    AND hr_employee_number(je.code)=hr_employee_number(COALESCE(NULLIF(request->>'employeeId',''),NULLIF(request->>'empCode',''),request->>'employeeCode'))
    AND hr_employee_number(COALESCE(NULLIF(request->>'employeeId',''),NULLIF(request->>'empCode',''),request->>'employeeCode'))<>''
  UNION
  SELECT re.site_id::text FROM hr_employee_master_register re
   WHERE hr_employee_number(re.data->>'employeeId')=hr_employee_number(COALESCE(NULLIF(request->>'employeeId',''),NULLIF(request->>'empCode',''),request->>'employeeCode'))
    AND hr_employee_number(re.data->>'employeeId')<>''
    AND hr_employee_number(COALESCE(NULLIF(request->>'employeeId',''),NULLIF(request->>'empCode',''),request->>'employeeCode'))<>''
 )
 SELECT COALESCE(array_agg(s.id ORDER BY s.id),'{}'::uuid[]) FROM hr_records s
 WHERE s.kind='sites' AND (
  EXISTS(SELECT 1 FROM named_site n WHERE n.value IN (s.id::text,s.code,s.name) OR n.lowered=lower(s.code)
   OR n.matched=hr_site_match_name(s.name) OR n.site_code=lower(s.code) OR n.site_name=hr_site_match_name(s.name))
  OR s.id::text IN (SELECT site_id FROM numbered_site)
 )
$fn$;

-- Worked out on every insert, and on every update that changes the request's data. A failure never stops HR's own
-- save: the row is left NULL and the list uses the full test for it until the catch-up fills it.
CREATE OR REPLACE FUNCTION hr_tag_request_sites() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
 IF TG_OP='UPDATE' AND OLD.data IS NOT DISTINCT FROM NEW.data AND NEW.request_site_ids IS NOT NULL THEN RETURN NEW; END IF;
 BEGIN
  NEW.request_site_ids := hr_request_site_ids(NEW.data);
 EXCEPTION WHEN OTHERS THEN
  NEW.request_site_ids := NULL;
 END;
 RETURN NEW;
END
$fn$;
