# Credence

Event check-in and certificate verification for college events.

Organizer publishes an event → participants register from a public link → each gets a unique QR
ticket (on screen and by email) → staff scan tickets at the door → checked-in attendees receive a
PDF certificate with a verification QR → anyone can verify a certificate publicly → anonymous
feedback is clustered into themes and every AI claim is checked against real response IDs.

**Website only.** One responsive Next.js app: organizers on a laptop, staff on a phone at
`/scan`, participants on the public event link. No mobile app, no extension.

## Status

| Milestone | What it adds | State |
|---|---|---|
| M0 | Repository, schema + migration, seed data, login, role guard, dashboard shell | **done** |
| M1 | Event CRUD, publish/close, public event page | **done** |
| M2 | Registration, QR tickets, email | **done** |
| M3 | Scanner + atomic duplicate-proof check-in | **done** |
| M4 | Certificates + public verification | **done** |
| M5 | AI feedback themes + validated recap | next |
| M6 | Tests, deployment, demo rehearsal | |

## Stack

Next.js 16 (App Router) · React 19 · TypeScript · Tailwind CSS 4 · shadcn/ui · Zod · PostgreSQL
(Neon) · Drizzle ORM · `qr-scanner` · `qrcode` · `pdf-lib` · Nodemailer (Brevo SMTP) · Vercel AI
SDK (Gemini) · Vitest · Playwright

## Setup

```bash
npm install
cp .env.example .env.local       # then fill DATABASE_URL and SESSION_SECRET
npm run db:migrate               # create the tables in Neon
npm run seed                     # demo accounts, 2 events, registrations, feedback
npm run dev                      # http://localhost:3000
```

Generate a session secret with:

```bash
openssl rand -base64 32
```

**Email in development:** real emails need Brevo SMTP credentials (`SMTP_USER`, `SMTP_PASS`).
Until those are set, keep `DEV_OUTBOX=1`: every ticket and certificate email (QR inlined) is saved
as an openable `.html` file under `scripts/outbox/`; certificate emails also save their PDF
attachment beside the HTML file. The ticket page and certificate pages work either way.

## Demo accounts

| Role | Email | Password |
|---|---|---|
| Organizer | `organizer@credence.test` | `demo1234` |
| Staff | `staff@credence.test` | `demo1234` |

Participants never log in — they use the public event link.

## Door check-in (M3)

Staff and organizers open `/scan` on a phone or laptop, pick the event, and either scan the ticket QR
with the camera or type the `TICKET-123456` code printed under it. The result banner always states
the outcome in words as well as colour:

| Result | HTTP | Meaning |
|---|---|---|
| **Checked in** (green) | 200 | This scan created the one check-in row |
| **Already checked in** (amber) | 409 | The unique constraint blocked a second row; the time and staff name are shown |
| **Wrong event** (red) | 422 | The ticket belongs to a different event (named) |
| **Invalid ticket** (red) | 404 | No registration matches that QR or code |
| **Event closed** (red) | 403 | Draft or closed events do not accept check-ins |

Manual codes are capped at 10 attempts per minute per staff account; scanning pauses after each
ticket so the same QR is not sent twice while it is still in frame. `/organizer/events/[id]/attendance`
shows SQL-computed attendance metrics plus a searchable/filterable attendee table, and
`GET /api/events/[id]/metrics` returns the same numbers as JSON.

## Certificates & public verification (M4)

Certificates are issued **only after an event is closed** and **only to registrations with a
check-in row**. Open `/organizer/events/[id]/certificates`:

1. Close the event from its control room. The certificates page explains the lock until then.
2. Click **Generate certificates**. For each checked-in attendee without a certificate, one row is
   created with a random 22-character verification code and a PDF is drawn with `pdf-lib` (name,
   event, date, venue, certificate ID and a QR code pointing to `/verify/<code>`). The PDF is
   emailed as an attachment. Registrants who never checked in get no row and no email, and are
   listed separately on the page as **No certificate — did not check in**.
3. Clicking **Generate certificates** again is safe: `UNIQUE(registration_id)` plus
   `ON CONFLICT (registration_id) DO NOTHING` skips existing certificates (`generated: 0`) and sends
   no duplicate emails. Two simultaneous clicks cannot create duplicates.
4. Each issued row has **PDF**, **Verify**, **Resend email**, and **Revoke** actions. A revoked
   certificate still opens, but its public page says **Revoked** and its PDF carries a REVOKED
   ribbon and watermark; **Restore** makes it valid again. The PDF is never stored — it is drawn
   from the current database row on every request.

