import { randomUUID } from "node:crypto";
import { and, asc, eq, lte } from "drizzle-orm";
import { getDb } from "./db/client";
import { fixedExpenses } from "./db/schema";
import {
  isAccount,
  isUuid,
  isYm,
  PostingError,
  type Account,
  type LedgerDb,
} from "./posting";

export type FixedExpenseInput = {
  label: string;
  amount: number;
  due_day: number;
  account: Account;
  start_ym: string;
  notes?: string | null;
  active?: boolean;
};

export type FixedExpensePatch = Partial<FixedExpenseInput>;
export type FixedExpenseRow = typeof fixedExpenses.$inferSelect;

export type FixedExpenseJson = {
  id: string;
  label: string;
  amount: number;
  due_day: number;
  due_date: string;
  account: Account;
  start_ym: string;
  active: boolean;
  notes: string | null;
  created_at: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseInteger(value: unknown, label: string): number {
  const raw = typeof value === "string" ? value.trim() : value;
  if (raw === "" || raw == null) throw new PostingError(`${label}은(는) 필수입니다.`, 400);
  const parsed = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isSafeInteger(parsed)) {
    throw new PostingError(`${label}은(는) 정수여야 합니다.`, 400);
  }
  return parsed;
}

function parseLabel(value: unknown): string {
  const label = typeof value === "string" ? value.trim() : "";
  if (!label) throw new PostingError("고정지출 이름은 필수입니다.", 400);
  if (label.length > 80) throw new PostingError("고정지출 이름은 80자 이하여야 합니다.", 400);
  return label;
}

function parseNotes(value: unknown): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null || value === "") return null;
  return String(value).trim() || null;
}

function parseActive(value: unknown): boolean {
  if (typeof value === "boolean") return value;
  if (value === "true" || value === "1" || value === "on") return true;
  if (value === "false" || value === "0" || value === "off") return false;
  throw new PostingError("활성 상태가 올바르지 않습니다.", 400);
}

export function parseFixedExpenseInput(raw: unknown): FixedExpenseInput {
  if (!isRecord(raw)) throw new PostingError("잘못된 요청입니다.", 400);
  const amount = parseInteger(raw.amount, "금액");
  if (amount <= 0) throw new PostingError("금액은 0원보다 커야 합니다.", 400);
  const dueDay = parseInteger(raw.due_day, "결제일");
  if (dueDay < 1 || dueDay > 28) {
    throw new PostingError("결제일은 1–28일만 가능합니다.", 400);
  }
  if (!isAccount(raw.account)) throw new PostingError("계정이 올바르지 않습니다.", 400);
  if (!isYm(raw.start_ym)) throw new PostingError("시작 연월이 올바르지 않습니다.", 400);
  const notes = parseNotes(raw.notes);
  return {
    label: parseLabel(raw.label),
    amount,
    due_day: dueDay,
    account: raw.account,
    start_ym: raw.start_ym,
    ...(notes !== undefined ? { notes } : {}),
    ...(raw.active !== undefined ? { active: parseActive(raw.active) } : {}),
  };
}

export function parseFixedExpensePatch(raw: unknown): FixedExpensePatch {
  if (!isRecord(raw)) throw new PostingError("잘못된 요청입니다.", 400);
  const patch: FixedExpensePatch = {};
  if (raw.label !== undefined) patch.label = parseLabel(raw.label);
  if (raw.amount !== undefined) {
    const amount = parseInteger(raw.amount, "금액");
    if (amount <= 0) throw new PostingError("금액은 0원보다 커야 합니다.", 400);
    patch.amount = amount;
  }
  if (raw.due_day !== undefined) {
    const dueDay = parseInteger(raw.due_day, "결제일");
    if (dueDay < 1 || dueDay > 28) {
      throw new PostingError("결제일은 1–28일만 가능합니다.", 400);
    }
    patch.due_day = dueDay;
  }
  if (raw.account !== undefined) {
    if (!isAccount(raw.account)) throw new PostingError("계정이 올바르지 않습니다.", 400);
    patch.account = raw.account;
  }
  if (raw.start_ym !== undefined) {
    if (!isYm(raw.start_ym)) throw new PostingError("시작 연월이 올바르지 않습니다.", 400);
    patch.start_ym = raw.start_ym;
  }
  const notes = parseNotes(raw.notes);
  if (notes !== undefined) patch.notes = notes;
  if (raw.active !== undefined) patch.active = parseActive(raw.active);
  return patch;
}

