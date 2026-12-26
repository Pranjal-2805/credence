import { z } from "zod";

/**
 * Every input the server accepts is described here once, then parsed before
 * it touches the database. A failed parse means the request never reaches SQL.
 *
 * Zod 4 API: `z.email()` validates an email string directly.
 */

export const loginSchema = z.object({
  email: z.email("Enter a valid email address").max(200),
  password: z.string().min(8, "Password must be at least 8 characters").max(200),
});

export type LoginInput = z.infer<typeof loginSchema>;

/** A UUID is the id format of every row. Checking it first avoids a Postgres cast error. */
export const uuidSchema = z.uuid();

/** Slug rules: lowercase, digits and dashes — safe to put in a URL. */
export const slugSchema = z
  .string()
  .min(3, "Public link must be at least 3 characters")
  .max(80, "Public link must be at most 80 characters")
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Use lowercase letters, numbers and dashes only");

export const eventInputSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(3, "Event name must be at least 3 characters")
      .max(160, "Event name must be at most 160 characters"),
    slug: z.string().trim().pipe(slugSchema),
    description: z.string().trim().max(5000, "Description must be at most 5000 characters").default(""),
    venue: z.string().trim().max(200, "Venue must be at most 200 characters").default(""),
    startsAt: z.coerce.date({ error: "Enter a valid start date and time" }),
    registrationDeadline: z.coerce
      .date({ error: "Enter a valid registration deadline" })
      .nullable()
      .optional(),
  })
  .refine(
    (value) =>
      !value.registrationDeadline ||
      value.registrationDeadline.getTime() <= value.startsAt.getTime(),
    {
      message: "Registration deadline must be on or before the event start",
      path: ["registrationDeadline"],
    },
  );

export type EventInput = z.infer<typeof eventInputSchema>;

/** Body of POST /api/events/[id]/status — the only two lifecycle moves allowed. */
export const eventStatusActionSchema = z.object({
  action: z.enum(["publish", "close"], {
    error: "Action must be either “publish” or “close”",
  }),
});

// ---------------------------------------------------------------------------
// Registration (public). A participant is either a student or an external
// attendee, and each type has its own required fields.
//
// Emails are trimmed + lowercased BEFORE they reach the database, so
// "Asha@Example.com" and "asha@example.com" count as the same person and cannot
// create two registrations.
// ---------------------------------------------------------------------------

/** Treat "" / whitespace-only inputs as "not provided" so optional fields stay clean. */
const emptyToUndefined = (value: unknown) =>
  typeof value === "string" && value.trim() === "" ? undefined : value;

const nameField = z
  .string()
  .trim()
  .min(2, "Enter your full name")
  .max(120, "Name must be at most 120 characters");

const emailField = z
  .string()
  .trim()
  .toLowerCase()
  .max(200, "Email must be at most 200 characters")
  .pipe(z.email("Enter a valid email address"));

const collegeField = z
  .string()
  .trim()
  .min(2, "Enter your college or institute")
  .max(160, "College must be at most 160 characters");

const rollNumberField = z
  .string()
  .trim()
  .min(2, "Enter your roll number")
  .max(30, "Roll number must be at most 30 characters")
  .regex(/^[A-Za-z0-9][A-Za-z0-9/-]*$/, "Use letters, digits, dashes and slashes only");

const departmentField = z
  .string()
  .trim()
  .min(2, "Enter your department")
  .max(80, "Department must be at most 80 characters");

const organizationField = z
  .string()
  .trim()
  .min(2, "Enter your organization or institute")
  .max(120, "Organization must be at most 120 characters");

/** Phone: 10–13 digits, allowing a leading +, spaces, dashes, dots and brackets. */
function isValidPhone(value: string): boolean {
  if (!/^\+?[0-9\s().-]+$/.test(value)) return false;
  const digits = value.replace(/[^0-9]/g, "");
  return digits.length >= 10 && digits.length <= 13;
}

const phoneError = "Enter a valid phone number (10–13 digits)";

const requiredPhoneField = z.preprocess(
  emptyToUndefined,
  z
    .string({ error: "Enter your phone number" })
    .trim()
    .max(24, "Phone number is too long")
    .refine(isValidPhone, phoneError),
);

