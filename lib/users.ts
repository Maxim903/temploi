/**
 * Comptes et sessions. Chaque page, action serveur et route d'API appelle requireUser / requireAdmin / currentUser :
 * le middleware ne voit que la présence du cookie, il n'autorise rien.
 */
import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { ISql } from "postgres";
import type { NextResponse } from "next/server";
import { SESSION_COOKIE } from "./auth";
import { ADMIN_ID, db } from "./db";
import { getCountry } from "./countries";
import { missingEmailConfig, sendReset, sendVerification } from "./email";
import { emptyProfile, saveProfile } from "./profile";

export const PASSWORD_MIN = 10;
export const PASSWORD_MAX = 200;
/** Compte supprimé après cette durée sans connexion (annoncé sur /confidentialite, appliqué par le cron). */
export const INACTIVITY_MONTHS = 24;
/** Un compte dont l'adresse n'est pas confirmée est supprimé après ce délai. */
export const UNVERIFIED_DAYS = 7;
export const INVITATION_DAYS = 7;
const MAX_EMAILS_PER_HOUR = 3; // par compte et par type de lien, transmis par l'administrateur compris
const SESSION_DAYS = 30;
const MAX_SIGNUPS_PER_HOUR = 30;
const MAX_LOGIN_FAILURES = 10; // par adresse, sur 15 minutes

export const BUDGETS = [
  { value: "0", label: "Rien, seulement la partie gratuite" },
  { value: "1-9", label: "Moins de 10 € par mois" },
  { value: "10-20", label: "Entre 10 et 20 € par mois" },
  { value: "21+", label: "Plus de 20 € par mois" },
] as const;

export interface User {
  id: number;
  email: string | null; // null pour l'administrateur
  first_name: string;
  last_name: string;
  role: "user" | "admin";
  verified: boolean;
}

export interface UserRow extends User {
  country_code: string | null;
  job: string | null;
  budget: string | null;
  created_at: Date;
  last_login_at: Date;
}

/** Éditeur du site ; null tant que la configuration est incomplète (inscriptions fermées). */
export function publisher(): { name: string; email: string; address: string } | null {
  const name = process.env.LEGAL_NAME?.trim();
  const email = process.env.LEGAL_EMAIL?.trim();
  return name && email ? { name, email, address: process.env.LEGAL_ADDRESS?.trim() ?? "" } : null;
}

/** Variables à renseigner pour ouvrir les inscriptions publiques (les invitations n'exigent que l'éditeur) ; vide = ouvertes. */
export function missingSignupConfig(): string[] {
  return [...["LEGAL_NAME", "LEGAL_EMAIL"].filter((k) => !process.env[k]?.trim()), ...missingEmailConfig()];
}

export function parseEmail(raw: string): string | null {
  const email = raw.trim().toLowerCase();
  return email.length <= 254 && /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>".]{2,}$/.test(email) ? email : null;
}

export const validPassword = (p: string) => p.length >= PASSWORD_MIN && p.length <= PASSWORD_MAX;

// ------------------------------------------------------------------ mots de passe

function derive(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) =>
    scrypt(password.normalize("NFKC"), salt, 64, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }, (e, key) => (e ? reject(e) : resolve(key))),
  );
}

async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  return `${salt.toString("base64")}:${(await derive(password, salt)).toString("base64")}`;
}

async function checkPassword(password: string, stored: string | null): Promise<boolean> {
  // sans compte, on calcule quand même : le temps de réponse ne révèle pas si l'adresse existe
  const [salt, key] = (stored ?? `${Buffer.alloc(16).toString("base64")}:`).split(":");
  const got = await derive(password, Buffer.from(salt, "base64"));
  const want = Buffer.from(key, "base64");
  return want.length === got.length && timingSafeEqual(got, want);
}

// ------------------------------------------------------------------ sessions

const sha = (s: string) => createHash("sha256").update(s).digest("hex");
/** Lie les sessions administrateur à ADMIN_PASSWORD : changer le mot de passe les ferme toutes. */
const adminHash = (token: string) => sha(`${token}:${process.env.ADMIN_PASSWORD ?? ""}`);

