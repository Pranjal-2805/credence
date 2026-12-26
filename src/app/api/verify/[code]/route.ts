import { NextResponse } from "next/server";
import { getCertificateByCode } from "@/lib/certificates";

/**
 * GET /api/verify/[code] — public certificate lookup as JSON.
 *
 * No login. The verification code is the capability. The response deliberately
 * contains only what a verifier needs: holder name, event, date/venue, issue
 * date and valid/revoked. It never includes email, phone, roll number, ticket
 * code, token or registration id.
 *
 *   200 { found: true, valid, status, verificationCode, participantName,
 *         event: { name, slug, startsAt, venue }, issuedAt, pdfPath }
 *   404 { found: false, error }  — unknown or malformed code (same answer)
 */

const NO_STORE = { "Cache-Control": "no-store" };

export async function GET(_request: Request, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const certificate = await getCertificateByCode(code);

  if (!certificate) {
    return NextResponse.json(
      { found: false, error: "Certificate not found." },
      { status: 404, headers: NO_STORE },
    );
  }

  return NextResponse.json(
    {
      found: true,
      valid: certificate.status === "valid",
      status: certificate.status,
      verificationCode: certificate.verificationCode,
      participantName: certificate.participantName,
      event: {
        name: certificate.eventName,
        slug: certificate.eventSlug,
        startsAt: certificate.startsAt.toISOString(),
        venue: certificate.venue,
      },
      issuedAt: certificate.issuedAt.toISOString(),
      pdfPath: `/api/certificates/${certificate.verificationCode}/pdf`,
    },
    { status: 200, headers: NO_STORE },
  );
}
