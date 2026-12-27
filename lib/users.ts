/**
 * Comptes et sessions. Chaque page, action serveur et route d'API appelle requireUser / requireAdmin / currentUser :
 * le middleware ne voit que la présence du cookie, il n'autorise rien.
 */
import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { NextResponse } from "next/server";
import { SESSION_COOKIE } from "./auth";
import { ADMIN_ID, db } from "./db";
import { getCountry } from "./countries";
import { emptyProfile, saveProfile } from "./profile";

export const PASSWORD_MIN = 10;
export const PASSWORD_MAX = 200;
/** Compte supprimé après cette durée sans connexion (annoncé sur /confidentialite, appliqué par le cron). */
export const INACTIVITY_MONTHS = 24;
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
    SELECT u.id, u.email, u.first_name, u.last_name, u.role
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
  const country = getCountry(i.country);
  const [row] = await sql<{ id: number }[]>`
    INSERT INTO users (email, password_hash, first_name, last_name, country_code, job, budget)
    VALUES (${i.email}, ${await hashPassword(i.password)}, ${i.first}, ${i.last}, ${country?.code ?? null}, ${i.job || null},
      ${BUDGETS.find((b) => b.value === i.budget)?.value ?? null})
    ON CONFLICT (email) DO NOTHING RETURNING id`;
  if (!row) return { error: "existe" };
  const profile = emptyProfile();
  Object.assign(profile.identity, { full_name: `${i.first} ${i.last}`, email: i.email, headline: i.job });
  await saveProfile(row.id, profile);
  return { id: row.id };
}

export async function login(email: string, password: string): Promise<{ id: number } | { error: "identifiants" | "bloque" }> {
  const sql = await db();
  const [{ n }] = await sql<{ n: number }[]>`
    SELECT count(*)::int AS n FROM login_failures WHERE email = ${email} AND created_at > now() - interval '15 minutes'`;
  if (n >= MAX_LOGIN_FAILURES) return { error: "bloque" };
  const [u] = await sql<{ id: number; password_hash: string }[]>`
    SELECT id, password_hash FROM users WHERE email = ${email} AND role = 'user'`;
  if (await checkPassword(password, u?.password_hash ?? null)) {
    await sql`DELETE FROM login_failures WHERE email = ${email}`;
    return { id: u.id };
  }
  await sql`INSERT INTO login_failures (email) VALUES (${email})`;
  return { error: "identifiants" };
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
    SELECT id, email, first_name, last_name, role, country_code, job, budget, created_at, last_login_at
    FROM users WHERE role = 'user' ORDER BY id DESC`;
}

export async function purgeAccounts(): Promise<number> {
  const sql = await db();
  await sql`DELETE FROM sessions WHERE expires_at < now()`;
  await sql`DELETE FROM login_failures WHERE created_at < now() - interval '1 day'`;
  await sql`DELETE FROM usage_events WHERE created_at < now() - interval '30 days'`;
  const res = await sql`
    DELETE FROM users WHERE role = 'user' AND last_login_at < now() - make_interval(months => ${INACTIVITY_MONTHS})`;
  return res.count;
}
