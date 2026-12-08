import postgres from "postgres";

type Sql = ReturnType<typeof postgres>;

const globalForDb = globalThis as unknown as { __sql?: Sql; __schemaReady?: Promise<void> };

export function getSql(): Sql {
  if (!globalForDb.__sql) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL n'est pas défini");
    const local = /localhost|127\.0\.0\.1/.test(url);
    globalForDb.__sql = postgres(url, {
      ssl: local ? false : "require",
      max: 3,
      idle_timeout: 20,
      onnotice: () => {},
      prepare: false, // compatible avec les poolers (Neon, Supabase, PgBouncer)
    });
  }
  return globalForDb.__sql;
}

export const SCHEMA = /* sql */ `
CREATE TABLE IF NOT EXISTS campaigns (
  id              SERIAL PRIMARY KEY,
  name            TEXT NOT NULL,
  keywords        TEXT[] NOT NULL,
  location_name   TEXT,
  location_code   INTEGER,
  language_code   TEXT NOT NULL DEFAULT 'fr',
  depth           INTEGER NOT NULL DEFAULT 10,
  employment_type TEXT[] NOT NULL DEFAULT '{}',
  location_radius INTEGER,
  priority        INTEGER NOT NULL DEFAULT 1,
  schedule        TEXT NOT NULL DEFAULT 'manual',
  active          BOOLEAN NOT NULL DEFAULT TRUE,
  last_run_at     TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS runs (
  id            SERIAL PRIMARY KEY,
  campaign_id   INTEGER REFERENCES campaigns(id) ON DELETE SET NULL,
  triggered_by  TEXT NOT NULL,
  status        TEXT NOT NULL DEFAULT 'pending',
  tasks_count   INTEGER NOT NULL DEFAULT 0,
  cost          NUMERIC(12,6) NOT NULL DEFAULT 0,
  error         TEXT,
  gcs_uri       TEXT,
  started_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at   TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS tasks (
  id             TEXT PRIMARY KEY,
  run_id         INTEGER REFERENCES runs(id) ON DELETE CASCADE,
  campaign_id    INTEGER REFERENCES campaigns(id) ON DELETE SET NULL,
  keyword        TEXT NOT NULL,
  status         TEXT NOT NULL DEFAULT 'pending',
  status_code    INTEGER,
  status_message TEXT,
  cost           NUMERIC(12,6) NOT NULL DEFAULT 0,
  items_count    INTEGER NOT NULL DEFAULT 0,
  gcs_uri        TEXT,
  attempts       INTEGER NOT NULL DEFAULT 0,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at   TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS tasks_status_idx ON tasks(status);

CREATE TABLE IF NOT EXISTS jobs (
  job_id             TEXT PRIMARY KEY,
  title              TEXT,
  employer_name      TEXT,
  employer_url       TEXT,
  employer_image_url TEXT,
  location           TEXT,
  source_name        TEXT,
  source_url         TEXT,
  salary             TEXT,
  contract_type      TEXT,
  time_ago           TEXT,
  posted_at          TIMESTAMPTZ,
  keyword            TEXT,
  campaign_id        INTEGER REFERENCES campaigns(id) ON DELETE SET NULL,
  last_task_id       TEXT,
  seen_count         INTEGER NOT NULL DEFAULT 1,
  first_seen_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  raw                JSONB
);
CREATE INDEX IF NOT EXISTS jobs_first_seen_idx ON jobs(first_seen_at);
CREATE INDEX IF NOT EXISTS jobs_campaign_idx ON jobs(campaign_id);
`;

export function ensureSchema(): Promise<void> {
  if (!globalForDb.__schemaReady) {
    globalForDb.__schemaReady = getSql()
      .unsafe(SCHEMA)
      .then(() => undefined)
      .catch((e) => {
        globalForDb.__schemaReady = undefined;
        throw e;
      });
  }
  return globalForDb.__schemaReady;
}

export async function db(): Promise<Sql> {
  await ensureSchema();
  return getSql();
}
