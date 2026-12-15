-- Recruitment Management (owner, 15 Dec 2026: "build it and deploy it", after the clickable preview and the process
-- documentation). One line per opening (manpower requisition) and one per candidate of an opening (recruitment.mjs).
-- Openings and candidates are never deleted: rejected, closed and talent-pool lines stay. Never put them in a purge.
CREATE TABLE IF NOT EXISTS hr_recruitment_openings(
 id uuid PRIMARY KEY, number text NOT NULL UNIQUE,
 site_id uuid, site text NOT NULL DEFAULT '', site_code text NOT NULL DEFAULT '', employee_group text NOT NULL DEFAULT '',
 department text NOT NULL DEFAULT '', designation text NOT NULL, track text NOT NULL CHECK(track IN ('staff','driver')),
 posts integer NOT NULL CHECK(posts BETWEEN 1 AND 500), reason text NOT NULL DEFAULT '', replacing text NOT NULL DEFAULT '',
 need_by date, scheme text NOT NULL DEFAULT '', salary text NOT NULL DEFAULT '', qualification text NOT NULL DEFAULT '',
 experience text NOT NULL DEFAULT '', work text NOT NULL DEFAULT '', rounds jsonb NOT NULL DEFAULT '[]',
 steps jsonb NOT NULL DEFAULT '[]', stage integer NOT NULL DEFAULT 0,
 status text NOT NULL CHECK(status IN ('PENDING','REJECTED','APPROVED','OPEN','CLOSED')),
 channels jsonb NOT NULL DEFAULT '[]', kept_open text NOT NULL DEFAULT '', history jsonb NOT NULL DEFAULT '[]',
 created_by text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 version integer NOT NULL DEFAULT 1
);
CREATE INDEX IF NOT EXISTS hr_recruitment_openings_site ON hr_recruitment_openings(site_id,status);
CREATE TABLE IF NOT EXISTS hr_recruitment_candidates(
 id uuid PRIMARY KEY, opening_id uuid NOT NULL REFERENCES hr_recruitment_openings(id),
 name text NOT NULL, mobile text NOT NULL, email text NOT NULL DEFAULT '', place text NOT NULL DEFAULT '',
 experience text NOT NULL DEFAULT '', expected_salary text NOT NULL DEFAULT '', licence text NOT NULL DEFAULT '',
 source text NOT NULL DEFAULT '', stage text NOT NULL, tf_number text NOT NULL DEFAULT '', offer jsonb,
 rejected text NOT NULL DEFAULT '', pool boolean NOT NULL DEFAULT false, joining_sent_at timestamptz,
 history jsonb NOT NULL DEFAULT '[]', added_by text NOT NULL, added_at timestamptz NOT NULL DEFAULT now(),
 version integer NOT NULL DEFAULT 1
);
-- The Technical round (HOD) of a candidate: who passes it, how many times it was asked, the result (15 Dec 2026).
ALTER TABLE hr_recruitment_candidates ADD COLUMN IF NOT EXISTS interview jsonb;
CREATE INDEX IF NOT EXISTS hr_recruitment_candidates_opening ON hr_recruitment_candidates(opening_id);
CREATE UNIQUE INDEX IF NOT EXISTS hr_recruitment_candidates_mobile ON hr_recruitment_candidates(opening_id,mobile);
