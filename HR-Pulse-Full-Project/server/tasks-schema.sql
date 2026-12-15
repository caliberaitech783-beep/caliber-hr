-- Task Management (owner, 15 Dec 2026: "Yes, build it", after docs/Task-Management-Preview.html). Work given to one
-- person, followed until the person who gave it closes it (tasks.mjs). Tasks, their files and the list of HR logins
-- are never deleted: a cancelled task keeps its line. Never put these tables in a purge.
CREATE TABLE IF NOT EXISTS hr_task_people(
 actor text PRIMARY KEY, name text NOT NULL DEFAULT '', role text NOT NULL DEFAULT '',
 scope text NOT NULL DEFAULT 'none', sites text[] NOT NULL DEFAULT '{}', seen_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS hr_tasks(
 id uuid PRIMARY KEY, number text NOT NULL UNIQUE,
 title text NOT NULL, details text NOT NULL DEFAULT '', category text NOT NULL,
 site_id uuid, site text NOT NULL DEFAULT '', site_code text NOT NULL DEFAULT '',
 assignee text NOT NULL, given_by text NOT NULL,
 due date NOT NULL, first_due date NOT NULL, priority text NOT NULL CHECK(priority IN ('High','Medium','Low')),
 status text NOT NULL CHECK(status IN ('TODO','DOING','WAITING','REVIEW','DONE','CANCELLED')),
 waiting_on text NOT NULL DEFAULT '', steps jsonb NOT NULL DEFAULT '[]', employees jsonb NOT NULL DEFAULT '[]',
 proof_needed boolean NOT NULL DEFAULT false, check_needed boolean NOT NULL DEFAULT true,
 repeat text NOT NULL DEFAULT '' CHECK(repeat IN ('','MONTH','QUARTER','YEAR')), series uuid, next_made boolean NOT NULL DEFAULT false,
 source text NOT NULL DEFAULT 'manual', submitted_on date, done_on date, done_by text NOT NULL DEFAULT '',
 updates jsonb NOT NULL DEFAULT '[]', last_update_at timestamptz NOT NULL DEFAULT now(),
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), version integer NOT NULL DEFAULT 1
);
CREATE INDEX IF NOT EXISTS hr_tasks_assignee ON hr_tasks(assignee,status);
CREATE INDEX IF NOT EXISTS hr_tasks_given_by ON hr_tasks(given_by,status);
CREATE INDEX IF NOT EXISTS hr_tasks_open_due ON hr_tasks(due) WHERE status NOT IN ('DONE','CANCELLED');
CREATE TABLE IF NOT EXISTS hr_task_files(
 id uuid PRIMARY KEY, task_id uuid NOT NULL REFERENCES hr_tasks(id), name text NOT NULL, type text NOT NULL,
 size integer NOT NULL, data bytea NOT NULL, added_by text NOT NULL, added_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS hr_task_files_task ON hr_task_files(task_id);
CREATE TABLE IF NOT EXISTS hr_task_reminders(key text PRIMARY KEY, sent_at timestamptz NOT NULL DEFAULT now());
