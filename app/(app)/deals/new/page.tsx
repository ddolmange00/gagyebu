import Link from "next/link";
import { TagPicker } from "@/app/components/tag-picker";
import { listTags } from "@/lib/tags";
import { todayKst } from "@/lib/ym";
import { PurchasePaymentFields } from "./payment-fields";

export const dynamic = "force-dynamic";

export default async function NewDealPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { error } = await searchParams;
  const { date, ym } = todayKst();
  const productTags = await listTags("product");

  return (
    <main>
      <div className="dash-head">
        <h2>매수 등록</h2>
        <Link className="ghost-btn" href="/deals">
          목록
        </Link>
      </div>
      {error ? <p className="err">{error}</p> : null}

      <form className="form-card" method="post" action="/api/deals">
        <TagPicker
          tags={productTags.map((t) => ({ id: t.id, name: t.name }))}
          titleInputName="title"
          label="상품 태그"
          placeholder="에어팟 프로 2"
        />
        <label>
          제목
          <input name="title" type="text" required maxLength={200} />
        </label>
        <div className="form-row">
          <label>
            매수 채널
            <select name="source_channel" defaultValue="coupang">
              <option value="coupang">쿠팡</option>
              <option value="other">기타</option>
            </select>
          </label>
          <label>
            매수일
            <input name="purchased_at" type="date" required defaultValue={date} />
          </label>
        </div>
        <div className="form-row">
          <label>
            원가 (원)
            <input name="cost_amount" type="number" inputMode="numeric" min={0} step={1} required />
          </label>
          <label>
            배송비 (원)
            <input name="ship_in_amount" type="number" inputMode="numeric" min={0} step={1} defaultValue={0} />
          </label>
        </div>
        <PurchasePaymentFields defaultYm={ym} />
        <div className="form-row">
          <label>
            추가 비용 (원)
            <input name="extra_cost" type="number" inputMode="numeric" min={0} step={1} defaultValue={0} />
          </label>
          <label>
            추가 비용 계정 (선택)
            <select name="extra_account" defaultValue="">
              <option value="">결제 계정과 동일</option>
              <option value="toss_check">토스 체크</option>
              <option value="cash">현금</option>
              <option value="other_card">기타 카드</option>
              <option value="transfer">이체</option>
            </select>
          </label>
        </div>
        <label>
          메모
          <textarea name="notes" rows={3} />
        </label>
        <div className="form-actions">
          <button className="primary-btn" type="submit">
            등록
          </button>
        </div>
      </form>
    </main>
  );
}
