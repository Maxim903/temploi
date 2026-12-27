import { NextResponse } from "next/server";
import { login, openSession, parseEmail } from "@/lib/users";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const back = (e: string) => NextResponse.redirect(new URL(`/connexion?erreur=${e}`, req.url), 303);
  const form = await req.formData().catch(() => null);
  const email = parseEmail(String(form?.get("email") ?? ""));
  const password = String(form?.get("password") ?? "");
  if (!email || !password || password.length > 200) return back("identifiants");
  try {
    const r = await login(email, password);
    if ("error" in r) return back(r.error);
    const next = String(form?.get("next") ?? "");
    const res = NextResponse.redirect(new URL(/^\/(?![/\\])/.test(next) ? next : "/recherche", req.url), 303);
    await openSession(res, r.id);
    return res;
  } catch (e) {
    console.error("Connexion :", e);
    return back("technique");
  }
}
