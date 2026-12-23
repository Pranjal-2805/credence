import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { events } from "@/db/schema";
import { requireApiAnyRole } from "@/lib/api";
import { getEventMetrics } from "@/lib/metrics";
import { uuidSchema } from "@/lib/validation";

/**
 * GET /api/events/[id]/metrics — registration + attendance numbers, from SQL.
 *
 * Who: organizer or staff (the scanner uses these figures). Draft events are
 * visible to organizers only; to staff they answer "not found" like everywhere
 * else. The actual counting is one SQL statement in src/lib/metrics.ts.
 */

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireApiAnyRole(["organizer", "staff"]);
  if (auth.response) return auth.response;

  const { id } = await params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Event not found." }, { status: 404 });
  }

  const [event] = await db
    .select({ id: events.id, status: events.status })
    .from(events)
    .where(eq(events.id, id))
    .limit(1);

  if (!event || (event.status === "draft" && auth.session.role !== "organizer")) {
    return NextResponse.json({ error: "Event not found." }, { status: 404 });
  }

  const metrics = await getEventMetrics(event.id);
  return NextResponse.json(metrics);
}
