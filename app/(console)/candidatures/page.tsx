import Link from "next/link";
import { Flash, StatusBadge } from "@/components/Flash";
import { SubmitButton } from "@/components/SubmitButton";
import { listDataCountries, searchOffers, type OfferFilters } from "@/lib/analytics";
import { applicationJobIds, getApplications } from "@/lib/applications";
import { getOfferContents, jobIdsWhere } from "@/lib/offer-content";
import { allAnalysisScores, getAnalysisScores } from "@/lib/analysis";
import { DOMAINS } from "@/lib/conventions";
import { countryName } from "@/lib/countries";
import { listCampaigns } from "@/lib/jobs";
import { ownerScope, requireUser } from "@/lib/users";
import { fetchContentAction, fetchContentsBulkAction, generateApplicationAction } from "../actions-ai";

export const dynamic = "force-dynamic";
export const maxDuration = 300;
const PAGE = 25;

/** Combine les contraintes « parmi » / « hors de » en un seul filtre d'identifiants pour BigQuery. */
function idFilter(include: string[][], exclude: string[][]): Pick<OfferFilters, "ids" | "idsMode"> {
  const ex = new Set(exclude.flat());
  if (include.length) {
    let ids = include[0];
    for (const other of include.slice(1)) {
      const s = new Set(other);
      ids = ids.filter((x) => s.has(x));
    }
    return { ids: ids.filter((x) => !ex.has(x)), idsMode: "in" };
  }
  return ex.size ? { ids: [...ex], idsMode: "out" } : {};
}

