import { config } from "dotenv";
import { defineConfig } from "drizzle-kit";

// drizzle-kit runs outside Next.js, so it does not load .env.local by itself.
config({ path: ".env.local" });

/**
 * Drizzle Kit config — the tool that turns src/db/schema.ts into SQL.
 *
 *   npm run db:generate  -> writes a new .sql file into src/db/migrations/
 *   npm run db:migrate   -> runs those .sql files against the Neon database
 */
export default defineConfig({
  schema: "./src/db/schema.ts",
  out: "./src/db/migrations",
  dialect: "postgresql",
  dbCredentials: {
    url: process.env.DATABASE_URL ?? "",
  },
  verbose: true,
  strict: true,
});
