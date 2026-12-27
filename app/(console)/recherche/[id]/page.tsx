import Link from "next/link";
import { notFound } from "next/navigation";
import { Flash, fmtDate } from "@/components/Flash";
import { SubmitButton } from "@/components/SubmitButton";
import { countryName } from "@/lib/countries";
import { languageLabel } from "@/lib/conventions";
import { getCampaign, visibleCampaignIds } from "@/lib/jobs";
import { ownerScope, requireUser } from "@/lib/users";
import { getSearch, MODE_LABELS, rankedResults, type RankedOffer } from "@/lib/search";
import { EMPLOYMENT_TYPES, SCHEDULE_LABELS } from "@/lib/types";
import { syncAction } from "../../actions";
import { deleteSearchAction, fetchContentsBulkAction, launchSearchAction } from "../../actions-ai";

export const dynamic = "force-dynamic";
export const maxDuration = 300;
const PAGE = 30;

function ScoreCell({ r }: { r: RankedOffer }) {
  const cls = r.score >= 70 ? "hi" : r.score >= 45 ? "mid" : "lo";
  return (
    <>
      <span className={`score score-${cls}`}>{r.score}</span>
      <div className="muted small">
        intitulé {r.title_score}
        {r.skill_score !== null && ` · compét. ${r.skill_score}`}
      </div>
    </>
  );
}

