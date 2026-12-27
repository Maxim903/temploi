import Link from "next/link";
import { Flash, fmtDate } from "@/components/Flash";
import { SubmitButton } from "@/components/SubmitButton";
import { COUNTRIES, countryName } from "@/lib/countries";
import { LANGUAGES } from "@/lib/conventions";
import { listSearches, MODE_LABELS, profileSearchDefaults } from "@/lib/search";
import { requireUser } from "@/lib/users";
import { createSearchAction } from "../actions-ai";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

export default async function RecherchePage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const mode = sp.mode === "title" ? "title" : "skills";
  const [defaults, searches] = await Promise.all([profileSearchDefaults(user.id), listSearches(user.id)]);
  const defaultCountry = (sp.country || "FR").toUpperCase();

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Recherche d&apos;offres</h1>
          <p className="muted small">
            Choisissez la base de la recherche : vos <strong>compétences</strong> (l&apos;agent en déduit les postes qui les
            mobilisent) ou l&apos;<strong>intitulé du poste visé</strong> (l&apos;agent ajoute les variantes réellement
            publiées). Il prépare les requêtes Google Jobs dans la langue du pays. Vous les relisez avant de lancer la collecte,
            puis les offres sont classées selon leur correspondance avec vos critères.
          </p>
        </div>
      </div>
      <Flash ok={sp.ok} err={sp.err} />

      <section className="card">
        <div className="chips">
          <Link className={`chip${mode === "skills" ? " active" : ""}`} href="/recherche?mode=skills">
            {MODE_LABELS.skills}
          </Link>
          <Link className={`chip${mode === "title" ? " active" : ""}`} href="/recherche?mode=title">
            {MODE_LABELS.title}
          </Link>
        </div>

        <form action={createSearchAction} className="form">
          <input type="hidden" name="mode" value={mode} />
          {mode === "skills" ? (
            <>
              <fieldset className="form-row">
                <label className="inline">
                  <input type="radio" name="source" value="profile" defaultChecked={defaults.skills.length > 0} disabled={!defaults.skills.length} />{" "}
                  Les compétences de ma <Link href="/parcours">Base de parcours</Link>
                  {defaults.skills.length > 0 ? ` (${defaults.skills.length})` : " (rubrique vide)"}
                </label>
                <label className="inline">
                  <input type="radio" name="source" value="manual" defaultChecked={!defaults.skills.length} /> Les compétences saisies
                  ci-dessous
                </label>
              </fieldset>
              {defaults.skills.length > 0 && (
                <div className="chips">
                  {defaults.skills.slice(0, 40).map((s) => (
                    <span key={s} className="chip">
                      {s}
                    </span>
                  ))}
                </div>
              )}
              <label>
                Compétences (une par ligne ou séparées par des virgules)
                <textarea
                  name="skills"
                  rows={5}
                  defaultValue={defaults.skills.join("\n")}
                  placeholder={"Python\nSQL\nPower BI\nModélisation de données"}
                />
                <span className="hint muted small">
                  Pré-rempli avec votre Base de parcours : retirez ou ajoutez des compétences, puis choisissez « saisies
                  ci-dessous ».
                </span>
              </label>
            </>
          ) : (
            <label>
              Intitulé(s) du poste visé (un par ligne)
              <textarea
                name="titles"
                rows={4}
                defaultValue={defaults.titles.join("\n")}
                placeholder={"Data analyst\nChargé d'études statistiques"}
                required
              />
            </label>
          )}
          <div className="grid-4">
            <label>
              Pays
              <select name="country" defaultValue={defaultCountry}>
                {COUNTRIES.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Ville / région (optionnel)
              <input name="location" placeholder="Paris,Ile-de-France,France" />
            </label>
            <label>
              Langue des annonces
              <select name="language" defaultValue="">
                <option value="">Celle du pays</option>
                {LANGUAGES.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Requêtes maximum
              <input name="max_queries" type="number" min={1} max={15} defaultValue={6} />
            </label>
          </div>
          <div>
            <SubmitButton className="btn btn-primary" pendingText="L'agent prépare la recherche…">
              Préparer la recherche
            </SubmitButton>
          </div>
        </form>
      </section>

      <section className="card">
        <h3>Recherches ({searches.length})</h3>
        <table className="table">
          <thead>
            <tr>
              <th>#</th>
              <th>Type</th>
              <th>Critères</th>
              <th>Pays</th>
              <th className="num">Requêtes</th>
              <th>Collecte</th>
              <th>Créée</th>
            </tr>
          </thead>
          <tbody>
            {searches.map((s) => (
              <tr key={s.id}>
                <td>
                  <Link href={`/recherche/${s.id}`}>#{s.id}</Link>
                </td>
                <td>{MODE_LABELS[s.mode]}</td>
                <td title={s.terms.join(", ")}>
                  <Link href={`/recherche/${s.id}`}>
                    {s.terms.slice(0, 4).join(", ")}
                    {s.terms.length > 4 && ` +${s.terms.length - 4}`}
                  </Link>
                </td>
                <td>
                  {countryName(s.country_code)}
                  {s.location_name && <div className="muted small">{s.location_name}</div>}
                </td>
                <td className="num">{s.plan.queries.length}</td>
                <td>{!s.campaign_id ? (
                    <span className="muted">pas encore lancée</span>
                  ) : user.role === "admin" ? (
                    <Link href={`/campaigns/${s.campaign_id}`}>campagne #{s.campaign_id}</Link>
                  ) : (
                    "lancée"
                  )}</td>
                <td>{fmtDate(s.created_at)}</td>
              </tr>
            ))}
            {searches.length === 0 && (
              <tr>
                <td colSpan={7} className="muted">
                  Aucune recherche pour l&apos;instant.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </section>
    </>
  );
}
