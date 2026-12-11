# Credence — Project Workflow

> One line: **Credence runs a college event end-to-end** — organizer creates an event → participants register from a public link → each gets a unique QR ticket by screen and email → staff scan tickets at the door → checked-in attendees get a PDF certificate with a verification QR → anyone can scan that QR to confirm the certificate is genuine → feedback is clustered into themes by AI and double-checked by the backend.

**Credence is a website, not a mobile app.** It is a responsive web application that runs in any browser — desktop for organizers, phone for staff scanning. There is no Android/iOS app and no browser extension. The "scanner" is simply a page on the website that uses the device camera (browsers require HTTPS or `localhost` for camera access).

This document is the plan. It answers *what we build, in what order, and what "finished" looks like*.
The technical detail lives in `02-architecture.md`, and the presentation/judging plan lives in `03-demo-and-acceptance.md`.

---

## 1. What the app actually is (in plain words)

Credence replaces five manual things a fest organizer does today:

| Manual today | Credence does it |
|---|---|
| Google Form for registrations | Public event page with a registration form (student + external) |
| Excel sheet of participants | Database with a participant list per event |
| Checking names at the gate | Staff opens a camera scanner, scans the ticket QR, attendance is recorded once |
| Making certificates one by one | One click generates a PDF certificate per **checked-in** attendee |
| "Is this certificate real?" | Public verification page reached by the QR on the certificate |

The two "hard" parts that make this a good project (and not just a CRUD app):

1. **Duplicate check-ins (race condition).** Two staff scan the same ticket at the same moment. Both requests see "not checked in yet". The database must guarantee only one succeeds — enforced with a unique constraint, not with `if` statements in JavaScript.
2. **AI that cannot lie.** The AI groups feedback into themes and must cite real response IDs (`R001`, `R014`). The backend verifies every ID against the database, throws away invented ones, and the final recap is assembled from *verified themes + SQL-calculated numbers*, never from AI-guessed numbers.

---

## 2. The three users

**Organizer (admin)**
Logs in → creates an event (name, description, date, venue, registration deadline) → publishes it → copies the public link → watches registrations and attendance → closes the event → generates and emails certificates → reads the AI feedback recap.

**Staff (scanner)**
Has a staff account created by the organizer. Opens `/scan`, picks the event they are working, scans QR codes (or types the short ticket code as a fallback). Sees green = checked in, amber = already checked in, red = invalid/other event.

**Participant (student or external)**
Opens the public event link, registers with the right fields, instantly sees a ticket with a QR code, also receives it by email. After the event, if they attended, they receive a certificate PDF whose QR opens a public verification page.

Nobody needs an account to register or to verify a certificate. Accounts exist only for organizer and staff.

---

## 3. What "finished" means — submission checklist

The project is not "done" when the code runs. It is done when **all four acceptance criteria can be demonstrated live**:

- [ ] **AC1** — A student and an external participant register; each gets a *different* ticket, shown on screen and delivered by email.
- [ ] **AC2** — The same ticket is scanned twice and a ticket from another event is scanned; the dashboard records only the one valid first check-in.
- [ ] **AC3** — The event is closed; the certificate QR is scanned; the attendee who never checked in has **no** certificate.
- [ ] **AC4** — Seeded feedback with repeated themes and one unsupported claim: a theme traces back to real response IDs, a fabricated response ID is rejected in the UI, and recap totals equal the dashboard totals.

Plus the non-demo deliverables:

- [ ] Deployed URL (Vercel + Neon) that works on a phone.
- [ ] `README.md` with setup steps and the demo script.
- [ ] Seed script so anyone can reproduce the demo in 2 minutes.
- [ ] Tests for the risky logic (ticket tokens, duplicate check-in, AI ID validation).
- [ ] Screenshots of every screen (for the report).

---

## 4. Tech stack — and what each piece is for

Use exactly what the problem statement recommends. Do not add extra tools. The "Frontend / Backend / Database" split in the brief maps to a single Next.js website: the pages are the frontend, the route handlers are the backend.

