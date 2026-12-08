import Link from "next/link";
import { BarList, Histogram, Stat } from "@/components/Charts";
import { StatusBadge, fmtDate } from "@/components/Flash";
import { LineChart } from "@/components/LineChart";
import { SubmitButton } from "@/components/SubmitButton";
import { getAnalytics } from "@/lib/analytics";
import { listCampaigns } from "@/lib/jobs";
import { getOpsKpi, listRuns } from "@/lib/stats";
import { refreshAnalyticsAction } from "./actions";

export const dynamic = "force-dynamic";

const nf = new Intl.NumberFormat("fr-FR");
const usd = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 4 });
const eur = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });

export default async function Dashboard({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const sp = await searchParams;
  const campaignId = sp.campaign ? Number(sp.campaign) : 0;
  const days = [7, 30, 90, 365].includes(Number(sp.days)) ? Number(sp.days) : 30;

  const [campaigns, ops, runs, analytics] = await Promise.all([
    listCampaigns(),
    getOpsKpi(campaignId || null),
    listRuns(campaignId || null, 6),
    getAnalytics(campaignId, days).then(
      (a) => ({ ok: true as const, a }),
      (e: Error) => ({ ok: false as const, error: e.message }),
    ),
  ]);
  const period = `${days} j`;

  return (
    <>
      <div className="page-head">
        <h1>Tableau de bord</h1>
        <div className="actions">
          <form className="filters">
            <select name="campaign" defaultValue={sp.campaign ?? ""}>
              <option value="">Toutes les campagnes</option>
              {campaigns.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <select name="days" defaultValue={String(days)}>
              <option value="7">7 jours</option>
              <option value="30">30 jours</option>
              <option value="90">90 jours</option>
              <option value="365">12 mois</option>
            </select>
            <button className="btn btn-sm">Filtrer</button>
          </form>
          <form action={refreshAnalyticsAction} className="refresh">
            <input type="hidden" name="back" value={`/?campaign=${sp.campaign ?? ""}&days=${days}`} />
            <SubmitButton className="btn btn-ghost btn-sm" pendingText="…">
              ↻ Rafraîchir
            </SubmitButton>
          </form>
        </div>
      </div>

      {!analytics.ok ? (
        <div className="flash flash-err">
          ⚠ BigQuery indisponible : {analytics.error}. Vérifiez la configuration depuis la page{" "}
          <Link href="/campaigns">Campagnes</Link> (« Vérifier les connexions »).
        </div>
      ) : (
        <Analytics a={analytics.a} period={period} days={days} />
      )}

      <div className="stats">
        <Stat label="Tâches en attente" value={nf.format(ops.pending)} sub={`${nf.format(ops.errors)} erreur(s) sur 30 j`} />
        <Stat label="Dépense DataForSEO (30 j)" value={usd.format(ops.cost_30)} sub={`${nf.format(ops.runs_30)} exécutions · total ${usd.format(ops.cost_total)}`} />
        <section className="card span-2">
          <div className="card-head">
            <h3>Dernières exécutions</h3>
            <Link href="/runs">Tout voir →</Link>
          </div>
          <table className="table compact">
            <tbody>
              {runs.map((r) => (
                <tr key={r.id}>
                  <td>
                    <Link href={`/runs?id=${r.id}`}>#{r.id}</Link>
                  </td>
                  <td>{r.campaign_name ?? "—"}</td>
                  <td>{fmtDate(r.started_at)}</td>
                  <td>
                    <StatusBadge status={r.status} />
                  </td>
                  <td className="num">{nf.format(r.items)} offres</td>
                </tr>
              ))}
              {runs.length === 0 && (
                <tr>
                  <td className="muted">
                    Aucune exécution. <Link href="/campaigns">Créer une campagne</Link>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </section>
      </div>
    </>
  );
}

function Analytics({ a, period, days }: { a: Awaited<ReturnType<typeof getAnalytics>>; period: string; days: number }) {
  const k = a.kpi;
  const delta = k.new_prev > 0 ? { value: ((k.new_period - k.new_prev) / k.new_prev) * 100, label: `vs ${period} précédents` } : null;
  return (
    <>
      <div className="stats">
        <Stat label={`Nouvelles offres (${period})`} value={nf.format(k.new_period)} delta={delta} sub={`${nf.format(k.total)} offres au total`} />
        <Stat label="Offres actives" value={nf.format(k.active_7d)} sub="vues au moins une fois sur 7 j" />
        <Stat label={`Employeurs (${period})`} value={nf.format(k.employers)} sub={`${nf.format(k.sources)} sources de diffusion`} />
        <Stat
          label="Salaire annuel médian"
          value={k.median_salary ? eur.format(k.median_salary) : "—"}
          sub={k.salary_share !== null ? `${Math.round((k.salary_share ?? 0) * 100)} % des offres affichent un salaire` : undefined}
        />
      </div>

      <LineChart
        title={`Offres par jour (${period})`}
        data={a.daily}
        series={[
          { key: "seen", label: "Offres vues", color: "var(--series-1)" },
          { key: "new", label: "Nouvelles", color: "var(--series-2)" },
        ]}
      />

      <div className="grid-3c">
        <BarList title="Top employeurs" subtitle="offres actives" data={a.tops.employer} />
        <BarList title="Sources de diffusion" subtitle="offres actives" data={a.tops.source} />
        <BarList title="Localisations" subtitle="offres actives" data={a.tops.location} />
        <BarList title="Mots-clés" subtitle="offres distinctes" data={a.tops.keyword} />
        <BarList title="Types de contrat" subtitle="offres actives" data={a.tops.contract} />
        <BarList title="Durée de visibilité" subtitle={`offres apparues sur ${days} j`} data={a.lifetime} />
      </div>

      <Histogram title="Salaires annuels estimés" subtitle="milieu de fourchette, offres en € · tranches de 5 k€" data={a.salary} />
      <p className="muted small">
        Source : BigQuery · données mises à jour le {new Date(a.refreshedAt).toLocaleString("fr-FR", { timeZone: "Europe/Paris" })} (cache 5 min)
      </p>
    </>
  );
}
