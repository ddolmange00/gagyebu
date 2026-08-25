import { describe, expect, it } from "vitest";
import {
  chartPlotWidth,
  chartTickAnchor,
  groupDonutItems,
  nearestChartPointIndex,
} from "../app/components/spark-chart";

describe("chartTickAnchor", () => {
  it("keeps the first and last labels inside the SVG bounds", () => {
    expect(chartTickAnchor(0, 3)).toBe("start");
    expect(chartTickAnchor(1, 3)).toBe("middle");
    expect(chartTickAnchor(2, 3)).toBe("end");
  });

  it("centers a single label", () => {
    expect(chartTickAnchor(0, 1)).toBe("middle");
  });
});

describe("scrollable chart sizing", () => {
  it("keeps short series compact and expands accumulated history", () => {
    expect(chartPlotWidth(7)).toBe(640);
    expect(chartPlotWidth(8)).toBeGreaterThan(640);
    expect(chartPlotWidth(26)).toBeGreaterThan(chartPlotWidth(8));
  });
});

describe("nearestChartPointIndex", () => {
  it("maps touch positions to the nearest point and clamps the edges", () => {
    expect(nearestChartPointIndex(-100, 10, 20, 5)).toBe(0);
    expect(nearestChartPointIndex(39, 10, 20, 5)).toBe(1);
    expect(nearestChartPointIndex(10_000, 10, 20, 5)).toBe(4);
  });
});

describe("groupDonutItems", () => {
  it("keeps the largest categories and combines the long tail", () => {
    const grouped = groupDonutItems([
      { label: "식비", value: 50 },
      { label: "교통", value: 20 },
      { label: "미용", value: 10 },
      { label: "쇼핑", value: 8 },
      { label: "통신", value: 7 },
      { label: "기타1", value: 3 },
    ]);
    expect(grouped).toHaveLength(5);
    expect(grouped.at(-1)).toEqual({ label: "기타", value: 10 });
  });
});
