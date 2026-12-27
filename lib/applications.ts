/**
 * Agent « candidature » : rédige un CV et une lettre de motivation adaptés à une offre,
 * à partir de la base de parcours et du contenu de l'offre, selon les usages du pays et du domaine.
 */
import * as z from "zod/v4";
import { db } from "./db";
import { model, structured } from "./llm";
import { getOffer } from "./analytics";
import { fetchOfferContent, getOfferContent } from "./offer-content";
import { completeness, getProfile, profileAsText } from "./profile";
import { conventionsFor, defaultLanguage, defaultPaper, languageLabel } from "./conventions";
import { countryName } from "./countries";
import { analysisForPrompt, analysisIsFresh, analyzeOffer, getAnalysis } from "./analysis";

const Entry = z.object({
  heading: z.string().describe("ex. intitulé du poste, diplôme, nom du groupe de compétences"),
  subheading: z.string().describe("ex. entreprise, établissement ; vide si sans objet"),
  location: z.string(),
  dates: z.string().describe("format adapté au pays, ex. « 03/2021 – aujourd'hui »"),
  bullets: z.array(z.string()),
  text: z.string().describe("texte libre court (ex. liste de compétences séparées par des virgules)"),
});

const Section = z.object({
  kind: z.enum([
    "experience",
    "education",
    "skills",
    "languages",
    "certifications",
    "projects",
    "publications",
    "volunteering",
    "interests",
    "personal",
    "other",
  ]),
  title: z.string().describe("titre de rubrique dans la langue du document"),
  entries: z.array(Entry),
});

export const ApplicationSchema = z.object({
  language: z.string().describe("code ISO 639-1 utilisé pour les deux documents"),
  design: z.enum(["classique", "moderne", "compact", "tabulaire"]),
  accent_color: z.string().describe("couleur d'accent hexadécimale #RRGGBB, sobre et adaptée au domaine"),
  paper: z.enum(["A4", "Letter"]),
  cv: z.object({
    document_title: z.string().describe("« CV », « Resume », « Lebenslauf »… (pour le nom de fichier)"),
    name: z.string(),
    headline: z.string().describe("titre du CV aligné sur l'offre"),
    contact_lines: z.array(z.string()).describe("coordonnées à afficher, déjà filtrées selon les usages du pays"),
    show_photo: z.boolean().describe("true seulement si l'usage du pays le justifie ET qu'une photo est fournie"),
    summary_title: z.string(),
    summary: z.string(),
    sections: z.array(Section),
    footer: z.string().describe("ex. « Berlin, 10.12.2026 » (DE), clause RGPD (IT/PL), sinon vide"),
  }),
  letter: z.object({
    sender_lines: z.array(z.string()),
    recipient_lines: z.array(z.string()),
    place_date: z.string(),
    subject: z.string(),
    salutation: z.string(),
    paragraphs: z.array(z.string()),
    closing: z.string().describe("formule de politesse finale"),
    signature: z.string(),
  }),
  notes: z.object({
    conventions_applied: z.array(z.string()).describe("en français : choix de forme appliqués (pays, domaine)"),
    keywords_covered: z.array(z.string()),
    gaps: z.array(z.string()).describe("en français : exigences de l'offre non couvertes par le parcours (honnêteté)"),
    advice: z.string().describe("en français : conseils pour finaliser la candidature"),
  }),
});
export type ApplicationDoc = z.infer<typeof ApplicationSchema>;

export interface ApplicationOptions {
  language?: string; // "" = auto
  design?: string; // "" = auto
  length?: string; // "" | "1" | "2"
  instructions?: string;
}

export interface ApplicationRow {
  job_id: string;
  status: "pending" | "done" | "error";
  options: ApplicationOptions;
  doc: ApplicationDoc | null;
  model: string | null;
  error: string | null;
  input_tokens: number;
  output_tokens: number;
  created_at: Date;
  updated_at: Date;
}

export async function getApplication(userId: number, jobId: string): Promise<ApplicationRow | null> {
  const sql = await db();
  const [row] = await sql<ApplicationRow[]>`SELECT * FROM user_applications WHERE user_id = ${userId} AND job_id = ${jobId}`;
  return row ?? null;
}

