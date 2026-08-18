import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  queryAssetSeries,
  queryDaangnChangeRates,
  queryDaangnDashboard,
  queryDaangnPerformanceSeries,
  queryLivingByTag,
  setOpeningCash,
  weekLabel,
} from "../lib/analytics";
import * as schema from "../lib/db/schema";
import { changePct, formatPct, formatPctWhole } from "../lib/money";
import {
  markSold,
  purchaseDeal,
  recordLiving,
  type LedgerDb,
  type PurchaseInput,
} from "../lib/posting";
import { listTags } from "../lib/tags";
import { startOfIsoWeek } from "../lib/ym";
import { applySchema, TRUNCATE_SQL } from "./apply-schema";

const lump = (over: Partial<PurchaseInput> = {}): PurchaseInput => ({
  title: "에어팟 프로 2",
  source_channel: "coupang",
  purchased_at: "2026-08-10",
  cost_amount: 90_000,
  ship_in_amount: 3_000,
  extra_cost: 0,
  payment: { kind: "lump_sum", account: "toss_check" },
  ...over,
});

describe("tags + daangn analytics + assets", () => {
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
    await pglite.exec(TRUNCATE_SQL);
  });

  it("reuses a product tag by name and groups daangn sales", async () => {
    const first = await purchaseDeal(lump({ product_tag: "에어팟 프로 2" }), { db });
    const second = await purchaseDeal(
      lump({
        title: "에어팟 프로 2 새상품",
        product_tag: "에어팟 프로 2",
        purchased_at: "2026-08-11",
      }),
      { db },
    );
    expect(first.productTagId).toBeTruthy();
    expect(second.productTagId).toBe(first.productTagId);
    const tags = await listTags("product", db);
    expect(tags).toHaveLength(1);
    expect(tags[0]?.name).toBe("에어팟 프로 2");

    await markSold(
      first.id,
      {
        sold_at: "2026-08-16",
        sell_price: 120_000,
        sell_fee: 0,
        sell_channel: "daangn",
        account: "cash",
      },
      { db },
    );
    await markSold(
      second.id,
      {
        sold_at: "2026-08-16",
        sell_price: 110_000,
        sell_fee: 0,
        sell_channel: "daangn",
        account: "cash",
      },
      { db },
    );

    const dash = await queryDaangnDashboard("2026-08-16", db);
    expect(dash.week.units).toBe(2);
    expect(dash.month.units).toBe(2);
    expect(dash.year.units).toBe(2);
    expect(dash.week.profit).toBe(27_000 + 17_000);
    expect(dash.by_tag_week).toHaveLength(1);
    expect(dash.by_tag_week[0]?.tag_name).toBe("에어팟 프로 2");
    expect(dash.by_tag_week[0]?.units).toBe(2);
    expect(dash.by_tag_week[0]?.margin_pct).toBeCloseTo((44_000 / 230_000) * 100, 5);

    const change = await queryDaangnChangeRates("2026-08-16", db);
    expect(change.day.current).toBe(44_000);
    expect(change.day.previous).toBe(0);
    expect(change.day.pct).toBeNull();
    expect(change.week.current).toBe(44_000);

    const performance = await queryDaangnPerformanceSeries("2026-08-16", "week", db);
    const currentWeek = performance.find((point) => point.key === "2026-08-10");
    expect(performance).toHaveLength(26);
    expect(currentWeek?.pnl).toBe(44_000);
    expect(currentWeek?.cost).toBe(186_000);
    expect(currentWeek?.return_pct).toBeCloseTo((44_000 / 186_000) * 100, 5);
  });

  it("asset total stays flat on buy and rises by profit on daangn sell", async () => {
    await setOpeningCash({ amount: 1_000_000, as_of: "2026-08-01" }, db);
    const deal = await purchaseDeal(lump(), { db });
    const afterBuy = await queryAssetSeries("2026-08-10", "day", db);
    const buyPoint = afterBuy.points.find((p) => p.key === "2026-08-10");
    expect(buyPoint?.cash).toBe(1_000_000 - 93_000);
    expect(buyPoint?.inventory).toBe(93_000);
    expect(buyPoint?.total).toBe(1_000_000);

    await markSold(
      deal.id,
      {
        sold_at: "2026-08-15",
        sell_price: 120_000,
        sell_fee: 0,
        sell_channel: "daangn",
        account: "cash",
      },
      { db },
    );
    const afterSell = await queryAssetSeries("2026-08-15", "day", db);
    const sellPoint = afterSell.points.find((p) => p.key === "2026-08-15");
    expect(sellPoint?.inventory).toBe(0);
    expect(sellPoint?.total).toBe(1_027_000);
  });

  it("living tags group monthly spend", async () => {
    await recordLiving(
      { booked_at: "2026-08-05", amount: -12_000, account: "toss_check", tag: "식비" },
      { db },
    );
    await recordLiving(
      { booked_at: "2026-08-06", amount: -8_000, account: "toss_check", tag: "식비" },
      { db },
    );
    await recordLiving(
      { booked_at: "2026-08-07", amount: -3_000, account: "toss_check", tag: "교통" },
      { db },
    );
    const rows = await queryLivingByTag("2026-08", db);
    expect(rows.find((r) => r.tag_name === "식비")?.amount).toBe(20_000);
    expect(rows.find((r) => r.tag_name === "교통")?.amount).toBe(3_000);
  });
});

describe("changePct / week start", () => {
  it("formats percent and returns null when previous is 0", () => {
    expect(changePct(20, 10)).toBe(100);
    expect(changePct(5, 10)).toBe(-50);
    expect(changePct(1, 0)).toBeNull();
    expect(formatPct(12.34)).toBe("+12.3%");
    expect(formatPct(-1)).toBe("\u22121.0%");
    expect(formatPct(null)).toBe("—");
    expect(formatPctWhole(12.6)).toBe("+13%");
    expect(formatPctWhole(-1.4)).toBe("\u22121%");
    expect(formatPctWhole(null)).toBe("—");
  });

  it("ISO week starts Monday", () => {
    expect(startOfIsoWeek("2026-08-16")).toBe("2026-08-10");
    expect(startOfIsoWeek("2026-08-10")).toBe("2026-08-10");
    expect(weekLabel("2026-08-03")).toBe("8월 1주차");
    expect(weekLabel("2026-08-31")).toBe("8월 5주차");
  });
});
