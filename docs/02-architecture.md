# Credence — Architecture & Code Map

This file explains **how the app is put together** and **what each part of the code does**, in plain language. Read `01-workflow.md` first for the plan.

> "App" here means **web application** — a website. Credence is one responsive Next.js site: organizers use it on a laptop, staff use the `/scan` page on a phone. There is no native mobile app and no browser extension. The only device feature involved is the camera, which the browser exposes to the scanner page over HTTPS (or `localhost` during development).

---

## 1. The shape of the system

```
                     ┌──────────────────────────────────────────────┐
                     │              Next.js app (Vercel)            │
                     │                                              │
  Participant ──────►│  Public pages      Organizer pages    Staff  │
  (no account)       │  /e/[slug]         /organizer/*       /scan   │
                     │  /e/[slug]/ticket  (login required)   (login)│
  Organizer ────────►│  /verify/[code]                              │
  Staff ────────────►│                                              │
                     │  Route Handlers  ── Zod validation on input  │
                     └───────────────┬──────────────────────────────┘
                                     │ Drizzle ORM (SQL)
                                     ▼
                     ┌──────────────────────────────────────────────┐
                     │        PostgreSQL (Neon)                     │
                     │  events · registrations · check_ins          │
                     │  certificates · feedback · themes · recaps   │
                     │  UNIQUE constraints = the real safety net    │
                     └──────────────────────────────────────────────┘
                          │                    │              │
                    QR generation        AI (Gemini)     SMTP email
                    pdf-lib              feedback        tickets +
                                         clustering      certificates
```

Everything is one deployable Next.js project. There is no separate backend server. "Backend" = the `app/api/**` route handlers plus the `db/` and `lib/` folders.

---

## 2. One registration, step by step (what talks to what)

1. Participant opens `/e/techfest-2027`.
   → Server component reads the event from Postgres. If the event is `draft` or past its deadline, the form is hidden.
2. They submit the form → `POST /api/events/[id]/register` (public, no login).
   → Zod checks the fields for the chosen participant type.
   → The handler rejects duplicates (`UNIQUE(event_id, email)`).
   → It generates a random **ticket token**, stores only its **SHA-256 hash**, plus a short human code `TICKET-83921`.
   → It writes the registration row and returns the token.
3. The browser redirects to `/e/[slug]/ticket/[token]`.
   → That page shows the QR (generated from the token) and the short code.
   → In parallel the handler sent the same QR by email.
4. At the venue, staff opens `/scan`, chooses the event, and scans.
   → `POST /api/scan` with `{ eventId, token }`.
   → One SQL statement checks existence + event + unused and inserts the check-in.
   → Green / amber / red result is shown, and the attendance table refreshes.
5. Organizer clicks **Close event** → `POST /api/events/[id]/close`.
   → Event status becomes `closed`; registration is disabled.
6. Organizer clicks **Generate certificates** → `POST /api/events/[id]/certificates`.
   → SQL selects registrations **that have a check-in row**.
   → For each, a certificate row is created with a random public `verification_code`.
   → A PDF is drawn with `pdf-lib` (name, event, date, QR pointing to `/verify/<code>`) and emailed.
7. Anyone scans the certificate QR → `/verify/<code>`.
   → Server looks up the certificate and shows **valid / revoked**, the attendee name, and event details. No login.
8. After the event, participants submit feedback (anonymous) → organizer opens the feedback page → AI clusters it → backend validates the cited IDs → recap is built from verified themes + SQL numbers.

---

## 3. Database model

Eight tables. The constraints in **bold** are the ones that earn marks.

### `users` — organizer and staff accounts
| Column | Notes |
|---|---|
| id | uuid |
| name, email | **email UNIQUE** |
| password_hash | bcrypt hash, never the raw password |
| role | `organizer` or `staff` |
| created_at | |

Why: staff must be *authorized* to scan. Organizer creates staff accounts from the dashboard.

### `events`
| Column | Notes |
|---|---|
| id | uuid |
| slug | **UNIQUE**, used in the public link (`/e/techfest-2027`) |
| name, description, venue | text |
| starts_at | timestamptz |
| registration_deadline | timestamptz |
| status | `draft` → `published` → `closed` |
| created_by | → users.id |
| created_at | |