export default async function SearchPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string>>;
}) {
  const user = await requireUser();
  const isAdmin = user.role === "admin";
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const s = await getSearch(user.id, Number(id));
  if (!s) notFound();
  const campaign = s.campaign_id ? await getCampaign(s.campaign_id) : null;

  const scope = sp.scope === "all" || !s.campaign_id ? "all" : "search";
  const minScore = sp.min !== undefined ? Math.max(0, Number(sp.min) || 0) : 30;
  const since = sp.since ? Number(sp.since) : 0;
  const page = Math.max(1, Number(sp.page) || 1);

  let results: Awaited<ReturnType<typeof rankedResults>> = { rows: [], scanned: 0 };
  let error: string | null = null;
  try {
    results = await rankedResults(s, { scope, minScore, since, campaignIds: await visibleCampaignIds(ownerScope(user)) });
  } catch (e) {
    error = (e as Error).message;
  }
  const pageRows = results.rows.slice((page - 1) * PAGE, page * PAGE);
  const pages = Math.max(1, Math.ceil(results.rows.length / PAGE));
  const withoutContent = results.rows.filter((r) => !r.has_content).slice(0, 12);

  const qs = (extra: Record<string, string | number>) => {
    const p = new URLSearchParams();
    for (const [key, v] of Object.entries({ ...sp, ...extra })) if (v !== "" && v !== undefined && key !== "ok" && key !== "err") p.set(key, String(v));
    const str = p.toString();
    return str ? `?${str}` : "";
  };
  const self = `/recherche/${s.id}${qs({})}`;
  const queriesText = (campaign?.keywords ?? s.plan.queries.map((q) => q.query)).join("\n");

  return (
    <>
      <div className="page-head">
        <h1>
          <Link href="/recherche" className="muted">
            Recherche /
          </Link>{" "}
          #{s.id} · {MODE_LABELS[s.mode]}
        </h1>
        <div className="actions">
          {campaign && (
            <form action={syncAction}>
              <input type="hidden" name="back" value={`/recherche/${s.id}`} />
              <SubmitButton className="btn btn-sm" pendingText="Collecte…">
                Collecter les résultats
              </SubmitButton>
            </form>
          )}
          <form action={deleteSearchAction}>
            <input type="hidden" name="id" value={s.id} />
            <SubmitButton className="btn btn-sm btn-ghost" confirm="Supprimer cette recherche ? (les offres sont conservées)">
              Supprimer
            </SubmitButton>
          </form>
        </div>
      </div>
      <Flash ok={sp.ok} err={sp.err} />

      <div className="grid-2 wide-left">
        <section className="card">
          <h3>Stratégie de l&apos;agent</h3>
          <p>{s.plan.summary}</p>
          <div className="kv">
            <span>{s.mode === "skills" ? "Compétences" : "Intitulés visés"}</span>
            <span>{s.terms.join(", ")}</span>
            <span>Pays · langue</span>
            <span>
              {countryName(s.country_code)}
              {s.location_name && ` (${s.location_name})`} · {languageLabel(s.language_code)}
            </span>
            <span>Préparée</span>
            <span>
              {fmtDate(s.created_at)} · {s.model}
            </span>
          </div>

          <h4 className="section-title">Intitulés de poste cibles</h4>
          <ul className="tight">
            {s.plan.titles.map((t) => (
              <li key={t.title}>
                <strong>{t.title}</strong>
                {t.variants.length > 0 && <span className="muted small"> · {t.variants.join(", ")}</span>}
                <div className="muted small">{t.why}</div>
              </li>
            ))}
          </ul>

          <h4 className="section-title">Compétences utilisées pour le classement</h4>
          <div className="chips">
            {s.plan.skills.map((k) => (
              <span key={k.name} className="chip" title={k.variants.join(", ")}>
                {k.name}
                <span className="muted">{"★".repeat(k.weight)}</span>
              </span>
            ))}
          </div>
        </section>

        <section className="card">
          <h3>{campaign ? "Relancer la collecte" : "Lancer la collecte"}</h3>
          <form action={launchSearchAction} className="form">
            <input type="hidden" name="id" value={s.id} />
            <label>
              Requêtes Google Jobs (une par ligne, modifiables)
              <textarea name="queries" rows={Math.min(14, Math.max(5, s.plan.queries.length + 1))} defaultValue={queriesText} />
            </label>
            <ul className="tight small muted">
              {s.plan.queries.map((q) => (
                <li key={q.query}>
                  <strong>{q.query}</strong> ({q.type === "intitule" ? "intitulé" : "compétences"}) : {q.why}
                </li>
              ))}
            </ul>
            <div className="grid-2">
              <label>
                Profondeur (offres par requête)
                <input name="depth" type="number" min={10} max={isAdmin ? 200 : 50} step={10} defaultValue={campaign?.depth ?? 20} />
              </label>
              {isAdmin && (
                <label>
                  Planification
                  <select name="schedule" defaultValue={campaign?.schedule ?? "manual"}>
                    {Object.entries(SCHEDULE_LABELS).map(([v, l]) => (
                      <option key={v} value={v}>
                        {l}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>
            <fieldset className="form-row">
              {EMPLOYMENT_TYPES.map((t) => (
                <label key={t.value} className="inline">
                  <input type="checkbox" name="employment_type" value={t.value} defaultChecked={campaign?.employment_type.includes(t.value)} />{" "}
                  {t.label}
                </label>
              ))}
            </fieldset>
            <SubmitButton className="btn btn-primary" pendingText="Lancement…" confirm={isAdmin ? "Lancer ces requêtes DataForSEO ?" : undefined}>
              {campaign ? "Mettre à jour et relancer" : "Lancer la collecte"}
            </SubmitButton>
            {campaign && isAdmin && (
              <p className="muted small">
                Campagne liée : <Link href={`/campaigns/${campaign.id}`}>{campaign.name}</Link> (dernier lancement {fmtDate(campaign.last_run_at)})
              </p>
            )}
          </form>
        </section>
      </div>

      <form className="filters card">
        <select name="scope" defaultValue={scope} aria-label="Périmètre">
          {s.campaign_id && <option value="search">Offres collectées par cette recherche</option>}
          <option value="all">{isAdmin ? "Toutes les offres collectées" : "Toutes mes offres"} ({countryName(s.country_code)})</option>
        </select>
        <select name="min" defaultValue={String(minScore)} aria-label="Score minimum">
          <option value="0">Tous les scores</option>
          <option value="30">Score ≥ 30</option>
          <option value="50">Score ≥ 50</option>
          <option value="70">Score ≥ 70</option>
        </select>
        <select name="since" defaultValue={sp.since ?? ""} aria-label="Période">
          <option value="">Depuis toujours</option>
          <option value="1">Dernières 24 h</option>
          <option value="7">7 jours</option>
          <option value="30">30 jours</option>
        </select>
        <button className="btn btn-sm">Filtrer</button>
      </form>

      <section className="card">
        <div className="card-head">
          <h3>
            Offres correspondantes ({results.rows.length.toLocaleString("fr-FR")}
            <span className="muted small"> sur {results.scanned.toLocaleString("fr-FR")} examinées</span>)
          </h3>
          {withoutContent.length > 0 && (
            <form action={fetchContentsBulkAction}>
              {withoutContent.map((r) => (
                <input key={r.job_id} type="hidden" name="job_id" value={r.job_id} />
              ))}
              <input type="hidden" name="back" value={self} />
              <SubmitButton className="btn btn-sm" pendingText="Récupération des annonces…">
                Récupérer le contenu des {withoutContent.length} meilleures offres sans contenu
              </SubmitButton>
            </form>
          )}
        </div>
        <p className="muted small">
          Score sur 100.{" "}
          {s.mode === "skills"
            ? "Il pèse surtout les compétences retrouvées dans l'annonce complète. Sans contenu récupéré, il est estimé sur l'intitulé."
            : "Il pèse surtout la proximité de l'intitulé avec le poste visé, et les compétences si l'annonce complète est connue."}{" "}
          Récupérer le contenu des offres affine le classement.
        </p>
        {error && <div className="flash flash-err">⚠ {error}</div>}
        {!s.campaign_id && scope === "all" && (
          <p className="muted small">La collecte n&apos;est pas encore lancée : classement provisoire des offres déjà collectées.</p>
        )}
        <table className="table">
          <thead>
            <tr>
              <th className="num">Score</th>
              <th>Offre</th>
              <th>Correspondance</th>
              <th>Publiée</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {pageRows.map((r) => {
              const enc = encodeURIComponent(r.job_id);
              return (
                <tr key={r.job_id}>
                  <td className="num">
                    <ScoreCell r={r} />
                  </td>
                  <td>
                    {r.source_url ? (
                      <a href={r.source_url} target="_blank" rel="noreferrer">
                        <strong>{r.title}</strong>
                      </a>
                    ) : (
                      <strong>{r.title}</strong>
                    )}
                    <div className="small">
                      {r.employer_name} · {r.location}
                    </div>
                    <div className="muted small">{[r.contract_type, r.salary, r.source_name].filter(Boolean).join(" · ")}</div>
                  </td>
                  <td>
                    {r.best_title && r.title_score > 0 && <div className="small">≈ {r.best_title}</div>}
                    {r.skills_found.length > 0 && (
                      <div className="chips">
                        {r.skills_found.slice(0, 10).map((k) => (
                          <span key={k} className="chip active">
                            {k}
                          </span>
                        ))}
                      </div>
                    )}
                    {r.has_content
                      ? r.skills_missing.length > 0 && (
                          <div className="muted small" title={r.skills_missing.join(", ")}>
                            absentes : {r.skills_missing.slice(0, 6).join(", ")}
                            {r.skills_missing.length > 6 && "…"}
                          </div>
                        )
                      : <div className="muted small">contenu non récupéré</div>}
                  </td>
                  <td>
                    {r.time_ago}
                    <div className="muted small">{fmtDate(r.first_seen_at)}</div>
                  </td>
                  <td>
                    <Link className="btn btn-sm" href={`/candidatures/${enc}`}>
                      Candidater →
                    </Link>
                  </td>
                </tr>
              );
            })}
            {pageRows.length === 0 && (
              <tr>
                <td colSpan={5} className="muted">
                  {s.campaign_id && scope === "search"
                    ? "Aucune offre pour l'instant : cliquez sur « Collecter les résultats » une à deux minutes après le lancement, ou baissez le score minimum."
                    : "Aucune offre ne correspond : lancez la collecte ou baissez le score minimum."}
                </td>
              </tr>
            )}
          </tbody>
        </table>
        <div className="pager">
          {page > 1 && <Link href={qs({ page: page - 1 })}>← Précédent</Link>}
          <span className="muted">
            Page {page} / {pages}
          </span>
          {page < pages && <Link href={qs({ page: page + 1 })}>Suivant →</Link>}
        </div>
      </section>
    </>
  );
}
