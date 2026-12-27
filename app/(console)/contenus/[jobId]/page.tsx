import Link from "next/link";
import { notFound } from "next/navigation";
import { Flash, StatusBadge, fmtDate } from "@/components/Flash";
import { SubmitButton } from "@/components/SubmitButton";
import { getOffer } from "@/lib/analytics";
import { visibleCampaignIds } from "@/lib/jobs";
import { ownerScope, requireUser } from "@/lib/users";
import { getOfferContent } from "@/lib/offer-content";
import { languageLabel } from "@/lib/conventions";
import { countryName } from "@/lib/countries";
import { fetchContentAction } from "../../actions-ai";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

function List({ title, items }: { title: string; items?: string[] }) {
  if (!items?.length) return null;
  return (
    <div>
      <h3>{title}</h3>
      <ul className="tight">
        {items.map((x, i) => (
          <li key={i}>{x}</li>
        ))}
      </ul>
    </div>
  );
}

export default async function ContenuPage({
  params,
  searchParams,
}: {
  params: Promise<{ jobId: string }>;
  searchParams: Promise<Record<string, string>>;
}) {
  const user = await requireUser();
  const { jobId } = await params;
  const id = decodeURIComponent(jobId);
  const sp = await searchParams;
  const visible = await visibleCampaignIds(ownerScope(user));
  if (visible && !(await getOffer(id, visible))) notFound();
  const row = await getOfferContent(id);
  if (!row) notFound();
  const d = row.data;
  const self = `/contenus/${encodeURIComponent(id)}`;

  return (
    <>
      <div className="page-head">
        <div>
          <Link href={visible ? `/candidatures/${encodeURIComponent(id)}` : "/contenus"} className="small">
            ← {visible ? "Candidature" : "Contenu des offres"}
          </Link>
          <h1>{d?.title || row.title}</h1>
          <p className="muted">
            {d?.employer_name || row.employer_name} · {d?.location || row.location} · {countryName(row.country_code)}
          </p>
        </div>
        <div className="actions">
          <form action={fetchContentAction}>
            <input type="hidden" name="job_id" value={id} />
            <input type="hidden" name="back" value={self} />
            <SubmitButton className="btn btn-sm" pendingText="Récupération…">
              Récupérer à nouveau
            </SubmitButton>
          </form>
          <Link className="btn btn-sm btn-primary" href={`/candidatures/${encodeURIComponent(id)}`}>
            CV + lettre →
          </Link>
        </div>
      </div>
      <Flash ok={sp.ok} err={sp.err} />

      <section className="card">
        <div className="kv">
          <span>Statut</span>
          <span>
            <StatusBadge status={row.status} /> {row.error && <span className="err-text small">{row.error}</span>}
          </span>
          <span>Domaine</span>
          <span>{row.domain ?? "—"}</span>
          <span>Secteur</span>
          <span>{d?.sector || "—"}</span>
          <span>Séniorité</span>
          <span>{row.seniority ?? "—"}</span>
          <span>Contrat</span>
          <span>{d?.contract || "—"}</span>
          <span>Télétravail</span>
          <span>{d?.remote || "—"}</span>
          <span>Salaire</span>
          <span>{d?.salary || "—"}</span>
          <span>Langue</span>
          <span>{row.language ? languageLabel(row.language) : "—"}</span>
          <span>Contact</span>
          <span>{d?.contact_name || "—"}</span>
          <span>Source</span>
          <span className="break">
            {row.method} — {row.fetched_url ? <a href={row.fetched_url} target="_blank" rel="noreferrer">{row.fetched_url}</a> : "—"}
            {row.source_url && row.source_url !== row.fetched_url && (
              <>
                {" "}
                (Google Jobs : <a href={row.source_url} target="_blank" rel="noreferrer">lien d&apos;origine</a>)
              </>
            )}
          </span>
          <span>Récupéré</span>
          <span>
            {fmtDate(row.fetched_at)} · {(row.input_tokens + row.output_tokens).toLocaleString("fr-FR")} tokens
          </span>
        </div>
      </section>

      {d && (
        <div className="grid-2">
          <section className="card">
            {d.company_summary && (
              <>
                <h3>Entreprise</h3>
                <p>{d.company_summary}</p>
              </>
            )}
            <List title="Missions" items={d.missions} />
            <List title="Profil recherché" items={d.requirements} />
            <List title="Atouts" items={d.nice_to_have} />
          </section>
          <section className="card">
            <List title="Compétences" items={d.skills} />
            <h3>Mots-clés ATS</h3>
            <div className="chips">
              {d.ats_keywords.map((k) => (
                <span className="chip" key={k}>
                  {k}
                </span>
              ))}
            </div>
            <List title="Avantages" items={d.benefits} />
            {d.application_instructions && (
              <>
                <h3>Modalités de candidature</h3>
                <p>{d.application_instructions}</p>
              </>
            )}
          </section>
        </div>
      )}

      <section className="card">
        <h2>Annonce complète</h2>
        <div className="offer-text">{row.content ?? "—"}</div>
      </section>
    </>
  );
}
