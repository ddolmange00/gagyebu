import Link from "next/link";
import { getOpeningCash } from "@/lib/analytics";
import { listTags } from "@/lib/tags";

export const dynamic = "force-dynamic";

type SettingsTab = "assets" | "product" | "living";

export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; tab?: string }>;
}) {
  const { error, tab: rawTab } = await searchParams;
  const tab: SettingsTab = rawTab === "product" || rawTab === "living" ? rawTab : "assets";
  const [opening, product, living] = await Promise.all([
    getOpeningCash(),
    listTags("product"),
    listTags("living"),
  ]);

  return (
    <main>
      <div className="page-head">
        <div>
          <p className="eyebrow">앱 기준 관리</p>
          <h2>설정</h2>
          <p className="page-sub">자산 기준과 반복해서 쓰는 상품·생활비 분류를 관리합니다.</p>
        </div>
      </div>
      {error ? <p className="err">{error}</p> : null}

      <nav className="settings-tabs" aria-label="설정 메뉴">
        <Link className={tab === "assets" ? "on" : undefined} href="/settings?tab=assets">자산 기준</Link>
        <Link className={tab === "product" ? "on" : undefined} href="/settings?tab=product">상품 태그 <span>{product.length}</span></Link>
        <Link className={tab === "living" ? "on" : undefined} href="/settings?tab=living">생활비 태그 <span>{living.length}</span></Link>
      </nav>

      {tab === "assets" ? (
        <form className="form-card settings-panel" method="post" action="/api/settings">
          <div>
            <p className="section-kicker">전체 자산 계산 기준</p>
            <h3>기초 현금</h3>
            <p className="muted">기준일의 통장·현금 잔액을 넣으면 이후 자금 내역과 보유 재고를 더해 전체 자산을 계산합니다.</p>
          </div>
          <div className="form-row">
            <label>
              기초 현금
              <div className="input-suffix"><input name="opening_cash" type="number" inputMode="numeric" min={0} step={1} required defaultValue={opening.amount} /><span>원</span></div>
            </label>
            <label>
              기준일
              <input name="opening_as_of" type="date" defaultValue={opening.as_of ?? ""} />
            </label>
          </div>
          <div className="form-actions"><button className="primary-btn" type="submit">저장</button></div>
        </form>
      ) : null}

      {tab === "product" ? (
        <TagManager kind="product" title="상품 태그" hint="자주 사고파는 상품군을 등록하면 매입·판매 분석에서 같은 상품끼리 묶어 볼 수 있습니다." tags={product} />
      ) : null}
      {tab === "living" ? (
        <TagManager kind="living" title="생활비 태그" hint="식비, 교통, 통신처럼 반복되는 지출을 분류해 월별 사용처를 확인합니다." tags={living} />
      ) : null}
    </main>
  );
}

function TagManager({
  kind,
  title,
  hint,
  tags,
}: {
  kind: "product" | "living";
  title: string;
  hint: string;
  tags: Array<{ id: string; name: string }>;
}) {
  return (
    <section className="form-card settings-panel tag-manager-card">
      <div>
        <p className="section-kicker">{tags.length}개 사용 중</p>
        <h3>{title}</h3>
        <p className="muted">{hint}</p>
      </div>
      <form method="post" action="/api/tags" className="tag-add-row">
        <input type="hidden" name="kind" value={kind} />
        <label>
          새 태그 이름
          <input name="name" type="text" required maxLength={40} placeholder={kind === "product" ? "예: 에어팟 프로" : "예: 교통비"} />
        </label>
        <button className="primary-btn" type="submit">추가</button>
      </form>
      {tags.length === 0 ? (
        <div className="empty-state"><strong>등록된 태그가 없습니다.</strong><p>위 입력란에서 첫 태그를 추가하세요.</p></div>
      ) : (
        <ul className="tag-list">
          {tags.map((t) => (
            <li key={t.id}>
              <span className="tag-dot" aria-hidden="true" />
              <strong>{t.name}</strong>
              <form method="post" action={`/api/tags/${t.id}?kind=${kind}`}>
                <button className="icon-danger-btn" type="submit" aria-label={`${t.name} 삭제`}>삭제</button>
              </form>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
