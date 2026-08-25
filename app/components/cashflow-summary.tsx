import { formatWon } from "@/lib/money";

export function CashflowSummary({
  inflow,
  outflow,
  net,
  profit,
  period,
}: {
  inflow: number;
  outflow: number;
  net: number;
  profit: number;
  period: string;
}) {
  const items = [
    { label: "총수입", value: inflow, tone: "pos", hint: "확정된 전체 계좌 유입" },
    { label: "총지출", value: outflow, tone: "neg", hint: "확정된 전체 계좌 유출" },
    { label: "순현금흐름", value: net, tone: net < 0 ? "neg" : "pos", hint: "총수입 − 총지출" },
    { label: "실현수익", value: profit, tone: profit < 0 ? "neg" : "pos", hint: "판매금 − 원가와 비용" },
  ] as const;

  return (
    <section className="cashflow-summary" aria-label={`${period} 현금흐름 요약`}>
      <header>
        <span>현금흐름</span>
        <strong>{period}</strong>
      </header>
      <div className="cashflow-metrics">
        {items.map((item) => (
          <div key={item.label}>
            <span>{item.label}</span>
            <strong className={item.tone}>{formatWon(item.value)}</strong>
            <small>{item.hint}</small>
          </div>
        ))}
      </div>
    </section>
  );
}
