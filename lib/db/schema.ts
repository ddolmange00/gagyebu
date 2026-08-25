import { sql } from "drizzle-orm";
import {
  boolean,
  char,
  check,
  date,
  index,
  integer,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

export const sourceChannel = pgEnum("source_channel", ["coupang", "other"]);
export const sellChannel = pgEnum("sell_channel", ["daangn", "other"]);
export const dealStatus = pgEnum("deal_status", [
  "sourced",
  "purchased",
  "listed",
  "sold",
  "lost",
  "cancelled",
]);
export const paymentMethod = pgEnum("payment_method", [
  "toss_check",
  "cash",
  "other_card",
  "transfer",
  "installment",
]);
export const accountKind = pgEnum("account_kind", [
  "toss_check",
  "cash",
  "other_card",
  "transfer",
]);
export const txnCategory = pgEnum("txn_category", [
  "flip_buy",
  "flip_sell",
  "flip_extra",
  "living",
  "card_bill",
  "installment",
  "adjust",
  "unclassified",
]);
export const txnSource = pgEnum("txn_source", ["manual", "csv", "codef"]);
export const reviewStatus = pgEnum("review_status", ["posted", "inbox"]);
export const tagKind = pgEnum("tag_kind", ["product", "living"]);

export const deals = pgTable(
  "deals",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    title: text("title").notNull(),
    sourceChannel: sourceChannel("source_channel").notNull(),
    sellChannel: sellChannel("sell_channel"),
    status: dealStatus("status").notNull().default("purchased"),
    purchasedAt: date("purchased_at", { mode: "string" }),
    soldAt: date("sold_at", { mode: "string" }),
    costAmount: integer("cost_amount").notNull().default(0),
    shipInAmount: integer("ship_in_amount").notNull().default(0),
    sellPrice: integer("sell_price").notNull().default(0),
    sellFee: integer("sell_fee").notNull().default(0),
    extraCost: integer("extra_cost").notNull().default(0),
    paymentMethod: paymentMethod("payment_method"),
    buyTxnId: uuid("buy_txn_id").unique(),
    sellTxnId: uuid("sell_txn_id").unique(),
    extraTxnId: uuid("extra_txn_id").unique(),
    notes: text("notes"),
    productTagId: uuid("product_tag_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("deals_cost_amount_chk", sql`${t.costAmount} >= 0`),
    check("deals_ship_in_amount_chk", sql`${t.shipInAmount} >= 0`),
    check("deals_sell_price_chk", sql`${t.sellPrice} >= 0`),
    check("deals_sell_fee_chk", sql`${t.sellFee} >= 0`),
    check("deals_extra_cost_chk", sql`${t.extraCost} >= 0`),
    check(
      "deals_purchased_at_chk",
      sql`${t.status} <> 'purchased' OR ${t.purchasedAt} IS NOT NULL`,
    ),
    check(
      "deals_sold_chk",
      sql`${t.status} <> 'sold' OR (${t.soldAt} IS NOT NULL AND ${t.purchasedAt} IS NOT NULL)`,
    ),
    check("deals_lost_chk", sql`${t.status} <> 'lost' OR ${t.soldAt} IS NOT NULL`),
    index("deals_status_idx").on(t.status),
    index("deals_purchased_at_idx").on(t.purchasedAt),
    index("deals_sold_at_idx").on(t.soldAt),
    index("deals_product_tag_idx").on(t.productTagId),
  ],
);

export const installments = pgTable(
  "installments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    dealId: uuid("deal_id")
      .unique()
      .references(() => deals.id),
    label: text("label").notNull(),
    principal: integer("principal").notNull(),
    months: integer("months").notNull(),
    startYm: char("start_ym", { length: 7 }).notNull(),
    dueDay: integer("due_day").notNull(),
    monthlyAmount: integer("monthly_amount").notNull(),
    lastAmount: integer("last_amount").notNull(),
    remainingMonths: integer("remaining_months").notNull(),
    cardLabel: text("card_label").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("installments_principal_chk", sql`${t.principal} > 0`),
    check("installments_months_chk", sql`${t.months} >= 2 AND ${t.months} <= 36`),
    check("installments_start_ym_chk", sql`${t.startYm} ~ '^\\d{4}-\\d{2}$'`),
    check("installments_due_day_chk", sql`${t.dueDay} >= 1 AND ${t.dueDay} <= 28`),
    check("installments_monthly_amount_chk", sql`${t.monthlyAmount} > 0`),
    check("installments_last_amount_chk", sql`${t.lastAmount} > 0`),
    check("installments_remaining_months_chk", sql`${t.remainingMonths} >= 0`),
    check(
      "installments_principal_identity_chk",
      sql`${t.monthlyAmount} * (${t.months} - 1) + ${t.lastAmount} = ${t.principal}`,
    ),
  ],
);

