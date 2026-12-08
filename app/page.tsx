import Link from "next/link";
import { BarList, DailyColumns, Stat } from "@/components/Charts";
import { StatusBadge, fmtDate } from "@/components/Flash";
import { listCampaigns } from "@/lib/jobs";
import { getDashboard, listRuns } from "@/lib/stats";

export const dynamic = "force-dynamic";

const nf = new Intl.NumberFormat("fr-FR");
const usd = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 4 });

export default async function Dashboard({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const sp = await searchParams;
  const campaignId = sp.campaign ? Number(sp.campaign) : null;
  const days = [7, 30, 90].includes(Number(sp.days)) ? Number(sp.days) : 30;
  const [d, campaigns, runs] = await Promise.all([getDashboard(campaignId, days), listCampaigns(), listRuns(campaignId, 8)]);

  return (
    <>
      <div className="page-head">
        <h1>Tableau de bord</h1>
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
          </select>
          <button className="btn btn-sm">Filtrer</button>
        </form>
      </div>

      <div className="stats">
        <Stat label="Offres indexées" value={nf.format(d.kpi.total)} sub={`+${nf.format(d.kpi.new7)} sur 7 jours`} />
        <Stat label="Employeurs" value={nf.format(d.kpi.employers)} sub={`${nf.format(d.kpi.sources)} sources`} />
        <Stat label="Tâches en attente" value={nf.format(d.kpi.pending)} sub={`${nf.format(d.kpi.errors)} erreur(s) sur 30 j`} />
        <Stat label="Dépense DataForSEO" value={usd.format(d.kpi.cost_30)} sub={`30 j · ${nf.format(d.kpi.runs_30)} exécutions · total ${usd.format(d.kpi.cost_total)}`} />
      </div>

      <DailyColumns title="Nouvelles offres par jour" data={d.daily} />

      <div className="grid-2">
        <BarList title="Top employeurs" data={d.employers} />
        <BarList title="Sources (job boards)" data={d.sources} />
        <BarList title="Localisations" data={d.locations} />
        <BarList title="Mots-clés" data={d.keywords} />
        <BarList title="Types de contrat" data={d.contracts} />
        <section className="card">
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
                  <td className="num">{nf.format(r.items)}</td>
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
