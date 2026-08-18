import { describe, expect, it } from "vitest";
import { chartTickAnchor } from "../app/components/spark-chart";

describe("chartTickAnchor", () => {
  it("keeps the first and last labels inside the SVG bounds", () => {
    expect(chartTickAnchor(0, 3)).toBe("start");
    expect(chartTickAnchor(1, 3)).toBe("middle");
    expect(chartTickAnchor(2, 3)).toBe("end");
  });

  it("keeps a single label visible from the left edge", () => {
    expect(chartTickAnchor(0, 1)).toBe("start");
  });
});
