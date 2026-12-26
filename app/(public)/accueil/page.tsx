import { CountrySheet } from "@/components/CountrySheet";
import { COUNTRIES } from "@/lib/countries";
import { BUDGETS, publisher } from "@/lib/waitlist";

export const dynamic = "force-dynamic";

const ERRORS: Record<string, string> = {
  email: "Cette adresse e-mail n'est pas valide. Vérifiez-la, puis recommencez.",
  accord: "Cochez la case d'accord pour que nous puissions vous écrire.",
  erreur: "L'inscription n'a pas été enregistrée. Réessayez dans quelques minutes.",
};

export default async function HomePage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const { inscription } = await searchParams;
  const open = publisher() !== null;
  const countries = [...COUNTRIES].sort((a, b) => a.name.localeCompare(b.name, "fr"));
  const error = ERRORS[inscription ?? ""];

  return (
    <>
      <div className="hero">
        <header className="site-head wrap">
          <a href="/accueil" className="logo">Temploi</a>
          <a href="#inscription">Liste d&apos;attente</a>
        </header>
        <main className="wrap hero-grid">
          <div>
            <h1>Un CV français ne passe pas partout.</h1>
            <p className="lead">
              Temploi trouve des offres dans {COUNTRIES.length} pays, puis adapte votre CV et votre lettre à l&apos;annonce et aux
              usages du pays.
            </p>
            <a className="cta" href="#inscription">Rejoindre la liste d&apos;attente</a>
            <p className="soon">Le service est en préparation. L&apos;inscription est gratuite et n&apos;engage à rien.</p>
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
            <h2>Les offres seront gratuites</h2>
            <p>Chercher, consulter les offres et accéder à l&apos;annonce d&apos;origine ne vous coûtera rien.</p>
          </div>
          <div>
            <h2>Les outils de candidature seront payants</h2>
            <p>
              CV, lettre, analyse de l&apos;annonce et préparation d&apos;entretien. Le prix n&apos;est pas fixé : dites-nous le vôtre
              ci-dessous.
            </p>
          </div>
        </div>
      </section>

      <section className="wrap split">
        <h2>Les {COUNTRIES.length} pays prévus</h2>
        <div>
          <p className="countries">{countries.map((c) => c.name).join(", ")}.</p>
          <p className="quiet">Le nombre d&apos;offres varie beaucoup d&apos;un pays à l&apos;autre.</p>
        </div>
      </section>

      <section className="join" id="inscription">
        <div className="wrap split">
          <div>
            <h2>Rejoindre la liste d&apos;attente</h2>
            <p>Nous vous écrirons à l&apos;ouverture du service. Seule l&apos;adresse e-mail est obligatoire.</p>
          </div>
          {inscription === "ok" ? (
            <p className="notice" role="status">Votre inscription est enregistrée. Nous vous écrirons à l&apos;ouverture.</p>
          ) : !open ? (
            <p className="notice">Les inscriptions ne sont pas encore ouvertes. Revenez bientôt.</p>
          ) : (
            <form action="/api/inscription" method="post">
              {error && <p className="notice notice-err" role="alert">{error}</p>}
              <label>
                Adresse e-mail
                <input type="email" name="email" autoComplete="email" maxLength={254} required />
              </label>
              <label>
                Pays visé (facultatif)
                <select name="country" defaultValue="">
                  <option value="">Choisir un pays</option>
                  {countries.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
                </select>
              </label>
              <label>
                Métier recherché (facultatif)
                <input name="job" maxLength={120} />
              </label>
              <label>
                Pour les outils de candidature, vous paieriez (facultatif)
                <select name="budget" defaultValue="">
                  <option value="">Choisir un montant</option>
                  {BUDGETS.map((b) => <option key={b.value} value={b.value}>{b.label}</option>)}
                </select>
              </label>
              <div className="trap" aria-hidden="true">
                <label>Ne pas remplir<input name="site" tabIndex={-1} autoComplete="off" /></label>
              </div>
              <label className="check">
                <input type="checkbox" name="accord" required />
                <span>
                  J&apos;accepte que Temploi conserve ces informations pour m&apos;informer de l&apos;ouverture.{" "}
                  <a href="/confidentialite">Confidentialité</a>
                </span>
              </label>
              <button className="cta">Rejoindre la liste d&apos;attente</button>
            </form>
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
