import { sql } from "drizzle-orm";
import { db } from "@/db";

/**
 * Registration + attendance numbers, computed by Postgres.
 *
 * One SQL statement does all the counting (no rows are pulled into JavaScript
 * to be counted). It is used by the organizer attendance page and by
 * GET /api/events/[id]/metrics, so both always show the same figures.
 *
 * attendancePct is a percentage with one decimal, e.g. 50 or 66.7, and 0 when
 * nobody has registered yet.
 */

export type EventMetrics = {
  eventId: string;
  registered: number;
  students: number;
  external: number;
  attended: number;
  remaining: number;
  attendancePct: number;
};

export async function getEventMetrics(eventId: string): Promise<EventMetrics> {
  const result = await db.execute(sql`
    SELECT
      registered,
      students,
      external,
      attended,
      (registered - attended) AS remaining,
      CASE
        WHEN registered = 0 THEN 0
        ELSE round(100.0 * attended / registered, 1)::float8
      END AS attendance_pct
    FROM (
      SELECT
        (SELECT count(*)::int FROM registrations
          WHERE event_id = CAST(${eventId} AS uuid)) AS registered,
        (SELECT count(*)::int FROM registrations
          WHERE event_id = CAST(${eventId} AS uuid) AND participant_type = 'student') AS students,
        (SELECT count(*)::int FROM registrations
          WHERE event_id = CAST(${eventId} AS uuid) AND participant_type = 'external') AS external,
        (SELECT count(*)::int FROM check_ins
          WHERE event_id = CAST(${eventId} AS uuid)) AS attended
    ) counts
  `);

  const row = (result.rows[0] ?? {}) as Record<string, unknown>;

  return {
    eventId,
    registered: Number(row.registered ?? 0),
    students: Number(row.students ?? 0),
    external: Number(row.external ?? 0),
    attended: Number(row.attended ?? 0),
    remaining: Number(row.remaining ?? 0),
    attendancePct: Number(row.attendance_pct ?? 0),
  };
}

/** "50%" or "66.7%" — for headings and cards. */
export function formatAttendancePct(value: number): string {
  return `${Number.isInteger(value) ? value : value.toFixed(1)}%`;
}
