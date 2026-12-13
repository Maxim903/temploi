/**
 * Agent « contenu des offres » :
 *   1. lit l'offre (BigQuery v_offers) ;
 *   2. télécharge la page source (JSON-LD JobPosting si présent, sinon texte de la page) ;
 *   3. si la page est inaccessible ou trop pauvre, l'IA (Gemini par défaut) cherche l'annonce sur le web ;
 *   4. l'IA structure l'annonce (missions, exigences, domaine, langue…) → Postgres offer_contents.
 */
import * as z from "zod/v4";
import { db } from "./db";
import { getOffer } from "./analytics";
import { provider, structured, webResearch, type Usage } from "./llm";
import { DOMAINS, SENIORITIES } from "./conventions";

export interface OfferContentRow {
  job_id: string;
  status: "pending" | "done" | "error";
  title: string | null;
  employer_name: string | null;
  location: string | null;
  country_code: string | null;
  source_url: string | null;
  fetched_url: string | null;
  method: string | null;
  language: string | null;
  domain: string | null;
  seniority: string | null;
  content: string | null;
  data: OfferData | null;
  error: string | null;
  input_tokens: number;
  output_tokens: number;
  fetched_at: Date | null;
  created_at: Date;
}

export const OfferSchema = z.object({
  found: z.boolean().describe("true si le texte contient bien l'annonce de ce poste"),
  title: z.string(),
  employer_name: z.string(),
  location: z.string(),
  language: z.string().describe("code ISO 639-1 de la langue de l'annonce"),
  domain: z.enum(DOMAINS),
  sector: z.string().describe("secteur d'activité de l'employeur"),
  seniority: z.enum(SENIORITIES),
  contract: z.string(),
  remote: z.string().describe("présentiel / hybride / télétravail, ou vide"),
  salary: z.string(),
  company_summary: z.string(),
  missions: z.array(z.string()),
  requirements: z.array(z.string()),
  skills: z.array(z.string()),
  nice_to_have: z.array(z.string()),
  benefits: z.array(z.string()),
  ats_keywords: z.array(z.string()).describe("mots-clés à reprendre tels quels dans un CV pour les ATS"),
  application_instructions: z.string().describe("pièces demandées, contact, référence de l'offre…"),
  contact_name: z.string().describe("nom du recruteur ou manager s'il est cité, sinon vide"),
  description_markdown: z.string().describe("texte intégral et fidèle de l'annonce, nettoyé, en markdown"),
});
export type OfferData = z.infer<typeof OfferSchema>;

// ------------------------------------------------------------------ lecture

export async function getOfferContent(jobId: string): Promise<OfferContentRow | null> {
  const sql = await db();
  const [row] = await sql<OfferContentRow[]>`SELECT * FROM offer_contents WHERE job_id = ${jobId}`;
  return row ?? null;
}

export async function getOfferContents(jobIds: string[]): Promise<Map<string, OfferContentRow>> {
  if (!jobIds.length) return new Map();
  const sql = await db();
  const rows = await sql<OfferContentRow[]>`
    SELECT job_id, status, title, employer_name, location, country_code, source_url, fetched_url, method, language,
      domain, seniority, error, fetched_at, created_at, input_tokens, output_tokens, NULL AS content, NULL AS data
    FROM offer_contents WHERE job_id = ANY(${jobIds})`;
  return new Map(rows.map((r) => [r.job_id, r]));
}

/** Texte complet des offres dont le contenu a été récupéré. */
export async function getContentTexts(jobIds: string[]): Promise<Map<string, string>> {
  if (!jobIds.length) return new Map();
  const sql = await db();
  const rows = await sql<{ job_id: string; content: string }[]>`
    SELECT job_id, content FROM offer_contents
    WHERE job_id = ANY(${jobIds}) AND status = 'done' AND content IS NOT NULL`;
  return new Map(rows.map((r) => [r.job_id, r.content]));
}

