import { searchOffersUncached } from "@/lib/analytics";
import { currentUser } from "@/lib/users";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function csvCell(v: unknown): string {
  if (v === null || v === undefined) return "";
  let s = v instanceof Date ? v.toISOString() : String(v);
  // neutralise l'injection de formules dans Excel / Sheets
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",;\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export async function GET(req: Request) {
  if ((await currentUser())?.role !== "admin") return Response.json({ error: "unauthorized" }, { status: 401 });
  const p = new URL(req.url).searchParams;
  const { rows } = await searchOffersUncached(
    {
      q: p.get("q") || "",
      country: p.get("country") || "",
      campaignId: p.get("campaign") ? Number(p.get("campaign")) : 0,
      source: p.get("source") || "",
      since: p.get("since") ? Number(p.get("since")) : 0,
    },
    50_000,
    0,
  );
  const cols = [
    "job_id", "title", "employer_name", "location", "country_code", "contract_type", "salary", "source_name", "source_url",
    "salary_annual_min", "salary_annual_max", "salary_currency", "time_ago", "keyword", "campaign_name", "sightings", "days_seen",
    "best_rank", "first_seen_at", "last_seen_at",
  ] as const;
  const lines = [cols.join(";"), ...rows.map((r) => cols.map((c) => csvCell(r[c])).join(";"))];
  return new Response("﻿" + lines.join("\n"), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="offres-${new Date().toISOString().slice(0, 10)}.csv"`,
    },
  });
}
