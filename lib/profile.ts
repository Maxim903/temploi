/** Base de parcours : tout le matériau factuel utilisé par l'agent pour rédiger CV et lettres. */
import * as z from "zod/v4";
import { db } from "./db";
import { structured } from "./claude";

export const IDENTITY_FIELDS = [
  { key: "full_name", label: "Nom complet" },
  { key: "headline", label: "Titre / métier visé" },
  { key: "email", label: "E-mail" },
  { key: "phone", label: "Téléphone" },
  { key: "address", label: "Adresse (facultative)" },
  { key: "city", label: "Ville" },
  { key: "country", label: "Pays de résidence" },
  { key: "linkedin", label: "LinkedIn" },
  { key: "website", label: "Site / portfolio" },
  { key: "github", label: "GitHub" },
  { key: "birth_date", label: "Date de naissance (utilisée seulement là où c'est l'usage)" },
  { key: "nationality", label: "Nationalité / permis de travail" },
  { key: "driving_license", label: "Permis de conduire" },
  { key: "photo_url", label: "URL d'une photo (facultative, pays où c'est l'usage)" },
] as const;

export const SECTION_FIELDS = [
  { key: "summary", label: "Résumé / accroche", rows: 4, hint: "Qui vous êtes en quelques lignes, vos points forts." },
  {
    key: "experiences",
    label: "Expériences professionnelles",
    rows: 16,
    hint: "Une expérience par bloc : poste — entreprise — lieu — dates (MM/AAAA) puis missions et résultats chiffrés. Soyez exhaustif : l'agent sélectionne.",
  },
  { key: "education", label: "Formation", rows: 8, hint: "Diplôme — établissement — lieu — dates — mention, spécialité, mémoire…" },
  { key: "skills", label: "Compétences", rows: 6, hint: "Techniques, outils, méthodes, soft skills (avec niveau si utile)." },
  { key: "languages", label: "Langues", rows: 3, hint: "Langue — niveau (CECRL A1–C2, certifications TOEIC/IELTS…)." },
  { key: "certifications", label: "Certifications / habilitations", rows: 3, hint: "" },
  { key: "projects", label: "Projets", rows: 6, hint: "Projets personnels, académiques ou pro marquants, avec liens." },
  { key: "achievements", label: "Réalisations clés (chiffrées)", rows: 5, hint: "Vos meilleures preuves : chiffres, prix, résultats." },
  { key: "publications", label: "Publications / conférences", rows: 3, hint: "" },
  { key: "volunteering", label: "Engagements / bénévolat", rows: 3, hint: "" },
  { key: "interests", label: "Centres d'intérêt", rows: 2, hint: "" },
  {
    key: "preferences",
    label: "Objectifs et préférences",
    rows: 4,
    hint: "Postes visés, mobilité, disponibilité, prétentions salariales, télétravail, ton souhaité pour les lettres…",
  },
  { key: "extra", label: "Notes libres pour l'agent", rows: 4, hint: "Tout ce qui peut aider : anecdotes, motivations, contraintes, choses à ne jamais mentionner." },
] as const;

export type IdentityKey = (typeof IDENTITY_FIELDS)[number]["key"];
export type SectionKey = (typeof SECTION_FIELDS)[number]["key"];
export type Profile = { identity: Record<IdentityKey, string> } & Record<SectionKey, string>;

export function emptyProfile(): Profile {
  return {
    identity: Object.fromEntries(IDENTITY_FIELDS.map((f) => [f.key, ""])) as Record<IdentityKey, string>,
    ...(Object.fromEntries(SECTION_FIELDS.map((f) => [f.key, ""])) as Record<SectionKey, string>),
  };
}

function normalize(raw: unknown): Profile {
  const p = emptyProfile();
  const r = (raw ?? {}) as Record<string, unknown>;
  const id = (r.identity ?? {}) as Record<string, unknown>;
  for (const f of IDENTITY_FIELDS) p.identity[f.key] = String(id[f.key] ?? "");
  for (const f of SECTION_FIELDS) p[f.key] = String(r[f.key] ?? "");
  return p;
}

export async function getProfile(): Promise<{ profile: Profile; updated_at: Date | null }> {
  const sql = await db();
  const [row] = await sql<{ data: unknown; updated_at: Date }[]>`SELECT data, updated_at FROM profile WHERE id = 1`;
  return { profile: normalize(row?.data), updated_at: row?.updated_at ?? null };
}

