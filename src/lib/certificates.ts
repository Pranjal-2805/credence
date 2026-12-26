import { randomBytes } from "node:crypto";
import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { PDFDocument, StandardFonts, degrees, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { db } from "@/db";
import { certificates, checkIns, events, registrations } from "@/db/schema";
import { formatEventDate } from "@/lib/datetime";
import { generateQrPng } from "@/lib/qr";
import { certificateCodeSchema } from "@/lib/validation";

/**
 * Certificates (M4) — codes, database operations, and the PDF drawn on demand.
 *
 * The three rules that matter:
 *   1. A certificate exists only for a registration that has a check-in row,
 *      and only after its event is closed. The INSERT ... SELECT below checks
 *      both conditions inside the same statement that creates the row.
 *   2. One certificate per attendee: UNIQUE(certificates.registration_id).
 *      Generation uses ON CONFLICT (registration_id) DO NOTHING, so running
 *      "Generate certificates" twice (or in two tabs at once) never creates
 *      duplicates or re-issues a new verification code.
 *   3. No PDF is ever stored. The PDF is drawn from the current database row
 *      every time it is downloaded, so a revoked certificate immediately shows
 *      as revoked.
 *
 * The verification code (16 random bytes, base64url = 22 characters) is the
 * public capability in the URL /verify/<code>. It is not derived from a name
 * or a row number, so it cannot be guessed.
 */

export type CertificateStatus = "valid" | "revoked";

export type CertificateStats = {
  /** Checked-in attendees — the only people eligible for a certificate. */
  eligible: number;
  issued: number;
  valid: number;
  revoked: number;
  pending: number;
};

/** The public shape of a certificate. Deliberately no email, phone or roll number. */
export type VerifiedCertificate = {
  verificationCode: string;
  status: CertificateStatus;
  issuedAt: Date;
  participantName: string;
  participantType: "student" | "external";
  eventId: string;
  eventName: string;
  eventSlug: string;
  startsAt: Date;
  venue: string;
};

/** Organizer-only shape used by the resend endpoint (includes the recipient email). */
export type CertificateRecipient = VerifiedCertificate & { email: string };

/** 16 random bytes in base64url -> exactly 22 URL-safe characters. */
export function generateVerificationCode(): string {
  return randomBytes(16).toString("base64url");
}

/** Absolute URL encoded in the certificate's QR code. */
export function certificateVerifyUrl(baseUrl: string, code: string): string {
  return `${baseUrl.replace(/\/+$/, "")}/verify/${code}`;
}

const publicCertificateColumns = {
  verificationCode: certificates.verificationCode,
  status: certificates.status,
  issuedAt: certificates.issuedAt,
  participantName: registrations.name,
  participantType: registrations.participantType,
  eventId: events.id,
  eventName: events.name,
  eventSlug: events.slug,
  startsAt: events.startsAt,
  venue: events.venue,
};

function publicCertificateQuery() {
  return db
    .select(publicCertificateColumns)
    .from(certificates)
    .innerJoin(registrations, eq(certificates.registrationId, registrations.id))
    .innerJoin(events, eq(registrations.eventId, events.id));
}

/** Public lookup by verification code. Returns null for bad shapes and unknown codes alike. */
export async function getCertificateByCode(code: string): Promise<VerifiedCertificate | null> {
  if (!certificateCodeSchema.safeParse(code).success) return null;

  const [row] = await publicCertificateQuery()
    .where(eq(certificates.verificationCode, code))
    .limit(1);

  return row ?? null;
}

/** Organizer lookup that also returns the recipient's email for re-sending. */
export async function getCertificateRecipient(
  code: string,
): Promise<CertificateRecipient | null> {
  if (!certificateCodeSchema.safeParse(code).success) return null;

  const [row] = await db
    .select({ ...publicCertificateColumns, email: registrations.email })
    .from(certificates)
    .innerJoin(registrations, eq(certificates.registrationId, registrations.id))
    .innerJoin(events, eq(registrations.eventId, events.id))
    .where(eq(certificates.verificationCode, code))
    .limit(1);

  return row ?? null;
}

/** Counts for the organizer certificates page, all computed by Postgres. */
export async function getCertificateStats(eventId: string): Promise<CertificateStats> {
  const result = await db.execute(sql`
    SELECT
      (SELECT count(*)::int FROM check_ins
        WHERE event_id = CAST(${eventId} AS uuid)) AS eligible,
      (SELECT count(*)::int FROM certificates c
        JOIN registrations r ON r.id = c.registration_id
        WHERE r.event_id = CAST(${eventId} AS uuid)) AS issued,
      (SELECT count(*)::int FROM certificates c
        JOIN registrations r ON r.id = c.registration_id
        WHERE r.event_id = CAST(${eventId} AS uuid)
          AND c.status = 'valid') AS valid,
      (SELECT count(*)::int FROM certificates c
        JOIN registrations r ON r.id = c.registration_id
        WHERE r.event_id = CAST(${eventId} AS uuid)
          AND c.status = 'revoked') AS revoked
  `);

  const row = (result.rows[0] ?? {}) as Record<string, unknown>;
  const eligible = Number(row.eligible ?? 0);
  const issued = Number(row.issued ?? 0);

  return {
    eligible,
    issued,
    valid: Number(row.valid ?? 0),
    revoked: Number(row.revoked ?? 0),
    pending: Math.max(0, eligible - issued),
  };
}

export type CertificateCandidate = {
  registrationId: string;
  name: string;
  email: string;
  participantType: "student" | "external";
  ticketCode: string;
};

/**
 * Checked-in attendees who do not have a certificate yet. The actual
 * eligibility check still happens inside insertCertificateIfEligible().
 */
export async function listCertificateCandidates(eventId: string): Promise<CertificateCandidate[]> {
  const rows = await db
    .select({
      registrationId: registrations.id,
      name: registrations.name,
      email: registrations.email,
      participantType: registrations.participantType,
      ticketCode: registrations.ticketCode,
    })
    .from(registrations)
    .innerJoin(checkIns, eq(checkIns.registrationId, registrations.id))
    .leftJoin(certificates, eq(certificates.registrationId, registrations.id))
    .where(and(eq(registrations.eventId, eventId), isNull(certificates.id)))
    .orderBy(asc(registrations.name));

  return rows;
}

export type InsertedCertificate = {
  registrationId: string;
  verificationCode: string;
  status: CertificateStatus;
  issuedAt: Date;
};

/** Neon's HTTP driver returns timestamptz values as strings such as "2027-02-14 04:12:00+00". */
function toDate(value: unknown): Date {
  if (value instanceof Date) return value;

  if (typeof value === "string") {
    const withT = value.includes("T") ? value : value.replace(" ", "T");
    const withZone = /[+-]\d{2}$/.test(withT) ? `${withT}:00` : withT;
    const parsed = new Date(withZone);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }

  return new Date();
}

/**
 * THE atomic certificate insert. One statement checks all three rules at once:
 *   - the registration belongs to this event,
 *   - the event is closed,
 *   - the registration has a check-in row.
 * ON CONFLICT (registration_id) DO NOTHING makes a second run a no-op.
 * A row is returned only when this call actually created the certificate.
 *
 * A verification-code collision raises a UNIQUE error instead of being
 * swallowed (the conflict target is only registration_id), so callers retry
 * with a fresh code.
 */
export async function insertCertificateIfEligible(
  eventId: string,
  registrationId: string,
  verificationCode: string,
): Promise<InsertedCertificate | null> {
  const result = await db.execute(sql`
    WITH inserted AS (
      INSERT INTO certificates (registration_id, verification_code)
      SELECT r.id, ${verificationCode}
      FROM registrations r
      JOIN check_ins c ON c.registration_id = r.id
      JOIN events e ON e.id = r.event_id
      WHERE r.id = CAST(${registrationId} AS uuid)
        AND r.event_id = CAST(${eventId} AS uuid)
        AND e.status = 'closed'
      ON CONFLICT (registration_id) DO NOTHING
      RETURNING registration_id, verification_code, status, issued_at
    )
    SELECT registration_id, verification_code, status, issued_at FROM inserted
  `);

  const row = result.rows[0] as
    | {
        registration_id: string;
        verification_code: string;
        status: string;
        issued_at: unknown;
      }
    | undefined;

  if (!row) return null;

  return {
    registrationId: row.registration_id,
    verificationCode: row.verification_code,
    status: row.status === "revoked" ? "revoked" : "valid",
    issuedAt: toDate(row.issued_at),
  };
}

// ---------------------------------------------------------------------------
// PDF layout (pdf-lib). A4 landscape, drawn from scratch on every download.
// ---------------------------------------------------------------------------

const PAGE_WIDTH = 841.89;
const PAGE_HEIGHT = 595.28;

const COLORS = {
  paper: rgb(0.992, 0.984, 0.965),
  white: rgb(1, 1, 1),
  ink: rgb(0.075, 0.1, 0.18),
  muted: rgb(0.36, 0.39, 0.45),
  gold: rgb(0.72, 0.55, 0.25),
  goldDark: rgb(0.55, 0.4, 0.14),
  border: rgb(0.84, 0.81, 0.74),
  revoked: rgb(0.72, 0.12, 0.14),
};

/**
 * Standard PDF fonts only cover WinAnsi characters. Replace typographic
 * punctuation with safe equivalents and anything else (emoji, scripts the
 * font cannot draw) with "?", so a name can never crash PDF generation.
 */
const PDF_REPLACEMENTS: Record<string, string> = {
  "\u2018": "'",
  "\u2019": "'",
  "\u201C": '"',
  "\u201D": '"',
  "\u2013": "-",
  "\u2014": "-",
  "\u2026": "...",
  "\u2022": "-",
  "\u00A0": " ",
  "\u20B9": "Rs.",
};

function pdfSafeText(value: string): string {
  const normalized = value.normalize("NFC").replace(/\s+/g, " ").trim();
  let output = "";

  for (const char of normalized) {
    const replacement = PDF_REPLACEMENTS[char];
    if (replacement !== undefined) {
      output += replacement;
      continue;
    }

    const codePoint = char.codePointAt(0) ?? 0;
    if ((codePoint >= 0x20 && codePoint <= 0x7e) || (codePoint >= 0xa0 && codePoint <= 0xff)) {
      output += char;
    } else {
      output += "?";
    }
  }

  return output.replace(/\?+/g, "?").trim();
}

/** Word-wrap text to a width, breaking a single over-long word if needed. */
function wrapText(
  text: string,
  font: PDFFont,
  size: number,
  maxWidth: number,
  maxLines = Number.POSITIVE_INFINITY,
): string[] {
  const words = text.split(" ").filter(Boolean);
  const lines: string[] = [];
  let current = "";

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;

    if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
      current = candidate;
      continue;
    }

    if (current) {
      lines.push(current);
      current = "";
    }

    if (font.widthOfTextAtSize(word, size) <= maxWidth) {
      current = word;
      continue;
    }

    let chunk = "";
    for (const char of word) {
      const next = chunk + char;
      if (chunk && font.widthOfTextAtSize(next, size) > maxWidth) {
        lines.push(chunk);
        chunk = char;
      } else {
        chunk = next;
      }
    }
    current = chunk;
  }

  if (current) lines.push(current);
  if (lines.length === 0) lines.push("");

  if (Number.isFinite(maxLines) && lines.length > maxLines) {
    const kept = lines.slice(0, maxLines);
    let last = kept[maxLines - 1] ?? "";
    while (last.length > 1 && font.widthOfTextAtSize(`${last}...`, size) > maxWidth) {
      last = last.slice(0, -1);
    }
    kept[maxLines - 1] = `${last.trimEnd()}...`;
    return kept;
  }

  return lines;
}