### `registrations`
| Column | Notes |
|---|---|
| id | uuid |
| event_id | → events.id, `ON DELETE CASCADE` |
| participant_type | `student` or `external` |
| name, email | required |
| college | required |
| roll_number, department | student only (validated) |
| organization | external only (validated) |
| phone | optional, required for external |
| ticket_code | short human fallback, e.g. `TICKET-83921`, **UNIQUE(event_id, ticket_code)** |
| ticket_token_hash | **UNIQUE**, SHA-256 of the QR token |
| created_at | |

**UNIQUE(event_id, email)** — the same email cannot register twice for one event.
**Why store a hash?** If the database leaks, the stored hashes cannot be turned back into working tickets. This is the same idea as password hashing.

### `check_ins` — the attendance record (the race-condition fix)
| Column | Notes |
|---|---|
| id | uuid |
| registration_id | → registrations.id, **UNIQUE** ← the whole trick |
| event_id | → events.id |
| scanned_by | → users.id (which staff member) |
| method | `qr` or `manual` |
| scanned_at | timestamptz |

We do **not** keep a `checked_in` boolean on `registrations`. Attendance = "a `check_ins` row exists". That makes duplicate check-in physically impossible, not just unlikely.

### `certificates`
| Column | Notes |
|---|---|
| id | uuid |
| registration_id | → registrations.id, **UNIQUE** (one certificate per person per event) |
| verification_code | **UNIQUE**, random 22-char code used in the public URL |
| status | `valid` or `revoked` |
| issued_at | |

No PDF is stored. The PDF is drawn on demand from this row, so it always matches the current name/status.

### `feedback` — anonymous responses
| Column | Notes |
|---|---|
| id | uuid |
| event_id | → events.id |
| response_code | `R001`…`R100`, **UNIQUE(event_id, response_code)** |
| comment_raw | exactly what the participant typed |
| comment_clean | after PII stripping; this is what the AI sees |
| submitted_at | |

**No participant id column.** That is what "anonymized" means here — the row cannot be traced back to a registration.

### `feedback_themes` + `feedback_theme_responses`
| `feedback_themes` | `feedback_theme_responses` |
|---|---|
| id, event_id, title, summary, created_at | theme_id → themes.id, feedback_id → feedback.id |

The join table holds only IDs that **passed validation**. It is the proof panel beside each theme.

### `recaps`
| Column | Notes |
|---|---|
| id, event_id | |
| body | editable text the organizer can change |
| stats_json | snapshot of the SQL-calculated numbers used |
| generated_at | |

---

## 4. Tickets, certificates, and secrets

**Ticket token (in the QR):**
```
raw   = crypto.randomBytes(32).toString("base64url")   // ~43 chars, unguessable
store = sha256(raw)                                    // in ticket_token_hash
QR    = the raw token (or a URL that carries it)
```
Contains **no name, email, or roll number**. A screenshot of a ticket can be scanned by anyone, but only a logged-in staff member for *that* event can use it, and only once.

**Human fallback code:** `TICKET-` + 6 random digits, unique per event. Manual entry is rate-limited (e.g. 10 attempts/minute per staff account) so it cannot be brute-forced.

**Certificate verification code:** `crypto.randomBytes(16).toString("base64url")`. The QR encodes `https://<host>/verify/<code>`. The page reveals name + event + valid/revoked — never email, phone, or roll number.

**Sessions:** signed, `HttpOnly`, `SameSite=Lax` cookie containing `{ userId, role }`. Organizer-only routes check `role === "organizer"`; `/scan` and `POST /api/scan` check `role` is organizer or staff.

---

## 5. The race condition — the most important 6 lines of SQL

**The bug:** two scans arrive at the same millisecond.
```
Request A: SELECT ... WHERE checked_in = false  -> not checked in
Request B: SELECT ... WHERE checked_in = false  -> not checked in
Request A: UPDATE ... SET checked_in = true
Request B: UPDATE ... SET checked_in = true     -> double attendance
```
Any "check then write" in JavaScript has this window.

**The fix — one atomic statement:**

```sql
INSERT INTO check_ins (registration_id, event_id, scanned_by, method)
SELECT r.id, r.event_id, $staffId, 'qr'
FROM   registrations r
WHERE  r.ticket_token_hash = $hash
  AND  r.event_id = $eventId
ON CONFLICT (registration_id) DO NOTHING
RETURNING id;
```

