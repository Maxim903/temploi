/** Éléments d'authentification compatibles Edge (middleware). La vérification des sessions est dans lib/users.ts. */
export const SESSION_COOKIE = "temploi_session";

export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}
