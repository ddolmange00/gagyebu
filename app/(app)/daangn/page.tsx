import Link from "next/link";
import { SparkArea } from "@/app/components/spark-chart";
import {
  queryDaangnDashboard,
  queryDaangnPerformanceSeries,
  type TagPerf,
} from "@/lib/analytics";
import { formatPct, formatPctWhole, formatWon } from "@/lib/money";
import { todayKst } from "@/lib/ym";

export const dynamic = "force-dynamic";

function TagTable({ rows, empty, wholePct = false }: { rows: TagPerf[]; empty: string; wholePct?: boolean }) {
  if (rows.length === 0) return <p className="empty-note">{empty}</p>;
  const ranked = [...rows].sort((a, b) => {
    const am = a.margin_pct ?? -Infinity;
    const bm = b.margin_pct ?? -Infinity;
    return bm - am;
  });
  return (
    <div className="table-wrap">
      <table className="data-table responsive-table analysis-table">
        <thead>
          <tr>
            <th>상품 태그</th>
            <th className="num">판매</th>
            <th className="num">매출</th>
            <th className="num">수익금</th>
            <th className="num">마진</th>
            <th className="num">평균 보유</th>
          </tr>
        </thead>
        <tbody>
          {ranked.map((t) => (
            <tr key={t.tag_id ?? "none"}>
              <td className="deal-title-cell" data-label="상품">{t.tag_name}</td>
              <td className="num" data-label="판매">{t.units}건</td>
              <td className="num" data-label="매출">{formatWon(t.revenue)}</td>
              <td className={`num ${t.profit < 0 ? "neg" : "pos"}`} data-label="순수익">{formatWon(t.profit)}</td>
              <td className="num" data-label="마진">{wholePct ? formatPctWhole(t.margin_pct) : formatPct(t.margin_pct)}</td>
              <td className="num" data-label="평균 보유">{t.hold_days_avg == null ? "—" : `${Math.round(t.hold_days_avg)}일`}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

type AnalysisPeriod = "week" | "month" | "year";

function isAnalysisPeriod(value: string | undefined): value is AnalysisPeriod {
  return value === "week" || value === "month" || value === "year";
}

export default async function DaangnPage({
  searchParams,
}: {
  searchParams: Promise<{ period?: string }>;
}) {
  const sp = await searchParams;
  const period: AnalysisPeriod = isAnalysisPeriod(sp.period) ? sp.period : "month";
  const { date } = todayKst();
  const grain = period === "week" ? "day" : period === "month" ? "week" : "month";
  const [dash, performance] = await Promise.all([
    queryDaangnDashboard(date),
    queryDaangnPerformanceSeries(date, grain),
  ]);
  const metric = dash[period];
  const rows = period === "week" ? dash.by_tag_week : period === "month" ? dash.by_tag_month : dash.by_tag_year;
  const periodLabel = period === "week" ? "이번 주" : period === "month" ? "이번 달" : "올해";
  const margin = metric.revenue === 0 ? null : (metric.profit / metric.revenue) * 100;
  const periodHref = (value: AnalysisPeriod) => (value === "month" ? "/daangn" : `/daangn?period=${value}`);

  return (
    <main>
      <div className="page-head">
        <div>
          <p className="eyebrow">판매완료일 기준</p>
          <h2>판매 분석</h2>
          <p className="page-sub">언제 무엇을 팔아 얼마를 남겼는지 비교합니다. 마진은 순수익 ÷ 매출입니다.</p>
        </div>
        <div className="form-actions">
          <Link className="ghost-btn" href="/settings?tab=product">
            상품 태그
          </Link>
          <Link className="primary-btn" href="/deals/new">
            매수 등록
          </Link>
        </div>
      </div>

      <section className="analysis-surface">
        <div className="analysis-head">
          <div>
            <p className="section-kicker">판매완료일 기준</p>
            <h3>{periodLabel} 성과</h3>
          </div>
          <nav className="period-tabs" aria-label="분석 기간">
            {(["week", "month", "year"] as const).map((value) => (
              <Link
                key={value}
                href={periodHref(value)}
                className={period === value ? "on" : undefined}
                aria-current={period === value ? "page" : undefined}
              >
                {value === "week" ? "이번 주" : value === "month" ? "이번 달" : "올해"}
              </Link>
            ))}
          </nav>
        </div>

        <div className="period-summary" aria-label={`${periodLabel} 판매 요약`}>
          <div><span>판매</span><strong>{metric.units}건</strong></div>
          <div><span>매출</span><strong>{formatWon(metric.revenue)}</strong></div>
          <div><span>수익금</span><strong className={metric.profit < 0 ? "neg" : "pos"}>{formatWon(metric.profit)}</strong></div>
          <div><span>마진</span><strong>{formatPct(margin)}</strong></div>
        </div>

        <div className="analysis-grid">
          <article className="analysis-chart">
            <div className="dash-head">
              <h4>수익 흐름</h4>
              <span>판매상품 원가 대비</span>
            </div>
            <SparkArea
              points={performance.map((point) => ({
                key: point.key,
                label: point.label,
                value: point.pnl,
              }))}
            />
          </article>
          <article className="analysis-tags">
            <div className="dash-head">
              <h4>태그별 성과</h4>
              <span>마진 높은 순</span>
            </div>
            <TagTable rows={rows} empty={`${periodLabel} 판매가 없습니다.`} wholePct={period === "week"} />
          </article>
        </div>
      </section>

      <section className="recent-block">
        <div className="dash-head">
          <h3>최근 판매</h3>
          <Link href="/deals?status=sold">딜 목록</Link>
        </div>
        {dash.recent.length === 0 ? (
          <p className="empty-note">아직 당근 판매가 없습니다.</p>
        ) : (
          <div className="table-wrap">
            <table className="data-table responsive-table recent-table">
              <thead>
                <tr>
                  <th>제목</th>
                  <th>태그</th>
                  <th>판매일</th>
                  <th className="num">매출</th>
                  <th className="num">수익금</th>
                </tr>
              </thead>
              <tbody>
                {dash.recent.map((d) => (
                  <tr key={d.id}>
                    <td className="deal-title-cell" data-label="상품">
                      <Link href={`/deals/${d.id}`}>{d.title}</Link>
                    </td>
                    <td data-label="태그">{d.tag_name ? <span className="pill">{d.tag_name}</span> : "—"}</td>
                    <td data-label="판매일">{d.sold_at}</td>
                    <td className="num" data-label="매출">{formatWon(d.revenue)}</td>
                    <td className={`num ${d.profit < 0 ? "neg" : "pos"}`} data-label="순수익">{formatWon(d.profit)}</td>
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
