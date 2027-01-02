-- Attendance: fingerprint/face machines, the punches they record, and the
-- "Fetch attendance" requests raised from the Attendance Management page.
-- Every statement is idempotent, so running this at each startup is safe.

-- One row per machine. site_id links it to a site in hr_records.
CREATE TABLE IF NOT EXISTS hr_attendance_devices(
 serial text PRIMARY KEY,
 name text NOT NULL DEFAULT '',
 site_id uuid REFERENCES hr_records(id),
 last_seen timestamptz,
 created_at timestamptz NOT NULL DEFAULT now()
);

-- One row per punch. punched_at is the clock time shown on the machine.
-- The UNIQUE rule stops the same punch from being saved twice.
CREATE TABLE IF NOT EXISTS hr_attendance_punches(
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 device_serial text NOT NULL,
 biometric_id text NOT NULL,
 punched_at timestamp NOT NULL,
 verify text NOT NULL DEFAULT '',
 punch_type text NOT NULL DEFAULT '',
 received_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(device_serial,biometric_id,punched_at)
);
CREATE INDEX IF NOT EXISTS hr_attendance_punches_time ON hr_attendance_punches(punched_at);
-- One machine's punches in time order: the roster's day count and last punch per machine (attendance-register.mjs).
CREATE INDEX IF NOT EXISTS hr_attendance_punches_device_time ON hr_attendance_punches(device_serial,punched_at);

-- Punches uploaded in Attendance roster > Manual Biometric. Kept separate from
-- live machine punches so a manual file can never change the live biometric register.
CREATE TABLE IF NOT EXISTS hr_manual_biometric_punches(
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 device_serial text NOT NULL,
 biometric_id text NOT NULL,
 punched_at timestamp NOT NULL,
 verify text NOT NULL DEFAULT '',
 punch_type text NOT NULL DEFAULT '',
 imported_by text NOT NULL DEFAULT '',
 imported_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(device_serial,biometric_id,punched_at)
);
CREATE UNIQUE INDEX IF NOT EXISTS hr_manual_biometric_punches_punch ON hr_manual_biometric_punches(device_serial,biometric_id,punched_at);
CREATE INDEX IF NOT EXISTS hr_manual_biometric_punches_time ON hr_manual_biometric_punches(punched_at);
CREATE INDEX IF NOT EXISTS hr_manual_biometric_punches_device_time ON hr_manual_biometric_punches(device_serial,punched_at);
-- Manual roster first narrows by machine and day, then reads the biometric ID without returning to the table.
CREATE INDEX IF NOT EXISTS hr_manual_biometric_punches_device_time_id ON hr_manual_biometric_punches(device_serial,punched_at,biometric_id);

-- Manual Biometric II is deliberately isolated from the original imported log.
CREATE TABLE IF NOT EXISTS hr_manual_biometric_ii_punches(
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 device_serial text NOT NULL,
 biometric_id text NOT NULL,
 punched_at timestamp NOT NULL,
 verify text NOT NULL DEFAULT '',
 punch_type text NOT NULL DEFAULT '',
 imported_by text NOT NULL DEFAULT '',
 imported_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(device_serial,biometric_id,punched_at)
);
CREATE INDEX IF NOT EXISTS hr_manual_biometric_ii_punches_time ON hr_manual_biometric_ii_punches(punched_at);
CREATE INDEX IF NOT EXISTS hr_manual_biometric_ii_punches_device_time ON hr_manual_biometric_ii_punches(device_serial,punched_at);
CREATE INDEX IF NOT EXISTS hr_manual_biometric_ii_punches_device_time_id ON hr_manual_biometric_ii_punches(device_serial,punched_at,biometric_id);

-- Names stored on the machine for each user ID. Shown only as a hint to help
-- HR link a machine ID to the right employee.
CREATE TABLE IF NOT EXISTS hr_attendance_device_users(
 device_serial text NOT NULL,
 biometric_id text NOT NULL,
 name text NOT NULL DEFAULT '',
 PRIMARY KEY(device_serial,biometric_id)
);

-- Which employee a machine user ID belongs to. Kept outside the employee
-- record so editing an employee never drops the link.
CREATE TABLE IF NOT EXISTS hr_attendance_links(
 device_serial text NOT NULL,
 biometric_id text NOT NULL,
 employee_id uuid NOT NULL REFERENCES hr_records(id),
 linked_by text NOT NULL,
 linked_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(device_serial,biometric_id)
);
CREATE INDEX IF NOT EXISTS hr_attendance_links_employee ON hr_attendance_links(employee_id);

-- One row per click of the "Fetch attendance" button.
CREATE TABLE IF NOT EXISTS hr_attendance_fetch_requests(
 id uuid PRIMARY KEY,
 requested_by text NOT NULL,
 state text NOT NULL DEFAULT 'PENDING',
 punches_received integer NOT NULL DEFAULT 0,
 new_punches integer NOT NULL DEFAULT 0,
 error text,
 requested_at timestamptz NOT NULL DEFAULT now(),
 completed_at timestamptz
);
ALTER TABLE hr_attendance_devices ADD COLUMN IF NOT EXISTS last_contact timestamptz;
-- Where the machine stands on its site (main gate, workshop, office...).
ALTER TABLE hr_attendance_devices ADD COLUMN IF NOT EXISTS location text NOT NULL DEFAULT '';
-- The machine's IPv4 address on the site network ('' = not entered).
ALTER TABLE hr_attendance_devices ADD COLUMN IF NOT EXISTS ip_address text NOT NULL DEFAULT '';
ALTER TABLE hr_attendance_fetch_requests ADD COLUMN IF NOT EXISTS device_serial text;
CREATE INDEX IF NOT EXISTS hr_attendance_fetch_open ON hr_attendance_fetch_requests(requested_at) WHERE state IN ('PENDING','RUNNING');

-- Single row recording when the bridge PC last checked in.
CREATE TABLE IF NOT EXISTS hr_attendance_bridge(
 id boolean PRIMARY KEY DEFAULT true CHECK(id),
 last_seen timestamptz NOT NULL
);

CREATE TABLE IF NOT EXISTS hr_mis_attendance_corrections(
 duty_id text PRIMARY KEY,
 status text NOT NULL CHECK(status IN ('mis','present','absent','pending')),
 start_time text NOT NULL DEFAULT '',
 end_time text NOT NULL DEFAULT '',
 reason text NOT NULL,
 updated_by text NOT NULL,
 updated_at timestamptz NOT NULL DEFAULT now(),
 version integer NOT NULL DEFAULT 1 CHECK(version>0)
);

-- One shared MIS snapshot per Pulse access scope, selected site and date range.
-- Browsers no longer build separate versions of the same attendance report.
CREATE TABLE IF NOT EXISTS hr_mis_attendance_cache(
 cache_key text PRIMARY KEY,
 report jsonb NOT NULL,
 fetched_by text NOT NULL,
 fetched_at timestamptz NOT NULL DEFAULT now()
);

