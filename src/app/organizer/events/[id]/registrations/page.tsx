import { and, count, desc, eq, ilike, or } from "drizzle-orm";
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
import { events, registrations } from "@/db/schema";
import { formatEventDateTime } from "@/lib/datetime";
import { uuidSchema } from "@/lib/validation";

export const metadata: Metadata = { title: "Registrations" };

/**
 * /organizer/events/[id]/registrations — everyone registered for one event.
 *
 * Organizer only: this page sits under the organizer layout, which runs
 * requireRole("organizer") before rendering anything.
 *
 * Server component: the search box is a plain GET form (?q=…), so the filter
 * runs in SQL (ILIKE) instead of downloading every row and filtering in the
 * browser. The CSV link exports exactly the rows matching the current search.
 * Totals come from SQL COUNT(*), not from the length of the table below.
 *
 * Note what is NOT shown: ticket tokens. The database stores only their
 * SHA-256 hashes, so nobody — not even the organizer — can see or copy a
 * participant's QR from here. Lost tickets are re-sent by email.
 */

type PageProps = {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ q?: string | string[] }>;
};

const MAX_ROWS = 200;

export default async function EventRegistrationsPage({ params, searchParams }: PageProps) {
  const { id } = await params;
  if (!uuidSchema.safeParse(id).success) notFound();

  const [event] = await db
    .select({ id: events.id, name: events.name, slug: events.slug })
    .from(events)
    .where(eq(events.id, id))
    .limit(1);

  if (!event) notFound();

  const { q: rawQ } = await searchParams;
  const q = (typeof rawQ === "string" ? rawQ : "").trim().slice(0, 100);

  const filters = [eq(registrations.eventId, event.id)];

  if (q) {
    // Escape LIKE wildcards so a search for "100%" is a literal search.
    const pattern = `%${q.replace(/[\\%_]/g, "\\$&")}%`;
    const search = or(
      ilike(registrations.name, pattern),
      ilike(registrations.email, pattern),
      ilike(registrations.ticketCode, pattern),
      ilike(registrations.college, pattern),
      ilike(registrations.rollNumber, pattern),
      ilike(registrations.organization, pattern),
    );
    if (search) filters.push(search);
  }

  const [rows, [totalRow], [matchingRow]] = await Promise.all([
    db
      .select({
        id: registrations.id,
        name: registrations.name,
        email: registrations.email,
        participantType: registrations.participantType,
        college: registrations.college,
        rollNumber: registrations.rollNumber,
        department: registrations.department,
        organization: registrations.organization,
        phone: registrations.phone,
        ticketCode: registrations.ticketCode,
        createdAt: registrations.createdAt,
      })
      .from(registrations)
      .where(and(...filters))
      .orderBy(desc(registrations.createdAt))
      .limit(MAX_ROWS),
    db
      .select({ value: count() })
      .from(registrations)
      .where(eq(registrations.eventId, event.id)),
    db
      .select({ value: count() })
      .from(registrations)
      .where(and(...filters)),
  ]);

  const total = totalRow?.value ?? 0;
  const matching = matchingRow?.value ?? 0;
  const exportHref = `/api/events/${event.id}/registrations/export${
    q ? `?q=${encodeURIComponent(q)}` : ""
  }`;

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
            <h1 className="text-2xl font-semibold tracking-tight">Registrations</h1>
            <p className="text-sm text-muted-foreground">
              {total} registered
              {q ? ` · ${matching} matching “${q}”` : " · one ticket each, one email per event"}
            </p>
          </div>
          <Button asChild variant="outline" size="sm">
            <a href={exportHref}>Export CSV</a>
          </Button>
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Participants</CardTitle>
          <CardDescription>
            Search by name, email, ticket code, college or roll number.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <form method="get" role="search" className="flex flex-wrap items-end gap-2">
            <div className="w-full space-y-2 sm:max-w-sm">
              <Label htmlFor="q">Search registrations</Label>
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
            {q ? (
              <Button asChild variant="ghost">
                <Link href={`/organizer/events/${event.id}/registrations`}>Clear</Link>
              </Button>
            ) : null}
          </form>

          {rows.length === 0 ? (
            <div className="rounded-lg border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">
              {q ? (
                <>No registrations match “{q}”.</>
              ) : (
                <>
                  No registrations yet. Share the public link{" "}
                  <code className="rounded bg-muted px-1.5 py-0.5 text-xs">/e/{event.slug}</code>{" "}
                  to start collecting sign-ups.
                </>
              )}
            </div>
          ) : (
            <>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Participant</TableHead>
                    <TableHead>Contact</TableHead>
                    <TableHead>College &amp; details</TableHead>
                    <TableHead>Ticket code</TableHead>
                    <TableHead>Registered</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((row) => (
                    <TableRow key={row.id}>
                      <TableCell>
                        <div className="font-medium">{row.name}</div>
                        <Badge
                          variant={row.participantType === "student" ? "secondary" : "outline"}
                          className="mt-1"
                        >
                          {row.participantType === "student" ? "Student" : "External"}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <div>{row.email}</div>
                        <div className="text-xs text-muted-foreground">
                          {row.phone ?? "No phone"}
                        </div>
                      </TableCell>
                      <TableCell>
                        <div>{row.college}</div>
                        <div className="text-xs text-muted-foreground">
                          {row.participantType === "student"
                            ? [row.rollNumber, row.department].filter(Boolean).join(" · ")
                            : row.organization}
                        </div>
                      </TableCell>
                      <TableCell className="font-mono text-xs">{row.ticketCode}</TableCell>
                      <TableCell className="text-sm text-muted-foreground">
                        {formatEventDateTime(row.createdAt)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>

              {matching > rows.length ? (
                <p className="text-xs text-muted-foreground">
                  Showing the {MAX_ROWS} most recent of {matching} matching registrations. Use
                  search or Export CSV for the full list.
                </p>
              ) : null}
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