export async function getApplications(userId: number, jobIds: string[]): Promise<Map<string, ApplicationRow>> {
  if (!jobIds.length) return new Map();
  const sql = await db();
  const rows = await sql<ApplicationRow[]>`
    SELECT job_id, status, options, NULL AS doc, model, error, input_tokens, output_tokens, created_at, updated_at
    FROM user_applications WHERE user_id = ${userId} AND job_id = ANY(${jobIds})`;
  return new Map(rows.map((r) => [r.job_id, r]));
}

export async function applicationJobIds(userId: number): Promise<string[]> {
  const sql = await db();
  const rows = await sql<{ job_id: string }[]>`SELECT job_id FROM user_applications WHERE user_id = ${userId} AND status = 'done'`;
  return rows.map((r) => r.job_id);
}

const SYSTEM = `Tu es un expert international du recrutement et de la rédaction de candidatures (CV + lettre de motivation).
Tu rédiges des documents prêts à envoyer, adaptés à UNE offre précise, à partir de la base de parcours du candidat.

Principes non négociables :
- Véracité absolue : n'utilise QUE des faits présents dans la base de parcours (postes, dates, diplômes, chiffres, outils, langues).
  Tu peux sélectionner, réordonner, reformuler, traduire et mettre en valeur, mais jamais inventer ni gonfler. Pas de chiffre inventé.
  Une exigence non couverte va dans notes.gaps, pas dans le CV.
- Pertinence (80/20) : construis le CV et la lettre autour des arguments les plus forts fournis dans <analyse> ; les éléments du parcours
  sans rapport avec le poste sont réduits ou retirés. Adapte le titre du CV et l'accroche à l'intitulé exact du poste.
- Mots-clés ATS (fournis dans <analyse>) :
  · chaque mot-clé TRÈS PROBABLE justifié par le parcours (oui/partiel) doit apparaître LITTÉRALEMENT dans le CV, dans la forme exacte de
    l'annonce (ou sa variante dans la langue du document si la langue diffère ; les noms d'outils, sigles et certifications restent tels quels),
    au moins une fois, idéalement dans le titre/l'accroche ou la rubrique compétences ET dans une puce d'expérience qui le prouve ;
  · les mots-clés probables justifiés sont repris quand c'est naturel ;
  · un mot-clé non justifié par le parcours (non) n'apparaît JAMAIS : il va dans notes.gaps ;
  · pas de bourrage : 1 à 3 occurrences par terme, en texte normal et visible.
- Puces d'expérience : verbe d'action + contexte + résultat chiffré quand le parcours fournit le chiffre (méthode CAR/STAR, invisible).
- Forme : applique strictement les usages du pays, de la langue et du domaine fournis (structure, rubriques, données personnelles,
  longueur, formules, format de date). Les deux documents sont entièrement rédigés dans la langue demandée.
- Lettre : le message clé (pourquoi je suis la bonne personne pour CE poste) dès le premier paragraphe. Progression invisible :
  le contexte de l'entreprise → l'enjeu du poste (hypothèse de <analyse>) → mes 2-3 preuves les plus fortes → la suite (entretien).
  Elle reprend naturellement 2 à 4 mots-clés très probables. Personnalisée (entreprise, missions citées), sans clichés, sans répéter le CV,
  sans jargon de méthode, longueur conforme à l'usage du pays (1 page). Si un nom de contact est connu, l'utiliser dans l'appel.
- Pas de placeholders du type [Nom] : si une information manque (adresse de l'entreprise…), omets la ligne.
- Le design est choisi parmi : classique, moderne, compact (ATS), tabulaire (dates à gauche, usage germanique).
- Sections du CV : dans l'ordre d'affichage voulu ; pour les compétences, une entrée par groupe (heading = groupe, text = éléments).
  Les langues : une entrée par langue (heading = langue, text = niveau). Les expériences : bullets concises (3 à 5), verbes d'action.`;

function lengthHint(opt: string | undefined): string {
  if (opt === "1") return "Le CV doit tenir sur 1 page : sois sélectif.";
  if (opt === "2") return "Le CV peut occuper jusqu'à 2 pages.";
  return "Longueur du CV : selon l'usage du pays et l'expérience du candidat.";
}

