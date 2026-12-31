CREATE TABLE IF NOT EXISTS hr_records (
 id uuid PRIMARY KEY, kind text NOT NULL, code text NOT NULL, name text NOT NULL,
 data jsonb NOT NULL, status text NOT NULL, version integer NOT NULL DEFAULT 1,
 created_by text NOT NULL, updated_by text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(kind,code)
);
CREATE INDEX IF NOT EXISTS hr_records_kind_status ON hr_records(kind,status);
CREATE TABLE IF NOT EXISTS hr_salary_structure (
 employee_id uuid NOT NULL REFERENCES hr_records(id), month text NOT NULL,
 amounts jsonb NOT NULL, reason text NOT NULL, actor text NOT NULL,
 PRIMARY KEY(employee_id,month)
);
CREATE TABLE IF NOT EXISTS hr_payroll_period (
 employee_id uuid NOT NULL REFERENCES hr_records(id), month text NOT NULL,
 inputs jsonb NOT NULL, slip jsonb, settlement jsonb, version integer NOT NULL DEFAULT 1,
 PRIMARY KEY(employee_id,month)
);
CREATE UNIQUE INDEX IF NOT EXISTS hr_payroll_one_settlement ON hr_payroll_period(employee_id) WHERE settlement IS NOT NULL;
CREATE TABLE IF NOT EXISTS hr_employee_master_register (
 id uuid PRIMARY KEY, import_key text NOT NULL UNIQUE, site_id uuid NOT NULL,
 site_code text NOT NULL, site_name text NOT NULL, name text NOT NULL,
 data jsonb NOT NULL, created_by text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS hr_employee_master_register_site ON hr_employee_master_register(site_id);
ALTER TABLE hr_employee_master_register ADD COLUMN IF NOT EXISTS version integer NOT NULL DEFAULT 1;
-- Correct only the employee ID prefix in the separate HR register.
UPDATE hr_employee_master_register
SET data = jsonb_set(data, '{employeeId}', to_jsonb('CMLL' || substr(data->>'employeeId', 5)))
WHERE data->>'employeeId' ~* '^CMPL';
CREATE TABLE IF NOT EXISTS hr_approvals (
 id uuid PRIMARY KEY, record_id uuid NOT NULL REFERENCES hr_records(id),
 approvers jsonb NOT NULL, record_snapshot jsonb NOT NULL, stage integer NOT NULL DEFAULT 0, state text NOT NULL DEFAULT 'PENDING',
 requested_by text NOT NULL, history jsonb NOT NULL DEFAULT '[]',
 version integer NOT NULL DEFAULT 1, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS hr_one_pending_approval ON hr_approvals(record_id) WHERE state='PENDING';
CREATE TABLE IF NOT EXISTS hr_audit (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, actor text NOT NULL,
 action text NOT NULL, kind text NOT NULL, record_id uuid,
 detail jsonb NOT NULL DEFAULT '{}', created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE hr_approvals ADD COLUMN IF NOT EXISTS approval_steps jsonb;
ALTER TABLE hr_telegram_outbox ADD COLUMN IF NOT EXISTS bot text NOT NULL DEFAULT 'leave';
ALTER TABLE hr_telegram_outbox ADD COLUMN IF NOT EXISTS markup jsonb;
ALTER TABLE hr_telegram_outbox ADD COLUMN IF NOT EXISTS files jsonb;
-- Owner, 5 Dec 2026: where a message was delivered (chat, Telegram message id, bot), so its Approve / Reject buttons can be
-- removed and its result written once the step is decided; closed_at marks a message already closed.
ALTER TABLE hr_telegram_outbox ADD COLUMN IF NOT EXISTS sent_chat text;
ALTER TABLE hr_telegram_outbox ADD COLUMN IF NOT EXISTS sent_message bigint;
ALTER TABLE hr_telegram_outbox ADD COLUMN IF NOT EXISTS sent_bot text;
ALTER TABLE hr_telegram_outbox ADD COLUMN IF NOT EXISTS closed_at timestamptz;
CREATE TABLE IF NOT EXISTS hr_telegram_files(id bigserial PRIMARY KEY,event_key text NOT NULL,name text NOT NULL,mime text NOT NULL,caption text,data bytea NOT NULL,created_at timestamptz NOT NULL DEFAULT now());

-- Paid Leave is the canonical type for imported PL rows. Keep this record active so it is available in every
-- Leave type selector and old import drafts can resolve themselves when the list is opened.
INSERT INTO hr_records(id,kind,code,name,data,status,created_by,updated_by) VALUES
 ('11000000-0000-4000-8000-000000000001','leaveTypes','PL','Paid Leave','{"code":"PL","name":"Paid Leave","description":"Paid Leave","isPaid":"Yes","maxDaysPerPeriod":366,"carryForwardMax":0,"encashable":"No","requiresDocumentAfterDays":0}','ACTIVE','system','system')
ON CONFLICT(kind,code) DO UPDATE SET name=EXCLUDED.name,data=hr_records.data || EXCLUDED.data,status='ACTIVE',updated_by='system',updated_at=now();

-- Organization masters used by the employee joining form. These inserts are
-- idempotent so an existing administrator-managed record is never overwritten.
INSERT INTO hr_records(id,kind,code,name,data,status,created_by,updated_by)
SELECT '10000000-0000-4000-8000-000000000001','companies','CMLL','Caliber Mining & Logistics','{"code":"CMLL","name":"Caliber Mining & Logistics","address":"","email":""}','ACTIVE','system','system'
WHERE NOT EXISTS (SELECT 1 FROM hr_records WHERE kind='companies' AND status='ACTIVE');

INSERT INTO hr_records(id,kind,code,name,data,status,created_by,updated_by) VALUES
 ('10000000-0000-4000-8000-000000000002','regions','CO-HO','Corporate / HO','{"code":"CO-HO","name":"Corporate / HO","state":"Maharashtra"}','ACTIVE','system','system'),
 ('10000000-0000-4000-8000-000000000003','regions','WCL','WCL','{"code":"WCL","name":"WCL","state":"Maharashtra"}','ACTIVE','system','system'),
 ('10000000-0000-4000-8000-000000000004','regions','NCL','NCL','{"code":"NCL","name":"NCL","state":"Madhya Pradesh / Uttar Pradesh"}','ACTIVE','system','system')
ON CONFLICT(kind,code) DO NOTHING;
-- Spelling fix for already-seeded site names (Dudichua -> Dudhichua).
UPDATE hr_records SET name='Dudhichua OB East',updated_at=now() WHERE kind='sites' AND code='NCL-DUDE' AND name<>'Dudhichua OB East';
UPDATE hr_records SET name='Dudhichua OB West',updated_at=now() WHERE kind='sites' AND code='NCL-DUDW' AND name<>'Dudhichua OB West';

-- One current Director approval per uploader. Consumption commits with the employee changes.
CREATE TABLE IF NOT EXISTS hr_excel_approvals(
 actor text PRIMARY KEY, id uuid NOT NULL UNIQUE, plan_hash text NOT NULL, otp_hash text,
 requested_at timestamptz NOT NULL, expires_at timestamptz NOT NULL, wrong integer NOT NULL DEFAULT 0
);

INSERT INTO hr_records(id,kind,code,name,data,status,created_by,updated_by)
SELECT source.id::uuid,'sites',source.code,source.name,
 jsonb_build_object('code',source.code,'name',source.name,'companyId',company.id::text,'clientId','','regionId',region.id::text,'state',source.state,'district','','address','','siteType',source.site_type),
 'ACTIVE','system','system'
FROM (VALUES
 ('20000000-0000-4000-8000-000000000001','CMLL-CORP','Corporate','CO-HO','Maharashtra','Office'),
 ('20000000-0000-4000-8000-000000000002','CMLL-HO','HO','CO-HO','Maharashtra','Office'),
 ('20000000-0000-4000-8000-000000000003','KSR','KSR FREIGHT CARRIERS','CO-HO','Maharashtra','Office'),
 ('20000000-0000-4000-8000-000000000004','CHADDA','CHADDA TRADING CO.','CO-HO','Maharashtra','Office'),
 ('20000000-0000-4000-8000-000000000005','NCL-JAYANT','Jayant OB','NCL','Madhya Pradesh / Uttar Pradesh','Mine'),
 ('20000000-0000-4000-8000-000000000006','NCL-DUDW','Dudhichua OB West','NCL','Madhya Pradesh / Uttar Pradesh','Mine'),
 ('20000000-0000-4000-8000-000000000007','NCL-DUDE','Dudhichua OB East','NCL','Madhya Pradesh / Uttar Pradesh','Mine'),
 ('20000000-0000-4000-8000-000000000008','WCL-SASTI','Sasti OB','WCL','Maharashtra','Mine'),
 ('20000000-0000-4000-8000-000000000009','WCL-DHOPTALA','Dhoptala OB','WCL','Maharashtra','Mine'),
 ('20000000-0000-4000-8000-000000000010','WCL-MAJRI','Majri OB','WCL','Maharashtra','Mine'),
 ('20000000-0000-4000-8000-000000000011','WCL-GAURI','Gauri Pauni OB','WCL','Maharashtra','Mine'),
 ('20000000-0000-4000-8000-000000000012','CMPL-SCR-JV','CMPL SCR JV','WCL','Maharashtra','Project')
) AS source(id,code,name,region_code,state,site_type)
CROSS JOIN (SELECT id FROM hr_records WHERE kind='companies' AND status='ACTIVE' ORDER BY created_at LIMIT 1) company
JOIN hr_records region ON region.kind='regions' AND region.code=source.region_code AND region.status='ACTIVE'
ON CONFLICT(kind,code) DO NOTHING;
-- Working Hour Master (owner, 28 Nov 2026): one list of working hours for Corporate / HO and OB / COAL. It starts with
-- the five hours the forms had; a line HR switched off or changed is never put back.
INSERT INTO hr_records(id,kind,code,name,data,status,created_by,updated_by) VALUES
 ('7a000000-0000-4000-8000-000000000008','workingHours','8','8 hours','{"code":"8","name":"8 hours","remarks":""}','ACTIVE','system','system'),
 ('7a000000-0000-4000-8000-000000000009','workingHours','9','9 hours','{"code":"9","name":"9 hours","remarks":""}','ACTIVE','system','system'),
 ('7a000000-0000-4000-8000-000000000010','workingHours','10','10 hours','{"code":"10","name":"10 hours","remarks":""}','ACTIVE','system','system'),
 ('7a000000-0000-4000-8000-000000000011','workingHours','11','11 hours','{"code":"11","name":"11 hours","remarks":""}','ACTIVE','system','system'),
 ('7a000000-0000-4000-8000-000000000012','workingHours','12','12 hours','{"code":"12","name":"12 hours","remarks":""}','ACTIVE','system','system')
ON CONFLICT DO NOTHING;
-- Employee Master › Import: a heading of a site's Excel pointed by hand to a column (employee-master-update.mjs), one list for every login.
CREATE TABLE IF NOT EXISTS hr_employee_master_headings(
 heading_key text PRIMARY KEY,
 heading text NOT NULL,
 target text NOT NULL,
 set_by text NOT NULL,
 set_at timestamptz NOT NULL DEFAULT now()
);
-- Mess Master (owner, 1 Dec 2026: "make mess master editable"): the one saved site-wise food (mess) deduction master,
-- read by every login through /api/config (mess-master.mjs). No line until the first save: the website's starting
-- master is used until then. Never purge it.
CREATE TABLE IF NOT EXISTS hr_mess_master(
 id smallint PRIMARY KEY CHECK (id = 1),
 sites jsonb NOT NULL, plans jsonb NOT NULL,
 version integer NOT NULL DEFAULT 1,
 updated_by text NOT NULL DEFAULT '', updated_at timestamptz NOT NULL DEFAULT now()
);
-- Salary Head Master (owner, 2 Dec 2026; salary-heads.mjs): the salary heads (HR adds new ones; never deleted, only
-- switched off), and the entries: site-wise HPC values per skill category from an effective date, and a person's own
-- values (exceptions). An entry is never changed: cancelled with a reason. Never purge these tables.
CREATE TABLE IF NOT EXISTS hr_salary_heads(
 code text PRIMARY KEY, name text NOT NULL, head_type text NOT NULL,
 per text NOT NULL CHECK (per IN ('day','month')), sort integer NOT NULL, active boolean NOT NULL DEFAULT true,
 remark text NOT NULL DEFAULT '', created_by text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
 updated_by text, updated_at timestamptz
);
INSERT INTO hr_salary_heads(code,name,head_type,per,sort,created_by) VALUES
 ('BASIC','Basic','Earning','day',1,'system'),('GOVBASIC','Govt Basic','Reference','day',2,'system'),('FOODALLOWANCE','Food Allowance','Earning','day',3,'system')
ON CONFLICT (code) DO NOTHING;
-- Reference heads (shown, never paid). GOVBASIC is reference only (owner, 2 Dec 2026), unless HR has changed it since.
ALTER TABLE hr_salary_heads DROP CONSTRAINT IF EXISTS hr_salary_heads_head_type_check;
ALTER TABLE hr_salary_heads ADD CONSTRAINT hr_salary_heads_head_type_check CHECK (head_type IN ('Earning','Deduction','Reference'));
UPDATE hr_salary_heads SET head_type='Reference' WHERE code='GOVBASIC' AND head_type='Earning' AND updated_by IS NULL;
CREATE TABLE IF NOT EXISTS hr_salary_head_entries(
 id uuid PRIMARY KEY, entry_no bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
 scope text NOT NULL CHECK (scope IN ('site','employee')), site_id uuid NOT NULL, site text NOT NULL DEFAULT '',
 category text NOT NULL DEFAULT '', employee_number text NOT NULL DEFAULT '', employee_id text NOT NULL DEFAULT '', name text NOT NULL DEFAULT '',
 scheme text NOT NULL DEFAULT 'HPC', effective_from date NOT NULL, arrear_from date, heads jsonb NOT NULL, remark text NOT NULL DEFAULT '',
 added_by text NOT NULL, added_at timestamptz NOT NULL DEFAULT now(), cancelled_by text, cancelled_at timestamptz, cancel_reason text
);
CREATE UNIQUE INDEX IF NOT EXISTS hr_salary_head_site_one ON hr_salary_head_entries(site_id,category,effective_from) WHERE scope='site' AND cancelled_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS hr_salary_head_employee_one ON hr_salary_head_entries(employee_number,effective_from) WHERE scope='employee' AND cancelled_at IS NULL;
-- Update licence (licence-update.mjs, owner 21 Dec 2026): a new DL number and DL Valid Upto wait here for the RHR's OTP.
CREATE TABLE IF NOT EXISTS hr_licence_updates(
 id uuid PRIMARY KEY, person_key text NOT NULL, person_id text NOT NULL, register_id uuid, joined_id uuid,
 employee_code text NOT NULL DEFAULT '', employee_name text NOT NULL DEFAULT '', site_id uuid, site_name text NOT NULL DEFAULT '',
 old_no text NOT NULL DEFAULT '', old_till text NOT NULL DEFAULT '', new_no text NOT NULL, new_till text NOT NULL,
 rhr jsonb NOT NULL DEFAULT '[]'::jsonb, otp_hash text, wrong integer NOT NULL DEFAULT 0, status text NOT NULL DEFAULT 'PENDING',
 expires_at timestamptz NOT NULL, requested_by text NOT NULL, requested_name text NOT NULL DEFAULT '', requested_at timestamptz NOT NULL DEFAULT now(),
 approved_by text, approved_name text, approved_at timestamptz
);
CREATE INDEX IF NOT EXISTS hr_licence_updates_person ON hr_licence_updates(person_key,requested_at DESC);
CREATE INDEX IF NOT EXISTS hr_licence_updates_waiting ON hr_licence_updates(status) WHERE status='PENDING';
-- A driving licence checked with the transport department (licence-verify.mjs, owner 21 Dec 2026): only the result, never the service's full answer. Never in a purge.
CREATE TABLE IF NOT EXISTS hr_licence_checks(
 id uuid PRIMARY KEY, person_key text NOT NULL, person_id text NOT NULL, employee_code text NOT NULL DEFAULT '', employee_name text NOT NULL DEFAULT '',
 site_id uuid, dl_key text NOT NULL, dl_no text NOT NULL DEFAULT '', found boolean NOT NULL, name_match boolean NOT NULL DEFAULT false, holder_name text NOT NULL DEFAULT '',
 till text NOT NULL DEFAULT '', till_transport text NOT NULL DEFAULT '', classes text NOT NULL DEFAULT '', status text NOT NULL DEFAULT '',
 checked_by text NOT NULL, checked_name text NOT NULL DEFAULT '', checked_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS hr_licence_checks_person ON hr_licence_checks(person_key,checked_at DESC);
-- A check made by hand on Parivahan's DL Status page (owner, 23 Dec 2026: "Yes, build it"): source PARIVAHAN, with the screenshot of Parivahan's answer. Never in a purge.
ALTER TABLE hr_licence_checks ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'SERVICE';
ALTER TABLE hr_licence_checks ADD COLUMN IF NOT EXISTS shot_id uuid;
CREATE TABLE IF NOT EXISTS hr_licence_check_files(
 id uuid PRIMARY KEY, check_id uuid NOT NULL, mime text NOT NULL, name text NOT NULL DEFAULT '', size integer NOT NULL, data bytea NOT NULL, uploaded_at timestamptz NOT NULL DEFAULT now()
);
-- The signed consent for the licence check of a driver or operator already in Employee Master (owner, 23 Dec 2026: "add consent
-- upload for existing drivers in Employee Master"). One ACTIVE line a person (by employee number); a new upload makes the old one
-- REPLACED. Never in a purge.
CREATE TABLE IF NOT EXISTS hr_licence_consents(
 id uuid PRIMARY KEY, person_key text NOT NULL, person_id text NOT NULL, site_id text NOT NULL DEFAULT '', employee_code text NOT NULL DEFAULT '',
 employee_name text NOT NULL DEFAULT '', signed_on date NOT NULL, mime text NOT NULL, name text NOT NULL DEFAULT '', size integer NOT NULL, data bytea NOT NULL,
 status text NOT NULL DEFAULT 'ACTIVE', uploaded_by text NOT NULL, uploaded_name text NOT NULL DEFAULT '', uploaded_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS hr_licence_consents_person ON hr_licence_consents(person_key) WHERE status='ACTIVE';
-- The Aadhaar card scan and the driving licence scan (front, back) kept from the employee form of the person card (owner, 29 Dec 2026;
-- person-scans.mjs). One ACTIVE line a person (by employee number) and kind; a new upload makes the old one REPLACED. Never in a purge.
CREATE TABLE IF NOT EXISTS hr_person_scans(
 id uuid PRIMARY KEY, person_key text NOT NULL, person_id text NOT NULL, site_id text NOT NULL DEFAULT '', employee_code text NOT NULL DEFAULT '',
 employee_name text NOT NULL DEFAULT '', kind text NOT NULL, mime text NOT NULL, name text NOT NULL DEFAULT '', size integer NOT NULL, data bytea NOT NULL,
 status text NOT NULL DEFAULT 'ACTIVE', uploaded_by text NOT NULL, uploaded_name text NOT NULL DEFAULT '', uploaded_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS hr_person_scans_person ON hr_person_scans(person_key,kind) WHERE status='ACTIVE';
-- A licence change waits (WAITING) until the RHR's OTP; one OTP (a batch) saves many (licence-update.mjs). Never in a purge.
ALTER TABLE hr_licence_updates ADD COLUMN IF NOT EXISTS batch_id uuid;
ALTER TABLE hr_licence_updates ADD COLUMN IF NOT EXISTS site_code text NOT NULL DEFAULT '';
ALTER TABLE hr_licence_updates ADD COLUMN IF NOT EXISTS note text NOT NULL DEFAULT '';
CREATE INDEX IF NOT EXISTS hr_licence_updates_list ON hr_licence_updates(requested_at) WHERE status='WAITING';
CREATE INDEX IF NOT EXISTS hr_licence_updates_batch ON hr_licence_updates(batch_id) WHERE batch_id IS NOT NULL;
CREATE TABLE IF NOT EXISTS hr_licence_batches(
 id uuid PRIMARY KEY, rhr jsonb NOT NULL DEFAULT '[]'::jsonb, otp_hash text, wrong integer NOT NULL DEFAULT 0, status text NOT NULL DEFAULT 'PENDING',
 people integer NOT NULL DEFAULT 0, expires_at timestamptz NOT NULL, requested_by text NOT NULL, requested_name text NOT NULL DEFAULT '', requested_at timestamptz NOT NULL DEFAULT now(),
 approved_by text, approved_name text, approved_at timestamptz
);
CREATE INDEX IF NOT EXISTS hr_licence_batches_asker ON hr_licence_batches(requested_by,requested_at DESC);
CREATE INDEX IF NOT EXISTS hr_licence_batches_waiting ON hr_licence_batches(status) WHERE status='PENDING';
-- Delete permanently in Employee Master (employee-delete.mjs; owner, 21 Dec 2026): one OTP request of an RHR (a batch) and the
-- employees ticked under it. The OTP goes to Manish Chadda, Mohit Chadda and Rohit Karade. Never in a purge.
CREATE TABLE IF NOT EXISTS hr_employee_delete_batches(
 id uuid PRIMARY KEY, otp_hash text, wrong integer NOT NULL DEFAULT 0, status text NOT NULL DEFAULT 'PENDING', people integer NOT NULL DEFAULT 0,
 reason text NOT NULL, sent_to jsonb NOT NULL DEFAULT '[]'::jsonb, expires_at timestamptz NOT NULL, requested_by text NOT NULL, requested_name text NOT NULL DEFAULT '',
 requested_at timestamptz NOT NULL DEFAULT now(), approved_by text, approved_at timestamptz
);
CREATE INDEX IF NOT EXISTS hr_employee_delete_batches_asker ON hr_employee_delete_batches(requested_by,requested_at DESC);
CREATE TABLE IF NOT EXISTS hr_employee_delete_lines(
 id uuid PRIMARY KEY, batch_id uuid NOT NULL REFERENCES hr_employee_delete_batches(id), record_id text NOT NULL, register_id text, joined_id text,
 employee_number text NOT NULL DEFAULT '', employee_code text NOT NULL DEFAULT '', employee_name text NOT NULL DEFAULT '', site_id uuid, site_name text NOT NULL DEFAULT '',
 designation text NOT NULL DEFAULT '', status_text text NOT NULL DEFAULT '', what text NOT NULL DEFAULT '', state text NOT NULL DEFAULT 'WAITING', note text NOT NULL DEFAULT '', deleted_at timestamptz
);
CREATE INDEX IF NOT EXISTS hr_employee_delete_lines_batch ON hr_employee_delete_lines(batch_id);
-- The employee form of HR Analytics (person-form.mjs): a change waits here until the RHR's OTP; one OTP (a batch) saves many. Never in a purge.
CREATE TABLE IF NOT EXISTS hr_person_form_batches(
 id uuid PRIMARY KEY, rhr jsonb NOT NULL DEFAULT '[]'::jsonb, otp_hash text, wrong integer NOT NULL DEFAULT 0, status text NOT NULL DEFAULT 'PENDING',
 people integer NOT NULL DEFAULT 0, expires_at timestamptz NOT NULL, requested_by text NOT NULL, requested_name text NOT NULL DEFAULT '', requested_at timestamptz NOT NULL DEFAULT now(),
 approved_by text, approved_name text, approved_at timestamptz
);
CREATE INDEX IF NOT EXISTS hr_person_form_batches_asker ON hr_person_form_batches(requested_by,requested_at DESC);
CREATE INDEX IF NOT EXISTS hr_person_form_batches_waiting ON hr_person_form_batches(status) WHERE status='PENDING';
CREATE TABLE IF NOT EXISTS hr_person_form_drafts(
  actor text NOT NULL, person_id text NOT NULL, fields jsonb NOT NULL,
  line_version integer, form_version integer, request_id uuid, updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(actor,person_id)
);
-- 31 Dec 2026: the draft of an employee's form is shared by every login that may edit that employee (person-form.mjs). The private
-- drafts of before (hr_person_form_drafts, kept as they are, not read any more) are copied once: the newest of an employee,
-- with the boxes of the others typed on the same record.
CREATE TABLE IF NOT EXISTS hr_person_form_shared_drafts(
  person_id text PRIMARY KEY, fields jsonb NOT NULL, base jsonb, reasons jsonb NOT NULL DEFAULT '{}'::jsonb, missing jsonb,
  line_version integer, form_version integer, request_id uuid, version integer NOT NULL DEFAULT 1,
  saved_by text NOT NULL, saved_name text NOT NULL DEFAULT '', saved_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS hr_schema_marks(name text PRIMARY KEY, done_at timestamptz NOT NULL DEFAULT now());
DO $shared$
BEGIN
  INSERT INTO hr_schema_marks(name) VALUES('person-form-shared-drafts') ON CONFLICT(name) DO NOTHING;
  IF FOUND THEN
    INSERT INTO hr_person_form_shared_drafts(person_id,fields,line_version,form_version,request_id,saved_by,saved_at)
    SELECT n.person_id,(SELECT COALESCE(jsonb_object_agg(f.key,f.value ORDER BY d.updated_at),'{}'::jsonb) FROM hr_person_form_drafts d CROSS JOIN LATERAL jsonb_each(d.fields) f
        WHERE d.person_id=n.person_id AND d.line_version IS NOT DISTINCT FROM n.line_version AND d.form_version IS NOT DISTINCT FROM n.form_version AND d.request_id IS NOT DISTINCT FROM n.request_id),
      n.line_version,n.form_version,n.request_id,n.actor,n.updated_at
    FROM (SELECT DISTINCT ON (person_id) * FROM hr_person_form_drafts ORDER BY person_id,updated_at DESC) n
    ON CONFLICT(person_id) DO NOTHING;
  END IF;
END $shared$;
CREATE TABLE IF NOT EXISTS hr_person_form_requests(
 id uuid PRIMARY KEY, person_key text NOT NULL, person_id text NOT NULL, employee_code text NOT NULL DEFAULT '', employee_name text NOT NULL DEFAULT '',
 site_id uuid, site_code text NOT NULL DEFAULT '', site_name text NOT NULL DEFAULT '', changes jsonb NOT NULL, status text NOT NULL DEFAULT 'WAITING',
 batch_id uuid, note text NOT NULL DEFAULT '', requested_by text NOT NULL, requested_name text NOT NULL DEFAULT '', requested_at timestamptz NOT NULL DEFAULT now(), saved_at timestamptz
);
CREATE INDEX IF NOT EXISTS hr_person_form_requests_person ON hr_person_form_requests(person_key,requested_at DESC);
CREATE INDEX IF NOT EXISTS hr_person_form_requests_waiting ON hr_person_form_requests(requested_at) WHERE status='WAITING';
CREATE INDEX IF NOT EXISTS hr_person_form_requests_batch ON hr_person_form_requests(batch_id) WHERE batch_id IS NOT NULL;
-- Owner, 22-23 Dec 2026: a junior HR's change waits for the Site HR's OTP (stage SITE) before the RHR's (stage RHR); the Site HR or the RHR can send it back with a reason (stage BACK).
ALTER TABLE hr_person_form_requests ADD COLUMN IF NOT EXISTS stage text NOT NULL DEFAULT 'RHR';
ALTER TABLE hr_person_form_requests ADD COLUMN IF NOT EXISTS site_hr_ok jsonb;
ALTER TABLE hr_person_form_requests ADD COLUMN IF NOT EXISTS rejected jsonb;
ALTER TABLE hr_person_form_batches ADD COLUMN IF NOT EXISTS step text NOT NULL DEFAULT 'RHR';
-- Bank accounts of an employee (bank-accounts.mjs, owner 30 Dec 2026): several accounts, one Active for salary. The Active one is
-- the bank on the Employee Master itself; a period is written each time another account becomes the bank on record. Never in a purge.
CREATE TABLE IF NOT EXISTS hr_bank_accounts(
 id uuid PRIMARY KEY, seq bigserial, person_key text NOT NULL, person_id text NOT NULL, employee_code text NOT NULL DEFAULT '', employee_name text NOT NULL DEFAULT '',
 bank_name text NOT NULL DEFAULT '', account_no text NOT NULL, ifsc text NOT NULL DEFAULT '', branch text NOT NULL DEFAULT '', origin text NOT NULL DEFAULT 'ADDED',
 status text NOT NULL DEFAULT 'LISTED', mime text, file_name text, file_size integer, file_data bytea,
 added_by text NOT NULL, added_name text NOT NULL DEFAULT '', added_at timestamptz NOT NULL DEFAULT now(), approval jsonb NOT NULL DEFAULT '{}'::jsonb, removed jsonb
);
CREATE INDEX IF NOT EXISTS hr_bank_accounts_person ON hr_bank_accounts(person_key) WHERE status='LISTED';
CREATE INDEX IF NOT EXISTS hr_bank_accounts_number ON hr_bank_accounts(account_no) WHERE status='LISTED';
CREATE TABLE IF NOT EXISTS hr_bank_account_periods(
 id uuid PRIMARY KEY, seq bigserial, person_key text NOT NULL, account_id uuid NOT NULL, from_month text NOT NULL DEFAULT '', reason text NOT NULL DEFAULT '',
 set_by text NOT NULL, set_name text NOT NULL DEFAULT '', set_at timestamptz NOT NULL DEFAULT now(), approval jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS hr_bank_account_periods_person ON hr_bank_account_periods(person_key,seq);
CREATE TABLE IF NOT EXISTS hr_bank_account_requests(
 id uuid PRIMARY KEY, person_key text NOT NULL, person_id text NOT NULL, employee_code text NOT NULL DEFAULT '', employee_name text NOT NULL DEFAULT '',
 site_id text NOT NULL DEFAULT '', site_code text NOT NULL DEFAULT '', site_name text NOT NULL DEFAULT '', kind text NOT NULL, detail jsonb NOT NULL DEFAULT '{}'::jsonb,
 mime text, file_name text, file_data bytea, stage text NOT NULL DEFAULT 'RHR', status text NOT NULL DEFAULT 'WAITING', otp_hash text, wrong integer NOT NULL DEFAULT 0,
 round integer NOT NULL DEFAULT 0, expires_at timestamptz NOT NULL, sent_to jsonb NOT NULL DEFAULT '[]'::jsonb, site_hr_ok jsonb, rhr_ok jsonb,
 requested_by text NOT NULL, requested_name text NOT NULL DEFAULT '', requested_at timestamptz NOT NULL DEFAULT now(), otp_at timestamptz, done_at timestamptz
);
CREATE INDEX IF NOT EXISTS hr_bank_account_requests_person ON hr_bank_account_requests(person_key,requested_at DESC);
CREATE INDEX IF NOT EXISTS hr_bank_account_requests_asker ON hr_bank_account_requests(requested_by,otp_at DESC);
-- The waiting list of bank accounts and its bulk OTP (owner, 31 Dec 2026): one line is one OTP list sent to one RHR. Never in a purge.
CREATE TABLE IF NOT EXISTS hr_bank_account_batches(
 id uuid PRIMARY KEY, rhr jsonb NOT NULL, otp_hash text, wrong integer NOT NULL DEFAULT 0, status text NOT NULL DEFAULT 'PENDING', people integer NOT NULL, expires_at timestamptz NOT NULL,
 requested_by text NOT NULL, requested_name text NOT NULL DEFAULT '', requested_at timestamptz NOT NULL DEFAULT now(), approved_by text, approved_name text, approved_at timestamptz
);
CREATE INDEX IF NOT EXISTS hr_bank_account_batches_asker ON hr_bank_account_batches(requested_by,requested_at DESC);
ALTER TABLE hr_bank_account_requests ADD COLUMN IF NOT EXISTS batch_id uuid;
ALTER TABLE hr_bank_account_requests ADD COLUMN IF NOT EXISTS note text NOT NULL DEFAULT '';
ALTER TABLE hr_bank_account_requests ADD COLUMN IF NOT EXISTS rejected jsonb;
ALTER TABLE hr_bank_account_periods ADD COLUMN IF NOT EXISTS request_id uuid;
CREATE INDEX IF NOT EXISTS hr_bank_account_requests_waiting ON hr_bank_account_requests(requested_at) WHERE status='WAITING';
CREATE INDEX IF NOT EXISTS hr_bank_account_requests_batch ON hr_bank_account_requests(batch_id) WHERE status='WAITING';
-- A request that waited for a Site HR's (or its own) OTP is in the RHR's waiting list from now on, with what the list shows of it.
UPDATE hr_bank_account_requests r SET detail=r.detail||jsonb_build_object('bankName',a.bank_name,'accountNo',a.account_no,'ifsc',a.ifsc,'branch',a.branch,'salary',true)||CASE WHEN a.file_data IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('fileOf',a.id) END
 FROM hr_bank_accounts a WHERE r.status='WAITING' AND r.kind='ACTIVATE' AND NOT r.detail ? 'accountNo' AND a.id::text=r.detail->>'account';
UPDATE hr_bank_account_requests r SET detail=r.detail||jsonb_build_object('old',(SELECT jsonb_build_object('bankName',a.bank_name,'accountNo',a.account_no,'ifsc',a.ifsc,'branch',a.branch)
  FROM hr_bank_account_periods p JOIN hr_bank_accounts a ON a.id=p.account_id WHERE p.person_key=r.person_key ORDER BY p.seq DESC LIMIT 1)) WHERE r.status='WAITING' AND NOT r.detail ? 'old';
UPDATE hr_bank_account_requests SET stage='RHR',otp_hash=NULL WHERE status='WAITING' AND batch_id IS NULL AND (stage='SITE' OR otp_hash IS NOT NULL);
-- The second bank account of a joining form is taken into the list once (joiningBankAccounts): added or not, and why. Never in a purge.
CREATE TABLE IF NOT EXISTS hr_bank_account_joining(employee_id uuid PRIMARY KEY, data jsonb NOT NULL DEFAULT '{}'::jsonb, done_at timestamptz NOT NULL DEFAULT now());

-- A rejected candidate is taken again only with the Directors' OTP (candidate-block.mjs; owner, 30 Dec 2026).
-- One line is one OTP request of a Site HR for one Aadhaar; a right OTP makes it OPEN: one form at that site, started
-- within 30 days. The rejections themselves are read from the trial and joining forms. Never in a purge.
CREATE TABLE IF NOT EXISTS hr_candidate_clearances(
 id uuid PRIMARY KEY, aadhaar text NOT NULL, candidate_name text NOT NULL DEFAULT '', site_key text NOT NULL DEFAULT '', site_name text NOT NULL DEFAULT '',
 form_kind text NOT NULL DEFAULT '', reason text NOT NULL, rejection jsonb NOT NULL DEFAULT '{}'::jsonb,
 otp_hash text, wrong integer NOT NULL DEFAULT 0, status text NOT NULL DEFAULT 'PENDING', sent_to jsonb NOT NULL DEFAULT '[]'::jsonb, expires_at timestamptz NOT NULL,
 requested_by text NOT NULL, requested_name text NOT NULL DEFAULT '', requested_at timestamptz NOT NULL DEFAULT now(),
 opened_by text, opened_at timestamptz, valid_till timestamptz, used_form text, used_at timestamptz, used_by text
);
CREATE INDEX IF NOT EXISTS hr_candidate_clearances_aadhaar ON hr_candidate_clearances(aadhaar,status);
CREATE INDEX IF NOT EXISTS hr_candidate_clearances_asker ON hr_candidate_clearances(requested_by,requested_at DESC);