export async function openSession(res: NextResponse, userId: number): Promise<void> {
  const token = randomBytes(32).toString("base64url");
  const sql = await db();
  await sql`
    INSERT INTO sessions (token_hash, user_id, expires_at)
    VALUES (${userId === ADMIN_ID ? adminHash(token) : sha(token)}, ${userId}, now() + make_interval(days => ${SESSION_DAYS}))`;
  await sql`UPDATE users SET last_login_at = now() WHERE id = ${userId}`;
  res.cookies.set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * SESSION_DAYS,
  });
}

/** Utilisateur de la requête en cours, ou null. Mémorisé le temps du rendu. */
export const currentUser = cache(async (): Promise<User | null> => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const sql = await db();
  const [u] = await sql<User[]>`
    SELECT u.id, u.email, u.first_name, u.last_name, u.role, (u.role = 'admin' OR u.email_verified_at IS NOT NULL) AS verified
    FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.expires_at > now()
      AND ((u.role = 'user' AND s.token_hash = ${sha(token)})
        OR (u.role = 'admin' AND ${Boolean(process.env.ADMIN_PASSWORD)} AND s.token_hash = ${adminHash(token)}))`;
  return u ?? null;
});

export async function requireUser(): Promise<User> {
  return (await currentUser()) ?? redirect("/connexion");
}

export async function requireAdmin(): Promise<User> {
  const u = await requireUser();
  return u.role === "admin" ? u : redirect("/recherche");
}

/** Propriétaire auquel restreindre campagnes et offres ; null = tout voir (administrateur). */
export const ownerScope = (u: User): number | null => (u.role === "admin" ? null : u.id);

export async function closeSession(token: string | undefined): Promise<void> {
  if (!token) return;
  const sql = await db();
  await sql`DELETE FROM sessions WHERE token_hash IN (${sha(token)}, ${adminHash(token)})`;
}

// ------------------------------------------------------------------ inscription, connexion

export type SignupInput = { email: string; password: string; first: string; last: string; country: string; job: string; budget: string };

export async function signup(i: SignupInput): Promise<{ id: number } | { error: "existe" | "sature" }> {
  const sql = await db();
  const [{ n }] = await sql<{ n: number }[]>`
    SELECT count(*)::int AS n FROM users WHERE created_at > now() - interval '1 hour'`;
  if (n >= MAX_SIGNUPS_PER_HOUR) return { error: "sature" };
  const id = await insertUser(sql, i, await hashPassword(i.password), false);
  if (id === null) return { error: "existe" };
  await createProfile(id, i);
  return { id };
}

async function insertUser(sql: ISql, i: SignupInput, hash: string, verified: boolean): Promise<number | null> {
  const [row] = await sql<{ id: number }[]>`
    INSERT INTO users (email, password_hash, first_name, last_name, country_code, job, budget, email_verified_at)
    VALUES (${i.email}, ${hash}, ${i.first}, ${i.last}, ${getCountry(i.country)?.code ?? null}, ${i.job || null},
      ${BUDGETS.find((b) => b.value === i.budget)?.value ?? null}, ${verified ? sql`now()` : null})
    ON CONFLICT (email) DO NOTHING RETURNING id`;
  return row?.id ?? null;
}

async function createProfile(userId: number, i: SignupInput): Promise<void> {
  const profile = emptyProfile();
  Object.assign(profile.identity, { full_name: `${i.first} ${i.last}`, email: i.email, headline: i.job });
  await saveProfile(userId, profile);
}

// ------------------------------------------------------------------ invitations

/** Crée une invitation, qui remplace la précédente pour la même adresse. null si un compte existe déjà. */
export async function createInvitation(email: string): Promise<string | null> {
  const sql = await db();
  const [u] = await sql`SELECT 1 FROM users WHERE email = ${email}`;
  if (u) return null;
  const token = randomBytes(32).toString("base64url");
  await sql`
    INSERT INTO invitations (email, token_hash, expires_at)
    VALUES (${email}, ${sha(token)}, now() + make_interval(days => ${INVITATION_DAYS}))
    ON CONFLICT (email) DO UPDATE SET token_hash = EXCLUDED.token_hash, created_at = now(), expires_at = EXCLUDED.expires_at`;
  return token;
}

/** Adresse invitée, ou null si le lien n'est plus valable. */
export async function findInvitation(token: string): Promise<string | null> {
  const sql = await db();
  const [i] = await sql<{ email: string }[]>`SELECT email FROM invitations WHERE token_hash = ${sha(token)} AND expires_at > now()`;
  return i?.email ?? null;
}

