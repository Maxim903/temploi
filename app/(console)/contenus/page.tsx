import Link from "next/link";
import { Flash, StatusBadge, fmtDate } from "@/components/Flash";
import { contentStats, listOfferContents } from "@/lib/offer-content";
import { DOMAINS, languageLabel } from "@/lib/conventions";
import { countryName } from "@/lib/countries";
import { requireAdmin } from "@/lib/users";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

export default async function ContenusPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  await requireAdmin();
  const sp = await searchParams;
  const filters = { q: sp.q || "", domain: sp.domain || "", status: sp.status || "", country: (sp.country || "").toUpperCase() };
  const [rows, stats] = await Promise.all([listOfferContents(filters, 200), contentStats()]);
  const countries = [...new Set(rows.map((r) => r.country_code).filter(Boolean))] as string[];

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Contenu des offres ({rows.length})</h1>
          <p className="muted small">
            Annonces complètes récupérées par l&apos;agent : page source de l&apos;offre (données structurées JobPosting
            quand elles existent), sinon recherche web. Lancez la récupération depuis l&apos;onglet{" "}
            <Link href="/candidatures">Candidatures</Link>.
          </p>
        </div>
      </div>
      <Flash ok={sp.ok} err={sp.err} />

      {stats.length > 0 && (
        <section className="card">
          <h3>Par domaine</h3>
          <div className="chips">
            {stats.map((s) => (
              <Link key={s.domain ?? "-"} className={`chip${filters.domain === s.domain ? " active" : ""}`} href={`?domain=${encodeURIComponent(s.domain ?? "")}`}>
                {s.domain ?? "—"} <span className="muted">{s.n}</span>
              </Link>
            ))}
          </div>
        </section>
      )}

      <form className="filters card">
        <input name="q" defaultValue={filters.q} placeholder="Titre, employeur, lieu…" />
        <select name="domain" defaultValue={filters.domain} aria-label="Domaine">
          <option value="">Tous les domaines</option>
          {DOMAINS.map((d) => (
            <option key={d}>{d}</option>
          ))}
        </select>
        <select name="country" defaultValue={filters.country} aria-label="Pays">
          <option value="">Tous les pays</option>
          {countries.map((c) => (
            <option key={c} value={c}>
              {countryName(c)}
            </option>
          ))}
        </select>
        <select name="status" defaultValue={filters.status} aria-label="Statut">
          <option value="">Tous les statuts</option>
          <option value="done">Récupéré</option>
          <option value="error">Erreur</option>
          <option value="pending">En cours</option>
        </select>
        <button className="btn btn-sm">Filtrer</button>
      </form>

      <section className="card">
        <table className="table">
          <thead>
            <tr>
              <th>Poste</th>
              <th>Employeur</th>
              <th>Pays</th>
              <th>Domaine</th>
              <th>Séniorité</th>
              <th>Langue</th>
              <th>Méthode</th>
              <th>Statut</th>
              <th>Récupéré</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.job_id}>
                <td>
                  <Link href={`/contenus/${encodeURIComponent(r.job_id)}`}>{r.title ?? r.job_id}</Link>
                  <div className="muted small">{r.location}</div>
                </td>
                <td>{r.employer_name}</td>
                <td>{r.country_code}</td>
                <td>{r.domain}</td>
                <td>{r.seniority}</td>
                <td>{r.language ? languageLabel(r.language) : ""}</td>
                <td className="small">{r.method}</td>
                <td>
                  <StatusBadge status={r.status} />
                  {r.error && <div className="err-text small clamp">{r.error}</div>}
                </td>
                <td>{fmtDate(r.fetched_at)}</td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={9} className="muted">
                  Aucun contenu récupéré pour l&apos;instant.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </section>
    </>
  );
}