-- Attendance HR policy settings (one row). Missing values use the defaults in
-- attendance-policy.mjs: 1 hr lunch, under 4 hrs absent, 7 hrs full duty,
-- 15 min grace, 3 late/early marks per half duty cut, 1 hr free gate pass.
CREATE TABLE IF NOT EXISTS hr_attendance_policy(
 id boolean PRIMARY KEY DEFAULT true CHECK(id),
 settings jsonb NOT NULL,
 updated_by text NOT NULL,
 updated_at timestamptz NOT NULL DEFAULT now(),
 version integer NOT NULL DEFAULT 1 CHECK(version>0)
);

-- Attendance roster › Trip card (owner, 22 Nov 2026): the MIS trip cards (VLB, ELB, LMV) of one site and day, saved by
-- "Save trip cards" so the roster opens them without reading MIS again. rows: the day's duties (trip-card-store.mjs).
CREATE TABLE IF NOT EXISTS hr_trip_card_days(
 site text NOT NULL,
 day date NOT NULL,
 rows jsonb NOT NULL,
 duties integer NOT NULL,
 saved_by text NOT NULL,
 saved_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(site,day)
);
-- Owner, 27 Nov 2026: Pulse-II is the master of trip card attendance. What Pulse-II signed for the site's day when the
-- rows were read; the roster shows a saved day only while Pulse-II still gives this signature (NULL: saved before).
ALTER TABLE hr_trip_card_days ADD COLUMN IF NOT EXISTS mis_signature text;
-- Owner, 28 Nov 2026: Pulse-II tells HR Pulse which site-days changed after they were saved, and checks every saved day
-- once a night (mis-trip-card-days.mjs). A day with mis_changed_at is not handed to the roster, which then reads it from
-- Pulse-II; "Save trip cards" stores the new copy and clears the mark. mis_changed_note: why Pulse-II named the day.
ALTER TABLE hr_trip_card_days ADD COLUMN IF NOT EXISTS mis_changed_at timestamptz;
ALTER TABLE hr_trip_card_days ADD COLUMN IF NOT EXISTS mis_changed_note text;

-- Attendance roster › Biometric (owner, 23 Nov 2026): one site's biometric roster for one day (every punch on the site's
-- machines, rated with the attendance policy), saved by "Save biometric" (biometric-day-store.mjs). register: the site
-- register for that day as loadSiteRegister builds it, so the Biometric tab opens it without reading the punches again.
CREATE TABLE IF NOT EXISTS hr_biometric_days(
 site text NOT NULL,
 day date NOT NULL,
 register jsonb NOT NULL,
 punches integer NOT NULL,
 people integer NOT NULL,
 saved_by text NOT NULL,
 saved_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(site,day)
);

-- Manual Biometric snapshots. A saved site/day is immutable and also blocks any later manual-log import for that day.
CREATE TABLE IF NOT EXISTS hr_manual_biometric_days(
 site text NOT NULL,
 day date NOT NULL,
 register jsonb NOT NULL,
 punches integer NOT NULL,
 people integer NOT NULL,
 saved_by text NOT NULL,
 saved_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(site,day)
);

-- Manual Biometric II saved logs and locks are separate from Manual Biometric I.
CREATE TABLE IF NOT EXISTS hr_manual_biometric_ii_days(
 site text NOT NULL,
 day date NOT NULL,
 register jsonb NOT NULL,
 punches integer NOT NULL,
 people integer NOT NULL,
 saved_by text NOT NULL,
 saved_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(site,day)
);

-- Admin corrections of a Manual Biometric day (owner, 25 Nov 2026; manual-attendance-corrections.mjs). The imported
-- punches stay as imported; a correction gives the day a new In / Out and / or code, with the reason and who made it.
CREATE TABLE IF NOT EXISTS hr_manual_attendance_corrections(
 site text NOT NULL,
 day date NOT NULL,
 employee_code text NOT NULL,
 status text NOT NULL DEFAULT '',
 in_time text NOT NULL DEFAULT '',
 out_time text NOT NULL DEFAULT '',
 reason text NOT NULL,
 corrected_by text NOT NULL,
 corrected_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(site,day,employee_code)
);

-- Bridge PCs per site (owner, 22 Nov 2026): each site's bridge PC signs in with its own key (attendance-bridges.mjs).
-- Only the key's SHA-256 fingerprint and last 4 letters are kept. The first bridge PC keeps ATTENDANCE_BRIDGE_KEY and
-- is the "Main bridge PC" (bridge_id NULL on its machines and fetch requests).
CREATE TABLE IF NOT EXISTS hr_attendance_bridges(
 id uuid PRIMARY KEY,
 site_id uuid REFERENCES hr_records(id),
 name text NOT NULL,
 key_hash text NOT NULL UNIQUE,
 key_hint text NOT NULL,
 created_by text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 last_seen timestamptz,
 removed_at timestamptz
);
-- The bridge PC a machine reports to (NULL = the main bridge PC).
ALTER TABLE hr_attendance_devices ADD COLUMN IF NOT EXISTS bridge_id uuid;
-- The bridge PC that must pick up a fetch request (NULL = the main bridge PC).
ALTER TABLE hr_attendance_fetch_requests ADD COLUMN IF NOT EXISTS bridge_id uuid;
-- Last time the machine pushed straight to HR Pulse without a bridge PC (attendance-direct.mjs, owner 22 Nov 2026).
ALTER TABLE hr_attendance_devices ADD COLUMN IF NOT EXISTS direct_contact timestamptz;
-- Machine master (owner, 23 Nov 2026): the machine no. set on the machine (Menu › Comm. › Device ID; its USB log is
-- named <no.>_attlog.dat, so an upload finds the machine by it), and its make and model. '' = not entered.
ALTER TABLE hr_attendance_devices ADD COLUMN IF NOT EXISTS machine_no text NOT NULL DEFAULT '';
ALTER TABLE hr_attendance_devices ADD COLUMN IF NOT EXISTS make text NOT NULL DEFAULT '';
ALTER TABLE hr_attendance_devices ADD COLUMN IF NOT EXISTS model text NOT NULL DEFAULT '';

-- Biometric Exception Master (owner, 28 Nov 2026): employees exempt from biometric punching, by employee number,
-- from a date. Removing an entry sets to_date (the last exempt day) and keeps the line. biometric-exceptions.mjs.
CREATE TABLE IF NOT EXISTS hr_biometric_exceptions(
 id uuid PRIMARY KEY, employee_number text NOT NULL, employee_id text NOT NULL, name text NOT NULL DEFAULT '',
 site_id uuid, site text NOT NULL DEFAULT '', department text NOT NULL DEFAULT '', designation text NOT NULL DEFAULT '',
 from_date date NOT NULL, to_date date, reason text NOT NULL DEFAULT '',
 added_by text NOT NULL, added_at timestamptz NOT NULL DEFAULT now(),
 removed_by text, removed_at timestamptz, remove_reason text
);
CREATE UNIQUE INDEX IF NOT EXISTS hr_biometric_exceptions_active ON hr_biometric_exceptions(employee_number) WHERE removed_at IS NULL;
CREATE INDEX IF NOT EXISTS hr_biometric_exceptions_dates ON hr_biometric_exceptions(from_date,to_date);

