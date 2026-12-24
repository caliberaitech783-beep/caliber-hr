-- User Access (owner, 18 Dec 2026, user-access.mjs): which menu and sub menu each HR login sees, and whether it only
-- views or also edits. A login with no line in hr_user_access keeps what it had before (every menu).
-- Never put these tables in a purge.
CREATE TABLE IF NOT EXISTS hr_user_access_roles(
 name text PRIMARY KEY, description text NOT NULL DEFAULT '', access jsonb NOT NULL DEFAULT '{}',
 version integer NOT NULL DEFAULT 1, updated_by text NOT NULL DEFAULT '', updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS hr_user_access(
 actor text PRIMARY KEY, role text NOT NULL DEFAULT '', access jsonb NOT NULL DEFAULT '{}',
 version integer NOT NULL DEFAULT 1, updated_by text NOT NULL DEFAULT '', updated_at timestamptz NOT NULL DEFAULT now()
);
-- When each HR login was first seen: a login first seen after "new logins need a role" was switched on gets nothing
-- until it is given a role.
CREATE TABLE IF NOT EXISTS hr_user_access_logins(
 actor text PRIMARY KEY, first_seen timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS hr_user_access_settings(
 id boolean PRIMARY KEY DEFAULT true CHECK (id), new_from timestamptz, telegram boolean NOT NULL DEFAULT true,
 seeded boolean NOT NULL DEFAULT false, updated_by text NOT NULL DEFAULT '', updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO hr_user_access_settings(id) VALUES(true) ON CONFLICT DO NOTHING;
-- Locations (owner, 18 Dec 2026: "Yes, replace Pulse"): sites holds the Site Master codes this login works on in HR Pulse
-- (NULL = as in Pulse). menus false = only the locations are set here and the menus stay as before.
ALTER TABLE hr_user_access ADD COLUMN IF NOT EXISTS sites text[];
ALTER TABLE hr_user_access ADD COLUMN IF NOT EXISTS menus boolean NOT NULL DEFAULT true;
-- Login types (owner, 24 Dec 2026, login-types.mjs): kind is the type given here ('' = as Pulse gives: employee, pm,
-- trainer or hr). pulse_kind is what Pulse makes of the login, noted at its sign-in.
ALTER TABLE hr_user_access ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT '';
ALTER TABLE hr_user_access_logins ADD COLUMN IF NOT EXISTS pulse_kind text NOT NULL DEFAULT '';
