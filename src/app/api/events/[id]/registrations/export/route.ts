import { and, asc, eq, ilike, or } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { events, registrations } from "@/db/schema";
import { requireApiRole } from "@/lib/api";
import { formatEventDateTime } from "@/lib/datetime";
import { uuidSchema } from "@/lib/validation";

/**
 * GET /api/events/[id]/registrations/export — the registrations table as CSV.
 *
 * Organizer only (this file contains participants' personal data). The same
 * optional `q` search as the page is honoured, so you can export exactly the
 * rows you are looking at.
 *
 * CSV rules followed: fields containing commas, quotes or newlines are wrapped
 * in double quotes with internal quotes doubled; the UTF-8 BOM lets Excel open
 * names and the IST timestamps without garbling them.
 */

function csvCell(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
}

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireApiRole("organizer");
  if (auth.response) return auth.response;

  const { id } = await params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Event not found." }, { status: 404 });
  }

  const [event] = await db
    .select({ id: events.id, name: events.name, slug: events.slug })
    .from(events)
    .where(eq(events.id, id))
    .limit(1);

  if (!event) {
    return NextResponse.json({ error: "Event not found." }, { status: 404 });
  }

  const q = (new URL(request.url).searchParams.get("q") ?? "").trim().slice(0, 100);
  const filters = [eq(registrations.eventId, event.id)];

  if (q) {
    const pattern = `%${q.replace(/[\\%_]/g, "\\$&")}%`;
    const search = or(
      ilike(registrations.name, pattern),
      ilike(registrations.email, pattern),
      ilike(registrations.ticketCode, pattern),
      ilike(registrations.college, pattern),
      ilike(registrations.rollNumber, pattern),
    );
    if (search) filters.push(search);
  }

  const rows = await db
    .select()
    .from(registrations)
    .where(and(...filters))
    .orderBy(asc(registrations.createdAt));

  const header = [
    "Name",
    "Email",
    "Participant type",
    "College",
    "Roll number",
    "Department",
    "Organization",
    "Phone",
    "Ticket code",
    "Registered at (IST)",
  ];

  const lines = [header.map(csvCell).join(",")];

  for (const row of rows) {
    lines.push(
      [
        row.name,
        row.email,
        row.participantType,
        row.college,
        row.rollNumber ?? "",
        row.department ?? "",
        row.organization ?? "",
        row.phone ?? "",
        row.ticketCode,
        formatEventDateTime(row.createdAt),
      ]
        .map(csvCell)
        .join(","),
    );
  }

  const csv = `\uFEFF${lines.join("\r\n")}\r\n`;

  return new NextResponse(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="registrations-${event.slug}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
