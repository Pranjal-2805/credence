import { and, asc, count, eq, ilike, isNotNull, isNull, or, sql } from "drizzle-orm";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { db } from "@/db";
import { checkIns, events, registrations, users } from "@/db/schema";
import { formatEventDateTime } from "@/lib/datetime";
import { formatAttendancePct, getEventMetrics } from "@/lib/metrics";
import { uuidSchema } from "@/lib/validation";

export const metadata: Metadata = { title: "Attendance" };

/**
 * /organizer/events/[id]/attendance — who actually came in.
 *
 * Organizer only (the organizer layout guards the whole /organizer tree).
 *
 * The four summary numbers come from ONE SQL statement (src/lib/metrics.ts) —
 * the same statement behind GET /api/events/[id]/metrics, so the page and the
 * API can never disagree. The table is a SQL LEFT JOIN: registrations with
 * their check-in row, if any. Filters (?status=checked_in|pending and ?q=…)
 * are plain GET links / form, so they run in SQL and the page works without
 * JavaScript.
 *
 * Like the registrations page, no ticket token or contact details are shown:
 * this is an attendance list, not a mailing list.
 */

type PageProps = {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ status?: string | string[]; q?: string | string[] }>;
};

type AttendanceFilter = "all" | "checked_in" | "pending";

const MAX_ROWS = 300;

function parseFilter(value: string | string[] | undefined): AttendanceFilter {
  const raw = typeof value === "string" ? value : "";
  return raw === "checked_in" || raw === "pending" ? raw : "all";
}

function hrefFor(eventId: string, status: AttendanceFilter, q: string): string {
  const params = new URLSearchParams();
  if (status !== "all") params.set("status", status);
  if (q) params.set("q", q);
  const query = params.toString();
  return `/organizer/events/${eventId}/attendance${query ? `?${query}` : ""}`;
}

