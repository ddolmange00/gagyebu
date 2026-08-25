import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import * as schema from "../lib/db/schema";
import {
  createFixedExpense,
  deleteFixedExpense,
  parseFixedExpenseInput,
  queryFixedExpenses,
  updateFixedExpense,
} from "../lib/fixed-expenses";
import { PostingError, type LedgerDb } from "../lib/posting";
import { applySchema, TRUNCATE_SQL } from "./apply-schema";

describe("fixed expenses", () => {
  let pglite: PGlite;
  let db: LedgerDb;

  beforeAll(async () => {
    pglite = await applySchema();
    db = drizzle({ client: pglite, schema }) as unknown as LedgerDb;
  }, 30_000);

  afterAll(async () => pglite?.close());
  beforeEach(async () => pglite.exec(TRUNCATE_SQL));

  it("shows active schedules from their start month and totals them", async () => {
    await createFixedExpense(
      { label: "월세", amount: 650_000, due_day: 25, account: "transfer", start_ym: "2026-08" },
      db,
    );
    await createFixedExpense(
      { label: "보험", amount: 70_000, due_day: 10, account: "other_card", start_ym: "2026-09" },
      db,
    );

    const august = await queryFixedExpenses("2026-08", db);
    expect(august.total).toBe(650_000);
    expect(august.items.map((item) => item.due_date)).toEqual(["2026-08-25"]);

    const september = await queryFixedExpenses("2026-09", db);
    expect(september.total).toBe(720_000);
    expect(september.items.map((item) => item.label)).toEqual(["보험", "월세"]);
  });

  it("updates and deletes a schedule", async () => {
    const item = await createFixedExpense(
      { label: "구독", amount: 12_000, due_day: 3, account: "other_card", start_ym: "2026-08" },
      db,
    );
    const updated = await updateFixedExpense(item.id, { amount: 15_000, due_day: 5 }, "2026-08", db);
    expect(updated.amount).toBe(15_000);
    expect(updated.due_date).toBe("2026-08-05");
    await deleteFixedExpense(item.id, db);
    expect((await queryFixedExpenses("2026-08", db)).items).toHaveLength(0);
  });

  it("rejects invalid days and zero amounts before writing", () => {
    expect(() =>
      parseFixedExpenseInput({
        label: "잘못된 일정",
        amount: 0,
        due_day: 29,
        account: "cash",
        start_ym: "2026-08",
      }),
    ).toThrow(PostingError);
  });
});
