import type { Metadata } from "next";
import { INACTIVITY_MONTHS, INVITATION_DAYS, UNVERIFIED_DAYS, publisher } from "@/lib/users";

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
        <h2>Données de votre compte</h2>
        <p>
          Nous enregistrons votre nom, votre adresse e-mail, votre mot de passe sous forme chiffrée irréversible et, si vous les
          indiquez, le pays visé, le métier et le montant que vous seriez prêt à payer. S&apos;y ajoute ce que vous saisissez ou
          produisez dans votre espace : parcours, CV importé, recherches, analyses, CV et lettres.
        </p>
        <p>
          Ces données servent à chercher des offres, à rédiger vos candidatures et à faire fonctionner votre compte. Les autres
          utilisateurs n&apos;y ont pas accès. Elles ne sont pas vendues. Elles ne sont accessibles à l&apos;éditeur que pour
          l&apos;assistance et la maintenance.
        </p>
        <h2>Prestataires</h2>
        <p>
          Votre parcours et vos critères sont transmis à un service d&apos;IA ({process.env.LLM_PROVIDER === "claude" ? "Anthropic" : "Google Gemini"})
          pour préparer les recherches, les analyses et les documents. Vos requêtes de recherche, sans votre nom, sont transmises à
          DataForSEO et conservées avec les offres trouvées chez Google Cloud. Votre adresse e-mail est transmise à Resend pour l&apos;envoi des
          messages liés à votre compte. L&apos;hébergeur du site et celui de la base de
          données stockent les informations de votre compte. Certains de ces prestataires se trouvent hors de l&apos;Union européenne.
        </p>
        <h2>Durée de conservation</h2>
        <p>
          Vous pouvez supprimer votre compte à tout moment depuis la page « Mon compte » : vos données sont alors effacées. Un compte
          sans connexion pendant {INACTIVITY_MONTHS} mois est supprimé automatiquement, de même qu&apos;un compte dont
          l&apos;adresse n&apos;est pas confirmée sous {UNVERIFIED_DAYS} jours. L&apos;adresse d&apos;une personne invitée qui ne crée pas de compte est
          supprimée après l&apos;expiration de l&apos;invitation ({INVITATION_DAYS} jours). Les requêtes de recherche déjà enregistrées
          avec les offres sont conservées sans lien avec votre identité.
        </p>
        <h2>Vos droits</h2>
        <p>
          Vous pouvez à tout moment retirer votre consentement ou demander l&apos;accès à vos données, leur rectification, leur
          suppression ou leur portabilité{p && <> en écrivant à <a href={`mailto:${p.email}`}>{p.email}</a></>}. Vous pouvez aussi
          adresser une réclamation à la CNIL ou à l&apos;autorité de votre pays.
        </p>
        <h2>Cookies</h2>
        <p>Un seul cookie est déposé, à la connexion, pour garder votre session ouverte pendant 30 jours. Le site n&apos;utilise aucun outil de mesure
          d&apos;audience.</p>
      </main>
    </>
  );
}
