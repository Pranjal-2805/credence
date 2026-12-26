"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";

/**
 * "Generate certificates" button (organizer, closed events only).
 *
 * Calls POST /api/events/[id]/certificates, then asks the server component to
 * re-render via router.refresh() so the tables come from the database rather
 * than from local guesses. The client is safe to click repeatedly: the API is
 * idempotent and reports how many were newly created, skipped, and emailed.
 */

type GenerateResponse = {
  ok?: boolean;
  eligible?: number;
  generated?: number;
  skipped?: number;
  emails?: { sent: number; outbox: number; failed: number; skipped: number };
  error?: string;
};

type Result = {
  text: string;
  hasProblems: boolean;
};

function describeResult(data: GenerateResponse): Result {
  const eligible = data.eligible ?? 0;
  const generated = data.generated ?? 0;
  const skipped = data.skipped ?? 0;
  const emails = data.emails ?? { sent: 0, outbox: 0, failed: 0, skipped: 0 };

  if (generated === 0) {
    return {
      text:
        eligible === 0
          ? "No checked-in attendees, so there was nothing to issue."
          : `No new certificates created — all ${eligible} checked-in attendee${eligible === 1 ? " already has" : "s already have"} a certificate.`,
      hasProblems: false,
    };
  }

  const emailParts: string[] = [];
  if (emails.sent > 0) emailParts.push(`${emails.sent} sent`);
  if (emails.outbox > 0) emailParts.push(`${emails.outbox} saved to the dev outbox`);
  if (emails.failed > 0) emailParts.push(`${emails.failed} failed — use Resend in the table`);
  if (emails.skipped > 0) emailParts.push(`${emails.skipped} not sent (email not configured)`);

  const skippedText =
    skipped > 0
      ? ` ${skipped} already-issued certificate${skipped === 1 ? " was" : "s were"} skipped.`
      : "";
  const emailText = emailParts.length > 0 ? ` Emails: ${emailParts.join(" · ")}.` : "";

  return {
    text: `Generated ${generated} new certificate${generated === 1 ? "" : "s"}.${skippedText}${emailText}`,
    hasProblems: emails.failed > 0 || emails.skipped > 0,
  };
}

export function GenerateCertificatesButton({ eventId }: { eventId: string }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);

  async function generate() {
    setPending(true);
    setError(null);
    setResult(null);

    try {
      const response = await fetch(`/api/events/${eventId}/certificates`, { method: "POST" });
      const data = (await response.json().catch(() => ({}))) as GenerateResponse;

      if (!response.ok) {
        setError(data.error ?? "Could not generate certificates. Please try again.");
        return;
      }

      setResult(describeResult(data));
      router.refresh();
    } catch {
      setError("Network error — check your connection and try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="space-y-3">
      <Button type="button" onClick={generate} disabled={pending}>
        {pending ? "Generating certificates…" : "Generate certificates"}
      </Button>

      {error ? (
        <p
          role="alert"
          className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
        >
          {error}
        </p>
      ) : null}

      {result ? (
        <p
          role="status"
          className={`rounded-md border px-3 py-2 text-sm ${
            result.hasProblems
              ? "border-amber-300 bg-amber-50 text-amber-900"
              : "border-emerald-300 bg-emerald-50 text-emerald-900"
          }`}
        >
          {result.text}
        </p>
      ) : null}
    </div>
  );
}