export async function listOfferContents(f: { q?: string; domain?: string; status?: string; country?: string }, limit = 100) {
  const sql = await db();
  const q = f.q ? `%${f.q.toLowerCase()}%` : null;
  return sql<OfferContentRow[]>`
    SELECT job_id, status, title, employer_name, location, country_code, source_url, fetched_url, method, language,
      domain, seniority, error, fetched_at, created_at, input_tokens, output_tokens, NULL AS content, NULL AS data
    FROM offer_contents
    WHERE (${f.domain || null}::text IS NULL OR domain = ${f.domain || null})
      AND (${f.status || null}::text IS NULL OR status = ${f.status || null})
      AND (${f.country || null}::text IS NULL OR country_code = ${f.country || null})
      AND (${q}::text IS NULL OR lower(coalesce(title,'') || ' ' || coalesce(employer_name,'') || ' ' || coalesce(location,'')) LIKE ${q})
    ORDER BY coalesce(fetched_at, created_at) DESC
    LIMIT ${limit}`;
}

/** job_ids correspondant à un domaine (pour filtrer les offres BigQuery). */
export async function jobIdsWhere(f: { domain?: string; withContent?: boolean }): Promise<string[]> {
  const sql = await db();
  const rows = await sql<{ job_id: string }[]>`
    SELECT job_id FROM offer_contents
    WHERE (${f.domain || null}::text IS NULL OR domain = ${f.domain || null})
      AND (${f.withContent ? "done" : null}::text IS NULL OR status = 'done')`;
  return rows.map((r) => r.job_id);
}

export async function contentStats() {
  const sql = await db();
  return sql<{ domain: string | null; n: number }[]>`
    SELECT domain, COUNT(*)::int AS n FROM offer_contents WHERE status = 'done' GROUP BY domain ORDER BY n DESC`;
}

// ------------------------------------------------------------------ téléchargement direct

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", rsquo: "’", lsquo: "‘", eacute: "é", egrave: "è", agrave: "à", ccedil: "ç", ecirc: "ê", ocirc: "ô", hellip: "…", laquo: "«", raquo: "»", mdash: "—", ndash: "–", euro: "€", bull: "•" };