export default async function CandidaturesPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const user = await requireUser();
  const scope = ownerScope(user);
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page) || 1);
  const domain = sp.domain || "";
  const state = sp.state || "";

  const include: string[][] = [];
  const exclude: string[][] = [];
  if (domain) include.push(await jobIdsWhere({ domain }));
  if (state === "docs") include.push(await applicationJobIds(user.id));
  if (state === "nodocs") exclude.push(await applicationJobIds(user.id));
  if (state === "content") include.push(await jobIdsWhere({ withContent: true }));
  if (state === "nocontent") exclude.push(await jobIdsWhere({ withContent: true }));

  const sort = sp.sort === "recent" ? "recent" : "score";
  const campaigns = await listCampaigns(scope);
  const filters: OfferFilters = {
    campaignIds: scope === null ? null : campaigns.map((c) => c.id),
    q: sp.q || "",
    country: (sp.country || "").toUpperCase(),
    campaignId: sp.campaign ? Number(sp.campaign) : 0,
    since: sp.since ? Number(sp.since) : 0,
    ...idFilter(include, exclude),
    ...(sort === "score" ? { scores: await allAnalysisScores(user.id) } : {}),
  };

  let data: Awaited<ReturnType<typeof searchOffers>> = { rows: [], total: 0 };
  let dataCountries: string[] = [];
  let error: string | null = null;
  try {
    [data, dataCountries] = await Promise.all([searchOffers(filters, PAGE, (page - 1) * PAGE), scope === null ? listDataCountries() : []]);
  } catch (e) {
    error = (e as Error).message;
  }
  const ids = data.rows.map((r) => r.job_id);
  const [contents, apps, scores] = await Promise.all([getOfferContents(ids), getApplications(user.id, ids), getAnalysisScores(user.id, ids)]);
  const withoutContent = data.rows.filter((r) => contents.get(r.job_id)?.status !== "done").map((r) => r.job_id);

  const qs = (extra: Record<string, string | number>) => {
    const p = new URLSearchParams();
    for (const [key, v] of Object.entries({ ...sp, ...extra })) if (v !== "" && v !== undefined && key !== "ok" && key !== "err") p.set(key, String(v));
    return `?${p}`;
  };
  const self = `/candidatures${qs({})}`;
  const pages = Math.max(1, Math.ceil(data.total / PAGE));
  const countryCodes = [...new Set([...campaigns.map((c) => c.country_code).filter(Boolean), ...dataCountries])] as string[];
  countryCodes.sort((a, b) => countryName(a).localeCompare(countryName(b), "fr"));

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Candidatures ({data.total.toLocaleString("fr-FR")})</h1>
          <p className="muted small">
            Pour chaque offre, l&apos;agent récupère l&apos;annonce puis rédige un CV et une lettre adaptés à l&apos;offre,
            au pays (langue, structure, données personnelles), au domaine (mise en valeur, design) et à votre{" "}
            <Link href="/parcours">base de parcours</Link>.
          </p>
        </div>
        {withoutContent.length > 0 && (
          <form action={fetchContentsBulkAction}>
            {withoutContent.slice(0, 12).map((id) => (
              <input key={id} type="hidden" name="job_id" value={id} />
            ))}
            <input type="hidden" name="back" value={self} />
            <SubmitButton className="btn btn-sm" pendingText="Récupération des annonces…">
              Récupérer le contenu des {Math.min(12, withoutContent.length)} offres sans contenu
            </SubmitButton>
          </form>
        )}
      </div>
      <Flash ok={sp.ok} err={sp.err} />
      {error && <div className="flash flash-err">⚠ BigQuery : {error}</div>}

      <form className="filters card">
        <input name="q" defaultValue={sp.q} placeholder="Titre, employeur, lieu…" />
        <select name="country" defaultValue={filters.country} aria-label="Pays">
          <option value="">Tous les pays</option>
          {countryCodes.map((c) => (
            <option key={c} value={c}>
              {countryName(c)}
            </option>
          ))}
        </select>
        <select name="domain" defaultValue={domain} aria-label="Domaine">
          <option value="">Tous les domaines</option>
          {DOMAINS.map((d) => (
            <option key={d}>{d}</option>
          ))}
        </select>
        <select name="campaign" defaultValue={sp.campaign ?? ""} aria-label="Recherche">
          <option value="">{scope === null ? "Toutes les campagnes" : "Toutes mes recherches"}</option>
          {campaigns.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <select name="state" defaultValue={state} aria-label="État">
          <option value="">Tous les états</option>
          <option value="docs">Avec CV + lettre</option>
          <option value="nodocs">Sans CV + lettre</option>
          <option value="content">Avec contenu</option>
          <option value="nocontent">Sans contenu</option>
        </select>
        <select name="sort" defaultValue={sort} aria-label="Tri">
          <option value="score">Tri : adéquation décroissante</option>
          <option value="recent">Tri : plus récentes</option>
        </select>
        <select name="since" defaultValue={sp.since ?? ""} aria-label="Période">
          <option value="">Depuis toujours</option>
          <option value="1">Dernières 24 h</option>
          <option value="7">7 jours</option>
          <option value="30">30 jours</option>
        </select>
        <button className="btn btn-sm">Filtrer</button>
      </form>
      {domain && <p className="muted small">Le filtre domaine porte sur les offres dont le contenu a déjà été récupéré (le domaine est déterminé par l&apos;agent).</p>}

      <section className="card">
        <table className="table apps">
          <thead>
            <tr>
              <th>Offre</th>
              <th>Pays</th>
              <th>Contenu</th>
              <th className="num">Adéquation</th>
              <th>CV</th>
              <th>Lettre</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {data.rows.map((j) => {
              const c = contents.get(j.job_id);
              const a = apps.get(j.job_id);
              const enc = encodeURIComponent(j.job_id);
              const doc = (kind: "cv" | "letter") =>
                a?.status === "done" ? (
                  <div className="doc-links">
                    <a className="btn btn-sm" href={`/api/documents/${enc}?doc=${kind}&format=html`} target="_blank" rel="noreferrer">
                      PDF
                    </a>
                    <a className="btn btn-sm" href={`/api/documents/${enc}?doc=${kind}&format=docx`}>
                      Word
                    </a>
                  </div>
                ) : (
                  <span className="muted small">—</span>
                );
              return (
                <tr key={j.job_id}>
                  <td>
                    <Link href={`/candidatures/${enc}`}>
                      <strong>{j.title}</strong>
                    </Link>
                    <div className="small">
                      {j.employer_name} · {j.location}
                    </div>
                    <div className="muted small">
                      {[j.contract_type, j.salary, j.source_name, j.time_ago].filter(Boolean).join(" · ")}
                    </div>
                  </td>
                  <td>{j.country_code}</td>
                  <td>
                    {c ? (
                      <>
                        <Link href={`/contenus/${enc}`}>
                          <StatusBadge status={c.status} />
                        </Link>
                        {c.domain && <div className="small">{c.domain}</div>}
                        {c.seniority && <div className="muted small">{c.seniority}</div>}
                      </>
                    ) : (
                      <form action={fetchContentAction}>
                        <input type="hidden" name="job_id" value={j.job_id} />
                        <input type="hidden" name="back" value={self} />
                        <SubmitButton className="btn btn-sm btn-ghost" pendingText="…">
                          Récupérer
                        </SubmitButton>
                      </form>
                    )}
                  </td>
                  <td className="num">
                    {scores.has(j.job_id) ? (
                      <Link href={`/candidatures/${enc}`} className={`score score-${(scores.get(j.job_id) ?? 0) >= 70 ? "hi" : (scores.get(j.job_id) ?? 0) >= 45 ? "mid" : "lo"}`}>
                        {scores.get(j.job_id)} %
                      </Link>
                    ) : (
                      <span className="muted small">—</span>
                    )}
                  </td>
                  <td>{doc("cv")}</td>
                  <td>{doc("letter")}</td>
                  <td>
                    {a?.status === "error" && <div className="err-text small clamp">{a.error}</div>}
                    <form action={generateApplicationAction}>
                      <input type="hidden" name="job_id" value={j.job_id} />
                      <input type="hidden" name="back" value={self} />
                      <SubmitButton
                        className={`btn btn-sm${a?.status === "done" ? "" : " btn-primary"}`}
                        pendingText="Rédaction (1–3 min)…"
                      >
                        {a?.status === "done" ? "Régénérer" : "Générer CV + lettre"}
                      </SubmitButton>
                    </form>
                    <Link className="small" href={`/candidatures/${enc}`}>
                      Options et aperçu →
                    </Link>
                  </td>
                </tr>
              );
            })}
            {data.rows.length === 0 && (
              <tr>
                <td colSpan={7} className="muted">
                  {campaigns.length ? "Aucune offre" : <>Aucune offre pour l&apos;instant : <Link href="/recherche">lancez une recherche</Link>.</>}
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
