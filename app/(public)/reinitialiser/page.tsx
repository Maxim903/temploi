import type { Metadata } from "next";
import { PASSWORD_MAX, PASSWORD_MIN } from "@/lib/users";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Nouveau mot de passe : Temploi", robots: { index: false }, referrer: "no-referrer" };

export default async function ResetPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const { token, erreur } = await searchParams;
  return (
    <>
      <header className="site-head wrap">
        <a href="/accueil" className="logo">Temploi</a>
      </header>
      <main className="wrap prose">
        <h1>Nouveau mot de passe</h1>
        {!token || erreur === "lien" ? (
          <p>
            Ce lien a expiré ou a déjà servi. <a href="/mot-de-passe-oublie">Demander un nouveau lien</a>
          </p>
        ) : (
          <form action="/api/reinitialisation" method="post" className="account-form">
            {erreur && (
              <p className="notice notice-err" role="alert">
                {erreur === "motdepasse"
                  ? `Choisissez un mot de passe d'au moins ${PASSWORD_MIN} caractères.`
                  : "Le mot de passe n'a pas été changé. Réessayez dans quelques minutes."}
              </p>
            )}
            <input type="hidden" name="token" value={token} />
            <label>
              Nouveau mot de passe ({PASSWORD_MIN} caractères minimum)
              <input type="password" name="password" autoComplete="new-password" minLength={PASSWORD_MIN} maxLength={PASSWORD_MAX} required />
            </label>
            <button className="cta">Changer le mot de passe</button>
          </form>
        )}
      </main>
    </>
  );
}
