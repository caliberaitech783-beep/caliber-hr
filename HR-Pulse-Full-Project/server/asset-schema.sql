CREATE TABLE IF NOT EXISTS hr_asset_categories(id uuid PRIMARY KEY,name text NOT NULL UNIQUE,prefix text NOT NULL UNIQUE,data jsonb NOT NULL,updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS hr_asset_counters(prefix text PRIMARY KEY,value bigint NOT NULL);
CREATE TABLE IF NOT EXISTS hr_asset_lookups(id uuid PRIMARY KEY,kind text NOT NULL CHECK(kind IN ('vendor','condition')),name text NOT NULL,UNIQUE(kind,name));
CREATE TABLE IF NOT EXISTS hr_asset_register(id uuid PRIMARY KEY,tag text NOT NULL UNIQUE,category_id uuid NOT NULL REFERENCES hr_asset_categories(id),serial text,site_id uuid NOT NULL REFERENCES hr_records(id),employee_id uuid REFERENCES hr_records(id),status text NOT NULL CHECK(status IN ('Available','Assigned','Under Repair','Lost','Disposed')),data jsonb NOT NULL,version integer NOT NULL DEFAULT 1,created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),CHECK((status='Assigned')=(employee_id IS NOT NULL)));
CREATE UNIQUE INDEX IF NOT EXISTS hr_asset_serial_unique ON hr_asset_register(lower(serial)) WHERE serial IS NOT NULL;
CREATE INDEX IF NOT EXISTS hr_asset_employee ON hr_asset_register(employee_id);
CREATE TABLE IF NOT EXISTS hr_asset_movements(id uuid PRIMARY KEY,asset_id uuid NOT NULL REFERENCES hr_asset_register(id),action text NOT NULL,actor text NOT NULL,occurred_at timestamptz NOT NULL DEFAULT now(),data jsonb NOT NULL);
CREATE OR REPLACE FUNCTION hr_asset_history_immutable() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Asset history is append-only'; END $$;
DROP TRIGGER IF EXISTS hr_asset_history_guard ON hr_asset_movements;
CREATE TRIGGER hr_asset_history_guard BEFORE UPDATE OR DELETE ON hr_asset_movements FOR EACH ROW EXECUTE FUNCTION hr_asset_history_immutable();
CREATE TABLE IF NOT EXISTS hr_asset_reminders(day date NOT NULL,asset_id uuid NOT NULL REFERENCES hr_asset_register(id),kind text NOT NULL,data jsonb NOT NULL,PRIMARY KEY(day,asset_id,kind));
CREATE TABLE IF NOT EXISTS hr_asset_settings(id integer PRIMARY KEY CHECK(id=1),block_fnf boolean NOT NULL DEFAULT true);
INSERT INTO hr_asset_settings(id) VALUES(1) ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS hr_asset_fnf_checks(id uuid PRIMARY KEY,employee_id uuid NOT NULL REFERENCES hr_records(id),actor text NOT NULL,checked_at timestamptz NOT NULL DEFAULT now(),data jsonb NOT NULL);
-- Assets with any Employee Master employee (owner, 15 Dec 2026: "mujhe user ko laptop, desktop ya mobile dena hai ...
-- ye sabhi asset details employee master me chahiye"). The holder is the Employee ID's number (CMPL = CMLL = leading
-- zeros), as Employee Master lists one line per number; employee_id stays set when the person joined through HR Pulse.
ALTER TABLE hr_asset_register ADD COLUMN IF NOT EXISTS holder_number text;
CREATE INDEX IF NOT EXISTS hr_asset_holder ON hr_asset_register(holder_number) WHERE holder_number IS NOT NULL;
ALTER TABLE hr_asset_register DROP CONSTRAINT IF EXISTS hr_asset_register_check;
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='hr_asset_holder_check') THEN
  ALTER TABLE hr_asset_register ADD CONSTRAINT hr_asset_holder_check CHECK((status='Assigned')=(employee_id IS NOT NULL OR holder_number IS NOT NULL));
 END IF;
END $$;
-- Assets chosen on the joining form (owner, 15 Dec 2026: "joining form me bhi asset dene ka step add karo"): one line
-- per employee once their chosen assets were given (or could not be), when the Directors' approval made them Active.
-- Never in a purge.
CREATE TABLE IF NOT EXISTS hr_asset_joining(employee_id uuid PRIMARY KEY REFERENCES hr_records(id),data jsonb NOT NULL,done_at timestamptz NOT NULL DEFAULT now());
-- The employee asset form (owner, 17 Dec 2026: "create a asset form for employee which will help me identify it in
-- details"). The numbers that identify an asset are on the asset (data.ident, unique ones in data.identKeys); the
-- photos of a handover and the signed handover sheet are kept here, one line per file. Never in a purge.
CREATE INDEX IF NOT EXISTS hr_asset_ident_keys ON hr_asset_register USING gin((data->'identKeys'));
CREATE TABLE IF NOT EXISTS hr_asset_files(id uuid PRIMARY KEY,asset_id uuid NOT NULL REFERENCES hr_asset_register(id),handover_id uuid,
 kind text NOT NULL CHECK(kind IN ('photo','signed')),label text NOT NULL DEFAULT '',name text NOT NULL,type text NOT NULL,size integer NOT NULL,
 bytes bytea NOT NULL,created_by text NOT NULL,created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS hr_asset_files_asset ON hr_asset_files(asset_id,handover_id);
