"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/**
 * Public registration form (student or external participant).
 *
 * Client component because it holds the inputs, toggles which fields apply to
 * the chosen participant type, and calls the API. Validation is NOT trusted
 * here — the server re-checks everything with Zod and answers with
 * { error, fieldErrors }. Those messages are shown under the matching inputs.
 *
 * Duplicate email: the API answers 409 { code: "already_registered" }. Instead
 * of a dead end, the form offers "Resend my ticket", which emails a fresh QR
 * (rotating the token so an old screenshot stops working).
 *
 * On success the browser is sent to /e/[slug]/ticket/[token] — the ticket
 * page that shows the QR.
 */

type ParticipantType = "student" | "external";

type EmailStatus = "sent" | "outbox" | "failed" | "skipped";

type RegisterResponse = {
  ticketPath?: string;
  ticketCode?: string;
  emailStatus?: EmailStatus;
  error?: string;
  code?: string;
  fieldErrors?: Record<string, string>;
};

type ResendResponse = {
  ok?: boolean;
  emailStatus?: string;
  message?: string;
  error?: string;
  fieldErrors?: Record<string, string>;
};

const FIELD_CLASS = "space-y-2";

export function RegistrationForm({ eventId }: { eventId: string }) {
  const router = useRouter();

  const [participantType, setParticipantType] = useState<ParticipantType>("student");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [college, setCollege] = useState("");
  const [rollNumber, setRollNumber] = useState("");
  const [department, setDepartment] = useState("");
  const [organization, setOrganization] = useState("");
  const [phone, setPhone] = useState("");

  const [pending, setPending] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  // Shown only after the API says this email already has a ticket.
  const [duplicateEmail, setDuplicateEmail] = useState<string | null>(null);
  const [resending, setResending] = useState(false);
  const [resendMessage, setResendMessage] = useState<string | null>(null);
  const [resendError, setResendError] = useState<string | null>(null);

  function clearError(field: string) {
    setFormError(null);
    setDuplicateEmail(null);
    setResendMessage(null);
    setResendError(null);
    setFieldErrors((current) => {
      if (!current[field]) return current;
      const next = { ...current };
      delete next[field];
      return next;
    });
  }

  function changeType(nextType: ParticipantType) {
    if (nextType === participantType) return;
    setParticipantType(nextType);
    setFieldErrors({});
    setFormError(null);
    setDuplicateEmail(null);
    setResendMessage(null);
    setResendError(null);
  }

  function describedBy(field: string): string | undefined {
    return fieldErrors[field] ? `${field}-error` : undefined;
  }

  function errorFor(field: string) {
    const message = fieldErrors[field];
    if (!message) return null;
    return (
      <p id={`${field}-error`} className="text-sm text-destructive">
        {message}
      </p>
    );
  }

  async function onSubmit(submitEvent: React.FormEvent<HTMLFormElement>) {
    submitEvent.preventDefault();
    setPending(true);
    setFormError(null);
    setFieldErrors({});
    setDuplicateEmail(null);
    setResendMessage(null);
    setResendError(null);

    const payload =
      participantType === "student"
        ? { participantType, name, email, college, rollNumber, department, phone }
        : { participantType, name, email, college, organization, phone };

    try {
      const response = await fetch(`/api/events/${eventId}/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = (await response.json().catch(() => ({}))) as RegisterResponse;

      if (!response.ok) {
        setFieldErrors(data.fieldErrors ?? {});
        setFormError(data.error ?? "Could not complete your registration. Please try again.");
        if (response.status === 409 && data.code === "already_registered") {
          setDuplicateEmail(email.trim().toLowerCase());
        }
        return;
      }

      if (!data.ticketPath) {
        setFormError("Registration succeeded but no ticket link came back. Please contact the organizer.");
        return;
      }

      const query = data.emailStatus ? `?email=${encodeURIComponent(data.emailStatus)}` : "";
      router.push(`${data.ticketPath}${query}`);
    } catch {
      setFormError("Network error — check your connection and try again.");
    } finally {
      setPending(false);
    }
  }

  async function resendTicket() {
    if (!duplicateEmail) return;

    setResending(true);
    setResendMessage(null);
    setResendError(null);

    try {
      const response = await fetch(`/api/events/${eventId}/resend-ticket`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: duplicateEmail }),
      });

      const data = (await response.json().catch(() => ({}))) as ResendResponse;

      if (!response.ok) {
        setResendError(data.error ?? "Could not resend the ticket. Please try again.");
        return;
      }

      setResendMessage(data.message ?? "Ticket re-sent. Check your inbox.");
    } catch {
      setResendError("Network error — check your connection and try again.");
    } finally {
      setResending(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="space-y-5" noValidate>
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">Registering as</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {(
            [
              { value: "student", title: "Student", hint: "Roll number + department" },
              { value: "external", title: "External participant", hint: "Organization + phone" },
            ] as const
          ).map((option) => {
            const selected = participantType === option.value;
            return (
              <label
                key={option.value}
                className={`flex cursor-pointer items-start gap-3 rounded-lg border px-3 py-2.5 transition-colors focus-within:ring-3 focus-within:ring-ring/50 ${
                  selected ? "border-primary bg-muted/60" : "hover:bg-muted/40"
                }`}
              >
                <input
                  type="radio"
                  name="participantType"
                  value={option.value}
                  checked={selected}
                  onChange={() => changeType(option.value)}
                  className="mt-0.5 size-4 accent-foreground"
                />
                <span>
                  <span className="block text-sm font-medium">{option.title}</span>
                  <span className="block text-xs text-muted-foreground">{option.hint}</span>
                </span>
              </label>
            );
          })}
        </div>
      </fieldset>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className={FIELD_CLASS}>
          <Label htmlFor="name">Full name</Label>
          <Input
            id="name"
            name="name"
            value={name}
            onChange={(changeEvent) => {
              setName(changeEvent.target.value);
              clearError("name");
            }}
            autoComplete="name"
            placeholder="Asha Rao"
            maxLength={120}
            required
            aria-invalid={Boolean(fieldErrors.name)}
            aria-describedby={describedBy("name")}
          />
          {errorFor("name")}
        </div>

        <div className={FIELD_CLASS}>
          <Label htmlFor="email">Email</Label>
          <Input
            id="email"
            name="email"
            type="email"
            value={email}
            onChange={(changeEvent) => {
              setEmail(changeEvent.target.value);
              clearError("email");
            }}
            autoComplete="email"
            inputMode="email"
            autoCapitalize="none"
            spellCheck={false}
            placeholder="you@college.edu"
            maxLength={200}
            required
            aria-invalid={Boolean(fieldErrors.email)}
            aria-describedby={fieldErrors.email ? "email-error" : "email-hint"}
          />
          {fieldErrors.email ? (
            errorFor("email")
          ) : (
            <p id="email-hint" className="text-xs text-muted-foreground">
              One registration per email. Your ticket is sent here.
            </p>
          )}
        </div>
      </div>

      <div className={FIELD_CLASS}>
        <Label htmlFor="college">College / institute</Label>
        <Input
          id="college"
          name="college"
          value={college}
          onChange={(changeEvent) => {
            setCollege(changeEvent.target.value);
            clearError("college");
          }}
          autoComplete="organization"
          placeholder="e.g. IIT (ISM) Dhanbad"
          maxLength={160}
          required
          aria-invalid={Boolean(fieldErrors.college)}
          aria-describedby={describedBy("college")}
        />
        {errorFor("college")}
      </div>

      {participantType === "student" ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <div className={FIELD_CLASS}>
            <Label htmlFor="rollNumber">Roll number</Label>
            <Input
              id="rollNumber"
              name="rollNumber"
              value={rollNumber}
              onChange={(changeEvent) => {
                setRollNumber(changeEvent.target.value);
                clearError("rollNumber");
              }}
              autoCapitalize="characters"
              spellCheck={false}
              placeholder="e.g. 22JE0042"
              maxLength={30}
              required
              aria-invalid={Boolean(fieldErrors.rollNumber)}
              aria-describedby={describedBy("rollNumber")}
            />
            {errorFor("rollNumber")}
          </div>

          <div className={FIELD_CLASS}>
            <Label htmlFor="department">Department</Label>
            <Input
              id="department"
              name="department"
              value={department}
              onChange={(changeEvent) => {
                setDepartment(changeEvent.target.value);
                clearError("department");
              }}
              placeholder="e.g. Computer Science"
              maxLength={80}
              required
              aria-invalid={Boolean(fieldErrors.department)}
              aria-describedby={describedBy("department")}
            />
            {errorFor("department")}
          </div>
        </div>
      ) : (
        <div className={FIELD_CLASS}>
          <Label htmlFor="organization">Organization / company</Label>
          <Input
            id="organization"
            name="organization"
            value={organization}
            onChange={(changeEvent) => {
              setOrganization(changeEvent.target.value);
              clearError("organization");
            }}
            autoComplete="organization"
            placeholder="e.g. Acme Labs"
            maxLength={120}
            required
            aria-invalid={Boolean(fieldErrors.organization)}
            aria-describedby={describedBy("organization")}
          />
          {errorFor("organization")}
        </div>
      )}

      <div className={FIELD_CLASS}>
        <Label htmlFor="phone">
          Phone{" "}
          <span className="font-normal text-muted-foreground">
            {participantType === "external" ? "(required)" : "(optional)"}
          </span>
        </Label>
        <Input
          id="phone"
          name="phone"
          type="tel"
          value={phone}
          onChange={(changeEvent) => {
            setPhone(changeEvent.target.value);
            clearError("phone");
          }}
          autoComplete="tel"
          inputMode="tel"
          placeholder="+91 98100 11223"
          maxLength={24}
          required={participantType === "external"}
          aria-invalid={Boolean(fieldErrors.phone)}
          aria-describedby={fieldErrors.phone ? "phone-error" : "phone-hint"}
        />
        {fieldErrors.phone ? (
          errorFor("phone")
        ) : (
          <p id="phone-hint" className="text-xs text-muted-foreground">
            {participantType === "external"
              ? "10–13 digits, with or without +91."
              : "Only used by the organizers if they need to reach you about the event."}
          </p>
        )}
      </div>

      {duplicateEmail ? (
        <div className="space-y-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-3 text-sm text-amber-950">
          <p className="font-medium">That email already has a ticket for this event.</p>
          <p className="text-amber-900">
            Lost the email or closed the ticket page? We can send a fresh ticket. The previous QR
            code stops working when we do.
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={resendTicket}
            disabled={resending}
          >
            {resending ? "Resending…" : "Resend my ticket"}
          </Button>
          {resendMessage ? (
            <p role="status" className="text-emerald-800">
              {resendMessage}
            </p>
          ) : null}
          {resendError ? (
            <p role="alert" className="text-destructive">
              {resendError}
            </p>
          ) : null}
        </div>
      ) : formError ? (
        <p
          role="alert"
          className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
        >
          {formError}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={pending}>
          {pending ? "Reserving your ticket…" : "Get my ticket"}
        </Button>
        <p className="text-xs text-muted-foreground">
          Your QR ticket appears on screen and is emailed to you.
        </p>
      </div>
    </form>
  );
}
