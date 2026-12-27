import Link from "next/link";
import { fmtDate } from "@/components/Flash";
import { currencySymbol, listDataCountries, listSources, searchOffers } from "@/lib/analytics";
import { countryName } from "@/lib/countries";
import { listCampaigns } from "@/lib/jobs";
import { requireAdmin } from "@/lib/users";

export const dynamic = "force-dynamic";
const PAGE = 50;
const k = (v: number | null) => (v ? `${Math.round(v / 1000)} k` : "");

export default async function JobsPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  await requireAdmin();
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page) || 1);
  const filters = {
    q: sp.q || "",
    country: (sp.country || "").toUpperCase(),
    campaignId: sp.campaign ? Number(sp.campaign) : 0,
    source: sp.source || "",
    since: sp.since ? Number(sp.since) : 0,
  };
  const campaigns = await listCampaigns();
  let data: Awaited<ReturnType<typeof searchOffers>> = { rows: [], total: 0 };
  let sources: string[] = [];
  let dataCountries: string[] = [];
  let error: string | null = null;
  try {
    [data, sources, dataCountries] = await Promise.all([
      searchOffers(filters, PAGE, (page - 1) * PAGE),
      listSources(),
      listDataCountries(),
    ]);
  } catch (e) {
    error = (e as Error).message;
  }
  const { rows, total } = data;
  const qs = (extra: Record<string, string | number>) => {
    const p = new URLSearchParams();
    for (const [key, v] of Object.entries({ ...sp, ...extra })) if (v !== "" && v !== undefined) p.set(key, String(v));
    return `?${p}`;
  };
  const pages = Math.max(1, Math.ceil(total / PAGE));
  const countryCodes = [...new Set([...campaigns.map((c) => c.country_code).filter(Boolean), ...dataCountries])] as string[];
  countryCodes.sort((a, b) => countryName(a).localeCompare(countryName(b), "fr"));

  return (
    <>
      <div className="page-head">
        <h1>Offres ({total.toLocaleString("fr-FR")})</h1>
        <a className="btn btn-sm" href={`/api/export${qs({ page: "" })}`}>
          Export CSV
        </a>
      </div>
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
        <select name="campaign" defaultValue={sp.campaign ?? ""}>
          <option value="">Toutes les campagnes</option>
          {campaigns.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <select name="source" defaultValue={sp.source ?? ""}>
          <option value="">Toutes les sources</option>
          {sources.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
        <select name="since" defaultValue={sp.since ?? ""}>
          <option value="">Depuis toujours</option>
          <option value="1">Dernières 24 h</option>
          <option value="7">7 jours</option>
          <option value="30">30 jours</option>
        </select>
        <button className="btn btn-sm">Filtrer</button>
      </form>

      <section className="card">
        <table className="table">
          <thead>
            <tr>
              <th>Poste</th>
              <th>Employeur</th>
              <th>Lieu</th>
              <th>Pays</th>
              <th>Contrat</th>
              <th>Salaire</th>
              <th>Source</th>
              <th>Publiée</th>
              <th>1ʳᵉ détection</th>
              <th className="num">Jours vue</th>
              <th className="num">Rang</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((j) => (
              <tr key={j.job_id}>
                <td>
                  {j.source_url ? (
                    <a href={j.source_url} target="_blank" rel="noreferrer">
                      {j.title}
                    </a>
                  ) : (
                    j.title
                  )}
                  <div className="muted small">{j.keyword}</div>
                </td>
                <td>{j.employer_name}</td>
                <td>{j.location}</td>
                <td>{j.country_code}</td>
                <td>{j.contract_type}</td>
                <td>
                  {j.salary}
                  {j.salary_annual_min && (
                    <div className="muted small">
                      ≈ {k(j.salary_annual_min)}
                      {j.salary_annual_max !== j.salary_annual_min && `–${k(j.salary_annual_max)}`}{" "}
                      {j.salary_currency ? currencySymbol(j.salary_currency) : ""} / an
                    </div>
                  )}
                </td>
                <td>{j.source_name}</td>
                <td>{j.time_ago}</td>
                <td>{fmtDate(j.first_seen_at)}</td>
                <td className="num">{j.days_seen}</td>
                <td className="num">{j.best_rank ?? ""}</td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={11} className="muted">
                  Aucune offre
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
