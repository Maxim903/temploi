"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { extractProfile, getProfile, mergeProfiles, profileFromForm, saveProfile } from "@/lib/profile";
import { fetchOfferContent, fetchOfferContents, getOfferContent } from "@/lib/offer-content";
import { generateApplication } from "@/lib/applications";
import { analyzeOffer } from "@/lib/analysis";
import { attachCampaign, createSearch, deleteSearch, getSearch, MODE_LABELS, parseTerms, profileSearchDefaults, type SearchMode } from "@/lib/search";
import { createCampaign, getCampaign, launchCampaign, updateCampaign, visibleCampaignIds } from "@/lib/jobs";
import { searchOffersUncached } from "@/lib/analytics";
import { consume } from "@/lib/quota";
import { ownerScope, requireUser, type User } from "@/lib/users";
import type { CampaignInput, Schedule } from "@/lib/types";

/** Plafonds par collecte d'un compte client. */
const CLIENT_MAX_QUERIES = 10;
const CLIENT_MAX_DEPTH = 50;

/** Refuse les offres que les recherches de l'utilisateur n'ont pas trouvées. */
async function assertOffers(user: User, jobIds: string[]): Promise<void> {
  const campaignIds = await visibleCampaignIds(ownerScope(user));
  if (!campaignIds) return;
  const wanted = new Set(jobIds);
  const { rows } = await searchOffersUncached({ campaignIds, ids: [...wanted], idsMode: "in" }, wanted.size, 0);
  if (rows.length < wanted.size) throw new Error("Cette offre ne fait pas partie de vos recherches");
}

function flash(path: string, kind: "ok" | "err", msg: string): never {
  const sep = path.includes("?") ? "&" : "?";
  redirect(`${path}${sep}${kind}=${encodeURIComponent(msg)}`);
}

function back(form: FormData, fallback: string): string {
  const b = String(form.get("back") ?? "");
  if (!/^\/(?![/\\])/.test(b)) return fallback;
  // retire les messages précédents pour ne pas les accumuler
  const u = new URL(b, "http://local");
  u.searchParams.delete("ok");
  u.searchParams.delete("err");
  return u.pathname + u.search;
}

// ------------------------------------------------------------------ base de parcours

export async function saveProfileAction(form: FormData) {
  const user = await requireUser();
  await saveProfile(user.id, profileFromForm(form));
  revalidatePath("/parcours");
  flash("/parcours", "ok", "Base de parcours enregistrée");
}

