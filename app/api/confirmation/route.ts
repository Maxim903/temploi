import { NextResponse } from "next/server";
import { confirmEmail, currentUser } from "@/lib/users";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const go = (path: string) => NextResponse.redirect(new URL(path, req.url), 303);
  const form = await req.formData().catch(() => null);
  try {
    if (!(await confirmEmail(String(form?.get("token") ?? "")))) return go("/confirmer?erreur=lien");
    if (await currentUser()) return go(`/parcours?ok=${encodeURIComponent("Adresse confirmée. Importez votre CV ou remplissez votre parcours.")}`);
    return go("/connexion?info=confirme");
  } catch (e) {
    console.error("Confirmation d'adresse :", e);
    return go("/confirmer?erreur=technique");
  }
}
