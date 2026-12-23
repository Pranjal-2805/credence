import { createHash, randomBytes, randomInt } from "node:crypto";

/**
 * Ticket + certificate secrets.
 *
 * Ticket QR payload  = 32 random bytes (base64url). Unguessable and contains
 *                      no personal data at all.
 * Database stores    = SHA-256 of that token, never the token itself. Same
 *                      reasoning as password hashing: a database leak cannot
 *                      be turned into working tickets.
 * Printed under QR   = TICKET-123456, a human fallback for a dirty camera.
 */

/** 32 random bytes in base64url = 43 characters. */
export const TICKET_TOKEN_PATTERN = /^[A-Za-z0-9_-]{40,64}$/;

export function generateTicketToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashTicketToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/**
 * What a scanned QR may contain:
 *   - the raw ticket token (what our ticket QR encodes), or
 *   - a full ticket page URL (…/e/<slug>/ticket/<token>) in case someone shares
 *     the link as a QR code.
 * Anything else is not a ticket. We never log the payload.
 */
export function extractTicketToken(payload: string): string | null {
  const trimmed = payload.trim();

  if (TICKET_TOKEN_PATTERN.test(trimmed)) return trimmed;

  try {
    const url = new URL(trimmed);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;

    const match = /\/ticket\/([A-Za-z0-9_-]{40,64})\/?$/.exec(url.pathname);
    return match ? match[1] : null;
  } catch {
    return null;
  }
}

/** Manual fallback codes are case-insensitive and stored uppercase. */
export function normalizeTicketCode(input: string): string {
  return input.trim().toUpperCase();
}

/** Six digits, e.g. TICKET-839214. Uniqueness per event is a DB constraint. */
export function generateTicketCode(): string {
  return `TICKET-${randomInt(100_000, 1_000_000)}`;
}

/**
 * Certificate code — this one is public on purpose: it is the thing printed in
 * the certificate QR (/verify/<code>). It reveals only name + event + status.
 */
export function generateVerificationCode(): string {
  return randomBytes(16).toString("base64url");
}
