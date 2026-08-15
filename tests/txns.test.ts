import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { POST as postTxns } from "../app/api/txns/route";
import * as schema from "../lib/db/schema";
import { monthBudgets, txns } from "../lib/db/schema";
import { queryDashboardWidgets } from "../lib/deals-view";
import {
  deleteTxn,
  parseTxnWriteInput,
  PostingError,
  purchaseDeal,
  recordLiving,
  setMonthBudget,
  updateTxn,
  type LedgerDb,
  type PurchaseInput,
} from "../lib/posting";

const INIT_SQL = readFileSync(resolve(__dirname, "../drizzle/0000_init.sql"), "utf8");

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

async function applyInit(): Promise<PGlite> {
  const full = await tryExec(INIT_SQL);
  if ("db" in full) return full.db;
  const noExt = await tryExec(stripPgcrypto(INIT_SQL));
  if ("db" in noExt) return noExt.db;
  const stripped = await tryExec(stripDeferrable(stripPgcrypto(INIT_SQL)));
  if ("db" in stripped) return stripped.db;
  throw new Error(
    `failed to apply 0000_init.sql on PGlite: ${full.error} | ${noExt.error} | ${stripped.error}`,
  );
}

const lump = (over: Partial<PurchaseInput> = {}): PurchaseInput => ({
  title: "에어팟",
  source_channel: "coupang",
  purchased_at: "2026-08-10",
  cost_amount: 90_000,
  ship_in_amount: 3_000,
  extra_cost: 0,
  payment: { kind: "lump_sum", account: "toss_check" },
  ...over,
});

function jsonRequest(url: string, body: unknown, method = "POST"): NextRequest {
  return new NextRequest(url, {
    method,
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify(body),
  });
}

describe("living + budget + toss outflow", () => {
  let pglite: PGlite;
  let db: LedgerDb;

  beforeAll(async () => {
    pglite = await applyInit();
    db = drizzle({ client: pglite, schema }) as unknown as LedgerDb;
  }, 30_000);

  afterAll(async () => {
    await pglite?.close();
  });

  beforeEach(async () => {
    await pglite.exec(
      `TRUNCATE txns, installments, deals, import_batches, month_budgets
       RESTART IDENTITY CASCADE`,
    );
  });

  it("living insert is negative and shows in the dashboard living widget", async () => {
    const row = await recordLiving(
      { booked_at: "2026-08-05", amount: -15_000, account: "cash", memo: "식비" },
      { db },
    );
    expect(row.category).toBe("living");
    expect(row.amount).toBe(-15_000);
    expect(row.reviewStatus).toBe("posted");

    const w = await queryDashboardWidgets("2026-08", db);
    expect(w.living).toBe(15_000);
    expect(w.living_limit).toBeNull();
  });

  it("POST /api/txns rejects flip and installment categories with 400", async () => {
    const forbidden = ["flip_buy", "flip_sell", "flip_extra", "installment", "unclassified"] as const;
    for (const category of forbidden) {
      expect(() =>
        parseTxnWriteInput({
          booked_at: "2026-08-01",
          amount: -1_000,
          account: "cash",
          category,
        }),
      ).toThrow(PostingError);

      const res = await postTxns(
        jsonRequest("http://localhost/api/txns", {
          booked_at: "2026-08-01",
          amount: -1_000,
          account: "cash",
          category,
        }),
      );
      expect(res.status).toBe(400);
      const body = (await res.json()) as { error: string };
      expect(body.error).toMatch(/플립|할부|미분류/);
    }
  });

  it("delete living works", async () => {
    const row = await recordLiving(
      { booked_at: "2026-08-05", amount: -12_000, account: "cash" },
      { db },
    );
    await deleteTxn(row.id, { db });
    const leftover = await db.select().from(txns).where(eq(txns.id, row.id));
    expect(leftover).toHaveLength(0);
    const w = await queryDashboardWidgets("2026-08", db);
    expect(w.living).toBe(0);
  });

  it("cannot delete flip_buy", async () => {
    const deal = await purchaseDeal(lump(), { db });
    expect(deal.buyTxnId).toBeTruthy();
    await expect(deleteTxn(deal.buyTxnId!, { db })).rejects.toMatchObject({
      name: "PostingError",
      status: 400,
    });
    const buys = await db.select().from(txns).where(eq(txns.category, "flip_buy"));
    expect(buys).toHaveLength(1);
    expect(buys[0]?.id).toBe(deal.buyTxnId);
  });

  it("budget upserts by ym", async () => {
    const first = await setMonthBudget("2026-08", { living_limit: 500_000, notes: "8월" }, { db });
    expect(first).toEqual({ ym: "2026-08", living_limit: 500_000, notes: "8월" });
    const rows = await db.select().from(monthBudgets);
    expect(rows).toHaveLength(1);

    const second = await setMonthBudget("2026-08", { living_limit: 400_000, notes: "조정" }, { db });
    expect(second.living_limit).toBe(400_000);
    expect(second.notes).toBe("조정");
    const after = await db.select().from(monthBudgets);
    expect(after).toHaveLength(1);

    const w = await queryDashboardWidgets("2026-08", db);
    expect(w.living_limit).toBe(400_000);
    expect(w.living_notes).toBe("조정");
  });

  it("toss_check living and flip_buy both count in toss outflow", async () => {
    await purchaseDeal(lump({ purchased_at: "2026-08-10" }), { db });
    await recordLiving(
      { booked_at: "2026-08-12", amount: -20_000, account: "toss_check", memo: "장보기" },
      { db },
    );

    const w = await queryDashboardWidgets("2026-08", db);
    expect(w.living).toBe(20_000);
    expect(w.toss_outflow).toBe(90_000 + 3_000 + 20_000);
  });

  it("updateTxn keeps the same id", async () => {
    const row = await recordLiving(
      { booked_at: "2026-08-05", amount: -8_000, account: "cash" },
      { db },
    );
    const updated = await updateTxn(row.id, { amount: -9_500, memo: "수정" }, { db });
    expect(updated.id).toBe(row.id);
    expect(updated.amount).toBe(-9_500);
    expect(updated.memo).toBe("수정");
    const all = await db.select().from(txns).where(eq(txns.category, "living"));
    expect(all).toHaveLength(1);
  });
});
