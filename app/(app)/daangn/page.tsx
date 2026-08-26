import Link from "next/link";
import { SalesAnalysisSurface } from "@/app/components/sales-analysis-surface";
import {
  queryDaangnDashboard,
  queryDaangnPerformanceSeries,
} from "@/lib/analytics";
import { formatWon } from "@/lib/money";
import { todayKst } from "@/lib/ym";

export const dynamic = "force-dynamic";

export default async function DaangnPage() {
  const { date } = todayKst();
  const [dash, weekPerformance, monthPerformance, yearPerformance] = await Promise.all([
    queryDaangnDashboard(date),
    queryDaangnPerformanceSeries(date, "day"),
    queryDaangnPerformanceSeries(date, "week"),
    queryDaangnPerformanceSeries(date, "month"),
  ]);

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

      <SalesAnalysisSurface
        data={{
          week: { metric: dash.week, rows: dash.by_tag_week, performance: weekPerformance },
          month: { metric: dash.month, rows: dash.by_tag_month, performance: monthPerformance },
          year: { metric: dash.year, rows: dash.by_tag_year, performance: yearPerformance },
        }}
      />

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
