import { and, eq, ne } from "drizzle-orm";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { TicketCard } from "@/components/ticket-card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { db } from "@/db";
import { events, registrations } from "@/db/schema";
import { generateQrDataUrl } from "@/lib/qr";
import { hashTicketToken } from "@/lib/tickets";

/**
 * /e/[slug]/ticket/[token] — the participant's ticket. Public (no login).
 *
 * The raw token sits in the URL and in the QR. The database has only its
 * SHA-256 hash, so this page hashes the URL token and looks that up — exactly
 * the same lookup the scanner will do in M3. An unknown or replaced token,
 * or a draft event, answers 404 like any other missing page.
 *
 * The QR is generated on the server from the raw token, so the image and the
 * URL always correspond to the same registration.
 */

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Your ticket",
  // A ticket URL is a bearer secret: keep it out of search engines and previews.
  robots: { index: false, follow: false, nocache: true },
};

/** 32 random bytes in base64url = 43 characters. Reject anything else early. */
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{40,64}$/;

const EMAIL_NOTICES: Record<string, { tone: string; text: string }> = {
  sent: {
    tone: "border-emerald-300 bg-emerald-50 text-emerald-900",
    text: "We emailed this ticket to you. Check your inbox (and spam folder) for a copy.",
  },
  outbox: {
    tone: "border-sky-300 bg-sky-50 text-sky-900",
    text: "Email is in dev mode: the ticket was saved as an .html file in scripts/outbox/ instead of being sent over the network.",
  },
  failed: {
    tone: "border-amber-300 bg-amber-50 text-amber-900",
    text: "The email could not be sent, but your ticket is right here. Download or screenshot the QR below.",
  },
  skipped: {
    tone: "border-amber-300 bg-amber-50 text-amber-900",
    text: "Email sending is not configured, so your ticket is only on this page for now. Download or screenshot the QR below.",
  },
};

type PageProps = {
  params: Promise<{ slug: string; token: string }>;
  searchParams: Promise<{ email?: string | string[] }>;
};

export default async function TicketPage({ params, searchParams }: PageProps) {
  const { slug, token } = await params;

  if (!TOKEN_PATTERN.test(token)) notFound();

  const [ticket] = await db
    .select({
      participantName: registrations.name,
      participantType: registrations.participantType,
      ticketCode: registrations.ticketCode,
      email: registrations.email,
      eventName: events.name,
      eventSlug: events.slug,
      startsAt: events.startsAt,
      venue: events.venue,
    })
    .from(registrations)
    .innerJoin(events, eq(registrations.eventId, events.id))
    .where(
      and(
        eq(events.slug, slug),
        eq(registrations.ticketTokenHash, hashTicketToken(token)),
        ne(events.status, "draft"),
      ),
    )
    .limit(1);

  if (!ticket) notFound();

  const qrDataUrl = await generateQrDataUrl(token);
  const { email } = await searchParams;
  const emailNotice = typeof email === "string" ? EMAIL_NOTICES[email] : undefined;

  return (
    <div className="flex min-h-screen flex-col">
      <header className="border-b">
        <div className="mx-auto flex h-14 w-full max-w-xl items-center justify-between px-4">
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

      <main className="mx-auto w-full max-w-xl flex-1 space-y-6 px-4 py-10">
        <div className="space-y-2">
          <Badge>Registration confirmed</Badge>
          <h1 className="text-3xl font-semibold tracking-tight">Your ticket is ready</h1>
          <p className="text-sm text-muted-foreground">
            Save this page or screenshot the QR — it is your entry pass and can be checked in only
            once at the door.
          </p>
        </div>

        {emailNotice ? (
          <p
            role="status"
            className={`rounded-lg border px-4 py-3 text-sm ${emailNotice.tone}`}
          >
            {emailNotice.text} ({ticket.email})
          </p>
        ) : null}

        <TicketCard
          participantName={ticket.participantName}
          participantType={ticket.participantType}
          eventName={ticket.eventName}
          startsAt={ticket.startsAt}
          venue={ticket.venue}
          ticketCode={ticket.ticketCode}
          qrDataUrl={qrDataUrl}
        />

        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button asChild variant="outline" size="sm">
            <Link href={`/e/${ticket.eventSlug}`}>← Event page</Link>
          </Button>
          <p className="text-xs text-muted-foreground">
            The QR holds a random token only — no name, email or phone number.
          </p>
        </div>
      </main>

      <footer className="border-t px-4 py-6">
        <p className="mx-auto max-w-xl text-xs text-muted-foreground">
          Lost the email? Use “Resend my ticket” on the event page.
        </p>
      </footer>
    </div>
  );
}
