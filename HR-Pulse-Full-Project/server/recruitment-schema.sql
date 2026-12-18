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
-- Question Library (question-library.mjs, owner 15 Dec 2026: "yes as recommended, build it in HR Pulse"): the profile and
-- the Written test, Technical round and HR round questions of every designation, and the common HR round (key
-- '*|common hr round'). Seeded from question-library-seed.json at every start for designations not in it yet; a change
-- made in HR Pulse is never overwritten. Never put it in a purge.
CREATE TABLE IF NOT EXISTS hr_question_library(
 key text PRIMARY KEY, department text NOT NULL, designation text NOT NULL, level text NOT NULL DEFAULT 'worker',
 track text NOT NULL DEFAULT 'staff', hindi boolean NOT NULL DEFAULT false, profile jsonb NOT NULL DEFAULT '{}',
 questions jsonb NOT NULL DEFAULT '[]', pass jsonb NOT NULL DEFAULT '{"W":60,"T":60,"H":50}',
 status text NOT NULL DEFAULT 'DRAFT' CHECK(status IN ('DRAFT','CHECKED')), checked_by text NOT NULL DEFAULT '', checked_at timestamptz,
 history jsonb NOT NULL DEFAULT '[]', updated_by text NOT NULL DEFAULT 'seed', updated_at timestamptz NOT NULL DEFAULT now(),
 version integer NOT NULL DEFAULT 1
);
-- The department heads HR names: each may change and check the questions of that department.
CREATE TABLE IF NOT EXISTS hr_question_library_heads(
 department text NOT NULL, login text NOT NULL, added_by text NOT NULL, added_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(department,login)
);
-- The paper of each round of an opening, fixed the first time it is opened (the same paper for every candidate), and
-- each candidate's marks by round.
ALTER TABLE hr_recruitment_openings ADD COLUMN IF NOT EXISTS papers jsonb NOT NULL DEFAULT '{}';
ALTER TABLE hr_recruitment_candidates ADD COLUMN IF NOT EXISTS scores jsonb NOT NULL DEFAULT '{}';
