import { and, desc, eq, gte, ilike, inArray, lt, or, sql } from "drizzle-orm";
import { getDb } from "./db/client";
import { deals, installments, monthBudgets, tags, txns } from "./db/schema";
import { costBasis, realizedProfit, type KRW } from "./money";
import {
  dealCostFields,
  isAccount,
  isTxnWriteCategory,
  isYmd,
  isYm,
  type Account,
  type DealRow,
  type LedgerDb,
  type TxnRow,
} from "./posting";

export const STATUS_LABEL: Record<string, string> = {
  sourced: "후보",
  purchased: "보유",
  listed: "판매중",
  sold: "판매완료",
  lost: "손실",
  cancelled: "취소",
};

export const CHANNEL_LABEL: Record<string, string> = {
  coupang: "쿠팡",
  daangn: "당근",
  other: "기타",
};

export const ACCOUNT_LABEL: Record<string, string> = {
  toss_check: "토스 체크",
  cash: "현금",
  other_card: "기타 카드",
  transfer: "이체",
  installment: "할부",
};

export const CATEGORY_LABEL: Record<string, string> = {
  flip_buy: "매수",
  flip_sell: "매도",
  flip_extra: "추가 비용",
  living: "생활비",
  card_bill: "카드 대금",
  installment: "할부",
  adjust: "기타 수입·조정",
  unclassified: "미분류",
};

export const DEAL_STATUSES = [
  "sourced",
  "purchased",
  "listed",
  "sold",
  "lost",
  "cancelled",
] as const;

export const TXN_CATEGORIES = [
  "flip_buy",
  "flip_sell",
  "flip_extra",
  "living",
  "card_bill",
  "installment",
  "adjust",
  "unclassified",
] as const;

export const TXN_ACCOUNTS = ["toss_check", "cash", "other_card", "transfer"] as const;

export type DealJson = {
  id: string;
  title: string;
  source_channel: DealRow["sourceChannel"];
  sell_channel: DealRow["sellChannel"];
  status: DealRow["status"];
  purchased_at: string | null;
  sold_at: string | null;
  cost_amount: number;
  ship_in_amount: number;
  extra_cost: number;
  sell_price: number;
  sell_fee: number;
  payment_method: DealRow["paymentMethod"];
  buy_txn_id: string | null;
  sell_txn_id: string | null;
  extra_txn_id: string | null;
  notes: string | null;
  product_tag_id: string | null;
  product_tag: string | null;
  created_at: string;
  cost_basis: number;
  realized_profit: number | null;
};

export type DealFilters = {
  status?: string;
  ym?: string;
  q?: string;
  date_basis?: DealDateBasis;
  from?: string;
  to?: string;
};

export const DEAL_DATE_BASES = ["purchased", "sold", "created", "activity"] as const;
export type DealDateBasis = (typeof DEAL_DATE_BASES)[number];

export function isDealDateBasis(value: unknown): value is DealDateBasis {
  return typeof value === "string" && (DEAL_DATE_BASES as readonly string[]).includes(value);
}

export function monthBounds(ym: string): { start: string; next: string } {
  const [yearStr, monthStr] = ym.split("-");
  const year = Number(yearStr);
  const month = Number(monthStr);
  const start = `${ym}-01`;
  const next =
    month === 12
      ? `${year + 1}-01-01`
      : `${year}-${String(month + 1).padStart(2, "0")}-01`;
  return { start, next };
}

export function serializeDeal(d: DealRow, tagName: string | null = null): DealJson {
  const cost = dealCostFields(d);
  const realized =
    d.status === "sold" || d.status === "lost"
      ? realizedProfit({
          status: d.status,
          sell_price: d.sellPrice,
          sell_fee: d.sellFee,
          ...cost,
        })
      : null;
  return {
    id: d.id,
    title: d.title,
    source_channel: d.sourceChannel,
    sell_channel: d.sellChannel,
    status: d.status,
    purchased_at: d.purchasedAt,
    sold_at: d.soldAt,
    cost_amount: d.costAmount,
    ship_in_amount: d.shipInAmount,
    extra_cost: d.extraCost,
    sell_price: d.sellPrice,
    sell_fee: d.sellFee,
    payment_method: d.paymentMethod,
    buy_txn_id: d.buyTxnId,
    sell_txn_id: d.sellTxnId,
    extra_txn_id: d.extraTxnId,
    notes: d.notes,
    product_tag_id: d.productTagId,
    product_tag: tagName,
    created_at: d.createdAt instanceof Date ? d.createdAt.toISOString() : String(d.createdAt),
    cost_basis: costBasis(cost),
    realized_profit: realized,
  };
}

