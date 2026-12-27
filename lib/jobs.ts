/**
 * Orchestration : lancement des campagnes, récupération des résultats,
 * dépôt des réponses brutes dans GCS et indexation en base.
 * Utilisé à la fois par la console (Next.js) et par le script CLI.
 */
import { db } from "./db";
import {
  getGoogleJobsTask,
  postGoogleJobsTasks,
  STATUS_IN_QUEUE,
  STATUS_OK,
  STATUS_TASK_CREATED,
  type DfsResponse,
  type EmploymentType,
  type GoogleJobsResult,
  type GoogleJobsTaskInput,
} from "./dataforseo";
import { bigqueryEnabled, insertSightings, loadFromGcs, type SightingRow } from "./bigquery";
import { countryLocationCode, getCountry, inferCountry } from "./countries";
import { parseSalary } from "./salary";
import { itemsPath, itemsWildcardUri, putJson, putNdjson, readJson, taskGetPath, taskPostPath } from "./storage";
import { SCHEDULE_INTERVAL_HOURS, type Campaign, type CampaignInput } from "./types";

const MAX_TASK_ATTEMPTS = 50;

// ---------------------------------------------------------------- campagnes

/** `ownerId` null = toutes les campagnes. */
export async function listCampaigns(ownerId: number | null = null): Promise<Campaign[]> {
  const sql = await db();
  return sql<Campaign[]>`
    SELECT * FROM campaigns ${ownerId === null ? sql`` : sql`WHERE user_id = ${ownerId}`} ORDER BY id DESC`;
}

export async function getCampaign(id: number): Promise<Campaign | null> {
  const sql = await db();
  const [c] = await sql<Campaign[]>`SELECT * FROM campaigns WHERE id = ${id}`;
  return c ?? null;
}

export async function createCampaign(userId: number, input: CampaignInput): Promise<number> {
  const sql = await db();
  const [row] = await sql<{ id: number }[]>`
    INSERT INTO campaigns (user_id, name, keywords, country_code, location_name, location_code, language_code, depth,
      employment_type, location_radius, priority, schedule, active)
    VALUES (${userId}, ${input.name}, ${input.keywords}, ${input.country_code}, ${input.location_name}, ${input.location_code},
      ${input.language_code}, ${input.depth}, ${input.employment_type}, ${input.location_radius},
      ${input.priority}, ${input.schedule}, ${input.active})
    RETURNING id`;
  return row.id;
}

export async function updateCampaign(id: number, input: CampaignInput): Promise<void> {
  const sql = await db();
  await sql`
    UPDATE campaigns SET
      name = ${input.name}, keywords = ${input.keywords}, country_code = ${input.country_code},
      location_name = ${input.location_name},
      location_code = ${input.location_code}, language_code = ${input.language_code},
      depth = ${input.depth}, employment_type = ${input.employment_type},
      location_radius = ${input.location_radius}, priority = ${input.priority},
      schedule = ${input.schedule}, active = ${input.active}, updated_at = now()
    WHERE id = ${id}`;
}

export async function deleteCampaign(id: number): Promise<void> {
  const sql = await db();
  await sql`DELETE FROM campaigns WHERE id = ${id}`;
}

// ---------------------------------------------------------------- lancement

function pingbackUrl(): string | undefined {
  const base = process.env.APP_URL?.replace(/\/+$/, "");
  if (!base) return undefined;
  const secret = encodeURIComponent(process.env.PINGBACK_SECRET ?? "");
  // $id et $tag sont remplacés par DataForSEO
  return `${base}/api/dataforseo/pingback?id=$id&tag=$tag&secret=${secret}`;
}

function buildTask(c: Campaign, keyword: string, runId: number): GoogleJobsTaskInput {
  const t: GoogleJobsTaskInput = {
    keyword,
    language_code: c.language_code || getCountry(c.country_code)?.lang || "fr",
    depth: c.depth,
    priority: c.priority === 2 ? 2 : 1,
    tag: `c${c.id}-r${runId}`,
  };
  // Priorité : localisation précise (nom ou code), sinon le pays de la campagne, sinon la France.
  if (c.location_name) t.location_name = c.location_name;
  else if (c.location_code) t.location_code = c.location_code;
  else t.location_code = countryLocationCode(c.country_code ?? "FR") ?? 2250;
  if (c.employment_type.length) t.employment_type = c.employment_type as EmploymentType[];
  if (c.location_radius) t.location_radius = c.location_radius;
  const pb = pingbackUrl();
  if (pb) t.pingback_url = pb;
  return t;
}

export interface LaunchResult {
  runId: number;
  tasksCreated: number;
  tasksFailed: number;
  cost: number;
  gcsUri: string | null;
}

