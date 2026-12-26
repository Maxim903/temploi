import type { Metadata } from "next";
import { RETENTION_MONTHS, publisher } from "@/lib/waitlist";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Confidentialité et mentions légales : Temploi" };

export default function PrivacyPage() {
  const p = publisher();
  return (
    <>
      <header className="site-head wrap">
        <a href="/accueil" className="logo">Temploi</a>
      </header>
      <main className="wrap prose">
        <h1>Confidentialité et mentions légales</h1>
        <h2>Éditeur du site</h2>
        {p ? (
          <p>
            {p.name}
            {p.address && <><br />{p.address}</>}
            <br /><a href={`mailto:${p.email}`}>{p.email}</a>
          </p>
        ) : (
          <p>Ces informations seront publiées avant l&apos;ouverture des inscriptions.</p>
        )}
        <h2>Hébergeur</h2>
        <p>Vercel Inc., 440 N Barranca Avenue #4133, Covina, CA 91723, États-Unis.</p>
        <h2>Données de la liste d&apos;attente</h2>
        <p>
          Nous enregistrons votre adresse e-mail, la date d&apos;inscription et, si vous les indiquez, le pays visé, le métier
          recherché et le montant que vous seriez prêt à payer.
        </p>
        <p>
          Ces données servent à vous prévenir de l&apos;ouverture du service et à mesurer l&apos;intérêt qu&apos;il suscite. Elles
          sont traitées avec votre consentement et ne sont pas vendues. Nos prestataires d&apos;hébergement du site et de la base
          de données y ont accès pour faire fonctionner le service, ce qui peut impliquer un transfert hors de l&apos;Union européenne.
        </p>
        <p>Elles sont supprimées au plus tard {RETENTION_MONTHS} mois après votre inscription.</p>
        <h2>Vos droits</h2>
        <p>
          Vous pouvez à tout moment retirer votre consentement ou demander l&apos;accès à vos données, leur rectification, leur
          suppression ou leur portabilité{p && <> en écrivant à <a href={`mailto:${p.email}`}>{p.email}</a></>}. Vous pouvez aussi
          adresser une réclamation à la CNIL ou à l&apos;autorité de votre pays.
        </p>
        <h2>Cookies</h2>
        <p>Les pages publiques ne déposent aucun cookie et n&apos;utilisent aucun outil de mesure d&apos;audience.</p>
      </main>
    </>
  );
}
