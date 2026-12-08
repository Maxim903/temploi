/** Statistiques opérationnelles (Postgres) : exécutions, tâches, coûts. */
import { db } from "./db";

export async function getOpsKpi(campaignId: number | null) {
  const sql = await db();
  const cf = campaignId ? sql`AND campaign_id = ${campaignId}` : sql``;
  const [ops] = await sql<{ pending: number; errors: number; cost_total: string; cost_30: string; runs_30: number }[]>`
    SELECT
      (SELECT count(*)::int FROM tasks WHERE status = 'pending' ${cf}) AS pending,
      (SELECT count(*)::int FROM tasks WHERE status = 'error' AND created_at > now() - interval '30 days' ${cf}) AS errors,
      (SELECT COALESCE(sum(cost),0) FROM runs WHERE true ${cf}) AS cost_total,
      (SELECT COALESCE(sum(cost),0) FROM runs WHERE started_at > now() - interval '30 days' ${cf}) AS cost_30,
      (SELECT count(*)::int FROM runs WHERE started_at > now() - interval '30 days' ${cf}) AS runs_30`;
  return { ...ops, cost_total: Number(ops.cost_total), cost_30: Number(ops.cost_30) };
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
  items_uri: string | null;
  bq_rows: number;
  attempts: number;
  created_at: Date;
  completed_at: Date | null;
}

export async function listTasks(runId: number) {
  const sql = await db();
  return sql<TaskRow[]>`SELECT * FROM tasks WHERE run_id = ${runId} ORDER BY keyword`;
}
