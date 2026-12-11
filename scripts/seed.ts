import { inArray, eq } from "drizzle-orm";
import { db } from "../src/db";
import {
  checkIns,
  events,
  feedback,
  registrations,
  users,
  type User,
} from "../src/db/schema";
import { hashPassword } from "../src/lib/auth";
import {
  generateTicketCode,
  generateTicketToken,
  hashTicketToken,
} from "../src/lib/tickets";

/**
 * `npm run seed` — reproducible demo data.
 *
 * Idempotent: the two demo events are deleted (children cascade) and rebuilt
 * every run, so the demo always starts from the same state. Users are upserted
 * so their passwords are reset to `demo1234`.
 *
 * Deliberate fixtures, because they are used in the acceptance demo:
 *   - a student AND an external participant -> two different tickets (AC1)
 *   - TechFest and Rust Workshop -> a cross-event ticket can be rejected (AC2)
 *   - several registrations with no check-in -> "no certificate" (AC3)
 *   - feedback whose themes cite real response codes -> AI validation (AC4)
 */

const DEMO_PASSWORD = "demo1234";
const SEED_SLUGS = ["techfest-2027", "rust-workshop"];

type Person = {
  name: string;
  email: string;
  college: string;
  participantType: "student" | "external";
  rollNumber?: string;
  department?: string;
  organization?: string;
  phone?: string;
};

const techFestPeople: Person[] = [
  {
    name: "Asha Rao",
    email: "asha.rao@example.com",
    college: "IIT (ISM) Dhanbad",
    participantType: "student",
    rollNumber: "22JE0042",
    department: "Computer Science",
  },
  {
    name: "Vikram Singh",
    email: "vikram.singh@example.com",
    college: "IIT (ISM) Dhanbad",
    participantType: "student",
    rollNumber: "22ME0118",
    department: "Mechanical Engineering",
  },
  {
    name: "Neha Gupta",
    email: "neha.gupta@example.com",
    college: "IIT (ISM) Dhanbad",
    participantType: "student",
    rollNumber: "23EE0091",
    department: "Electrical Engineering",
  },
  {
    name: "Arjun Patel",
    email: "arjun.patel@example.com",
    college: "IIT (ISM) Dhanbad",
    participantType: "student",
    rollNumber: "21CS0207",
    department: "Computer Science",
  },
  {
    name: "Meera Iyer",
    email: "meera.iyer@example.com",
    college: "IIT (ISM) Dhanbad",
    participantType: "student",
    rollNumber: "22CE0055",
    department: "Civil Engineering",
  },
  {
    name: "Rohan Das",
    email: "rohan.das@example.com",
    college: "IIT (ISM) Dhanbad",
    participantType: "student",
    rollNumber: "23CH0014",
    department: "Chemical Engineering",
  },
  {
    name: "Simran Kaur",
    email: "simran.kaur@example.com",
    college: "IIT (ISM) Dhanbad",
    participantType: "student",
    rollNumber: "22EC0163",
    department: "Electronics",
  },
  {
    name: "Kabir Nair",
    email: "kabir.nair@example.com",
    college: "IIT (ISM) Dhanbad",
    participantType: "student",
    rollNumber: "21PE0088",
    department: "Petroleum Engineering",
  },
  {
    name: "Priya Sharma",
    email: "priya.sharma@example.com",
    college: "IIT Delhi",
    participantType: "external",
    organization: "IIT Delhi",
    phone: "+91 98100 11223",
  },
  {
    name: "Aditya Menon",
    email: "aditya.menon@example.com",
    college: "NIT Tiruchirappalli",
    participantType: "external",
    organization: "NIT Tiruchirappalli",
    phone: "+91 98450 33445",
  },
  {
    name: "Fatima Khan",
    email: "fatima.khan@example.com",
    college: "BITS Pilani",
    participantType: "external",
    organization: "BITS Pilani",
    phone: "+91 98220 55667",
  },
  {
    name: "Dev Malhotra",
    email: "dev.malhotra@example.com",
    college: "IIT Bombay",
    participantType: "external",
    organization: "IIT Bombay",
    phone: "+91 98670 77889",
  },
];

