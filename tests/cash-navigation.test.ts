import { describe, expect, it } from "vitest";
import {
  CASH_LEDGER_ANCHOR,
  cashLocation,
  cashTxnAnchor,
  LIVING_BUDGET_ANCHOR,
} from "../lib/cash-navigation";

describe("cash navigation", () => {
  it("returns to the edited row without losing active filters", () => {
    const id = "11111111-1111-4111-8111-111111111111";
    expect(
      cashLocation({
        ym: "2026-08",
        ledger: "personal",
        account: "cash",
        category: "living",
        edit: id,
        anchor: cashTxnAnchor(id),
      }),
    ).toBe(`/cash?ym=2026-08&ledger=personal&account=cash&category=living&edit=${id}#txn-${id}`);
  });

  it("anchors budget and ledger mutations to their working sections", () => {
    expect(cashLocation({ ym: "2026-08", anchor: LIVING_BUDGET_ANCHOR })).toBe(
      "/cash?ym=2026-08#living-budget",
    );
    expect(cashLocation({ anchor: CASH_LEDGER_ANCHOR })).toBe("/cash#cash-ledger");
  });
});