/** Crée le compte invité et consomme l'invitation. L'adresse vient de l'invitation : l'administrateur s'en porte garant. */
export async function signupInvited(token: string, i: Omit<SignupInput, "email">): Promise<{ id: number } | { error: "existe" | "lien" }> {
  if (!(await findInvitation(token))) return { error: "lien" };
  const hash = await hashPassword(i.password);
  const sql = await db();
  const r = await sql.begin(async (tx) => {
    const [inv] = await tx<{ email: string }[]>`
      DELETE FROM invitations WHERE token_hash = ${sha(token)} AND expires_at > now() RETURNING email`;
    if (!inv) return { error: "lien" as const };
    const id = await insertUser(tx, { ...i, email: inv.email }, hash, true);
    return id === null ? { error: "existe" as const } : { id, email: inv.email };
  });
  if ("error" in r) return r;
  await createProfile(r.id, { ...i, email: r.email });
  return { id: r.id };
}

export async function listInvitations(): Promise<{ email: string; expires_at: Date }[]> {
  const sql = await db();
  return sql<{ email: string; expires_at: Date }[]>`SELECT email, expires_at FROM invitations WHERE expires_at > now() ORDER BY created_at DESC`;
}

export async function cancelInvitation(email: string): Promise<void> {
  const sql = await db();
  await sql`DELETE FROM invitations WHERE email = ${email}`;
}

export async function login(email: string, password: string): Promise<{ id: number } | { error: "identifiants" | "bloque" }> {
  const sql = await db();
  // l'essai est compté avant la vérification : des essais simultanés ne contournent pas la limite
  const allowed = await sql.begin(async (tx) => {
    await tx`SELECT pg_advisory_xact_lock(hashtext(${"login:" + email}))`;
    const [{ n }] = await tx<{ n: number }[]>`
      SELECT count(*)::int AS n FROM login_failures WHERE email = ${email} AND created_at > now() - interval '15 minutes'`;
    if (n >= MAX_LOGIN_FAILURES) return false;
    await tx`INSERT INTO login_failures (email) VALUES (${email})`;
    return true;
  });
  if (!allowed) return { error: "bloque" };
  const [u] = await sql<{ id: number; password_hash: string }[]>`
    SELECT id, password_hash FROM users WHERE email = ${email} AND role = 'user'`;
  if (await checkPassword(password, u?.password_hash ?? null)) {
    await sql`DELETE FROM login_failures WHERE email = ${email}`;
    return { id: u.id };
  }
  return { error: "identifiants" };
}

// ------------------------------------------------------------------ liens envoyés par e-mail

const HOURS = { verify: 48, reset: 1 } as const;

/** Crée un lien ; null si trop d'e-mails ont déjà été envoyés dans l'heure. */
async function createToken(userId: number, kind: keyof typeof HOURS): Promise<string | null> {
  const token = randomBytes(32).toString("base64url");
  const sql = await db();
  return sql.begin(async (tx) => {
    await tx`SELECT 1 FROM users WHERE id = ${userId} FOR UPDATE`; // des demandes simultanées ne contournent pas la limite
    const [{ n }] = await tx<{ n: number }[]>`
      SELECT count(*)::int AS n FROM email_tokens
      WHERE user_id = ${userId} AND kind = ${kind} AND created_at > now() - interval '1 hour'`;
    if (n >= MAX_EMAILS_PER_HOUR) return null;
    await tx`
      INSERT INTO email_tokens (token_hash, user_id, kind, expires_at)
      VALUES (${sha(token)}, ${userId}, ${kind}, now() + make_interval(hours => ${HOURS[kind]}))`;
    return token;
  });
}

/** Consomme un lien valide et renvoie le compte concerné. */
async function useToken(token: string, kind: keyof typeof HOURS): Promise<number | null> {
  const sql = await db();
  const [row] = await sql<{ user_id: number }[]>`
    UPDATE email_tokens SET expires_at = now()
    WHERE token_hash = ${sha(token)} AND kind = ${kind} AND expires_at > now() RETURNING user_id`;
  return row?.user_id ?? null;
}

/** Envoie le lien de confirmation. Renvoie false si la limite horaire est atteinte. */
export async function requestVerification(userId: number, email: string): Promise<boolean> {
  const token = await createToken(userId, "verify");
  if (token) await sendVerification(email, token);
  return token !== null;
}

