import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, safeEqual, sessionToken } from "./lib/auth";

const PUBLIC = ["/login", "/api/login", "/api/cron", "/api/dataforseo/pingback", "/api/inscription"];
/** Pages publiques en lecture seule : aucun POST, donc aucune action serveur de la console ne peut y être appelée. */
const PUBLIC_PAGES = ["/accueil", "/confidentialite"];

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (PUBLIC.some((p) => pathname === p || pathname.startsWith(p + "/"))) return NextResponse.next();

  const readOnly = req.method === "GET" || req.method === "HEAD";
  if (PUBLIC_PAGES.includes(pathname)) {
    return readOnly ? NextResponse.next() : new NextResponse(null, { status: 405, headers: { Allow: "GET, HEAD" } });
  }

  const cookie = req.cookies.get(SESSION_COOKIE)?.value ?? "";
  const loggedIn = Boolean(process.env.ADMIN_PASSWORD) && safeEqual(cookie, await sessionToken());

  // La racine montre la page publique aux visiteurs et le tableau de bord à l'administrateur.
  if (pathname === "/" && readOnly && !loggedIn) {
    const home = req.nextUrl.clone();
    home.pathname = "/accueil";
    return NextResponse.rewrite(home);
  }

  if (!process.env.ADMIN_PASSWORD) {
    return new NextResponse("ADMIN_PASSWORD n'est pas configuré : la console est verrouillée.", { status: 503 });
  }
  if (loggedIn) return NextResponse.next();

  if (pathname.startsWith("/api/")) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const url = req.nextUrl.clone();
  url.pathname = "/login";
  url.search = `?next=${encodeURIComponent(pathname + req.nextUrl.search)}`;
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
