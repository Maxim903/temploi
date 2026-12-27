import { Flash, fmtDate } from "@/components/Flash";
import { LinkForm } from "@/components/LinkForm";
import { SubmitButton } from "@/components/SubmitButton";
import { countryName } from "@/lib/countries";
import { BUDGETS, listInvitations, listUsers, missingSignupConfig, requireAdmin } from "@/lib/users";
import { deleteUserAction } from "../actions";
import { cancelInvitationAction, inviteAction, resetLinkAction } from "../actions-compte";

export const dynamic = "force-dynamic";

export default async function UsersPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  await requireAdmin();
  const sp = await searchParams;
  const [rows, invitations] = await Promise.all([listUsers(), listInvitations()]);
  const missing = missingSignupConfig();
  return (
    <>
      <div className="page-head">
        <h1>Utilisateurs</h1>
        <a href="/accueil" className="btn btn-sm">
          Voir la page publique
        </a>
      </div>
      <Flash ok={sp.ok} err={sp.err} />
      {missing.length > 0 && (
        <p className="flash flash-warn">
          Inscriptions publiques fermées : renseignez {missing.join(", ")} dans les variables d&apos;environnement.
          {!missing.some((m) => m.startsWith("LEGAL_")) && " Les invitations fonctionnent déjà."}
        </p>
      )}
      <section className="stats">
        <div className="stat">
          <span className="stat-label">Comptes</span>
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
        <h2>Inviter une personne</h2>
        <p className="muted">Vous envoyez le lien vous-même. Ses recherches et ses documents comptent dans vos dépenses, avec un plafond par jour.</p>
        <LinkForm action={inviteAction} label="Créer un lien">
          <input type="email" name="email" aria-label="Adresse e-mail de la personne" placeholder="Son adresse e-mail" maxLength={254} required className="grow" />
        </LinkForm>
        {invitations.length > 0 && (
          <table className="table">
            <thead>
              <tr><th>Invitation en attente</th><th>Expire le</th><th /></tr>
            </thead>
            <tbody>
              {invitations.map((i) => (
                <tr key={i.email}>
                  <td>{i.email}</td>
                  <td>{fmtDate(i.expires_at)}</td>
                  <td>
                    <form action={cancelInvitationAction}>
                      <input type="hidden" name="email" value={i.email} />
                      <SubmitButton className="btn btn-sm">Annuler</SubmitButton>
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      <section className="card">
        {rows.length === 0 ? (
          <p className="muted">Aucun compte pour le moment. Invitez une première personne ci-dessus.</p>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>Nom</th>
                <th>E-mail</th>
                <th>Pays visé</th>
                <th>Métier</th>
                <th>Budget</th>
                <th>Inscrit le</th>
                <th>Dernière connexion</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td>
                    {r.first_name} {r.last_name}
                  </td>
                  <td>
                    {r.email}
                    {!r.verified && <div className="muted small">adresse non confirmée</div>}
                  </td>
                  <td>{countryName(r.country_code)}</td>
                  <td>{r.job ?? "—"}</td>
                  <td>{BUDGETS.find((b) => b.value === r.budget)?.label ?? "—"}</td>
                  <td>{fmtDate(r.created_at)}</td>
                  <td>{fmtDate(r.last_login_at)}</td>
                  <td>
                    <LinkForm action={resetLinkAction} label="Lien de mot de passe">
                      <input type="hidden" name="id" value={r.id} />
                    </LinkForm>
                    <form action={deleteUserAction}>
                      <input type="hidden" name="id" value={r.id} />
                      <SubmitButton className="btn btn-sm btn-danger" confirm={`Supprimer le compte ${r.email} et toutes ses données ?`}>
                        Supprimer
                      </SubmitButton>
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
