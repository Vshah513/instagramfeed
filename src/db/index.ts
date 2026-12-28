import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import * as schema from "./schema";

export type DB = PgDatabase<PgQueryResultHKT, typeof schema>;

/** With no DATABASE_URL we run on a local database in .data/, never in production. */
export const isLocal = () => !process.env.DATABASE_URL;

const store = globalThis as unknown as { __proofDb?: Promise<DB> };

async function connect(): Promise<DB> {
  if (!isLocal()) {
    const [{ Pool }, { drizzle }] = await Promise.all([
      import("@neondatabase/serverless"),
      import("drizzle-orm/neon-serverless"),
    ]);
    // The WebSocket pool (not plain HTTP) because accepting a suggestion needs a real transaction.
    const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 3 });
    return drizzle(pool, { schema }) as unknown as DB;
  }
  if (process.env.VERCEL) throw new Error("DATABASE_URL is not set on this deployment.");

  const [{ PGlite }, { drizzle }, { migrate }, fs] = await Promise.all([
    import("@electric-sql/pglite"),
    import("drizzle-orm/pglite"),
    import("drizzle-orm/pglite/migrator"),
    import("node:fs/promises"),
  ]);
  const dir = process.env.PROOF_DATA_DIR ?? ".data";
  await fs.mkdir(dir, { recursive: true });
  const db = drizzle(new PGlite(`${dir}/db`), { schema });
  await migrate(db, { migrationsFolder: "drizzle" });
  return db as unknown as DB;
}

export function getDb(): Promise<DB> {
  store.__proofDb ??= connect().catch((e) => {
    store.__proofDb = undefined;
    throw e;
  });
  return store.__proofDb;
}
