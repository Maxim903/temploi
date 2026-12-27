import type { Metadata } from "next";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Se connecter : Temploi", robots: { index: false } };

const ERRORS: Record<string, string> = {
  identifiants: "Adresse e-mail ou mot de passe incorrect.",
  bloque: "Trop d'essais pour cette adresse. Réessayez dans 15 minutes.",
  technique: "La connexion n'a pas abouti. Réessayez dans quelques minutes.",
};

const INFOS: Record<string, string> = {
  confirme: "Votre adresse est confirmée. Connectez-vous.",
  motdepasse: "Votre mot de passe est changé. Connectez-vous.",
};

export default async function LoginPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const sp = await searchParams;
  const error = ERRORS[sp.erreur ?? ""];
  return (
    <>
      <header className="site-head wrap">
        <a href="/accueil" className="logo">Temploi</a>
        <a href="/accueil#inscription">Créer un compte</a>
      </header>
      <main className="wrap prose">
        <h1>Se connecter</h1>
        <form action="/api/connexion" method="post" className="account-form">
          {INFOS[sp.info ?? ""] && <p role="status">{INFOS[sp.info]}</p>}
          {error && <p className="notice notice-err" role="alert">{error}</p>}
          <input type="hidden" name="next" value={sp.next ?? ""} />
          <label>
            Adresse e-mail
            <input type="email" name="email" autoComplete="email" maxLength={254} required />
          </label>
          <label>
            Mot de passe
            <input type="password" name="password" autoComplete="current-password" maxLength={200} required />
          </label>
          <button className="cta">Se connecter</button>
          <a href="/mot-de-passe-oublie">Mot de passe oublié ?</a>
        </form>
      </main>
    </>
  );
}
