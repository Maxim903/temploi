import { NextResponse } from "next/server";
import { safeEqual } from "@/lib/auth";
import { ADMIN_ID } from "@/lib/db";
import { openSession } from "@/lib/users";

export async function POST(req: Request) {
  const form = await req.formData();
  const password = String(form.get("password") ?? "");
  const next = String(form.get("next") ?? "/");
  const target = /^\/(?![/\\])/.test(next) ? next : "/";
  const expected = process.env.ADMIN_PASSWORD ?? "";

  if (!expected || !safeEqual(password, expected)) {
    return NextResponse.redirect(new URL(`/login?error=1&next=${encodeURIComponent(target)}`, req.url), 303);
  }
  const res = NextResponse.redirect(new URL(target, req.url), 303);
  await openSession(res, ADMIN_ID);
  return res;
}
