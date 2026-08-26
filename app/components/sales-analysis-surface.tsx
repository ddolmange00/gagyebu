"use client";

import { useState } from "react";
import { SparkArea } from "@/app/components/spark-chart";
import type { PerformancePoint, TagPerf } from "@/lib/analytics";
import { formatPct, formatPctWhole, formatWon } from "@/lib/money";

export type AnalysisPeriod = "week" | "month" | "year";

type PeriodData = {
  metric: { units: number; revenue: number; profit: number };
  performance: PerformancePoint[];
  rows: TagPerf[];
};

const PERIODS: ReadonlyArray<{ value: AnalysisPeriod; label: string }> = [
  { value: "week", label: "이번 주" },
  { value: "month", label: "이번 달" },
  { value: "year", label: "올해" },
];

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
          {ranked.map((tag) => (
            <tr key={tag.tag_id ?? "none"}>
              <td className="deal-title-cell" data-label="상품">{tag.tag_name}</td>
              <td className="num" data-label="판매">{tag.units}건</td>
              <td className="num" data-label="매출">{formatWon(tag.revenue)}</td>
              <td className={`num ${tag.profit < 0 ? "neg" : "pos"}`} data-label="순수익">{formatWon(tag.profit)}</td>
              <td className="num" data-label="마진">{wholePct ? formatPctWhole(tag.margin_pct) : formatPct(tag.margin_pct)}</td>
              <td className="num" data-label="평균 보유">{tag.hold_days_avg == null ? "—" : `${Math.round(tag.hold_days_avg)}일`}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function SalesAnalysisSurface({ data }: { data: Record<AnalysisPeriod, PeriodData> }) {
  const [period, setPeriod] = useState<AnalysisPeriod>("month");
  const selected = data[period];
  const periodLabel = PERIODS.find((item) => item.value === period)!.label;
  const margin = selected.metric.revenue === 0
    ? null
    : (selected.metric.profit / selected.metric.revenue) * 100;

  return (
    <section className="analysis-surface">
      <div className="analysis-head">
        <div>
          <p className="section-kicker">판매완료일 기준</p>
          <h3>{periodLabel} 성과</h3>
        </div>
        <div className="period-tabs" role="group" aria-label="분석 기간">
          {PERIODS.map((item) => (
            <button
              key={item.value}
              type="button"
              className={period === item.value ? "on" : undefined}
              aria-pressed={period === item.value}
              onClick={() => setPeriod(item.value)}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      <div className="period-summary" aria-label={`${periodLabel} 판매 요약`}>
        <div><span>판매</span><strong>{selected.metric.units}건</strong></div>
        <div><span>매출</span><strong>{formatWon(selected.metric.revenue)}</strong></div>
        <div><span>수익금</span><strong className={selected.metric.profit < 0 ? "neg" : "pos"}>{formatWon(selected.metric.profit)}</strong></div>
        <div><span>마진</span><strong>{formatPct(margin)}</strong></div>
      </div>

      <div className="analysis-grid">
        <article className="analysis-chart">
          <div className="dash-head">
            <h4>수익 흐름</h4>
            <span>판매상품 원가 대비</span>
          </div>
          <SparkArea
            points={selected.performance.map((point) => ({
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
          <TagTable
            rows={selected.rows}
            empty={`${periodLabel} 판매가 없습니다.`}
            wholePct={period === "week"}
          />
        </article>
      </div>
    </section>
  );
}
