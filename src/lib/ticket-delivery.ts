import { sendTicketEmail, type EmailDeliveryStatus } from "@/lib/email";
import { generateQrPng } from "@/lib/qr";

/**
 * One place that turns a registration's raw ticket token into an email.
 *
 * Used by both POST /api/events/[id]/register (new registration) and
 * POST /api/events/[id]/resend-ticket (lost email). The raw token exists only
 * for the duration of this request: it goes into the ticket URL and the QR
 * image, and the database keeps just its SHA-256 hash.
 */

export function ticketPathFor(slug: string, token: string): string {
  return `/e/${slug}/ticket/${token}`;
}

/** Absolute site URL for links inside emails. PUBLIC_BASE_URL wins in production. */
export function baseUrlFor(request: Request): string {
  const configured = process.env.PUBLIC_BASE_URL?.trim().replace(/\/+$/, "");
  if (configured) return configured;
  return new URL(request.url).origin;
}

export type TicketDeliveryInput = {
  to: string;
  participantName: string;
  eventName: string;
  startsAt: Date;
  venue: string;
  ticketCode: string;
  slug: string;
  token: string;
  request: Request;
};

/** Delivery never throws: a failed email must not undo a saved registration. */
export async function deliverTicketEmail(input: TicketDeliveryInput): Promise<EmailDeliveryStatus> {
  const ticketUrl = `${baseUrlFor(input.request)}${ticketPathFor(input.slug, input.token)}`;

  try {
    // The QR encodes the raw random token only — no name, email or phone.
    const qrPng = await generateQrPng(input.token);
    return await sendTicketEmail({
      to: input.to,
      participantName: input.participantName,
      eventName: input.eventName,
      startsAt: input.startsAt,
      venue: input.venue,
      ticketCode: input.ticketCode,
      ticketUrl,
      qrPng,
    });
  } catch (error) {
    console.error("[ticket] Could not prepare or send the ticket email:", error);
    return "failed";
  }
}
