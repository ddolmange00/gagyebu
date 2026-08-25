import { randomUUID } from "node:crypto";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { getDb } from "./db/client";
import * as schema from "./db/schema";
import { deals, installments, monthBudgets, tags, txns } from "./db/schema";
import { assertWon, costBasis, splitInstallment, type KRW } from "./money";
import { installmentBookedAt, todayKst } from "./ym";

export type Account = "toss_check" | "cash" | "other_card" | "transfer";
export type SourceChannel = "coupang" | "other";
export type SellChannel = "daangn" | "other";
export type DealStatus = (typeof schema.dealStatus.enumValues)[number];

export type PurchaseInput = {
  title: string;
  source_channel: SourceChannel;
  purchased_at: string;
  cost_amount: number;
  ship_in_amount: number;
  extra_cost?: number;
  extra_account?: Account;
  notes?: string;
  product_tag_id?: string | null;
  product_tag?: string;
  payment:
    | { kind: "lump_sum"; account: Account }
    | {
        kind: "installment";
        months: number;
        card_label: string;
        start_ym: string;
        due_day: number;
        account: Account;
      };
};

export type SellInput = {
  sold_at: string;
  sell_price: number;
  sell_fee: number;
  sell_channel: SellChannel;
  account: Account;
};

export type AmountsPatch = {
  title?: string;
  notes?: string | null;
  cost_amount?: number;
  ship_in_amount?: number;
  extra_cost?: number;
  extra_account?: Account;
  sell_price?: number;
  sell_fee?: number;
  months?: number;
  product_tag_id?: string | null;
  product_tag?: string;
};

export type PatchDealInput =
  | { action: "list" }
  | { action: "unlist" }
  | ({ action: "sell" } & SellInput)
  | { action: "lose"; lost_at: string }
  | { action: "cancel" }
  | ({ action?: undefined } & AmountsPatch);

export type TxnWriteCategory = "living" | "card_bill" | "adjust";
export type AcceptImportCategory = TxnWriteCategory | "flip_buy";

export type AcceptImportInput = {
  category: AcceptImportCategory;
  deal_id?: string;
  title?: string;
  ship_in_amount?: number;
  source_channel?: SourceChannel;
};

export type TxnWriteInput = {
  booked_at: string;
  amount: number;
  account: Account;
  category: TxnWriteCategory;
  memo?: string;
  tag_id?: string | null;
  tag?: string;
};

export type TxnPatchInput = {
  booked_at?: string;
  amount?: number;
  account?: Account;
  memo?: string | null;
  category?: TxnWriteCategory;
  /** Original amount token so form strings can be coerced as outflow. */
  amountRaw?: unknown;
  tag_id?: string | null;
  tag?: string;
};

export type MonthBudgetInput = {
  living_limit: number;
  notes?: string | null;
};

export type MonthBudgetRow = typeof monthBudgets.$inferSelect;

export type DealRow = typeof deals.$inferSelect;
export type TxnRow = typeof txns.$inferSelect;

// Query-result HKT differs between postgres-js and PGlite; both expose the same builders.
export type LedgerDb = PgDatabase<PgQueryResultHKT, typeof schema>;

export type PostingOpts = {
  db?: LedgerDb;
  now?: Date;
};

export class PostingError extends Error {
  readonly status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.name = "PostingError";
    this.status = status;
  }
}

const ACCOUNTS: readonly Account[] = ["toss_check", "cash", "other_card", "transfer"];
const SOURCE_CHANNELS: readonly SourceChannel[] = ["coupang", "other"];
const SELL_CHANNELS: readonly SellChannel[] = ["daangn", "other"];
const WRITE_CATEGORIES: readonly TxnWriteCategory[] = ["living", "card_bill", "adjust"];
const ACCEPT_CATEGORIES: readonly AcceptImportCategory[] = [
  "living",
  "card_bill",
  "adjust",
  "flip_buy",
];
const FORBIDDEN_TXN_WRITE = [
  "flip_buy",
  "flip_sell",
  "flip_extra",
  "installment",
  "unclassified",
] as const;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const YM_RE = /^\d{4}-\d{2}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isAccount(v: unknown): v is Account {
  return typeof v === "string" && (ACCOUNTS as readonly string[]).includes(v);
}

export function isSourceChannel(v: unknown): v is SourceChannel {
  return typeof v === "string" && (SOURCE_CHANNELS as readonly string[]).includes(v);
}

export function isSellChannel(v: unknown): v is SellChannel {
  return typeof v === "string" && (SELL_CHANNELS as readonly string[]).includes(v);
}

