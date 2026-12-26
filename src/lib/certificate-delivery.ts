import {
  buildCertificatePdf,
  certificateVerifyUrl,
  type CertificateStatus,
} from "@/lib/certificates";
import { sendCertificateEmail, type EmailDeliveryStatus } from "@/lib/email";
import { generateQrPng } from "@/lib/qr";
import { baseUrlFor } from "@/lib/ticket-delivery";

/**
 * One place that turns a certificate row into an email with the PDF attached.
 *
 * Used by both POST /api/events/[id]/certificates (new certificates) and
 * POST /api/certificates/[code]/resend (lost email). The PDF is drawn fresh
 * each time, using the current name, event details and status, and its QR
 * points at the public verification URL for this certificate's code.
 *
 * Delivery never throws: a failed email must not undo the certificate row.
 */

export type CertificateDeliveryInput = {
  to: string;
  participantName: string;
  eventName: string;
  startsAt: Date;
  venue: string;
  verificationCode: string;
  issuedAt: Date;
  status: CertificateStatus;
  request: Request;
};

export async function deliverCertificateEmail(
  input: CertificateDeliveryInput,
): Promise<EmailDeliveryStatus> {
  const verifyUrl = certificateVerifyUrl(baseUrlFor(input.request), input.verificationCode);

  try {
    const pdfBytes = await buildCertificatePdf({
      participantName: input.participantName,
      eventName: input.eventName,
      startsAt: input.startsAt,
      venue: input.venue,
      verificationCode: input.verificationCode,
      verifyUrl,
      issuedAt: input.issuedAt,
      status: input.status,
    });

    const qrPng = await generateQrPng(verifyUrl, 360);

    return await sendCertificateEmail({
      to: input.to,
      participantName: input.participantName,
      eventName: input.eventName,
      startsAt: input.startsAt,
      venue: input.venue,
      issuedAt: input.issuedAt,
      verificationCode: input.verificationCode,
      verifyUrl,
      qrPng,
      pdfBytes,
    });
  } catch (error) {
    console.error("[certificate] Could not prepare or send the certificate email:", error);
    return "failed";
  }
}
