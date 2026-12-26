import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { certificates } from "@/db/schema";
import { requireApiRole } from "@/lib/api";
import { certificateCodeSchema, certificateStatusUpdateSchema } from "@/lib/validation";

/**
 * PATCH /api/certificates/[code] — revoke or restore one certificate.
 *
 * Organizer only. Body: { status: "valid" | "revoked" }.
 *
 * Nothing is deleted: the row stays so the public verification page can
 * explain that the certificate was revoked. A revoked certificate's PDF is
 * still drawn on demand, but carries a clear REVOKED ribbon and watermark.
 * Restoring sets the status back to valid, which is handy if an organizer
 * revoked the wrong row.
 */

export async function PATCH(request: Request, { params }: { params: Promise<{ code: string }> }) {
  const auth = await requireApiRole("organizer");
  if (auth.response) return auth.response;

  const { code } = await params;
  if (!certificateCodeSchema.safeParse(code).success) {
    return NextResponse.json({ error: "Certificate not found." }, { status: 404 });
  }

  const body = await request.json().catch(() => null);
  const parsed = certificateStatusUpdateSchema.safeParse(body);

  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Choose valid or revoked." },
      { status: 400 },
    );
  }

  const { status } = parsed.data;

  try {
    const [updated] = await db
      .update(certificates)
      .set({ status })
      .where(eq(certificates.verificationCode, code))
      .returning({
        verificationCode: certificates.verificationCode,
        status: certificates.status,
      });

    if (!updated) {
      return NextResponse.json({ error: "Certificate not found." }, { status: 404 });
    }

    return NextResponse.json({
      ok: true,
      verificationCode: updated.verificationCode,
      status: updated.status,
      message:
        updated.status === "revoked"
          ? "Certificate revoked. The public verification page now says Revoked."
          : "Certificate restored. The public verification page now says Valid.",
    });
  } catch (error) {
    console.error("[certificates] Could not update certificate status:", error);
    return NextResponse.json(
      { error: "Could not update the certificate right now. Please try again." },
      { status: 500 },
    );
  }
}
