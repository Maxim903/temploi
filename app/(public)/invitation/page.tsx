import type { Metadata } from "next";
import { AccountForm } from "@/components/AccountForm";
import { findInvitation, publisher } from "@/lib/users";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Invitation : Temploi", robots: { index: false }, referrer: "same-origin" };

export default async function InvitationPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const { token, erreur } = await searchParams;
  const email = token && publisher() ? await findInvitation(token) : null;
  return (
    <>
      <header className="site-head wrap">
        <a href="/accueil" className="logo">Temploi</a>
        <a href="/connexion">Se connecter</a>
      </header>
      <main className="wrap prose">
        <h1>Créer votre compte</h1>
        {email ? (
          <>
            <p>Ce lien vous donne accès à Temploi. Votre espace est personnel : les autres utilisateurs n&apos;y ont pas accès.</p>
            <AccountForm erreur={erreur} invite={{ token, email }} />
          </>
        ) : (
          <p>
            Cette invitation a expiré, a été annulée ou a déjà servi. Si votre compte existe, <a href="/connexion">connectez-vous</a>.
            Sinon, demandez un nouveau lien à la personne qui vous l&apos;a envoyé.
          </p>
        )}
      </main>
    </>
  );
}