| Layer | Tool | What it does in this project (plain words) |
|---|---|---|
| Framework | **Next.js (App Router) + TypeScript** | One website project that contains both the pages and the backend API. Pages are server components that talk to the database; API routes are small functions at `/api/...`. |
| Styling | **Tailwind CSS + shadcn/ui** | Tailwind = utility classes for layout/colour. shadcn/ui = ready-made accessible components (buttons, dialogs, tables, toasts) copied into our repo. |
| Validation | **Zod** | Describes the exact shape of every input (registration form, scan request, AI output). If data doesn't match, the request is rejected before it touches the database. |
| Database | **PostgreSQL on Neon** (free tier) | Stores events, registrations, check-ins, certificates, feedback. Chosen because it gives us real constraints (UNIQUE, foreign keys) — which is exactly how we beat the race condition. |
| ORM | **Drizzle ORM** | Type-safe way to write SQL from TypeScript. It generates migrations and lets us drop to raw SQL for the metrics queries ("compute metrics in SQL"). |
| QR codes | **`qr-scanner`** (read, browser) + **`qrcode`** (generate, server) | `qr-scanner` opens the camera and decodes a ticket QR. `qrcode` renders the ticket QR and the certificate QR as images. |
| PDFs | **`pdf-lib`** | Draws the certificate PDF (name, event, date, QR image) in code. No design tool needed. |
| Email | **Nodemailer + Brevo SMTP** (free tier) | Sends the ticket and the certificate. In dev we *also* log every email to the console and save it as a file, so the demo never depends on the internet. |
| AI | **Vercel AI SDK + Zod schema** (Google Gemini free tier by default) | The model is asked to return *structured JSON* (themes + response IDs), not free text, so it can be validated. A keyword fallback runs if there is no API key. |
| Tests | **Vitest** (logic) + **Playwright** (browser flow) | Vitest proves the race condition and the AI-ID validation work. Playwright clicks through register → scan → close → verify. |
| Hosting | **Vercel** | Deploy the website. Neon is the database. Both have free tiers. |

> If your college mandates Supabase instead of Neon, only `DATABASE_URL` and the connection file change — the schema and all code stay the same.

**Accounts you will need to create (all free):** GitHub, Vercel, Neon, Google AI Studio (Gemini key), Brevo (email). I will tell you exactly when each is needed.

---

## 5. The build order (milestones)

Each milestone ends with something you can *see* and *prove*. Never start the next milestone before the current one's "prove it" step passes.

| # | Milestone | What gets built | Prove it by |
|---|---|---|---|
| **M0** | Foundations | Repo, Next.js app, Neon database, Drizzle schema + migration, seed script, login | You can log in as organizer; seed data appears in the DB |
| **M1** | Events | Organizer dashboard: create / edit / publish / close events; public event page | Create "TechFest 2027", publish it, open the public link in a private window |
| **M2** | Registration + tickets | Registration form (student / external), duplicate guard, ticket token, confirmation page with QR, email | Register a student and an external person; two different tickets; two emails |
| **M3** | Scanning | Staff accounts, camera scanner page, manual code fallback, atomic check-in, live attendance table | Scan the same ticket twice at once → exactly one success; scan another event's ticket → rejected |
| **M4** | Certificates | Close event, generate PDFs only for checked-in attendees, email with attachment, public `/verify/[code]` page | Close event, scan the certificate QR on a phone, see name + status + event; non-attendee has no certificate |
| **M5** | Feedback + AI recap | Anonymous feedback form, PII cleaning, AI theme clustering, response-ID validation, recap assembled from verified data | Run the seeded feedback; see themes with real IDs; the fabricated ID is rejected; totals match |
| **M6** | Hardening + demo | Tests, accessibility pass, error states, deploy, README, rehearsal | Full 8-minute demo runs twice without touching the code |

### Your actual timeline: 3 weeks with weekly evals (10 → 31 December)

The recruitment drive has weekly mentor evals, a mid evaluation, and a final evaluation at the end of December. That changes the order of work: **whatever gets evaluated first must be built first**, even if it is less impressive to look at.

| When | What you show at that eval | Milestones |
|---|---|---|
| **Week 1** (10–16 Dec) — mentor eval #1 | Organizer logs in, creates and publishes TechFest 2027, opens the public link. A student and an external participant register and both see a QR ticket on screen. Schema diagram on one slide. | M0, M1, M2 (email may still be the dev outbox) |
| **Week 2** (17–23 Dec) — **mid eval** | Scanner: green / amber / red. The double-scan proof (two simultaneous scans → one check-in). Attendance table with SQL metrics. If ready: close event + one certificate PDF. | M3, M4 |
| **Week 3** (24–29 Dec) — mentor eval #3 | Certificates + public verification page. AI feedback themes with response-ID chips, rejected fake ID, recap totals matching the dashboard. Deployed URL. | M5, first half of M6 |
| **Final eval** (30–31 Dec) | The full 8-minute demo from `03-demo-and-acceptance.md`, twice, on the deployed site and on a phone. Tests green. | M6 complete |

