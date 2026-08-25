import Link from "next/link";
import { ConfirmSubmitButton } from "@/app/components/confirm-submit-button";
import {
  ACCOUNT_LABEL,
  CHANNEL_LABEL,
  isDealDateBasis,
  queryDeals,
  STATUS_LABEL,
  type DealDateBasis,
} from "@/lib/deals-view";
import { formatWon } from "@/lib/money";

export const dynamic = "force-dynamic";

const STATUS_TABS = [
  ["", "전체"],
  ["purchased", "보유"],
  ["listed", "판매중"],
  ["sold", "판매완료"],
  ["lost", "손실"],
] as const;

export default async function DealsPage({
  searchParams,
}: {
  searchParams: Promise<{
    status?: string;
    date_basis?: string;
    from?: string;
    to?: string;
    q?: string;
    error?: string;
  }>;
}) {
  const sp = await searchParams;
  const status = sp.status || undefined;
  const dateBasis: DealDateBasis = isDealDateBasis(sp.date_basis) ? sp.date_basis : "purchased";
  const from = isYmd(sp.from) ? sp.from : undefined;
  const to = isYmd(sp.to) ? sp.to : undefined;
  const q = sp.q?.trim() || undefined;
  const { deals, totals } = await queryDeals({ status, date_basis: dateBasis, from, to, q });

  const statusHref = (nextStatus: string) => {
    const params = new URLSearchParams();
    if (nextStatus) params.set("status", nextStatus);
    if (dateBasis !== "purchased") params.set("date_basis", dateBasis);
    if (from) params.set("from", from);
    if (to) params.set("to", to);
    if (q) params.set("q", q);
    const query = params.toString();
    return query ? `/deals?${query}` : "/deals";
  };

  return (
    <main>
      <div className="page-head">
        <div>
          <p className="eyebrow">매입부터 정산까지</p>
          <h2>매입·판매</h2>
          <p className="page-sub">상품을 매입하고 판매 상태와 실현 수익을 한 흐름에서 관리합니다.</p>
        </div>
        <Link className="primary-btn" href="/deals/new">
          + 매입 등록
        </Link>
      </div>
      {sp.error ? <p className="err">{sp.error}</p> : null}

      <nav className="status-tabs" aria-label="판매 상태">
        {STATUS_TABS.map(([value, label]) => (
          <Link key={value || "all"} className={(status ?? "") === value ? "on" : undefined} href={statusHref(value)}>
            {label}
          </Link>
        ))}
      </nav>

      <form className="filter-card" method="get" action="/deals">
        {status ? <input type="hidden" name="status" value={status} /> : null}
        <label>
          날짜 기준
          <select name="date_basis" defaultValue={dateBasis}>
            <option value="purchased">매입일</option>
            <option value="sold">판매완료일</option>
            <option value="created">앱 등록일</option>
            <option value="activity">매입일 또는 판매일</option>
          </select>
        </label>
        <label>
          시작일
          <input name="from" type="date" defaultValue={from ?? ""} />
        </label>
        <label>
          종료일
          <input name="to" type="date" defaultValue={to ?? ""} />
        </label>
        <label className="filter-search">
          상품 검색
          <input name="q" type="search" defaultValue={q ?? ""} placeholder="상품명" />
        </label>
        <div className="filter-actions">
          <Link className="text-btn" href={status ? `/deals?status=${status}` : "/deals"}>
            초기화
          </Link>
          <button className="primary-btn" type="submit">
            조회
          </button>
        </div>
      </form>

      <section className="summary-strip" aria-label="조회 결과 요약">
        <div><span>상품</span><strong>{totals.count}건</strong></div>
        <div><span>보유 재고</span><strong>{formatWon(totals.inventory_cost)}</strong></div>
        <div><span>실현 순수익</span><strong className={totals.realized_pnl < 0 ? "neg" : "pos"}>{formatWon(totals.realized_pnl)}</strong></div>
      </section>

      {deals.length === 0 ? (
        <section className="empty-state">
          <strong>조건에 맞는 상품이 없습니다.</strong>
          <p>날짜 기준이나 상태를 바꾸거나 새 매입을 등록해 보세요.</p>
        </section>
      ) : (
        <div className="table-wrap deal-table-wrap">
          <table className="data-table responsive-table deal-table">
            <thead>
              <tr>
                <th>상품</th>
                <th>상태</th>
                <th>매입일</th>
                <th>판매일</th>
                <th>채널</th>
                <th className="num">원가</th>
                <th className="num">매출</th>
                <th className="num">순수익</th>
                <th className="deal-actions-head">관리</th>
              </tr>
            </thead>
            <tbody>
              {deals.map((d) => (
                <tr key={d.id}>
                  <td className="deal-title-cell" data-label="상품">
                    <Link href={`/deals/${d.id}`}>{d.title}</Link>
                    <span className="row-meta">
                      {d.product_tag ?? "태그 없음"} · 등록 {d.created_at.slice(0, 10)}
                    </span>
                  </td>
                  <td data-label="상태"><span className={`pill pill-${d.status}`}>{STATUS_LABEL[d.status]}</span></td>
                  <td data-label="매입일">{d.purchased_at ?? "—"}</td>
                  <td data-label="판매일">{d.sold_at ?? "—"}</td>
                  <td data-label="채널">{CHANNEL_LABEL[d.sell_channel ?? d.source_channel] ?? "기타"}</td>
                  <td className="num" data-label="원가">{formatWon(d.cost_basis)}</td>
                  <td className="num" data-label="매출">{d.status === "sold" ? formatWon(d.sell_price - d.sell_fee) : "—"}</td>
                  <td className={`num ${profitClass(d.realized_profit)}`} data-label="순수익">
                    {d.realized_profit == null ? "—" : formatWon(d.realized_profit)}
                  </td>
                  <td className="deal-actions-cell" data-label="관리">
                    <div className="row-actions deal-row-actions">
                      {d.status !== "cancelled" ? (
                        <Link className="ghost-btn" href={`/deals/${d.id}#deal-edit`}>
                          수정
                        </Link>
                      ) : null}
                      <form method="post" action={`/api/deals/${d.id}`}>
                        <input type="hidden" name="action" value="delete" />
                        <ConfirmSubmitButton
                          className="danger-btn"
                          confirmMessage={`“${d.title}” 상품과 연결된 장부 내역을 모두 삭제할까요?`}
                        >
                          삭제
                        </ConfirmSubmitButton>
                      </form>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="list-footnote">결제수단은 상품 상세에서 확인·수정할 수 있습니다. {deals[0]?.payment_method ? `최근 결제: ${ACCOUNT_LABEL[deals[0].payment_method]}` : ""}</p>
    </main>
  );
}

function isYmd(value: unknown): value is string {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function profitClass(n: number | null): string {
  if (n == null) return "";
  if (n > 0) return "pos";
  if (n < 0) return "neg";
  return "";
}
