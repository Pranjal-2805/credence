import { NextResponse } from "next/server";
import { requireApiRole } from "@/lib/api";
import { deliverCertificateEmail } from "@/lib/certificate-delivery";
import { getCertificateRecipient } from "@/lib/certificates";
import { certificateCodeSchema } from "@/lib/validation";

/**
 * POST /api/certificates/[code]/resend — email one certificate again.
 *
 * Organizer only. Used when an attendee lost the email or the first delivery
 * failed. The verification code never changes and no new row is created; the
 * same certificate is redrawn (current name + current status) and sent again.
 *
 * A revoked certificate cannot be re-sent until it is restored, so a revoked
 * PDF never goes out by accident. Response mirrors the ticket resend endpoint:
 * 200 with the delivery status, or 503 when email is not configured/failed.
 */

export async function POST(request: Request, { params }: { params: Promise<{ code: string }> }) {
  const auth = await requireApiRole("organizer");
  if (auth.response) return auth.response;

  const { code } = await params;
  if (!certificateCodeSchema.safeParse(code).success) {
    return NextResponse.json({ error: "Certificate not found." }, { status: 404 });
  }

  const certificate = await getCertificateRecipient(code);
  if (!certificate) {
    return NextResponse.json({ error: "Certificate not found." }, { status: 404 });
  }

  if (certificate.status === "revoked") {
    return NextResponse.json(
      {
        error: "This certificate is revoked. Restore it before resending the email.",
        code: "certificate_revoked",
      },
      { status: 409 },
    );
  }

  const emailStatus = await deliverCertificateEmail({
    to: certificate.email,
    participantName: certificate.participantName,
    eventName: certificate.eventName,
    startsAt: certificate.startsAt,
    venue: certificate.venue,
    verificationCode: certificate.verificationCode,
    issuedAt: certificate.issuedAt,
    status: certificate.status,
    request,
  });

  if (emailStatus === "failed" || emailStatus === "skipped") {
    return NextResponse.json(
      {
        error:
          emailStatus === "skipped"
            ? "Email is not configured on this server, so the certificate email can't be sent."
            : "The certificate email could not be sent right now. Try again in a minute.",
        emailStatus,
      },
      { status: 503 },
    );
  }

  return NextResponse.json({
    ok: true,
    emailStatus,
    message:
      emailStatus === "outbox"
        ? "Certificate email and PDF saved to the dev outbox (scripts/outbox/)."
        : "Certificate email sent to the participant with the PDF attached.",
  });
}
