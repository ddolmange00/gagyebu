import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { getDb } from "./db/client";
import { tags } from "./db/schema";
import { isUuid, PostingError, type LedgerDb } from "./posting";

export type TagKind = "product" | "living";
export type TagRow = typeof tags.$inferSelect;

const KINDS: readonly TagKind[] = ["product", "living"];

export function isTagKind(v: unknown): v is TagKind {
  return typeof v === "string" && (KINDS as readonly string[]).includes(v);
}

export function parseTagName(raw: unknown): string | undefined {
  if (raw == null || raw === "") return undefined;
  if (typeof raw !== "string") throw new PostingError("태그 이름이 올바르지 않습니다.", 400);
  const name = raw.trim();
  if (!name) return undefined;
  if (name.length > 40) throw new PostingError("태그는 40자 이하여야 합니다.", 400);
  return name;
}

function resolveDb(db?: LedgerDb): LedgerDb {
  return (db ?? getDb()) as LedgerDb;
}

export async function listTags(kind: TagKind, db?: LedgerDb): Promise<TagRow[]> {
  const conn = resolveDb(db);
  return conn.select().from(tags).where(eq(tags.kind, kind)).orderBy(asc(tags.name));
}

export async function ensureTag(kind: TagKind, name: string, db?: LedgerDb): Promise<TagRow> {
  const trimmed = parseTagName(name);
  if (!trimmed) throw new PostingError("태그 이름은 필수입니다.", 400);
  const conn = resolveDb(db);
  const existing = await conn
    .select()
    .from(tags)
    .where(and(eq(tags.kind, kind), sql`lower(btrim(${tags.name})) = ${trimmed.toLowerCase()}`))
    .limit(1);
  if (existing[0]) return existing[0];
  const inserted = await conn.insert(tags).values({ kind, name: trimmed }).returning();
  return inserted[0]!;
}

export async function createTag(kind: TagKind, name: string, db?: LedgerDb): Promise<TagRow> {
  return ensureTag(kind, name, db);
}

export async function deleteTag(id: string, db?: LedgerDb): Promise<void> {
  if (!isUuid(id)) throw new PostingError("태그를 찾을 수 없습니다.", 404);
  const conn = resolveDb(db);
  const deleted = await conn.delete(tags).where(eq(tags.id, id)).returning({ id: tags.id });
  if (deleted.length === 0) throw new PostingError("태그를 찾을 수 없습니다.", 404);
}

export async function resolveTagRef(
  kind: TagKind,
  ref: { tag_id?: string; tag?: string },
  db?: LedgerDb,
): Promise<string | null> {
  const conn = resolveDb(db);
  const name = parseTagName(ref.tag);
  if (name) {
    const row = await ensureTag(kind, name, conn);
    return row.id;
  }
  if (!ref.tag_id) return null;
  if (!isUuid(ref.tag_id)) throw new PostingError("태그를 찾을 수 없습니다.", 404);
  const rows = await conn.select().from(tags).where(eq(tags.id, ref.tag_id)).limit(1);
  const row = rows[0];
  if (!row || row.kind !== kind) throw new PostingError("태그를 찾을 수 없습니다.", 404);
  return row.id;
}

export async function tagNameMap(
  ids: Array<string | null | undefined>,
  db?: LedgerDb,
): Promise<Map<string, string>> {
  const uniq = [...new Set(ids.filter((id): id is string => typeof id === "string" && isUuid(id)))];
  if (uniq.length === 0) return new Map();
  const conn = resolveDb(db);
  const rows = await conn.select().from(tags).where(inArray(tags.id, uniq));
  return new Map(rows.map((r) => [r.id, r.name]));
}
