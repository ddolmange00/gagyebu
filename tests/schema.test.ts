import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const INIT_SQL = [
  readFileSync(resolve(__dirname, "../drizzle/0000_init.sql"), "utf8"),
  readFileSync(resolve(__dirname, "../drizzle/0001_tags_settings.sql"), "utf8"),
  readFileSync(resolve(__dirname, "../drizzle/0002_fixed_expenses.sql"), "utf8"),
].join("\n");

type ApplyNote = {
  deferrableApplied: boolean;
  pgcryptoApplied: boolean;
  fallbackReason: string | null;
};

function stripPgcrypto(sql: string): string {
  return sql.replace(/CREATE EXTENSION IF NOT EXISTS pgcrypto;\s*/i, "");
}

function stripDeferrable(sql: string): string {
  return sql.replace(/ DEFERRABLE INITIALLY DEFERRED/gi, "");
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

async function applyInit(): Promise<{ db: PGlite; note: ApplyNote }> {
  const full = await tryExec(INIT_SQL);
  if ("db" in full) {
    return {
      db: full.db,
      note: { deferrableApplied: true, pgcryptoApplied: true, fallbackReason: null },
    };
  }

  const noExt = await tryExec(stripPgcrypto(INIT_SQL));
  if ("db" in noExt) {
    return {
      db: noExt.db,
      note: {
        deferrableApplied: true,
        pgcryptoApplied: false,
        fallbackReason: full.error,
      },
    };
  }

  const stripped = await tryExec(stripDeferrable(stripPgcrypto(INIT_SQL)));
  if ("db" in stripped) {
    return {
      db: stripped.db,
      note: {
        deferrableApplied: false,
        pgcryptoApplied: false,
        fallbackReason: `${full.error} | ${noExt.error}`,
      },
    };
  }

  throw new Error(
    `failed to apply 0000_init.sql on PGlite: ${full.error} | ${noExt.error} | ${stripped.error}`,
  );
}

describe("0000_init.sql on PGlite", () => {
  let db: PGlite;
  let note: ApplyNote;

  beforeAll(async () => {
    const applied = await applyInit();
    db = applied.db;
    note = applied.note;
  }, 30_000);

  afterAll(async () => {
    await db?.close();
  });

  it("applies the hand-authored schema (DEFERRABLE may be stripped on PGlite)", async () => {
    const tables = await db.query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.tables
       WHERE table_schema = 'public'
       ORDER BY table_name`,
    );
    const names = tables.rows.map((r) => r.table_name);
    expect(names).toEqual(
      expect.arrayContaining([
        "deals",
        "installments",
        "txns",
        "import_batches",
        "month_budgets",
        "fixed_expenses",
        "tags",
        "settings",
      ]),
    );
    expect(note.deferrableApplied).toBe(true);
    if (!note.pgcryptoApplied) {
      expect(note.fallbackReason ?? "").toMatch(/pgcrypto/i);
    }
    const fks = await db.query<{ conname: string; condeferrable: boolean; condeferred: boolean }>(
      `SELECT conname, condeferrable, condeferred
       FROM pg_constraint
       WHERE conname LIKE 'deals_%_txn_fk'
       ORDER BY conname`,
    );
    expect(fks.rows).toHaveLength(3);
    expect(fks.rows.every((r) => r.condeferrable && r.condeferred)).toBe(true);
  });

  it("rejects txns.amount = 0", async () => {
    await expect(
      db.exec(
        `INSERT INTO txns (booked_at, amount, account, category)
         VALUES ('2026-08-14', 0, 'cash', 'adjust')`,
      ),
    ).rejects.toThrow();
  });

  it("accepts a non-zero posted txn", async () => {
    await db.exec(
      `INSERT INTO txns (booked_at, amount, account, category)
       VALUES ('2026-08-14', -1200, 'toss_check', 'living')`,
    );
    const count = await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM txns`);
    expect(count.rows[0]?.n).toBeGreaterThan(0);
  });

  it("rejects installment due_day outside 1-28", async () => {
    const deal = await db.query<{ id: string }>(
      `INSERT INTO deals (title, source_channel, status, purchased_at)
       VALUES ('due-day', 'coupang', 'purchased', '2026-08-01')
       RETURNING id`,
    );
    const dealId = deal.rows[0]?.id;
    expect(dealId).toBeTruthy();

    await expect(
      db.exec(
        `INSERT INTO installments (
           deal_id, label, principal, months, start_ym, due_day,
           monthly_amount, last_amount, remaining_months, card_label
         ) VALUES (
           '${dealId}', 'bad-day', 90000, 3, '2026-08', 29,
           30000, 30000, 3, '삼성카드'
         )`,
      ),
    ).rejects.toThrow();
  });

  it("accepts due_day 1 and 28", async () => {
    const d1 = await db.query<{ id: string }>(
      `INSERT INTO deals (title, source_channel, status, purchased_at)
       VALUES ('due-1', 'coupang', 'purchased', '2026-08-01')
       RETURNING id`,
    );
    const d28 = await db.query<{ id: string }>(
      `INSERT INTO deals (title, source_channel, status, purchased_at)
       VALUES ('due-28', 'other', 'purchased', '2026-08-01')
       RETURNING id`,
    );

    await db.exec(
      `INSERT INTO installments (
         deal_id, label, principal, months, start_ym, due_day,
         monthly_amount, last_amount, remaining_months, card_label
       ) VALUES (
         '${d1.rows[0]?.id}', 'day-1', 90000, 3, '2026-08', 1,
         30000, 30000, 3, '삼성카드'
       )`,
    );
    await db.exec(
      `INSERT INTO installments (
         deal_id, label, principal, months, start_ym, due_day,
         monthly_amount, last_amount, remaining_months, card_label
       ) VALUES (
         '${d28.rows[0]?.id}', 'day-28', 90000, 3, '2026-08', 28,
         30000, 30000, 3, '삼성카드'
       )`,
    );
  });

  it("enforces fixed-expense amount and due-day boundaries", async () => {
    await db.exec(
      `INSERT INTO fixed_expenses (label, amount, due_day, account, start_ym)
       VALUES ('월세', 650000, 28, 'transfer', '2026-08')`,
    );
    await expect(
      db.exec(
        `INSERT INTO fixed_expenses (label, amount, due_day, account, start_ym)
         VALUES ('잘못된 일정', 0, 29, 'cash', '2026-08')`,
      ),
    ).rejects.toThrow();
  });

  it("enforces installment principal identity", async () => {
    const deal = await db.query<{ id: string }>(
      `INSERT INTO deals (title, source_channel, status, purchased_at, cost_amount, ship_in_amount)
       VALUES ('principal', 'coupang', 'purchased', '2026-08-01', 90000, 3000)
       RETURNING id`,
    );
    const dealId = deal.rows[0]?.id;

    await db.exec(
      `INSERT INTO installments (
         deal_id, label, principal, months, start_ym, due_day,
         monthly_amount, last_amount, remaining_months, card_label
       ) VALUES (
         '${dealId}', 'ok', 93000, 3, '2026-08', 15,
         31000, 31000, 3, '삼성카드'
       )`,
    );

    const other = await db.query<{ id: string }>(
      `INSERT INTO deals (title, source_channel, status, purchased_at)
       VALUES ('principal-bad', 'coupang', 'purchased', '2026-08-01')
       RETURNING id`,
    );
    await expect(
      db.exec(
        `INSERT INTO installments (
           deal_id, label, principal, months, start_ym, due_day,
           monthly_amount, last_amount, remaining_months, card_label
         ) VALUES (
           '${other.rows[0]?.id}', 'bad', 93001, 3, '2026-08', 15,
           31000, 31000, 3, '삼성카드'
         )`,
      ),
    ).rejects.toThrow();
  });
});