| Endpoint | Who | What it does |
|---|---|---|
| `POST /api/events/[id]/certificates` | organizer | Close-gated, idempotent generation + email for checked-in attendees only |
| `PATCH /api/certificates/[code]` | organizer | `{ status: "revoked" \| "valid" }` to revoke or restore |
| `POST /api/certificates/[code]/resend` | organizer | Re-sends the current PDF (refused while revoked) |
| `GET /api/certificates/[code]/pdf` | public | Streams the on-demand PDF (`?download=1` for attachment); revoked PDF is stamped |
| `GET /verify/[code]` | public | Human verification page: valid/revoked, name, event, date, venue, issue date |
| `GET /api/verify/[code]` | public | JSON equivalent used for checks; no email, phone, roll number or token |

The QR on the certificate encodes `PUBLIC_BASE_URL/verify/<code>`, so it opens the public page
without an account. Verification never shows email, phone, roll number or ticket code.

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Start the site on `http://localhost:3000` |
| `npm run build` | Production build (what Vercel runs) |
| `npm run typecheck` | TypeScript check, no output = clean |
| `npm run lint` | ESLint |
| `npm run db:generate` | Turn `src/db/schema.ts` changes into a new SQL migration |
| `npm run db:migrate` | Apply pending migrations to Neon |
| `npm run db:studio` | Browse the database in a local GUI |
| `npm run seed` | Rebuild the demo data (idempotent) |
| `npm test` | Vitest |

## The four acceptance criteria

1. Student **and** external participant register → two distinct tickets, on screen and by email.
2. The same ticket scanned twice, plus a ticket from another event → only the first valid check-in
   is recorded.
3. Event closed → certificate QR verifies publicly → a non-attendee receives no certificate.
4. Seeded feedback → themes trace to real response IDs → a fabricated ID is rejected → recap totals
   match the dashboard.

## Where the important rules live

| Rule | Code |
|---|---|
| Event lifecycle is one-way: draft → published → closed | `src/app/api/events/[id]/status/route.ts` — the expected status is repeated in each UPDATE's WHERE clause. Closed events and published slugs are locked in `src/app/api/events/[id]/route.ts` |
| One registration per email per event | `registrations_event_email_unique` in `src/db/schema.ts` |
| **A person can be checked in only once** | `UNIQUE(check_ins.registration_id)` in `src/db/schema.ts` + the single-statement insert in `src/lib/checkin.ts` |
| A ticket cannot be reused by a different event | the atomic `INSERT … SELECT … ON CONFLICT (registration_id) DO NOTHING` in `src/lib/checkin.ts` (called by `src/app/api/scan/route.ts`, M3) — the same statement requires the matching event and `e.status = 'published'` |
| Manual ticket codes cannot be guessed quickly | `src/app/api/scan/route.ts` — 10 manual attempts per minute per signed-in account |
| Ticket QR carries no personal data | `src/lib/tickets.ts` (random token, only its SHA-256 is stored) |
| A resend can't leak or break a ticket | `src/app/api/events/[id]/resend-ticket/route.ts` — the new token is only emailed, never returned; the old QR stops working; a failed send restores it |
| Certificates only for checked-in attendees of a closed event | `src/lib/certificates.ts` — `insertCertificateIfEligible()` does one `INSERT … SELECT` joining `check_ins` and requiring `events.status = 'closed'`; the generate route also returns 409 until the event is closed |
| One certificate per attendee, even if Generate is clicked twice at once | `UNIQUE(certificates.registration_id)` in `src/db/schema.ts` + `ON CONFLICT (registration_id) DO NOTHING` in `src/lib/certificates.ts` |
| Certificate URLs cannot be guessed, and verification leaks no personal data | `generateVerificationCode()` uses 16 random bytes (22 base64url chars); `getCertificateByCode()` selects only name, event, status and dates; `/verify/[code]` and `/api/verify/[code]` never include email, phone, roll number or ticket token |
| Revocation takes effect immediately, and the PDF is never stale | The PDF is drawn on demand (`buildCertificatePdf()` in `src/lib/certificates.ts`); `PATCH /api/certificates/[code]` flips status; the PDF route and verify page read the row live |
| AI cannot invent evidence | `src/lib/feedback.ts` (M5) — every cited response ID is checked against the DB |

## Docs

- [`docs/01-workflow.md`](docs/01-workflow.md) — plan, milestones, week-by-week schedule
- [`docs/02-architecture.md`](docs/02-architecture.md) — data model, race-condition fix, AI pipeline, file map
- [`docs/03-demo-and-acceptance.md`](docs/03-demo-and-acceptance.md) — acceptance matrix, demo scripts, judge Q&A
