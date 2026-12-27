import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { SESSION_COOKIE } from "@/lib/auth";
import { closeSession } from "@/lib/users";

export async function POST(req: Request) {
  await closeSession((await cookies()).get(SESSION_COOKIE)?.value);
  const res = NextResponse.redirect(new URL("/accueil", req.url), 303);
  res.cookies.delete(SESSION_COOKIE);
  return res;
}
