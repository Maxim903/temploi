/**
 * Analyse d'une offre face à la base de parcours, avant la rédaction du CV et de la lettre :
 *   - exigences de l'offre classées sans doublon ni oubli (technique / expérience / savoir-être / contexte / éliminatoire),
 *     chacune confrontée au parcours (couverte / partielle / non couverte, avec la preuve) ;
 *   - hypothèse sur ce que cherche vraiment le recruteur, 3 à 5 arguments les plus forts (80/20) ;
 *   - mots-clés ATS avec une probabilité calculée = estimation de l'IA × preuves textuelles dans l'annonce ;
 *   - pitch de 30 secondes et préparation d'entretien (histoires STAR).
 */
import * as z from "zod/v4";
import { db } from "./db";
import { model, structured, type Usage } from "./llm";
import { getOffer } from "./analytics";
import { getOfferContent, type OfferContentRow } from "./offer-content";
import { getProfile, profileAsText } from "./profile";
import { defaultLanguage, languageLabel } from "./conventions";
import { countryName } from "./countries";

// ------------------------------------------------------------------ schéma demandé à l'IA

const LlmAnalysisSchema = z.object({
  hypothesis: z.string().describe("en français : ce que le recruteur cherche avant tout, et pourquoi (2-3 phrases)"),
  requirements: z.array(
    z.object({
      category: z.enum(["technique", "experience", "savoir_etre", "contexte", "eliminatoire"]),
      requirement: z.string().describe("l'exigence, formulée brièvement en français"),
      importance: z.enum(["critique", "importante", "secondaire"]),
      status: z.enum(["couverte", "partielle", "non_couverte"]),
      evidence: z.string().describe("preuve précise tirée de la base de parcours (poste, réalisation, chiffre), ou vide"),
    }),
  ),
  top_matches: z.array(
    z.object({
      argument: z.string().describe("en français : un point fort du candidat pour CE poste"),
      proof: z.string().describe("la preuve factuelle tirée du parcours"),
    }),
  ),
  ats_keywords: z.array(
    z.object({
      keyword: z.string().describe("forme EXACTE telle qu'écrite dans l'annonce (orthographe, casse, sigle)"),
      variants: z.array(z.string()).describe("autres formes probables : sigle/forme longue, singulier/pluriel, traduction"),
      category: z.enum(["titre_poste", "competence", "outil", "certification", "diplome", "methode", "secteur", "langue", "savoir_etre"]),
      probability: z.number().describe("entre 0 et 1 : probabilité que l'ATS ou le recruteur filtre sur ce terme"),
      rationale: z.string().describe("en français, court : pourquoi ce terme est décisif"),
      in_profile: z.enum(["oui", "partiel", "non"]).describe("le parcours justifie-t-il honnêtement ce terme ?"),
      placement: z.string().describe("en français : où le placer (titre, accroche, compétences, expérience X, lettre)"),
    }),
  ),
  pitch: z.string().describe("pitch oral de 30 secondes, dans la langue des documents : réponse d'abord, puis 3 preuves"),
  interview: z.array(
    z.object({
      question: z.string().describe("question probable en entretien (français)"),
      story: z.string().describe("en français : quelle expérience raconter, au format STAR (Situation, Tâche, Action, Résultat)"),
    }),
  ),
});

// ------------------------------------------------------------------ résultat enrichi

export type AtsTier = "tres_probable" | "probable" | "possible";

export interface AtsKeyword {
  keyword: string;
  variants: string[];
  category: string;
  llm_probability: number;
  probability: number;
  tier: AtsTier;
  occurrences: number;
  in_title: boolean;
  in_requirements: boolean;
  rationale: string;
  in_profile: "oui" | "partiel" | "non";
  placement: string;
}

export interface Analysis {
  language: string;
  hypothesis: string;
  requirements: z.infer<typeof LlmAnalysisSchema>["requirements"];
  top_matches: z.infer<typeof LlmAnalysisSchema>["top_matches"];
  ats_keywords: AtsKeyword[];
  pitch: string;
  interview: z.infer<typeof LlmAnalysisSchema>["interview"];
  match_score: number;
  blockers: string[];
}

