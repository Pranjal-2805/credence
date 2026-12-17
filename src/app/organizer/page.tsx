import { count, desc } from "drizzle-orm";
import Link from "next/link";
import { EventStatusBadge } from "@/components/event-status-badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { db } from "@/db";
import { checkIns, events, registrations } from "@/db/schema";
import { formatEventDateTime } from "@/lib/datetime";

export const metadata = { title: "Dashboard" };

/**
 * /organizer — the dashboard.
 *
 * This is a Server Component: it runs on the server, queries Postgres directly
 * and sends finished HTML to the browser. No loading spinners, no client-side
 * data fetching.
 *
 * Every number below is computed by SQL (COUNT aggregates), never by downloading
 * rows into JavaScript — that is the "metrics computed in SQL" requirement.
 */
export default async function OrganizerDashboardPage() {
  const [eventCount] = await db.select({ value: count() }).from(events);
  const [registrationCount] = await db.select({ value: count() }).from(registrations);
  const [checkInCount] = await db.select({ value: count() }).from(checkIns);

  // Per-event numbers, computed by Postgres with GROUP BY. Two small aggregate
  // queries are merged by event id — the table itself is never pulled into JS.
  const [eventRows, registrationsByEvent, checkInsByEvent] = await Promise.all([
    db
      .select({
        id: events.id,
        name: events.name,
        slug: events.slug,
        status: events.status,
        startsAt: events.startsAt,
      })
      .from(events)
      .orderBy(desc(events.startsAt)),
    db
      .select({ eventId: registrations.eventId, value: count() })
      .from(registrations)
      .groupBy(registrations.eventId),
    db
      .select({ eventId: checkIns.eventId, value: count() })
      .from(checkIns)
      .groupBy(checkIns.eventId),
  ]);

  const registeredByEvent = new Map(registrationsByEvent.map((row) => [row.eventId, row.value]));
  const attendedByEvent = new Map(checkInsByEvent.map((row) => [row.eventId, row.value]));

  const stats = [
    { label: "Events", value: eventCount?.value ?? 0 },
    { label: "Registrations", value: registrationCount?.value ?? 0 },
    { label: "Check-ins", value: checkInCount?.value ?? 0 },
  ];

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Dashboard</h1>
          <p className="text-sm text-muted-foreground">
            Events, registrations and attendance at a glance.
          </p>
        </div>
        <Button asChild>
          <Link href="/organizer/events/new">New event</Link>
        </Button>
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

      <Card>
        <CardHeader>
          <CardTitle>Events</CardTitle>
          <CardDescription>
            Open an event to edit details, publish it, or close it when it&apos;s over.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {eventRows.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">
              No events yet. Create your first event to get a public page.
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Event</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Starts</TableHead>
                  <TableHead className="text-right">Registered</TableHead>
                  <TableHead className="text-right">Checked in</TableHead>
                  <TableHead className="text-right">
                    <span className="sr-only">Manage</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {eventRows.map((event) => (
                  <TableRow key={event.id}>
                    <TableCell>
                      <Link
                        href={`/organizer/events/${event.id}`}
                        className="font-medium underline-offset-4 hover:underline"
                      >
                        {event.name}
                      </Link>
                      <div className="text-xs text-muted-foreground">/e/{event.slug}</div>
                    </TableCell>
                    <TableCell>
                      <EventStatusBadge status={event.status} />
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-sm text-muted-foreground">
                      {formatEventDateTime(event.startsAt)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {registeredByEvent.get(event.id) ?? 0}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {attendedByEvent.get(event.id) ?? 0}
                    </TableCell>
                    <TableCell className="text-right">
                      <Link
                        href={`/organizer/events/${event.id}`}
                        className="text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
                      >
                        Manage
                      </Link>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
