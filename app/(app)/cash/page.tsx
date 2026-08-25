import Link from "next/link";
import {
  ACCOUNT_LABEL,
  CATEGORY_LABEL,
  queryDashboardWidgets,
  queryTxns,
  TXN_ACCOUNTS,
  TXN_CATEGORIES,
  type TxnJson,
} from "@/lib/deals-view";
import { ConfirmSubmitButton } from "@/app/components/confirm-submit-button";
import { QuickEntryForm, type QuickEntryMode } from "@/app/components/quick-entry-form";
import { queryLivingByTag } from "@/lib/analytics";
import { queryFixedExpenses } from "@/lib/fixed-expenses";
import { formatWon } from "@/lib/money";
import { isAccount, isUuid, isYm } from "@/lib/posting";
import { listTags } from "@/lib/tags";
import { todayKst } from "@/lib/ym";
import { DonutChart } from "@/app/components/spark-chart";
import { CashflowSummary } from "@/app/components/cashflow-summary";
import { CASH_LEDGER_ANCHOR, cashLocation, cashTxnAnchor, LIVING_BUDGET_ANCHOR } from "@/lib/cash-navigation";

export const dynamic = "force-dynamic";

export default async function CashPage({
  searchParams,
}: {
  searchParams: Promise<{ ym?: string; account?: string; category?: string; error?: string; edit?: string; entry?: string }>;
}) {
  const sp = await searchParams;
  const { date, ym: thisYm } = todayKst();
  const ym = sp.ym && isYm(sp.ym) ? sp.ym : thisYm;
  const account = sp.account && isAccount(sp.account) ? sp.account : undefined;
  const category =
    sp.category && (TXN_CATEGORIES as readonly string[]).includes(sp.category)
      ? sp.category
      : undefined;
  const entryModes: readonly QuickEntryMode[] = ["living", "income", "card", "fixed"];
  const entryMode: QuickEntryMode = entryModes.includes(sp.entry as QuickEntryMode)
    ? (sp.entry as QuickEntryMode)
    : "living";

  const [w, { txns, sums }, livingTags, livingBreakdown, fixed] = await Promise.all([
    queryDashboardWidgets(ym),
    queryTxns({ ym, account, category, review_status: "posted" }),
    listTags("living"),
    queryLivingByTag(ym),
    queryFixedExpenses(ym),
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
      <div className="page-head">
        <div>
          <p className="eyebrow">{ym} · 확정 거래 기준</p>
          <h2>현금 원장</h2>
          <p className="page-sub">모든 계좌의 수입과 지출을 한 흐름으로 봅니다.</p>
        </div>
        <Link className="ghost-btn" href="/import">
          미확정 내역 검토
        </Link>
      </div>
      {sp.error ? <p className="err">{sp.error}</p> : null}

      <CashflowSummary
        salesProfit={w.realized_pnl}
        otherIncome={w.other_income}
        totalProfit={w.total_profit}
        personalExpense={w.personal_expense}
        inventoryExpense={w.unsold_inventory_outflow}
        totalExpense={w.total_expense}
        wealthChange={w.wealth_change}
        period={`${ym} 월간`}
      />

      <div className="cash-workspace">
        <section className="recent-block cash-ledger" id={CASH_LEDGER_ANCHOR}>
          <div className="dash-head">
            <div>
              <h3>확정 내역</h3>
              <p>{txns.length}건 · 수입 {formatWon(sums.inflow)} · 지출 {formatWon(sums.outflow)}</p>
            </div>
          </div>
          <form className="filter-card cash-filter" method="get" action="/cash">
            <label>
              연월
              <input name="ym" type="month" defaultValue={ym} />
            </label>
            <label>
              계정
              <select name="account" defaultValue={account ?? ""}>
                <option value="">전체</option>
                {TXN_ACCOUNTS.map((a) => <option key={a} value={a}>{ACCOUNT_LABEL[a]}</option>)}
              </select>
            </label>
            <label>
              종류
              <select name="category" defaultValue={category ?? ""}>
                <option value="">전체</option>
                {TXN_CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY_LABEL[c]}</option>)}
              </select>
            </label>
            <button className="ghost-btn" type="submit">내역 적용</button>
          </form>
          {txns.length === 0 ? (
            <div className="empty-state">
              <strong>조건에 맞는 확정 내역이 없습니다.</strong>
              <p>필터를 바꾸거나 아래 빠른 기록에서 새 내역을 추가하십시오.</p>
            </div>
          ) : (
            <div className="table-wrap">
              <table className="data-table responsive-table cash-table">
                <thead>
                  <tr>
                    <th>날짜</th><th>종류</th><th>계정</th><th className="num">금액</th><th>태그</th><th>메모</th><th>작업</th>
                  </tr>
                </thead>
                <tbody>
                  {txns.map((t) => (
                    <CashTxnRow
                      key={t.id}
                      txn={t}
                      livingTags={livingTags.map((tag) => ({ id: tag.id, name: tag.name }))}
                      editing={Boolean(sp.edit && isUuid(sp.edit) && sp.edit === t.id)}
                      listHref={cashLocation({ ym, account, category, anchor: cashTxnAnchor(t.id) })}
                      editHref={cashLocation({ ym, account, category, edit: t.id, anchor: cashTxnAnchor(t.id) })}
                    />
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <aside className="cash-side" aria-label="현금 원장 보조 작업">
          <QuickEntryForm
            defaultDate={date}
            defaultYm={ym}
            initialMode={entryMode}
            livingTags={livingTags.map((tag) => ({ id: tag.id, name: tag.name }))}
          />

          <form className="form-card" id={LIVING_BUDGET_ANCHOR} method="post" action={`/api/budgets/${ym}`}>
            <div><h3>생활비 한도</h3><p className="muted">{formatWon(w.living)} 사용 · {livingHint}</p></div>
            <div className="form-row">
              <label>한도 (원)<input name="living_limit" type="number" inputMode="numeric" min={0} step={1} required defaultValue={w.living_limit ?? ""} /></label>
              <label>메모<input name="notes" type="text" defaultValue={w.living_notes ?? ""} /></label>
            </div>
            <div className="form-actions"><button className="primary-btn" type="submit">생활비 한도 저장</button></div>
          </form>

          <section className="panel fixed-expense-panel" id="fixed-expenses">
            <div className="dash-head">
              <div>
                <h3>이번 달 고정지출</h3>
                <p>{fixed.items.length}건 · 예정 {formatWon(fixed.total)}</p>
              </div>
            </div>
            {fixed.items.length === 0 ? (
              <p className="empty-note">등록된 고정지출 일정이 없습니다.</p>
            ) : (
              <div className="fixed-expense-list">
                {fixed.items.map((item) => (
                  <details key={item.id} className="fixed-expense-item">
                    <summary>
                      <span><b>{item.due_day}일</b>{item.label}</span>
                      <strong>{formatWon(item.amount)}</strong>
                    </summary>
                    <form className="fixed-expense-edit" method="post" action={`/api/fixed-expenses/${item.id}`}>
                      <input type="hidden" name="ym" value={ym} />
                      <label>이름<input name="label" type="text" maxLength={80} required defaultValue={item.label} /></label>
                      <label>금액<input name="amount" type="number" min={1} step={1} required defaultValue={item.amount} /></label>
                      <label>결제일<input name="due_day" type="number" min={1} max={28} step={1} required defaultValue={item.due_day} /></label>
                      <label>계정<select name="account" defaultValue={item.account}>{TXN_ACCOUNTS.map((value) => <option key={value} value={value}>{ACCOUNT_LABEL[value]}</option>)}</select></label>
                      <label>시작 연월<input name="start_ym" type="month" required defaultValue={item.start_ym} /></label>
                      <label>메모<input name="notes" type="text" defaultValue={item.notes ?? ""} /></label>
                      <div className="row-actions entry-wide">
                        <button className="primary-btn" type="submit">저장</button>
                        <ConfirmSubmitButton
                          className="danger-btn"
                          name="action"
                          value="delete"
                          confirmMessage={`“${item.label}” 고정지출 일정을 삭제할까요?`}
                        >
                          삭제
                        </ConfirmSubmitButton>
                      </div>
                    </form>
                  </details>
                ))}
              </div>
            )}
          </section>

          <section className="panel cash-breakdown">
            <h3>생활비 구성</h3>
            <p className="chart-sub">{ym} 확정 생활비의 태그별 비율</p>
            <DonutChart items={livingBreakdown.map((t) => ({ label: t.tag_name, value: t.amount }))} total={w.living} />
          </section>
        </aside>
      </div>
    </main>
  );
}

function CashTxnRow({
  txn,
  livingTags,
  editing,
  listHref,
  editHref,
}: {
  txn: TxnJson;
  livingTags: Array<{ id: string; name: string }>;
  editing: boolean;
  listHref: string;
  editHref: string;
}) {
  if (!txn.writable) {
    return (
      <tr id={cashTxnAnchor(txn.id)}>
        <td data-label="날짜">{txn.booked_at}</td>
        <td data-label="종류">{CATEGORY_LABEL[txn.category] ?? txn.category}</td>
        <td data-label="계정">{ACCOUNT_LABEL[txn.account] ?? txn.account}</td>
        <td className={`num ${txn.amount < 0 ? "neg" : "pos"}`} data-label="금액">{formatWon(txn.amount)}</td>
        <td data-label="태그">{txn.tag ? <span className="pill">{txn.tag}</span> : "—"}</td>
        <td data-label="메모">{txn.memo ?? ""}</td>
        <td className="muted deal-actions-cell" data-label="작업">상품·할부에서 관리</td>
      </tr>
    );
  }

  if (!editing) {
    return (
      <tr id={cashTxnAnchor(txn.id)}>
        <td data-label="날짜">{txn.booked_at}</td>
        <td data-label="종류">{CATEGORY_LABEL[txn.category] ?? txn.category}</td>
        <td data-label="계정">{ACCOUNT_LABEL[txn.account] ?? txn.account}</td>
        <td className={`num ${txn.amount < 0 ? "neg" : "pos"}`} data-label="금액">{formatWon(txn.amount)}</td>
        <td data-label="태그">{txn.tag ? <span className="pill">{txn.tag}</span> : "—"}</td>
        <td data-label="메모">{txn.memo ?? ""}</td>
        <td className="deal-actions-cell" data-label="작업">
          <Link className="ghost-btn" href={editHref}>
            수정
          </Link>
        </td>
      </tr>
    );
  }

  return (
    <tr id={cashTxnAnchor(txn.id)}>
      <td data-label="날짜">
        <form id={`edit-${txn.id}`} method="post" action={`/api/txns/${txn.id}`} hidden />
        <input form={`edit-${txn.id}`} name="booked_at" type="date" required defaultValue={txn.booked_at} />
      </td>
      <td data-label="종류">{CATEGORY_LABEL[txn.category] ?? txn.category}</td>
      <td data-label="계정">
        <select form={`edit-${txn.id}`} name="account" defaultValue={txn.account}>
          {TXN_ACCOUNTS.map((a) => (
            <option key={a} value={a}>
              {ACCOUNT_LABEL[a]}
            </option>
          ))}
        </select>
      </td>
      <td className="num" data-label="금액">
        <input form={`edit-${txn.id}`} name="amount" type="number" step={1} required defaultValue={txn.amount} />
      </td>
      <td data-label="태그">
        {txn.category === "living" ? (
          <select form={`edit-${txn.id}`} name="tag_id" defaultValue={txn.tag_id ?? ""}>
            <option value="">없음</option>
            {livingTags.map((tag) => (
              <option key={tag.id} value={tag.id}>
                {tag.name}
              </option>
            ))}
          </select>
        ) : (
          txn.tag ?? "—"
        )}
      </td>
      <td data-label="메모">
        <input form={`edit-${txn.id}`} name="memo" type="text" defaultValue={txn.memo ?? ""} />
      </td>
      <td className="deal-actions-cell" data-label="작업">
        <div className="row-actions">
          <button className="primary-btn" form={`edit-${txn.id}`} type="submit">
            저장
          </button>
          <Link className="ghost-btn" href={listHref}>
            닫기
          </Link>
          <form method="post" action={`/api/txns/${txn.id}`}>
            <input type="hidden" name="action" value="delete" />
            <input type="hidden" name="booked_at" value={txn.booked_at} />
            <button className="danger-btn" type="submit">
              삭제
            </button>
          </form>
        </div>
      </td>
    </tr>
  );
}