export function isYmd(v: unknown): v is string {
  if (typeof v !== "string" || !DATE_RE.test(v)) return false;
  const [y, m, d] = v.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function isYm(v: unknown): v is string {
  if (typeof v !== "string" || !YM_RE.test(v)) return false;
  const [, m] = v.split("-").map(Number);
  return m >= 1 && m <= 12;
}

export function isTxnWriteCategory(v: unknown): v is TxnWriteCategory {
  return typeof v === "string" && (WRITE_CATEGORIES as readonly string[]).includes(v);
}

export function isAcceptImportCategory(v: unknown): v is AcceptImportCategory {
  return typeof v === "string" && (ACCEPT_CATEGORIES as readonly string[]).includes(v);
}

export function isUuid(v: unknown): v is string {
  return typeof v === "string" && UUID_RE.test(v);
}

function parseOptionalTagName(raw: unknown): string | undefined {
  if (raw == null || raw === "") return undefined;
  if (typeof raw !== "string") throw new PostingError("태그 이름이 올바르지 않습니다.", 400);
  const name = raw.trim();
  if (!name) return undefined;
  if (name.length > 40) throw new PostingError("태그는 40자 이하여야 합니다.", 400);
  return name;
}

async function resolveTagRef(
  tx: LedgerDb,
  kind: "product" | "living",
  ref: { tag_id?: string | null; tag?: string },
): Promise<string | null | undefined> {
  const name = parseOptionalTagName(ref.tag);
  if (name) {
    const existing = await tx
      .select()
      .from(tags)
      .where(and(eq(tags.kind, kind), sql`lower(btrim(${tags.name})) = ${name.toLowerCase()}`))
      .limit(1);
    if (existing[0]) return existing[0].id;
    const inserted = await tx.insert(tags).values({ kind, name }).returning();
    return inserted[0]!.id;
  }
  if (ref.tag_id === undefined) return undefined;
  if (ref.tag_id === null || ref.tag_id === "") return null;
  if (!isUuid(ref.tag_id)) throw new PostingError("태그를 찾을 수 없습니다.", 404);
  const rows = await tx.select().from(tags).where(eq(tags.id, ref.tag_id)).limit(1);
  const row = rows[0];
  if (!row || row.kind !== kind) throw new PostingError("태그를 찾을 수 없습니다.", 404);
  return row.id;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function resolveDb(opts?: PostingOpts): LedgerDb {
  return (opts?.db ?? getDb()) as LedgerDb;
}

function requireUuid(id: string): string {
  if (!isUuid(id)) throw new PostingError("딜을 찾을 수 없습니다.", 404);
  return id;
}

function parseWon(raw: unknown, label: string): KRW {
  if (typeof raw === "number") {
    try {
      return assertWon(raw);
    } catch {
      throw new PostingError(`${label}은(는) 정수 원이어야 합니다.`, 400);
    }
  }
  if (typeof raw === "string") {
    const t = raw.replace(/,/g, "").trim();
    if (t === "") throw new PostingError(`${label}은(는) 필수입니다.`, 400);
    if (!/^-?\d+$/.test(t)) throw new PostingError(`${label}은(는) 정수 원이어야 합니다.`, 400);
    try {
      return assertWon(Number(t));
    } catch {
      throw new PostingError(`${label}은(는) 정수 원이어야 합니다.`, 400);
    }
  }
  throw new PostingError(`${label}은(는) 필수입니다.`, 400);
}

function parseOptionalWon(raw: unknown, label: string, fallback = 0): KRW {
  if (raw === undefined || raw === null || raw === "") return fallback;
  return parseWon(raw, label);
}

function parseNonnegWon(raw: unknown, label: string): KRW {
  const n = parseWon(raw, label);
  if (n < 0) throw new PostingError(`${label}은(는) 0원 이상이어야 합니다.`, 400);
  return n;
}

function parseOptionalNonnegWon(raw: unknown, label: string, fallback = 0): KRW {
  const n = parseOptionalWon(raw, label, fallback);
  if (n < 0) throw new PostingError(`${label}은(는) 0원 이상이어야 합니다.`, 400);
  return n;
}

function parseIntField(raw: unknown, label: string): number {
  if (typeof raw === "number" && Number.isSafeInteger(raw)) return raw;
  if (typeof raw === "string" && /^-?\d+$/.test(raw.trim())) return Number(raw.trim());
  throw new PostingError(`${label}이(가) 올바르지 않습니다.`, 400);
}

type InstallmentPayment = Extract<PurchaseInput["payment"], { kind: "installment" }>;

function assertInstallmentPayment(p: InstallmentPayment): InstallmentPayment {
  if (!Number.isSafeInteger(p.months) || p.months < 2 || p.months > 36) {
    throw new PostingError("할부 개월은 2–36이어야 합니다.", 400);
  }
  if (!Number.isSafeInteger(p.due_day) || p.due_day < 1 || p.due_day > 28) {
    throw new PostingError("납입일은 1–28만 가능합니다.", 400);
  }
  const card_label = p.card_label.trim();
  if (!card_label) throw new PostingError("카드 이름은 필수입니다.", 400);
  if (!isYm(p.start_ym)) {
    throw new PostingError("할부 시작 연월이 올바르지 않습니다.", 400);
  }
  if (!isAccount(p.account)) {
    throw new PostingError("결제 계정이 올바르지 않습니다.", 400);
  }
  return { ...p, card_label };
}

export function parsePurchaseInput(raw: unknown): PurchaseInput {
  if (!isRecord(raw)) throw new PostingError("잘못된 요청입니다.", 400);
  if (raw.status === "sourced") {
    throw new PostingError("sourced 상태는 만들 수 없습니다.", 400);
  }
  if (raw.status != null && raw.status !== "purchased") {
    throw new PostingError("딜은 purchased로만 등록됩니다.", 400);
  }

  const title = typeof raw.title === "string" ? raw.title.trim() : "";
  if (!title) throw new PostingError("제목은 필수입니다.", 400);
  if (!isSourceChannel(raw.source_channel)) {
    throw new PostingError("매수 채널이 올바르지 않습니다.", 400);
  }
  if (!isYmd(raw.purchased_at)) {
    throw new PostingError("매수일이 올바르지 않습니다.", 400);
  }

  const paymentRaw = isRecord(raw.payment) ? raw.payment : raw;
  const kind = paymentRaw.kind ?? raw.payment_kind ?? raw["payment.kind"] ?? "lump_sum";
  if (kind !== "lump_sum" && kind !== "installment") {
    throw new PostingError("결제 종류가 올바르지 않습니다.", 400);
  }
  const account = paymentRaw.account ?? raw.account ?? raw["payment.account"];
  if (!isAccount(account)) {
    throw new PostingError("결제 계정이 올바르지 않습니다.", 400);
  }

  const extraAccountRaw = raw.extra_account;
  const extra_account =
    extraAccountRaw === undefined || extraAccountRaw === ""
      ? undefined
      : extraAccountRaw;
  if (extra_account !== undefined && !isAccount(extra_account)) {
    throw new PostingError("추가 비용 계정이 올바르지 않습니다.", 400);
  }

  const notes =
    raw.notes === undefined || raw.notes === null
      ? undefined
      : typeof raw.notes === "string"
        ? raw.notes
        : undefined;

  const payment: PurchaseInput["payment"] =
    kind === "installment"
      ? assertInstallmentPayment({
          kind: "installment",
          months: parseIntField(paymentRaw.months ?? raw.months, "할부 개월"),
          card_label: String(paymentRaw.card_label ?? raw.card_label ?? ""),
          start_ym: String(paymentRaw.start_ym ?? raw.start_ym ?? ""),
          due_day: parseIntField(paymentRaw.due_day ?? raw.due_day, "납입일"),
          account,
        })
      : { kind: "lump_sum", account };

  const product_tag = parseOptionalTagName(raw.product_tag);
  const product_tag_id =
    raw.product_tag_id === undefined || raw.product_tag_id === ""
      ? undefined
      : String(raw.product_tag_id);

  return {
    title,
    source_channel: raw.source_channel,
    purchased_at: raw.purchased_at,
    cost_amount: parseNonnegWon(raw.cost_amount, "원가"),
    ship_in_amount: parseOptionalNonnegWon(raw.ship_in_amount, "배송비", 0),
    extra_cost: parseOptionalNonnegWon(raw.extra_cost, "추가 비용", 0),
    extra_account,
    notes,
    payment,
    ...(product_tag !== undefined ? { product_tag } : {}),
    ...(product_tag_id !== undefined ? { product_tag_id } : {}),
  };
}

export function parseSellInput(raw: unknown): SellInput {
  if (!isRecord(raw)) throw new PostingError("잘못된 요청입니다.", 400);
  const sold_at = raw.sold_at;
  if (!isYmd(sold_at)) throw new PostingError("매도일이 올바르지 않습니다.", 400);
  if (!isSellChannel(raw.sell_channel)) {
    throw new PostingError("매도 채널이 올바르지 않습니다.", 400);
  }
  if (!isAccount(raw.account)) {
    throw new PostingError("입금 계정이 올바르지 않습니다.", 400);
  }
  return {
    sold_at,
    sell_price: parseNonnegWon(raw.sell_price, "매도가"),
    sell_fee: parseOptionalNonnegWon(raw.sell_fee, "판매 수수료", 0),
    sell_channel: raw.sell_channel,
    account: raw.account,
  };
}

export function parsePatchDealInput(raw: unknown): PatchDealInput {
  if (!isRecord(raw)) throw new PostingError("잘못된 요청입니다.", 400);
  const action = raw.action;
  if (action === "list" || action === "unlist" || action === "cancel") {
    return { action };
  }
  if (action === "sell") {
    return { action: "sell", ...parseSellInput(raw) };
  }
  if (action === "lose") {
    const lost_at = raw.lost_at ?? raw.sold_at;
    if (!isYmd(lost_at)) throw new PostingError("손실일이 올바르지 않습니다.", 400);
    return { action: "lose", lost_at };
  }
  if (action != null && action !== "") {
    throw new PostingError("알 수 없는 동작입니다.", 400);
  }

  const patch: AmountsPatch = {};
  if (raw.title !== undefined) {
    if (typeof raw.title !== "string" || !raw.title.trim()) {
      throw new PostingError("제목은 필수입니다.", 400);
    }
    patch.title = raw.title.trim();
  }
  if (raw.notes !== undefined) {
    patch.notes = raw.notes === null || raw.notes === "" ? null : String(raw.notes);
  }
  if (raw.cost_amount !== undefined && raw.cost_amount !== "") {
    patch.cost_amount = parseNonnegWon(raw.cost_amount, "원가");
  }
  if (raw.ship_in_amount !== undefined && raw.ship_in_amount !== "") {
    patch.ship_in_amount = parseOptionalNonnegWon(raw.ship_in_amount, "배송비", 0);
  }
  if (raw.extra_cost !== undefined && raw.extra_cost !== "") {
    patch.extra_cost = parseOptionalNonnegWon(raw.extra_cost, "추가 비용", 0);
  }
  if (raw.extra_account !== undefined && raw.extra_account !== "") {
    if (!isAccount(raw.extra_account)) {
      throw new PostingError("추가 비용 계정이 올바르지 않습니다.", 400);
    }
    patch.extra_account = raw.extra_account;
  }
  if (raw.sell_price !== undefined && raw.sell_price !== "") {
    patch.sell_price = parseNonnegWon(raw.sell_price, "매도가");
  }
  if (raw.sell_fee !== undefined && raw.sell_fee !== "") {
    patch.sell_fee = parseOptionalNonnegWon(raw.sell_fee, "판매 수수료", 0);
  }
  if (raw.months !== undefined && raw.months !== "") {
    patch.months = parseIntField(raw.months, "할부 개월");
  }
  if (raw.product_tag !== undefined) {
    const name = parseOptionalTagName(raw.product_tag);
    if (name) patch.product_tag = name;
  }
  if (raw.product_tag_id !== undefined) {
    patch.product_tag_id = raw.product_tag_id === "" || raw.product_tag_id === null ? null : String(raw.product_tag_id);
  }
  return patch;
}

async function requireDeal(tx: LedgerDb, id: string): Promise<DealRow> {
  const rows = await tx.select().from(deals).where(eq(deals.id, id)).limit(1);
  const deal = rows[0];
  if (!deal) throw new PostingError("딜을 찾을 수 없습니다.", 404);
  return deal;
}

function rejectCancelled(deal: DealRow): void {
  if (deal.status === "cancelled") {
    throw new PostingError("이미 취소된 딜입니다.", 400);
  }
}

async function extraAccountOf(
  tx: LedgerDb,
  deal: DealRow,
  override?: Account,
): Promise<Account> {
  if (override) return override;
  if (isAccount(deal.paymentMethod)) return deal.paymentMethod;
  if (deal.paymentMethod === "installment") {
    const rows = await tx
      .select({ account: txns.account })
      .from(txns)
      .where(and(eq(txns.dealId, deal.id), eq(txns.category, "installment")))
      .limit(1);
    if (rows[0] && isAccount(rows[0].account)) return rows[0].account;
  }
  return "cash";
}

function remainingFromBooked(bookedAts: string[], today: string): number {
  return bookedAts.filter((d) => d > today).length;
}

async function syncExtra(
  tx: LedgerDb,
  deal: DealRow,
  extraCost: KRW,
  opts: { account?: Account; booked_at?: string } = {},
): Promise<string | null> {
  if (extraCost === 0) {
    if (deal.extraTxnId) {
      const extraId = deal.extraTxnId;
      await tx
        .update(deals)
        .set({ extraTxnId: null, extraCost: 0 })
        .where(eq(deals.id, deal.id));
      await tx.delete(txns).where(eq(txns.id, extraId));
    } else if (deal.extraCost !== 0) {
      await tx.update(deals).set({ extraCost: 0 }).where(eq(deals.id, deal.id));
    }
    return null;
  }

  const amount = -extraCost;
  if (deal.extraTxnId) {
    const bookedAt = opts.booked_at;
    await tx
      .update(txns)
      .set({
        amount,
        ...(opts.account ? { account: opts.account } : {}),
        ...(bookedAt ? { bookedAt } : {}),
      })
      .where(eq(txns.id, deal.extraTxnId));
    await tx.update(deals).set({ extraCost }).where(eq(deals.id, deal.id));
    return deal.extraTxnId;
  }

  const extraId = randomUUID();
  const bookedAt = opts.booked_at ?? deal.purchasedAt;
  if (!bookedAt) throw new PostingError("매수일이 없습니다.", 400);
  await tx.insert(txns).values({
    id: extraId,
    bookedAt,
    amount,
    account: await extraAccountOf(tx, deal, opts.account),
    category: "flip_extra",
    dealId: deal.id,
    source: "manual",
    reviewStatus: "posted",
  });
  await tx
    .update(deals)
    .set({ extraTxnId: extraId, extraCost })
    .where(eq(deals.id, deal.id));
  return extraId;
}

export async function purchaseDeal(
  input: PurchaseInput,
  opts: PostingOpts = {},
): Promise<DealRow> {
  const today = todayKst(opts.now);
  const installment =
    input.payment.kind === "installment" ? assertInstallmentPayment(input.payment) : null;

  const cost = assertWon(input.cost_amount);
  const ship = assertWon(input.ship_in_amount);
  const extra = assertWon(input.extra_cost ?? 0);
  if (cost < 0 || ship < 0 || extra < 0) {
    throw new PostingError("금액은 0원 이상이어야 합니다.", 400);
  }
  if (cost + ship <= 0) {
    throw new PostingError("매수 금액(원가+배송)은 0원일 수 없습니다.", 400);
  }
  if (!isYmd(input.purchased_at)) {
    throw new PostingError("매수일이 올바르지 않습니다.", 400);
  }

  const db = resolveDb(opts);
  return db.transaction(async (tx) => {
    const dealId = randomUUID();
    const extraId = extra > 0 ? randomUUID() : null;
    const title = input.title.trim();
    const productTagId =
      (await resolveTagRef(tx, "product", {
        tag_id: input.product_tag_id,
        tag: input.product_tag,
      })) ?? null;

    await tx.insert(deals).values({
      id: dealId,
      title,
      sourceChannel: input.source_channel,
      status: "purchased",
      purchasedAt: input.purchased_at,
      costAmount: cost,
      shipInAmount: ship,
      extraCost: extra,
      paymentMethod: installment ? "installment" : input.payment.account,
      notes: input.notes ?? null,
      productTagId,
    });

    let buyId: string | null = null;
    if (installment) {
      const principal = cost + ship;
      const splits = splitInstallment(principal, installment.months);
      if (splits.some((n) => n <= 0)) {
        throw new PostingError("할부 월액은 0원일 수 없습니다.", 400);
      }
      const instId = randomUUID();
      const bookedAts = splits.map((_, i) =>
        installmentBookedAt(installment.start_ym, installment.due_day, i),
      );
      await tx.insert(installments).values({
        id: instId,
        dealId,
        label: title,
        principal,
        months: installment.months,
        startYm: installment.start_ym,
        dueDay: installment.due_day,
        monthlyAmount: splits[0]!,
        lastAmount: splits[splits.length - 1]!,
        remainingMonths: remainingFromBooked(bookedAts, today.date),
        cardLabel: installment.card_label,
      });
      await tx.insert(txns).values(
        splits.map((amt, i) => ({
          id: randomUUID(),
          bookedAt: bookedAts[i]!,
          amount: -amt,
          account: installment.account,
          category: "installment" as const,
          dealId,
          installmentId: instId,
          source: "manual" as const,
          reviewStatus: "posted" as const,
        })),
      );
    } else {
      buyId = randomUUID();
      await tx.insert(txns).values({
        id: buyId,
        bookedAt: input.purchased_at,
        amount: -(cost + ship),
        account: input.payment.account,
        category: "flip_buy",
        dealId,
        source: "manual",
        reviewStatus: "posted",
      });
    }

    if (extraId && extra > 0) {
      await tx.insert(txns).values({
        id: extraId,
        bookedAt: input.purchased_at,
        amount: -extra,
        account: input.extra_account ?? input.payment.account,
        category: "flip_extra",
        dealId,
        source: "manual",
        reviewStatus: "posted",
      });
    }

    const updated = await tx
      .update(deals)
      .set({ buyTxnId: buyId, extraTxnId: extraId })
      .where(eq(deals.id, dealId))
      .returning();
    return updated[0]!;
  });
}

export async function markListed(dealId: string, opts: PostingOpts = {}): Promise<DealRow> {
  const today = todayKst(opts.now);
  void today;
  const id = requireUuid(dealId);
  const db = resolveDb(opts);
  return db.transaction(async (tx) => {
    const deal = await requireDeal(tx, id);
    rejectCancelled(deal);
    if (deal.status !== "purchased") {
      throw new PostingError("보유 중인 딜만 판매 등록할 수 있습니다.", 400);
    }
    const updated = await tx
      .update(deals)
      .set({ status: "listed" })
      .where(eq(deals.id, id))
      .returning();
    return updated[0]!;
  });
}

export async function unlistDeal(dealId: string, opts: PostingOpts = {}): Promise<DealRow> {
  const today = todayKst(opts.now);
  void today;
  const id = requireUuid(dealId);
  const db = resolveDb(opts);
  return db.transaction(async (tx) => {
    const deal = await requireDeal(tx, id);
    rejectCancelled(deal);
    if (deal.status !== "listed") {
      throw new PostingError("판매 중인 딜만 내릴 수 있습니다.", 400);
    }
    const updated = await tx
      .update(deals)
      .set({ status: "purchased" })
      .where(eq(deals.id, id))
      .returning();
    return updated[0]!;
  });
}

export async function markSold(
  dealId: string,
  input: SellInput,
  opts: PostingOpts = {},
): Promise<DealRow> {
  const today = todayKst(opts.now);
  void today;
  const id = requireUuid(dealId);
  const sellPrice = assertWon(input.sell_price);
  const sellFee = assertWon(input.sell_fee);
  if (sellPrice < 0 || sellFee < 0) {
    throw new PostingError("금액은 0원 이상이어야 합니다.", 400);
  }
  const net = sellPrice - sellFee;
  if (net <= 0) {
    throw new PostingError("판매 순입금은 0원일 수 없습니다.", 400);
  }
  if (!isYmd(input.sold_at)) {
    throw new PostingError("매도일이 올바르지 않습니다.", 400);
  }

  const db = resolveDb(opts);
  return db.transaction(async (tx) => {
    const deal = await requireDeal(tx, id);
    rejectCancelled(deal);
    if (deal.status !== "purchased" && deal.status !== "listed") {
      throw new PostingError("판매할 수 없는 상태입니다.", 400);
    }
    if (deal.sellTxnId) {
      throw new PostingError("이미 매도 전표가 있습니다.", 400);
    }

    const sellId = randomUUID();
    await tx.insert(txns).values({
      id: sellId,
      bookedAt: input.sold_at,
      amount: net,
      account: input.account,
      category: "flip_sell",
      dealId: id,
      source: "manual",
      reviewStatus: "posted",
    });

    const updated = await tx
      .update(deals)
      .set({
        status: "sold",
        soldAt: input.sold_at,
        sellPrice,
        sellFee,
        sellChannel: input.sell_channel,
        sellTxnId: sellId,
      })
      .where(eq(deals.id, id))
      .returning();
    return updated[0]!;
  });
}

export async function markLost(
  dealId: string,
  input: { lost_at: string },
  opts: PostingOpts = {},
): Promise<DealRow> {
  const today = todayKst(opts.now);
  void today;
  const id = requireUuid(dealId);
  if (!isYmd(input.lost_at)) {
    throw new PostingError("손실일이 올바르지 않습니다.", 400);
  }
  const db = resolveDb(opts);
  return db.transaction(async (tx) => {
    const deal = await requireDeal(tx, id);
    rejectCancelled(deal);
    if (deal.status !== "purchased" && deal.status !== "listed") {
      throw new PostingError("손실 처리할 수 없는 상태입니다.", 400);
    }
    const updated = await tx
      .update(deals)
      .set({
        status: "lost",
        soldAt: input.lost_at,
        sellPrice: 0,
        sellFee: 0,
      })
      .where(eq(deals.id, id))
      .returning();
    return updated[0]!;
  });
}

export async function cancelDeal(dealId: string, opts: PostingOpts = {}): Promise<DealRow> {
  const today = todayKst(opts.now);
  void today;
  const id = requireUuid(dealId);
  const db = resolveDb(opts);
  return db.transaction(async (tx) => {
    const deal = await requireDeal(tx, id);
    if (deal.status !== "purchased" && deal.status !== "listed") {
      throw new PostingError(
        deal.status === "cancelled" ? "이미 취소된 딜입니다." : "보유·판매중 딜만 취소할 수 있습니다.",
        400,
      );
    }

    await clearDealLedger(tx, id, false);

    const updated = await tx
      .update(deals)
      .set({ status: "cancelled" })
      .where(eq(deals.id, id))
      .returning();
    return updated[0]!;
  });
}

async function clearDealLedger(
  tx: LedgerDb,
  dealId: string,
  restoreImportedBuy: boolean,
): Promise<void> {
  // Null deal→txn FKs first so DELETE is legal even if DEFERRABLE is off; extra,
  // installment children, schedule, then buy/sell.
  await tx
    .update(deals)
    .set({ buyTxnId: null, sellTxnId: null, extraTxnId: null })
    .where(eq(deals.id, dealId));

  await tx
    .delete(txns)
    .where(and(eq(txns.dealId, dealId), eq(txns.category, "flip_extra")));

  const instRows = await tx
    .select({ id: installments.id })
    .from(installments)
    .where(eq(installments.dealId, dealId));
  for (const inst of instRows) {
    await tx.delete(txns).where(eq(txns.installmentId, inst.id));
  }
  await tx.delete(installments).where(eq(installments.dealId, dealId));

  if (restoreImportedBuy) {
    await tx
      .update(txns)
      .set({
        category: "unclassified",
        reviewStatus: "inbox",
        dealId: null,
        installmentId: null,
      })
      .where(
        and(
          eq(txns.dealId, dealId),
          eq(txns.category, "flip_buy"),
          inArray(txns.source, ["csv", "codef"]),
        ),
      );
  }

  await tx
    .delete(txns)
    .where(and(eq(txns.dealId, dealId), inArray(txns.category, ["flip_buy", "flip_sell"])));
}

/**
 * Permanently removes a mistaken deal and its generated ledger rows.
 * Imported buy rows are source records, so they return to the inbox instead of being erased.
 */
export async function deleteDeal(dealId: string, opts: PostingOpts = {}): Promise<void> {
  const id = requireUuid(dealId);
  const db = resolveDb(opts);
  await db.transaction(async (tx) => {
    await requireDeal(tx, id);
    await clearDealLedger(tx, id, true);
    await tx.delete(deals).where(eq(deals.id, id));
  });
}

export async function setExtraCost(
  dealId: string,
  extraCost: number,
  opts: PostingOpts & { account?: Account; booked_at?: string } = {},
): Promise<DealRow> {
  const today = todayKst(opts.now);
  void today;
  const id = requireUuid(dealId);
  const extra = assertWon(extraCost);
  if (extra < 0) throw new PostingError("추가 비용은 0원 이상이어야 합니다.", 400);
  const db = resolveDb(opts);
  return db.transaction(async (tx) => {
    const deal = await requireDeal(tx, id);
    rejectCancelled(deal);
    await syncExtra(tx, deal, extra, {
      account: opts.account,
      booked_at: opts.booked_at,
    });
    return requireDeal(tx, id);
  });
}

export async function updateDealAmounts(
  dealId: string,
  patch: AmountsPatch,
  opts: PostingOpts = {},
): Promise<DealRow> {
  const today = todayKst(opts.now);
  const id = requireUuid(dealId);
  const db = resolveDb(opts);
  return db.transaction(async (tx) => {
    const deal = await requireDeal(tx, id);
    rejectCancelled(deal);

    const cost = patch.cost_amount !== undefined ? assertWon(patch.cost_amount) : deal.costAmount;
    const ship =
      patch.ship_in_amount !== undefined ? assertWon(patch.ship_in_amount) : deal.shipInAmount;
    const extra = patch.extra_cost !== undefined ? assertWon(patch.extra_cost) : deal.extraCost;
    const sellPrice =
      patch.sell_price !== undefined ? assertWon(patch.sell_price) : deal.sellPrice;
    const sellFee = patch.sell_fee !== undefined ? assertWon(patch.sell_fee) : deal.sellFee;

    if (cost < 0 || ship < 0 || extra < 0 || sellPrice < 0 || sellFee < 0) {
      throw new PostingError("금액은 0원 이상이어야 합니다.", 400);
    }
    if (cost + ship <= 0) {
      throw new PostingError("매수 금액(원가+배송)은 0원일 수 없습니다.", 400);
    }

    const instRows = await tx
      .select()
      .from(installments)
      .where(eq(installments.dealId, id))
      .limit(1);
    const inst = instRows[0];

    if (patch.months !== undefined) {
      if (!inst || patch.months !== inst.months) {
        throw new PostingError("할부 개월은 바꿀 수 없습니다.", 400);
      }
    }

    if (deal.paymentMethod === "installment") {
      if (!inst) throw new PostingError("할부 스케줄이 없습니다.", 400);
      const principal = cost + ship;
      const splits = splitInstallment(principal, inst.months);
      if (splits.some((n) => n <= 0)) {
        throw new PostingError("할부 월액은 0원일 수 없습니다.", 400);
      }
      const monthly = await tx
        .select()
        .from(txns)
        .where(and(eq(txns.installmentId, inst.id), eq(txns.category, "installment")))
        .orderBy(asc(txns.bookedAt));
      if (monthly.length !== inst.months) {
        throw new PostingError("할부 전표 수가 개월과 맞지 않습니다.", 400);
      }
      for (let i = 0; i < monthly.length; i++) {
        await tx
          .update(txns)
          .set({ amount: -splits[i]! })
          .where(eq(txns.id, monthly[i]!.id));
      }
      const nextLabel = patch.title !== undefined ? patch.title : inst.label;
      await tx
        .update(installments)
        .set({
          principal,
          monthlyAmount: splits[0]!,
          lastAmount: splits[splits.length - 1]!,
          remainingMonths: remainingFromBooked(
            monthly.map((t) => t.bookedAt),
            today.date,
          ),
          label: nextLabel,
        })
        .where(eq(installments.id, inst.id));
    } else {
      if (!deal.buyTxnId) {
        throw new PostingError("매수 전표가 없어 금액을 수정할 수 없습니다.", 400);
      }
      // Same buy txn id — never INSERT a new flip_buy.
      await tx
        .update(txns)
        .set({ amount: -(cost + ship) })
        .where(eq(txns.id, deal.buyTxnId));
    }

    if (deal.status === "sold") {
      const net = sellPrice - sellFee;
      if (net <= 0) {
        throw new PostingError("판매 순입금은 0원일 수 없습니다.", 400);
      }
      if (!deal.sellTxnId) {
        throw new PostingError("매도 전표가 없습니다.", 400);
      }
      await tx.update(txns).set({ amount: net }).where(eq(txns.id, deal.sellTxnId));
    }

    const nextTag = await resolveTagRef(tx, "product", {
      tag_id: patch.product_tag_id,
      tag: patch.product_tag,
    });

    await tx
      .update(deals)
      .set({
        ...(patch.title !== undefined ? { title: patch.title } : {}),
        ...(patch.notes !== undefined ? { notes: patch.notes } : {}),
        ...(nextTag !== undefined ? { productTagId: nextTag } : {}),
        costAmount: cost,
        shipInAmount: ship,
        extraCost: extra,
        ...(deal.status === "sold" || patch.sell_price !== undefined || patch.sell_fee !== undefined
          ? { sellPrice, sellFee }
          : {}),
      })
      .where(eq(deals.id, id));

    const afterCols = await requireDeal(tx, id);
    await syncExtra(tx, afterCols, extra, { account: patch.extra_account });
    return requireDeal(tx, id);
  });
}

export async function applyDealPatch(
  dealId: string,
  patch: PatchDealInput,
  opts: PostingOpts = {},
): Promise<DealRow> {
  if (patch.action === "list") return markListed(dealId, opts);
  if (patch.action === "unlist") return unlistDeal(dealId, opts);
  if (patch.action === "sell") {
    const { action: _a, ...sell } = patch;
    return markSold(dealId, sell, opts);
  }
  if (patch.action === "lose") return markLost(dealId, { lost_at: patch.lost_at }, opts);
  if (patch.action === "cancel") return cancelDeal(dealId, opts);
  return updateDealAmounts(dealId, patch, opts);
}

export function dealCostFields(d: DealRow): {
  cost_amount: KRW;
  ship_in_amount: KRW;
  extra_cost: KRW;
} {
  return {
    cost_amount: d.costAmount,
    ship_in_amount: d.shipInAmount,
    extra_cost: d.extraCost,
  };
}

export function dealCostBasis(d: DealRow): KRW {
  return costBasis(dealCostFields(d));
}

function requireTxnUuid(id: string): string {
  if (!isUuid(id)) throw new PostingError("내역을 찾을 수 없습니다.", 404);
  return id;
}

function rejectForbiddenTxnWrite(category: unknown): void {
  if (typeof category === "string" && (FORBIDDEN_TXN_WRITE as readonly string[]).includes(category)) {
    throw new PostingError("플립·할부·미분류 전표는 이 API로 만들 수 없습니다.", 400);
  }
}

function requireCashCategory(category: string, verb: "수정" | "삭제"): TxnWriteCategory {
  if (!isTxnWriteCategory(category)) {
    throw new PostingError(`플립·할부 전표는 ${verb}할 수 없습니다.`, 400);
  }
  return category;
}

function coerceWriteAmount(
  category: TxnWriteCategory,
  raw: unknown,
  label = "금액",
): KRW {
  const loose = typeof raw === "string";
  const n = parseWon(raw, label);
  if (n === 0) throw new PostingError("금액은 0원일 수 없습니다.", 400);
  if (category === "living" || category === "card_bill") {
    if (n > 0) {
      // HTML forms send a positive 지출액; JSON must already be signed outflow.
      if (loose) return assertWon(-n);
      throw new PostingError("생활비·카드 대금은 음수여야 합니다.", 400);
    }
  }
  return n;
}

function parseOptionalMemo(raw: unknown): string | undefined {
  if (raw === undefined) return undefined;
  if (raw === null || raw === "") return undefined;
  return String(raw);
}

export function parseTxnWriteInput(raw: unknown): TxnWriteInput {
  if (!isRecord(raw)) throw new PostingError("잘못된 요청입니다.", 400);
  rejectForbiddenTxnWrite(raw.category);
  if (!isTxnWriteCategory(raw.category)) {
    throw new PostingError("카테고리가 올바르지 않습니다.", 400);
  }
  if (!isYmd(raw.booked_at)) {
    throw new PostingError("장부일이 올바르지 않습니다.", 400);
  }
  if (!isAccount(raw.account)) {
    throw new PostingError("계정이 올바르지 않습니다.", 400);
  }
  const memo = parseOptionalMemo(raw.memo);
  const tag = parseOptionalTagName(raw.tag);
  const tag_id =
    raw.tag_id === undefined || raw.tag_id === "" ? undefined : String(raw.tag_id);
  return {
    booked_at: raw.booked_at,
    amount: coerceWriteAmount(raw.category, raw.amount),
    account: raw.account,
    category: raw.category,
    ...(memo !== undefined ? { memo } : {}),
    ...(tag !== undefined ? { tag } : {}),
    ...(tag_id !== undefined ? { tag_id } : {}),
  };
}

export function parseTxnPatchInput(raw: unknown): TxnPatchInput {
  if (!isRecord(raw)) throw new PostingError("잘못된 요청입니다.", 400);
  if (raw.category != null && raw.category !== "") {
    rejectForbiddenTxnWrite(raw.category);
    if (!isTxnWriteCategory(raw.category)) {
      throw new PostingError("카테고리가 올바르지 않습니다.", 400);
    }
  }
  const patch: TxnPatchInput = {};
  if (isTxnWriteCategory(raw.category)) patch.category = raw.category;
  if (raw.booked_at !== undefined && raw.booked_at !== "") {
    if (!isYmd(raw.booked_at)) throw new PostingError("장부일이 올바르지 않습니다.", 400);
    patch.booked_at = raw.booked_at;
  }
  if (raw.account !== undefined && raw.account !== "") {
    if (!isAccount(raw.account)) throw new PostingError("계정이 올바르지 않습니다.", 400);
    patch.account = raw.account;
  }
  if (raw.amount !== undefined && raw.amount !== "") {
    // Sign is checked after the existing row's category is known.
    const n = parseWon(raw.amount, "금액");
    if (n === 0) throw new PostingError("금액은 0원일 수 없습니다.", 400);
    patch.amount = n;
    patch.amountRaw = raw.amount;
  }
  if (raw.memo !== undefined) {
    patch.memo = raw.memo === null || raw.memo === "" ? null : String(raw.memo);
  }
  if (raw.tag !== undefined) {
    const name = parseOptionalTagName(raw.tag);
    if (name) patch.tag = name;
  }
  if (raw.tag_id !== undefined) {
    patch.tag_id = raw.tag_id === "" || raw.tag_id === null ? null : String(raw.tag_id);
  }
  return patch;
}

export function parseMonthBudgetInput(raw: unknown): MonthBudgetInput {
  if (!isRecord(raw)) throw new PostingError("잘못된 요청입니다.", 400);
  const notes =
    raw.notes === undefined
      ? undefined
      : raw.notes === null || raw.notes === ""
        ? null
        : String(raw.notes);
  return {
    living_limit: parseNonnegWon(raw.living_limit, "생활비 한도"),
    ...(notes !== undefined ? { notes } : {}),
  };
}

async function requireTxn(tx: LedgerDb, id: string): Promise<TxnRow> {
  const rows = await tx.select().from(txns).where(eq(txns.id, id)).limit(1);
  const row = rows[0];
  if (!row) throw new PostingError("내역을 찾을 수 없습니다.", 404);
  return row;
}

export async function recordCashTxn(
  input: TxnWriteInput,
  opts: PostingOpts = {},
): Promise<TxnRow> {
  const today = todayKst(opts.now);
  void today;
  if (!isTxnWriteCategory(input.category)) {
    throw new PostingError("카테고리가 올바르지 않습니다.", 400);
  }
  if (!isYmd(input.booked_at)) {
    throw new PostingError("장부일이 올바르지 않습니다.", 400);
  }
  if (!isAccount(input.account)) {
    throw new PostingError("계정이 올바르지 않습니다.", 400);
  }
  const amount = coerceWriteAmount(input.category, input.amount);
  const db = resolveDb(opts);
  const id = randomUUID();
  const tagId =
    input.category === "living"
      ? ((await resolveTagRef(db, "living", { tag_id: input.tag_id, tag: input.tag })) ?? null)
      : null;
  const inserted = await db
    .insert(txns)
    .values({
      id,
      bookedAt: input.booked_at,
      amount,
      account: input.account,
      category: input.category,
      source: "manual",
      reviewStatus: "posted",
      memo: input.memo?.trim() ? input.memo : null,
      tagId,
    })
    .returning();
  return inserted[0]!;
}

export async function recordLiving(
  input: Omit<TxnWriteInput, "category">,
  opts: PostingOpts = {},
): Promise<TxnRow> {
  return recordCashTxn({ ...input, category: "living" }, opts);
}

export async function recordCardBill(
  input: Omit<TxnWriteInput, "category">,
  opts: PostingOpts = {},
): Promise<TxnRow> {
  return recordCashTxn({ ...input, category: "card_bill" }, opts);
}

export async function recordAdjust(
  input: Omit<TxnWriteInput, "category">,
  opts: PostingOpts = {},
): Promise<TxnRow> {
  return recordCashTxn({ ...input, category: "adjust" }, opts);
}

export async function updateTxn(
  id: string,
  patch: TxnPatchInput,
  opts: PostingOpts = {},
): Promise<TxnRow> {
  const today = todayKst(opts.now);
  void today;
  const txnId = requireTxnUuid(id);
  const db = resolveDb(opts);
  return db.transaction(async (tx) => {
    const row = await requireTxn(tx, txnId);
    const category = requireCashCategory(row.category, "수정");
    if (patch.category != null && patch.category !== row.category) {
      throw new PostingError("카테고리는 바꿀 수 없습니다.", 400);
    }

    const next: {
      bookedAt?: string;
      amount?: number;
      account?: Account;
      memo?: string | null;
      tagId?: string | null;
    } = {};
    if (patch.booked_at !== undefined) {
      if (!isYmd(patch.booked_at)) throw new PostingError("장부일이 올바르지 않습니다.", 400);
      next.bookedAt = patch.booked_at;
    }
    if (patch.account !== undefined) {
      if (!isAccount(patch.account)) throw new PostingError("계정이 올바르지 않습니다.", 400);
      next.account = patch.account;
    }
    if (patch.amount !== undefined) {
      const rawAmount = patch.amountRaw !== undefined ? patch.amountRaw : patch.amount;
      next.amount = coerceWriteAmount(category, rawAmount);
    }
    if (patch.memo !== undefined) {
      next.memo = patch.memo === null || patch.memo === "" ? null : patch.memo;
    }
    if (category === "living" && (patch.tag !== undefined || patch.tag_id !== undefined)) {
      const resolved = await resolveTagRef(tx, "living", { tag_id: patch.tag_id, tag: patch.tag });
      if (resolved !== undefined) next.tagId = resolved;
    }

    if (Object.keys(next).length === 0) return row;
    const updated = await tx.update(txns).set(next).where(eq(txns.id, txnId)).returning();
    return updated[0]!;
  });
}

export async function deleteTxn(id: string, opts: PostingOpts = {}): Promise<void> {
  const today = todayKst(opts.now);
  void today;
  const txnId = requireTxnUuid(id);
  const db = resolveDb(opts);
  await db.transaction(async (tx) => {
    const row = await requireTxn(tx, txnId);
    requireCashCategory(row.category, "삭제");
    await tx.delete(txns).where(eq(txns.id, txnId));
  });
}

export async function deleteInboxRow(id: string, opts: PostingOpts = {}): Promise<void> {
  const today = todayKst(opts.now);
  void today;
  const txnId = requireTxnUuid(id);
  const db = resolveDb(opts);
  await db.transaction(async (tx) => {
    const row = await requireTxn(tx, txnId);
    if (row.reviewStatus !== "inbox" || row.category !== "unclassified") {
      throw new PostingError("inbox 미분류 행만 삭제할 수 있습니다.", 400);
    }
    await tx.delete(txns).where(eq(txns.id, txnId));
  });
}

export function parseAcceptImportInput(raw: unknown): AcceptImportInput {
  if (!isRecord(raw)) throw new PostingError("잘못된 요청입니다.", 400);
  if (!isAcceptImportCategory(raw.category)) {
    throw new PostingError("카테고리가 올바르지 않습니다.", 400);
  }
  const dealRaw = raw.deal_id;
  const deal_id =
    dealRaw === undefined || dealRaw === null || dealRaw === ""
      ? undefined
      : String(dealRaw);
  if (deal_id !== undefined && !isUuid(deal_id)) {
    throw new PostingError("딜을 찾을 수 없습니다.", 404);
  }
  if (deal_id && raw.category !== "flip_buy") {
    throw new PostingError("딜 연결은 매수(flip_buy)만 가능합니다.", 400);
  }

  const title =
    raw.title === undefined || raw.title === null
      ? undefined
      : typeof raw.title === "string"
        ? raw.title.trim() || undefined
        : undefined;
  const channelRaw = raw.source_channel;
  const source_channel =
    channelRaw === undefined || channelRaw === null || channelRaw === ""
      ? undefined
      : channelRaw;
  if (source_channel !== undefined && !isSourceChannel(source_channel)) {
    throw new PostingError("매수 채널이 올바르지 않습니다.", 400);
  }

  const shipRaw = raw.ship_in_amount;
  const ship_in_amount =
    shipRaw === undefined || shipRaw === null || shipRaw === ""
      ? undefined
      : parseOptionalNonnegWon(shipRaw, "배송비", 0);

  return {
    category: raw.category,
    ...(deal_id ? { deal_id } : {}),
    ...(title ? { title } : {}),
    ...(ship_in_amount !== undefined ? { ship_in_amount } : {}),
    ...(source_channel ? { source_channel } : {}),
  };
}

function assertImportLinkable(row: TxnRow): void {
  if (row.category !== "unclassified" && row.category !== "flip_buy") {
    throw new PostingError("생활비·카드대금·조정 행은 매수로 연결할 수 없습니다.", 400);
  }
  if (row.amount >= 0) {
    throw new PostingError("매수 임포트 금액은 음수여야 합니다.", 400);
  }
}

async function postInboxCategory(
  tx: LedgerDb,
  txnId: string,
  category: TxnWriteCategory,
): Promise<TxnRow> {
  const row = await requireTxn(tx, txnId);
  if (row.reviewStatus !== "inbox" || row.category !== "unclassified") {
    throw new PostingError("inbox 미분류 행만 승인할 수 있습니다.", 400);
  }
  if ((category === "living" || category === "card_bill") && row.amount >= 0) {
    throw new PostingError("생활비·카드 대금은 음수여야 합니다.", 400);
  }
  const updated = await tx
    .update(txns)
    .set({ category, reviewStatus: "posted" })
    .where(eq(txns.id, txnId))
    .returning();
  return updated[0]!;
}

async function linkImportToDealTx(
  tx: LedgerDb,
  txnId: string,
  dealId: string,
): Promise<{ txn: TxnRow; deal: DealRow }> {
  const row = await requireTxn(tx, txnId);
  assertImportLinkable(row);
  if (row.dealId && row.dealId !== dealId) {
    throw new PostingError("이미 다른 딜에 연결된 전표입니다.", 400);
  }

  const deal = await requireDeal(tx, dealId);
  if (deal.status !== "purchased" && deal.status !== "listed") {
    throw new PostingError("살아 있는 일시불 딜만 연결할 수 있습니다.", 400);
  }
  if (deal.paymentMethod === "installment") {
    throw new PostingError("할부 딜에는 임포트를 연결할 수 없습니다.", 400);
  }
  const instRows = await tx
    .select({ id: installments.id })
    .from(installments)
    .where(eq(installments.dealId, deal.id))
    .limit(1);
  if (instRows[0]) {
    throw new PostingError("할부 딜에는 임포트를 연결할 수 없습니다.", 400);
  }
  if (!deal.buyTxnId) {
    throw new PostingError("매수 전표가 없는 딜입니다.", 400);
  }
  if (deal.buyTxnId === row.id) {
    throw new PostingError("이미 이 딜의 매수 전표입니다.", 400);
  }

  const oldBuy = await requireTxn(tx, deal.buyTxnId);
  if (oldBuy.source === "csv" || oldBuy.source === "codef") {
    throw new PostingError("이미 임포트 매수가 있는 딜입니다.", 400);
  }
  if (oldBuy.source !== "manual" || oldBuy.category !== "flip_buy") {
    throw new PostingError("수동 매수 전표가 있는 딜만 연결할 수 있습니다.", 400);
  }

  const absAmount = Math.abs(row.amount);
  if (absAmount < deal.shipInAmount) {
    throw new PostingError("임포트 금액이 배송비보다 작습니다.", 400);
  }
  const newCost = absAmount - deal.shipInAmount;

  await tx.update(deals).set({ buyTxnId: null }).where(eq(deals.id, deal.id));
  await tx.delete(txns).where(eq(txns.id, oldBuy.id));

  const posted = await tx
    .update(txns)
    .set({
      category: "flip_buy",
      reviewStatus: "posted",
      dealId: deal.id,
    })
    .where(eq(txns.id, row.id))
    .returning();

  const updatedDeal = await tx
    .update(deals)
    .set({
      buyTxnId: row.id,
      costAmount: newCost,
      purchasedAt: row.bookedAt,
    })
    .where(eq(deals.id, deal.id))
    .returning();

  return { txn: posted[0]!, deal: updatedDeal[0]! };
}

async function createDealFromImportTx(
  tx: LedgerDb,
  txnId: string,
  input: { title?: string; ship_in_amount?: number; source_channel?: SourceChannel },
): Promise<{ txn: TxnRow; deal: DealRow }> {
  const row = await requireTxn(tx, txnId);
  assertImportLinkable(row);
  if (row.dealId) {
    throw new PostingError("이미 딜에 연결된 전표입니다.", 400);
  }
  if (!isSourceChannel(input.source_channel)) {
    throw new PostingError("매수 채널이 올바르지 않습니다.", 400);
  }
  const ship = assertWon(input.ship_in_amount ?? 0);
  if (ship < 0) throw new PostingError("배송비는 0원 이상이어야 합니다.", 400);
  const absAmount = Math.abs(row.amount);
  if (absAmount < ship) {
    throw new PostingError("임포트 금액이 배송비보다 작습니다.", 400);
  }
  const cost = absAmount - ship;
  const title =
    input.title?.trim() || row.memo?.trim() || `CSV ${row.bookedAt}`;
  if (!isAccount(row.account)) {
    throw new PostingError("결제 계정이 올바르지 않습니다.", 400);
  }

  const dealId = randomUUID();
  await tx.insert(deals).values({
    id: dealId,
    title,
    sourceChannel: input.source_channel,
    status: "purchased",
    purchasedAt: row.bookedAt,
    costAmount: cost,
    shipInAmount: ship,
    extraCost: 0,
    paymentMethod: row.account,
  });

  const posted = await tx
    .update(txns)
    .set({
      category: "flip_buy",
      reviewStatus: "posted",
      dealId,
    })
    .where(eq(txns.id, row.id))
    .returning();

  const updatedDeal = await tx
    .update(deals)
    .set({ buyTxnId: row.id })
    .where(eq(deals.id, dealId))
    .returning();

  return { txn: posted[0]!, deal: updatedDeal[0]! };
}

export async function linkImportToDeal(
  txnId: string,
  dealId: string,
  opts: PostingOpts = {},
): Promise<{ txn: TxnRow; deal: DealRow }> {
  const id = requireTxnUuid(txnId);
  const did = requireUuid(dealId);
  const db = resolveDb(opts);
  return db.transaction((tx) => linkImportToDealTx(tx, id, did));
}

export async function createDealFromImport(
  txnId: string,
  input: { title?: string; ship_in_amount?: number; source_channel?: SourceChannel },
  opts: PostingOpts = {},
): Promise<{ txn: TxnRow; deal: DealRow }> {
  const id = requireTxnUuid(txnId);
  const db = resolveDb(opts);
  return db.transaction((tx) => createDealFromImportTx(tx, id, input));
}

export async function acceptImportRow(
  txnId: string,
  input: AcceptImportInput,
  opts: PostingOpts = {},
): Promise<{ txn: TxnRow; deal?: DealRow }> {
  const id = requireTxnUuid(txnId);
  if (input.deal_id && input.category !== "flip_buy") {
    throw new PostingError("딜 연결은 매수(flip_buy)만 가능합니다.", 400);
  }
  const db = resolveDb(opts);
  return db.transaction(async (tx) => {
    if (input.category === "living" || input.category === "card_bill" || input.category === "adjust") {
      return { txn: await postInboxCategory(tx, id, input.category) };
    }
    if (input.deal_id) {
      return linkImportToDealTx(tx, id, input.deal_id);
    }
    return createDealFromImportTx(tx, id, input);
  });
}

export async function setMonthBudget(
  ym: string,
  input: MonthBudgetInput,
  opts: PostingOpts = {},
): Promise<{ ym: string; living_limit: KRW; notes: string | null }> {
  const today = todayKst(opts.now);
  void today;
  if (!isYm(ym)) throw new PostingError("연월이 올바르지 않습니다.", 400);
  const livingLimit = parseNonnegWon(input.living_limit, "생활비 한도");
  const notes =
    input.notes === undefined || input.notes === null || input.notes === ""
      ? null
      : String(input.notes);
  const db = resolveDb(opts);
  const rows = await db
    .insert(monthBudgets)
    .values({ ym, livingLimit, notes })
    .onConflictDoUpdate({
      target: monthBudgets.ym,
      set: { livingLimit, notes },
    })
    .returning();
  const row = rows[0]!;
  return { ym: row.ym, living_limit: row.livingLimit, notes: row.notes ?? null };
}