If your actual eval dates differ, keep the row order and shift the dates. The **order** matters more than the calendar.

### Day-by-day plan for week 1 (the most important week)

Assume 2–3 focused hours per day. Each day ends with something visible.

| Day | Work | End-of-day proof |
|---|---|---|
| **Thu 10** | Create accounts (GitHub, Neon, Vercel, Gemini, Brevo); scaffold Next.js + TypeScript + Tailwind + shadcn; first commit | `npm run dev` shows the home page |
| **Fri 11** | Database schema in Drizzle (users, events, registrations, check_ins, certificates); run migration on Neon | Tables visible in Neon; schema diagram saved |
| **Sat 12** | Login + sessions + role guard + organizer layout | Organizer can log in and see an empty dashboard |
| **Sun 13** | Event create/edit + publish/close + public event page | Publish "TechFest 2027" and open its public link in incognito |
| **Mon 14** | Registration API: Zod, duplicate guard, ticket token + human code | A registration row exists with a hashed token |
| **Tue 15** | Ticket confirmation page with QR + email (Brevo, with dev outbox as backup) | Two registrations, two different QRs, two emails |
| **Wed 16** | Buffer, fix what broke, rehearse eval #1 (3 minutes) | Eval #1 demo runs without touching code |

Weeks 2 and 3 are managed by milestone, not by day: finish M3 before starting M4; finish M4 before starting M5.

### If something slips (cut in this order)

1. **Email** behind → keep the dev outbox, show the saved `.html` email. Do not block the milestone.
2. **Staff accounts** behind → one shared staff passcode (still session-protected).
3. **Editable recap** behind → show the generated recap read-only.
4. **Playwright** behind → keep the Vitest tests for the race condition and the AI-ID validation.

**Never cut:** the UNIQUE check-in constraint, certificate verification, and AI response-ID validation. Those are the three things the brief and the mentors care about.

---

## 6. How we will work together

You do not need to write code. Your jobs are:

1. **Create the accounts** when I ask (GitHub, Neon, Vercel, Gemini, Brevo).
2. **Run one command** when I give it (`npm run dev`, `npm run db:migrate`, `npm run seed`).
3. **Look at the screen** and tell me what is wrong in plain words ("the QR is blurry", "it says invalid when I scan").
4. **Rehearse the demo** with me.
5. **Record a 2-minute screen clip** the day before every mentor eval, so you always have a fallback if the live demo misbehaves.

My jobs are: all code, the database schema, the seed data, the tests, the README, and explaining each file when it is created. Every milestone I will give you a short "what this part does" note in chat, not just a code dump.

**Weekly rhythm (because of the evals):**

- **Monday:** I hand you the week's milestone list and the accounts/commands you need.
- **Mid-week:** you send me a screenshot or a one-line problem report; I fix and explain.
- **Day before eval:** frozen code, seeded data, a 3-minute rehearsal, and a recorded clip.
- **After eval:** we write down every question the mentor asked; those become next week's priorities.

**Rule:** one milestone at a time. A big-bang delivery at the end is how student projects fail.

---

## 7. What we deliberately do NOT build

The Credence brief has optional features. We skip all of them for the first version:

- Offline check-in + reconciliation screen.
- Custom certificate templates and batch email campaigns.
- Capacity limits / waitlists.
- Realtime sockets (we poll or refresh; the DB constraint is what matters).

They are listed in `03-demo-and-acceptance.md` as "future work" — saying *why* you skipped them earns more marks than a half-built extra feature.

---

## 8. Confirmed decisions (10 Dec 2026)

| Decision | Value |
|---|---|
| Product type | **Website** (responsive web app). No mobile app, no browser extension. |
| Stack | Exactly as prescribed in the brief: Next.js App Router, React, TypeScript, Tailwind, shadcn/ui, Node route handlers, Zod, PostgreSQL (Neon), Drizzle, Vercel AI SDK, `qr-scanner`, `pdf-lib` |
| Timeline | Build 10–29 Dec, final eval 30–31 Dec, weekly mentor evals + mid eval |
| Email | **Brevo free tier** over SMTP, with a local dev outbox as fallback |
| Scope | All four acceptance criteria; optional features documented as future work |

**Still needed from you (not blocking the start):**

1. The **exact eval dates** — I will shift the week boundaries to match.
2. **Team size** — if more than one person, use the 3-person split in `03-demo-and-acceptance.md`.
3. **College name / logo** for the certificate header (a placeholder works until the final week).

Next: read `02-architecture.md` for the data model, the race-condition fix, and the file-by-file map.
