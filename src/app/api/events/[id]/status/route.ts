import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { events } from "@/db/schema";
import { requireApiRole } from "@/lib/api";
import { eventStatusActionSchema, uuidSchema } from "@/lib/validation";

/**
 * POST /api/events/[id]/status — move an event along its lifecycle.
 *
 * Body: { action: "publish" } | { action: "close" }
 *
 *   draft ──publish──► published ──close──► closed
 *
 * The rules:
 *   - publish: only from draft; the event must not have started yet and, if a
 *     registration deadline is set, it must still be in the future
 *   - close:   only from published (closing a draft makes no sense)
 *   - closed is final: it cannot be published again
 *
 * Each UPDATE carries the expected current status in its WHERE clause, so two
 * clicks racing each other end with exactly one transition and the loser gets
 * a clear 409 instead of silently overwriting state.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireApiRole("organizer");
  if (auth.response) return auth.response;

  const { id } = await params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Event not found." }, { status: 404 });
  }

  const body = await request.json().catch(() => null);
  const parsed = eventStatusActionSchema.safeParse(body);

  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid action." },
      { status: 400 },
    );
  }

  const [event] = await db.select().from(events).where(eq(events.id, id)).limit(1);

  if (!event) {
    return NextResponse.json({ error: "Event not found." }, { status: 404 });
  }

  const now = new Date();

  if (parsed.data.action === "publish") {
    if (event.status === "published") {
      return NextResponse.json({ error: "This event is already published." }, { status: 409 });
    }
    if (event.status === "closed") {
      return NextResponse.json(
        { error: "A closed event cannot be published again." },
        { status: 409 },
      );
    }
    if (event.startsAt.getTime() <= now.getTime()) {
      return NextResponse.json(
        { error: "This event has already started. Edit the start time before publishing." },
        { status: 409 },
      );
    }
    if (event.registrationDeadline && event.registrationDeadline.getTime() <= now.getTime()) {
      return NextResponse.json(
        {
          error:
            "The registration deadline has already passed. Edit the event to set a future deadline before publishing.",
        },
        { status: 409 },
      );
    }

    const [updated] = await db
      .update(events)
      .set({ status: "published" })
      .where(and(eq(events.id, id), eq(events.status, "draft")))
      .returning({ id: events.id, status: events.status });

    if (!updated) {
      return NextResponse.json(
        { error: "The event status changed in another tab. Reload and try again." },
        { status: 409 },
      );
    }

    return NextResponse.json({ id: updated.id, status: updated.status });
  }

  // action === "close"
  if (event.status === "draft") {
    return NextResponse.json({ error: "Only a published event can be closed." }, { status: 409 });
  }
  if (event.status === "closed") {
    return NextResponse.json({ error: "This event is already closed." }, { status: 409 });
  }

  const [updated] = await db
    .update(events)
    .set({ status: "closed" })
    .where(and(eq(events.id, id), eq(events.status, "published")))
    .returning({ id: events.id, status: events.status });

  if (!updated) {
    return NextResponse.json(
      { error: "The event status changed in another tab. Reload and try again." },
      { status: 409 },
    );
  }

  return NextResponse.json({ id: updated.id, status: updated.status });
}
