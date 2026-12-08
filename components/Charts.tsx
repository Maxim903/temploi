import type { Count } from "@/lib/analytics";

const nf = new Intl.NumberFormat("fr-FR");

/** Classement horizontal, une seule série : valeurs toujours visibles, pas de légende. */
export function BarList({
  title,
  subtitle,
  data,
  empty = "Aucune donnée sur la période",
}: {
  title: string;
  subtitle?: string;
  data: Count[];
  empty?: string;
}) {
  const max = Math.max(1, ...data.map((d) => d.value));
  const total = data.reduce((a, d) => a + d.value, 0);
  return (
    <section className="card">
      <div className="card-head">
        <h3>{title}</h3>
        {subtitle && <span className="muted small">{subtitle}</span>}
      </div>
      {total === 0 ? (
        <p className="muted">{empty}</p>
      ) : (
        <ul className="barlist">
          {data.map((d) => (
            <li key={d.label} title={`${d.label} : ${nf.format(d.value)}`} tabIndex={0}>
              <span className="barlist-label">{d.label}</span>
              <span className="barlist-track">
                <span className="barlist-bar" style={{ width: `${(d.value / max) * 100}%` }} />
              </span>
              <span className="barlist-value">{nf.format(d.value)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Histogramme vertical (catégories ordonnées), infobulle au survol / focus. */
export function Histogram({
  title,
  subtitle,
  data,
  empty = "Aucune donnée sur la période",
}: {
  title: string;
  subtitle?: string;
  data: Count[];
  empty?: string;
}) {
  const max = Math.max(1, ...data.map((d) => d.value));
  const total = data.reduce((a, d) => a + d.value, 0);
  const every = Math.ceil(data.length / 6);
  return (
    <section className="card">
      <div className="card-head">
        <h3>{title}</h3>
        {subtitle && <span className="muted small">{subtitle}</span>}
      </div>
      {total === 0 ? (
        <p className="muted">{empty}</p>
      ) : (
        <>
          <div className="columns" role="list">
            <span className="columns-max">{nf.format(max)}</span>
            {data.map((d) => (
              <div key={d.label} className="col" role="listitem" tabIndex={0} aria-label={`${d.label} : ${d.value}`}>
                <span className="col-bar" style={{ height: `${(d.value / max) * 100}%` }} />
                <span className="tip">
                  <strong>{nf.format(d.value)}</strong> {d.label}
                </span>
              </div>
            ))}
          </div>
          <div className="columns-axis spread">
            {data.map((d, i) => (
              <span key={d.label}>{i % every === 0 || i === data.length - 1 ? d.label : ""}</span>
            ))}
          </div>
        </>
      )}
    </section>
  );
}

export function Stat({
  label,
  value,
  sub,
  delta,
}: {
  label: string;
  value: string;
  sub?: string;
  delta?: { value: number; label: string } | null;
}) {
  return (
    <div className="stat">
      <span className="stat-label">{label}</span>
      <span className="stat-value">{value}</span>
      {delta && Number.isFinite(delta.value) && (
        <span className={`stat-delta ${delta.value >= 0 ? "up" : "down"}`}>
          {delta.value >= 0 ? "▲" : "▼"} {Math.abs(delta.value).toLocaleString("fr-FR", { maximumFractionDigits: 0 })} %{" "}
          <span className="muted">{delta.label}</span>
        </span>
      )}
      {sub && <span className="stat-sub">{sub}</span>}
    </div>
  );
}