function resolveDb(db?: LedgerDb): LedgerDb {
  return (db ?? getDb()) as LedgerDb;
}

function requireId(id: string): string {
  if (!isUuid(id)) throw new PostingError("고정지출을 찾을 수 없습니다.", 404);
  return id;
}

function serialize(row: FixedExpenseRow, ym: string): FixedExpenseJson {
  return {
    id: row.id,
    label: row.label,
    amount: row.amount,
    due_day: row.dueDay,
    due_date: `${ym}-${String(row.dueDay).padStart(2, "0")}`,
    account: row.account,
    start_ym: row.startYm,
    active: row.active,
    notes: row.notes,
    created_at: row.createdAt instanceof Date ? row.createdAt.toISOString() : String(row.createdAt),
  };
}

export async function queryFixedExpenses(
  ym: string,
  db?: LedgerDb,
): Promise<{ items: FixedExpenseJson[]; total: number }> {
  if (!isYm(ym)) throw new PostingError("연월이 올바르지 않습니다.", 400);
  const conn = resolveDb(db);
  const rows = await conn
    .select()
    .from(fixedExpenses)
    .where(and(eq(fixedExpenses.active, true), lte(fixedExpenses.startYm, ym)))
    .orderBy(asc(fixedExpenses.dueDay), asc(fixedExpenses.label));
  const items = rows.map((row) => serialize(row, ym));
  return { items, total: items.reduce((sum, item) => sum + item.amount, 0) };
}

export async function createFixedExpense(
  input: FixedExpenseInput,
  db?: LedgerDb,
): Promise<FixedExpenseJson> {
  const parsed = parseFixedExpenseInput(input);
  const conn = resolveDb(db);
  const inserted = await conn
    .insert(fixedExpenses)
    .values({
      id: randomUUID(),
      label: parsed.label,
      amount: parsed.amount,
      dueDay: parsed.due_day,
      account: parsed.account,
      startYm: parsed.start_ym,
      active: parsed.active ?? true,
      notes: parsed.notes ?? null,
    })
    .returning();
  return serialize(inserted[0]!, parsed.start_ym);
}

export async function updateFixedExpense(
  id: string,
  patch: FixedExpensePatch,
  ym: string,
  db?: LedgerDb,
): Promise<FixedExpenseJson> {
  const fixedId = requireId(id);
  if (!isYm(ym)) throw new PostingError("연월이 올바르지 않습니다.", 400);
  const parsed = parseFixedExpensePatch(patch);
  const conn = resolveDb(db);
  const current = await conn.select().from(fixedExpenses).where(eq(fixedExpenses.id, fixedId)).limit(1);
  if (!current[0]) throw new PostingError("고정지출을 찾을 수 없습니다.", 404);
  const next: Partial<typeof fixedExpenses.$inferInsert> = {};
  if (parsed.label !== undefined) next.label = parsed.label;
  if (parsed.amount !== undefined) next.amount = parsed.amount;
  if (parsed.due_day !== undefined) next.dueDay = parsed.due_day;
  if (parsed.account !== undefined) next.account = parsed.account;
  if (parsed.start_ym !== undefined) next.startYm = parsed.start_ym;
  if (parsed.active !== undefined) next.active = parsed.active;
  if (parsed.notes !== undefined) next.notes = parsed.notes;
  if (Object.keys(next).length === 0) return serialize(current[0], ym);
  const updated = await conn
    .update(fixedExpenses)
    .set(next)
    .where(eq(fixedExpenses.id, fixedId))
    .returning();
  return serialize(updated[0]!, ym);
}

export async function deleteFixedExpense(id: string, db?: LedgerDb): Promise<void> {
  const fixedId = requireId(id);
  const conn = resolveDb(db);
  const deleted = await conn
    .delete(fixedExpenses)
    .where(eq(fixedExpenses.id, fixedId))
    .returning({ id: fixedExpenses.id });
  if (!deleted[0]) throw new PostingError("고정지출을 찾을 수 없습니다.", 404);
}
