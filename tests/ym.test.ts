import { describe, expect, it } from "vitest";
import { todayKst } from "../lib/ym";

describe("todayKst", () => {
  it("treats 2026-08-14T15:30:00Z as 2026-08-15 KST, not UTC toISOString", () => {
    const now = new Date("2026-08-14T15:30:00Z");
    const kst = todayKst(now);
    expect(now.toISOString().slice(0, 10)).toBe("2026-08-14");
    expect(kst.date).toBe("2026-08-15");
    expect(kst.ym).toBe("2026-08");
    expect(kst.date).not.toBe(now.toISOString().slice(0, 10));
  });

  it("stays on the previous KST day just before midnight", () => {
    const now = new Date("2026-08-14T14:59:59.999Z");
    const kst = todayKst(now);
    expect(kst.date).toBe("2026-08-14");
    expect(kst.ym).toBe("2026-08");
  });

  it("rolls the KST date at Asia/Seoul midnight", () => {
    const now = new Date("2026-08-14T15:00:00.000Z");
    const kst = todayKst(now);
    expect(kst.date).toBe("2026-08-15");
    expect(kst.ym).toBe("2026-08");
  });

  it("does not take year-month from UTC toISOString at month boundary", () => {
    const now = new Date("2026-08-31T15:00:00.000Z");
    const kst = todayKst(now);
    expect(now.toISOString().slice(0, 10)).toBe("2026-08-31");
    expect(now.toISOString().slice(0, 7)).toBe("2026-08");
    expect(kst.date).toBe("2026-09-01");
    expect(kst.ym).toBe("2026-09");
    expect(kst.ym).not.toBe(now.toISOString().slice(0, 7));
  });
});
