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

export function generateTicketToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashTicketToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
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