const optionalPhoneField = z.preprocess(
  emptyToUndefined,
  z
    .string()
    .trim()
    .max(24, "Phone number is too long")
    .refine((value) => isValidPhone(value), phoneError)
    .optional(),
);

export const registrationSchema = z.discriminatedUnion("participantType", [
  z.object({
    participantType: z.literal("student"),
    name: nameField,
    email: emailField,
    college: collegeField,
    rollNumber: rollNumberField,
    department: departmentField,
    phone: optionalPhoneField,
  }),
  z.object({
    participantType: z.literal("external"),
    name: nameField,
    email: emailField,
    college: collegeField,
    organization: organizationField,
    phone: requiredPhoneField,
  }),
]);

export type RegistrationInput = z.infer<typeof registrationSchema>;

/** Body of POST /api/events/[id]/resend-ticket — re-sends a ticket to one email. */
export const resendTicketSchema = z.object({ email: emailField });
export type ResendTicketInput = z.infer<typeof resendTicketSchema>;

// ---------------------------------------------------------------------------
// Door check-in (scan). Two ways in: the QR payload (raw token, or a ticket
// URL) or the human fallback code printed under the QR (TICKET-123456).
//
// The body may be { eventId, token } for QR or { eventId, method: "manual",
// ticketCode }. After parsing, the value is narrowed to one of two shapes.
// ---------------------------------------------------------------------------

const TICKET_CODE_PATTERN = /^TICKET-\d{6}$/;

function isManualScan(value: { method?: "qr" | "manual"; ticketCode?: string }): boolean {
  return (
    value.method === "manual" || (value.method === undefined && value.ticketCode !== undefined)
  );
}

export const scanSchema = z
  .object({
    eventId: uuidSchema,
    method: z.enum(["qr", "manual"]).optional(),
    token: z.string().trim().max(2048, "QR payload is too long").optional(),
    ticketCode: z.string().trim().max(40, "Ticket code is too long").optional(),
  })
  .superRefine((value, ctx) => {
    if (isManualScan(value)) {
      if (!value.ticketCode) {
        ctx.addIssue({
          code: "custom",
          path: ["ticketCode"],
          message: "Enter a ticket code like TICKET-123456",
        });
      } else if (!TICKET_CODE_PATTERN.test(value.ticketCode.toUpperCase())) {
        ctx.addIssue({
          code: "custom",
          path: ["ticketCode"],
          message: "Enter a ticket code like TICKET-123456",
        });
      }
    } else if (!value.token) {
      ctx.addIssue({
        code: "custom",
        path: ["token"],
        message: "Ticket QR payload is required",
      });
    }
  })
  .transform((value) =>
    isManualScan(value)
      ? {
          eventId: value.eventId,
          method: "manual" as const,
          ticketCode: (value.ticketCode ?? "").toUpperCase(),
        }
      : {
          eventId: value.eventId,
          method: "qr" as const,
          token: value.token ?? "",
        },
  );

export type ScanInput = z.infer<typeof scanSchema>;

// ---------------------------------------------------------------------------
// Certificates (M4). A verification code is 16 random bytes in base64url =
// 22 URL-safe characters. Checking the shape first means an obviously bogus
// /verify/<code> never reaches the database.
// ---------------------------------------------------------------------------

export const CERTIFICATE_CODE_PATTERN = /^[A-Za-z0-9_-]{22}$/;

export const certificateCodeSchema = z
  .string()
  .regex(CERTIFICATE_CODE_PATTERN, "Invalid certificate verification code");

/** Body of PATCH /api/certificates/[code] — revoke or restore one certificate. */
export const certificateStatusUpdateSchema = z.object({
  status: z.enum(["valid", "revoked"], {
    error: "Status must be either “valid” or “revoked”",
  }),
});

export type CertificateStatusUpdateInput = z.infer<typeof certificateStatusUpdateSchema>;

/**
 * Flatten Zod issues into { fieldName: firstMessage } so a form can show each
 * error under its own input. Nested paths keep their top-level field name.
 */
export function fieldErrorsFrom(error: z.ZodError): Record<string, string> {
  const errors: Record<string, string> = {};

  for (const issue of error.issues) {
    const key = issue.path[0];
    if (typeof key === "string" && !errors[key]) {
      errors[key] = issue.message;
    }
  }

  return errors;
}