const rustPeople: Person[] = [
  {
    name: "Tara Bose",
    email: "tara.bose@example.com",
    college: "IIT (ISM) Dhanbad",
    participantType: "student",
    rollNumber: "22CS0311",
    department: "Computer Science",
  },
  {
    name: "Ishaan Verma",
    email: "ishaan.verma@example.com",
    college: "IIT (ISM) Dhanbad",
    participantType: "student",
    rollNumber: "23CS0402",
    department: "Computer Science",
  },
  {
    name: "Sneha Pillai",
    email: "sneha.pillai@example.com",
    college: "VIT Vellore",
    participantType: "external",
    organization: "VIT Vellore",
    phone: "+91 90000 12345",
  },
  {
    name: "Aarav Joshi",
    email: "aarav.joshi@example.com",
    college: "IIIT Hyderabad",
    participantType: "external",
    organization: "IIIT Hyderabad",
    phone: "+91 90000 67890",
  },
];

/** Feedback fixtures. `clean` is what the AI would see after PII stripping. */
const techFestFeedback = [
  {
    code: "R001",
    clean: "The keynote on edge computing was excellent and very practical.",
  },
  { code: "R002", clean: "Loved the AI panel discussion, the speakers answered every question." },
  { code: "R003", clean: "The closing keynote was a bit too long but still useful." },
  { code: "R004", clean: "Wi-Fi in the auditorium kept dropping during the live demos." },
  { code: "R005", clean: "Internet was unusable near the main hall, I could not load the schedule." },
  { code: "R006", clean: "The venue was spacious and the seating was comfortable." },
  { code: "R007", clean: "Signage at the venue could be better, I got lost finding Hall B." },
  { code: "R008", clean: "The food court ran out of vegetarian options by lunch." },
  {
    code: "R009",
    clean: "Please contact me at [email removed] if you share the slides.",
    raw: "Please contact me at asha.rao@example.com if you share the slides.",
  },
];

const rustFeedback = [
  { code: "R001", clean: "Great hands-on exercises, the mentors were patient." },
  { code: "R002", clean: "The room was too small for the number of people who came." },
  { code: "R003", clean: "I would have liked more time on ownership and borrowing." },
  { code: "R004", clean: "Slides and the code repository were shared quickly, thank you." },
];

async function seedUsers(): Promise<User> {
  const passwordHash = await hashPassword(DEMO_PASSWORD);

  const rows = await db
    .insert(users)
    .values([
      {
        name: "Pranjal Mishra",
        email: "organizer@credence.test",
        passwordHash,
        role: "organizer",
      },
      { name: "Rahul Verma", email: "staff@credence.test", passwordHash, role: "staff" },
    ])
    .onConflictDoUpdate({
      target: users.email,
      set: { passwordHash },
    })
    .returning();

  const organizer = rows.find((row) => row.role === "organizer");
  if (!organizer) throw new Error("Organizer account was not created");

  return organizer;
}

