import { sql } from "drizzle-orm";
import { db } from "@/db";
import { hashTicketToken, normalizeTicketCode } from "@/lib/tickets";

/**
 * Door check-in — THE atomic operation of the whole app.
 *
 * The bug we are preventing: two staff scan the same ticket at the same
 * millisecond. If the code did SELECT "is this used?" and then INSERT, both
 * requests could pass the SELECT and both would record attendance.
 *
 * The fix has two halves:
 *   1. UNIQUE(check_ins.registration_id) in the database schema.
 *   2. ONE statement that finds the registration (matching token hash or
 *      manual code, for THIS event, for a PUBLISHED event) and inserts the
 *      check-in, with ON CONFLICT (registration_id) DO NOTHING RETURNING …
 *
 * Postgres serialises the two conflicting inserts on the unique index: exactly
 * one gets a row back (first valid check-in), the other gets zero rows. Only
 * when zero rows come back do we run small read-only queries to explain why
 * (already used / other event / invalid / event closed). Those follow-up
 * queries never decide whether to insert — the single INSERT already did.
 *
 * The raw ticket token is hashed before it reaches SQL. Only the hash is
 * stored, so this is the same lookup the ticket page does in reverse.
 */

export type ScanMethod = "qr" | "manual";

/** Who is at the door. Deliberately no email or phone — staff only need to confirm a face/name. */
export type ScanParticipant = {
  name: string;
  participantType: "student" | "external";
  ticketCode: string;
  college: string;
  rollNumber: string | null;
  department: string | null;
  organization: string | null;
};

export type ScanCheckIn = {
  /** ISO timestamp. */
  scannedAt: string;
  method: ScanMethod;
  /** Name of the staff member who scanned, or null if that account was deleted. */
  scannedBy: string | null;
};

export type ScanOutcome =
  | { kind: "event_not_found" }
  | { kind: "event_closed"; eventStatus: "draft" | "closed" }
  | { kind: "checked_in"; participant: ScanParticipant; checkIn: ScanCheckIn }
  | { kind: "already_checked_in"; participant: ScanParticipant; checkIn: ScanCheckIn }
  | { kind: "wrong_event"; ticketEvent: { name: string; slug: string } }
  | { kind: "invalid" };

export type RecordCheckInInput =
  | {
      eventId: string;
      /** users.id of the signed-in staff member or organizer. */
      scannedBy: string;
      staffName: string;
      method: "qr";
      /** Raw ticket token (already extracted from the QR payload). */
      token: string;
    }
  | {
      eventId: string;
      scannedBy: string;
      staffName: string;
      method: "manual";
      ticketCode: string;
    };

type ParticipantRow = {
  name: string;
  participant_type: string;
  ticket_code: string;
  college: string;
  roll_number: string | null;
  department: string | null;
  organization: string | null;
};

type InsertedRow = ParticipantRow & {
  scanned_at: unknown;
  method: string;
};

type RegistrationLookupRow = ParticipantRow & {
  id: string;
  event_id: string;
  event_name: string;
  event_slug: string;
};

type ExistingCheckInRow = {
  scanned_at: unknown;
  method: string;
  scanned_by_name: string | null;
};

/** Neon's HTTP driver returns timestamptz values as strings such as "2027-02-14 04:12:00+00". */
function toIsoString(value: unknown): string {
  if (value instanceof Date) return value.toISOString();

  if (typeof value === "string") {
    const withT = value.includes("T") ? value : value.replace(" ", "T");
    const withZone = /[+-]\d{2}$/.test(withT) ? `${withT}:00` : withT;
    const parsed = new Date(withZone);
    if (!Number.isNaN(parsed.getTime())) return parsed.toISOString();
  }

  return new Date().toISOString();
}

function participantFrom(row: ParticipantRow): ScanParticipant {
  return {
    name: row.name,
    participantType: row.participant_type === "external" ? "external" : "student",
    ticketCode: row.ticket_code,
    college: row.college,
    rollNumber: row.roll_number,
    department: row.department,
    organization: row.organization,
  };
}

function methodFrom(value: unknown): ScanMethod {
  return value === "manual" ? "manual" : "qr";
}

async function eventStatusOf(eventId: string): Promise<"draft" | "published" | "closed" | null> {
  const result = await db.execute(
    sql`SELECT status FROM events WHERE id = CAST(${eventId} AS uuid) LIMIT 1`,
  );
  const row = result.rows[0] as { status?: string } | undefined;
  if (!row) return null;

  if (row.status === "draft" || row.status === "closed" || row.status === "published") {
    return row.status;
  }

  return null;
}

/**
 * Try the single atomic INSERT … SELECT … ON CONFLICT DO NOTHING RETURNING.
 * Returns the new check-in plus the participant when this request won the
 * race, or null when nothing was inserted.
 */
