import {
  index,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

/**
 * THE schema. Everything the app stores lives here.
 *
 * Read this file as the single source of truth: change it, run
 * `npm run db:generate` (writes SQL) and `npm run db:migrate` (applies it to Neon).
 *
 * The project's three load-bearing rules are enforced by the database itself,
 * not by application code:
 *   1. UNIQUE (event_id, email)        -> one registration per email per event
 *   2. UNIQUE check_ins.registration_id -> a person can be checked in only once
 *   3. UNIQUE certificates.verification_code -> a verify URL identifies exactly one certificate
 */

// ---------------------------------------------------------------------------
// Enums — Postgres refuses any value outside these lists.
// ---------------------------------------------------------------------------

export const userRoleEnum = pgEnum("user_role", ["organizer", "staff"]);
export const eventStatusEnum = pgEnum("event_status", ["draft", "published", "closed"]);
export const participantTypeEnum = pgEnum("participant_type", ["student", "external"]);
export const checkInMethodEnum = pgEnum("check_in_method", ["qr", "manual"]);
export const certificateStatusEnum = pgEnum("certificate_status", ["valid", "revoked"]);

// ---------------------------------------------------------------------------
// 1. users — people who log in (organizer + staff). Participants never log in.
// ---------------------------------------------------------------------------
export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  // UNIQUE: two accounts cannot share an email.
  email: text("email").notNull().unique(),
  // bcrypt hash only. The raw password is never stored anywhere.
  passwordHash: text("password_hash").notNull(),
  role: userRoleEnum("role").notNull().default("staff"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

// ---------------------------------------------------------------------------
// 2. events — what participants register for.
// ---------------------------------------------------------------------------
export const events = pgTable("events", {
  id: uuid("id").primaryKey().defaultRandom(),
  // Used in the public URL: /e/techfest-2027
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  venue: text("venue").notNull().default(""),
  startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
  registrationDeadline: timestamp("registration_deadline", { withTimezone: true }),
  status: eventStatusEnum("status").notNull().default("draft"),
  createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

// ---------------------------------------------------------------------------
// 3. registrations — a participant's spot in one event + their ticket.
// ---------------------------------------------------------------------------
export const registrations = pgTable(
  "registrations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    eventId: uuid("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    participantType: participantTypeEnum("participant_type").notNull(),
    name: text("name").notNull(),
    email: text("email").notNull(),
    college: text("college").notNull(),
    // student only
    rollNumber: text("roll_number"),
    department: text("department"),
    // external only
    organization: text("organization"),
    phone: text("phone"),
    // Human-friendly fallback printed under the QR, e.g. TICKET-839214
    ticketCode: text("ticket_code").notNull(),
    // SHA-256 of the QR token. The raw token exists only in the QR / email.
    ticketTokenHash: text("ticket_token_hash").notNull().unique(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    // The same email cannot register twice for the same event.
    uniqueIndex("registrations_event_email_unique").on(table.eventId, table.email),
    // Fallback codes must be unique inside an event.
    uniqueIndex("registrations_event_ticket_code_unique").on(table.eventId, table.ticketCode),
  ],
);

// ---------------------------------------------------------------------------
// 4. check_ins — attendance. THE race-condition fix lives in this constraint.
//    Attendance is "a row exists here", never a boolean on registrations.
// ---------------------------------------------------------------------------
export const checkIns = pgTable(
  "check_ins",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    // UNIQUE. Two simultaneous scans -> Postgres lets exactly one INSERT win.
    registrationId: uuid("registration_id")
      .notNull()
      .unique()
      .references(() => registrations.id, { onDelete: "cascade" }),
    eventId: uuid("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    scannedBy: uuid("scanned_by").references(() => users.id, { onDelete: "set null" }),
    method: checkInMethodEnum("method").notNull().default("qr"),
    scannedAt: timestamp("scanned_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("check_ins_event_id_idx").on(table.eventId)],
);

// ---------------------------------------------------------------------------
// 5. certificates — one per checked-in registration. The PDF is drawn on demand.
// ---------------------------------------------------------------------------
export const certificates = pgTable("certificates", {
  id: uuid("id").primaryKey().defaultRandom(),
  registrationId: uuid("registration_id")
    .notNull()
    .unique()
    .references(() => registrations.id, { onDelete: "cascade" }),
  // Public secret in the verify URL: /verify/<code>
  verificationCode: text("verification_code").notNull().unique(),
  status: certificateStatusEnum("status").notNull().default("valid"),
  issuedAt: timestamp("issued_at", { withTimezone: true }).notNull().defaultNow(),
});

// ---------------------------------------------------------------------------
// 6. feedback — anonymous responses. No user/registration column: that is
//    what makes it anonymous.
// ---------------------------------------------------------------------------
export const feedback = pgTable(
  "feedback",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    eventId: uuid("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    // R001, R002, ... — the IDs the AI is allowed to cite.
    responseCode: text("response_code").notNull(),
    commentRaw: text("comment_raw").notNull(),
    // PII-stripped version. This is the only version the AI ever sees.
    commentClean: text("comment_clean").notNull(),
    submittedAt: timestamp("submitted_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("feedback_event_response_code_unique").on(table.eventId, table.responseCode),
  ],
);

// ---------------------------------------------------------------------------
// 7. feedback_themes + 8. feedback_theme_responses
//    Themes only ever cite response IDs that passed validation.
// ---------------------------------------------------------------------------
export const feedbackThemes = pgTable("feedback_themes", {
  id: uuid("id").primaryKey().defaultRandom(),
  eventId: uuid("event_id")
    .notNull()
    .references(() => events.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  summary: text("summary").notNull().default(""),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const feedbackThemeResponses = pgTable(
  "feedback_theme_responses",
  {
    themeId: uuid("theme_id")
      .notNull()
      .references(() => feedbackThemes.id, { onDelete: "cascade" }),
    feedbackId: uuid("feedback_id")
      .notNull()
      .references(() => feedback.id, { onDelete: "cascade" }),
  },
  (table) => [primaryKey({ columns: [table.themeId, table.feedbackId] })],
);

// ---------------------------------------------------------------------------
// 9. recaps — the generated summary + a frozen snapshot of the SQL numbers.
// ---------------------------------------------------------------------------
export const recaps = pgTable("recaps", {
  id: uuid("id").primaryKey().defaultRandom(),
  eventId: uuid("event_id")
    .notNull()
    .unique()
    .references(() => events.id, { onDelete: "cascade" }),
  body: text("body").notNull().default(""),
  // Numbers are computed in SQL and frozen here, so the recap can be audited.
  statsJson: jsonb("stats_json").$type<{
    registered: number;
    students: number;
    external: number;
    attended: number;
    attendancePct: number;
    feedbackCount: number;
  }>(),
  generatedAt: timestamp("generated_at", { withTimezone: true }).notNull().defaultNow(),
});

// Handy row types for the rest of the app.
export type User = typeof users.$inferSelect;
export type Event = typeof events.$inferSelect;
export type Registration = typeof registrations.$inferSelect;
export type CheckIn = typeof checkIns.$inferSelect;
export type Certificate = typeof certificates.$inferSelect;
export type Feedback = typeof feedback.$inferSelect;
