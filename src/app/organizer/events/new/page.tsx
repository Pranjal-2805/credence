import Link from "next/link";
import { EventForm } from "@/components/event-form";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export const metadata = { title: "New event" };

/**
 * /organizer/events/new — create an event.
 *
 * A server component that only renders the shell; the actual form is the
 * shared <EventForm mode="create" /> client component. The organizer layout
 * has already checked that the visitor is an organizer.
 */
export default function NewEventPage() {
  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div className="space-y-1">
        <Link
          href="/organizer"
          className="text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
        >
          ← Dashboard
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight">Create an event</h1>
        <p className="text-sm text-muted-foreground">
          New events start as a private draft. Publish when the details are final to activate the
          public link.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Event details</CardTitle>
          <CardDescription>All times are in India Standard Time (IST).</CardDescription>
        </CardHeader>
        <CardContent>
          <EventForm mode="create" />
        </CardContent>
      </Card>
    </div>
  );
}
