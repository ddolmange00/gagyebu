import { formatWon } from "@/lib/money";
import { todayKst } from "@/lib/ym";

const EMPTY = 0;

const widgets = [
  { label: "실현 P&L", hint: "이번 달 플립 실현 손익", value: EMPTY },
  { label: "재고 원가", hint: "보유 롯 원가 합", value: EMPTY },
  { label: "당근 유입", hint: "이번 달 당근 현금 유입", value: EMPTY },
  { label: "토스 체크 유출", hint: "이번 달 토스 체크 posted 유출", value: EMPTY },
  { label: "생활비/한도", hint: "한도 없음 · 빈 장부", value: EMPTY },
  { label: "할부 도래", hint: "이번 달 고정지출", value: EMPTY },
] as const;

export default function DashboardPage() {
  const { ym } = todayKst();

  return (
    <main>
      <div className="dash-head">
        <h2>{ym} 대시보드</h2>
        <p>데이터가 아직 없습니다. 위젯은 빈 장부 기준 0원입니다.</p>
      </div>
      <section className="widget-grid">
        {widgets.map((w) => (
          <article className="widget" key={w.label}>
            <p className="label">{w.label}</p>
            <p className="amount">{formatWon(w.value)}</p>
            <p className="hint">{w.hint}</p>
          </article>
        ))}
      </section>
    </main>
  );
}
