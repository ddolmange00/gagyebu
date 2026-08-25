import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { POST as postDeals } from "../app/api/deals/route";
import * as schema from "../lib/db/schema";
import { deals, installments, txns } from "../lib/db/schema";
import { queryDashboardWidgets, queryDeals, serializeDeal } from "../lib/deals-view";
import { queryInstallments } from "../lib/installments-view";
import { costBasis, realizedProfit } from "../lib/money";
import {
  cancelDeal,
  createDealFromImport,
  deleteDeal,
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

import { applySchema, TRUNCATE_SQL } from "./apply-schema";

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

const installmentPay = {
  kind: "installment" as const,
  months: 3,
  card_label: "삼성카드",
  start_ym: "2026-08",
  due_day: 15,
  account: "other_card" as const,
};

const inst = (over: Partial<PurchaseInput> = {}): PurchaseInput => ({
  title: "할부폰",
  source_channel: "coupang",
  purchased_at: "2026-08-10",
  cost_amount: 90_000,
  ship_in_amount: 3_000,
  extra_cost: 0,
  payment: installmentPay,
  ...over,
});

function kstNoon(date: string): Date {
  return new Date(`${date}T12:00:00+09:00`);
}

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
    pglite = await applySchema();
    db = drizzle({ client: pglite, schema }) as unknown as LedgerDb;
  }, 30_000);

  afterAll(async () => {
    await pglite?.close();
  });

  beforeEach(async () => {
    await pglite.exec(
      TRUNCATE_SQL,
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

  it("installment purchase posts monthly rows and no flip_buy", async () => {
    const deal = await purchaseDeal(inst({ extra_cost: 4_000 }), { db, now: kstNoon("2026-08-14") });
    expect(deal.status).toBe("purchased");
    expect(deal.paymentMethod).toBe("installment");
    expect(deal.buyTxnId).toBeNull();
    expect(deal.extraTxnId).toBeTruthy();
    expect(deal.extraCost).toBe(4_000);

    const rows = await db.select().from(txns).where(eq(txns.dealId, deal.id));
    expect(rows.filter((t) => t.category === "flip_buy")).toHaveLength(0);
    const monthly = rows
      .filter((t) => t.category === "installment")
      .sort((a, b) => a.bookedAt.localeCompare(b.bookedAt));
    expect(monthly).toHaveLength(3);
    expect(monthly.reduce((s, t) => s + t.amount, 0)).toBe(-(90_000 + 3_000));
    expect(monthly.map((t) => t.bookedAt)).toEqual(["2026-08-15", "2026-09-15", "2026-10-15"]);
    expect(monthly.every((t) => t.amount === -31_000)).toBe(true);
    expect(monthly.every((t) => t.account === "other_card")).toBe(true);
    expect(rows.filter((t) => t.category === "flip_extra")).toHaveLength(1);
    expect(rows.find((t) => t.category === "flip_extra")?.amount).toBe(-4_000);

    const sched = await db.select().from(installments).where(eq(installments.dealId, deal.id));
    expect(sched).toHaveLength(1);
    expect(sched[0]?.principal).toBe(93_000);
    expect(sched[0]?.label).toBe("할부폰");
    expect(sched[0]?.remainingMonths).toBe(3);

    const dash = await queryDashboardWidgets("2026-08", db);
    expect(dash.installment_due).toBe(31_000);
  });

  it("due_day 29 is 400", async () => {
    const bad = inst({ payment: { ...installmentPay, due_day: 29 } });
    expect(() => parsePurchaseInput(bad)).toThrow(PostingError);
    try {
      parsePurchaseInput(bad);
    } catch (err) {
      expect(err).toBeInstanceOf(PostingError);
      expect((err as PostingError).status).toBe(400);
    }
    await expect(purchaseDeal(bad, { db })).rejects.toMatchObject({
      name: "PostingError",
      status: 400,
    });
    const res = await postDeals(jsonRequest("http://localhost/api/deals", bad));
    expect(res.status).toBe(400);
  });

  it("UNIQUE (installment_id, booked_at) rejects a retry insert", async () => {
    const deal = await purchaseDeal(inst(), { db });
    const sched = await db.select().from(installments).where(eq(installments.dealId, deal.id));
    const instId = sched[0]?.id;
    expect(instId).toBeTruthy();
    await expect(
      db.insert(txns).values({
        bookedAt: "2026-08-15",
        amount: -1,
        account: "other_card",
        category: "installment",
        dealId: deal.id,
        installmentId: instId,
        source: "manual",
        reviewStatus: "posted",
      }),
    ).rejects.toThrow();
  });

  it("updateDealAmounts keeps monthly txn ids and dates, rebuilds amounts", async () => {
    const deal = await purchaseDeal(inst(), { db, now: kstNoon("2026-08-14") });
    const before = await db
      .select()
      .from(txns)
      .where(eq(txns.category, "installment"));
    const beforeIds = before.map((t) => t.id).sort();
    const beforeDates = before.map((t) => t.bookedAt).sort();

    const updated = await updateDealAmounts(
      deal.id,
      { cost_amount: 80_000, ship_in_amount: 2_000 },
      { db, now: kstNoon("2026-08-14") },
    );
    expect(updated.buyTxnId).toBeNull();
    expect(updated.costAmount).toBe(80_000);

    const after = await db
      .select()
      .from(txns)
      .where(eq(txns.category, "installment"));
    expect(after.map((t) => t.id).sort()).toEqual(beforeIds);
    expect(after.map((t) => t.bookedAt).sort()).toEqual(beforeDates);
    expect(after.reduce((s, t) => s + t.amount, 0)).toBe(-(80_000 + 2_000));
    const sched = await db.select().from(installments).where(eq(installments.dealId, deal.id));
    expect(sched[0]?.principal).toBe(82_000);
    expect(sched[0]?.monthlyAmount * 2 + sched[0]!.lastAmount).toBe(82_000);
  });

  it("updateDealAmounts rejects months change with 400", async () => {
    const deal = await purchaseDeal(inst(), { db });
    await expect(updateDealAmounts(deal.id, { months: 6 }, { db })).rejects.toMatchObject({
      name: "PostingError",
      status: 400,
    });
    const sched = await db.select().from(installments).where(eq(installments.dealId, deal.id));
    expect(sched[0]?.months).toBe(3);
    const monthly = await db.select().from(txns).where(eq(txns.category, "installment"));
    expect(monthly).toHaveLength(3);
  });

  it("cancel deletes installment schedule and monthly txns", async () => {
    const deal = await purchaseDeal(inst({ extra_cost: 4_000 }), { db });
    const cancelled = await cancelDeal(deal.id, { db });
    expect(cancelled.status).toBe("cancelled");
    expect(cancelled.buyTxnId).toBeNull();
    const leftover = await db.select().from(txns).where(eq(txns.dealId, deal.id));
    expect(leftover).toHaveLength(0);
    const sched = await db.select().from(installments).where(eq(installments.dealId, deal.id));
    expect(sched).toHaveLength(0);
    const monthly = await db.select().from(txns).where(eq(txns.category, "installment"));
    expect(monthly).toHaveLength(0);
  });

  it("remaining_months counts booked_at > injected today", async () => {
    const beforeDue = await purchaseDeal(inst({ title: "before" }), {
      db,
      now: kstNoon("2026-08-14"),
    });
    const beforeSched = await db
      .select()
      .from(installments)
      .where(eq(installments.dealId, beforeDue.id));
    expect(beforeSched[0]?.remainingMonths).toBe(3);

    await pglite.exec(
      TRUNCATE_SQL,
    );

    const onDue = await purchaseDeal(inst({ title: "on-due" }), {
      db,
      now: kstNoon("2026-08-15"),
    });
    const onDueSched = await db
      .select()
      .from(installments)
      .where(eq(installments.dealId, onDue.id));
    expect(onDueSched[0]?.remainingMonths).toBe(2);

    const afterLast = await purchaseDeal(inst({ title: "after-last" }), {
      db,
      now: kstNoon("2026-10-15"),
    });
    const afterSched = await db
      .select()
      .from(installments)
      .where(eq(installments.dealId, afterLast.id));
    expect(afterSched[0]?.remainingMonths).toBe(0);

    await updateDealAmounts(onDue.id, { cost_amount: 88_000 }, { db, now: kstNoon("2026-09-16") });
    const recounted = await db
      .select()
      .from(installments)
      .where(eq(installments.dealId, onDue.id));
    expect(recounted[0]?.remainingMonths).toBe(1);
  });

  it("GET installments range groups by month", async () => {
    await purchaseDeal(inst(), { db, now: kstNoon("2026-08-14") });
    const cal = await queryInstallments("2026-08", "2026-10", db);
    expect(cal.items).toHaveLength(1);
    expect(cal.by_month.map((m) => m.ym)).toEqual(["2026-08", "2026-09", "2026-10"]);
    expect(cal.by_month.every((m) => m.total === 31_000)).toBe(true);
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

  it("deleteDeal permanently removes a lump-sum deal and its ledger rows", async () => {
    const deal = await purchaseDeal(lump(), { db });
    await markSold(
      deal.id,
      {
        sold_at: "2026-08-20",
        sell_price: 120_000,
        sell_fee: 1_000,
        sell_channel: "daangn",
        account: "cash",
      },
      { db },
    );

    await deleteDeal(deal.id, { db });

    expect(await db.select().from(deals).where(eq(deals.id, deal.id))).toHaveLength(0);
    expect(await db.select().from(txns).where(eq(txns.dealId, deal.id))).toHaveLength(0);
  });

  it("deleteDeal removes installment schedules and monthly rows", async () => {
    const deal = await purchaseDeal(inst({ extra_cost: 4_000 }), { db });
    const schedule = await db.select().from(installments).where(eq(installments.dealId, deal.id));
    expect(schedule).toHaveLength(1);

    await deleteDeal(deal.id, { db });

    expect(await db.select().from(deals).where(eq(deals.id, deal.id))).toHaveLength(0);
    expect(await db.select().from(installments).where(eq(installments.dealId, deal.id))).toHaveLength(0);
    expect(await db.select().from(txns).where(eq(txns.installmentId, schedule[0]!.id))).toHaveLength(0);
  });

  it("deleteDeal restores an imported buy row to the inbox", async () => {
    const imported = await db
      .insert(txns)
      .values({
        bookedAt: "2026-08-10",
        amount: -93_000,
        account: "toss_check",
        category: "unclassified",
        source: "csv",
        externalId: "delete-deal-import",
        reviewStatus: "inbox",
      })
      .returning();
    const created = await createDealFromImport(
      imported[0]!.id,
      { title: "잘못 연결한 상품", source_channel: "coupang", ship_in_amount: 3_000 },
      { db },
    );

    await deleteDeal(created.deal.id, { db });

    const restored = await db.select().from(txns).where(eq(txns.id, imported[0]!.id));
    expect(restored).toHaveLength(1);
    expect(restored[0]).toMatchObject({
      category: "unclassified",
      reviewStatus: "inbox",
      dealId: null,
      amount: -93_000,
      source: "csv",
    });
  });

  it("deleteDeal rejects a missing deal without changing other rows", async () => {
    const kept = await purchaseDeal(lump({ title: "keep" }), { db });

    await expect(deleteDeal("00000000-0000-4000-8000-000000000000", { db })).rejects.toMatchObject({
      name: "PostingError",
      status: 404,
    });

    expect(await db.select().from(deals).where(eq(deals.id, kept.id))).toHaveLength(1);
    expect(await db.select().from(txns).where(eq(txns.dealId, kept.id))).toHaveLength(2);
  });

  it("filters deals by explicit purchase or sale date", async () => {
    const julyBuy = await purchaseDeal(
      lump({ purchased_at: "2026-07-10", extra_cost: 0, title: "7월 매입 9월 판매" }),
      { db },
    );
    await markSold(
      julyBuy.id,
      {
        sold_at: "2026-09-05",
        sell_price: 120_000,
        sell_fee: 0,
        sell_channel: "daangn",
        account: "cash",
      },
      { db },
    );
    await purchaseDeal(
      lump({ purchased_at: "2026-09-08", extra_cost: 0, title: "9월 매입" }),
      { db },
    );

    const boughtInJuly = await queryDeals(
      { date_basis: "purchased", from: "2026-07-01", to: "2026-07-31" },
      db,
    );
    expect(boughtInJuly.deals.map((d) => d.title)).toEqual(["7월 매입 9월 판매"]);

    const soldInSeptember = await queryDeals(
      { status: "sold", date_basis: "sold", from: "2026-09-01", to: "2026-09-30" },
      db,
    );
    expect(soldInSeptember.deals.map((d) => d.title)).toEqual(["7월 매입 9월 판매"]);
    expect(soldInSeptember.totals.realized_pnl).toBe(27_000);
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
