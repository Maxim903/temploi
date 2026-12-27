import type { Metadata } from "next";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Confirmer mon adresse : Temploi", robots: { index: false }, referrer: "no-referrer" };

/** Un bouton plutôt qu'une confirmation à l'ouverture : les antivirus de messagerie ouvrent les liens à l'avance. */
export default async function ConfirmPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const { token, erreur } = await searchParams;
  return (
    <>
      <header className="site-head wrap">
        <a href="/accueil" className="logo">Temploi</a>
      </header>
      <main className="wrap prose">
        <h1>Confirmer mon adresse</h1>
        {erreur === "technique" ? (
          <p>La confirmation n&apos;a pas abouti. Rouvrez le lien reçu par e-mail dans quelques minutes.</p>
        ) : erreur || !token ? (
          <p>
            Ce lien a expiré ou a déjà servi. <a href="/compte">Connectez-vous</a> pour vérifier votre compte ou recevoir un nouveau lien.
          </p>
        ) : (
          <form action="/api/confirmation" method="post" className="account-form">
            <input type="hidden" name="token" value={token} />
            <button className="cta">Confirmer mon adresse</button>
          </form>
        )}
      </main>
    </>
  );
}
