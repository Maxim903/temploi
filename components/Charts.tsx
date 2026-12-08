import type { Count } from "@/lib/stats";

const nf = new Intl.NumberFormat("fr-FR");

/** Classement horizontal, une seule série : valeurs toujours visibles, pas de légende. */
export function BarList({ title, data, empty = "Aucune donnée" }: { title: string; data: Count[]; empty?: string }) {
  const max = Math.max(1, ...data.map((d) => d.value));
  return (
    <section className="card">
      <h3>{title}</h3>
      {data.length === 0 ? (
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

/** Histogramme journalier : nouvelles offres par jour, infobulle au survol / focus. */
export function DailyColumns({ title, data }: { title: string; data: { day: string; value: number }[] }) {
  const max = Math.max(1, ...data.map((d) => d.value));
  const total = data.reduce((a, d) => a + d.value, 0);
  const fmt = (d: string) =>
    new Date(d + "T00:00:00").toLocaleDateString("fr-FR", { day: "2-digit", month: "short" });
  return (
    <section className="card">
      <div className="card-head">
        <h3>{title}</h3>
        <span className="muted">{nf.format(total)} sur la période</span>
      </div>
      <div className="columns" role="list">
        <span className="columns-max">{nf.format(max)}</span>
        {data.map((d) => (
          <div key={d.day} className="col" role="listitem" tabIndex={0} aria-label={`${fmt(d.day)} : ${d.value}`}>
            <span className="col-bar" style={{ height: `${(d.value / max) * 100}%` }} />
            <span className="tip">
              <strong>{nf.format(d.value)}</strong> {fmt(d.day)}
            </span>
          </div>
        ))}
      </div>
      <div className="columns-axis">
        <span>{data[0] && fmt(data[0].day)}</span>
        <span>{data.at(-1) && fmt(data.at(-1)!.day)}</span>
      </div>
    </section>
  );
}

export function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="stat">
      <span className="stat-label">{label}</span>
      <span className="stat-value">{value}</span>
      {sub && <span className="stat-sub">{sub}</span>}
    </div>
  );
}
