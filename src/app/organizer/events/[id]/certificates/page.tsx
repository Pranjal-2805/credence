import { and, asc, eq, isNull } from "drizzle-orm";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CertificateRowActions } from "@/components/certificate-row-actions";
import { EventStatusBadge } from "@/components/event-status-badge";
import { GenerateCertificatesButton } from "@/components/generate-certificates-button";
import { Badge } from "@/components/ui/badge";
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
import { certificates, checkIns, events, registrations } from "@/db/schema";
import { getCertificateStats } from "@/lib/certificates";
import { formatEventDateTime } from "@/lib/datetime";
import { uuidSchema } from "@/lib/validation";

export const metadata: Metadata = { title: "Certificates" };

/**
 * /organizer/events/[id]/certificates — issue, email, revoke and re-send.
 *
 * Organizer only (the organizer layout guards the whole /organizer tree).
 *
 * The page has two states:
 *   - Event not closed: a clear explanation that certificates unlock after
 *     the event is closed, with a link back to the event controls.
 *   - Event closed: SQL stats, the Generate button, a table of checked-in
 *     attendees with their certificate status/actions, and a separate list of
 *     registrants who did not check in (they are not eligible and have no
 *     certificate row).
 *
 * All writes go through the API routes; this server component only reads.
 */

type PageProps = { params: Promise<{ id: string }> };

