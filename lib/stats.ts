import { db } from "./db";

export interface Count {
  label: string;
  value: number;
}

function campaignFilter(sql: Awaited<ReturnType<typeof db>>, campaignId: number | null) {
  return campaignId ? sql`AND campaign_id = ${campaignId}` : sql``;
}

export async function getDashboard(campaignId: number | null, days = 30) {
  const sql = await db();
  const cf = campaignFilter(sql, campaignId);

  const [kpi] = await sql<{ total: number; new7: number; employers: number; sources: number }[]>`
    SELECT count(*)::int AS total,
           count(*) FILTER (WHERE first_seen_at > now() - interval '7 days')::int AS new7,
           count(DISTINCT employer_name)::int AS employers,
           count(DISTINCT source_name)::int AS sources
    FROM jobs WHERE true ${cf}`;

  const [ops] = await sql<{ pending: number; errors: number; cost_total: string; cost_30: string; runs_30: number }[]>`
    SELECT
      (SELECT count(*)::int FROM tasks WHERE status = 'pending' ${cf}) AS pending,
      (SELECT count(*)::int FROM tasks WHERE status = 'error' AND created_at > now() - interval '30 days' ${cf}) AS errors,
      (SELECT COALESCE(sum(cost),0) FROM runs WHERE true ${cf}) AS cost_total,
      (SELECT COALESCE(sum(cost),0) FROM runs WHERE started_at > now() - interval '30 days' ${cf}) AS cost_30,
      (SELECT count(*)::int FROM runs WHERE started_at > now() - interval '30 days' ${cf}) AS runs_30`;

  const daily = await sql<{ day: string; value: number }[]>`
    SELECT to_char(d, 'YYYY-MM-DD') AS day, COALESCE(c.n, 0)::int AS value
    FROM generate_series(current_date - ${days - 1}::int, current_date, interval '1 day') d
    LEFT JOIN (
      SELECT date_trunc('day', first_seen_at)::date AS day, count(*) AS n
      FROM jobs WHERE first_seen_at >= current_date - ${days - 1}::int ${cf}
      GROUP BY 1
    ) c ON c.day = d::date
    ORDER BY d`;

  const top = (col: "employer_name" | "source_name" | "location" | "contract_type" | "keyword") =>
    sql<Count[]>`
      SELECT COALESCE(NULLIF(${sql(col)}, ''), '(non renseigné)') AS label, count(*)::int AS value
      FROM jobs WHERE true ${cf}
      GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 10`;

  const [employers, sources, locations, contracts, keywords] = await Promise.all([
    top("employer_name"),
    top("source_name"),
    top("location"),
    top("contract_type"),
    top("keyword"),
  ]);

  return {
    kpi: { ...kpi, ...ops, cost_total: Number(ops.cost_total), cost_30: Number(ops.cost_30) },
    daily,
    employers,
    sources,
    locations,
    contracts,
    keywords,
  };
}

export interface JobRow {
  job_id: string;
  title: string | null;
  employer_name: string | null;
  location: string | null;
  source_name: string | null;
  source_url: string | null;
  salary: string | null;
  contract_type: string | null;
  time_ago: string | null;
  keyword: string | null;
  campaign_id: number | null;
  campaign_name: string | null;
  seen_count: number;
  first_seen_at: Date;
  last_seen_at: Date;
}

export interface JobFilters {
  q?: string;
  campaignId?: number | null;
  source?: string;
  since?: number; // jours
}

export async function searchJobs(f: JobFilters, limit = 50, offset = 0) {
  const sql = await db();
  const like = f.q ? `%${f.q}%` : null;
  const where = sql`
    WHERE true
    ${like ? sql`AND (j.title ILIKE ${like} OR j.employer_name ILIKE ${like} OR j.location ILIKE ${like})` : sql``}
    ${f.campaignId ? sql`AND j.campaign_id = ${f.campaignId}` : sql``}
    ${f.source ? sql`AND j.source_name = ${f.source}` : sql``}
    ${f.since ? sql`AND j.first_seen_at > now() - ${f.since + " days"}::interval` : sql``}`;
  const [rows, [{ total }]] = await Promise.all([
    sql<JobRow[]>`
      SELECT j.job_id, j.title, j.employer_name, j.location, j.source_name, j.source_url, j.salary,
             j.contract_type, j.time_ago, j.keyword, j.campaign_id, c.name AS campaign_name,
             j.seen_count, j.first_seen_at, j.last_seen_at
      FROM jobs j LEFT JOIN campaigns c ON c.id = j.campaign_id
      ${where}
      ORDER BY j.first_seen_at DESC, j.job_id
      LIMIT ${limit} OFFSET ${offset}`,
    sql<{ total: number }[]>`SELECT count(*)::int AS total FROM jobs j ${where}`,
  ]);
  return { rows, total };
}

export async function listSources(): Promise<string[]> {
  const sql = await db();
  const rows = await sql<{ s: string }[]>`
    SELECT DISTINCT source_name AS s FROM jobs WHERE source_name IS NOT NULL AND source_name <> '' ORDER BY 1`;
  return rows.map((r) => r.s);
}

export interface RunRow {
  id: number;
  campaign_id: number | null;
  campaign_name: string | null;
  triggered_by: string;
  status: string;
  tasks_count: number;
  done: number;
  errors: number;
  items: number;
  cost: string;
  error: string | null;
  gcs_uri: string | null;
  started_at: Date;
  finished_at: Date | null;
}

export async function listRuns(campaignId: number | null = null, limit = 50) {
  const sql = await db();
  return sql<RunRow[]>`
    SELECT r.*, c.name AS campaign_name,
      COALESCE(s.done, 0)::int AS done, COALESCE(s.errors, 0)::int AS errors, COALESCE(s.items, 0)::int AS items
    FROM runs r
    LEFT JOIN campaigns c ON c.id = r.campaign_id
    LEFT JOIN (
      SELECT run_id, count(*) FILTER (WHERE status='done') AS done,
             count(*) FILTER (WHERE status='error') AS errors, sum(items_count) AS items
      FROM tasks GROUP BY run_id
    ) s ON s.run_id = r.id
    ${campaignId ? sql`WHERE r.campaign_id = ${campaignId}` : sql``}
    ORDER BY r.id DESC LIMIT ${limit}`;
}

export interface TaskRow {
  id: string;
  keyword: string;
  status: string;
  status_code: number | null;
  status_message: string | null;
  cost: string;
  items_count: number;
  gcs_uri: string | null;
  attempts: number;
  created_at: Date;
  completed_at: Date | null;
}

export async function listTasks(runId: number) {
  const sql = await db();
  return sql<TaskRow[]>`SELECT * FROM tasks WHERE run_id = ${runId} ORDER BY keyword`;
}
