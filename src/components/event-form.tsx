"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { parseIstInputValue, toIstInputValue } from "@/lib/datetime";
import { slugify } from "@/lib/slug";

/**
 * The create / edit event form (one component for both).
 *
 * Client component because it holds the inputs, auto-fills the slug from the
 * name, and submits JSON to the API. It never decides whether the data is
 * valid — Zod on the server does. When the server rejects a field, the returned
 * { fieldErrors } are shown under that input.
 *
 * Dates: the datetime-local inputs work in IST (see lib/datetime.ts), and we
 * send exact ISO instants to the server.
 */

export type EventFormValues = {
  id: string;
  name: string;
  slug: string;
  description: string;
  venue: string;
  /** ISO instant */
  startsAt: string;
  /** ISO instant, or null when no deadline is set */
  registrationDeadline: string | null;
  status: "draft" | "published" | "closed";
};

type EventFormProps = { mode: "create" } | { mode: "edit"; event: EventFormValues };

export function EventForm(props: EventFormProps) {
  const isEdit = props.mode === "edit";
  const event = isEdit ? props.event : null;

  const router = useRouter();

  const [name, setName] = useState(event?.name ?? "");
  const [slug, setSlug] = useState(event?.slug ?? "");
  // In create mode the slug follows the name until the organizer edits it.
  const [slugEdited, setSlugEdited] = useState(isEdit);
  const [venue, setVenue] = useState(event?.venue ?? "");
  const [description, setDescription] = useState(event?.description ?? "");
  const [startsAt, setStartsAt] = useState(
    event ? toIstInputValue(new Date(event.startsAt)) : "",
  );
  const [deadline, setDeadline] = useState(
    event?.registrationDeadline ? toIstInputValue(new Date(event.registrationDeadline)) : "",
  );

  const [pending, setPending] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  // Published events keep their public link so shared URLs never break.
  const slugLocked = event?.status === "published";

  /** Remove a field's error (and the general banner) as soon as the organizer edits that field. */
  function clearFieldError(field: string) {
    setFormError(null);
    setFieldErrors((current) => {
      if (!current[field]) return current;
      const next = { ...current };
      delete next[field];
      return next;
    });
  }

  function onNameChange(value: string) {
    setName(value);
    clearFieldError("name");
    if (!slugEdited) {
      setSlug(slugify(value));
      clearFieldError("slug");
    }
  }

  function onSlugChange(value: string) {
    setSlugEdited(true);
    setSlug(value.toLowerCase());
    clearFieldError("slug");
  }

  async function onSubmit(submitEvent: React.FormEvent<HTMLFormElement>) {
    submitEvent.preventDefault();
    setPending(true);
    setFormError(null);
    setFieldErrors({});

    const startDate = parseIstInputValue(startsAt);
    if (!startDate) {
      setFieldErrors({ startsAt: "Enter a valid start date and time." });
      setPending(false);
      return;
    }

    let deadlineDate: Date | null = null;
    if (deadline.trim()) {
      deadlineDate = parseIstInputValue(deadline);
      if (!deadlineDate) {
        setFieldErrors({ registrationDeadline: "Enter a valid registration deadline." });
        setPending(false);
        return;
      }
    }

    const payload = {
      name,
      slug,
      description,
      venue,
      startsAt: startDate.toISOString(),
      registrationDeadline: deadlineDate ? deadlineDate.toISOString() : null,
    };

    try {
      const response = await fetch(event ? `/api/events/${event.id}` : "/api/events", {
        method: event ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await response.json().catch(() => ({}))) as {
        id?: string;
        error?: string;
        fieldErrors?: Record<string, string>;
      };

      if (!response.ok) {
        setFormError(data.error ?? "Could not save the event.");
        setFieldErrors(data.fieldErrors ?? {});
        return;
      }

      // The event page is server-rendered; refresh so it fetches the new row.
      router.push(`/organizer/events/${data.id ?? event?.id}`);
      router.refresh();
    } catch {
      setFormError("Network error — is the dev server running?");
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="space-y-6" noValidate>
      <div className="space-y-2">
        <Label htmlFor="name">Event name</Label>
        <Input
          id="name"
          name="name"
          value={name}
          onChange={(changeEvent) => onNameChange(changeEvent.target.value)}
          required
          minLength={3}
          maxLength={160}
          placeholder="e.g. HackNight 2027"
          aria-invalid={Boolean(fieldErrors.name)}
          aria-describedby={fieldErrors.name ? "name-error" : undefined}
        />
        {fieldErrors.name ? (
          <p id="name-error" className="text-sm text-destructive">
            {fieldErrors.name}
          </p>
        ) : null}
      </div>

      <div className="space-y-2">
        <Label htmlFor="slug">Public link</Label>
        <div className="flex items-center gap-2">
          <span className="text-sm text-muted-foreground" aria-hidden="true">
            /e/
          </span>
          <Input
            id="slug"
            name="slug"
            value={slug}
            onChange={(changeEvent) => onSlugChange(changeEvent.target.value)}
            required
            minLength={3}
            maxLength={80}
            placeholder="hacknight-2027"
            disabled={slugLocked}
            autoCapitalize="none"
            spellCheck={false}
            aria-invalid={Boolean(fieldErrors.slug)}
            aria-describedby={fieldErrors.slug ? "slug-hint slug-error" : "slug-hint"}
          />
        </div>
        <p id="slug-hint" className="text-xs text-muted-foreground">
          {slugLocked
            ? "Locked after publishing — shared links must keep working."
            : "Lowercase letters, numbers and dashes. Filled in from the name; edit it if you like."}
        </p>
        {fieldErrors.slug ? (
          <p id="slug-error" className="text-sm text-destructive">
            {fieldErrors.slug}
          </p>
        ) : null}
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="startsAt">Starts at (IST)</Label>
          <Input
            id="startsAt"
            name="startsAt"
            type="datetime-local"
            value={startsAt}
            onChange={(changeEvent) => {
              setStartsAt(changeEvent.target.value);
              clearFieldError("startsAt");
            }}
            required
            aria-invalid={Boolean(fieldErrors.startsAt)}
            aria-describedby={fieldErrors.startsAt ? "startsAt-error" : "startsAt-hint"}
          />
          {fieldErrors.startsAt ? (
            <p id="startsAt-error" className="text-sm text-destructive">
              {fieldErrors.startsAt}
            </p>
          ) : (
            <p id="startsAt-hint" className="text-xs text-muted-foreground">
              India Standard Time (UTC+05:30).
            </p>
          )}
        </div>

        <div className="space-y-2">
          <Label htmlFor="registrationDeadline">Registration deadline (IST)</Label>
          <Input
            id="registrationDeadline"
            name="registrationDeadline"
            type="datetime-local"
            value={deadline}
            onChange={(changeEvent) => {
              setDeadline(changeEvent.target.value);
              clearFieldError("registrationDeadline");
            }}
            aria-invalid={Boolean(fieldErrors.registrationDeadline)}
            aria-describedby={
              fieldErrors.registrationDeadline
                ? "registrationDeadline-error"
                : "registrationDeadline-hint"
            }
          />
          {fieldErrors.registrationDeadline ? (
            <p id="registrationDeadline-error" className="text-sm text-destructive">
              {fieldErrors.registrationDeadline}
            </p>
          ) : (
            <p id="registrationDeadline-hint" className="text-xs text-muted-foreground">
              Optional. Leave empty and registration stays open until the event starts.
            </p>
          )}
        </div>
      </div>

      <div className="space-y-2">
        <Label htmlFor="venue">Venue</Label>
        <Input
          id="venue"
          name="venue"
          value={venue}
          onChange={(changeEvent) => {
            setVenue(changeEvent.target.value);
            clearFieldError("venue");
          }}
          maxLength={200}
          placeholder="e.g. Main Auditorium, IIT (ISM) Dhanbad"
          aria-invalid={Boolean(fieldErrors.venue)}
          aria-describedby={fieldErrors.venue ? "venue-error" : undefined}
        />
        {fieldErrors.venue ? (
          <p id="venue-error" className="text-sm text-destructive">
            {fieldErrors.venue}
          </p>
        ) : null}
      </div>

      <div className="space-y-2">
        <Label htmlFor="description">Description</Label>
        <Textarea
          id="description"
          name="description"
          value={description}
          onChange={(changeEvent) => {
            setDescription(changeEvent.target.value);
            clearFieldError("description");
          }}
          maxLength={5000}
          rows={4}
          className="min-h-28"
          placeholder="What is the event about? Who should attend?"
          aria-invalid={Boolean(fieldErrors.description)}
          aria-describedby={fieldErrors.description ? "description-error" : "description-hint"}
        />
        {fieldErrors.description ? (
          <p id="description-error" className="text-sm text-destructive">
            {fieldErrors.description}
          </p>
        ) : (
          <p id="description-hint" className="text-xs text-muted-foreground">
            Shown on the public event page.
          </p>
        )}
      </div>

      {formError ? (
        <p
          role="alert"
          className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
        >
          {formError}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" disabled={pending}>
          {pending
            ? isEdit
              ? "Saving…"
              : "Creating…"
            : isEdit
              ? "Save changes"
              : "Create draft event"}
        </Button>
        <Button asChild variant="ghost">
          <Link href={event ? `/organizer/events/${event.id}` : "/organizer"}>Cancel</Link>
        </Button>
      </div>
    </form>
  );
}
