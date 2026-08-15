export type KRW = number;

export function assertWon(n: number): KRW {
  if (!Number.isFinite(n) || !Number.isSafeInteger(n)) {
    throw new Error("amount must be a safe integer KRW");
  }
  return n;
}

export function costBasis(d: {
  cost_amount: KRW;
  ship_in_amount: KRW;
  extra_cost: KRW;
}): KRW {
  return (
    assertWon(d.cost_amount) +
    assertWon(d.ship_in_amount) +
    assertWon(d.extra_cost)
  );
}

export function realizedProfit(d: {
  status: "sold" | "lost";
  sell_price: KRW;
  sell_fee: KRW;
  cost_amount: KRW;
  ship_in_amount: KRW;
  extra_cost: KRW;
}): KRW {
  if (d.status === "lost") {
    return (
      0 -
      assertWon(d.cost_amount) -
      assertWon(d.ship_in_amount) -
      assertWon(d.extra_cost)
    );
  }
  return (
    assertWon(d.sell_price) -
    assertWon(d.sell_fee) -
    assertWon(d.cost_amount) -
    assertWon(d.ship_in_amount) -
    assertWon(d.extra_cost)
  );
}

export function splitInstallment(principal: KRW, months: number): KRW[] {
  const p = assertWon(principal);
  if (!Number.isSafeInteger(months) || months < 2) {
    throw new Error("months must be an integer >= 2");
  }
  const base = Math.floor(p / months);
  const last = p - base * (months - 1);
  return [...Array(months - 1).fill(base), last];
}

export function formatWon(n: KRW): string {
  const amount = assertWon(n);
  const body = Math.abs(amount).toLocaleString("ko-KR");
  return amount < 0 ? `\u2212${body}원` : `${body}원`;
}
