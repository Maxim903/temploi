import { AccountForm } from "@/components/AccountForm";
import { CountrySheet } from "@/components/CountrySheet";
import { COUNTRIES } from "@/lib/countries";
import { missingSignupConfig } from "@/lib/users";

export const dynamic = "force-dynamic";

export default async function HomePage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const { erreur } = await searchParams;
  const open = missingSignupConfig().length === 0;
  const countries = [...COUNTRIES].sort((a, b) => a.name.localeCompare(b.name, "fr"));

  return (
    <>
      <div className="hero">
        <header className="site-head wrap">
          <a href="/accueil" className="logo">Temploi</a>
          <a href="/connexion">Se connecter</a>
        </header>
        <main className="wrap hero-grid">
          <div>
            <h1>Un CV français ne passe pas partout.</h1>
            <p className="lead">
              Temploi trouve des offres dans {COUNTRIES.length} pays, puis adapte votre CV et votre lettre à l&apos;annonce et aux
              usages du pays.
            </p>
            <a className="cta" href="#inscription">Créer un compte</a>
            <p className="soon">Gratuit pendant le lancement, dans la limite d&apos;un quota quotidien.</p>
          </div>
          <CountrySheet />
        </main>
      </div>

      <section className="wrap split">
        <h2>De votre parcours à la candidature</h2>
        <ol className="steps">
          <li>
            <h3>Vous décrivez votre parcours une fois</h3>
            <p>Importez votre CV en PDF ou remplissez les rubriques : expériences, formation, compétences, langues.</p>
          </li>
          <li>
            <h3>Vous cherchez par métier ou par compétences</h3>
            <p>Les recherches sont formulées dans la langue du pays. Chaque offre renvoie vers l&apos;annonce d&apos;origine.</p>
          </li>
          <li>
            <h3>Vous voyez ce qui colle et ce qui manque</h3>
            <p>Chaque exigence de l&apos;annonce est comparée à votre parcours, avec les mots-clés à reprendre.</p>
          </li>
          <li>
            <h3>Vous relisez, puis vous postulez</h3>
            <p>
              Le CV et la lettre sont rédigés par une IA à partir de votre parcours, avec pour consigne de ne rien inventer.
              Vous les récupérez en PDF ou en Word et les relisez avant envoi.
            </p>
          </li>
        </ol>
      </section>

      <section className="offer">
        <div className="wrap offer-grid">
          <div>
            <h2>Les offres resteront gratuites</h2>
            <p>Chercher, consulter les offres et accéder à l&apos;annonce d&apos;origine ne vous coûte rien.</p>
          </div>
          <div>
            <h2>Les outils de candidature seront payants</h2>
            <p>
              CV, lettre, analyse de l&apos;annonce et préparation d&apos;entretien. Ils sont gratuits pendant le lancement. Le prix n&apos;est pas
              fixé : dites-nous le vôtre ci-dessous.
            </p>
          </div>
        </div>
      </section>

      <section className="wrap split">
        <h2>Les {COUNTRIES.length} pays couverts</h2>
        <div>
          <p className="countries">{countries.map((c) => c.name).join(", ")}.</p>
          <p className="quiet">Le nombre d&apos;offres varie beaucoup d&apos;un pays à l&apos;autre.</p>
        </div>
      </section>

      <section className="join" id="inscription">
        <div className="wrap split">
          <div>
            <h2>Créer un compte</h2>
            <p>
              Votre parcours, vos recherches et vos candidatures restent dans votre espace personnel. Déjà inscrit ?{" "}
              <a href="/connexion">Se connecter</a>
            </p>
          </div>
          {!open ? (
            <p className="notice">Les inscriptions ne sont pas encore ouvertes. Revenez bientôt.</p>
          ) : (
            <AccountForm erreur={erreur} />
          )}
        </div>
      </section>

      <footer className="wrap site-foot">
        <span>Temploi</span>
        <a href="/confidentialite">Confidentialité et mentions légales</a>
      </footer>
    </>
  );
}
