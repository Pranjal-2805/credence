import { NextResponse } from "next/server";
import { db } from "@/db";
import { events } from "@/db/schema";
import { isUniqueViolation, requireApiRole } from "@/lib/api";
import { eventInputSchema, fieldErrorsFrom } from "@/lib/validation";

/**
 * POST /api/events — create a new event.
 *
 * Organizer only. Every new event starts as a `draft`: it is not visible on
 * the public page until the organizer explicitly publishes it.
 *
 * Flow: session check -> Zod validation -> INSERT -> 201 { id, slug }.
 * If the slug is already used, the UNIQUE index on events.slug raises 23505
 * and we turn that into a friendly 409 on the "slug" field.
 */
export async function POST(request: Request) {
  const auth = await requireApiRole("organizer");
  if (auth.response) return auth.response;

  const body = await request.json().catch(() => null);
  const parsed = eventInputSchema.safeParse(body);

  if (!parsed.success) {
    return NextResponse.json(
      { error: "Please fix the highlighted fields.", fieldErrors: fieldErrorsFrom(parsed.error) },
      { status: 400 },
    );
  }

  const input = parsed.data;

  try {
    const [created] = await db
      .insert(events)
      .values({
        name: input.name,
        slug: input.slug,
        description: input.description,
        venue: input.venue,
        startsAt: input.startsAt,
        registrationDeadline: input.registrationDeadline ?? null,
        status: "draft",
        createdBy: auth.session.userId,
      })
      .returning({ id: events.id, slug: events.slug });

    if (!created) throw new Error("Event insert returned no row");

    return NextResponse.json({ id: created.id, slug: created.slug }, { status: 201 });
  } catch (error) {
    if (isUniqueViolation(error)) {
      const message = `The public link “/e/${input.slug}” is already taken. Choose a different slug.`;
      return NextResponse.json({ error: message, fieldErrors: { slug: message } }, { status: 409 });
    }

    throw error;
  }
}
