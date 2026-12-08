import { revalidateTag } from "next/cache";
import { NextResponse } from "next/server";
import { BQ_CACHE_TAG } from "@/lib/analytics";
import { safeEqual } from "@/lib/auth";
import { collectTask } from "@/lib/jobs";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * DataForSEO appelle cette URL (GET) quand une tâche est terminée :
 *   /api/dataforseo/pingback?id=$id&tag=$tag&secret=...
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const secret = process.env.PINGBACK_SECRET ?? "";
  if (!secret || !safeEqual(url.searchParams.get("secret") ?? "", secret)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const id = url.searchParams.get("id");
  if (!id) return NextResponse.json({ error: "id manquant" }, { status: 400 });
  try {
    const r = await collectTask(id);
    if (r.status === "done") revalidateTag(BQ_CACHE_TAG);
    return NextResponse.json(r);
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