export async function launchCampaign(campaignId: number, triggeredBy: string): Promise<LaunchResult> {
  const sql = await db();
  const campaign = await getCampaign(campaignId);
  if (!campaign) throw new Error(`Campagne ${campaignId} introuvable`);
  const keywords = campaign.keywords.map((k) => k.trim()).filter(Boolean);
  if (!keywords.length) throw new Error("La campagne n'a aucun mot-clé");

  const [run] = await sql<{ id: number }[]>`
    INSERT INTO runs (campaign_id, triggered_by) VALUES (${campaign.id}, ${triggeredBy}) RETURNING id`;
  const runId = run.id;

  let created = 0;
  let failed = 0;
  let cost = 0;
  const responses: unknown[] = [];
  const errors: string[] = [];

  try {
    for (let i = 0; i < keywords.length; i += 100) {
      const batch = keywords.slice(i, i + 100).map((k) => buildTask(campaign, k, runId));
      const res = await postGoogleJobsTasks(batch);
      responses.push(res);
      cost += Number(res.cost ?? 0);
      for (const t of res.tasks ?? []) {
        const keyword = String((t.data as { keyword?: string } | undefined)?.keyword ?? "");
        if (t.status_code === STATUS_TASK_CREATED) {
          created++;
          await sql`
            INSERT INTO tasks (id, run_id, campaign_id, keyword, status, status_code, status_message, cost)
            VALUES (${t.id}, ${runId}, ${campaign.id}, ${keyword}, 'pending', ${t.status_code},
              ${t.status_message}, ${Number(t.cost ?? 0)})
            ON CONFLICT (id) DO NOTHING`;
        } else {
          failed++;
          errors.push(`${keyword}: ${t.status_code} ${t.status_message}`);
        }
      }
    }
  } catch (e) {
    errors.push((e as Error).message);
  }

  let gcsUri: string | null = null;
  try {
    gcsUri = await putJson(taskPostPath(runId), { run_id: runId, campaign, responses });
  } catch (e) {
    errors.push(`GCS: ${(e as Error).message}`);
  }

  const status = created === 0 ? "error" : "pending";
  await sql`
    UPDATE runs SET tasks_count = ${created}, cost = ${cost}, status = ${status},
      error = ${errors.length ? errors.join("\n").slice(0, 4000) : null}, gcs_uri = ${gcsUri},
      finished_at = ${status === "error" ? sql`now()` : null}
    WHERE id = ${runId}`;
  await sql`UPDATE campaigns SET last_run_at = now() WHERE id = ${campaign.id}`;

  if (created === 0) throw new Error(`Aucune tâche créée (run #${runId}) : ${errors.join(" | ")}`);
  return { runId, tasksCreated: created, tasksFailed: failed, cost, gcsUri };
}

/** Lance les campagnes actives dont la planification est échue. */
export async function launchDueCampaigns(): Promise<{ campaignId: number; result?: LaunchResult; error?: string }[]> {
  const campaigns = await listCampaigns();
  const now = Date.now();
  const out: { campaignId: number; result?: LaunchResult; error?: string }[] = [];
  for (const c of campaigns) {
    const hours = SCHEDULE_INTERVAL_HOURS[c.schedule];
    if (!c.active || !hours) continue;
    // marge de 5 min pour absorber le décalage du cron
    const due = !c.last_run_at || now - new Date(c.last_run_at).getTime() >= hours * 3600_000 - 5 * 60_000;
    if (!due) continue;
    try {
      out.push({ campaignId: c.id, result: await launchCampaign(c.id, "schedule") });
    } catch (e) {
      out.push({ campaignId: c.id, error: (e as Error).message });
    }
  }
  return out;
}

// ---------------------------------------------------------------- récupération

function parseTimestamp(v: unknown): Date | null {
  if (typeof v !== "string" || !v) return null;
  const d = new Date(v.replace(" +00:00", "Z").replace(" ", "T"));
  return isNaN(d.getTime()) ? null : d;
}

export type CollectStatus = "done" | "pending" | "error";

interface TaskContext {
  id: string;
  run_id: number;
  campaign_id: number | null;
  campaign_name: string | null;
  country_code: string | null;
  status: string;
  attempts: number;
}

