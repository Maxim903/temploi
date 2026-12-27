"use server";

import { revalidatePath, revalidateTag } from "next/cache";
import { redirect } from "next/navigation";
import {
  collectTask,
  createCampaign,
  deleteCampaign,
  launchCampaign,
  syncPendingTasks,
  updateCampaign,
} from "@/lib/jobs";
import { getUserData } from "@/lib/dataforseo";
import { checkBucket } from "@/lib/storage";
import { ensureSchema } from "@/lib/db";
import { checkBigQuery } from "@/lib/bigquery";
import { checkLlm } from "@/lib/llm";
import { deleteUser, ownerScope, requireAdmin, requireUser } from "@/lib/users";
import { BQ_CACHE_TAG } from "@/lib/analytics";
import type { CampaignInput, Schedule } from "@/lib/types";
import { getCountry, inferCountry } from "@/lib/countries";

function parseCampaign(form: FormData): CampaignInput {
  const keywords = String(form.get("keywords") ?? "")
    .split(/\r?\n/)
    .map((k) => k.trim())
    .filter(Boolean);
  const num = (k: string) => {
    const v = String(form.get(k) ?? "").trim();
    return v ? Number(v) : null;
  };
  const schedule = String(form.get("schedule") ?? "manual") as Schedule;
  const depth = Math.min(Math.max(num("depth") ?? 10, 10), 200);
  const location_name = String(form.get("location_name") ?? "").trim() || null;
  const location_code = num("location_code");
  const country_code =
    String(form.get("country_code") ?? "").trim().toUpperCase() || inferCountry(location_name, location_code) || "FR";
  return {
    name: String(form.get("name") ?? "").trim() || keywords[0] || "Sans nom",
    keywords,
    country_code,
    location_name,
    location_code,
    language_code: String(form.get("language_code") ?? "").trim() || getCountry(country_code)?.lang || "fr",
    depth,
    employment_type: form.getAll("employment_type").map(String),
    location_radius: num("location_radius"),
    priority: form.get("priority") === "2" ? 2 : 1,
    schedule: ["manual", "hourly", "daily", "weekly"].includes(schedule) ? schedule : "manual",
    active: form.get("active") === "on",
  };
}

function flash(path: string, kind: "ok" | "err", msg: string): never {
  const sep = path.includes("?") ? "&" : "?";
  redirect(`${path}${sep}${kind}=${encodeURIComponent(msg)}`);
}

export async function saveCampaignAction(form: FormData) {
  const admin = await requireAdmin();
  const id = Number(form.get("id") ?? 0);
  const input = parseCampaign(form);
  if (!input.keywords.length) flash(id ? `/campaigns/${id}` : "/campaigns", "err", "Au moins un mot-clé est requis");
  if (id) {
    await updateCampaign(id, input);
    revalidatePath("/campaigns");
    flash(`/campaigns/${id}`, "ok", "Campagne enregistrée");
  }
  const newId = await createCampaign(admin.id, input);
  revalidatePath("/campaigns");
  if (form.get("launch") === "1") {
    let msg: string;
    try {
      const r = await launchCampaign(newId, "console");
      msg = `Run #${r.runId} lancé : ${r.tasksCreated} tâche(s)`;
    } catch (e) {
      flash(`/campaigns/${newId}`, "err", (e as Error).message);
    }
    flash(`/campaigns/${newId}`, "ok", msg);
  }
  flash(`/campaigns/${newId}`, "ok", "Campagne créée");
}

export async function deleteCampaignAction(form: FormData) {
  await requireAdmin();
  await deleteCampaign(Number(form.get("id")));
  revalidatePath("/campaigns");
  flash("/campaigns", "ok", "Campagne supprimée");
}

export async function launchCampaignAction(form: FormData) {
  await requireAdmin();
  const id = Number(form.get("id"));
  const back = String(form.get("back") ?? `/campaigns/${id}`);
  let msg: string;
  try {
    const r = await launchCampaign(id, "console");
    msg = `Run #${r.runId} lancé : ${r.tasksCreated} tâche(s) créée(s)${r.tasksFailed ? `, ${r.tasksFailed} en échec` : ""} — coût $${r.cost.toFixed(4)}`;
  } catch (e) {
    flash(back, "err", (e as Error).message);
  }
  revalidatePath("/", "layout");
  flash(back, "ok", msg);
}

export async function syncAction(form: FormData) {
  const user = await requireUser();
  const to = String(form.get("back") ?? "");
  const back = /^\/(?![/\\])/.test(to) ? to : "/recherche";
  let msg: string;
  try {
    const s = await syncPendingTasks(40, 45_000, ownerScope(user));
    if (s.done) revalidateTag(BQ_CACHE_TAG);
    msg = `${s.checked} tâche(s) vérifiée(s) : ${s.done} collectée(s), ${s.pending} en attente, ${s.errors} erreur(s), ${s.items} offre(s) indexée(s)`;
    if (s.messages.length) msg += ` — ${s.messages.slice(0, 3).join(" ; ")}`;
  } catch (e) {
    flash(back, "err", (e as Error).message);
  }
  revalidatePath("/", "layout");
  flash(back, "ok", msg);
}

export async function collectTaskAction(form: FormData) {
  await requireAdmin();
  const id = String(form.get("id"));
  const back = String(form.get("back") ?? "/runs");
  let msg: string;
  try {
    const r = await collectTask(id);
    if (r.status === "done") revalidateTag(BQ_CACHE_TAG);
    msg = `Tâche ${id} : ${r.status} — ${r.message}`;
  } catch (e) {
    flash(back, "err", (e as Error).message);
  }
  revalidatePath("/", "layout");
  flash(back, "ok", msg);
}

export async function healthCheckAction() {
  await requireAdmin();
  const parts: string[] = [];
  let ok = true;
  try {
    const u = await getUserData();
    const d = u.tasks?.[0]?.result?.[0];
    parts.push(`DataForSEO OK (solde $${d?.money?.balance ?? "?"})`);
  } catch (e) {
    ok = false;
    parts.push(`DataForSEO : ${(e as Error).message}`);
  }
  try {
    await ensureSchema();
    parts.push("Postgres OK");
  } catch (e) {
    ok = false;
    parts.push(`Postgres : ${(e as Error).message}`);
  }
  const b = await checkBucket();
  if (!b.ok) ok = false;
  parts.push(`GCS ${b.ok ? "OK" : ":"} ${b.message}`);
  const q = await checkBigQuery();
  if (!q.ok) ok = false;
  parts.push(`BigQuery ${q.ok ? "OK" : ":"} ${q.message}`);
  const c = await checkLlm();
  if (!c.ok) ok = false;
  parts.push(`${c.label} ${c.ok ? "OK" : ":"} ${c.message}`);
  flash("/campaigns", ok ? "ok" : "err", parts.join(" · "));
}

export async function refreshAnalyticsAction(form: FormData) {
  await requireAdmin();
  revalidateTag(BQ_CACHE_TAG);
  const back = String(form.get("back") ?? "/");
  redirect(back.startsWith("/") ? back : "/");
}

export async function deleteUserAction(form: FormData) {
  await requireAdmin();
  await deleteUser(Number(form.get("id")));
  revalidatePath("/utilisateurs");
  flash("/utilisateurs", "ok", "Compte et données supprimés");
}
