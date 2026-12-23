import { desc, eq, inArray, sql } from "drizzle-orm";
import type { Metadata } from "next";
import Link from "next/link";
import { LogoutButton } from "@/components/logout-button";
import { Scanner, type RecentScan, type ScannerEvent } from "@/components/scanner";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { db } from "@/db";
import { checkIns, events, registrations, users } from "@/db/schema";
import { requireAnyRole } from "@/lib/auth";
import { getEventMetrics } from "@/lib/metrics";

export const metadata: Metadata = { title: "Scanner" };

/**
 * /scan — the door scanner.
 *
 * Open to staff AND organizers (`requireAnyRole`). The page itself is a server
 * component: it loads the events that can be scanned (published + closed, never
 * drafts), their live registration/attendance counts from SQL, and the latest
 * check-ins for the event picked in `?event=`. The interactive camera and
 * manual-code form live in <Scanner />, which POSTs to /api/scan.
 *
 * Nothing secret reaches the browser here: no ticket tokens exist in the
 * database anyway (only hashes), and the recent list shows name + ticket code,
 * never email or phone.
 */

type PageProps = {
  searchParams: Promise<{ event?: string | string[] }>;
};

const RECENT_LIMIT = 12;

export default async function ScanPage({ searchParams }: PageProps) {
  const session = await requireAnyRole(["staff", "organizer"]);
  const { event: rawEvent } = await searchParams;
  const requestedEventId = typeof rawEvent === "string" ? rawEvent : null;

  // Published events first, then closed ones. Drafts are never scannable.
  const eventRows = await db
    .select({
      id: events.id,
      name: events.name,
      slug: events.slug,
      status: events.status,
      startsAt: events.startsAt,
      venue: events.venue,
    })
    .from(events)
    .where(inArray(events.status, ["published", "closed"]))
    .orderBy(
      sql`case when ${events.status} = 'published' then 0 else 1 end`,
      events.startsAt,
    );

  const metricsList = await Promise.all(eventRows.map((event) => getEventMetrics(event.id)));

  const scannerEvents: ScannerEvent[] = eventRows.map((event, index) => ({
    id: event.id,
    name: event.name,
    slug: event.slug,
    status: event.status === "closed" ? "closed" : "published",
    startsAt: event.startsAt.toISOString(),
    venue: event.venue,
    registered: metricsList[index]?.registered ?? 0,
    attended: metricsList[index]?.attended ?? 0,
    attendancePct: metricsList[index]?.attendancePct ?? 0,
  }));

  // Stay on the requested event if it exists, otherwise default to the first
  // published event (the list is already ordered published-first).
  const initialEvent = scannerEvents.find((event) => event.id === requestedEventId) ??
    scannerEvents[0] ?? null;

  const recentRows = initialEvent
    ? await db
        .select({
          id: checkIns.id,
          name: registrations.name,
          ticketCode: registrations.ticketCode,
          method: checkIns.method,
          scannedAt: checkIns.scannedAt,
          scannedByName: users.name,
        })
        .from(checkIns)
        .innerJoin(registrations, eq(checkIns.registrationId, registrations.id))
        .leftJoin(users, eq(checkIns.scannedBy, users.id))
        .where(eq(checkIns.eventId, initialEvent.id))
        .orderBy(desc(checkIns.scannedAt))
        .limit(RECENT_LIMIT)
    : [];

  const recentScans: RecentScan[] = recentRows.map((row) => ({
    id: row.id,
    name: row.name,
    ticketCode: row.ticketCode,
    method: row.method === "manual" ? "manual" : "qr",
    scannedAt: row.scannedAt.toISOString(),
    scannedBy: row.scannedByName ?? null,
  }));

  const homeHref = session.role === "organizer" ? "/organizer" : "/scan";

  return (
    <div className="flex min-h-screen flex-col">
      <header className="border-b bg-background/80 backdrop-blur">
        <div className="mx-auto flex h-14 w-full max-w-2xl items-center justify-between gap-3 px-4">
          <div className="flex items-center gap-5">
            <Link href={homeHref} className="text-sm font-semibold tracking-tight">
              Credence
            </Link>
            {session.role === "organizer" ? (
              <nav className="text-sm text-muted-foreground">
                <Link href="/organizer" className="hover:text-foreground">
                  Dashboard
                </Link>
              </nav>
            ) : null}
          </div>

          <div className="flex items-center gap-2">
            <span className="hidden text-sm text-muted-foreground sm:inline">
              {session.name} · {session.role}
            </span>
            <LogoutButton />
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-2xl flex-1 space-y-6 px-4 py-6 sm:py-8">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">Door scanner</h1>
          <p className="text-sm text-muted-foreground">
            Scan a ticket QR or type the code printed under it. Every ticket can be checked in
            only once.
          </p>
        </div>

        {scannerEvents.length === 0 ? (
          <Card>
            <CardHeader>
              <CardTitle>No events to scan yet</CardTitle>
              <CardDescription>
                Check-in opens as soon as an event is published. Draft events cannot be scanned.
              </CardDescription>
            </CardHeader>
            <CardContent className="text-sm text-muted-foreground">
              {session.role === "organizer" ? (
                <>
                  Publish an event from the{" "}
                  <Link
                    href="/organizer"
                    className="font-medium text-foreground underline underline-offset-4"
                  >
                    organizer dashboard
                  </Link>
                  , then come back here to scan tickets at the door.
                </>
              ) : (
                "Ask an organizer to publish an event, then reload this page."
              )}
            </CardContent>
          </Card>
        ) : (
          <Scanner
            events={scannerEvents}
            initialEventId={initialEvent?.id ?? null}
            recentScans={recentScans}
          />
        )}
      </main>
    </div>
  );
}
