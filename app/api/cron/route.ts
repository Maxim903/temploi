import { NextResponse } from "next/server";
import { safeEqual } from "@/lib/auth";
import { launchDueCampaigns, syncPendingTasks } from "@/lib/jobs";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Appelé par Vercel Cron : lance les campagnes planifiées puis collecte les tâches prêtes. */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  const auth = req.headers.get("authorization") ?? "";
  if (!secret || !safeEqual(auth, `Bearer ${secret}`)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const sync = await syncPendingTasks(40, 25_000);
  const launched = await launchDueCampaigns();
  return NextResponse.json({ sync, launched });
}
