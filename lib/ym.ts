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

const YMD_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

export function isYmdLoose(v: unknown): v is string {
  return typeof v === "string" && YMD_RE.test(v);
}

function utcFromYmd(ymd: string): Date {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

function ymdFromUtc(dt: Date): string {
  return dt.toISOString().slice(0, 10);
}

export function addDaysYmd(ymd: string, delta: number): string {
  const dt = utcFromYmd(ymd);
  dt.setUTCDate(dt.getUTCDate() + delta);
  return ymdFromUtc(dt);
}

/** Monday of the ISO week that contains `ymd`. */
export function startOfIsoWeek(ymd: string): string {
  const dt = utcFromYmd(ymd);
  const mon0 = (dt.getUTCDay() + 6) % 7;
  dt.setUTCDate(dt.getUTCDate() - mon0);
  return ymdFromUtc(dt);
}

export function startOfMonthYmd(ymd: string): string {
  return `${ymd.slice(0, 7)}-01`;
}

export function startOfYearYmd(ymd: string): string {
  return `${ymd.slice(0, 4)}-01-01`;
}

export function daysInclusive(from: string, to: string): string[] {
  const out: string[] = [];
  let cur = from;
  while (cur <= to) {
    out.push(cur);
    cur = addDaysYmd(cur, 1);
  }
  return out;
}

export type PeriodBounds = { start: string; next: string };

export function weekBounds(ymd: string): PeriodBounds {
  const start = startOfIsoWeek(ymd);
  return { start, next: addDaysYmd(start, 7) };
}

export function yearBounds(ymd: string): PeriodBounds {
  const year = Number(ymd.slice(0, 4));
  return { start: `${year}-01-01`, next: `${year + 1}-01-01` };
}
