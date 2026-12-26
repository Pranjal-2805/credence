import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

/**
 * Shown with HTTP 404 when /verify/<code> is malformed or does not match any
 * certificate. Kept friendly so a visitor who mistyped a link knows what to do.
 */

export default function CertificateNotFound() {
  return (
    <div className="flex min-h-screen flex-col">
      <header className="border-b">
        <div className="mx-auto flex h-14 w-full max-w-3xl items-center justify-between px-4">
          <Link href="/" className="text-sm font-semibold tracking-tight">
            Credence
          </Link>
          <span className="text-xs text-muted-foreground">Public certificate verification</span>
        </div>
      </header>

      <main className="mx-auto w-full max-w-xl flex-1 space-y-6 px-4 py-10">
        <section
          aria-labelledby="verify-heading"
          className="rounded-xl border bg-muted/40 px-5 py-5"
        >
          <p className="text-xs font-semibold tracking-widest text-muted-foreground uppercase">
            Certificate status
          </p>
          <h1 id="verify-heading" className="mt-1 text-3xl font-semibold tracking-tight">
            Certificate not found
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">
            No certificate matches this verification code, so it cannot be confirmed.
          </p>
        </section>

        <Card>
          <CardHeader>
            <CardTitle>What to check</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm text-muted-foreground">
            <p>
              Make sure the whole link or QR code was scanned — verification codes are 22
              characters long and are case-sensitive.
            </p>
            <p>
              If you were given a certificate and this link does not work, contact the event
              organizer to confirm the certificate was issued.
            </p>
          </CardContent>
        </Card>

        <Button asChild variant="outline">
          <Link href="/">Back to Credence</Link>
        </Button>
      </main>

      <footer className="border-t px-4 py-6">
        <p className="mx-auto max-w-xl text-xs text-muted-foreground">
          Credence — event check-in and certificate verification.
        </p>
      </footer>
    </div>
  );
}