- `SELECT` does the existence + event-ownership check.
- `ON CONFLICT (registration_id) DO NOTHING` makes the second transaction a no-op — PostgreSQL serialises the two inserts on the unique index, so exactly one wins.
- `RETURNING id` tells us who won: **a row back = first valid check-in; no row = already used.**

If nothing is returned, a small follow-up query classifies the reason for the UI:

| Situation | HTTP status | UI |
|---|---|---|
| Inserted | 200 | Green — "Checked in: Asha Rao" |
| No insert, hash exists in this event | 409 | Amber — "Already checked in at 10:42 by Rahul" |
| Hash exists but for a **different** event | 422 | Red — "This ticket belongs to another event" |
| Hash not found | 404 | Red — "Invalid ticket" |
| Event not published / closed | 403 | Red — "Event is closed" |

**How we prove it in tests:** fire two `POST /api/scan` calls with `Promise.all` against the same token. Assert `[200, 409]` in some order and exactly one `check_ins` row.

---

## 6. The AI feedback pipeline (5 steps, exactly as the brief describes)

```
feedback table
   │  (1) COLLECT  — every comment saved with a code R001…R100, no user id
   ▼
comment_raw
   │  (2) CLEAN    — regex strips emails, phone numbers, @handles, URLs,
   │                 collapses whitespace; result saved as comment_clean
   ▼
comment_clean  ──► (3) GROUP — AI SDK generateObject with a Zod schema:
   │                        { themes: [{ title, summary, responseIds[] }] }
   ▼
model output (untrusted!)
   │  (4) VALIDATE — every responseId must exist in feedback for THIS event.
   │                 Unknown → dropped and counted. Theme with 0 valid ids → dropped.
   │                 Survivors written to feedback_themes + join table.
   ▼
verified themes + SQL numbers
   │  (5) SUMMARIZE — recap body assembled from verified theme titles/summaries
   │                  and server-calculated figures (registrations, check-ins,
   │                  attendance %, feedback count). AI never supplies a number.
   ▼
recaps.body (editable by organizer)  +  stats_json (frozen proof)
```

Design rules:
- The AI call happens **server-side only**; the API key never reaches the browser.
- Temperature is low; the schema is strict; if the model returns garbage, the call fails and the UI shows "AI unavailable — showing keyword clusters" instead of crashing.
- **Keyword fallback:** if there is no API key or the call fails, a tiny deterministic clusterer groups comments by shared keywords. Same validation code runs on it. This guarantees the demo works offline.
- **Demo of a fabricated ID:** a `DEMO_INJECT_FAKE_ID=1` env flag appends a fake `R999` to the model's output before validation. The UI then shows "1 response ID rejected — not found in this event". This is an honest way to demonstrate the safety net without depending on the model misbehaving.

**Metrics in SQL** (not in JS loops, not from AI):
```sql
SELECT
  (SELECT count(*) FROM registrations WHERE event_id = $1)                AS registered,
  (SELECT count(*) FROM registrations WHERE event_id = $1
      AND participant_type = 'student')                                   AS students,
  (SELECT count(*) FROM check_ins     WHERE event_id = $1)                AS attended,
  round(100.0 * (SELECT count(*) FROM check_ins WHERE event_id = $1)
             / nullif((SELECT count(*) FROM registrations WHERE event_id = $1), 0), 1) AS attendance_pct;
```

---

## 7. File map — what each part of the code does

