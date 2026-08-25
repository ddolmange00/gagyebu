"use client";

import { useEffect, useRef, useState, type FormEvent, type MouseEvent } from "react";
import { useRouter } from "next/navigation";
import { todayKst } from "@/lib/ym";

export type QuickAddAction = "purchase" | "living" | "income" | "card" | "fixed";

const ACTION_COPY: Record<QuickAddAction, { title: string; description: string; submit: string }> = {
  purchase: {
    title: "상품 매입 등록",
    description: "매입 자금으로 기록하며 생활비에는 포함하지 않습니다.",
    submit: "매입 등록",
  },
  living: {
    title: "생활비 기록",
    description: "실제로 사용한 개인 생활비만 기록합니다.",
    submit: "생활비 저장",
  },
  income: {
    title: "외부 수입 기록",
    description: "상품 판매대금이 아닌 외부 입금만 기록합니다.",
    submit: "수입 저장",
  },
  card: {
    title: "카드 대금 기록",
    description: "카드사로 실제 출금된 금액을 기록합니다.",
    submit: "카드 대금 저장",
  },
  fixed: {
    title: "고정지출 일정 등록",
    description: "매달 표시할 일정이며 실제 지출은 결제 시 따로 기록합니다.",
    submit: "일정 등록",
  },
};

const ACCOUNTS = [
  ["toss_check", "토스 체크"],
  ["cash", "현금"],
  ["other_card", "기타 카드"],
  ["transfer", "이체"],
] as const;

function formObject(form: HTMLFormElement): Record<string, FormDataEntryValue> {
  return Object.fromEntries(new FormData(form).entries());
}

async function errorMessage(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as { error?: string };
    return body.error || "저장에 실패했습니다.";
  } catch {
    return "저장에 실패했습니다.";
  }
}

