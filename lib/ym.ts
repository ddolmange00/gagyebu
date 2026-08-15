export type KstToday = { date: `${number}-${number}-${number}`; ym: `${number}-${number}` };

const YM_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

export function todayKst(now: Date = new Date()): KstToday {
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const date = fmt.format(now) as KstToday["date"];
  return { date, ym: date.slice(0, 7) as KstToday["ym"] };
}

export function isYm(v: unknown): v is string {
  return typeof v === "string" && YM_RE.test(v);
}

export function addMonthsYm(ym: string, delta: number): string {
  if (!isYm(ym)) throw new Error("invalid ym");
  const year = Number(ym.slice(0, 4));
  const month = Number(ym.slice(5, 7));
  const idx = year * 12 + (month - 1) + delta;
  const y = Math.floor(idx / 12);
  const m = (idx % 12) + 1;
  return `${y}-${String(m).padStart(2, "0")}`;
}

/** Calendar month of start_ym + i, due_day 1–28 (no Feb overflow). */
export function installmentBookedAt(startYm: string, dueDay: number, i: number): string {
  const ym = addMonthsYm(startYm, i);
  return `${ym}-${String(dueDay).padStart(2, "0")}`;
}
