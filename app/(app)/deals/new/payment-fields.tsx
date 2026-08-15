"use client";

import { useState } from "react";

export function PurchasePaymentFields({
  defaultYm,
}: {
  defaultYm: string;
}) {
  const [kind, setKind] = useState<"lump_sum" | "installment">("lump_sum");

  return (
    <>
      <div className="form-row">
        <label>
          결제
          <select
            name="payment_kind"
            value={kind}
            onChange={(e) => setKind(e.target.value === "installment" ? "installment" : "lump_sum")}
          >
            <option value="lump_sum">일시불</option>
            <option value="installment">할부</option>
          </select>
        </label>
        <label>
          {kind === "installment" ? "월 청구 계정" : "결제 계정"}
          <select name="account" defaultValue="toss_check">
            <option value="toss_check">토스 체크</option>
            <option value="cash">현금</option>
            <option value="other_card">기타 카드</option>
            <option value="transfer">이체</option>
          </select>
        </label>
      </div>
      {kind === "installment" ? (
        <>
          <div className="form-row">
            <label>
              개월
              <input name="months" type="number" min={2} max={36} step={1} defaultValue={3} required />
            </label>
            <label>
              카드 이름
              <input name="card_label" type="text" required maxLength={80} placeholder="삼성카드" />
            </label>
          </div>
          <div className="form-row">
            <label>
              시작 연월
              <input name="start_ym" type="month" required defaultValue={defaultYm} />
            </label>
            <label>
              납입일 (1–28)
              <input name="due_day" type="number" min={1} max={28} step={1} defaultValue={15} required />
            </label>
          </div>
        </>
      ) : null}
    </>
  );
}
