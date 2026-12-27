import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE } from "./lib/auth";

const PUBLIC_API = ["/api/login", "/api/connexion", "/api/compte", "/api/confirmation", "/api/mot-de-passe-oublie", "/api/reinitialisation", "/api/cron", "/api/dataforseo/pingback"];
/** Pages publiques en lecture seule : aucun POST, donc aucune action serveur ne peut y être appelée. */
const PUBLIC_PAGES = ["/accueil", "/connexion", "/confirmer", "/mot-de-passe-oublie", "/reinitialiser", "/confidentialite", "/login"];

/**
 * Oriente les visiteurs sans session. Ce n'est qu'un premier filtre : le cookie n'est pas vérifié ici,
 * chaque page, action et route d'API contrôle la session et les droits (lib/users.ts).
 */
export function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (PUBLIC_API.includes(pathname)) return NextResponse.next();

  const readOnly = req.method === "GET" || req.method === "HEAD";
  if (PUBLIC_PAGES.includes(pathname)) {
    return readOnly ? NextResponse.next() : new NextResponse(null, { status: 405, headers: { Allow: "GET, HEAD" } });
  }
  if (req.cookies.get(SESSION_COOKIE)?.value) return NextResponse.next();

  const url = req.nextUrl.clone();
  if (pathname === "/" && readOnly) {
    url.pathname = "/accueil";
    return NextResponse.rewrite(url);
  }
  if (pathname.startsWith("/api/")) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  url.pathname = "/connexion";
  url.search = `?next=${encodeURIComponent(pathname + req.nextUrl.search)}`;
  return NextResponse.redirect(url, 303);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
