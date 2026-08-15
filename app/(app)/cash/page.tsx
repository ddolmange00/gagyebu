import Link from "next/link";
import {
  ACCOUNT_LABEL,
  CATEGORY_LABEL,
  queryDashboardWidgets,
  queryTxns,
  TXN_ACCOUNTS,
  TXN_CATEGORIES,
} from "@/lib/deals-view";
import { formatWon } from "@/lib/money";
import { isAccount, isYm } from "@/lib/posting";
import { todayKst } from "@/lib/ym";

export const dynamic = "force-dynamic";

export default async function CashPage({
  searchParams,
}: {
  searchParams: Promise<{ ym?: string; account?: string; category?: string; error?: string }>;
}) {
  const sp = await searchParams;
  const { date, ym: thisYm } = todayKst();
  const ym = sp.ym && isYm(sp.ym) ? sp.ym : thisYm;
  const account = sp.account && isAccount(sp.account) ? sp.account : undefined;
  const category =
    sp.category && (TXN_CATEGORIES as readonly string[]).includes(sp.category)
      ? sp.category
      : undefined;

  const [w, { txns, sums }] = await Promise.all([
    queryDashboardWidgets(ym),
    queryTxns({ ym, account, category }),
  ]);

  const remaining = w.living_limit == null ? null : w.living_limit - w.living;
  const livingHint =
    w.living_limit == null
      ? "한도 없음"
      : remaining != null && remaining >= 0
        ? `한도 ${formatWon(w.living_limit)} · 잔여 ${formatWon(remaining)}`
        : `한도 ${formatWon(w.living_limit)} · 초과 ${formatWon(w.living - (w.living_limit ?? 0))}`;

  return (
    <main>
      <div className="dash-head">
        <h2>{ym} 전표</h2>
        <Link className="ghost-btn" href="/">
          대시보드
        </Link>
      </div>
      {sp.error ? <p className="err">{sp.error}</p> : null}

      <form className="filter-bar" method="get" action="/cash">
        <label>
          연월
          <input name="ym" type="month" defaultValue={ym} />
        </label>
        <label>
          계정
          <select name="account" defaultValue={account ?? ""}>
            <option value="">전체</option>
            {TXN_ACCOUNTS.map((a) => (
              <option key={a} value={a}>
                {ACCOUNT_LABEL[a]}
              </option>
            ))}
          </select>
        </label>
        <label>
          구분
          <select name="category" defaultValue={category ?? ""}>
            <option value="">전체</option>
            {TXN_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {CATEGORY_LABEL[c]}
              </option>
            ))}
          </select>
        </label>
        <button className="ghost-btn" type="submit">
          필터
        </button>
      </form>

      <section className="widget-grid">
        <article className="widget">
          <p className="label">생활비/한도</p>
          <p className={`amount ${w.living_limit != null && w.living > w.living_limit ? "neg" : ""}`}>
            {formatWon(w.living)}
          </p>
          <p className="hint">{livingHint}</p>
        </article>
        <article className="widget">
          <p className="label">토스 체크 유출</p>
          <p className={`amount ${w.toss_outflow > 0 ? "neg" : ""}`}>{formatWon(w.toss_outflow)}</p>
          <p className="hint">이번 달 토스 체크 posted 유출</p>
        </article>
        {TXN_ACCOUNTS.map((a) => (
          <article className="widget" key={a}>
            <p className="label">{ACCOUNT_LABEL[a]} 합</p>
            <p className={`amount ${sums.by_account[a] < 0 ? "neg" : ""}`}>
              {formatWon(sums.by_account[a])}
            </p>
            <p className="hint">필터된 전표 순액</p>
          </article>
        ))}
      </section>

      <form className="form-card" method="post" action={`/api/budgets/${ym}`}>
        <h3>월 생활비 한도</h3>
        <div className="form-row">
          <label>
            한도 (원)
            <input
              name="living_limit"
              type="number"
              inputMode="numeric"
              min={0}
              step={1}
              required
              defaultValue={w.living_limit ?? ""}
            />
          </label>
          <label>
            메모
            <input name="notes" type="text" defaultValue={w.living_notes ?? ""} />
          </label>
        </div>
        <div className="form-actions">
          <button className="primary-btn" type="submit">
            한도 저장
          </button>
        </div>
      </form>

      <div className="cash-forms">
        <TxnWriteForm
          title="생활비"
          category="living"
          defaultDate={date}
          amountHint="지출액. 양수를 넣으면 유출로 저장합니다."
        />
        <TxnWriteForm
          title="카드 대금"
          category="card_bill"
          defaultDate={date}
          amountHint="통장→카드사 인출. 양수를 넣으면 유출로 저장합니다."
        />
        <TxnWriteForm
          title="조정"
          category="adjust"
          defaultDate={date}
          amountHint="부호 있는 원. 양수 유입, 음수 유출. 0 불가."
          signed
        />
      </div>

      <section className="recent-block">
        <div className="dash-head">
          <h3>전표 목록</h3>
          <p className="empty-note">
            {txns.length}건 · 유출 {formatWon(sums.outflow)} · 유입 {formatWon(sums.inflow)}
          </p>
        </div>
        {txns.length === 0 ? (
          <p className="empty-note">전표가 없습니다.</p>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>장부일</th>
                  <th>구분</th>
                  <th>계정</th>
                  <th className="num">금액</th>
                  <th>메모</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {txns.map((t) =>
                  t.writable ? (
                    <tr key={t.id}>
                      <td>
                        <form id={`edit-${t.id}`} method="post" action={`/api/txns/${t.id}`} hidden />
                        <input
                          form={`edit-${t.id}`}
                          name="booked_at"
                          type="date"
                          required
                          defaultValue={t.booked_at}
                        />
                      </td>
                      <td>{CATEGORY_LABEL[t.category] ?? t.category}</td>
                      <td>
                        <select form={`edit-${t.id}`} name="account" defaultValue={t.account}>
                          {TXN_ACCOUNTS.map((a) => (
                            <option key={a} value={a}>
                              {ACCOUNT_LABEL[a]}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="num">
                        <input
                          form={`edit-${t.id}`}
                          name="amount"
                          type="number"
                          step={1}
                          required
                          defaultValue={t.amount}
                        />
                      </td>
                      <td>
                        <input
                          form={`edit-${t.id}`}
                          name="memo"
                          type="text"
                          defaultValue={t.memo ?? ""}
                        />
                      </td>
                      <td>
                        <div className="row-actions">
                          <button className="ghost-btn" form={`edit-${t.id}`} type="submit">
                            저장
                          </button>
                          <form method="post" action={`/api/txns/${t.id}`}>
                            <input type="hidden" name="action" value="delete" />
                            <input type="hidden" name="booked_at" value={t.booked_at} />
                            <button className="danger-btn" type="submit">
                              삭제
                            </button>
                          </form>
                        </div>
                      </td>
                    </tr>
                  ) : (
                    <tr key={t.id}>
                      <td>{t.booked_at}</td>
                      <td>{CATEGORY_LABEL[t.category] ?? t.category}</td>
                      <td>{ACCOUNT_LABEL[t.account] ?? t.account}</td>
                      <td className={`num ${t.amount < 0 ? "neg" : "pos"}`}>{formatWon(t.amount)}</td>
                      <td>{t.memo ?? ""}</td>
                      <td className="muted">딜/할부</td>
                    </tr>
                  ),
                )}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </main>
  );
}

function TxnWriteForm({
  title,
  category,
  defaultDate,
  amountHint,
  signed = false,
}: {
  title: string;
  category: "living" | "card_bill" | "adjust";
  defaultDate: string;
  amountHint: string;
  signed?: boolean;
}) {
  return (
    <form className="form-card compact" method="post" action="/api/txns">
      <h3>{title}</h3>
      <input type="hidden" name="category" value={category} />
      <label>
        장부일
        <input name="booked_at" type="date" required defaultValue={defaultDate} />
      </label>
      <label>
        계정
        <select name="account" defaultValue="toss_check">
          {TXN_ACCOUNTS.map((a) => (
            <option key={a} value={a}>
              {ACCOUNT_LABEL[a]}
            </option>
          ))}
        </select>
      </label>
      <label>
        {signed ? "금액 (부호 있는 원)" : "금액 (원)"}
        <input
          name="amount"
          type="number"
          inputMode="numeric"
          step={1}
          required
          {...(signed ? {} : { min: 1 })}
        />
      </label>
      <label>
        메모
        <input name="memo" type="text" />
      </label>
      <p className="muted">{amountHint}</p>
      <div className="form-actions">
        <button className="primary-btn" type="submit">
          등록
        </button>
      </div>
    </form>
  );
}
