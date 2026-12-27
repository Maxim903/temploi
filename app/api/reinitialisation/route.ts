import { NextResponse } from "next/server";
import { resetPassword, validPassword } from "@/lib/users";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const go = (path: string) => NextResponse.redirect(new URL(path, req.url), 303);
  const form = await req.formData().catch(() => null);
  const token = String(form?.get("token") ?? "").slice(0, 100);
  const password = String(form?.get("password") ?? "");
  if (!validPassword(password)) return go(`/reinitialiser?erreur=motdepasse&token=${encodeURIComponent(token)}`);
  try {
    return go((await resetPassword(token, password)) ? "/connexion?info=motdepasse" : "/reinitialiser?erreur=lien");
  } catch (e) {
    console.error("Réinitialisation :", e);
    return go(`/reinitialiser?erreur=technique&token=${encodeURIComponent(token)}`);
  }
}
