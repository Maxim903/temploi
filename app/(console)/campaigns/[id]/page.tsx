import Link from "next/link";
import { notFound } from "next/navigation";
import { CampaignForm } from "@/components/CampaignForm";
import { Flash, StatusBadge, fmtDate } from "@/components/Flash";
import { SubmitButton } from "@/components/SubmitButton";
import { getCampaign } from "@/lib/jobs";
import { listRuns } from "@/lib/stats";
import { deleteCampaignAction, launchCampaignAction } from "../../actions";
import { requireAdmin } from "@/lib/users";

export const dynamic = "force-dynamic";

export default async function CampaignPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string>>;
}) {
  await requireAdmin();
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const campaign = await getCampaign(Number(id));
  if (!campaign) notFound();
  const runs = await listRuns(campaign.id, 20);

  return (
    <>
      <div className="page-head">
        <h1>
          <Link href="/campaigns" className="muted">
            Campagnes /
          </Link>{" "}
          {campaign.name}
        </h1>
        <div className="actions">
          <form action={launchCampaignAction}>
            <input type="hidden" name="id" value={campaign.id} />
            <SubmitButton
              className="btn btn-primary"
              pendingText="Lancement…"
              confirm={`Lancer ${campaign.keywords.length} requête(s) DataForSEO ?`}
            >
              Lancer maintenant
            </SubmitButton>
          </form>
          <Link className="btn" href={`/?campaign=${campaign.id}`}>
            Tableau de bord
          </Link>
          <Link className="btn" href={`/jobs?campaign=${campaign.id}`}>
            Offres
          </Link>
        </div>
      </div>
      <Flash ok={sp.ok} err={sp.err} />

      <div className="grid-2 wide-left">
        <section className="card">
          <h3>Paramètres</h3>
          <CampaignForm campaign={campaign} />
          <form action={deleteCampaignAction} className="danger-zone">
            <input type="hidden" name="id" value={campaign.id} />
            <SubmitButton className="btn btn-danger btn-sm" confirm="Supprimer cette campagne ? (les offres sont conservées)">
              Supprimer la campagne
            </SubmitButton>
          </form>
        </section>
        <section className="card">
          <h3>Exécutions</h3>
          <table className="table compact">
            <thead>
              <tr>
                <th>#</th>
                <th>Date</th>
                <th>Statut</th>
                <th className="num">Tâches</th>
                <th className="num">Offres</th>
              </tr>
            </thead>
            <tbody>
              {runs.map((r) => (
                <tr key={r.id}>
                  <td>
                    <Link href={`/runs?id=${r.id}`}>#{r.id}</Link>
                  </td>
                  <td>{fmtDate(r.started_at)}</td>
                  <td>
                    <StatusBadge status={r.status} />
                  </td>
                  <td className="num">
                    {r.done}/{r.tasks_count}
                  </td>
                  <td className="num">{r.items}</td>
                </tr>
              ))}
              {runs.length === 0 && (
                <tr>
                  <td colSpan={5} className="muted">
                    Jamais lancée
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
