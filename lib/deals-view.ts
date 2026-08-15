import { and, desc, eq, gte, ilike, inArray, lt, or, sql } from "drizzle-orm";
import { getDb } from "./db/client";
import { deals, installments, monthBudgets, txns } from "./db/schema";
import { costBasis, realizedProfit, type KRW } from "./money";
import {
  dealCostFields,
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
  adjust: "조정",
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
  created_at: string;
  cost_basis: number;
  realized_profit: number | null;
};

export type DealFilters = {
  status?: string;
  ym?: string;
  q?: string;
};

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

export function serializeDeal(d: DealRow): DealJson {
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
    created_at: d.createdAt instanceof Date ? d.createdAt.toISOString() : String(d.createdAt),
    cost_basis: costBasis(cost),
    realized_profit: realized,
  };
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
  if (filters.q) {
    const escaped = filters.q.replace(/[%_\\]/g, "\\$&");
    conds.push(ilike(deals.title, `%${escaped}%`));
  }

  const rows = await conn
    .select()
    .from(deals)
    .where(conds.length ? and(...conds) : undefined)
    .orderBy(desc(deals.purchasedAt), desc(deals.createdAt));

  const json = rows.map(serializeDeal);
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
): Promise<{ deal: DealJson; txns: TxnRow[] } | null> {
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
  return { deal: serializeDeal(deal), txns: linked };
}

export type DashboardWidgets = {
  ym: string;
  realized_pnl: KRW;
  inventory_cost: KRW;
  daangn_inflow: KRW;
  toss_outflow: KRW;
  living: KRW;
  living_limit: KRW | null;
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

  const sellRows = await conn
    .select({ amount: txns.amount })
    .from(txns)
    .where(
      and(
        eq(txns.category, "flip_sell"),
        gte(txns.bookedAt, start),
        lt(txns.bookedAt, next),
        sql`${txns.amount} > 0`,
      ),
    );
  const daangn_inflow = sellRows.reduce((s, r) => s + r.amount, 0);

  const postedMonth = and(
    eq(txns.reviewStatus, "posted"),
    gte(txns.bookedAt, start),
    lt(txns.bookedAt, next),
    sql`${txns.amount} < 0`,
  );

  const tossRows = await conn
    .select({ amount: txns.amount })
    .from(txns)
    .where(and(postedMonth, eq(txns.account, "toss_check"), sql`${txns.category} <> 'unclassified'`));
  const toss_outflow = tossRows.reduce((s, r) => s + Math.abs(r.amount), 0);

  const livingRows = await conn
    .select({ amount: txns.amount })
    .from(txns)
    .where(and(postedMonth, eq(txns.category, "living")));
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

  const recentRows = await conn.select().from(deals).orderBy(desc(deals.createdAt)).limit(10);

  return {
    ym,
    realized_pnl,
    inventory_cost,
    daangn_inflow,
    toss_outflow,
    living,
    living_limit,
    installment_due,
    recent: recentRows.map(serializeDeal),
  };
}
