import Link from "next/link";
import { parseInstallmentRange, queryInstallments } from "@/lib/installments-view";
import { formatWon } from "@/lib/money";
import { PostingError } from "@/lib/posting";

export const dynamic = "force-dynamic";

export default async function InstallmentsPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string; to?: string }>;
}) {
  const sp = await searchParams;
  let error: string | null = null;
  let from = sp.from ?? "";
  let to = sp.to ?? "";
  let data: Awaited<ReturnType<typeof queryInstallments>> | null = null;

  try {
    const range = parseInstallmentRange(sp.from, sp.to);
    from = range.from;
    to = range.to;
    data = await queryInstallments(range.from, range.to);
  } catch (err) {
    error = err instanceof PostingError ? err.message : "조회에 실패했습니다.";
  }

  const months = data?.by_month ?? [];
  const items = data?.items ?? [];
  const periodTotal = months.reduce((s, m) => s + m.total, 0);

  return (
    <main>
      <div className="dash-head">
        <h2>할부</h2>
        <Link className="primary-btn" href="/deals/new">
          매수 등록
        </Link>
      </div>
      {error ? <p className="err">{error}</p> : null}

      <form className="filter-bar" method="get" action="/installments">
        <label>
          시작
          <input name="from" type="month" defaultValue={from} />
        </label>
        <label>
          끝
          <input name="to" type="month" defaultValue={to} />
        </label>
        <button className="ghost-btn" type="submit">
          조회
        </button>
      </form>

      <p className="empty-note">
        {items.length}건 · 기간 고정지출 {formatWon(periodTotal)}
      </p>

      {items.length === 0 ? (
        <p className="empty-note">이 기간에 도래하는 할부가 없습니다.</p>
      ) : (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>할부</th>
                <th>카드</th>
                <th className="num">잔여</th>
                <th className="num">원금</th>
                {months.map((m) => (
                  <th className="num" key={m.ym}>
                    {m.ym}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {items.map((item) => {
                const byYm = new Map(
                  months.flatMap((m) =>
                    m.rows
                      .filter((r) => r.installment_id === item.id)
                      .map((r) => [m.ym, r] as const),
                  ),
                );
                return (
                  <tr key={item.id}>
                    <td>
                      {item.deal_id ? (
                        <Link href={`/deals/${item.deal_id}`}>{item.label}</Link>
                      ) : (
                        item.label
                      )}
                    </td>
                    <td>{item.card_label}</td>
                    <td className="num">{item.remaining_months}회</td>
                    <td className="num">{formatWon(item.principal)}</td>
                    {months.map((m) => {
                      const cell = byYm.get(m.ym);
                      return (
                        <td className={`num ${cell ? "neg" : "muted"}`} key={`${item.id}-${m.ym}`}>
                          {cell ? formatWon(cell.amount) : "—"}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
              <tr>
                <td colSpan={4}>월 합계</td>
                {months.map((m) => (
                  <td className={`num ${m.total ? "neg" : "muted"}`} key={`sum-${m.ym}`}>
                    {m.total ? formatWon(-m.total) : "—"}
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
      )}
    </main>
  );
}
