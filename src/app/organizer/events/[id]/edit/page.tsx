import { eq } from "drizzle-orm";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { EventForm } from "@/components/event-form";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { db } from "@/db";
import { events } from "@/db/schema";
import { uuidSchema } from "@/lib/validation";

export const metadata = { title: "Edit event" };

/**
 * /organizer/events/[id]/edit — edit an event's details.
 *
 * The page loads the row, refuses drafts/closed states it can't show, and hands
 * the current values to <EventForm mode="edit" />. The PATCH API enforces the
 * same rules again, so nothing here is the only line of defence.
 */
export default async function EditEventPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;

  if (!uuidSchema.safeParse(id).success) notFound();

  const [event] = await db.select().from(events).where(eq(events.id, id)).limit(1);

  if (!event) notFound();
  if (event.status === "closed") redirect(`/organizer/events/${event.id}`);

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div className="space-y-1">
        <Link
          href={`/organizer/events/${event.id}`}
          className="text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
        >
          ← {event.name}
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight">Edit event</h1>
        <p className="text-sm text-muted-foreground">
          {event.status === "published"
            ? "The event is live. Changes appear on the public page immediately."
            : "This event is still a draft — only organizers can see it."}
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Event details</CardTitle>
          <CardDescription>All times are in India Standard Time (IST).</CardDescription>
        </CardHeader>
        <CardContent>
          <EventForm
            mode="edit"
            event={{
              id: event.id,
              name: event.name,
              slug: event.slug,
              description: event.description,
              venue: event.venue,
              startsAt: event.startsAt.toISOString(),
              registrationDeadline: event.registrationDeadline
                ? event.registrationDeadline.toISOString()
                : null,
              status: event.status,
            }}
          />
        </CardContent>
      </Card>
    </div>
  );
}
