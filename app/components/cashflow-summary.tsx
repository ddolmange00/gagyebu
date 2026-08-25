import { formatWon } from "@/lib/money";

export function CashflowSummary({
  salesProfit,
  otherIncome,
  totalProfit,
  personalExpense,
  inventoryExpense,
  totalExpense,
  wealthChange,
  period,
}: {
  salesProfit: number;
  otherIncome: number;
  totalProfit: number;
  personalExpense: number;
  inventoryExpense: number;
  totalExpense: number;
  wealthChange: number;
  period: string;
}) {
  const items = [
    {
      label: "실현수익",
      value: totalProfit,
      tone: totalProfit < 0 ? "neg" : "pos",
      hint: `판매 ${formatWon(salesProfit)} + 기타수입 ${formatWon(otherIncome)}`,
    },
    {
      label: "총 지출",
      value: totalExpense,
      tone: "neg",
      hint: `생활·카드·기타 ${formatWon(personalExpense)} + 미판매 매입 ${formatWon(inventoryExpense)}`,
    },
    {
      label: "최종 재산 변화",
      value: wealthChange,
      tone: wealthChange < 0 ? "neg" : "pos",
      hint: "실현수익 − 총 지출",
    },
  ] as const;

  return (
    <section className="cashflow-summary" aria-label={`${period} 손익 요약`}>
      <header>
        <span>이번 달 핵심 손익</span>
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
