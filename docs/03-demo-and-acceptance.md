# Credence — Acceptance Criteria, Demo Script & Judge Prep

The build plan is in `01-workflow.md`. The code map is in `02-architecture.md`. This file is about **proving it works** on demo day.

---

## 1. Acceptance criteria → where it lives → how to prove it

| # | Criterion (from the brief) | Screen / code that satisfies it | Proof in the demo |
|---|---|---|---|
| **AC1** | Register a student and an external attendee; each gets a distinct ticket on screen and by email | `/e/[slug]` form → `POST /api/events/[id]/register` → `/e/[slug]/ticket/[token]` + `lib/email.ts` | Two browser windows, one student + one external. Show two different QR codes and two emails in the inbox |
| **AC2** | Scan one ticket twice, try a ticket from another event; only the valid first check-in is recorded | `POST /api/scan` + `UNIQUE(check_ins.registration_id)` + `ON CONFLICT DO NOTHING` | Scan green → scan amber → cross-event red → attendance count stays at 1 |
| **AC3** | Close the event, scan the certificate's verification QR; attendee who missed check-in receives no certificate | `/organizer/events/[id]/certificates` + `/verify/[code]` | Close → generate → open certificate PDF → verify page shows name + valid. The deliberately absent attendee has no certificate row and no email |
| **AC4** | Seeded feedback with repeated themes and one unsupported claim; trace a theme to responses; reject a fabricated ID; recap totals match dashboard | `/organizer/events/[id]/feedback` + `lib/feedback.ts` + `lib/recap.ts` | Click a theme's `R014` chip → see the comment. Show "1 ID rejected (R999)". Compare recap "24 of 40 attended" with the dashboard card |

**Also required by the brief, and easy to forget:**

- [ ] Registration and attendance metrics are computed **in SQL**, not by counting arrays in JavaScript. Show `src/app/api/events/[id]/metrics/route.ts` or the query in `lib/recap.ts`.
- [ ] Public registration works for **both** student and external participant from the **same** link.
- [ ] Tickets are emailed **and** displayed.
- [ ] Certificates are only for **checked-in** attendees and only after the event is **closed**.
- [ ] Certificate verification is **public** (open in a private window / phone, not logged in).
- [ ] Feedback is **anonymized** (no participant ID column) and **cleaned** before the AI sees it.
- [ ] The app does not break when the AI is unavailable (keyword fallback).

---

## 2. Before the demo — 15-minute setup checklist

1. `npm run seed` → resets the demo data (2 events, 40 + 8 registrations, feedback, check-ins).
2. Confirm these accounts work: `organizer@credence.test` / `demo1234`, `staff@credence.test` / `demo1234`.
3. Open **three** windows:
   - **Window A** — organizer dashboard (normal window).
   - **Window B** — public event page in incognito (student registration).
   - **Window C** — second incognito profile or a phone (external registration + staff scanner).
4. Warm the Neon database: hit `/api/health` once (cold start can add 3–5 seconds).
5. Have the **two seeded ticket QR images** on the desktop as PNG files — if the camera fails, show them on a phone and scan with a second phone, or use the manual code.
6. Have `DEV_OUTBOX=1` and the `scripts/outbox/` folder open so you can show the emails even without internet.
7. Set `NEXT_PUBLIC_DEMO_MODE=1` and `DEMO_INJECT_FAKE_ID=1` for the AI part.
8. Zoom the browser to 110–125% so the judges can read the screen.
9. Rehearse twice with a timer. Target **8 minutes**, hard stop at 10.

---

## 2b. The 3-minute versions for weekly evals

The 8-minute script below is for the **final** eval. Weekly mentor evals get a shorter, honest version — show what works, name what is next.

### Week 1 — "The lifecycle has started"
1. Organizer logs in (5 s) → **TechFest 2027** is published → copy public link.
2. Open the link in incognito → register a student → **ticket with QR appears**.
3. Register an external participant in a second window → **different ticket**.
4. Show the email (inbox or dev outbox).
5. One line on the schema: "8 tables; the unique constraints are what make the next milestones safe."
6. Say what is next: "Next week: scanning and the duplicate check-in guarantee."

### Week 2 (mid eval) — "The hard part works"
1. Scan a ticket → green.
2. Scan it again → amber, with time and staff name.
3. Scan another event's ticket → red.
4. Run the parallel double-scan test on screen → one green, one amber, one row in the database.
5. Show attendance metrics (SQL-derived) beside the registrations table.
6. Say what is next: "Certificates and public verification."

### Week 3 — "The trust loop is complete"
1. Close event → generate certificates → open one PDF.
2. Scan its QR on a phone → public verify page, no login.
3. Show the non-attendee has no certificate.
4. Run the AI feedback analysis → click a response-ID chip → show the rejected `R999`.
5. Compare recap totals with the dashboard cards.

