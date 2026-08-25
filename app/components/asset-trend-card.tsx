"use client";

import Link from "next/link";
import { useState } from "react";
import { SparkArea } from "@/app/components/spark-chart";
import type { AssetPoint, Grain } from "@/lib/analytics";
import { formatWon } from "@/lib/money";

type AssetSeries = {
  points: AssetPoint[];
  latest: AssetPoint;
};

const RANGES: ReadonlyArray<{ id: Grain; label: string }> = [
  { id: "day", label: "일" },
  { id: "week", label: "주" },
  { id: "month", label: "월" },
];

export function AssetTrendCard({
  series,
  openingAmount,
}: {
  series: Record<Grain, AssetSeries>;
  openingAmount: number;
}) {
  const [grain, setGrain] = useState<Grain>("day");
  const asset = series[grain];
  const start = asset.points[0]?.total ?? asset.latest.total;
  const delta = asset.latest.total - start;

  return (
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
          <span className={delta < 0 ? "neg" : "pos"}>
            선택 구간 {delta >= 0 ? "+" : ""}{formatWon(delta)}
          </span>
          <div className="seg" aria-label="자산 조회 기간">
            {RANGES.map((range) => (
              <button
                key={range.id}
                className={grain === range.id ? "on" : undefined}
                type="button"
                aria-pressed={grain === range.id}
                onClick={() => setGrain(range.id)}
              >
                {range.label}
              </button>
            ))}
          </div>
        </div>
      </div>
      <SparkArea
        points={asset.points.map((point) => ({
          key: point.key,
          label: point.label,
          value: point.total,
        }))}
        tone="ink"
      />
      {openingAmount === 0 ? (
        <p className="note-callout">
          기초 현금을 <Link href="/settings">설정</Link>하면 전체 자산의 절대값이 정확해집니다.
        </p>
      ) : null}
    </section>
  );
}
