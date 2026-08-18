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

/** One decimal, minus sign, or em dash when previous period is zero. */
export function formatPct(n: number | null): string {
  if (n == null || !Number.isFinite(n)) return "—";
  const body = Math.abs(n).toFixed(1);
  if (n > 0) return `+${body}%`;
  if (n < 0) return `\u2212${body}%`;
  return "0.0%";
}

/** Whole percentages for weekly summaries where fractional precision adds noise. */
export function formatPctWhole(n: number | null): string {
  if (n == null || !Number.isFinite(n)) return "—";
  const body = Math.abs(Math.round(n)).toLocaleString("ko-KR");
  if (n > 0) return `+${body}%`;
  if (n < 0) return `\u2212${body}%`;
  return "0%";
}

export function changePct(current: number, previous: number): number | null {
  if (previous === 0) return null;
  return ((current - previous) / Math.abs(previous)) * 100;
}
