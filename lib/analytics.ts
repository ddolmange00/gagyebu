import { and, eq, inArray, sql } from "drizzle-orm";
import { getDb } from "./db/client";
import { deals, settings, tags, txns } from "./db/schema";
import { costBasis, realizedProfit, type KRW } from "./money";
import { dealCostFields, type DealRow, type LedgerDb } from "./posting";
import { monthBounds } from "./deals-view";
import {
  addDaysYmd,
  addMonthsYm,
  daysInclusive,
  startOfIsoWeek,
  weekBounds,
  yearBounds,
} from "./ym";

export type Grain = "day" | "week" | "month";

export type SeriesPoint = {
  key: string;
  label: string;
  value: KRW;
};

export type PerformancePoint = {
  key: string;
  label: string;
  pnl: KRW;
  cost: KRW;
  return_pct: number;
};

export type ChangeRate = {
  current: KRW;
  previous: KRW;
  delta: KRW;
  pct: number | null;
};

export type AssetPoint = {
  key: string;
  label: string;
  cash: KRW;
  inventory: KRW;
  total: KRW;
};

export type TagPerf = {
  tag_id: string | null;
  tag_name: string;
  units: number;
  revenue: KRW;
  cost: KRW;
  profit: KRW;
  margin_pct: number | null;
  hold_days_avg: number | null;
};

export type OpeningCash = {
  amount: KRW;
  as_of: string | null;
};

const GRAINS: readonly Grain[] = ["day", "week", "month"];

export function isGrain(v: unknown): v is Grain {
  return typeof v === "string" && (GRAINS as readonly string[]).includes(v);
}

function resolveDb(db?: LedgerDb): LedgerDb {
  return (db ?? getDb()) as LedgerDb;
}

function pct(current: number, previous: number): number | null {
  if (previous === 0) return null;
  return ((current - previous) / Math.abs(previous)) * 100;
}

function monthLabel(ym: string): string {
  return `${Number(ym.slice(5, 7))}월`;
}

function mdLabel(ymd: string): string {
  return `${Number(ymd.slice(5, 7))}.${Number(ymd.slice(8, 10))}`;
}

export function weekLabel(start: string): string {
  const month = Number(start.slice(5, 7));
  const day = Number(start.slice(8, 10));
  const weekOfMonth = Math.floor((day - 1) / 7) + 1;
  return `${month}월 ${weekOfMonth}주차`;
}

function bucketKey(ymd: string, grain: Grain): string {
  if (grain === "day") return ymd;
  if (grain === "week") return startOfIsoWeek(ymd);
  return ymd.slice(0, 7);
}

function bucketLabel(key: string, grain: Grain): string {
  if (grain === "day") return mdLabel(key);
  if (grain === "week") return weekLabel(key);
  return monthLabel(key);
}

function rangeForGrain(asOf: string, grain: Grain): { from: string; to: string } {
  if (grain === "day") return { from: addDaysYmd(asOf, -59), to: asOf };
  if (grain === "week") return { from: addDaysYmd(startOfIsoWeek(asOf), -25 * 7), to: asOf };
  return { from: `${addMonthsYm(asOf.slice(0, 7), -23)}-01`, to: asOf };
}

export async function getOpeningCash(db?: LedgerDb): Promise<OpeningCash> {
  const conn = resolveDb(db);
  const rows = await conn
    .select()
    .from(settings)
    .where(inArray(settings.key, ["opening_cash", "opening_as_of"]));
  const map = new Map(rows.map((r) => [r.key, r.value]));
  const raw = map.get("opening_cash") ?? "0";
  const amount = /^-?\d+$/.test(raw) ? Number(raw) : 0;
  const as_of = map.get("opening_as_of") || null;
  return { amount, as_of };
}

export async function setOpeningCash(
  input: { amount: number; as_of: string | null },
  db?: LedgerDb,
): Promise<OpeningCash> {
  const conn = resolveDb(db);
  await conn
    .insert(settings)
    .values({ key: "opening_cash", value: String(input.amount) })
    .onConflictDoUpdate({ target: settings.key, set: { value: String(input.amount) } });
  if (input.as_of) {
    await conn
      .insert(settings)
      .values({ key: "opening_as_of", value: input.as_of })
      .onConflictDoUpdate({ target: settings.key, set: { value: input.as_of } });
  } else {
    await conn.delete(settings).where(eq(settings.key, "opening_as_of"));
  }
  return { amount: input.amount, as_of: input.as_of };
}

