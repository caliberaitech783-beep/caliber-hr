-- Audit Trail (owner, 15 Dec 2026, "Yes, build it"; audit-trail.mjs, audit-context.mjs). Run at every start on a
-- connection of its own (no 5-second limit); a failure is logged and never stops HR Pulse. Never purge these tables.

-- Never wait long for a busy table at start: the setup is tried again at the next start.
SET lock_timeout = '15s';

-- The request's context (login, IP, browser, device), as audit-context.mjs sets it before a write. A broken value is
-- no context, never a failed write.
CREATE OR REPLACE FUNCTION hr_audit_client() RETURNS jsonb LANGUAGE plpgsql STABLE AS $$
DECLARE v text := current_setting('hr.client', true);
BEGIN
  IF v IS NULL OR v = '' THEN RETURN NULL; END IF;
  RETURN v::jsonb;
EXCEPTION WHEN others THEN RETURN NULL;
END $$;

-- Every audit line takes the context by itself: none of the places that write a line needs to change. The column is
-- added first and its default set after, so the table is never rewritten.
ALTER TABLE hr_audit ADD COLUMN IF NOT EXISTS client jsonb;
ALTER TABLE hr_audit ALTER COLUMN client SET DEFAULT hr_audit_client();
-- The seal: each line carries a hash of itself and the line sealed before it (audit-trail.mjs, sealAudit), so a line
-- removed or changed straight in the database shows as a break.
ALTER TABLE hr_audit ADD COLUMN IF NOT EXISTS seal text;
ALTER TABLE hr_audit ADD COLUMN IF NOT EXISTS seal_no bigint;

