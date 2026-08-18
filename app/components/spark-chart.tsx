import { formatWon } from "@/lib/money";

export type ChartSeries = {
  key: string;
  label: string;
  value: number;
};

export function chartTickAnchor(index: number, total: number): "start" | "middle" | "end" {
  if (index === 0) return "start";
  if (index === total - 1) return "end";
  return "middle";
}

export function SparkArea({
  points,
  height = 168,
  tone = "accent",
}: {
  points: ChartSeries[];
  height?: number;
  tone?: "accent" | "ink";
}) {
  if (points.length === 0) {
    return <p className="empty-note">아직 그릴 값이 없습니다.</p>;
  }

  const w = 640;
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
  const last = xy[xy.length - 1]!;
  const stroke = tone === "accent" ? "var(--accent)" : "var(--ink)";

  const ticks = xy.filter((_, i) => i === 0 || i === xy.length - 1 || i === Math.floor(xy.length / 2));

  return (
    <div className="chart-wrap">
      <svg className="spark" viewBox={`0 0 ${w} ${height}`} role="img" aria-label="추이 그래프">
        <line
          x1={pad.l}
          x2={w - pad.r}
          y1={zeroY}
          y2={zeroY}
          className="chart-zero"
        />
        <path d={area} className={`chart-fill chart-fill-${tone}`} />
        <path d={line} className="chart-line" stroke={stroke} />
        <circle cx={last.x} cy={last.y} r="4.5" fill={stroke} />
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
      <p className="chart-last">
        마지막 {last.label} · {formatWon(last.value)}
      </p>
    </div>
  );
}

export function StackBars({
  items,
  total,
}: {
  items: Array<{ label: string; value: number }>;
  total: number;
}) {
  if (items.length === 0 || total <= 0) {
    return <p className="empty-note">아직 나눌 값이 없습니다.</p>;
  }
  return (
    <ul className="stack-list">
      {items.map((it) => {
        const pct = Math.max(0, Math.min(100, (it.value / total) * 100));
        return (
          <li key={it.label}>
            <div className="stack-head">
              <span>{it.label}</span>
              <span className="num">{formatWon(it.value)}</span>
            </div>
            <div className="bar-track">
              <div className="bar-fill" style={{ width: `${pct}%` }} />
            </div>
          </li>
        );
      })}
    </ul>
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
