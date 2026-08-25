"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { formatPctWhole, formatWon } from "@/lib/money";

export type ChartSeries = {
  key: string;
  label: string;
  value: number;
};

export type DonutItem = {
  label: string;
  value: number;
};

const CHART_BASE_WIDTH = 640;
const CHART_POINT_WIDTH = 84;
const DONUT_COLORS = ["#ff6f3d", "#293241", "#e9a23b", "#7f8f52", "#d96c8b"];

export function chartPlotWidth(pointCount: number): number {
  if (pointCount <= 7) return CHART_BASE_WIDTH;
  return Math.max(CHART_BASE_WIDTH, pointCount * CHART_POINT_WIDTH);
}

export function chartTickAnchor(index: number, total: number): "start" | "middle" | "end" {
  if (total <= 1) return "middle";
  if (index === 0) return "start";
  if (index === total - 1) return "end";
  return "middle";
}

export function nearestChartPointIndex(x: number, firstX: number, step: number, total: number): number {
  if (total <= 1 || step <= 0) return 0;
  return Math.max(0, Math.min(total - 1, Math.round((x - firstX) / step)));
}

export function groupDonutItems(items: DonutItem[], maxSlices = 5): DonutItem[] {
  const sorted = items.filter((item) => item.value > 0).sort((a, b) => b.value - a.value);
  if (sorted.length <= maxSlices) return sorted;
  const visible = sorted.slice(0, maxSlices - 1);
  const other = sorted.slice(maxSlices - 1).reduce((sum, item) => sum + item.value, 0);
  return [...visible, { label: "기타", value: other }];
}

export function SparkArea({
  points,
  height = 168,
  tone = "accent",
  unit = "won",
}: {
  points: ChartSeries[];
  height?: number;
  tone?: "accent" | "ink";
  unit?: "won" | "percent";
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const w = chartPlotWidth(points.length);
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const [viewport, setViewport] = useState({ left: 0, width: CHART_BASE_WIDTH });

  useEffect(() => {
    const el = scrollRef.current;
    if (el) {
      el.scrollLeft = el.scrollWidth - el.clientWidth;
      setViewport({ left: el.scrollLeft, width: el.clientWidth });
    }
  }, [points.length, w]);

  useEffect(() => setActiveIndex(null), [points]);

  useEffect(() => {
    const dismissSelection = (event: globalThis.PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setActiveIndex(null);
    };
    document.addEventListener("pointerdown", dismissSelection);
    return () => document.removeEventListener("pointerdown", dismissSelection);
  }, []);

  if (points.length === 0) {
    return <p className="empty-note">아직 그릴 값이 없습니다.</p>;
  }

  const scrollable = points.length > 7;
  const pad = { t: 18, r: 16, b: 28, l: 8 };
  const innerW = w - pad.l - pad.r;
  const innerH = height - pad.t - pad.b;
  const vals = points.map((p) => p.value);
  const min = Math.min(0, ...vals);
  const max = Math.max(0, ...vals);
  const span = max - min || 1;
  const step = points.length === 1 ? 0 : innerW / (points.length - 1);

  const xy = points.map((p, i) => {
    const x = pad.l + (points.length === 1 ? innerW / 2 : i * step);
    const y = pad.t + innerH - ((p.value - min) / span) * innerH;
    return { ...p, x, y };
  });

  const zeroY = pad.t + innerH - ((0 - min) / span) * innerH;
  const line = xy.map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
  const area = `${line} L${xy[xy.length - 1]!.x.toFixed(1)},${zeroY.toFixed(1)} L${xy[0]!.x.toFixed(1)},${zeroY.toFixed(1)} Z`;
  const fallbackIndex = xy.length - 1;
  const selectedIndex = activeIndex ?? fallbackIndex;
  const selected = xy[Math.min(selectedIndex, fallbackIndex)]!;
  const stroke = tone === "accent" ? "var(--accent)" : "var(--ink)";

  const ticks = scrollable
    ? xy
    : xy.filter((_, i) => i === 0 || i === xy.length - 1 || i === Math.floor(xy.length / 2));

  const selectedValue = unit === "percent" ? formatPctWhole(selected.value) : formatWon(selected.value);
  const tooltipWidth = 138;
  const visibleLeft = Math.max(0, viewport.left);
  const visibleRight = Math.min(w, visibleLeft + viewport.width);
  const tooltipX = Math.max(
    visibleLeft + 4,
    Math.min(visibleRight - tooltipWidth - 4, selected.x - tooltipWidth / 2),
  );
  const tooltipY = Math.max(4, selected.y - 48);

  function selectFromPointer(event: PointerEvent<SVGSVGElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    const x = ((event.clientX - rect.left) / rect.width) * w;
    setActiveIndex(nearestChartPointIndex(x, xy[0]!.x, step, xy.length));
  }

  function handleKeyDown(event: KeyboardEvent<SVGSVGElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      setActiveIndex(null);
      return;
    }
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight" && event.key !== "Home" && event.key !== "End") {
      return;
    }
    event.preventDefault();
    if (event.key === "Home") setActiveIndex(0);
    else if (event.key === "End") setActiveIndex(xy.length - 1);
    else setActiveIndex((index) => {
      const current = index ?? fallbackIndex;
      return Math.max(0, Math.min(xy.length - 1, current + (event.key === "ArrowLeft" ? -1 : 1)));
    });
  }

  return (
    <div className="chart-wrap" ref={rootRef}>
      {scrollable ? <p className="chart-scroll-hint">최근 구간 · 좌우로 밀어 과거 보기</p> : null}
      <div
        className="chart-scroll"
        ref={scrollRef}
        tabIndex={scrollable ? 0 : undefined}
        onScroll={(event) => setViewport({ left: event.currentTarget.scrollLeft, width: event.currentTarget.clientWidth })}
      >
        <svg
          className="spark"
          style={{ width: `${w}px` }}
          viewBox={`0 0 ${w} ${height}`}
          role="group"
          tabIndex={0}
          aria-label={`추이 그래프. ${activeIndex == null ? "선택 없음" : `선택 ${selected.label}, ${selectedValue}`}. 좌우 화살표로 값을 확인하고 Escape로 선택을 해제할 수 있습니다.`}
          onPointerDown={(event) => {
            event.currentTarget.setPointerCapture(event.pointerId);
            selectFromPointer(event);
          }}
          onPointerMove={(event) => {
            if (event.currentTarget.hasPointerCapture(event.pointerId)) selectFromPointer(event);
          }}
          onPointerUp={(event) => event.currentTarget.releasePointerCapture(event.pointerId)}
          onPointerCancel={(event) => {
            if (event.currentTarget.hasPointerCapture(event.pointerId)) {
              event.currentTarget.releasePointerCapture(event.pointerId);
            }
          }}
          onKeyDown={handleKeyDown}
        >
          <line
            x1={pad.l}
            x2={w - pad.r}
            y1={zeroY}
            y2={zeroY}
            className="chart-zero"
          />
          <path d={area} className={`chart-fill chart-fill-${tone}`} />
          <path d={line} className="chart-line" stroke={stroke} />
          {activeIndex != null ? (
            <>
              <line className="chart-crosshair" x1={selected.x} x2={selected.x} y1={pad.t} y2={zeroY} />
              <circle className="chart-selected-halo" cx={selected.x} cy={selected.y} r="8" />
              <circle cx={selected.x} cy={selected.y} r="4.5" fill={stroke} />
              <g className="chart-tooltip" aria-hidden="true">
                <rect x={tooltipX} y={tooltipY} width={tooltipWidth} height="38" rx="8" />
                <text x={tooltipX + 10} y={tooltipY + 15}>
                  <tspan>{selected.label}</tspan>
                  <tspan x={tooltipX + 10} dy="15" className="chart-tooltip-value">{selectedValue}</tspan>
                </text>
              </g>
            </>
          ) : null}
          {ticks.map((t, index) => (
            <text
              key={t.key}
              x={t.x}
              y={height - 8}
              className="chart-tick"
              textAnchor={chartTickAnchor(index, ticks.length)}
            >
              {t.label}
            </text>
          ))}
        </svg>
      </div>
      <p className="chart-last">
        {activeIndex == null ? "최근" : "선택"} {selected.label} · {selectedValue}
      </p>
    </div>
  );
}

