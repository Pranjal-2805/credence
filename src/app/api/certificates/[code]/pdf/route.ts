import { NextResponse } from "next/server";
import { buildCertificatePdf, certificateVerifyUrl, getCertificateByCode } from "@/lib/certificates";
import { baseUrlFor } from "@/lib/ticket-delivery";
import { certificateCodeSchema } from "@/lib/validation";

/**
 * GET /api/certificates/[code]/pdf — the certificate PDF, drawn on demand.
 *
 * Public: the 22-character verification code in the URL is the capability
 * (exactly like the /verify/<code> page it points to). No PDF is stored, so
 * the file always reflects the current attendee name, event details and
 * revocation status. A revoked certificate is still returned, but pdf-lib
 * stamps it with a REVOKED ribbon and watermark. Add ?download=1 to get an
 * attachment instead of opening it in the browser tab.
 */

export async function GET(request: Request, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;

  if (!certificateCodeSchema.safeParse(code).success) {
    return NextResponse.json({ error: "Certificate not found." }, { status: 404 });
  }

  const certificate = await getCertificateByCode(code);
  if (!certificate) {
    return NextResponse.json({ error: "Certificate not found." }, { status: 404 });
  }

  try {
    const verifyUrl = certificateVerifyUrl(baseUrlFor(request), certificate.verificationCode);
    const pdfBytes = await buildCertificatePdf({
      participantName: certificate.participantName,
      eventName: certificate.eventName,
      startsAt: certificate.startsAt,
      venue: certificate.venue,
      verificationCode: certificate.verificationCode,
      verifyUrl,
      issuedAt: certificate.issuedAt,
      status: certificate.status,
    });

    const wantsDownload = new URL(request.url).searchParams.get("download") === "1";
    const disposition = wantsDownload ? "attachment" : "inline";

    return new NextResponse(Buffer.from(pdfBytes), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `${disposition}; filename="credence-certificate-${certificate.verificationCode}.pdf"`,
        "Content-Length": String(pdfBytes.byteLength),
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    console.error("[certificate-pdf] Could not draw the certificate:", error);
    return NextResponse.json(
      { error: "Could not create the certificate PDF right now. Please try again." },
      { status: 500 },
    );
  }
}
