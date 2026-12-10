/**
 * Règles de forme des candidatures selon le pays, la langue et le domaine.
 * Elles sont injectées dans le prompt de l'agent ; le rendu (HTML / DOCX) applique le design choisi.
 */
import { getCountry } from "./countries";

export const DOMAINS = [
  "Tech / Développement",
  "Data / IA",
  "Infrastructure / Cybersécurité",
  "Finance / Comptabilité / Audit",
  "Juridique",
  "Conseil / Stratégie",
  "Marketing / Communication",
  "Commercial / Vente",
  "Ressources humaines",
  "Santé / Social",
  "Ingénierie / Industrie",
  "Logistique / Supply chain / Achats",
  "BTP / Immobilier",
  "Énergie / Environnement",
  "Recherche / Enseignement",
  "Création / Design / Médias",
  "Hôtellerie / Restauration / Tourisme",
  "Administration / Assistanat / Support",
  "Service public / ONG",
  "Autre",
] as const;
export type Domain = (typeof DOMAINS)[number];

export const SENIORITIES = ["Stage / Alternance", "Junior", "Confirmé", "Senior", "Manager / Lead", "Direction", "Non précisé"] as const;

export const LANGUAGES: { code: string; label: string }[] = [
  { code: "fr", label: "Français" },
  { code: "en", label: "Anglais" },
  { code: "de", label: "Allemand" },
  { code: "es", label: "Espagnol" },
  { code: "it", label: "Italien" },
  { code: "pt", label: "Portugais" },
  { code: "nl", label: "Néerlandais" },
  { code: "pl", label: "Polonais" },
  { code: "sv", label: "Suédois" },
  { code: "ja", label: "Japonais" },
];

export const DESIGNS = [
  { value: "classique", label: "Classique (sobre, une colonne)" },
  { value: "moderne", label: "Moderne (colonne latérale colorée)" },
  { value: "compact", label: "Compact ATS (dense, sans couleur)" },
  { value: "tabulaire", label: "Tabulaire (dates à gauche, style germanique)" },
] as const;
export type Design = (typeof DESIGNS)[number]["value"];

export function languageLabel(code: string | null | undefined): string {
  return LANGUAGES.find((l) => l.code === code)?.label ?? code ?? "—";
}

type Family = "na" | "uk" | "fr" | "de" | "south" | "nordic" | "jp" | "intl";

function family(country: string): Family {
  switch (country) {
    case "US":
    case "CA":
      return "na";
    case "GB":
    case "IE":
    case "AU":
    case "SG":
    case "IN":
    case "ZA":
    case "AE":
      return "uk";
    case "FR":
    case "BE":
    case "LU":
    case "MA":
    case "TN":
    case "SN":
    case "CI":
    case "CM":
      return "fr";
    case "DE":
    case "AT":
    case "CH":
      return "de";
    case "ES":
    case "PT":
    case "IT":
    case "BR":
    case "MX":
      return "south";
    case "NL":
    case "SE":
    case "PL":
      return "nordic";
    case "JP":
      return "jp";
    default:
      return "intl";
  }
}

