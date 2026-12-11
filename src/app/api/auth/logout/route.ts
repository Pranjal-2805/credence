import { NextResponse } from "next/server";
import { SESSION_COOKIE } from "@/lib/auth";

/**
 * POST /api/auth/logout
 *
 * Deletes the session cookie. The JWT itself stays valid until it expires,
 * but the browser no longer holds it — which is what "logged out" means here.
 */
export async function POST() {
  const response = NextResponse.json({ ok: true });
  response.cookies.set(SESSION_COOKIE, "", { path: "/", maxAge: 0 });
  return response;
}