-- Paid Training Master (owner, 1 Dec 2026): one form per paid training of a driver or an operator, by employee number.
-- days and amount are counted by the server (paid-training.mjs). Cancelling keeps the line. Never put it in the purge.
CREATE TABLE IF NOT EXISTS hr_paid_trainings(
 id uuid PRIMARY KEY, employee_number text NOT NULL, employee_id text NOT NULL, name text NOT NULL DEFAULT '',
 site_id uuid, site text NOT NULL DEFAULT '', department text NOT NULL DEFAULT '', designation text NOT NULL DEFAULT '',
 training_type text NOT NULL, vehicle text NOT NULL DEFAULT '', trainer text NOT NULL DEFAULT '',
 from_date date NOT NULL, to_date date NOT NULL, days integer NOT NULL, rate numeric(10,2) NOT NULL, amount numeric(12,2) NOT NULL,
 remarks text NOT NULL DEFAULT '', added_by text NOT NULL, added_at timestamptz NOT NULL DEFAULT now(),
 cancelled_by text, cancelled_at timestamptz, cancel_reason text,
 CHECK (to_date>=from_date)
);
CREATE INDEX IF NOT EXISTS hr_paid_trainings_person ON hr_paid_trainings(employee_number,from_date,to_date) WHERE cancelled_at IS NULL;
CREATE INDEX IF NOT EXISTS hr_paid_trainings_site ON hr_paid_trainings(site_id,from_date);

-- Loan and Advances (owner, 1 Dec 2026): Payroll Management › Loan and Advances. One line per loan, advance or salary
-- advance, by employee number; plan holds the EMI and every EMI change, foreclosure the closing. What is recovered is in
-- hr_loan_recoveries (payroll finalize writes 'Payroll' lines; HR writes cash / bank / outside lines). Never in the purge.
CREATE TABLE IF NOT EXISTS hr_loans(
 id uuid PRIMARY KEY, employee_number text NOT NULL, employee_id text NOT NULL, name text NOT NULL DEFAULT '',
 site_id uuid, site text NOT NULL DEFAULT '', department text NOT NULL DEFAULT '', designation text NOT NULL DEFAULT '',
 loan_type text NOT NULL, purpose text NOT NULL DEFAULT '', sanction_date date NOT NULL, issue_date date NOT NULL,
 amount numeric(12,2) NOT NULL CHECK(amount>0), start_month text NOT NULL, instalments integer NOT NULL,
 emi numeric(12,2) NOT NULL, first_part numeric(12,2) NOT NULL, plan jsonb NOT NULL DEFAULT '[]', foreclosure jsonb,
 remarks text NOT NULL DEFAULT '', added_by text NOT NULL, added_at timestamptz NOT NULL DEFAULT now(),
 cancelled_by text, cancelled_at timestamptz, cancel_reason text
);
CREATE INDEX IF NOT EXISTS hr_loans_person ON hr_loans(employee_number) WHERE cancelled_at IS NULL;
-- Loan approval (owner, 15 Dec 2026: Approval Master › Loan, Office HR → RHR → Director; loan-flow.mjs). A loan is deducted only
-- once APPROVED; loans saved or imported before this (and imports of old loans) are APPROVED. approval holds the route
-- taken when it was sent and the trail of who did what. Steps: OFFICE_HR, RHR, DIRECTOR, then APPROVED or REJECTED.
ALTER TABLE hr_loans ADD COLUMN IF NOT EXISTS approval_status text NOT NULL DEFAULT 'APPROVED';
ALTER TABLE hr_loans ADD COLUMN IF NOT EXISTS approval jsonb;
CREATE INDEX IF NOT EXISTS hr_loans_waiting ON hr_loans(approval_status) WHERE approval_status IN ('OFFICE_HR','RHR','DIRECTOR') AND cancelled_at IS NULL;
CREATE INDEX IF NOT EXISTS hr_loans_site ON hr_loans(site_id,issue_date);
CREATE TABLE IF NOT EXISTS hr_loan_recoveries(
 id uuid PRIMARY KEY, loan_id uuid NOT NULL REFERENCES hr_loans(id), month text NOT NULL, amount numeric(12,2) NOT NULL CHECK(amount>0),
 source text NOT NULL, ref text NOT NULL DEFAULT '', note text NOT NULL DEFAULT '',
 added_by text NOT NULL, added_at timestamptz NOT NULL DEFAULT now(), removed_by text, removed_at timestamptz, remove_reason text
);
CREATE INDEX IF NOT EXISTS hr_loan_recoveries_loan ON hr_loan_recoveries(loan_id,month) WHERE removed_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS hr_loan_recoveries_payroll ON hr_loan_recoveries(loan_id,month) WHERE source='Payroll' AND removed_at IS NULL;
-- Pulse-II's Salary Processing records what an approved salary deducted (mis-loan-dues.mjs): one line per loan and month.
CREATE UNIQUE INDEX IF NOT EXISTS hr_loan_recoveries_pulse_ii ON hr_loan_recoveries(loan_id,month) WHERE source='Pulse-II salary' AND removed_at IS NULL;
-- Salary Hold (owner, 1 Dec 2026): where the CALIBER HR bot is in Pulse-II's salary feed (salary-hold.mjs). One line. Never in the purge.
CREATE TABLE IF NOT EXISTS hr_salary_hold_feed(id integer PRIMARY KEY,trail_after text,run_after text,updated_at timestamptz NOT NULL DEFAULT now());
-- Salary Increment (owner, 9 Dec 2026; salary-increments.mjs): one line per employee of a request (INC/26-27/000001),
-- Office HR → RHR → Director; the Director's approval applies it. Never in the purge.
CREATE SEQUENCE IF NOT EXISTS hr_salary_increment_no;
CREATE TABLE IF NOT EXISTS hr_salary_increments(
 id uuid PRIMARY KEY, request_id uuid NOT NULL, request_no bigint NOT NULL, employee_number text NOT NULL, employee_id text NOT NULL,
 name text NOT NULL DEFAULT '', site_id uuid, site text NOT NULL DEFAULT '', designation text NOT NULL DEFAULT '', skill text NOT NULL DEFAULT '',
 salary_type text NOT NULL, inc_type text NOT NULL, inc_value numeric(12,2) NOT NULL, unit text NOT NULL,
 old_amount numeric(12,2) NOT NULL, new_amount numeric(12,2) NOT NULL, effective_date date NOT NULL, effective_month text NOT NULL,
 arrear_from date, arrear_month text, arrear_amount numeric(12,2) NOT NULL DEFAULT 0, arrear_typed boolean NOT NULL DEFAULT false,
 arrear_lines jsonb NOT NULL DEFAULT '[]', pf_arrear numeric(12,2) NOT NULL DEFAULT 0, esi_arrear numeric(12,2) NOT NULL DEFAULT 0,
 esi_note text NOT NULL DEFAULT '', remark text NOT NULL DEFAULT '', status text NOT NULL, trail jsonb NOT NULL DEFAULT '[]',
 created_by text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), applied_at timestamptz, applied jsonb, version integer NOT NULL DEFAULT 1
);
CREATE INDEX IF NOT EXISTS hr_salary_increments_request ON hr_salary_increments(request_id);
CREATE INDEX IF NOT EXISTS hr_salary_increments_person ON hr_salary_increments(employee_number,status);
CREATE INDEX IF NOT EXISTS hr_salary_increments_site ON hr_salary_increments(site_id,status,created_at);
CREATE INDEX IF NOT EXISTS hr_salary_increments_due ON hr_salary_increments(effective_date) WHERE status='APPROVED' AND applied_at IS NULL;
-- Where an approved arrear is paid (owner, 9 Dec 2026: no double payment): 'HR' = a finalized HR Pulse payslip (paid_ref = its
-- reference), 'MIS' = a salary sheet saved in Pulse-II (paid_ref = its calculation number). Blank = not paid yet. The first claim wins.
ALTER TABLE hr_salary_increments ADD COLUMN IF NOT EXISTS paid_in text, ADD COLUMN IF NOT EXISTS paid_ref text, ADD COLUMN IF NOT EXISTS paid_at timestamptz;
CREATE INDEX IF NOT EXISTS hr_salary_increments_arrear ON hr_salary_increments(arrear_month,employee_number) WHERE status='APPROVED' AND arrear_amount>0;

