/** Liste d'attente de la page publique. */
import { db } from "./db";
import { getCountry } from "./countries";

export const BUDGETS = [
  { value: "0", label: "Rien, seulement la partie gratuite" },
  { value: "1-9", label: "Moins de 10 € par mois" },
  { value: "10-20", label: "Entre 10 et 20 € par mois" },
  { value: "21+", label: "Plus de 20 € par mois" },
] as const;

/** Durée de conservation annoncée sur /confidentialite, appliquée par le cron. */
export const RETENTION_MONTHS = 12;
/** Plafond global : freine les robots sans enregistrer d'adresse IP. */
const MAX_PER_HOUR = 300;

export interface WaitlistRow {
  id: number;
  email: string;
  country_code: string | null;
  job: string | null;
  budget: string | null;
  created_at: Date;
}

/** Éditeur du site ; null tant que la configuration est incomplète (inscriptions fermées). */
export function publisher(): { name: string; email: string; address: string } | null {
  const name = process.env.LEGAL_NAME?.trim();
  const email = process.env.LEGAL_EMAIL?.trim();
  return name && email ? { name, email, address: process.env.LEGAL_ADDRESS?.trim() ?? "" } : null;
}

export function parseEmail(raw: string): string | null {
  const email = raw.trim().toLowerCase();
  return email.length <= 254 && /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>".]{2,}$/.test(email) ? email : null;
}

/** Renvoie false si le plafond horaire est atteint. Une adresse déjà inscrite est conservée telle quelle. */
export async function join(input: { email: string; country: string; job: string; budget: string }): Promise<boolean> {
  const sql = await db();
  const [{ n }] = await sql<{ n: number }[]>`
    SELECT count(*)::int AS n FROM waitlist WHERE created_at > now() - interval '1 hour'`;
  if (n >= MAX_PER_HOUR) return false;
  await sql`
    INSERT INTO waitlist (email, country_code, job, budget)
    VALUES (${input.email}, ${getCountry(input.country)?.code ?? null}, ${input.job.trim().slice(0, 120) || null},
      ${BUDGETS.find((b) => b.value === input.budget)?.value ?? null})
    ON CONFLICT (email) DO NOTHING`;
  return true;
}

export async function listWaitlist(): Promise<WaitlistRow[]> {
  const sql = await db();
  return sql<WaitlistRow[]>`SELECT * FROM waitlist ORDER BY id DESC`;
}

export async function removeFromWaitlist(id: number): Promise<void> {
  const sql = await db();
  await sql`DELETE FROM waitlist WHERE id = ${id}`;
}

export async function purgeWaitlist(): Promise<number> {
  const sql = await db();
  const res = await sql`DELETE FROM waitlist WHERE created_at < now() - make_interval(months => ${RETENTION_MONTHS})`;
  return res.count;
}