function dealProfit(d: DealRow): KRW {
  const status = d.status === "lost" ? "lost" : "sold";
  return realizedProfit({
    status,
    sell_price: d.sellPrice,
    sell_fee: d.sellFee,
    ...dealCostFields(d),
  });
}

export async function daangnProfitInRange(
  start: string,
  next: string,
  db?: LedgerDb,
): Promise<KRW> {
  const conn = resolveDb(db);
  const rows = await conn
    .select()
    .from(deals)
    .where(
      and(
        eq(deals.status, "sold"),
        eq(deals.sellChannel, "daangn"),
        sql`${deals.soldAt} >= ${start}`,
        sql`${deals.soldAt} < ${next}`,
      ),
    );
  return rows.reduce((s, d) => s + dealProfit(d), 0);
}

export async function queryDaangnChangeRates(
  asOf: string,
  db?: LedgerDb,
): Promise<{ day: ChangeRate; week: ChangeRate }> {
  const dayStart = asOf;
  const dayNext = addDaysYmd(asOf, 1);
  const prevDay = addDaysYmd(asOf, -1);
  const week = weekBounds(asOf);
  const prevWeek = { start: addDaysYmd(week.start, -7), next: week.start };

  const [dayCur, dayPrev, weekCur, weekPrev] = await Promise.all([
    daangnProfitInRange(dayStart, dayNext, db),
    daangnProfitInRange(prevDay, dayStart, db),
    daangnProfitInRange(week.start, week.next, db),
    daangnProfitInRange(prevWeek.start, prevWeek.next, db),
  ]);

  return {
    day: {
      current: dayCur,
      previous: dayPrev,
      delta: dayCur - dayPrev,
      pct: pct(dayCur, dayPrev),
    },
    week: {
      current: weekCur,
      previous: weekPrev,
      delta: weekCur - weekPrev,
      pct: pct(weekCur, weekPrev),
    },
  };
}

export async function queryDaangnPerformanceSeries(
  asOf: string,
  grain: Grain,
  db?: LedgerDb,
): Promise<PerformancePoint[]> {
  const { from, to } = rangeForGrain(asOf, grain);
  const conn = resolveDb(db);
  const rows = await conn
    .select()
    .from(deals)
    .where(
      and(
        eq(deals.status, "sold"),
        eq(deals.sellChannel, "daangn"),
        sql`${deals.soldAt} >= ${from}`,
        sql`${deals.soldAt} <= ${to}`,
      ),
    );

  const buckets = new Map<string, { pnl: KRW; cost: KRW }>();
  if (grain === "day") {
    for (const d of daysInclusive(from, to)) buckets.set(d, { pnl: 0, cost: 0 });
  } else if (grain === "week") {
    for (let k = startOfIsoWeek(from); k <= to; k = addDaysYmd(k, 7)) {
      buckets.set(k, { pnl: 0, cost: 0 });
    }
  } else {
    for (let ym = from.slice(0, 7); ym <= to.slice(0, 7); ym = addMonthsYm(ym, 1)) {
      buckets.set(ym, { pnl: 0, cost: 0 });
    }
  }

  for (const d of rows) {
    if (!d.soldAt) continue;
    const key = bucketKey(d.soldAt, grain);
    const bucket = buckets.get(key) ?? { pnl: 0, cost: 0 };
    bucket.pnl += dealProfit(d);
    bucket.cost += costBasis(dealCostFields(d));
    buckets.set(key, bucket);
  }

  return [...buckets.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => ({
      key,
      label: bucketLabel(key, grain),
      pnl: value.pnl,
      cost: value.cost,
      return_pct: value.cost === 0 ? 0 : (value.pnl / value.cost) * 100,
    }));
}

