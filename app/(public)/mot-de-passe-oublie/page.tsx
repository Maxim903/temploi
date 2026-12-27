import type { Metadata } from "next";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Mot de passe oublié : Temploi", robots: { index: false } };

export default async function ForgotPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const { envoye, erreur } = await searchParams;
  return (
    <>
      <header className="site-head wrap">
        <a href="/accueil" className="logo">Temploi</a>
        <a href="/connexion">Se connecter</a>
      </header>
      <main className="wrap prose">
        <h1>Mot de passe oublié</h1>
        {envoye ? (
          <p role="status">
            Si un compte existe avec cette adresse, un lien vient de lui être envoyé. Il est valable 1 heure. Pensez à regarder dans
            les courriers indésirables.
          </p>
        ) : (
          <form action="/api/mot-de-passe-oublie" method="post" className="account-form">
            {erreur && <p className="notice notice-err" role="alert">Cette adresse e-mail n&apos;est pas valide. Vérifiez-la, puis recommencez.</p>}
            <label>
              Adresse e-mail de votre compte
              <input type="email" name="email" autoComplete="email" maxLength={254} required />
            </label>
            <button className="cta">Recevoir un lien</button>
          </form>
        )}
      </main>
    </>
  );
}
