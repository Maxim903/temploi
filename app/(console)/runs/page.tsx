import Link from "next/link";
import { Flash, StatusBadge, fmtDate } from "@/components/Flash";
import { SubmitButton } from "@/components/SubmitButton";
import { listRuns, listTasks } from "@/lib/stats";
import { collectTaskAction, syncAction } from "../actions";
import { requireAdmin } from "@/lib/users";

export const dynamic = "force-dynamic";

const usd = (v: string | number) => `$${Number(v).toFixed(4)}`;

function gcsLink(uri: string | null, label = "JSON") {
  if (!uri) return <span className="muted">—</span>;
  const path = uri.replace(/^gs:\/\//, "");
  return (
    <a href={`https://console.cloud.google.com/storage/browser/_details/${path}`} target="_blank" rel="noreferrer" title={uri}>
      {label} ↗
    </a>
  );
}

export default async function RunsPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  await requireAdmin();
  const sp = await searchParams;
  const selected = sp.id ? Number(sp.id) : null;
  const [runs, tasks] = await Promise.all([listRuns(null, 100), selected ? listTasks(selected) : Promise.resolve([])]);
  const back = selected ? `/runs?id=${selected}` : "/runs";

  return (
    <>
      <div className="page-head">
        <h1>Exécutions</h1>
        <form action={syncAction}>
          <input type="hidden" name="back" value={back} />
          <SubmitButton className="btn btn-primary btn-sm" pendingText="Collecte…">
            Collecter les tâches en attente
          </SubmitButton>
        </form>
      </div>
      <Flash ok={sp.ok} err={sp.err} />

      {selected && (
        <section className="card">
          <div className="card-head">
            <h3>Tâches du run #{selected}</h3>
            <Link href="/runs">Fermer ×</Link>
          </div>
          <table className="table compact">
            <thead>
              <tr>
                <th>Mot-clé</th>
                <th>Statut</th>
                <th>Message DataForSEO</th>
                <th className="num">Offres</th>
                <th className="num">Coût</th>
                <th>Bucket</th>
                <th className="num">BigQuery</th>
                <th>Terminé</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {tasks.map((t) => (
                <tr key={t.id}>
                  <td title={t.id}>{t.keyword}</td>
                  <td>
                    <StatusBadge status={t.status} />
                  </td>
                  <td className="muted">
                    {t.status_code} {t.status_message}
                  </td>
                  <td className="num">{t.items_count}</td>
                  <td className="num">{usd(t.cost)}</td>
                  <td>
                    {gcsLink(t.gcs_uri)} {t.items_uri && <>· {gcsLink(t.items_uri, "NDJSON")}</>}
                  </td>
                  <td className="num">{t.bq_rows || "—"}</td>
                  <td>{fmtDate(t.completed_at)}</td>
                  <td>
                    {t.status !== "done" && (
                      <form action={collectTaskAction}>
                        <input type="hidden" name="id" value={t.id} />
                        <input type="hidden" name="back" value={back} />
                        <SubmitButton className="btn btn-sm">Collecter</SubmitButton>
                      </form>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      <section className="card">
        <table className="table">
          <thead>
            <tr>
              <th>#</th>
              <th>Campagne</th>
              <th>Déclencheur</th>
              <th>Début</th>
              <th>Fin</th>
              <th>Statut</th>
              <th className="num">Tâches</th>
              <th className="num">Offres</th>
              <th className="num">Coût</th>
              <th>task_post</th>
            </tr>
          </thead>
          <tbody>
            {runs.map((r) => (
              <tr key={r.id} className={r.id === selected ? "selected" : ""}>
                <td>
                  <Link href={`/runs?id=${r.id}`}>#{r.id}</Link>
                </td>
                <td>{r.campaign_id ? <Link href={`/campaigns/${r.campaign_id}`}>{r.campaign_name}</Link> : "—"}</td>
                <td>{r.triggered_by}</td>
                <td>{fmtDate(r.started_at)}</td>
                <td>{fmtDate(r.finished_at)}</td>
                <td title={r.error ?? undefined}>
                  <StatusBadge status={r.status} />
                </td>
                <td className="num">
                  {r.done}/{r.tasks_count}
                  {r.errors > 0 && <span className="err-text"> ({r.errors} err.)</span>}
                </td>
                <td className="num">{r.items}</td>
                <td className="num">{usd(r.cost)}</td>
                <td>{gcsLink(r.gcs_uri)}</td>
              </tr>
            ))}
            {runs.length === 0 && (
              <tr>
                <td colSpan={10} className="muted">
                  Aucune exécution
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </section>
    </>
  );
}
