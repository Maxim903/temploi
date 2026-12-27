/**
 * Recherche d'offres par compétences ou par intitulé de poste visé.
 *  1. L'agent transforme les compétences (de la Base de parcours ou saisies) ou les intitulés
 *     en un plan : compétences normalisées, intitulés cibles, requêtes Google Jobs dans la langue du pays.
 *  2. Les requêtes deviennent une campagne DataForSEO (collecte habituelle).
 *  3. Les offres collectées sont classées par correspondance avec les compétences / intitulés.
 */
import * as z from "zod/v4";
import { db } from "./db";
import { model, structured, type Usage } from "./llm";
import { countryName, getCountry } from "./countries";
import { languageLabel } from "./conventions";
import { getProfile } from "./profile";
import { countTerm, normalize } from "./analysis";
import { searchOffersUncached, type OfferRow } from "./analytics";
import { getContentTexts } from "./offer-content";

export type SearchMode = "skills" | "title";
export const MODE_LABELS: Record<SearchMode, string> = {
  skills: "Par compétences",
  title: "Par intitulé de poste",
};

export const PlanSchema = z.object({
  skills: z
    .array(
      z.object({
        name: z.string().describe("compétence sous sa forme la plus courante dans les annonces"),
        variants: z.array(z.string()).describe("synonymes, sigles, traductions, orthographes alternatives"),
        weight: z.number().int().min(1).max(3).describe("3 = cœur de métier, 2 = importante, 1 = secondaire"),
      }),
    )
    .describe("compétences qui serviront à classer les offres"),
  titles: z
    .array(
      z.object({
        title: z.string().describe("intitulé de poste tel qu'il est publié dans la langue des annonces"),
        variants: z.array(z.string()).describe("variantes d'intitulé (synonymes, féminin, anglais courant, sigles)"),
        why: z.string().describe("pourquoi cet intitulé correspond (une phrase)"),
      }),
    )
    .describe("intitulés de poste cibles"),
  queries: z
    .array(
      z.object({
        query: z.string().describe("requête Google Jobs courte (2 à 5 mots), dans la langue des annonces du pays"),
        type: z.enum(["intitule", "competences"]),
        why: z.string(),
      }),
    )
    .describe("requêtes à lancer, de la plus pertinente à la moins pertinente"),
  summary: z.string().describe("2–3 phrases : la stratégie de recherche retenue"),
});
export type SearchPlan = z.infer<typeof PlanSchema>;

export interface SearchRow {
  id: number;
  mode: SearchMode;
  terms: string[];
  country_code: string;
  location_name: string | null;
  language_code: string;
  plan: SearchPlan;
  campaign_id: number | null;
  model: string | null;
  input_tokens: number;
  output_tokens: number;
  created_at: Date;
}

/** Découpe une saisie libre (une compétence ou un intitulé par ligne, virgule ou point-virgule). */
export function parseTerms(text: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of text.split(/[\n;,•·|]+/)) {
    const t = raw
      .replace(/^[\s\-*–—>]+/, "")
      .replace(/\s*\((?:niveau|level|avancé|intermédiaire|débutant|expert|notions?)[^)]*\)/gi, "")
      .replace(/\s*[:–—-]\s*(?:avancé|intermédiaire|débutant|expert|notions?|courant|bilingue|natif)\s*$/i, "")
      .trim();
    if (t.length < 2 || t.length > 80) continue;
    const k = normalize(t);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(t);
  }
  return out.slice(0, 60);
}

/** Compétences et intitulé visé tirés de la Base de parcours. */
export async function profileSearchDefaults(userId: number): Promise<{ skills: string[]; titles: string[]; hasProfile: boolean }> {
  const { profile } = await getProfile(userId);
  const titles = parseTerms([profile.identity.headline].filter(Boolean).join("\n"));
  return { skills: parseTerms(profile.skills), titles, hasProfile: Boolean(profile.skills.trim() || profile.experiences.trim()) };
}

const SYSTEM = `Tu es un chasseur de têtes expert du marché de l'emploi international et de Google Jobs.
On te donne soit des COMPÉTENCES (recherche par compétences), soit des INTITULÉS DE POSTE visés (recherche par intitulé),
un pays et la langue des annonces. Tu prépares une recherche d'offres.

Règles :
- Les requêtes sont envoyées telles quelles à Google Jobs : courtes (2 à 5 mots), sans opérateur, sans guillemets,
  sans lieu (le lieu est géré à part), dans la langue réellement utilisée par les recruteurs de ce pays
  (ex. « data analyst » est courant en France ; « Datenanalyst » en Allemagne).
- Recherche par compétences : déduis les intitulés de poste qui mobilisent le plus ces compétences (les plus réalistes
  d'abord, en tenant compte du niveau suggéré par le parcours s'il est fourni), puis propose aussi quelques requêtes
  combinant 2–3 compétences cœur de métier (Google Jobs les cherche dans le texte des annonces).
  « skills » reprend les compétences fournies, normalisées, avec leurs variantes ; n'invente pas de compétence.
- Recherche par intitulé : garde les intitulés fournis, ajoute les synonymes réellement publiés (féminin, anglais
  courant, variantes de séniorité si pertinent) ; « skills » liste les compétences typiquement exigées pour ces postes
  (elles servent seulement à classer les offres).
- Pas de doublon ni de quasi-doublon entre requêtes. Respecte le nombre maximal de requêtes demandé.`;

