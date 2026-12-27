import type { Metadata } from "next";
import { missingEmailConfig } from "@/lib/email";
import { publisher } from "@/lib/users";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Mot de passe oublié : Temploi", robots: { index: false } };

export default async function ForgotPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const { envoye, erreur } = await searchParams;
  const contact = publisher()?.email;
  return (
    <>
      <header className="site-head wrap">
        <a href="/accueil" className="logo">Temploi</a>
        <a href="/connexion">Se connecter</a>
      </header>
      <main className="wrap prose">
        <h1>Mot de passe oublié</h1>
        {missingEmailConfig().length > 0 ? (
          <p>
            Le site n&apos;envoie pas encore d&apos;e-mails. Demandez un nouveau lien à la personne qui vous a donné accès
            {contact && <>, ou écrivez à <a href={`mailto:${contact}`}>{contact}</a></>}.
          </p>
        ) : envoye ? (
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
