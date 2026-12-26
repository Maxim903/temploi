import { NextResponse } from "next/server";
import { join, parseEmail, publisher } from "@/lib/waitlist";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const back = (state: string) => NextResponse.redirect(new URL(`/accueil?inscription=${state}#inscription`, req.url), 303);
  if (!publisher()) return back("fermee");

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return back("email");
  }
  const get = (k: string) => String(form.get(k) ?? "");
  if (get("site")) return back("ok"); // champ piège, invisible pour les humains
  const email = parseEmail(get("email"));
  if (!email) return back("email");
  if (get("accord") !== "on") return back("accord");
  try {
    const saved = await join({ email, country: get("country"), job: get("job"), budget: get("budget") });
    return back(saved ? "ok" : "erreur");
  } catch (e) {
    console.error("Inscription à la liste d'attente :", e);
    return back("erreur");
  }
}
