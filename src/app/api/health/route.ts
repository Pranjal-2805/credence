import { sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db";

/**
 * GET /api/health — "is the app + database awake?"
 *
 * Serverless databases (Neon free tier) can be slow on the first query after
 * idling. Opening this URL once before a demo warms the connection. It also
 * gives uptime checks something cheap to poll.
 */
export async function GET() {
  try {
    await db.execute(sql`select 1`);
    return NextResponse.json({ ok: true, database: "up" });
  } catch {
    return NextResponse.json({ ok: false, database: "down" }, { status: 503 });
  }
}
