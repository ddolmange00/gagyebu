import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { POST as postDeals } from "../app/api/deals/route";
import * as schema from "../lib/db/schema";
import { txns } from "../lib/db/schema";
import { queryDeals, serializeDeal } from "../lib/deals-view";
import { costBasis, realizedProfit } from "../lib/money";
import {
  cancelDeal,
  markListed,
  markLost,
  markSold,
  parsePurchaseInput,
  PostingError,
  purchaseDeal,
  unlistDeal,
  updateDealAmounts,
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
  extra_cost: 4_000,
  payment: { kind: "lump_sum", account: "toss_check" },
  ...over,
});

function jsonRequest(url: string, body: unknown): NextRequest {
  return new NextRequest(url, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify(body),
  });
}

describe("posting + deals API", () => {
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

  it("lump_sum purchase creates one flip_buy and extra when extra_cost > 0", async () => {
    const deal = await purchaseDeal(lump(), { db });
    expect(deal.status).toBe("purchased");
    expect(deal.paymentMethod).toBe("toss_check");
    expect(deal.buyTxnId).toBeTruthy();
    expect(deal.extraTxnId).toBeTruthy();
    expect(deal.costAmount).toBe(90_000);
    expect(deal.shipInAmount).toBe(3_000);
    expect(deal.extraCost).toBe(4_000);

    const rows = await db.select().from(txns).where(eq(txns.dealId, deal.id));
    const buy = rows.filter((t) => t.category === "flip_buy");
    const extra = rows.filter((t) => t.category === "flip_extra");
    const sell = rows.filter((t) => t.category === "flip_sell");
    expect(buy).toHaveLength(1);
    expect(extra).toHaveLength(1);
    expect(sell).toHaveLength(0);
    expect(buy[0]?.amount).toBe(-(90_000 + 3_000));
    expect(buy[0]?.bookedAt).toBe("2026-08-10");
    expect(buy[0]?.id).toBe(deal.buyTxnId);
    expect(extra[0]?.amount).toBe(-4_000);
    expect(extra[0]?.bookedAt).toBe("2026-08-10");
  });

  it("lump_sum with extra_cost 0 creates no flip_extra", async () => {
    const deal = await purchaseDeal(lump({ extra_cost: 0 }), { db });
    expect(deal.extraTxnId).toBeNull();
    const extras = await db
      .select()
      .from(txns)
      .where(eq(txns.category, "flip_extra"));
    expect(extras).toHaveLength(0);
  });

  it("purchaseDeal and parse reject installment with 400", async () => {
    const installment: PurchaseInput = {
      title: "할부폰",
      source_channel: "coupang",
      purchased_at: "2026-08-10",
      cost_amount: 90_000,
      ship_in_amount: 3_000,
      payment: {
        kind: "installment",
        months: 3,
        card_label: "삼성카드",
        start_ym: "2026-08",
        due_day: 15,
        account: "other_card",
      },
    };

    expect(() => parsePurchaseInput(installment)).toThrow(PostingError);
    try {
      parsePurchaseInput(installment);
    } catch (err) {
      expect(err).toBeInstanceOf(PostingError);
      expect((err as PostingError).status).toBe(400);
    }

    await expect(purchaseDeal(installment, { db })).rejects.toMatchObject({
      name: "PostingError",
      status: 400,
    });

    const res = await postDeals(jsonRequest("http://localhost/api/deals", installment));
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: string };
    expect(body.error).toMatch(/할부/);
  });

  it("sourced create is 400", async () => {
    const sourced = {
      status: "sourced",
      title: "후보",
      source_channel: "coupang",
      purchased_at: "2026-08-10",
      cost_amount: 90_000,
      ship_in_amount: 0,
      payment: { kind: "lump_sum", account: "cash" },
    };
    expect(() => parsePurchaseInput(sourced)).toThrow(PostingError);
    try {
      parsePurchaseInput(sourced);
    } catch (err) {
      expect((err as PostingError).status).toBe(400);
    }

    const res = await postDeals(jsonRequest("http://localhost/api/deals", sourced));
    expect(res.status).toBe(400);
  });

  it("extra 0 deletes extra row and nulls extra_txn_id", async () => {
    const deal = await purchaseDeal(lump({ extra_cost: 4_000 }), { db });
    expect(deal.extraTxnId).toBeTruthy();
    const updated = await updateDealAmounts(deal.id, { extra_cost: 0 }, { db });
    expect(updated.extraCost).toBe(0);
    expect(updated.extraTxnId).toBeNull();
    const extras = await db
      .select()
      .from(txns)
      .where(eq(txns.dealId, deal.id));
    expect(extras.filter((t) => t.category === "flip_extra")).toHaveLength(0);
    expect(extras.every((t) => t.amount !== 0)).toBe(true);
  });

  it("cancel deletes txns and never zeros amounts", async () => {
    const deal = await purchaseDeal(lump(), { db });
    const cancelled = await cancelDeal(deal.id, { db });
    expect(cancelled.status).toBe("cancelled");
    expect(cancelled.costAmount).toBe(90_000);
    expect(cancelled.shipInAmount).toBe(3_000);
    expect(cancelled.extraCost).toBe(4_000);
    expect(cancelled.buyTxnId).toBeNull();
    expect(cancelled.sellTxnId).toBeNull();
    expect(cancelled.extraTxnId).toBeNull();

    const leftover = await db.select().from(txns).where(eq(txns.dealId, deal.id));
    expect(leftover).toHaveLength(0);
    const zeros = await db.select().from(txns);
    expect(zeros.filter((t) => t.amount === 0)).toHaveLength(0);
  });

  it("updateDealAmounts keeps the same buy txn id", async () => {
    const deal = await purchaseDeal(lump({ extra_cost: 0 }), { db });
    const buyId = deal.buyTxnId;
    expect(buyId).toBeTruthy();
    const updated = await updateDealAmounts(
      deal.id,
      { cost_amount: 80_000, ship_in_amount: 2_000 },
      { db },
    );
    expect(updated.buyTxnId).toBe(buyId);
    expect(updated.costAmount).toBe(80_000);
    expect(updated.shipInAmount).toBe(2_000);
    const buys = await db.select().from(txns).where(eq(txns.category, "flip_buy"));
    expect(buys).toHaveLength(1);
    expect(buys[0]?.id).toBe(buyId);
    expect(buys[0]?.amount).toBe(-(80_000 + 2_000));
  });

  it("sold profit matches sell - fee - cost basis and writes flip_sell", async () => {
    const deal = await purchaseDeal(lump(), { db });
    const sold = await markSold(
      deal.id,
      {
        sold_at: "2026-08-20",
        sell_price: 120_000,
        sell_fee: 0,
        sell_channel: "daangn",
        account: "cash",
      },
      { db },
    );
    expect(sold.status).toBe("sold");
    expect(sold.soldAt).toBe("2026-08-20");
    const json = serializeDeal(sold);
    expect(json.realized_profit).toBe(23_000);
    expect(json.realized_profit).toBe(
      realizedProfit({
        status: "sold",
        sell_price: 120_000,
        sell_fee: 0,
        cost_amount: 90_000,
        ship_in_amount: 3_000,
        extra_cost: 4_000,
      }),
    );
    const sells = await db.select().from(txns).where(eq(txns.category, "flip_sell"));
    expect(sells).toHaveLength(1);
    expect(sells[0]?.amount).toBe(120_000);
    expect(sells[0]?.bookedAt).toBe("2026-08-20");
    expect(sells[0]?.id).toBe(sold.sellTxnId);
  });

  it("lost profit is -costBasis and writes no sell txn", async () => {
    const deal = await purchaseDeal(lump(), { db });
    const lost = await markLost(deal.id, { lost_at: "2026-08-18" }, { db });
    expect(lost.status).toBe("lost");
    expect(lost.soldAt).toBe("2026-08-18");
    expect(lost.sellPrice).toBe(0);
    expect(lost.sellTxnId).toBeNull();
    const json = serializeDeal(lost);
    expect(json.realized_profit).toBe(-97_000);
    expect(json.realized_profit).toBe(0 - costBasis({
      cost_amount: 90_000,
      ship_in_amount: 3_000,
      extra_cost: 4_000,
    }));
    const sells = await db.select().from(txns).where(eq(txns.category, "flip_sell"));
    expect(sells).toHaveLength(0);
  });

  it("rejects cancel unless purchased or listed", async () => {
    const soldDeal = await purchaseDeal(lump({ extra_cost: 0, title: "sold-cancel" }), { db });
    await markSold(
      soldDeal.id,
      {
        sold_at: "2026-08-20",
        sell_price: 120_000,
        sell_fee: 0,
        sell_channel: "daangn",
        account: "cash",
      },
      { db },
    );
    await expect(cancelDeal(soldDeal.id, { db })).rejects.toMatchObject({
      name: "PostingError",
      status: 400,
    });
    const stillSold = await db.select().from(txns).where(eq(txns.dealId, soldDeal.id));
    expect(stillSold.some((t) => t.category === "flip_sell")).toBe(true);

    const lostDeal = await purchaseDeal(lump({ extra_cost: 0, title: "lost-cancel" }), { db });
    await markLost(lostDeal.id, { lost_at: "2026-08-18" }, { db });
    await expect(cancelDeal(lostDeal.id, { db })).rejects.toMatchObject({
      name: "PostingError",
      status: 400,
    });
  });

  it("list ym totals.realized_pnl only counts sold_at in that month", async () => {
    const deal = await purchaseDeal(
      lump({ purchased_at: "2026-07-10", extra_cost: 0, title: "cross-month" }),
      { db },
    );
    await markSold(
      deal.id,
      {
        sold_at: "2026-09-05",
        sell_price: 120_000,
        sell_fee: 0,
        sell_channel: "daangn",
        account: "cash",
      },
      { db },
    );
    const july = await queryDeals({ ym: "2026-07" }, db);
    expect(july.deals).toHaveLength(1);
    expect(july.totals.realized_pnl).toBe(0);
    const sept = await queryDeals({ ym: "2026-09" }, db);
    expect(sept.deals).toHaveLength(1);
    expect(sept.totals.realized_pnl).toBe(27_000);
  });

  it("markListed / unlist change status only", async () => {
    const deal = await purchaseDeal(lump({ extra_cost: 0 }), { db });
    const listed = await markListed(deal.id, { db });
    expect(listed.status).toBe("listed");
    const back = await unlistDeal(listed.id, { db });
    expect(back.status).toBe("purchased");
    const rows = await db.select().from(txns).where(eq(txns.dealId, deal.id));
    expect(rows).toHaveLength(1);
    expect(rows[0]?.category).toBe("flip_buy");
  });
});
