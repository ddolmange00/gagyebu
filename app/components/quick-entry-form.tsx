"use client";

import { useState } from "react";
import { TagPicker, type TagOption } from "./tag-picker";

export type QuickEntryMode = "living" | "income" | "card" | "fixed";

const MODES: ReadonlyArray<{ id: QuickEntryMode; label: string }> = [
  { id: "living", label: "생활비" },
  { id: "income", label: "기타 수입" },
  { id: "card", label: "카드 대금" },
  { id: "fixed", label: "고정지출" },
];

const ACCOUNTS = [
  ["toss_check", "토스 체크"],
  ["cash", "현금"],
  ["other_card", "기타 카드"],
  ["transfer", "이체"],
] as const;

export function QuickEntryForm({
  defaultDate,
  defaultYm,
  initialMode = "living",
  livingTags,
}: {
  defaultDate: string;
  defaultYm: string;
  initialMode?: QuickEntryMode;
  livingTags: TagOption[];
}) {
  const [mode, setMode] = useState<QuickEntryMode>(initialMode);
  const isFixed = mode === "fixed";
  const category = mode === "living" ? "living" : mode === "card" ? "card_bill" : "adjust";

  return (
    <section className="cash-entry-panel anchor-target" id="cash-entry">
      <div className="dash-head">
        <div>
          <h3>빠른 기록</h3>
          <p>종류를 고른 뒤 한 화면에서 바로 저장합니다.</p>
        </div>
      </div>

      <div className="entry-mode-switch" aria-label="기록 종류">
        {MODES.map((item) => (
          <button
            key={item.id}
            type="button"
            aria-pressed={mode === item.id}
            className={mode === item.id ? "on" : undefined}
            onClick={() => setMode(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>

      {isFixed ? (
        <form className="quick-entry-grid" method="post" action="/api/fixed-expenses">
          <label className="entry-wide">
            고정지출 이름
            <input name="label" type="text" maxLength={80} required placeholder="월세, 통신비, 보험…" />
          </label>
          <label>
            월 금액
            <input name="amount" type="number" inputMode="numeric" min={1} step={1} required />
          </label>
          <label>
            매달 결제일
            <input name="due_day" type="number" inputMode="numeric" min={1} max={28} step={1} required />
          </label>
          <label>
            결제 계정
            <select name="account" defaultValue="toss_check">
              {ACCOUNTS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <label>
            시작 연월
            <input name="start_ym" type="month" required defaultValue={defaultYm} />
          </label>
          <label className="entry-wide">
            메모
            <input name="notes" type="text" placeholder="선택 입력" />
          </label>
          <p className="entry-help entry-wide">일정만 등록됩니다. 실제 결제는 생활비·카드 대금으로 기록할 때 총 지출에 반영됩니다.</p>
          <button className="primary-btn entry-submit" type="submit">고정지출 등록</button>
        </form>
      ) : (
        <form className="quick-entry-grid" method="post" action="/api/txns">
          <input type="hidden" name="category" value={category} />
          <label>
            날짜
            <input name="booked_at" type="date" required defaultValue={defaultDate} />
          </label>
          <label>
            계정
            <select name="account" defaultValue="toss_check">
              {ACCOUNTS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <label>
            금액
            <input name="amount" type="number" inputMode="numeric" min={1} step={1} required />
          </label>
          <label>
            메모
            <input name="memo" type="text" placeholder={mode === "income" ? "입금 출처" : "선택 입력"} />
          </label>
          {mode === "living" ? (
            <div className="entry-wide">
              <TagPicker
                nameId="tag_id"
                nameNew="tag"
                tags={livingTags}
                label="생활비 태그"
                placeholder="식비, 교통…"
              />
            </div>
          ) : null}
          <p className="entry-help entry-wide">
            {mode === "income"
              ? "판매대금은 상품 판매에서 자동 계산합니다. 여기에는 외부에서 받은 수입만 기록합니다."
              : mode === "card"
                ? "통장에서 카드사로 실제 나간 금액을 기록합니다."
                : "입력 금액은 지출로 저장됩니다."}
          </p>
          <button className="primary-btn entry-submit" type="submit">
            {MODES.find((item) => item.id === mode)?.label} 등록
          </button>
        </form>
      )}
    </section>
  );
}
