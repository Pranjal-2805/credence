import { and, eq, ne } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { events } from "@/db/schema";
import { isUniqueViolation, requireApiRole } from "@/lib/api";
import { eventInputSchema, fieldErrorsFrom, uuidSchema } from "@/lib/validation";

/**
 * PATCH /api/events/[id] — edit an event's details.
 *
 * Rules enforced here (not just hidden in the UI):
 *   - the event must exist
 *   - a closed event is locked (certificates may already exist for it)
 *   - the slug cannot change once published, because shared public links
 *     (/e/<slug>) must keep working
 *
 * The UPDATE itself repeats `status != 'closed'` in its WHERE clause, so an
 * event closed in another tab a millisecond earlier still cannot be edited.
 */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireApiRole("organizer");
  if (auth.response) return auth.response;

  const { id } = await params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Event not found." }, { status: 404 });
  }

  const body = await request.json().catch(() => null);
  const parsed = eventInputSchema.safeParse(body);

  if (!parsed.success) {
    return NextResponse.json(
      { error: "Please fix the highlighted fields.", fieldErrors: fieldErrorsFrom(parsed.error) },
      { status: 400 },
    );
  }

  const [existing] = await db.select().from(events).where(eq(events.id, id)).limit(1);

  if (!existing) {
    return NextResponse.json({ error: "Event not found." }, { status: 404 });
  }

  if (existing.status === "closed") {
    return NextResponse.json(
      { error: "Closed events are locked and can't be edited." },
      { status: 409 },
    );
  }

  const input = parsed.data;

  if (existing.status === "published" && existing.slug !== input.slug) {
    const message =
      "The public link can't be changed after publishing — shared links must keep working.";
    return NextResponse.json({ error: message, fieldErrors: { slug: message } }, { status: 409 });
  }

  try {
    const [updated] = await db
      .update(events)
      .set({
        name: input.name,
        slug: input.slug,
        description: input.description,
        venue: input.venue,
        startsAt: input.startsAt,
        registrationDeadline: input.registrationDeadline ?? null,
      })
      .where(and(eq(events.id, id), ne(events.status, "closed")))
      .returning({ id: events.id, slug: events.slug });

    if (!updated) {
      return NextResponse.json(
        { error: "This event was closed while you were editing. Reload the page." },
        { status: 409 },
      );
    }

    return NextResponse.json({ id: updated.id, slug: updated.slug });
  } catch (error) {
    if (isUniqueViolation(error)) {
      const message = `The public link “/e/${input.slug}” is already taken. Choose a different slug.`;
      return NextResponse.json({ error: message, fieldErrors: { slug: message } }, { status: 409 });
    }

    throw error;
  }
}
