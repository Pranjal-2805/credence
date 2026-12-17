"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";

/**
 * Publish / close buttons for the organizer event page.
 *
 * A client component because it needs state: a pending spinner, an inline
 * "are you sure?" step before closing (closing is permanent), and an error
 * message. After the API call succeeds we call router.refresh(), which asks the
 * server to re-render the page — the status badge and available buttons update
 * from the database, not from local guesses.
 */
export function EventActions({
  eventId,
  status,
}: {
  eventId: string;
  status: "draft" | "published" | "closed";
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [confirmingClose, setConfirmingClose] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function changeStatus(action: "publish" | "close") {
    setPending(true);
    setError(null);

    try {
      const response = await fetch(`/api/events/${eventId}/status`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const data = (await response.json().catch(() => ({}))) as { error?: string };

      if (!response.ok) {
        setError(data.error ?? "Could not update the event status.");
        return;
      }

      setConfirmingClose(false);
      router.refresh();
    } catch {
      setError("Network error — is the dev server running?");
    } finally {
      setPending(false);
    }
  }

  const errorMessage = error ? (
    <p
      role="alert"
      className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
    >
      {error}
    </p>
  ) : null;

  if (status === "draft") {
    return (
      <div className="space-y-2">
        <Button type="button" onClick={() => changeStatus("publish")} disabled={pending}>
          {pending ? "Publishing…" : "Publish event"}
        </Button>
        {errorMessage}
      </div>
    );
  }

  if (status === "published") {
    return (
      <div className="space-y-2">
        {confirmingClose ? (
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2">
            <span className="text-sm">
              Close this event? Registration stops and details become read-only.
            </span>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              onClick={() => changeStatus("close")}
              disabled={pending}
            >
              {pending ? "Closing…" : "Yes, close event"}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setConfirmingClose(false)}
              disabled={pending}
            >
              Cancel
            </Button>
          </div>
        ) : (
          <Button type="button" variant="outline" onClick={() => setConfirmingClose(true)}>
            Close event
          </Button>
        )}
        {errorMessage}
      </div>
    );
  }

  // Closed events have no further status actions.
  return null;
}
