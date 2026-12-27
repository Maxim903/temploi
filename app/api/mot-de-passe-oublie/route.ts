import { NextResponse, after } from "next/server";
import { parseEmail, requestReset } from "@/lib/users";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const go = (q: string) => NextResponse.redirect(new URL(`/mot-de-passe-oublie?${q}`, req.url), 303);
  const form = await req.formData().catch(() => null);
  const email = parseEmail(String(form?.get("email") ?? ""));
  if (!email) return go("erreur=email");
  // traité après la réponse : ni son contenu ni sa durée ne révèlent si un compte existe
  after(() => requestReset(email).catch((e) => console.error("Mot de passe oublié :", e)));
  return go("envoye=1");
}