### If a feature is not ready
Do not fake it. Say: *"This part is not done; here is the design and here is where it stands."* Show the relevant section of `02-architecture.md`. Mentors score understanding and steady progress higher than a broken demo with a hidden gap — and an honest gap today is a fixable item tomorrow.

---

## 3. The 8-minute demo script

### 0:00 — 0:40 · The problem (no screen, or the before/after slide)
> "A college fest today runs on a Google Form, an Excel sheet, a volunteer with a highlighter at the gate, and certificates made one by one in Canva. Credence replaces that whole chain with one link: register → QR ticket → scan at the door → verified certificate. The two hard problems are **preventing double check-ins when two volunteers scan the same ticket at once**, and **making sure the AI never invents feedback that wasn't given**."

### 0:40 — 1:30 · Organizer creates and publishes (Window A)
- Log in as organizer → open **TechFest 2027** (or create a new event live if time allows).
- Point at: name, venue, date, **registration deadline**, status badge `Published`.
- Click **Copy public link** → paste it into Window B.

### 1:30 — 3:00 · Two registrations, two tickets (AC1)
- Window B: register as **student** (name, email, college, roll number, department).
- Window C: register as **external** (name, email, college, organization, phone).
- Show both confirmation pages side by side: **different QR codes**, **different short codes** (`TICKET-…`).
- Switch to the inbox / `scripts/outbox/`: two emails with the same tickets.
- Say: "The QR contains a random 32-byte token. The database stores only its SHA-256 hash, so the ticket carries no personal data and a database leak can't produce working tickets."

### 3:00 — 4:40 · Scanning and the race condition (AC2)
- Window C → `/scan` as staff → choose **TechFest 2027**.
- Scan the student's ticket → **green: Checked in — Asha Rao**.
- Scan the **same** ticket again → **amber: Already checked in at 10:42 by Rahul**.
- Scan a ticket from **Intro to Rust** → **red: This ticket belongs to another event**.
- Point at the attendance dashboard: 1 new check-in, not 3.
- **Then the money shot:** open two staff windows side by side and scan the *same unused* ticket at the same moment (or run `npm run test:race` on screen). One turns green, one turns amber, and the database shows exactly one row.
- Say: "This is not enforced by an `if` in JavaScript — two requests could both pass that. It's enforced by a `UNIQUE` constraint on `registration_id` plus `INSERT … ON CONFLICT DO NOTHING`, so PostgreSQL itself serialises the two writes."

### 4:40 — 6:00 · Close, certificates, public verification (AC3)
- Back in Window A: **Close event** → status badge changes, public form is disabled.
- **Generate certificates** → "24 certificates generated, 24 emails sent".
- Open one certificate PDF: name, event, date, QR.
- Scan the certificate QR with a phone → `/verify/<code>` opens **without logging in**: "Valid certificate — Asha Rao — TechFest 2027 — 12 Feb 2027".
- Show the participant who never checked in: no certificate row, no email. (Filter the registrations table by "Not attended".)
- Optionally revoke one certificate → refresh verify page → **Revoked**.

### 6:00 — 7:30 · AI feedback, with the safety net (AC4)
- Open **Feedback** for TechFest 2027 → **Run analysis**.
- Three themes appear, each with response-ID chips: *Great speakers (R003, R007, R011)*, *Poor Wi-Fi (R002, R008, R015)*, *Venue hard to find (R005, R019)*.
- Click `R015` → the original comment is shown beside the theme ("evidence").
- Point at the amber notice: **"1 response ID rejected — R999 not found in this event."** Say: "The model is allowed to suggest; the backend decides. Any ID that isn't in our database is thrown away, and a theme with zero valid IDs is dropped entirely."
- Bottom recap: "24 of 40 registrations attended (60%). 12 responses clustered into 3 themes." Compare with the dashboard cards — same numbers, because the numbers come from SQL, not from the model.
- Edit one sentence in the recap and save → "the organizer stays in control of the final wording."

### 7:30 — 8:00 · Close
> "Everything you saw is enforced at the database level: one check-in per registration, one certificate per attendee, one ticket per registration. The AI is used only where it helps — grouping text — and every claim it makes is checked against real rows before it reaches the screen. Next, we'd add offline check-in with a reconciliation screen and custom certificate templates."

---

## 4. Judge Q&A — short, confident answers

**"Why hash the ticket token? Why not store it?"**
> Same reason passwords are hashed: the QR is a bearer credential. If the table leaks, the hashes are useless. We don't need the raw token after the QR is generated — we only need to compare hashes on scan.

**"How exactly do you prevent two staff scanning at once?"**
> `check_ins.registration_id` is `UNIQUE`. The scan is a single `INSERT … SELECT … ON CONFLICT DO NOTHING RETURNING id`. PostgreSQL serialises the conflicting inserts; exactly one returns a row, the other gets nothing and we report "already checked in". No read-then-write window.

