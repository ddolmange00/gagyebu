import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { csvGeneric } from "../lib/import/csv-generic";
import { importBatch, resolveAdapter } from "../lib/import/runner";
import { parseBookedAt } from "../lib/import/types";
import * as schema from "../lib/db/schema";
import { deals, txns } from "../lib/db/schema";
import { queryDashboardWidgets } from "../lib/deals-view";
import {
  acceptImportRow,
  cancelDeal,
  createDealFromImport,
  deleteInboxRow,
  deleteTxn,
  linkImportToDeal,
  markLost,
  markSold,
  PostingError,
  purchaseDeal,
  recordLiving,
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

const installmentPay = {
  kind: "installment" as const,
  months: 3,
  card_label: "삼성카드",
  start_ym: "2026-08",
  due_day: 15,
  account: "other_card" as const,
};

function csvBytes(body: string): Uint8Array {
  return new TextEncoder().encode(body);
}

async function importCsv(db: LedgerDb, csv: string, filename = "card.csv") {
  return importBatch(
    {
      adapter: "csv-generic",
      filename,
      bytes: csvBytes(csv),
      mapping: {
        date_column: "date",
        amount_column: "amount",
        memo_column: "memo",
        account: "toss_check",
        expense_is_negative: true,
      },
    },
    { db },
  );
}

describe("CSV import + external_id idempotency", () => {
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

  it("reimport of the same external_id inserts 0", async () => {
    const csv = "date,amount,memo\n2026-08-01,90000,쿠팡\n";
    const first = await importCsv(db, csv);
    expect(first.parsed).toBe(1);
    expect(first.inserted).toBe(1);
    expect(first.inbox_count).toBe(1);
    expect(first.dupes).toBe(0);

    const rows = await db.select().from(txns);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.source).toBe("csv");
    expect(rows[0]?.reviewStatus).toBe("inbox");
    expect(rows[0]?.category).toBe("unclassified");
    expect(rows[0]?.amount).toBe(-90_000);
    expect(rows[0]?.externalId).toBe("csv-generic:2026-08-01:90000:1");

    const second = await importCsv(db, csv);
    expect(second.inserted).toBe(0);
    expect(second.inbox_count).toBe(0);
    expect(second.dupes).toBe(1);
    const after = await db.select().from(txns);
    expect(after).toHaveLength(1);
    expect(after[0]?.id).toBe(rows[0]?.id);
  });

  it("parser returns raw_amount and never flips the sign", async () => {
    const parsed = await csvGeneric.parse({
      filename: "t.csv",
      bytes: csvBytes("date,amount,memo\n2026-08-01,90000,쿠팡\n"),
    });
    expect(parsed).toHaveLength(1);
    expect(parsed[0]?.raw_amount).toBe("90000");
    expect(parsed[0]?.booked_at).toBe("2026-08-01");
    expect(parsed[0]).not.toHaveProperty("amount");
  });

  it("codef-card is reserved and the runner returns 400", () => {
    expect(() => resolveAdapter("codef-card")).toThrow(PostingError);
    try {
      resolveAdapter("codef-card");
    } catch (err) {
      expect(err).toMatchObject({ name: "PostingError", status: 400 });
    }
  });

  it("links a live lump_sum: old flip_buy gone, buy_txn_id/cost/purchased_at match import", async () => {
    const deal = await purchaseDeal(lump({ purchased_at: "2026-08-10" }), { db });
    const oldBuyId = deal.buyTxnId;
    expect(oldBuyId).toBeTruthy();

    const imported = await importCsv(db, "date,amount,memo\n2026-08-12,93000,쿠팡승인\n");
    expect(imported.inserted).toBe(1);
    const inbox = (await db.select().from(txns).where(eq(txns.reviewStatus, "inbox")))[0]!;

    const accepted = await acceptImportRow(
      inbox.id,
      { category: "flip_buy", deal_id: deal.id },
      { db },
    );
    expect(accepted.deal?.id).toBe(deal.id);
    expect(accepted.deal?.buyTxnId).toBe(inbox.id);
    expect(accepted.deal?.costAmount).toBe(90_000);
    expect(accepted.deal?.purchasedAt).toBe("2026-08-12");
    expect(accepted.txn.id).toBe(inbox.id);
    expect(accepted.txn.category).toBe("flip_buy");
    expect(accepted.txn.reviewStatus).toBe("posted");
    expect(accepted.txn.amount).toBe(-93_000);
    expect(accepted.txn.bookedAt).toBe("2026-08-12");
    expect(accepted.txn.dealId).toBe(deal.id);

    const old = await db.select().from(txns).where(eq(txns.id, oldBuyId!));
    expect(old).toHaveLength(0);
    const buys = await db.select().from(txns).where(eq(txns.category, "flip_buy"));
    expect(buys).toHaveLength(1);
    expect(buys[0]?.id).toBe(inbox.id);
    expect(buys[0]?.source).toBe("csv");
  });

  it("rejects installment, sold, lost, cancelled, already-csv buy, and living recategorize", async () => {
    const csv = "date,amount,memo\n2026-08-01,90000,승인\n2026-08-02,80000,승인2\n2026-08-03,70000,승인3\n2026-08-04,60000,승인4\n2026-08-05,50000,승인5\n";
    await importCsv(db, csv);
    const inbox = await db.select().from(txns).where(eq(txns.reviewStatus, "inbox"));
    expect(inbox.length).toBe(5);

    const instDeal = await purchaseDeal(
      lump({
        title: "할부폰",
        extra_cost: 0,
        payment: installmentPay,
      }),
      { db },
    );
    await expect(
      linkImportToDeal(inbox[0]!.id, instDeal.id, { db }),
    ).rejects.toMatchObject({ name: "PostingError", status: 400 });

    const soldDeal = await purchaseDeal(lump({ title: "sold", extra_cost: 0 }), { db });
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
    await expect(
      linkImportToDeal(inbox[1]!.id, soldDeal.id, { db }),
    ).rejects.toMatchObject({ name: "PostingError", status: 400 });

    const lostDeal = await purchaseDeal(lump({ title: "lost", extra_cost: 0 }), { db });
    await markLost(lostDeal.id, { lost_at: "2026-08-18" }, { db });
    await expect(
      linkImportToDeal(inbox[2]!.id, lostDeal.id, { db }),
    ).rejects.toMatchObject({ name: "PostingError", status: 400 });

    const cancelled = await purchaseDeal(lump({ title: "cancel", extra_cost: 0 }), { db });
    await cancelDeal(cancelled.id, { db });
    await expect(
      linkImportToDeal(inbox[3]!.id, cancelled.id, { db }),
    ).rejects.toMatchObject({ name: "PostingError", status: 400 });

    const csvDeal = await createDealFromImport(
      inbox[4]!.id,
      { source_channel: "coupang", title: "csv딜" },
      { db },
    );
    const extra = await importCsv(db, "date,amount,memo\n2026-08-06,40000,다른승인\n");
    expect(extra.inserted).toBe(1);
    const extraRow = (await db.select().from(txns).where(eq(txns.reviewStatus, "inbox")))[0]!;
    await expect(
      linkImportToDeal(extraRow.id, csvDeal.deal.id, { db }),
    ).rejects.toMatchObject({ name: "PostingError", status: 400 });

    const livingInbox = await importCsv(db, "date,amount,memo\n2026-08-07,12000,식비\n");
    const livingRow = (
      await db.select().from(txns).where(eq(txns.reviewStatus, "inbox"))
    ).find((r) => r.memo === "식비")!;
    expect(livingInbox.inserted).toBe(1);
    await acceptImportRow(livingRow.id, { category: "living" }, { db });
    const liveDeal = await purchaseDeal(lump({ title: "live", extra_cost: 0 }), { db });
    await expect(
      linkImportToDeal(livingRow.id, liveDeal.id, { db }),
    ).rejects.toMatchObject({ name: "PostingError", status: 400 });

    await expect(
      acceptImportRow(extraRow.id, { category: "living", deal_id: liveDeal.id }, { db }),
    ).rejects.toMatchObject({ name: "PostingError", status: 400 });
  });

  it("createDealFromImport requires source_channel and reuses the same row as flip_buy", async () => {
    await importCsv(db, "date,amount,memo\n2026-08-03,50000,새롯\n");
    const inbox = (await db.select().from(txns).where(eq(txns.reviewStatus, "inbox")))[0]!;

    await expect(createDealFromImport(inbox.id, {}, { db })).rejects.toMatchObject({
      name: "PostingError",
      status: 400,
    });
    await expect(
      acceptImportRow(inbox.id, { category: "flip_buy" }, { db }),
    ).rejects.toMatchObject({ name: "PostingError", status: 400 });

    const stillInbox = await db.select().from(txns).where(eq(txns.id, inbox.id));
    expect(stillInbox[0]?.reviewStatus).toBe("inbox");
    expect(stillInbox[0]?.category).toBe("unclassified");

    const created = await acceptImportRow(
      inbox.id,
      { category: "flip_buy", source_channel: "other", title: "수동제목" },
      { db },
    );
    expect(created.deal).toBeTruthy();
    expect(created.deal?.sourceChannel).toBe("other");
    expect(created.deal?.title).toBe("수동제목");
    expect(created.deal?.purchasedAt).toBe("2026-08-03");
    expect(created.deal?.paymentMethod).toBe("toss_check");
    expect(created.deal?.buyTxnId).toBe(inbox.id);
    expect(created.deal?.costAmount).toBe(50_000);
    expect(created.deal?.shipInAmount).toBe(0);
    expect(created.txn.id).toBe(inbox.id);
    expect(created.txn.category).toBe("flip_buy");
    expect(created.txn.reviewStatus).toBe("posted");
    expect(created.txn.bookedAt).toBe(created.deal?.purchasedAt);

    const allDeals = await db.select().from(deals);
    const buys = await db.select().from(txns).where(eq(txns.category, "flip_buy"));
    expect(allDeals).toHaveLength(1);
    expect(buys).toHaveLength(1);
    expect(buys[0]?.id).toBe(allDeals[0]?.buyTxnId);
  });

  it("rejects abs(csv) < ship_in", async () => {
    const deal = await purchaseDeal(lump({ ship_in_amount: 50_000, cost_amount: 40_000 }), { db });
    await importCsv(db, "date,amount,memo\n2026-08-01,10000,소액\n");
    const inbox = (await db.select().from(txns).where(eq(txns.reviewStatus, "inbox")))[0]!;
    await expect(
      acceptImportRow(inbox.id, { category: "flip_buy", deal_id: deal.id }, { db }),
    ).rejects.toMatchObject({ name: "PostingError", status: 400 });

    await expect(
      createDealFromImport(inbox.id, { source_channel: "coupang", ship_in_amount: 20_000 }, { db }),
    ).rejects.toMatchObject({ name: "PostingError", status: 400 });
  });

  it("accept+link failure does not leave a posted inbox row", async () => {
    const instDeal = await purchaseDeal(
      lump({ title: "할부", extra_cost: 0, payment: installmentPay }),
      { db },
    );
    await importCsv(db, "date,amount,memo\n2026-08-01,90000,승인\n");
    const inbox = (await db.select().from(txns).where(eq(txns.reviewStatus, "inbox")))[0]!;

    await expect(
      acceptImportRow(inbox.id, { category: "flip_buy", deal_id: instDeal.id }, { db }),
    ).rejects.toMatchObject({ name: "PostingError", status: 400 });

    const after = (await db.select().from(txns).where(eq(txns.id, inbox.id)))[0]!;
    expect(after.reviewStatus).toBe("inbox");
    expect(after.category).toBe("unclassified");
    expect(after.dealId).toBeNull();

    const posted = await db.select().from(txns).where(eq(txns.reviewStatus, "posted"));
    expect(posted.every((t) => t.category !== "unclassified")).toBe(true);
    expect(posted.some((t) => t.id === inbox.id)).toBe(false);
  });

  it("dashboard widgets ignore inbox rows", async () => {
    await recordLiving(
      { booked_at: "2026-08-05", amount: -10_000, account: "toss_check" },
      { db },
    );
    await importCsv(db, "date,amount,memo\n2026-08-06,50000,미분류유출\n");
    const before = await queryDashboardWidgets("2026-08", db);
    expect(before.living).toBe(10_000);
    expect(before.toss_outflow).toBe(10_000);

    const inbox = (await db.select().from(txns).where(eq(txns.reviewStatus, "inbox")))[0]!;
    await acceptImportRow(inbox.id, { category: "living" }, { db });
    const after = await queryDashboardWidgets("2026-08", db);
    expect(after.living).toBe(60_000);
    expect(after.toss_outflow).toBe(60_000);
  });

  it("imports datetime suffix and floored Excel serial as the calendar day", async () => {
    const result = await importCsv(
      db,
      "date,amount,memo\n2026-08-01 14:32:10,10000,공간\n2026-08-02T09:01:00,20000,티\n45800.605,30000,엑셀정오이후\n",
    );
    expect(result.inserted).toBe(3);
    const rows = await db.select().from(txns).where(eq(txns.reviewStatus, "inbox"));
    const byMemo = Object.fromEntries(rows.map((r) => [r.memo, r.bookedAt]));
    expect(byMemo["공간"]).toBe("2026-08-01");
    expect(byMemo["티"]).toBe("2026-08-02");
    expect(byMemo["엑셀정오이후"]).toBe("2025-05-23");
  });

  it("deletes a wrong-sign inbox row so it can be reimported", async () => {
    await importCsv(db, "date,amount,memo\n2026-08-01,90000,잘못\n");
    const inbox = (await db.select().from(txns).where(eq(txns.reviewStatus, "inbox")))[0]!;
    expect(inbox.amount).toBe(-90_000);

    await expect(deleteTxn(inbox.id, { db })).rejects.toMatchObject({
      name: "PostingError",
      status: 400,
    });

    await deleteInboxRow(inbox.id, { db });
    const gone = await db.select().from(txns).where(eq(txns.id, inbox.id));
    expect(gone).toHaveLength(0);

    const again = await importCsv(db, "date,amount,memo\n2026-08-01,90000,잘못\n");
    expect(again.inserted).toBe(1);
  });
});

describe("parseBookedAt", () => {
  it("floors Excel serial fractions so noon-or-later stays on the same day", () => {
    // 45800.605 = 2025-05-23 14:31; rounding would jump to 2025-05-24.
    expect(parseBookedAt("45800.605")).toBe("2025-05-23");
    expect(parseBookedAt("45800")).toBe("2025-05-23");
    expect(parseBookedAt("45800.999")).toBe("2025-05-23");
  });

  it("keeps the leading YYYY-MM-DD when a time or ISO T suffix is present", () => {
    expect(parseBookedAt("2026-08-01 14:32:10")).toBe("2026-08-01");
    expect(parseBookedAt("2026-08-01T14:32:10")).toBe("2026-08-01");
    expect(parseBookedAt("2026-08-01T14:32:10+09:00")).toBe("2026-08-01");
    expect(parseBookedAt("2026/08/01 09:00:00")).toBe("2026-08-01");
    expect(parseBookedAt("2026.08.01T23:59:59")).toBe("2026-08-01");
    expect(parseBookedAt("2026-08-01")).toBe("2026-08-01");
  });
});
