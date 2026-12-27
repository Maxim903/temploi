import { NextResponse, after } from "next/server";
import { openSession, missingSignupConfig, parseEmail, publisher, requestVerification, signup, signupInvited, validPassword } from "@/lib/users";

export const dynamic = "force-dynamic";

/** Création de compte depuis la page publique ou une invitation. */
export async function POST(req: Request) {
  const form = await req.formData().catch(() => null);
  const invitation = String(form?.get("invitation") ?? "").slice(0, 100);
  const back = (e: string) =>
    NextResponse.redirect(new URL(invitation ? `/invitation?erreur=${e}&token=${encodeURIComponent(invitation)}` : `/accueil?erreur=${e}#inscription`, req.url), 303);
  if (invitation ? !publisher() : missingSignupConfig().length) return back("fermee");
  if (!form) return back("technique");
  const get = (k: string, max = 120) => String(form.get(k) ?? "").trim().slice(0, max);
  if (get("site")) return back("technique"); // champ piège, invisible pour les humains
  const email = parseEmail(String(form.get("email") ?? ""));
  const password = String(form.get("password") ?? "");
  const first = get("first_name", 80);
  const last = get("last_name", 80);
  if (!first || !last) return back("nom");
  if (!email && !invitation) return back("email");
  if (!validPassword(password)) return back("motdepasse");
  if (get("accord") !== "on") return back("accord");
  try {
    const input = { password, first, last, country: get("country"), job: get("job"), budget: get("budget") };
    const r = invitation ? await signupInvited(invitation, input) : await signup({ ...input, email: email! });
    if ("error" in r) return back(r.error);
    // en cas d'échec, le bandeau de l'espace client permet de redemander le lien
    if (!invitation) after(() => requestVerification(r.id, email!).catch((e) => console.error("E-mail de confirmation :", e)));
    const welcome = invitation ? "Bienvenue ! Votre compte est créé." : "Bienvenue ! Nous vous avons envoyé un lien pour confirmer votre adresse.";
    const res = NextResponse.redirect(new URL("/parcours?ok=" + encodeURIComponent(welcome), req.url), 303);
    await openSession(res, r.id);
    return res;
  } catch (e) {
    console.error("Création de compte :", e);
    return back("technique");
  }
}
