import { revalidateTag } from "next/cache";
import { NextResponse } from "next/server";
import { BQ_CACHE_TAG } from "@/lib/analytics";
import { safeEqual } from "@/lib/auth";
import { launchDueCampaigns, syncPendingTasks } from "@/lib/jobs";
import { purgeWaitlist } from "@/lib/waitlist";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Appelé par Vercel Cron : lance les campagnes planifiées puis collecte les tâches prêtes. */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  const auth = req.headers.get("authorization") ?? "";
  if (!secret || !safeEqual(auth, `Bearer ${secret}`)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const purged = await purgeWaitlist().catch((e) => {
    console.error("Purge de la liste d'attente :", e);
    return null;
  });
  const sync = await syncPendingTasks(40, 25_000);
  if (sync.done) revalidateTag(BQ_CACHE_TAG);
  const launched = await launchDueCampaigns();
  return NextResponse.json({ sync, launched, purged });
}