function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === "#") {
      const code = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

export function htmlToText(html: string): string {
  let s = html
    .replace(/<(script|style|noscript|svg|template|iframe)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<(header|footer|nav|form)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ");
  s = s
    .replace(/<li[^>]*>/gi, "\n- ")
    .replace(/<h[1-6][^>]*>/gi, "\n\n## ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|section|article|ul|ol|h[1-6]|tr|table)>/gi, "\n")
    .replace(/<[^>]+>/g, " ");
  s = decodeEntities(decodeEntities(s));
  return s
    .split("\n")
    .map((l) => l.replace(/[ \t ]+/g, " ").trim())
    .filter((l, i, arr) => l || (arr[i - 1] ?? "") !== "")
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

type Json = Record<string, unknown>;

function findJobPosting(node: unknown): Json | null {
  if (!node || typeof node !== "object") return null;
  if (Array.isArray(node)) {
    for (const n of node) {
      const hit = findJobPosting(n);
      if (hit) return hit;
    }
    return null;
  }
  const o = node as Json;
  const t = o["@type"];
  if (t === "JobPosting" || (Array.isArray(t) && t.includes("JobPosting"))) return o;
  if (o["@graph"]) return findJobPosting(o["@graph"]);
  return null;
}

function jobPostingText(jp: Json): string {
  const str = (v: unknown): string => {
    if (v == null) return "";
    if (typeof v === "string" || typeof v === "number") return String(v);
    if (Array.isArray(v)) return v.map(str).filter(Boolean).join(", ");
    const o = v as Json;
    return str(o.name ?? o.value ?? o.addressLocality ?? o.address ?? "");
  };
  const lines = [
    `Titre : ${str(jp.title)}`,
    `Employeur : ${str(jp.hiringOrganization)}`,
    `Lieu : ${str(jp.jobLocation)}`,
    jp.employmentType ? `Contrat : ${str(jp.employmentType)}` : "",
    jp.baseSalary ? `Salaire : ${JSON.stringify(jp.baseSalary)}` : "",
    jp.datePosted ? `Publiée le : ${str(jp.datePosted)}` : "",
    jp.validThrough ? `Valable jusqu'au : ${str(jp.validThrough)}` : "",
    "",
    htmlToText(String(jp.description ?? "")),
    ...["responsibilities", "qualifications", "skills", "experienceRequirements", "educationRequirements", "jobBenefits"]
      .filter((k) => jp[k])
      .map((k) => `\n## ${k}\n${htmlToText(str(jp[k]))}`),
  ];
  return lines.filter((l) => l !== undefined).join("\n").trim();
}

export async function fetchPage(url: string): Promise<{ text: string; jsonLd: boolean; finalUrl: string } | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15_000);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      redirect: "follow",
      headers: {
        "user-agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36",
        accept: "text/html,application/xhtml+xml",
        "accept-language": "fr-FR,fr;q=0.9,en;q=0.8",
      },
    });
    if (!res.ok || !(res.headers.get("content-type") ?? "").includes("html")) return null;
    const html = (await res.text()).slice(0, 3_000_000);
    for (const m of html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
      try {
        const jp = findJobPosting(JSON.parse(m[1].trim()));
        if (jp) {
          const text = jobPostingText(jp);
          if (text.length > 400) return { text, jsonLd: true, finalUrl: res.url };
        }
      } catch {
        /* JSON-LD invalide : on continue */
      }
    }
    return { text: htmlToText(html).slice(0, 60_000), jsonLd: false, finalUrl: res.url };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// ------------------------------------------------------------------ agent

const RESEARCH_SYSTEM = `Tu es un agent de recherche d'offres d'emploi. Ta mission : retrouver le texte COMPLET d'une annonce précise.
Méthode :
1. Commence par lire la page de l'URL source fournie.
2. Si elle est inaccessible, tronquée ou ne contient pas l'annonce, cherche l'annonce sur le web (intitulé + employeur + lieu)
   puis lis la meilleure page (site carrières de l'employeur en priorité, puis jobboards : Welcome to the Jungle, Indeed, LinkedIn, APEC, France Travail, StepStone, Glassdoor…).
3. Vérifie que c'est bien le même poste (intitulé, employeur, lieu).
Réponse finale : uniquement
<url>URL de la page retenue</url>
<offre>
texte intégral de l'annonce, fidèle, sans résumé ni reformulation (missions, profil, avantages, modalités, présentation de l'entreprise)
</offre>
Si l'annonce est introuvable : <offre>INTROUVABLE</offre> suivi d'une phrase d'explication.`;

const STRUCTURE_SYSTEM = `Tu structures une annonce d'emploi à partir du texte brut fourni (page web ou extraction).
Règles :
- found = false si le texte ne contient pas l'annonce du poste demandé (page de connexion, liste de résultats, offre expirée sans détail…). Dans ce cas, remplis au mieux depuis les métadonnées connues.
- description_markdown : reproduis l'annonce intégralement et fidèlement (dans sa langue d'origine), en supprimant seulement le bruit de la page (menus, cookies, offres similaires). Titres et listes en markdown.
- Les listes (missions, requirements, skills…) restent dans la langue de l'annonce, formulées brièvement.
- domain : le domaine métier du poste (pas de l'entreprise). seniority : d'après l'expérience demandée.
- N'invente rien : un champ inconnu reste vide.`;

function addUsage(a: Usage, b: Usage) {
  a.input_tokens += b.input_tokens;
  a.output_tokens += b.output_tokens;
}

export async function fetchOfferContent(jobId: string): Promise<OfferContentRow> {
  const sql = await db();
  const offer = await getOffer(jobId);
  if (!offer) throw new Error(`Offre ${jobId} introuvable dans BigQuery`);

  await sql`
    INSERT INTO offer_contents (job_id, status, title, employer_name, location, country_code, source_url)
    VALUES (${jobId}, 'pending', ${offer.title}, ${offer.employer_name}, ${offer.location}, ${offer.country_code}, ${offer.source_url})
    ON CONFLICT (job_id) DO UPDATE SET status = 'pending', error = NULL, title = EXCLUDED.title,
      employer_name = EXCLUDED.employer_name, location = EXCLUDED.location, country_code = EXCLUDED.country_code,
      source_url = EXCLUDED.source_url`;

  const usage: Usage = { input_tokens: 0, output_tokens: 0 };
  try {
    const meta = [
      `Intitulé : ${offer.title ?? ""}`,
      `Employeur : ${offer.employer_name ?? ""}`,
      `Lieu : ${offer.location ?? ""} (${offer.country_code ?? ""})`,
      `Contrat : ${offer.contract_type ?? ""}`,
      `Salaire affiché : ${offer.salary ?? ""}`,
      `Source : ${offer.source_name ?? ""} — ${offer.source_url ?? "aucune URL"}`,
      `Mot-clé de recherche : ${offer.keyword ?? ""}`,
    ].join("\n");

    // 1. page source
    let raw: string | null = null;
    let fetchedUrl: string | null = null;
    let method = "";
    if (offer.source_url) {
      const page = await fetchPage(offer.source_url);
      if (page && page.text.length >= (page.jsonLd ? 400 : 1500)) {
        raw = page.text;
        fetchedUrl = page.finalUrl;
        method = page.jsonLd ? "page source (JSON-LD)" : "page source";
      }
    }

    // 2. structuration ; si le texte ne contient pas l'annonce → recherche web puis nouvelle structuration
    const structure = async (text: string) => {
      const r = await structured({
        system: STRUCTURE_SYSTEM,
        text: `<metadonnees>\n${meta}\n</metadonnees>\n\n<texte_source url="${fetchedUrl ?? ""}">\n${text}\n</texte_source>`,
        schema: OfferSchema,
        effort: "low",
      });
      addUsage(usage, r.usage);
      return r.data;
    };

    let data: OfferData | null = raw ? await structure(raw) : null;
    if (!data || !data.found) {
      const research = await webResearch({
        system: RESEARCH_SYSTEM,
        prompt: `Retrouve l'annonce complète :\n${meta}`,
      });
      addUsage(usage, research.usage);
      const offre = research.text.match(/<offre>([\s\S]*?)(<\/offre>|$)/)?.[1]?.trim() ?? "";
      const url = research.text.match(/<url>([\s\S]*?)<\/url>/)?.[1]?.trim() ?? null;
      if (offre && !offre.startsWith("INTROUVABLE")) {
        fetchedUrl = url;
        method = `recherche web (${provider() === "claude" ? "Claude" : "Gemini"})`;
        raw = offre;
        data = await structure(offre);
      } else if (!data) {
        throw new Error(`Annonce introuvable : ${research.text.replace(/<[^>]+>/g, " ").trim().slice(0, 300)}`);
      }
    }

    const status = data.found ? "done" : "error";
    const [row] = await sql<OfferContentRow[]>`
      UPDATE offer_contents SET
        status = ${status},
        error = ${data.found ? null : "Le contenu récupéré ne contient pas l'annonce (page protégée ou offre expirée)"},
        fetched_url = ${fetchedUrl}, method = ${method}, language = ${data.language || null},
        domain = ${data.domain}, seniority = ${data.seniority},
        content = ${data.description_markdown || raw}, data = ${sql.json(data as never)},
        input_tokens = input_tokens + ${usage.input_tokens}, output_tokens = output_tokens + ${usage.output_tokens},
        fetched_at = now()
      WHERE job_id = ${jobId}
      RETURNING *`;
    return row;
  } catch (e) {
    await sql`
      UPDATE offer_contents SET status = 'error', error = ${(e as Error).message.slice(0, 1000)},
        input_tokens = input_tokens + ${usage.input_tokens}, output_tokens = output_tokens + ${usage.output_tokens}
      WHERE job_id = ${jobId}`;
    throw e;
  }
}

/** Récupère le contenu de plusieurs offres en parallèle (3 à la fois) dans un budget de temps. */
export async function fetchOfferContents(jobIds: string[], budgetMs = 240_000) {
  const start = Date.now();
  const queue = [...jobIds];
  let done = 0;
  let failed = 0;
  const errors: string[] = [];
  const worker = async () => {
    while (queue.length && Date.now() - start < budgetMs - 90_000) {
      const id = queue.shift()!;
      try {
        const r = await fetchOfferContent(id);
        if (r.status === "done") done++;
        else failed++;
      } catch (e) {
        failed++;
        errors.push((e as Error).message);
      }
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  return { done, failed, skipped: queue.length, errors };
}
