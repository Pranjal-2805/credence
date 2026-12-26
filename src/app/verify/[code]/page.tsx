import { cache } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getCertificateByCode } from "@/lib/certificates";
import { formatEventDateTime } from "@/lib/datetime";

/**
 * /verify/[code] — public certificate verification. No login needed.
 *
 * The server looks up the certificate by its 22-character verification code
 * and renders the CURRENT status straight from the database:
 *   - valid   -> green "Valid certificate" panel;
 *   - revoked -> red "Certificate revoked" panel;
 *   - unknown or malformed -> notFound() -> not-found.tsx (HTTP 404).
 *
 * The page reveals only what a verifier needs: holder name, event, date,
 * venue, issue date, status and the certificate ID. It never shows the
 * holder's email, phone number, roll number, ticket code or registration id.
 */

const lookupCertificate = cache((code: string) => getCertificateByCode(code));

export const dynamic = "force-dynamic";

type PageProps = { params: Promise<{ code: string }> };

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { code } = await params;
  const certificate = await lookupCertificate(code);

  if (!certificate) {
    return {
      title: "Certificate not found",
      robots: { index: false, follow: false, nocache: true },
    };
  }

  return {
    title:
      certificate.status === "valid"
        ? `Valid certificate — ${certificate.eventName}`
        : `Revoked certificate — ${certificate.eventName}`,
    description: `Public verification for ${certificate.participantName}'s certificate for ${certificate.eventName}.`,
    robots: { index: false, follow: false, nocache: true },
  };
}

export default async function VerifyCertificatePage({ params }: PageProps) {
  const { code } = await params;
  const certificate = await lookupCertificate(code);

  if (!certificate) notFound();

  const isValid = certificate.status === "valid";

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
        {isValid ? (
          <section
            aria-labelledby="verify-heading"
            className="rounded-xl border border-emerald-300 bg-emerald-50 px-5 py-5 text-emerald-950"
          >
            <p className="text-xs font-semibold tracking-widest text-emerald-800 uppercase">
              Certificate status
            </p>
            <h1 id="verify-heading" className="mt-1 text-3xl font-semibold tracking-tight">
              Valid certificate
            </h1>
            <p className="mt-2 text-sm text-emerald-900">
              This certificate was issued through Credence for {certificate.participantName} and has
              not been revoked.
            </p>
          </section>
        ) : (
          <section
            aria-labelledby="verify-heading"
            className="rounded-xl border border-destructive/40 bg-destructive/5 px-5 py-5 text-destructive"
          >
            <p className="text-xs font-semibold tracking-widest uppercase">Certificate status</p>
            <h1 id="verify-heading" className="mt-1 text-3xl font-semibold tracking-tight">
              Certificate revoked
            </h1>
            <p className="mt-2 text-sm">
              This certificate was revoked by the event organizer and is no longer valid. If you
              were given a copy, do not rely on it.
            </p>
          </section>
        )}

        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <CardDescription>Awarded to</CardDescription>
                <CardTitle className="mt-1 text-2xl">{certificate.participantName}</CardTitle>
              </div>
              {isValid ? (
                <Badge className="border-emerald-300 bg-emerald-50 text-emerald-900">Valid</Badge>
              ) : (
                <Badge variant="destructive">Revoked</Badge>
              )}
            </div>
          </CardHeader>

          <CardContent className="space-y-4 text-sm">
            <div>
              <p className="text-muted-foreground">Event</p>
              <p className="mt-0.5 text-base font-medium">{certificate.eventName}</p>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <p className="text-muted-foreground">Date &amp; time</p>
                <p className="mt-0.5 font-medium">
                  {formatEventDateTime(certificate.startsAt)}
                </p>
              </div>
              <div>
                <p className="text-muted-foreground">Venue</p>
                <p className="mt-0.5 font-medium">{certificate.venue || "Not specified"}</p>
              </div>
              <div>
                <p className="text-muted-foreground">Issued on</p>
                <p className="mt-0.5 font-medium">{formatEventDateTime(certificate.issuedAt)}</p>
              </div>
              <div>
                <p className="text-muted-foreground">Certificate ID</p>
                <p className="mt-0.5 font-mono text-xs font-medium break-all">
                  {certificate.verificationCode}
                </p>
              </div>
            </div>
          </CardContent>
        </Card>

        <div className="flex flex-wrap items-center gap-2">
          <Button asChild>
            <a
              href={`/api/certificates/${certificate.verificationCode}/pdf`}
              target="_blank"
              rel="noopener noreferrer"
            >
              {isValid ? "Open certificate PDF ↗" : "View PDF (marked revoked) ↗"}
            </a>
          </Button>
          {isValid ? (
            <Button asChild variant="outline">
              <a href={`/api/certificates/${certificate.verificationCode}/pdf?download=1`}>
                Download PDF
              </a>
            </Button>
          ) : null}
        </div>

        <p className="text-xs leading-relaxed text-muted-foreground">
          This page is public and works without an account. It shows only the holder&apos;s name,
          event and status — never email, phone number or roll number.
        </p>
      </main>

      <footer className="border-t px-4 py-6">
        <p className="mx-auto max-w-xl text-xs text-muted-foreground">
          Credence — event check-in and certificate verification.
        </p>
      </footer>
    </div>
  );
}
