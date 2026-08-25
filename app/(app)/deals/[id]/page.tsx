import Link from "next/link";
import { notFound } from "next/navigation";
import { ConfirmSubmitButton } from "@/app/components/confirm-submit-button";
import {
  ACCOUNT_LABEL,
  CATEGORY_LABEL,
  CHANNEL_LABEL,
  queryDealById,
  STATUS_LABEL,
} from "@/lib/deals-view";
import { TagPicker } from "@/app/components/tag-picker";
import { formatWon } from "@/lib/money";
import { isUuid } from "@/lib/posting";
import { listTags } from "@/lib/tags";
import { todayKst } from "@/lib/ym";

export const dynamic = "force-dynamic";

export default async function DealDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const { id } = await params;
  const { error } = await searchParams;
  if (!isUuid(id)) notFound();
  const found = await queryDealById(id);
  if (!found) notFound();

  const { deal, txns } = found;
  const { date } = todayKst();
  const productTags = await listTags("product");
  const live = deal.status === "purchased" || deal.status === "listed";
  const editable = deal.status !== "cancelled";

  return (
    <main>
      <div className="dash-head">
        <div>
          <p className="crumb">
            <Link href="/deals">딜</Link>
          </p>
          <h2>{deal.title}</h2>
        </div>
        <div className="detail-head-actions">
          {editable ? (
            <Link className="ghost-btn" href="#deal-edit">
              수정
            </Link>
          ) : null}
          <form method="post" action={`/api/deals/${deal.id}`}>
            <input type="hidden" name="action" value="delete" />
            <ConfirmSubmitButton
              className="danger-btn"
              confirmMessage={`“${deal.title}” 상품과 연결된 장부 내역을 모두 삭제할까요?`}
            >
              삭제
            </ConfirmSubmitButton>
          </form>
          <span className={`pill pill-${deal.status}`}>{STATUS_LABEL[deal.status]}</span>
        </div>
      </div>
      {error ? <p className="err">{error}</p> : null}

      <section className="widget-grid">
        <article className="widget">
          <p className="label">원가</p>
          <p className="amount">{formatWon(deal.cost_basis)}</p>
          <p className="hint">
            매수 {formatWon(deal.cost_amount)} + 배송 {formatWon(deal.ship_in_amount)} + 추가{" "}
            {formatWon(deal.extra_cost)}
          </p>
        </article>
        <article className="widget">
          <p className="label">매가</p>
          <p className="amount">{deal.status === "sold" ? formatWon(deal.sell_price) : "—"}</p>
          <p className="hint">
            수수료 {deal.status === "sold" ? formatWon(deal.sell_fee) : "—"}
          </p>
        </article>
        <article className="widget">
          <p className="label">수익금</p>
          <p className={`amount ${profitClass(deal.realized_profit)}`}>
            {deal.realized_profit == null ? "—" : formatWon(deal.realized_profit)}
          </p>
          <p className="hint">
            {CHANNEL_LABEL[deal.source_channel]} · {deal.purchased_at ?? "—"}
            {deal.sold_at ? ` → ${deal.sold_at}` : ""}
          </p>
        </article>
      </section>

      {editable ? (
        <form id="deal-edit" className="form-card anchor-target" method="post" action={`/api/deals/${deal.id}`}>
          <h3>매입 정보 수정</h3>
          <TagPicker
            tags={productTags.map((t) => ({ id: t.id, name: t.name }))}
            selectedId={deal.product_tag_id ?? ""}
            titleInputName="title"
            label="상품 태그"
            placeholder="에어팟 프로 2"
          />
          <label>
            제목
            <input name="title" type="text" required defaultValue={deal.title} />
          </label>
          <div className="form-row">
            <label>
              원가
              <input
                name="cost_amount"
                type="number"
                min={0}
                step={1}
                defaultValue={deal.cost_amount}
              />
            </label>
            <label>
              배송비
              <input
                name="ship_in_amount"
                type="number"
                min={0}
                step={1}
                defaultValue={deal.ship_in_amount}
              />
            </label>
            <label>
              추가 비용
              <input
                name="extra_cost"
                type="number"
                min={0}
                step={1}
                defaultValue={deal.extra_cost}
              />
            </label>
          </div>
          {deal.status === "sold" ? (
            <div className="form-row">
              <label>
                매도가
                <input
                  name="sell_price"
                  type="number"
                  min={0}
                  step={1}
                  defaultValue={deal.sell_price}
                />
              </label>
              <label>
                판매 수수료
                <input
                  name="sell_fee"
                  type="number"
                  min={0}
                  step={1}
                  defaultValue={deal.sell_fee}
                />
              </label>
            </div>
          ) : null}
          <label>
            메모
            <textarea name="notes" rows={2} defaultValue={deal.notes ?? ""} />
          </label>
          <div className="form-actions">
            <button className="primary-btn" type="submit">
              저장
            </button>
          </div>
        </form>
      ) : null}

      {live ? (
        <section className="action-grid">
          {deal.status === "purchased" ? (
            <form method="post" action={`/api/deals/${deal.id}`}>
              <input type="hidden" name="action" value="list" />
              <button className="ghost-btn" type="submit">
                당근 등록
              </button>
            </form>
          ) : (
            <form method="post" action={`/api/deals/${deal.id}`}>
              <input type="hidden" name="action" value="unlist" />
              <button className="ghost-btn" type="submit">
                판매글 내림
              </button>
            </form>
          )}

          <form className="form-card compact" method="post" action={`/api/deals/${deal.id}`}>
            <h3>판매</h3>
            <input type="hidden" name="action" value="sell" />
            <div className="form-row">
              <label>
                매도일
                <input name="sold_at" type="date" required defaultValue={date} />
              </label>
              <label>
                채널
                <select name="sell_channel" defaultValue="daangn">
                  <option value="daangn">당근</option>
                  <option value="other">기타</option>
                </select>
              </label>
            </div>
            <div className="form-row">
              <label>
                매도가
                <input name="sell_price" type="number" min={1} step={1} required />
              </label>
              <label>
                수수료
                <input name="sell_fee" type="number" min={0} step={1} defaultValue={0} />
              </label>
              <label>
                입금 계정
                <select name="account" defaultValue="cash">
                  <option value="cash">현금</option>
                  <option value="toss_check">토스 체크</option>
                  <option value="transfer">이체</option>
                  <option value="other_card">기타 카드</option>
                </select>
              </label>
            </div>
            <button className="primary-btn" type="submit">
              판매 확정
            </button>
          </form>

          <form className="form-card compact" method="post" action={`/api/deals/${deal.id}`}>
            <h3>손실</h3>
            <input type="hidden" name="action" value="lose" />
            <label>
              손실일
              <input name="lost_at" type="date" required defaultValue={date} />
            </label>
            <button className="danger-btn" type="submit">
              분실·파손
            </button>
          </form>

          <form method="post" action={`/api/deals/${deal.id}`}>
            <input type="hidden" name="action" value="cancel" />
            <button className="danger-btn" type="submit">
              취소·반품
            </button>
          </form>
        </section>
      ) : null}

      <section className="form-card">
        <h3>연결된 내역</h3>
        {txns.length === 0 ? (
          <p className="empty-note">연결된 내역이 없습니다.</p>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>날짜</th>
                  <th>구분</th>
                  <th>계정</th>
                  <th className="num">금액</th>
                  <th>링크</th>
                </tr>
              </thead>
              <tbody>
                {txns.map((t) => (
                  <tr key={t.id}>
                    <td>{t.bookedAt}</td>
                    <td>{CATEGORY_LABEL[t.category] ?? t.category}</td>
                    <td>{ACCOUNT_LABEL[t.account] ?? t.account}</td>
                    <td className={`num ${t.amount < 0 ? "neg" : "pos"}`}>{formatWon(t.amount)}</td>
                    <td className="muted">
                      {t.id === deal.buy_txn_id
                        ? "buy"
                        : t.id === deal.sell_txn_id
                          ? "sell"
                          : t.id === deal.extra_txn_id
                            ? "extra"
                            : ""}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="empty-note">이 줄은 여기서 못 바꿉니다. 금액은 위 딜 칸에서만 바뀝니다.</p>
      </section>
    </main>
  );
}

function profitClass(n: number | null): string {
  if (n == null) return "";
  if (n > 0) return "pos";
  if (n < 0) return "neg";
  return "";
}