async function insertCheckInAtomically(input: RecordCheckInInput): Promise<InsertedRow | null> {
  const commonSelect = sql`
    INSERT INTO check_ins (registration_id, event_id, scanned_by, method)
    SELECT r.id, r.event_id, CAST(${input.scannedBy} AS uuid), CAST(${input.method} AS check_in_method)
    FROM registrations r
    JOIN events e ON e.id = r.event_id
  `;

  // The outer SELECT returns the participant details only if the INSERT
  // actually created a row; when ON CONFLICT DO NOTHING fires, `inserted` is
  // empty and this query returns zero rows.
  const tail = sql`
    ON CONFLICT (registration_id) DO NOTHING
    RETURNING registration_id, scanned_at, method
  )
  SELECT i.registration_id, i.scanned_at, i.method,
         r.name, r.participant_type, r.ticket_code, r.college,
         r.roll_number, r.department, r.organization
  FROM inserted i
  JOIN registrations r ON r.id = i.registration_id
  `;

  const result =
    input.method === "qr"
      ? await db.execute(sql`
          WITH inserted AS (
            ${commonSelect}
            WHERE r.ticket_token_hash = ${hashTicketToken(input.token)}
              AND r.event_id = CAST(${input.eventId} AS uuid)
              AND e.status = 'published'
            ${tail}
        `)
      : await db.execute(sql`
          WITH inserted AS (
            ${commonSelect}
            WHERE r.event_id = CAST(${input.eventId} AS uuid)
              AND upper(r.ticket_code) = ${normalizeTicketCode(input.ticketCode)}
              AND e.status = 'published'
            ${tail}
        `);

  return (result.rows[0] as InsertedRow | undefined) ?? null;
}

/**
 * Find the registration a scan refers to, ignoring the event first so we can
 * tell "already checked in here" apart from "belongs to another event".
 */
async function findRegistration(
  input: RecordCheckInInput,
): Promise<RegistrationLookupRow | null> {
  const selectColumns = sql`
    SELECT r.id, r.event_id, r.name, r.participant_type, r.ticket_code, r.college,
           r.roll_number, r.department, r.organization,
           e.name AS event_name, e.slug AS event_slug
    FROM registrations r
    JOIN events e ON e.id = r.event_id
  `;

  if (input.method === "qr") {
    const result = await db.execute(sql`
      ${selectColumns}
      WHERE r.ticket_token_hash = ${hashTicketToken(input.token)}
      LIMIT 1
    `);
    return (result.rows[0] as RegistrationLookupRow | undefined) ?? null;
  }

  const code = normalizeTicketCode(input.ticketCode);

  // Manual codes are unique per event, not globally, so look in this event
  // first. Only if it is not here do we check whether it belongs elsewhere.
  const inThisEvent = await db.execute(sql`
    ${selectColumns}
    WHERE r.event_id = CAST(${input.eventId} AS uuid)
      AND upper(r.ticket_code) = ${code}
    LIMIT 1
  `);

  const local = (inThisEvent.rows[0] as RegistrationLookupRow | undefined) ?? null;
  if (local) return local;

  const elsewhere = await db.execute(sql`
    ${selectColumns}
    WHERE r.event_id <> CAST(${input.eventId} AS uuid)
      AND upper(r.ticket_code) = ${code}
    LIMIT 1
  `);

  return (elsewhere.rows[0] as RegistrationLookupRow | undefined) ?? null;
}

/**
 * Record a check-in from a QR token or a manual ticket code.
 * Callers must have checked the role (staff or organizer) and validated input.
 */
export async function recordCheckIn(input: RecordCheckInInput): Promise<ScanOutcome> {
  const status = await eventStatusOf(input.eventId);
  if (!status) return { kind: "event_not_found" };
  if (status !== "published") {
    return { kind: "event_closed", eventStatus: status };
  }

  const inserted = await insertCheckInAtomically(input);

  if (inserted) {
    return {
      kind: "checked_in",
      participant: participantFrom(inserted),
      checkIn: {
        scannedAt: toIsoString(inserted.scanned_at),
        method: methodFrom(inserted.method),
        scannedBy: input.staffName,
      },
    };
  }

  // Nothing was inserted. Explain why using read-only queries.

  // The event could have been closed between our first check and the INSERT
  // (the INSERT itself requires e.status = 'published').
  const statusAfter = await eventStatusOf(input.eventId);
  if (!statusAfter) return { kind: "event_not_found" };
  if (statusAfter !== "published") {
    return { kind: "event_closed", eventStatus: statusAfter };
  }

  const registration = await findRegistration(input);
  if (!registration) return { kind: "invalid" };

  if (registration.event_id !== input.eventId) {
    return {
      kind: "wrong_event",
      ticketEvent: { name: registration.event_name, slug: registration.event_slug },
    };
  }

  // The registration exists in this event and the INSERT was accepted by the
  // event-status condition, so ON CONFLICT DO NOTHING must have fired because
  // a check-in row already exists.
  const existingResult = await db.execute(sql`
    SELECT c.scanned_at, c.method, u.name AS scanned_by_name
    FROM check_ins c
    LEFT JOIN users u ON u.id = c.scanned_by
    WHERE c.registration_id = CAST(${registration.id} AS uuid)
    LIMIT 1
  `);
  const existing = existingResult.rows[0] as ExistingCheckInRow | undefined;

  if (!existing) {
    // Should not happen while the event stays published; never claim a check-in
    // that does not exist.
    console.error("[checkin] Insert was skipped but no check-in row was found", {
      eventId: input.eventId,
      registrationId: registration.id,
    });
    return { kind: "invalid" };
  }

  return {
    kind: "already_checked_in",
    participant: participantFrom(registration),
    checkIn: {
      scannedAt: toIsoString(existing.scanned_at),
      method: methodFrom(existing.method),
      scannedBy: existing.scanned_by_name ?? null,
    },
  };
}