```
credence/
├─ src/
│  ├─ app/
│  │  ├─ (public)/
│  │  │  ├─ e/[slug]/page.tsx                  Public event page: details, deadline, register form (hides form when closed)
│  │  │  ├─ e/[slug]/ticket/[token]/page.tsx   Confirmation page: big QR, short code, "save this" note, email status
│  │  │  ├─ e/[slug]/feedback/page.tsx         Anonymous feedback form, only after the event starts/closes
│  │  │  └─ verify/[code]/page.tsx             Public certificate check: valid/revoked, name, event, date
│  │  ├─ login/page.tsx                        Single login for organizer + staff; redirects by role
│  │  ├─ organizer/
│  │  │  ├─ layout.tsx                         Auth guard (organizer only) + sidebar nav
│  │  │  ├─ page.tsx                           Event list with status badges and quick stats
│  │  │  ├─ events/new/page.tsx                Create-event form
│  │  │  ├─ events/[id]/page.tsx               Event home: metrics cards, publish/close buttons, public link
│  │  │  ├─ events/[id]/registrations/page.tsx Table of registrations, search, CSV export
│  │  │  ├─ events/[id]/attendance/page.tsx    Live attendance table + "who is missing" list
│  │  │  ├─ events/[id]/certificates/page.tsx  Generate button, issued list, resend email, revoke
│  │  │  ├─ events/[id]/feedback/page.tsx      Themes with response-ID chips, rejected-ID notice, editable recap
│  │  │  └─ staff/page.tsx                     Create/deactivate staff accounts
│  │  ├─ scan/page.tsx                         Staff scanner: event picker, camera view, manual code box, result banner
│  │  └─ api/
│  │     ├─ auth/login/route.ts                Verifies password, sets session cookie
│  │     ├─ auth/logout/route.ts               Clears cookie
│  │     ├─ events/route.ts                    POST create event
│  │     ├─ events/[id]/route.ts               PATCH edit details
│  │     ├─ events/[id]/status/route.ts        Publish / close (with rules: cannot close a draft)
│  │     ├─ events/[id]/register/route.ts      Public registration: Zod, duplicate check, token creation, email
│  │     ├─ events/[id]/metrics/route.ts       SQL metrics used by the dashboard cards
│  │     ├─ events/[id]/certificates/route.ts  Generate PDFs + emails for checked-in only
│  │     ├─ events/[id]/feedback/route.ts      Public feedback submit (rate-limited, one per browser per event)
│  │     ├─ events/[id]/recap/route.ts         Run AI pipeline, return themes + validation report; save recap
│  │     ├─ scan/route.ts                      THE atomic check-in endpoint (see §5)
│  │     ├─ certificates/[code]/pdf/route.ts   Streams the PDF (verification code acts as the secret)
│  │     └─ verify/[code]/route.ts             JSON lookup used by the verify page
│  ├─ db/
│  │  ├─ schema.ts                             All tables, relations, and UNIQUE constraints
│  │  ├─ index.ts                              Neon connection (one pooled client)
│  │  └─ migrations/                           Generated SQL; committed to git
│  ├─ lib/
│  │  ├─ auth.ts                               Password hashing, session read/write, role guards
│  │  ├─ tickets.ts                            Generate token, hash it, human code, lookup by hash
│  │  ├─ qr.ts                                 Token → PNG/SVG data URL for screens and PDFs
│  │  ├─ certificates.ts                       pdf-lib layout: border, name, event, date, QR, "verify at …"
│  │  ├─ email.ts                              Templates for ticket + certificate; SMTP send; dev outbox writer
│  │  ├─ feedback.ts                           Cleaning, AI call with Zod schema, ID validation, keyword fallback
│  │  ├─ recap.ts                              Stats SQL + deterministic recap text + editable save
│  │  ├─ validation.ts                         Every Zod schema in one place (forms, scan, login, AI output)
│  │  └─ rate-limit.ts                         Small in-memory limiter for manual codes and feedback
│  ├─ components/
│  │  ├─ ui/                                   shadcn/ui primitives (button, card, table, dialog, toast…)
│  │  ├─ ticket-card.tsx                       QR + short code + download link
│  │  ├─ scanner.tsx                            qr-scanner wrapper with camera permission/error states
│  │  ├─ theme-card.tsx                        Theme + response-ID chips; clicking a chip shows the comment
│  │  └─ stat-card.tsx                         Dashboard metric tile
│  └─ styles/globals.css
├─ scripts/
│  ├─ seed.ts                                  Creates organizer, staff, 2 events, registrations, check-ins, feedback
│  └─ outbox/                                  Dev emails saved as .html so you can show them without internet
├─ tests/
│  ├─ tickets.test.ts                          Token uniqueness, hash lookup, no PII in payload
│  ├─ checkin.test.ts                          Parallel double-scan → one row; cross-event rejected
│  ├─ feedback.test.ts                          Fake ID rejected; theme dropped when all IDs invalid; PII stripped
│  └─ e2e/flow.spec.ts                         Playwright: register → scan → close → verify
├─ drizzle.config.ts
├─ .env.example
└─ README.md                                   Setup, seed, demo script, screenshots
```

**Rules of thumb for reading the code later:**
- A **page** (`app/**/page.tsx`) decides what the user sees.
- A **route handler** (`app/api/**/route.ts`) is the only place that writes data, and it always validates with Zod first.
- **`lib/`** holds logic that is used by more than one page, so the same rule is never written twice.
- **`db/schema.ts`** is the single source of truth for the database. Change it → generate a migration → the database follows.

