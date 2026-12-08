/** Authentification simple de la console par mot de passe (cookie signé). Compatible Edge. */
export const SESSION_COOKIE = "temploi_session";

export async function sessionToken(): Promise<string> {
  const pwd = process.env.ADMIN_PASSWORD ?? "";
  const secret = process.env.SESSION_SECRET ?? "temploi";
  const data = new TextEncoder().encode(`${secret}:${pwd}`);
  const hash = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, "0")).join("");
}

export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}
