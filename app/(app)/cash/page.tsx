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
import { TagPicker } from "@/app/components/tag-picker";
import { queryLivingByTag } from "@/lib/analytics";
import { formatWon } from "@/lib/money";
import { isAccount, isUuid, isYm } from "@/lib/posting";
import { listTags } from "@/lib/tags";
import { todayKst } from "@/lib/ym";
import { DonutChart } from "@/app/components/spark-chart";
import { CASH_LEDGER_ANCHOR, cashLocation, cashTxnAnchor, LIVING_BUDGET_ANCHOR } from "@/lib/cash-navigation";

export const dynamic = "force-dynamic";

export default async function CashPage({
  searchParams,
}: {
  searchParams: Promise<{ ym?: string; account?: string; category?: string; error?: string; edit?: string }>;
}) {
  const sp = await searchParams;
  const { date, ym: thisYm } = todayKst();
  const ym = sp.ym && isYm(sp.ym) ? sp.ym : thisYm;
  const account = sp.account && isAccount(sp.account) ? sp.account : undefined;
  const category =
    sp.category && (TXN_CATEGORIES as readonly string[]).includes(sp.category)
      ? sp.category
      : undefined;

  const [w, { txns, sums }, livingTags, livingBreakdown] = await Promise.all([
    queryDashboardWidgets(ym),
    queryTxns({ ym, account, category }),
    listTags("living"),
    queryLivingByTag(ym),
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
        <h2>{ym} 내역</h2>
        <Link className="ghost-btn" href="/">
          홈
        </Link>
      </div>
      {sp.error ? <p className="err">{sp.error}</p> : null}

      <section className="widget-grid">
        <article className="widget">
          <p className="label">생활비/한도</p>
          <p className={`amount ${w.living_limit != null && w.living > w.living_limit ? "neg" : ""}`}>
            {formatWon(w.living)}
          </p>
          <p className="hint">{livingHint}</p>
        </article>
        <article className="widget">
          <p className="label">토스 체크 지출</p>
          <p className={`amount ${w.toss_outflow > 0 ? "neg" : ""}`}>{formatWon(w.toss_outflow)}</p>
          <p className="hint">이번 달 토스 체크에서 나간 돈</p>
        </article>
        {TXN_ACCOUNTS.map((a) => (
          <article className="widget" key={a}>
            <p className="label">{ACCOUNT_LABEL[a]} 합</p>
            <p className={`amount ${sums.by_account[a] < 0 ? "neg" : ""}`}>
              {formatWon(sums.by_account[a])}
            </p>
            <p className="hint">지금 골라 본 합</p>
          </article>
        ))}
      </section>

      <form className="form-card" id={LIVING_BUDGET_ANCHOR} method="post" action={`/api/budgets/${ym}`}>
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

      <section className="panel">
        <h3>생활비 태그 비중</h3>
        <p className="chart-sub">{ym} 전체 생활비에서 각 태그가 차지한 비율</p>
        <DonutChart
          items={livingBreakdown.map((t) => ({ label: t.tag_name, value: t.amount }))}
          total={w.living}
        />
      </section>

      <div className="cash-forms">
        <TxnWriteForm
          title="생활비"
          category="living"
          defaultDate={date}
          amountHint="지출액. 양수를 넣으면 지출로 저장합니다."
          livingTags={livingTags.map((t) => ({ id: t.id, name: t.name }))}
        />
        <TxnWriteForm
          title="카드 대금"
          category="card_bill"
          defaultDate={date}
          amountHint="통장→카드사 인출. 양수를 넣으면 지출로 저장합니다."
        />
        <TxnWriteForm
          title="조정"
          category="adjust"
          defaultDate={date}
          amountHint="부호 있는 원. 양수 유입, 음수 유출. 0 불가."
          signed
        />
      </div>

      <section className="recent-block" id={CASH_LEDGER_ANCHOR}>
        <div className="dash-head">
          <h3>내역</h3>
          <p className="empty-note">
            {txns.length}건 · 나간 돈 {formatWon(sums.outflow)} · 들어온 돈 {formatWon(sums.inflow)}
          </p>
        </div>
        {txns.length === 0 ? (
          <p className="empty-note">아직 적은 내역이 없습니다.</p>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>날짜</th>
                  <th>종류</th>
                  <th>어디서</th>
                  <th className="num">금액</th>
                  <th>태그</th>
                  <th>메모</th>
                  <th></th>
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
        <form className="filter-bar list-filter" method="get" action="/cash">
          <label>
            연월
            <input name="ym" type="month" defaultValue={ym} />
          </label>
          <label>
            어디서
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
            종류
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
            골라 보기
          </button>
        </form>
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
  livingTags = [],
}: {
  title: string;
  category: "living" | "card_bill" | "adjust";
  defaultDate: string;
  amountHint: string;
  signed?: boolean;
  livingTags?: Array<{ id: string; name: string }>;
}) {
  return (
    <form className="form-card compact" method="post" action="/api/txns">
      <h3>{title}</h3>
      <input type="hidden" name="category" value={category} />
      <label>
        날짜
        <input name="booked_at" type="date" required defaultValue={defaultDate} />
      </label>
      <label>
        어디서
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
      {category === "living" ? (
        <TagPicker
          nameId="tag_id"
          nameNew="tag"
          tags={livingTags}
          label="생활비 태그"
          placeholder="식비, 교통…"
        />
      ) : null}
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
        <td>{txn.booked_at}</td>
        <td>{CATEGORY_LABEL[txn.category] ?? txn.category}</td>
        <td>{ACCOUNT_LABEL[txn.account] ?? txn.account}</td>
        <td className={`num ${txn.amount < 0 ? "neg" : "pos"}`}>{formatWon(txn.amount)}</td>
        <td>{txn.tag ? <span className="pill">{txn.tag}</span> : "—"}</td>
        <td>{txn.memo ?? ""}</td>
        <td className="muted">매수·할부</td>
      </tr>
    );
  }

  if (!editing) {
    return (
      <tr id={cashTxnAnchor(txn.id)}>
        <td>{txn.booked_at}</td>
        <td>{CATEGORY_LABEL[txn.category] ?? txn.category}</td>
        <td>{ACCOUNT_LABEL[txn.account] ?? txn.account}</td>
        <td className={`num ${txn.amount < 0 ? "neg" : "pos"}`}>{formatWon(txn.amount)}</td>
        <td>{txn.tag ? <span className="pill">{txn.tag}</span> : "—"}</td>
        <td>{txn.memo ?? ""}</td>
        <td>
          <Link className="ghost-btn" href={editHref}>
            수정
          </Link>
        </td>
      </tr>
    );
  }

  return (
    <tr id={cashTxnAnchor(txn.id)}>
      <td>
        <form id={`edit-${txn.id}`} method="post" action={`/api/txns/${txn.id}`} hidden />
        <input form={`edit-${txn.id}`} name="booked_at" type="date" required defaultValue={txn.booked_at} />
      </td>
      <td>{CATEGORY_LABEL[txn.category] ?? txn.category}</td>
      <td>
        <select form={`edit-${txn.id}`} name="account" defaultValue={txn.account}>
          {TXN_ACCOUNTS.map((a) => (
            <option key={a} value={a}>
              {ACCOUNT_LABEL[a]}
            </option>
          ))}
        </select>
      </td>
      <td className="num">
        <input form={`edit-${txn.id}`} name="amount" type="number" step={1} required defaultValue={txn.amount} />
      </td>
      <td>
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
      <td>
        <input form={`edit-${txn.id}`} name="memo" type="text" defaultValue={txn.memo ?? ""} />
      </td>
      <td>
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
