/** Plafonds quotidiens des comptes clients : chaque appel (IA, DataForSEO) est facturé à l'éditeur. */
import { db } from "./db";
import type { User } from "./users";

export const QUOTAS = {
  recherche: { perDay: 10, label: "recherches préparées" },
  collecte: { perDay: 5, label: "collectes d'offres" },
  contenu: { perDay: 40, label: "annonces récupérées" },
  ia: { perDay: 15, label: "analyses, candidatures et imports de CV" },
} as const;
export type QuotaKind = keyof typeof QUOTAS;

/** Au total, tous les clients réunis consomment au plus l'équivalent de N clients à leur plafond (0 = tout bloquer). */
function globalFactor(): number {
  const n = Number(process.env.QUOTA_GLOBAL_USERS || 10);
  return Number.isFinite(n) && n >= 0 ? n : 10;
}

/** Réserve `units` ; lève une erreur lisible si un plafond est atteint. Sans effet pour l'administrateur. */
export async function consume(user: User, kind: QuotaKind, units = 1): Promise<void> {
  if (user.role === "admin") return;
  if (!user.verified) throw new Error("Confirmez d'abord votre adresse avec le lien reçu par e-mail");
  const { perDay, label } = QUOTAS[kind];
  const sql = await db();
  await sql.begin(async (tx) => {
    await tx`SELECT pg_advisory_xact_lock(hashtext('temploi_quota'))`;
    const [{ mine, all }] = await tx<{ mine: number; all: number }[]>`
      SELECT COALESCE(sum(units) FILTER (WHERE user_id = ${user.id}), 0)::int AS mine, COALESCE(sum(units), 0)::int AS all
      FROM usage_events WHERE kind = ${kind} AND created_at > now() - interval '24 hours'`;
    if (mine + units > perDay) {
      throw new Error(`Limite atteinte : ${perDay} ${label} par 24 h (${mine} déjà utilisées). Réessayez plus tard.`);
    }
    if (all + units > perDay * globalFactor()) {
      throw new Error("Le service a atteint sa capacité du jour. Réessayez demain.");
    }
    await tx`INSERT INTO usage_events (user_id, kind, units) VALUES (${user.id}, ${kind}, ${units})`;
  });
}
