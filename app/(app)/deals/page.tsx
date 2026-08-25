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
        <section className="deal-disclosure" aria-label="상품 목록">
          <div className="deal-disclosure-head" aria-hidden="true">
            <span>날짜</span><span>상품명</span><span>판매여부</span><span>수익</span>
          </div>
          <ul className="deal-disclosure-list">
            {deals.map((d) => {
              const activityDate = d.sold_at ?? d.purchased_at ?? d.created_at.slice(0, 10);
              return (
                <li key={d.id}>
                  <details>
                    <summary>
                      <time dateTime={activityDate} title={activityDate}>{shortDate(activityDate)}</time>
                      <strong title={d.title}>{d.title}</strong>
                      <span className={`pill pill-${d.status}`}>{STATUS_LABEL[d.status]}</span>
                      <span className={`num ${profitClass(d.realized_profit)}`}>
                        {d.realized_profit == null ? "—" : formatWon(d.realized_profit)}
                      </span>
                    </summary>
                    <div className="deal-disclosure-body">
                      <dl>
                        <div><dt>매입일</dt><dd>{d.purchased_at ?? "—"}</dd></div>
                        <div><dt>판매일</dt><dd>{d.sold_at ?? "—"}</dd></div>
                        <div><dt>태그</dt><dd>{d.product_tag ?? "—"}</dd></div>
                        <div><dt>채널</dt><dd>{CHANNEL_LABEL[d.sell_channel ?? d.source_channel] ?? "기타"}</dd></div>
                        <div><dt>상품 원가</dt><dd>{formatWon(d.cost_basis)}</dd></div>
                        <div><dt>판매 순입금</dt><dd>{d.status === "sold" ? formatWon(d.sell_price - d.sell_fee) : "—"}</dd></div>
                        <div><dt>결제수단</dt><dd>{d.payment_method ? ACCOUNT_LABEL[d.payment_method] : "—"}</dd></div>
                        <div><dt>메모</dt><dd>{d.notes ?? "—"}</dd></div>
                      </dl>
                      <div className="row-actions deal-row-actions">
                        <Link className="ghost-btn" href={`/deals/${d.id}`}>상세</Link>
                        {d.status !== "cancelled" ? (
                          <Link className="ghost-btn" href={`/deals/${d.id}#deal-edit`}>수정</Link>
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
                    </div>
                  </details>
                </li>
              );
            })}
          </ul>
        </section>
      )}
      <p className="list-footnote">한 줄을 누르면 원가·판매금·메모와 수정·삭제 작업이 펼쳐집니다.</p>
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

function shortDate(value: string): string {
  const [, month, day] = value.split("-");
  return month && day ? `${month}.${day}` : value;
}
