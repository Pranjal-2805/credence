import Link from "next/link";
import { redirect } from "next/navigation";
import { getSession, homeForRole } from "@/lib/auth";
import { LoginForm } from "./login-form";

export const metadata = { title: "Sign in · Credence" };

/**
 * /login — one login page for both roles.
 *
 * Visitors who are already signed in never see the form: they are redirected
 * to their own home page (organizer dashboard or scanner).
 */
export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const session = await getSession();
  if (session) redirect(homeForRole(session.role));

  const { next } = await searchParams;
  // Only allow internal paths, never "https://evil.example".
  const safeNext = next && next.startsWith("/") ? next : undefined;

  return (
    <main className="flex flex-1 items-center justify-center px-4 py-16">
      <div className="w-full max-w-sm space-y-6">
        <div className="space-y-1 text-center">
          <Link href="/" className="text-sm font-medium text-muted-foreground hover:text-foreground">
            Credence
          </Link>
          <h1 className="text-2xl font-semibold tracking-tight">Staff & organizer sign in</h1>
          <p className="text-sm text-muted-foreground">
            Participants do not need an account — they use the public event link.
          </p>
        </div>

        <div className="rounded-xl border bg-card p-6 shadow-sm">
          <LoginForm nextPath={safeNext} />
        </div>

        <div className="rounded-lg border border-dashed px-4 py-3 text-xs text-muted-foreground">
          <p className="font-medium text-foreground">Demo accounts (from the seed script)</p>
          <p className="mt-1 font-mono">organizer@credence.test / demo1234</p>
          <p className="font-mono">staff@credence.test / demo1234</p>
        </div>
      </div>
    </main>
  );
}
