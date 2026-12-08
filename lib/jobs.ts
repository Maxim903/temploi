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
  type EmploymentType,
  type GoogleJobsItem,
  type GoogleJobsTaskInput,
} from "./dataforseo";
import { putJson, taskGetPath, taskPostPath } from "./storage";
import { SCHEDULE_INTERVAL_HOURS, type Campaign, type CampaignInput } from "./types";

const MAX_TASK_ATTEMPTS = 50;

// ---------------------------------------------------------------- campagnes

export async function listCampaigns(): Promise<Campaign[]> {
  const sql = await db();
  return sql<Campaign[]>`SELECT * FROM campaigns ORDER BY id DESC`;
}

export async function getCampaign(id: number): Promise<Campaign | null> {
  const sql = await db();
  const [c] = await sql<Campaign[]>`SELECT * FROM campaigns WHERE id = ${id}`;
  return c ?? null;
}

export async function createCampaign(input: CampaignInput): Promise<number> {
  const sql = await db();
  const [row] = await sql<{ id: number }[]>`
    INSERT INTO campaigns (name, keywords, location_name, location_code, language_code, depth,
      employment_type, location_radius, priority, schedule, active)
    VALUES (${input.name}, ${input.keywords}, ${input.location_name}, ${input.location_code},
      ${input.language_code}, ${input.depth}, ${input.employment_type}, ${input.location_radius},
      ${input.priority}, ${input.schedule}, ${input.active})
    RETURNING id`;
  return row.id;
}

export async function updateCampaign(id: number, input: CampaignInput): Promise<void> {
  const sql = await db();
  await sql`
    UPDATE campaigns SET
      name = ${input.name}, keywords = ${input.keywords}, location_name = ${input.location_name},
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
    language_code: c.language_code || "fr",
    depth: c.depth,
    priority: c.priority === 2 ? 2 : 1,
    tag: `c${c.id}-r${runId}`,
  };
  if (c.location_code) t.location_code = c.location_code;
  else t.location_name = c.location_name || "France";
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

/** Récupère une tâche, dépose la réponse brute dans GCS et indexe les offres. */
export async function collectTask(taskId: string): Promise<{ status: CollectStatus; items: number; message: string }> {
  const sql = await db();
  const [task] = await sql<{ id: string; run_id: number; campaign_id: number | null; status: string; attempts: number }[]>`
    SELECT id, run_id, campaign_id, status, attempts FROM tasks WHERE id = ${taskId}`;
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

  // 1) Dépôt brut dans le bucket (la réponse est la source de vérité)
  const gcsUri = await putJson(taskGetPath(task.campaign_id, taskId), res);

  // 2) Indexation des offres pour le tableau de bord
  const result = t.result?.[0];
  const keyword = result?.keyword ?? String((t.data as { keyword?: string } | undefined)?.keyword ?? "");
  const items = (result?.items ?? []).filter((i): i is GoogleJobsItem => Boolean(i) && i.type === "google_jobs_item");

  let n = 0;
  for (const it of items) {
    const jobId = it.job_id || `${it.title ?? ""}|${it.employer_name ?? ""}|${it.location ?? ""}`;
    if (!jobId.replace(/\|/g, "")) continue;
    n++;
    await sql`
      INSERT INTO jobs (job_id, title, employer_name, employer_url, employer_image_url, location, source_name,
        source_url, salary, contract_type, time_ago, posted_at, keyword, campaign_id, last_task_id, raw)
      VALUES (${jobId}, ${it.title ?? null}, ${it.employer_name ?? null}, ${it.employer_url ?? null},
        ${it.employer_image_url ?? null}, ${it.location ?? null}, ${it.source_name ?? null}, ${it.source_url ?? null},
        ${it.salary ?? null}, ${it.contract_type ?? null}, ${it.time_ago ?? null}, ${parseTimestamp(it.timestamp)},
        ${keyword}, ${task.campaign_id}, ${taskId}, ${sql.json(it as never)})
      ON CONFLICT (job_id) DO UPDATE SET
        title = EXCLUDED.title, employer_name = EXCLUDED.employer_name, employer_url = EXCLUDED.employer_url,
        employer_image_url = EXCLUDED.employer_image_url, location = EXCLUDED.location,
        source_name = EXCLUDED.source_name, source_url = EXCLUDED.source_url, salary = EXCLUDED.salary,
        contract_type = EXCLUDED.contract_type, time_ago = EXCLUDED.time_ago,
        posted_at = COALESCE(EXCLUDED.posted_at, jobs.posted_at), last_task_id = EXCLUDED.last_task_id,
        raw = EXCLUDED.raw,
        seen_count = jobs.seen_count + CASE WHEN jobs.last_task_id = EXCLUDED.last_task_id THEN 0 ELSE 1 END,
        last_seen_at = now()`;
  }

  await sql`
    UPDATE tasks SET status = 'done', status_code = ${t.status_code}, status_message = ${t.status_message},
      items_count = ${n}, gcs_uri = ${gcsUri}, completed_at = now(), attempts = attempts + 1
    WHERE id = ${taskId}`;
  await refreshRunStatus(task.run_id);
  return { status: "done", items: n, message: gcsUri ? `Déposé dans ${gcsUri}` : "OK (GCS non configuré)" };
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

/** Interroge toutes les tâches en attente (les plus anciennes d'abord). */
export async function syncPendingTasks(limit = 40, deadlineMs = 50_000) {
  const sql = await db();
  const start = Date.now();
  const pending = await sql<{ id: string }[]>`
    SELECT id FROM tasks WHERE status = 'pending' ORDER BY created_at ASC LIMIT ${limit}`;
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
