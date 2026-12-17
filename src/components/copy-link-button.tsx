"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";

/**
 * Copies the full public URL (e.g. http://localhost:3000/e/techfest-2027) to
 * the clipboard. It is a client component only because the clipboard API lives
 * in the browser; the slug itself is passed in from the server page.
 */
export function CopyLinkButton({ slug }: { slug: string }) {
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);

  async function copy() {
    const url = `${window.location.origin}/e/${slug}`;

    try {
      await navigator.clipboard.writeText(url);
      setFailed(false);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setFailed(true);
    }
  }

  return (
    <div className="space-y-1">
      <Button type="button" variant="outline" size="sm" onClick={copy}>
        {copied ? "Copied!" : "Copy public link"}
      </Button>
      {failed ? (
        <p role="alert" className="text-xs text-destructive">
          Couldn&apos;t copy automatically — select the link above instead.
        </p>
      ) : null}
    </div>
  );
}
