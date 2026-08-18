import Link from "next/link";
import { ACCOUNT_LABEL, queryDeals, queryTxns } from "@/lib/deals-view";
import { formatWon } from "@/lib/money";
import { ImportMappingForm } from "./mapping-form";

export const dynamic = "force-dynamic";

export default async function ImportPage({
  searchParams,
}: {
  searchParams: Promise<{
    error?: string;
    inserted?: string;
    dupes?: string;
    parsed?: string;
  }>;
}) {
  const sp = await searchParams;
  const [{ txns }, { deals }] = await Promise.all([
    queryTxns({ review_status: "inbox" }),
    queryDeals(),
  ]);
  const linkable = deals.filter(
    (d) => (d.status === "purchased" || d.status === "listed") && d.payment_method !== "installment",
  );

  return (
    <main>
      <div className="dash-head">
        <h2>임포트</h2>
        <Link className="ghost-btn" href="/cash">
          내역
        </Link>
      </div>
      {sp.error ? <p className="err">{sp.error}</p> : null}
      {sp.inserted != null ? (
        <p className="muted">
          파싱 {sp.parsed ?? "?"}행 · 신규 {sp.inserted} · 중복 {sp.dupes ?? "0"}
        </p>
      ) : null}

      <ImportMappingForm />

      <section className="recent-block">
        <div className="dash-head">
          <h3>inbox ({txns.length})</h3>
          <p className="empty-note">accept 전까지 대시보드 합계에 포함되지 않습니다.</p>
        </div>
        {txns.length === 0 ? (
          <p className="empty-note">미분류 행이 없습니다.</p>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>장부일</th>
                  <th>계정</th>
                  <th className="num">금액</th>
                  <th>메모</th>
                  <th>승인</th>
                </tr>
              </thead>
              <tbody>
                {txns.map((t) => (
                  <tr key={t.id}>
                    <td>{t.booked_at}</td>
                    <td>{ACCOUNT_LABEL[t.account] ?? t.account}</td>
                    <td className={`num ${t.amount < 0 ? "neg" : "pos"}`}>{formatWon(t.amount)}</td>
                    <td>{t.memo ?? ""}</td>
                    <td>
                      <form className="accept-form" method="post" action={`/api/import/${t.id}/accept`}>
                        <select name="category" defaultValue="living">
                          <option value="living">생활비</option>
                          <option value="card_bill">카드 대금</option>
                          <option value="adjust">조정</option>
                          <option value="flip_buy">매수</option>
                        </select>
                        <select name="deal_id" defaultValue="">
                          <option value="">새 딜 / 연결 없음</option>
                          {linkable.map((d) => (
                            <option key={d.id} value={d.id}>
                              {d.title}
                            </option>
                          ))}
                        </select>
                        <input name="title" type="text" placeholder="새 딜 제목" />
                        <input
                          name="ship_in_amount"
                          type="number"
                          min={0}
                          step={1}
                          placeholder="배송비"
                        />
                        <select name="source_channel" defaultValue="">
                          <option value="">채널(새 딜 필수)</option>
                          <option value="coupang">쿠팡</option>
                          <option value="other">기타</option>
                        </select>
                        <button className="primary-btn" type="submit">
                          승인
                        </button>
                      </form>
                      <form method="post" action={`/api/import/${t.id}`}>
                        <input type="hidden" name="action" value="delete" />
                        <button className="danger-btn" type="submit">
                          삭제
                        </button>
                      </form>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </main>
  );
}