async function loadTagNames(
  conn: LedgerDb,
  ids: Array<string | null | undefined>,
): Promise<Map<string, string>> {
  const uniq = [...new Set(ids.filter((id): id is string => typeof id === "string"))];
  if (uniq.length === 0) return new Map();
  const rows = await conn.select().from(tags).where(inArray(tags.id, uniq));
  return new Map(rows.map((r) => [r.id, r.name]));
}

function resolveDb(db?: LedgerDb): LedgerDb {
  return (db ?? getDb()) as LedgerDb;
}

export async function queryDeals(
  filters: DealFilters = {},
  db?: LedgerDb,
): Promise<{ deals: DealJson[]; totals: { count: number; inventory_cost: number; realized_pnl: number } }> {
  const conn = resolveDb(db);
  const conds = [];
  if (filters.status) {
    conds.push(eq(deals.status, filters.status as DealRow["status"]));
  }
  if (filters.ym) {
    const { start, next } = monthBounds(filters.ym);
    conds.push(
      or(
        and(gte(deals.purchasedAt, start), lt(deals.purchasedAt, next)),
        and(gte(deals.soldAt, start), lt(deals.soldAt, next)),
      )!,
    );
  }
  const dateBasis = filters.date_basis ?? "purchased";
  const from = isYmd(filters.from) ? filters.from : undefined;
  const to = isYmd(filters.to) ? filters.to : undefined;
  if (from || to) {
    const dateConds = [];
    const addRange = (column: typeof deals.purchasedAt | typeof deals.soldAt) => {
      const range = [];
      if (from) range.push(gte(column, from));
      if (to) range.push(sql`${column} <= ${to}`);
      return and(...range)!;
    };
    if (dateBasis === "purchased" || dateBasis === "activity") {
      dateConds.push(addRange(deals.purchasedAt));
    }
    if (dateBasis === "sold" || dateBasis === "activity") {
      dateConds.push(addRange(deals.soldAt));
    }
    if (dateBasis === "created") {
      const createdRange = [];
      if (from) createdRange.push(sql`${deals.createdAt}::date >= ${from}`);
      if (to) createdRange.push(sql`${deals.createdAt}::date <= ${to}`);
      dateConds.push(and(...createdRange)!);
    }
    conds.push(dateConds.length === 1 ? dateConds[0]! : or(...dateConds)!);
  }
  if (filters.q) {
    const escaped = filters.q.replace(/[%_\\]/g, "\\$&");
    conds.push(ilike(deals.title, `%${escaped}%`));
  }

  const order =
    dateBasis === "sold"
      ? [desc(deals.soldAt), desc(deals.createdAt)]
      : dateBasis === "created"
        ? [desc(deals.createdAt)]
        : [desc(deals.purchasedAt), desc(deals.createdAt)];

  const rows = await conn
    .select()
    .from(deals)
    .where(conds.length ? and(...conds) : undefined)
    .orderBy(...order);

  const names = await loadTagNames(conn, rows.map((d) => d.productTagId));
  const json = rows.map((d) => serializeDeal(d, d.productTagId ? (names.get(d.productTagId) ?? null) : null));
  let inventory_cost = 0;
  let realized_pnl = 0;
  const soldMonth = filters.ym ? monthBounds(filters.ym) : null;
  for (const d of json) {
    if (d.status === "purchased" || d.status === "listed") inventory_cost += d.cost_basis;
    if (d.realized_profit == null) continue;
    // Monthly P&L follows sold_at only — a July buy sold in September must not land in July totals.
    if (
      soldMonth &&
      (!d.sold_at || d.sold_at < soldMonth.start || d.sold_at >= soldMonth.next)
    ) {
      continue;
    }
    realized_pnl += d.realized_profit;
  }
  return {
    deals: json,
    totals: { count: json.length, inventory_cost, realized_pnl },
  };
}

export async function queryDealById(
  id: string,
  db?: LedgerDb,
): Promise<{ deal: DealJson; txns: TxnRow[]; tag_names: Record<string, string> } | null> {
  const conn = resolveDb(db);
  const rows = await conn.select().from(deals).where(eq(deals.id, id)).limit(1);
  const deal = rows[0];
  if (!deal) return null;
  const instRows = await conn
    .select({ id: installments.id })
    .from(installments)
    .where(eq(installments.dealId, id))
    .limit(1);
  const instId = instRows[0]?.id;
  const linked = await conn
    .select()
    .from(txns)
    .where(instId ? or(eq(txns.dealId, id), eq(txns.installmentId, instId))! : eq(txns.dealId, id))
    .orderBy(txns.bookedAt);
  const names = await loadTagNames(conn, [deal.productTagId, ...linked.map((t) => t.tagId)]);
  return {
    deal: serializeDeal(deal, deal.productTagId ? (names.get(deal.productTagId) ?? null) : null),
    txns: linked,
    tag_names: Object.fromEntries(names),
  };
}