/** Génère (ou régénère) le CV et la lettre d'une offre. Récupère le contenu de l'offre si nécessaire. */
export async function generateApplication(userId: number, jobId: string, options: ApplicationOptions = {}): Promise<ApplicationRow> {
  const sql = await db();
  const { profile } = await getProfile(userId);
  const comp = completeness(profile);
  if (comp.score < 40) {
    throw new Error(`Base de parcours trop incomplète (${comp.score} %) : complétez ${comp.missing.join(", ")}`);
  }

  let content = await getOfferContent(jobId);
  const fetchedNow = !content || content.status !== "done";
  if (fetchedNow) content = await fetchOfferContent(jobId);
  if (!content || content.status !== "done") {
    throw new Error(`Contenu de l'offre indisponible : ${content?.error ?? "inconnu"} — la génération a besoin de l'annonce complète`);
  }
  const offer = await getOffer(jobId);
  if (!offer) throw new Error(`Offre ${jobId} introuvable dans BigQuery`);

  const country = offer.country_code ?? content.country_code ?? "";
  const lang = options.language || defaultLanguage(country);
  const domain = content.domain;

  // analyse de l'offre (réutilisée si le parcours et l'annonce n'ont pas changé)
  let analysis = await getAnalysis(userId, jobId);
  const analyzedNow = !(await analysisIsFresh(userId, analysis, content, lang));
  if (analyzedNow) analysis = await analyzeOffer(userId, jobId, { language: lang });

  await sql`
    INSERT INTO user_applications (user_id, job_id, status, options, model)
    VALUES (${userId}, ${jobId}, 'pending', ${sql.json(options as never)}, ${model()})
    ON CONFLICT (user_id, job_id) DO UPDATE SET status = 'pending', options = EXCLUDED.options, model = EXCLUDED.model,
      error = NULL, updated_at = now()`;

  const today = new Date().toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Paris" });
  const d = content.data;
  const offerBlock = [
    `Intitulé : ${d?.title || offer.title}`,
    `Employeur : ${d?.employer_name || offer.employer_name} (${d?.sector ?? ""})`,
    `Lieu : ${d?.location || offer.location} — ${countryName(country)}`,
    `Contrat : ${d?.contract || offer.contract_type || ""} ; télétravail : ${d?.remote ?? ""} ; salaire : ${d?.salary || offer.salary || ""}`,
    `Séniorité : ${content.seniority ?? ""} ; domaine : ${domain ?? ""}`,
    d?.contact_name ? `Contact : ${d.contact_name}` : "",
    d?.application_instructions ? `Modalités : ${d.application_instructions}` : "",
    "",
    "Annonce complète :",
    content.content ?? "",
  ]
    .filter((l) => l !== "")
    .join("\n");

  const request = [
    `<regles_de_forme>\n${conventionsFor(country, domain)}\n</regles_de_forme>`,
    `<parametres>
Langue des documents : ${languageLabel(lang)} (${lang})${options.language ? " — imposée par l'utilisateur" : " — langue par défaut du pays"}
Design : ${options.design ? `${options.design} (imposé)` : "à choisir selon le pays et le domaine"}
Papier : ${defaultPaper(country)}
${lengthHint(options.length)}
Date du jour : ${today} (à écrire au format local de la langue)
${options.instructions ? `Instructions du candidat : ${options.instructions}` : ""}
</parametres>`,
    `<offre>\n${offerBlock}\n</offre>`,
    `<analyse>\n${analysisForPrompt(analysis!.data)}\n</analyse>`,
    `<base_de_parcours>\n${profileAsText(profile)}\n</base_de_parcours>`,
    "Rédige le CV et la lettre de motivation pour cette offre.",
  ].join("\n\n");

  try {
    const { data, usage } = await structured({
      system: SYSTEM,
      text: request,
      schema: ApplicationSchema,
      // si l'annonce vient d'être récupérée, on reste sous la limite de 300 s de Vercel
      effort: fetchedNow || analyzedNow ? "medium" : "high",
      maxTokens: 64000,
    });
    if (options.design) data.design = options.design as ApplicationDoc["design"];
    if (!profile.identity.photo_url) data.cv.show_photo = false;
    const [row] = await sql<ApplicationRow[]>`
      UPDATE user_applications SET status = 'done', doc = ${sql.json(data as never)}, error = NULL,
        input_tokens = ${usage.input_tokens}, output_tokens = ${usage.output_tokens}, updated_at = now()
      WHERE user_id = ${userId} AND job_id = ${jobId} RETURNING *`;
    return row;
  } catch (e) {
    await sql`UPDATE user_applications SET status = 'error', error = ${(e as Error).message.slice(0, 1000)}, updated_at = now()
      WHERE user_id = ${userId} AND job_id = ${jobId}`;
    throw e;
  }
}
