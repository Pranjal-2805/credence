import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import nodemailer from "nodemailer";
import { formatEventDateTime } from "@/lib/datetime";

/**
 * Emails — ticket delivery (M2) and, later, certificates (M4).
 *
 * How a send works, in order:
 *   1. If DEV_OUTBOX=1, write the email as a self-contained .html file under
 *      scripts/outbox/ (QR inlined as a data URL). That file opens in any
 *      browser with no internet, so the demo never depends on the network.
 *   2. If SMTP is configured (Brevo: host / port / user / pass), send the same
 *      email with the QR attached as an inline PNG. Real SMTP delivery is
 *      best-effort: if it fails, the participant still has the ticket on
 *      screen and the organizer sees the delivery status.
 *
 * Secrets (SMTP_PASS) are read from the environment here and never logged or
 * placed in the email file.
 */

export type EmailDeliveryStatus = "sent" | "outbox" | "failed" | "skipped";

type SmtpConfig = {
  host: string;
  port: number;
  user: string;
  pass: string;
};

function smtpConfig(): SmtpConfig | null {
  const host = process.env.SMTP_HOST?.trim();
  const port = Number(process.env.SMTP_PORT?.trim() ?? "");
  const user = process.env.SMTP_USER?.trim();
  const pass = process.env.SMTP_PASS?.trim();

  if (!host || !port || !user || !pass) return null;
  return { host, port, user, pass };
}

function devOutboxEnabled(): boolean {
  return process.env.DEV_OUTBOX === "1";
}

/** Escape user-supplied text before it goes into an HTML email. */
function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

type TicketEmailContent = {
  participantName: string;
  eventName: string;
  startsAt: Date;
  venue: string;
  ticketCode: string;
  ticketUrl: string;
  /** "cid:ticket-qr" for SMTP, or a data URL for the dev outbox file. */
  qrSrc: string;
};

function buildTicketEmailText(content: TicketEmailContent): string {
  return [
    `You're registered for ${content.eventName}.`,
    "",
    `Name: ${content.participantName}`,
    `Ticket code: ${content.ticketCode}`,
    `When: ${formatEventDateTime(content.startsAt)}`,
    `Venue: ${content.venue || "To be announced"}`,
    "",
    `Open your ticket (with the QR code): ${content.ticketUrl}`,
    "",
    "Show the QR at the door. Each ticket can be checked in only once.",
    "Do not forward this email to anyone — the QR is your entry pass.",
  ].join("\n");
}

function buildTicketEmailHtml(content: TicketEmailContent): string {
  const eventName = escapeHtml(content.eventName);
  const participantName = escapeHtml(content.participantName);
  const venue = escapeHtml(content.venue || "To be announced");
  const ticketCode = escapeHtml(content.ticketCode);
  const ticketUrl = escapeHtml(content.ticketUrl);
  const when = escapeHtml(formatEventDateTime(content.startsAt));

  return `<!doctype html>
<html lang="en">
  <body style="margin:0;padding:0;background:#f4f4f5;font-family:Segoe UI,Arial,sans-serif;color:#0f172a;">
    <div style="display:none;font-size:1px;color:#f4f4f5;">Your ticket for ${eventName}</div>
    <div style="max-width:560px;margin:0 auto;padding:24px 16px;">
      <div style="background:#0f172a;color:#ffffff;border-radius:12px 12px 0 0;padding:18px 24px;">
        <div style="font-size:12px;letter-spacing:2px;font-weight:700;opacity:.85;">CREDENCE</div>
        <div style="font-size:18px;font-weight:700;margin-top:4px;">Your ticket — ${eventName}</div>
      </div>
      <div style="background:#ffffff;border:1px solid #e4e4e7;border-top:0;border-radius:0 0 12px 12px;padding:24px;">
        <p style="margin:0 0 16px;font-size:15px;line-height:1.5;">
          Hi ${participantName}, you&rsquo;re registered for <strong>${eventName}</strong>.
          Show this QR code at the door.
        </p>
        <div style="text-align:center;margin:0 0 16px;">
          <img src="${content.qrSrc}" width="236" height="236" alt="Ticket QR code ${ticketCode}"
               style="display:inline-block;border:1px solid #e4e4e7;border-radius:8px;background:#ffffff;" />
          <div style="font-family:Consolas,'Courier New',monospace;font-size:18px;font-weight:700;letter-spacing:2px;margin-top:10px;">
            ${ticketCode}
          </div>
          <div style="font-size:12px;color:#71717a;margin-top:4px;">Manual code (fallback if the camera cannot scan)</div>
        </div>
        <table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;font-size:14px;border-top:1px solid #e4e4e7;padding-top:12px;">
          <tr>
            <td style="padding:6px 0;color:#71717a;width:90px;">When</td>
            <td style="padding:6px 0;font-weight:600;">${when}</td>
          </tr>
          <tr>
            <td style="padding:6px 0;color:#71717a;">Venue</td>
            <td style="padding:6px 0;font-weight:600;">${venue}</td>
          </tr>
        </table>
        <p style="margin:18px 0 0;text-align:center;">
          <a href="${ticketUrl}" style="display:inline-block;background:#0f172a;color:#ffffff;text-decoration:none;font-weight:600;font-size:14px;border-radius:8px;padding:10px 18px;">
            Open your ticket online
          </a>
        </p>
        <p style="margin:18px 0 0;font-size:12px;color:#71717a;line-height:1.6;border-top:1px solid #e4e4e7;padding-top:12px;">
          Each ticket can be checked in only once. The QR contains a random token, not your personal details.
          Don&rsquo;t forward this email — the QR is your entry pass.
        </p>
      </div>
      <p style="text-align:center;font-size:11px;color:#a1a1aa;margin:14px 0 0;">
        Credence — event check-in and certificate verification
      </p>
    </div>
  </body>
</html>`;
}