export type DashboardWidgets = {
  ym: string;
  realized_pnl: KRW;
  other_income: KRW;
  total_profit: KRW;
  personal_expense: KRW;
  unsold_inventory_outflow: KRW;
  total_expense: KRW;
  wealth_change: KRW;
  inventory_cost: KRW;
  toss_outflow: KRW;
  living: KRW;
  living_limit: KRW | null;
  living_notes: string | null;
  installment_due: KRW;
  recent: DealJson[];
};

export async function queryDashboardWidgets(
  ym: string,
  db?: LedgerDb,
): Promise<DashboardWidgets> {
  const conn = resolveDb(db);
  const { start, next } = monthBounds(ym);

  const inventoryRows = await conn
    .select()
    .from(deals)
    .where(inArray(deals.status, ["purchased", "listed"]));
  const inventory_cost = inventoryRows.reduce((s, d) => s + costBasis(dealCostFields(d)), 0);

  const realizedRows = await conn
    .select()
    .from(deals)
    .where(
      and(
        inArray(deals.status, ["sold", "lost"]),
        gte(deals.soldAt, start),
        lt(deals.soldAt, next),
      ),
    );
  const realized_pnl = realizedRows.reduce((s, d) => {
    const status = d.status === "lost" ? "lost" : "sold";
    return (
      s +
      realizedProfit({
        status,
        sell_price: d.sellPrice,
        sell_fee: d.sellFee,
        ...dealCostFields(d),
      })
    );
  }, 0);

  const postedMonth = and(
    eq(txns.reviewStatus, "posted"),
    gte(txns.bookedAt, start),
    lt(txns.bookedAt, next),
  );
  const classifiedRows = await conn
    .select({
      amount: txns.amount,
      category: txns.category,
      dealStatus: deals.status,
    })
    .from(txns)
    .leftJoin(deals, eq(txns.dealId, deals.id))
    .where(postedMonth);

  // Sales receipts are cash movement, not profit. Deal P&L above already subtracts
  // purchase cost, inbound shipping, selling fees and extra costs.
  const other_income = classifiedRows.reduce(
    (sum, row) =>
      sum + (row.category === "adjust" && row.amount > 0 ? row.amount : 0),
    0,
  );
  const total_profit = realized_pnl + other_income;

  const personalCategories = new Set(["living", "card_bill", "adjust"]);
  const inventoryCategories = new Set(["flip_buy", "flip_extra", "installment"]);
  const unresolvedStatuses = new Set(["purchased", "listed"]);
  let personal_expense = 0;
  let unsold_inventory_outflow = 0;
  for (const row of classifiedRows) {
    if (row.amount >= 0) continue;
    const spent = Math.abs(row.amount);
    if (personalCategories.has(row.category)) personal_expense += spent;
    if (
      inventoryCategories.has(row.category) &&
      row.dealStatus != null &&
      unresolvedStatuses.has(row.dealStatus)
    ) {
      unsold_inventory_outflow += spent;
    }
  }
  const total_expense = personal_expense + unsold_inventory_outflow;
  const wealth_change = total_profit - total_expense;

  const postedOutflow = and(
    postedMonth,
    sql`${txns.amount} < 0`,
  );

  const tossRows = await conn
    .select({ amount: txns.amount })
    .from(txns)
    .where(and(postedOutflow, eq(txns.account, "toss_check")));
  const toss_outflow = tossRows.reduce((s, r) => s + Math.abs(r.amount), 0);

  const livingRows = await conn
    .select({ amount: txns.amount })
    .from(txns)
    .where(and(postedOutflow, eq(txns.category, "living")));
  const living = livingRows.reduce((s, r) => s + Math.abs(r.amount), 0);

  const instRows = await conn
    .select({ amount: txns.amount })
    .from(txns)
    .where(
      and(
        eq(txns.category, "installment"),
        eq(txns.reviewStatus, "posted"),
        gte(txns.bookedAt, start),
        lt(txns.bookedAt, next),
      ),
    );
  const installment_due = instRows.reduce((s, r) => s + Math.abs(r.amount), 0);

  const budgetRows = await conn
    .select()
    .from(monthBudgets)
    .where(eq(monthBudgets.ym, ym))
    .limit(1);
  const living_limit = budgetRows[0]?.livingLimit ?? null;
  const living_notes = budgetRows[0]?.notes ?? null;

  const recentRows = await conn.select().from(deals).orderBy(desc(deals.createdAt)).limit(10);
  const recentNames = await loadTagNames(conn, recentRows.map((d) => d.productTagId));

  return {
    ym,
    realized_pnl,
    other_income,
    total_profit,
    personal_expense,
    unsold_inventory_outflow,
    total_expense,
    wealth_change,
    inventory_cost,
    toss_outflow,
    living,
    living_limit,
    living_notes,
    installment_due,
    recent: recentRows.map((d) =>
      serializeDeal(d, d.productTagId ? (recentNames.get(d.productTagId) ?? null) : null),
    ),
  };
}

