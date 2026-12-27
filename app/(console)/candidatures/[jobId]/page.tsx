import Link from "next/link";
import { notFound } from "next/navigation";
import { Flash, StatusBadge, fmtDate } from "@/components/Flash";
import { SubmitButton } from "@/components/SubmitButton";
import { getOffer } from "@/lib/analytics";
import { getApplication } from "@/lib/applications";
import { getOfferContent } from "@/lib/offer-content";
import { DESIGNS, LANGUAGES, defaultLanguage, languageLabel } from "@/lib/conventions";
import { countryName } from "@/lib/countries";
import { completeness, getProfile } from "@/lib/profile";
import { analyzeOfferAction, fetchContentAction, generateApplicationAction } from "../../actions-ai";
import { getAnalysis } from "@/lib/analysis";
import { visibleCampaignIds } from "@/lib/jobs";
import { ownerScope, requireUser } from "@/lib/users";
import { AnalysisView } from "@/components/AnalysisView";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

export default async function CandidaturePage({
  params,
  searchParams,
}: {
  params: Promise<{ jobId: string }>;
  searchParams: Promise<Record<string, string>>;
}) {
  const user = await requireUser();
  const { jobId } = await params;
  const id = decodeURIComponent(jobId);
  const sp = await searchParams;
  const [offer, content, app, { profile }, analysis] = await Promise.all([
    visibleCampaignIds(ownerScope(user)).then((ids) => getOffer(id, ids)),
    getOfferContent(id),
    getApplication(user.id, id),
    getProfile(user.id),
    getAnalysis(user.id, id),
  ]);
  if (!offer) notFound();
  const enc = encodeURIComponent(id);
  const self = `/candidatures/${enc}`;
  const comp = completeness(profile);
  const opts = app?.options ?? {};
  const doc = app?.doc;
  const autoLang = defaultLanguage(offer.country_code);

  return (
    <>
      <div className="page-head">
        <div>
          <Link href="/candidatures" className="small">
            ← Candidatures
          </Link>
          <h1>{offer.title}</h1>
          <p className="muted">
            {offer.employer_name} · {offer.location} · {countryName(offer.country_code)}
            {offer.source_url && (
              <>
                {" "}
                ·{" "}
                <a href={offer.source_url} target="_blank" rel="noreferrer">
                  voir l&apos;offre ({offer.source_name})
                </a>
              </>
            )}
          </p>
        </div>
      </div>
      <Flash ok={sp.ok} err={sp.err} />
      {comp.score < 100 && (
        <div className="flash flash-warn">
          Base de parcours complète à {comp.score} % ({comp.missing.join(", ")}). <Link href="/parcours">Compléter</Link>
        </div>
      )}

      <div className="grid-2 wide-left">
        <section className="card">
          <h2>Contenu de l&apos;offre</h2>
          {content ? (
            <>
              <p>
                <StatusBadge status={content.status} /> {content.domain} · {content.seniority} ·{" "}
                {content.language ? languageLabel(content.language) : ""} · {content.method}
              </p>
              {content.error && <p className="err-text small">{content.error}</p>}
              {content.data && (
                <>
                  <p className="small">{content.data.company_summary}</p>
                  <p className="small">
                    <strong>Mots-clés :</strong> {content.data.ats_keywords.join(", ")}
                  </p>
                </>
              )}
              <Link href={`/contenus/${enc}`}>Lire l&apos;annonce complète →</Link>
            </>
          ) : (
            <p className="muted">Pas encore récupéré — il le sera automatiquement à la génération.</p>
          )}
          <form action={fetchContentAction} className="top-gap">
            <input type="hidden" name="job_id" value={id} />
            <input type="hidden" name="back" value={self} />
            <SubmitButton className="btn btn-sm" pendingText="Récupération…">
              {content ? "Récupérer à nouveau" : "Récupérer le contenu"}
            </SubmitButton>
          </form>
          <form action={analyzeOfferAction} className="top-gap">
            <input type="hidden" name="job_id" value={id} />
            <input type="hidden" name="back" value={self} />
            <input type="hidden" name="language" value={opts.language ?? ""} />
            <SubmitButton className="btn btn-sm" pendingText="Analyse en cours…">
              {analysis ? "Refaire l'analyse" : "Analyser l'offre (adéquation + mots-clés ATS)"}
            </SubmitButton>
            {analysis && <span className="muted small"> analysée le {fmtDate(analysis.created_at)}</span>}
          </form>
        </section>

        <section className="card">
          <h2>Générer le CV et la lettre</h2>
          <form action={generateApplicationAction} className="form">
            <input type="hidden" name="job_id" value={id} />
            <input type="hidden" name="back" value={self} />
            <div className="grid-2">
              <label>
                Langue
                <select name="language" defaultValue={opts.language ?? ""}>
                  <option value="">Auto — {languageLabel(autoLang)} (pays de l&apos;offre)</option>
                  {LANGUAGES.map((l) => (
                    <option key={l.code} value={l.code}>
                      {l.label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Design
                <select name="design" defaultValue={opts.design ?? ""}>
                  <option value="">Auto (selon pays et domaine)</option>
                  {DESIGNS.map((d) => (
                    <option key={d.value} value={d.value}>
                      {d.label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Longueur du CV
                <select name="length" defaultValue={opts.length ?? ""}>
                  <option value="">Auto (usage du pays)</option>
                  <option value="1">1 page</option>
                  <option value="2">2 pages</option>
                </select>
              </label>
            </div>
            <label>
              Instructions pour l&apos;agent (facultatif)
              <textarea
                name="instructions"
                rows={3}
                defaultValue={opts.instructions ?? ""}
                placeholder="Ex. insister sur mon expérience en gestion de projet, ton plus direct, mentionner ma disponibilité immédiate…"
              />
            </label>
            <div className="actions">
              <SubmitButton className="btn btn-primary" pendingText="Rédaction en cours (1 à 3 min)…">
                {doc ? "Régénérer" : "Générer CV + lettre"}
              </SubmitButton>
              {app && (
                <span className="muted small">
                  <StatusBadge status={app.status} /> {fmtDate(app.updated_at)} · {app.model} ·{" "}
                  {(app.input_tokens + app.output_tokens).toLocaleString("fr-FR")} tokens
                </span>
              )}
            </div>
            {app?.status === "error" && <p className="err-text small">{app.error}</p>}
          </form>
        </section>
      </div>

      {analysis && (
        <>
          <h2 className="section-title">Analyse de l&apos;offre</h2>
          <AnalysisView a={analysis.data} doc={doc} />
        </>
      )}

      {doc && (
        <>
          <section className="card">
            <div className="card-head">
              <h2>Documents</h2>
              <span className="muted small">
                {languageLabel(doc.language)} · design {doc.design} · {doc.paper}
              </span>
            </div>
            <div className="actions">
              <a className="btn btn-sm btn-primary" href={`/api/documents/${enc}?doc=cv&format=html`} target="_blank" rel="noreferrer">
                CV — PDF
              </a>
              <a className="btn btn-sm" href={`/api/documents/${enc}?doc=cv&format=docx`}>
                CV — Word
              </a>
              <a className="btn btn-sm btn-primary" href={`/api/documents/${enc}?doc=letter&format=html`} target="_blank" rel="noreferrer">
                Lettre — PDF
              </a>
              <a className="btn btn-sm" href={`/api/documents/${enc}?doc=letter&format=docx`}>
                Lettre — Word
              </a>
            </div>
            <p className="muted small">« PDF » ouvre le document mis en page : bouton « Imprimer / Enregistrer en PDF ».</p>
          </section>

          <div className="grid-2">
            <section className="card">
              <h3>Choix de forme appliqués</h3>
              <ul className="tight">
                {doc.notes.conventions_applied.map((x, i) => (
                  <li key={i}>{x}</li>
                ))}
              </ul>
              <h3>Mots-clés de l&apos;offre couverts</h3>
              <div className="chips">
                {doc.notes.keywords_covered.map((k) => (
                  <span className="chip" key={k}>
                    {k}
                  </span>
                ))}
              </div>
            </section>
            <section className="card">
              <h3>Écarts avec l&apos;offre</h3>
              {doc.notes.gaps.length ? (
                <ul className="tight">
                  {doc.notes.gaps.map((x, i) => (
                    <li key={i}>{x}</li>
                  ))}
                </ul>
              ) : (
                <p className="muted">Aucun écart majeur relevé.</p>
              )}
              <h3>Conseils</h3>
              <p>{doc.notes.advice}</p>
            </section>
          </div>

          <div className="grid-2">
            <section className="card preview">
              <h3>Aperçu du CV</h3>
              <iframe src={`/api/documents/${enc}?doc=cv&format=html`} title="CV" />
            </section>
            <section className="card preview">
              <h3>Aperçu de la lettre</h3>
              <iframe src={`/api/documents/${enc}?doc=letter&format=html`} title="Lettre" />
            </section>
          </div>
        </>
      )}
    </>
  );
}