export interface AnalysisRow {
  job_id: string;
  data: Analysis;
  match_score: number;
  model: string | null;
  input_tokens: number;
  output_tokens: number;
  created_at: Date;
}

// ------------------------------------------------------------------ calculs déterministes

/** Normalise pour la recherche de termes : minuscules, sans accents, en gardant + # . (C++, C#, Node.js). */
export function normalize(s: string): string {
  return ` ${s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9+#.]+/g, " ")
    .replace(/\.(\s|$)/g, " ")
    .replace(/\s+/g, " ")
    .trim()} `;
}

export function countTerm(haystackNorm: string, term: string): number {
  const t = normalize(term);
  if (t.trim().length < 2) return 0;
  let n = 0;
  for (let i = haystackNorm.indexOf(t); i !== -1; i = haystackNorm.indexOf(t, i + t.length - 1)) n++;
  return n;
}

function clamp01(x: number): number {
  return Number.isFinite(x) ? Math.min(1, Math.max(0, x)) : 0;
}

/**
 * Probabilité finale d'un mot-clé ATS :
 *   preuve textuelle e = 0,5 s'il figure dans l'annonce, +0,15 par occurrence supplémentaire (max +0,3),
 *   +0,2 s'il est dans l'intitulé, +0,15 s'il est dans les exigences listées ; plafonnée à 1.
 *   final = 0,55 × estimation IA + 0,45 × e ; absent du texte → estimation IA × 0,6 (un ATS cherche des termes littéraux).
 */
export function scoreKeyword(llm: number, occurrences: number, inTitle: boolean, inRequirements: boolean): number {
  const p = clamp01(llm);
  if (occurrences === 0 && !inTitle) return Math.round(p * 0.6 * 100) / 100;
  const e = Math.min(1, 0.5 + Math.min(Math.max(occurrences - 1, 0), 2) * 0.15 + (inTitle ? 0.2 : 0) + (inRequirements ? 0.15 : 0));
  return Math.round((0.55 * p + 0.45 * e) * 100) / 100;
}

export function tierOf(p: number): AtsTier {
  return p >= 0.8 ? "tres_probable" : p >= 0.6 ? "probable" : "possible";
}

export const TIER_LABELS: Record<AtsTier, string> = {
  tres_probable: "Très probable",
  probable: "Probable",
  possible: "Possible",
};

const WEIGHT = { critique: 3, importante: 2, secondaire: 1 } as const;
const COVER = { couverte: 1, partielle: 0.5, non_couverte: 0 } as const;

export function matchScore(reqs: Analysis["requirements"]): number {
  const total = reqs.reduce((s, r) => s + WEIGHT[r.importance], 0);
  if (!total) return 0;
  return Math.round((reqs.reduce((s, r) => s + WEIGHT[r.importance] * COVER[r.status], 0) / total) * 100);
}

/** Présence des mots-clés ATS dans un texte généré (CV ou lettre). */
export function keywordCoverage(keywords: AtsKeyword[], text: string) {
  const norm = normalize(text);
  return keywords.map((k) => ({
    keyword: k.keyword,
    found: [k.keyword, ...k.variants].some((t) => countTerm(norm, t) > 0),
  }));
}

// ------------------------------------------------------------------ agent

