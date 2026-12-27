import { NextResponse, after } from "next/server";
import { openSession, missingSignupConfig, parseEmail, requestVerification, signup, validPassword } from "@/lib/users";

export const dynamic = "force-dynamic";

/** Création de compte depuis la page publique. */
export async function POST(req: Request) {
  const back = (e: string) => NextResponse.redirect(new URL(`/accueil?erreur=${e}#inscription`, req.url), 303);
  if (missingSignupConfig().length) return back("fermee");
  const form = await req.formData().catch(() => null);
  if (!form) return back("technique");
  const get = (k: string, max = 120) => String(form.get(k) ?? "").trim().slice(0, max);
  if (get("site")) return back("technique"); // champ piège, invisible pour les humains
  const email = parseEmail(String(form.get("email") ?? ""));
  const password = String(form.get("password") ?? "");
  const first = get("first_name", 80);
  const last = get("last_name", 80);
  if (!first || !last) return back("nom");
  if (!email) return back("email");
  if (!validPassword(password)) return back("motdepasse");
  if (get("accord") !== "on") return back("accord");
  try {
    const r = await signup({ email, password, first, last, country: get("country"), job: get("job"), budget: get("budget") });
    if ("error" in r) return back(r.error);
    // en cas d'échec, le bandeau de l'espace client permet de redemander le lien
    after(() => requestVerification(r.id, email).catch((e) => console.error("E-mail de confirmation :", e)));
    const res = NextResponse.redirect(new URL("/parcours?ok=" + encodeURIComponent("Bienvenue ! Nous vous avons envoyé un lien pour confirmer votre adresse."), req.url), 303);
    await openSession(res, r.id);
    return res;
  } catch (e) {
    console.error("Création de compte :", e);
    return back("technique");
  }
}
