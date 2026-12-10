"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { extractProfile, getProfile, mergeProfiles, profileFromForm, saveProfile } from "@/lib/profile";
import { fetchOfferContent, fetchOfferContents, getOfferContent } from "@/lib/offer-content";
import { generateApplication } from "@/lib/applications";
import { analyzeOffer } from "@/lib/analysis";

function flash(path: string, kind: "ok" | "err", msg: string): never {
  const sep = path.includes("?") ? "&" : "?";
  redirect(`${path}${sep}${kind}=${encodeURIComponent(msg)}`);
}

function back(form: FormData, fallback: string): string {
  const b = String(form.get("back") ?? "");
  if (!b.startsWith("/")) return fallback;
  // retire les messages précédents pour ne pas les accumuler
  const u = new URL(b, "http://local");
  u.searchParams.delete("ok");
  u.searchParams.delete("err");
  return u.pathname + u.search;
}

// ------------------------------------------------------------------ base de parcours

export async function saveProfileAction(form: FormData) {
  await saveProfile(profileFromForm(form));
  revalidatePath("/parcours");
  flash("/parcours", "ok", "Base de parcours enregistrée");
}

export async function importProfileAction(form: FormData) {
  const mode = form.get("mode") === "replace" ? "replace" : "fill";
  const text = String(form.get("text") ?? "").trim();
  const file = form.get("file");
  let pdfBase64: string | undefined;
  let extraText = "";
  if (file instanceof File && file.size > 0) {
    if (file.size > 20 * 1024 * 1024) flash("/parcours", "err", "Fichier trop volumineux (20 Mo max)");
    const buf = Buffer.from(await file.arrayBuffer());
    if (file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf")) pdfBase64 = buf.toString("base64");
    else extraText = buf.toString("utf8");
  }
  if (!pdfBase64 && !text && !extraText) flash("/parcours", "err", "Ajoutez un PDF ou collez du texte");
  let msg: string;
  try {
    const incoming = await extractProfile({ pdfBase64, text: [text, extraText].filter(Boolean).join("\n\n") });
    const { profile } = await getProfile();
    await saveProfile(mergeProfiles(profile, incoming, mode));
    msg = mode === "replace" ? "Parcours importé (champs remplacés)" : "Parcours importé (champs vides complétés)";
  } catch (e) {
    flash("/parcours", "err", (e as Error).message);
  }
  revalidatePath("/parcours");
  flash("/parcours", "ok", `${msg} — relisez et enregistrez`);
}

// ------------------------------------------------------------------ contenu des offres

export async function fetchContentAction(form: FormData) {
  const id = String(form.get("job_id"));
  const to = back(form, "/contenus");
  let msg: string;
  try {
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
  const ids = form.getAll("job_id").map(String).filter(Boolean).slice(0, 12);
  const to = back(form, "/candidatures");
  if (!ids.length) flash(to, "err", "Aucune offre sans contenu sur cette page");
  const r = await fetchOfferContents(ids);
  revalidatePath("/contenus");
  revalidatePath("/candidatures");
  const msg = `${r.done} contenu(s) récupéré(s), ${r.failed} en échec${r.skipped ? `, ${r.skipped} non traité(s) (temps écoulé, relancez)` : ""}${r.errors.length ? ` — ${r.errors.slice(0, 2).join(" ; ")}` : ""}`;
  flash(to, r.failed && !r.done ? "err" : "ok", msg);
}

// ------------------------------------------------------------------ candidatures

export async function generateApplicationAction(form: FormData) {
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
    const r = await generateApplication(id, options);
    msg = `CV et lettre générés (${r.doc?.language}, design ${r.doc?.design})`;
  } catch (e) {
    flash(to, "err", (e as Error).message);
  }
  revalidatePath("/candidatures");
  revalidatePath("/contenus");
  flash(to, "ok", msg);
}

export async function analyzeOfferAction(form: FormData) {
  const id = String(form.get("job_id"));
  const to = back(form, "/candidatures");
  const language = String(form.get("language") ?? "");
  let msg: string;
  try {
    let content = await getOfferContent(id);
    if (!content || content.status !== "done") content = await fetchOfferContent(id);
    if (content.status !== "done") throw new Error(`Contenu de l'offre indisponible : ${content.error ?? "inconnu"}`);
    const r = await analyzeOffer(id, { language });
    const top = r.data.ats_keywords.filter((k) => k.tier === "tres_probable").length;
    msg = `Analyse terminée : adéquation ${r.match_score} %, ${top} mot(s)-clé(s) ATS très probable(s)`;
  } catch (e) {
    flash(to, "err", (e as Error).message);
  }
  revalidatePath("/candidatures");
  flash(to, "ok", msg);
}
