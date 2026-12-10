/**
 * Couche analytique BigQuery.
 *
 *   <projet>.<BQ_DATASET>.sightings   1 ligne = 1 offre vue lors d'une collecte (partition jour sur collected_at)
 *   <projet>.<BQ_DATASET>.v_sightings  vue dédoublonnée (task_id, job_id)
 *   <projet>.<BQ_DATASET>.v_offers     1 ligne par offre : dernier état, 1re/dernière détection, nb de passages
 */
import { BigQuery, type TableField } from "@google-cloud/bigquery";
import { gcpClientOptions } from "./gcp";

let client: BigQuery | null = null;
const g = globalThis as unknown as { __bqReady?: Promise<void> };

export function bigqueryEnabled(): boolean {
  return process.env.BQ_DISABLED !== "1";
}

export function bq(): BigQuery {
  if (!client) client = new BigQuery({ ...gcpClientOptions(), location: location() });
  return client;
}

export function location(): string {
  return process.env.BQ_LOCATION || "US";
}

export function datasetId(): string {
  return process.env.BQ_DATASET || "temploi_google_jobs";
}

/** Référence complète `projet.dataset.objet` (échappée) pour le SQL. */
export function ref(name: string): string {
  const project = gcpClientOptions().projectId;
  if (!project) throw new Error("Projet BigQuery inconnu : définissez BQ_PROJECT_ID (ou project_id dans la clé)");
  return `\`${project}.${datasetId()}.${name}\``;
}

export const SIGHTINGS_SCHEMA: TableField[] = [
  { name: "collected_at", type: "TIMESTAMP", mode: "REQUIRED", description: "Date de collecte (task_get)" },
  { name: "task_id", type: "STRING", mode: "REQUIRED" },
  { name: "run_id", type: "INT64" },
  { name: "campaign_id", type: "INT64" },
  { name: "campaign_name", type: "STRING" },
  { name: "keyword", type: "STRING" },
  { name: "country_code", type: "STRING", description: "Pays ciblé par la recherche (ISO 3166-1 alpha-2)" },
  { name: "location_requested", type: "STRING" },
  { name: "language_code", type: "STRING" },
  { name: "job_id", type: "STRING", mode: "REQUIRED" },
  { name: "rank_group", type: "INT64" },
  { name: "rank_absolute", type: "INT64" },
  { name: "title", type: "STRING" },
  { name: "employer_name", type: "STRING" },
  { name: "employer_url", type: "STRING" },
  { name: "employer_image_url", type: "STRING" },
  { name: "location", type: "STRING" },
  { name: "source_name", type: "STRING" },
  { name: "source_url", type: "STRING" },
  { name: "salary", type: "STRING" },
  { name: "salary_min", type: "FLOAT64" },
  { name: "salary_max", type: "FLOAT64" },
  { name: "salary_period", type: "STRING" },
  { name: "salary_currency", type: "STRING" },
  { name: "salary_annual_min", type: "FLOAT64" },
  { name: "salary_annual_max", type: "FLOAT64" },
  { name: "contract_type", type: "STRING" },
  { name: "time_ago", type: "STRING" },
  { name: "posted_at", type: "TIMESTAMP" },
  { name: "raw_uri", type: "STRING", description: "Réponse brute DataForSEO dans GCS" },
];

export type SightingRow = Record<string, string | number | null>;

export function viewsSql(replace = true): string[] {
  const s = ref("sightings");
  const create = replace ? "CREATE OR REPLACE VIEW" : "CREATE VIEW IF NOT EXISTS";
  return [
    `${create} ${ref("v_sightings")} AS
     SELECT * EXCEPT(rn) FROM (
       SELECT *, ROW_NUMBER() OVER (PARTITION BY task_id, job_id ORDER BY collected_at) AS rn FROM ${s}
     ) WHERE rn = 1`,
    `${create} ${ref("v_offers")} AS
     WITH agg AS (
       SELECT job_id,
         ARRAY_AGG(STRUCT(title, employer_name, employer_url, employer_image_url, location, source_name, source_url,
           salary, salary_annual_min, salary_annual_max, salary_currency, contract_type, time_ago, posted_at,
           keyword, campaign_id, campaign_name, country_code) ORDER BY collected_at DESC LIMIT 1)[OFFSET(0)] AS latest,
         MIN(collected_at) AS first_seen_at,
         MAX(collected_at) AS last_seen_at,
         COUNT(DISTINCT task_id) AS sightings,
         COUNT(DISTINCT DATE(collected_at)) AS days_seen,
         MIN(rank_absolute) AS best_rank,
         ARRAY_AGG(DISTINCT keyword IGNORE NULLS) AS keywords,
         ARRAY_AGG(DISTINCT campaign_id IGNORE NULLS) AS campaign_ids,
         ARRAY_AGG(DISTINCT country_code IGNORE NULLS) AS countries
       FROM ${ref("v_sightings")}
       GROUP BY job_id
     )
     SELECT job_id, latest.*, first_seen_at, last_seen_at, sightings, days_seen, best_rank, keywords, campaign_ids, countries
     FROM agg`,
  ];
}

