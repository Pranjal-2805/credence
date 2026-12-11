import Link from "next/link";
import { Button } from "@/components/ui/button";

/**
 * The public landing page.
 *
 * Later milestones add /e/[slug] (registration), /e/[slug]/ticket/[token]
 * (the QR ticket) and /verify/[code] (certificate check). This page is the
 * entry point for judges and for participants who were given a link.
 */
export default function HomePage() {
  return (
    <main className="flex flex-1 flex-col">
      <header className="border-b">
        <div className="mx-auto flex h-14 w-full max-w-5xl items-center justify-between px-4">
          <span className="text-sm font-semibold tracking-tight">Credence</span>
          <Button asChild size="sm" variant="outline">
            <Link href="/login">Sign in</Link>
          </Button>
        </div>
      </header>

      <section className="mx-auto w-full max-w-5xl flex-1 px-4 py-20">
        <p className="text-xs font-medium uppercase tracking-widest text-muted-foreground">
          Event check-in · certificate verification
        </p>
        <h1 className="mt-3 max-w-2xl text-4xl font-semibold tracking-tight sm:text-5xl">
          One QR to register. One scan to check in. One code to prove it.
        </h1>
        <p className="mt-4 max-w-xl text-muted-foreground">
          Organizers publish an event, participants get a unique ticket, staff scan it once at the
          door, and every attendee receives a certificate that anyone can verify — without an
          account.
        </p>

        <div className="mt-8 flex flex-wrap gap-3">
          <Button asChild>
            <Link href="/login">Organizer / staff sign in</Link>
          </Button>
          <Button asChild variant="outline">
            <Link href="/organizer">Open dashboard</Link>
          </Button>
        </div>

        <div className="mt-14 grid gap-4 sm:grid-cols-3">
          {[
            {
              title: "Register",
              body: "Students and external participants register from a public link. Each gets a different QR ticket, on screen and by email.",
            },
            {
              title: "Check in",
              body: "A single atomic SQL insert makes a second scan of the same ticket impossible — not just unlikely.",
            },
            {
              title: "Verify",
              body: "Only checked-in attendees get a certificate. Any QR can be checked at a public URL in one second.",
            },
          ].map((item) => (
            <div key={item.title} className="rounded-xl border p-5">
              <h2 className="text-sm font-semibold">{item.title}</h2>
              <p className="mt-2 text-sm text-muted-foreground">{item.body}</p>
            </div>
          ))}
        </div>
      </section>

      <footer className="border-t px-4 py-6">
        <p className="mx-auto max-w-5xl text-xs text-muted-foreground">
          Credence — Recruitathon 2026 · Next.js · PostgreSQL · Drizzle ORM
        </p>
      </footer>
    </main>
  );
}