async function seedEvent(options: {
  organizerId: string;
  slug: string;
  name: string;
  description: string;
  venue: string;
  startsAt: Date;
  deadline: Date;
  people: Person[];
  checkedInEmails: string[];
  feedback: { code: string; clean: string; raw?: string }[];
  staffId: string;
}) {
  const [event] = await db
    .insert(events)
    .values({
      slug: options.slug,
      name: options.name,
      description: options.description,
      venue: options.venue,
      startsAt: options.startsAt,
      registrationDeadline: options.deadline,
      status: "published",
      createdBy: options.organizerId,
    })
    .returning();

  if (!event) throw new Error(`Event ${options.slug} was not created`);

  // Track codes so we never violate the per-event uniqueness constraint.
  const usedCodes = new Set<string>();

  const registrationRows = [];
  for (const person of options.people) {
    let ticketCode = generateTicketCode();
    while (usedCodes.has(ticketCode)) ticketCode = generateTicketCode();
    usedCodes.add(ticketCode);

    registrationRows.push({
      eventId: event.id,
      participantType: person.participantType,
      name: person.name,
      email: person.email,
      college: person.college,
      rollNumber: person.rollNumber ?? null,
      department: person.department ?? null,
      organization: person.organization ?? null,
      phone: person.phone ?? null,
      ticketCode,
      ticketTokenHash: hashTicketToken(generateTicketToken()),
    });
  }

  const inserted = await db.insert(registrations).values(registrationRows).returning();

  const checkedIn = inserted.filter((row) => options.checkedInEmails.includes(row.email));
  if (checkedIn.length > 0) {
    await db.insert(checkIns).values(
      checkedIn.map((row, index) => ({
        registrationId: row.id,
        eventId: event.id,
        scannedBy: options.staffId,
        method: "qr" as const,
        scannedAt: new Date(Date.UTC(2027, 1, 14, 4, 12 + index * 3)),
      })),
    );
  }

  await db.insert(feedback).values(
    options.feedback.map((entry) => ({
      eventId: event.id,
      responseCode: entry.code,
      commentRaw: entry.raw ?? entry.clean,
      commentClean: entry.clean,
    })),
  );

  return { event, registered: inserted.length, checkedIn: checkedIn.length };
}

async function main() {
  const organizer = await seedUsers();
  const staff = (
    await db.select().from(users).where(eq(users.email, "staff@credence.test")).limit(1)
  )[0];

  if (!staff) throw new Error("Staff account was not created");

  // Remove previous demo events; registrations/check-ins/feedback cascade.
  await db.delete(events).where(inArray(events.slug, SEED_SLUGS));

  const techFest = await seedEvent({
    organizerId: organizer.id,
    staffId: staff.id,
    slug: "techfest-2027",
    name: "TechFest 2027",
    description:
      "The annual technology festival: keynotes, an AI panel, project demos and a hardware showcase.",
    venue: "Main Auditorium, IIT (ISM) Dhanbad",
    startsAt: new Date("2027-02-14T04:00:00Z"),
    deadline: new Date("2027-02-10T18:29:00Z"),
    people: techFestPeople,
    // Deliberately not checked in: Arjun, Rohan, Simran, Kabir, Fatima, Dev.
    checkedInEmails: [
      "asha.rao@example.com",
      "vikram.singh@example.com",
      "neha.gupta@example.com",
      "meera.iyer@example.com",
      "priya.sharma@example.com",
      "aditya.menon@example.com",
    ],
    feedback: techFestFeedback,
  });

  const rust = await seedEvent({
    organizerId: organizer.id,
    staffId: staff.id,
    slug: "rust-workshop",
    name: "Workshop: Intro to Rust",
    description: "A hands-on introduction to Rust: ownership, borrowing, and a small CLI project.",
    venue: "Lab 204, Computer Science Building",
    startsAt: new Date("2027-01-18T03:30:00Z"),
    deadline: new Date("2027-01-15T18:29:00Z"),
    people: rustPeople,
    checkedInEmails: ["tara.bose@example.com", "sneha.pillai@example.com"],
    feedback: rustFeedback,
  });

  console.log("\nSeed complete\n");
  console.table([
    {
      event: techFest.event.name,
      registrations: techFest.registered,
      checkIns: techFest.checkedIn,
      feedback: techFestFeedback.length,
    },
    {
      event: rust.event.name,
      registrations: rust.registered,
      checkIns: rust.checkedIn,
      feedback: rustFeedback.length,
    },
  ]);
  console.log("\nLogin: organizer@credence.test / demo1234   (or staff@credence.test)\n");
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error("\nSeed failed:", error);
    process.exit(1);
  });