-- Manual Biometric from .DAT files (owner, 28 Nov 2026): Attendance Management › Biometric Attendance › Manual Biometric.
-- HR imports one machine's USB attlog .DAT at a time. These tables are deliberately not in the startup purge below.
-- A site's machines, by the machine no. (Device ID) set on the machine; machine_key is "<site id>:<machine no.>".
CREATE TABLE IF NOT EXISTS hr_dat_machines(
 machine_key text PRIMARY KEY,
 site_id uuid NOT NULL,
 machine_no integer NOT NULL CHECK(machine_no BETWEEN 1 AND 999),
 name text NOT NULL DEFAULT '',
 created_by text NOT NULL DEFAULT '',
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(site_id,machine_no)
);
-- Machine Master (owner, 12 Dec 2026): where the machine stands, its serial no. and model, and Active/Inactive. Import .DAT takes
-- a file only for an Active machine of this list. Delete hides a machine from the master but keeps this row and its history.
ALTER TABLE hr_dat_machines ADD COLUMN IF NOT EXISTS location text NOT NULL DEFAULT '', ADD COLUMN IF NOT EXISTS serial_no text NOT NULL DEFAULT '',
 ADD COLUMN IF NOT EXISTS model text NOT NULL DEFAULT '', ADD COLUMN IF NOT EXISTS active boolean NOT NULL DEFAULT true,
 ADD COLUMN IF NOT EXISTS updated_by text NOT NULL DEFAULT '', ADD COLUMN IF NOT EXISTS updated_at timestamptz,
 ADD COLUMN IF NOT EXISTS deleted_by text NOT NULL DEFAULT '', ADD COLUMN IF NOT EXISTS deleted_at timestamptz;
-- One line per imported file: who imported which file for which machine, its dates and counts.
CREATE TABLE IF NOT EXISTS hr_dat_imports(
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 machine_key text NOT NULL REFERENCES hr_dat_machines(machine_key),
 site_id uuid NOT NULL,
 site_name text NOT NULL DEFAULT '',
 file_name text NOT NULL,
 file_lines integer NOT NULL DEFAULT 0,
 skipped_lines integer NOT NULL DEFAULT 0,
 received integer NOT NULL DEFAULT 0,
 added integer NOT NULL DEFAULT 0,
 from_day date,
 to_day date,
 imported_by text NOT NULL DEFAULT '',
 imported_at timestamptz NOT NULL DEFAULT now(),
 finished boolean NOT NULL DEFAULT false
);
CREATE INDEX IF NOT EXISTS hr_dat_imports_site ON hr_dat_imports(site_id,imported_at DESC);
-- Every punch exactly as the .DAT holds it (to the second, with its In/Out key). device_serial is the machine_key.
-- The same punch imported twice (an overlapping or repeated file) is kept once.
CREATE TABLE IF NOT EXISTS hr_dat_punches(
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 device_serial text NOT NULL,
 biometric_id text NOT NULL,
 punched_at timestamp NOT NULL,
 verify text NOT NULL DEFAULT '',
 punch_type text NOT NULL DEFAULT '',
 import_id bigint,
 UNIQUE(device_serial,biometric_id,punched_at)
);
CREATE INDEX IF NOT EXISTS hr_dat_punches_device_time_id ON hr_dat_punches(device_serial,punched_at,biometric_id);
-- Rectification validates that a person is never locked Absent while their raw punch exists on another/unassigned machine.
CREATE INDEX IF NOT EXISTS hr_dat_punches_time_id ON hr_dat_punches(punched_at,biometric_id);