const SYSTEM = `Tu es un expert du recrutement et des logiciels de tri de candidatures (ATS : Workday, Taleo, Greenhouse, Lever, SmartRecruiters…).
Tu analyses UNE offre face à la base de parcours d'un candidat, AVANT la rédaction de son CV et de sa lettre. Méthode :
1. Exigences : relève toutes les exigences de l'offre, chacune dans UNE seule catégorie (technique, experience, savoir_etre, contexte, eliminatoire),
   sans doublon ni oubli. Éliminatoire = condition sans laquelle la candidature est écartée (diplôme réglementé, langue, permis de travail, habilitation…).
   Pour chacune : importance (selon la place et l'insistance dans l'annonce) et statut face au parcours, avec la preuve exacte.
   Sois strict et honnête : « couverte » seulement avec une preuve claire dans le parcours.
2. Hypothèse : en 2-3 phrases, ce que le recruteur cherche avant tout et le problème que ce recrutement doit résoudre.
3. Arguments : les 3 à 5 points forts du candidat qui pèsent le plus pour ce poste (20 % des arguments qui font 80 % de la décision), chacun avec sa preuve.
4. Mots-clés ATS : uniquement les termes sur lesquels un ATS ou un recruteur filtrera très probablement (8 à 20 termes) :
   intitulé du poste, compétences techniques, outils/logiciels, certifications, diplômes, méthodes, langues exigées.
   Écris-les EXACTEMENT comme dans l'annonce (les ATS cherchent des correspondances littérales), ajoute les variantes utiles (sigle ↔ forme longue,
   traduction si les documents seront dans une autre langue). Évite les termes génériques (« motivé », « dynamique ») sauf s'ils sont martelés.
   probability : ta probabilité que ce terme soit filtrant. in_profile : le parcours le justifie-t-il honnêtement ?
5. Pitch : 30 secondes à l'oral, la réponse d'abord (« je suis la bonne personne parce que… ») puis 3 preuves.
6. Entretien : 4 à 6 questions probables, et pour chacune l'expérience du parcours à raconter au format STAR.
N'invente rien sur le candidat. Rédige l'analyse en français (sauf le pitch et les mots-clés, voir consignes).`;

export async function getAnalysis(userId: number, jobId: string): Promise<AnalysisRow | null> {
  const sql = await db();
  const [row] = await sql<AnalysisRow[]>`SELECT * FROM user_analyses WHERE user_id = ${userId} AND job_id = ${jobId}`;
  return row ?? null;
}

export async function getAnalysisScores(userId: number, jobIds: string[]): Promise<Map<string, number>> {
  if (!jobIds.length) return new Map();
  const sql = await db();
  const rows = await sql<{ job_id: string; match_score: number }[]>`
    SELECT job_id, match_score FROM user_analyses WHERE user_id = ${userId} AND job_id = ANY(${jobIds})`;
  return new Map(rows.map((r) => [r.job_id, r.match_score]));
}

/** Tous les scores d'adéquation (pour trier la liste des candidatures). */
export async function allAnalysisScores(userId: number): Promise<{ ids: string[]; values: number[] }> {
  const sql = await db();
  const rows = await sql<{ job_id: string; match_score: number }[]>`SELECT job_id, match_score FROM user_analyses WHERE user_id = ${userId}`;
  return { ids: rows.map((r) => r.job_id), values: rows.map((r) => r.match_score) };
}

/** Analyse à refaire si le parcours ou l'annonce ont changé depuis, ou si la langue demandée diffère. */
export async function analysisIsFresh(userId: number, a: AnalysisRow | null, content: OfferContentRow, lang: string): Promise<boolean> {
  if (!a) return false;
  const { updated_at } = await getProfile(userId);
  const t = new Date(a.created_at).getTime();
  return (
    a.data.language === lang &&
    (!updated_at || new Date(updated_at).getTime() <= t) &&
    (!content.fetched_at || new Date(content.fetched_at).getTime() <= t)
  );
}

