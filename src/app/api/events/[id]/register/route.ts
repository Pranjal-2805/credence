import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { events, registrations } from "@/db/schema";
import { isUniqueViolation } from "@/lib/api";
import { registrationAvailability } from "@/lib/events";
import { checkRateLimit, clientKeyFrom } from "@/lib/rate-limit";
import { deliverTicketEmail, ticketPathFor } from "@/lib/ticket-delivery";
import { generateTicketCode, generateTicketToken, hashTicketToken } from "@/lib/tickets";
import { fieldErrorsFrom, registrationSchema, uuidSchema } from "@/lib/validation";

/**
 * POST /api/events/[id]/register — public registration (no account needed).
 *
 * Flow:
 *   1. Find the event. Drafts answer 404 (invisible), like the public page.
 *   2. Ask registrationAvailability(): published, before the deadline, not
 *      started. Anything else is a 409 explaining why registration is closed.
 *   3. Zod validates the fields for the chosen participant type
 *      (student: roll number + department; external: organization + phone).
 *   4. Create a ticket: random 32-byte token (goes in the QR / ticket URL) and
 *      a 6-digit TICKET-… fallback code. Only sha256(token) is stored.
 *   5. INSERT. The database, not an if-statement, decides duplicates:
 *      UNIQUE(event_id, email) raises 23505 for a repeat email, which we turn
 *      into a friendly 409 + `already_registered` so the form can offer
 *      "Resend my ticket". (A rare ticket-code collision just retries.)
 *   6. Email the ticket (ticket link + QR). The registration is already saved,
 *      so an email failure is reported, not thrown.
 *
 * Response 201: { ticketPath, ticketCode, emailStatus }.
 * The token is deliberately NOT echoed as a separate field — the ticketPath
 * is the only place the browser receives it, exactly like the email link.
 */

const REGISTER_RATE_LIMIT = { limit: 20, windowMs: 10 * 60 * 1000 };

function closedMessage(reason: "draft" | "closed" | "deadline_passed" | "started"): string {
  switch (reason) {
    case "closed":
      return "This event is closed, so registration is no longer available.";
    case "deadline_passed":
      return "The registration deadline for this event has passed.";
    case "started":
      return "This event has already started, so registration is closed.";
    case "draft":
      return "This event is not open for registration.";
  }
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;

  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Event not found." }, { status: 404 });
  }

  const limited = checkRateLimit(`register:${clientKeyFrom(request)}`, REGISTER_RATE_LIMIT);
  if (!limited.allowed) {
    return NextResponse.json(
      { error: "Too many registration attempts. Wait a few minutes and try again." },
      { status: 429, headers: { "Retry-After": String(limited.retryAfterSeconds) } },
    );
  }

  const [event] = await db.select().from(events).where(eq(events.id, id)).limit(1);

  // Drafts are invisible to the public: say "not found", not "not published".
  if (!event || event.status === "draft") {
    return NextResponse.json({ error: "Event not found." }, { status: 404 });
  }

  const availability = registrationAvailability(event);
  if (!availability.open) {
    return NextResponse.json(
      { error: closedMessage(availability.reason), code: "registration_closed" },
      { status: 409 },
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = registrationSchema.safeParse(body);

  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Please fix the highlighted fields.",
        fieldErrors: fieldErrorsFrom(parsed.error),
      },
      { status: 400 },
    );
  }

  const input = parsed.data;

  const alreadyRegistered = () => {
    const message = "This email is already registered for this event.";
    return NextResponse.json(
      {
        error: message,
        code: "already_registered",
        fieldErrors: { email: message },
      },
      { status: 409 },
    );
  };

  const personalFields =
    input.participantType === "student"
      ? {
          participantType: "student" as const,
          rollNumber: input.rollNumber,
          department: input.department,
          organization: null,
        }
      : {
          participantType: "external" as const,
          rollNumber: null,
          department: null,
          organization: input.organization,
        };

  // Try a few codes in case TICKET-xxxxxx collides inside this event.
  let created: { id: string; ticketCode: string } | null = null;
  let token = "";
  let lastError: unknown = null;

  for (let attempt = 0; attempt < 5 && !created; attempt += 1) {
    const candidateToken = generateTicketToken();

    try {
      const [row] = await db
        .insert(registrations)
        .values({
          eventId: event.id,
          ...personalFields,
          name: input.name,
          email: input.email,
          college: input.college,
          phone: input.phone ?? null,
          ticketCode: generateTicketCode(),
          ticketTokenHash: hashTicketToken(candidateToken),
        })
        .returning({ id: registrations.id, ticketCode: registrations.ticketCode });

      if (row) {
        created = row;
        token = candidateToken;
      }
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      lastError = error;

      // Which unique index fired? Email duplicates are an expected user error;
      // anything else (ticket code / token hash) is retried with a fresh code.
      const [duplicate] = await db
        .select({ id: registrations.id })
        .from(registrations)
        .where(and(eq(registrations.eventId, event.id), eq(registrations.email, input.email)))
        .limit(1);

      if (duplicate) return alreadyRegistered();
    }
  }

  if (!created) {
    console.error("[register] Could not allocate a unique ticket code:", lastError);
    return NextResponse.json(
      { error: "Could not create your ticket right now. Please try again." },
      { status: 500 },
    );
  }

  const emailStatus = await deliverTicketEmail({
    to: input.email,
    participantName: input.name,
    eventName: event.name,
    startsAt: event.startsAt,
    venue: event.venue,
    ticketCode: created.ticketCode,
    slug: event.slug,
    token,
    request,
  });

  return NextResponse.json(
    {
      ticketPath: ticketPathFor(event.slug, token),
      ticketCode: created.ticketCode,
      emailStatus,
    },
    { status: 201 },
  );
}
