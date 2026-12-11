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

/** Slug rules: lowercase, digits and dashes — safe to put in a URL. */
export const slugSchema = z
  .string()
  .min(3)
  .max(80)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Use lowercase letters, numbers and dashes only");

export const eventInputSchema = z.object({
  name: z.string().min(3, "Event name is too short").max(160),
  slug: slugSchema,
  description: z.string().max(5000).default(""),
  venue: z.string().max(200).default(""),
  startsAt: z.coerce.date(),
  registrationDeadline: z.coerce.date().nullable().optional(),
});

export type EventInput = z.infer<typeof eventInputSchema>;
