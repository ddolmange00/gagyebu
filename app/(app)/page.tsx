import Link from "next/link";
import { queryDashboardWidgets, STATUS_LABEL } from "@/lib/deals-view";
import { formatWon } from "@/lib/money";
import { todayKst } from "@/lib/ym";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const { ym } = todayKst();
  const w = await queryDashboardWidgets(ym);
  const remaining = w.living_limit == null ? null : w.living_limit - w.living;
  const livingHint =
    w.living_limit == null
      ? "한도 없음"
      : remaining != null && remaining >= 0
        ? `한도 ${formatWon(w.living_limit)} · 잔여 ${formatWon(remaining)}`
        : `한도 ${formatWon(w.living_limit)} · 초과 ${formatWon(w.living - (w.living_limit ?? 0))}`;

  const widgets = [
    { label: "실현 P&L", hint: "이번 달 플립 실현 손익", value: w.realized_pnl },
    { label: "재고 원가", hint: "보유 롯 원가 합", value: w.inventory_cost },
    { label: "당근 유입", hint: "이번 달 당근 현금 유입", value: w.daangn_inflow },
    { label: "토스 체크 유출", hint: "이번 달 토스 체크 posted 유출", value: w.toss_outflow },
    { label: "생활비/한도", hint: livingHint, value: w.living },
    { label: "할부 도래", hint: "이번 달 고정지출", value: w.installment_due, href: "/installments" },
  ] as const;

  return (
    <main>
      <div className="dash-head">
        <h2>{ym} 대시보드</h2>
        <div className="form-actions">
          <Link className="ghost-btn" href="/cash">
            전표
          </Link>
          <Link className="primary-btn" href="/deals/new">
            매수 등록
          </Link>
        </div>
      </div>
      <section className="widget-grid">
        {widgets.map((item) => (
          <article className="widget" key={item.label}>
            <p className="label">
              {"href" in item && item.href ? <Link href={item.href}>{item.label}</Link> : item.label}
            </p>
            <p className={`amount ${item.value < 0 ? "neg" : ""}`}>{formatWon(item.value)}</p>
            <p className="hint">{item.hint}</p>
          </article>
        ))}
      </section>

      <section className="recent-block">
        <div className="dash-head">
          <h3>최근 딜</h3>
          <Link href="/deals">전체 보기</Link>
        </div>
        {w.recent.length === 0 ? (
          <p className="empty-note">아직 딜이 없습니다.</p>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>제목</th>
                  <th>상태</th>
                  <th>매수일</th>
                  <th className="num">원가</th>
                  <th className="num">손익</th>
                </tr>
              </thead>
              <tbody>
                {w.recent.map((d) => (
                  <tr key={d.id}>
                    <td>
                      <Link href={`/deals/${d.id}`}>{d.title}</Link>
                    </td>
                    <td>
                      <span className={`pill pill-${d.status}`}>{STATUS_LABEL[d.status]}</span>
                    </td>
                    <td>{d.purchased_at ?? "—"}</td>
                    <td className="num">{formatWon(d.cost_basis)}</td>
                    <td className={`num ${d.realized_profit != null && d.realized_profit < 0 ? "neg" : ""}`}>
                      {d.realized_profit == null ? "—" : formatWon(d.realized_profit)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </main>
  );
}
