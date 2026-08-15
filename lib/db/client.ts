import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

type Db = ReturnType<typeof drizzle<typeof schema>>;

let _sql: ReturnType<typeof postgres> | undefined;
let _db: Db | undefined;

export function getSql() {
  if (_sql) return _sql;
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error("DATABASE_URL is required");
  }
  _sql = postgres(url, {
    max: 1,
    prepare: false,
  });
  return _sql;
}

export function getDb(): Db {
  if (_db) return _db;
  _db = drizzle(getSql(), { schema });
  return _db;
}
