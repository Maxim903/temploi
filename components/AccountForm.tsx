import { COUNTRIES } from "@/lib/countries";
import { BUDGETS, PASSWORD_MAX, PASSWORD_MIN } from "@/lib/users";

const ERRORS: Record<string, string> = {
  nom: "Indiquez votre prénom et votre nom.",
  email: "Cette adresse e-mail n'est pas valide. Vérifiez-la, puis recommencez.",
  motdepasse: `Choisissez un mot de passe d'au moins ${PASSWORD_MIN} caractères.`,
  accord: "Cochez la case d'accord pour créer votre compte.",
  existe: "Un compte existe déjà avec cette adresse. Connectez-vous.",
  sature: "Trop d'inscriptions en ce moment. Réessayez dans une heure.",
  technique: "Le compte n'a pas été créé. Réessayez dans quelques minutes.",
};

/** Création de compte. Avec une invitation, l'adresse est celle choisie par l'administrateur (le serveur ignore toute autre valeur). */
export function AccountForm({ erreur, invite }: { erreur?: string; invite?: { token: string; email: string } }) {
  const error = ERRORS[erreur ?? ""];
  const countries = [...COUNTRIES].sort((a, b) => a.name.localeCompare(b.name, "fr"));
  return (
    <form action="/api/compte" method="post" className="account-form">
      {error && <p className="notice notice-err" role="alert">{error}</p>}
      {invite && <input type="hidden" name="invitation" value={invite.token} />}
      <div className="pair">
        <label>
          Prénom
          <input name="first_name" autoComplete="given-name" maxLength={80} required />
        </label>
        <label>
          Nom
          <input name="last_name" autoComplete="family-name" maxLength={80} required />
        </label>
      </div>
      <label>
        Adresse e-mail
        <input type="email" name="email" autoComplete="email" maxLength={254} defaultValue={invite?.email} readOnly={Boolean(invite)} required />
      </label>
      <label>
        Mot de passe ({PASSWORD_MIN} caractères minimum)
        <input type="password" name="password" autoComplete="new-password" minLength={PASSWORD_MIN} maxLength={PASSWORD_MAX} required />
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
          J&apos;accepte que Temploi utilise mes données pour chercher des offres et rédiger mes candidatures, y compris
          avec une IA. <a href="/confidentialite">Confidentialité</a>
        </span>
      </label>
      <button className="cta">Créer un compte</button>
    </form>
  );
}