export function DonutChart({ items, total }: { items: DonutItem[]; total: number }) {
  const slices = groupDonutItems(items);
  if (slices.length === 0 || total <= 0) {
    return <p className="empty-note">아직 나눌 생활비가 없습니다.</p>;
  }

  let offset = 0;
  const segments = slices.map((item, index) => {
    const pct = Math.max(0, Math.min(100, (item.value / total) * 100));
    const segment = { ...item, pct, offset, color: DONUT_COLORS[index]! };
    offset += pct;
    return segment;
  });
  const label = segments.map((item) => `${item.label} ${Math.round(item.pct)}%`).join(", ");

  return (
    <div className="donut-layout">
      <svg className="donut" viewBox="0 0 120 120" role="img" aria-label={`생활비 구성: ${label}`}>
        <circle className="donut-track" cx="60" cy="60" r="42" pathLength="100" />
        {segments.map((item) => (
          <circle
            key={item.label}
            className="donut-segment"
            cx="60"
            cy="60"
            r="42"
            pathLength="100"
            stroke={item.color}
            strokeDasharray={`${item.pct} ${100 - item.pct}`}
            strokeDashoffset={-item.offset}
          />
        ))}
        <text className="donut-center-label" x="60" y="56" textAnchor="middle">총 지출</text>
        <text className="donut-center-value" x="60" y="69" textAnchor="middle">{formatWon(total)}</text>
      </svg>
      <ul className="donut-legend">
        {segments.map((item) => (
          <li key={item.label}>
            <span className="donut-swatch" style={{ background: item.color }} />
            <span className="donut-name">{item.label}</span>
            <strong>{Math.round(item.pct)}%</strong>
            <span className="num">{formatWon(item.value)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function BudgetBar({ spent, limit }: { spent: number; limit: number | null }) {
  if (limit == null) return <p className="hint">한도 없음</p>;
  const pct = limit === 0 ? 100 : Math.min(100, (spent / limit) * 100);
  const over = spent > limit;
  return (
    <div className="budget-bar">
      <div className="bar-track">
        <div className={over ? "bar-fill bar-over" : "bar-fill"} style={{ width: `${pct}%` }} />
      </div>
      <p className="hint">
        {over
          ? `초과 ${formatWon(spent - limit)}`
          : `잔여 ${formatWon(limit - spent)} · ${pct.toFixed(0)}%`}
      </p>
    </div>
  );
}
