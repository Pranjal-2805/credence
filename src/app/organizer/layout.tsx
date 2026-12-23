import Link from "next/link";
import { requireRole } from "@/lib/auth";
import { LogoutButton } from "@/components/logout-button";

/**
 * Layout for every /organizer/* page.
 *
 * This is the role guard: `requireRole("organizer")` runs on the server before
 * anything renders. Staff (or signed-out visitors) never reach the children.
 * Note it is a layout, not middleware — one check covers every nested page.
 */
export default async function OrganizerLayout({ children }: { children: React.ReactNode }) {
  const session = await requireRole("organizer");

  return (
    <div className="flex min-h-screen flex-col">
      <header className="border-b bg-background/80 backdrop-blur">
        <div className="mx-auto flex h-14 w-full max-w-6xl items-center justify-between px-4">
          <div className="flex items-center gap-6">
            <Link href="/organizer" className="text-sm font-semibold tracking-tight">
              Credence
            </Link>
            <nav className="flex items-center gap-4 text-sm text-muted-foreground">
              <Link href="/organizer" className="hover:text-foreground">
                Dashboard
              </Link>
              <Link href="/scan" className="hover:text-foreground">
                Scanner
              </Link>
            </nav>
          </div>

          <div className="flex items-center gap-3">
            <span className="hidden text-sm text-muted-foreground sm:inline">
              {session.name} · organizer
            </span>
            <LogoutButton />
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8">{children}</main>
    </div>
  );
}
