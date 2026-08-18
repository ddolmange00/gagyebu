import Link from "next/link";
import { SparkArea } from "@/app/components/spark-chart";
import {
  queryDaangnChangeRates,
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

export default async function DaangnPage() {
  const { date } = todayKst();
  const [dash, change, performance] = await Promise.all([
    queryDaangnDashboard(date),
    queryDaangnChangeRates(date),
    queryDaangnPerformanceSeries(date, "week"),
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

      <section className="widget-grid">
        <article className="widget">
          <p className="label">이번 주</p>
          <p className={`amount ${dash.week.profit < 0 ? "neg" : "pos"}`}>{formatWon(dash.week.profit)}</p>
          <p className="hint">
            {dash.week.units}건 · 전주 {formatPctWhole(change.week.pct)}
          </p>
        </article>
        <article className="widget">
          <p className="label">이번 달</p>
          <p className={`amount ${dash.month.profit < 0 ? "neg" : "pos"}`}>{formatWon(dash.month.profit)}</p>
          <p className="hint">
            {dash.month.units}건 · 매출 {formatWon(dash.month.revenue)}
          </p>
        </article>
        <article className="widget">
          <p className="label">올해</p>
          <p className={`amount ${dash.year.profit < 0 ? "neg" : "pos"}`}>{formatWon(dash.year.profit)}</p>
          <p className="hint">
            {dash.year.units}건 · 건당 {dash.avg_profit == null ? "—" : formatWon(dash.avg_profit)}
          </p>
        </article>
        <article className="widget">
          <p className="label">올해 승률</p>
          <p className="amount">{dash.win_rate == null ? "—" : `${(dash.win_rate * 100).toFixed(0)}%`}</p>
          <p className="hint">판매완료 ÷ (판매완료 + 손실)</p>
        </article>
      </section>

      <section className="split-2">
        <article className="panel">
          <h3>주차별 PnL</h3>
          <p className="chart-sub">판매완료일 기준 순수익 · 최근 구간부터 표시</p>
          <SparkArea
            points={performance.map((point) => ({
              key: point.key,
              label: point.label,
              value: point.pnl,
            }))}
          />
        </article>
        <article className="panel">
          <h3>주차별 수익률</h3>
          <p className="chart-sub">순수익 ÷ 판매상품 원가 · 정수 퍼센트</p>
          <SparkArea
            points={performance.map((point) => ({
              key: point.key,
              label: point.label,
              value: point.return_pct,
            }))}
            tone="ink"
            unit="percent"
          />
        </article>
      </section>

      <section className="panel">
        <h3>이번 주 · 태그별</h3>
        <TagTable rows={dash.by_tag_week} empty="이번 주 판매가 없습니다." wholePct />
      </section>
      <section className="panel">
        <h3>이번 달 · 태그별</h3>
        <TagTable rows={dash.by_tag_month} empty="이번 달 판매가 없습니다." />
      </section>
      <section className="panel">
        <h3>올해 · 태그별</h3>
        <TagTable rows={dash.by_tag_year} empty="올해 판매가 없습니다." />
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