export async function confirmEmail(token: string): Promise<boolean> {
  const id = await useToken(token, "verify");
  if (id === null) return false;
  const sql = await db();
  await sql`UPDATE users SET email_verified_at = COALESCE(email_verified_at, now()) WHERE id = ${id}`;
  return true;
}

/** Lien de réinitialisation que l'administrateur transmet lui-même ; null si compte inconnu ou limite horaire atteinte. */
export async function createResetLink(userId: number): Promise<string | null> {
  const sql = await db();
  const [u] = await sql`SELECT 1 FROM users WHERE id = ${userId} AND role = 'user'`;
  return u ? createToken(userId, "reset") : null;
}

/** Envoie un lien de réinitialisation si le compte existe ; ne signale jamais son absence. */
export async function requestReset(email: string): Promise<void> {
  if (missingEmailConfig().length) return;
  const sql = await db();
  const [u] = await sql<{ id: number }[]>`SELECT id FROM users WHERE email = ${email} AND role = 'user'`;
  const token = u && (await createToken(u.id, "reset"));
  if (token) await sendReset(email, token);
}

/** Change le mot de passe, ferme toutes les sessions et annule les autres liens. Recevoir le lien prouve l'adresse. */
export async function resetPassword(token: string, password: string): Promise<boolean> {
  const id = await useToken(token, "reset");
  if (id === null) return false;
  const hash = await hashPassword(password);
  const sql = await db();
  await sql.begin(async (tx) => {
    const [u] = await tx<{ email: string }[]>`
      UPDATE users SET password_hash = ${hash}, email_verified_at = COALESCE(email_verified_at, now())
      WHERE id = ${id} RETURNING email`;
    await tx`DELETE FROM sessions WHERE user_id = ${id}`;
    await tx`UPDATE email_tokens SET expires_at = LEAST(expires_at, now()) WHERE user_id = ${id}`;
    if (u) await tx`DELETE FROM login_failures WHERE email = ${u.email}`;
  });
  return true;
}

// ------------------------------------------------------------------ gestion du compte

export async function verifyOwnPassword(userId: number, password: string): Promise<boolean> {
  const sql = await db();
  const [u] = await sql<{ password_hash: string | null }[]>`SELECT password_hash FROM users WHERE id = ${userId}`;
  return checkPassword(password, u?.password_hash ?? null);
}

/** Change le mot de passe et ferme les sessions ouvertes sur les autres appareils. */
export async function changePassword(userId: number, password: string): Promise<void> {
  const sql = await db();
  await sql`UPDATE users SET password_hash = ${await hashPassword(password)} WHERE id = ${userId}`;
  await sql`UPDATE email_tokens SET expires_at = LEAST(expires_at, now()) WHERE user_id = ${userId} AND kind = 'reset'`;
  const token = (await cookies()).get(SESSION_COOKIE)?.value ?? "";
  await sql`DELETE FROM sessions WHERE user_id = ${userId} AND token_hash <> ${sha(token)}`;
}

/** Supprime le compte et, en cascade, parcours, recherches, analyses, candidatures et sessions. */
export async function deleteUser(userId: number): Promise<void> {
  const sql = await db();
  await sql`DELETE FROM users WHERE id = ${userId} AND role = 'user'`;
}

export async function listUsers(): Promise<UserRow[]> {
  const sql = await db();
  return sql<UserRow[]>`
    SELECT id, email, first_name, last_name, role, email_verified_at IS NOT NULL AS verified, country_code, job, budget, created_at, last_login_at
    FROM users WHERE role = 'user' ORDER BY id DESC`;
}

export async function purgeAccounts(): Promise<number> {
  const sql = await db();
  await sql`DELETE FROM sessions WHERE expires_at < now()`;
  await sql`DELETE FROM login_failures WHERE created_at < now() - interval '1 day'`;
  await sql`DELETE FROM email_tokens WHERE expires_at < now() - interval '1 day'`;
  await sql`DELETE FROM invitations WHERE expires_at < now()`;
  await sql`DELETE FROM usage_events WHERE created_at < now() - interval '30 days'`;
  const res = await sql`
    DELETE FROM users WHERE role = 'user' AND (
      last_login_at < now() - make_interval(months => ${INACTIVITY_MONTHS})
      OR (email_verified_at IS NULL AND created_at < now() - make_interval(days => ${UNVERIFIED_DAYS})))`;
  return res.count;
}
