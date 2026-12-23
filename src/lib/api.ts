import { NextResponse } from "next/server";
import { getSession, type SessionRole, type SessionUser } from "@/lib/auth";

/**
 * Small helpers shared by the JSON API route handlers.
 *
 * Pages use `requireRole()` (which redirects). API routes cannot redirect —
 * they must answer with JSON and a proper HTTP status, so they use this.
 */

export type ApiGuard =
  | { session: SessionUser; response: null }
  | { session: null; response: NextResponse };

/**
 * Checks the session cookie for an API request and requires one of the given
 * roles.
 *   - not signed in              -> 401 { error }
 *   - signed in with wrong role  -> 403 { error }
 *   - role allowed               -> { session, response: null }
 */
export async function requireApiAnyRole(roles: SessionRole[]): Promise<ApiGuard> {
  const session = await getSession();

  if (!session) {
    return {
      session: null,
      response: NextResponse.json({ error: "Sign in to continue." }, { status: 401 }),
    };
  }

  if (!roles.includes(session.role)) {
    return {
      session: null,
      response: NextResponse.json(
        {
          error:
            roles.length === 1
              ? `This action requires the ${roles[0]} role.`
              : "Your role cannot perform this action.",
        },
        { status: 403 },
      ),
    };
  }

  return { session, response: null };
}

/** Shorthand for endpoints that allow exactly one role. */
export function requireApiRole(role: SessionRole): Promise<ApiGuard> {
  return requireApiAnyRole([role]);
}

/**
 * True when an error came from a Postgres UNIQUE constraint (SQLSTATE 23505).
 *
 * We let the database be the judge of "slug already taken" instead of doing a
 * check-then-insert: two organizers saving the same slug at once would both
 * pass a SELECT check, but only one can pass the UNIQUE index.
 *
 * The driver can wrap the original error, so walk the `cause` chain.
 */
export function isUniqueViolation(error: unknown): boolean {
  let current: unknown = error;

  for (let depth = 0; depth < 4 && current && typeof current === "object"; depth += 1) {
    const candidate = current as { code?: unknown; message?: unknown; cause?: unknown };

    if (candidate.code === "23505") return true;
    if (typeof candidate.message === "string" && candidate.message.includes("duplicate key value")) {
      return true;
    }

    current = candidate.cause;
  }

  return false;
}
