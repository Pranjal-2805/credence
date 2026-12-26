import { count, eq } from "drizzle-orm";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { Event } from "@/db/schema";
import { CopyLinkButton } from "@/components/copy-link-button";
import { EventActions } from "@/components/event-actions";
import { EventStatusBadge } from "@/components/event-status-badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { db } from "@/db";
import { checkIns, events, registrations } from "@/db/schema";
import { formatEventDateTime } from "@/lib/datetime";
import { registrationAvailability } from "@/lib/events";
import { uuidSchema } from "@/lib/validation";

/**
 * /organizer/events/[id] — one event's control room.
 *
 * Shows the event's details, its lifecycle state, the public link, counts from
 * SQL, and the publish / close controls. The edit and public-page links are
 * plain <Link>s; the status changes go through <EventActions /> to the API.
 */

type PageProps = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: PageProps) {
  const { id } = await params;
  if (!uuidSchema.safeParse(id).success) return { title: "Event" };

  const [event] = await db
    .select({ name: events.name })
    .from(events)
    .where(eq(events.id, id))
    .limit(1);

  return { title: event?.name ?? "Event" };
}

/** Human sentence describing what the current state means for the organizer. */
function statusNote(event: Event): string {
  const availability = registrationAvailability(event);

  switch (availability.reason) {
    case "open":
      return event.registrationDeadline
        ? `Published — registration is open until ${formatEventDateTime(event.registrationDeadline)}.`
        : "Published — registration is open until the event starts.";
    case "deadline_passed":
      return "Published — the registration deadline has passed, so new registrations are closed.";
    case "started":
      return "Published — the event has started, so registration is closed.";
    case "closed":
      return "Closed — registration is off, event details are locked, and certificates can now be issued.";
    default:
      return "Draft — only organizers can see this. Publish it to activate the public link.";
  }
}

export default async function OrganizerEventPage({ params }: PageProps) {
  const { id } = await params;
  if (!uuidSchema.safeParse(id).success) notFound();

  const [event] = await db.select().from(events).where(eq(events.id, id)).limit(1);
  if (!event) notFound();

  // Counts for this event, computed by Postgres.
  const [[registered], [attended]] = await Promise.all([
    db.select({ value: count() }).from(registrations).where(eq(registrations.eventId, event.id)),
    db.select({ value: count() }).from(checkIns).where(eq(checkIns.eventId, event.id)),
  ]);

  const registeredCount = registered?.value ?? 0;
  const attendedCount = attended?.value ?? 0;
  const attendancePct =
    registeredCount === 0 ? 0 : Math.round((attendedCount / registeredCount) * 100);

  const isPublic = event.status !== "draft";

  const stats = [
    { label: "Registered", value: String(registeredCount) },
    { label: "Checked in", value: String(attendedCount) },
    { label: "Attendance", value: `${attendancePct}%` },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link
          href="/organizer"
          className="text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
        >
          ← Dashboard
        </Link>
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline" size="sm">
            <Link href={`/organizer/events/${event.id}/registrations`}>Registrations</Link>
          </Button>
          <Button asChild variant="outline" size="sm">
            <Link href={`/organizer/events/${event.id}/attendance`}>Attendance</Link>
          </Button>
          <Button asChild variant="outline" size="sm">
            <Link href={`/organizer/events/${event.id}/certificates`}>Certificates</Link>
          </Button>
          {event.status === "published" ? (
            <Button asChild size="sm">
              <Link href={`/scan?event=${event.id}`}>Open scanner</Link>
            </Button>
          ) : null}
          {event.status !== "closed" ? (
            <Button asChild variant="outline" size="sm">
              <Link href={`/organizer/events/${event.id}/edit`}>Edit details</Link>
            </Button>
          ) : null}
          {isPublic ? (
            <Button asChild variant="outline" size="sm">
              <Link href={`/e/${event.slug}`} target="_blank" rel="noopener noreferrer">
                View public page ↗
              </Link>
            </Button>
          ) : null}
        </div>
      </div>

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight">{event.name}</h1>
            <EventStatusBadge status={event.status} />
          </div>
          <p className="max-w-2xl text-sm text-muted-foreground">{statusNote(event)}</p>
        </div>
        <EventActions eventId={event.id} status={event.status} />
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Event details</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <p className="text-muted-foreground">Starts at</p>
                <p className="mt-0.5 font-medium">{formatEventDateTime(event.startsAt)}</p>
              </div>
              <div>
                <p className="text-muted-foreground">Venue</p>
                <p className="mt-0.5 font-medium">{event.venue || "Not set"}</p>
              </div>
              <div>
                <p className="text-muted-foreground">Registration deadline</p>
                <p className="mt-0.5 font-medium">
                  {event.registrationDeadline
                    ? formatEventDateTime(event.registrationDeadline)
                    : "None — open until the event starts"}
                </p>
              </div>
              <div>
                <p className="text-muted-foreground">Public link</p>
                <p className="mt-0.5 font-medium">
                  {isPublic ? (
                    <Link
                      href={`/e/${event.slug}`}
                      className="underline underline-offset-4 hover:text-muted-foreground"
                    >
                      /e/{event.slug}
                    </Link>
                  ) : (
                    <span>
                      /e/{event.slug}{" "}
                      <span className="font-normal text-muted-foreground">(not live yet)</span>
                    </span>
                  )}
                </p>
              </div>
            </div>

            <Separator />

            <div>
              <p className="text-muted-foreground">Description</p>
              <p className="mt-1 whitespace-pre-line">{event.description || "No description yet."}</p>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Public link</CardTitle>
            <CardDescription>Share this with participants.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {isPublic ? (
              <>
                <code className="block break-all rounded-md bg-muted px-2 py-1.5 text-xs">
                  /e/{event.slug}
                </code>
                <CopyLinkButton slug={event.slug} />
                <p className="text-xs text-muted-foreground">
                  {event.status === "closed"
                    ? "The page stays online and shows that the event is closed."
                    : "Participants don't need an account to open it."}
                </p>
              </>
            ) : (
              <p className="text-sm text-muted-foreground">
                Publish the event to activate its public page. Drafts answer “not found” to
                visitors.
              </p>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        {stats.map((stat) => (
          <Card key={stat.label}>
            <CardHeader className="pb-2">
              <CardDescription>{stat.label}</CardDescription>
              <CardTitle className="text-3xl tabular-nums">{stat.value}</CardTitle>
            </CardHeader>
          </Card>
        ))}
      </div>

      <p className="text-xs text-muted-foreground">
        Next milestone: AI feedback recap (M5). After closing an event, use{" "}
        <Link
          href={`/organizer/events/${event.id}/certificates`}
          className="underline underline-offset-4 hover:text-foreground"
        >
          Certificates
        </Link>{" "}
        to issue verifiable PDFs for checked-in attendees.
      </p>
    </div>
  );
}
