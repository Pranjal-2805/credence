import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { events } from "@/db/schema";
import { isUniqueViolation, requireApiRole } from "@/lib/api";
import { deliverCertificateEmail } from "@/lib/certificate-delivery";
import {
  generateVerificationCode,
  getCertificateStats,
  insertCertificateIfEligible,
  listCertificateCandidates,
} from "@/lib/certificates";
import type { EmailDeliveryStatus } from "@/lib/email";
import { uuidSchema } from "@/lib/validation";

/**
 * POST /api/events/[id]/certificates — issue certificates for a closed event.
 *
 * Organizer only. Rules enforced here and inside src/lib/certificates.ts:
 *   - the event must be closed (draft/published -> 409 event_not_closed);
 *   - only registrations with a check-in row are eligible;
 *   - one certificate per registration, enforced by UNIQUE(registration_id)
 *     plus INSERT ... SELECT ... ON CONFLICT (registration_id) DO NOTHING.
 *
 * Clicking twice is safe. The first run creates rows and emails each new
 * attendee their PDF; later runs skip existing certificates (generated: 0) and
 * never send duplicate emails. Two simultaneous clicks cannot create two rows
 * or two codes for the same attendee.
 *
 * Response 200:
 *   { ok, eligible, generated, skipped, emails: { sent, outbox, failed, skipped } }
 */

const EMAIL_BATCH_SIZE = 5;

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireApiRole("organizer");
  if (auth.response) return auth.response;

  const { id } = await params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Event not found." }, { status: 404 });
  }

  const [event] = await db
    .select({
      id: events.id,
      name: events.name,
      startsAt: events.startsAt,
      venue: events.venue,
      status: events.status,
    })
    .from(events)
    .where(eq(events.id, id))
    .limit(1);

  if (!event) {
    return NextResponse.json({ error: "Event not found." }, { status: 404 });
  }

  if (event.status !== "closed") {
    return NextResponse.json(
      {
        error:
          "Certificates can only be generated after the event is closed. Close the event first, then generate certificates for the people who checked in.",
        code: "event_not_closed",
      },
      { status: 409 },
    );
  }

  try {
    const [statsBefore, candidates] = await Promise.all([
      getCertificateStats(event.id),
      listCertificateCandidates(event.id),
    ]);

    const newlyIssued: {
      registrationId: string;
      name: string;
      email: string;
      verificationCode: string;
      issuedAt: Date;
    }[] = [];

    for (const candidate of candidates) {
      // A fresh code is tried again only if its UNIQUE(verification_code)
      // collides (probability ~2^-128). Already-issued conflicts are swallowed
      // by ON CONFLICT (registration_id) DO NOTHING and return no row.
      for (let attempt = 0; attempt < 4; attempt += 1) {
        const verificationCode = generateVerificationCode();

        try {
          const inserted = await insertCertificateIfEligible(
            event.id,
            candidate.registrationId,
            verificationCode,
          );

          if (inserted) {
            newlyIssued.push({
              registrationId: candidate.registrationId,
              name: candidate.name,
              email: candidate.email,
              verificationCode: inserted.verificationCode,
              issuedAt: inserted.issuedAt,
            });
          }
          break;
        } catch (error) {
          if (!isUniqueViolation(error)) throw error;
          if (attempt === 3) throw error;
        }
      }
    }

    const emails: Record<EmailDeliveryStatus, number> = {
      sent: 0,
      outbox: 0,
      failed: 0,
      skipped: 0,
    };

    // Send in small batches: fewer round trips than one-by-one, without opening
    // dozens of SMTP connections at once.
    for (let index = 0; index < newlyIssued.length; index += EMAIL_BATCH_SIZE) {
      const batch = newlyIssued.slice(index, index + EMAIL_BATCH_SIZE);
      const statuses = await Promise.all(
        batch.map((certificate) =>
          deliverCertificateEmail({
            to: certificate.email,
            participantName: certificate.name,
            eventName: event.name,
            startsAt: event.startsAt,
            venue: event.venue,
            verificationCode: certificate.verificationCode,
            issuedAt: certificate.issuedAt,
            status: "valid",
            request,
          }),
        ),
      );

      for (const status of statuses) emails[status] += 1;
    }

    return NextResponse.json({
      ok: true,
      eligible: statsBefore.eligible,
      generated: newlyIssued.length,
      // Every eligible attendee who did not get a new certificate in this call
      // already had one (from an earlier run or a simultaneous request).
      skipped: Math.max(0, statsBefore.eligible - newlyIssued.length),
      emails,
    });
  } catch (error) {
    console.error("[certificates] Generation failed:", error);
    return NextResponse.json(
      { error: "Could not generate certificates right now. Please try again." },
      { status: 500 },
    );
  }
}