export async function queryDaangnProfitSeries(
  asOf: string,
  grain: Grain,
  db?: LedgerDb,
): Promise<SeriesPoint[]> {
  const points = await queryDaangnPerformanceSeries(asOf, grain, db);
  return points.map((point) => ({
    key: point.key,
    label: point.label,
    value: point.pnl,
  }));
}

function inventoryOn(dealsRows: DealRow[], date: string): KRW {
  let sum = 0;
  for (const d of dealsRows) {
    if (d.status === "cancelled") continue;
    if (!d.purchasedAt || d.purchasedAt > date) continue;
    if (d.status === "sold" || d.status === "lost") {
      if (d.soldAt && d.soldAt <= date) continue;
    }
    sum += costBasis(dealCostFields(d));
  }
  return sum;
}

function cashOn(
  opening: OpeningCash,
  posted: Array<{ bookedAt: string; amount: number }>,
  date: string,
): KRW {
  let cash = opening.amount;
  const from = opening.as_of;
  for (const t of posted) {
    if (t.bookedAt > date) continue;
    if (from && t.bookedAt < from) continue;
    cash += t.amount;
  }
  return cash;
}

export async function queryAssetSeries(
  asOf: string,
  grain: Grain,
  db?: LedgerDb,
): Promise<{ opening: OpeningCash; points: AssetPoint[]; latest: AssetPoint }> {
  const conn = resolveDb(db);
  const opening = await getOpeningCash(conn);
  const { from, to } = rangeForGrain(asOf, grain);

  const [dealRows, txnRows] = await Promise.all([
    conn.select().from(deals),
    conn
      .select({ bookedAt: txns.bookedAt, amount: txns.amount })
      .from(txns)
      .where(eq(txns.reviewStatus, "posted")),
  ]);

  const keys: string[] = [];
  if (grain === "day") {
    keys.push(...daysInclusive(from, to));
  } else if (grain === "week") {
    for (let k = startOfIsoWeek(from); k <= to; k = addDaysYmd(k, 7)) keys.push(k);
  } else {
    for (let ym = from.slice(0, 7); ym <= to.slice(0, 7); ym = addMonthsYm(ym, 1)) {
      keys.push(ym);
    }
  }

  const endOf = (key: string): string => {
    if (grain === "day") return key;
    if (grain === "week") {
      const end = addDaysYmd(key, 6);
      return end > to ? to : end;
    }
    const { next } = monthBounds(key);
    const last = addDaysYmd(next, -1);
    return last > to ? to : last;
  };

  const points: AssetPoint[] = keys.map((key) => {
    const date = endOf(key);
    const cash = cashOn(opening, txnRows, date);
    const inventory = inventoryOn(dealRows, date);
    return {
      key,
      label: bucketLabel(key, grain),
      cash,
      inventory,
      total: cash + inventory,
    };
  });

  const latestDate = to;
  const latest: AssetPoint = {
    key: latestDate,
    label: mdLabel(latestDate),
    cash: cashOn(opening, txnRows, latestDate),
    inventory: inventoryOn(dealRows, latestDate),
    total: cashOn(opening, txnRows, latestDate) + inventoryOn(dealRows, latestDate),
  };

  return { opening, points, latest };
}

