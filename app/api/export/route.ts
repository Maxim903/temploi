import { searchJobs } from "@/lib/stats";

export const dynamic = "force-dynamic";

function csvCell(v: unknown): string {
  if (v === null || v === undefined) return "";
  let s = v instanceof Date ? v.toISOString() : String(v);
  // neutralise l'injection de formules dans Excel / Sheets
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",;\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export async function GET(req: Request) {
  const p = new URL(req.url).searchParams;
  const { rows } = await searchJobs(
    {
      q: p.get("q") || undefined,
      campaignId: p.get("campaign") ? Number(p.get("campaign")) : null,
      source: p.get("source") || undefined,
      since: p.get("since") ? Number(p.get("since")) : undefined,
    },
    50_000,
    0,
  );
  const cols = [
    "job_id", "title", "employer_name", "location", "contract_type", "salary", "source_name", "source_url",
    "time_ago", "keyword", "campaign_name", "seen_count", "first_seen_at", "last_seen_at",
  ] as const;
  const lines = [cols.join(";"), ...rows.map((r) => cols.map((c) => csvCell(r[c])).join(";"))];
  return new Response("﻿" + lines.join("\n"), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="offres-${new Date().toISOString().slice(0, 10)}.csv"`,
    },
  });
}
