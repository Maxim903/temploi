import Link from "next/link";
import { CampaignForm } from "@/components/CampaignForm";
import { Flash, fmtDate } from "@/components/Flash";
import { SubmitButton } from "@/components/SubmitButton";
import { listCampaigns } from "@/lib/jobs";
import { SCHEDULE_LABELS } from "@/lib/types";
import { countryName, inferCountry } from "@/lib/countries";
import { healthCheckAction, launchCampaignAction, syncAction } from "../actions";
import { requireAdmin } from "@/lib/users";

export const dynamic = "force-dynamic";

export default async function CampaignsPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  await requireAdmin();
  const sp = await searchParams;
  const campaigns = await listCampaigns();
  return (
    <>
      <div className="page-head">
        <h1>Console de pilotage</h1>
        <div className="actions">
          <form action={healthCheckAction}>
            <SubmitButton className="btn btn-sm" pendingText="Vérification…">Vérifier les connexions</SubmitButton>
          </form>
          <form action={syncAction}>
            <input type="hidden" name="back" value="/campaigns" />
            <SubmitButton className="btn btn-sm" pendingText="Collecte…">Collecter les résultats</SubmitButton>
          </form>
        </div>
      </div>
      <Flash ok={sp.ok} err={sp.err} />

      <section className="card">
        <h3>Campagnes ({campaigns.length})</h3>
        <table className="table">
          <thead>
            <tr>
              <th>Nom</th>
              <th>Mots-clés</th>
              <th>Pays</th>
              <th>Lieu</th>
              <th className="num">Profondeur</th>
              <th>Planification</th>
              <th>Dernier lancement</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {campaigns.map((c) => (
              <tr key={c.id} className={c.active ? "" : "inactive"}>
                <td>
                  <Link href={`/campaigns/${c.id}`}>{c.name}</Link>
                </td>
                <td title={c.keywords.join(", ")}>
                  {c.keywords.slice(0, 3).join(", ")}
                  {c.keywords.length > 3 && ` +${c.keywords.length - 3}`}
                </td>
                <td>{countryName(c.country_code ?? inferCountry(c.location_name, c.location_code))}</td>
                <td>{c.location_name ?? c.location_code ?? <span className="muted">tout le pays</span>}</td>
                <td className="num">{c.depth}</td>
                <td>
                  {SCHEDULE_LABELS[c.schedule]}
                  {!c.active && " (inactive)"}
                </td>
                <td>{fmtDate(c.last_run_at)}</td>
                <td>
                  <form action={launchCampaignAction}>
                    <input type="hidden" name="id" value={c.id} />
                    <input type="hidden" name="back" value="/campaigns" />
                    <SubmitButton
                      className="btn btn-primary btn-sm"
                      pendingText="Lancement…"
                      confirm={`Lancer ${c.keywords.length} requête(s) DataForSEO (profondeur ${c.depth}) ?`}
                    >
                      Lancer
                    </SubmitButton>
                  </form>
                </td>
              </tr>
            ))}
            {campaigns.length === 0 && (
              <tr>
                <td colSpan={8} className="muted">
                  Aucune campagne pour l&apos;instant — créez-en une ci-dessous.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </section>

      <section className="card">
        <h3>Nouvelle campagne</h3>
        <CampaignForm />
      </section>
    </>
  );
}
