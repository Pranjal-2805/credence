import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { users } from "@/db/schema";
import {
  createSessionToken,
  homeForRole,
  SESSION_COOKIE,
  sessionCookieOptions,
  verifyPassword,
} from "@/lib/auth";
import { loginSchema } from "@/lib/validation";

/**
 * POST /api/auth/login
 *
 * Body: { email, password }
 * 1. Zod validates the shape of the body.
 * 2. The user row is looked up by email.
 * 3. bcrypt compares the password with the stored hash.
 * 4. On success we sign a session JWT and put it in an HttpOnly cookie.
 *
 * The response never says whether the email exists — always the same message,
 * so an attacker cannot enumerate accounts.
 */
export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const parsed = loginSchema.safeParse(body);

  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid login details" },
      { status: 400 },
    );
  }

  const email = parsed.data.email.trim().toLowerCase();

  const [user] = await db.select().from(users).where(eq(users.email, email)).limit(1);

  const passwordOk = user ? await verifyPassword(parsed.data.password, user.passwordHash) : false;

  if (!user || !passwordOk) {
    return NextResponse.json({ error: "Email or password is incorrect" }, { status: 401 });
  }

  const token = await createSessionToken({
    userId: user.id,
    name: user.name,
    role: user.role,
  });

  const response = NextResponse.json({ redirectTo: homeForRole(user.role) });
  response.cookies.set(SESSION_COOKIE, token, sessionCookieOptions);
  return response;
}
