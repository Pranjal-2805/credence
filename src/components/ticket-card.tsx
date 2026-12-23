import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatEventDateTime } from "@/lib/datetime";

/**
 * The ticket itself: a QR code, the human fallback code, and the event details.
 *
 * A plain presentational component (no state, no browser APIs), so the server
 * renders it straight into HTML. The QR encodes the raw ticket token only —
 * no name, email or phone number travels in the image.
 */

export type TicketCardProps = {
  participantName: string;
  participantType: "student" | "external";
  eventName: string;
  startsAt: Date;
  venue: string;
  ticketCode: string;
  /** PNG data URL of the QR code generated from the raw token. */
  qrDataUrl: string;
};

export function TicketCard({
  participantName,
  participantType,
  eventName,
  startsAt,
  venue,
  ticketCode,
  qrDataUrl,
}: TicketCardProps) {
  const typeLabel = participantType === "student" ? "Student" : "External participant";

  return (
    <div className="overflow-hidden rounded-xl bg-card text-sm text-card-foreground ring-1 ring-foreground/10">
      <div className="border-b bg-muted/40 px-6 py-4 text-center">
        <Badge variant="secondary">{typeLabel}</Badge>
        <p className="mt-2 text-lg font-semibold">{participantName}</p>
        <p className="text-xs text-muted-foreground">{eventName}</p>
      </div>

      <div className="space-y-4 px-6 py-6 text-center">
        <div className="mx-auto w-fit rounded-xl border bg-white p-3">
          {/* Inline PNG data URL — next/image adds nothing here. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={qrDataUrl}
            width={240}
            height={240}
            alt={`QR code for ticket ${ticketCode}`}
            className="size-60"
          />
        </div>

        <div>
          <p className="font-mono text-lg font-semibold tracking-[0.16em]">{ticketCode}</p>
          <p className="mt-1 text-xs text-muted-foreground">
            Manual code — fallback if the camera cannot scan the QR
          </p>
        </div>

        <Button asChild variant="outline" size="sm">
          <a href={qrDataUrl} download={`credence-ticket-${ticketCode}.png`}>
            Download QR image
          </a>
        </Button>
      </div>

      <dl className="grid gap-3 border-t bg-muted/20 px-6 py-4 sm:grid-cols-2">
        <div>
          <dt className="text-xs text-muted-foreground">When</dt>
          <dd className="mt-0.5 font-medium">{formatEventDateTime(startsAt)}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Venue</dt>
          <dd className="mt-0.5 font-medium">{venue || "To be announced"}</dd>
        </div>
      </dl>
    </div>
  );
}
