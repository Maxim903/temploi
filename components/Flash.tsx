export function Flash({ ok, err }: { ok?: string; err?: string }) {
  if (!ok && !err) return null;
  return <div className={`flash ${err ? "flash-err" : "flash-ok"}`}>{err ? `⚠ ${err}` : `✓ ${ok}`}</div>;
}

export function StatusBadge({ status }: { status: string }) {
  const labels: Record<string, string> = {
    pending: "En cours",
    done: "Terminé",
    error: "Erreur",
    partial: "Partiel",
  };
  return <span className={`badge badge-${status}`}>{labels[status] ?? status}</span>;
}

export function fmtDate(d: Date | string | null | undefined): string {
  if (!d) return "—";
  return new Date(d).toLocaleString("fr-FR", {
    day: "2-digit",
    month: "2-digit",
    year: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/Paris",
  });
}
