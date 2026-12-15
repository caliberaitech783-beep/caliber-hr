-- Compliance & Statutory (owner, 15 Dec 2026, after the preview docs/Compliance-Preview.html: "Yes, build it";
-- compliance.mjs). Never purge these tables: they are the company's proof of filing.
-- The tasks (Compliance Master). Seeded once by compliance.mjs; a line HR changed is never put back.
CREATE TABLE IF NOT EXISTS hr_compliance_tasks(
 code text PRIMARY KEY,
 name text NOT NULL, law text NOT NULL DEFAULT '', frequency text NOT NULL,
 due_day integer, march_due text NOT NULL DEFAULT '', dues text[] NOT NULL DEFAULT '{}',
 registration text NOT NULL DEFAULT 'NONE', makes text NOT NULL DEFAULT 'NONE',
 rate_note text NOT NULL DEFAULT '', rates jsonb NOT NULL DEFAULT '{}', confirm boolean NOT NULL DEFAULT false,
 prepares text NOT NULL DEFAULT '', checks text NOT NULL DEFAULT '', applies_to text NOT NULL DEFAULT '',
 active boolean NOT NULL DEFAULT true, sort integer NOT NULL DEFAULT 0,
 updated_by text NOT NULL DEFAULT 'HR Pulse', updated_at timestamptz NOT NULL DEFAULT now(), version integer NOT NULL DEFAULT 1
);
-- Licences and registrations: PF / ESIC codes, PT, LWF, TAN, contractor licences, Shops and Establishment.
-- Renewing adds a line (replaces = the old line, which is ended, never removed).
CREATE TABLE IF NOT EXISTS hr_compliance_registrations(
 id uuid PRIMARY KEY, kind text NOT NULL, number text NOT NULL, title text NOT NULL DEFAULT '',
 site_ids uuid[] NOT NULL DEFAULT '{}', issued_by text NOT NULL DEFAULT '', principal text NOT NULL DEFAULT '',
 valid_from date, valid_to date, workers integer,
 file_name text, file_type text, file_data bytea,
 remarks text NOT NULL DEFAULT '', replaces uuid,
 added_by text NOT NULL, added_at timestamptz NOT NULL DEFAULT now(),
 ended_by text, ended_at timestamptz, end_reason text, version integer NOT NULL DEFAULT 1
);
CREATE INDEX IF NOT EXISTS hr_compliance_registrations_kind ON hr_compliance_registrations(kind) WHERE ended_at IS NULL;
-- One filing: a task, the registration it is filed under (none for a company-wide task), a period.
CREATE TABLE IF NOT EXISTS hr_compliance_filings(
 id uuid PRIMARY KEY, task_code text NOT NULL, registration_id uuid, period text NOT NULL, due_date date,
 status text NOT NULL DEFAULT 'OPEN',
 salary_ready jsonb, people_checked_by text, people_checked_at timestamptz, left_out integer,
 file_made_by text, file_made_at timestamptz, figures jsonb,
 reference text, paid_on date, amount numeric(14,2), difference_reason text, interest numeric(14,2),
 file_name text, file_type text, file_data bytea,
 recorded_by text, recorded_at timestamptz,
 checked_by text, checked_at timestamptz, reject_reason text,
 history jsonb NOT NULL DEFAULT '[]', version integer NOT NULL DEFAULT 1,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS hr_compliance_filings_one ON hr_compliance_filings(task_code,coalesce(registration_id,'00000000-0000-0000-0000-000000000000'::uuid),period);
-- Reminders already sent on the CALIBER HR bot (one per key).
CREATE TABLE IF NOT EXISTS hr_compliance_reminders(key text PRIMARY KEY, sent_at timestamptz NOT NULL DEFAULT now());