---

## 8. Environment variables

```env
DATABASE_URL=postgresql://...neon.tech/credence?sslmode=require
SESSION_SECRET=<32+ random bytes, base64>
PUBLIC_BASE_URL=http://localhost:3000          # becomes https://…vercel.app in prod
NEXT_PUBLIC_DEMO_MODE=0                        # 1 adds demo helpers (fake-ID injection, fast seed)

# Email (choose one)
SMTP_HOST=smtp-relay.brevo.com
SMTP_PORT=587
SMTP_USER=...
SMTP_PASS=...
MAIL_FROM="Credence <events@yourdomain>"
DEV_OUTBOX=1                                   # 1 = also write every email to scripts/outbox/

# AI (optional — keyword fallback runs if empty)
GOOGLE_GENERATIVE_AI_API_KEY=...
AI_MODEL=gemini-2.0-flash
```

`.env.example` is committed; `.env.local` is never committed.

---

## 9. Seed data (so the demo is reproducible)

`npm run seed` creates:

- 1 organizer (`organizer@credence.test` / `demo1234`) and 1 staff (`staff@credence.test` / `demo1234`).
- **TechFest 2027** — published, 40 registrations (28 students, 12 external), 24 checked in, 12 feedback comments with 3 obvious themes (speakers, wifi, venue) and 2 one-off comments.
- **Workshop: Intro to Rust** — published, 8 registrations, 3 checked in, 6 feedback comments. Used to prove "ticket from another event is rejected".
- One registration in TechFest 2027 deliberately **not** checked in — the person used in AC3 to show "no certificate".
- Feedback fixture containing a claim with no supporting response (e.g. "the food was amazing" when nobody mentioned food) and a fake `R999` injected in demo mode.

Everything is idempotent: re-running the seed resets the demo state.

---

## 10. Testing strategy (what is worth testing)

| Test | Why it matters | Tool |
|---|---|---|
| Token generation: 10k tokens unique, hash matches, payload has no email | Ticket security claim | Vitest |
| `Promise.all([scan, scan])` → one 200, one 409, one row | The race condition — the headline feature | Vitest + real DB (or Neon branch) |
| Cross-event token → 422 | AC2 | Vitest |
| Feedback: injected `R999` → rejected list contains R999; theme with only fake IDs dropped | AC4 | Vitest (fixture, no live AI) |
| PII cleaner removes emails/phones | Privacy claim | Vitest |
| Register → scan → close → verify URL → PDF 200 | End-to-end sanity | Playwright |
| Verify page shows revoked status after revoke | Certificate lifecycle | Playwright |

Run: `npm test` (Vitest) and `npm run test:e2e` (Playwright). Both must be green before M6 ends.

---

## 11. Accessibility & UX requirements (judges look for these)

- Every form field has a real `<label>`; errors are announced with `aria-describedby` and linked to the field.
- Scanner result is not colour-only: text says "Checked in", "Already checked in", "Invalid ticket".
- Scanner has a manual-code path when camera permission is denied or unavailable.
- Keyboard: dialog close, table actions, and QR modal are reachable and escapable by keyboard.
- Contrast ≥ 4.5:1 for text; touch targets ≥ 44×44 px on the scanner page (it is used on phones).
- Empty states: no registrations yet, no feedback yet, no certificate for this code, event closed.

---

## 12. Known failure points and how we handle them

| Risk | Handling |
|---|---|
| Camera does not work in the demo room | Manual ticket-code fallback is in the same screen; also pre-loaded demo tickets |
| Email provider blocks the demo | `DEV_OUTBOX=1` writes every email as a `.html` file we can open and show |
| AI quota/rate limit | Keyword fallback + fixtures; the pipeline never depends on the model being up |
| Neon cold start latency | Keep the connection warm with a `/api/health` ping before the demo |
| Duplicate registration by the same person | `UNIQUE(event_id, email)` returns a friendly "already registered" message with a "resend ticket" link |
| Certificate forged by editing the URL | Verification codes are 22 random chars; codes are not sequential and not derived from the name |
| Two organizers close/generate at once | Generation is idempotent — `UNIQUE(registration_id)` on certificates; second run skips existing ones |

---

Next: `03-demo-and-acceptance.md` — the exact demo script, who says what, and the judge Q&A.
