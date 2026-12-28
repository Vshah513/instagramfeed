import { Pool } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-serverless";
import { migrate } from "drizzle-orm/neon-serverless/migrator";

/** Brings the real database up to date. Runs before each production build; previews leave it alone. */
async function main() {
  if (process.env.VERCEL && process.env.VERCEL_ENV !== "production") return console.log("Preview build: database left as it is.");
  const url = process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set. Connect a database to this project first.");
  const pool = new Pool({ connectionString: url, max: 1 });
  try { await migrate(drizzle(pool), { migrationsFolder: "drizzle" }); console.log("Database is up to date."); }
  finally { await pool.end(); }
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