function holdDays(purchasedAt: string | null, soldAt: string | null): number | null {
  if (!purchasedAt || !soldAt) return null;
  const a = Date.parse(`${purchasedAt}T00:00:00Z`);
  const b = Date.parse(`${soldAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b) || b < a) return null;
  return Math.round((b - a) / 86_400_000);
}

function aggregateTagPerf(rows: DealRow[], nameOf: Map<string, string>): TagPerf[] {
  const groups = new Map<string, DealRow[]>();
  for (const d of rows) {
    const key = d.productTagId ?? "";
    const list = groups.get(key) ?? [];
    list.push(d);
    groups.set(key, list);
  }

  const out: TagPerf[] = [];
  for (const [key, list] of groups) {
    let revenue = 0;
    let cost = 0;
    let profit = 0;
    let holdSum = 0;
    let holdN = 0;
    for (const d of list) {
      const c = costBasis(dealCostFields(d));
      const rev = d.sellPrice - d.sellFee;
      revenue += rev;
      cost += c;
      profit += dealProfit(d);
      const h = holdDays(d.purchasedAt, d.soldAt);
      if (h != null) {
        holdSum += h;
        holdN += 1;
      }
    }
    out.push({
      tag_id: key || null,
      tag_name: key ? (nameOf.get(key) ?? "삭제된 태그") : "미분류",
      units: list.length,
      revenue,
      cost,
      profit,
      margin_pct: revenue === 0 ? null : (profit / revenue) * 100,
      hold_days_avg: holdN === 0 ? null : holdSum / holdN,
    });
  }
  out.sort((a, b) => b.profit - a.profit);
  return out;
}

export type DaangnDashboard = {
  as_of: string;
  week: { start: string; next: string; units: number; profit: KRW; revenue: KRW };
  month: { ym: string; units: number; profit: KRW; revenue: KRW };
  year: { year: number; units: number; profit: KRW; revenue: KRW };
  win_rate: number | null;
  avg_profit: KRW | null;
  by_tag_week: TagPerf[];
  by_tag_month: TagPerf[];
  by_tag_year: TagPerf[];
  recent: Array<{
    id: string;
    title: string;
    tag_name: string | null;
    sold_at: string;
    profit: KRW;
    revenue: KRW;
  }>;
};

export async function queryDaangnDashboard(
  asOf: string,
  db?: LedgerDb,
): Promise<DaangnDashboard> {
  const conn = resolveDb(db);
  const week = weekBounds(asOf);
  const { start: monthStart, next: monthNext } = monthBounds(asOf.slice(0, 7));
  const year = yearBounds(asOf);

  const soldRows = await conn
    .select()
    .from(deals)
    .where(and(eq(deals.status, "sold"), eq(deals.sellChannel, "daangn")));

  const lostRows = await conn
    .select({ id: deals.id })
    .from(deals)
    .where(
      and(
        eq(deals.status, "lost"),
        sql`${deals.soldAt} >= ${year.start}`,
        sql`${deals.soldAt} < ${year.next}`,
      ),
    );

  const tagIds = soldRows.map((d) => d.productTagId);
  const soldTagIds = tagIds.filter((id): id is string => !!id);
  const nameRows =
    soldTagIds.length === 0
      ? []
      : await conn.select().from(tags).where(inArray(tags.id, soldTagIds));
  const nameOf = new Map(nameRows.map((t) => [t.id, t.name]));

  const inRange = (start: string, next: string) =>
    soldRows.filter((d) => d.soldAt && d.soldAt >= start && d.soldAt < next);

  const summarize = (list: DealRow[]) => ({
    units: list.length,
    profit: list.reduce((s, d) => s + dealProfit(d), 0),
    revenue: list.reduce((s, d) => s + (d.sellPrice - d.sellFee), 0),
  });

  const weekList = inRange(week.start, week.next);
  const monthList = inRange(monthStart, monthNext);
  const yearList = inRange(year.start, year.next);
  const yearSummary = summarize(yearList);
  const closed = yearList.length + lostRows.length;

  const recent = [...soldRows]
    .filter((d) => d.soldAt)
    .sort((a, b) => (b.soldAt ?? "").localeCompare(a.soldAt ?? "") || b.createdAt.valueOf() - a.createdAt.valueOf())
    .slice(0, 12)
    .map((d) => ({
      id: d.id,
      title: d.title,
      tag_name: d.productTagId ? (nameOf.get(d.productTagId) ?? null) : null,
      sold_at: d.soldAt!,
      profit: dealProfit(d),
      revenue: d.sellPrice - d.sellFee,
    }));

  return {
    as_of: asOf,
    week: { start: week.start, next: week.next, ...summarize(weekList) },
    month: { ym: asOf.slice(0, 7), ...summarize(monthList) },
    year: { year: Number(asOf.slice(0, 4)), ...yearSummary },
    win_rate: closed === 0 ? null : yearList.length / closed,
    avg_profit: yearList.length === 0 ? null : Math.round(yearSummary.profit / yearList.length),
    by_tag_week: aggregateTagPerf(weekList, nameOf),
    by_tag_month: aggregateTagPerf(monthList, nameOf),
    by_tag_year: aggregateTagPerf(yearList, nameOf),
    recent,
  };
}

export type LivingTagSpend = {
  tag_id: string | null;
  tag_name: string;
  amount: KRW;
};

export async function queryLivingByTag(
  ym: string,
  db?: LedgerDb,
): Promise<LivingTagSpend[]> {
  const conn = resolveDb(db);
  const { start, next } = monthBounds(ym);
  const rows = await conn
    .select({ amount: txns.amount, tagId: txns.tagId })
    .from(txns)
    .where(
      and(
        eq(txns.category, "living"),
        eq(txns.reviewStatus, "posted"),
        sql`${txns.bookedAt} >= ${start}`,
        sql`${txns.bookedAt} < ${next}`,
        sql`${txns.amount} < 0`,
      ),
    );
  const ids = rows.map((r) => r.tagId);
  const livingIds = ids.filter((id): id is string => !!id);
  const nameRows =
    livingIds.length === 0
      ? []
      : await conn.select().from(tags).where(inArray(tags.id, livingIds));
  const nameOf = new Map(nameRows.map((t) => [t.id, t.name]));
  const groups = new Map<string, KRW>();
  for (const r of rows) {
    const key = r.tagId ?? "";
    groups.set(key, (groups.get(key) ?? 0) + Math.abs(r.amount));
  }
  return [...groups.entries()]
    .map(([key, amount]) => ({
      tag_id: key || null,
      tag_name: key ? (nameOf.get(key) ?? "삭제된 태그") : "미분류",
      amount,
    }))
    .sort((a, b) => b.amount - a.amount);
}

export async function queryMonthCompare(
  ym: string,
  db?: LedgerDb,
): Promise<{
  realized: ChangeRate;
  living: ChangeRate;
  daangn_inflow: ChangeRate;
}> {
  const conn = resolveDb(db);
  const prevYm = addMonthsYm(ym, -1);
  const thisB = monthBounds(ym);
  const prevB = monthBounds(prevYm);

  const soldIn = async (start: string, next: string) => {
    const rows = await conn
      .select()
      .from(deals)
      .where(
        and(
          inArray(deals.status, ["sold", "lost"]),
          sql`${deals.soldAt} >= ${start}`,
          sql`${deals.soldAt} < ${next}`,
        ),
      );
    return rows.reduce((s, d) => s + dealProfit(d), 0);
  };

  const livingIn = async (start: string, next: string) => {
    const rows = await conn
      .select({ amount: txns.amount })
      .from(txns)
      .where(
        and(
          eq(txns.category, "living"),
          eq(txns.reviewStatus, "posted"),
          sql`${txns.bookedAt} >= ${start}`,
          sql`${txns.bookedAt} < ${next}`,
          sql`${txns.amount} < 0`,
        ),
      );
    return rows.reduce((s, r) => s + Math.abs(r.amount), 0);
  };

  const inflowIn = async (start: string, next: string) => {
    const rows = await conn
      .select({ amount: txns.amount })
      .from(txns)
      .where(
        and(
          eq(txns.category, "flip_sell"),
          eq(txns.reviewStatus, "posted"),
          sql`${txns.bookedAt} >= ${start}`,
          sql`${txns.bookedAt} < ${next}`,
          sql`${txns.amount} > 0`,
        ),
      );
    return rows.reduce((s, r) => s + r.amount, 0);
  };

  const [rCur, rPrev, lCur, lPrev, iCur, iPrev] = await Promise.all([
    soldIn(thisB.start, thisB.next),
    soldIn(prevB.start, prevB.next),
    livingIn(thisB.start, thisB.next),
    livingIn(prevB.start, prevB.next),
    inflowIn(thisB.start, thisB.next),
    inflowIn(prevB.start, prevB.next),
  ]);

  const pack = (current: number, previous: number): ChangeRate => ({
    current,
    previous,
    delta: current - previous,
    pct: pct(current, previous),
  });

  return {
    realized: pack(rCur, rPrev),
    living: pack(lCur, lPrev),
    daangn_inflow: pack(iCur, iPrev),
  };
}
