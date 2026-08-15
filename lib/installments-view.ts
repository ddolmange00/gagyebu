import { and, asc, eq, gte, lt } from "drizzle-orm";
import { getDb } from "./db/client";
import { installments, txns } from "./db/schema";
import { monthBounds } from "./deals-view";
import { PostingError, type LedgerDb } from "./posting";
import { addMonthsYm, isYm, todayKst } from "./ym";

export type InstallmentJson = {
  id: string;
  deal_id: string | null;
  label: string;
  principal: number;
  months: number;
  start_ym: string;
  due_day: number;
  monthly_amount: number;
  last_amount: number;
  remaining_months: number;
  card_label: string;
  created_at: string;
};

export type InstallmentMonthRow = {
  ym: string;
  installment_id: string;
  deal_id: string | null;
  label: string;
  card_label: string;
  booked_at: string;
  amount: number;
  remaining_months: number;
};

export type InstallmentsQuery = {
  from: string;
  to: string;
  items: InstallmentJson[];
  by_month: { ym: string; total: number; rows: InstallmentMonthRow[] }[];
};

function resolveDb(db?: LedgerDb): LedgerDb {
  return (db ?? getDb()) as LedgerDb;
}

export function ymSpan(from: string, to: string): string[] {
  const out: string[] = [];
  let cur = from;
  while (cur <= to) {
    out.push(cur);
    cur = addMonthsYm(cur, 1);
    if (out.length > 36) break;
  }
  return out;
}

export function parseInstallmentRange(
  fromRaw?: string | null,
  toRaw?: string | null,
  now?: Date,
): { from: string; to: string } {
  const todayYm = todayKst(now).ym;
  const from = fromRaw && fromRaw !== "" ? fromRaw : todayYm;
  const to = toRaw && toRaw !== "" ? toRaw : addMonthsYm(from, 11);
  if (!isYm(from) || !isYm(to)) {
    throw new PostingError("연월이 올바르지 않습니다.", 400);
  }
  if (from > to) {
    throw new PostingError("시작 연월이 끝 연월보다 늦습니다.", 400);
  }
  if (ymSpan(from, to).length > 36) {
    throw new PostingError("조회 기간은 36개월까지입니다.", 400);
  }
  return { from, to };
}

export async function queryInstallments(
  from: string,
  to: string,
  db?: LedgerDb,
): Promise<InstallmentsQuery> {
  const conn = resolveDb(db);
  const { start } = monthBounds(from);
  const { next } = monthBounds(to);

  const rows = await conn
    .select({
      txnId: txns.id,
      bookedAt: txns.bookedAt,
      amount: txns.amount,
      instId: installments.id,
      dealId: installments.dealId,
      label: installments.label,
      principal: installments.principal,
      months: installments.months,
      startYm: installments.startYm,
      dueDay: installments.dueDay,
      monthlyAmount: installments.monthlyAmount,
      lastAmount: installments.lastAmount,
      remainingMonths: installments.remainingMonths,
      cardLabel: installments.cardLabel,
      createdAt: installments.createdAt,
    })
    .from(txns)
    .innerJoin(installments, eq(txns.installmentId, installments.id))
    .where(
      and(
        eq(txns.category, "installment"),
        eq(txns.reviewStatus, "posted"),
        gte(txns.bookedAt, start),
        lt(txns.bookedAt, next),
      ),
    )
    .orderBy(asc(txns.bookedAt), asc(installments.label));

  const itemsById = new Map<string, InstallmentJson>();
  const grouped = new Map<string, InstallmentMonthRow[]>();
  for (const ym of ymSpan(from, to)) grouped.set(ym, []);

  for (const r of rows) {
    if (!itemsById.has(r.instId)) {
      itemsById.set(r.instId, {
        id: r.instId,
        deal_id: r.dealId,
        label: r.label,
        principal: r.principal,
        months: r.months,
        start_ym: r.startYm,
        due_day: r.dueDay,
        monthly_amount: r.monthlyAmount,
        last_amount: r.lastAmount,
        remaining_months: r.remainingMonths,
        card_label: r.cardLabel,
        created_at:
          r.createdAt instanceof Date ? r.createdAt.toISOString() : String(r.createdAt),
      });
    }
    const ym = r.bookedAt.slice(0, 7);
    const bucket = grouped.get(ym);
    if (!bucket) continue;
    bucket.push({
      ym,
      installment_id: r.instId,
      deal_id: r.dealId,
      label: r.label,
      card_label: r.cardLabel,
      booked_at: r.bookedAt,
      amount: r.amount,
      remaining_months: r.remainingMonths,
    });
  }

  return {
    from,
    to,
    items: [...itemsById.values()],
    by_month: [...grouped.entries()].map(([ym, monthRows]) => ({
      ym,
      total: monthRows.reduce((s, row) => s + Math.abs(row.amount), 0),
      rows: monthRows,
    })),
  };
}
