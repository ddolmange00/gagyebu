import Link from "next/link";
import { BudgetBar, DonutChart, SparkArea } from "@/app/components/spark-chart";
import {
  queryAssetSeries,
  queryDaangnChangeRates,
  queryDaangnDashboard,
  queryDaangnProfitSeries,
  queryLivingByTag,
  queryMonthCompare,
  isGrain,
  type Grain,
} from "@/lib/analytics";
import { queryDashboardWidgets, STATUS_LABEL } from "@/lib/deals-view";
import { formatPct, formatPctWhole, formatWon } from "@/lib/money";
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
  const [w, change, asset, profitSeries, livingTags, compare, daangn] = await Promise.all([
    queryDashboardWidgets(ym),
    queryDaangnChangeRates(date),
    queryAssetSeries(date, grain),
    queryDaangnProfitSeries(date, grain === "month" ? "month" : grain),
    queryLivingByTag(ym),
    queryMonthCompare(ym),
    queryDaangnDashboard(date),
  ]);

  const remaining = w.living_limit == null ? null : w.living_limit - w.living;
  const livingHint =
    w.living_limit == null
      ? "한도 없음"
      : remaining != null && remaining >= 0
        ? `한도 ${formatWon(w.living_limit)}`
        : `한도 ${formatWon(w.living_limit)} · 초과`;

  const widgets = [
    {
      label: "이번 달 순수익",
      hint: `전월 대비 ${formatPct(compare.realized.pct)}`,
      value: w.realized_pnl,
      featured: true,
    },
    { label: "보유 재고", hint: "현재 보유 상품 원가", value: w.inventory_cost },
    {
      label: "판매 입금",
      hint: `전월 대비 ${formatPct(compare.daangn_inflow.pct)}`,
      value: w.daangn_inflow,
    },
    { label: "토스 체크 지출", hint: "이번 달 확정 지출", value: w.toss_outflow },
    { label: "생활비", hint: livingHint, value: w.living },
    { label: "할부 예정", hint: "이번 달 결제 예정", value: w.installment_due, href: "/installments" },
  ] as const;

  const grainHref = (g: Grain) => (g === "day" ? "/" : `/?grain=${g}`);

  return (
    <main>
      <div className="page-head">
        <div>
          <p className="eyebrow">{ym} 사업 현황</p>
          <h2>대시보드</h2>
          <p className="page-sub">전체 자산 {formatWon(asset.latest.total)} · 매입과 판매 흐름을 한눈에 봅니다.</p>
        </div>
        <div className="form-actions">
          <Link className="ghost-btn" href="/cash">
            내역
          </Link>
          <Link className="primary-btn" href="/deals/new">
            + 매입 등록
          </Link>
        </div>
      </div>

      <nav className="workflow-strip" aria-label="빠른 업무">
        <Link href="/deals/new"><span>1</span><strong>매입 등록</strong><small>상품과 원가 입력</small></Link>
        <Link href="/deals?status=listed"><span>2</span><strong>판매 관리</strong><small>판매중 상품 확인</small></Link>
        <Link href="/deals?status=sold&date_basis=sold"><span>3</span><strong>정산 확인</strong><small>판매일 기준 수익</small></Link>
      </nav>

      <section className="widget-grid">
        {widgets.map((item) => (
          <article className={`widget ${"featured" in item && item.featured ? "widget-featured" : ""}`} key={item.label}>
            <p className="label">
              {"href" in item && item.href ? <Link href={item.href}>{item.label}</Link> : item.label}
            </p>
            <p className={`amount ${item.value < 0 ? "neg" : ""}`}>{formatWon(item.value)}</p>
            <p className="hint">{item.hint}</p>
            {item.label === "생활비" ? (
              <BudgetBar spent={w.living} limit={w.living_limit} />
            ) : null}
          </article>
        ))}
      </section>

      <section className="split-2">
        <article className="panel">
          <div className="dash-head">
            <h3>당근 수익 변화</h3>
            <Link href="/daangn">전용 보기</Link>
          </div>
          <div className="widget-grid">
            <div>
              <p className="label">오늘 vs 어제</p>
              <p className={`amount ${change.day.current < 0 ? "neg" : "pos"}`}>
                {formatWon(change.day.current)}
              </p>
              <p className={`hint delta ${change.day.delta < 0 ? "neg" : "pos"}`}>
                {formatPct(change.day.pct)} · 어제 {formatWon(change.day.previous)}
              </p>
            </div>
            <div>
              <p className="label">이번 주 vs 지난 주</p>
              <p className={`amount ${change.week.current < 0 ? "neg" : "pos"}`}>
                {formatWon(change.week.current)}
              </p>
              <p className={`hint delta ${change.week.delta < 0 ? "neg" : "pos"}`}>
                {formatPctWhole(change.week.pct)} · 지난 주 {formatWon(change.week.previous)}
              </p>
            </div>
          </div>
          <SparkArea points={profitSeries} />
        </article>

        <article className="panel">
          <div className="dash-head">
            <h3>전체 자산</h3>
            <div className="seg">
              <Link className={grain === "day" ? "on" : undefined} href={grainHref("day")}>
                일
              </Link>
              <Link className={grain === "week" ? "on" : undefined} href={grainHref("week")}>
                주
              </Link>
              <Link className={grain === "month" ? "on" : undefined} href={grainHref("month")}>
                월
              </Link>
            </div>
          </div>
          <p className="hint">
            현금 {formatWon(asset.latest.cash)} + 재고 {formatWon(asset.latest.inventory)}
          </p>
          <SparkArea points={asset.points.map((p) => ({ key: p.key, label: p.label, value: p.total }))} tone="ink" />
          {asset.opening.amount === 0 ? (
            <p className="note-callout">
              기초 현금을 <Link href="/settings">설정</Link>에 넣으면 절대 자산이 맞습니다. 지금은
              적어 둔 내역 합 + 재고 원가입니다.
            </p>
          ) : null}
        </article>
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