export const importBatches = pgTable(
  "import_batches",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    adapter: text("adapter").notNull(),
    filename: text("filename").notNull(),
    rowCount: integer("row_count").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [check("import_batches_row_count_chk", sql`${t.rowCount} >= 0`)],
);

export const txns = pgTable(
  "txns",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    bookedAt: date("booked_at", { mode: "string" }).notNull(),
    amount: integer("amount").notNull(),
    account: accountKind("account").notNull(),
    category: txnCategory("category").notNull(),
    dealId: uuid("deal_id").references(() => deals.id),
    installmentId: uuid("installment_id").references(() => installments.id),
    source: txnSource("source").notNull().default("manual"),
    externalId: text("external_id").unique(),
    reviewStatus: reviewStatus("review_status").notNull().default("posted"),
    importBatchId: uuid("import_batch_id").references(() => importBatches.id),
    memo: text("memo"),
    tagId: uuid("tag_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("txns_amount_chk", sql`${t.amount} <> 0`),
    check(
      "txns_review_category_chk",
      sql`(${t.reviewStatus} = 'inbox' AND ${t.category} = 'unclassified')
        OR (${t.reviewStatus} = 'posted' AND ${t.category} <> 'unclassified')`,
    ),
    index("txns_booked_at_idx").on(t.bookedAt),
    index("txns_account_booked_idx").on(t.account, t.bookedAt),
    index("txns_category_booked_idx").on(t.category, t.bookedAt),
    index("txns_deal_id_idx").on(t.dealId),
    index("txns_inbox_idx")
      .on(t.reviewStatus)
      .where(sql`${t.reviewStatus} = 'inbox'`),
    uniqueIndex("txns_installment_booked_uidx")
      .on(t.installmentId, t.bookedAt)
      .where(sql`${t.installmentId} IS NOT NULL`),
    index("txns_tag_idx").on(t.tagId),
  ],
);

export const monthBudgets = pgTable(
  "month_budgets",
  {
    ym: char("ym", { length: 7 }).primaryKey(),
    livingLimit: integer("living_limit").notNull(),
    notes: text("notes"),
  },
  (t) => [
    check("month_budgets_ym_chk", sql`${t.ym} ~ '^\\d{4}-\\d{2}$'`),
    check("month_budgets_living_limit_chk", sql`${t.livingLimit} >= 0`),
  ],
);

export const fixedExpenses = pgTable(
  "fixed_expenses",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    label: text("label").notNull(),
    amount: integer("amount").notNull(),
    dueDay: integer("due_day").notNull(),
    account: accountKind("account").notNull(),
    startYm: char("start_ym", { length: 7 }).notNull(),
    active: boolean("active").notNull().default(true),
    notes: text("notes"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check(
      "fixed_expenses_label_len_chk",
      sql`char_length(btrim(${t.label})) >= 1 AND char_length(${t.label}) <= 80`,
    ),
    check("fixed_expenses_amount_chk", sql`${t.amount} > 0`),
    check("fixed_expenses_due_day_chk", sql`${t.dueDay} >= 1 AND ${t.dueDay} <= 28`),
    check("fixed_expenses_start_ym_chk", sql`${t.startYm} ~ '^\\d{4}-\\d{2}$'`),
    index("fixed_expenses_active_due_idx").on(t.active, t.dueDay),
  ],
);

export const tags = pgTable(
  "tags",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    kind: tagKind("kind").notNull(),
    name: text("name").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check(
      "tags_name_len_chk",
      sql`char_length(btrim(${t.name})) >= 1 AND char_length(${t.name}) <= 40`,
    ),
    uniqueIndex("tags_kind_name_uidx").on(t.kind, sql`lower(btrim(${t.name}))`),
  ],
);

export const settings = pgTable("settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
});
