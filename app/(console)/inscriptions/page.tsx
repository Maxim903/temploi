import { Flash, fmtDate } from "@/components/Flash";
import { SubmitButton } from "@/components/SubmitButton";
import { countryName } from "@/lib/countries";
import { BUDGETS, listWaitlist, publisher } from "@/lib/waitlist";
import { removeFromWaitlistAction } from "../actions";

export const dynamic = "force-dynamic";

export default async function WaitlistPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const sp = await searchParams;
  const rows = await listWaitlist();
  return (
    <>
      <div className="page-head">
        <h1>Liste d&apos;attente</h1>
        <a href="/accueil" className="btn btn-sm">Voir la page publique</a>
      </div>
      <Flash ok={sp.ok} err={sp.err} />
      {!publisher() && (
        <p className="flash flash-warn">
          Inscriptions fermées : renseignez les variables LEGAL_NAME et LEGAL_EMAIL, affichées sur la page de confidentialité.
        </p>
      )}
      <section className="stats">
        <div className="stat">
          <span className="stat-label">Inscrits</span>
          <span className="stat-value">{rows.length}</span>
        </div>
        {BUDGETS.map((b) => (
          <div className="stat" key={b.value}>
            <span className="stat-label">{b.label}</span>
            <span className="stat-value">{rows.filter((r) => r.budget === b.value).length}</span>
          </div>
        ))}
      </section>
      <section className="card">
        {rows.length === 0 ? (
          <p className="muted">Aucune inscription pour le moment. Partagez l&apos;adresse de la page publique.</p>
        ) : (
          <table className="table">
            <thead>
              <tr><th>E-mail</th><th>Pays visé</th><th>Métier</th><th>Budget</th><th>Inscrit le</th><th /></tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td>{r.email}</td>
                  <td>{countryName(r.country_code)}</td>
                  <td>{r.job ?? "—"}</td>
                  <td>{BUDGETS.find((b) => b.value === r.budget)?.label ?? "—"}</td>
                  <td>{fmtDate(r.created_at)}</td>
                  <td>
                    <form action={removeFromWaitlistAction}>
                      <input type="hidden" name="id" value={r.id} />
                      <SubmitButton className="btn btn-sm btn-danger" confirm={`Supprimer ${r.email} ?`}>Supprimer</SubmitButton>
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </>
  );
}
