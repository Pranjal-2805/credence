import { count, desc } from "drizzle-orm";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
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

export const metadata = { title: "Dashboard · Credence" };

const dateFormatter = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short" });

const statusVariant = {
  draft: "outline",
  published: "default",
  closed: "secondary",
} as const;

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
        <p className="text-xs text-muted-foreground">
          Milestone M0 · event creation arrives in M1
        </p>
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
            Seeded demo data. A ticket from one event must be rejected by the other.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {eventRows.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">
              No events yet. Run <code className="font-mono">npm run seed</code> to load the demo data.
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
                </TableRow>
              </TableHeader>
              <TableBody>
                {eventRows.map((event) => (
                  <TableRow key={event.id}>
                    <TableCell>
                      <div className="font-medium">{event.name}</div>
                      <div className="text-xs text-muted-foreground">/e/{event.slug}</div>
                    </TableCell>
                    <TableCell>
                      <Badge variant={statusVariant[event.status]}>{event.status}</Badge>
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-sm text-muted-foreground">
                      {dateFormatter.format(event.startsAt)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {registeredByEvent.get(event.id) ?? 0}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {attendedByEvent.get(event.id) ?? 0}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <p className="text-sm text-muted-foreground">
        Next:{" "}
        <Link href="/" className="underline underline-offset-4 hover:text-foreground">
          back to the landing page
        </Link>
        . In M1 this page gains a “New event” button and publish/close actions.
      </p>
    </div>
  );
}