export default async function EventAttendancePage({ params, searchParams }: PageProps) {
  const { id } = await params;
  if (!uuidSchema.safeParse(id).success) notFound();

  const [event] = await db
    .select({ id: events.id, name: events.name, slug: events.slug, status: events.status })
    .from(events)
    .where(eq(events.id, id))
    .limit(1);

  if (!event) notFound();

  const { status: rawStatus, q: rawQ } = await searchParams;
  const status = parseFilter(rawStatus);
  const q = (typeof rawQ === "string" ? rawQ : "").trim().slice(0, 100);

  const metrics = await getEventMetrics(event.id);

  const filters = [eq(registrations.eventId, event.id)];

  if (status === "checked_in") filters.push(isNotNull(checkIns.id));
  if (status === "pending") filters.push(isNull(checkIns.id));

  if (q) {
    // Escape LIKE wildcards so a search for "100%" is a literal search.
    const pattern = `%${q.replace(/[\\%_]/g, "\\$&")}%`;
    const search = or(
      ilike(registrations.name, pattern),
      ilike(registrations.ticketCode, pattern),
      ilike(registrations.college, pattern),
      ilike(registrations.rollNumber, pattern),
      ilike(registrations.organization, pattern),
    );
    if (search) filters.push(search);
  }

  const [rows, [matchingRow]] = await Promise.all([
    db
      .select({
        registrationId: registrations.id,
        name: registrations.name,
        participantType: registrations.participantType,
        college: registrations.college,
        rollNumber: registrations.rollNumber,
        department: registrations.department,
        organization: registrations.organization,
        ticketCode: registrations.ticketCode,
        checkInId: checkIns.id,
        scannedAt: checkIns.scannedAt,
        method: checkIns.method,
        scannedByName: users.name,
      })
      .from(registrations)
      .leftJoin(checkIns, eq(checkIns.registrationId, registrations.id))
      .leftJoin(users, eq(checkIns.scannedBy, users.id))
      .where(and(...filters))
      .orderBy(sql`${checkIns.scannedAt} desc nulls last`, asc(registrations.name))
      .limit(MAX_ROWS),
    db
      .select({ value: count() })
      .from(registrations)
      .leftJoin(checkIns, eq(checkIns.registrationId, registrations.id))
      .where(and(...filters)),
  ]);

  const matching = matchingRow?.value ?? 0;
  const isFiltered = status !== "all" || q.length > 0;

  const stats = [
    { label: "Registered", value: String(metrics.registered) },
    { label: "Checked in", value: String(metrics.attended) },
    { label: "Not yet", value: String(metrics.remaining) },
    { label: "Attendance", value: formatAttendancePct(metrics.attendancePct) },
  ];

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <Link
          href={`/organizer/events/${event.id}`}
          className="text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
        >
          ← {event.name}
        </Link>

        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Attendance</h1>
            <p className="text-sm text-muted-foreground">
              {metrics.registered} registered · {metrics.students} students · {metrics.external}{" "}
              external participants
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {event.status === "published" ? (
              <Button asChild size="sm">
                <Link href={`/scan?event=${event.id}`}>Open scanner</Link>
              </Button>
            ) : null}
            <Button asChild variant="outline" size="sm">
              <Link href={`/organizer/events/${event.id}/registrations`}>Registrations</Link>
            </Button>
            <Button asChild variant="outline" size="sm">
              <Link href={`/organizer/events/${event.id}/certificates`}>Certificates</Link>
            </Button>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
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
          <CardTitle>Attendees</CardTitle>
          <CardDescription>
            Newest check-ins first. Search by name, ticket code, college or roll number.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filter by check-in status">
            <Button
              asChild
              size="sm"
              variant={status === "all" ? "default" : "outline"}
            >
              <Link href={hrefFor(event.id, "all", q)}>All ({metrics.registered})</Link>
            </Button>
            <Button
              asChild
              size="sm"
              variant={status === "checked_in" ? "default" : "outline"}
            >
              <Link href={hrefFor(event.id, "checked_in", q)}>
                Checked in ({metrics.attended})
              </Link>
            </Button>
            <Button
              asChild
              size="sm"
              variant={status === "pending" ? "default" : "outline"}
            >
              <Link href={hrefFor(event.id, "pending", q)}>Not yet ({metrics.remaining})</Link>
            </Button>
          </div>

          <form method="get" role="search" className="flex flex-wrap items-end gap-2">
            {status !== "all" ? <input type="hidden" name="status" value={status} /> : null}
            <div className="w-full space-y-2 sm:max-w-sm">
              <Label htmlFor="q">Search attendees</Label>
              <Input
                id="q"
                name="q"
                type="search"
                defaultValue={q}
                placeholder="e.g. Asha, TICKET-839214, IIT (ISM)"
                maxLength={100}
                autoComplete="off"
              />
            </div>
            <Button type="submit" variant="secondary">
              Search
            </Button>
            {isFiltered ? (
              <Button asChild variant="ghost">
                <Link href={hrefFor(event.id, "all", "")}>Clear</Link>
              </Button>
            ) : null}
          </form>

          {rows.length === 0 ? (
            <div className="rounded-lg border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">
              {metrics.registered === 0 ? (
                <>
                  No registrations yet. Share{" "}
                  <code className="rounded bg-muted px-1.5 py-0.5 text-xs">/e/{event.slug}</code> to
                  start collecting sign-ups.
                </>
              ) : q ? (
                <>No attendees match “{q}” with this filter.</>
              ) : status === "checked_in" ? (
                <>No one has checked in yet. Open the scanner at the door to start.</>
              ) : status === "pending" ? (
                <>Everyone registered has checked in.</>
              ) : (
                <>No registrations to show.</>
              )}
            </div>
          ) : (
            <>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Participant</TableHead>
                    <TableHead>Ticket code</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Checked in</TableHead>
                    <TableHead>Method</TableHead>
                    <TableHead>Scanned by</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((row) => {
                    const checkedIn = row.checkInId !== null;
                    return (
                      <TableRow key={row.registrationId}>
                        <TableCell>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-medium">{row.name}</span>
                            <Badge
                              variant={row.participantType === "student" ? "secondary" : "outline"}
                            >
                              {row.participantType === "student" ? "Student" : "External"}
                            </Badge>
                          </div>
                          <div className="text-xs text-muted-foreground">
                            {row.college}
                            {" · "}
                            {row.participantType === "student"
                              ? [row.rollNumber, row.department].filter(Boolean).join(" · ")
                              : row.organization}
                          </div>
                        </TableCell>
                        <TableCell className="font-mono text-xs">{row.ticketCode}</TableCell>
                        <TableCell>
                          {checkedIn ? (
                            <Badge>Checked in</Badge>
                          ) : (
                            <Badge variant="outline">Not yet</Badge>
                          )}
                        </TableCell>
                        <TableCell className="text-sm text-muted-foreground">
                          {row.scannedAt ? formatEventDateTime(row.scannedAt) : "—"}
                        </TableCell>
                        <TableCell className="text-sm text-muted-foreground">
                          {row.method === "manual"
                            ? "Manual code"
                            : row.method === "qr"
                              ? "QR scan"
                              : "—"}
                        </TableCell>
                        <TableCell className="text-sm">
                          {checkedIn ? (row.scannedByName ?? "Staff (removed)") : "—"}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>

              {matching > rows.length ? (
                <p className="text-xs text-muted-foreground">
                  Showing the first {MAX_ROWS} of {matching} matching registrations. Use the
                  filter or search to narrow the list.
                </p>
              ) : null}
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
