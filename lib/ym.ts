export type KstToday = { date: `${number}-${number}-${number}`; ym: `${number}-${number}` };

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
