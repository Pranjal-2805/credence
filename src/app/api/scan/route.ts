import { NextResponse } from "next/server";
import { requireApiAnyRole } from "@/lib/api";
import { recordCheckIn, type ScanOutcome } from "@/lib/checkin";
import { formatEventDateTime } from "@/lib/datetime";
import { checkRateLimit } from "@/lib/rate-limit";
import { extractTicketToken } from "@/lib/tickets";
import { fieldErrorsFrom, scanSchema } from "@/lib/validation";

/**
 * POST /api/scan — record a door check-in.
 *
 * Who: organizer or staff (a participant's ticket is a bearer token, so only
 * signed-in event staff may spend it).
 *
 * Body (QR):     { eventId, token }            — token is the raw QR payload,
 *                                                 or a ticket page URL
 * Body (manual): { eventId, method: "manual", ticketCode: "TICKET-123456" }
 *
 * Responses (the HTTP status and `code` tell the UI what colour to show):
 *   200 checked_in          green  — the INSERT created the one check-in row
 *   409 already_checked_in  amber  — the unique constraint blocked a second one
 *   422 wrong_event         red    — ticket exists, but for another event
 *   404 invalid_ticket      red    — no registration matches
 *   403 event_closed        red    — event is draft or closed
 *   400 validation error / 401 not signed in / 429 manual attempts too fast
 *
 * All the database work is in src/lib/checkin.ts — one atomic
 * INSERT … SELECT … ON CONFLICT (registration_id) DO NOTHING RETURNING.
 */

/** Manual codes are short (6 digits), so cap guessing: 10 tries per minute per staff account. */
const MANUAL_RATE_LIMIT = { limit: 10, windowMs: 60 * 1000 };

function eventClosedMessage(status: "draft" | "closed"): string {
  return status === "draft"
    ? "This event is not published yet, so check-in is not available."
    : "This event is closed. Check-in is not available.";
}

function alreadyCheckedInMessage(outcome: Extract<ScanOutcome, { kind: "already_checked_in" }>) {
  const when = formatEventDateTime(new Date(outcome.checkIn.scannedAt));
  return outcome.checkIn.scannedBy
    ? `Already checked in at ${when} by ${outcome.checkIn.scannedBy}.`
    : `Already checked in at ${when}.`;
}

export async function POST(request: Request) {
  const auth = await requireApiAnyRole(["staff", "organizer"]);
  if (auth.response) return auth.response;

  const body = await request.json().catch(() => null);
  const parsed = scanSchema.safeParse(body);

  if (!parsed.success) {
    return NextResponse.json(
      {
        ok: false,
        code: "invalid_request",
        error: parsed.error.issues[0]?.message ?? "Invalid scan request.",
        fieldErrors: fieldErrorsFrom(parsed.error),
      },
      { status: 400 },
    );
  }

  const input = parsed.data;

  // Only manual code attempts need throttling; camera scans are already
  // limited by the staff member holding the phone.
  if (input.method === "manual") {
    const limited = checkRateLimit(`scan-manual:${auth.session.userId}`, MANUAL_RATE_LIMIT);
    if (!limited.allowed) {
      return NextResponse.json(
        {
          ok: false,
          code: "rate_limited",
          error: "Too many manual ticket-code attempts. Wait a minute and try again.",
        },
        { status: 429, headers: { "Retry-After": String(limited.retryAfterSeconds) } },
      );
    }
  }

  let outcome: ScanOutcome;

  try {
    if (input.method === "qr") {
      const token = extractTicketToken(input.token);

      if (!token) {
        return NextResponse.json(
          {
            ok: false,
            code: "invalid_ticket",
            message: "Invalid ticket — this QR code is not a Credence ticket.",
          },
          { status: 404 },
        );
      }

      outcome = await recordCheckIn({
        eventId: input.eventId,
        scannedBy: auth.session.userId,
        staffName: auth.session.name,
        method: "qr",
        token,
      });
    } else {
      outcome = await recordCheckIn({
        eventId: input.eventId,
        scannedBy: auth.session.userId,
        staffName: auth.session.name,
        method: "manual",
        ticketCode: input.ticketCode,
      });
    }
  } catch (error) {
    console.error("[scan] Check-in failed:", error);
    return NextResponse.json(
      { ok: false, code: "server_error", error: "Could not record the check-in. Please try again." },
      { status: 500 },
    );
  }

  switch (outcome.kind) {
    case "event_not_found":
      return NextResponse.json(
        { ok: false, code: "event_not_found", error: "Event not found." },
        { status: 404 },
      );

    case "event_closed":
      return NextResponse.json(
        {
          ok: false,
          code: "event_closed",
          message: eventClosedMessage(outcome.eventStatus),
        },
        { status: 403 },
      );

    case "invalid":
      return NextResponse.json(
        {
          ok: false,
          code: "invalid_ticket",
          message:
            input.method === "qr"
              ? "Invalid ticket — this QR code does not match any registration."
              : "Invalid ticket — no registration in this event has that ticket code.",
        },
        { status: 404 },
      );

    case "wrong_event":
      return NextResponse.json(
        {
          ok: false,
          code: "wrong_event",
          message: `This ticket belongs to ${outcome.ticketEvent.name}, not this event.`,
          ticketEvent: outcome.ticketEvent,
        },
        { status: 422 },
      );

    case "already_checked_in":
      return NextResponse.json(
        {
          ok: false,
          code: "already_checked_in",
          message: alreadyCheckedInMessage(outcome),
          participant: outcome.participant,
          checkIn: outcome.checkIn,
        },
        { status: 409 },
      );

    case "checked_in":
      return NextResponse.json(
        {
          ok: true,
          code: "checked_in",
          message: `Checked in: ${outcome.participant.name}`,
          participant: outcome.participant,
          checkIn: outcome.checkIn,
        },
        { status: 200 },
      );
  }
}