/** DDL équivalent (dataset + table), pour une création manuelle ou documentée. */
export function setupDdl(): string[] {
  const cols = SIGHTINGS_SCHEMA.map(
    (f) =>
      `  ${f.name} ${f.type}${f.mode === "REQUIRED" ? " NOT NULL" : ""}${
        f.description ? ` OPTIONS (description = ${JSON.stringify(f.description)})` : ""
      }`,
  ).join(",\n");
  const project = gcpClientOptions().projectId;
  return [
    `CREATE SCHEMA IF NOT EXISTS \`${project}.${datasetId()}\` OPTIONS (location = '${location()}', description = 'Temploi — offres Google Jobs collectées via DataForSEO')`,
    `CREATE TABLE IF NOT EXISTS ${ref("sightings")} (\n${cols}\n)\nPARTITION BY DATE(collected_at)\nCLUSTER BY campaign_id, job_id\nOPTIONS (description = 'Offres Google Jobs (DataForSEO) — une ligne par offre et par collecte')`,
    ...viewsSql(),
  ];
}

/** Crée le dataset (région BQ_LOCATION), la table et les vues si besoin. Idempotent. */
export function ensureBigQuery(force = false): Promise<void> {
  if (force) g.__bqReady = undefined;
  if (!g.__bqReady) {
    g.__bqReady = (async () => {
      const ds = bq().dataset(datasetId());
      const [dsExists] = await ds.exists();
      if (!dsExists) await bq().createDataset(datasetId(), { location: location() });
      const table = ds.table("sightings");
      const [tExists] = await table.exists();
      let schemaChanged = false;
      if (tExists) {
        // évolution du schéma : ajoute les colonnes manquantes (NULLABLE)
        const [meta] = await table.getMetadata();
        const have = new Set((meta.schema?.fields ?? []).map((f: TableField) => f.name));
        const missing = SIGHTINGS_SCHEMA.filter((f) => !have.has(f.name));
        if (missing.length) {
          await table.setMetadata({
            schema: { fields: [...(meta.schema?.fields ?? []), ...missing.map((f) => ({ ...f, mode: "NULLABLE" }))] },
          });
          schemaChanged = true;
        }
      } else {
        await ds.createTable("sightings", {
          schema: SIGHTINGS_SCHEMA,
          timePartitioning: { type: "DAY", field: "collected_at" },
          clustering: { fields: ["campaign_id", "job_id"] },
          description: "Offres Google Jobs (DataForSEO) — une ligne par offre et par collecte",
        });
      }
      // vues : recréées seulement en mode "force" (bq-setup, vérification), sinon créées si absentes
      const [vExists] = await ds.table("v_offers").exists();
      if (force || schemaChanged || !vExists) for (const q of viewsSql(force || schemaChanged)) await bq().query({ query: q, location: location() });
    })().catch((e) => {
      g.__bqReady = undefined;
      throw e;
    });
  }
  return g.__bqReady;
}

/** Insertion en streaming (sans quota de jobs), avec insertId pour le dédoublonnage best-effort. */
export async function insertSightings(rows: SightingRow[]): Promise<number> {
  if (!rows.length) return 0;
  await ensureBigQuery();
  const table = bq().dataset(datasetId()).table("sightings");
  for (let i = 0; i < rows.length; i += 500) {
    const chunk = rows.slice(i, i + 500).map((r) => ({ insertId: `${r.task_id}:${r.job_id}`, json: r }));
    try {
      await table.insert(chunk, { raw: true });
    } catch (e) {
      const errs = (e as { errors?: { errors?: { message?: string }[] }[] }).errors;
      const detail = errs?.flatMap((x) => x.errors ?? []).map((x) => x.message).slice(0, 3).join(" ; ");
      throw new Error(`BigQuery insert : ${detail || (e as Error).message}`);
    }
  }
  return rows.length;
}

/** Charge en masse des fichiers NDJSON du bucket (rattrapage). Les doublons sont filtrés par les vues. */
export async function loadFromGcs(uri: string): Promise<{ jobId: string; rows: number }> {
  await ensureBigQuery();
  const [job] = await bq().createJob({
    configuration: {
      load: {
        sourceUris: [uri],
        sourceFormat: "NEWLINE_DELIMITED_JSON",
        destinationTable: { projectId: gcpClientOptions().projectId, datasetId: datasetId(), tableId: "sightings" },
        writeDisposition: "WRITE_APPEND",
        ignoreUnknownValues: true,
      },
    },
    location: location(),
  });
  await job.promise();
  const [meta] = await job.getMetadata();
  return { jobId: job.id ?? "", rows: Number(meta.statistics?.load?.outputRows ?? 0) };
}

/** Requête paramétrée. */
export async function query<T>(
  sql: string,
  params: Record<string, unknown> = {},
  types?: Record<string, string | string[]>,
): Promise<T[]> {
  await ensureBigQuery();
  const hasParams = Object.keys(params).length > 0;
  const [rows] = await bq().query({
    query: sql,
    ...(hasParams ? { params } : {}),
    ...(types ? { types } : {}),
    location: location(),
  });
  return rows as T[];
}

export async function checkBigQuery(): Promise<{ ok: boolean; message: string }> {
  try {
    await ensureBigQuery(true);
    const [{ n }] = await query<{ n: number }>(`SELECT COUNT(*) AS n FROM ${ref("sightings")}`);
    return { ok: true, message: `${ref("sightings").replace(/`/g, "")} (${location()}) — ${n} ligne(s)` };
  } catch (e) {
    return { ok: false, message: (e as Error).message };
  }
}
