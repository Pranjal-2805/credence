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
