import Link from "next/link";
import { BudgetBar, DonutChart, SparkArea } from "@/app/components/spark-chart";
import { CashflowSummary } from "@/app/components/cashflow-summary";
import {
  queryAssetSeries,
  queryDaangnDashboard,
  queryDaangnProfitSeries,
  queryLivingByTag,
  isGrain,
  type Grain,
} from "@/lib/analytics";
import { queryDashboardWidgets, STATUS_LABEL } from "@/lib/deals-view";
import { queryFixedExpenses } from "@/lib/fixed-expenses";
import { formatPct, formatWon } from "@/lib/money";
import { todayKst } from "@/lib/ym";

export const dynamic = "force-dynamic";

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ grain?: string }>;
}) {
  const { grain: grainRaw } = await searchParams;
  const grain: Grain = isGrain(grainRaw) ? grainRaw : "day";
  const { date, ym } = todayKst();
  const [w, asset, profitSeries, livingTags, daangn, fixed] = await Promise.all([
    queryDashboardWidgets(ym),
    queryAssetSeries(date, grain),
    queryDaangnProfitSeries(date, "day"),
    queryLivingByTag(ym),
    queryDaangnDashboard(date),
    queryFixedExpenses(ym),
  ]);

  const remaining = w.living_limit == null ? null : w.living_limit - w.living;
  const livingHint =
    w.living_limit == null
      ? "한도 없음"
      : remaining != null && remaining >= 0
        ? `한도 ${formatWon(w.living_limit)}`
        : `한도 ${formatWon(w.living_limit)} · 초과`;

  const grainHref = (g: Grain) => (g === "day" ? "/" : `/?grain=${g}`);
  const assetStart = asset.points[0]?.total ?? asset.latest.total;
  const assetDelta = asset.latest.total - assetStart;

  return (
    <main>
      <div className="page-head">
        <div>
          <p className="eyebrow">{ym} · 확정 거래 기준</p>
          <h2>사업과 생활의 실제 성과</h2>
          <p className="page-sub">판매이익과 외부수입은 수익으로, 생활비와 미판매 매입은 지출로 계산합니다.</p>
        </div>
        <div className="form-actions">
          <Link className="ghost-btn" href="/cash">
            현금 원장
          </Link>
          <Link className="primary-btn" href="/deals">
            상품 보기
          </Link>
        </div>
      </div>

      <CashflowSummary
        salesProfit={w.realized_pnl}
        otherIncome={w.other_income}
        totalProfit={w.total_profit}
        personalExpense={w.personal_expense}
        inventoryExpense={w.unsold_inventory_outflow}
        totalExpense={w.total_expense}
        wealthChange={w.wealth_change}
        period={`${ym} 월간`}
      />

      <section className="asset-surface" aria-label="전체 자산 추이">
        <div className="asset-surface-head">
          <div>
            <span>전체 자산</span>
            <strong>{formatWon(asset.latest.total)}</strong>
            <small>
              현금 {formatWon(asset.latest.cash)} + 보유 재고 {formatWon(asset.latest.inventory)}
            </small>
          </div>
          <div className="asset-range">
            <span className={assetDelta < 0 ? "neg" : "pos"}>
              선택 구간 {assetDelta >= 0 ? "+" : ""}{formatWon(assetDelta)}
            </span>
            <div className="seg" aria-label="자산 조회 기간">
              <Link className={grain === "day" ? "on" : undefined} href={grainHref("day")}>일</Link>
              <Link className={grain === "week" ? "on" : undefined} href={grainHref("week")}>주</Link>
              <Link className={grain === "month" ? "on" : undefined} href={grainHref("month")}>월</Link>
            </div>
          </div>
        </div>
        <SparkArea
          points={asset.points.map((point) => ({ key: point.key, label: point.label, value: point.total }))}
          tone="ink"
        />
        {asset.opening.amount === 0 ? (
          <p className="note-callout">
            기초 현금을 <Link href="/settings">설정</Link>하면 전체 자산의 절대값이 정확해집니다.
          </p>
        ) : null}
      </section>

      <section className="operating-summary" aria-label="운영 상태">
        <Link href="/deals?status=purchased">
          <span>보유 상품 원가</span>
          <strong>{formatWon(w.inventory_cost)}</strong>
          <small>아직 판매되지 않은 재고</small>
        </Link>
        <Link href="/cash">
          <span>생활비</span>
          <strong>{formatWon(w.living)}</strong>
          <small>{livingHint}</small>
          <BudgetBar spent={w.living} limit={w.living_limit} />
        </Link>
        <Link href="/cash?entry=fixed#fixed-expenses">
          <span>이번 달 고정지출</span>
          <strong>{formatWon(fixed.total)}</strong>
          <small>{fixed.items.length === 0 ? "등록된 일정 없음" : `${fixed.items.map((item) => `${item.due_day}일`).slice(0, 3).join(" · ")} 결제 예정`}</small>
        </Link>
      </section>

      <section className="panel profit-surface">
          <div className="dash-head">
            <div>
              <h3>판매 수익 변화</h3>
              <p className="chart-sub">선을 누르거나 좌우 화살표로 해당 지점의 수익을 확인합니다.</p>
            </div>
            <Link href="/daangn">전용 보기</Link>
          </div>
          <SparkArea points={profitSeries} />
      </section>

      <section className="split-2">
        <article className="panel">
          <div className="dash-head">
            <h3>이번 달 생활비</h3>
            <Link href="/cash">내역</Link>
          </div>
          <DonutChart items={livingTags.map((t) => ({ label: t.tag_name, value: t.amount }))} total={w.living} />
        </article>
        <article className="panel">
          <div className="dash-head">
            <h3>이번 달 잘 팔린 태그</h3>
            <Link href="/daangn">당근</Link>
          </div>
          {daangn.by_tag_month.length === 0 ? (
            <p className="empty-note">이번 달 당근 판매가 없습니다.</p>
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>상품</th>
                    <th className="num">건</th>
                    <th className="num">수익금</th>
                    <th className="num">마진</th>
                  </tr>
                </thead>
                <tbody>
                  {daangn.by_tag_month.slice(0, 5).map((t) => (
                    <tr key={t.tag_id ?? "none"}>
                      <td>{t.tag_name}</td>
                      <td className="num">{t.units}</td>
                      <td className={`num ${t.profit < 0 ? "neg" : "pos"}`}>{formatWon(t.profit)}</td>
                      <td className="num">{formatPct(t.margin_pct)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </article>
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
            <table className="data-table responsive-table recent-table">
              <thead>
                <tr>
                  <th>제목</th>
                  <th>태그</th>
                  <th>상태</th>
                  <th>매수일</th>
                  <th className="num">원가</th>
                  <th className="num">순수익</th>
                </tr>
              </thead>
              <tbody>
                {w.recent.map((d) => (
                  <tr key={d.id}>
                    <td className="deal-title-cell" data-label="상품">
                      <Link href={`/deals/${d.id}`}>{d.title}</Link>
                    </td>
                    <td data-label="태그">{d.product_tag ? <span className="pill">{d.product_tag}</span> : "—"}</td>
                    <td data-label="상태">
                      <span className={`pill pill-${d.status}`}>{STATUS_LABEL[d.status]}</span>
                    </td>
                    <td data-label="매입일">{d.purchased_at ?? "—"}</td>
                    <td className="num" data-label="원가">{formatWon(d.cost_basis)}</td>
                    <td data-label="순수익" className={`num ${d.realized_profit != null && d.realized_profit < 0 ? "neg" : ""}`}>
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