export async function planSearch(input: {
  mode: SearchMode;
  terms: string[];
  country: string;
  language: string;
  maxQueries: number;
  context?: string;
}): Promise<{ plan: SearchPlan; usage: Usage }> {
  const text = [
    `Type de recherche : ${MODE_LABELS[input.mode]}`,
    `${input.mode === "skills" ? "Compétences" : "Intitulés visés"} :\n${input.terms.map((t) => `- ${t}`).join("\n")}`,
    `Pays : ${countryName(input.country)} (${input.country})`,
    `Langue des annonces : ${languageLabel(input.language)} (${input.language})`,
    `Nombre maximal de requêtes : ${input.maxQueries}`,
    input.context ? `<parcours>\n${input.context}\n</parcours>` : "",
  ]
    .filter(Boolean)
    .join("\n\n");
  const { data, usage } = await structured({ system: SYSTEM, text, schema: PlanSchema, effort: "low", maxTokens: 8000 });
  // dédoublonnage + plafond, au cas où
  const seen = new Set<string>();
  data.queries = data.queries
    .map((q) => ({ ...q, query: q.query.replace(/["«»]/g, "").trim() }))
    .filter((q) => q.query && !seen.has(normalize(q.query)) && seen.add(normalize(q.query)))
    .slice(0, input.maxQueries);
  return { plan: data, usage };
}

/** Prépare et enregistre une recherche ; renvoie son identifiant. */
export async function createSearch(userId: number, input: {
  mode: SearchMode;
  terms: string[];
  country: string;
  location: string | null;
  language: string | null;
  maxQueries: number;
}): Promise<number> {
  if (!input.terms.length) throw new Error(input.mode === "skills" ? "Aucune compétence fournie" : "Aucun intitulé fourni");
  const country = input.country.toUpperCase();
  const language = input.language || getCountry(country)?.lang || "fr";
  let context: string | undefined;
  if (input.mode === "skills") {
    const { profile } = await getProfile(userId);
    context = [profile.identity.headline, profile.summary, profile.preferences].filter((s) => s.trim()).join("\n").slice(0, 3000) || undefined;
  }
  const { plan, usage } = await planSearch({ mode: input.mode, terms: input.terms, country, language, maxQueries: input.maxQueries, context });
  const sql = await db();
  const [row] = await sql<{ id: number }[]>`
    INSERT INTO searches (user_id, mode, terms, country_code, location_name, language_code, plan, model, input_tokens, output_tokens)
    VALUES (${userId}, ${input.mode}, ${input.terms}, ${country}, ${input.location}, ${language}, ${sql.json(plan as never)},
      ${model()}, ${usage.input_tokens}, ${usage.output_tokens})
    RETURNING id`;
  return row.id;
}

export async function getSearch(userId: number, id: number): Promise<SearchRow | null> {
  const sql = await db();
  const [row] = await sql<SearchRow[]>`SELECT * FROM searches WHERE id = ${id} AND user_id = ${userId}`;
  return row ?? null;
}

export async function listSearches(userId: number, limit = 30): Promise<SearchRow[]> {
  const sql = await db();
  return sql<SearchRow[]>`SELECT * FROM searches WHERE user_id = ${userId} ORDER BY id DESC LIMIT ${limit}`;
}

export async function deleteSearch(userId: number, id: number): Promise<void> {
  const sql = await db();
  await sql`DELETE FROM searches WHERE id = ${id} AND user_id = ${userId}`;
}

export async function attachCampaign(userId: number, id: number, campaignId: number, queries: string[]): Promise<void> {
  const sql = await db();
  const s = await getSearch(userId, id);
  if (!s) return;
  const byQuery = new Map(s.plan.queries.map((q) => [normalize(q.query), q]));
  const plan: SearchPlan = {
    ...s.plan,
    queries: queries.map((q) => byQuery.get(normalize(q)) ?? { query: q, type: s.mode === "skills" ? "competences" : "intitule", why: "ajoutée à la main" }),
  };
  await sql`UPDATE searches SET campaign_id = ${campaignId}, plan = ${sql.json(plan as never)} WHERE id = ${id} AND user_id = ${userId}`;
}

// ------------------------------------------------------------------ classement

const STOP = new Set(
  "de du des la le les l d un une et en au aux a pour par sur avec h f hf m w x mwd mfd dans the of and for to in at an or with".split(" "),
);

function tokens(s: string): string[] {
  return normalize(s)
    .trim()
    .split(" ")
    .filter((t) => t.length >= 2 && !STOP.has(t));
}

/** Correspondance d'un intitulé d'offre avec un intitulé cible : 1 si contenu tel quel, sinon part des mots cibles retrouvés. */
export function titleSimilarity(offerTitle: string, target: string): number {
  const o = normalize(offerTitle);
  if (countTerm(o, target) > 0) return 1;
  const tt = tokens(target);
  if (!tt.length) return 0;
  const ot = new Set(tokens(offerTitle));
  const hit = tt.filter((t) => ot.has(t) || [...ot].some((w) => w.length >= 5 && t.length >= 5 && (w.startsWith(t) || t.startsWith(w)))).length;
  return Math.round((hit / tt.length) * 0.9 * 100) / 100;
}

export interface RankedOffer extends OfferRow {
  score: number;
  title_score: number;
  best_title: string | null;
  skill_score: number | null;
  skills_found: string[];
  skills_missing: string[];
  has_content: boolean;
}

/**
 * Score /100 :
 *  - compétences : somme des poids des compétences trouvées (nom ou variante) dans l'intitulé + le contenu complet / poids total ;
 *  - intitulé : meilleure similarité avec les intitulés cibles et leurs variantes ;
 *  - par compétences : 75 % compétences + 25 % intitulé si le contenu est connu, sinon 80 % de l'intitulé (estimation) ;
 *  - par intitulé : 70 % intitulé + 30 % compétences si le contenu est connu, sinon 100 % intitulé.
 */
export function rankOffer(offer: OfferRow, plan: SearchPlan, mode: SearchMode, content: string | null): RankedOffer {
  const title = offer.title ?? "";
  let titleScore = 0;
  let bestTitle: string | null = null;
  for (const t of plan.titles) {
    for (const v of [t.title, ...t.variants]) {
      const s = titleSimilarity(title, v);
      if (s > titleScore) {
        titleScore = s;
        bestTitle = t.title;
      }
    }
  }
  const hay = normalize(`${title}\n${content ?? ""}`);
  const found: string[] = [];
  const missing: string[] = [];
  let got = 0;
  let total = 0;
  for (const s of plan.skills) {
    total += s.weight;
    if ([s.name, ...s.variants].some((v) => countTerm(hay, v) > 0)) {
      got += s.weight;
      found.push(s.name);
    } else missing.push(s.name);
  }
  const skillScore = total ? got / total : 0;
  const hasContent = Boolean(content && content.length > 200);
  let score: number;
  if (mode === "skills") score = hasContent ? 0.75 * skillScore + 0.25 * titleScore : Math.max(0.8 * titleScore, skillScore);
  else score = hasContent ? 0.7 * titleScore + 0.3 * skillScore : titleScore;
  return {
    ...offer,
    score: Math.round(score * 100),
    title_score: Math.round(titleScore * 100),
    best_title: bestTitle,
    skill_score: hasContent || found.length ? Math.round(skillScore * 100) : null,
    skills_found: found,
    skills_missing: missing,
    has_content: hasContent,
  };
}

/** Offres classées : celles de la campagne de la recherche, ou toutes les offres du pays visibles par l'utilisateur. */
export async function rankedResults(
  s: SearchRow,
  opts: { scope: "search" | "all"; minScore: number; since?: number; campaignIds: number[] | null },
): Promise<{ rows: RankedOffer[]; scanned: number }> {
  if (opts.scope === "search" && !s.campaign_id) return { rows: [], scanned: 0 };
  const { rows } = await searchOffersUncached(
    {
      campaignIds: opts.campaignIds,
      since: opts.since,
      ...(opts.scope === "search" ? { campaignId: s.campaign_id } : { country: s.country_code }),
    },
    1500,
    0,
  );
  const contents = await getContentTexts(rows.map((r) => r.job_id));
  const ranked = rows
    .map((r) => rankOffer(r, s.plan, s.mode, contents.get(r.job_id) ?? null))
    .filter((r) => r.score >= opts.minScore)
    .sort((a, b) => b.score - a.score || b.skills_found.length - a.skills_found.length || (a.first_seen_at < b.first_seen_at ? 1 : -1));
  return { rows: ranked, scanned: rows.length };
}
