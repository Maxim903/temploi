import { Flash, fmtDate } from "@/components/Flash";
import { SubmitButton } from "@/components/SubmitButton";
import { IDENTITY_FIELDS, SECTION_FIELDS, completeness, getProfile } from "@/lib/profile";
import { requireUser } from "@/lib/users";
import { importProfileAction, saveProfileAction } from "../actions-ai";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

export default async function ParcoursPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const { profile, updated_at } = await getProfile(user.id);
  const comp = completeness(profile);

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Base de parcours</h1>
          <p className="muted small">
            Tout votre parcours, en détail : c&apos;est la seule source de l&apos;agent qui rédige vos CV et lettres. Il
            sélectionne, traduit et met en forme, mais n&apos;invente jamais rien. Soyez exhaustif et chiffré.
          </p>
        </div>
        <div className="stat compact-stat">
          <span className="stat-label">Complétude</span>
          <span className="stat-value">{comp.score} %</span>
          <span className="stat-sub">
            {comp.missing.length ? `À compléter : ${comp.missing.join(", ")}` : "Prêt pour la génération"}
            {updated_at && <> · maj {fmtDate(updated_at)}</>}
          </span>
        </div>
      </div>
      <Flash ok={sp.ok} err={sp.err} />

      <section className="card">
        <h2>Importer un CV existant</h2>
        <form action={importProfileAction} className="form">
          <div className="form-row">
            <label>
              CV en PDF (ou fichier texte)
              <input type="file" name="file" accept=".pdf,.txt,.md,application/pdf,text/plain" />
            </label>
            <label className="grow">
              … ou collez un texte (profil LinkedIn, ancien CV, notes)
              <textarea name="text" rows={3} />
            </label>
          </div>
          <div className="actions">
            <label className="inline">
              <input type="radio" name="mode" value="fill" defaultChecked /> Compléter les champs vides
            </label>
            <label className="inline">
              <input type="radio" name="mode" value="replace" /> Remplacer les champs existants
            </label>
            <SubmitButton pendingText="Analyse par l'agent…" className="btn btn-sm">
              Importer avec l&apos;agent
            </SubmitButton>
          </div>
        </form>
      </section>

      <form action={saveProfileAction} className="form">
        <section className="card form">
          <h2>Identité et coordonnées</h2>
          <p className="muted small">
            L&apos;agent n&apos;affiche que ce qui est d&apos;usage dans le pays de l&apos;offre (ex. ni photo ni date de
            naissance aux États-Unis, photo et date de naissance possibles en Allemagne).
          </p>
          <div className="grid-3">
            {IDENTITY_FIELDS.map((f) => (
              <label key={f.key}>
                {f.label}
                <input name={`identity.${f.key}`} defaultValue={profile.identity[f.key]} />
              </label>
            ))}
          </div>
        </section>

        <section className="card form">
          <h2>Parcours</h2>
          {SECTION_FIELDS.map((f) => (
            <label key={f.key}>
              {f.label}
              {f.hint && <span className="muted small hint">{f.hint}</span>}
              <textarea name={f.key} rows={f.rows} defaultValue={profile[f.key]} className="prose-input" />
            </label>
          ))}
        </section>

        <div className="actions sticky-actions">
          <SubmitButton className="btn btn-primary" pendingText="Enregistrement…">
            Enregistrer la base de parcours
          </SubmitButton>
        </div>
      </form>
    </>
  );
}