const COUNTRY_RULES: Record<Family, string> = {
  na: `Amérique du Nord (États-Unis / Canada) :
- CV = « Resume » : 1 page (2 max au-delà de 10 ans d'expérience), format Letter (CA : Letter aussi).
- AUCUNE photo, ni date de naissance, âge, nationalité, situation familiale, genre (lois anti-discrimination).
- Coordonnées : nom, ville + État/province, téléphone, e-mail, LinkedIn. Pas d'adresse complète.
- Ordre : Summary (2–3 lignes) → Experience (anté-chronologique) → Education → Skills (+ Certifications).
- Puces commençant par des verbes d'action au passé, résultats chiffrés (%, $, volumes), mots-clés de l'offre (ATS).
- Lettre = « Cover letter » : 250–350 mots, 3–4 paragraphes, ton direct et enthousiaste, « Dear Hiring Manager » si nom inconnu, « Sincerely, ».
- Date au format « December 10, 2026 ». Au Québec, appliquer plutôt les usages français si la langue est le français.`,
  uk: `Royaume-Uni / Irlande / Commonwealth (et Émirats, Singapour, Inde en anglais) :
- « CV » de 2 pages max, format A4, sans photo (sauf usage local explicite : Émirats/Inde tolèrent photo et nationalité).
- Pas d'âge ni de situation familiale. Ville + téléphone + e-mail + LinkedIn.
- Ordre : Personal profile (3–4 lignes) → Key skills → Employment history → Education → Additional information.
- Orthographe britannique (organise, analyse, programme).
- Lettre = « Cover letter » : 1 page, « Dear Mr/Ms X » → « Yours sincerely » ; si nom inconnu « Dear Sir or Madam » → « Yours faithfully ».
- Date « 10 December 2026 ».`,
  fr: `France / Belgique / Luxembourg / Afrique francophone :
- CV d'1 page (jusqu'à ~10 ans d'expérience), 2 pages max ensuite, format A4.
- Un titre de CV clair reprenant l'intitulé visé (ex. « Data Analyst — 5 ans d'expérience »), puis une accroche de 3 lignes.
- Photo facultative (usage courant mais non obligatoire) ; ne jamais mentionner situation familiale ; âge facultatif (déconseillé en France, plus fréquent au Maghreb et en Afrique de l'Ouest).
- Rubriques : Expériences professionnelles → Formation → Compétences → Langues (niveaux CECRL A1–C2) → Centres d'intérêt (courts, pertinents).
- Pour un profil junior ou un diplôme récent/prestigieux, la Formation peut précéder les Expériences.
- Lettre de motivation : 1 page, bloc expéditeur en haut à gauche, destinataire à droite, « Lieu, le 10 décembre 2026 », « Objet : Candidature au poste de … ».
  Structure « vous / moi / nous » : l'entreprise et ses enjeux → ce que j'apporte (preuves) → la collaboration future + demande d'entretien.
  Formule de politesse complète : « Je vous prie d'agréer, Madame, Monsieur, l'expression de mes salutations distinguées. »
- Belgique / Luxembourg : mêmes usages ; mentionner les langues nationales maîtrisées.`,
  de: `Allemagne / Autriche / Suisse :
- « Lebenslauf » tabulaire : dates à gauche (MM/JJJJ – MM/JJJJ), contenu à droite, 2 pages max, A4.
- Photo professionnelle d'usage (si disponible), « Persönliche Daten » : date de naissance et nationalité acceptées (facultatives).
- Rubriques : Persönliche Daten → Berufserfahrung → Ausbildung → Kenntnisse (EDV, Sprachen avec niveau) → Interessen.
- Le CV se termine par « Ort, Datum » et la signature (nom).
- « Anschreiben » au format DIN 5008 : expéditeur, destinataire, lieu et date à droite, « Bewerbung als … » en objet (sans le mot « Betreff »),
  « Sehr geehrte Frau X / Sehr geehrter Herr Y » (ou « Sehr geehrte Damen und Herren »), 1 page, indiquer date de disponibilité et prétentions salariales si demandées,
  « Mit freundlichen Grüßen ».
- Suisse romande : appliquer les usages français si la langue est le français, en conservant la rigueur tabulaire et la mention du permis de travail.`,
  south: `Europe du Sud / Amérique latine (Espagne, Portugal, Italie, Brésil, Mexique) :
- CV de 1–2 pages, A4 (Mexique : Letter), photo courante (facultative en Espagne), coordonnées complètes.
- Italie : ajouter en pied de CV l'autorisation de traitement des données (« Autorizzo il trattamento dei dati personali ai sensi del GDPR 2016/679 »).
- Format Europass toléré mais préférer une mise en page moderne et lisible.
- Lettre : formelle, 1 page, formule de clôture locale (« Atentamente », « Cordiali saluti », « Atenciosamente »).`,
  nordic: `Pays-Bas / Suède / Pologne :
- CV de 2 pages max, A4, ton direct et factuel, profil en tête.
- Pays-Bas / Suède : photo facultative, pas d'informations personnelles superflues ; lettre courte et directe.
- Pologne : photo fréquente et clause RODO obligatoire en pied de CV (« Wyrażam zgodę na przetwarzanie moich danych osobowych… »).`,
  jp: `Japon :
- En anglais pour les entreprises internationales : CV 2 pages, A4, sobre, avec photo facultative.
- En japonais : structure inspirée du 職務経歴書 (shokumu keirekisho) : résumé de carrière, détail des postes, compétences, motivation (志望動機).
- Ton très formel et modeste dans la lettre.`,
  intl: `International (pays non répertorié) : CV de 2 pages max, A4, sans photo ni données personnelles sensibles, structure anglo-saxonne claire.`,
};

