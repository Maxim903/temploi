import { saveCampaignAction } from "@/app/(console)/actions";
import { COUNTRIES } from "@/lib/countries";
import { EMPLOYMENT_TYPES, SCHEDULE_LABELS, type Campaign } from "@/lib/types";
import { SubmitButton } from "./SubmitButton";

export function CampaignForm({ campaign }: { campaign?: Campaign }) {
  const c = campaign;
  return (
    <form action={saveCampaignAction} className="form">
      {c && <input type="hidden" name="id" value={c.id} />}
      <div className="grid-2">
        <label>
          Nom
          <input name="name" defaultValue={c?.name} placeholder="Ex : Data Paris" />
        </label>
        <label>
          Planification
          <select name="schedule" defaultValue={c?.schedule ?? "manual"}>
            {Object.entries(SCHEDULE_LABELS).map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label>
        Mots-clés (un par ligne — une requête DataForSEO par mot-clé)
        <textarea
          name="keywords"
          rows={5}
          required
          defaultValue={c?.keywords.join("\n")}
          placeholder={"data analyst\ndéveloppeur react\nchef de projet digital"}
        />
      </label>
      <div className="grid-4">
        <label>
          Pays
          <select name="country_code" defaultValue={c?.country_code ?? "FR"} required>
            {COUNTRIES.map((k) => (
              <option key={k.code} value={k.code}>
                {k.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Ville / région (optionnel)
          <input name="location_name" defaultValue={c?.location_name ?? ""} placeholder="Paris,Ile-de-France,France" />
        </label>
        <label>
          ou location_code (optionnel)
          <input name="location_code" type="number" defaultValue={c?.location_code ?? ""} placeholder="ex. 1006094" />
        </label>
        <label>
          Langue (vide = celle du pays)
          <input name="language_code" defaultValue={c?.language_code ?? ""} placeholder="auto" />
        </label>
      </div>
      <p className="muted small">
        Sans ville ni code, la recherche couvre tout le pays. La ville doit être au format DataForSEO
        (« Ville,Région,Pays » en anglais) et appartenir au pays choisi.
      </p>
      <div className="grid-3">
        <label>
          Profondeur (résultats, 10–200)
          <input name="depth" type="number" min={10} max={200} step={10} defaultValue={c?.depth ?? 10} />
        </label>
        <label>
          Rayon (km, optionnel)
          <input name="location_radius" type="number" min={0} max={300} defaultValue={c?.location_radius ?? ""} />
        </label>
        <label>
          Priorité
          <select name="priority" defaultValue={String(c?.priority ?? 1)}>
            <option value="1">Normale</option>
            <option value="2">Haute (plus chère)</option>
          </select>
        </label>
      </div>
      <fieldset>
        <legend>Type de contrat (vide = tous)</legend>
        {EMPLOYMENT_TYPES.map((t) => (
          <label key={t.value} className="inline">
            <input type="checkbox" name="employment_type" value={t.value} defaultChecked={c?.employment_type.includes(t.value)} />
            {t.label}
          </label>
        ))}
      </fieldset>
      <label className="inline">
        <input type="checkbox" name="active" defaultChecked={c ? c.active : true} /> Active (incluse dans les lancements planifiés)
      </label>
      <div className="actions">
        <SubmitButton className="btn">{c ? "Enregistrer" : "Créer"}</SubmitButton>
        {!c && (
          <SubmitButton className="btn btn-primary" name="launch" value="1" pendingText="Lancement…">
            Créer et lancer
          </SubmitButton>
        )}
      </div>
    </form>
  );
}
