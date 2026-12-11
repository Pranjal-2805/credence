import { neon } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-http";
import * as schema from "./schema";

/**
 * The one and only database connection.
 *
 * Neon's HTTP driver is used because the app runs on Vercel (serverless):
 * every query is a single HTTPS request, so there is no connection pool to
 * exhaust. It also means the same code works locally and in production.
 *
 * All queries import `db` from here — nothing else opens a connection.
 */

function getConnectionString(): string {
  const url = process.env.DATABASE_URL;

  if (!url || url.includes("USER:PASSWORD@HOST")) {
    throw new Error(
      "DATABASE_URL is not configured.\n" +
        "Open .env.local and replace the placeholder on the DATABASE_URL line " +
        "with your Neon connection string (Project → Connect in the Neon console).",
    );
  }

  return url;
}

const client = neon(getConnectionString());

export const db = drizzle(client, { schema });
