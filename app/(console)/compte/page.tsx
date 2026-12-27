import { redirect } from "next/navigation";
import { Flash } from "@/components/Flash";
import { SubmitButton } from "@/components/SubmitButton";
import { PASSWORD_MAX, PASSWORD_MIN, requireUser } from "@/lib/users";
import { changePasswordAction, deleteAccountAction } from "../actions-compte";

export const dynamic = "force-dynamic";

export default async function AccountPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const user = await requireUser();
  if (user.role === "admin") redirect("/");
  const sp = await searchParams;
  return (
    <>
      <div className="page-head">
        <div>
          <h1>Mon compte</h1>
          <p className="muted">
            {user.first_name} {user.last_name}, {user.email}
          </p>
        </div>
      </div>
      <Flash ok={sp.ok} err={sp.err} />
      <div className="grid-2">
        <section className="card">
          <h2>Changer le mot de passe</h2>
          <form action={changePasswordAction} className="form">
            <label>
              Mot de passe actuel
              <input type="password" name="password" autoComplete="current-password" required />
            </label>
            <label>
              Nouveau mot de passe ({PASSWORD_MIN} caractères minimum)
              <input type="password" name="new_password" autoComplete="new-password" minLength={PASSWORD_MIN} maxLength={PASSWORD_MAX} required />
            </label>
            <div>
              <SubmitButton className="btn btn-primary">Changer le mot de passe</SubmitButton>
            </div>
          </form>
        </section>
        <section className="card">
          <h2>Supprimer mon compte</h2>
          <p>Votre parcours, vos recherches, vos analyses, vos CV et vos lettres seront effacés. Cette suppression est définitive.</p>
          <form action={deleteAccountAction} className="form">
            <label>
              Mot de passe
              <input type="password" name="password" autoComplete="current-password" required />
            </label>
            <div>
              <SubmitButton className="btn btn-danger" confirm="Supprimer définitivement votre compte et toutes vos données ?">
                Supprimer mon compte
              </SubmitButton>
            </div>
          </form>
        </section>
      </div>
    </>
  );
}
