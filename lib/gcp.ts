/** Identifiants Google Cloud partagés par Storage et BigQuery. */
export interface ServiceAccountKey {
  client_email: string;
  private_key: string;
  project_id?: string;
}

let cached: ServiceAccountKey | null | undefined;

/** Clé du compte de service (JSON brut ou base64), ou null → Application Default Credentials. */
export function serviceAccountKey(): ServiceAccountKey | null {
  if (cached !== undefined) return cached;
  const raw = process.env.GCP_SERVICE_ACCOUNT_KEY?.trim();
  if (!raw) return (cached = null);
  const text = raw.startsWith("{") ? raw : Buffer.from(raw, "base64").toString("utf8");
  return (cached = JSON.parse(text) as ServiceAccountKey);
}

export function gcpClientOptions() {
  const key = serviceAccountKey();
  const projectId = process.env.BQ_PROJECT_ID || key?.project_id || process.env.GOOGLE_CLOUD_PROJECT;
  return {
    projectId,
    ...(key ? { credentials: { client_email: key.client_email, private_key: key.private_key } } : {}),
  };
}
