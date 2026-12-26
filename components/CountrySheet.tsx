"use client";
import { useState } from "react";

type Sheet = {
  code: string;
  country: string;
  lang: string;
  doc: string;
  title: string;
  contact: string;
  photo?: boolean;
  letter?: boolean;
  dated?: boolean;
  sections: { heading: string; rows: [string, string][] }[];
  footer?: string;
  rules: string[];
};

/** Exemple fictif ; les règles reprennent celles de lib/conventions.ts. */
const SHEETS: Sheet[] = [
  {
    code: "FR", country: "France", lang: "fr", doc: "CV", title: "Data analyst, 5 ans d’expérience",
    contact: "Lyon, 06 00 00 00 00, camille@exemple.fr",
    sections: [
      { heading: "Expériences professionnelles", rows: [["2021 – 2026", "Data analyst, distribution. Délai de reporting réduit de 40 %."]] },
      { heading: "Formation", rows: [["2021", "Master en statistiques"]] },
      { heading: "Langues", rows: [["", "Anglais C1, allemand B2"]] },
    ],
    rules: ["Une page jusqu’à dix ans d’expérience", "Photo facultative", "Niveaux de langue de A1 à C2"],
  },
  {
    code: "US", country: "États-Unis", lang: "en", doc: "Resume", title: "Data Analyst", letter: true,
    contact: "Austin, TX, (555) 010-0000, camille@example.com",
    sections: [
      { heading: "Summary", rows: [["", "Data analyst with 5 years of retail experience."]] },
      { heading: "Experience", rows: [["2021 – 2026", "Cut reporting time by 40% across retail operations."]] },
      { heading: "Education", rows: [["2021", "Master’s degree in Statistics"]] },
    ],
    rules: ["Ni photo, ni âge, ni nationalité", "Format Letter, une page", "Des verbes d’action et des résultats chiffrés"],
  },
  {
    code: "DE", country: "Allemagne", lang: "de", doc: "Lebenslauf", title: "Datenanalystin", photo: true, dated: true,
    contact: "Berlin, 030 0000000, camille@beispiel.de",
    sections: [
      { heading: "Berufserfahrung", rows: [["09/2021 – 06/2026", "Datenanalystin, Handel. Berichtszeit um 40 % verkürzt."]] },
      { heading: "Ausbildung", rows: [["09/2019 – 06/2021", "Master in Statistik"]] },
      { heading: "Kenntnisse", rows: [["Sprachen", "Französisch, Englisch C1, Deutsch B2"]] },
    ],
    footer: "Berlin, 10.12.2026   Camille Martin",
    rules: ["Dates à gauche, au mois près", "Photo professionnelle d’usage", "Lieu, date et signature à la fin"],
  },
  {
    code: "IT", country: "Italie", lang: "it", doc: "Curriculum vitae", title: "Data analyst", photo: true,
    contact: "Milano, 02 0000000, camille@esempio.it",
    sections: [
      { heading: "Esperienza professionale", rows: [["2021 – 2026", "Data analyst, distribuzione. Tempi di reporting ridotti del 40%."]] },
      { heading: "Istruzione", rows: [["2021", "Laurea magistrale in statistica"]] },
      { heading: "Lingue", rows: [["", "Francese, inglese C1, tedesco B2"]] },
    ],
    footer: "Autorizzo il trattamento dei dati personali ai sensi del GDPR 2016/679.",
    rules: ["Photo courante", "Autorisation d’usage des données en pied de page", "Une à deux pages"],
  },
];

export function CountrySheet() {
  const [code, setCode] = useState("FR");
  const s = SHEETS.find((x) => x.code === code) ?? SHEETS[0];
  return (
    <div className="demo">
      <fieldset className="picker">
        <legend>Camille postule en :</legend>
        {SHEETS.map((x) => (
          <label key={x.code}>
            <input type="radio" name="demo-country" value={x.code} checked={x.code === code} onChange={() => setCode(x.code)} />
            <span>{x.country}</span>
          </label>
        ))}
      </fieldset>
      <div className={`sheet${s.letter ? " sheet-letter" : ""}${s.dated ? " sheet-dated" : ""}`} lang={s.lang} key={s.code}>
        <div className="sheet-head">
          <div>
            <p className="sheet-doc">{s.doc}</p>
            <p className="sheet-name">Camille Martin</p>
            <p className="sheet-title">{s.title}</p>
            <p>{s.contact}</p>
          </div>
          {s.photo && (
            <svg className="sheet-photo" viewBox="0 0 60 76" aria-hidden="true">
              <rect width="60" height="76" />
              <circle cx="30" cy="30" r="12" />
              <path d="M8 76c0-18 9-28 22-28s22 10 22 28z" />
            </svg>
          )}
        </div>
        {s.sections.map((sec) => (
          <div className="sheet-section" key={sec.heading}>
            <p className="sheet-heading">{sec.heading}</p>
            {sec.rows.map(([when, what]) => (
              <p className="sheet-row" key={what}>
                {when && <span>{when}</span>}
                <span>{what}</span>
              </p>
            ))}
          </div>
        ))}
        {s.footer && <p className="sheet-footer">{s.footer}</p>}
      </div>
      <ul className="rules" aria-live="polite" aria-label={`Usages : ${s.country}`}>
        {s.rules.map((r) => <li key={r}>{r}</li>)}
      </ul>
      <p className="demo-note">Exemple fictif et simplifié.</p>
    </div>
  );
}