const DOMAIN_RULES: Partial<Record<Domain, string>> & { default: string } = {
  "Tech / Développement":
    "Mettre la stack technique en évidence (section Compétences techniques groupées : langages, frameworks, cloud, outils), projets et liens GitHub/portfolio, résultats mesurables (performance, volumétrie, utilisateurs). Design moderne ou compact.",
  "Data / IA":
    "Compétences groupées (langages, ML/IA, data engineering, BI, cloud), projets avec impact chiffré, publications éventuelles. Design moderne ou compact.",
  "Infrastructure / Cybersécurité":
    "Certifications en évidence (CISSP, AWS, Azure, ISO 27001…), environnements techniques, habilitations le cas échéant. Design compact ou classique.",
  "Finance / Comptabilité / Audit":
    "Ton sobre et précis, design classique, chiffres (budgets, portefeuilles, clôtures), normes (IFRS, US GAAP), outils (SAP, Excel avancé), diplômes et certifications (CFA, DSCG…) en évidence.",
  Juridique:
    "Design classique très sobre, formation juridique et barreau en tête pour les juniors, domaines de pratique, langues juridiques, rédaction soignée.",
  "Conseil / Stratégie":
    "Design classique, missions présentées par enjeu → action → résultat, écoles et diplômes valorisés, impact business chiffré.",
  "Marketing / Communication":
    "Design moderne avec couleur d'accent, campagnes et résultats (ROI, audiences, conversion), outils (CRM, analytics, CMS), portfolio.",
  "Commercial / Vente":
    "Résultats chiffrés en premier (CA, % d'objectif, portefeuille, nouveaux comptes), ton dynamique, design moderne ou classique.",
  "Ressources humaines": "Design classique ou moderne, volumes (recrutements, effectifs), SIRH, droit social, qualités relationnelles.",
  "Santé / Social":
    "Diplômes d'État, inscriptions à l'ordre et autorisations d'exercice en évidence, services et spécialités, design classique.",
  "Ingénierie / Industrie":
    "Design classique ou tabulaire, projets techniques, normes (ISO, Lean, Six Sigma), logiciels (CAO, ERP), résultats (coûts, qualité, délais).",
  "Recherche / Enseignement":
    "CV académique : formation et doctorat en tête, publications, communications, enseignements, financements ; peut dépasser 2 pages. Design classique.",
  "Création / Design / Médias":
    "Design moderne marqué (couleur d'accent), lien portfolio indispensable, outils créatifs, réalisations notables.",
  "Service public / ONG": "Design classique, engagement et missions, terrain international, langues, financements bailleurs.",
  default: "Adapter la mise en valeur aux attentes du métier, design classique par défaut.",
};

export function defaultLanguage(country: string | null | undefined): string {
  return getCountry(country)?.lang ?? "fr";
}

export function defaultPaper(country: string | null | undefined): "A4" | "Letter" {
  return ["US", "CA", "MX"].includes((country ?? "").toUpperCase()) ? "Letter" : "A4";
}

/** Règles textuelles transmises à l'agent. */
export function conventionsFor(country: string | null | undefined, domain: string | null | undefined): string {
  const code = (country ?? "").toUpperCase();
  const c = getCountry(code);
  const d = (DOMAINS as readonly string[]).includes(domain ?? "") ? (domain as Domain) : null;
  return [
    `Pays de l'offre : ${c ? `${c.name} (${code})` : code || "inconnu"} — langue par défaut : ${c?.lang ?? "fr"} — papier : ${defaultPaper(code)}.`,
    COUNTRY_RULES[family(code)],
    `Domaine : ${d ?? "non déterminé"}. ${(d && DOMAIN_RULES[d]) || DOMAIN_RULES.default}`,
  ].join("\n\n");
}