function safeFilenamePart(value: string): string {
  return value.replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48) || "email";
}

export type TicketEmailInput = {
  to: string;
  participantName: string;
  eventName: string;
  startsAt: Date;
  venue: string;
  ticketCode: string;
  /** Full URL of the on-screen ticket page. */
  ticketUrl: string;
  /** PNG bytes of the ticket QR (already generated from the raw token). */
  qrPng: Buffer;
};

/**
 * Sends the ticket email. Resolves with how it was delivered; it never throws,
 * because a failed email must not undo a successful registration.
 *
 *   "sent"    → SMTP accepted the message
 *   "outbox"  → saved under scripts/outbox/ (SMTP missing or failed)
 *   "failed"  → SMTP was configured but failed and no outbox was written
 *   "skipped" → nothing configured (no SMTP, DEV_OUTBOX off)
 */
export async function sendTicketEmail(input: TicketEmailInput): Promise<EmailDeliveryStatus> {
  const config = smtpConfig();
  const outbox = devOutboxEnabled();

  if (!config && !outbox) {
    console.warn("[email] SMTP is not configured and DEV_OUTBOX is off — ticket email skipped.");
    return "skipped";
  }

  const content: TicketEmailContent = {
    participantName: input.participantName,
    eventName: input.eventName,
    startsAt: input.startsAt,
    venue: input.venue,
    ticketCode: input.ticketCode,
    ticketUrl: input.ticketUrl,
    qrSrc: "cid:ticket-qr",
  };

  const subject = `Your ticket for ${input.eventName.replace(/[\r\n]+/g, " ")}`;
  const text = buildTicketEmailText(content);

  let outboxSaved = false;

  if (outbox) {
    try {
      const qrDataUrl = `data:image/png;base64,${input.qrPng.toString("base64")}`;
      const previewHtml = buildTicketEmailHtml({ ...content, qrSrc: qrDataUrl });
      const banner = `<div style="background:#fef3c7;color:#78350f;font-family:Segoe UI,Arial,sans-serif;font-size:12px;padding:10px 16px;text-align:center;">Dev outbox copy (not sent over the network) &middot; To: ${escapeHtml(input.to)} &middot; Subject: ${escapeHtml(subject)}</div>`;
      const fileHtml = previewHtml.replace(/<body([^>]*)>/, `<body$1>${banner}`);

      const outboxDir = path.join(process.cwd(), "scripts", "outbox");
      await mkdir(outboxDir, { recursive: true });

      const stamp = new Date().toISOString().replace(/[:.]/g, "-");
      const fileName = `${stamp}-ticket-${safeFilenamePart(input.to.split("@")[0] ?? "participant")}.html`;
      await writeFile(path.join(outboxDir, fileName), fileHtml, "utf8");
      outboxSaved = true;
      console.info(`[email] Ticket for ${input.to} saved to scripts/outbox/${fileName}`);
    } catch (error) {
      console.error("[email] Could not write the dev outbox file:", error);
    }
  }

  if (!config) {
    return outboxSaved ? "outbox" : "failed";
  }

  try {
    const transporter = nodemailer.createTransport({
      host: config.host,
      port: config.port,
      secure: config.port === 465,
      auth: { user: config.user, pass: config.pass },
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 15_000,
    });

    await transporter.sendMail({
      from: process.env.MAIL_FROM?.trim() || "Credence <no-reply@credence.local>",
      to: input.to,
      subject,
      text,
      html: buildTicketEmailHtml(content),
      attachments: [
        {
          filename: `${input.ticketCode}.png`,
          content: input.qrPng,
          cid: "ticket-qr",
        },
      ],
    });

    return "sent";
  } catch (error) {
    console.error(`[email] SMTP send to ${input.to} failed:`, error);
    return outboxSaved ? "outbox" : "failed";
  }
}
