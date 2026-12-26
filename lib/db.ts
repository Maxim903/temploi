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

ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS country_code TEXT;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS items_uri TEXT;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS bq_rows INTEGER NOT NULL DEFAULT 0;

-- Base de parcours (une seule ligne, id = 1) : matière première de l'agent CV / lettre
CREATE TABLE IF NOT EXISTS profile (
  id         INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  data       JSONB NOT NULL DEFAULT '{}',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Contenu complet des offres, récupéré par l'agent (page source, puis recherche web)
CREATE TABLE IF NOT EXISTS offer_contents (
  job_id        TEXT PRIMARY KEY,
  status        TEXT NOT NULL DEFAULT 'pending',
  title         TEXT,
  employer_name TEXT,
  location      TEXT,
  country_code  TEXT,
  source_url    TEXT,
  fetched_url   TEXT,
  method        TEXT,
  language      TEXT,
  domain        TEXT,
  seniority     TEXT,
  content       TEXT,
  data          JSONB,
  error         TEXT,
  input_tokens  INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  fetched_at    TIMESTAMPTZ,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS offer_contents_domain_idx ON offer_contents(domain);

-- Analyse de l'offre face au parcours (exigences, arguments, mots-clés ATS, pitch, entretien)
CREATE TABLE IF NOT EXISTS offer_analyses (
  job_id        TEXT PRIMARY KEY,
  data          JSONB NOT NULL,
  match_score   INTEGER NOT NULL DEFAULT 0,
  model         TEXT,
  input_tokens  INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- CV + lettre de motivation générés pour une offre (dernière version)
CREATE TABLE IF NOT EXISTS applications (
  job_id        TEXT PRIMARY KEY,
  status        TEXT NOT NULL DEFAULT 'pending',
  options       JSONB NOT NULL DEFAULT '{}',
  doc           JSONB,
  model         TEXT,
  error         TEXT,
  input_tokens  INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Recherches d'offres : par compétences ou par intitulé de poste visé
CREATE TABLE IF NOT EXISTS searches (
  id            SERIAL PRIMARY KEY,
  mode          TEXT NOT NULL,
  terms         TEXT[] NOT NULL,
  country_code  TEXT NOT NULL,
  location_name TEXT,
  language_code TEXT NOT NULL,
  plan          JSONB NOT NULL,
  campaign_id   INTEGER REFERENCES campaigns(id) ON DELETE SET NULL,
  model         TEXT,
  input_tokens  INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Liste d'attente de la page publique
CREATE TABLE IF NOT EXISTS waitlist (
  id           SERIAL PRIMARY KEY,
  email        TEXT NOT NULL UNIQUE,
  country_code TEXT,
  job          TEXT,
  budget       TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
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