-- Rectification and Final Report (dat-rectification.mjs, owner 29 Nov 2026). Never part of the purge below.
-- The manual attendance Excel: one mark per employee and day.
CREATE TABLE IF NOT EXISTS hr_dat_manual(
 site_id uuid NOT NULL,
 emp_id text NOT NULL,
 day date NOT NULL,
 a_form text NOT NULL DEFAULT '',
 name text NOT NULL DEFAULT '',
 designation text NOT NULL DEFAULT '',
 mark text NOT NULL,
 file_name text NOT NULL DEFAULT '',
 uploaded_by text NOT NULL,
 uploaded_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(site_id,day,emp_id)
);
-- A missing punch that Site HR changed to P, with the remark.
CREATE TABLE IF NOT EXISTS hr_dat_corrections(
 site_id uuid NOT NULL,
 biometric_id text NOT NULL,
 day date NOT NULL,
 remark text NOT NULL,
 edited_by text NOT NULL,
 edited_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(site_id,day,biometric_id)
);
-- Rectification changes need a Director's OTP (owner, 29 Nov 2026): one request per selection, one OTP, sent on CMLLHRBOT.
CREATE TABLE IF NOT EXISTS hr_dat_edit_requests(
 id uuid PRIMARY KEY,
 site_id uuid NOT NULL,
 from_day date NOT NULL,
 to_day date NOT NULL,
 changes jsonb NOT NULL,
 directors jsonb NOT NULL DEFAULT '[]',
 otp_hash text,
 expires_at timestamptz NOT NULL,
 attempts integer NOT NULL DEFAULT 0,
 status text NOT NULL DEFAULT 'PENDING',
 requested_by text NOT NULL,
 requested_name text NOT NULL DEFAULT '',
 requested_at timestamptz NOT NULL DEFAULT now(),
 approved_by text,
 approved_at timestamptz
);
CREATE INDEX IF NOT EXISTS hr_dat_edit_requests_site ON hr_dat_edit_requests(site_id,status,requested_at DESC);
-- CHANGES: the selected MP/HD/DO/HM → P changes. UNLOCK: open locked days again (owner, 29 Nov 2026), changes = {days, reason}.
ALTER TABLE hr_dat_edit_requests ADD COLUMN IF NOT EXISTS action text NOT NULL DEFAULT 'CHANGES';
-- LINK (owner, 6 Dec 2026): changes = {biometricId,key,registerId,code,name,employeeSite,candidates}.
-- A machine user ID that is on more than one Employee Master line, linked to one of those lines with a Director's OTP
-- (dat-rectification.mjs …/link). Keyed by the site and the ID as matchIds compares it; used only while that line is
-- still one of the ID's Employee Master lines.
CREATE TABLE IF NOT EXISTS hr_dat_id_links(
 site_id uuid NOT NULL,
 match_key text NOT NULL,
 biometric_id text NOT NULL,
 register_id uuid NOT NULL,
 employee_code text NOT NULL DEFAULT '',
 name text NOT NULL DEFAULT '',
 request_id uuid,
 linked_by text NOT NULL,
 linked_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(site_id,match_key)
);
-- Machine ID map (owner, 16 Dec 2026, Majri OB): a machine user ID on a site's machines that is NOT the person's Employee ID
-- (an A-Form No. enrolled at a WCL site, or the old ID of a rejoiner) counts as the Employee Master line named here, at that
-- site only, saved with the Directors' OTP (dat-rectification.mjs …/map; matchIds in dat-import.mjs). Never in a purge.
CREATE TABLE IF NOT EXISTS hr_dat_id_maps(
 site_id uuid NOT NULL,
 match_key text NOT NULL,
 biometric_id text NOT NULL,
 register_id uuid NOT NULL,
 employee_code text NOT NULL DEFAULT '',
 name text NOT NULL DEFAULT '',
 request_id uuid,
 mapped_by text NOT NULL,
 mapped_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(site_id,match_key)
);
-- Working at another site (owner, 8 Dec 2026; dat-deputation.mjs): an employee of one site (home) who works and punches
-- at another site's machines for some dates. On those dates the punches of machine_id (as match_key, compared the way the
-- work site's machines compare IDs) on the work site's machines count at the home site only. Saved with a Director's OTP
-- (hr_dat_edit_requests action DEPUTE / DEPUTE_END). Never removed: an entry ended early keeps its row; one ended before
-- it began is CANCELLED. Never in the start-up purge.
CREATE TABLE IF NOT EXISTS hr_dat_deputations(
 id uuid PRIMARY KEY,
 register_id uuid NOT NULL,
 employee_code text NOT NULL DEFAULT '',
 name text NOT NULL DEFAULT '',
 home_site_id uuid NOT NULL,
 work_site_id uuid NOT NULL,
 machine_id text NOT NULL,
 match_key text NOT NULL,
 from_date date NOT NULL,
 to_date date NOT NULL,
 reason text NOT NULL DEFAULT '',
 status text NOT NULL DEFAULT 'ACTIVE',
 request_id uuid,
 added_by text NOT NULL,
 added_at timestamptz NOT NULL DEFAULT now(),
 ended_by text,
 ended_at timestamptz,
 end_reason text
);
CREATE INDEX IF NOT EXISTS hr_dat_deputations_dates ON hr_dat_deputations(status,from_date,to_date);
-- Approval Master › Rectification OTP (dat-otp-routes.mjs): who requests the OTP for a site and which Directors get it.
CREATE TABLE IF NOT EXISTS hr_dat_otp_routes(
 site_id uuid PRIMARY KEY,
 office_hr jsonb NOT NULL DEFAULT '[]',
 directors jsonb NOT NULL DEFAULT '[]',
 updated_by text NOT NULL,
 updated_at timestamptz NOT NULL DEFAULT now()
);
-- The locked days of a site, and the final status of every person on them.
CREATE TABLE IF NOT EXISTS hr_dat_locks(
 site_id uuid NOT NULL,
 day date NOT NULL,
 locked_by text NOT NULL,
 locked_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(site_id,day)
);
CREATE TABLE IF NOT EXISTS hr_dat_final(
 site_id uuid NOT NULL,
 day date NOT NULL,
 person_key text NOT NULL,
 employee_code text NOT NULL DEFAULT '',
 name text NOT NULL DEFAULT '',
 designation text NOT NULL DEFAULT '',
 department text NOT NULL DEFAULT '',
 status text NOT NULL,
 bio_status text NOT NULL DEFAULT '',
 manual_mark text NOT NULL DEFAULT '',
 minutes integer NOT NULL DEFAULT 0,
 remark text NOT NULL DEFAULT '',
 PRIMARY KEY(site_id,day,person_key)
);

-- Permanent live-biometric attendance removal (owner, 28 Nov 2026).
-- Keep the empty live structures temporarily so non-biometric screens cannot fail. Manual DAT attendance uses
-- hr_manual_biometric_days for its explicit locks, so that table must persist with the DAT tables above.
-- Trip-card tables and all employee/HR records are intentionally excluded.
-- hr_biometric_exceptions (Biometric Exception Master) is a master the owner keeps: never put it in this list (29 Nov 2026).
TRUNCATE TABLE
 hr_attendance_device_users,
 hr_attendance_links,
 hr_attendance_fetch_requests,
 hr_attendance_devices,
 hr_attendance_bridge,
 hr_attendance_bridges,
 hr_attendance_punches,
 hr_manual_biometric_punches,
 hr_manual_biometric_ii_punches,
 hr_biometric_days,
 hr_manual_biometric_ii_days,
 hr_manual_attendance_corrections
 RESTART IDENTITY;

-- Leave codes (owner, 1 Dec 2026): PL is approved leave (paid) and L is leave not approved or of an unpaid type (not
-- paid). Before, every approved leave was locked as L and paid, so the days locked as L before this change are PL. Run
-- once (hr_schema_marks), never again: an L locked after it is unpaid leave.
CREATE TABLE IF NOT EXISTS hr_schema_marks(name text PRIMARY KEY, done_at timestamptz NOT NULL DEFAULT now());
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM hr_schema_marks WHERE name='final-leave-pl') THEN
  PERFORM pg_advisory_xact_lock(hashtext('hr-final-leave-pl'));
  IF NOT EXISTS (SELECT 1 FROM hr_schema_marks WHERE name='final-leave-pl') THEN
   UPDATE hr_dat_final SET status='PL' WHERE status='L';
   INSERT INTO hr_schema_marks(name) VALUES('final-leave-pl');
  END IF;
 END IF;
END $$;