/** Shrink a font until the wrapped text fits in the allowed number of lines. */
function fitWrapped(
  text: string,
  font: PDFFont,
  maxWidth: number,
  maxLines: number,
  startSize: number,
  minSize: number,
): { size: number; lines: string[] } {
  for (let size = startSize; size >= minSize; size -= 1) {
    const lines = wrapText(text, font, size, maxWidth);
    if (lines.length <= maxLines) return { size, lines };
  }

  return { size: minSize, lines: wrapText(text, font, minSize, maxWidth, maxLines) };
}

function drawCenteredLine(
  page: PDFPage,
  text: string,
  y: number,
  font: PDFFont,
  size: number,
  color: ReturnType<typeof rgb>,
): void {
  const width = font.widthOfTextAtSize(text, size);
  page.drawText(text, { x: (PAGE_WIDTH - width) / 2, y, size, font, color });
}

export type CertificatePdfInput = {
  participantName: string;
  eventName: string;
  startsAt: Date;
  venue: string;
  verificationCode: string;
  verifyUrl: string;
  issuedAt: Date;
  status: CertificateStatus;
};

/**
 * Draw the certificate PDF. `verifyUrl` becomes the QR payload and the printed
 * link; the current status adds a clear REVOKED ribbon and watermark.
 */
export async function buildCertificatePdf(input: CertificatePdfInput): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`Certificate of participation - ${pdfSafeText(input.eventName)}`);
  pdf.setAuthor("Credence");
  pdf.setSubject("Certificate of participation");
  pdf.setCreator("Credence");

  const page = pdf.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
  const helvetica = await pdf.embedFont(StandardFonts.Helvetica);
  const helveticaBold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const timesBold = await pdf.embedFont(StandardFonts.TimesRomanBold);
  const courier = await pdf.embedFont(StandardFonts.Courier);

  // Paper and double border.
  page.drawRectangle({ x: 0, y: 0, width: PAGE_WIDTH, height: PAGE_HEIGHT, color: COLORS.paper });
  page.drawRectangle({
    x: 26,
    y: 26,
    width: PAGE_WIDTH - 52,
    height: PAGE_HEIGHT - 52,
    borderColor: COLORS.gold,
    borderWidth: 2.2,
  });
  page.drawRectangle({
    x: 36,
    y: 36,
    width: PAGE_WIDTH - 72,
    height: PAGE_HEIGHT - 72,
    borderColor: COLORS.ink,
    borderWidth: 0.75,
  });

  // Header.
  drawCenteredLine(page, "C R E D E N C E", PAGE_HEIGHT - 70, helveticaBold, 11, COLORS.goldDark);
  page.drawLine({
    start: { x: PAGE_WIDTH / 2 - 28, y: PAGE_HEIGHT - 82 },
    end: { x: PAGE_WIDTH / 2 + 28, y: PAGE_HEIGHT - 82 },
    thickness: 1,
    color: COLORS.gold,
  });
  drawCenteredLine(
    page,
    "CERTIFICATE OF PARTICIPATION",
    PAGE_HEIGHT - 122,
    timesBold,
    30,
    COLORS.ink,
  );
  drawCenteredLine(page, "This is to certify that", PAGE_HEIGHT - 154, helvetica, 12, COLORS.muted);

  // Participant name — up to two centred lines.
  const nameFit = fitWrapped(
    pdfSafeText(input.participantName) || "Participant",
    timesBold,
    620,
    2,
    42,
    24,
  );
  let y = PAGE_HEIGHT - 200;
  for (const line of nameFit.lines) {
    drawCenteredLine(page, line, y, timesBold, nameFit.size, COLORS.ink);
    y -= nameFit.size * 1.12;
  }

  const underlineY = y - 2;
  page.drawLine({
    start: { x: PAGE_WIDTH / 2 - 190, y: underlineY },
    end: { x: PAGE_WIDTH / 2 + 190, y: underlineY },
    thickness: 0.9,
    color: COLORS.gold,
  });

  y = underlineY - 24;
  drawCenteredLine(page, "has successfully participated in", y, helvetica, 11.5, COLORS.muted);

  // Event name.
  y -= 34;
  const eventFit = fitWrapped(
    pdfSafeText(input.eventName) || "Event",
    timesBold,
    620,
    2,
    25,
    16,
  );
  for (const line of eventFit.lines) {
    drawCenteredLine(page, line, y, timesBold, eventFit.size, COLORS.ink);
    y -= eventFit.size * 1.15;
  }

  // Date and venue. Width is capped so the centred text stays clear of the QR block.
  y -= 4;
  const dateLine = pdfSafeText(`held on ${formatEventDate(input.startsAt)}`);
  const dateFit = fitWrapped(dateLine, helvetica, 430, 1, 11.5, 8.5);
  drawCenteredLine(page, dateFit.lines[0] ?? "", y, helvetica, dateFit.size, COLORS.muted);

  const venue = pdfSafeText(input.venue);
  if (venue) {
    y -= 18;
    const venueFit = fitWrapped(`at ${venue}`, helvetica, 430, 1, 11.5, 8.5);
    drawCenteredLine(page, venueFit.lines[0] ?? "", y, helvetica, venueFit.size, COLORS.muted);
  }

  // Bottom-left: issue date + certificate ID.
  const leftX = 84;
  page.drawText("ISSUED ON", {
    x: leftX,
    y: 128,
    size: 7.5,
    font: helveticaBold,
    color: COLORS.muted,
  });
  page.drawText(pdfSafeText(formatEventDate(input.issuedAt)), {
    x: leftX,
    y: 112,
    size: 10.5,
    font: helvetica,
    color: COLORS.ink,
  });
  page.drawText("CERTIFICATE ID", {
    x: leftX,
    y: 90,
    size: 7.5,
    font: helveticaBold,
    color: COLORS.muted,
  });
  page.drawText(input.verificationCode, {
    x: leftX,
    y: 75,
    size: 9.5,
    font: courier,
    color: COLORS.ink,
  });

  // Bottom-right: QR code pointing to the public verification page.
  const qrPng = await generateQrPng(input.verifyUrl, 420);
  const qrImage = await pdf.embedPng(qrPng);
  const qrSize = 106;
  const qrX = PAGE_WIDTH - 84 - qrSize;
  const qrY = 78;

  page.drawRectangle({
    x: qrX - 5,
    y: qrY - 5,
    width: qrSize + 10,
    height: qrSize + 10,
    color: COLORS.white,
    borderColor: COLORS.border,
    borderWidth: 0.6,
  });
  page.drawImage(qrImage, { x: qrX, y: qrY, width: qrSize, height: qrSize });

  const caption = "Scan to verify";
  const captionWidth = helveticaBold.widthOfTextAtSize(caption, 9);
  page.drawText(caption, {
    x: qrX + (qrSize - captionWidth) / 2,
    y: 61,
    size: 9,
    font: helveticaBold,
    color: COLORS.ink,
  });

  // Printed verification URL along the bottom, shrunk only if unusually long.
  let urlSize = 7.5;
  while (urlSize > 6 && helvetica.widthOfTextAtSize(input.verifyUrl, urlSize) > PAGE_WIDTH - 140) {
    urlSize -= 0.5;
  }
  drawCenteredLine(page, input.verifyUrl, 47, helvetica, urlSize, COLORS.muted);

  // A revoked certificate stays downloadable, but is unmistakably marked.
  if (input.status === "revoked") {
    page.drawText("REVOKED", {
      x: PAGE_WIDTH / 2 - 250,
      y: 255,
      size: 128,
      font: timesBold,
      color: COLORS.revoked,
      opacity: 0.14,
      rotate: degrees(18),
    });

    const ribbonWidth = 184;
    const ribbonHeight = 26;
    const ribbonX = PAGE_WIDTH - 72 - ribbonWidth;
    const ribbonY = PAGE_HEIGHT - 76;
    page.drawRectangle({
      x: ribbonX,
      y: ribbonY,
      width: ribbonWidth,
      height: ribbonHeight,
      color: COLORS.revoked,
    });
    const label = "REVOKED - NOT VALID";
    const labelWidth = helveticaBold.widthOfTextAtSize(label, 10);
    page.drawText(label, {
      x: ribbonX + (ribbonWidth - labelWidth) / 2,
      y: ribbonY + 8,
      size: 10,
      font: helveticaBold,
      color: COLORS.white,
    });
  }

  return pdf.save();
}