/** Transforme une réponse task_get en lignes BigQuery (1 ligne = 1 offre vue). */
export function buildSightingRows(
  res: DfsResponse<GoogleJobsResult>,
  ctx: {
    taskId: string;
    runId: number | null;
    campaignId: number | null;
    campaignName: string | null;
    countryCode: string | null;
    rawUri: string | null;
  },
): SightingRow[] {
  const t = res.tasks?.[0];
  const result = t?.result?.[0];
  const data = (t?.data ?? {}) as { keyword?: string; location_name?: string; location_code?: number; language_code?: string };
  const collectedAt = parseTimestamp(result?.datetime)?.toISOString() ?? new Date().toISOString();
  const keyword = result?.keyword ?? data.keyword ?? null;
  const country =
    ctx.countryCode ??
    inferCountry(data.location_name, data.location_code ?? result?.location_code ?? null);
  const rows: SightingRow[] = [];
  for (const it of result?.items ?? []) {
    if (!it || it.type !== "google_jobs_item") continue;
    const jobId = it.job_id || `${it.title ?? ""}|${it.employer_name ?? ""}|${it.location ?? ""}`;
    if (!jobId.replace(/\|/g, "")) continue;
    rows.push({
      collected_at: collectedAt,
      task_id: ctx.taskId,
      run_id: ctx.runId,
      campaign_id: ctx.campaignId,
      campaign_name: ctx.campaignName,
      keyword,
      country_code: country,
      location_requested: data.location_name ?? (data.location_code ? String(data.location_code) : null),
      language_code: data.language_code ?? result?.language_code ?? null,
      job_id: jobId,
      rank_group: it.rank_group ?? null,
      rank_absolute: it.rank_absolute ?? null,
      title: it.title ?? null,
      employer_name: it.employer_name ?? null,
      employer_url: it.employer_url ?? null,
      employer_image_url: it.employer_image_url ?? null,
      location: it.location ?? null,
      source_name: it.source_name ?? null,
      source_url: it.source_url ?? null,
      salary: it.salary ?? null,
      ...parseSalary(it.salary),
      contract_type: it.contract_type ?? null,
      time_ago: it.time_ago ?? null,
      posted_at: parseTimestamp(it.timestamp)?.toISOString() ?? null,
      raw_uri: ctx.rawUri,
    });
  }
  return rows;
}

/**
 * Récupère une tâche, dépose la réponse brute + le NDJSON des offres dans GCS,
 * puis insère les offres dans BigQuery. En cas d'échec, la tâche reste en attente et sera retentée.
 */
export async function collectTask(taskId: string): Promise<{ status: CollectStatus; items: number; message: string }> {
  const sql = await db();
  const [task] = await sql<TaskContext[]>`
    SELECT t.id, t.run_id, t.campaign_id, c.name AS campaign_name, c.country_code, t.status, t.attempts
    FROM tasks t LEFT JOIN campaigns c ON c.id = t.campaign_id WHERE t.id = ${taskId}`;
  if (!task) return { status: "error", items: 0, message: "Tâche inconnue" };
  if (task.status === "done") return { status: "done", items: 0, message: "Déjà collectée" };

  const res = await getGoogleJobsTask(taskId);
  const t = res.tasks?.[0];
  if (!t) return { status: "pending", items: 0, message: "Réponse vide" };

  if (STATUS_IN_QUEUE.has(t.status_code)) {
    const attempts = task.attempts + 1;
    const giveUp = attempts >= MAX_TASK_ATTEMPTS;
    await sql`
      UPDATE tasks SET attempts = ${attempts}, status_code = ${t.status_code}, status_message = ${t.status_message},
        status = ${giveUp ? "error" : "pending"}
      WHERE id = ${taskId}`;
    if (giveUp) await refreshRunStatus(task.run_id);
    return { status: giveUp ? "error" : "pending", items: 0, message: t.status_message };
  }

  if (t.status_code !== STATUS_OK) {
    await sql`
      UPDATE tasks SET status = 'error', status_code = ${t.status_code}, status_message = ${t.status_message},
        completed_at = now(), attempts = attempts + 1
      WHERE id = ${taskId}`;
    await refreshRunStatus(task.run_id);
    return { status: "error", items: 0, message: `${t.status_code} ${t.status_message}` };
  }

  try {
    // 1) Réponse brute dans le bucket (source de vérité)
    const rawUri = await putJson(taskGetPath(task.campaign_id, taskId), res);
    // 2) NDJSON aplati dans le bucket (format de chargement BigQuery)
    const rows = buildSightingRows(res, {
      taskId,
      runId: task.run_id,
      campaignId: task.campaign_id,
      campaignName: task.campaign_name,
      countryCode: task.country_code,
      rawUri,
    });
    const itemsUri = await putNdjson(itemsPath(task.campaign_id, taskId), rows);
    // 3) Insertion BigQuery
    const bqRows = bigqueryEnabled() ? await insertSightings(rows) : 0;

    await sql`
      UPDATE tasks SET status = 'done', status_code = ${t.status_code}, status_message = ${t.status_message},
        items_count = ${rows.length}, gcs_uri = ${rawUri}, items_uri = ${itemsUri}, bq_rows = ${bqRows},
        completed_at = now(), attempts = attempts + 1
      WHERE id = ${taskId}`;
    await refreshRunStatus(task.run_id);
    return {
      status: "done",
      items: rows.length,
      message: `${rows.length} offre(s)${rawUri ? ` · ${rawUri}` : ""}${bqRows ? ` · ${bqRows} ligne(s) BigQuery` : ""}`,
    };
  } catch (e) {
    const msg = (e as Error).message.slice(0, 500);
    const attempts = task.attempts + 1;
    const giveUp = attempts >= MAX_TASK_ATTEMPTS;
    await sql`
      UPDATE tasks SET attempts = ${attempts}, status_message = ${"Dépôt échoué : " + msg},
        status = ${giveUp ? "error" : "pending"}
      WHERE id = ${taskId}`;
    if (giveUp) await refreshRunStatus(task.run_id);
    throw e;
  }
}

