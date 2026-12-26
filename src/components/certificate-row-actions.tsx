"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";

/**
 * Per-certificate actions on the organizer certificates page:
 *   - PDF / Verify open in a new tab;
 *   - Resend email asks the server to redraw and re-send the certificate;
 *   - Revoke (with an inline confirm step) / Restore flip the public status.
 *
 * After a successful change router.refresh() re-reads the rows, so the badges
 * and the stats cards update from the database.
 */

type RowAction = "resend" | "revoke" | "restore";

type ApiResponse = { error?: string; message?: string };

export function CertificateRowActions({
  code,
  status,
  participantName,
}: {
  code: string;
  status: "valid" | "revoked";
  participantName: string;
}) {
  const router = useRouter();
  const [action, setAction] = useState<RowAction | null>(null);
  const [confirmingRevoke, setConfirmingRevoke] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function resend() {
    setAction("resend");
    setError(null);
    setNotice(null);

    try {
      const response = await fetch(`/api/certificates/${code}/resend`, { method: "POST" });
      const data = (await response.json().catch(() => ({}))) as ApiResponse;

      if (!response.ok) {
        setError(data.error ?? "Could not resend the certificate email.");
        return;
      }

      setNotice(data.message ?? "Certificate email sent.");
      router.refresh();
    } catch {
      setError("Network error — check your connection and try again.");
    } finally {
      setAction(null);
    }
  }

  async function changeStatus(next: "valid" | "revoked") {
    setAction(next === "revoked" ? "revoke" : "restore");
    setError(null);
    setNotice(null);

    try {
      const response = await fetch(`/api/certificates/${code}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: next }),
      });
      const data = (await response.json().catch(() => ({}))) as ApiResponse;

      if (!response.ok) {
        setError(data.error ?? "Could not update the certificate status.");
        return;
      }

      setConfirmingRevoke(false);
      setNotice(
        data.message ??
          (next === "revoked" ? "Certificate revoked." : "Certificate restored."),
      );
      router.refresh();
    } catch {
      setError("Network error — check your connection and try again.");
    } finally {
      setAction(null);
    }
  }

  return (
    <div className="min-w-52 space-y-1.5">
      <div className="flex flex-wrap items-center gap-1.5">
        <Button asChild variant="outline" size="sm">
          <a
            href={`/api/certificates/${code}/pdf`}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`Open certificate PDF for ${participantName} (opens in a new tab)`}
          >
            PDF ↗
          </a>
        </Button>
        <Button asChild variant="ghost" size="sm">
          <a
            href={`/verify/${code}`}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`Open public verification page for ${participantName} (opens in a new tab)`}
          >
            Verify ↗
          </a>
        </Button>

        {status === "valid" ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={resend}
            disabled={action !== null}
            aria-label={`Resend certificate email to ${participantName}`}
          >
            {action === "resend" ? "Sending…" : "Resend email"}
          </Button>
        ) : null}

        {status === "valid" ? (
          confirmingRevoke ? (
            <span className="inline-flex flex-wrap items-center gap-1.5 rounded-md border border-destructive/30 bg-destructive/5 px-2 py-1">
              <span className="text-xs">Revoke this certificate?</span>
              <Button
                type="button"
                variant="destructive"
                size="sm"
                onClick={() => changeStatus("revoked")}
                disabled={action !== null}
              >
                {action === "revoke" ? "Revoking…" : "Yes, revoke"}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setConfirmingRevoke(false)}
                disabled={action !== null}
              >
                Cancel
              </Button>
            </span>
          ) : (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="text-destructive hover:bg-destructive/10 hover:text-destructive"
              onClick={() => {
                setConfirmingRevoke(true);
                setError(null);
                setNotice(null);
              }}
              disabled={action !== null}
              aria-label={`Revoke certificate for ${participantName}`}
            >
              Revoke
            </Button>
          )
        ) : (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => changeStatus("valid")}
            disabled={action !== null}
            aria-label={`Restore certificate for ${participantName}`}
          >
            {action === "restore" ? "Restoring…" : "Restore"}
          </Button>
        )}
      </div>

      {error ? (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p role="status" className="text-xs text-emerald-800">
          {notice}
        </p>
      ) : null}
    </div>
  );
}
