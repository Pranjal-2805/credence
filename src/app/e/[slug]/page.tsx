import { eq } from "drizzle-orm";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { RegistrationForm } from "@/components/registration-form";
import { db } from "@/db";
import { events } from "@/db/schema";
import { formatEventDateTime } from "@/lib/datetime";
import { registrationAvailability } from "@/lib/events";

/**
 * /e/[slug] — the public event page. No login needed.
 *
 * Loads the event by slug and shows the details plus whether registration is
 * open. Drafts are invisible: they answer 404 (not "forbidden"), so a visitor
 * cannot even confirm that an unpublished event exists.
 *
 * When registration is open, the sign-up form is rendered here. Its
 * availability rule comes from registrationAvailability() — the same helper
 * the registration API uses, so the page and the endpoint can never disagree.
 * The form itself is a client component; the decision to show it is made here
 * on the server from the database row.
 */

type PageProps = { params: Promise<{ slug: string }> };

async function getPublicEvent(slug: string) {
  const [event] = await db.select().from(events).where(eq(events.slug, slug)).limit(1);
  if (!event || event.status === "draft") return null;
  return event;
}

export async function generateMetadata({ params }: PageProps) {
  const { slug } = await params;
  const event = await getPublicEvent(slug);

  if (!event) return { title: "Event not found" };

  return {
    title: event.name,
    description: event.description.slice(0, 160) || `Event details for ${event.name}`,
  };
}

export default async function PublicEventPage({ params }: PageProps) {
  const { slug } = await params;
  const event = await getPublicEvent(slug);
  if (!event) notFound();

  const availability = registrationAvailability(event);
  const deadline = event.registrationDeadline;

  const headerBadge =
    event.status === "closed" ? (
      <Badge variant="secondary">Event closed</Badge>
    ) : availability.open ? (
      <Badge>Registration open</Badge>
    ) : (
      <Badge variant="secondary">Registration closed</Badge>
    );

  return (
    <div className="flex min-h-screen flex-col">
      <header className="border-b">
        <div className="mx-auto flex h-14 w-full max-w-3xl items-center justify-between px-4">
          <Link href="/" className="text-sm font-semibold tracking-tight">
            Credence
          </Link>
          <Link
            href="/login"
            className="text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
          >
            Organizer sign in
          </Link>
        </div>
      </header>

      <main className="mx-auto w-full max-w-3xl flex-1 space-y-8 px-4 py-10">
        <section className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            {headerBadge}
            <span className="text-xs text-muted-foreground">Hosted on Credence</span>
          </div>
          <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">{event.name}</h1>
          {event.description ? (
            <p className="max-w-2xl whitespace-pre-line text-muted-foreground">
              {event.description}
            </p>
          ) : null}
        </section>

        <Card>
          <CardHeader>
            <CardTitle>When &amp; where</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            <div className="grid gap-4 sm:grid-cols-3">
              <div>
                <p className="text-muted-foreground">Date &amp; time</p>
                <p className="mt-0.5 font-medium">{formatEventDateTime(event.startsAt)}</p>
              </div>
              <div>
                <p className="text-muted-foreground">Venue</p>
                <p className="mt-0.5 font-medium">{event.venue || "To be announced"}</p>
              </div>
              <div>
                <p className="text-muted-foreground">Registration deadline</p>
                <p className="mt-0.5 font-medium">
                  {deadline ? formatEventDateTime(deadline) : "Until the event starts"}
                </p>
              </div>
            </div>

          </CardContent>
        </Card>

        <Card id="register">
          <CardHeader>
            <CardTitle>
              {availability.reason === "open" ? "Register for this event" : "Registration"}
            </CardTitle>
            <CardDescription>
              {availability.reason === "open"
                ? "Students and external participants both register from this page. One registration per email."
                : "Registration is currently closed for this event."}
            </CardDescription>
          </CardHeader>
          <CardContent>
            {availability.reason === "open" ? (
              <RegistrationForm eventId={event.id} />
            ) : availability.reason === "deadline_passed" && deadline ? (
              <div className="rounded-lg border border-dashed px-4 py-3 text-sm">
                <p className="font-medium">Registration closed</p>
                <p className="mt-1 text-muted-foreground">
                  The registration deadline was {formatEventDateTime(deadline)}. New registrations
                  are closed — if you already registered, check your inbox for your ticket.
                </p>
              </div>
            ) : availability.reason === "started" ? (
              <div className="rounded-lg border border-dashed px-4 py-3 text-sm">
                <p className="font-medium">Registration closed</p>
                <p className="mt-1 text-muted-foreground">
                  This event has already started, so new registrations are not accepted.
                </p>
              </div>
            ) : (
              <div className="rounded-lg border border-dashed px-4 py-3 text-sm">
                <p className="font-medium">This event is closed</p>
                <p className="mt-1 text-muted-foreground">
                  The organizer has closed this event. Registration is no longer available.
                </p>
              </div>
            )}
          </CardContent>
        </Card>
      </main>

      <footer className="border-t px-4 py-6">
        <p className="mx-auto max-w-3xl text-xs text-muted-foreground">
          Credence — event check-in and certificate verification. Participants don&apos;t need an
          account.
        </p>
      </footer>
    </div>
  );
}
