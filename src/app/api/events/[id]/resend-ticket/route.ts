import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { events, registrations } from "@/db/schema";
import { isUniqueViolation } from "@/lib/api";
import { checkRateLimit, clientKeyFrom } from "@/lib/rate-limit";
import { deliverTicketEmail } from "@/lib/ticket-delivery";
import { generateTicketToken, hashTicketToken } from "@/lib/tickets";
import { fieldErrorsFrom, resendTicketSchema, uuidSchema } from "@/lib/validation";

/**
 * POST /api/events/[id]/resend-ticket — "I lost the email / the page".
 *
 * Body: { email }. Public, like registration.
 *
 * How it stays safe:
 *   - The response NEVER contains the new ticket link or token. It only says
 *     whether the email was sent, so knowing an email address is not enough to
 *     view someone's ticket — you still need access to their inbox.
 *   - A resend rotates the token: the old QR stops working and the email
 *     carries the only copy of the new token (same idea as resetting a
 *     password). The short TICKET-… code stays the same.
 *   - If email delivery is skipped or fails, the old token is restored, so a
 *     resend attempt can never lock a participant out of their ticket.
 *   - Rate limited per visitor and per email.
 */

const PER_VISITOR = { limit: 10, windowMs: 15 * 60 * 1000 };
const PER_EMAIL = { limit: 3, windowMs: 15 * 60 * 1000 };

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;

  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Event not found." }, { status: 404 });
  }

  const visitorLimited = checkRateLimit(`resend:${clientKeyFrom(request)}`, PER_VISITOR);
  if (!visitorLimited.allowed) {
    return NextResponse.json(
      { error: "Too many resend attempts. Wait a few minutes and try again." },
      { status: 429, headers: { "Retry-After": String(visitorLimited.retryAfterSeconds) } },
    );
  }

  const [event] = await db.select().from(events).where(eq(events.id, id)).limit(1);
  if (!event || event.status === "draft") {
    return NextResponse.json({ error: "Event not found." }, { status: 404 });
  }

  const body = await request.json().catch(() => null);
  const parsed = resendTicketSchema.safeParse(body);

  if (!parsed.success) {
    return NextResponse.json(
      { error: "Enter a valid email address.", fieldErrors: fieldErrorsFrom(parsed.error) },
      { status: 400 },
    );
  }

  const { email } = parsed.data;

  const emailLimited = checkRateLimit(`resend-email:${event.id}:${email}`, PER_EMAIL);
  if (!emailLimited.allowed) {
    return NextResponse.json(
      { error: "A ticket was already sent to this email recently. Check your inbox and spam." },
      { status: 429, headers: { "Retry-After": String(emailLimited.retryAfterSeconds) } },
    );
  }

  const [registration] = await db
    .select({
      id: registrations.id,
      name: registrations.name,
      email: registrations.email,
      ticketCode: registrations.ticketCode,
      ticketTokenHash: registrations.ticketTokenHash,
    })
    .from(registrations)
    .where(and(eq(registrations.eventId, event.id), eq(registrations.email, email)))
    .limit(1);

  if (!registration) {
    return NextResponse.json(
      { error: "No registration was found for that email in this event." },
      { status: 404 },
    );
  }

  // Rotate the token. A hash collision is practically impossible, but retry
  // on the UNIQUE(ticket_token_hash) index instead of trusting that.
  let token = "";
  let rotated = false;
  let lastError: unknown = null;

  for (let attempt = 0; attempt < 3 && !rotated; attempt += 1) {
    const candidate = generateTicketToken();

    try {
      const [updated] = await db
        .update(registrations)
        .set({ ticketTokenHash: hashTicketToken(candidate) })
        .where(eq(registrations.id, registration.id))
        .returning({ id: registrations.id });

      if (updated) {
        token = candidate;
        rotated = true;
      }
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      lastError = error;
    }
  }

  if (!rotated) {
    console.error("[resend-ticket] Could not rotate the ticket token:", lastError);
    return NextResponse.json(
      { error: "Could not reissue your ticket right now. Please try again." },
      { status: 500 },
    );
  }

  const newHash = hashTicketToken(token);
  const emailStatus = await deliverTicketEmail({
    to: registration.email,
    participantName: registration.name,
    eventName: event.name,
    startsAt: event.startsAt,
    venue: event.venue,
    ticketCode: registration.ticketCode,
    slug: event.slug,
    token,
    request,
  });

  if (emailStatus === "failed" || emailStatus === "skipped") {
    // Put the previous token back so the participant's existing QR still works.
    try {
      await db
        .update(registrations)
        .set({ ticketTokenHash: registration.ticketTokenHash })
        .where(and(eq(registrations.id, registration.id), eq(registrations.ticketTokenHash, newHash)));
    } catch (error) {
      console.error("[resend-ticket] Could not restore the previous ticket token:", error);
    }

    const message =
      emailStatus === "skipped"
        ? "Email is not configured on this server, so the ticket can't be resent. Use the ticket link you saved earlier."
        : "The email could not be sent right now. Your existing ticket still works — try again in a minute.";

    return NextResponse.json({ error: message }, { status: 503 });
  }

  return NextResponse.json({
    ok: true,
    emailStatus,
    message:
      emailStatus === "outbox"
        ? "A new ticket was saved to the dev outbox (scripts/outbox/) because SMTP sending is off."
        : "A new ticket has been emailed to you. Your older QR code no longer works.",
  });
}
