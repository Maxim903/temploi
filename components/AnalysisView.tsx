import type { Analysis } from "@/lib/analysis";
import { TIER_LABELS, keywordCoverage } from "@/lib/analysis";
import type { ApplicationDoc } from "@/lib/applications";

const CATEGORY: Record<string, string> = {
  technique: "Technique",
  experience: "Expérience",
  savoir_etre: "Savoir-être",
  contexte: "Contexte",
  eliminatoire: "Éliminatoire",
};
const STATUS: Record<string, { label: string; cls: string }> = {
  couverte: { label: "Couverte", cls: "badge-done" },
  partielle: { label: "Partielle", cls: "badge-pending" },
  non_couverte: { label: "Non couverte", cls: "badge-error" },
};
const IN_PROFILE: Record<string, string> = { oui: "Oui", partiel: "Partiel", non: "Non" };

function docText(doc: ApplicationDoc) {
  const cv = doc.cv;
  const cvText = [
    cv.headline,
    cv.summary,
    ...cv.sections.flatMap((s) => s.entries.flatMap((e) => [e.heading, e.subheading, e.text, ...e.bullets])),
  ].join("\n");
  const l = doc.letter;
  return { cvText, letterText: [l.subject, ...l.paragraphs].join("\n") };
}

export function AnalysisView({ a, doc }: { a: Analysis; doc?: ApplicationDoc | null }) {
  const cover = doc ? docText(doc) : null;
  const inCv = cover ? new Map(keywordCoverage(a.ats_keywords, cover.cvText).map((c) => [c.keyword, c.found])) : null;
  const inLetter = cover ? new Map(keywordCoverage(a.ats_keywords, cover.letterText).map((c) => [c.keyword, c.found])) : null;
  const top = a.ats_keywords.filter((k) => k.tier === "tres_probable");
  const topJustified = top.filter((k) => k.in_profile !== "non");
  const topInCv = inCv ? topJustified.filter((k) => inCv.get(k.keyword)).length : 0;
  const order = ["eliminatoire", "technique", "experience", "savoir_etre", "contexte"];
  const reqs = [...a.requirements].sort((x, y) => order.indexOf(x.category) - order.indexOf(y.category));

  return (
    <>
      <div className="stats">
        <div className="stat">
          <span className="stat-label">Adéquation au poste</span>
          <span className="stat-value">{a.match_score} %</span>
          <span className="stat-sub">exigences pondérées par importance</span>
        </div>
        <div className="stat">
          <span className="stat-label">Mots-clés ATS très probables</span>
          <span className="stat-value">{top.length}</span>
          <span className="stat-sub">{topJustified.length} justifiés par votre parcours</span>
        </div>
        {inCv && (
          <div className="stat">
            <span className="stat-label">Couverture ATS du CV</span>
            <span className="stat-value">{topJustified.length ? Math.round((topInCv / topJustified.length) * 100) : 100} %</span>
            <span className="stat-sub">
              {topInCv} / {topJustified.length} mots-clés très probables justifiés présents
            </span>
          </div>
        )}
      </div>

      {a.blockers.length > 0 && (
        <div className="flash flash-err">
          ⚠ Critère éliminatoire non couvert : {a.blockers.join(" ; ")}
        </div>
      )}

      <div className="grid-2">
        <section className="card">
          <h3>Ce que cherche le recruteur</h3>
          <p>{a.hypothesis}</p>
          <h3>Vos arguments les plus forts</h3>
          <ol className="tight">
            {a.top_matches.map((m, i) => (
              <li key={i}>
                <strong>{m.argument}</strong>
                <div className="muted small">{m.proof}</div>
              </li>
            ))}
          </ol>
        </section>
        <section className="card">
          <h3>Pitch de 30 secondes</h3>
          <p className="pitch">{a.pitch}</p>
          <h3>Préparer l&apos;entretien</h3>
          <ul className="tight">
            {a.interview.map((q, i) => (
              <li key={i}>
                <strong>{q.question}</strong>
                <div className="muted small">{q.story}</div>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <section className="card">
        <div className="card-head">
          <h2>Mots-clés ATS</h2>
          <span className="muted small">probabilité = estimation de l&apos;IA (55 %) + preuves dans l&apos;annonce (45 %) : occurrences, intitulé, exigences</span>
        </div>
        <table className="table compact">
          <thead>
            <tr>
              <th>Mot-clé (forme exacte de l&apos;annonce)</th>
              <th>Probabilité</th>
              <th className="num">Occurrences</th>
              <th>Dans votre parcours</th>
              <th>Où le placer</th>
              {inCv && <th>CV</th>}
              {inLetter && <th>Lettre</th>}
            </tr>
          </thead>
          <tbody>
            {a.ats_keywords.map((k) => (
              <tr key={k.keyword} className={k.tier === "possible" ? "inactive" : ""}>
                <td>
                  <strong>{k.keyword}</strong>
                  {k.variants.length > 0 && <div className="muted small">{k.variants.join(" · ")}</div>}
                  <div className="muted small">{k.rationale}</div>
                </td>
                <td>
                  <div className="prob">
                    <span className="prob-track">
                      <span className={`prob-bar tier-${k.tier}`} style={{ width: `${Math.round(k.probability * 100)}%` }} />
                    </span>
                    <span>{Math.round(k.probability * 100)} %</span>
                  </div>
                  <span className={`badge tier-badge-${k.tier}`}>{TIER_LABELS[k.tier]}</span>
                  {k.in_title && <span className="muted small"> · intitulé</span>}
                </td>
                <td className="num">{k.occurrences}</td>
                <td>
                  <span className={`badge ${k.in_profile === "oui" ? "badge-done" : k.in_profile === "partiel" ? "badge-pending" : "badge-error"}`}>
                    {IN_PROFILE[k.in_profile]}
                  </span>
                </td>
                <td className="small">{k.placement}</td>
                {inCv && <td>{inCv.get(k.keyword) ? "✓" : k.in_profile === "non" ? "—" : <span className="err-text">✗</span>}</td>}
                {inLetter && <td>{inLetter.get(k.keyword) ? "✓" : "—"}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="card">
        <h2>Matrice d&apos;adéquation</h2>
        <table className="table compact">
          <thead>
            <tr>
              <th>Catégorie</th>
              <th>Exigence de l&apos;offre</th>
              <th>Importance</th>
              <th>Statut</th>
              <th>Preuve dans votre parcours</th>
            </tr>
          </thead>
          <tbody>
            {reqs.map((r, i) => (
              <tr key={i}>
                <td className="small">{CATEGORY[r.category]}</td>
                <td>{r.requirement}</td>
                <td className="small">{r.importance}</td>
                <td>
                  <span className={`badge ${STATUS[r.status].cls}`}>{STATUS[r.status].label}</span>
                </td>
                <td className="small">{r.evidence || "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </>
  );
}