export async function importProfileAction(form: FormData) {
  const user = await requireUser();
  const mode = form.get("mode") === "replace" ? "replace" : "fill";
  const text = String(form.get("text") ?? "").trim();
  const file = form.get("file");
  let pdfBase64: string | undefined;
  let extraText = "";
  if (file instanceof File && file.size > 0) {
    if (file.size > 3.5 * 1024 * 1024) flash("/parcours", "err", "Fichier trop volumineux (3,5 Mo max)");
    const buf = Buffer.from(await file.arrayBuffer());
    if (file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf")) pdfBase64 = buf.toString("base64");
    else extraText = buf.toString("utf8");
  }
  if (!pdfBase64 && !text && !extraText) flash("/parcours", "err", "Ajoutez un PDF ou collez du texte");
  let msg: string;
  try {
    await consume(user, "ia");
    const incoming = await extractProfile({ pdfBase64, text: [text, extraText].filter(Boolean).join("\n\n") });
    const { profile } = await getProfile(user.id);
    await saveProfile(user.id, mergeProfiles(profile, incoming, mode));
    msg = mode === "replace" ? "Parcours importé (champs remplacés)" : "Parcours importé (champs vides complétés)";
  } catch (e) {
    flash("/parcours", "err", (e as Error).message);
  }
  revalidatePath("/parcours");
  flash("/parcours", "ok", `${msg} — relisez et enregistrez`);
}

// ------------------------------------------------------------------ contenu des offres

export async function fetchContentAction(form: FormData) {
  const user = await requireUser();
  const id = String(form.get("job_id"));
  const to = back(form, "/contenus");
  let msg: string;
  try {
    await assertOffers(user, [id]);
    await consume(user, "contenu");
    const r = await fetchOfferContent(id);
    msg = r.status === "done" ? `Contenu récupéré (${r.method})` : `Contenu incomplet : ${r.error}`;
  } catch (e) {
    flash(to, "err", (e as Error).message);
  }
  revalidatePath("/contenus");
  revalidatePath("/candidatures");
  flash(to, "ok", msg);
}

export async function fetchContentsBulkAction(form: FormData) {
  const user = await requireUser();
  const ids = form.getAll("job_id").map(String).filter(Boolean).slice(0, 12);
  const to = back(form, "/candidatures");
  if (!ids.length) flash(to, "err", "Aucune offre sans contenu sur cette page");
  let r: Awaited<ReturnType<typeof fetchOfferContents>>;
  try {
    await assertOffers(user, ids);
    await consume(user, "contenu", ids.length);
    r = await fetchOfferContents(ids);
  } catch (e) {
    flash(to, "err", (e as Error).message);
  }
  revalidatePath("/contenus");
  revalidatePath("/candidatures");
  const msg = `${r.done} contenu(s) récupéré(s), ${r.failed} en échec${r.skipped ? `, ${r.skipped} non traité(s) (temps écoulé, relancez)` : ""}${r.errors.length ? ` — ${r.errors.slice(0, 2).join(" ; ")}` : ""}`;
  flash(to, r.failed && !r.done ? "err" : "ok", msg);
}

// ------------------------------------------------------------------ candidatures

export async function generateApplicationAction(form: FormData) {
  const user = await requireUser();
  const id = String(form.get("job_id"));
  const to = back(form, "/candidatures");
  const options = {
    language: String(form.get("language") ?? ""),
    design: String(form.get("design") ?? ""),
    length: String(form.get("length") ?? ""),
    instructions: String(form.get("instructions") ?? "").trim().slice(0, 2000),
  };
  let msg: string;
  try {
    await assertOffers(user, [id]);
    await consume(user, "ia");
    const r = await generateApplication(user.id, id, options);
    msg = `CV et lettre générés (${r.doc?.language}, design ${r.doc?.design})`;
  } catch (e) {
    flash(to, "err", (e as Error).message);
  }
  revalidatePath("/candidatures");
  revalidatePath("/contenus");
  flash(to, "ok", msg);
}

export async function analyzeOfferAction(form: FormData) {
  const user = await requireUser();
  const id = String(form.get("job_id"));
  const to = back(form, "/candidatures");
  const language = String(form.get("language") ?? "");
  let msg: string;
  try {
    await assertOffers(user, [id]);
    await consume(user, "ia");
    let content = await getOfferContent(id);
    if (!content || content.status !== "done") content = await fetchOfferContent(id);
    if (content.status !== "done") throw new Error(`Contenu de l'offre indisponible : ${content.error ?? "inconnu"}`);
    const r = await analyzeOffer(user.id, id, { language });
    const top = r.data.ats_keywords.filter((k) => k.tier === "tres_probable").length;
    msg = `Analyse terminée : adéquation ${r.match_score} %, ${top} mot(s)-clé(s) ATS très probable(s)`;
  } catch (e) {
    flash(to, "err", (e as Error).message);
  }
  revalidatePath("/candidatures");
  flash(to, "ok", msg);
}

// ------------------------------------------------------------------ recherche d'offres

export async function createSearchAction(form: FormData) {
  const user = await requireUser();
  const mode: SearchMode = form.get("mode") === "title" ? "title" : "skills";
  const source = String(form.get("source") ?? "manual");
  let terms: string[];
  if (mode === "skills" && source === "profile") {
    terms = (await profileSearchDefaults(user.id)).skills;
    if (!terms.length) flash("/recherche", "err", "La rubrique « Compétences » de la Base de parcours est vide");
  } else {
    terms = parseTerms(String(form.get(mode === "skills" ? "skills" : "titles") ?? ""));
  }
  if (!terms.length) flash("/recherche", "err", mode === "skills" ? "Indiquez au moins une compétence" : "Indiquez au moins un intitulé de poste");
  let id: number;
  try {
    await consume(user, "recherche");
    id = await createSearch(user.id, {
      mode,
      terms,
      country: String(form.get("country") ?? "FR"),
      location: String(form.get("location") ?? "").trim() || null,
      language: String(form.get("language") ?? "").trim() || null,
      maxQueries: Math.min(Math.max(Number(form.get("max_queries")) || 6, 1), 15),
    });
  } catch (e) {
    flash("/recherche", "err", (e as Error).message);
  }
  revalidatePath("/recherche");
  flash(`/recherche/${id}`, "ok", "Recherche préparée : vérifiez les requêtes puis lancez la collecte");
}

export async function launchSearchAction(form: FormData) {
  const user = await requireUser();
  const id = Number(form.get("id"));
  const to = `/recherche/${id}`;
  const s = await getSearch(user.id, id);
  if (!s) flash("/recherche", "err", "Recherche introuvable");
  const client = user.role !== "admin";
  const queries = parseTerms(String(form.get("queries") ?? "").replace(/[,;]/g, " ")).slice(0, client ? CLIENT_MAX_QUERIES : 30);
  if (!queries.length) flash(to, "err", "Au moins une requête est requise");
  const schedule = String(form.get("schedule") ?? "manual") as Schedule;
  const input: CampaignInput = {
    // le nom part dans BigQuery : pour un client, il ne dit rien de ses critères
    name: client ? `Recherche #${s.id}` : `Recherche #${s.id} — ${MODE_LABELS[s.mode].toLowerCase()} : ${s.terms.slice(0, 3).join(", ")}${s.terms.length > 3 ? "…" : ""}`.slice(0, 120),
    keywords: queries,
    country_code: s.country_code,
    location_name: s.location_name,
    location_code: null,
    language_code: s.language_code,
    depth: Math.min(Math.max(Number(form.get("depth")) || 20, 10), client ? CLIENT_MAX_DEPTH : 200),
    employment_type: form.getAll("employment_type").map(String),
    location_radius: null,
    priority: 1,
    schedule: !client && ["manual", "hourly", "daily", "weekly"].includes(schedule) ? schedule : "manual",
    active: true,
  };
  let msg: string;
  try {
    await consume(user, "collecte");
    let campaignId = s.campaign_id;
    if (campaignId && (await getCampaign(campaignId))) await updateCampaign(campaignId, input);
    else campaignId = await createCampaign(user.id, input);
    await attachCampaign(user.id, s.id, campaignId, queries);
    const r = await launchCampaign(campaignId, "recherche");
    msg = `Collecte lancée (run #${r.runId}) : ${r.tasksCreated} requête(s) — cliquez sur « Collecter les résultats » dans une minute`;
  } catch (e) {
    flash(to, "err", (e as Error).message);
  }
  revalidatePath("/recherche");
  revalidatePath("/campaigns");
  flash(to, "ok", msg);
}

export async function deleteSearchAction(form: FormData) {
  const user = await requireUser();
  await deleteSearch(user.id, Number(form.get("id")));
  revalidatePath("/recherche");
  flash("/recherche", "ok", "Recherche supprimée (la campagne et les offres sont conservées)");
}
