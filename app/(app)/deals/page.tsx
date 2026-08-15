import Link from "next/link";
import { ACCOUNT_LABEL, CHANNEL_LABEL, queryDeals, STATUS_LABEL } from "@/lib/deals-view";
import { formatWon } from "@/lib/money";

export const dynamic = "force-dynamic";

export default async function DealsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; ym?: string; q?: string; error?: string }>;
}) {
  const sp = await searchParams;
  const status = sp.status || undefined;
  const ym = sp.ym && /^\d{4}-\d{2}$/.test(sp.ym) ? sp.ym : undefined;
  const q = sp.q?.trim() || undefined;
  const { deals, totals } = await queryDeals({ status, ym, q });

  return (
    <main>
      <div className="dash-head">
        <h2>딜</h2>
        <Link className="primary-btn" href="/deals/new">
          매수 등록
        </Link>
      </div>
      {sp.error ? <p className="err">{sp.error}</p> : null}

      <form className="filter-bar" method="get" action="/deals">
        <label>
          상태
          <select name="status" defaultValue={status ?? ""}>
            <option value="">전체</option>
            <option value="purchased">보유</option>
            <option value="listed">판매중</option>
            <option value="sold">판매완료</option>
            <option value="lost">손실</option>
            <option value="cancelled">취소</option>
          </select>
        </label>
        <label>
          연월
          <input name="ym" type="month" defaultValue={ym ?? ""} />
        </label>
        <label>
          검색
          <input name="q" type="search" defaultValue={q ?? ""} placeholder="제목" />
        </label>
        <button className="ghost-btn" type="submit">
          필터
        </button>
      </form>

      <p className="empty-note">
        {totals.count}건 · 재고 원가 {formatWon(totals.inventory_cost)} · 실현{" "}
        {formatWon(totals.realized_pnl)}
      </p>

      {deals.length === 0 ? (
        <p className="empty-note">딜이 없습니다. 매수를 등록하세요.</p>
      ) : (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>제목</th>
                <th>상태</th>
                <th>채널</th>
                <th>매수일</th>
                <th className="num">원가</th>
                <th className="num">매가</th>
                <th className="num">손익</th>
                <th>결제</th>
              </tr>
            </thead>
            <tbody>
              {deals.map((d) => (
                <tr key={d.id}>
                  <td>
                    <Link href={`/deals/${d.id}`}>{d.title}</Link>
                  </td>
                  <td>
                    <span className={`pill pill-${d.status}`}>{STATUS_LABEL[d.status]}</span>
                  </td>
                  <td>{CHANNEL_LABEL[d.source_channel] ?? d.source_channel}</td>
                  <td>{d.purchased_at ?? "—"}</td>
                  <td className="num">{formatWon(d.cost_basis)}</td>
                  <td className="num">{d.status === "sold" ? formatWon(d.sell_price) : "—"}</td>
                  <td className={`num ${profitClass(d.realized_profit)}`}>
                    {d.realized_profit == null ? "—" : formatWon(d.realized_profit)}
                  </td>
                  <td>
                    {d.payment_method ? (ACCOUNT_LABEL[d.payment_method] ?? d.payment_method) : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </main>
  );
}

function profitClass(n: number | null): string {
  if (n == null) return "";
  if (n > 0) return "pos";
  if (n < 0) return "neg";
  return "";
}