**"What if the same person registers twice?"**
> `UNIQUE(event_id, email)`. The API returns a friendly message and a "resend my ticket" link instead of creating a second row.

**"How do you know the AI didn't make up a response ID?"**
> The model returns structured JSON. We filter every `responseId` against the `feedback` table for that event. Unknown IDs are dropped and counted, and the count is shown in the UI. Themes with no surviving IDs are removed. Only validated IDs are written to the join table.

**"How do you know the AI didn't make up the numbers in the recap?"**
> It never produces numbers. Registration/attendance figures come from a SQL query; the recap text is assembled from those figures plus verified theme titles. `stats_json` stores the snapshot so the recap can be audited later.

**"Is the feedback really anonymous?"**
> The `feedback` table has no participant or registration column — only an event id and a per-event code like `R014`. We also strip emails, phone numbers, URLs, and handles before sending text to the model.

**"Why not store the PDFs?"**
> Generating on demand means the certificate always reflects the current name and revocation status, and there's no file storage to leak or lose. The verification code is the capability.

**"What stops someone from guessing a certificate URL?"**
> The code is 16 random bytes (~22 base64 characters). Sequential or name-derived codes would be guessable; ours are not.

**"What happens if the AI API is down during the fest?"**
> The pipeline catches the error and falls back to deterministic keyword clustering. Validation is the same code path, so the safety guarantees don't change.

**"What about SQL injection / XSS?"**
> All queries go through Drizzle/parameterised SQL. React escapes output by default; we don't use `dangerouslySetInnerHTML` for user content.

**"Why is scanning restricted to staff?"**
> A ticket is a bearer token — anyone holding the QR could otherwise mark attendance. `/scan` and `POST /api/scan` require a staff or organizer session, and the server checks the ticket belongs to the event being scanned.

**"What would you do with more time?"**
> Offline check-in with a reconciliation screen, capacity limits + waitlist, custom certificate templates, batch email, and realtime attendance instead of polling.

---

## 5. Evidence to capture for the report

Take numbered screenshots as you go — they double as the report's figures:

1. Organizer dashboard with events and statuses.
2. Event creation form.
3. Public event page with registration form.
4. Student ticket (QR + short code) and the email.
5. External ticket (different code) and the email.
6. Scanner green / amber / red results (three shots).
7. Two simultaneous scans + database row count (screenshot of the test output is fine).
8. Attendance dashboard with SQL-derived metrics.
9. Closed event + "Generate certificates" result.
10. Certificate PDF.
11. Public verification page (valid and revoked).
12. Registrations table filtered to "Not attended" showing no certificate.
13. Feedback themes with response-ID chips.
14. Rejected-ID notice.
15. Recap with totals matching the dashboard.
16. Terminal: `npm test` all green.

---

## 6. If you have teammates — a 3-person split

| Person | Owns | Files |
|---|---|---|
| **A — Data & backend** | Schema, migrations, registration, scan endpoint, race condition, SQL metrics | `db/`, `lib/tickets.ts`, `api/scan`, `api/*/register`, `api/*/metrics` |
| **B — Frontend & UX** | All pages, forms, scanner UI, accessibility, responsive design | `app/**/page.tsx`, `components/`, Tailwind |
| **C — Certificates, AI & QA** | PDF, email, verify page, feedback pipeline, tests, seed, deploy | `lib/certificates.ts`, `lib/email.ts`, `lib/feedback.ts`, `lib/recap.ts`, `tests/`, `scripts/seed.ts` |

Everyone reviews the demo script. One person drives the laptop, one narrates, one handles the phone/camera.

---

## 7. Definition of done

- [ ] All four ACs demonstrated live, twice, in under 10 minutes.
- [ ] `npm run build` succeeds with no type errors.
- [ ] `npm test` and `npm run test:e2e` green.
- [ ] Deployed URL works on a phone over HTTPS (camera requires HTTPS; localhost is the only exception).
- [ ] Public pages work in a private window with no session.
- [ ] AI-down path tested by removing the API key.
- [ ] Email path tested both with SMTP and with `DEV_OUTBOX=1`.
- [ ] README has setup, seed, demo steps, and the architecture diagram.
- [ ] Screenshots captured and named by figure number.
- [ ] Optional features listed as "future work" with one sentence each on why they were skipped.

---

## 8. Future work (mention, don't build)

| Feature | One-line reason it was deferred |
|---|---|
| Offline check-in + reconciliation | Needs a local queue and conflict-resolution UI; the online path already proves the constraint |
| Capacity limits + waitlist | Adds a second admission flow; orthogonal to the trust story |
| Custom certificate templates | Design surface, not engineering depth |
| Batch email campaigns | Deliverability/queueing concerns; single sends already prove the loop |
| Realtime attendance (websockets) | Polling is sufficient at campus scale; the DB constraint is what matters |