async function refreshRunStatus(runId: number) {
  const sql = await db();
  await sql`
    UPDATE runs r SET
      status = CASE
        WHEN s.pending > 0 THEN 'pending'
        WHEN s.errors > 0 AND s.done = 0 THEN 'error'
        WHEN s.errors > 0 THEN 'partial'
        ELSE 'done' END,
      finished_at = CASE WHEN s.pending > 0 THEN NULL ELSE COALESCE(r.finished_at, now()) END
    FROM (
      SELECT count(*) FILTER (WHERE status = 'pending') AS pending,
             count(*) FILTER (WHERE status = 'error') AS errors,
             count(*) FILTER (WHERE status = 'done') AS done
      FROM tasks WHERE run_id = ${runId}
    ) s
    WHERE r.id = ${runId}`;
}

/** Campagnes dont l'utilisateur peut voir les offres ; null = toutes (administrateur). */
export async function visibleCampaignIds(ownerId: number | null): Promise<number[] | null> {
  return ownerId === null ? null : (await listCampaigns(ownerId)).map((c) => c.id);
}

/** Interroge les tâches en attente (les plus anciennes d'abord), de tous ou d'un seul utilisateur. */
export async function syncPendingTasks(limit = 40, deadlineMs = 50_000, ownerId: number | null = null) {
  const sql = await db();
  const start = Date.now();
  const pending = await sql<{ id: string }[]>`
    SELECT id FROM tasks WHERE status = 'pending'
      ${ownerId === null ? sql`` : sql`AND campaign_id IN (SELECT id FROM campaigns WHERE user_id = ${ownerId})`}
    ORDER BY created_at ASC LIMIT ${limit}`;
  const summary = { checked: 0, done: 0, pending: 0, errors: 0, items: 0, messages: [] as string[] };
  for (const { id } of pending) {
    if (Date.now() - start > deadlineMs) break;
    summary.checked++;
    try {
      const r = await collectTask(id);
      summary[r.status === "done" ? "done" : r.status === "pending" ? "pending" : "errors"]++;
      summary.items += r.items;
      if (r.status === "error") summary.messages.push(`${id}: ${r.message}`);
    } catch (e) {
      summary.errors++;
      summary.messages.push(`${id}: ${(e as Error).message}`);
    }
  }
  return summary;
}

/**
 * Rattrapage BigQuery :
 *  - "rebuild" : relit chaque réponse brute du bucket, régénère le NDJSON et l'insère ;
 *  - "load"    : charge en un seul job tous les NDJSON du bucket (items/*).
 * Les doublons éventuels sont neutralisés par la vue v_sightings.
 */
export async function backfillBigQuery(mode: "rebuild" | "load" = "load", log: (m: string) => void = console.log) {
  if (mode === "load") {
    const uri = itemsWildcardUri();
    if (!uri) throw new Error("GCS_BUCKET non défini");
    const r = await loadFromGcs(uri);
    log(`Job ${r.jobId} : ${r.rows} ligne(s) chargée(s) depuis ${uri}`);
    return;
  }
  const sql = await db();
  const tasks = await sql<(TaskContext & { gcs_uri: string })[]>`
    SELECT t.id, t.run_id, t.campaign_id, c.name AS campaign_name, c.country_code, t.status, t.attempts, t.gcs_uri
    FROM tasks t LEFT JOIN campaigns c ON c.id = t.campaign_id
    WHERE t.status = 'done' AND t.gcs_uri IS NOT NULL ORDER BY t.created_at`;
  for (const t of tasks) {
    const res = await readJson<DfsResponse<GoogleJobsResult>>(t.gcs_uri);
    const rows = buildSightingRows(res, {
      taskId: t.id,
      runId: t.run_id,
      campaignId: t.campaign_id,
      campaignName: t.campaign_name,
      countryCode: t.country_code,
      rawUri: t.gcs_uri,
    });
    const itemsUri = await putNdjson(itemsPath(t.campaign_id, t.id), rows);
    const n = await insertSightings(rows);
    await sql`UPDATE tasks SET items_uri = ${itemsUri}, bq_rows = ${n} WHERE id = ${t.id}`;
    log(`${t.id} : ${n} ligne(s)`);
  }
}