export default async function EventCertificatesPage({ params }: PageProps) {
  const { id } = await params;
  if (!uuidSchema.safeParse(id).success) notFound();

  const [event] = await db
    .select({ id: events.id, name: events.name, slug: events.slug, status: events.status })
    .from(events)
    .where(eq(events.id, id))
    .limit(1);

  if (!event) notFound();

  const backLink = (
    <Link
      href={`/organizer/events/${event.id}`}
      className="text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
    >
      ← {event.name}
    </Link>
  );

  if (event.status !== "closed") {
    return (
      <div className="space-y-6">
        <div className="space-y-2">
          {backLink}
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight">Certificates</h1>
            <EventStatusBadge status={event.status} />
          </div>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Certificates unlock when the event is closed</CardTitle>
            <CardDescription>
              Certificates are issued only to checked-in attendees, and only after the event has
              ended. Closing the event is final, so it is the organizer&apos;s signal that
              attendance is complete.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            {event.status === "published" ? (
              <p>
                This event is still <strong>published</strong>, so people can still be checked in
                at the door. When the event is over, close it from the event page — then come back
                here to generate and email certificates.
              </p>
            ) : (
              <p>
                This event is still a <strong>draft</strong>. Publish it, collect check-ins at the
                door, and close it when it is over before generating certificates.
              </p>
            )}

            <div className="rounded-lg border border-dashed px-4 py-3 text-muted-foreground">
              What happens after closing: one PDF certificate is created for every attendee with a
              check-in row and emailed with a verification QR. Registrants who never checked in
              receive nothing — no certificate row and no email.
            </div>

            <div className="flex flex-wrap gap-2">
              <Button asChild>
                <Link href={`/organizer/events/${event.id}`}>
                  {event.status === "published"
                    ? "Go to event controls to close it"
                    : "Back to event"}
                </Link>
              </Button>
              <Button asChild variant="outline">
                <Link href={`/organizer/events/${event.id}/attendance`}>Attendance</Link>
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  const [stats, checkedInRows, notCheckedInRows] = await Promise.all([
    getCertificateStats(event.id),
    db
      .select({
        registrationId: registrations.id,
        name: registrations.name,
        participantType: registrations.participantType,
        ticketCode: registrations.ticketCode,
        certificateId: certificates.id,
        verificationCode: certificates.verificationCode,
        certificateStatus: certificates.status,
        issuedAt: certificates.issuedAt,
      })
      .from(registrations)
      .innerJoin(checkIns, eq(checkIns.registrationId, registrations.id))
      .leftJoin(certificates, eq(certificates.registrationId, registrations.id))
      .where(eq(registrations.eventId, event.id))
      .orderBy(asc(registrations.name)),
    db
      .select({
        registrationId: registrations.id,
        name: registrations.name,
        participantType: registrations.participantType,
        ticketCode: registrations.ticketCode,
      })
      .from(registrations)
      .leftJoin(checkIns, eq(checkIns.registrationId, registrations.id))
      .where(and(eq(registrations.eventId, event.id), isNull(checkIns.id)))
      .orderBy(asc(registrations.name)),
  ]);

  const statCards = [
    {
      label: "Checked in",
      value: stats.eligible,
      hint: "Eligible for a certificate",
    },
    {
      label: "Certificates issued",
      value: stats.issued,
      hint:
        stats.pending > 0
          ? `${stats.pending} still to generate`
          : stats.eligible === 0
            ? "No eligible attendees"
            : "All eligible attendees issued",
    },
    {
      label: "Valid",
      value: stats.valid,
      hint: "Public check says Valid",
    },
    {
      label: "Revoked",
      value: stats.revoked,
      hint: "Public check says Revoked",
    },
  ];

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        {backLink}

        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-semibold tracking-tight">Certificates</h1>
              <EventStatusBadge status={event.status} />
            </div>
            <p className="mt-1 text-sm text-muted-foreground">
              One verifiable PDF per checked-in attendee. Run again any time — existing
              certificates are skipped, never duplicated.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline" size="sm">
              <Link href={`/organizer/events/${event.id}/attendance`}>Attendance</Link>
            </Button>
            <Button asChild variant="outline" size="sm">
              <Link href={`/organizer/events/${event.id}/registrations`}>Registrations</Link>
            </Button>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        {statCards.map((stat) => (
          <Card key={stat.label}>
            <CardHeader className="pb-1">
              <CardDescription>{stat.label}</CardDescription>
              <CardTitle className="text-3xl tabular-nums">{stat.value}</CardTitle>
            </CardHeader>
            <CardContent className="text-xs text-muted-foreground">{stat.hint}</CardContent>
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Generate &amp; email certificates</CardTitle>
          <CardDescription>
            Creates one PDF for every checked-in attendee and emails it with the verification QR
            attached. Only registrations with a check-in row are included.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {stats.eligible === 0 ? (
            <div className="rounded-lg border border-dashed px-4 py-4 text-sm text-muted-foreground">
              No one checked in to this event, so there are no certificates to issue. Check-ins
              stop once an event is closed, so this list cannot grow.
            </div>
          ) : (
            <>
              <GenerateCertificatesButton eventId={event.id} />
              <p className="text-xs text-muted-foreground">
                Each certificate gets a random 22-character verification code. The PDF is drawn on
                demand, so revoking a certificate immediately changes what the public page and the
                PDF show.
              </p>
            </>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Checked-in attendees</CardTitle>
          <CardDescription>
            {stats.eligible} checked in · {stats.issued} certificate
            {stats.issued === 1 ? "" : "s"} issued. Public verification never shows email, phone
            or roll number.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {checkedInRows.length === 0 ? (
            <div className="rounded-lg border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">
              No one checked in, so no certificates can be issued.
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Participant</TableHead>
                  <TableHead>Certificate</TableHead>
                  <TableHead>Verification code</TableHead>
                  <TableHead>Issued</TableHead>
                  <TableHead>Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {checkedInRows.map((row) => {
                  const hasCertificate =
                    row.certificateId !== null &&
                    row.verificationCode !== null &&
                    row.certificateStatus !== null;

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
                        <div className="mt-1 font-mono text-xs text-muted-foreground">
                          {row.ticketCode}
                        </div>
                      </TableCell>

                      <TableCell>
                        {!hasCertificate ? (
                          <Badge variant="outline">Not issued</Badge>
                        ) : row.certificateStatus === "revoked" ? (
                          <Badge variant="destructive">Revoked</Badge>
                        ) : (
                          <Badge className="border-emerald-300 bg-emerald-50 text-emerald-900">
                            Valid
                          </Badge>
                        )}
                      </TableCell>

                      <TableCell>
                        {hasCertificate && row.verificationCode ? (
                          <Link
                            href={`/verify/${row.verificationCode}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="font-mono text-xs break-all underline-offset-4 hover:underline"
                          >
                            {row.verificationCode}
                          </Link>
                        ) : (
                          <span className="text-sm text-muted-foreground">—</span>
                        )}
                      </TableCell>

                      <TableCell className="text-sm text-muted-foreground">
                        {row.issuedAt ? formatEventDateTime(row.issuedAt) : "—"}
                      </TableCell>

                      <TableCell>
                        {hasCertificate &&
                        row.verificationCode &&
                        row.certificateStatus ? (
                          <CertificateRowActions
                            code={row.verificationCode}
                            status={row.certificateStatus}
                            participantName={row.name}
                          />
                        ) : (
                          <span className="text-xs text-muted-foreground">
                            Use Generate certificates to issue it.
                          </span>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>
            No certificate — did not check in ({notCheckedInRows.length})
          </CardTitle>
          <CardDescription>
            Certificates are issued only to attendees with a check-in row. These registrants never
            checked in, so they receive no certificate and no email.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {notCheckedInRows.length === 0 ? (
            <div className="rounded-lg border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">
              Everyone who registered checked in.
            </div>
          ) : (
            <ul className="divide-y rounded-lg border">
              {notCheckedInRows.map((row) => (
                <li
                  key={row.registrationId}
                  className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-sm"
                >
                  <div>
                    <span className="font-medium">{row.name}</span>
                    <span className="ml-2 font-mono text-xs text-muted-foreground">
                      {row.ticketCode}
                    </span>
                    <div className="text-xs text-muted-foreground">
                      {row.participantType === "student" ? "Student" : "External"} · did not check
                      in
                    </div>
                  </div>
                  <Badge variant="outline">No certificate</Badge>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <p className="text-xs text-muted-foreground">
        Public verification lives at <code className="rounded bg-muted px-1 py-0.5">/verify/&lt;code&gt;</code>.
        Anyone can open it without signing in; it shows the holder name, event, status and issue
        date only.
      </p>
    </div>
  );
}