export function QuickAddModal({
  action,
  onClose,
  onSaved,
}: {
  action: QuickAddAction;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const router = useRouter();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [paymentKind, setPaymentKind] = useState<"lump_sum" | "installment">("lump_sum");
  const { date, ym } = todayKst();
  const copy = ACTION_COPY[action];

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) {
      dialog.showModal();
      window.requestAnimationFrame(() => {
        dialog.querySelector<HTMLElement>(".quick-add-form input, .quick-add-form select, .quick-add-form textarea")?.focus();
      });
    }
  }, []);

  function close() {
    dialogRef.current?.close();
  }

  function handleBackdrop(event: MouseEvent<HTMLDialogElement>) {
    if (event.target === event.currentTarget) close();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setError(null);

    const raw = formObject(event.currentTarget);
    let endpoint = "/api/txns";
    let payload: Record<string, unknown> = raw;

    if (action === "purchase") {
      endpoint = "/api/deals";
    } else if (action === "fixed") {
      endpoint = "/api/fixed-expenses";
    } else {
      const amount = Number(raw.amount);
      payload = {
        ...raw,
        category: action === "living" ? "living" : action === "card" ? "card_bill" : "adjust",
        amount: action === "living" || action === "card" ? -Math.abs(amount) : Math.abs(amount),
      };
    }

    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify(payload),
      });
      if (!response.ok) throw new Error(await errorMessage(response));
      router.refresh();
      onSaved(`${copy.title}을 완료했습니다.`);
      close();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "저장에 실패했습니다.");
      setSubmitting(false);
    }
  }

  return (
    <dialog
      className="quick-add-dialog"
      ref={dialogRef}
      aria-labelledby="quick-add-title"
      aria-describedby="quick-add-description"
      onClose={onClose}
      onClick={handleBackdrop}
    >
      <div className="quick-add-sheet" onClick={(event) => event.stopPropagation()}>
        <header className="quick-add-head">
          <div>
            <p>빠른 추가</p>
            <h2 id="quick-add-title">{copy.title}</h2>
            <span id="quick-add-description">{copy.description}</span>
          </div>
          <button className="dialog-close" type="button" aria-label="닫기" onClick={close}>×</button>
        </header>

        <form className="quick-add-form" onSubmit={submit}>
          {action === "purchase" ? (
            <>
              <label>
                상품명
                <input name="title" type="text" maxLength={200} required autoFocus placeholder="에어팟 프로 2" />
              </label>
              <label>
                상품 태그
                <input name="product_tag" type="text" maxLength={80} placeholder="선택 입력" />
              </label>
              <label>
                매입일
                <input name="purchased_at" type="date" required defaultValue={date} />
              </label>
              <label>
                매입 채널
                <select name="source_channel" defaultValue="coupang">
                  <option value="coupang">쿠팡</option>
                  <option value="other">기타</option>
                </select>
              </label>
              <label>
                물건 원가
                <input name="cost_amount" type="number" inputMode="numeric" min={0} step={1} required />
              </label>
              <label>
                배송비
                <input name="ship_in_amount" type="number" inputMode="numeric" min={0} step={1} defaultValue={0} />
              </label>
              <label>
                결제 방식
                <select
                  name="payment_kind"
                  value={paymentKind}
                  onChange={(event) => setPaymentKind(event.target.value === "installment" ? "installment" : "lump_sum")}
                >
                  <option value="lump_sum">일시불</option>
                  <option value="installment">할부</option>
                </select>
              </label>
              <AccountField label={paymentKind === "installment" ? "월 청구 계정" : "결제 계정"} />
              {paymentKind === "installment" ? (
                <>
                  <label>
                    할부 개월
                    <input name="months" type="number" min={2} max={36} step={1} defaultValue={3} required />
                  </label>
                  <label>
                    카드 이름
                    <input name="card_label" type="text" maxLength={80} required placeholder="삼성카드" />
                  </label>
                  <label>
                    시작 연월
                    <input name="start_ym" type="month" required defaultValue={ym} />
                  </label>
                  <label>
                    납입일
                    <input name="due_day" type="number" min={1} max={28} step={1} defaultValue={15} required />
                  </label>
                </>
              ) : null}
              <label>
                추가 비용
                <input name="extra_cost" type="number" inputMode="numeric" min={0} step={1} defaultValue={0} />
              </label>
              <label>
                추가 비용 계정
                <select name="extra_account" defaultValue="">
                  <option value="">결제 계정과 동일</option>
                  {ACCOUNTS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
              </label>
              <label className="quick-add-wide">
                메모
                <textarea name="notes" rows={2} placeholder="선택 입력" />
              </label>
            </>
          ) : action === "fixed" ? (
            <>
              <label className="quick-add-wide">
                고정지출 이름
                <input name="label" type="text" maxLength={80} required autoFocus placeholder="월세, 통신비, 보험" />
              </label>
              <label>
                월 금액
                <input name="amount" type="number" inputMode="numeric" min={1} step={1} required />
              </label>
              <label>
                매달 결제일
                <input name="due_day" type="number" inputMode="numeric" min={1} max={28} step={1} required />
              </label>
              <AccountField label="결제 계정" />
              <label>
                시작 연월
                <input name="start_ym" type="month" required defaultValue={ym} />
              </label>
              <label className="quick-add-wide">
                메모
                <input name="notes" type="text" placeholder="선택 입력" />
              </label>
            </>
          ) : (
            <>
              <label>
                날짜
                <input name="booked_at" type="date" required defaultValue={date} autoFocus />
              </label>
              <AccountField label="계정" />
              <label>
                금액
                <input name="amount" type="number" inputMode="numeric" min={1} step={1} required />
              </label>
              {action === "living" ? (
                <label>
                  생활비 태그
                  <input name="tag" type="text" maxLength={80} placeholder="식비, 교통" />
                </label>
              ) : null}
              <label className={action === "living" ? "quick-add-wide" : undefined}>
                메모
                <input name="memo" type="text" placeholder={action === "income" ? "입금 출처" : "선택 입력"} />
              </label>
            </>
          )}

          {error ? <p className="quick-add-error" role="alert">{error}</p> : null}
          <div className="quick-add-actions">
            <button className="ghost-btn" type="button" onClick={close}>취소</button>
            <button className="primary-btn" type="submit" disabled={submitting}>
              {submitting ? "저장 중…" : copy.submit}
            </button>
          </div>
        </form>
      </div>
    </dialog>
  );
}

function AccountField({ label }: { label: string }) {
  return (
    <label>
      {label}
      <select name="account" defaultValue="toss_check">
        {ACCOUNTS.map(([value, accountLabel]) => (
          <option key={value} value={value}>{accountLabel}</option>
        ))}
      </select>
    </label>
  );
}
