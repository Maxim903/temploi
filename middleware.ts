import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE } from "./lib/auth";

const PUBLIC_API = ["/api/login", "/api/connexion", "/api/compte", "/api/confirmation", "/api/mot-de-passe-oublie", "/api/reinitialisation", "/api/cron", "/api/dataforseo/pingback"];
/** Pages publiques en lecture seule : aucun POST, donc aucune action serveur ne peut y être appelée. */
const PUBLIC_PAGES = ["/accueil", "/connexion", "/invitation", "/confirmer", "/mot-de-passe-oublie", "/reinitialiser", "/confidentialite", "/login"];

/** Appelés par des serveurs et protégés par un secret : pas de contrôle d'origine. */
const MACHINE_API = ["/api/cron", "/api/dataforseo/pingback"];

/**
 * Formulaire envoyé depuis un autre site : il pourrait connecter le visiteur au compte d'un attaquant (CSRF de connexion),
 * ce que SameSite n'empêche pas. Sans aucun des deux en-têtes, l'appel ne vient pas d'un navigateur.
 */
function crossSite(req: NextRequest): boolean {
  const site = req.headers.get("sec-fetch-site");
  if (site) return site !== "same-origin" && site !== "none";
  const origin = req.headers.get("origin");
  if (!origin) return false;
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  return !URL.canParse(origin) || new URL(origin).host !== host;
}

/**
 * Refuse les envois venus d'un autre site, puis oriente les visiteurs sans session. L'orientation n'est qu'un premier filtre : le cookie n'est pas vérifié ici,
 * chaque page, action et route d'API contrôle la session et les droits (lib/users.ts).
 */
export function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const readOnly = req.method === "GET" || req.method === "HEAD";
  if (!readOnly && !MACHINE_API.includes(pathname) && crossSite(req)) {
    return new NextResponse("Envoi refusé : il provient d'un autre site.", { status: 403, headers: { "content-type": "text/plain; charset=utf-8" } });
  }
  if (PUBLIC_API.includes(pathname)) return NextResponse.next();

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
