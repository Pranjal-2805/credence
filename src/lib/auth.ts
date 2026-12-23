import { compare, hash } from "bcryptjs";
import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

/**
 * Login, logout, and role checks.
 *
 * How a login survives page reloads without a session table:
 *   - the server signs a small JWT with SESSION_SECRET (HS256)
 *   - it is stored in an HttpOnly cookie, so JavaScript in the browser cannot
 *     read it (blocks XSS cookie theft)
 *   - every protected page asks `getSession()` who the visitor is
 *
 * The cookie carries only { userId, name, role }. It never carries the password.
 */

export const SESSION_COOKIE = "credence_session";
const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 7; // 7 days

export type SessionRole = "organizer" | "staff";

export type SessionUser = {
  userId: string;
  name: string;
  role: SessionRole;
};

function secretKey(): Uint8Array {
  const secret = process.env.SESSION_SECRET;

  if (!secret) {
    throw new Error(
      "SESSION_SECRET is missing. Add a line like SESSION_SECRET=<random> to .env.local.",
    );
  }

  return new TextEncoder().encode(secret);
}

/** Cookie settings shared by the login and logout handlers. */
export const sessionCookieOptions = {
  httpOnly: true,
  sameSite: "lax" as const,
  secure: process.env.NODE_ENV === "production",
  path: "/",
  maxAge: SESSION_MAX_AGE_SECONDS,
};

export function hashPassword(password: string): Promise<string> {
  return hash(password, 10);
}

export function verifyPassword(password: string, passwordHash: string): Promise<boolean> {
  return compare(password, passwordHash);
}

export async function createSessionToken(user: SessionUser): Promise<string> {
  return new SignJWT({ userId: user.userId, name: user.name, role: user.role })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${SESSION_MAX_AGE_SECONDS}s`)
    .sign(secretKey());
}

export async function verifySessionToken(token: string): Promise<SessionUser | null> {
  try {
    const { payload } = await jwtVerify(token, secretKey());

    const role = payload.role;
    if (
      typeof payload.userId !== "string" ||
      typeof payload.name !== "string" ||
      (role !== "organizer" && role !== "staff")
    ) {
      return null;
    }

    return { userId: payload.userId, name: payload.name, role };
  } catch {
    // Expired, tampered with, or signed with a different secret.
    return null;
  }
}

/** Read the current visitor. Returns null when not logged in. */
export async function getSession(): Promise<SessionUser | null> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  return verifySessionToken(token);
}

/**
 * Server-side guard used at the top of protected pages/layouts.
 * Not logged in -> /login. Wrong role -> their own home.
 */
export async function requireRole(role: SessionRole): Promise<SessionUser> {
  const session = await getSession();

  if (!session) {
    redirect(`/login?next=${encodeURIComponent(role === "organizer" ? "/organizer" : "/scan")}`);
  }

  if (session.role !== role) {
    redirect(session.role === "organizer" ? "/organizer" : "/scan");
  }

  return session;
}

/**
 * Like requireRole, but accepts more than one role. Used by /scan, where both
 * staff and organizers are allowed. Not logged in -> /login?next=…; a role that
 * is not on the list -> that user's own home page.
 */
export async function requireAnyRole(roles: SessionRole[]): Promise<SessionUser> {
  const session = await getSession();

  if (!session) {
    const next = roles.includes("staff") ? "/scan" : "/organizer";
    redirect(`/login?next=${encodeURIComponent(next)}`);
  }

  if (!roles.includes(session.role)) {
    redirect(homeForRole(session.role));
  }

  return session;
}

/** Home page for a role, used right after login. */
export function homeForRole(role: SessionRole): string {
  return role === "organizer" ? "/organizer" : "/scan";
}