-- The database's own record of every edit and delete of the main tables, whatever code made it (the safety net).
CREATE TABLE IF NOT EXISTS hr_audit_changes (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tbl text NOT NULL, row_key text, op text NOT NULL, kind text,
  changes jsonb, before jsonb,
  actor text NOT NULL, client jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
-- Lines of the safety net that no audit line of their request explains get one (audit-trail.mjs, promoteChanges);
-- alerts and seals keep their place here.
CREATE TABLE IF NOT EXISTS hr_audit_settings (
  id integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  rules jsonb NOT NULL DEFAULT '{}', state jsonb NOT NULL DEFAULT '{}',
  updated_by text, updated_at timestamptz
);
INSERT INTO hr_audit_settings(id) VALUES (1) ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS hr_audit_alerts (key text PRIMARY KEY, at timestamptz NOT NULL DEFAULT now());

-- Audit lines and safety-net lines are never changed or removed, not even by Admin. The one change allowed is the
-- seal being written once on a line that has none.
CREATE OR REPLACE FUNCTION hr_audit_locked() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  -- Fields are read through to_jsonb: hr_audit_changes has no seal column.
  IF TG_OP = 'UPDATE' AND TG_TABLE_NAME = 'hr_audit' THEN
    IF to_jsonb(OLD) ->> 'seal' IS NULL AND to_jsonb(NEW) ->> 'seal' IS NOT NULL
       AND (to_jsonb(NEW) - 'seal' - 'seal_no') = (to_jsonb(OLD) - 'seal' - 'seal_no') THEN
      RETURN NEW;
    END IF;
  END IF;
  RAISE EXCEPTION 'Audit Trail lines cannot be changed or deleted' USING ERRCODE = '42501';
END $$;
CREATE OR REPLACE FUNCTION hr_audit_no_truncate() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Audit Trail lines cannot be deleted' USING ERRCODE = '42501'; END $$;
DROP TRIGGER IF EXISTS hr_audit_locked ON hr_audit;
CREATE TRIGGER hr_audit_locked BEFORE UPDATE OR DELETE ON hr_audit FOR EACH ROW EXECUTE FUNCTION hr_audit_locked();
DROP TRIGGER IF EXISTS hr_audit_no_truncate ON hr_audit;
CREATE TRIGGER hr_audit_no_truncate BEFORE TRUNCATE ON hr_audit FOR EACH STATEMENT EXECUTE FUNCTION hr_audit_no_truncate();
DROP TRIGGER IF EXISTS hr_audit_changes_locked ON hr_audit_changes;
CREATE TRIGGER hr_audit_changes_locked BEFORE UPDATE OR DELETE ON hr_audit_changes FOR EACH ROW EXECUTE FUNCTION hr_audit_locked();
DROP TRIGGER IF EXISTS hr_audit_changes_no_truncate ON hr_audit_changes;
CREATE TRIGGER hr_audit_changes_no_truncate BEFORE TRUNCATE ON hr_audit_changes FOR EACH STATEMENT EXECUTE FUNCTION hr_audit_no_truncate();

-- Which action an audit line is, for the tabs: Delete, Cancel, Approve, Edit or Other (create, import, send…).
CREATE OR REPLACE FUNCTION hr_audit_class(a text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE
    WHEN a ~ '(^|_)(DELETE|DELETED|REMOVE|REMOVED|PURGE)(_|$)' OR a ~ '^UNLINK' THEN 'Delete'
    WHEN a ~ '(^|_)(CANCEL|CANCELLED|WITHDRAW|WITHDRAWN|UNDO|DEACTIVATE|END|ENDED)(_|$)' THEN 'Cancel'
    WHEN a ~ '(_OTP_REQUEST|_REQUEST|_LINK_MADE|_LINK_REFUSED)$' OR a ~ '^ASK_' THEN 'Other'
    WHEN a = 'IMPORT_APPROVED' THEN 'Other'
    WHEN a ~ '(^|_)(APPROVE|APPROVED|APPROVAL|REJECT|REJECTED|PASS|FAIL|DECISION|DECIDE)(_|$)' THEN 'Approve'
    WHEN a ~ '^(UPDATE|EDIT|SET_|CONFIGURE_|CHANGE|EMI_CHANGE|REDATE|REASSIGN|UNLOCK|IMPORT_OVERWRITE|EXCEL_UPDATE|BANK_IMPORT|WORKING_HOURS_IMPORT|MOVE|REOPEN|SEND_BACK|CLOSE|KEEP_OPEN|HEAD_ON|HEAD_OFF|NOT_SUITABLE|UNMARK|REFRESH_LOCKED|LOCKED_PRESENT|LOCK_|SITE_MOVE|REPLACED|APPLY|RECOVER|START_EMI|FORECLOSE|ARREAR|TELEGRAM_DISCONNECTED|TELEGRAM_LINKED|LINK_ATTENDANCE|DAT_ID_LINKED|DAT_DEPUTATION_ADDED|ALIGN_ROUNDS|TO_JOINING|SAVE_|MIS_TRIP|ASSIGN|ASSET_(MOVEMENT|SETTINGS|LOCATION|LOOKUP|CATEGORY|EMPLOYEE)|DB_UPDATE)'
      OR a ~ '(_APPLIED|_UPDATE|_CHANGED|_EDIT)$' THEN 'Edit'
    ELSE 'Other'
  END $$;

-- A value kept small: anything over 2 KB (a file, a long list) is named by its size, never copied.
CREATE OR REPLACE FUNCTION hr_audit_small(v jsonb) RETURNS jsonb LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN v IS NULL OR octet_length(v::text) <= 2000 THEN v
    ELSE to_jsonb('(large value, ' || greatest(1, octet_length(v::text) / 1024) || ' KB, not copied)') END $$;
-- A whole row kept small: its fields, and the fields of objects inside it (data, officeData), one by one.
CREATE OR REPLACE FUNCTION hr_audit_trim(v jsonb, depth integer DEFAULT 0) RETURNS jsonb LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE k text; x jsonb; result jsonb := '{}';
BEGIN
  IF v IS NULL OR jsonb_typeof(v) <> 'object' THEN RETURN hr_audit_small(v); END IF;
  FOR k, x IN SELECT key, value FROM jsonb_each(v) LOOP
    IF jsonb_typeof(x) = 'object' AND depth < 2 AND octet_length(x::text) > 2000 THEN
      result := result || jsonb_build_object(k, hr_audit_trim(x, depth + 1));
    ELSE
      result := result || jsonb_build_object(k, hr_audit_small(x));
    END IF;
  END LOOP;
  RETURN result;
END $$;
-- What an edit changed: {field: [before, after]}, fields inside objects written as data.field.
CREATE OR REPLACE FUNCTION hr_audit_diff(o jsonb, n jsonb, prefix text DEFAULT '', depth integer DEFAULT 0) RETURNS jsonb LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE k text; ov jsonb; nv jsonb; result jsonb := '{}';
BEGIN
  FOR k IN SELECT jsonb_object_keys(CASE WHEN jsonb_typeof(o) = 'object' THEN o ELSE '{}' END)
           UNION SELECT jsonb_object_keys(CASE WHEN jsonb_typeof(n) = 'object' THEN n ELSE '{}' END) LOOP
    IF k IN ('version', 'updated_at', 'updated_by', 'request_site_ids', 'refreshed_at', 'seen_at', 'last_seen_at') THEN CONTINUE; END IF;
    ov := o -> k; nv := n -> k;
    IF ov IS NOT DISTINCT FROM nv THEN CONTINUE; END IF;
    IF jsonb_typeof(ov) = 'object' AND jsonb_typeof(nv) = 'object' AND depth < 2 THEN
      result := result || hr_audit_diff(ov, nv, prefix || k || '.', depth + 1);
    ELSE
      result := result || jsonb_build_object(prefix || k, jsonb_build_array(hr_audit_small(ov), hr_audit_small(nv)));
    END IF;
  END LOOP;
  RETURN result;
END $$;

-- The safety net itself. It never blocks the save it records: on any error it lets the save go and logs a warning.
CREATE OR REPLACE FUNCTION hr_audit_row() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE o jsonb; d jsonb; c jsonb; k text;
BEGIN
  BEGIN
    o := to_jsonb(OLD);
    IF TG_OP = 'UPDATE' THEN
      d := hr_audit_diff(o, to_jsonb(NEW));
      IF d = '{}'::jsonb THEN RETURN NULL; END IF;
    END IF;
    c := hr_audit_client();
    k := coalesce(o ->> 'id', nullif(concat_ws('/', o ->> 'employee_id', o ->> 'site_id', o ->> 'code', o ->> 'month', o ->> 'day', o ->> 'date'), ''), md5(o::text));
    INSERT INTO hr_audit_changes(tbl, row_key, op, kind, changes, before, actor, client)
    VALUES (TG_TABLE_NAME, k, TG_OP, o ->> 'kind', d, CASE WHEN TG_OP = 'DELETE' THEN hr_audit_trim(o) END,
            coalesce(nullif(c ->> 'actor', ''), c ->> 'via', 'system'), c);
  EXCEPTION WHEN others THEN
    RAISE WARNING 'Audit Trail could not record a change of %: %', TG_TABLE_NAME, SQLERRM;
  END;
  RETURN NULL;
END $$;

-- The tables whose edits and deletes are recorded. Machine punches, attendance calculations, caches, Telegram
-- deliveries and the audit tables themselves are left out.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'hr_records', 'hr_employee_master_register', 'hr_salary_structure', 'hr_payroll_period', 'hr_approvals',
    'hr_asset_register', 'hr_attendance_policy', 'hr_attendance_devices', 'hr_biometric_exceptions', 'hr_paid_trainings',
    'hr_loans', 'hr_loan_recoveries', 'hr_salary_increments', 'hr_gratuity_claims', 'hr_gratuity_nominations', 'hr_probation_evaluations', 'hr_letters', 'hr_dat_machines', 'hr_dat_imports', 'hr_dat_corrections',
    'hr_dat_id_links', 'hr_dat_id_maps', 'hr_dat_deputations', 'hr_dat_otp_routes', 'hr_dat_locks', 'hr_comp_offs',
    'hr_talent_people', 'hr_talent_openings', 'hr_talent_marks', 'hr_talent_rules',
    'hr_compliance_tasks', 'hr_compliance_registrations', 'hr_compliance_filings',
    'hr_recruitment_openings', 'hr_recruitment_candidates', 'hr_mess_master', 'hr_salary_heads', 'hr_salary_head_entries',
    'hr_tasks', 'hr_telegram_hierarchies'
  ] LOOP
    IF to_regclass(t) IS NOT NULL THEN
      EXECUTE format('DROP TRIGGER IF EXISTS hr_audit_row ON %I', t);
      EXECUTE format('CREATE TRIGGER hr_audit_row AFTER UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION hr_audit_row()', t);
    END IF;
  END LOOP;
END $$;