export async function saveProfile(p: Profile): Promise<void> {
  const sql = await db();
  const data = normalize(p);
  await sql`
    INSERT INTO profile (id, data, updated_at) VALUES (1, ${sql.json(data as never)}, now())
    ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = now()`;
}

export function profileFromForm(form: FormData): Profile {
  const p = emptyProfile();
  for (const f of IDENTITY_FIELDS) p.identity[f.key] = String(form.get(`identity.${f.key}`) ?? "").trim();
  for (const f of SECTION_FIELDS) p[f.key] = String(form.get(f.key) ?? "").trim();
  return p;
}

/** Score de complétude simple pour guider l'utilisateur. */
export function completeness(p: Profile): { score: number; missing: string[] } {
  const required: [string, string][] = [
    [p.identity.full_name, "Nom"],
    [p.identity.email, "E-mail"],
    [p.identity.phone, "Téléphone"],
    [p.identity.city, "Ville"],
    [p.summary, "Résumé"],
    [p.experiences, "Expériences"],
    [p.education, "Formation"],
    [p.skills, "Compétences"],
    [p.languages, "Langues"],
  ];
  const missing = required.filter(([v]) => !v.trim()).map(([, l]) => l);
  return { score: Math.round(((required.length - missing.length) / required.length) * 100), missing };
}

export function profileAsText(p: Profile): string {
  const id = IDENTITY_FIELDS.filter((f) => p.identity[f.key]).map((f) => `- ${f.label} : ${p.identity[f.key]}`);
  const sections = SECTION_FIELDS.filter((f) => p[f.key].trim()).map((f) => `## ${f.label}\n${p[f.key].trim()}`);
  return [`## Identité\n${id.join("\n") || "(vide)"}`, ...sections].join("\n\n");
}

// --------------------------------------------------------------- import d'un CV existant

const ImportSchema = z.object({
  identity: z.object(Object.fromEntries(IDENTITY_FIELDS.map((f) => [f.key, z.string()])) as Record<IdentityKey, z.ZodString>),
  ...(Object.fromEntries(SECTION_FIELDS.map((f) => [f.key, z.string()])) as Record<SectionKey, z.ZodString>),
});

const IMPORT_SYSTEM = `Tu extrais le parcours d'une personne à partir de documents qu'elle fournit (CV, profil LinkedIn, notes).
Remplis chaque champ en français, en texte brut lisible (pas de JSON imbriqué, pas de markdown lourd ; tirets autorisés).
Règles :
- Ne jamais inventer : uniquement ce qui figure dans les documents. Champ absent → chaîne vide.
- experiences : une expérience par bloc séparé d'une ligne vide, première ligne « Poste — Entreprise — Lieu — MM/AAAA à MM/AAAA (ou « aujourd'hui ») », puis les missions et résultats en tirets, sans rien perdre (chiffres compris).
- education : même logique, un diplôme par bloc.
- Conserver les noms propres, outils et chiffres à l'identique.
- Les dates de naissance, nationalité, photo : seulement si présentes.`;

export async function extractProfile(input: { text?: string; pdfBase64?: string }) {
  const content: Parameters<typeof structured>[0]["content"] = [];
  if (input.pdfBase64) {
    content.push({ type: "document", source: { type: "base64", media_type: "application/pdf", data: input.pdfBase64 } });
  }
  content.push({
    type: "text",
    text: `Extrais le parcours de ${input.pdfBase64 ? "ce document" : "ce texte"}.${input.text ? `\n\n<documents>\n${input.text}\n</documents>` : ""}`,
  });
  const { data } = await structured({ system: IMPORT_SYSTEM, content, schema: ImportSchema, effort: "low" });
  return normalize(data);
}

/** Fusionne un profil importé : "fill" ne remplit que les champs vides, "replace" écrase avec les champs non vides. */
export function mergeProfiles(base: Profile, incoming: Profile, mode: "fill" | "replace"): Profile {
  const out = normalize(base);
  for (const f of IDENTITY_FIELDS) {
    const v = incoming.identity[f.key];
    if (v && (mode === "replace" || !out.identity[f.key])) out.identity[f.key] = v;
  }
  for (const f of SECTION_FIELDS) {
    const v = incoming[f.key];
    if (v && (mode === "replace" || !out[f.key])) out[f.key] = v;
  }
  return out;
}
