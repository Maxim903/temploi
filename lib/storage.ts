/**
 * Dépôt des réponses brutes DataForSEO dans un bucket Google Cloud Storage.
 *
 * Arborescence :
 *   gs://$GCS_BUCKET/$GCS_PREFIX/task_post/YYYY-MM-DD/run-<runId>.json
 *   gs://$GCS_BUCKET/$GCS_PREFIX/task_get/YYYY-MM-DD/campaign-<id>/<taskId>.json   (réponse brute)
 *   gs://$GCS_BUCKET/$GCS_PREFIX/items/YYYY-MM-DD/campaign-<id>/<taskId>.ndjson     (1 ligne = 1 offre, format BigQuery)
 */
import { Storage } from "@google-cloud/storage";
import { gcpClientOptions } from "./gcp";

let client: Storage | null = null;

export function gcsEnabled(): boolean {
  return Boolean(process.env.GCS_BUCKET);
}

function getClient(): Storage {
  if (!client) client = new Storage(gcpClientOptions());
  return client;
}

function prefix(): string {
  return (process.env.GCS_PREFIX ?? "dataforseo/google_jobs").replace(/^\/+|\/+$/g, "");
}

function day(d = new Date()): string {
  return d.toISOString().slice(0, 10);
}

/** Écrit un objet JSON et retourne son URI gs://, ou null si GCS n'est pas configuré. */
export async function putJson(relativePath: string, data: unknown): Promise<string | null> {
  const bucketName = process.env.GCS_BUCKET;
  if (!bucketName) return null;
  const path = [prefix(), relativePath].filter(Boolean).join("/");
  await getClient()
    .bucket(bucketName)
    .file(path)
    .save(JSON.stringify(data), {
      contentType: "application/json; charset=utf-8",
      resumable: false,
    });
  return `gs://${bucketName}/${path}`;
}

/** Écrit un fichier NDJSON (une ligne JSON par élément). */
export async function putNdjson(relativePath: string, rows: unknown[]): Promise<string | null> {
  const bucketName = process.env.GCS_BUCKET;
  if (!bucketName) return null;
  const path = [prefix(), relativePath].filter(Boolean).join("/");
  await getClient()
    .bucket(bucketName)
    .file(path)
    .save(rows.map((r) => JSON.stringify(r)).join("\n") + (rows.length ? "\n" : ""), {
      contentType: "application/x-ndjson; charset=utf-8",
      resumable: false,
    });
  return `gs://${bucketName}/${path}`;
}

/** Lit un objet JSON à partir d'une URI gs://. */
export async function readJson<T = unknown>(uri: string): Promise<T> {
  const m = uri.match(/^gs:\/\/([^/]+)\/(.+)$/);
  if (!m) throw new Error(`URI GCS invalide : ${uri}`);
  const [buf] = await getClient().bucket(m[1]).file(m[2]).download();
  return JSON.parse(buf.toString("utf8")) as T;
}

/** URI générique (wildcard) des fichiers NDJSON, pour un chargement BigQuery en masse. */
export function itemsWildcardUri(): string | null {
  const bucketName = process.env.GCS_BUCKET;
  return bucketName ? `gs://${bucketName}/${prefix()}/items/*` : null;
}

export function taskPostPath(runId: number): string {
  return `task_post/${day()}/run-${runId}.json`;
}

export function taskGetPath(campaignId: number | null, taskId: string): string {
  return `task_get/${day()}/campaign-${campaignId ?? "none"}/${taskId}.json`;
}

export function itemsPath(campaignId: number | null, taskId: string): string {
  return `items/${day()}/campaign-${campaignId ?? "none"}/${taskId}.ndjson`;
}

/** Vérifie l'accès en écriture au bucket en déposant un petit fichier de test. */
export async function checkBucket(): Promise<{ ok: boolean; message: string }> {
  if (!process.env.GCS_BUCKET) return { ok: false, message: "GCS_BUCKET non défini" };
  try {
    const uri = await putJson("_healthcheck.json", { checked_at: new Date().toISOString() });
    return { ok: true, message: `écriture OK (${uri})` };
  } catch (e) {
    return { ok: false, message: (e as Error).message };
  }
}