export type TxnJson = {
  id: string;
  booked_at: string;
  amount: number;
  account: TxnRow["account"];
  category: TxnRow["category"];
  deal_id: string | null;
  installment_id: string | null;
  source: TxnRow["source"];
  review_status: TxnRow["reviewStatus"];
  memo: string | null;
  tag_id: string | null;
  tag: string | null;
  created_at: string;
  writable: boolean;
};

export type TxnFilters = {
  ym?: string;
  account?: string;
  category?: string;
  categories?: readonly TxnRow["category"][];
  review_status?: TxnRow["reviewStatus"];
};

export type TxnSums = {
  net: KRW;
  outflow: KRW;
  inflow: KRW;
  living: KRW;
  by_account: Record<Account, KRW>;
  by_category: Record<string, KRW>;
};

export function serializeTxn(t: TxnRow, tagName: string | null = null): TxnJson {
  return {
    id: t.id,
    booked_at: t.bookedAt,
    amount: t.amount,
    account: t.account,
    category: t.category,
    deal_id: t.dealId,
    installment_id: t.installmentId,
    source: t.source,
    review_status: t.reviewStatus,
    memo: t.memo,
    tag_id: t.tagId,
    tag: tagName,
    created_at: t.createdAt instanceof Date ? t.createdAt.toISOString() : String(t.createdAt),
    writable: isTxnWriteCategory(t.category),
  };
}

export async function queryTxns(
  filters: TxnFilters = {},
  db?: LedgerDb,
): Promise<{ txns: TxnJson[]; sums: TxnSums }> {
  const conn = resolveDb(db);
  const conds = [];
  if (filters.ym) {
    if (!isYm(filters.ym)) throw new Error("연월이 올바르지 않습니다.");
    const { start, next } = monthBounds(filters.ym);
    conds.push(and(gte(txns.bookedAt, start), lt(txns.bookedAt, next)));
  }
  if (filters.account) {
    if (!isAccount(filters.account)) throw new Error("계정이 올바르지 않습니다.");
    conds.push(eq(txns.account, filters.account));
  }
  if (filters.category) {
    if (!(TXN_CATEGORIES as readonly string[]).includes(filters.category)) {
      throw new Error("카테고리가 올바르지 않습니다.");
    }
    conds.push(eq(txns.category, filters.category as TxnRow["category"]));
  } else if (filters.categories) {
    if (
      filters.categories.length === 0 ||
      !filters.categories.every((category) =>
        (TXN_CATEGORIES as readonly string[]).includes(category),
      )
    ) {
      throw new Error("카테고리가 올바르지 않습니다.");
    }
    conds.push(inArray(txns.category, [...filters.categories]));
  }
  if (filters.review_status) {
    conds.push(eq(txns.reviewStatus, filters.review_status));
  }

  const rows = await conn
    .select()
    .from(txns)
    .where(conds.length ? and(...conds) : undefined)
    .orderBy(desc(txns.bookedAt), desc(txns.createdAt));

  const by_account: Record<Account, KRW> = {
    toss_check: 0,
    cash: 0,
    other_card: 0,
    transfer: 0,
  };
  const by_category: Record<string, KRW> = {};
  let net = 0;
  let outflow = 0;
  let inflow = 0;
  let living = 0;
  for (const r of rows) {
    net += r.amount;
    by_account[r.account] += r.amount;
    by_category[r.category] = (by_category[r.category] ?? 0) + r.amount;
    if (r.amount < 0) outflow += Math.abs(r.amount);
    if (r.amount > 0) inflow += r.amount;
    if (r.category === "living" && r.reviewStatus === "posted" && r.amount < 0) {
      living += Math.abs(r.amount);
    }
  }

  const names = await loadTagNames(conn, rows.map((r) => r.tagId));
  return {
    txns: rows.map((r) => serializeTxn(r, r.tagId ? (names.get(r.tagId) ?? null) : null)),
    sums: { net, outflow, inflow, living, by_account, by_category },
  };
}
