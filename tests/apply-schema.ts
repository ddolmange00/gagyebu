import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { PGlite } from "@electric-sql/pglite";

function stripPgcrypto(sql: string): string {
  return sql.replace(/CREATE EXTENSION IF NOT EXISTS pgcrypto;\s*/gi, "");
}

function stripDeferrable(sql: string): string {
  return sql.replace(/ DEFERRABLE INITIALLY DEFERRED/gi, "");
}

function allMigrations(): string {
  const dir = resolve(__dirname, "../drizzle");
  const files = readdirSync(dir)
    .filter((f) => /^\d+_.*\.sql$/.test(f))
    .sort();
  return files.map((f) => readFileSync(resolve(dir, f), "utf8")).join("\n");
}

async function tryExec(sql: string): Promise<{ db: PGlite } | { error: string }> {
  const db = new PGlite();
  try {
    await db.exec(sql);
    return { db };
  } catch (err) {
    await db.close();
    return { error: err instanceof Error ? err.message : String(err) };
  }
}

export async function applySchema(): Promise<PGlite> {
  const sql = allMigrations();
  const full = await tryExec(sql);
  if ("db" in full) return full.db;
  const noExt = await tryExec(stripPgcrypto(sql));
  if ("db" in noExt) return noExt.db;
  const stripped = await tryExec(stripDeferrable(stripPgcrypto(sql)));
  if ("db" in stripped) return stripped.db;
  throw new Error(
    `failed to apply drizzle SQL on PGlite: ${full.error} | ${noExt.error} | ${stripped.error}`,
  );
}

export const TRUNCATE_SQL = `TRUNCATE txns, installments, deals, import_batches, month_budgets, fixed_expenses, tags, settings
       RESTART IDENTITY CASCADE`;