export async function analyzeOffer(userId: number, jobId: string, opts: { language?: string } = {}): Promise<AnalysisRow & { usage: Usage }> {
  const content = await getOfferContent(jobId);
  if (!content || content.status !== "done") throw new Error("Récupérez d'abord le contenu de l'offre");
  const offer = await getOffer(jobId);
  const { profile } = await getProfile(userId);
  const country = offer?.country_code ?? content.country_code ?? "";
  const lang = opts.language || defaultLanguage(country);
  const d = content.data;

  const text = [
    `<consignes>
Langue des futurs documents (CV, lettre) : ${languageLabel(lang)} (${lang}). Langue de l'annonce : ${content.language ?? "?"}.
Pitch dans la langue des documents. Mots-clés dans la forme exacte de l'annonce ; si la langue des documents diffère, mets la traduction usuelle en variante.
</consignes>`,
    `<offre>
Intitulé : ${d?.title || offer?.title || content.title}
Employeur : ${d?.employer_name || content.employer_name} — ${d?.sector ?? ""}
Lieu : ${d?.location || content.location} — ${countryName(country)}
Séniorité : ${content.seniority ?? ""} ; domaine : ${content.domain ?? ""}

${content.content ?? ""}
</offre>`,
    `<base_de_parcours>\n${profileAsText(profile)}\n</base_de_parcours>`,
    "Analyse cette offre pour ce candidat.",
  ].join("\n\n");

  const { data, usage } = await structured({ system: SYSTEM, text, schema: LlmAnalysisSchema, effort: "medium" });

  // preuves textuelles pour les mots-clés ATS
  const offerNorm = normalize(`${content.content ?? ""}\n${d?.description_markdown ?? ""}`);
  const titleNorm = normalize(`${d?.title ?? ""} ${offer?.title ?? ""} ${content.title ?? ""}`);
  const reqNorm = normalize([...(d?.requirements ?? []), ...(d?.skills ?? []), ...(d?.nice_to_have ?? [])].join("\n"));
  const seen = new Set<string>();
  const ats: AtsKeyword[] = [];
  for (const k of data.ats_keywords) {
    const key = normalize(k.keyword);
    if (!k.keyword.trim() || seen.has(key)) continue;
    seen.add(key);
    const terms = [k.keyword, ...k.variants];
    const occurrences = Math.max(...terms.map((t) => countTerm(offerNorm, t)));
    const inTitle = terms.some((t) => countTerm(titleNorm, t) > 0);
    const inReq = terms.some((t) => countTerm(reqNorm, t) > 0);
    const probability = scoreKeyword(k.probability, occurrences, inTitle, inReq);
    ats.push({
      ...k,
      llm_probability: clamp01(k.probability),
      probability,
      tier: tierOf(probability),
      occurrences,
      in_title: inTitle,
      in_requirements: inReq,
    });
  }
  ats.sort((a, b) => b.probability - a.probability);

  const analysis: Analysis = {
    language: lang,
    hypothesis: data.hypothesis,
    requirements: data.requirements,
    top_matches: data.top_matches.slice(0, 5),
    ats_keywords: ats,
    pitch: data.pitch,
    interview: data.interview,
    match_score: matchScore(data.requirements),
    blockers: data.requirements.filter((r) => r.category === "eliminatoire" && r.status === "non_couverte").map((r) => r.requirement),
  };

  const sql = await db();
  const [row] = await sql<AnalysisRow[]>`
    INSERT INTO user_analyses (user_id, job_id, data, match_score, model, input_tokens, output_tokens, created_at)
    VALUES (${userId}, ${jobId}, ${sql.json(analysis as never)}, ${analysis.match_score}, ${model()}, ${usage.input_tokens}, ${usage.output_tokens}, now())
    ON CONFLICT (user_id, job_id) DO UPDATE SET data = EXCLUDED.data, match_score = EXCLUDED.match_score, model = EXCLUDED.model,
      input_tokens = EXCLUDED.input_tokens, output_tokens = EXCLUDED.output_tokens, created_at = now()
    RETURNING *`;
  return { ...row, usage };
}

/** Bloc transmis à l'agent de rédaction. */
export function analysisForPrompt(a: Analysis): string {
  const kw = (tier: AtsTier) =>
    a.ats_keywords
      .filter((k) => k.tier === tier)
      .map((k) => `- « ${k.keyword} »${k.variants.length ? ` (variantes : ${k.variants.join(", ")})` : ""} — justifié par le parcours : ${k.in_profile} — placement : ${k.placement}`)
      .join("\n") || "- (aucun)";
  return `Hypothèse (ce que cherche le recruteur) : ${a.hypothesis}

Arguments les plus forts, à mettre au centre du CV et de la lettre :
${a.top_matches.map((m, i) => `${i + 1}. ${m.argument} — preuve : ${m.proof}`).join("\n")}

Exigences non couvertes (ne jamais les revendiquer) :
${a.requirements.filter((r) => r.status === "non_couverte").map((r) => `- ${r.requirement}`).join("\n") || "- (aucune)"}

Mots-clés ATS TRÈS PROBABLES :
${kw("tres_probable")}

Mots-clés ATS probables :
${kw("probable")}`;
}