-- Owner, 3 Dec 2026: an unmatched OUT punch is Present at every site. New DAT calculations apply this in
-- dat-rules.mjs. Correct the already locked Final Report rows once as well; bio_status='MP' limits this to rows whose
-- biometric result was a miss punch, and the raw OUT proves which side of the missing pair was present. The original
-- biometric status remains in bio_status for audit, while the remark records why the locked final status changed.
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM hr_schema_marks WHERE name='final-unmatched-out-present') THEN
  PERFORM pg_advisory_xact_lock(hashtext('hr-final-unmatched-out-present'));
  IF NOT EXISTS (SELECT 1 FROM hr_schema_marks WHERE name='final-unmatched-out-present') THEN
   UPDATE hr_dat_final f SET status='P',remark=concat_ws(' · ',nullif(f.remark,''),'Unmatched OUT punch counted present (was '||f.status||')')
   WHERE f.status IN ('A','MP') AND f.bio_status='MP' AND EXISTS (
    SELECT 1 FROM hr_dat_punches p JOIN hr_dat_machines m ON m.machine_key=p.device_serial
    WHERE m.site_id=f.site_id AND p.biometric_id=f.person_key
      AND p.punched_at>=f.day AND p.punched_at<f.day+1 AND p.punch_type IN ('1','5')
   ) AND NOT EXISTS (
    SELECT 1 FROM hr_dat_punches p JOIN hr_dat_machines m ON m.machine_key=p.device_serial
    WHERE m.site_id=f.site_id AND p.biometric_id=f.person_key
      AND p.punched_at>=f.day AND p.punched_at<f.day+1 AND p.punch_type IN ('0','4')
   );
   INSERT INTO hr_schema_marks(name) VALUES('final-unmatched-out-present');
  END IF;
 END IF;
END $$;

-- Owner, 4 Dec 2026: the first unmatched-OUT backfill above required bio_status='MP'. Some older locked A rows had
-- stale or blank bio_status even though the raw DAT held only OUT punches, so they were missed. Repair every such row
-- from the raw punch evidence itself, at every site, once. Repeated OUT presses still count as one OUT-only day; any IN
-- punch prevents the repair. The refresh action in dat-rectification.mjs applies the same rule after startup.
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM hr_schema_marks WHERE name='final-unmatched-out-present-v2') THEN
  PERFORM pg_advisory_xact_lock(hashtext('hr-final-unmatched-out-present-v2'));
  IF NOT EXISTS (SELECT 1 FROM hr_schema_marks WHERE name='final-unmatched-out-present-v2') THEN
   UPDATE hr_dat_final f SET status='P',remark=concat_ws(' · ',nullif(f.remark,''),'Unmatched OUT punch counted present (was '||f.status||')')
   WHERE f.status IN ('A','MP') AND EXISTS (
    SELECT 1 FROM hr_dat_punches p JOIN hr_dat_machines m ON m.machine_key=p.device_serial
    WHERE m.site_id=f.site_id AND p.biometric_id=f.person_key
      AND p.punched_at>=f.day AND p.punched_at<f.day+1 AND p.punch_type IN ('1','5')
   ) AND NOT EXISTS (
    SELECT 1 FROM hr_dat_punches p JOIN hr_dat_machines m ON m.machine_key=p.device_serial
    WHERE m.site_id=f.site_id AND p.biometric_id=f.person_key
      AND p.punched_at>=f.day AND p.punched_at<f.day+1 AND p.punch_type IN ('0','4')
   );
   INSERT INTO hr_schema_marks(name) VALUES('final-unmatched-out-present-v2');
  END IF;
 END IF;
END $$;

-- Owner, 5 Dec 2026 (hard rule, "Single-Punch Attendance and Salary Treatment"): a single punch on a date of
-- November 2026 is Present, a full paid day. New calculations apply it in dat-rules.mjs (singlePunchDay). Correct the
-- locked Final Report rows of November once: a row the biometric rules had rated MP whose raw punches of that date are
-- one press (every punch within 5 minutes). bio_status keeps MP and the remark says why, so the change stays traceable.
-- A locked day this does not reach (stale bio_status, a manual A that won over a single OUT, a second machine ID) is
-- repaired by Final Report › Refresh locked days, which applies the same rule from the full calculation.
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM hr_schema_marks WHERE name='final-single-punch-present-nov-2026') THEN
  PERFORM pg_advisory_xact_lock(hashtext('hr-final-single-punch-present-nov-2026'));
  IF NOT EXISTS (SELECT 1 FROM hr_schema_marks WHERE name='final-single-punch-present-nov-2026') THEN
   UPDATE hr_dat_final f SET status='P',remark=concat_ws(' · ',nullif(f.remark,''),'Single punch counted present (hard rule for 1–30 Nov 2026) (was '||f.status||')')
   WHERE f.day BETWEEN DATE '2026-11-01' AND DATE '2026-11-30' AND f.status IN ('A','MP') AND f.bio_status='MP' AND coalesce((
    SELECT count(*)>0 AND max(p.punched_at)-min(p.punched_at)<=interval '5 minutes'
    FROM hr_dat_punches p JOIN hr_dat_machines m ON m.machine_key=p.device_serial
    WHERE m.site_id=f.site_id AND p.biometric_id=f.person_key
      AND p.punched_at>=f.day AND p.punched_at<f.day+1
   ),false);
   INSERT INTO hr_schema_marks(name) VALUES('final-single-punch-present-nov-2026');
  END IF;
 END IF;
END $$;

-- C-Off (comp-off.mjs, owner 2 Dec 2026): one line per C-off form. A weekly off worked earns the C-off (read from the
-- attendance, never stored); the form takes it on a working day within 60 days. Approved lines are C / HC in the register.
-- Never part of the purge above.
CREATE TABLE IF NOT EXISTS hr_comp_offs(
 id uuid PRIMARY KEY,
 employee_number text NOT NULL,
 employee_code text NOT NULL DEFAULT '',
 name text NOT NULL DEFAULT '',
 site_id uuid,
 site text NOT NULL DEFAULT '',
 site_code text NOT NULL DEFAULT '',
 designation text NOT NULL DEFAULT '',
 department text NOT NULL DEFAULT '',
 worked_day date NOT NULL,
 off_day date NOT NULL,
 part numeric(2,1) NOT NULL CHECK(part IN (0.5,1)),
 work_done text NOT NULL,
 no_overtime boolean NOT NULL DEFAULT true,
 status text NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','APPROVED','REJECTED','CANCELLED')),
 requested_by text NOT NULL,
 requested_at timestamptz NOT NULL DEFAULT now(),
 decided_by text,
 decided_at timestamptz,
 decision_note text NOT NULL DEFAULT '',
 CHECK(off_day>worked_day AND off_day<=worked_day+60)
);
CREATE UNIQUE INDEX IF NOT EXISTS hr_comp_offs_one_a_day ON hr_comp_offs(employee_number,off_day) WHERE status IN ('PENDING','APPROVED');
CREATE INDEX IF NOT EXISTS hr_comp_offs_person ON hr_comp_offs(employee_number,worked_day);
CREATE INDEX IF NOT EXISTS hr_comp_offs_site ON hr_comp_offs(site_id,status,requested_at DESC);
CREATE INDEX IF NOT EXISTS hr_comp_offs_days ON hr_comp_offs(off_day) WHERE status='APPROVED';

-- Talent Pool and Fit Analyzer (owner, 15 Dec 2026: "Build it as shown", talent-pool.mjs). Walk-ins and referrals Site HR
-- adds (trial candidates and employees who left are read live, never copied), openings, shortlist / not-suitable marks
-- and the one set of fit weights. Never in the purge: lines are removed or closed with a reason, never deleted.
CREATE TABLE IF NOT EXISTS hr_talent_people(
 id uuid PRIMARY KEY, aadhaar text NOT NULL, name text NOT NULL, mobile text NOT NULL DEFAULT '', dob date,
 home text NOT NULL DEFAULT '', near_sites text[] NOT NULL DEFAULT '{}', source text NOT NULL CHECK(source IN ('walkin','referral')),
 referred_by text NOT NULL DEFAULT '', post text NOT NULL DEFAULT '', jobs text[] NOT NULL DEFAULT '{}', years numeric(4,1),
 licence_classes text[] NOT NULL DEFAULT '{}', licence_no text NOT NULL DEFAULT '', licence_till date, docs jsonb NOT NULL DEFAULT '{}',
 remarks text NOT NULL DEFAULT '', site_id uuid, site text NOT NULL DEFAULT '',
 added_by text NOT NULL, added_at timestamptz NOT NULL DEFAULT now(),
 removed_by text, removed_at timestamptz, remove_reason text
);
CREATE UNIQUE INDEX IF NOT EXISTS hr_talent_people_aadhaar ON hr_talent_people(aadhaar) WHERE removed_at IS NULL;
CREATE INDEX IF NOT EXISTS hr_talent_people_site ON hr_talent_people(site_id) WHERE removed_at IS NULL;
CREATE SEQUENCE IF NOT EXISTS hr_talent_opening_no;
CREATE TABLE IF NOT EXISTS hr_talent_openings(
 id uuid PRIMARY KEY, code text NOT NULL UNIQUE, site_id uuid NOT NULL, site text NOT NULL, job text NOT NULL, post text NOT NULL,
 licence text NOT NULL, min_years integer NOT NULL CHECK(min_years BETWEEN 0 AND 40), posts integer NOT NULL CHECK(posts BETWEEN 1 AND 500),
 salary_type text NOT NULL DEFAULT '', prefer_local boolean NOT NULL DEFAULT true, remarks text NOT NULL DEFAULT '',
 added_by text NOT NULL, added_at timestamptz NOT NULL DEFAULT now(),
 closed_by text, closed_at timestamptz, close_reason text
);
CREATE INDEX IF NOT EXISTS hr_talent_openings_site ON hr_talent_openings(site_id) WHERE closed_at IS NULL;
CREATE TABLE IF NOT EXISTS hr_talent_marks(
 id uuid PRIMARY KEY, person_key text NOT NULL, person_name text NOT NULL DEFAULT '', opening_id uuid REFERENCES hr_talent_openings(id),
 mark text NOT NULL CHECK(mark IN ('SHORTLIST','NOT_SUITABLE')), reason text NOT NULL DEFAULT '', site_id uuid,
 added_by text NOT NULL, added_at timestamptz NOT NULL DEFAULT now(), removed_by text, removed_at timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS hr_talent_marks_shortlist ON hr_talent_marks(person_key,opening_id) WHERE mark='SHORTLIST' AND removed_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS hr_talent_marks_unsuitable ON hr_talent_marks(person_key) WHERE mark='NOT_SUITABLE' AND removed_at IS NULL;
CREATE TABLE IF NOT EXISTS hr_talent_rules(
 id smallint PRIMARY KEY CHECK(id=1), weights jsonb NOT NULL, version integer NOT NULL DEFAULT 1,
 updated_by text NOT NULL DEFAULT '', updated_at timestamptz NOT NULL DEFAULT now()
);

-- Payroll Management › Gratuity (gratuity.mjs, owner 23 Dec 2026): one claim per person, Office HR → RHR → Director;
-- the nomination (Form F) of each employee number. Never in the purge.
CREATE SEQUENCE IF NOT EXISTS hr_gratuity_claim_no;
CREATE TABLE IF NOT EXISTS hr_gratuity_claims(
 id uuid PRIMARY KEY, claim_no integer NOT NULL DEFAULT nextval('hr_gratuity_claim_no'), employee_number text NOT NULL, employee_id text NOT NULL,
 name text NOT NULL DEFAULT '', site_id uuid, site text NOT NULL DEFAULT '', department text NOT NULL DEFAULT '', designation text NOT NULL DEFAULT '',
 scheme text NOT NULL DEFAULT '', joining_date date NOT NULL, last_day date NOT NULL, reason text NOT NULL, break_days integer NOT NULL DEFAULT 0,
 basic numeric(12,2) NOT NULL CHECK(basic>0), basic_worked numeric(12,2) NOT NULL DEFAULT 0, basic_note text NOT NULL DEFAULT '', basic_reason text NOT NULL DEFAULT '',
 years integer NOT NULL, service text NOT NULL, worked numeric(12,2) NOT NULL, amount numeric(12,2) NOT NULL CHECK(amount>=0),
 to_check boolean NOT NULL DEFAULT false, forfeited boolean NOT NULL DEFAULT false, payee text NOT NULL, remarks text NOT NULL DEFAULT '',
 status text NOT NULL, approval jsonb, added_by text NOT NULL, added_at timestamptz NOT NULL DEFAULT now(), sent_at timestamptz,
 paid_at timestamptz, paid_on date, paid_ref text, paid_by text, cancelled_by text, cancelled_at timestamptz, cancel_reason text, reminded_at timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS hr_gratuity_claims_open ON hr_gratuity_claims(employee_number) WHERE status NOT IN ('REJECTED','CANCELLED');
CREATE INDEX IF NOT EXISTS hr_gratuity_claims_person ON hr_gratuity_claims(employee_number,added_at);
CREATE INDEX IF NOT EXISTS hr_gratuity_claims_site ON hr_gratuity_claims(site_id,status);
CREATE TABLE IF NOT EXISTS hr_gratuity_nominations(
 employee_number text PRIMARY KEY, employee_id text NOT NULL DEFAULT '', name text NOT NULL DEFAULT '', site_id uuid, site text NOT NULL DEFAULT '',
 nominees jsonb NOT NULL, witness1 text NOT NULL DEFAULT '', witness2 text NOT NULL DEFAULT '', nominated_on date,
 saved_by text NOT NULL, saved_at timestamptz NOT NULL DEFAULT now(), version integer NOT NULL DEFAULT 1
);

-- Employee Master › Probation Evaluation (probation.mjs, owner 23 Dec 2026): one form per evaluation; DRAFT → OPEN
-- (submitted) → CLOSED (verified by HR). One evaluation not closed per employee number. Never in the purge.
CREATE SEQUENCE IF NOT EXISTS hr_probation_form_no;
CREATE TABLE IF NOT EXISTS hr_probation_evaluations(
 id uuid PRIMARY KEY, form_no integer NOT NULL DEFAULT nextval('hr_probation_form_no'), employee_number text NOT NULL, employee_id text NOT NULL,
 name text NOT NULL DEFAULT '', site_id uuid, site text NOT NULL DEFAULT '', department text NOT NULL DEFAULT '', designation text NOT NULL DEFAULT '',
 status text NOT NULL DEFAULT 'DRAFT' CHECK(status IN ('DRAFT','OPEN','CLOSED')), fields jsonb NOT NULL DEFAULT '{}'::jsonb,
 total_score integer NOT NULL DEFAULT 0, recommendation text NOT NULL DEFAULT '', final_decision text NOT NULL DEFAULT '', final_status text NOT NULL DEFAULT '',
 due_date date, effective_date date, extended_upto date,
 added_by text NOT NULL DEFAULT '', added_at timestamptz NOT NULL DEFAULT now(), saved_by text NOT NULL DEFAULT '', saved_at timestamptz NOT NULL DEFAULT now(),
 submitted_by text, submitted_at timestamptz, version integer NOT NULL DEFAULT 1
);
CREATE UNIQUE INDEX IF NOT EXISTS hr_probation_evaluations_open ON hr_probation_evaluations(employee_number) WHERE status<>'CLOSED';
CREATE INDEX IF NOT EXISTS hr_probation_evaluations_person ON hr_probation_evaluations(employee_number,added_at);
CREATE INDEX IF NOT EXISTS hr_probation_evaluations_site ON hr_probation_evaluations(site_id,saved_at);
-- Approval route (owner 23 Dec 2026): the route, who submitted it and the trail of decisions, kept on the evaluation.
ALTER TABLE hr_probation_evaluations ADD COLUMN IF NOT EXISTS approval jsonb;
ALTER TABLE hr_probation_evaluations ADD COLUMN IF NOT EXISTS site_code text NOT NULL DEFAULT '';
-- Reminders (owner 23 Dec 2026): when the last reminder of a waiting evaluation went, and how many.
ALTER TABLE hr_probation_evaluations ADD COLUMN IF NOT EXISTS reminded_at timestamptz;
ALTER TABLE hr_probation_evaluations ADD COLUMN IF NOT EXISTS reminders integer NOT NULL DEFAULT 0;
-- Escalation (owner 23 Dec 2026): when the Regional HR was told that the evaluation has waited 3 days.
ALTER TABLE hr_probation_evaluations ADD COLUMN IF NOT EXISTS escalated_at timestamptz;
-- Escalation to the Directors (owner 23 Dec 2026): when they were told that the evaluation has waited 7 days.
ALTER TABLE hr_probation_evaluations ADD COLUMN IF NOT EXISTS escalated_directors_at timestamptz;
-- Payroll Management › Salary Headcount Reconciliation (salary-reconciliation.mjs, owner 30 Dec 2026): one line a site and month.
-- lines: the differences as last worked out; answers: the Site HR's reasons; snapshot: the lines as sent to the RHR. Never in a purge.
CREATE TABLE IF NOT EXISTS hr_salary_recon(
  site_code text NOT NULL, month text NOT NULL, status text NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','SENT','PASSED')),
  lines jsonb NOT NULL DEFAULT '[]', base jsonb NOT NULL DEFAULT '{}', answers jsonb NOT NULL DEFAULT '{}', summary jsonb, snapshot jsonb, computed_at timestamptz,
  sent_by text, sent_at timestamptz, passed_by text, passed_at timestamptz, back_by text, back_at timestamptz, back_reason text,
  PRIMARY KEY(site_code,month));
-- Employee Master › Employee Separation (separation.mjs, owner 30 Dec 2026): Site HR → PM → Office HR → Regional HR → Director, then the
-- exit checklist and F&F; the employee is LEFT once the F&F is done. One open separation a person. Never in a purge.
CREATE SEQUENCE IF NOT EXISTS hr_separation_no;
CREATE TABLE IF NOT EXISTS hr_separations(
 id uuid PRIMARY KEY, sep_no integer NOT NULL DEFAULT nextval('hr_separation_no'), employee_number text NOT NULL, employee_id text NOT NULL,
 name text NOT NULL DEFAULT '', site_id uuid, site_code text NOT NULL DEFAULT '', site text NOT NULL DEFAULT '', department text NOT NULL DEFAULT '',
 designation text NOT NULL DEFAULT '', joining_date text NOT NULL DEFAULT '',
 status text NOT NULL DEFAULT 'DRAFT' CHECK(status IN ('DRAFT','PENDING','RETURNED','APPROVED','CLOSED','REJECTED','CANCELLED')),
 form jsonb NOT NULL DEFAULT '{}', exit jsonb NOT NULL DEFAULT '{}', steps jsonb NOT NULL DEFAULT '[]', step integer NOT NULL DEFAULT 0,
 trail jsonb NOT NULL DEFAULT '[]', before jsonb, exit_date date, settlement jsonb,
 added_by text NOT NULL, added_at timestamptz NOT NULL DEFAULT now(), raised_by text NOT NULL DEFAULT '', saved_at timestamptz NOT NULL DEFAULT now(),
 closed_by text, closed_at timestamptz, version integer NOT NULL DEFAULT 1
);
CREATE UNIQUE INDEX IF NOT EXISTS hr_separations_open ON hr_separations(employee_number) WHERE status IN ('DRAFT','PENDING','RETURNED','APPROVED');
CREATE INDEX IF NOT EXISTS hr_separations_person ON hr_separations(employee_number,added_at);
CREATE INDEX IF NOT EXISTS hr_separations_site ON hr_separations(site_id,saved_at);
-- Employee Master › Official Correspondence (letters.mjs, owner 2 Jan 2027): every letter issued, one by one or in bulk, and the drafts
-- bulk prepares. summary: the facts of the letter; details: the form as filled; html: both copies as printed. Never deleted, never in a purge.
CREATE SEQUENCE IF NOT EXISTS hr_letter_batch_no;
CREATE TABLE IF NOT EXISTS hr_letters(
 id uuid PRIMARY KEY, ref text NOT NULL DEFAULT '', batch text NOT NULL DEFAULT '', employee_number text NOT NULL, employee_id text NOT NULL,
 name text NOT NULL DEFAULT '', site_id uuid, site text NOT NULL DEFAULT '', designation text NOT NULL DEFAULT '', department text NOT NULL DEFAULT '',
 type text NOT NULL, letter_date date NOT NULL, status text NOT NULL CHECK(status IN ('DRAFT','ISSUED','WITHDRAWN','DISCARDED')),
 summary jsonb NOT NULL DEFAULT '{}', details jsonb NOT NULL DEFAULT '{}', html jsonb NOT NULL DEFAULT '{}',
 reply_status text NOT NULL DEFAULT '', reply_date date, reply_by text NOT NULL DEFAULT '',
 withdrawn_by text NOT NULL DEFAULT '', withdrawn_on date, withdraw_reason text NOT NULL DEFAULT '', emails jsonb NOT NULL DEFAULT '[]',
 import_key text, issued_by text NOT NULL, issued_at timestamptz NOT NULL DEFAULT now(), added_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS hr_letters_ref ON hr_letters(ref) WHERE import_key IS NULL AND status IN ('ISSUED','WITHDRAWN');
CREATE UNIQUE INDEX IF NOT EXISTS hr_letters_import ON hr_letters(import_key) WHERE import_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS hr_letters_person ON hr_letters(employee_number,letter_date);
CREATE INDEX IF NOT EXISTS hr_letters_batch ON hr_letters(batch) WHERE batch<>'';
